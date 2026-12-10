import crypto from 'crypto';

/**
 * High-Security Cryptographic Token System for Media Delivery
 *
 * Implements AES-256-GCM encryption with HMAC-SHA256 signature verification.
 * Upstream provider URLs, CDN endpoints, and internal scraper targets
 * are encrypted and never exposed in cleartext to the client browser.
 */

import { getConfig } from '../config';

// Keys are derived lazily from the configured SECURITY_SIGNING_KEY (never from a hardcoded default).
let keys: { cipher: Buffer; hmac: Buffer; source: string } | undefined;
function getKeys() {
  const secret = getConfig().signingKey;
  if (!keys || keys.source !== secret) {
    keys = {
      source: secret,
      cipher: crypto.createHash('sha256').update(secret).digest(),
      hmac: crypto.createHash('sha256').update(secret + ':hmac').digest(),
    };
  }
  return keys;
}

export interface DeliveryTokenPayload {
  u: string;            // Upstream target URL
  p?: string;           // Platform identifier
  t?: string;           // Media type ('video' | 'image' | 'audio')
  f?: string;           // Preferred filename
  exp: number;          // Expiration timestamp in ms
  nonce: string;        // Random nonce to prevent token reuse across extractions
  url?: string;         // Convenience alias
  filename?: string;    // Convenience alias
}

export interface VerifiedDelivery {
  valid: boolean;
  error?: string;
  payload?: DeliveryTokenPayload;
}

/**
 * Creates an encrypted, signed, short-lived delivery token.
 * Default validity: 20 minutes (1,200,000 ms).
 */
export function createDeliveryToken(
  upstreamUrl: string,
  options: {
    platform?: string;
    mediaType?: string;
    filename?: string;
    ttlMs?: number;
  } = {}
): string {
  const ttl = options.ttlMs || 20 * 60 * 1000;
  const payload: DeliveryTokenPayload = {
    u: upstreamUrl,
    p: options.platform,
    t: options.mediaType,
    f: options.filename,
    exp: Date.now() + ttl,
    nonce: crypto.randomBytes(8).toString('hex')
  };

  const payloadString = JSON.stringify(payload);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKeys().cipher, iv);

  let encrypted = cipher.update(payloadString, 'utf8', 'base64url');
  encrypted += cipher.final('base64url');
  const authTag = cipher.getAuthTag().toString('base64url');
  const ivString = iv.toString('base64url');

  const cipherToken = `${ivString}.${encrypted}.${authTag}`;
  const signature = crypto.createHmac('sha256', getKeys().hmac).update(cipherToken).digest('base64url');

  return `dt_${cipherToken}.${signature}`;
}

/**
 * Verifies the integrity, authenticates the HMAC, and decrypts the delivery token.
 * Rejects expired, tampered, or malformed tokens.
 */
export function verifyDeliveryToken(token: string): VerifiedDelivery {
  if (!token || typeof token !== 'string' || !token.startsWith('dt_')) {
    return { valid: false, error: 'Invalid token format' };
  }

  const raw = token.slice(3);
  const parts = raw.split('.');
  if (parts.length !== 4) {
    return { valid: false, error: 'Malformed token structure' };
  }

  const [ivString, encrypted, authTagString, signature] = parts;
  const cipherToken = `${ivString}.${encrypted}.${authTagString}`;

  // 1. Verify HMAC Signature
  const expectedSignature = crypto.createHmac('sha256', getKeys().hmac).update(cipherToken).digest('base64url');
  try {
    const sigA = Buffer.from(signature, 'utf8');
    const sigB = Buffer.from(expectedSignature, 'utf8');
    if (sigA.length !== sigB.length || !crypto.timingSafeEqual(sigA, sigB)) {
      return { valid: false, error: 'Token signature verification failed' };
    }
  } catch {
    return { valid: false, error: 'Token signature verification error' };
  }

  // 2. Decrypt Payload
  try {
    const iv = Buffer.from(ivString, 'base64url');
    const authTag = Buffer.from(authTagString, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKeys().cipher, iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encrypted, 'base64url', 'utf8');
    decrypted += decipher.final('utf8');

    const rawPayload = JSON.parse(decrypted);

    // 3. Expiration Check
    if (!rawPayload.exp || Date.now() > rawPayload.exp) {
      return { valid: false, error: 'Token has expired' };
    }

    // 4. Target URL check
    if (!rawPayload.u || typeof rawPayload.u !== 'string') {
      return { valid: false, error: 'Invalid payload target' };
    }

    const payload: DeliveryTokenPayload = {
      ...rawPayload,
      url: rawPayload.u,
      filename: rawPayload.f
    };

    return { valid: true, payload };
  } catch (err: any) {
    return { valid: false, error: 'Failed to decrypt token payload' };
  }
}
