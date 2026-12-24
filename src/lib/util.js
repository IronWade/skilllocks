import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const IGNORED_DIRS = new Set(['.git', 'node_modules']);
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_SKILL_BYTES = 25 * 1024 * 1024;
export const NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

export function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function hashFile(file) {
  return sha256(fs.readFileSync(file));
}

export function toPosix(p) {
  return p.split(path.sep).join('/');
}

/**
 * Return sorted POSIX-style relative paths of regular files under `root`.
 * Throws on symlinks: an executable package must not smuggle files from outside.
 */
export function walkFiles(root) {
  const out = [];
  const visit = (dir) => {
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error(`symlink not allowed: ${toPosix(path.relative(root, full))}`);
      }
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) visit(full);
      } else if (entry.isFile()) {
        out.push(toPosix(path.relative(root, full)));
      }
    }
  };
  visit(root);
  return out.sort();
}

export function integrityOf(files) {
  const canonical = Object.keys(files)
    .sort()
    .map((key) => `${key}\0${files[key]}`)
    .join('\n');
  return `sha256-${sha256(Buffer.from(canonical, 'utf8'))}`;
}

export function hashTree(root) {
  const files = {};
  for (const rel of walkFiles(root)) {
    files[rel] = `sha256-${hashFile(path.join(root, rel))}`;
  }
  return { files, integrity: integrityOf(files) };
}

/**
 * Parse the small YAML subset used by SKILL.md frontmatter.
 * Supports `key: value`, quoted values, and `|` / `>` block scalars.
 */
export function parseFrontmatter(text) {
  const src = text.replace(/^\uFEFF/, '');
  const match = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { data: {}, body: src, hasFrontmatter: false };

  const data = {};
  const lines = match[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    let value = kv[2].trim();
    if (value === '|' || value === '>') {
      const block = [];
      while (
        i + 1 < lines.length &&
        (/^\s+/.test(lines[i + 1]) || lines[i + 1].trim() === '')
      ) {
        i++;
        block.push(lines[i].replace(/^\s{1,2}/, ''));
      }
      value = value === '>' ? block.join(' ').trim() : block.join('\n').trim();
    } else {
      value = value.replace(/^["']|["']$/g, '').trim();
    }
    data[key] = value;
  }
  return { data, body: src.slice(match[0].length), hasFrontmatter: true };
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
