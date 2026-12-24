import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  LOCKFILE,
  SKILLS_DIR,
  emptyLock,
  loadLock,
  lockPath,
  resolveRoot,
  saveLock,
  skillsDir,
  sortedSkillEntries,
  stateDir,
} from './lib/lock.js';
import {
  assertValidName,
  buildLockEntry,
  materializeSource,
  readSkillMeta,
  validatePayload,
} from './lib/skill.js';
import { applyAllowlist, auditSkill, buildAllowEntry, summarize } from './lib/audit.js';
import { auditFails, loadPolicyContext, severityFails } from './lib/policy.js';
import {
  buildSarif,
  sarifResultFromFinding,
  sarifResultsFromProblems,
  sarifResultsFromVerify,
  writeSarif,
} from './lib/sarif.js';
import { verifyLock, verifySkillDir } from './lib/verify.js';
import {
  ensureSnapshotForCurrent,
  loadHistory,
  recordSnapshot,
  rollbackSkill,
  swapSkillDir,
} from './lib/history.js';
import { prepareUpgrade } from './lib/upgrade.js';
import {
  buildRegistry,
  materializeRegistrySkill,
  mirrorRegistry,
  parseRegistrySpec,
  readRegistryInfo,
  resolveCacheDir,
} from './lib/registry.js';
import {
  TRUSTFILE,
  TRUST_VERSION,
  addTrustedKey,
  findDefaultPrivateKey,
  generateKeypair,
  keyHome,
  listTrustedKeys,
  loadPrivateKey,
  loadTrust,
  removeTrustedKey,
  shortKeyId,
  signEntry,
  trustPath,
  verifyEntrySignature,
} from './lib/sign.js';

const VERSION = JSON.parse(
  fs.readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')
).version;

const VALUE_FLAGS = new Set([
  'path',
  'name',
  'ref',
  'cwd',
  'timeout',
  'reason',
  'to',
  'key',
  'out',
  'label',
  'policy',
  'sarif',
  'registry',
  'cache-dir',
]);

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        if (VALUE_FLAGS.has(key)) {
          const value = argv[++i];
          if (value === undefined) throw new Error(`--${key} needs a value`);
          flags[key] = value;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function usage() {
  return `skilllocks ${VERSION} — supply-chain tooling for Agent Skills

Usage:
  skilllocks init
  skilllocks add <git-url|dir> [--path <subdir>] [--name <name>] [--ref <git-ref>] [--force]
  skilllocks add registry:<skill>[@<version>] --registry <url|dir> [--force] [--offline]
  skilllocks list
  skilllocks verify [--require-signature] [--policy <file>] [--sarif <file>] [--json]
  skilllocks audit [name...] [--strict] [--policy <file>] [--sarif <file>] [--json]
  skilllocks allow <skill> <rule> <file:line> --reason <why>
  skilllocks allow --list [name...] [--json]
  skilllocks upgrade [name...] [--check | --apply --yes] [--strict] [--accept-risk] [--policy <file>] [--registry <url|dir>] [--offline] [--sarif <file>] [--json]
  skilllocks history [name...] [--json]
  skilllocks rollback <name> [--to <snapshot>] [--json]
  skilllocks test [name...] [--strict] [--require-signature] [--timeout <ms>] [--policy <file>] [--sarif <file>]
  skilllocks keygen [--out <dir>] [--force] [--json]
  skilllocks sign [name...] [--key <private-key-file>] [--json]
  skilllocks trust [list] [--json]
  skilllocks trust add <public-key.json> [--label <name>] [--json]
  skilllocks trust remove <keyId|prefix> [--json]
  skilllocks policy [--policy <file>] [--strict] [--json]
  skilllocks registry build [project-dir] --out <dir> [--name <name>] [--append] [--key <file>] [--json]
  skilllocks registry info <url|dir> [--offline] [--cache-dir <dir>] [--json]
  skilllocks mirror <url|dir> --out <dir> [--all] [--force] [--offline] [--cache-dir <dir>] [--json]

Global options:
  --cwd <dir>      project root (default: current directory)
  -h, --help       show help
  -v, --version    show version

Files:
  skills.lock.json        lockfile: version, source, integrity, per-file hashes, signatures
  skills/<name>/          installed skill packages
  .skilllocks/             staging, snapshots and rollback history
  .skilllocks/cache/       registry index metadata and content-addressed package blobs
  skilllocks.trust.json   trusted publisher public keys (commit and review this file)
  skilllocks.policy.json  optional team gate: failOn, requireSignature, disabledRules, ruleSeverities, plugins

Commands:
  init      create skills.lock.json and skills/
  add       copy a skill into skills/ and lock its exact file hashes (git, local, or registry:<skill>)
  list      list locked skills
  verify    fail if any locked file is missing, modified, extra, locked signature is
            invalid/untrusted, or unlocked
  audit     heuristic scan for prompt injection, exfiltration, dangerous commands, secrets
  allow     acknowledge one specific audit finding, bound to the locked hash
  upgrade   check for upstream changes (git/local/registry), show diff + audit delta, optionally apply
  history   list recorded snapshots for locked skills
  rollback  restore a clean previous snapshot (default: the one before current)
  test      run verify + signature + frontmatter checks + audit + optional evals
  keygen    generate an Ed25519 signing keypair (private key under ~/.skilllocks/keys)
  sign      sign locked skills whose files verify; trust is managed separately
  trust     list, add, or remove publisher public keys in skilllocks.trust.json
  policy    validate and show the effective team policy, audit plugins, and rule severities
  registry  build a static read-only registry from locked skills, or inspect one
  mirror    download a registry (latest versions by default) into a local static registry for offline use

Signature options:
  --require-signature  reject unsigned skills in verify and test
  --key <file>         private key for sign (default: the only key in ~/.skilllocks/keys)
                       or for registry build (re-sign every published entry)

Policy and reporting options:
  --policy <file>      team policy file (default: skilllocks.policy.json in the project root)
  --sarif <file>       also write a SARIF 2.1.0 report (verify, audit, test, upgrade)

Registry options:
  --registry <url|dir>  static registry base (index.json) or mirror directory
  --cache-dir <dir>     registry cache directory (default: .skilllocks/cache, or $SKILLLOCKS_CACHE_DIR)
  --offline             use only the cached index and blobs; never touch the network
  --no-cache            do not read or write the registry cache (online only)
`;
}

function projectRoot(flags) {
  return resolveRoot(flags.cwd);
}

function registryCacheDir(root, flags) {
  return resolveCacheDir(root, flags['cache-dir']);
}

function sourceLabel(source) {
  if (!source) return 'unknown';
  if (source.type === 'registry') {
    return `registry:${source.skill}@${source.version}`;
  }
  if (source.type === 'git') {
    const sub = source.path && source.path !== '.' ? `#${source.path}` : '';
    return `${source.url}${sub}@${String(source.commit || '').slice(0, 7)}`;
  }
  return `local:${source.path}`;
}

function printTable(rows, headers) {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => String(r[i]).length))
  );
  const line = (r) => r.map((c, i) => String(c).padEnd(widths[i])).join('  ').trimEnd();
  console.log(line(headers));
  console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const row of rows) console.log(line(row));
}

function cmdInit(root) {
  fs.mkdirSync(root, { recursive: true });
  const existed = fs.existsSync(lockPath(root));
  if (!existed) saveLock(root, emptyLock());
  fs.mkdirSync(skillsDir(root), { recursive: true });
  console.log(existed ? `${LOCKFILE} already exists` : `initialized ${LOCKFILE} and ${SKILLS_DIR}/`);
  return 0;
}

async function cmdAdd(root, positional, flags) {
  const sourceArg = positional[0];
  if (!sourceArg) {
    throw new Error(
      'usage: skilllocks add <git-url|dir|registry:<skill>[@<version>]> [--path <subdir>] [--name <name>] [--ref <git-ref>] [--registry <url|dir>] [--force]'
    );
  }
  const lockExisted = fs.existsSync(lockPath(root));
  const lock = loadLock(root);
  const registrySpec = parseRegistrySpec(sourceArg);
  let materialized;
  if (registrySpec) {
    if (!flags.registry) {
      throw new Error('registry: sources need --registry <url|dir>');
    }
    if (flags.path || flags.ref) {
      throw new Error('--path and --ref cannot be used with registry: sources');
    }
    materialized = await materializeRegistrySkill(root, {
      registry: flags.registry,
      skill: registrySpec.skill,
      version: registrySpec.version,
      cacheDir: registryCacheDir(root, flags),
      offline: !!flags.offline,
      cache: !flags['no-cache'],
      trust: loadTrust(root),
    });
  } else {
    materialized = materializeSource(root, sourceArg, {
      path: flags.path,
      ref: flags.ref,
    });
  }
  try {
    const meta = readSkillMeta(materialized.dir);
    if (registrySpec && flags.name && flags.name !== meta.name) {
      throw new Error(`--name cannot rename registry skill "${meta.name}"`);
    }
    const name = String(registrySpec ? meta.name : flags.name || meta.name || '').trim();
    assertValidName(name);
    if (lock.skills[name] && !flags.force) {
      throw new Error(`skill "${name}" is already locked; use --force to replace it`);
    }
    const target = path.join(skillsDir(root), name);
    if (fs.existsSync(target) && !flags.force && !lock.skills[name]) {
      throw new Error(`skills/${name} already exists but is not locked; use --force to overwrite`);
    }
    if (path.resolve(materialized.dir) === path.resolve(target)) {
      throw new Error('source and destination are the same directory');
    }
    validatePayload(materialized.dir);

    const oldEntry = lock.skills[name] || null;
    const hadExisting = fs.existsSync(target);
    let priorSnapshot = null;
    if (hadExisting && oldEntry) {
      const oldProblems = verifySkillDir(target, oldEntry);
      if (oldProblems.length === 0) {
        priorSnapshot = ensureSnapshotForCurrent(root, name, oldEntry, target, 'pre-replace');
      } else {
        const details = oldProblems
          .map((p) => `${p.type}${p.file ? `: ${p.file}` : ''}`)
          .join(', ');
        console.warn(
          `warning: "${name}" has local modifications or is incomplete (${details}); --force will overwrite it and these changes are not saved to history`
        );
      }
    }

    const { entry } = buildLockEntry(materialized.dir, materialized.source);
    if (materialized.indexEntry) {
      if (
        entry.integrity !== materialized.indexEntry.integrity ||
        entry.version !== materialized.indexEntry.version
      ) {
        throw new Error(`registry entry ${name}@${materialized.indexEntry.version} does not match the downloaded payload`);
      }
      if (materialized.signature) entry.signature = materialized.signature;
    }
    swapSkillDir(root, name, materialized.dir);
    lock.skills[name] = entry;
    if (!lockExisted) fs.mkdirSync(skillsDir(root), { recursive: true });
    saveLock(root, lock);
    recordSnapshot(root, name, entry, target, hadExisting ? 'replace' : 'add');
    console.log(
      `added ${name}@${entry.version} (${Object.keys(entry.files).length} files, ${entry.integrity.slice(0, 19)}…)`
    );
    console.log(`  source: ${sourceLabel(materialized.source)}`);
    if (priorSnapshot) {
      console.log(`  previous state saved as ${priorSnapshot.id} (rollback: skilllocks rollback ${name} --to ${priorSnapshot.id})`);
    }
    return 0;
  } finally {
    materialized.cleanup();
  }
}

function cmdList(root) {
  const lock = loadLock(root);
  const entries = sortedSkillEntries(lock);
  if (entries.length === 0) {
    console.log('no skills locked; run `skilllocks add <source>` first');
    return 0;
  }
  const rows = entries.map(([name, e]) => [
    name,
    e.version || '0.0.0',
    Object.keys(e.files || {}).length,
    e.integrity ? `${e.integrity.slice(0, 14)}…` : '-',
    sourceLabel(e.source),
  ]);
  printTable(rows, ['NAME', 'VERSION', 'FILES', 'INTEGRITY', 'SOURCE']);
  return 0;
}

async function cmdVerify(root, flags) {
  const ctx = await loadPolicyContext(root, flags);
  const lock = loadLock(root);
  const report = verifyLock(root, lock, {
    requireSignature: ctx.requireSignature,
  });
  if (flags.sarif) {
    writeSarif(
      flags.sarif,
      buildSarif({ version: VERSION, results: sarifResultsFromVerify(report), ok: report.ok })
    );
  }
  if (flags.json) {
    console.log(JSON.stringify(report, null, 2));
    return report.ok ? 0 : 1;
  }
  if (report.skills.length === 0) {
    console.log('nothing to verify');
    return 0;
  }
  for (const r of report.skills) {
    if (r.problems.length === 0) {
      const signed =
        r.signature && r.signature.signed && r.signature.valid && r.signature.trusted
          ? ` (signed: ${shortKeyId(r.signature.keyId)})`
          : '';
      console.log(`OK   ${r.name}${signed}`);
    } else {
      console.log(`FAIL ${r.name}`);
      for (const p of r.problems) {
        console.log(`     ${p.type}: ${p.file ? `${p.file} — ` : ''}${p.message}`);
      }
    }
  }
  const failed = report.skills.filter((r) => r.problems.length > 0).length;
  console.log(`\n${report.skills.length - failed}/${report.skills.length} skills verified`);
  return report.ok ? 0 : 1;
}

function cmdKeygen(flags) {
  const outDir = flags.out ? path.resolve(flags.out) : keyHome();
  const info = generateKeypair({ outDir, force: !!flags.force });
  if (flags.json) {
    console.log(JSON.stringify({ ok: true, ...info }, null, 2));
    return 0;
  }
  console.log(`generated ${info.algorithm} keypair`);
  console.log(`  keyId:       ${info.keyId}`);
  console.log(`  private key: ${info.privateKeyPath} (keep secret)`);
  console.log(`  public key:  ${info.publicKeyPath}`);
  console.log('');
  console.log(`Next: sign a verified locked skill with \`skilllocks sign <skill> --key "${info.privateKeyPath}"\``);
  console.log(`      then trust the public key with \`skilllocks trust add "${info.publicKeyPath}" --label "<who>"\``);
  return 0;
}

function cmdSign(root, positional, flags) {
  const lock = loadLock(root);
  const names = positional.length ? positional : Object.keys(lock.skills).sort();
  if (names.length === 0) {
    console.log('no skills locked; run `skilllocks add <source>` first');
    return 0;
  }
  for (const name of names) {
    if (!(name in lock.skills)) throw new Error(`unknown skill: ${name}`);
  }
  const keyPath = flags.key ? path.resolve(flags.key) : findDefaultPrivateKey();
  const key = loadPrivateKey(keyPath);
  const signed = [];
  for (const name of names) {
    const entry = lock.skills[name];
    const dir = path.join(skillsDir(root), name);
    const problems = verifySkillDir(dir, entry);
    if (problems.length > 0) {
      const details = problems
        .map((p) => `${p.type}${p.file ? `: ${p.file}` : ''}`)
        .join(', ');
      throw new Error(`cannot sign "${name}": locked files do not verify (${details})`);
    }
    entry.signature = signEntry(name, entry, key);
    signed.push(name);
  }
  saveLock(root, lock);
  for (const name of signed) {
    ensureSnapshotForCurrent(root, name, lock.skills[name], path.join(skillsDir(root), name), 'sign');
  }
  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          keyId: key.keyId,
          signed,
          signatures: signed.map((name) => ({
            name,
            signedAt: lock.skills[name].signature.signedAt,
          })),
        },
        null,
        2
      )
    );
    return 0;
  }
  console.log(`signed ${signed.length} skill${signed.length === 1 ? '' : 's'} with ${key.keyId}`);
  for (const name of signed) console.log(`  ${name}  (ed25519, ${shortKeyId(key.keyId)})`);
  console.log('');
  console.log(
    'Trust is separate: review the public key, then run `skilllocks trust add <public-key-file> --label "<publisher>"`.'
  );
  return 0;
}

function cmdTrust(root, positional, flags) {
  const action = positional[0] || 'list';
  if (action === 'list') {
    const keys = listTrustedKeys(root);
    if (flags.json) {
      console.log(JSON.stringify({ trustVersion: TRUST_VERSION, keys }, null, 2));
      return 0;
    }
    if (keys.length === 0) {
      console.log(`no trusted keys in ${TRUSTFILE}`);
      return 0;
    }
    printTable(
      keys.map((k) => [k.keyId, k.label || '-', k.algorithm, k.addedAt || '-']),
      ['KEYID', 'LABEL', 'ALGORITHM', 'ADDED']
    );
    return 0;
  }
  if (action === 'add') {
    const file = positional[1];
    if (!file || positional.length !== 2) {
      throw new Error('usage: skilllocks trust add <public-key.json> [--label <name>]');
    }
    const result = addTrustedKey(root, file, { label: flags.label });
    if (flags.json) {
      console.log(JSON.stringify({ ok: true, ...result, file: TRUSTFILE }, null, 2));
      return 0;
    }
    console.log(`${result.added ? 'trusted' : 'already trusted'}: ${result.keyId}${result.label ? ` (${result.label})` : ''}`);
    console.log(`  trust store: ${trustPath(root)}`);
    console.log('  review and commit skilllocks.trust.json like code; anyone who can edit it can change trust');
    return 0;
  }
  if (action === 'remove') {
    const id = positional[1];
    if (!id || positional.length !== 2) {
      throw new Error('usage: skilllocks trust remove <keyId|prefix>');
    }
    const removed = removeTrustedKey(root, id);
    if (flags.json) {
      console.log(JSON.stringify({ ok: true, removed }, null, 2));
      return 0;
    }
    console.log(`removed trusted key: ${removed}`);
    return 0;
  }
  throw new Error('usage: skilllocks trust [list] | trust add <public-key.json> | trust remove <keyId|prefix>');
}

async function cmdAudit(root, positional, flags) {
  const ctx = await loadPolicyContext(root, flags);
  const lock = loadLock(root);
  const names = positional.length ? positional : Object.keys(lock.skills).sort();
  if (names.length === 0) {
    if (flags.sarif) {
      writeSarif(flags.sarif, buildSarif({ version: VERSION, results: [], ok: true }));
    }
    console.log('no skills locked; run `skilllocks add <source>` first');
    return 0;
  }
  for (const name of names) {
    if (!(name in lock.skills)) throw new Error(`unknown skill: ${name}`);
  }
  const findings = [];
  const allowed = [];
  for (const name of names) {
    const dir = path.join(skillsDir(root), name);
    const result = applyAllowlist(auditSkill(name, dir, { rules: ctx.rules }), lock.skills[name]);
    findings.push(...result.findings);
    allowed.push(...result.allowed);
  }
  const counts = summarize(findings);
  const fail = auditFails(counts, ctx.failOn);
  if (flags.sarif) {
    writeSarif(
      flags.sarif,
      buildSarif({
        version: VERSION,
        results: findings.map(sarifResultFromFinding),
        ok: !fail,
      })
    );
  }
  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          ok: !fail,
          failOn: ctx.failOn,
          policy: ctx.file ? path.basename(ctx.file) : null,
          counts,
          findings,
          allowedCount: allowed.length,
          allowed,
        },
        null,
        2
      )
    );
  } else {
    for (const f of findings) {
      const loc = f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : '-';
      console.log(`${f.severity.toUpperCase().padEnd(6)} ${f.skill} ${loc} [${f.rule}] ${f.message}`);
      if (f.snippet) console.log(`       ${f.snippet}`);
    }
    if (findings.length) console.log('');
    if (allowed.length) {
      console.log(`allowed: ${allowed.length} finding(s) acknowledged in ${LOCKFILE}`);
      for (const f of allowed) {
        const loc = f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : '-';
        console.log(
          `  ALLOWED ${f.skill} ${loc} [${f.rule}] — ${f.allowedBy.reason} (locked ${String(f.allowedBy.skillIntegrity).slice(0, 19)}…)`
        );
      }
      console.log('');
    }
    console.log(
      `audit: ${counts.high} high, ${counts.medium} medium, ${counts.low} low, ${counts.info} info` +
        (allowed.length ? ` (+${allowed.length} allowed)` : '')
    );
    if (findings.length === 0) console.log('no unallowed findings');
  }
  return fail ? 1 : 0;
}

function evaluateSkill(root, name, entry, flags, trust, ctx) {
  const dir = path.join(skillsDir(root), name);
  const checks = [];
  const sarifResults = [];
  const add = (ok, label, details = []) => checks.push({ ok, label, details });
  const captureProblems = (problems) => {
    sarifResults.push(...sarifResultsFromProblems(name, problems));
  };

  const ownProblems = verifySkillDir(dir, entry);
  captureProblems(ownProblems);
  add(
    ownProblems.length === 0,
    'verify file hashes',
    ownProblems.map((p) => `${p.type}${p.file ? `: ${p.file}` : ''} — ${p.message}`)
  );

  const signature = verifyEntrySignature(name, entry, trust, {
    requireSignature: ctx.requireSignature,
  });
  captureProblems(signature.problems);
  if (!signature.signed) {
    const required = ctx.requireSignature;
    add(
      !required,
      required ? 'signature (required: unsigned)' : 'signature (unsigned; not required)',
      signature.problems.map((p) => p.message)
    );
  } else {
    const ok = signature.problems.length === 0;
    const label = ok
      ? `signature (ed25519 trusted ${shortKeyId(signature.keyId)})`
      : `signature (${signature.valid ? 'valid but untrusted' : 'invalid'})`;
    add(
      ok,
      label,
      signature.problems.map((p) => `${p.type} — ${p.message}`)
    );
  }

  let meta = null;
  let metaProblems = [];
  try {
    meta = readSkillMeta(dir);
    if (!meta.hasFrontmatter) metaProblems.push('missing YAML frontmatter');
    if (!meta.name) metaProblems.push('missing "name"');
    if (!meta.description) metaProblems.push('missing "description"');
    try {
      if (meta.name) assertValidName(meta.name);
    } catch (err) {
      metaProblems.push(err.message);
    }
  } catch (err) {
    metaProblems.push(err.message);
  }
  add(metaProblems.length === 0, 'SKILL.md frontmatter', metaProblems);
  for (const message of metaProblems) {
    sarifResults.push({
      ruleId: 'TEST-FRONTMATTER',
      severity: 'medium',
      message,
      skill: name,
      file: 'SKILL.md',
      line: null,
      snippet: null,
    });
  }

  const { findings, allowed } = applyAllowlist(
    auditSkill(name, dir, { rules: ctx.rules }),
    entry
  );
  const counts = summarize(findings);
  const auditGateFails = auditFails(counts, ctx.failOn);
  sarifResults.push(...findings.map(sarifResultFromFinding));
  add(
    !auditGateFails,
    `audit (${counts.high} high, ${counts.medium} medium${allowed.length ? `, ${allowed.length} allowed` : ''})`,
    findings
      .filter((f) => severityFails(f.severity, ctx.failOn))
      .map((f) => `${f.rule}${f.file ? ` ${f.file}:${f.line || ''}` : ''} — ${f.message}`)
  );

  const runner = ['evals/run.mjs', 'evals/run.js', 'evals/run.cjs']
    .map((rel) => path.join(dir, rel))
    .find((p) => fs.existsSync(p));
  if (!runner) {
    add(true, 'eval runner (skipped: no evals/run.{mjs,js,cjs})');
  } else {
    const timeout = Math.max(1000, Number(flags.timeout) || 60000);
    const rel = path.relative(dir, runner).split(path.sep).join('/');
    // Inherit stdio so long-running evals stream live and work in restricted
    // environments where piped child stdio is unavailable. The eval runs in a
    // separate process: skill code never executes inside the skilllocks process.
    const res = spawnSync(process.execPath, [runner], {
      cwd: dir,
      env: { ...process.env, SKILL_DIR: dir, SKILLLOCKS: '1' },
      stdio: 'inherit',
      timeout,
    });
    const ok = res.status === 0 && !res.error;
    const details = [];
    if (res.error) details.push(res.error.message);
    if (res.signal) details.push(`terminated by ${res.signal}`);
    if (!ok) {
      sarifResults.push({
        ruleId: 'TEST-EVAL',
        severity: 'high',
        message: `eval runner ${rel} failed${details.length ? ` (${details.join('; ')})` : ''}`,
        skill: name,
        file: rel,
        line: null,
        snippet: null,
      });
    }
    add(ok, `eval runner (${rel})`, details);
  }
  return { name, ok: checks.every((c) => c.ok), checks, sarifResults };
}

async function cmdTest(root, positional, flags) {
  const ctx = await loadPolicyContext(root, flags);
  const lock = loadLock(root);
  const names = positional.length ? positional : Object.keys(lock.skills).sort();
  if (names.length === 0) {
    if (flags.sarif) {
      writeSarif(flags.sarif, buildSarif({ version: VERSION, results: [], ok: true }));
    }
    console.log('no skills locked; run `skilllocks add <source>` first');
    return 0;
  }
  for (const name of names) {
    if (!(name in lock.skills)) throw new Error(`unknown skill: ${name}`);
  }
  const trust = loadTrust(root);
  let failed = 0;
  const sarifResults = [];
  for (const name of names) {
    const result = evaluateSkill(root, name, lock.skills[name], flags, trust, ctx);
    sarifResults.push(...result.sarifResults);
    console.log(`${result.ok ? 'PASS' : 'FAIL'} ${name}`);
    for (const c of result.checks) {
      console.log(`  [${c.ok ? 'ok' : 'FAIL'}] ${c.label}`);
      for (const d of c.details || []) console.log(`         ${d}`);
    }
    if (!result.ok) failed++;
  }
  console.log(`\n${names.length - failed}/${names.length} skills passed`);
  if (flags.sarif) {
    writeSarif(
      flags.sarif,
      buildSarif({ version: VERSION, results: sarifResults, ok: failed === 0 })
    );
  }
  return failed ? 1 : 0;
}

function parseLocation(value) {
  const text = String(value || '');
  const idx = text.lastIndexOf(':');
  if (idx <= 0) throw new Error(`invalid finding location "${value}"; expected <file>:<line>`);
  const file = text.slice(0, idx).replace(/\\/g, '/');
  const line = Number(text.slice(idx + 1));
  if (!Number.isInteger(line) || line < 1) {
    throw new Error(`invalid finding location "${value}"; line must be a positive integer`);
  }
  return { file, line };
}

async function cmdAllow(root, positional, flags) {
  const ctx = await loadPolicyContext(root, flags);
  const lock = loadLock(root);
  if (flags.list) {
    const names = positional.length ? positional : Object.keys(lock.skills).sort();
    if (names.length === 0) {
      console.log('no skills locked; run `skilllocks add <source>` first');
      return 0;
    }
    for (const name of names) {
      if (!(name in lock.skills)) throw new Error(`unknown skill: ${name}`);
    }
    const skills = names.map((name) => ({
      name,
      auditAllow: Array.isArray(lock.skills[name].auditAllow) ? lock.skills[name].auditAllow : [],
    }));
    if (flags.json) {
      console.log(JSON.stringify({ skills }, null, 2));
      return 0;
    }
    let count = 0;
    for (const s of skills) {
      for (const a of s.auditAllow) {
        count++;
        console.log(
          `${s.name}  ${a.rule}  ${a.file}:${a.line}  ${a.reason}  [${String(a.snippetHash).slice(0, 24)}…, locked ${String(a.skillIntegrity).slice(0, 19)}…]`
        );
      }
    }
    if (count === 0) console.log('no audit allows recorded');
    else console.log(`\n${count} allow entr${count === 1 ? 'y' : 'ies'} recorded`);
    return 0;
  }

  const [name, rule, location] = positional;
  const reason = typeof flags.reason === 'string' ? flags.reason.trim() : '';
  if (!name || !rule || !location || positional.length !== 3) {
    throw new Error(
      'usage: skilllocks allow <skill> <rule> <file:line> --reason <why>\n       skilllocks allow --list [name...] [--json]'
    );
  }
  if (!reason) throw new Error('--reason is required when allowing an audit finding');
  if (!(name in lock.skills)) throw new Error(`unknown skill: ${name}`);
  const entry = lock.skills[name];
  const dir = path.join(skillsDir(root), name);
  const problems = verifySkillDir(dir, entry);
  if (problems.length > 0) {
    const details = problems.map((p) => `${p.type}${p.file ? `: ${p.file}` : ''}`).join(', ');
    throw new Error(`cannot allow findings while "${name}" does not verify (${details})`);
  }
  const { file, line } = parseLocation(location);
  const raw = auditSkill(name, dir, { rules: ctx.rules });
  const finding = raw.find((f) => f.rule === rule && f.file === file && f.line === line && f.snippet != null);
  if (!finding) {
    throw new Error(
      `no finding matching ${rule} at ${file}:${line} in "${name}"; run \`skilllocks audit ${name}\` to see current findings`
    );
  }
  const candidate = buildAllowEntry(finding, entry.integrity, reason);
  const existing = Array.isArray(entry.auditAllow) ? entry.auditAllow : [];
  const already = existing.some(
    (a) =>
      a &&
      a.rule === candidate.rule &&
      a.file === candidate.file &&
      a.line === candidate.line &&
      a.snippetHash === candidate.snippetHash &&
      a.skillIntegrity === candidate.skillIntegrity
  );
  if (already) {
    console.log(`already allowed: ${name} ${rule} at ${file}:${line}`);
    return 0;
  }
  entry.auditAllow = [...existing, candidate];
  saveLock(root, lock);
  ensureSnapshotForCurrent(root, name, entry, dir, 'allow');
  console.log(`allowed ${rule} at ${name} ${file}:${line}`);
  console.log(`  reason: ${reason}`);
  console.log(
    `  bound to locked integrity ${entry.integrity.slice(0, 19)}… and exact snippet; re-review after any upgrade`
  );
  return 0;
}

function cmdHistory(root, positional, flags) {
  const lock = loadLock(root);
  const names = positional.length ? positional : Object.keys(lock.skills).sort();
  if (names.length === 0) {
    console.log('no skills locked; run `skilllocks add <source>` first');
    return 0;
  }
  for (const name of names) {
    if (!(name in lock.skills)) throw new Error(`unknown skill: ${name}`);
  }
  const skills = names.map((name) => {
    const doc = loadHistory(root, name);
    return {
      name,
      cursor: doc.cursor,
      snapshots: doc.snapshots.map((s, i) => ({ ...s, current: i === doc.cursor })),
    };
  });
  if (flags.json) {
    console.log(JSON.stringify({ skills }, null, 2));
    return 0;
  }
  for (const s of skills) {
    if (s.snapshots.length === 0) {
      console.log(`${s.name}: no history recorded (installed before v0.2 or externally managed)`);
      continue;
    }
    console.log(`${s.name} (${s.snapshots.length} snapshot${s.snapshots.length === 1 ? '' : 's'}, current ${s.snapshots[s.cursor]?.id})`);
    for (const snap of s.snapshots) {
      const commit = snap.entry?.source?.commit
        ? ` commit ${String(snap.entry.source.commit).slice(0, 7)}`
        : '';
      console.log(
        `  ${snap.current ? '*' : ' '} ${snap.id}  ${snap.at}  ${String(snap.action).padEnd(11)} ${snap.entry?.version || '0.0.0'}${commit}  ${String(snap.entry?.integrity || '').slice(0, 19)}…`
      );
    }
  }
  return 0;
}

const UPGRADE_LABELS = {
  'up-to-date': 'UP-TO-DATE',
  'update-available': 'UPDATE AVAILABLE',
  updated: 'UPDATED',
  blocked: 'BLOCKED',
  error: 'ERROR',
};

function printUpgradeResult(r) {
  let head = `${UPGRADE_LABELS[r.status] || r.status} ${r.name}`;
  if (r.status === 'error') {
    console.log(`${head} — ${r.error}`);
    return;
  }
  if (r.newEntry && ['update-available', 'blocked', 'updated'].includes(r.status)) {
    head += ` ${r.version} -> ${r.newEntry.version}`;
  } else {
    head += ` ${r.version}`;
  }
  console.log(head);
  if (r.status === 'up-to-date') return;
  if (r.audit) {
    const b = r.audit.before;
    const a = r.audit.after;
    console.log(
      `  audit: ${b.counts.high} high/${b.counts.medium} medium -> ${a.counts.high} high/${a.counts.medium} medium (+${r.audit.added.length} new, ${r.audit.resolved.length} resolved)`
    );
  }
  if (r.diff) {
    const sum = r.diff.summary;
    console.log(`  files: +${sum.added} ~${sum.modified} -${sum.removed}`);
    for (const f of r.diff.files) {
      const sym = { added: 'A', modified: 'M', removed: 'D' }[f.status];
      let stat;
      if (f.binary) stat = ' (binary)';
      else if (f.linesAdded == null) stat = ' (line diff skipped)';
      else stat = ` (+${f.linesAdded} -${f.linesRemoved})`;
      const trunc = f.truncated ? ' (diff truncated)' : '';
      const note = f.note ? ` (${f.note})` : '';
      console.log(`  ${sym} ${f.path}${stat}${trunc}${note}`);
      for (const h of f.hunks || []) {
        console.log(`      @@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`);
        for (const line of h.lines) console.log(`      ${line}`);
      }
    }
  }
  if (r.audit) {
    for (const f of r.audit.added) {
      const loc = f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : '-';
      console.log(`  + [${f.severity.toUpperCase()}] ${loc} [${f.rule}] ${f.message}`);
      if (f.snippet) console.log(`      ${f.snippet}`);
    }
    for (const f of r.audit.resolved) {
      const loc = f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : '-';
      console.log(`  - [${f.severity.toUpperCase()}] ${loc} [${f.rule}] ${f.message}`);
    }
  }
  if (r.signatureCleared) {
    console.log(
      `  signature: previous signature does not cover the candidate; re-sign ${r.name} with \`skilllocks sign ${r.name}\` after applying`
    );
  }
  if (r.status === 'blocked') {
    console.log(`  blocked: ${r.blocking.length} new finding(s) need review; nothing was changed for this skill`);
  }
  if (r.status === 'updated') {
    const suffix = r.acceptedRisk ? ' (risk accepted via --accept-risk)' : '';
    console.log(
      `  previous state: ${r.snapshot.id}; rollback with \`skilllocks rollback ${r.name}\`${suffix}`
    );
  }
}

async function cmdUpgrade(root, positional, flags) {
  const ctx = await loadPolicyContext(root, flags);
  const lock = loadLock(root);
  const names = positional.length ? positional : Object.keys(lock.skills).sort();
  if (names.length === 0) {
    if (flags.sarif) {
      writeSarif(flags.sarif, buildSarif({ version: VERSION, results: [], ok: true }));
    }
    console.log('no skills locked; run `skilllocks add <source>` first');
    return 0;
  }
  for (const name of names) {
    if (!(name in lock.skills)) throw new Error(`unknown skill: ${name}`);
  }
  if (flags.check && flags.apply) throw new Error('--check and --apply are mutually exclusive');
  const mode = flags.apply ? 'apply' : 'check';
  if (flags.apply && !flags.yes) {
    throw new Error('--apply rewrites skills and skills.lock.json; pass --yes to confirm');
  }
  const results = [];
  for (const name of names) {
    const oldEntry = lock.skills[name];
    const prep = await prepareUpgrade(root, name, oldEntry, {
      strict: !!flags.strict,
      rules: ctx.rules,
      failOn: ctx.failOn,
      trust: loadTrust(root),
      requireSignature: ctx.requireSignature,
      registryOverride: flags.registry || null,
      cacheDir: registryCacheDir(root, flags),
      offline: !!flags.offline,
      cache: !flags['no-cache'],
    });
    let result;
    try {
      result = {
        name,
        status: 'error',
        version: oldEntry.version || '0.0.0',
        updateAvailable: !!prep.updateAvailable,
        signatureCleared: !!prep.signatureCleared,
        applied: false,
        error: prep.error || null,
        diff: prep.diff || null,
        audit: prep.audit || null,
        blocking: prep.blocking || [],
        newEntry: prep.candidateEntry
          ? {
              version: prep.candidateEntry.version,
              integrity: prep.candidateEntry.integrity,
              commit: prep.candidateEntry.source?.commit || null,
            }
          : null,
        snapshot: null,
        acceptedRisk: false,
      };
      if (!prep.ok) {
        result.status = 'error';
      } else if (!prep.updateAvailable) {
        result.status = 'up-to-date';
      } else if (mode === 'check') {
        result.status = prep.blocking.length ? 'blocked' : 'update-available';
      } else if (prep.blocking.length && !flags['accept-risk']) {
        result.status = 'blocked';
      } else {
        const target = path.join(skillsDir(root), name);
        const prior = ensureSnapshotForCurrent(root, name, oldEntry, target, 'pre-upgrade');
        try {
          swapSkillDir(root, name, prep.candidateDir);
          const nextLock = loadLock(root);
          nextLock.skills[name] = prep.candidateEntry;
          saveLock(root, nextLock);
          recordSnapshot(root, name, prep.candidateEntry, target, 'upgrade');
          lock.skills[name] = prep.candidateEntry;
          result.status = 'updated';
          result.applied = true;
          result.acceptedRisk = prep.blocking.length > 0;
          result.snapshot = { id: prior.id, at: prior.at, action: prior.action };
          result.previous = {
            version: oldEntry.version || '0.0.0',
            integrity: oldEntry.integrity,
          };
        } catch (err) {
          // Best-effort atomicity: put the old tree and lock entry back.
          try {
            swapSkillDir(root, name, path.join(stateDir(root), 'history', name, prior.id));
          } catch {
            /* the snapshot remains available for manual rollback */
          }
          try {
            const restore = loadLock(root);
            restore.skills[name] = oldEntry;
            saveLock(root, restore);
          } catch {
            /* original lock content is still in lock.skills */
          }
          result.status = 'error';
          result.error = err.message;
        }
      }
    } finally {
      if (prep.cleanup) prep.cleanup();
    }
    results.push(result);
  }
  const ok = results.every((r) => r.status !== 'error' && r.status !== 'blocked');
  if (flags.sarif) {
    const sarifResults = [];
    for (const r of results) {
      if (r.status === 'error') {
        sarifResults.push({
          ruleId: 'UPGRADE-ERROR',
          severity: 'high',
          message: r.error || `upgrade of "${r.name}" failed`,
          skill: r.name,
          file: null,
          line: null,
          snippet: null,
        });
      }
      for (const finding of r.audit?.added || []) {
        sarifResults.push(sarifResultFromFinding(finding));
      }
    }
    writeSarif(
      flags.sarif,
      buildSarif({ version: VERSION, results: sarifResults, ok })
    );
  }
  if (flags.json) {
    console.log(JSON.stringify({ mode, ok, results }, null, 2));
  } else {
    for (const r of results) printUpgradeResult(r);
  }
  return ok ? 0 : 1;
}

function cmdRollback(root, positional, flags) {
  const name = positional[0];
  if (!name || positional.length > 1) {
    throw new Error('usage: skilllocks rollback <name> [--to <snapshot>] [--json]');
  }
  const lock = loadLock(root);
  if (!(name in lock.skills)) throw new Error(`unknown skill: ${name}`);
  const result = rollbackSkill(root, name, lock.skills[name], flags.to);
  if (flags.json) {
    console.log(JSON.stringify({ ok: true, ...result }, null, 2));
    return 0;
  }
  console.log(`rolled back ${name}: ${result.from.version} -> ${result.to.version}`);
  console.log(`  from integrity: ${result.from.integrity}`);
  console.log(`  to integrity:   ${result.to.integrity}`);
  console.log(
    `  restored snapshot ${result.snapshot.id} (${result.snapshot.action}, ${result.snapshot.at})`
  );
  console.log(`  lockfile updated; run \`skilllocks verify ${name}\` to confirm`);
  return 0;
}

async function cmdPolicy(root, flags) {
  const ctx = await loadPolicyContext(root, flags);
  const activeIds = [...new Set(ctx.rules.map((rule) => rule.id))];
  const report = {
    ok: true,
    policyFile: ctx.file
      ? path.relative(root, ctx.file).split(path.sep).join('/')
      : null,
    policyFileExists: ctx.exists,
    failOn: ctx.failOn,
    policyFailOn: ctx.policy.failOn,
    requireSignature: ctx.requireSignature,
    disabledRules: ctx.policy.disabledRules,
    ruleSeverities: ctx.policy.ruleSeverities,
    plugins: ctx.plugins,
    activeRules: activeIds,
    rules: ctx.rules.map((rule) => ({
      id: rule.id,
      severity: rule.severity,
      builtin: !rule.plugin,
      ...(rule.plugin ? { plugin: rule.plugin } : {}),
      message: rule.message,
    })),
  };
  if (flags.json) {
    console.log(JSON.stringify(report, null, 2));
    return 0;
  }
  const source = ctx.file
    ? `${report.policyFile}${ctx.exists ? '' : ' (not found; using built-in defaults)'}`
    : 'built-in defaults';
  console.log(`policy: ${source}`);
  const overridden =
    flags.strict && ctx.failOn !== ctx.policy.failOn ? ` (--strict raised ${ctx.policy.failOn})` : '';
  console.log(`  failOn: ${ctx.failOn}${overridden}`);
  console.log(`  requireSignature: ${ctx.requireSignature ? 'yes' : 'no'}`);
  if (ctx.plugins.length === 0) {
    console.log('  plugins: none');
  } else {
    console.log(`  plugins: ${ctx.plugins.length}`);
    for (const plugin of ctx.plugins) {
      console.log(
        `    ${plugin.path}${plugin.name ? ` (${plugin.name})` : ''}: ${plugin.rules.join(', ')}`
      );
    }
  }
  if (ctx.policy.disabledRules.length) {
    console.log(`  disabled: ${ctx.policy.disabledRules.join(', ')}`);
  }
  const overrides = Object.entries(ctx.policy.ruleSeverities);
  if (overrides.length) {
    console.log('  ruleSeverities:');
    for (const [id, severity] of overrides) console.log(`    ${id}: ${severity}`);
  }
  console.log(`  active rules: ${activeIds.length} ids / ${ctx.rules.length} matchers`);
  return 0;
}

async function cmdRegistry(root, positional, flags) {
  const sub = positional[0];
  if (sub === 'build') {
    const rest = positional.slice(1);
    if (rest.length > 1) {
      throw new Error(
        'usage: skilllocks registry build [project-dir] --out <dir> [--name <name>] [--append] [--key <file>] [--json]'
      );
    }
    if (!flags.out) throw new Error('registry build requires --out <dir>');
    if (flags.registry) throw new Error('registry build does not take --registry');
    const project = rest[0] ? path.resolve(root, rest[0]) : root;
    const result = buildRegistry({
      projectRoot: project,
      outDir: flags.out,
      name: flags.name,
      append: !!flags.append,
      keyFile: flags.key,
      cwd: process.cwd(),
    });
    if (flags.json) {
      console.log(JSON.stringify({ ok: true, ...result }, null, 2));
      return 0;
    }
    console.log(`registry ${result.name} at ${result.outDir}`);
    console.log(`  index: ${result.indexFile}`);
    for (const s of result.skills) {
      console.log(`  ${s.status.padEnd(9)} ${s.name}@${s.version} (${s.integrity.slice(0, 19)}...)`);
    }
    return 0;
  }
  if (sub === 'info') {
    if (positional.length !== 2) {
      throw new Error(
        'usage: skilllocks registry info <registry-url|registry-dir> [--offline] [--cache-dir <dir>] [--json]'
      );
    }
    const info = await readRegistryInfo(root, {
      registry: positional[1],
      cacheDir: registryCacheDir(root, flags),
      offline: !!flags.offline,
      cache: !flags['no-cache'],
    });
    if (flags.json) {
      console.log(JSON.stringify({ ok: true, ...info }, null, 2));
      return 0;
    }
    console.log(`registry: ${info.name} (${info.registry})`);
    console.log(`  updatedAt: ${info.updatedAt}${info.cached ? ' (cached)' : ''}`);
    if (info.skills.length === 0) {
      console.log('  skills: none');
    } else {
      for (const s of info.skills) {
        console.log(
          `  ${s.name}@${s.latest}  versions: ${s.versions.join(', ')}${s.description ? ` — ${s.description}` : ''}`
        );
      }
    }
    return 0;
  }
  throw new Error(
    'usage: skilllocks registry <build|info> ...\n  build [project-dir] --out <dir> [--name <name>] [--append] [--key <file>]\n  info <registry-url|registry-dir> [--offline] [--cache-dir <dir>]'
  );
}

async function cmdMirror(root, positional, flags) {
  if (positional.length !== 1) {
    throw new Error(
      'usage: skilllocks mirror <registry-url|registry-dir> --out <dir> [--all] [--force] [--offline] [--cache-dir <dir>] [--json]'
    );
  }
  if (!flags.out) throw new Error('mirror requires --out <dir>');
  const result = await mirrorRegistry(root, {
    registry: positional[0],
    outDir: flags.out,
    cwd: process.cwd(),
    all: !!flags.all,
    force: !!flags.force,
    cacheDir: registryCacheDir(root, flags),
    offline: !!flags.offline,
    cache: !flags['no-cache'],
  });
  if (flags.json) {
    console.log(JSON.stringify({ ok: true, ...result }, null, 2));
    return 0;
  }
  console.log(`mirrored ${result.registry} -> ${result.outDir}`);
  console.log(`  registry: ${result.name}; ${result.skills.length} skill(s), ${result.files} file(s), ${result.bytes} byte(s)`);
  for (const s of result.skills) console.log(`  ${s.name}: ${s.versions.join(', ')} (latest ${s.latest})`);
  if (result.cached) console.log('  (index served from cache)');
  return 0;
}

export async function main(argv) {
  // `--cwd` is documented as a global option, so accept it before the command
  // (`skilllocks --cwd DIR verify`) as well as after it (`skilllocks verify --cwd DIR`).
  const args = argv.slice();
  let leadingCwd;
  while (args.length > 0 && (args[0] === '--cwd' || args[0].startsWith('--cwd='))) {
    if (args[0] === '--cwd') {
      if (args[1] === undefined) throw new Error('--cwd needs a value');
      leadingCwd = args[1];
      args.splice(0, 2);
    } else {
      leadingCwd = args[0].slice('--cwd='.length);
      args.shift();
    }
  }
  const command = args[0];
  if (!command || command === 'help' || command === '--help' || command === '-h') {
    console.log(usage());
    return 0;
  }
  if (command === '--version' || command === '-v' || command === 'version') {
    console.log(VERSION);
    return 0;
  }
  const { positional, flags } = parseArgs(args.slice(1));
  if (leadingCwd !== undefined && flags.cwd === undefined) flags.cwd = leadingCwd;
  const root = projectRoot(flags);
  switch (command) {
    case 'init':
      return cmdInit(root);
    case 'add':
      return cmdAdd(root, positional, flags);
    case 'list':
    case 'ls':
      return cmdList(root);
    case 'verify':
      return cmdVerify(root, flags);
    case 'audit':
      return cmdAudit(root, positional, flags);
    case 'allow':
      return cmdAllow(root, positional, flags);
    case 'upgrade':
      return cmdUpgrade(root, positional, flags);
    case 'history':
      return cmdHistory(root, positional, flags);
    case 'rollback':
      return cmdRollback(root, positional, flags);
    case 'test':
      return cmdTest(root, positional, flags);
    case 'keygen':
      return cmdKeygen(flags);
    case 'sign':
      return cmdSign(root, positional, flags);
    case 'trust':
      return cmdTrust(root, positional, flags);
    case 'policy':
      return cmdPolicy(root, flags);
    case 'registry':
      return cmdRegistry(root, positional, flags);
    case 'mirror':
      return cmdMirror(root, positional, flags);
    default:
      throw new Error(`unknown command "${command}"\n\n${usage()}`);
  }
}
