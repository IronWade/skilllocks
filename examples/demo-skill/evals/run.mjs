import assert from 'node:assert/strict';
import fs from 'node:fs';
import { renderChangelog } from '../scripts/changelog.mjs';

const md = fs.readFileSync('SKILL.md', 'utf8');
assert.match(md, /^---\r?\n/, 'SKILL.md must start with YAML frontmatter');
assert.match(md, /^name:\s*demo-changelog\s*$/m, 'frontmatter name');

const out = renderChangelog(
  'feat(cli): add audit command\nfix: verify hashes\ndocs: add README\nchore: bump deps\n'
);
assert.match(out, /## Features\n\n- add audit command/);
assert.match(out, /## Fixes\n\n- verify hashes/);
assert.match(out, /## Documentation\n\n- add README/);
assert.match(out, /## Other\n\n- chore: bump deps/);

console.log('demo eval passed: changelog grouping is correct');
