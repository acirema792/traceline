// The few Buffer features src/record/record.ts uses on its verify path, for the browser build.
// esbuild injects this as the global Buffer. Decoding follows Node: base64 and base64url letters
// are read, anything else is skipped, and decoding stops at the first "=".

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const VAL = new Map<string, number>([...B64].map((c, i) => [c, i] as [string, number]).concat([['-', 62], ['_', 63]]));

function fromBase64(s: string): Uint8Array<ArrayBuffer> {
  const out: number[] = [];
  let acc = 0, bits = 0;
  for (const c of s) {
    if (c === '=') break;
    const v = VAL.get(c);
    if (v === undefined) continue;
    acc = (acc << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 0xff); }
  }
  return Uint8Array.from(out);
}

/** Buffer.from as record.ts uses it on the verify path: base64 or UTF-8 text, or a copy of bytes. */
function from(x: unknown, encoding?: string): Uint8Array<ArrayBuffer> {
  const bytes = typeof x === 'string' ? (encoding === 'base64' ? fromBase64(x) : new TextEncoder().encode(x))
    : x instanceof Uint8Array ? x : null;
  if (!bytes) throw new TypeError('The first argument must be a string or bytes.');
  const out = new Uint8Array(bytes.length); out.set(bytes); return out;
}

export const Buffer = { from };
