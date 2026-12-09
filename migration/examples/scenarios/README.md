# Scenarios

Hand-authored v11 consumer apps that serve as the oracle for the migration
skill. Generated examples only contain idiomatic story code. Scenarios contain
what real apps have: deprecated props, overrides of Carbon internals, removed
modules, wrapped components with tests, and ibm-products components with
different v12 fates.

They are grouped like the generated examples, by the v11 source they exercise
(`<ecosystem>/<framework>/<slug>/`), but live in their own tree and are
committed in full.

| Scenario                                       | Exercises                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `carbon/react/deprecated-props`                | `light`, `slug`, `ariaLabel`, Search `role`; light/slug codemods                                              |
| `carbon/react/wrapped-button-tests`            | app wrapper over Button; CSS-only change the tests can't see                                                  |
| `carbon/react/overflow-menu`                   | OverflowMenu codemod, trigger-prop codemod gaps, removed `onOpen`                                             |
| `carbon/react/tiles-structured-list`           | RadioTile icons, StructuredList selection codemod, snapshot tests                                             |
| `carbon/react/pageheader-removed`              | removed `preview__PageHeader`, removed Sass module, stale override                                            |
| `carbon/react/css-overrides`                   | overrides of `.cds--btn`, `.cds--btn__icon`, `.cds--tag`; no tests                                            |
| `carbon/react/clean-control`                   | nothing to migrate; any finding is a false positive                                                           |
| `carbon/styles/theme-tokens`                   | `$prefix`, theme, motion token value changes, removed Sass module                                             |
| `carbon/web-components/class-imports`          | class-file and value imports, `carbonElement`, ElementInternals stub                                          |
| `carbon/web-components/preview-and-deprecated` | preview tags and `next/`, page-header-deprecated, v11 OverflowMenu, feature-flags opt-out, Vitest/jsdom setup |
| `ibm-products/react/tearsheet`                 | monolithic Tearsheet (partial codemod), CreateTearsheet (pattern only)                                        |
| `ibm-products/react/full-move`                 | every use scripted: import moves, UserProfileImage and HTTP error codemods, Sass, package removed             |
| `ibm-products/react/mixed`                     | SidePanel move, UserProfileImage rename, TagSet/ExpressiveCard removed                                        |

## Files

```
<slug>/
├── scenario.json   # title, description, what it exercises
├── expected.json   # what the skill must report and produce
├── v11/            # the app: Vite + strict TypeScript (+ Vitest/RTL where it has tests)
├── v12.patch       # written by run-scenario.mjs: what the migration changed in v11/
└── result.json     # written by run-scenario.mjs: versions, checks, failing tests, tasks
```

`node migration/scripts/run-scenario.mjs` migrates a copy of each `v11/` end to
end (dry run; apply with `expected.json`'s `apply.remedies`; install v12;
`update-tests.mjs --class-map --snapshots --test-env`; build; test) and writes
`v12.patch` and `result.json`. There is no committed `v12/` tree: the patch is
the migrated app, and `git apply v12.patch` in a copy of `v11/` reproduces it
(each run checks this). `@carbon/*` versions in the patch are the dist-tag
(`v12-alpha`, `v12-beta`); `result.json` keeps the exact planned and installed
versions. Commit both files: a diff in `v12.patch` is a change in what the
migration produces, either from the skill or from upstream (a re-recorded
`.snap` shows new v12 markup). `--check` writes nothing and fails on a
difference other than versions.

`v11/` must build and pass its own tests on v11 `latest` (Carbon packages only;
everything else is pinned, see `dependencies.json` and
`node migration/scripts/pin-scenarios.mjs`):
`node migration/scripts/verify-examples.mjs --scenarios`. Snapshot files are
committed; regenerate them with `--write-snapshots` only when a scenario
changes. Builds run `tsc --noEmit`, so APIs removed in v12 fail the v12 build.

New scenarios start from
`node migration/scripts/new-scenario.mjs <ecosystem>/<framework> <slug>`, which
writes the same pins and `.npmrc`. A dependency Carbon doesn't resolve stops it
until `dependencies.json` has a pin and reason for it.

## expected.json

```jsonc
{
  "findings": [
    {
      "id": "light-combobox", // stable id, unique within the scenario
      "file": "src/Filters.tsx", // relative to v11/
      "symbol": "ComboBox[light]", // see symbol syntax below
      "outcome": "codemod", // see outcomes below
      "codemod": "refactor-light-to-layer",
      "codemodOptions": {}, // options the skill must pass, if any
      "v12Doc": "Sass Button structure", // heading in docs/migration/v12.md (or the WC v3 guide); a list when several apply
      "note": "…", // what the migration does
      "reason": "…", // blocked: why it can't be migrated safely
      "remedies": ["…"], // blocked: options for the user (prose or remedy ids; not scored)
    },
  ],
  "testGaps": [
    {
      "id": "danger-selector",
      "file": "src/RowActions.test.tsx",
      "test": "marks the delete action as dangerous",
      "component": "OverflowMenu",
      "breaks": true, // true: an existing test breaks; false: coverage is missing
      "fix": "class-map", // optional: snapshot | class-map (scripted) | task
      "reason": "…",
      "suggestion": "…",
    },
  ],
  "mustNotContain": [{ "pattern": "regex", "files": "glob", "reason": "…" }],
  "mustContain": [{ "pattern": "regex", "files": "glob" }],
  "dependencies": { "keep": ["@carbon/ibm-products"], "note": "…" },
  "apply": { "remedies": { "src/a.tsx:OverflowMenu[onOpen]": "remove" } }, // run-scenario.mjs's --remedy choices
  "verify": {
    "build": true, // the migrated app must build (tsc + vite)
    "test": true, // true | false | "after-test-updates"
    "snapshotsUnchanged": true, // optional
    "onlyDependencyChanges": true, // optional: the diff touches package.json only
  },
}
```

**Outcomes**

| Outcome       | Meaning                                                                                                              |
| ------------- | -------------------------------------------------------------------------------------------------------------------- |
| `codemod`     | a transform handles it completely: `@carbon/upgrade`'s, or the skill's own (`codemod` names it)                      |
| `blocked`     | can't be migrated without a decision: an authoring error or unsupported customization; needs `reason` and `remedies` |
| `no-change`   | the code stays, but behaviour or visuals change; reported as information                                             |
| `not-covered` | a v12 change no transform makes yet; never expected in a passing scenario except to document a known gap             |

There is no "the agent rewrites it" outcome: every change the migration makes
comes from a transform, so it is reproducible and tested. Where no transform
exists yet, the expected outcome is still `codemod`, naming the transform to
build (marked "planned" in `note`).

**Symbol syntax**

| Form                        | Example                                                                                         |
| --------------------------- | ----------------------------------------------------------------------------------------------- |
| `Component`                 | `Button`                                                                                        |
| `Component[prop]`           | `ComboBox[light]`, `OverflowMenu[aria-label\|iconDescription]`                                  |
| `import:<package>#<Name>`   | `import:@carbon/ibm-products#Tearsheet`                                                         |
| `scss:<module>`             | `scss:@carbon/styles/scss/components/page-header/page-header`                                   |
| `scss-config:<$variable>`   | `scss-config:$prefix`                                                                           |
| `token:<$name>`             | `token:$duration-slow-02`                                                                       |
| `selector:<selector>[prop]` | `selector:.cds--btn__icon[position]`                                                            |
| `import:<module specifier>` | `import:@carbon/web-components/es/components/button/button.js` (Web Components: the whole path) |
| `<tag>`                     | `<cds-preview-text-input>` (an element in HTML or a template)                                   |
| `<tag>[attr]`               | `<cds-toggle>[label-text]`; Lit bindings keep their prefix: `<cds-button>[.disabled]`           |
| `<feature-flags>[flag]`     | `<feature-flags>[enable-v12-toggle-reduced-label-spacing]`                                      |
| `register:<tag>`            | `register:<cds-button>` (rendered, but nothing imported registers it)                           |

**Scoring** (`node migration/scripts/score-skill.mjs`). A finding matches when
`file`, `symbol` and `outcome` match, and `codemod`/`codemodOptions` too when
given. A test gap matches on `file` and `breaks`, and `test` when given; for a
file without tests, `file` is the source file. A missing expected entry fails
the scenario, and so does a blocked finding without `reason` or a finding
without `v12Doc` where the skill gives one (a different `v12Doc` is a warning).
An extra finding or test gap is a warning, except in `clean-control`, where any
finding fails. When an extra finding is a real v12 change, add it here rather
than tuning the skill to drop it. `mustNotContain`, `mustContain` and `verify`
are checked against the migrated app by `run-scenario.mjs`.
`test: "after-test-updates"` means the existing tests are expected to break and
the run passes once the tests are updated as the `testGaps` entries describe.

Expectations about codemod behaviour were written from the transform sources on
carbon `next` and confirmed by running the transforms (`@carbon/upgrade`
11.46.1-alpha.2) on 2026-12-08; see the skill's `data/codemods.json`.
