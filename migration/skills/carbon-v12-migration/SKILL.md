---
name: carbon-v12-migration
description:
  Migrates an app from Carbon v11 to v12. Use for any request to migrate,
  upgrade or update Carbon (Carbon Design System, @carbon/react,
  @carbon/web-components, Carbon Sass) to v12, including vague ones such as "run
  the migrate skill", "migrate my app" or "upgrade Carbon", and to check what a
  v12 upgrade would break. Starts by looking at the project and offering the
  ways to proceed (whole app, some folders, some components), then a read-only
  dry run; changes code only after the user confirms, in a separate copy (a git
  worktree).
---

# Carbon v11 → v12 migration

One entry point, two phases: a **dry run** that changes nothing, then, after the
user confirms, an **apply** in a new git worktree.

`<skill>` below is this skill's directory. The scripts need Node 20.11+, npm,
and network access to the npm registry. They install what they need (the codemod
tools and a TypeScript parser) into the OS temp directory on first use; the
app's own TypeScript version doesn't matter.

**Scope (v0):** `@carbon/react`, Carbon Sass (`@carbon/react/scss/*`,
`@carbon/styles`) and `@carbon/web-components`. `@carbon/ibm-products`, dotcom,
ai-chat and Angular aren't covered yet. If the app uses them, say so in the
summary; don't migrate them.

## Who you're talking to

Assume the person may not be a developer; "run the migrate skill" may be all
they say. So:

- Use plain language. Explain a term the first time you use it: a **dry run** is
  a check that changes nothing; a **worktree** is a separate copy of the project
  on a new git branch, so their current files stay as they are.
- Ask one decision at a time, with the option you recommend first and why.
- Summarize; don't paste JSON or long logs. Offer the details (report, diff)
  instead.
- When something needs a developer (a manual remedy, a failing build you can't
  explain), say so plainly, and say what to hand them: the report path and the
  item.

## Rules

- **Scripts first, then only the generated tasks.** Every change a script can
  make comes from a script. What's left is written by the skill as
  `tasks/SKILL.md`: bounded tasks with a target, the files they may touch and a
  check. Don't make code changes outside those tasks, even when a fix looks
  obvious; report it instead.
- **Target the latest v12:** the `v12-beta` dist-tag, else `v12-alpha`. Never
  the bare `beta` tag (`@carbon/react@beta` is an unrelated 0.1.0).
- **Never add `<FeatureFlags enableV12…>` wrappers.** They opt v11 apps into v12
  behaviour; in v12 that behaviour is the default. Never run a codemod that
  `data/codemods.json` marks `"run": false` (`apply.mjs` doesn't).
- `@carbon/ibm-products` has no v12 release; it stays on v11.
- Don't change the user's checkout. Don't commit or push. Leave the worktree's
  changes uncommitted for the user to review.

## 0. Start

A vague request is the normal case. Don't ask questions you can answer by
looking. Look first (read-only), then offer the paths.

1. **Look.**
   - **Apps:** `package.json` files (outside `node_modules`) that depend on
     `@carbon/*`. A monorepo may have several.
   - **Carbon packages** in each: in scope (`@carbon/react`, Carbon Sass,
     `@carbon/web-components`) or not yet (`@carbon/ibm-products`, dotcom,
     ai-chat, Angular).
   - **Git:** is it a repository; current branch; uncommitted changes
     (`git status --short`).
   - **Tests:** is there a `test` script.
   - **Tools:** Node 20.11+ (`node --version`) and npm.
2. **Tell the user what you found** in a few lines (which app, which Carbon
   packages, anything that blocks), then offer:
   1. **Check the whole app** (recommended): the dry run, which changes nothing
      and takes about a minute.
   2. **Check part of the app**: some folders (`--paths`), some components
      (`--components`), or both. Ask which.
   3. **Explain first**: what v12 changes and how this skill works; nothing
      runs.

   With several apps, ask which one first. If the request already says what to
   check ("just the billing folder", "only OverflowMenu"), skip the question and
   say what you're about to check. "Just do it" or "migrate everything" still
   starts with the whole-app dry run: nothing changes until the user confirms.

3. **Raise blockers now, not halfway through:**
   - **Not a git repository:** the dry run works, but applying needs git (the
     separate copy is a git worktree). Say so and ask how they want to proceed.
     Don't initialize a repository or commit for them.
   - **Uncommitted changes:** the separate copy starts from the last commit, so
     uncommitted work won't be in it. Suggest they commit first (they do it, not
     you), or go ahead knowing that.
   - **Packages not covered yet:** say which, and that they stay as they are.
   - **Node or npm missing or too old:** say what's needed; stop.
4. **Part of the app?** Say this when they choose it: the `@carbon/*` versions
   change for the whole app, so checking or migrating part of it is a way to go
   in steps on one migration branch. The app is done only when every part is
   migrated; until then the other parts may not build or may look and behave
   differently. For the next part, run the dry run in the worktree's app and
   apply there with `--in-place`.

## 1. Dry run

Run it on the app directory with the scope from step 0. `--paths` takes folders
or files relative to the app directory; `--components` takes Carbon component
names. Without either, the whole app.

```sh
node <skill>/scripts/plan.mjs <app-dir> [--paths src/billing,src/shared] [--components OverflowMenu,Button]
```

It prints the path of `report.md`. Next to it are `audit.json`, `plan.json` and
`preview.diff` (the codemods and dependency changes applied to a temporary
copy).

Show the user:

1. The **Summary** table from `report.md`.
2. Each **Blocked** item with its reason and remedies. Ask which remedy to use
   for each, or whether to leave it as is. Remedies marked _scripted_ are
   applied by `apply.mjs`; the others are for the user to make.
3. **Not covered** items, if any: v12 changes the skill can't make yet. They
   stay as they are.
4. Tests that will **break**, with their fix: re-recording a snapshot or
   renaming classes (both scripted, only for the listed tests), or a task. Ask
   whether to run the scripted test fixes. Also list changes no test covers.
5. The path to `report.md` and `preview.diff`. Offer to show the diff.

Then **stop and wait.** Ask whether to apply: everything, a subset of
components, or nothing. Don't start the apply phase without an explicit yes.

`references/outcomes.md` explains each outcome and the finding format.

## 2. Apply (after the user confirms)

Re-run the dry run if the user narrowed the scope, so `plan.json` matches. For a
later part of the app (step 0.4), the dry run runs in the worktree's app and
`apply.mjs` / `update-tests.mjs` take `--in-place`.

1. **Worktree.** From the app's git root, create a branch and worktree next to
   it, e.g. `git worktree add ../<repo>-carbon-v12 -b carbon-v12-migration`. All
   further steps happen there. `<app>` below is the app directory inside the
   worktree.

   If the command fails with a permission or read-only error, your environment
   is probably sandboxed: some agent sandboxes allow writes only inside the
   project, and some make `.git` read-only, so `git worktree add` fails wherever
   the worktree goes. Don't work around it on your own. Tell the user what
   failed and let them choose:
   - approve running the same command outside the sandbox;
   - run it themselves and tell you the worktree path.

   Continue only once the worktree exists.

2. **Migrate.** Pass one `--remedy` per blocked item the user chose a remedy
   for, using the item's key from `report.md` (`<file>:<symbol>`) and the remedy
   id:

   ```sh
   node <skill>/scripts/apply.mjs <app> --plan <run-dir>/plan.json \
     --remedy 'src/RowActions.tsx:OverflowMenu[onOpen]=remove'
   ```

   This runs every transform on the files that need it, applies the scripted
   remedies, sets the `@carbon/*` versions in `package.json`, and formats the
   changed files with the app's Prettier. Its JSON output lists `manual`
   remedies (the user's to make), blocked items `leftAsIs`, and `notCovered`
   items.

   It also writes `<run-dir>/tasks/SKILL.md` (and `tasks.json`): the work the
   scripts can't do.

3. **Install** with the app's package manager (the lockfile says which).
4. **Scripted test fixes**, if the user agreed:
   `node <skill>/scripts/update-tests.mjs <app> --plan <run-dir>/plan.json --class-map --snapshots --test-env`.
   It touches only the listed tests, then regenerates `tasks/SKILL.md` without
   them. Show the user the snapshot diffs
   (`git -C <worktree> diff -- '*.snap'`).
5. **Verify.** Run the app's type check/build and its tests. Failures that match
   a task are expected. Any other failure is a migration error: report it with
   the output, the file and the step; don't patch it.
6. **Tasks.** Show the user the task list in `tasks/SKILL.md`. If they want them
   done, follow that file: one task at a time, only its files, its ask-first
   questions to the user, its check after each.
7. **Report** to the user:
   - what changed (`git -C <worktree> diff --stat`)
   - build and test results, with expected and unexpected failures apart
   - blocked items left as they are, and tasks done or still open
   - `notCovered` items, worth reporting to the skill's maintainers
   - test gaps to cover: `breaks: false` entries
   - "behaviour and visual changes to review" from `report.md`
   - the worktree path and branch, so they can review and commit

## Files

| Path                              | What                                                                                      |
| --------------------------------- | ----------------------------------------------------------------------------------------- |
| `scripts/plan.mjs`                | dry run: audit + plan + report + preview (`--paths`, `--components` to narrow it)         |
| `scripts/audit.mjs`               | the audit alone (`--out audit.json`)                                                      |
| `scripts/apply.mjs`               | the migration in a worktree: transforms, chosen remedies, dependency changes, Prettier    |
| `data/rules.json`                 | curated v11→v12 rules, each citing a v12 guide heading                                    |
| `data/codemods.json`              | transforms to run, in order (`@carbon/upgrade` or this skill), and the ones never to run  |
| `codemods/transforms/`            | this skill's jscodeshift transforms, in the `@carbon/upgrade` layout; `codemods/test.mjs` |
| `scripts/lib/scss-transforms.mjs` | the Sass transforms (removed modules, override removal)                                   |
| `data/diff/*.json`                | v11 vs v12 API diff (exports, props, deprecations with messages, Sass modules)            |
| `data/api/{v11,v12}/`             | full API inventories the diff is built from                                               |
| `references/outcomes.md`          | outcomes, finding and test-gap format                                                     |
