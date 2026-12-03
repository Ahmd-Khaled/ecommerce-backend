const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, createHmac } = require('node:crypto');
const hash = require('../dist/Utils/security/hash');
const { authService } = require('../dist/Modules/auth/auth.service');
const { userRepository } = require('../dist/DB/repository/user.repository');
const { Types } = require('mongoose');

function secret(t) {
  const previous = process.env.OTP_HASH_SECRET;
  process.env.OTP_HASH_SECRET = randomBytes(32).toString('hex');
  t.after(() => {
    if (previous === undefined) delete process.env.OTP_HASH_SECRET;
    else process.env.OTP_HASH_SECRET = previous;
  });
}

test('OTP records use nonce-bound HMAC-SHA256 and reject incorrect codes or keys', async t => {
  secret(t);
  const stored = await hash.generateOTPHash('012345');
  const [, , nonce, digest] = stored.split(':');
  assert.equal(digest, createHmac('sha256', process.env.OTP_HASH_SECRET)
    .update(`otp:v1:${nonce}:012345`).digest('hex'));
  assert.notEqual(stored, await hash.generateOTPHash('012345'));
  assert.equal(await hash.compareOTPHash('012345', stored), true);
  assert.equal(await hash.compareOTPHash('12345', stored), false);
  assert.equal(await hash.compareOTPHash('012346', stored), false);
  process.env.OTP_HASH_SECRET = randomBytes(32).toString('hex');
  assert.equal(await hash.compareOTPHash('012345', stored), false);
});

test('malformed and legacy OTP hashes are rejected', async t => {
  secret(t);
  const stored = await hash.generateOTPHash('123456');
  for (const value of ['', stored + '\n', stored.slice(0, -1), stored + '00',
    stored.replace('v1', 'v2'), stored.replace(/.$/, 'z'), await hash.generateHash('123456', 4)]) {
    assert.equal(await hash.compareOTPHash('123456', value), false);
  }
});

test('missing or blank secret fails closed while password bcrypt still works', async t => {
  secret(t);
  const stored = await hash.generateOTPHash('123456');
  for (const value of [undefined, '', '   ']) {
    if (value === undefined) delete process.env.OTP_HASH_SECRET;
    else process.env.OTP_HASH_SECRET = value;
    await assert.rejects(hash.generateOTPHash('123456'), /OTP_HASH_SECRET is required/);
    await assert.rejects(hash.compareOTPHash('123456', stored), /OTP_HASH_SECRET is required/);
  }
  const password = await hash.generateHash('Password123!', 4);
  assert.match(password, /^\$2[ab]\$/);
  assert.equal(await hash.compareHash('Password123!', password), true);
  assert.equal(await hash.compareHash('wrong', password), false);
});

for (const flow of ['confirm', 'reset']) {
  test(`${flow} OTP uses HMAC and preserves expiration and attempt limits`, async t => {
    secret(t);
    const field = flow === 'confirm' ? 'confirmEmailOTP' : 'resetPasswordOTP';
    const user = { _id: new Types.ObjectId(), role: 'user',
      [field]: await hash.generateOTPHash('123456'),
      [field + 'ExpiresAt']: new Date(Date.now() + 60000), [field + 'Attempts']: 0 };
    const lookup = flow === 'confirm' ? 'findByEmailWithConfirmEmailOTP' : 'findUserForPasswordResetWithPassword';
    t.mock.method(userRepository, lookup, async () => user);
    const consume = t.mock.method(userRepository,
      flow === 'confirm' ? 'confirmUserEmail' : 'resetPasswordAndInvalidateSessions', async () => true);
    t.mock.method(hash, 'generateHash', async () => 'password-hash');
    const invoke = otp => flow === 'confirm'
      ? authService.confirmEmail({ email: 'test@example.com', otp })
      : authService.resetPassword({ email: 'test@example.com', otp, newPassword: 'Password123!' });
    user[field + 'ExpiresAt'] = new Date(Date.now() - 1);
    await assert.rejects(invoke('123456'));
    user[field + 'ExpiresAt'] = new Date(Date.now() + 60000);
    user[field + 'Attempts'] = 5;
    await assert.rejects(invoke('123456'));
    assert.equal(consume.mock.callCount(), 0);
    user[field + 'Attempts'] = 0;
    const increment = t.mock.method(userRepository,
      flow === 'confirm' ? 'incrementConfirmEmailOTPAttempts' : 'incrementResetPasswordOTPAttempts', async () => 1);
    await assert.rejects(invoke('654321'));
    assert.equal(increment.mock.callCount(), 1);
    assert.equal(consume.mock.callCount(), 0);
    await invoke('123456');
    assert.equal(consume.mock.callCount(), 1);
  });
}
