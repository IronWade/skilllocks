import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  IGNORED_DIRS,
  MAX_FILE_BYTES,
  MAX_SKILL_BYTES,
  NAME_RE,
  hashTree,
  parseFrontmatter,
  toPosix,
  walkFiles,
} from './util.js';

export function isGitSource(source) {
  return (
    /^(https?:\/\/|file:\/\/|git@|ssh:\/\/|git:\/\/)/.test(source) || /\.git(\/)?$/.test(source)
  );
}

export function assertValidName(name) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) {
    throw new Error(
      `invalid skill name "${name}": use 1-64 chars of letters, digits, dot, underscore or hyphen`
    );
  }
}

export function readSkillMeta(dir) {
  const md = path.join(dir, 'SKILL.md');
  if (!fs.existsSync(md)) {
    throw new Error(`not a skill: SKILL.md not found in ${dir}`);
  }
  const fm = parseFrontmatter(fs.readFileSync(md, 'utf8'));
  return {
    name: String(fm.data.name || '').trim(),
    description: String(fm.data.description || '').trim(),
    version: String(fm.data.version || '0.0.0').trim() || '0.0.0',
    hasFrontmatter: fm.hasFrontmatter,
  };
}

/**
 * Find the skill directory inside a source tree: root first, then up to two levels deep.
 */
export function locateSkillDir(dir, maxDepth = 2) {
  const search = (current, depth) => {
    if (fs.existsSync(path.join(current, 'SKILL.md'))) return [current];
    if (depth >= maxDepth) return [];
    const out = [];
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (!entry.isDirectory() || IGNORED_DIRS.has(entry.name)) continue;
      out.push(...search(path.join(current, entry.name), depth + 1));
    }
    return out;
  };
  const found = search(dir, 0);
  if (found.length === 0) throw new Error(`no SKILL.md found under ${dir}`);
  if (found.length > 1) {
    const rels = found.map((d) => toPosix(path.relative(dir, d)) || '.');
    throw new Error(
      `multiple skills found (${rels.join(', ')}); pass --path <subdir> to choose one`
    );
  }
  return found[0];
}

export function validatePayload(dir) {
  const files = walkFiles(dir);
  if (files.length === 0) throw new Error('skill contains no files');
  let total = 0;
  for (const rel of files) {
    const size = fs.statSync(path.join(dir, rel)).size;
    if (size > MAX_FILE_BYTES) {
      throw new Error(
        `file too large (${rel}): limit is ${MAX_FILE_BYTES / 1024 / 1024} MB per file`
      );
    }
    total += size;
  }
  if (total > MAX_SKILL_BYTES) {
    throw new Error(
      `skill too large: limit is ${MAX_SKILL_BYTES / 1024 / 1024} MB per skill`
    );
  }
  return files;
}

export function copyTree(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const rel of walkFiles(src)) {
    const from = path.join(src, rel);
    const to = path.join(dest, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
}

/**
 * Materialize a local or git source into a temporary directory.
 * Returns { dir, source } where `dir` is a validated skill directory.
 */
export function materializeSource(root, sourceArg, opts = {}) {
  const cleanups = [];
  const cleanup = () => {
    for (const fn of cleanups.reverse()) {
      try {
        fn();
      } catch {
        /* best effort */
      }
    }
  };

  try {
    if (isGitSource(sourceArg)) {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skilllocks-git-'));
      cleanups.push(() => fs.rmSync(tmp, { recursive: true, force: true }));
      const repo = path.join(tmp, 'repo');
      const args = ['clone', '--depth', '1', '--quiet'];
      if (opts.ref) args.push('--branch', opts.ref);
      args.push(sourceArg, repo);
      // Inherit stderr (never pipe stdio: piped child stdio is unavailable in
      // some restricted environments, and users should see git's own errors).
      const clone = spawnSync('git', args, { stdio: ['ignore', 'ignore', 'inherit'] });
      if (clone.error) {
        throw new Error(`failed to start git for ${sourceArg}: ${clone.error.message}`);
      }
      if (clone.status !== 0) {
        throw new Error(`git clone failed for ${sourceArg} (exit code ${clone.status})`);
      }
      // Resolve HEAD via a file descriptor instead of piping stdout.
      const commitFile = path.join(tmp, 'commit.txt');
      const fd = fs.openSync(commitFile, 'w');
      let rev;
      try {
        rev = spawnSync('git', ['-C', repo, 'rev-parse', 'HEAD'], {
          stdio: ['ignore', fd, 'inherit'],
        });
      } finally {
        fs.closeSync(fd);
      }
      if (rev.error || rev.status !== 0) {
        throw new Error(
          `could not resolve cloned commit for ${sourceArg}${rev.error ? `: ${rev.error.message}` : ''}`
        );
      }
      const commit = fs.readFileSync(commitFile, 'utf8').trim();
      if (!/^[0-9a-f]{40,64}$/i.test(commit)) {
        throw new Error(`unexpected commit id from git: ${JSON.stringify(commit)}`);
      }
      let skillDir = repo;
      if (opts.path) {
        skillDir = path.resolve(repo, opts.path);
        if (!skillDir.startsWith(repo + path.sep) && skillDir !== repo) {
          throw new Error(`--path escapes the repository: ${opts.path}`);
        }
        if (!fs.existsSync(path.join(skillDir, 'SKILL.md'))) {
          throw new Error(`no SKILL.md in ${opts.path}`);
        }
      } else {
        skillDir = locateSkillDir(repo);
      }
      return {
        dir: skillDir,
        source: {
          type: 'git',
          url: sourceArg,
          path: opts.path ? toPosix(path.relative(repo, skillDir)) || '.' : null,
          ref: opts.ref || null,
          commit,
        },
        cleanup,
        commit,
      };
    }

    const resolved = path.resolve(root, sourceArg);
    if (!fs.existsSync(resolved)) {
      throw new Error(`source not found: ${sourceArg}`);
    }
    const stat = fs.statSync(resolved);
    let skillDir = resolved;
    if (stat.isDirectory()) {
      skillDir = opts.path
        ? path.resolve(resolved, opts.path)
        : locateSkillDir(resolved);
      if (!fs.existsSync(path.join(skillDir, 'SKILL.md'))) {
        throw new Error(`no SKILL.md found in ${opts.path || resolved}`);
      }
    } else if (path.basename(resolved) === 'SKILL.md') {
      skillDir = path.dirname(resolved);
    } else {
      throw new Error('source must be a git URL, a directory, or a SKILL.md file');
    }
    const rel = path.relative(root, skillDir);
    const stored =
      rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? toPosix(rel) : toPosix(skillDir);
    return {
      dir: skillDir,
      source: { type: 'local', path: stored },
      cleanup,
    };
  } catch (err) {
    cleanup();
    throw err;
  }
}

export function buildLockEntry(dir, source) {
  const meta = readSkillMeta(dir);
  validatePayload(dir);
  if (!meta.name) throw new Error('SKILL.md frontmatter is missing "name"');
  assertValidName(meta.name);
  const { files, integrity } = hashTree(dir);
  return {
    entry: {
      version: meta.version,
      description: meta.description,
      source,
      integrity,
      files,
    },
    meta,
  };
}
