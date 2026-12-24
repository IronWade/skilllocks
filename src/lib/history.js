import fs from 'node:fs';
import path from 'node:path';
import { loadLock, saveLock, skillsDir, stateDir } from './lock.js';
import { copyTree, validatePayload } from './skill.js';
import { verifySkillDir } from './verify.js';

function historyRoot(root, name) {
  return path.join(stateDir(root), 'history', name);
}

function indexPath(root, name) {
  return path.join(historyRoot(root, name), 'index.json');
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function loadHistory(root, name) {
  const file = indexPath(root, name);
  if (!fs.existsSync(file)) return { name, cursor: -1, snapshots: [] };
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`cannot parse history for "${name}": ${err.message}`);
  }
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.snapshots)) {
    throw new Error(`invalid history index for "${name}"`);
  }
  if (!Number.isInteger(doc.cursor)) doc.cursor = doc.snapshots.length - 1;
  return doc;
}

function saveHistory(root, name, doc) {
  fs.mkdirSync(historyRoot(root, name), { recursive: true });
  fs.writeFileSync(indexPath(root, name), `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
}

function nextSnapshotId(doc, integrity) {
  const short = String(integrity || '').replace(/^sha256-/, '').slice(0, 8) || 'nohash';
  let seq = doc.snapshots.length + 1;
  let id;
  do {
    id = `s${String(seq).padStart(4, '0')}-${short}`;
    seq++;
  } while (doc.snapshots.some((s) => s.id === id));
  return id;
}

/** Append a content-addressed-by-integrity snapshot and make it the cursor. */
export function recordSnapshot(root, name, entry, sourceDir, action = 'add') {
  const doc = loadHistory(root, name);
  const parent = doc.cursor >= 0 ? doc.snapshots[doc.cursor] : null;
  const id = nextSnapshotId(doc, entry.integrity);
  const dir = path.join(historyRoot(root, name), id);
  fs.mkdirSync(historyRoot(root, name), { recursive: true });
  try {
    copyTree(sourceDir, dir);
  } catch (err) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw err;
  }
  const snap = {
    id,
    at: new Date().toISOString(),
    action,
    parentId: parent ? parent.id : null,
    entry: clone(entry),
  };
  doc.snapshots.push(snap);
  doc.cursor = doc.snapshots.length - 1;
  saveHistory(root, name, doc);
  return snap;
}

/**
 * Make sure the currently installed/locked state is recorded before it is
 * replaced. If the cursor already has the same integrity, refresh its entry
 * (for example to preserve newly granted allow entries).
 */
export function ensureSnapshotForCurrent(root, name, entry, sourceDir, action = 'pre-upgrade') {
  const doc = loadHistory(root, name);
  const current = doc.cursor >= 0 ? doc.snapshots[doc.cursor] : null;
  if (current && current.entry && current.entry.integrity === entry.integrity) {
    current.entry = clone(entry);
    saveHistory(root, name, doc);
    return current;
  }
  return recordSnapshot(root, name, entry, sourceDir, action);
}

/** Copy a validated tree into skills/<name> using staging + rename, with rollback on rename failure. */
export function swapSkillDir(root, name, sourceDir) {
  validatePayload(sourceDir);
  const target = path.join(skillsDir(root), name);
  const stageRoot = path.join(stateDir(root), `staging-${process.pid}-${Date.now()}`);
  const stage = path.join(stageRoot, name);
  let backup = null;
  try {
    copyTree(sourceDir, stage);
    validatePayload(stage);
    fs.mkdirSync(skillsDir(root), { recursive: true });
    if (fs.existsSync(target)) {
      backup = path.join(stateDir(root), `backup-${name}-${process.pid}-${Date.now()}`);
      fs.renameSync(target, backup);
    }
    try {
      fs.renameSync(stage, target);
    } catch (err) {
      if (backup && fs.existsSync(backup)) {
        try {
          if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
          fs.renameSync(backup, target);
        } catch {
          /* best effort restore */
        }
      }
      throw err;
    }
    if (backup) fs.rmSync(backup, { recursive: true, force: true });
  } finally {
    fs.rmSync(stageRoot, { recursive: true, force: true });
  }
  return target;
}

function formatProblems(problems) {
  return problems.map((p) => `${p.type}${p.file ? `: ${p.file}` : ''}`).join(', ');
}

/**
 * Restore a previous snapshot. The current state must be intact and remain in
 * history; no snapshot is deleted or rewritten, only the cursor moves.
 */
export function rollbackSkill(root, name, entry, targetId) {
  const target = path.join(skillsDir(root), name);
  const installedProblems = verifySkillDir(target, entry);
  if (installedProblems.length > 0) {
    throw new Error(
      `installed skill "${name}" has local modifications (${formatProblems(installedProblems)}); refusing to rollback`
    );
  }
  const doc = loadHistory(root, name);
  if (doc.snapshots.length === 0) throw new Error(`no history for "${name}"`);

  // Reconcile the cursor with the lockfile if it is missing or stale.
  let cursorEntry = doc.cursor >= 0 ? doc.snapshots[doc.cursor] : null;
  if (!cursorEntry || cursorEntry.entry?.integrity !== entry.integrity) {
    doc.cursor = -1;
    for (let i = doc.snapshots.length - 1; i >= 0; i--) {
      if (doc.snapshots[i].entry?.integrity === entry.integrity) {
        doc.cursor = i;
        break;
      }
    }
    if (doc.cursor < 0) {
      throw new Error(
        `current state of "${name}" is not recorded in history; run \`skilllocks upgrade --apply --yes\` to snapshot before replacing it`
      );
    }
  }

  let targetIndex;
  if (targetId) {
    const exact = doc.snapshots.findIndex((s) => s.id === targetId);
    if (exact >= 0) {
      targetIndex = exact;
    } else {
      const matches = doc.snapshots
        .map((s, i) => (s.id.startsWith(targetId) ? i : -1))
        .filter((i) => i >= 0);
      if (matches.length === 0) throw new Error(`unknown snapshot "${targetId}" for "${name}"`);
      if (matches.length > 1) {
        throw new Error(
          `ambiguous snapshot prefix "${targetId}" for "${name}": ${matches.map((i) => doc.snapshots[i].id).join(', ')}`
        );
      }
      targetIndex = matches[0];
    }
  } else {
    const current = doc.snapshots[doc.cursor];
    const parentIndex = current?.parentId
      ? doc.snapshots.findIndex((s) => s.id === current.parentId)
      : -1;
    if (parentIndex >= 0) {
      targetIndex = parentIndex;
    } else {
      if (doc.cursor <= 0) throw new Error(`no earlier snapshot for "${name}"`);
      targetIndex = doc.cursor - 1;
    }
  }

  const snap = doc.snapshots[targetIndex];
  if (snap.entry?.integrity === entry.integrity) {
    throw new Error(`"${name}" is already at snapshot ${snap.id}`);
  }
  const snapDir = path.join(historyRoot(root, name), snap.id);
  const snapProblems = verifySkillDir(snapDir, snap.entry);
  if (snapProblems.length > 0) {
    throw new Error(`snapshot ${snap.id} is corrupted (${formatProblems(snapProblems)})`);
  }

  swapSkillDir(root, name, snapDir);
  const lock = loadLock(root);
  lock.skills[name] = clone(snap.entry);
  saveLock(root, lock);
  doc.cursor = targetIndex;
  saveHistory(root, name, doc);

  return {
    name,
    from: {
      version: entry.version,
      integrity: entry.integrity,
      commit: entry.source?.commit || null,
    },
    to: {
      version: snap.entry.version,
      integrity: snap.entry.integrity,
      commit: snap.entry.source?.commit || null,
    },
    snapshot: { id: snap.id, at: snap.at, action: snap.action },
  };
}
