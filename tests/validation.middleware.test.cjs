const test = require('node:test');
const assert = require('node:assert/strict');
const z = require('zod');
const { validations } = require('../dist/Middlewares/validation.middlewares');

const payloads = [
  '<script>alert(1)</script>', '<IMG SRC=x onerror=alert(1)>',
  '<svg/onload=alert(1)>', '<math><mtext><img src=x onerror=alert(1)>',
  '%253Cscript%253Ealert(1)', '&lt;script&gt;alert(1)',
  '&#x3c;svg onload=alert(1)>', '&amp;lt;iframe src=x&gt;',
  'java\tscript:alert(1)', 'javascript&colon;alert(1)',
  'data:text/html;base64,PHNjcmlwdD4=', 'vbscript:msgbox(1)',
  '" autofocus onfocus=alert(1)', 'expression(alert(1))',
  '%ZZ%3Cscript%3Ealert(1)', '<!-- unsafe comment -->',
];

for (const section of ['body', 'params']) {
  test(`rejects nested payloads in ${section} without a section schema`, () => {
    for (const payload of payloads) {
      let called = false;
      assert.throws(() => validations({})({ [section]: { nested: [payload] } }, {}, () => { called = true; }),
        error => error.statusCode === 400 && error.message === 'Validation Error'
          && error.cause[0].key === section
          && JSON.stringify(error.cause[0].issues[0].path) === '["nested",0]');
      assert.equal(called, false);
    }
  });
}

test('rejects unsafe keys and unknown properties before schema stripping', () => {
  for (const body of [{ '<svg/onload=alert(1)>': 'ok' }, { extra: '<script>' }]) {
    assert.throws(() => validations({ body: z.object({}) })({ body }, {}, () => {}),
      { statusCode: 400 });
  }
});

test('preserves plain text, credentials, headers, coercion, defaults and query getters', () => {
  const body = { text: `O'Reilly & "friends": 2 < 3, 5 > 4 — مرحبا`, password: `Strong1<&"'`, token: 'abc.def-_.xyz' };
  const headers = { 'sec-ch-ua': '"Chromium";v="130"', cookie: 'refreshToken=user%20abc.def.xyz', accept: '*/*' };
  const req = { body, headers };
  Object.defineProperty(req, 'query', { get: () => ({ page: '2' }), configurable: true });
  let calls = 0;
  validations({ body: z.object({ text: z.string(), password: z.string(), token: z.string() }),
    query: z.object({ page: z.coerce.number(), limit: z.number().default(10) }) })(req, {}, () => calls++);
  assert.equal(calls, 1);
  assert.deepEqual(req.body, body);
  assert.equal(req.headers, headers);
  assert.deepEqual(req.query, { page: 2, limit: 10 });
});

test('checks transformed output and keeps assignments atomic on failure', () => {
  const body = { text: 'safe' };
  const req = { body, query: {} };
  assert.throws(() => validations({ body: z.object({ text: z.string().transform(() => '<script>') }),
    query: z.object({ page: z.number().default(1) }) })(req, {}, () => {}), { statusCode: 400 });
  assert.equal(req.body, body);
  assert.deepEqual(req.query, {});
});

test('retains Zod error format', () => {
  assert.throws(() => validations({ body: z.object({ count: z.number() }) })({ body: { count: 'bad' } }, {}, () => {}),
    error => error.statusCode === 400 && error.cause[0].key === 'body'
      && error.cause[0].issues[0].path[0] === 'count');
});

test('bounds nesting and rejects cycles before schema recursion', () => {
  const body = {};
  body.self = body;
  assert.throws(() => validations({})({ body }, {}, () => {}), { statusCode: 400 });
  let deep = 'ok';
  for (let i = 0; i < 70; i++) deep = { child: deep };
  assert.throws(() => validations({})({ body: deep }, {}, () => {}), { statusCode: 400 });
});

test('rejects operator, dotted and prototype keys before schema stripping', () => {
  for (const key of ['__proto__', 'constructor', 'prototype', '$where', '$ne', 'profile.role']) {
    const body = JSON.parse(`{"nested":{"${key}":"payload"}}`);
    assert.throws(() => validations({ body: z.object({}) })({ body }, {}, () => {}), { statusCode: 400 });
  }
  assert.equal({}.polluted, undefined);
});

test('preserves opaque credentials and browser headers without HTML decoding', () => {
  const body = { password: 'Strong1<script>&amp;', newPassword: 'New1javascript:abc' };
  const headers = { cookie: 'analytics=%3Ctag%3E', referer: 'https://example.com/?q=%3Ctag%3E' };
  const cookies = { analytics: '<tag>' };
  const req = { body, headers, cookies };
  validations({ body: z.strictObject({ password: z.string(), newPassword: z.string() }) })(req, {}, () => {});
  assert.deepEqual(req, { body, headers, cookies });
});

test('rejects invalid, duplicate and nested query parameters before coercion', () => {
  const schema = { query: z.strictObject({ page: z.coerce.number().int().min(1).max(100) }) };
  for (const page of [['2'], ['1', '2'], { $gt: 0 }, 'NaN', '101']) {
    assert.throws(() => validations(schema)({ query: { page } }, {}, () => {}), { statusCode: 400 });
  }
  assert.throws(() => validations({})({ query: { search: '<script>' } }, {}, () => {}), { statusCode: 400 });
});

test('bounds strings and arrays even without a route schema', () => {
  for (const body of [{ text: 'a'.repeat(16385) }, { items: Array(1001).fill(0) }]) {
    assert.throws(() => validations({})({ body }, {}, () => {}), { statusCode: 400 });
  }
});

test('existing schemas reject mass assignment, invalid identifiers and cookies', () => {
  const { signupSchema, refreshTokenSchema } = require('../dist/Modules/auth/auth.validation');
  const { generalFields } = require('../dist/Middlewares/validation.fields');
  const valid = { firstName: 'Ahmed', lastName: 'Test', email: 'test@example.com', password: 'Strong123', confirmPassword: 'Strong123' };
  validations(signupSchema)({ body: valid }, {}, () => {});
  for (const field of ['role', 'isAdmin', 'permissions', 'isVerified', 'balance', 'ownerId', 'tenantId']) {
    assert.throws(() => validations(signupSchema)({ body: { ...valid, [field]: 'admin' } }, {}, () => {}), { statusCode: 400 });
  }
  for (const id of ['../secret', 'abc', '123', 'f'.repeat(25)]) {
    assert.throws(() => validations({ params: z.strictObject({ id: generalFields.id }) })({ params: { id } }, {}, () => {}), { statusCode: 400 });
  }
  for (const refreshToken of [false, {}, ['user a.b.c'], 'garbage']) {
    assert.throws(() => validations(refreshTokenSchema)({ cookies: { refreshToken } }, {}, () => {}), { statusCode: 400 });
  }
});
