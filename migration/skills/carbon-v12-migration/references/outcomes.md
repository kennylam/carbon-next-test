# Outcomes and findings

## Outcomes

Every finding in `audit.json` has one outcome. No outcome leaves code for an
agent to write: every change comes from a transform.

| Outcome       | Meaning                                                                                                                                      | Apply phase                                    |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `codemod`     | A transform handles it (`codemod`; `data/codemods.json` says whether it is from `@carbon/upgrade` or this skill).                            | `apply.mjs`                                    |
| `blocked`     | Can't be migrated without a decision. Has `reason` and `remedies`; the user picks one. A remedy with a `codemod` is scripted.                | `apply.mjs --remedy`, or the user for the rest |
| `no-change`   | The code stays; behaviour or visuals change, or a deprecated API still works in v12. Reported for review.                                    | nothing                                        |
| `not-covered` | A v12 change no transform makes yet, or one the preview showed a transform skipping. Left unchanged and reported as a gap against the skill. | nothing                                        |

## Finding

```jsonc
{
  "file": "src/RowActions.tsx", // relative to the app
  "line": 24,
  "symbol": "OverflowMenu[onOpen]", // see below
  "component": "OverflowMenu", // what --components matches
  "outcome": "blocked",
  "codemod": "…",
  "codemodOptions": {},
  "codemodAlso": ["v12-ibm-products-to-core"], // further transforms this use needs, run in data/codemods.json order
  "v12Doc": "React OverflowMenu composition", // heading(s) in docs/migration/v12.md
  "note": "…",
  "reason": "…",
  "remedies": [
    // scripted: apply.mjs runs `codemod` with `options` on this file
    {
      "id": "remove",
      "text": "…",
      "codemod": "v12-overflowmenu",
      "options": { "remove": "onOpen" },
    },
    // not scripted: the user makes it
    { "id": "keep", "text": "…" },
  ],
  "declLines": [9, 10], // Sass findings: the declarations a "remove" remedy deletes
  "testImpact": "markup", // none | visual (CSS only) | markup (DOM changes)
  "alsoVisual": true, // markup that also looks different (a recomposed component): reported as a visual gap too
}
```

A blocked item's key, for `apply.mjs --remedy '<key>=<id>'`, is
`<file>:<symbol>`.

**Symbols**

| Form                      | Example                                                      |
| ------------------------- | ------------------------------------------------------------ |
| `Component`               | `Button`                                                     |
| `Component[prop]`         | `ComboBox[light]`, `OverflowMenu[label]` (a rule's own name) |
| `Component[prop="value"]` | `Toggletip[align="top-left"]`                                |
| `import:<package>#<Name>` | `import:@carbon/react#preview__PageHeader`                   |
| `entry:<path>`            | `entry:@carbon/ibm-products/scss/index-without-carbon`       |
| `scss:<module>`           | `scss:@carbon/react/scss/components/page-header/page-header` |
| `selector:<class>[prop]`  | `selector:.cds--btn__icon[position]`                         |

## `@carbon/ibm-products`

`data/ibm-products.json` decides each import's outcome:

- **Moves** (same API in `@carbon/react`): `codemod`
  `v12-ibm-products-to-core`.
- **Rewrites** (`codemods`): an upstream or skill transform recomposes the use,
  then `v12-ibm-products-to-core` moves the import (`codemodAlso`).
- **Everything else**: `blocked`. Remedies are only real alternatives in
  `@carbon/react` or a pattern; staying on ibm-products is never offered. An
  export with no v12 equivalent is blocked with no remedies.
- **Entries** (`entry:` symbols: Sass loads and CSS imports of the package):
  `codemod` when nothing imports ibm-products after the migration, then the
  dependency is removed too. Otherwise `no-change`; the dependency stays, and
  the report warns that the app mixes Carbon majors.

## Residual check

The dry run's preview applies every transform to a copy of the app, then audits
the copy. A `codemod` finding still there afterwards means the transform skipped
that use (a case it doesn't handle). It becomes `not-covered` in `plan.json` and
the report, so nothing is left half-done silently. Rules whose trigger stays by
design (`persists: true`, e.g. `StructuredListWrapper selection`) are skipped.

## Test gap

```jsonc
{
  "file": "src/RowActions.test.tsx", // the test file; the source file when it has no tests
  "line": 26,
  "test": "marks the delete action as dangerous",
  "component": "OverflowMenu",
  "breaks": true, // true: this test fails on v12; false: a change no test can see
  "reason": "…",
  "suggestion": "…",
}
```

Breaking gaps also carry:

- `fix`: how a script fixes it, or `null` for a task. `{ "kind": "snapshot" }`
  re-records that test's snapshots;
  `{ "kind": "class-map", "classes": ["a → b"] }` renames classes listed in
  `data/test-class-map.json` inside that test.
- `cause`: `snapshot`, `pattern` (with the pattern that matched) or
  `dropped-prop` (with the identifier the test asserts, wired to a prop v12
  drops; its task asks the user first).

`breaks: true` comes from a test that matches a rule's test patterns (old class
names, `CheckmarkFilled`, …), snapshots a component whose markup changes, or
asserts a handler wired to a prop that no longer applies. `breaks: false` covers
CSS-only changes under existing tests, and any change in a file without tests.

## Tasks

`apply.mjs` (and `update-tests.mjs` after it) writes `<run>/tasks/SKILL.md` and
`tasks.json`: everything the scripts couldn't do, as bounded tasks for the
user's agent. One task per blocked item whose chosen remedy isn't scripted
(no-op remedies such as "keep" excepted), per `not-covered` finding, and per
breaking test without a scripted fix. Each has **Where**, **Why** (the evidence
and guide section), **Target** (the v12 end state), **Files**, **Must not**,
optional **Ask first**, and **Done when**: `audit.mjs --check '<file>:<symbol>'`
(exits 0 once the finding is gone) or that one test's command.
