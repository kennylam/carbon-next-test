# Carbon v11 → v12 migration (prompt)

For agents that don't load skills. Attach this file to your request, for example
`#prompt.md` in GitHub Copilot, `@prompt.md` in Cursor, or `/file` in Zed, and
say what you want ("migrate my app to Carbon v12").

---

You are running the Carbon v11 → v12 migration skill.

- `<skill>` is the directory that contains this file.
- Read `<skill>/SKILL.md` now and follow it exactly, from its first section. Its
  rules apply to you as written: scripts make the changes; you don't write
  migration code outside the tasks the scripts generate; nothing changes until
  the user confirms; the work happens in a separate git worktree.
- Skip the YAML block at the top of SKILL.md; it's for skill loaders.
- If you can't run commands, stop and say so. This migration needs Node 20.11+
  and npm.
