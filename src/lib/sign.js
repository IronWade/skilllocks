import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const TRUSTFILE = 'skilllocks.trust.json';
export const TRUST_VERSION = 1;
export const KEY_FORMAT = 'skilllocks-key-v1';
export const SIGNATURE_FORMAT = 'skilllocks-signature-v1';
export const SIGNATURE_ALGORITHM = 'ed25519';

const KEY_ID_RE = /^sha256:[0-9a-f]{64}$/;

export function keyHome() {
  if (process.env.SKILLLOCKS_KEY_HOME) return path.resolve(process.env.SKILLLOCKS_KEY_HOME);
  return path.join(os.homedir(), '.skilllocks', 'keys');
}

export function trustPath(root) {
  return path.join(root, TRUSTFILE);
}

function publicKeyBytes(publicKey) {
  return publicKey.export({ type: 'spki', format: 'der' });
}

export function publicKeyId(publicKey) {
  const digest = crypto.createHash('sha256').update(publicKeyBytes(publicKey)).digest('hex');
  return `sha256:${digest}`;
}

export function encodePublicKey(publicKey) {
  return publicKeyBytes(publicKey).toString('base64');
}

export function decodePublicKey(encoded) {
  if (typeof encoded !== 'string' || encoded.trim() === '') {
    throw new Error('public key must be a non-empty base64 string');
  }
  const text = encoded.trim();
  const der = Buffer.from(text, 'base64');
  if (der.length === 0 || der.toString('base64') !== text) {
    throw new Error('public key is not valid base64');
  }
  let key;
  try {
    key = crypto.createPublicKey({ key: der, format: 'der', type: 'spki' });
  } catch (err) {
    throw new Error(`invalid SPKI public key: ${err.message}`);
  }
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new Error(`unsupported public key type "${key.asymmetricKeyType}"; expected ed25519`);
  }
  return key;
}

/**
 * Canonical bytes signed for a locked skill. Only content identity is covered;
 * local policy (auditAllow), source metadata and signedAt are deliberately not
 * part of the payload.
 */
export function signingPayload(name, entry) {
  if (!entry || typeof entry !== 'object' || typeof entry.integrity !== 'string') {
    throw new Error(`cannot build signing payload for "${name}": missing integrity`);
  }
  if (!entry.files || typeof entry.files !== 'object' || Array.isArray(entry.files)) {
    throw new Error(`cannot build signing payload for "${name}": missing files`);
  }
  const files = {};
  for (const rel of Object.keys(entry.files).sort()) {
    if (typeof entry.files[rel] !== 'string') {
      throw new Error(`cannot build signing payload for "${name}": invalid hash for ${rel}`);
    }
    files[rel] = entry.files[rel];
  }
  return Buffer.from(
    JSON.stringify({
      format: SIGNATURE_FORMAT,
      name,
      version: String(entry.version || '0.0.0'),
      integrity: entry.integrity,
      files,
    }),
    'utf8'
  );
}

export function generateKeypair(opts = {}) {
  const outDir = path.resolve(opts.outDir || keyHome());
  fs.mkdirSync(outDir, { recursive: true });
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const keyId = publicKeyId(publicKey);
  const short = keyId.slice('sha256:'.length, 'sha256:'.length + 16);
  const privateKeyPath = path.join(outDir, `${short}.key`);
  const publicKeyPath = path.join(outDir, `${short}.pub.json`);
  if (!opts.force && (fs.existsSync(privateKeyPath) || fs.existsSync(publicKeyPath))) {
    throw new Error(`key files already exist for ${keyId}; use --force to overwrite`);
  }
  if (opts.force) {
    fs.rmSync(privateKeyPath, { force: true });
    fs.rmSync(publicKeyPath, { force: true });
  }
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  fs.writeFileSync(privateKeyPath, pem, { encoding: 'utf8', mode: 0o600 });
  const pub = {
    format: KEY_FORMAT,
    algorithm: SIGNATURE_ALGORITHM,
    keyId,
    publicKey: encodePublicKey(publicKey),
    createdAt: new Date().toISOString(),
  };
  fs.writeFileSync(publicKeyPath, `${JSON.stringify(pub, null, 2)}\n`, 'utf8');
  return {
    keyId,
    algorithm: SIGNATURE_ALGORITHM,
    privateKeyPath,
    publicKeyPath,
    publicKey: pub.publicKey,
  };
}

export function loadPrivateKey(file) {
  const resolved = path.resolve(file);
  let pem;
  try {
    pem = fs.readFileSync(resolved, 'utf8');
  } catch (err) {
    throw new Error(`cannot read private key ${resolved}: ${err.message}`);
  }
  let privateKey;
  try {
    privateKey = crypto.createPrivateKey(pem);
  } catch (err) {
    throw new Error(`cannot parse private key ${resolved}: ${err.message}`);
  }
  if (privateKey.asymmetricKeyType !== 'ed25519') {
    throw new Error(`unsupported private key type "${privateKey.asymmetricKeyType}"; expected ed25519`);
  }
  const publicKey = crypto.createPublicKey(privateKey);
  return { privateKey, publicKey, keyId: publicKeyId(publicKey), path: resolved };
}

export function findDefaultPrivateKey() {
  const dir = keyHome();
  if (!fs.existsSync(dir)) {
    throw new Error(`no signing key found; run \`skilllocks keygen\` or pass --key <file>`);
  }
  const keys = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.key') && !e.name.endsWith('.pub.key'))
    .map((e) => path.join(dir, e.name))
    .sort();
  if (keys.length === 0) {
    throw new Error(`no signing key found in ${dir}; run \`skilllocks keygen\` or pass --key <file>`);
  }
  if (keys.length > 1) {
    throw new Error(
      `multiple signing keys found in ${dir}; pass --key <file> to choose one:\n${keys.map((k) => `  ${k}`).join('\n')}`
    );
  }
  return keys[0];
}

export function signEntry(name, entry, key) {
  const signature = crypto.sign(null, signingPayload(name, entry), key.privateKey);
  return {
    format: SIGNATURE_FORMAT,
    algorithm: SIGNATURE_ALGORITHM,
    keyId: key.keyId,
    publicKey: encodePublicKey(key.publicKey),
    signature: signature.toString('base64'),
    signedAt: new Date().toISOString(),
  };
}

export function loadPublicKeyFile(file) {
  const resolved = path.resolve(file);
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  } catch (err) {
    throw new Error(`cannot parse public key file ${resolved}: ${err.message}`);
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Error(`invalid public key file ${resolved}: expected a JSON object`);
  }
  if (doc.format !== undefined && doc.format !== KEY_FORMAT) {
    throw new Error(`unsupported key format "${doc.format}"; expected ${KEY_FORMAT}`);
  }
  if (doc.algorithm !== undefined && doc.algorithm !== SIGNATURE_ALGORITHM) {
    throw new Error(`unsupported key algorithm "${doc.algorithm}"; expected ${SIGNATURE_ALGORITHM}`);
  }
  const publicKey = decodePublicKey(doc.publicKey);
  const keyId = publicKeyId(publicKey);
  if (doc.keyId !== undefined && doc.keyId !== keyId) {
    throw new Error(`public key keyId mismatch: file says ${doc.keyId}, computed ${keyId}`);
  }
  return {
    keyId,
    algorithm: SIGNATURE_ALGORITHM,
    publicKey: encodePublicKey(publicKey),
    label: typeof doc.label === 'string' ? doc.label : '',
  };
}

export function emptyTrust() {
  return { trustVersion: TRUST_VERSION, keys: {} };
}

export function loadTrust(root) {
  const file = trustPath(root);
  if (!fs.existsSync(file)) return emptyTrust();
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`cannot parse ${TRUSTFILE}: ${err.message}`);
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Error(`invalid ${TRUSTFILE}: expected an object`);
  }
  if (doc.trustVersion !== TRUST_VERSION) {
    throw new Error(`unsupported ${TRUSTFILE} trustVersion ${doc.trustVersion}; expected ${TRUST_VERSION}`);
  }
  if (!doc.keys || typeof doc.keys !== 'object' || Array.isArray(doc.keys)) {
    throw new Error(`invalid ${TRUSTFILE}: "keys" must be an object`);
  }
  return doc;
}

export function saveTrust(root, doc) {
  fs.writeFileSync(trustPath(root), `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
}

export function addTrustedKey(root, file, opts = {}) {
  const key = loadPublicKeyFile(file);
  const doc = loadTrust(root);
  const existing = doc.keys[key.keyId];
  const label = typeof opts.label === 'string' ? opts.label.trim() : '';
  if (existing) {
    if (existing.publicKey !== key.publicKey) {
      throw new Error(`trust store already contains a different public key for ${key.keyId}`);
    }
    if (label && existing.label !== label) {
      existing.label = label;
      saveTrust(root, doc);
    }
    return { added: false, keyId: key.keyId, label: existing.label || '' };
  }
  const entry = {
    algorithm: SIGNATURE_ALGORITHM,
    publicKey: key.publicKey,
    label: label || key.label || '',
    addedAt: new Date().toISOString(),
  };
  doc.keys[key.keyId] = entry;
  saveTrust(root, doc);
  return { added: true, keyId: key.keyId, label: entry.label };
}

export function removeTrustedKey(root, idOrPrefix) {
  const needle = String(idOrPrefix || '').trim();
  if (!needle) throw new Error('trust remove needs a keyId or unique keyId prefix');
  const doc = loadTrust(root);
  const matches = Object.keys(doc.keys).filter((keyId) => {
    const bare = keyId.startsWith('sha256:') ? keyId.slice('sha256:'.length) : keyId;
    return keyId === needle || bare === needle || keyId.startsWith(needle) || bare.startsWith(needle);
  });
  if (matches.length === 0) throw new Error(`unknown trusted key "${needle}"`);
  if (matches.length > 1) {
    throw new Error(`ambiguous key prefix "${needle}": ${matches.join(', ')}`);
  }
  const keyId = matches[0];
  delete doc.keys[keyId];
  saveTrust(root, doc);
  return keyId;
}

export function listTrustedKeys(root) {
  const doc = loadTrust(root);
  return Object.entries(doc.keys)
    .map(([keyId, value]) => ({
      keyId,
      algorithm: value.algorithm || SIGNATURE_ALGORITHM,
      label: value.label || '',
      addedAt: value.addedAt || '',
    }))
    .sort((a, b) => a.keyId.localeCompare(b.keyId));
}

/**
 * Validate a lock entry's embedded publisher signature against local trust.
 * A valid cryptographic signature from an unknown key still fails verification.
 */
export function verifyEntrySignature(name, entry, trust, opts = {}) {
  const requireSignature = !!opts.requireSignature;
  const sig = entry?.signature;
  if (!sig) {
    return {
      signed: false,
      valid: false,
      trusted: false,
      keyId: null,
      problems: requireSignature
        ? [{ type: 'unsigned', message: 'skill has no publisher signature' }]
        : [],
    };
  }
  const invalid = (message) => ({
    signed: true,
    valid: false,
    trusted: false,
    keyId: typeof sig === 'object' && typeof sig.keyId === 'string' ? sig.keyId : null,
    problems: [{ type: 'signature-invalid', message }],
  });
  if (typeof sig !== 'object' || Array.isArray(sig)) return invalid('signature must be an object');
  if (sig.format !== SIGNATURE_FORMAT) {
    return invalid(`unsupported signature format "${sig.format}"; expected ${SIGNATURE_FORMAT}`);
  }
  if (sig.algorithm !== SIGNATURE_ALGORITHM) {
    return invalid(`unsupported signature algorithm "${sig.algorithm}"; expected ${SIGNATURE_ALGORITHM}`);
  }
  let publicKey;
  try {
    publicKey = decodePublicKey(sig.publicKey);
  } catch (err) {
    return invalid(`invalid embedded public key: ${err.message}`);
  }
  const keyId = publicKeyId(publicKey);
  if (sig.keyId !== keyId) return invalid('signature keyId does not match its embedded public key');
  const encodedPublicKey = encodePublicKey(publicKey);
  if (typeof sig.signature !== 'string') return invalid('signature must be a base64 string');
  const signatureBytes = Buffer.from(sig.signature, 'base64');
  if (signatureBytes.length !== 64 || signatureBytes.toString('base64') !== sig.signature) {
    return invalid('signature is not a valid Ed25519 signature');
  }
  let payload;
  try {
    payload = signingPayload(name, entry);
  } catch (err) {
    return invalid(err.message);
  }
  let ok = false;
  try {
    ok = crypto.verify(null, payload, publicKey, signatureBytes);
  } catch (err) {
    return invalid(`signature verification failed: ${err.message}`);
  }
  if (!ok) return invalid('signature does not match the locked skill content');

  const trustedKey = trust && trust.keys ? trust.keys[keyId] : null;
  const trusted = !!(
    trustedKey &&
    trustedKey.algorithm === SIGNATURE_ALGORITHM &&
    trustedKey.publicKey === encodedPublicKey
  );
  const problems = [];
  if (!trusted) {
    problems.push({
      type: 'untrusted-key',
      message: `signer ${keyId} is not trusted in ${TRUSTFILE}; review and add its public key with \`skilllocks trust add <public-key-file>\``,
    });
  }
  return { signed: true, valid: true, trusted, keyId, problems };
}

export function shortKeyId(keyId) {
  if (typeof keyId !== 'string') return '-';
  if (keyId.startsWith('sha256:')) return `${keyId.slice(0, 15)}…`;
  return keyId;
}
