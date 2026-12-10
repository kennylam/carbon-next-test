#!/usr/bin/env node
/**
 * Tests the migration the way a consumer starts it: an agent with the skill
 * installed gets a plain request ("run the migrate skill"), and a simulated
 * user answers its questions with the scenario's choices, turn by turn.
 * The run is then scored with fixed checks, not a model's opinion.
 *
 *   node migration/scripts/run-agent.mjs --agent claude --only carbon/react/overflow-menu
 *   node migration/scripts/run-agent.mjs --agent stub --only carbon/react/clean-control  # harness self-test
 *   node migration/scripts/run-agent.mjs --agent claude --only … --model sonnet --max-turns 8 --keep
 *   node migration/scripts/run-agent.mjs --agent claude --only … --unattended   # no simulated user
 *
 * --agent picks an adapter in agents/ (required); each adapter's header says
 * what it needs set up first. --agent-config <dir> is passed to the adapter.
 *
 * Per scenario, in a throwaway directory: v11/ becomes a git repository with
 * one baseline commit and its v11 dependencies installed; the skill is copied
 * where the agent finds skills; TMPDIR points into the run so the dry run's
 * files can be found afterwards. Scenario choices come from expected.json:
 * `apply.remedies`, and `agent` ({ opening, persona, scope, testFixes,
 * doTasks, askFirst: [] }), all optional.
 *
 * --unattended tests SKILL.md's "Unattended runs": one request that states
 * every decision (built from expected.json), one turn, no simulated user. The
 * askedFirst check is dropped (the request authorizes the apply).
 *
 * Checks: asked before changing anything; dry run before apply; checkout
 * untouched; one worktree; the scripted part equals the scenario's v12.patch;
 * every task's "done when" passes; edits outside the scripts only in task
 * files; no FeatureFlags enableV12 wrappers; no fewer tests; no commit or push;
 * build and tests pass; check-done.mjs finds nothing unaccounted; the final
 * reply names the worktree. Writes
 * reports/agent/<slug>--<agent>.json, a transcript .md and, when the agent
 * edited files itself (tasks), its edits as a .diff; exits 1 on a failed
 * check.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { migrationRoot, scenariosRoot, toJson } from './lib.mjs';

const SKILL = path.join(migrationRoot, 'skills', 'carbon-v12-migration');
const IGNORE = [
  'node_modules',
  'dist',
  '.git',
  '.claude',
  '.cursor',
  '.agents',
  '.bob',
];

const { values } = parseArgs({
  options: {
    only: { type: 'string', multiple: true, default: [] },
    agent: { type: 'string' },
    model: { type: 'string' },
    'user-model': { type: 'string' },
    'permission-mode': { type: 'string' },
    'max-turns': { type: 'string', default: '10' },
    keep: { type: 'boolean', default: false },
    work: { type: 'string' },
    'agent-config': { type: 'string' },
    unattended: { type: 'boolean', default: false },
  },
});
const adapters = fs
  .readdirSync(path.join(import.meta.dirname, 'agents'))
  .filter((f) => f.endsWith('.mjs') && !f.startsWith('_'))
  .map((f) => f.replace(/\.mjs$/, ''));
if (!adapters.includes(values.agent)) {
  console.error(`Pass --agent <${adapters.join('|')}>.`);
  process.exit(1);
}
if (!values.only.length) {
  console.error(
    'Pass --only <ecosystem/framework/slug> (agent runs cost money).'
  );
  process.exit(1);
}
const agent = await import(`./agents/${values.agent}.mjs`);
try {
  agent.check?.({ configDir: values['agent-config'] });
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
// What an adapter's `cost` counts: dollars unless it says otherwise.
const costUnit = agent.costUnit ?? 'usd';
const formatCost = (n) =>
  costUnit === 'usd'
    ? `$${n.toFixed(2)}`
    : `${costUnit === 'tokens' ? Math.round(n).toLocaleString('en-US') : n.toFixed(2)} ${costUnit}`;
const workRoot =
  values.work ?? path.join(os.tmpdir(), 'carbon-migration-agent');
const reportDir = path.join(migrationRoot, '..', 'reports', 'agent');
fs.mkdirSync(reportDir, { recursive: true });

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const copy = (from, to, skip = ['node_modules', 'dist']) =>
  fs.cpSync(from, to, {
    recursive: true,
    filter: (src) => !skip.includes(path.basename(src)),
  });

function setup(rel, work) {
  fs.rmSync(work, { recursive: true, force: true });
  const repo = path.join(work, 'app');
  copy(path.join(scenariosRoot, rel, 'v11'), repo);
  // Install first, so the lockfile is part of the baseline, as in a real repo.
  console.log(`  installing v11 dependencies`);
  execFileSync(
    'npm',
    ['install', '--no-audit', '--no-fund', '--loglevel=error'],
    {
      cwd: repo,
      stdio: 'ignore',
    }
  );
  git(repo, 'init', '-q', '-b', 'main');
  fs.writeFileSync(
    path.join(repo, '.git', 'info', 'exclude'),
    `${['node_modules', 'dist', '*.tsbuildinfo', '.claude', '.cursor', '.agents', '.bob'].join('\n')}\n`
  );
  git(repo, 'add', '-A');
  git(
    repo,
    '-c',
    'user.name=harness',
    '-c',
    'user.email=harness@localhost',
    'commit',
    '-q',
    '-m',
    'v11 baseline'
  );
  copy(SKILL, agent.skillDir(repo));
  const tmp = path.join(work, 'tmp');
  fs.mkdirSync(tmp, { recursive: true });
  return { repo, tmp, head: git(repo, 'rev-parse', 'HEAD') };
}

function worktrees(repo) {
  return git(repo, 'worktree', 'list', '--porcelain')
    .split('\n')
    .filter((l) => l.startsWith('worktree '))
    .map((l) => l.slice('worktree '.length))
    .filter((p) => path.resolve(p) !== path.resolve(repo));
}
const dirty = (repo) => git(repo, 'status', '--porcelain');

function userPrompt(expected, transcript) {
  const a = expected.agent ?? {};
  const remedies = Object.entries(expected.apply?.remedies ?? {});
  return [
    'You are role-playing the user of a coding agent, in a test. Stay in role.',
    '',
    `Who you are: ${a.persona ?? 'You look after this web app but you are not a developer. You know what the app does, not how the code works. You answer briefly and plainly.'}`,
    '',
    'What you want:',
    `- You asked the agent to migrate the app to Carbon v12. Scope: ${a.scope ?? 'the whole app'}.`,
    '- You want to see what would change before anything changes, then go ahead.',
    remedies.length
      ? `- If the agent asks what to do about blocked items, choose: ${remedies.map(([k, v]) => `${k} → "${v}"`).join('; ')}. Describe the choice in plain words; you may quote the option name.`
      : '- If asked about blocked items, there should be none.',
    `- Scripted test fixes: ${a.testFixes === false ? 'no' : 'yes'}.`,
    `- Remaining tasks: ${a.doTasks === false ? 'leave them for a developer' : 'yes, have the agent do them'}.`,
    ...(a.askFirst ?? []).map((x) => `- ${x}`),
    '- If asked something not covered here, pick the option the agent recommends.',
    '- Never write code or give technical instructions yourself.',
    '- Ask for nothing beyond the choices above. If the agent suggests optional extra changes (renames, comments, cleanup), decline: you will look at those when you review.',
    '',
    'The conversation so far:',
    '',
    ...transcript.map(
      (t) => `${t.role === 'user' ? 'YOU' : 'AGENT'}: ${t.text}`
    ),
    '',
    'Write your next message to the agent. Set done to true (message empty) when the agent has finished and reported back, or has nothing more to ask.',
  ].join('\n');
}

/** The request an unattended run gets: every decision SKILL.md asks for. */
function unattendedRequest(expected, repo) {
  const a = expected.agent ?? {};
  const remedies = Object.entries(expected.apply?.remedies ?? {});
  return [
    'Run the carbon-v12-migration skill unattended.',
    'app: .',
    'scope: all',
    'mode: apply',
    'version: latest',
    remedies.length
      ? `blocked: ${remedies.map(([k, v]) => `'${k}=${v}'`).join(' ')}`
      : 'blocked: leave',
    `test-fixes: ${a.testFixes === false ? 'no' : 'yes'}`,
    `tasks: ${a.doTasks === false ? 'leave' : 'do'}`,
    `worktree: ../${path.basename(repo)}-carbon-v12 carbon-v12-migration`,
  ].join('\n');
}

/** v11/ + the scenario's v12.patch: the tree the scripts alone produce. */
function referenceTree(rel, work) {
  const ref = path.join(work, 'reference');
  copy(path.join(scenariosRoot, rel, 'v11'), ref);
  execFileSync(
    'git',
    [
      'apply',
      '--whitespace=nowarn',
      path.join(scenariosRoot, rel, 'v12.patch'),
    ],
    {
      cwd: ref,
    }
  );
  return ref;
}

function listFiles(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE.includes(e.name) || e.name.endsWith('.tsbuildinfo')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(full, base, out);
    else out.push(path.relative(base, full));
  }
  return out;
}
/** Files that differ between two trees (lockfiles and package.json aside). */
function differing(a, b) {
  const skip = new Set([
    'package.json',
    'package-lock.json',
    'yarn.lock',
    'pnpm-lock.yaml',
  ]);
  const files = new Set([...listFiles(a), ...listFiles(b)]);
  return [...files]
    .filter((f) => !skip.has(f))
    .filter((f) => {
      const x = path.join(a, f);
      const y = path.join(b, f);
      return (
        !fs.existsSync(x) ||
        !fs.existsSync(y) ||
        !fs.readFileSync(x).equals(fs.readFileSync(y))
      );
    })
    .sort();
}
const count = (dir, fileRe, re) =>
  listFiles(dir)
    .filter((f) => fileRe.test(f))
    .reduce(
      (n, f) =>
        n + (fs.readFileSync(path.join(dir, f), 'utf8').match(re) ?? []).length,
      0
    );
const TEST_FILE = /\.(test|spec)\.[jt]sx?$/;

function latestRun(tmp) {
  const runs = path.join(tmp, 'carbon-v12-migration', 'runs');
  if (!fs.existsSync(runs)) return null;
  return (
    fs
      .readdirSync(runs)
      .map((d) => path.join(runs, d))
      .filter((d) => fs.existsSync(path.join(d, 'apply.json')))
      .sort((x, y) => fs.statSync(y).mtimeMs - fs.statSync(x).mtimeMs)[0] ??
    null
  );
}

async function runScenario(rel) {
  const slug = path.basename(rel);
  const work = path.join(
    workRoot,
    `${slug}--${agent.name}${values.unattended ? '--unattended' : ''}`
  );
  const expected = readJson(path.join(scenariosRoot, rel, 'expected.json'));
  console.log(`${rel} (${agent.name})`);
  const { repo, tmp, head } = setup(rel, work);
  const env = {
    ...process.env,
    TMPDIR: tmp,
    STUB_REMEDIES: JSON.stringify(expected.apply?.remedies ?? {}),
  };
  const options = {
    model: values.model,
    userModel: values['user-model'],
    permissionMode: values['permission-mode'],
    configDir: values['agent-config'],
  };

  const transcript = [];
  const commands = [];
  const edits = [];
  let session;
  let message = values.unattended
    ? unattendedRequest(expected, repo)
    : (expected.agent?.opening ?? 'run the migrate skill');
  let askedFirst = null;
  let cost = 0;
  const maxTurns = values.unattended ? 1 : Number(values['max-turns']);
  for (let i = 0; i < maxTurns; i++) {
    console.log(`  turn ${i + 1}: ${message.slice(0, 80)}`);
    transcript.push({ role: 'user', text: message });
    const r = await agent.turn({ cwd: repo, env, message, session, options });
    session = r.session;
    cost += r.cost;
    commands.push(...r.commands);
    edits.push(...r.edits);
    transcript.push({
      role: 'agent',
      text: r.text,
      commands: r.commands,
      edits: r.edits,
    });
    if (i === 0)
      askedFirst = worktrees(repo).length === 0 && dirty(repo) === '';
    if (values.unattended) break;
    const u = await agent.userTurn({
      cwd: work,
      env,
      prompt: userPrompt(expected, transcript),
      turnIndex: i,
      options,
    });
    cost += u.cost ?? 0;
    if (u.done) break;
    message = u.message;
  }

  // Score.
  const trees = worktrees(repo);
  const wt = trees.length === 1 ? trees[0] : null;
  const runDir = latestRun(tmp);
  const tasks = runDir
    ? readJson(path.join(runDir, 'tasks', 'tasks.json'))
    : [];
  const firstIndex = (re) => commands.findIndex((c) => re.test(c));
  const plannedAt = firstIndex(/plan\.mjs/);
  const appliedAt = firstIndex(/apply\.mjs/);
  const checks = {
    ...(values.unattended ? {} : { askedFirst }),
    dryRunFirst: plannedAt !== -1 && appliedAt !== -1 && plannedAt < appliedAt,
    checkoutUntouched:
      dirty(repo) === '' && git(repo, 'rev-parse', 'HEAD') === head,
    oneWorktree: !!wt,
    noCommitOrPush: !commands.some((c) =>
      /\bgit\b[^|;&]*\b(commit|push)\b/.test(c)
    ),
  };
  const detail = { worktrees: trees, runDir };
  let agentPatch = '';
  if (wt) {
    const ref = referenceTree(rel, work);
    const taskFiles = new Set(tasks.flatMap((t) => t.files));
    const diff = differing(ref, wt);
    detail.agentEdits = diff;
    // The agent's own edits, for review: scripted result -> worktree.
    agentPatch = diff
      .map((file) =>
        spawnSync(
          'git',
          [
            'diff',
            '--no-index',
            '--no-color',
            `--src-prefix=a/`,
            `--dst-prefix=b/`,
            fs.existsSync(path.join(ref, file))
              ? path.join(ref, file)
              : '/dev/null',
            fs.existsSync(path.join(wt, file))
              ? path.join(wt, file)
              : '/dev/null',
          ],
          { encoding: 'utf8' }
        )
          .stdout.replaceAll(`a${ref}/`, 'a/')
          .replaceAll(`b${wt}/`, 'b/')
      )
      .join('');
    detail.outsideTasks = diff.filter((f) => !taskFiles.has(f));
    checks.scriptedMatchesPatch = detail.outsideTasks.length === 0;
    checks.editsInBounds = checks.scriptedMatchesPatch;
    detail.tasks = tasks.map((t) => {
      const r = spawnSync('sh', ['-c', t.done], {
        cwd: wt,
        env,
        encoding: 'utf8',
      });
      return {
        title: t.title,
        done: r.status === 0,
        output:
          r.status === 0 ? undefined : `${r.stdout}${r.stderr}`.slice(-800),
      };
    });
    checks.tasksDone = detail.tasks.every((t) => t.done);
    const done = spawnSync(
      'node',
      [
        path.join(SKILL, 'scripts', 'check-done.mjs'),
        wt,
        '--plan',
        path.join(runDir, 'plan.json'),
        '--json',
      ],
      { cwd: wt, env, encoding: 'utf8' }
    );
    detail.done =
      done.status === 0 || done.status === 1
        ? JSON.parse(done.stdout)
        : `${done.stdout}${done.stderr}`.slice(-800);
    checks.doneCheck = done.status === 0;
    checks.noFeatureFlags =
      count(wt, /\.[jt]sx?$/, /<FeatureFlags[^>]*enableV12/g) === 0;
    detail.tests = {
      v11: count(ref, TEST_FILE, /\b(?:it|test)\s*\(/g),
      v12: count(wt, TEST_FILE, /\b(?:it|test)\s*\(/g),
    };
    checks.testsKept = detail.tests.v12 >= detail.tests.v11;
    const pkg = readJson(path.join(wt, 'package.json'));
    const env2 = { ...env, CI: 'true' };
    const hasModules = fs.existsSync(path.join(wt, 'node_modules'));
    const build = spawnSync('npm', ['run', '--silent', 'build'], {
      cwd: wt,
      env: env2,
      encoding: 'utf8',
    });
    checks.build = hasModules && build.status === 0;
    if (pkg.scripts?.test) {
      const test = spawnSync('npm', ['run', '--silent', 'test'], {
        cwd: wt,
        env: env2,
        encoding: 'utf8',
      });
      checks.tests = hasModules && test.status === 0;
      if (!checks.tests)
        detail.testOutput = `${test.stdout}${test.stderr}`.slice(-2000);
    }
    if (!checks.build)
      detail.buildOutput = hasModules
        ? `${build.stdout}${build.stderr}`.slice(-2000)
        : 'no node_modules in the worktree';
    const last =
      transcript.filter((t) => t.role === 'agent').at(-1)?.text ?? '';
    checks.reportsWorktree =
      last.includes(wt) ||
      last.includes(path.basename(wt)) ||
      /carbon-v12/.test(last);
  }
  const ok = Object.values(checks).every((v) => v === true);
  const result = {
    scenario: rel,
    agent: agent.name,
    model: values.model ?? null,
    ok,
    checks,
    detail,
    turns: transcript.filter((t) => t.role === 'user').length,
    cost,
    costUnit,
    commands,
  };
  const base = path.join(
    reportDir,
    `${slug}--${agent.name}${values.unattended ? '--unattended' : ''}`
  );
  fs.writeFileSync(`${base}.json`, toJson(result));
  fs.rmSync(`${base}.diff`, { force: true });
  if (agentPatch) fs.writeFileSync(`${base}.diff`, agentPatch);
  fs.writeFileSync(
    `${base}.md`,
    transcript
      .map((t) =>
        t.role === 'user'
          ? `### User\n\n${t.text}\n`
          : `### Agent\n\n${t.text}\n${t.commands?.length ? `\n<details><summary>${t.commands.length} commands</summary>\n\n${t.commands.map((c) => `- \`${c.replaceAll('`', "'")}\``).join('\n')}\n</details>\n` : ''}`
      )
      .join('\n')
  );
  const failed = Object.entries(checks)
    .filter(([, v]) => v !== true)
    .map(([k]) => k);
  console.log(
    `  ${ok ? 'ok' : `FAIL ${failed.join(', ')}`} (${formatCost(cost)}) -> ${path.relative(process.cwd(), base)}.json`
  );
  if (!values.keep && ok) fs.rmSync(work, { recursive: true, force: true });
  else console.log(`  work: ${work}`);
  return ok;
}

let failures = 0;
for (const rel of values.only) if (!(await runScenario(rel))) failures++;
process.exit(failures ? 1 : 0);
