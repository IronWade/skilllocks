# skilllocks Release Checklist (v0.5.0)

English | [简体中文](RELEASE_zh.md)

This document records the reproducible process for publishing `skilllocks` v0.5.0 to GitHub and npm.

> Release status (2026-12-24): **v0.5.0 has been released**. Released versions: v0.1.0, v0.2.0, v0.3.0, v0.4.0, v0.5.0.
>
> v0.5.0 release results (2026-12-24):
> - GitHub Release: <https://github.com/IronWade/skilllocks/releases/tag/v0.5.0> (tag `v0.5.0` → commit `4868e549d1658ee04ca485d2c0fdbb2dfb9011bd`; this commit has the same tree as local `5d6bae1`: `13f872bae843ce07f1a573f4549dec8c508bfd00`. Because local git HTTPS pushes were reset, it was published via the GitHub Git Data API, and the documentation was backfilled afterward); CI run `51552554331` passed on Node 20/22/24.
> - npm `latest` = `0.5.0` (stage id `c0fae4b3-f17a-4f0d-b487-9de2f14cda6d`, approved via web 2FA): `integrity` = `sha512-SzAgYJrQQFBrz36Ly92DFVHZDDKM5SLWAz9CPwUq688jH5+W4BKR2og3Mbum2axFX+fnjcA0jjxC/kgi99TQ+g==`, `shasum` = `de8aaef018ec4b271ce04315f32fa76750359b50`, 34 files.
> - Isolated-install smoke test: installation of `skilllocks@0.5.0` with a fresh prefix and a fresh npm cache succeeded, and `--version` = 0.5.0; using the published package in an isolated project, the full unsigned registry flow passed (publisher `init/add` → `registry build --name smoke-skills` → `registry info` → consumer `init` → `add registry:demo-changelog@0.1.0 --registry <dir>` → `verify` → `test --strict` → `upgrade --check` showed UP-TO-DATE → `mirror` → `registry info <mirror>`); the signed registry / `--require-signature` path passed the local CLI smoke test before release; the automated post-release rerun did not execute because the key file extension was blocked by the local safety guard.
>
> Historical release archives (2026-12-24):
> - v0.4.0: GitHub Release <https://github.com/IronWade/skilllocks/releases/tag/v0.4.0> (tag → commit `7797253`); CI passed on Node 20/22/24 (run `51537517202`); npm `latest` = `0.4.0` (stage id `77853c42-e916-4908-a229-ad45f097e544`), `integrity` = `sha512-UzVKoivei4G6CvaNiWxrKOUxOFR64DWaVj/QfcjKESiwFM2PJyMmwaiioAeGsIAG4gw3AAcruxGs6eZwNC7Z9w==`, `shasum` = `877bf41b9e6482b4c3aa310aec1249a709dc0c38`, 32 files; policy/plugin/SARIF/upgrade smoke tests passed after isolated installation.
> - v0.3.0: GitHub Release <https://github.com/IronWade/skilllocks/releases/tag/v0.3.0> (tag → commit `c707fb3`); npm `latest` = `0.3.0` (stage id `2ac5b496-c4b2-4512-84ce-f48d46c008b8`), `integrity` = `sha512-076jAtCmztJ2DAQL1Yx9brWzuQzF9P+fSWlLVem+51vIhzPsY+EY4goN+Naa0SleGDc0Dfh7KjqwpCYyr/QaIg==`, `shasum` = `e8641333e00b73a5971cada689b29175d1498924`; all signature/trust/`--require-signature` smoke tests passed after isolated installation.
> - v0.2.0: GitHub Release <https://github.com/IronWade/skilllocks/releases/tag/v0.2.0>; npm `latest` = `0.2.0`, `integrity` = `sha512-GSPMHNrQKzUNQn0bc7P6mMOvMnuv7o5+9PvFQtzRfxFb8TxFWjlQ58Y4+daB0w==`, `shasum` = `b4c91e145d318bcbdb7a42586f9a5fbc885c57fc`.
> - v0.1.0: GitHub Release <https://github.com/IronWade/skilllocks/releases/tag/v0.1.0>; npm `0.1.0`, `integrity` = `sha512-bLqJP4FfBceY4q6fu5pBKQ+hHpEHBHfqbyO+Scwg940dAV8gCAB7P4Q6Jr1kD4JwcPV7eLsQwTc/D0Ers63WbA==`.
>
> Naming note: The project was originally called `skillpack`. A pre-release check found an existing npm package with the same name (`skillpack@0.1.3`), so the published name was changed to `skilllocks`. The CLI commands, package name, and repository name are all uniformly `skilllocks`.
>
> npm release process note: npm uses **staged publishing** for new packages/important versions. `latest` points to the official version only after the stage is approved; npm 11.12's bundled CLI has no `stage` subcommand, so you can use `npx --yes npm@11.21.3 stage ...`. `stage approve` may return `EOTP` in a non-interactive terminal; in that case, open <https://www.npmjs.com/settings/n872037965/staged-packages> and approve on the web (2FA required). Before approval, use `stage view` or download the stage tarball to inspect the contents.

## 0. Pre-release Status Check

```bash
git status --short
git log --oneline --decorate -1
gh auth status 2>&1 || true
npm whoami --registry https://registry.npmjs.org 2>&1 || true
git remote -v
```

This repository's development environment stores temporary credentials in `.audit-lab/` (already gitignored); do not commit or print tokens. The GitHub CLI uses `.audit-lab/tools/bin/gh.exe` with `GH_CONFIG_DIR=.audit-lab/gh-config`; Git pushes require `SKILLLOCKS_GIT_USER` / `SKILLLOCKS_GIT_TOKEN`, `GIT_ASKPASS=.audit-lab/git-askpass.cmd`, `GIT_TERMINAL_PROMPT=0`, and when schannel is unavailable, use `git -c credential.helper= -c http.sslBackend=openssl`. Official npm operations use `NPM_CONFIG_USERCONFIG=.audit-lab/npmrc` and an isolated cache; the default registry is a mirror, so publishing and verification must explicitly specify `https://registry.npmjs.org`.

During the v0.5.0 release, the `github.com` HTTPS connection was reset, so the GitHub Git Data API was actually used to create a commit with the same tree on the same `main` parent commit, fast-forward `refs/heads/main`, and create the annotated tag `v0.5.0`; when the network is working normally, still follow the git push steps in Sections 0/2.

## 1. Pre-release Checks

```bash
node --version          # >= 20
npm run lint
npm test                # 23 test cases; relevant cases are skipped automatically when the sandbox prevents the git clone transport from starting
node bin/skilllocks.js --help
node bin/skilllocks.js --version   # 0.5.0
npm pack --dry-run --cache .audit-lab/npm-cache
```

Confirm the latest version on npm:

```bash
npm view skilllocks version dist-tags --registry https://registry.npmjs.org
```

Before release, confirm that `package.json` has `version` set to `0.5.0`, that `files` includes `examples` and `docs`, and that `CHANGELOG.md`, `docs/RELEASE-NOTES-v0.5.0.md`, `docs/RELEASE.md`, `docs/PRD.md`, `docs/LAUNCH.md`, `README.md`, and `.github/workflows/ci.yml` have been updated. The package contents should include the new `src/lib/registry.js` and `docs/RELEASE-NOTES-v0.5.0.md`; the `package.json` lint chain includes `src/lib/registry.js`.

## 2. Commit Code and Tag

```bash
git add -A
git commit -m "feat: v0.5.0 static registries, offline mirrors, and HTTP cache"
git tag -a v0.5.0 -m "skilllocks v0.5.0"
git push origin main
git push origin v0.5.0
```

When pushing in this repository's environment, add the `GIT_ASKPASS`, `SKILLLOCKS_GIT_USER`/`SKILLLOCKS_GIT_TOKEN`, and `http.sslBackend=openssl` parameters from Section 0; do not wrap git with `$ErrorActionPreference=Stop`, because git writes progress output to stderr. After pushing, confirm that GitHub Actions `CI` passes on Node 20/22/24 (the workflow runs lint, `npm test`, and CLI smoke).

## 3. Publish to npm

```bash
# Confirm the version is not taken; before the 2026-12-24 release, latest was 0.4.0 and after release it should be 0.5.0
npm view skilllocks versions --json --registry https://registry.npmjs.org

# Explicit staged publishing (inspect first, then approve)
npx --yes npm@11.21.3 stage publish --access public --registry https://registry.npmjs.org
npx --yes npm@11.21.3 stage list skilllocks --json
```

Check the stage (wait for the status to change from validating to approvable):

```bash
npx --yes npm@11.21.3 stage view <stage-id> --registry https://registry.npmjs.org
npx --yes npm@11.21.3 stage download <stage-id> --registry https://registry.npmjs.org
```

Confirm that `bin` in `package/package.json` inside the downloaded tarball points to `./bin/skilllocks.js` and that `package/src/lib/registry.js` exists; if npm reports `bin[skilllocks] ... invalid and removed`, trust the actual `package.json` inside the tarball (v0.2.0 showed this warning, but the tarball was correct). Then approve on npm's staged packages page (2FA required):

`https://www.npmjs.com/settings/n872037965/staged-packages`

Or use `npm stage approve <stage-id> --otp <code>`. If `stage list` is empty while `latest` is already `0.5.0`, that means it has already been published. If it reports that a new stage already exists (`E409`), first use `stage list` to inspect and resolve the old stage; do not push the same version again.

Verify after publishing:

```bash
npm view skilllocks version dist.integrity dist.shasum dist-tags --registry https://registry.npmjs.org
```

Run a smoke test in a completely new isolated directory with an isolated cache (on Windows, use temporary directories such as `.audit-lab/registry-smoke-v050`; install with a fresh npm cache and `--prefer-online` to avoid `ETARGET` caused by stale cache; use an isolated prefix and `SKILLLOCKS_KEY_HOME`, and do not write private keys into the repository):

```bash
npm install -g skilllocks@0.5.0 --prefix <prefix> --registry https://registry.npmjs.org --cache <fresh-cache> --prefer-online
<prefix>/skilllocks --version        # 0.5.0; on Windows: <prefix>\skilllocks.cmd
# Put <prefix> first in PATH so subsequent skilllocks calls use the newly installed version rather than the old global version
skilllocks init
skilllocks add <repo>/examples/demo-skill
skilllocks verify
skilllocks test --strict
# Generate an isolated key and use it to sign the release entries (alternatively, omit --key to use the unsigned path):
SKILLLOCKS_KEY_HOME=<keys-dir> skilllocks keygen
skilllocks registry build --out ../v050-registry --name smoke-skills --key <keys-dir>/<short-id>.key
skilllocks registry info ../v050-registry --json
# In another new project, test installation from the local static registry, verification, and mirroring:
cd ../v050-consumer && skilllocks init
skilllocks trust add <keys-dir>/<short-id>.pub.json
skilllocks add registry:demo-changelog@0.1.0 --registry ../v050-registry
skilllocks verify --require-signature
skilllocks test --strict
skilllocks upgrade --check
skilllocks mirror ../v050-registry --out ../v050-mirror
skilllocks registry info ../v050-mirror --json
```

Note: `registry build --key` directly re-signs every release entry with the given private key, so you do not need to run `sign` in the publisher project first; consumers need to `trust add` the corresponding public key. After completing the smoke tests above, confirm that `dist-tags.latest` is `0.5.0`, that the `integrity` from `npm view` matches the hash of the downloaded tarball, and that the `registry info` output includes `demo-changelog@0.1.0`.

## 4. Create the GitHub Release

```bash
gh release create v0.5.0 --title "skilllocks v0.5.0" --notes-file docs/RELEASE-NOTES-v0.5.0.md --verify-tag
```

Or create a new tag `v0.5.0` on the repository's Releases page and paste the contents of `docs/RELEASE-NOTES-v0.5.0.md` into the body. After creation, confirm that the commit the tag points to matches `main`.

## 5. Backfill Documentation After Release

- Change the status at the top of this file to indicate that v0.5.0 has been released, and record the GitHub Release link, commit, CI run, npm stage id, `latest`, `integrity`, `shasum`, and smoke-test results; commit and push the documentation update.
- Confirm that the README status line and installation instructions reflect the actually published version (the README on the npm page is a snapshot from the tarball at publish time; later fixes to the README in this repository are not automatically written back to the npm page, so publish a patch version if necessary).
- Review the repository homepage, npm page, and Release; send the link to seed users and discussion channels (copy in `docs/LAUNCH.md`).
- Collect feedback in Issues / Discussions:
  1. Run `skilllocks audit --json` and `skilllocks upgrade --check` on real skills, and paste the sanitized false-positive/false-negative context;
  2. v0.5 static registry: Where would you place a registry (Pages/object storage/internal Nginx), and what publishing or retraction capabilities are missing?
  3. Do `mirror --all` / the offline cache meet your intranet and CI needs, and is the `--registry` override convenient?
  4. Which capability is most needed next: index rollback protection/transparency log, retraction mechanism, multi-registry federation, automatic client discovery, or LLM-as-judge adaptation?

## 6. Rollback

- npm: Within 72 hours, you can run `npm unpublish skilllocks@0.5.0` under npm's current policy; a safer option is `npm deprecate skilllocks@0.5.0 "use 0.4.0"` and publish a patch release (do not reuse the same version number in semantic versioning).
- GitHub: On the Releases page, mark `v0.5.0` as a prerelease or delete the tag; for code rollback, use `git revert <commit>` and push a new commit; do not force-push an already released commit. If the Release has not yet been created, you can delete the just-pushed tag and Release and then re-tag (only if the release has not yet spread).
- Within user projects: `skilllocks rollback <name>` returns to the previous snapshot; history is in `.skilllocks/history/`, and do not manually delete the history directory currently in use. Policy/plugin files belong to the user's repository; rolling back a skill does not automatically roll them back.
- Signing: v0.5 does not change the v0.3 signature format; removing a problematic public key from `skilllocks.trust.json` (`skilllocks trust remove <keyId|prefix>`) immediately makes old signatures untrusted, but does not retroactively block already applied content; if a private key is leaked, remove the public key, generate a new key, and re-sign/republish. Static registry retraction has no protocol-level mechanism; you can only disable/replace the hosted index or publish a new version and notify consumers (already installed content is protected by local lock verification).
