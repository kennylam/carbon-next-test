# What should move to `@carbon/upgrade`

The migration skill should stay thin: it detects, plans and reports, and it
calls published, versioned transforms for the changes. This file lists
everything in this repo that belongs in `@carbon/upgrade` (`packages/upgrade/`
in the monorepo), finished or not. **Nothing has moved yet.** When something
moves, the skill switches its `data/codemods.json` entry from `source: skill` to
`source: upgrade` and deletes its copy.

Test-bed file, not shipped with the skill.

## Ready to move (finished, tested, in the upstream layout)

Each is a CommonJS jscodeshift transform in
`skills/carbon-v12-migration/codemods/transforms/`. Fixtures are in
`__testfixtures__/` and the jest tests in `__tests__/*-test.js` use
`defineTest`. Upstreaming each one means:

- copy the transform into `packages/upgrade/transforms/`
- add an entry to `src/upgrades.js`
- Fixtures with no `.output.tsx` (the input must come back unchanged) need a
  small custom test, because `defineTest` compares against an output file.

| Transform                       | Replaces upstream                                                  | Fixes upstream bugs\* |
| ------------------------------- | ------------------------------------------------------------------ | --------------------- |
| `v12-overflowmenu`              | `enable-v12-overflowmenu`                                          | 1–5, 10               |
| `v12-structured-list-selection` | `enable-v12-structured-list-visible-icons`                         | 6–7                   |
| `v12-feature-flags`             | `featureflag-deprecate-flags-prop` (for v12 flags)                 | 11                    |
| `v12-page-header`               | none (new: `preview__`/`unstable__PageHeader` to `PageHeader*`)    | none                  |
| `v12-deprecated-props`          | none (new: table-driven renames, ignored props, deprecated values) | none                  |
| `v12-utils.js`                  | shared helpers, like upstream `nonStableMapping.js`                | none                  |

\* Bug numbers are from the codemod handoff (`@carbon/upgrade` bugs 1–11).

## Belongs upstream, but upstream has no place for it yet

These work, but `@carbon/upgrade` only has jscodeshift transforms on JS/TS. Each
needs a new transform type upstream first (propose it with the move).

| Transform                  | Where it is now                     | What it needs upstream                                                                                                                                    |
| -------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `v12-scss-modules`         | `scripts/lib/scss-transforms.mjs`   | a Sass transform type (e.g. `postcss-scss`)                                                                                                               |
| `v12-scss-remove-override` | `scripts/lib/scss-transforms.mjs`   | the same; it's a remedy (takes the lines to delete), so it also needs per-file options                                                                    |
| `v12-wc-imports`           | `scripts/lib/markup-transforms.mjs` | a markup/text type for HTML files; the JS/TS half could be jscodeshift next to `wc-add-barrel-imports`                                                    |
| `v12-wc-preview-tags`      | `scripts/lib/markup-transforms.mjs` | the same (tags in HTML, JS templates and `querySelector` strings)                                                                                         |
| `v12-wc-register`          | `scripts/lib/markup-transforms.mjs` | the same, plus options (which barrel goes into which file come from the skill's audit), so upstream would take it as a transform with an `imports` option |

## Upstream fixes the skill works around

| Item                                                                                                      | Skill today                                                                       | Upstream ask                                                        |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `enable-v12-overflowmenu`, `enable-v12-structured-list-visible-icons`, `featureflag-deprecate-flags-prop` | `run: false` in `data/codemods.json`; replaced by the skill's own transforms      | replace them with the transforms above                              |
| `enable-v12-tile-radio-icons`, `enable-v12-tile-default-icons`, `enable-v12-release`                      | `run: false`: they only add `FeatureFlags` wrappers, which are meaningless on v12 | mark them v11 opt-in only, or leave them out of a v12 upgrade group |
| `migrate` CLI prompts for a workspace even with `--force` (bug 9)                                         | `scripts/lib/tools.mjs` calls jscodeshift on the transform files directly         | a non-interactive `migrate`, so the skill can call the CLI          |
| no v12 group in `src/upgrades.js`                                                                         | the skill orders the transforms itself (`data/codemods.json`)                     | a `v12` upgrade group with that order                               |
| next-steps message tells v12 users to set a flag (bug 8)                                                  | not shown (the CLI isn't used)                                                    | fix the message                                                     |

## Consider later (not transforms today)

These sit close to `@carbon/upgrade`'s job but aren't code rewrites. Moving them
is a design call, not a copy.

- **Detection and rules** (`scripts/audit.mjs`, `data/rules.json`,
  `scripts/lib/wc-audit.mjs`). Upstream already has a report-only transform
  (`wc-report-non-barrel-imports`), so v12 detection could ship as report
  transforms.
  - The skill would then read their output instead of carrying its own rules.
  - This is the largest piece, and the one most tied to the skill's
    blocked/remedy and task model.
- **Renamed test classes** (`data/test-class-map.json`, used by
  `update-tests.mjs --class-map`). These are v11 → v12 class renames, each with
  evidence.
  - It could become a transform for test files, or data published with
    `@carbon/upgrade`.
- **Test setup stub** (`scripts/lib/test-env.mjs`). It works around WC v3 form
  controls under jsdom.
  - The real fix is a "Testing in jsdom" doc note (handoff doc gap).
  - It moves only if upstream wants a test-setup transform; otherwise it goes
    away once the doc and package fixes land.

## Staying in the skill

These are the skill's own job: planning, the user's decisions, tasks for the
consumer's agent and the done check.

- `plan.mjs`, `apply.mjs` (remedy plumbing), `update-tests.mjs` (orchestration),
  `check-done.mjs`
- `lib/tasks.mjs`, `lib/report.mjs`
- `data/versions.json`, `data/diff/`, `data/api/`
