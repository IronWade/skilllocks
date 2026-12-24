import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BUILTIN_RULES, SEVERITY_ORDER } from './audit.js';

export const POLICYFILE = 'skilllocks.policy.json';
export const POLICY_VERSION = 1;
export const FAIL_ON_VALUES = ['high', 'medium', 'low', 'info', 'none'];

const KNOWN_KEYS = new Set([
  'policyVersion',
  'description',
  '$schema',
  'failOn',
  'requireSignature',
  'disabledRules',
  'ruleSeverities',
  'plugins',
]);
const PLUGIN_KEYS = new Set(['id', 'severity', 'message', 'pattern', 'flags', 're', 'test']);
const RULE_ID_RE = /^[A-Z][A-Z0-9_-]{2,63}$/;
const PLUGIN_FLAGS_RE = /^[imsu]*$/;

export const DEFAULT_POLICY = Object.freeze({
  policyVersion: POLICY_VERSION,
  failOn: 'high',
  requireSignature: false,
  disabledRules: [],
  ruleSeverities: {},
  plugins: [],
});

function invalid(label, message) {
  throw new Error(`invalid policy ${label}: ${message}`);
}

/**
 * Load and validate skilllocks.policy.json (or an explicit --policy file).
 * Returns built-in defaults when the optional default file does not exist.
 */
export function loadPolicy(root, opts = {}) {
  const explicit = typeof opts.file === 'string' && opts.file.length > 0;
  const file = explicit ? path.resolve(root, opts.file) : path.join(root, POLICYFILE);
  const label = explicit ? opts.file : POLICYFILE;
  if (!fs.existsSync(file)) {
    if (explicit) throw new Error(`policy file not found: ${opts.file}`);
    return {
      policy: {
        ...DEFAULT_POLICY,
        disabledRules: [],
        ruleSeverities: {},
        plugins: [],
      },
      file: null,
      exists: false,
    };
  }

  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`cannot parse policy ${label}: ${err.message}`);
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    invalid(label, 'expected a JSON object');
  }
  for (const key of Object.keys(doc)) {
    if (!KNOWN_KEYS.has(key)) invalid(label, `unknown option "${key}"`);
  }
  if (doc.policyVersion !== POLICY_VERSION) {
    invalid(
      label,
      `unsupported policyVersion ${JSON.stringify(doc.policyVersion)}; expected ${POLICY_VERSION}`
    );
  }

  const policy = {
    policyVersion: POLICY_VERSION,
    failOn: 'high',
    requireSignature: false,
    disabledRules: [],
    ruleSeverities: {},
    plugins: [],
  };
  if (doc.description !== undefined) {
    if (typeof doc.description !== 'string') invalid(label, '"description" must be a string');
    policy.description = doc.description;
  }
  if (doc.failOn !== undefined) {
    if (!FAIL_ON_VALUES.includes(doc.failOn)) {
      invalid(label, `"failOn" must be one of ${FAIL_ON_VALUES.join(', ')}`);
    }
    policy.failOn = doc.failOn;
  }
  if (doc.requireSignature !== undefined) {
    if (typeof doc.requireSignature !== 'boolean') {
      invalid(label, '"requireSignature" must be true or false');
    }
    policy.requireSignature = doc.requireSignature;
  }
  if (doc.disabledRules !== undefined) {
    if (
      !Array.isArray(doc.disabledRules) ||
      doc.disabledRules.some((id) => typeof id !== 'string' || !id.trim())
    ) {
      invalid(label, '"disabledRules" must be an array of rule ids');
    }
    policy.disabledRules = [...new Set(doc.disabledRules)];
  }
  if (doc.ruleSeverities !== undefined) {
    if (
      !doc.ruleSeverities ||
      typeof doc.ruleSeverities !== 'object' ||
      Array.isArray(doc.ruleSeverities)
    ) {
      invalid(label, '"ruleSeverities" must be an object mapping rule ids to severities');
    }
    for (const [id, severity] of Object.entries(doc.ruleSeverities)) {
      if (!(severity in SEVERITY_ORDER)) {
        invalid(label, `ruleSeverities["${id}"] must be high, medium, low, or info`);
      }
    }
    policy.ruleSeverities = { ...doc.ruleSeverities };
  }
  if (doc.plugins !== undefined) {
    if (
      !Array.isArray(doc.plugins) ||
      doc.plugins.some((rel) => typeof rel !== 'string' || !rel.trim())
    ) {
      invalid(label, '"plugins" must be an array of relative module paths');
    }
    for (const rel of doc.plugins) {
      if (path.isAbsolute(rel)) {
        invalid(label, `plugin path must be relative to the project root: ${rel}`);
      }
      const abs = path.resolve(root, rel);
      const fromRoot = path.relative(root, abs);
      if (!fromRoot || fromRoot.startsWith('..') || path.isAbsolute(fromRoot)) {
        invalid(label, `plugin path escapes the project root: ${rel}`);
      }
    }
    policy.plugins = [...new Set(doc.plugins)];
  }
  return { policy, file, exists: true };
}

function compilePluginRule(raw, pluginLabel, label) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    invalid(label, `plugin ${pluginLabel} exports a rule that is not an object`);
  }
  for (const key of Object.keys(raw)) {
    if (!PLUGIN_KEYS.has(key)) {
      invalid(label, `plugin ${pluginLabel} rule has unknown field "${key}"`);
    }
  }
  if (typeof raw.id !== 'string' || !RULE_ID_RE.test(raw.id)) {
    invalid(
      label,
      `plugin ${pluginLabel} rule id must match ${RULE_ID_RE} (for example TEAM-NO-SUDO)`
    );
  }
  if (!(raw.severity in SEVERITY_ORDER)) {
    invalid(label, `plugin ${pluginLabel} rule ${raw.id} severity must be high, medium, low, or info`);
  }
  if (typeof raw.message !== 'string' || !raw.message.trim()) {
    invalid(label, `plugin ${pluginLabel} rule ${raw.id} needs a non-empty "message"`);
  }
  const kinds = ['pattern', 're', 'test'].filter((key) => raw[key] !== undefined);
  if (kinds.length !== 1) {
    invalid(
      label,
      `plugin ${pluginLabel} rule ${raw.id} must define exactly one of "pattern", "re", or "test"`
    );
  }

  let test;
  if (kinds[0] === 'test') {
    if (typeof raw.test !== 'function') {
      invalid(label, `plugin ${pluginLabel} rule ${raw.id} "test" must be a function`);
    }
    test = (line, ctx) => {
      const verdict = raw.test(line, ctx);
      if (typeof verdict === 'string') return verdict.length > 0 ? verdict : false;
      return verdict === true;
    };
  } else {
    let re;
    if (kinds[0] === 're') {
      if (!(raw.re instanceof RegExp)) {
        invalid(label, `plugin ${pluginLabel} rule ${raw.id} "re" must be a RegExp`);
      }
      if (/[gy]/.test(raw.re.flags)) {
        invalid(label, `plugin ${pluginLabel} rule ${raw.id} regex must not use g or y flags`);
      }
      re = new RegExp(raw.re.source, raw.re.flags);
    } else {
      if (typeof raw.pattern !== 'string' || !raw.pattern) {
        invalid(label, `plugin ${pluginLabel} rule ${raw.id} "pattern" must be a non-empty string`);
      }
      if (raw.flags !== undefined) {
        if (typeof raw.flags !== 'string' || !PLUGIN_FLAGS_RE.test(raw.flags)) {
          invalid(
            label,
            `plugin ${pluginLabel} rule ${raw.id} "flags" may only contain i, m, s, u`
          );
        }
      }
      try {
        re = new RegExp(raw.pattern, raw.flags || '');
      } catch (err) {
        invalid(label, `plugin ${pluginLabel} rule ${raw.id} has an invalid regex: ${err.message}`);
      }
    }
    test = (line) => re.test(line);
  }

  return {
    id: raw.id,
    severity: raw.severity,
    message: raw.message,
    kind: 'plugin',
    plugin: pluginLabel,
    test,
  };
}

/**
 * Build the effective rule list for this project: built-in rules plus
 * project-local plugin rules, with per-rule severity overrides and
 * disabledRules applied. Plugin modules are code and run with your privileges.
 */
export async function resolveAuditRules(root, policy, opts = {}) {
  const label = opts.file || POLICYFILE;
  const builtinIds = new Set(BUILTIN_RULES.map((rule) => rule.id));
  const pluginRules = [];
  const plugins = [];
  const seenPluginIds = new Map();

  for (const rel of policy.plugins) {
    const absolute = path.resolve(root, rel);
    let mod;
    try {
      mod = await import(pathToFileURL(absolute).href);
    } catch (err) {
      throw new Error(`cannot load audit plugin ${rel}: ${err.message}`);
    }
    const exported = mod?.default ?? mod;
    let rawRules;
    let pluginName = null;
    if (Array.isArray(exported)) {
      rawRules = exported;
    } else if (exported && typeof exported === 'object' && Array.isArray(exported.rules)) {
      rawRules = exported.rules;
      if (typeof exported.name === 'string' && exported.name.trim()) {
        pluginName = exported.name.trim();
      }
    } else {
      throw new Error(
        `cannot load audit plugin ${rel}: expected an array of rules or an object with a "rules" array`
      );
    }
    if (rawRules.length === 0) {
      throw new Error(`cannot load audit plugin ${rel}: it exports no rules`);
    }
    const pluginLabel = pluginName || rel.replace(/\\/g, '/');
    const ids = [];
    for (const raw of rawRules) {
      const rule = compilePluginRule(raw, pluginLabel, label);
      if (builtinIds.has(rule.id)) {
        invalid(label, `plugin ${pluginLabel} rule id "${rule.id}" collides with a built-in rule`);
      }
      if (seenPluginIds.has(rule.id)) {
        invalid(
          label,
          `plugin ${pluginLabel} rule id "${rule.id}" is already defined by ${seenPluginIds.get(rule.id)}`
        );
      }
      seenPluginIds.set(rule.id, pluginLabel);
      pluginRules.push(rule);
      ids.push(rule.id);
    }
    plugins.push({ path: rel.replace(/\\/g, '/'), name: pluginLabel, rules: ids });
  }

  const allIds = new Set([...builtinIds, ...pluginRules.map((rule) => rule.id)]);
  for (const id of policy.disabledRules) {
    if (!allIds.has(id)) invalid(label, `disabledRules references unknown rule "${id}"`);
  }
  for (const id of Object.keys(policy.ruleSeverities)) {
    if (!allIds.has(id)) invalid(label, `ruleSeverities references unknown rule "${id}"`);
  }

  const disabled = new Set(policy.disabledRules);
  const rules = [];
  for (const rule of [...BUILTIN_RULES, ...pluginRules]) {
    if (disabled.has(rule.id)) continue;
    rules.push({ ...rule, severity: policy.ruleSeverities[rule.id] || rule.severity });
  }
  return { rules, plugins };
}

/** Apply --strict on top of the policy's failOn threshold (stricter wins). */
export function effectiveFailOn(policy, flags = {}) {
  if (!flags.strict) return policy.failOn;
  if (policy.failOn === 'none') return 'medium';
  return SEVERITY_ORDER[policy.failOn] > SEVERITY_ORDER.medium ? policy.failOn : 'medium';
}

export function severityFails(severity, failOn) {
  if (failOn === 'none') return false;
  return SEVERITY_ORDER[severity] <= SEVERITY_ORDER[failOn];
}

export function auditFails(counts, failOn) {
  if (failOn === 'none') return false;
  return Object.entries(counts).some(([severity, count]) => count > 0 && severityFails(severity, failOn));
}

/**
 * Single entry point used by verify/audit/test/allow/upgrade/policy commands.
 */
export async function loadPolicyContext(root, flags = {}) {
  const { policy, file, exists } = loadPolicy(root, {
    file: typeof flags.policy === 'string' ? flags.policy : undefined,
  });
  const label = file ? path.basename(file) : POLICYFILE;
  const { rules, plugins } = await resolveAuditRules(root, policy, { file: label });
  return {
    policy,
    file,
    exists,
    rules,
    plugins,
    failOn: effectiveFailOn(policy, flags),
    requireSignature: !!policy.requireSignature || !!flags['require-signature'],
  };
}
