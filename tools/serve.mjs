#!/usr/bin/env node
// Servidor estàtic local per desenvolupament, sense dependències ni Python.
// Ús: node tools/serve.mjs [port]  (per defecte 8000)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rootPrefix = root.endsWith(path.sep) ? root : root + path.sep;

const rawPort = process.argv[2];
const port = rawPort === undefined ? 8000 : Number(rawPort);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(`Port no vàlid: ${rawPort}`);
  process.exit(1);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.csv': 'text/csv; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
};

function commonHeaders(contentType) {
  return {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-cache',
  };
}

function sendText(res, status, message, extraHeaders = {}) {
  const body = Buffer.from(message + '\n', 'utf8');
  res.writeHead(status, {
    ...commonHeaders('text/plain; charset=utf-8'),
    'Content-Length': body.length,
    ...extraHeaders,
  });
  if (res.req && res.req.method === 'HEAD') res.end();
  else res.end(body);
}

const server = http.createServer((req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendText(res, 405, 'Mètode no permès', { Allow: 'GET, HEAD' });
      return;
    }

    // Separa la query string i decodifica la ruta amb control d'errors.
    const rawUrl = req.url || '/';
    const qIndex = rawUrl.indexOf('?');
    const rawPath = qIndex === -1 ? rawUrl : rawUrl.slice(0, qIndex);
    let decoded;
    try {
      decoded = decodeURIComponent(rawPath);
    } catch {
      sendText(res, 400, 'URL mal formada');
      return;
    }
    if (decoded.includes('\0')) {
      sendText(res, 400, 'URL mal formada');
      return;
    }

    // Normalitza separadors i resol dins l'arrel del projecte.
    const relPath = decoded.replace(/\\/g, '/').replace(/^\/+/, '');

    // Rutes sensibles: fitxers/directoris ocults (.git, .env, .opencode…), safata,
    // eines internes i notes de seguiment. Comparació per segments i sense majúscules.
    const segments = relPath.split('/').filter(Boolean).map(s => s.toLowerCase());
    if (
      segments.some(s => s.startsWith('.')) ||
      segments[0] === 'safata' ||
      segments[0] === 'tools' ||
      (segments[0] === 'docs' && segments[1] === 'seguiment')
    ) {
      sendText(res, 403, 'Prohibit');
      return;
    }

    let filePath = path.resolve(root, relPath);
    if (filePath !== root && !filePath.startsWith(rootPrefix)) {
      sendText(res, 403, 'Prohibit');
      return;
    }

    // Directoris: serveix el seu index.html (l'arrel és index.html).
    fs.stat(filePath, (statErr, stats) => {
      if (!statErr && stats.isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      } else if (statErr && statErr.code !== 'ENOENT' && statErr.code !== 'ENOTDIR') {
        sendText(res, 500, 'Error de lectura');
        return;
      }

      fs.stat(filePath, (err2, fileStats) => {
        if (err2) {
          if (err2.code === 'ENOENT' || err2.code === 'ENOTDIR') {
            sendText(res, 404, 'No trobat');
          } else {
            sendText(res, 500, 'Error de lectura');
          }
          return;
        }
        if (fileStats.isDirectory()) {
          sendText(res, 404, 'No trobat');
          return;
        }

        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        res.writeHead(200, {
          ...commonHeaders(contentType),
          'Content-Length': fileStats.size,
        });

        if (req.method === 'HEAD') {
          res.end();
          return;
        }

        const stream = fs.createReadStream(filePath);
        stream.on('error', () => {
          if (!res.headersSent) sendText(res, 500, 'Error de lectura');
          else res.destroy();
        });
        stream.pipe(res);
      });
    });
  } catch {
    if (!res.headersSent) sendText(res, 500, 'Error intern');
    else res.destroy();
  }
});

server.on('clientError', (err, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

server.on('error', (err) => {
  console.error(`No s'ha pogut iniciar el servidor: ${err.message}`);
  process.exit(1);
});

server.listen(port, '127.0.0.1', () => {
  const actualPort = server.address().port;
  console.log(`Servidor local: http://localhost:${actualPort}`);
  console.log(`Arrel: ${root}`);
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\nAturant servidor (${signal})…`);
  server.close(() => process.exit(0));
  if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections();
  const timer = setTimeout(() => {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    process.exit(0);
  }, 2000);
  timer.unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
