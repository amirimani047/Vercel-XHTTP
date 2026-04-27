import { createServer } from 'http';

const TARGET_BASE = (process.env.TARGET_DOMAIN || '').replace(/\/$/, '');
const PORT = process.env.PORT || 3000;

const STRIP_HEADERS = new Set([
  'host', 'connection', 'keep-alive',
  'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
  'forwarded', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-port',
]);

const server = createServer(async (req, res) => {
  if (!TARGET_BASE) {
    res.writeHead(500);
    res.end('Misconfigured: TARGET_DOMAIN is not set');
    return;
  }
  try {
    const targetUrl = TARGET_BASE + (req.url || '/');
    const outHeaders = {};
    let clientIp = null;
    for (const [k, v] of Object.entries(req.headers)) {
      if (STRIP_HEADERS.has(k)) continue;
      if (k === 'x-real-ip') { clientIp = v; continue; }
      if (k === 'x-forwarded-for') { if (!clientIp) clientIp = v; continue; }
      outHeaders[k] = v;
    }
    if (clientIp) outHeaders['x-forwarded-for'] = clientIp;

    const method = req.method;
    const hasBody = method !== 'GET' && method !== 'HEAD';

    const upstream = await fetch(targetUrl, {
      method,
      headers: outHeaders,
      body: hasBody ? req : undefined,
      duplex: 'half',
      redirect: 'manual',
    });

    res.writeHead(upstream.status, Object.fromEntries(upstream.headers));
    if (upstream.body) {
      for await (const chunk of upstream.body) {
        res.write(chunk);
      }
    }
    res.end();
  } catch (err) {
    console.error('relay error:', err);
    res.writeHead(502);
    res.end('Bad Gateway: Tunnel Failed');
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Relay listening on port ${PORT}`);
});
