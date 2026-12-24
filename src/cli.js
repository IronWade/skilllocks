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
  copyTree,
  materializeSource,
  readSkillMeta,
  validatePayload,
} from './lib/skill.js';
import { auditSkill, summarize } from './lib/audit.js';
import { verifyLock, verifySkillDir } from './lib/verify.js';

const VERSION = JSON.parse(
  fs.readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')
).version;

const VALUE_FLAGS = new Set(['path', 'name', 'ref', 'cwd', 'timeout']);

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
  skilllocks list
  skilllocks verify [--json]
  skilllocks audit [name...] [--strict] [--json]
  skilllocks test [name...] [--strict] [--timeout <ms>]

Global options:
  --cwd <dir>      project root (default: current directory)
  -h, --help       show help
  -v, --version    show version

Files:
  skills.lock.json        lockfile: version, source, integrity, per-file hashes
  skills/<name>/          installed skill packages
  .skilllocks/             staging / future version history

Commands:
  init      create skills.lock.json and skills/
  add       copy a skill into skills/ and lock its exact file hashes
  list      list locked skills
  verify    fail if any locked file is missing, modified, extra, or unlocked
  audit     heuristic scan for prompt injection, exfiltration, dangerous commands, secrets
  test      run verify + frontmatter checks + audit + optional evals/run.{mjs,js,cjs}`;
}

function projectRoot(flags) {
  return resolveRoot(flags.cwd);
}

function sourceLabel(source) {
  if (!source) return 'unknown';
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

function cmdAdd(root, positional, flags) {
  const sourceArg = positional[0];
  if (!sourceArg) {
    throw new Error(
      'usage: skilllocks add <git-url|dir> [--path <subdir>] [--name <name>] [--ref <git-ref>] [--force]'
    );
  }
  const lockExisted = fs.existsSync(lockPath(root));
  const lock = loadLock(root);
  const materialized = materializeSource(root, sourceArg, {
    path: flags.path,
    ref: flags.ref,
  });
  try {
    const meta = readSkillMeta(materialized.dir);
    const name = String(flags.name || meta.name || '').trim();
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

    const stageRoot = path.join(stateDir(root), `staging-${process.pid}-${Date.now()}`);
    const stage = path.join(stageRoot, name);
    try {
      copyTree(materialized.dir, stage);
      validatePayload(stage);
      fs.mkdirSync(skillsDir(root), { recursive: true });
      if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.renameSync(stage, target);
    } finally {
      fs.rmSync(stageRoot, { recursive: true, force: true });
    }

    const { entry } = buildLockEntry(target, materialized.source);
    lock.skills[name] = entry;
    if (!lockExisted) fs.mkdirSync(skillsDir(root), { recursive: true });
    saveLock(root, lock);
    console.log(
      `added ${name}@${entry.version} (${Object.keys(entry.files).length} files, ${entry.integrity.slice(0, 19)}…)`
    );
    console.log(`  source: ${sourceLabel(materialized.source)}`);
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

function cmdVerify(root, flags) {
  const lock = loadLock(root);
  const report = verifyLock(root, lock);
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
      console.log(`OK   ${r.name}`);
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

function cmdAudit(root, positional, flags) {
  const lock = loadLock(root);
  const names = positional.length ? positional : Object.keys(lock.skills).sort();
  if (names.length === 0) {
    console.log('no skills locked; run `skilllocks add <source>` first');
    return 0;
  }
  for (const name of names) {
    if (!(name in lock.skills)) throw new Error(`unknown skill: ${name}`);
  }
  const all = [];
  for (const name of names) {
    const dir = path.join(skillsDir(root), name);
    all.push(...auditSkill(name, dir));
  }
  const counts = summarize(all);
  if (flags.json) {
    console.log(JSON.stringify({ ok: counts.high === 0 && (!flags.strict || counts.medium === 0), counts, findings: all }, null, 2));
  } else {
    for (const f of all) {
      const loc = f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : '-';
      console.log(`${f.severity.toUpperCase().padEnd(6)} ${f.skill} ${loc} [${f.rule}] ${f.message}`);
      if (f.snippet) console.log(`       ${f.snippet}`);
    }
    if (all.length) console.log('');
    console.log(
      `audit: ${counts.high} high, ${counts.medium} medium, ${counts.low} low, ${counts.info} info`
    );
    if (counts.high === 0 && counts.medium === 0) console.log('no findings');
  }
  const fail = counts.high > 0 || (flags.strict && counts.medium > 0);
  return fail ? 1 : 0;
}

function evaluateSkill(root, name, entry, flags) {
  const dir = path.join(skillsDir(root), name);
  const checks = [];
  const add = (ok, label, details = []) => checks.push({ ok, label, details });

  const ownProblems = verifySkillDir(dir, entry);
  add(
    ownProblems.length === 0,
    'verify file hashes',
    ownProblems.map((p) => `${p.type}${p.file ? `: ${p.file}` : ''} — ${p.message}`)
  );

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

  const findings = auditSkill(name, dir);
  const counts = summarize(findings);
  const auditFails = counts.high > 0 || (flags.strict && counts.medium > 0);
  add(
    !auditFails,
    `audit (${counts.high} high, ${counts.medium} medium)`,
    findings
      .filter((f) => f.severity === 'high' || (flags.strict && f.severity === 'medium'))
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
    add(ok, `eval runner (${rel})`, details);
  }
  return { name, ok: checks.every((c) => c.ok), checks };
}

function cmdTest(root, positional, flags) {
  const lock = loadLock(root);
  const names = positional.length ? positional : Object.keys(lock.skills).sort();
  if (names.length === 0) {
    console.log('no skills locked; run `skilllocks add <source>` first');
    return 0;
  }
  for (const name of names) {
    if (!(name in lock.skills)) throw new Error(`unknown skill: ${name}`);
  }
  let failed = 0;
  for (const name of names) {
    const result = evaluateSkill(root, name, lock.skills[name], flags);
    console.log(`${result.ok ? 'PASS' : 'FAIL'} ${name}`);
    for (const c of result.checks) {
      console.log(`  [${c.ok ? 'ok' : 'FAIL'}] ${c.label}`);
      for (const d of c.details || []) console.log(`         ${d}`);
    }
    if (!result.ok) failed++;
  }
  console.log(`\n${names.length - failed}/${names.length} skills passed`);
  return failed ? 1 : 0;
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
    case 'test':
      return cmdTest(root, positional, flags);
    default:
      throw new Error(`unknown command "${command}"\n\n${usage()}`);
  }
}
