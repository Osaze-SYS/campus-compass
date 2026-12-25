'use strict';
// Campus Compass - plain Node.js server (no XAMPP, no npm install needed)
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

// ---------- tiny .env reader ----------
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2];
  }
}
const CFG = JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'campus-config.json'), 'utf8'));
const [[LAT_MIN, LNG_MIN], [LAT_MAX, LNG_MAX]] = CFG.bounds;
const insideCampus = (lat, lng) => lat >= LAT_MIN && lat <= LAT_MAX && lng >= LNG_MIN && lng <= LNG_MAX;
const PORT = Number(process.env.PORT) || 3000;
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';

// ---------- database (a single file: data/campus.db) ----------
fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
const db = new DatabaseSync(path.join(__dirname, 'data', 'campus.db'));
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS locations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    latitude REAL,
    longitude REAL
  );
`);

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
}
function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(pw, salt, 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

// admin account: created or refreshed from .env every start
const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(ADMIN_USERNAME);
if (existing) {
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(ADMIN_PASSWORD), existing.id);
} else {
  db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(ADMIN_USERNAME, hashPassword(ADMIN_PASSWORD));
}

// Any saved coordinates outside the campus area (for example old test data) are cleared, the place itself is kept.
const cleared = db.prepare(
  'UPDATE locations SET latitude = NULL, longitude = NULL WHERE latitude IS NOT NULL AND longitude IS NOT NULL AND NOT (latitude BETWEEN ? AND ? AND longitude BETWEEN ? AND ?)'
).run(LAT_MIN, LAT_MAX, LNG_MIN, LNG_MAX);
if (cleared.changes) console.log(`  Note: cleared coordinates of ${cleared.changes} place(s) that were outside the campus area.`);

// Starter places with verified coordinates (added only if a place with that name is missing)
const addIfMissing = db.prepare(
  'INSERT INTO locations (name, description, latitude, longitude) SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM locations WHERE name = ?)'
);
addIfMissing.run('University of Abuja Main Campus', 'Main campus, Airport Road, Gwagwalada (position from OpenStreetMap)', 8.97904, 7.17701, 'University of Abuja Main Campus');
addIfMissing.run('Senate Building', 'Senate Building, University of Abuja main campus', 8.98126, 7.17952, 'Senate Building');

// ---------- sessions (kept in memory) ----------
const sessions = new Map();
const SESSION_MS = 8 * 60 * 60 * 1000;
function getSession(req) {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)sid=([a-f0-9]+)/);
  if (!m) return null;
  const s = sessions.get(m[1]);
  if (!s || s.expires < Date.now()) { sessions.delete(m[1]); return null; }
  return { id: m[1], ...s };
}
const attempts = new Map(); // ip -> { count, resetAt }

// ---------- helpers ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.json': 'application/json'
};
function sendJson(res, code, obj, headers = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 20000) { reject(new Error('too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
function cleanLocation(b) {
  const name = String(b.name || '').trim().slice(0, 120);
  const description = String(b.description || '').trim().slice(0, 500);
  const num = v => (v === '' || v === null || v === undefined || isNaN(Number(v))) ? null : Number(v);
  const latitude = num(b.latitude), longitude = num(b.longitude);
  if (!name) return { error: 'Location name is required.' };
  if ((latitude === null) !== (longitude === null)) return { error: 'Give both latitude and longitude, or leave both empty.' };
  if (latitude !== null && longitude !== null && !insideCampus(latitude, longitude)) return { error: 'Coordinates must be inside the University of Abuja main campus area.' };
  if (latitude !== null && (latitude < -90 || latitude > 90)) return { error: 'Latitude must be between -90 and 90.' };
  if (longitude !== null && (longitude < -180 || longitude > 180)) return { error: 'Longitude must be between -180 and 180.' };
  return { name, description, latitude, longitude };
}

// ---------- routes ----------
async function handleApi(req, res, url) {
  const p = url.pathname, method = req.method;

  if (p === '/api/locations' && method === 'GET') {
    const q = (url.searchParams.get('query') || '').trim();
    const rows = q
      ? (() => {
          const like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
          // places whose NAME matches come first, then places that only match in the description
          return db.prepare("SELECT * FROM locations WHERE name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' ORDER BY (name LIKE ? ESCAPE '\\') DESC, name").all(like, like, like);
        })()
      : db.prepare('SELECT * FROM locations ORDER BY name').all();
    return sendJson(res, 200, rows);
  }

  if (p === '/api/login' && method === 'POST') {
    const ip = req.socket.remoteAddress;
    const a = attempts.get(ip);
    if (a && a.resetAt > Date.now() && a.count >= 8) return sendJson(res, 429, { error: 'Too many attempts. Wait a few minutes.' });
    const b = await readBody(req);
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(b.username || ''));
    if (!user || !checkPassword(String(b.password || ''), user.password_hash)) {
      const cur = a && a.resetAt > Date.now() ? a : { count: 0, resetAt: Date.now() + 10 * 60 * 1000 };
      cur.count++; attempts.set(ip, cur);
      return sendJson(res, 401, { error: 'Invalid username or password.' });
    }
    attempts.delete(ip);
    const sid = crypto.randomBytes(32).toString('hex');
    sessions.set(sid, { username: user.username, expires: Date.now() + SESSION_MS });
    return sendJson(res, 200, { ok: true, username: user.username },
      { 'Set-Cookie': `sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}` });
  }

  if (p === '/api/logout' && method === 'POST') {
    const s = getSession(req);
    if (s) sessions.delete(s.id);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
  }

  if (p === '/api/me' && method === 'GET') {
    const s = getSession(req);
    return s ? sendJson(res, 200, { username: s.username }) : sendJson(res, 401, { error: 'Not logged in.' });
  }

  // everything below needs admin login
  if (p.startsWith('/api/admin/')) {
    if (!getSession(req)) return sendJson(res, 401, { error: 'Please log in.' });
    const idMatch = p.match(/^\/api\/admin\/locations\/(\d+)$/);

    if (p === '/api/admin/locations' && method === 'POST') {
      const c = cleanLocation(await readBody(req));
      if (c.error) return sendJson(res, 400, c);
      const r = db.prepare('INSERT INTO locations (name, description, latitude, longitude) VALUES (?, ?, ?, ?)')
        .run(c.name, c.description, c.latitude, c.longitude);
      return sendJson(res, 201, { id: Number(r.lastInsertRowid), ...c });
    }
    if (idMatch && method === 'PUT') {
      const c = cleanLocation(await readBody(req));
      if (c.error) return sendJson(res, 400, c);
      const r = db.prepare('UPDATE locations SET name=?, description=?, latitude=?, longitude=? WHERE id=?')
        .run(c.name, c.description, c.latitude, c.longitude, Number(idMatch[1]));
      return r.changes ? sendJson(res, 200, { id: Number(idMatch[1]), ...c }) : sendJson(res, 404, { error: 'Not found.' });
    }
    if (idMatch && method === 'DELETE') {
      const r = db.prepare('DELETE FROM locations WHERE id=?').run(Number(idMatch[1]));
      return r.changes ? sendJson(res, 200, { ok: true }) : sendJson(res, 404, { error: 'Not found.' });
    }
  }
  return sendJson(res, 404, { error: 'Not found.' });
}

function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  if (rel === '/admin') rel = '/admin.html';
  const file = path.normalize(path.join(__dirname, 'public', rel));
  if (!file.startsWith(path.join(__dirname, 'public') + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    return serveStatic(req, res, url);
  } catch (e) {
    sendJson(res, 400, { error: 'Bad request.' });
  }
}).listen(PORT, () => {
  console.log('\n  Campus Compass is running');
  console.log(`  Public site : http://localhost:${PORT}`);
  console.log(`  Admin panel : http://localhost:${PORT}/admin`);
  if (!process.env.ADMIN_PASSWORD) console.log('  Admin login : admin / admin123  (set ADMIN_PASSWORD in .env to change)');
  console.log('  Stop with Ctrl+C\n');
});
