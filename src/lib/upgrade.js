import path from 'node:path';
import { skillsDir } from './lock.js';
import { buildLockEntry, materializeSource, validatePayload } from './skill.js';
import { verifySkillDir } from './verify.js';
import {
  SEVERITY_ORDER,
  applyAllowlist,
  auditSkill,
  diffAudit,
  summarize,
} from './audit.js';
import { computeTreeDiff } from './diff.js';
import { loadTrust, signingPayload } from './sign.js';
import { materializeRegistrySkill } from './registry.js';

function materializeLockedSource(root, entry) {
  const source = entry.source;
  if (!source || typeof source !== 'object') {
    throw new Error('lock entry has no source information');
  }
  if (source.type === 'git') {
    if (!source.url) throw new Error('git source is missing its URL');
    return materializeSource(root, source.url, {
      path: source.path && source.path !== '.' ? source.path : undefined,
      ref: source.ref,
    });
  }
  if (source.type === 'local') {
    if (!source.path) throw new Error('local source is missing its path');
    return materializeSource(root, source.path);
  }
  throw new Error(`unsupported source type "${source.type}" for upgrade`);
}

/**
 * Fetch the upstream candidate and compute its diff + audit delta without
 * touching skills/<name> or the lockfile. The caller must call cleanup().
 */
export async function prepareUpgrade(root, name, entry, opts = {}) {
  const installedDir = path.join(skillsDir(root), name);
  const installedProblems = verifySkillDir(installedDir, entry);
  if (installedProblems.length > 0) {
    const details = installedProblems
      .map((p) => `${p.type}${p.file ? `: ${p.file}` : ''}`)
      .join(', ');
    return {
      name,
      ok: false,
      error: `installed skill has local modifications or is incomplete (${details}); resolve them before upgrading`,
      updateAvailable: false,
      blocking: [],
      diff: null,
      audit: null,
    };
  }

  const rules = opts.rules;
  const failOn = opts.failOn || (opts.strict ? 'medium' : 'high');
  const beforeRaw = auditSkill(name, installedDir, { rules });
  const beforeAllowed = applyAllowlist(beforeRaw, entry);
  const beforeCounts = summarize(beforeAllowed.findings);

  let materialized = null;
  try {
    let candidateEntry;
    if (entry.source?.type === 'registry') {
      const regSource = entry.source;
      if (!regSource.skill) throw new Error('registry source is missing its skill name');
      materialized = await materializeRegistrySkill(root, {
        registry: opts.registryOverride || regSource.registry,
        skill: regSource.skill,
        version: null,
        cacheDir: opts.cacheDir,
        offline: opts.offline,
        cache: opts.cache,
        trust: opts.trust || loadTrust(root),
        requireSignature: !!opts.requireSignature,
      });
      validatePayload(materialized.dir);
      const built = buildLockEntry(materialized.dir, materialized.source);
      if (built.meta.name !== name) {
        throw new Error(`registry skill "${regSource.skill}" resolves to SKILL.md name "${built.meta.name}"`);
      }
      const expected = materialized.indexEntry;
      if (
        built.entry.integrity !== expected.integrity ||
        JSON.stringify(built.entry.files) !== JSON.stringify(expected.files) ||
        built.entry.version !== expected.version
      ) {
        throw new Error(`registry entry ${regSource.skill}@${expected.version} does not match the downloaded payload`);
      }
      candidateEntry = built.entry;
      if (materialized.signature) candidateEntry.signature = materialized.signature;
    } else {
      materialized = materializeLockedSource(root, entry);
      validatePayload(materialized.dir);
      candidateEntry = buildLockEntry(materialized.dir, materialized.source).entry;
    }
    let signatureCleared = false;
    if (materialized.signature) {
      // Registry entries carry the publisher signature shipped in the signed
      // index; materializeRegistrySkill already verified it against the trust
      // store.
      candidateEntry.signature = materialized.signature;
    } else if (entry.signature) {
      try {
        if (signingPayload(name, candidateEntry).equals(signingPayload(name, entry))) {
          // Source metadata (for example a git commit) may move without changing
          // the signed payload, so the existing publisher signature can be kept.
          candidateEntry.signature = entry.signature;
        } else {
          signatureCleared = true;
        }
      } catch {
        signatureCleared = true;
      }
    }

    const diff = computeTreeDiff(installedDir, materialized.dir, entry.files, candidateEntry.files);
    const candidateRaw = auditSkill(name, materialized.dir, { rules });
    const candidateAllowed = applyAllowlist(candidateRaw, candidateEntry);
    const afterCounts = summarize(candidateAllowed.findings);
    const delta = diffAudit(beforeAllowed.findings, candidateAllowed.findings);
    const blocking =
      failOn === 'none'
        ? []
        : delta.added.filter((f) => SEVERITY_ORDER[f.severity] <= SEVERITY_ORDER[failOn]);
    const git = entry.source?.type === 'git' && candidateEntry.source?.type === 'git';
    const sourceChanged =
      git && entry.source.url === candidateEntry.source.url
        ? entry.source.commit !== candidateEntry.source.commit
        : false;
    const updateAvailable = candidateEntry.integrity !== entry.integrity || sourceChanged;

    return {
      name,
      ok: true,
      error: null,
      updateAvailable,
      signatureCleared,
      candidateEntry,
      candidateDir: materialized.dir,
      cleanup: materialized.cleanup,
      diff,
      blocking,
      audit: {
        before: {
          counts: beforeCounts,
          allowedCount: beforeAllowed.allowed.length,
        },
        after: {
          counts: afterCounts,
          allowedCount: candidateAllowed.allowed.length,
        },
        added: delta.added,
        resolved: delta.resolved,
        unchanged: delta.unchanged,
        blocking,
      },
    };
  } catch (err) {
    if (materialized) materialized.cleanup();
    return {
      name,
      ok: false,
      error: err.message,
      updateAvailable: false,
      blocking: [],
      diff: null,
      audit: null,
    };
  }
}
