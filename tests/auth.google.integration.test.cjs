const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { OAuth2Client } = require('google-auth-library');
const { UserModel } = require('../dist/DB/models/user/user.model');
const { authService } = require('../dist/Modules/auth/auth.service');
const token = require('../dist/Utils/security/token');

test('MongoDB Google registration races preserve identity and email uniqueness', { skip: !process.env.MONGO_TEST_URI }, async t => {
  t.after(async () => {
    try {
      if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
    } finally { await mongoose.disconnect(); }
  });
  await mongoose.connect(process.env.MONGO_TEST_URI, {
    dbName: `ga_${new mongoose.Types.ObjectId()}`, serverSelectionTimeoutMS: 30000,
  });
  await UserModel.createIndexes();
  t.mock.property(process, 'env', { ...process.env, GOOGLE_CLIENT_ID: 'test-client' });
  t.mock.method(OAuth2Client.prototype, 'verifyIdToken', async ({ idToken }) => ({ getPayload: () => ({
    sub: idToken, email: 'same@example.com', email_verified: true, exp: Math.floor(Date.now() / 1000) + 3600,
  }) }));
  t.mock.method(token, 'createLoginCredentials', async () => ({ accessToken: 'access', refreshToken: 'refresh', signatureLevel: 'user' }));
  const results = await Promise.all(Array.from({ length: 8 }, () => authService.googleLogin({ idToken: 'same-sub' })));
  assert.equal(new Set(results.map(result => result.user.id)).size, 1);
  assert.equal(await UserModel.countDocuments(), 1);
  await assert.rejects(authService.googleLogin({ idToken: 'different-sub' }), { statusCode: 409 });
  await UserModel.deleteMany({});
  const different = await Promise.allSettled(['sub-a', 'sub-b'].map(idToken => authService.googleLogin({ idToken })));
  assert.equal(different.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(different.find(result => result.status === 'rejected').reason.statusCode, 409);
  assert.equal(await UserModel.countDocuments(), 1);
});

test('MongoDB linking enforces unique identity, retries and state guards', { skip: !process.env.MONGO_TEST_URI }, async t => {
  const { userRepository: repo } = require('../dist/DB/repository/user.repository');
  const { ensureGoogleIdentityIndex } = require('../dist/DB/google-identity-index');
  t.after(async () => {
    try {
      if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
    } finally { await mongoose.disconnect(); }
  });
  await mongoose.connect(process.env.MONGO_TEST_URI, {
    dbName: `gl_${new mongoose.Types.ObjectId()}`, serverSelectionTimeoutMS: 30000,
  });
  await ensureGoogleIdentityIndex();
  const indexes = await UserModel.collection.listIndexes().toArray();
  assert.ok(indexes.some(i => i.key.googleSub === 1 && i.unique && i.partialFilterExpression.googleSub.$type === 'string'));
  const ids = [];
  for (let i = 0; i < 4; i++) {
    const result = await UserModel.collection.insertOne({ email: `local${i}@example.com`, password: 'hash',
      role: 'user', tokenVersion: 0, confirmedAt: new Date(), ...(i < 2 ? { googleSub: null } : {}) });
    ids.push(result.insertedId);
  }
  const users = await Promise.all(ids.map(id => repo.findUserByIdWithPassword(id)));
  const results = await Promise.allSettled(users.slice(0, 2).map(u => repo.linkGoogle(u, 'shared-sub')));
  assert.equal(results.filter(r => r.status === 'fulfilled' && r.value).length, 1);
  assert.equal(results.find(r => r.status === 'rejected').reason.code, 11000);
  const retries = await Promise.all(Array.from({ length: 8 }, () => repo.linkGoogle(users[2], 'retry-sub')));
  assert.ok(retries.every(Boolean));
  for (const change of [{ password: 'new-hash' }, { tokenVersion: 1 }, { deletedAt: new Date() },
    { freezedAt: new Date() }, { confirmedAt: null }, { role: 'admin' }, { email: 'changed@example.com' }]) {
    const before = await repo.findUserByIdWithPassword(ids[3]);
    await UserModel.collection.updateOne({ _id: ids[3] }, { $set: change });
    assert.equal(await repo.linkGoogle(before, 'state-sub'), null);
    await UserModel.collection.replaceOne({ _id: ids[3] }, { _id: ids[3], email: 'local3@example.com',
      password: 'hash', role: 'user', tokenVersion: 0, confirmedAt: new Date() });
  }
});
