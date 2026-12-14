import crypto from 'node:crypto';

function getKey(): Buffer {
  const hex = process.env.ENCRYPTION_KEY ?? '0'.repeat(64);
  if (process.env.NODE_ENV === 'production' && (!process.env.ENCRYPTION_KEY || hex === '0'.repeat(64))) {
    throw new Error('FATAL: ENCRYPTION_KEY must be set to a secure 64-char hex key in production');
  }
  const buf = Buffer.from(hex.padEnd(64, '0').slice(0, 64), 'hex');
  return buf.length === 32 ? buf : crypto.createHash('sha256').update(hex).digest();
}

export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

export function decryptSecret(payload: string): string {
  const [ivHex, tagHex, dataHex] = payload.split(':');
  if (!ivHex || !tagHex || !dataHex) return '';
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getKey(),
    Buffer.from(ivHex, 'hex'),
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const dec = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
  return dec.toString('utf8');
}

export function maskTail(value: string): string {
  const clean = value.trim();
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}
