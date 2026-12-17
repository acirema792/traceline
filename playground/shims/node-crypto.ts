// Stands in for node:crypto in the browser build, so the playground runs the unchanged
// verifyRecord from src/record/record.ts.
// - SHA-256 is computed here (sha256.ts).
// - Ed25519 signatures are checked by the browser's Web Crypto before verifyRecord runs
//   (primeSignature), because Web Crypto is asynchronous and verifyRecord is not. verify() then
//   answers from those results, and says "not valid" for anything that was not checked.
// - Signing and key generation are not available: the playground never signs.

import { Buffer } from './buffer';
import { sha256 } from './sha256';

const hex = (b: Uint8Array) => [...b].map((v) => v.toString(16).padStart(2, '0')).join('');
const bytes = (d: unknown) => (typeof d === 'string' ? new TextEncoder().encode(d) : d instanceof Uint8Array ? d : (() => { throw new TypeError('Data must be a string or bytes.'); })());

export function createHash(algorithm: string) {
  if (algorithm !== 'sha256') throw new Error(`Only sha256 is available here, not ${algorithm}.`);
  const parts: Uint8Array[] = [];
  const h = {
    update(d: unknown) { parts.push(bytes(d)); return h; },
    digest(encoding?: string): any {
      const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
      const out = sha256(all);
      return encoding === 'hex' ? hex(out) : out;
    },
  };
  return h;
}

interface PublicKey { der: Uint8Array }
export function createPublicKey(o: { key: Uint8Array; format: string; type: string }): PublicKey {
  if (!(o?.key instanceof Uint8Array) || o.format !== 'der' || o.type !== 'spki') throw new Error('Only DER SPKI public keys are read here.');
  return { der: o.key };
}

const checked = new Map<string, boolean>();
const keyOf = (data: Uint8Array, der: Uint8Array, sig: Uint8Array) => `${hex(sha256(data))}|${hex(der)}|${hex(sig)}`;

/** Checks one Ed25519 signature with Web Crypto and remembers the answer for verify(). */
export async function primeSignature(data: string, publicKeyB64: unknown, signatureB64: unknown): Promise<void> {
  let der: Uint8Array<ArrayBuffer>, sig: Uint8Array<ArrayBuffer>;
  try { der = Buffer.from(publicKeyB64, 'base64'); sig = Buffer.from(signatureB64, 'base64'); } catch { return; }
  const msg = new TextEncoder().encode(data);
  let ok = false;
  try {
    const key = await crypto.subtle.importKey('spki', der, { name: 'Ed25519' }, false, ['verify']);
    ok = await crypto.subtle.verify({ name: 'Ed25519' }, key, sig, msg);
  } catch { ok = false; }
  checked.set(keyOf(msg, der, sig), ok);
}

export function verify(algorithm: null, data: Uint8Array, key: PublicKey, signature: Uint8Array): boolean {
  if (algorithm !== null) return false;
  return checked.get(keyOf(data, key.der, signature)) ?? false;
}

const unavailable = (what: string) => () => { throw new Error(`${what} is not available in the browser playground.`); };
export const sign = unavailable('Signing');
export const createPrivateKey = unavailable('Reading a private key');
export const generateKeyPairSync = unavailable('Making a key');
