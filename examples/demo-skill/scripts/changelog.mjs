import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function renderChangelog(input) {
  const groups = { feat: [], fix: [], docs: [], other: [] };
  for (const raw of input.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const match = line.match(/^(\w+)(?:\([^)]*\))?!?:\s*(.+)$/);
    if (!match) {
      groups.other.push(line);
      continue;
    }
    const type = match[1].toLowerCase();
    const text = match[2].trim();
    if (type === 'feat' || type === 'feature') groups.feat.push(text);
    else if (type === 'fix') groups.fix.push(text);
    else if (type === 'docs' || type === 'doc') groups.docs.push(text);
    else groups.other.push(`${type}: ${text}`);
  }

  const titles = {
    feat: 'Features',
    fix: 'Fixes',
    docs: 'Documentation',
    other: 'Other',
  };
  const out = [];
  for (const key of ['feat', 'fix', 'docs', 'other']) {
    if (groups[key].length === 0) continue;
    out.push(`## ${titles[key]}`, '');
    for (const item of groups[key]) out.push(`- ${item}`);
    out.push('');
  }
  return out.length ? `${out.join('\n').trimEnd()}\n` : 'No changes.\n';
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  process.stdout.write(renderChangelog(fs.readFileSync(0, 'utf8')));
}
