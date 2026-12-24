import fs from 'node:fs';
import path from 'node:path';

// Pure-JS textual diff with hard caps: a malicious or huge upstream file must
// never make `upgrade --check` allocate unbounded memory or dump endless output.
const MAX_DIFF_LINES = 3000;
const MAX_DIFF_CELLS = 4_000_000;
const HUNK_CONTEXT = 3;
const MAX_HUNK_LINES = 120;
const MAX_TOTAL_HUNK_LINES = 300;

function readLines(full) {
  const buf = fs.readFileSync(full);
  if (buf.includes(0)) return { binary: true, lines: null };
  const lines = buf.toString('utf8').split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return { binary: false, lines };
}

function displayLine(line) {
  // Make CR visible so CRLF-only edits do not render as identical +/- lines.
  return line.endsWith('\r') ? `${line.slice(0, -1)}\u240D` : line;
}

function lcsOps(a, b) {
  const n = a.length;
  const m = b.length;
  const cols = m + 1;
  const dp = new Uint32Array((n + 1) * cols);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const idx = i * cols + j;
      dp[idx] =
        a[i] === b[j]
          ? dp[(i + 1) * cols + j + 1] + 1
          : Math.max(dp[(i + 1) * cols + j], dp[i * cols + j + 1]);
    }
  }
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: 'ctx', line: a[i] });
      i++;
      j++;
    } else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) {
      ops.push({ type: 'del', line: a[i] });
      i++;
    } else {
      ops.push({ type: 'add', line: b[j] });
      j++;
    }
  }
  while (i < n) ops.push({ type: 'del', line: a[i++] });
  while (j < m) ops.push({ type: 'add', line: b[j++] });
  return ops;
}

function makeHunks(ops) {
  if (ops.length === 0) return { hunks: [], truncated: false };
  const oldBefore = new Array(ops.length + 1);
  const newBefore = new Array(ops.length + 1);
  oldBefore[0] = 1;
  newBefore[0] = 1;
  for (let i = 0; i < ops.length; i++) {
    oldBefore[i + 1] = oldBefore[i] + (ops[i].type !== 'add' ? 1 : 0);
    newBefore[i + 1] = newBefore[i] + (ops[i].type !== 'del' ? 1 : 0);
  }
  const ranges = [];
  for (let i = 0; i < ops.length; i++) {
    if (ops[i].type === 'ctx') continue;
    const s = Math.max(0, i - HUNK_CONTEXT);
    const e = Math.min(ops.length, i + HUNK_CONTEXT + 1);
    const last = ranges[ranges.length - 1];
    if (last && s <= last.e) last.e = Math.max(last.e, e);
    else ranges.push({ s, e });
  }
  let budget = MAX_TOTAL_HUNK_LINES;
  let truncated = false;
  const hunks = [];
  const prefix = { ctx: ' ', add: '+', del: '-' };
  for (const r of ranges) {
    if (budget <= 0) {
      truncated = true;
      break;
    }
    const slice = ops.slice(r.s, r.e);
    const take = slice.slice(0, Math.min(MAX_HUNK_LINES, budget));
    if (take.length < slice.length) truncated = true;
    budget -= take.length;
    hunks.push({
      oldStart: oldBefore[r.s],
      oldLines: oldBefore[r.e] - oldBefore[r.s],
      newStart: newBefore[r.s],
      newLines: newBefore[r.e] - newBefore[r.s],
      lines: take.map((op) => `${prefix[op.type]}${displayLine(op.line)}`),
    });
  }
  return { hunks, truncated };
}

function singleSideDiff(lines, status) {
  const shown = lines.slice(0, MAX_TOTAL_HUNK_LINES);
  const truncated = shown.length < lines.length;
  const prefix = status === 'added' ? '+' : '-';
  const hunks = lines.length
    ? [
        {
          oldStart: status === 'added' ? 0 : 1,
          oldLines: status === 'added' ? 0 : lines.length,
          newStart: status === 'added' ? 1 : 0,
          newLines: status === 'added' ? lines.length : 0,
          lines: shown.map((line) => `${prefix}${displayLine(line)}`),
        },
      ]
    : [];
  return {
    binary: false,
    linesAdded: status === 'added' ? lines.length : 0,
    linesRemoved: status === 'removed' ? lines.length : 0,
    hunks,
    truncated,
  };
}

function diffText(oldLines, newLines) {
  if (
    oldLines.length > MAX_DIFF_LINES ||
    newLines.length > MAX_DIFF_LINES ||
    (oldLines.length + 1) * (newLines.length + 1) > MAX_DIFF_CELLS
  ) {
    return {
      binary: false,
      linesAdded: null,
      linesRemoved: null,
      hunks: [],
      truncated: true,
      reason: 'file too large for line-level diff',
    };
  }
  const ops = lcsOps(oldLines, newLines);
  let linesAdded = 0;
  let linesRemoved = 0;
  for (const op of ops) {
    if (op.type === 'add') linesAdded++;
    else if (op.type === 'del') linesRemoved++;
  }
  const { hunks, truncated } = makeHunks(ops);
  const result = { binary: false, linesAdded, linesRemoved, hunks, truncated };
  if (linesAdded === 0 && linesRemoved === 0) {
    result.note = 'no line-level difference (line endings or trailing newline changed)';
  }
  return result;
}

/**
 * Compare two skill trees. Returns file-level status plus capped unified hunks
 * for text files; binary and oversized files fall back to metadata only.
 */
export function computeTreeDiff(oldDir, newDir, oldFiles, newFiles) {
  const oldMap = oldFiles || {};
  const newMap = newFiles || {};
  const paths = [...new Set([...Object.keys(oldMap), ...Object.keys(newMap)])].sort();
  const files = [];
  const summary = { added: 0, modified: 0, removed: 0, unchanged: 0 };

  for (const rel of paths) {
    const inOld = Object.prototype.hasOwnProperty.call(oldMap, rel);
    const inNew = Object.prototype.hasOwnProperty.call(newMap, rel);
    if (inOld && inNew && oldMap[rel] === newMap[rel]) {
      summary.unchanged++;
      continue;
    }
    if (!inOld && inNew) {
      const { binary, lines } = readLines(path.join(newDir, rel));
      summary.added++;
      files.push(
        binary
          ? { path: rel, status: 'added', binary: true, linesAdded: null, linesRemoved: null, hunks: [], truncated: false }
          : { path: rel, status: 'added', ...singleSideDiff(lines, 'added') }
      );
    } else if (inOld && !inNew) {
      const { binary, lines } = readLines(path.join(oldDir, rel));
      summary.removed++;
      files.push(
        binary
          ? { path: rel, status: 'removed', binary: true, linesAdded: null, linesRemoved: null, hunks: [], truncated: false }
          : { path: rel, status: 'removed', ...singleSideDiff(lines, 'removed') }
      );
    } else {
      const oldRead = readLines(path.join(oldDir, rel));
      const newRead = readLines(path.join(newDir, rel));
      summary.modified++;
      if (oldRead.binary || newRead.binary) {
        files.push({ path: rel, status: 'modified', binary: true, linesAdded: null, linesRemoved: null, hunks: [], truncated: false });
      } else {
        files.push({ path: rel, status: 'modified', ...diffText(oldRead.lines, newRead.lines) });
      }
    }
  }
  return { summary, files };
}
