import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { demoPix } from './lib/payment.js';

const __filename = fileURLToPath(import.meta.url);
const frontendRoot = path.dirname(__filename);
const publicRoot = path.join(frontendRoot, 'public');
const port = Number(process.env.PORT || 4173);
const backendUrl = new URL(process.env.CANTINA_API_URL || 'http://127.0.0.1:8080');

const storefrontConfigPath = process.env.CANTINA_STOREFRONT_CONFIG;
const storefront = storefrontConfigPath
  ? JSON.parse(await readFile(storefrontConfigPath, 'utf8'))
  : {};
const pixCode = typeof storefront.pix?.code === 'string' ? storefront.pix.code.trim() : '';
const pixQr = pixCode && storefront.pix?.qrFile
  ? await readFile(path.resolve(path.dirname(storefrontConfigPath), storefront.pix.qrFile))
  : null;
if (pixQr && pixQr.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
  throw new Error('O QR Code configurado para Pix precisa ser um PNG.');
}

const storefrontJson = JSON.stringify({
  pix: pixCode ? { code: pixCode, qr: Boolean(pixQr) } : demoPix,
  promotions: Array.isArray(storefront.promotions) ? storefront.promotions : [],
});

const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

const compressibleExtensions = new Set(['.html', '.css', '.js', '.json', '.svg']);
const gzipCache = new Map();

function resolveRequestPath(requestPath) {
  const pathname = decodeURIComponent(new URL(requestPath, 'http://localhost').pathname);
  const appRoutes = new Set(['/cardapio', '/carrinho', '/meus-pedidos', '/login', '/cadastro', '/cantina']);
  const relativePath = pathname === '/' || appRoutes.has(pathname) ? 'index.html' : pathname.slice(1);
  const root = pathname.startsWith('/assets/') ? publicRoot : frontendRoot;
  const requestedPath = relativePath;
  const resolvedPath = path.resolve(root, requestedPath);

  if (resolvedPath !== root && !resolvedPath.startsWith(`${root}${path.sep}`)) {
    return null;
  }

  return resolvedPath;
}

function cacheControlFor(extension) {
  if (['.html', '.css', '.js'].includes(extension)) return 'no-cache';
  return 'public, max-age=86400';
}

function etagFor(stats) {
  return `"${stats.size.toString(16)}-${Math.floor(stats.mtimeMs).toString(16)}"`;
}

function compressBody(filePath, stats, body) {
  const key = `${filePath}:${stats.size}:${stats.mtimeMs}`;
  let compressed = gzipCache.get(key);
  if (!compressed) {
    compressed = gzipSync(body);
    if (gzipCache.size >= 200) gzipCache.clear();
    gzipCache.set(key, compressed);
  }
  return compressed;
}

async function sendFile(request, response, filePath) {
  const stats = await stat(filePath);
  if (!stats.isFile()) {
    const error = new Error('Not a file');
    error.code = 'ENOENT';
    throw error;
  }

  const extension = path.extname(filePath).toLowerCase();
  const etag = etagFor(stats);
  const headers = {
    'Content-Type': contentTypes[extension] || 'application/octet-stream',
    'Cache-Control': cacheControlFor(extension),
    ETag: etag,
    'Last-Modified': stats.mtime.toUTCString(),
  };

  const compressible = compressibleExtensions.has(extension);
  if (compressible) headers.Vary = 'Accept-Encoding';

  if (request.headers['if-none-match'] === etag) {
    response.writeHead(304, headers);
    response.end();
    return;
  }

  let body = await readFile(filePath);
  const acceptsGzip = String(request.headers['accept-encoding'] || '').includes('gzip');
  if (compressible && acceptsGzip) {
    body = compressBody(filePath, stats, body);
    headers['Content-Encoding'] = 'gzip';
  }

  headers['Content-Length'] = body.byteLength;
  response.writeHead(200, headers);
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  response.end(body);
}

function isApiRequest(requestUrl) {
  return new URL(requestUrl, 'http://localhost').pathname.startsWith('/api/');
}

async function readRequestBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function proxyApiRequest(request, response) {
  const incomingUrl = new URL(request.url || '/', 'http://localhost');
  const targetUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, backendUrl);
  const headers = new Headers();

  for (const headerName of ['accept', 'authorization', 'content-type', 'x-request-id']) {
    const value = request.headers[headerName];
    if (value) headers.set(headerName, Array.isArray(value) ? value.join(', ') : value);
  }

  const hasBody = !['GET', 'HEAD'].includes(request.method || 'GET');
  const apiResponse = await fetch(targetUrl, {
    method: request.method,
    headers,
    body: hasBody ? await readRequestBody(request) : undefined,
  });
  const responseHeaders = {};
  apiResponse.headers.forEach((value, key) => {
    if (!['connection', 'transfer-encoding'].includes(key)) responseHeaders[key] = value;
  });
  response.writeHead(apiResponse.status, responseHeaders);
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  response.end(Buffer.from(await apiResponse.arrayBuffer()));
}

const server = http.createServer(async (request, response) => {
  if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS' });
    response.end('Method Not Allowed');
    return;
  }

  const pathname = new URL(request.url || '/', 'http://localhost').pathname;
  if (pathname === '/storefront.json' || pathname === '/pix-qr.png') {
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const isConfig = pathname === '/storefront.json';
    const body = isConfig ? storefrontJson : pixQr;
    if (!body) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      'Content-Type': isConfig ? contentTypes['.json'] : contentTypes['.png'],
      'Cache-Control': 'no-store',
    }).end(request.method === 'HEAD' ? undefined : body);
    return;
  }

  if (isApiRequest(request.url || '/')) {
    try {
      await proxyApiRequest(request, response);
    } catch (error) {
      console.error(`API proxy failed for ${request.url}:`, error.message);
      response.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ error: 'Backend API unavailable' }));
    }
    return;
  }

  let filePath;
  try {
    filePath = resolveRequestPath(request.url || '/');
  } catch {
    filePath = null;
  }

  if (!filePath) {
    response.writeHead(403);
    response.end('Forbidden');
    return;
  }

  try {
    await sendFile(request, response, filePath);
  } catch (error) {
    const status = error.code === 'ENOENT' ? 404 : 500;
    response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end(status === 404 ? 'Not Found' : 'Internal Server Error');
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Sabor Digital frontend running at http://localhost:${port}`);
});
