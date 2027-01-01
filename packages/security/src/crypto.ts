import crypto from 'crypto';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

function getRequiredSecret(envName: string, devFallback: string): string {
  const val = process.env[envName];
  if (val && val.length >= 32) {
    return val;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(`Missing or insecure ${envName} environment variable in production`);
  }
  return devFallback;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      SCRYPT_KEYLEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      }
    );
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, nStr, rStr, pStr, salt, expectedHex] = parts;
  const N = Number(nStr);
  const r = Number(rStr);
  const p = Number(pStr);
  if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) {
    return false;
  }

  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, expectedHex.length / 2, { N, r, p }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });

  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Compare against dummy buffer of same length to reduce timing variance
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateSecureToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function generateApiKey(keyType: 'api' | 'mcp_agent' = 'api'): {
  plaintext: string;
  hash: string;
  prefix: string;
  lastFour: string;
} {
  const prefixTag = keyType === 'mcp_agent' ? 'sg_agent_' : 'sg_live_';
  const rawRandom = crypto.randomBytes(28).toString('base64url');
  const plaintext = `${prefixTag}${rawRandom}`;
  return {
    plaintext,
    hash: sha256Hex(plaintext),
    prefix: plaintext.slice(0, prefixTag.length + 6),
    lastFour: plaintext.slice(-4),
  };
}

function getEncryptionKeyBuffer(): Buffer {
  const raw = getRequiredSecret(
    'ENCRYPTION_KEY',
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
  );
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  return crypto.createHash('sha256').update(raw).digest();
}

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKeyBuffer();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${authTag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptSecret(ciphertext: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Malformed encrypted payload');
  }
  const [, ivStr, tagStr, dataStr] = parts;
  const key = getEncryptionKeyBuffer();
  const authTag = Buffer.from(tagStr, 'base64url');
  if (authTag.length !== 16) {
    throw new Error('Invalid AES-GCM authentication tag length');
  }
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivStr, 'base64url'),
    { authTagLength: 16 }
  );
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataStr, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

/**
 * Deterministically serializes objects with recursively sorted keys so SHA-256
 * hashes remain invariant across PostgreSQL JSONB key reordering.
 */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || value === undefined || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJsonStringify(v)}`)
    .join(',')}}`;
}

/**
 * Computes a deterministic SHA-256 hash chain entry for tamper-evident audit logs.
 */
export function computeAuditEntryHash(
  payload: {
    organizationId: string | null;
    actorId: string | null;
    actorEmail: string;
    actorType: string;
    action: string;
    resourceType: string;
    resourceId: string | null;
    outcome: string;
    severity: string;
    timestamp: string;
    metadataJson: string;
  },
  previousHash: string
): string {
  const canonical = JSON.stringify({
    previousHash,
    organizationId: payload.organizationId,
    actorId: payload.actorId,
    actorEmail: payload.actorEmail,
    actorType: payload.actorType,
    action: payload.action,
    resourceType: payload.resourceType,
    resourceId: payload.resourceId,
    outcome: payload.outcome,
    severity: payload.severity,
    timestamp: payload.timestamp,
    metadataJson: payload.metadataJson,
  });
  return sha256Hex(canonical);
}

/**
 * RFC 7636 PKCE S256 verification.
 */
export function computePkceChallengeS256(codeVerifier: string): string {
  return crypto.createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
}

export function verifyPkceS256(codeVerifier: string, codeChallenge: string): boolean {
  if (!codeVerifier || !codeChallenge || codeVerifier.length < 43 || codeVerifier.length > 128) {
    return false;
  }
  const computed = computePkceChallengeS256(codeVerifier);
  return timingSafeEqualStr(computed, codeChallenge);
}

export interface OAuthTokenClaims {
  iss: string;
  sub: string;
  aud: string;
  org_id: string;
  role: string;
  scope: string;
  email?: string;
  name?: string;
  nonce?: string;
  token_type: 'access_token' | 'id_token';
  jti: string;
  iat: number;
  exp: number;
}

function getOAuthSigningSecret(): string {
  return getRequiredSecret(
    'OAUTH_SIGNING_SECRET',
    'dev_local_oauth_secret_1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef01'
  );
}

function base64UrlEncodeJson(obj: object): string {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}

/**
 * Signs an OAuth 2.0 / OIDC JWT using HS256 with strict header pinning.
 */
export function signOAuthJwt(
  claims: Omit<OAuthTokenClaims, 'iat' | 'exp' | 'jti'>,
  expiresInSeconds: number
): string {
  const now = Math.floor(Date.now() / 1000);
  const fullClaims: OAuthTokenClaims = {
    ...claims,
    jti: crypto.randomUUID(),
    iat: now,
    exp: now + expiresInSeconds,
  };
  const header = { alg: 'HS256', typ: 'JWT', kid: 'sg-hs256-v1' };
  const encodedHeader = base64UrlEncodeJson(header);
  const encodedPayload = base64UrlEncodeJson(fullClaims);
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = crypto
    .createHmac('sha256', getOAuthSigningSecret())
    .update(signingInput)
    .digest('base64url');
  return `${signingInput}.${signature}`;
}

export function verifyOAuthJwt(token: string): OAuthTokenClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [encodedHeader, encodedPayload, providedSig] = parts;

  try {
    const header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8')) as {
      alg?: string;
      typ?: string;
    };
    // Strict algorithm pinning prevents 'alg: none' and algorithm confusion attacks
    if (header.alg !== 'HS256' || header.typ !== 'JWT') {
      return null;
    }

    const expectedSig = crypto
      .createHmac('sha256', getOAuthSigningSecret())
      .update(`${encodedHeader}.${encodedPayload}`)
      .digest('base64url');

    if (!timingSafeEqualStr(providedSig, expectedSig)) {
      return null;
    }

    const payload = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as OAuthTokenClaims;

    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= now) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// RFC 6238 TOTP (Time-Based One-Time Password) MFA helpers (zero external deps)
// ---------------------------------------------------------------------------
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error('Invalid Base32 TOTP secret');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function buildTotpUri(secret: string, email: string, issuer = 'SocialGuard'): string {
  const label = encodeURIComponent(`${issuer}:${email}`);
  const iss = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${iss}&algorithm=SHA1&digits=6&period=30`;
}

export function computeTotpCode(secret: string, timestampMs = Date.now(), stepSec = 30): string {
  const counter = Math.floor(timestampMs / 1000 / stepSec);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', base32Decode(secret)).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(secret: string, code: string, windowSteps = 1): boolean {
  const normalized = code.trim().replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return false;
  const now = Date.now();
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const candidate = computeTotpCode(secret, now + delta * 30_000);
    if (timingSafeEqualStr(candidate, normalized)) {
      return true;
    }
  }
  return false;
}

export function generateRecoveryCodes(count = 8): { plaintext: string[]; hashes: string[] } {
  const plaintext: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase();
    const formatted = `${raw.slice(0, 5)}-${raw.slice(5, 10)}`;
    plaintext.push(formatted);
    hashes.push(sha256Hex(formatted));
  }
  return { plaintext, hashes };
}

// ---------------------------------------------------------------------------
// Outbound SIEM Webhook SSRF Guard & HMAC-SHA256 Signing
// ---------------------------------------------------------------------------
export function assertSafeWebhookUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid webhook URL format');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Webhook URL must use HTTPS');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^fc[0-9a-f]{2}:/i.test(host) ||
    /^fd[0-9a-f]{2}:/i.test(host)
  ) {
    throw new Error('Webhook URL targets a blocked private, loopback, or link-local address (SSRF protection)');
  }
  return parsed;
}

export function signWebhookPayload(payload: string, secret: string, timestampSec: number): string {
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${timestampSec}.${payload}`)
    .digest('hex');
  return `t=${timestampSec},v1=${sig}`;
}
