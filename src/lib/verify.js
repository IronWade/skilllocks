import fs from 'node:fs';
import path from 'node:path';
import { hashTree } from './util.js';
import { skillsDir } from './lock.js';

/**
 * Compare an installed skill directory against its lock entry.
 * Returns a list of problems; an empty list means the tree is intact.
 */
export function verifySkillDir(dir, entry) {
  if (!fs.existsSync(dir)) {
    return [{ type: 'missing-dir', message: 'skill directory is missing' }];
  }
  let actual;
  try {
    actual = hashTree(dir);
  } catch (err) {
    return [{ type: 'unreadable', message: err.message }];
  }
  const expected = entry.files || {};
  const problems = [];
  for (const rel of Object.keys(expected).sort()) {
    if (!(rel in actual.files)) {
      problems.push({ type: 'missing', file: rel, message: 'listed in lockfile but missing on disk' });
    } else if (actual.files[rel] !== expected[rel]) {
      problems.push({ type: 'modified', file: rel, message: 'content hash differs from lockfile' });
    }
  }
  for (const rel of Object.keys(actual.files).sort()) {
    if (!(rel in expected)) {
      problems.push({ type: 'extra', file: rel, message: 'present on disk but not in lockfile' });
    }
  }
  if (problems.length === 0 && actual.integrity !== entry.integrity) {
    problems.push({ type: 'integrity', message: 'aggregate integrity does not match lockfile' });
  }
  return problems;
}

/**
 * Verify a whole lockfile, including directories in skills/ that are not locked.
 */
export function verifyLock(root, lock) {
  const results = [];
  for (const [name, entry] of Object.entries(lock.skills).sort(([a], [b]) =>
    a.localeCompare(b)
  )) {
    const dir = path.join(skillsDir(root), name);
    results.push({ name, dir, problems: verifySkillDir(dir, entry), locked: true });
  }
  const base = skillsDir(root);
  if (fs.existsSync(base)) {
    for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (entry.name in lock.skills) continue;
      results.push({
        name: entry.name,
        dir: path.join(base, entry.name),
        problems: [{ type: 'unlocked', message: 'directory exists in skills/ but is not in the lockfile' }],
        locked: false,
      });
    }
  }
  results.sort((a, b) => a.name.localeCompare(b.name));
  return { ok: results.every((r) => r.problems.length === 0), skills: results };
}
