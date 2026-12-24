import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MAX_FILE_BYTES,
  MAX_SKILL_BYTES,
  NAME_RE,
  hashTree,
  integrityOf,
  sha256,
} from './util.js';
import { readSkillMeta, validatePayload } from './skill.js';
import { loadLock, skillsDir, stateDir } from './lock.js';
import { verifySkillDir } from './verify.js';
import {
  loadPrivateKey,
  loadTrust,
  signEntry,
  verifyEntrySignature,
} from './sign.js';

export const REGISTRY_FORMAT = 'skilllocks-registry-v1';
export const REGISTRY_INDEX = 'index.json';
export const PACKAGES_DIR = 'packages';

const MAX_INDEX_BYTES = 10 * 1024 * 1024;
const HASH_RE = /^sha256-[0-9a-f]{64}$/;
const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,127}$/;
const FETCH_TIMEOUT_MS = 30000;

function setOwn(obj, key, value) {
  Object.defineProperty(obj, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isSafeRelativePath(rel) {
  if (typeof rel !== 'string' || rel.length === 0 || rel.length > 1024) return false;
  if (rel.includes('\\') || rel.includes('\0') || rel.includes(':') || rel.startsWith('/')) {
    return false;
  }
  const parts = rel.split('/');
  return parts.every(
    (part) =>
      part !== '' &&
      part !== '.' &&
      part !== '..' &&
      part !== '.git' &&
      part !== 'node_modules' &&
      !part.startsWith('.skilllocks-')
  );
}

function normalizeFiles(files, label) {
  if (!isPlainObject(files)) {
    throw new Error(`registry entry ${label}: "files" must be an object`);
  }
  const keys = Object.keys(files);
  if (keys.length === 0) throw new Error(`registry entry ${label}: "files" must not be empty`);
  if (keys.length > 10000) throw new Error(`registry entry ${label}: too many files`);
  const normalized = {};
  for (const rel of keys.sort()) {
    if (!isSafeRelativePath(rel)) {
      throw new Error(`registry entry ${label}: unsafe file path ${JSON.stringify(rel)}`);
    }
    const hash = files[rel];
    if (typeof hash !== 'string' || !HASH_RE.test(hash)) {
      throw new Error(`registry entry ${label}: invalid hash for ${rel}`);
    }
    setOwn(normalized, rel, hash);
  }
  return normalized;
}

function isValidVersion(version) {
  return (
    typeof version === 'string' &&
    VERSION_RE.test(version) &&
    !version.includes('..') &&
    version !== '.'
  );
}

function parseSemver(version) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(version);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  };
}

/**
 * Loose semver precedence, with a deterministic fallback for non-semver labels.
 */
export function compareVersions(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    if (pa) return 1;
    if (pb) return -1;
    return String(a).localeCompare(String(b), 'en');
  }
  let cmp = 0;
  for (const key of ['major', 'minor', 'patch']) {
    if (pa[key] !== pb[key]) {
      cmp = pa[key] < pb[key] ? -1 : 1;
      break;
    }
  }
  if (cmp === 0) {
    if (pa.prerelease.length === 0 && pb.prerelease.length === 0) cmp = 0;
    else if (pa.prerelease.length === 0) cmp = 1;
    else if (pb.prerelease.length === 0) cmp = -1;
    else {
      const len = Math.max(pa.prerelease.length, pb.prerelease.length);
      for (let i = 0; i < len; i++) {
        const x = pa.prerelease[i];
        const y = pb.prerelease[i];
        if (x === undefined) {
          cmp = -1;
          break;
        }
        if (y === undefined) {
          cmp = 1;
          break;
        }
        if (x === y) continue;
        const nx = /^\d+$/.test(x);
        const ny = /^\d+$/.test(y);
        if (nx && ny) cmp = Number(x) < Number(y) ? -1 : 1;
        else if (nx) cmp = -1;
        else if (ny) cmp = 1;
        else cmp = x.localeCompare(y, 'en') < 0 ? -1 : 1;
        break;
      }
    }
  }
  if (cmp !== 0) return cmp;
  // Semver treats build metadata as equal precedence, but version keys still
  // need a deterministic order so `latest` never depends on JSON key order.
  const sa = String(a);
  const sb = String(b);
  return sa === sb ? 0 : sa < sb ? -1 : 1;
}

/**
 * Validate and normalize a read-only registry index. The index is untrusted
 * input: every path, hash, aggregate integrity, version, and embedded
 * signature is checked before any package bytes are fetched.
 */
export function validateRegistryIndex(doc) {
  if (!isPlainObject(doc)) throw new Error('registry index must be a JSON object');
  if (doc.format !== REGISTRY_FORMAT) {
    throw new Error(`unsupported registry format ${JSON.stringify(doc.format)}; expected ${REGISTRY_FORMAT}`);
  }
  if (typeof doc.name !== 'string' || doc.name.trim() === '' || doc.name.length > 100) {
    throw new Error('registry index "name" must be a non-empty string of at most 100 characters');
  }
  if (typeof doc.updatedAt !== 'string' || doc.updatedAt.trim() === '') {
    throw new Error('registry index "updatedAt" must be an ISO timestamp string');
  }
  if (!isPlainObject(doc.skills)) throw new Error('registry index "skills" must be an object');
  const skillNames = Object.keys(doc.skills);
  if (skillNames.length > 10000) throw new Error('registry index contains too many skills');
  const skills = {};
  for (const skillName of skillNames.sort()) {
    if (!NAME_RE.test(skillName)) {
      throw new Error(`registry index has an invalid skill name ${JSON.stringify(skillName)}`);
    }
    const skillDoc = doc.skills[skillName];
    if (!isPlainObject(skillDoc)) {
      throw new Error(`registry skill "${skillName}" must be an object`);
    }
    if (skillDoc.description !== undefined && typeof skillDoc.description !== 'string') {
      throw new Error(`registry skill "${skillName}": description must be a string`);
    }
    if (!isPlainObject(skillDoc.versions)) {
      throw new Error(`registry skill "${skillName}": "versions" must be an object`);
    }
    const versionKeys = Object.keys(skillDoc.versions);
    if (versionKeys.length === 0) {
      throw new Error(`registry skill "${skillName}" has no versions`);
    }
    const versions = {};
    for (const version of versionKeys.sort(compareVersions)) {
      if (!isValidVersion(version)) {
        throw new Error(`registry skill "${skillName}" has an invalid version ${JSON.stringify(version)}`);
      }
      const raw = skillDoc.versions[version];
      if (!isPlainObject(raw)) {
        throw new Error(`registry entry ${skillName}@${version} must be an object`);
      }
      const label = `${skillName}@${version}`;
      if (raw.version !== version) {
        throw new Error(`registry entry ${label}: version field does not match its key`);
      }
      if (raw.description !== undefined && typeof raw.description !== 'string') {
        throw new Error(`registry entry ${label}: description must be a string`);
      }
      if (typeof raw.integrity !== 'string' || !HASH_RE.test(raw.integrity)) {
        throw new Error(`registry entry ${label}: invalid integrity`);
      }
      if (raw.publishedAt !== undefined && typeof raw.publishedAt !== 'string') {
        throw new Error(`registry entry ${label}: publishedAt must be a string`);
      }
      const files = normalizeFiles(raw.files, label);
      if (integrityOf(files) !== raw.integrity) {
        throw new Error(`registry entry ${label}: integrity does not match its files`);
      }
      const entry = {
        version,
        description: typeof raw.description === 'string' ? raw.description : '',
        integrity: raw.integrity,
        files,
      };
      if (raw.publishedAt !== undefined) entry.publishedAt = raw.publishedAt;
      if (raw.signature !== undefined) {
        if (!isPlainObject(raw.signature)) {
          throw new Error(`registry entry ${label}: signature must be an object`);
        }
        entry.signature = raw.signature;
        const sig = verifyEntrySignature(skillName, entry, { trustVersion: 1, keys: {} }, { requireSignature: false });
        if (!sig.signed || !sig.valid) {
          const reason = sig.problems.map((p) => p.message).join('; ') || 'signature is invalid';
          throw new Error(`registry entry ${label}: invalid signature: ${reason}`);
        }
        entry.signature = JSON.parse(JSON.stringify(raw.signature));
      }
      setOwn(versions, version, entry);
    }
    if (typeof skillDoc.latest !== 'string' || !Object.hasOwn(versions, skillDoc.latest)) {
      throw new Error(`registry skill "${skillName}": latest version ${JSON.stringify(skillDoc.latest)} is not listed in versions`);
    }
    setOwn(skills, skillName, {
      description: typeof skillDoc.description === 'string' ? skillDoc.description : '',
      latest: skillDoc.latest,
      versions,
    });
  }
  return {
    format: REGISTRY_FORMAT,
    name: doc.name.trim(),
    updatedAt: doc.updatedAt,
    skills,
  };
}

export function resolveCacheDir(root, override) {
  const chosen = override || process.env.SKILLLOCKS_CACHE_DIR || path.join(stateDir(root), 'cache');
  return path.resolve(chosen);
}

/**
 * Resolve a registry reference (https/http URL, file:// URL, or local path/file)
 * into the index URL and the base used for package file URLs.
 */
export function resolveRegistry(ref, opts = {}) {
  if (typeof ref !== 'string' || ref.trim() === '') {
    throw new Error('registry reference must be a non-empty URL or directory path');
  }
  const raw = ref.trim();
  const cwd = opts.cwd || process.cwd();
  if (/^https?:\/\//i.test(raw)) {
    let url;
    try {
      url = new URL(raw);
    } catch (err) {
      throw new Error(`invalid registry URL ${JSON.stringify(raw)}: ${err.message}`);
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error(`unsupported registry protocol ${url.protocol}; expected http or https`);
    }
    const normalized = url.href.replace(/\/+$/, '');
    let indexUrl;
    let baseUrl;
    let stored;
    if (/\.json$/i.test(url.pathname)) {
      indexUrl = url.href;
      baseUrl = new URL('.', url.href).href;
      stored = indexUrl;
    } else {
      const u = new URL(url.href);
      u.pathname = `${u.pathname.replace(/\/+$/, '')}/index.json`;
      u.search = '';
      u.hash = '';
      indexUrl = u.href;
      baseUrl = new URL('.', indexUrl).href;
      stored = normalized;
    }
    return {
      kind: 'http',
      ref: stored,
      indexUrl,
      baseUrl,
      cacheKey: sha256(indexUrl),
    };
  }

  let local = raw;
  if (/^file:\/\//i.test(raw)) {
    try {
      local = fileURLToPath(raw);
    } catch (err) {
      throw new Error(`invalid file registry URL ${JSON.stringify(raw)}: ${err.message}`);
    }
  }
  const abs = path.resolve(cwd, local);
  let indexFile;
  if (fs.existsSync(abs)) {
    const stat = fs.statSync(abs);
    if (stat.isFile()) indexFile = abs;
    else if (stat.isDirectory()) indexFile = path.join(abs, REGISTRY_INDEX);
    else throw new Error(`registry path is neither a file nor a directory: ${abs}`);
  } else {
    indexFile = path.basename(abs) === REGISTRY_INDEX ? abs : path.join(abs, REGISTRY_INDEX);
  }
  const baseDir = path.dirname(indexFile);
  return {
    kind: 'file',
    ref: fs.existsSync(abs) && fs.statSync(abs).isFile() ? abs : abs,
    indexFile,
    baseDir,
    cacheKey: sha256(`file:${indexFile}`),
  };
}

function parseIndexRaw(raw, label) {
  if (raw.length > MAX_INDEX_BYTES) {
    throw new Error(`registry index ${label} is too large (limit ${MAX_INDEX_BYTES / 1024 / 1024} MB)`);
  }
  let doc;
  try {
    doc = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, ''));
  } catch (err) {
    throw new Error(`cannot parse registry index ${label}: ${err.message}`);
  }
  try {
    return validateRegistryIndex(doc);
  } catch (err) {
    throw new Error(`invalid registry index ${label}: ${err.message}`);
  }
}

function atomicWrite(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
  } catch (err) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* best effort */
    }
    throw err;
  }
}

async function httpGet(url, headers = {}) {
  let res;
  try {
    res = await fetch(url, {
      headers: {
        accept: '*/*',
        'user-agent': 'skilllocks-registry/1',
        ...headers,
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    const cause = err?.cause?.message || err?.message || String(err);
    throw new Error(`failed to fetch ${url}: ${cause}`);
  }
  if (res.status === 304) {
    return { status: 304, body: null, etag: res.headers.get('etag'), lastModified: res.headers.get('last-modified') };
  }
  if (!res.ok) {
    let detail = '';
    try {
      const text = await res.text();
      if (text) detail = `: ${text.slice(0, 200).replace(/\s+/g, ' ')}`;
    } catch {
      /* best effort */
    }
    throw new Error(`registry request failed (${res.status}) for ${url}${detail}`);
  }
  const body = Buffer.from(await res.arrayBuffer());
  return {
    status: 200,
    body,
    etag: res.headers.get('etag'),
    lastModified: res.headers.get('last-modified'),
  };
}

async function loadIndexForRegistry(reg, opts = {}) {
  const offline = !!opts.offline;
  const cache = opts.cache !== false;
  if (reg.kind === 'file') {
    if (!fs.existsSync(reg.indexFile)) {
      throw new Error(`registry index not found: ${reg.indexFile}`);
    }
    const stat = fs.statSync(reg.indexFile);
    if (!stat.isFile()) throw new Error(`registry index is not a file: ${reg.indexFile}`);
    if (stat.size > MAX_INDEX_BYTES) throw new Error(`registry index ${reg.indexFile} is too large`);
    const raw = fs.readFileSync(reg.indexFile);
    return { registry: reg, index: parseIndexRaw(raw, reg.indexFile), cached: false };
  }

  if (!opts.cacheDir) throw new Error('HTTP registry access requires a cache directory');
  if (offline && !cache) throw new Error('--offline cannot be combined with --no-cache');
  const cacheDir = path.resolve(opts.cacheDir);
  const indexCache = path.join(cacheDir, 'index', `${reg.cacheKey}.json`);
  const metaCache = path.join(cacheDir, 'index', `${reg.cacheKey}.meta.json`);

  if (offline) {
    if (!fs.existsSync(indexCache)) {
      throw new Error(
        `offline: no cached index for ${reg.ref}; run once online or use --registry <local mirror>`
      );
    }
    const raw = fs.readFileSync(indexCache);
    return { registry: reg, index: parseIndexRaw(raw, `${reg.ref} (cached)`), cached: true };
  }

  let meta = {};
  if (cache && fs.existsSync(indexCache) && fs.existsSync(metaCache)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(metaCache, 'utf8'));
      if (parsed && parsed.url === reg.indexUrl) meta = parsed;
    } catch {
      meta = {};
    }
  }
  const headers = { accept: 'application/json' };
  if (meta.etag) headers['if-none-match'] = meta.etag;
  if (meta.lastModified) headers['if-modified-since'] = meta.lastModified;
  let resp = await httpGet(reg.indexUrl, headers);
  if (resp.status === 304 && cache && fs.existsSync(indexCache)) {
    const raw = fs.readFileSync(indexCache);
    return { registry: reg, index: parseIndexRaw(raw, `${reg.ref} (cached)`), cached: true };
  }
  if (resp.status === 304) resp = await httpGet(reg.indexUrl, { accept: 'application/json' });
  if (resp.body.length > MAX_INDEX_BYTES) {
    throw new Error(`registry index ${reg.indexUrl} is too large`);
  }
  const index = parseIndexRaw(resp.body, reg.indexUrl);
  if (cache) {
    atomicWrite(indexCache, resp.body);
    atomicWrite(
      metaCache,
      Buffer.from(
        JSON.stringify(
          {
            url: reg.indexUrl,
            etag: resp.etag || null,
            lastModified: resp.lastModified || null,
            fetchedAt: new Date().toISOString(),
          },
          null,
          2
        )
      )
    );
  }
  return { registry: reg, index, cached: false };
}

function registryRel(skill, version, rel) {
  return `${PACKAGES_DIR}/${skill}/${version}/${rel}`;
}

async function fetchRegistryFile(reg, rel, expectedIntegrity, opts = {}) {
  if (!HASH_RE.test(expectedIntegrity)) {
    throw new Error(`invalid expected integrity for ${rel}`);
  }
  const hex = expectedIntegrity.slice('sha256-'.length);
  const offline = !!opts.offline;
  const cache = opts.cache !== false;
  const cacheDir = opts.cacheDir ? path.resolve(opts.cacheDir) : null;
  const blobFile = reg.kind === 'http' && cache && cacheDir ? path.join(cacheDir, 'blobs', hex) : null;

  if (reg.kind === 'http') {
    if (blobFile && fs.existsSync(blobFile)) {
      const cached = fs.readFileSync(blobFile);
      if (`sha256-${sha256(cached)}` === expectedIntegrity) return cached;
      if (offline) {
        throw new Error(`offline: cached blob ${hex.slice(0, 12)}… is corrupt (${rel})`);
      }
      try {
        fs.rmSync(blobFile, { force: true });
      } catch {
        /* best effort; fetch will overwrite below */
      }
    }
    if (offline) {
      if (!cache || !cacheDir) throw new Error('offline registry access requires the cache');
      throw new Error(`offline: missing cached file for ${rel} (${hex.slice(0, 12)}…)`);
    }
    const fileUrl = new URL(rel.split('/').map(encodeURIComponent).join('/'), reg.baseUrl).href;
    const resp = await httpGet(fileUrl, {});
    if (resp.body.length > MAX_FILE_BYTES) {
      throw new Error(`registry file too large: ${rel} (limit ${MAX_FILE_BYTES / 1024 / 1024} MB)`);
    }
    const actual = `sha256-${sha256(resp.body)}`;
    if (actual !== expectedIntegrity) {
      throw new Error(`registry integrity mismatch for ${rel}: expected ${expectedIntegrity}, got ${actual}`);
    }
    if (blobFile) atomicWrite(blobFile, resp.body);
    return resp.body;
  }

  const base = path.resolve(reg.baseDir);
  const file = path.resolve(base, ...rel.split('/'));
  if (file !== base && !file.startsWith(base + path.sep)) {
    throw new Error(`registry path escapes its base directory: ${rel}`);
  }
  if (!fs.existsSync(file)) throw new Error(`registry file missing: ${rel}`);
  const stat = fs.statSync(file);
  if (!stat.isFile()) throw new Error(`registry file is not a regular file: ${rel}`);
  if (stat.size > MAX_FILE_BYTES) {
    throw new Error(`registry file too large: ${rel} (limit ${MAX_FILE_BYTES / 1024 / 1024} MB)`);
  }
  const data = fs.readFileSync(file);
  const actual = `sha256-${sha256(data)}`;
  if (actual !== expectedIntegrity) {
    throw new Error(`registry integrity mismatch for ${rel}: expected ${expectedIntegrity}, got ${actual}`);
  }
  return data;
}

/**
 * Fetch and validate a registry index (from a URL, cache, or local directory).
 */
export async function loadRegistry(root, opts = {}) {
  const reg = resolveRegistry(opts.registry, { cwd: opts.cwd });
  const loaded = await loadIndexForRegistry(reg, {
    cacheDir: resolveCacheDir(root, opts.cacheDir),
    offline: !!opts.offline,
    cache: opts.cache !== false,
  });
  return loaded;
}

function safePackageName(name) {
  if (!NAME_RE.test(name)) throw new Error(`invalid skill name "${name}"`);
  return name;
}

/**
 * Materialize one registry-hosted skill into a temp directory. Every file is
 * verified against the index, and signatures must be valid (and trusted) when
 * present. Returns { dir, source, cleanup, signature, indexEntry }.
 */
export async function materializeRegistrySkill(root, opts = {}) {
  if (!opts.registry) {
    throw new Error('registry: sources need --registry <url|dir>');
  }
  const skill = safePackageName(opts.skill);
  const loaded = await loadRegistry(root, opts);
  const index = loaded.index;
  if (!Object.hasOwn(index.skills, skill)) {
    const available = Object.keys(index.skills).sort().slice(0, 20);
    throw new Error(
      `skill "${skill}" not found in registry ${loaded.registry.ref}${available.length ? `; available: ${available.join(', ')}` : ''}`
    );
  }
  const skillDoc = index.skills[skill];
  const requested = opts.version === undefined || opts.version === null || opts.version === 'latest'
    ? skillDoc.latest
    : String(opts.version);
  if (!Object.hasOwn(skillDoc.versions, requested)) {
    throw new Error(
      `version "${requested}" of "${skill}" not found in registry ${loaded.registry.ref}; available: ${Object.keys(skillDoc.versions).join(', ')}`
    );
  }
  const indexEntry = skillDoc.versions[requested];
  const trust = opts.trust || loadTrust(root);
  const sig = verifyEntrySignature(skill, indexEntry, trust, {
    requireSignature: !!opts.requireSignature,
  });
  if (sig.signed) {
    if (!sig.valid) {
      throw new Error(
        `registry entry ${skill}@${requested} has an invalid signature: ${sig.problems.map((p) => p.message).join('; ')}`
      );
    }
    if (!sig.trusted) {
      throw new Error(
        `registry entry ${skill}@${requested} is signed by untrusted key ${sig.keyId}; add its public key with \`skilllocks trust add <public-key.json>\` first`
      );
    }
  } else if (opts.requireSignature) {
    throw new Error(
      `registry entry ${skill}@${requested} is unsigned, but a trusted signature is required`
    );
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skilllocks-registry-'));
  const cleanup = () => fs.rmSync(tmp, { recursive: true, force: true });
  try {
    for (const rel of Object.keys(indexEntry.files)) {
      const data = await fetchRegistryFile(
        loaded.registry,
        registryRel(skill, requested, rel),
        indexEntry.files[rel],
        {
          cacheDir: resolveCacheDir(root, opts.cacheDir),
          offline: !!opts.offline,
          cache: opts.cache !== false,
        }
      );
      const dest = path.join(tmp, ...rel.split('/'));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, data);
    }
    validatePayload(tmp);
    const actual = hashTree(tmp);
    if (actual.integrity !== indexEntry.integrity) {
      throw new Error(
        `registry payload integrity mismatch for ${skill}@${requested}: expected ${indexEntry.integrity}, got ${actual.integrity}`
      );
    }
    for (const rel of Object.keys(actual.files)) {
      if (actual.files[rel] !== indexEntry.files[rel]) {
        throw new Error(`registry payload file mismatch for ${skill}@${requested}: ${rel}`);
      }
    }
    const meta = readSkillMeta(tmp);
    if (meta.name !== skill) {
      throw new Error(
        `registry entry ${skill}@${requested} contains SKILL.md with name "${meta.name}"`
      );
    }
    if (meta.version !== requested) {
      throw new Error(
        `registry entry ${skill}@${requested} contains SKILL.md with version "${meta.version}"`
      );
    }
    return {
      dir: tmp,
      source: {
        type: 'registry',
        registry: loaded.registry.ref,
        skill,
        version: requested,
      },
      cleanup,
      signature: indexEntry.signature || null,
      indexEntry,
      registry: loaded.registry,
      cached: loaded.cached,
    };
  } catch (err) {
    cleanup();
    throw err;
  }
}

function copyPackageFiles(srcDir, destDir, files) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const rel of Object.keys(files)) {
    const from = path.join(srcDir, ...rel.split('/'));
    const to = path.join(destDir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
}

/**
 * Build or append to a static read-only registry from a project that has
 * skills.lock.json and installed skills/. Existing versions are immutable.
 */
export function buildRegistry(opts = {}) {
  const projectRoot = path.resolve(opts.projectRoot || process.cwd());
  if (!opts.outDir) throw new Error('registry build requires --out <dir>');
  const outDir = path.resolve(opts.cwd || process.cwd(), opts.outDir);
  const append = !!opts.append;
  const lock = loadLock(projectRoot);
  const names = Object.keys(lock.skills).sort();
  if (names.length === 0) {
    throw new Error('no locked skills to publish; run `skilllocks add <source>` first');
  }
  const key = opts.keyFile
    ? loadPrivateKey(path.resolve(opts.cwd || process.cwd(), opts.keyFile))
    : null;
  const trust = loadTrust(projectRoot);

  let existing = null;
  if (fs.existsSync(outDir)) {
    const st = fs.statSync(outDir);
    if (!st.isDirectory()) throw new Error(`registry output path is not a directory: ${outDir}`);
    const entries = fs.readdirSync(outDir);
    if (entries.length > 0) {
      if (!append) {
        throw new Error(
          `registry directory ${outDir} is not empty; pass --append to publish new versions or choose an empty directory`
        );
      }
      const idxFile = path.join(outDir, REGISTRY_INDEX);
      if (!fs.existsSync(idxFile)) {
        throw new Error(`cannot append: ${idxFile} does not exist in non-empty directory`);
      }
      const raw = fs.readFileSync(idxFile);
      existing = parseIndexRaw(raw, idxFile);
    }
  }
  fs.mkdirSync(outDir, { recursive: true });

  if (existing && opts.name !== undefined && opts.name !== null && String(opts.name).trim() !== existing.name) {
    throw new Error(
      `registry name "${existing.name}" does not match --name "${String(opts.name).trim()}"`
    );
  }
  const registryName = String(
    opts.name ?? existing?.name ?? (path.basename(outDir) || 'registry')
  ).trim();
  if (registryName === '' || registryName.length > 100) {
    throw new Error('registry --name must be 1-100 characters');
  }

  const now = new Date().toISOString();
  const skills = {};
  if (existing) {
    for (const name of Object.keys(existing.skills)) setOwn(skills, name, existing.skills[name]);
  }
  const createdDirs = [];
  const summary = [];
  let changed = !existing;

  try {
    for (const name of names) {
      const entry = lock.skills[name];
      const target = path.join(skillsDir(projectRoot), name);
      const problems = verifySkillDir(target, entry);
      if (problems.length > 0) {
        const details = problems.map((p) => `${p.type}${p.file ? `: ${p.file}` : ''}`).join(', ');
        throw new Error(`cannot publish ${name}: installed skill does not verify (${details})`);
      }
      const meta = readSkillMeta(target);
      if (meta.name !== name) {
        throw new Error(`cannot publish ${name}: SKILL.md name is "${meta.name}"`);
      }
      if (meta.version !== entry.version) {
        throw new Error(`cannot publish ${name}: SKILL.md version is "${meta.version}", lock says "${entry.version}"`);
      }
      const built = {
        version: entry.version,
        description: entry.description || '',
        integrity: entry.integrity,
        files: entry.files,
      };
      if (key) {
        built.signature = signEntry(name, built, key);
      } else if (entry.signature) {
        const sig = verifyEntrySignature(name, entry, trust, { requireSignature: false });
        if (!sig.valid) {
          throw new Error(
            `cannot publish ${name}: locked signature is invalid (${sig.problems.map((p) => p.message).join('; ')})`
          );
        }
        built.signature = entry.signature;
      }

      const priorSkill =
        existing && Object.hasOwn(existing.skills, name) ? existing.skills[name] : null;
      const same =
        priorSkill && Object.hasOwn(priorSkill.versions, entry.version)
          ? priorSkill.versions[entry.version]
          : null;
      const versions = {};
      if (priorSkill) {
        for (const v of Object.keys(priorSkill.versions)) setOwn(versions, v, priorSkill.versions[v]);
      }
      let versionEntry;
      let versionChanged = false;
      if (same) {
        if (same.integrity !== built.integrity || JSON.stringify(same.files) !== JSON.stringify(built.files)) {
          throw new Error(
            `version ${name}@${entry.version} already exists with different content; bump the version in SKILL.md before publishing`
          );
        }
        const existingDir = path.join(outDir, PACKAGES_DIR, name, entry.version);
        if (!fs.existsSync(existingDir)) {
          throw new Error(`registry package directory is missing for ${name}@${entry.version}: ${existingDir}`);
        }
        const actual = hashTree(existingDir);
        if (actual.integrity !== same.integrity) {
          throw new Error(`registry package directory is corrupt for ${name}@${entry.version}`);
        }
        versionEntry = {
          version: entry.version,
          description: same.description,
          integrity: same.integrity,
          files: same.files,
          publishedAt: same.publishedAt || now,
        };
        if (built.signature) versionEntry.signature = built.signature;
        else if (same.signature) versionEntry.signature = same.signature;
        if (JSON.stringify(versionEntry) !== JSON.stringify(same)) {
          versionChanged = true;
          versionEntry.description = built.description;
        }
      } else {
        const dest = path.join(outDir, PACKAGES_DIR, name, entry.version);
        if (fs.existsSync(dest)) {
          throw new Error(
            `package directory already exists but is not in ${REGISTRY_INDEX}: ${dest}`
          );
        }
        const tmpDest = `${dest}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
        try {
          copyPackageFiles(target, tmpDest, entry.files);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.renameSync(tmpDest, dest);
          createdDirs.push(dest);
        } catch (err) {
          try {
            fs.rmSync(tmpDest, { recursive: true, force: true });
          } catch {
            /* best effort */
          }
          throw err;
        }
        versionEntry = {
          version: entry.version,
          description: entry.description || '',
          integrity: entry.integrity,
          files: entry.files,
          publishedAt: now,
        };
        if (built.signature) versionEntry.signature = built.signature;
        versionChanged = true;
      }
      if (versionChanged) {
        setOwn(versions, entry.version, versionEntry);
        changed = true;
        summary.push({ name, version: entry.version, integrity: entry.integrity, status: same ? 'updated' : 'published' });
      } else {
        summary.push({ name, version: entry.version, integrity: entry.integrity, status: 'unchanged' });
      }
      const latest = Object.keys(versions).sort(compareVersions).at(-1);
      const nextSkillDoc = {
        description: versionEntry.description,
        latest,
        versions,
      };
      if (JSON.stringify(nextSkillDoc) !== JSON.stringify(priorSkill)) changed = true;
      setOwn(skills, name, nextSkillDoc);
    }

    const index = validateRegistryIndex({
      format: REGISTRY_FORMAT,
      name: registryName,
      updatedAt: changed || !existing ? now : existing.updatedAt,
      skills,
    });
    atomicWrite(path.join(outDir, REGISTRY_INDEX), Buffer.from(`${JSON.stringify(index, null, 2)}\n`));
    return {
      outDir,
      name: index.name,
      updatedAt: index.updatedAt,
      indexFile: path.join(outDir, REGISTRY_INDEX),
      skills: summary,
    };
  } catch (err) {
    for (const dir of createdDirs.reverse()) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        /* best effort */
      }
    }
    throw err;
  }
}

/**
 * Read a registry index and return a compact, stable summary.
 */
export async function readRegistryInfo(root, opts = {}) {
  const loaded = await loadRegistry(root, opts);
  const index = loaded.index;
  return {
    registry: loaded.registry.ref,
    name: index.name,
    updatedAt: index.updatedAt,
    cached: loaded.cached,
    skills: Object.keys(index.skills)
      .sort()
      .map((name) => ({
        name,
        description: index.skills[name].description,
        latest: index.skills[name].latest,
        versions: Object.keys(index.skills[name].versions).sort(compareVersions),
      })),
  };
}

/**
 * Download a registry into a self-contained local mirror that is itself a
 * valid static registry. By default only each skill's latest version is kept.
 */
export async function mirrorRegistry(root, opts = {}) {
  if (!opts.outDir) throw new Error('mirror requires --out <dir>');
  const outDir = path.resolve(opts.cwd || process.cwd(), opts.outDir);
  const loaded = await loadRegistry(root, opts);
  const index = loaded.index;
  if (loaded.registry.kind === 'file' && path.resolve(loaded.registry.baseDir) === outDir) {
    throw new Error('mirror destination must differ from the source registry directory');
  }
  if (fs.existsSync(outDir)) {
    const st = fs.statSync(outDir);
    if (!st.isDirectory()) throw new Error(`mirror destination is not a directory: ${outDir}`);
    if (fs.readdirSync(outDir).length > 0 && !opts.force) {
      throw new Error(
        `mirror destination ${outDir} is not empty; pass --force to replace it`
      );
    }
  }
  const parent = path.dirname(outDir);
  fs.mkdirSync(parent, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(parent, '.skilllocks-mirror-'));
  let fileCount = 0;
  let byteCount = 0;
  try {
    const skills = {};
    for (const name of Object.keys(index.skills).sort()) {
      const srcSkill = index.skills[name];
      const wanted = opts.all ? Object.keys(srcSkill.versions).sort(compareVersions) : [srcSkill.latest];
      const versions = {};
      for (const version of wanted) {
        const src = srcSkill.versions[version];
        for (const rel of Object.keys(src.files)) {
          const data = await fetchRegistryFile(
            loaded.registry,
            registryRel(name, version, rel),
            src.files[rel],
            {
              cacheDir: resolveCacheDir(root, opts.cacheDir),
              offline: !!opts.offline,
              cache: opts.cache !== false,
            }
          );
          const dest = path.join(tmp, PACKAGES_DIR, name, version, ...rel.split('/'));
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, data);
          fileCount++;
          byteCount += data.length;
        }
        setOwn(versions, version, src);
      }
      setOwn(skills, name, {
        description: srcSkill.description,
        latest: srcSkill.latest,
        versions,
      });
    }
    const mirrored = validateRegistryIndex({
      format: REGISTRY_FORMAT,
      name: index.name,
      updatedAt: index.updatedAt,
      skills,
    });
    fs.writeFileSync(path.join(tmp, REGISTRY_INDEX), `${JSON.stringify(mirrored, null, 2)}\n`);
    if (fs.existsSync(outDir)) fs.rmSync(outDir, { recursive: true, force: true });
    fs.renameSync(tmp, outDir);
    return {
      outDir,
      registry: loaded.registry.ref,
      name: mirrored.name,
      updatedAt: mirrored.updatedAt,
      cached: loaded.cached,
      files: fileCount,
      bytes: byteCount,
      skills: Object.keys(mirrored.skills)
        .sort()
        .map((name) => ({
          name,
          latest: mirrored.skills[name].latest,
          versions: Object.keys(mirrored.skills[name].versions).sort(compareVersions),
        })),
    };
  } catch (err) {
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
    throw err;
  }
}

export function parseRegistrySpec(arg) {
  if (typeof arg !== 'string' || !arg.startsWith('registry:')) return null;
  const body = arg.slice('registry:'.length);
  if (!body) throw new Error('registry source must look like registry:<skill>[@<version>]');
  const at = body.lastIndexOf('@');
  const skill = at === -1 ? body : body.slice(0, at);
  const version = at === -1 ? null : body.slice(at + 1);
  if (at !== -1 && version === '') {
    throw new Error('registry source version is missing after "@"');
  }
  return { skill, version };
}
