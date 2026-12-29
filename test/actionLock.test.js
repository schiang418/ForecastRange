const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { requireUnlock, unlock, makeToken, validToken } = require('../server/actionLock');

function call(fn, req = {}) {
  let status = 200, body = null, passed = false;
  const res = { status(s) { status = s; return this; }, set() { return this; }, json(b) { body = b; return this; } };
  fn({ headers: {}, body: {}, ...req }, res, () => { passed = true; });
  return { status, body, passed };
}
const from = (ip, password) => ({ headers: { 'x-forwarded-for': ip }, body: { password } });

beforeEach(() => { process.env.ACTIONS_PASSWORD = 'open sesame'; });

test('nothing is locked until the password is set', () => {
  delete process.env.ACTIONS_PASSWORD;
  assert.equal(call(requireUnlock).passed, true);
});

test('a stranger is refused; the key or an unlocked browser gets through', () => {
  const r = call(requireUnlock);
  assert.deepEqual([r.passed, r.status, r.body.locked], [false, 401, true]);
  assert.equal(call(requireUnlock, { headers: { 'x-action-key': 'wrong' } }).passed, false);
  assert.equal(call(requireUnlock, { headers: { 'x-action-key': 'open sesame' } }).passed, true);
  const { token } = call(unlock, from('1.1.1.1', 'open sesame')).body;
  assert.equal(call(requireUnlock, { headers: { 'x-action-token': token } }).passed, true);
});

test('tokens cannot be forged, extended or used after 180 days or a password change', () => {
  const t = makeToken(), [exp, sig] = t.split('.');
  assert.equal(validToken(t), true);
  assert.equal(validToken(`${Number(exp) + 1}.${sig}`), false);
  assert.equal(validToken('open'), false);
  assert.equal(validToken(t, Date.now() + 181 * 86400000), false);
  process.env.ACTIONS_PASSWORD = 'changed';
  assert.equal(validToken(t), false);
});

test('ten wrong passwords pause that address only, even with an invented forwarded address', () => {
  for (let i = 0; i < 10; i++) assert.equal(call(unlock, from(`9.9.9.${i}, 2.2.2.2`, 'x')).status, 401);
  assert.equal(call(unlock, from('8.8.8.8, 2.2.2.2', 'open sesame')).status, 429);
  assert.equal(call(unlock, from('3.3.3.3', 'open sesame')).status, 200);
});
