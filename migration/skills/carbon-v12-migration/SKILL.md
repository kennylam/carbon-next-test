---
name: carbon-v12-migration
description:
  Migrates an app from Carbon v11 to v12. Use when asked to run the Carbon v11
  to v12 migration, upgrade @carbon/react to v12, or check what a v12 upgrade
  would break. Starts with a read-only dry run (what migrates automatically,
  what needs rewriting, what is blocked and why, which tests break) and only
  changes code after the user confirms, in a new git worktree.
---

# Carbon v11 → v12 migration

One entry point, two phases: a **dry run** that changes nothing, then, after the
user confirms, an **apply** in a new git worktree.

`<skill>` below is this skill's directory. The scripts need Node 20.11+, npm,
network access to the npm registry, and `typescript` (taken from the app, or
`npm install --prefix <skill>/scripts`).

**Scope (v0):** `@carbon/react` and Carbon Sass (`@carbon/react/scss/*`,
`@carbon/styles`). Web Components, `@carbon/ibm-products`, dotcom, ai-chat and
Angular aren't covered yet. If the app uses them, say so in the summary; don't
migrate them.

## Rules

- **Target the latest v12:** the `v12-beta` dist-tag, else `v12-alpha`. Never
  the bare `beta` tag (`@carbon/react@beta` is an unrelated 0.1.0).
- **Never add `<FeatureFlags enableV12…>` wrappers.** They opt v11 apps into v12
  behaviour; in v12 that behaviour is the default. Run `enable-v12-overflowmenu`
  with `--wrapWithFeatureFlag=false`, and never run a codemod that
  `data/codemods.json` marks `"run": false`.
- `@carbon/ibm-products` has no v12 release; it stays on v11.
- Don't change the user's checkout. Don't commit or push. Leave the worktree's
  changes uncommitted for the user to review.

## 1. Dry run

Find the app directory (the one whose `package.json` depends on
`@carbon/react`). If the user named components ("just OverflowMenu and Button"),
pass them with `--components`; otherwise do all.

```sh
node <skill>/scripts/plan.mjs <app-dir> [--components OverflowMenu,Button]
```

It prints the path of `report.md`. Next to it are `audit.json`, `plan.json` and
`preview.diff` (the codemods and dependency changes applied to a temporary
copy).

Show the user:

1. The **Summary** table from `report.md`.
2. Each **Blocked** item with its reason and remedies. Ask which remedy to use
   for each, or whether to skip it.
3. Tests that will **break**, and changes no test covers.
4. The path to `report.md` and `preview.diff`. Offer to show the diff.

Then **stop and wait.** Ask whether to apply: everything, a subset of
components, or nothing. Don't start the apply phase without an explicit yes.

`references/outcomes.md` explains each outcome and the finding format.

## 2. Apply (after the user confirms)

Re-run the dry run if the user narrowed the scope, so `plan.json` matches.

1. **Worktree.** From the app's git root, create a branch and worktree next to
   it, e.g. `git worktree add ../<repo>-carbon-v12 -b carbon-v12-migration`. All
   further steps happen there. `<app>` below is the app directory inside the
   worktree.
2. **Codemods and dependencies.**
   `node <skill>/scripts/apply.mjs <app> --plan <run-dir>/plan.json`. This runs
   each codemod only on the files that need it and sets the `@carbon/*` versions
   in `package.json`.
3. **Install** with the app's package manager (the lockfile says which).
4. **Codemod follow-ups.** Each step in `plan.json` `codemods[]` has a
   `followUp` list. Do every item (unused imports, merging `<Layer>` wrappers,
   leftover cells, …).
5. **Agent rewrites.** For each entry in `plan.json` `agent[]`, make the change
   its `note` describes at `file:line`. Read the section of the v12 migration
   guide (`v12Doc`, in `docs/migration/v12.md` on carbon's `next` branch) for
   anything the note doesn't settle.
6. **Blocked items.** Apply the remedy the user picked. If they picked none,
   leave the code as it is and list it in the summary.
7. **Format** the changed files with the app's formatter, if it has one.
8. **Verify.** Run the app's type check/build and its tests.
   - Tests listed in `testGaps` with `breaks: true` are expected to fail. Update
     them as each `suggestion` says, then re-run.
   - Any other failure is a migration error: fix the migrated code, not the
     test. If it can't be fixed, report it.
9. **Report** to the user:
   - what changed (`git -C <worktree> diff --stat`)
   - build and test results
   - blocked items left as they were
   - test gaps to cover: `breaks: false` entries
   - "behaviour and visual changes to review" from `report.md`
   - the worktree path and branch, so they can review and commit

## Files

| Path                     | What                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------ |
| `scripts/plan.mjs`       | dry run: audit + plan + report + preview                                                   |
| `scripts/audit.mjs`      | the audit alone (`--out audit.json`)                                                       |
| `scripts/apply.mjs`      | codemods + dependency changes in a worktree                                                |
| `data/rules.json`        | curated v11→v12 rules, each citing a v12 guide heading                                     |
| `data/codemods.json`     | which `@carbon/upgrade` transforms to run, with options, verified behaviour and follow-ups |
| `data/diff/*.json`       | v11 vs v12 API diff (exports, props, deprecations with messages, Sass modules)             |
| `data/api/{v11,v12}/`    | full API inventories the diff is built from                                                |
| `references/outcomes.md` | outcomes, finding and test-gap format                                                      |
