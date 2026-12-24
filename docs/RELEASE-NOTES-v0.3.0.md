# skilllocks v0.3.0

English | [简体中文](RELEASE-NOTES-v0.3.0_zh.md)

Release date: 2026-12-24

Publisher signatures and trust roots: bind lock entries to public keys explicitly trusted by the project using Ed25519.

## Highlights

- `skilllocks keygen [--out <dir>] [--force] [--json]`: generates an Ed25519 publisher key pair, stored by default in `~/.skilllocks/keys` (overridable with `SKILLLOCKS_KEY_HOME`). The private key is written as a PKCS8 PEM with `0600` permissions (`<first 16 chars of keyId>.key`), and the public key descriptor is `<first 16 chars of keyId>.pub.json`; `keyId` is the SHA-256 of the SPKI DER public key. If a file with the same name already exists, it errors by default; only `--force` overwrites.
- `skilllocks sign [name...] [--key <file>] [--json]`: writes an optional `signature` lock field for a locked skill that passes `verify`. The signature algorithm is Ed25519, format `skilllocks-signature-v1`; the signed payload is the UTF-8 bytes of the canonical JSON `{format, name, version, integrity, files}` (`files` sorted by path). `sign` does not automatically trust the public key; it refuses to sign when the installed content has any modification, missing file, or extra file.
- `skilllocks trust list/add/remove`: maintains the project-level `skilllocks.trust.json` (`trustVersion: 1`; public keys are indexed by `keyId` and matched exactly on `algorithm + publicKey`). `trust add` validates the public key format and keyId consistency, but **does not verify the publisher's real identity**; committing the trust file to the repository and reviewing it in PRs is recommended.
- `skilllocks verify --require-signature` and `skilllocks test --require-signature`: require every locked skill to have a valid signature trusted by the current project.
- Compatible and fail-closed: by default `verify`/`test` still allow unsigned skills (`test` shows `unsigned; not required`); however, if an entry **carries a signature that is cryptographically invalid** (`signature-invalid`) or **the signing public key is not in the trust store** (`untrusted-key`), it fails by default.
- Signature semantics for upgrade and rollback: when the candidate's content payload is identical to the current one (for example, only `source.commit` changed), the original signature is kept; once the content payload changes, `upgrade --check` reports `signatureCleared: true` and prompts for re-signing, and `upgrade --apply` does not carry over the old signature. `rollback` also restores the original signature from the historical lock entry; re-signing makes `--require-signature` pass again.
- The composite GitHub Action gains a `require-signature` input (default `false`), so signatures can be enforced directly in CI.
- Lockfiles remain `lockfileVersion: 1`, with `signature` as an optional field; unsigned v0.1/v0.2 lockfiles need no migration.

## Quick start

```bash
npm install -g skilllocks@0.3.0
skilllocks init
skilllocks add /path/to/skilllocks/examples/demo-skill

# 1. Generate a publisher key pair (prints keyId, private key path, public key path)
skilllocks keygen

# 2. Sign locked skills that verify cleanly
skilllocks sign

# 3. After verifying the public key fingerprint through an independent trusted channel, add it to the project trust store
skilllocks trust add ~/.skilllocks/keys/<key-id>.pub.json --label "my-release-key"

# 4. Enforce trusted signatures locally/in CI
skilllocks verify --require-signature
skilllocks test --strict --require-signature

# View and remove trusted public keys
skilllocks trust list
skilllocks trust list --json
skilllocks trust remove <keyId|unique prefix>
```

Sign specific skills or with a specific key:

```bash
skilllocks sign my-skill another-skill --key ~/.skilllocks/keys/<key-id>.key --json
```

Upgrade, rollback, and re-sign:

```bash
skilllocks upgrade --check my-skill           # show diff and audit delta; prompts for re-signing when content changes
skilllocks upgrade --apply --yes my-skill     # old signature is cleared when content changes
skilllocks sign my-skill                      # re-sign with the new content payload
skilllocks verify --require-signature
skilllocks rollback my-skill                  # restore the old snapshot and old signature
skilllocks test --strict --require-signature
```

Using the composite Action in CI:

```yaml
- uses: actions/checkout@v4
- uses: IronWade/skilllocks@v0.3.0
  with:
    cwd: .
    strict: true
    require-signature: true
```

## Signature and trust semantics

- **What is signed**: `{format: "skilllocks-signature-v1", name, version, integrity, files}`, where `files` is the lock entry's per-file hashes, canonically serialized after sorting by path. `source`, `description`, `auditAllow`, and `signedAt` are not part of the payload: an `allow` that accepts a false positive does not invalidate the signature, whereas any change to content, version, or file hashes invalidates the old signature.
- **Whom to trust**: `sign` only writes the signature into the lock entry; that does not make it trusted. An entry is shown as trusted only when `skilllocks.trust.json` contains a public key with the same `keyId`, `algorithm: "ed25519"`, and an exactly matching `publicKey`. Signed but untrusted fails in default `verify` (`untrusted-key`).
- **Default vs. enforced**: unsigned entries pass compatibly in default `verify`/`test`; `--require-signature` makes unsigned entries fail with `unsigned`. `verify --json` outputs `signature: {signed, valid, trusted, keyId}` for each locked skill.
- **JSON example** (`signature` lives inside the lock entry):

```json
"signature": {
  "format": "skilllocks-signature-v1",
  "algorithm": "ed25519",
  "keyId": "sha256:<64-hex>",
  "publicKey": "<base64 SPKI DER>",
  "signature": "<Ed25519 signature, base64>",
  "signedAt": "2026-12-24T00:00:00.000Z"
}
```

- **Upgrade/rollback**: when the candidate payload is unchanged, the original signature is kept; when the payload changes, the old signature is cleared, and the old publisher signature is never carried over to new content. Rollback restores the old signature and the old `auditAllow` along with the lock entry.
- **Protect private keys**: private keys are unencrypted PEM; `0600` permissions are only filesystem-level protection. Do not commit private keys to repositories, post them in CI logs, or upload them with artifacts. Signing private keys should live in the local key directory or in CI secrets.
- **Trust root lives in the project repository**: `skilllocks.trust.json` should be committed and reviewed like code; if an attacker can rewrite both the lockfile and the trust store, local verification cannot protect you. Independently verify the public key fingerprint (`keyId`) through the release page, GitHub Release, or offline channels before running `trust add`.

## Upgrading from v0.2.0

- No lockfile migration is needed after upgrading the package: `lockfileVersion` is still `1`, and existing unsigned lock entries continue to pass `verify`/`test` by default.
- For new projects or projects that need provenance guarantees: `keygen → sign → verify the public key through an independent channel → trust add → --require-signature`.
- When signing an existing v0.2 project for the first time, confirm `verify` is clean before running `sign`; do not `trust add` an unreviewed public key directly.
- Action usage remains compatible; set `require-signature: true` to enforce signatures. If all team projects should require signatures, use `--require-signature` both locally and in CI.
- `allow` semantics are the same as v0.2; it does not affect signature validity and is not inherited after upgrades/replacements.

## Verification

- 17 end-to-end tests in total; on this machine's current sandbox, 16 pass + 1 skipped (only the git-source transport case "local git clone transport is unavailable in this sandbox" is skipped automatically because the environment cannot start MSYS git pipes; a normal development machine/CI should run all 17).
- v0.3 adds 3 cases:
  - `v0.3 Ed25519 signing, trust store, and tamper detection`: keygen, sign, untrusted rejected by default, trust add/list, enforcement passes, modifying `lock.version` triggers `signature-invalid`, removing trust yields `untrusted-key`;
  - `v0.3 unsigned policy and sign refuses tampered skills`: unsigned allowed by default, `--require-signature` rejects unsigned, `sign` refuses after the installed content is tampered and writes no signature, corrupted trust/keys error;
  - `v0.3 upgrade clears signatures on content changes and rollback restores them`: after a content change, `upgrade --check` reports `signatureCleared`, apply clears the old signature and the enforced check fails, re-signing restores passing, rollback restores the old version and old signature.
- `npm run lint` passes (including `node --check src/lib/sign.js`); manually verified `keygen`/`sign`/`trust`/`verify --require-signature`/`--version` output.
- The previous 14 v0.1/v0.2 cases continue to cover lockfiles, auditing, evals, diff, history/rollback, allow, and git source behavior; see [AUDIT-REPORT.md](AUDIT-REPORT.md) for the audit calibration report on 20 real community skills.

## Known limitations

- `audit` remains heuristic evidence, not a sandbox or verdict; it can be bypassed by rewriting, translation, or encoding, and Chinese coverage is limited; signatures do not change that and do not replace auditing, evaluation, or sandboxed execution.
- A signature only proves that the holder of the corresponding private key endorses the `name/version/integrity/files` payload; it **does not prove the publisher's real identity or that the content is safe**; there is no identity registry, trust discovery, revocation list, transparency log/trusted timestamp, key rotation protocol, or multi-party threshold signature.
- Removing a public key from the trust store makes old signatures untrusted, but does not retroactively block content already applied; after a private key leak, remove the corresponding public key, generate a new key, and re-sign/republish.
- Private keys are unencrypted PKCS8 PEM (`0600` permissions); the user is responsible for private key security and for independently verifying public key fingerprints.
- Unsigned skills are still allowed by default; explicitly use `--require-signature` or the Action's `require-signature: true` when signatures must be enforced.
- `upgrade` only re-resolves the git/local source recorded in the lockfile; it does not discover remote versions, follow upstream automatically, or run evals; signatures are verified locally only and provide no publisher identity registry.
- History snapshots live only in local `.skilllocks/history/<name>/`, are not written to the lockfile, and are not synced with the repository; a clean CI checkout has no local history to roll back.
- Hidden instructions in binaries/images/PDFs are not parsed; text over 1.5 MB is not audited; binary files or files over 3000 lines show diff metadata only.
- Attackers who can rewrite the lockfile, trust store, and skill content simultaneously are not constrained by local verification.

## License

Apache-2.0
