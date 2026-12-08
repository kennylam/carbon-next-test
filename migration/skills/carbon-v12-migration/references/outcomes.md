# Outcomes and findings

## Outcomes

Every finding in `audit.json` has one outcome.

| Outcome           | Meaning                                                                                         | Apply phase                             |
| ----------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------- |
| `codemod`         | An `@carbon/upgrade` transform handles it (`codemod`, `codemodOptions`).                        | `apply.mjs`, then the step's `followUp` |
| `codemod-partial` | A transform runs, then the agent finishes it (`note` says what).                                | `apply.mjs`, then the agent             |
| `agent-rewrite`   | No codemod. The agent rewrites it as `note` says. `codemodGap: true`: a codemod could cover it. | the agent                               |
| `blocked`         | Can't be migrated safely as written. Has `reason` and `remedies`; the user picks.               | the user's chosen remedy                |
| `no-change`       | The code stays, but behaviour or visuals change. Reported for review.                           | nothing                                 |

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
  "codemodGap": true,
  "v12Doc": "React OverflowMenu composition", // heading(s) in docs/migration/v12.md
  "note": "…",
  "reason": "…",
  "remedies": ["…"],
  "testImpact": "markup", // none | visual (CSS only) | markup (DOM changes)
}
```

**Symbols**

| Form                      | Example                                                        |
| ------------------------- | -------------------------------------------------------------- |
| `Component`               | `Button`                                                       |
| `Component[prop]`         | `ComboBox[light]`, `OverflowMenu[aria-label\|iconDescription]` |
| `Component[prop="value"]` | `Toggletip[align="top-left"]`                                  |
| `import:<package>#<Name>` | `import:@carbon/react#preview__PageHeader`                     |
| `scss:<module>`           | `scss:@carbon/react/scss/components/page-header/page-header`   |
| `selector:<class>[prop]`  | `selector:.cds--btn__icon[position]`                           |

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

`breaks: true` comes from a test that matches a rule's test patterns (old class
names, `CheckmarkFilled`, …), snapshots a component whose markup changes, or
asserts a handler wired to a prop that no longer applies. `breaks: false` covers
CSS-only changes under existing tests, and any change in a file without tests.
