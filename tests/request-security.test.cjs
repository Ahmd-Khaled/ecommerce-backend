const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const z = require('zod');
const { requestSecurity } = require('../dist/Middlewares/request-security.middlewares');
const { validations } = require('../dist/Middlewares/validation.middlewares');

const request = (headers = {}, extra = {}) => ({ headers, rawHeaders: Object.entries(headers).flat(), method: 'GET', ...extra });
test('validates transport headers without exposing their values', () => {
  for (const headers of [
    { authorization: 'Bearer invalid' }, { authorization: 'user a.b.c extra' },
    { host: 'good.example@evil.example' }, { host: 'example.com/evil' },
    { origin: 'javascript:alert(1)' }, { referer: 'https://user:password@example.com' },
    { 'content-type': 'not a media type' },
  ]) {
    assert.throws(() => requestSecurity(request(headers), {}, () => {}), { statusCode: 400, message: 'Invalid request headers' });
  }
  let called = false;
  requestSecurity(request({ authorization: 'user a.b.c', host: 'localhost:80', origin: 'https://example.com',
    'content-type': 'multipart/form-data; boundary=abc', 'sec-ch-ua': '"Chromium";v="130"' }), {}, () => { called = true; });
  assert.equal(called, true);
  assert.throws(() => requestSecurity(request({}, { rawHeaders: ['Authorization', 'user a.b.c', 'authorization', 'user d.e.f'] }), {}, () => {}), { statusCode: 400 });
  assert.throws(() => requestSecurity(request({ cookie: 'refreshToken=user a.b.c; refreshToken=user d.e.f' }), {}, () => {}), { statusCode: 400 });
  assert.throws(() => requestSecurity(request({}, { originalUrl: '/?' + Array(1001).fill('page=1').join('&') }), {}, () => {}), { statusCode: 400 });
});

test('enforces configured hosts and refresh-cookie origins', () => {
  const previousHosts = process.env.ALLOWED_HOSTS;
  const previousOrigins = process.env.CORS_ORIGINS;
  process.env.ALLOWED_HOSTS = 'api.example.com';
  process.env.CORS_ORIGINS = 'https://shop.example.com';
  try {
    assert.throws(() => requestSecurity(request({ host: 'evil.example' }), {}, () => {}), { statusCode: 400 });
    const extra = { method: 'POST', cookies: { refreshToken: 'user a.b.c' } };
    assert.throws(() => requestSecurity(request({ origin: 'https://evil.example' }, extra), {}, () => {}), { statusCode: 403 });
    assert.throws(() => requestSecurity(request({ 'sec-fetch-site': 'cross-site' }, extra), {}, () => {}), { statusCode: 403 });
    let called = false;
    requestSecurity(request({ origin: 'https://shop.example.com', 'sec-fetch-site': 'cross-site' }, extra), {}, () => { called = true; });
    assert.equal(called, true);
  } finally {
    if (previousHosts === undefined) delete process.env.ALLOWED_HOSTS; else process.env.ALLOWED_HOSTS = previousHosts;
    if (previousOrigins === undefined) delete process.env.CORS_ORIGINS; else process.env.CORS_ORIGINS = previousOrigins;
  }
});

test('Express 5 rejects duplicate query parameters and oversized JSON over HTTP', async () => {
  const app = express();
  app.use(requestSecurity);
  app.use(express.json({ limit: '1kb' }));
  app.post('/', validations({ body: z.strictObject({ text: z.string() }), query: z.strictObject({ page: z.coerce.number().int().min(1).default(1) }) }),
    (req, res) => res.json({ body: req.body, query: req.query }));
  app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  try {
    const send = (suffix, text) => fetch(url + suffix, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
    const valid = await send('?page=2', 'plain & unchanged');
    assert.equal(valid.status, 200);
    assert.deepEqual(await valid.json(), { body: { text: 'plain & unchanged' }, query: { page: 2 } });
    assert.equal((await send('?page=1&page=2', 'valid')).status, 400);
    assert.equal((await send('', 'a'.repeat(2000))).status, 413);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
