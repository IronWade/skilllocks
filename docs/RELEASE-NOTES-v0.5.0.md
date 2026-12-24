# skilllocks v0.5.0

English | [简体中文](RELEASE-NOTES-v0.5.0_zh.md)

**Static registries, offline mirrors, and ETag caching for Agent Skills supply chains.**

v0.5 moves skilllocks from "lock and sign what you already have" to a small, open distribution layer you can host anywhere: a static read-only registry that is just `index.json` + `packages/`, with optional per-entry Ed25519 signatures, ETag caching for CI, and a one-command mirror for air-gapped or on-prem environments.

## Highlights

- **`skilllocks registry build`** — publish locked, verified skills from a project as a static registry (`index.json` + `packages/<name>/<version>/`). Versions are immutable: same version + same content is idempotent; same version + different content fails. `--append` adds new versions without rewriting old ones. Optional `--key` re-signs entries with an Ed25519 key.
- **`skilllocks registry info`** — inspect a registry by HTTP(S) URL, `file://` URL, or local directory. HTTP reads use ETag/If-None-Match caching under `.skilllocks/cache/`; `--offline` uses only cached data, `--no-cache` bypasses the cache.
- **Registry sources in `add` and `upgrade`** — `skilllocks add registry:<name>[@version] --registry <url|dir>` installs a locked version; `upgrade` follows the registry recorded in the lockfile by default and accepts `--registry` to override. Versions are exact, not semver ranges.
- **Signed entries, same trust model as v0.3** — registry entries reuse the `skilllocks-signature-v1` payload and your project's `skilllocks.trust.json`. A signed entry with a bad signature or a key not in the consumer's trust store fails closed at add time; unsigned entries remain allowed unless you enforce `--require-signature` or `requireSignature` in policy.
- **`skilllocks mirror <url|dir> --out <dir>`** — copy a registry to a self-contained local static registry for offline or on-prem use. Only latest versions by default; `--all` mirrors every version; `--force` overwrites a non-empty target.
- **More tests** — 23 end-to-end tests (3 new for v0.5), CI runs lint + tests + CLI smoke on Node 20/22/24.

## Security notes

- Signatures are per **entry**, not per index. Replacing the hosted index can remove or omit entries; pin registry URLs and trust keys through a separate trusted channel.
- `registry build --key` signs entries with the supplied private key directly. It does not prove who operates the registry.
- Signatures do not replace audit, evaluation, or sandboxing. `skilllocks audit` remains heuristic and read-only.
- Keep private keys out of repositories and CI logs. Pass `--key <file>` explicitly; `keygen` writes private keys with `0600` where supported.
- There is no hosted service, account system, search, revocation list, transparency log, semver range resolution, or multi-registry federation in this release.

## Upgrading

```bash
npm install -g skilllocks@latest
skilllocks --version   # 0.5.0
```

Existing lockfiles and workflows keep working unchanged. See the "Static read-only registry and offline mirror (v0.5)" section in [README](../README.md#static-read-only-registry-and-offline-mirror-v05) and the full protocol in [docs/PRD.md](PRD.md) §5.4.

## Thanks

Built in the open at <https://github.com/IronWade/skilllocks>. Issues and real-world audit false-positive reports are welcome.
