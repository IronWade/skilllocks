# Contributing

English | [简体中文](CONTRIBUTING_zh.md)

Thanks for helping make `skilllocks` better. It is a small zero-dependency Node.js CLI; issues, real-world samples, and focused pull requests are welcome.

## Most useful feedback

- **Audit false positives**: run `skilllocks audit --json` on a real skill, include the matched rule, file:line, surrounding context (at least one full sentence), and explain why it is not an instruction. **Redact first**; never post real keys or internal addresses.
- **Audit false negatives**: a minimal malicious skill directory you built and the rule you expected to match. We will add it as a regression case.
- **Workflow needs**: the missing step when you install, upgrade, or review skills.

## Local development

```bash
git clone <your-fork-url>
cd skilllocks
node --version        # >= 20
npm test              # 23 end-to-end tests, no third-party dependencies (restricted sandboxes may auto-skip local git clone transport cases)
node bin/skilllocks.js --help
```

The project is native ESM with no build step and no runtime dependencies. Keep it that way unless there is a strong reason and it has been discussed in an issue first.

## Pull requests

1. Branch from `main` with a descriptive name (for example `fix/audit-bom`).
2. Run `npm test` after changes; for CLI changes, also run the relevant command manually.
3. Update `README.md`, `README_zh.md`, `CHANGELOG.md`, and `CHANGELOG_zh.md` (`Unreleased` section) when behavior changes.
4. Conventional Commits (`feat:`, `fix:`, `docs:`) are welcome but not required.
5. One PR does one thing; avoid unrelated reformatting.

## Hard requirements when changing audit rules

- Every `high`/`medium` rule must have both a **positive fixture** (must match) and a **benign fixture** (must not match).
- Do not "just delete the rule" to fix false positives; first document the false-positive context and semantic boundary. Context exemptions must stay narrow (same sentence, limited window, explicit cue words); never silently skip a whole file or rule.
- Do not lower patterns such as real `curl | sh` or credential exfiltration just to accommodate one popular repository's docs; handle those findings with reviewable per-item `skilllocks allow` entries (v0.2, bound to an exact snippet and integrity, not inherited by upgrades).
- Re-run the real samples in [docs/AUDIT-REPORT.md](docs/AUDIT-REPORT.md) and include before/after numbers in the PR description.

## Code style

- 2-space indentation, single quotes, semicolons; import built-ins with the `node:` prefix.
- Keep user-facing text concise; lockfiles must be deterministic (no timestamps, POSIX path separators, stable ordering).
- Document new commands/options in `usage()` and add end-to-end tests.

## License

By contributing, you agree that your contributions are licensed under Apache-2.0 (see `LICENSE`).
