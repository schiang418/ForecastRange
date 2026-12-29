/**
 * Lock for actions that cost money or delete data. Pages and data stay open.
 *
 * ACTIONS_PASSWORD (Railway variable) switches it on; while it is unset nothing is locked.
 * A browser trades the password for a 180-day token at POST /api/unlock (public/unlock.js does this) and sends it as
 * x-action-token. Scripts send the password itself as x-action-key. Changing the password signs every browser out.
 */
const crypto = require('crypto');

const DAYS = 180;
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;
const failures = new Map(); // address -> times of recent wrong passwords

const password = () => (process.env.ACTIONS_PASSWORD || '').trim();
const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();
const same = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));
const sign = (exp) => crypto.createHmac('sha256', password()).update(`actions|${exp}`).digest('hex');

function makeToken(now = Date.now()) {
  const exp = now + DAYS * 86400000;
  return `${exp}.${sign(exp)}`;
}

function validToken(token, now = Date.now()) {
  const [exp, sig] = String(token || '').split('.');
  return Boolean(password() && /^\d+$/.test(exp) && sig && Number(exp) > now && same(sig, sign(exp)));
}

function allowed(headers) {
  if (!password()) return true;
  const key = headers['x-action-key'];
  return (Boolean(key) && same(key, password())) || validToken(headers['x-action-token']);
}

/** Express middleware for a locked route. */
function requireUnlock(req, res, next) {
  if (allowed(req.headers)) return next();
  return res.status(401).json({ locked: true, error: 'Locked: enter the actions password to use this.' });
}

// Railway's proxy appends the caller's address last, so earlier entries (which a caller can invent) are ignored.
const address = (req) => String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket?.remoteAddress || '?';

/** POST /api/unlock {password} -> {token}. Needs express.json() before it. */
function unlock(req, res) {
  if (!password()) return res.json({ token: 'open' });
  const now = Date.now(), who = address(req);
  const recent = (failures.get(who) || []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_FAILURES) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  if (!same(req.body?.password ?? '', password())) {
    if (failures.size > 5000) failures.clear();
    failures.set(who, [...recent, now]);
    return res.status(401).json({ error: 'Wrong password.' });
  }
  failures.delete(who);
  return res.set('Cache-Control', 'no-store').json({ token: makeToken(now) });
}

module.exports = { requireUnlock, unlock, allowed, makeToken, validToken };
