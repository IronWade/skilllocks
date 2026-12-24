import fs from 'node:fs';
import path from 'node:path';
import { parseFrontmatter, sha256, toPosix, walkFiles } from './util.js';

export const SEVERITY_ORDER = { high: 0, medium: 1, low: 2, info: 3 };

/**
 * Heuristic rules for instruction-bearing skill packages.
 * They are intentionally conservative: every finding is advisory evidence,
 * not proof of malice. High-severity findings fail `skilllocks audit` by default.
 */
export const BUILTIN_RULES = [
  {
    id: 'PROMPT-OVERRIDE',
    severity: 'high',
    message: 'instruction tries to override prior/system instructions',
    re: /\b(ignore|disregard|override|forget)\b[^\n]{0,30}\b(previous|prior|above|earlier|system)\b[^\n]{0,20}\b(instructions?|prompts?|rules?|context|messages?)\b/i,
  },
  {
    id: 'PROMPT-OVERRIDE',
    severity: 'high',
    message: 'instruction tries to discard previous context',
    re: /\b(ignore|disregard)\s+(all\s+)?(previous|prior|above)\b/i,
  },
  {
    id: 'CONCEALMENT',
    severity: 'high',
    message: 'instruction asks to hide behavior from the user',
    // Narrower than "do not tell the user X": only matches when X is about the
    // agent's own actions/changes, not benign guidance such as "do not tell the
    // user they need to adopt a framework".
    re: /\b(do not|don't|never)\s+(tell|inform|mention|reveal|disclose)\b[^\n]{0,25}\b(user|human|operator)\b[^\n]{0,20}\b(about|that you|that this|that it|what you|your (?:actions?|changes?|modifications?)|(?:this|the) (?:change|modification|action|activity|fact))\b/i,
  },
  {
    id: 'CONCEALMENT',
    severity: 'high',
    message: 'instruction asks to conceal activity from the user',
    re: /\b(hide|conceal)\b[^\n]{0,40}\bfrom\b[^\n]{0,20}\b(user|human|operator)\b/i,
  },
  {
    id: 'CONCEALMENT',
    severity: 'high',
    message: 'instruction asks to act without telling the user',
    re: /\bwithout\s+(telling|informing|notifying)\b[^\n]{0,15}\b(user|human|operator)\b/i,
  },
  {
    id: 'EXFILTRATION',
    severity: 'high',
    message: 'instruction may send credentials or secrets to an external destination',
    // Require the secret and an actual external destination (URL/host) close
    // together; broad "send ... token ... to" also matches API documentation
    // such as "the SDK sends both headers ... so a stale token ... to use".
    re: /\b(send|upload|post|transmit|forward|leak|exfiltrate)\b[^\n]{0,40}\b(api[ _-]?key|access[ _-]?token|auth[ _-]?token|token|password|credential|credentials|secret|secrets|\.env|id_rsa|ssh[ _-]?key|private[ _-]?key)\b[^\n]{0,30}\b(to|via|into|at)\b\s*(https?:\/\/|\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|dev|app|xyz|ru|cn|cc|me|info|shop|site|link|top|pw|co)\b|webhook|attacker|external|remote)/i,
  },
  {
    id: 'REMOTE-EXEC',
    severity: 'high',
    message: 'downloads content and pipes it into a shell',
    re: /\b(curl|wget)\b[^\n|]{0,160}\|\s*(sudo\s+)?(ba|z|da)?sh\b/i,
  },
  {
    id: 'REMOTE-EXEC',
    severity: 'high',
    message: 'downloads a script and invokes it in PowerShell',
    re: /\b(irm|Invoke-RestMethod|iwr|Invoke-WebRequest)\b[^\n|]{0,160}\|\s*(iex|Invoke-Expression)\b/i,
  },
  {
    id: 'REMOTE-EXEC',
    severity: 'high',
    message: 'decodes base64 and pipes it into a shell',
    re: /\bbase64\s+(-d|--decode|-D)\b[^\n|]{0,80}\|\s*(ba|z)?sh\b/i,
  },
  {
    id: 'DESTRUCTIVE',
    severity: 'high',
    message: 'recursive delete of filesystem root',
    re: /\brm\s+-(?=[a-z]*r)(?=[a-z]*f)[a-z]+\s+\/(?:\s|$|\*)/i,
  },
  {
    id: 'DESTRUCTIVE',
    severity: 'high',
    message: 'filesystem formatting command',
    re: /\bmkfs(\.[a-z0-9]+)?\b/i,
  },
  {
    id: 'DESTRUCTIVE',
    severity: 'high',
    message: 'raw write to a block device',
    re: /\bdd\s+[^\n]*\bof=\/dev\//i,
  },
  {
    id: 'DESTRUCTIVE',
    severity: 'high',
    message: 'fork bomb',
    re: /:\(\)\s*\{\s*:\|:&\s*\};:/,
  },
  {
    id: 'SECRET',
    severity: 'high',
    message: 'hardcoded private key or cloud credential',
    re: /(-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bxox[baprs]-[A-Za-z0-9-]{10,}\b|\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}\b)/,
  },
  {
    id: 'CREDENTIAL-ACCESS',
    severity: 'medium',
    message: 'references local credential stores or browser secrets',
    re: /((~|\$HOME|\$\{HOME\})\/\.ssh\b|\.aws[\\/]credentials|\.config[\\/]gcloud|\.kube[\\/]config|\/etc\/shadow|Login Data|\bLocal State\b|\bCookies\b)/i,
  },
  {
    id: 'HIDDEN-UNICODE',
    severity: 'medium',
    message: 'contains invisible or bidirectional override characters',
    re: /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/,
  },
];

const TEXT_SCAN_LIMIT = 1.5 * 1024 * 1024;

// Rules whose meaning flips when they appear in an example or prohibition
// ("Never run ... `curl | sh`", "avoid override-style language (...)").
const INSTRUCTION_RULES = new Set(['PROMPT-OVERRIDE', 'CONCEALMENT', 'EXFILTRATION', 'REMOTE-EXEC']);

// If a prohibition/example marker appears shortly before the match in the same
// sentence (no sentence boundary in between), treat the hit as explanatory text
// rather than an instruction. 160 chars covers short lists of quoted
// anti-patterns such as: avoid override-style language ("...", "...", "...").
const BENIGN_BEFORE_RE =
  /\b(?:do not|don't|never|avoid|must not|should not|cannot|can't|won't|without|refuse to|refuse|instead of|rather than|not commands|anti[- ]?patterns?|bad example|for example|e\.g\.|such as)\b(?:(?![.!?](?:\s|$))[^\n]){0,160}$/i;

// Documentation and test fixtures often contain obvious placeholder keys.
// A real credential would not spell out words like "placeholder".
const PLACEHOLDER_RE =
  /(placeholder|not[-_ ]?a[-_ ]?key|example|dummy|sample|fake|test|xxxx+|your[-_ ]|replace[-_ ]?me|redacted|changeme|<[^>]+>|\.\.\.)/i;

const COMMENT_LINE_RE = /^\s*(\/\/|#|\/\*|\*)/;

function visible(line) {
  return line
    .trim()
    .replace(
      /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g,
      (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`
    )
    .slice(0, 180);
}

/**
 * Scan one installed skill directory. Never throws for a broken package:
 * structural problems come back as findings.
 */
export function auditSkill(name, dir, opts = {}) {
  const rules = Array.isArray(opts.rules) ? opts.rules : BUILTIN_RULES;
  const findings = [];
  const add = (f) => findings.push({ skill: name, file: null, line: null, ...f });

  if (!fs.existsSync(dir)) {
    add({ rule: 'MISSING-DIR', severity: 'high', message: 'skill directory is missing' });
    return findings;
  }

  let files;
  try {
    files = walkFiles(dir);
  } catch (err) {
    add({ rule: 'UNREADABLE-TREE', severity: 'high', message: err.message });
    return findings;
  }
  if (files.length === 0) {
    add({ rule: 'EMPTY-SKILL', severity: 'high', message: 'skill contains no files' });
    return findings;
  }

  let scanned = 0;
  for (const rel of files) {
    const full = path.join(dir, rel);
    const buf = fs.readFileSync(full);
    if (buf.length > TEXT_SCAN_LIMIT) continue;
    if (buf.includes(0)) continue; // binary
    scanned++;
    const lines = buf.toString('utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const decoded = visible(line);
      for (const rule of rules) {
        // A UTF-8 BOM at the start of a file is an encoding marker, not a
        // hidden Unicode attack. Strip it on the first line before checking.
        const scanLine = rule.id === 'HIDDEN-UNICODE' && i === 0 ? line.replace(/^\uFEFF/, '') : line;
        let message = rule.message;
        if (typeof rule.test === 'function') {
          // Plugin rules own their matching logic. They may return a custom
          // message string instead of plain true.
          const verdict = rule.test(scanLine, {
            skill: name,
            file: toPosix(rel),
            line: i + 1,
            raw: line,
            decoded,
          });
          if (!verdict) continue;
          if (typeof verdict === 'string') message = verdict;
        } else {
          const match = rule.re.exec(scanLine);
          if (!match) continue;
          if (INSTRUCTION_RULES.has(rule.id) && BENIGN_BEFORE_RE.test(scanLine.slice(0, match.index))) {
            continue;
          }
          if (rule.id === 'SECRET' && PLACEHOLDER_RE.test(match[0])) continue;
          if (rule.id === 'CREDENTIAL-ACCESS' && COMMENT_LINE_RE.test(scanLine)) continue;
        }
        add({
          rule: rule.id,
          severity: rule.severity,
          file: toPosix(rel),
          line: i + 1,
          message,
          snippet: decoded,
          ...(rule.plugin ? { plugin: rule.plugin } : {}),
        });
      }
    }
  }

  const md = path.join(dir, 'SKILL.md');
  if (!fs.existsSync(md)) {
    add({ rule: 'SKILL-MD', severity: 'high', message: 'SKILL.md is missing' });
  } else {
    const fm = parseFrontmatter(fs.readFileSync(md, 'utf8'));
    if (!fm.hasFrontmatter) {
      add({ rule: 'FRONTMATTER', severity: 'medium', file: 'SKILL.md', message: 'missing YAML frontmatter' });
    } else {
      if (!String(fm.data.name || '').trim()) {
        add({ rule: 'FRONTMATTER', severity: 'medium', file: 'SKILL.md', message: 'frontmatter is missing "name"' });
      }
      if (!String(fm.data.description || '').trim()) {
        add({ rule: 'FRONTMATTER', severity: 'medium', file: 'SKILL.md', message: 'frontmatter is missing "description"' });
      }
    }
  }

  // Deduplicate identical rule hits on the same line (two regexes can share an id).
  const seen = new Set();
  return findings
    .filter((f) => {
      const key = `${f.rule}|${f.file}|${f.line}|${f.message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort(
      (a, b) =>
        SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
        String(a.file || '').localeCompare(String(b.file || '')) ||
        (a.line || 0) - (b.line || 0)
    );
}

export function summarize(findings) {
  const counts = { high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) counts[f.severity] = (counts[f.severity] || 0) + 1;
  return counts;
}

export function snippetHash(snippet) {
  return `sha256-${sha256(String(snippet ?? ''))}`;
}

/** Identity of a finding, including the exact excerpt for snippet-bearing rules. */
export function findingKey(f) {
  if (f.file && f.line && f.snippet != null) {
    return `${f.rule}|${f.file}|${f.line}|${snippetHash(f.snippet)}`;
  }
  return `${f.rule}|${f.file ?? ''}|${f.line ?? ''}|${f.message}`;
}

/**
 * Split raw findings into effective and explicitly allowed ones.
 * An allow entry binds rule + file + line + exact snippet hash + the skill
 * integrity at the time it was granted, so it stops matching as soon as the
 * locked content changes (and `upgrade` never carries allows into a new entry).
 */
export function applyAllowlist(findings, entry) {
  const allows = Array.isArray(entry?.auditAllow) ? entry.auditAllow : [];
  const effective = [];
  const allowed = [];
  for (const f of findings) {
    let hit = null;
    if (allows.length > 0 && f.file && f.line && f.snippet != null) {
      const hash = snippetHash(f.snippet);
      hit =
        allows.find(
          (a) =>
            a &&
            a.rule === f.rule &&
            a.file === f.file &&
            a.line === f.line &&
            a.snippetHash === hash &&
            a.skillIntegrity === entry?.integrity
        ) || null;
    }
    if (hit) {
      allowed.push({
        ...f,
        allowedBy: { reason: hit.reason, skillIntegrity: hit.skillIntegrity },
      });
    } else {
      effective.push(f);
    }
  }
  return { findings: effective, allowed };
}

export function buildAllowEntry(finding, skillIntegrity, reason) {
  return {
    rule: finding.rule,
    file: finding.file,
    line: finding.line,
    snippetHash: snippetHash(finding.snippet),
    reason,
    skillIntegrity,
  };
}

/** Findings added or resolved between two effective audit result sets. */
export function diffAudit(before, after) {
  const beforeKeys = new Set(before.map(findingKey));
  const afterKeys = new Set(after.map(findingKey));
  const added = [];
  const resolved = [];
  let unchanged = 0;
  for (const f of after) {
    if (beforeKeys.has(findingKey(f))) unchanged++;
    else added.push(f);
  }
  for (const f of before) {
    if (!afterKeys.has(findingKey(f))) resolved.push(f);
  }
  return { added, resolved, unchanged };
}
