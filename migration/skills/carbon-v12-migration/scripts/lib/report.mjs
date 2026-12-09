/** Renders plan.json as the dry-run report (Markdown). */
import { describeTestEnvFix } from './test-env.mjs';

const GUIDE =
  'https://github.com/carbon-design-system/carbon/blob/next/docs/migration/v12.md';
const anchor = (heading) =>
  `${GUIDE}#${heading
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')}`;
const docs = (v) =>
  [v ?? []]
    .flat()
    .map((h) => `[${h}](${anchor(h)})`)
    .join(', ');
const loc = (f) => `\`${f.file}:${f.line}\``;
const code = (s) =>
  `\`${String(s).replaceAll('`', "'").replaceAll('|', '\\|')}\``;
const cell = (s) =>
  String(s ?? '')
    .replaceAll('|', '\\|')
    .replaceAll('\n', ' ');

export function renderReport(plan, { outDir }) {
  const L = [];
  const push = (...lines) => L.push(...lines);
  const codemodFindings = plan.codemods.reduce(
    (n, s) => n + s.findings.length,
    0
  );
  const gapsBreaking = plan.testGaps.filter((g) => g.breaks);
  const gapsCoverage = plan.testGaps.filter((g) => !g.breaks);
  const untouched = plan.review.filter(
    (f) => f.symbol.startsWith('selector:') && !f.v12Doc
  );
  const review = plan.review.filter((f) => !untouched.includes(f));

  push(
    '# Carbon v11 → v12 migration: dry run',
    '',
    `Target: \`${plan.target}\`  `,
    `Scope: ${Array.isArray(plan.scope) ? plan.scope.join(', ') : 'all components'}${plan.paths ? ` in ${plan.paths.map((p) => `\`${p}\``).join(', ')}` : ''}  `,
    `v12 release line: \`${plan.dependencies.find((d) => d.tag)?.tag ?? plan.v12}\``,
    '',
    'Nothing has been changed. Reply to apply: the migration runs in a new git worktree, and this checkout stays as it is.',
    ''
  );
  const mismatches = plan.dataVersions?.mismatches ?? [];
  if (mismatches.length)
    push(
      '## Warning: newer v12 than this skill knows',
      '',
      `This skill's data describes ${code(plan.dataVersions.builtFor)}. The migration would install a newer release:`,
      '',
      ...mismatches.map(
        (m) =>
          `- ${code(m.name)} ${code(m.target)} (the data has ${code(m.data)})`
      ),
      '',
      `Changes made in those newer releases aren't in this report. To migrate to the versions this skill was built for, rerun the dry run with ${code('--target data')}; otherwise use a newer version of the skill if there is one.`,
      ''
    );
  push(
    '## Summary',
    '',
    '| What happens | Count |',
    '| --- | --- |',
    `| Migrated by a codemod | ${codemodFindings - plan.notCovered.filter((f) => f.codemod).length} |`,
    `| **Blocked: needs your decision** | **${plan.blocked.length}** |`,
    `| Not covered by the skill (left as is) | ${plan.notCovered.length} |`,
    `| No code change; behaviour or visuals change | ${review.length} |`,
    `| Tests that will break | ${gapsBreaking.length}${gapsBreaking.length ? ` (${gapsBreaking.filter((g) => g.fix).length} fixable by script)` : ''} |`,
    `| Changes no test covers | ${gapsCoverage.length} |`,
    '',
    `After the migration, what scripts can’t do (blocked items you choose a hand-made remedy for, not-covered items, tests without a scripted fix: ${plan.notCovered.length + gapsBreaking.filter((g) => !g.fix).length} so far) becomes \`tasks/SKILL.md\` next to this report: bounded tasks your agent can follow, each with a target and a check.`,
    ''
  );

  if (plan.blocked.length) {
    push(
      '## Blocked',
      '',
      'These can’t be migrated safely as written. Pick a remedy for each, or say to leave it as is. Remedies marked “scripted” are applied by the migration; the others are yours to make.',
      ''
    );
    for (const f of plan.blocked) {
      push(
        `### ${code(f.symbol)} at ${loc(f)}`,
        '',
        `Key: ${code(`${f.file}:${f.symbol}`)}`,
        '',
        f.reason ?? '',
        ''
      );
      for (const r of f.remedies ?? [])
        push(
          typeof r === 'string'
            ? `- ${r}`
            : `- **${r.id}**${r.codemod ? ' (scripted)' : ''}: ${r.text}`
        );
      if (f.v12Doc) push('', `Guide: ${docs(f.v12Doc)}`);
      push('');
    }
  }

  if (plan.codemods.length) {
    push(
      '## Codemods',
      '',
      '| Codemod | From | Files | Handles |',
      '| --- | --- | --- | --- |'
    );
    for (const s of plan.codemods)
      push(
        `| \`${s.codemod}\`${
          s.options
            ? ` ${code(
                Object.entries(s.options)
                  .map(([k, v]) => `--${k}=${v}`)
                  .join(' ')
              )}`
            : ''
        } | ${s.source === 'upgrade' ? '`@carbon/upgrade`' : 'this skill'} | ${s.files.map(code).join('<br>')} | ${s.findings.map(code).join('<br>')} |`
      );
    push('');
  }

  if (plan.notCovered.length) {
    push(
      '## Not covered',
      '',
      'v12 changes this skill has no transform for yet. The migration leaves them as they are; nothing improvises a fix. Each is a gap to report against the skill.',
      '',
      '| Where | What | Why |',
      '| --- | --- | --- |'
    );
    for (const f of plan.notCovered)
      push(`| ${loc(f)} | ${code(f.symbol)} | ${cell(f.note)} |`);
    push('');
  }

  if (plan.testEnvFixes?.length) {
    push('## Test setup', '');
    for (const fix of plan.testEnvFixes) {
      const { title, file } = describeTestEnvFix(fix);
      push(
        `**${title}.** ${fix.reason} (${fix.components.map((c) => code(c)).join(', ')})`,
        '',
        file
          ? `Scripted (${code('update-tests.mjs --test-env')}): goes into ${code(file)}.`
          : `No ${fix.kind === 'vitest-inline' ? 'Vitest config' : 'test setup file'} was found, so this is a task with the exact code.`,
        ''
      );
    }
  }

  if (plan.testGaps.length) {
    push('## Tests', '');
    if (plan.tests.files.length)
      push(
        `${plan.tests.count} tests in ${plan.tests.files.length} file${plan.tests.files.length === 1 ? '' : 's'}${plan.tests.runners.length ? ` (${plan.tests.runners.join(', ')})` : ''}.`,
        ''
      );
    else push('No tests found.', '');
    push(
      '| Test | Breaks | Why | Fix | Target |',
      '| --- | --- | --- | --- | --- |'
    );
    const fixLabel = (g) =>
      !g.breaks
        ? 'add coverage'
        : g.fix?.kind === 'snapshot'
          ? 'script: re-record this snapshot'
          : g.fix?.kind === 'class-map'
            ? `script: ${g.fix.classes.map(code).join(', ')}`
            : 'task';
    for (const g of plan.testGaps)
      push(
        `| \`${g.file}${g.line ? `:${g.line}` : ''}\`${g.test ? `<br>${cell(g.test)}` : ''} | ${g.breaks ? 'yes' : 'no, not covered'} | ${cell(g.reason)} | ${fixLabel(g)} | ${cell(g.suggestion)} |`
      );
    push(
      '',
      'Scripted fixes run with `update-tests.mjs` after installing v12, only on the tests listed, if you agree.',
      ''
    );
  }

  if (review.length) {
    push(
      '## Behaviour and visual changes to review',
      '',
      'No code change. Check these after upgrading.',
      ''
    );
    const byDoc = new Map();
    for (const f of review) {
      const key = [f.v12Doc ?? []].flat()[0] ?? 'Other';
      byDoc.set(key, [...(byDoc.get(key) ?? []), f]);
    }
    for (const [heading, list] of byDoc) {
      push(
        `- **${heading}** (${docs(list[0].v12Doc) || 'no guide entry'}): ${list[0].note ?? ''}`
      );
      push(`  ${list.map((f) => `${code(f.symbol)} ${loc(f)}`).join(', ')}`);
    }
    push('');
  }

  if (untouched.length) {
    push(
      '<details><summary>' +
        `${untouched.length} overrides of Carbon classes that no documented v12 change touches</summary>`,
      '',
      ...untouched.map((f) => `- ${code(f.symbol)} ${loc(f)}`),
      '',
      '</details>',
      ''
    );
  }

  if (plan.dependencies.length) {
    push(
      '## Dependencies',
      '',
      '| Package | From | To |',
      '| --- | --- | --- |'
    );
    for (const d of plan.dependencies)
      push(
        `| \`${d.name}\` | ${d.from} | ${d.remove ? `removed (${d.note})` : d.keep ? `${d.from} (${d.note})` : `${d.to} (\`${d.tag}\`)`} |`
      );
    push('');
  }

  push('## Preview', '');
  if (plan.preview)
    push(
      `\`${outDir}/preview.diff\` shows the whole migration applied to a copy (\`@carbon/upgrade@${plan.preview.upgrade}\` plus this skill's transforms), except the remedies for blocked items, which depend on your choices.`
    );
  else
    push(
      'No preview: nothing for codemods to change, or the preview was skipped.'
    );
  push('');
  return `${L.join('\n')}\n`;
}
