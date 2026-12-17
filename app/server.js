/**
 * Demo Bank: a small banking app built only as a system under test.
 * Plain Node.js, no dependencies, data kept in memory.
 *
 *   node app/server.js            → http://localhost:3210
 *   TEST_API=1 node app/server.js → also enables /api/test/* (test data helpers)
 */
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT ?? 3210);
const TEST_API = process.env.TEST_API === '1';
const SECRET = crypto.randomBytes(32); // tokens become invalid when the server restarts
const TOKEN_TTL_SECONDS = 15 * 60;
const MAX_TRANSFER = 10_000;
const LOGIN_ATTEMPTS = 5; // failed logins allowed per username per window
const LOGIN_WINDOW_MS = 60_000;

// ---------- data ----------
const users = new Map(); // username -> { username, passwordHash, salt, name }
const accounts = new Map(); // accountId -> { id, owner, type, balanceCents, currency }
const transactions = []; // { id, accountId, type, amountCents, balanceAfterCents, counterparty, description, at }
const failedLogins = new Map(); // username -> [timestamps]
let accountSeq = 1000;

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}

function createUser({ username, password, name, accounts: accs = [{ type: 'checking', balance: 1000 }] }) {
  const salt = crypto.randomBytes(8).toString('hex');
  users.set(username, { username, salt, passwordHash: hashPassword(password, salt), name });
  return accs.map((a) => {
    const id = `ACC-${++accountSeq}`;
    accounts.set(id, { id, owner: username, type: a.type, balanceCents: Math.round(a.balance * 100), currency: 'EUR' });
    return id;
  });
}

function seed() {
  users.clear(); accounts.clear(); transactions.length = 0; failedLogins.clear(); accountSeq = 1000;
  createUser({ username: 'alice', password: 'Alice#2024', name: 'Alice Smith', accounts: [{ type: 'checking', balance: 2500 }, { type: 'savings', balance: 10000 }] });
  createUser({ username: 'bob', password: 'Bob#2024', name: 'Bob Jones', accounts: [{ type: 'checking', balance: 300 }] });
}
seed();

// ---------- tokens (HMAC-signed, JWT-like: header.payload.signature) ----------
const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const sign = (data) => crypto.createHmac('sha256', SECRET).update(data).digest('base64url');

function issueToken(username, ttlSeconds = TOKEN_TTL_SECONDS) {
  const now = Math.floor(Date.now() / 1000);
  const data = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: username, iat: now, exp: now + ttlSeconds })}`;
  return `${data}.${sign(data)}`;
}

/** Returns the username, or an error string. */
function verifyToken(token) {
  const parts = token.split('.');
  if (parts.length !== 3) return { error: 'Malformed token' };
  const expected = Buffer.from(sign(`${parts[0]}.${parts[1]}`));
  const given = Buffer.from(parts[2]);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return { error: 'Invalid token' };
  let payload;
  try { payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString()); } catch { return { error: 'Invalid token' }; }
  if (typeof payload.exp !== 'number' || payload.exp <= Date.now() / 1000) return { error: 'Token expired' };
  if (!users.has(payload.sub)) return { error: 'Invalid token' };
  return { username: payload.sub };
}

// ---------- helpers ----------
class HttpError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details; }
}

const money = (cents) => Math.round(cents) / 100;
const publicAccount = (a) => ({ id: a.id, type: a.type, balance: money(a.balanceCents), currency: a.currency });
const publicTx = (t) => ({ id: t.id, accountId: t.accountId, type: t.type, amount: money(t.amountCents), balanceAfter: money(t.balanceAfterCents), counterparty: t.counterparty, description: t.description, at: t.at });

function send(res, status, body, headers = {}) {
  const json = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(json);
}

async function readJson(req) {
  if (!['POST', 'PUT', 'PATCH'].includes(req.method)) return undefined;
  const type = req.headers['content-type'] ?? '';
  if (!type.includes('application/json')) throw new HttpError(415, 'Content-Type must be application/json');
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 10_000) throw new HttpError(413, 'Request body too large');
  }
  if (!raw.trim()) throw new HttpError(400, 'Request body is required');
  try {
    const body = JSON.parse(raw);
    if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
}

function requireUser(req) {
  const header = req.headers.authorization ?? '';
  if (!header) throw new HttpError(401, 'Authentication required');
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) throw new HttpError(401, 'Authorization header must be: Bearer <token>');
  const result = verifyToken(token);
  if (result.error) throw new HttpError(401, result.error);
  return result.username;
}

/** The account if it belongs to the user. Someone else's account gives 404, so ids can't be probed. */
function ownAccount(username, id) {
  const acc = accounts.get(id);
  if (!acc || acc.owner !== username) throw new HttpError(404, 'Account not found');
  return acc;
}

function parseIntParam(value, name, { min, max, fallback }) {
  if (value === null) return fallback;
  if (!/^\d+$/.test(value)) throw new HttpError(400, `${name} must be a whole number`);
  const n = Number(value);
  if (n < min || n > max) throw new HttpError(400, `${name} must be between ${min} and ${max}`);
  return n;
}

// ---------- routes ----------
const routes = [];
const route = (method, pattern, handler) => routes.push({ method, pattern, handler });

route('GET', /^\/api\/health$/, () => [200, { status: 'ok' }]);

route('POST', /^\/api\/login$/, ({ body }) => {
  const { username, password } = body;
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
    throw new HttpError(400, 'username and password are required strings');
  }
  const now = Date.now();
  const recent = (failedLogins.get(username) ?? []).filter((t) => now - t < LOGIN_WINDOW_MS);
  if (recent.length >= LOGIN_ATTEMPTS) {
    const retryAfter = Math.ceil((LOGIN_WINDOW_MS - (now - recent[0])) / 1000);
    throw new HttpError(429, 'Too many failed login attempts. Try again later.', { retryAfter });
  }
  const user = users.get(username);
  if (!user || hashPassword(password, user.salt) !== user.passwordHash) {
    failedLogins.set(username, [...recent, now]);
    throw new HttpError(401, 'Invalid username or password'); // same message: no user enumeration
  }
  failedLogins.delete(username);
  return [200, { token: issueToken(username), expiresIn: TOKEN_TTL_SECONDS, name: user.name }];
});

route('GET', /^\/api\/me$/, ({ username }) => [200, { username, name: users.get(username).name }]);

route('GET', /^\/api\/accounts$/, ({ username }) => [
  200,
  [...accounts.values()].filter((a) => a.owner === username).map(publicAccount),
]);

route('GET', /^\/api\/accounts\/([\w-]+)$/, ({ username, params }) => [200, publicAccount(ownAccount(username, params[0]))]);

route('GET', /^\/api\/accounts\/([\w-]+)\/transactions$/, ({ username, params, query }) => {
  const acc = ownAccount(username, params[0]);
  const limit = parseIntParam(query.get('limit'), 'limit', { min: 1, max: 100, fallback: 20 });
  const offset = parseIntParam(query.get('offset'), 'offset', { min: 0, max: 1_000_000, fallback: 0 });
  const list = transactions.filter((t) => t.accountId === acc.id).reverse(); // newest first
  return [200, { total: list.length, limit, offset, items: list.slice(offset, offset + limit).map(publicTx) }];
});

route('POST', /^\/api\/transfers$/, ({ username, body }) => {
  const { fromAccount, toAccount, amount, description = '' } = body;
  const errors = {};
  if (typeof fromAccount !== 'string') errors.fromAccount = 'required';
  if (typeof toAccount !== 'string' || !/^ACC-\d{4,}$/.test(toAccount)) errors.toAccount = 'must look like ACC-1234';
  if (typeof amount !== 'number' || !Number.isFinite(amount)) errors.amount = 'must be a number';
  else if (amount <= 0) errors.amount = 'must be greater than 0';
  else if (Math.round(amount * 100) !== Number((amount * 100).toFixed(6))) errors.amount = 'at most 2 decimal places';
  else if (amount > MAX_TRANSFER) errors.amount = `must not exceed ${MAX_TRANSFER}`;
  if (typeof description !== 'string' || description.length > 140) errors.description = 'text up to 140 characters';
  if (Object.keys(errors).length) throw new HttpError(400, 'Validation failed', { errors });

  const from = ownAccount(username, fromAccount);
  if (fromAccount === toAccount) throw new HttpError(400, 'Cannot transfer to the same account');
  const to = accounts.get(toAccount);
  if (!to) throw new HttpError(404, 'Recipient account not found');
  const cents = Math.round(amount * 100);
  if (cents > from.balanceCents) throw new HttpError(422, 'Insufficient funds');

  // Node runs this synchronously, so two transfers can't interleave here.
  from.balanceCents -= cents;
  to.balanceCents += cents;
  const id = `TX-${crypto.randomUUID().slice(0, 8)}`;
  const at = new Date().toISOString();
  transactions.push(
    { id, accountId: from.id, type: 'debit', amountCents: -cents, balanceAfterCents: from.balanceCents, counterparty: to.id, description, at },
    { id, accountId: to.id, type: 'credit', amountCents: cents, balanceAfterCents: to.balanceCents, counterparty: from.id, description, at },
  );
  return [201, { id, fromAccount: from.id, toAccount: to.id, amount: money(cents), description, balanceAfter: money(from.balanceCents), at }];
});

// Test-only helpers (enabled with TEST_API=1): create isolated data so tests can run in parallel.
if (TEST_API) {
  route('POST', /^\/api\/test\/users$/, ({ body }) => {
    const username = `user_${crypto.randomUUID().slice(0, 8)}`;
    const password = `Pw-${crypto.randomUUID()}`;
    const ids = createUser({ username, password, name: body.name ?? 'Test User', accounts: body.accounts });
    return [201, { username, password, accounts: ids }];
  });
  route('POST', /^\/api\/test\/token$/, ({ body }) => [201, { token: issueToken(body.username, body.ttlSeconds) }]);
  route('POST', /^\/api\/test\/reset$/, () => { seed(); return [204]; });
}

// ---------- server ----------
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (!url.pathname.startsWith('/api/')) {
      const file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
      if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, { error: 'Not found' });
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream',
        'Content-Security-Policy': "default-src 'self'",
        'X-Content-Type-Options': 'nosniff',
      });
      return fs.createReadStream(file).pipe(res);
    }
    const matches = routes.filter((r) => r.pattern.test(url.pathname));
    if (!matches.length) throw new HttpError(404, 'Not found');
    const r = matches.find((m) => m.method === req.method);
    if (!r) throw new HttpError(405, 'Method not allowed');
    const isPublic = url.pathname === '/api/login' || url.pathname === '/api/health' || url.pathname.startsWith('/api/test/');
    const username = isPublic ? undefined : requireUser(req);
    const body = (await readJson(req)) ?? {};
    const [status, data] = await r.handler({ username, body, params: url.pathname.match(r.pattern).slice(1), query: url.searchParams });
    send(res, status, data);
  } catch (err) {
    if (err instanceof HttpError) {
      const headers = err.details?.retryAfter ? { 'Retry-After': String(err.details.retryAfter) } : {};
      return send(res, err.status, { error: err.message, ...(err.details?.errors && { details: err.details.errors }) }, headers);
    }
    console.error(err);
    send(res, 500, { error: 'Internal server error' }); // never leak stack traces
  }
});

server.listen(PORT, () => console.log(`Demo Bank running on http://localhost:${PORT}${TEST_API ? ' (test API on)' : ''}`));
