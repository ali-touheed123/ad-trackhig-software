export interface Env {
  UPSTREAM_ORIGIN: string;
  ROOT_DOMAIN: string;
  PROXY_HOST_SECRET: string;
}

const BYPASS_SUBDOMAINS = new Set([
  'www',
  'cdn',
  'mail',
  'send',
  'rsend',
  'smtp',
  'imap',
  'pop',
  'ftp',
]);

async function signTenantHost(secret: string, ts: string, host: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${ts}:${host}`));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const incomingUrl = new URL(request.url);
    const hostname = incomingUrl.hostname.toLowerCase();
    const rootDomain = (env.ROOT_DOMAIN || 'hadicpanetwork.com').toLowerCase();

    if (hostname === rootDomain || !hostname.endsWith(`.${rootDomain}`)) {
      return fetch(request);
    }

    const subdomain = hostname.slice(0, -(rootDomain.length + 1));
    if (!subdomain || subdomain.includes('.') || BYPASS_SUBDOMAINS.has(subdomain)) {
      return fetch(request);
    }

    const upstream = new URL(env.UPSTREAM_ORIGIN || 'https://ad-trackhig-software.vercel.app');
    const targetUrl = new URL(incomingUrl.pathname + incomingUrl.search, upstream);

    const headers = new Headers(request.headers);
    headers.set('Host', upstream.host);
    headers.set('x-forwarded-host', hostname);
    headers.set('x-forwarded-proto', 'https');

    if (env.PROXY_HOST_SECRET) {
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = await signTenantHost(env.PROXY_HOST_SECRET, ts, hostname);
      headers.set('x-tenant-host', hostname);
      headers.set('x-tenant-ts', ts);
      headers.set('x-tenant-sig', sig);
    }

    const proxiedReq = new Request(targetUrl.toString(), {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      redirect: 'manual',
    });

    const res = await fetch(proxiedReq);
    const resHeaders = new Headers(res.headers);
    const loc = resHeaders.get('location');
    if (loc && loc.includes(upstream.host)) {
      resHeaders.set('location', loc.replace(upstream.origin, `https://${hostname}`));
    }

    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers: resHeaders,
    });
  },
};
