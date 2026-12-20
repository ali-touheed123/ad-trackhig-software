import crypto from 'node:crypto';

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function parseExpiration(exp: string | number): number {
  if (typeof exp === 'number') return exp;
  const match = /^(\d+)([smhd])$/.exec(exp.trim());
  if (!match) return 3600;
  const value = Number(match[1]);
  const unit = match[2];
  if (unit === 's') return value;
  if (unit === 'm') return value * 60;
  if (unit === 'h') return value * 3600;
  return value * 86400;
}

class CryptoSignJWT {
  private payload: Record<string, unknown>;
  private header: Record<string, unknown> = { alg: 'HS256', typ: 'JWT' };
  private iatSeconds = Math.floor(Date.now() / 1000);
  private expSeconds = Math.floor(Date.now() / 1000) + 3600;

  constructor(payload: Record<string, unknown>) {
    this.payload = { ...payload };
  }

  setProtectedHeader(header: Record<string, unknown>) {
    this.header = { typ: 'JWT', ...header };
    return this;
  }

  setIssuedAt(iat?: number) {
    this.iatSeconds = typeof iat === 'number' ? iat : Math.floor(Date.now() / 1000);
    return this;
  }

  setExpirationTime(exp: string | number) {
    this.expSeconds = this.iatSeconds + parseExpiration(exp);
    return this;
  }

  async sign(key: Uint8Array | string): Promise<string> {
    const body = {
      ...this.payload,
      iat: this.iatSeconds,
      exp: this.expSeconds,
    };
    const encodedHeader = base64UrlEncode(JSON.stringify(this.header));
    const encodedPayload = base64UrlEncode(JSON.stringify(body));
    const signingInput = `${encodedHeader}.${encodedPayload}`;
    const secret = typeof key === 'string' ? Buffer.from(key, 'utf8') : Buffer.from(key);
    const sig = crypto.createHmac('sha256', secret).update(signingInput).digest();
    return `${signingInput}.${base64UrlEncode(sig)}`;
  }
}

export async function loadJose(): Promise<{ SignJWT: typeof CryptoSignJWT }> {
  return { SignJWT: CryptoSignJWT };
}
