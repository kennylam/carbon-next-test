/** Renders plan.json as the dry-run report (Markdown). */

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
  const gapCount = plan.agent.filter((f) => f.codemodGap).length;
  const untouched = plan.review.filter(
    (f) => f.symbol.startsWith('selector:') && !f.v12Doc
  );
  const review = plan.review.filter((f) => !untouched.includes(f));

  push(
    '# Carbon v11 → v12 migration: dry run',
    '',
    `Target: \`${plan.target}\`  `,
    `Scope: ${Array.isArray(plan.scope) ? plan.scope.join(', ') : 'all components'}  `,
    `v12 release line: \`${plan.dependencies.find((d) => d.tag)?.tag ?? plan.v12}\``,
    '',
    'Nothing has been changed. Reply to apply: the migration runs in a new git worktree, and this checkout stays as it is.',
    '',
    '## Summary',
    '',
    '| What happens | Count |',
    '| --- | --- |',
    `| Migrated by a codemod | ${codemodFindings} |`,
    `| Rewritten by the agent | ${plan.agent.length}${gapCount ? ` (${gapCount} a codemod could cover)` : ''} |`,
    `| **Blocked: needs your decision** | **${plan.blocked.length}** |`,
    `| No code change; behaviour or visuals change | ${review.length} |`,
    `| Tests that will break | ${gapsBreaking.length} |`,
    `| Changes no test covers | ${gapsCoverage.length} |`,
    ''
  );

  if (plan.blocked.length) {
    push(
      '## Blocked',
      '',
      'These can’t be migrated safely as written. Pick a remedy for each, or say to skip it.',
      ''
    );
    for (const f of plan.blocked) {
      push(`### ${code(f.symbol)} at ${loc(f)}`, '', f.reason ?? '', '');
      for (const r of f.remedies ?? []) push(`- ${r}`);
      if (f.v12Doc) push('', `Guide: ${docs(f.v12Doc)}`);
      push('');
    }
  }

  if (plan.codemods.length) {
    push(
      '## Codemods',
      '',
      '| Codemod | Files | Handles | Then |',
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
        } | ${s.files.map(code).join('<br>')} | ${s.findings.map(code).join('<br>')} | ${cell((s.followUp ?? []).join(' '))} |`
      );
    push('');
  }

  if (plan.agent.length) {
    push(
      '## Agent rewrites',
      '',
      '| Where | What | Change |',
      '| --- | --- | --- |'
    );
    for (const f of plan.agent)
      push(
        `| ${loc(f)} | ${code(f.symbol)}${f.codemodGap ? ' ⚙︎' : ''} | ${cell(f.note)} |`
      );
    push('', '⚙︎ = no codemod covers this yet; one could.', '');
  }

  if (plan.testGaps.length) {
    push('## Tests', '');
    if (plan.tests.files.length)
      push(
        `${plan.tests.count} tests in ${plan.tests.files.length} file${plan.tests.files.length === 1 ? '' : 's'}${plan.tests.runners.length ? ` (${plan.tests.runners.join(', ')})` : ''}.`,
        ''
      );
    else push('No tests found.', '');
    push('| Test | Breaks | Why | Suggestion |', '| --- | --- | --- | --- |');
    for (const g of plan.testGaps)
      push(
        `| \`${g.file}${g.line ? `:${g.line}` : ''}\`${g.test ? `<br>${cell(g.test)}` : ''} | ${g.breaks ? 'yes' : 'no, not covered'} | ${cell(g.reason)} | ${cell(g.suggestion)} |`
      );
    push('');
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
        `| \`${d.name}\` | ${d.from} | ${d.keep ? `${d.from} (${d.note})` : `${d.to} (\`${d.tag}\`)`} |`
      );
    push('');
  }

  push('## Preview', '');
  if (plan.preview)
    push(
      `\`${outDir}/preview.diff\` shows the codemods and dependency changes applied to a copy (\`@carbon/upgrade@${plan.preview.upgrade}\`). Agent rewrites aren’t in it; they’re made during the apply step.`
    );
  else
    push(
      'No preview: nothing for codemods to change, or the preview was skipped.'
    );
  push('');
  return `${L.join('\n')}\n`;
}
