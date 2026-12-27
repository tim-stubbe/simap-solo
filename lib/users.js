// Lokale Benutzerkonten: JSON-Datei, Passwörter mit scrypt gehasht,
// Sessions als zufällige Tokens (nur der SHA-256-Hash wird gespeichert).
import { scryptSync, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'users.json');
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function storePath(env = process.env) {
  return env.SIMAP_USERS_FILE || DEFAULT_FILE;
}

export function loadStore(env = process.env) {
  try {
    const data = JSON.parse(readFileSync(storePath(env), 'utf8'));
    if (!Array.isArray(data.users)) data.users = [];
    if (!Array.isArray(data.sessions)) data.sessions = [];
    return data;
  } catch {
    return { users: [], sessions: [] };
  }
}

function saveStore(data, env = process.env) {
  const path = storePath(env);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(data, null, 2));
  renameSync(tmp, path);
}

export function hashPassword(password, { N = 16384, r = 8, p = 1 } = {}) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64, { N, r, p });
  return `scrypt:${N}:${r}:${p}:${salt.toString('hex')}:${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  try {
    const [scheme, N, r, p, saltHex, hashHex] = String(stored).split(':');
    if (scheme !== 'scrypt') return false;
    const expected = Buffer.from(hashHex, 'hex');
    const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length, { N: Number(N), r: Number(r), p: Number(p) });
    return timingSafeEqual(actual, expected);
  } catch { return false; }
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id, email: u.email, name: u.name, createdAt: u.createdAt,
    analysesUsed: u.analysesUsed || 0,
    subscription: u.subscription || { status: 'inactive' },
  };
}

export function registerUser({ email, password, name = '' }, env = process.env) {
  const normalized = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return { ok: false, error: 'Bitte eine gültige E-Mail-Adresse angeben.' };
  if (String(password || '').length < 8) return { ok: false, error: 'Das Passwort muss mindestens 8 Zeichen lang sein.' };
  const store = loadStore(env);
  if (store.users.some(u => u.email === normalized)) return { ok: false, error: 'Für diese E-Mail existiert bereits ein Konto.' };
  const user = {
    id: randomBytes(12).toString('hex'), email: normalized, name: String(name || '').trim(),
    passwordHash: hashPassword(password), createdAt: new Date().toISOString(),
    analysesUsed: 0, subscription: { status: 'inactive' },
  };
  store.users.push(user);
  saveStore(store, env);
  return { ok: true, user: publicUser(user) };
}

export function authenticateUser({ email, password }, env = process.env) {
  const normalized = String(email || '').trim().toLowerCase();
  const user = loadStore(env).users.find(u => u.email === normalized);
  if (!user || !verifyPassword(String(password || ''), user.passwordHash)) {
    return { ok: false, error: 'E-Mail oder Passwort falsch.' };
  }
  return { ok: true, user: publicUser(user) };
}

export function createSession(userId, env = process.env) {
  const token = randomBytes(32).toString('hex');
  const store = loadStore(env);
  store.sessions.push({ tokenHash: hashToken(token), userId, expiresAt: Date.now() + SESSION_TTL_MS });
  saveStore(store, env);
  return token;
}

export function userForToken(token, env = process.env) {
  if (!token) return null;
  const store = loadStore(env);
  const session = store.sessions.find(s => s.tokenHash === hashToken(token));
  if (!session || session.expiresAt < Date.now()) return null;
  return publicUser(store.users.find(u => u.id === session.userId) || null);
}

export function destroySession(token, env = process.env) {
  if (!token) return;
  const store = loadStore(env);
  store.sessions = store.sessions.filter(s => s.tokenHash !== hashToken(token));
  saveStore(store, env);
}

export function recordAnalysis(userId, env = process.env) {
  const store = loadStore(env);
  const user = store.users.find(u => u.id === userId);
  if (!user) return null;
  user.analysesUsed = (user.analysesUsed || 0) + 1;
  saveStore(store, env);
  return publicUser(user);
}

export function setSubscription(userId, patch, env = process.env) {
  const store = loadStore(env);
  const user = store.users.find(u => u.id === userId);
  if (!user) return null;
  user.subscription = { ...(user.subscription || {}), ...patch };
  saveStore(store, env);
  return publicUser(user);
}

export function findUserById(id, env = process.env) {
  return publicUser(loadStore(env).users.find(u => u.id === id) || null);
}

export function findUserByEmail(email, env = process.env) {
  return publicUser(loadStore(env).users.find(u => u.email === String(email || '').toLowerCase()) || null);
}

export function findUserByCustomerId(customerId, env = process.env) {
  return publicUser(loadStore(env).users.find(u => u.subscription?.stripeCustomerId === customerId) || null);
}

export { publicUser };
