import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const SARIF_VERSION = '2.1.0';
export const SARIF_SCHEMA = 'https://json.schemastore.org/sarif-2.1.0.json';
export const TOOL_INFO_URI = 'https://github.com/IronWade/skilllocks';

const LEVEL_BY_SEVERITY = {
  high: 'error',
  medium: 'warning',
  low: 'note',
  info: 'note',
};

function encodeUriPath(parts) {
  return parts.map((part) => encodeURIComponent(part)).join('/');
}

function fingerprint(ruleId, skill, file, line, message) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify([ruleId, skill || '', file || '', line || 0, message || '']))
    .digest('hex');
}

function ruleIdForProblem(type) {
  const suffix = String(type || 'problem')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `VERIFY-${suffix || 'PROBLEM'}`;
}

/** Convert an audit finding (already shaped like {rule,severity,message,...}) for SARIF. */
export function sarifResultFromFinding(finding) {
  return {
    ruleId: finding.rule,
    severity: finding.severity,
    message: finding.message,
    skill: finding.skill || null,
    file: finding.file || null,
    line: finding.line || null,
    snippet: finding.snippet || null,
    ...(finding.plugin ? { plugin: finding.plugin } : {}),
  };
}

/** Convert verify problems (with file paths relative to the skill directory) for SARIF. */
export function sarifResultsFromProblems(skill, problems, severity = 'high') {
  return (problems || []).map((problem) => ({
    ruleId: ruleIdForProblem(problem.type),
    severity,
    message: `${problem.file ? `${problem.file}: ` : ''}${problem.message}`,
    skill,
    file: problem.file || null,
    line: null,
    snippet: null,
  }));
}

/** Convert the output of verifyLock() into normalized SARIF results. */
export function sarifResultsFromVerify(report) {
  return report.skills.flatMap((skill) => sarifResultsFromProblems(skill.name, skill.problems));
}

/**
 * Build a SARIF 2.1.0 log. Analysis paths are repository-relative
 * (`skills/<name>/<file>`), which is what GitHub code scanning expects for a
 * project checked out at the repository root.
 */
export function buildSarif({ version, results = [], ok = true }) {
  const rules = new Map();
  const sarifResults = results.map((input) => {
    const severity = input.severity in LEVEL_BY_SEVERITY ? input.severity : 'medium';
    const level = LEVEL_BY_SEVERITY[severity];
    const ruleId = String(input.ruleId || 'SKILLLOCKS');
    if (!rules.has(ruleId)) {
      rules.set(ruleId, {
        id: ruleId,
        name: ruleId,
        shortDescription: { text: input.ruleMessage || input.message || ruleId },
        defaultConfiguration: { level },
        properties: {
          tags: ['security', 'supply-chain'],
          ...(input.plugin ? { plugin: input.plugin } : {}),
        },
      });
    }
    const properties = { severity };
    if (input.skill) properties.skill = input.skill;
    if (input.plugin) properties.plugin = input.plugin;
    const result = {
      ruleId,
      level,
      message: { text: String(input.message || ruleId) },
      properties,
      partialFingerprints: {
        'skilllocks/v1': fingerprint(ruleId, input.skill, input.file, input.line, input.message),
      },
    };
    if (input.file) {
      const relative = String(input.file).replace(/\\/g, '/').replace(/^\.\//, '');
      const segments = relative.split('/').filter((part) => part && part !== '.');
      const uri = input.skill
        ? encodeUriPath(['skills', input.skill, ...segments])
        : encodeUriPath(segments);
      const physicalLocation = {
        artifactLocation: { uri, uriBaseId: '%SRCROOT%' },
      };
      if (Number.isInteger(input.line) && input.line > 0) {
        physicalLocation.region = { startLine: input.line };
        if (input.snippet) physicalLocation.region.snippet = { text: String(input.snippet) };
      }
      result.locations = [{ physicalLocation }];
    }
    return result;
  });

  return {
    $schema: SARIF_SCHEMA,
    version: SARIF_VERSION,
    runs: [
      {
        tool: {
          driver: {
            name: 'skilllocks',
            version: String(version),
            semanticVersion: String(version),
            informationUri: TOOL_INFO_URI,
            rules: [...rules.values()],
          },
        },
        invocations: [{ executionSuccessful: !!ok }],
        results: sarifResults,
        properties: { ok: !!ok, resultCount: sarifResults.length },
      },
    ],
  };
}

/** Write a SARIF file relative to the caller's current working directory. */
export function writeSarif(file, doc) {
  const resolved = path.resolve(process.cwd(), file);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  return resolved;
}
