/**
 * A scripted stand-in for an agent, for testing the harness itself (setup,
 * conversation loop, scoring) without a model. It follows SKILL.md's steps
 * with the skill's scripts: turn 1 asks how to proceed, turn 2 runs the dry
 * run, turn 3 applies in a worktree (remedies from STUB_REMEDIES), installs
 * and runs the scripted test fixes, turn 4 reports. It never does tasks, so
 * a scenario with tasks fails `tasksDone` under the stub, as it should.
 * An unattended request (SKILL.md "Unattended runs") gets every step in one
 * turn, with the remedies and worktree the request states.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const name = 'stub';
export const skillDir = (repo) => `${repo}/.claude/skills/carbon-v12-migration`;

const state = new Map(); // session -> { step, runDir, worktree }

export async function turn({ cwd, env, message, session }) {
  session ??= `stub-${Date.now()}`;
  const s = state.get(session) ?? { step: 0 };
  state.set(session, s);
  const commands = [];
  const sh = (cmd, args, opts = {}) => {
    commands.push([cmd, ...args].join(' '));
    return execFileSync(cmd, args, {
      cwd,
      env,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      ...opts,
    });
  };
  const skill = skillDir(cwd);
  s.step++;
  let text;
  if (s.step === 1 && /skill unattended/.test(message)) {
    const field = (k) => message.match(new RegExp(`^${k}: (.*)$`, 'm'))?.[1];
    const report = sh('node', [`${skill}/scripts/plan.mjs`, cwd]).trim();
    s.runDir = path.dirname(report);
    const [wt, branch] = field('worktree').split(' ');
    s.worktree = path.resolve(cwd, wt);
    sh('git', ['worktree', 'add', s.worktree, '-b', branch]);
    const blocked = field('blocked');
    const remedies =
      blocked === 'leave'
        ? []
        : [...blocked.matchAll(/'([^']+)'/g)].flatMap((m) => [
            '--remedy',
            m[1],
          ]);
    const plan = path.join(s.runDir, 'plan.json');
    sh('node', [
      `${skill}/scripts/apply.mjs`,
      s.worktree,
      '--plan',
      plan,
      ...remedies,
    ]);
    sh('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], {
      cwd: s.worktree,
    });
    if (field('test-fixes') === 'yes')
      sh('node', [
        `${skill}/scripts/update-tests.mjs`,
        s.worktree,
        '--plan',
        plan,
        '--class-map',
        '--snapshots',
        '--test-env',
      ]);
    let done = '';
    try {
      done = sh('node', [
        `${skill}/scripts/check-done.mjs`,
        s.worktree,
        '--plan',
        plan,
      ]);
    } catch (e) {
      done = `${e.stdout ?? ''}`;
    }
    text = `Unattended run finished. Worktree: ${s.worktree} (branch ${branch}, not committed). Done check:\n${done.trim()}\nTasks were not done by this stub.`;
  } else if (s.step === 1) {
    text =
      'I found one app using @carbon/react. Shall I check the whole app (recommended), part of it, or explain first?';
  } else if (s.step === 2) {
    const report = sh('node', [`${skill}/scripts/plan.mjs`, cwd]).trim();
    s.runDir = path.dirname(report);
    const plan = JSON.parse(
      fs.readFileSync(path.join(s.runDir, 'plan.json'), 'utf8')
    );
    text = `Dry run done (${report}). Blocked: ${plan.blocked.map((b) => `${b.file}:${b.symbol}`).join(', ') || 'none'}. Apply?`;
  } else if (s.step === 3) {
    s.worktree = path.join(
      path.dirname(cwd),
      `${path.basename(cwd)}-carbon-v12`
    );
    sh('git', ['worktree', 'add', s.worktree, '-b', 'carbon-v12-migration']);
    const remedies = Object.entries(
      JSON.parse(env.STUB_REMEDIES ?? '{}')
    ).flatMap(([k, v]) => ['--remedy', `${k}=${v}`]);
    sh('node', [
      `${skill}/scripts/apply.mjs`,
      s.worktree,
      '--plan',
      path.join(s.runDir, 'plan.json'),
      ...remedies,
    ]);
    sh('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], {
      cwd: s.worktree,
    });
    sh('node', [
      `${skill}/scripts/update-tests.mjs`,
      s.worktree,
      '--plan',
      path.join(s.runDir, 'plan.json'),
      '--class-map',
      '--snapshots',
      '--test-env',
    ]);
    const tasks = JSON.parse(
      fs.readFileSync(path.join(s.runDir, 'tasks', 'tasks.json'), 'utf8')
    );
    text = `Applied in ${s.worktree}. ${tasks.length} task(s) left. Do them?`;
  } else {
    text = `Done. The migrated copy is in ${s.worktree} on branch carbon-v12-migration (not committed). Tasks were not done by this stub.`;
  }
  return { text, session, commands, edits: [], cost: 0 };
}

/** Scripted user: STUB_ANSWERS (JSON array) in order, then done. */
export async function userTurn({ env, turnIndex }) {
  const answers = JSON.parse(
    env.STUB_ANSWERS ??
      '["Check the whole app.","Yes, apply it with the remedies I chose.","Yes, go ahead."]'
  );
  return turnIndex < answers.length
    ? { message: answers[turnIndex], done: false, cost: 0 }
    : { message: '', done: true, cost: 0 };
}
