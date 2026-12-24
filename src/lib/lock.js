import fs from 'node:fs';
import path from 'node:path';

export const LOCKFILE = 'skills.lock.json';
export const SKILLS_DIR = 'skills';
export const STATE_DIR = '.skilllocks';
export const LOCKFILE_VERSION = 1;

export function resolveRoot(cwd) {
  return path.resolve(cwd || process.cwd());
}

export function lockPath(root) {
  return path.join(root, LOCKFILE);
}

export function skillsDir(root) {
  return path.join(root, SKILLS_DIR);
}

export function stateDir(root) {
  return path.join(root, STATE_DIR);
}

export function emptyLock() {
  return { lockfileVersion: LOCKFILE_VERSION, skills: {} };
}

export function loadLock(root) {
  const file = lockPath(root);
  if (!fs.existsSync(file)) return emptyLock();
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`cannot parse ${LOCKFILE}: ${err.message}`);
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Error(`invalid ${LOCKFILE}: expected an object`);
  }
  if (doc.lockfileVersion !== LOCKFILE_VERSION) {
    throw new Error(
      `unsupported lockfileVersion ${doc.lockfileVersion}; expected ${LOCKFILE_VERSION}`
    );
  }
  if (!doc.skills || typeof doc.skills !== 'object' || Array.isArray(doc.skills)) {
    throw new Error(`invalid ${LOCKFILE}: "skills" must be an object`);
  }
  return doc;
}

export function saveLock(root, doc) {
  fs.writeFileSync(lockPath(root), `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
}

export function sortedSkillEntries(doc) {
  return Object.entries(doc.skills).sort(([a], [b]) => a.localeCompare(b));
}
