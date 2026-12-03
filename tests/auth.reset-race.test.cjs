const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Types } = require('mongoose');
const { UserModel } = require('../dist/DB/models/user/user.model');
const { userRepository } = require('../dist/DB/repository/user.repository');
const { authService } = require('../dist/Modules/auth/auth.service');
const hash = require('../dist/Utils/security/hash');

// Execute the real repository method against an in-memory atomic update stub.
function fixture(t, password = 'original-hash') {
  const user = { _id: new Types.ObjectId(), role: 'user', password, tokenVersion: 0,
    resetPasswordOTP: 'otp-hash', resetPasswordOTPExpiresAt: new Date(Date.now() + 60000),
    resetPasswordOTPAttempts: 0 };
  t.mock.method(userRepository, 'findUserForPasswordResetWithPassword', async () => ({ ...user }));
  t.mock.method(hash, 'compareOTPHash', async (value) => value === '123456');
  t.mock.method(hash, 'compareHash', async () => false);
  t.mock.method(hash, 'generateHash', async () => 'new-hash');
  t.mock.method(UserModel, 'updateOne', (filter, update, options) => ({ exec: async () => {
    assert.equal(options.runValidators, true);
    assert.ok(Object.hasOwn(filter, 'password'));
    assert.equal(filter.password, password ?? null);
    assert.equal(update.$inc.tokenVersion, 1);
    if (filter.password !== (user.password ?? null) || filter.resetPasswordOTP !== user.resetPasswordOTP
      || !(user.resetPasswordOTPExpiresAt > filter.resetPasswordOTPExpiresAt.$gt)
      || !(user.resetPasswordOTPAttempts < filter.resetPasswordOTPAttempts.$lt)) return { modifiedCount: 0 };
    Object.assign(user, update.$set);
    for (const key of Object.keys(update.$unset)) delete user[key];
    user.tokenVersion += update.$inc.tokenVersion;
    return { modifiedCount: 1 };
  } }));
  return user;
}
const data = { email: 'test@example.com', otp: '123456', newPassword: 'NewPassword123' };

test('password changed after comparison cannot be overwritten by reset', async t => {
  const user = fixture(t);
  t.mock.method(hash, 'generateHash', async () => { user.password = 'concurrent-hash'; return 'new-hash'; });
  await assert.rejects(authService.resetPassword(data), { statusCode: 401 });
  assert.equal(user.password, 'concurrent-hash');
  assert.equal(user.resetPasswordOTP, 'otp-hash');
  assert.equal(user.tokenVersion, 0);
});

test('concurrent resets consume the OTP and increment tokenVersion only once', async t => {
  const user = fixture(t);
  const results = await Promise.allSettled([authService.resetPassword(data), authService.resetPassword(data)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.statusCode, 401);
  assert.equal(user.password, 'new-hash');
  assert.equal(user.resetPasswordOTP, undefined);
  assert.equal(user.tokenVersion, 1);
});

test('passwordless accounts can still reset their password', async t => {
  const user = fixture(t, null);
  await authService.resetPassword(data);
  assert.equal(user.password, 'new-hash');
  assert.equal(user.tokenVersion, 1);
});

test('setting a password on a passwordless account during reset prevents overwrite', async t => {
  const user = fixture(t, null);
  t.mock.method(hash, 'generateHash', async () => { user.password = 'concurrent-hash'; return 'new-hash'; });
  await assert.rejects(authService.resetPassword(data), { statusCode: 401 });
  assert.equal(user.password, 'concurrent-hash');
});
