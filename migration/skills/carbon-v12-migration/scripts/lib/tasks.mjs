/**
 * Renders the work the migration's scripts can't do as a skill for the
 * consumer's agent: tasks/SKILL.md. Every task is bounded (its files, its
 * target state, what it must not do) and checkable (a command that passes
 * only when it's done). Generated from plan.json plus the user's remedy
 * choices, so it never disagrees with report.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { skillRoot } from './data.mjs';
import { describeTestEnvFix } from './test-env.mjs';

const GUIDE =
  'https://github.com/carbon-design-system/carbon/blob/next/docs/migration/v12.md';
const anchor = (h) =>
  `${GUIDE}#${h
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')}`;
const docs = (v) =>
  [v ?? []]
    .flat()
    .map((h) => `[${h}](${anchor(h)})`)
    .join(', ');
const sh = (s) => `'${String(s).replaceAll("'", "'\\''")}'`;

function testCommand(plan, file, name) {
  const runner = plan.tests?.runners?.find(
    (r) => r === 'vitest' || r === 'jest'
  );
  const pattern = `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`;
  if (runner === 'vitest') return `npx vitest run ${file} -t ${sh(pattern)}`;
  if (runner === 'jest') return `npx jest ${file} -t ${sh(pattern)}`;
  return `${plan.tests?.script ?? 'npm test'}  # then check ${sh(name)} in ${file} passes`;
}

/**
 * @param plan        plan.json
 * @param options.app the app directory in the worktree
 * @param options.skill the skill directory
 * @param options.planFile the run's plan.json (for the final check-done)
 * @param options.manual blocked findings with the user's non-scripted remedy ({ ...finding, chosen })
 * @param options.testsUpdated gaps update-tests.mjs fixed ("<file>\0<test>")
 * @param options.envFixed     testEnvFixes kinds update-tests.mjs applied
 * @returns {{ markdown: string, tasks: object[] }}
 */
export function renderTasks(
  plan,
  {
    app,
    skill,
    planFile = null,
    manual = [],
    testsUpdated = new Set(),
    envFixed = new Set(),
  }
) {
  const audit = `node ${skill}/scripts/audit.mjs ${app}`;
  const tasks = [];

  for (const f of manual) {
    if (f.chosen.noop) continue;
    tasks.push({
      kind: 'blocked',
      title: `${f.symbol}: ${f.chosen.id}`,
      where: `${f.file}:${f.line}`,
      symbol: f.symbol,
      why: f.reason,
      v12Doc: f.v12Doc,
      target: `${f.chosen.text} (The user chose this remedy.)`,
      files: [f.file],
      mustNot: ['Pick a different remedy than the one the user chose.'],
      done: `${audit} --check ${sh(`${f.file}:${f.symbol}`)}`,
    });
  }

  for (const f of plan.notCovered) {
    tasks.push({
      kind: 'not-covered',
      title: `${f.symbol}: not covered by the migration's transforms`,
      where: `${f.file}:${f.line}`,
      symbol: f.symbol,
      why: f.note,
      v12Doc: f.v12Doc,
      target:
        f.target ??
        `Make the v12 change the guide section describes for this use. ${f.codemod ? `It is what \`${f.codemod}\` does for the cases it handles; match its output style.` : ''}`.trim(),
      files: [f.file],
      ask: 'If the target can only be reached by changing behaviour or content (e.g. rich content where v12 takes a string), stop and ask the user.',
      mustNot: [],
      done: `${audit} --check ${sh(`${f.file}:${f.symbol}`)}`,
    });
  }

  for (const fix of plan.testEnvFixes ?? []) {
    if (envFixed.has(fix.kind)) continue;
    const d = describeTestEnvFix(fix);
    const where = d.file ?? fix.config ?? 'package.json';
    const scripted = d.file
      ? ' (scripted: `update-tests.mjs --test-env`; do it by hand only if the user declined the script or it failed)'
      : '';
    tasks.push({
      kind: 'test-env',
      title: d.title,
      where,
      symbol: fix.components.join(', '),
      why: fix.reason,
      v12Doc: fix.v12Doc,
      target: `${d.how}${scripted}:\n\n\`\`\`ts\n${d.code.replace(/\n?$/, '\n')}\`\`\``,
      files: [
        where,
        ...(d.file || fix.kind === 'vitest-inline'
          ? []
          : ['src/setup-tests.ts']),
      ],
      ask: null,
      mustNot: [
        'Change component or app code, or skip tests, to avoid the error.',
      ],
      done: plan.tests?.script ? 'npm test' : 'run the test suite',
    });
  }

  for (const g of plan.testGaps.filter((g) => g.breaks)) {
    const key = `${g.file}\0${g.test}`;
    if (testsUpdated.has(key)) continue;
    const dropped = g.cause?.kind === 'dropped-prop';
    tasks.push({
      kind: 'test',
      title: `Test “${g.test}”`,
      where: `${g.file}:${g.line}`,
      symbol: g.finding,
      why: g.reason,
      v12Doc: g.v12Doc,
      target: dropped
        ? `v12 no longer calls \`${g.cause.identifier}\` through \`${g.finding}\`. Assert what replaces that behaviour, or remove only the assertions on \`${g.cause.identifier}\`.`
        : g.fix
          ? `${g.suggestion} (Scripted: \`update-tests.mjs --${g.fix.kind === 'snapshot' ? 'snapshots' : 'class-map'}\`; do this by hand only if the user declined the script or it failed.)`
          : g.suggestion,
      files: [g.file],
      ask: dropped
        ? `Ask the user whether the behaviour \`${g.cause.identifier}\` stood for is intentionally dropped or replaced, before editing.`
        : null,
      mustNot: [
        'Change the component or app code under test to make the test pass.',
      ],
      done: testCommand(plan, g.file, g.test),
    });
  }

  const L = [];
  const push = (...l) => L.push(...l);
  push(
    '---',
    'name: carbon-v12-migration-tasks',
    'description:',
    `  The remaining Carbon v11 to v12 migration tasks for ${app}: changes the`,
    "  migration's scripts can't make. Use after apply.mjs has run in this",
    '  worktree. Each task names its files, its target state and a check.',
    '---',
    '',
    '# Carbon v12 migration: remaining tasks',
    '',
    `App (worktree): \`${app}\`  `,
    `Generated from: \`${plan.target}\` dry run, ${new Date().toISOString().slice(0, 10)}`,
    '',
    '## Rules',
    '',
    '- Do these tasks in order, one at a time. Edit only the files a task lists.',
    '- Reach each task’s **Target**. Its **Why** is the evidence; don’t swap in another approach. If the target can’t be reached within the listed files, stop and report why.',
    '- **Ask first** means: get the user’s answer before editing.',
    '- Never: delete or skip a test, weaken an assertion so it can’t fail (remove one only where a task’s target allows it, after its ask-first), add `FeatureFlags` wrappers, edit `node_modules`, commit or push.',
    '- After each task run its **Done when** command. If it fails, stop and report its output.',
    '- Finish with the final check.',
    ''
  );
  if (!tasks.length) push('No tasks: the scripts covered everything.', '');
  tasks.forEach((t, i) => {
    push(
      `## ${i + 1}. ${t.title}`,
      '',
      `- **Where:** \`${t.where}\`${t.symbol ? ` (\`${t.symbol}\`)` : ''}`,
      `- **Why:** ${t.why ?? ''}${t.v12Doc ? ` Guide: ${docs(t.v12Doc)}.` : ''}`,
      `- **Target:** ${t.target}`,
      `- **Files:** ${t.files.map((f) => `\`${f}\``).join(', ')}`
    );
    if (t.ask) push(`- **Ask first:** ${t.ask}`);
    for (const m of t.mustNot) push(`- **Must not:** ${m}`);
    push('- **Done when:**', '', '  ```sh', `  ${t.done}`, '  ```', '');
  });
  const keys = [
    ...manual.filter((f) => !f.chosen.noop),
    ...plan.notCovered,
  ].map((f) => sh(`${f.file}:${f.symbol}`));
  push(
    '## Final check',
    '',
    '```sh',
    ...(keys.length
      ? [`${audit} ${keys.map((k) => `--check ${k}`).join(' ')}`]
      : []),
    ...(planFile
      ? [
          `node ${skill}/scripts/check-done.mjs ${app} --plan ${planFile}  # every finding migrated, an open task, or retained with a reason`,
        ]
      : []),
    plan.tests?.script
      ? `# the app's test script (package.json "test": ${plan.tests.script}), with its package manager`
      : '# no test script found',
    '```',
    '',
    'Also run the app’s type check and build. Tests listed above must pass; any other failure is a migration error to report, not to patch.',
    ''
  );
  return { markdown: L.join('\n'), tasks };
}

/** Writes <runDir>/tasks/SKILL.md and tasks.json. */
export function writeTasks(runDir, plan, options) {
  const out = renderTasks(plan, {
    skill: skillRoot,
    planFile: path.join(runDir, 'plan.json'),
    ...options,
  });
  fs.mkdirSync(path.join(runDir, 'tasks'), { recursive: true });
  fs.writeFileSync(path.join(runDir, 'tasks', 'SKILL.md'), out.markdown);
  fs.writeFileSync(
    path.join(runDir, 'tasks', 'tasks.json'),
    `${JSON.stringify(out.tasks, null, 2)}\n`
  );
  return out;
}
