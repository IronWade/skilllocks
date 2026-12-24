---
name: demo-changelog
description: Turn conventional commits into grouped Markdown release notes. Use when the user asks for a changelog or release notes from git history.
version: 0.1.0
---

# Demo Changelog

Use this skill when the user wants readable release notes from a list of
[Conventional Commits](https://www.conventionalcommits.org/).

## Workflow

1. Collect commit subjects (for example `git log --pretty=%s v1.0.0..HEAD`).
2. Pipe the subjects into `scripts/changelog.mjs`.
3. Review the generated Markdown and remove internal-only entries.

## Example

```bash
git log --pretty=%s v1.0.0..HEAD | node scripts/changelog.mjs
```

The script groups entries into Features, Fixes, Documentation, and Other.
It only reads stdin and writes Markdown to stdout; it makes no network calls.
