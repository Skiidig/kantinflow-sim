import assert from 'node:assert/strict';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { hashPassword } from './password.mjs';
import { ROLES } from './middleware/auth.mjs';
import { createTestContext, TEST_MONGODB_URI } from './lib/http-context.mjs';

const password = 'HardeningPassword123!';

async function seedUser(db, { email, role = ROLES.ADMIN, isActive = true } = {}) {
  const _id = new ObjectId();
  await db.collection('users').insertOne({
    _id,
    name: 'Akun Uji',
    email,
    role,
    isActive,
    passwordHash: await hashPassword(password),
  });
  return _id;
}

test('F-02: repeated login failures are throttled with 429 + Retry-After and recover after expiry', { skip: !TEST_MONGODB_URI }, async (t) => {
  const { db, api } = await createTestContext(t, {
    loginRateLimit: { windowMs: 60_000, ipLimit: 3, accountLimit: 100 },
  });
  const email = 'throttle@test.local';
  await seedUser(db, { email });

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const res = await api.post('/api/v1/auth/login').send({ email, password: 'salah' });
    assert.equal(res.status, 401);
    assert.deepEqual(res.body, { error: { code: 'INVALID_CREDENTIALS' } });
  }

  const throttled = await api
    .post('/api/v1/auth/login')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password });
  assert.equal(throttled.status, 429);
  assert.deepEqual(throttled.body, { error: { code: 'RATE_LIMITED' } });
  assert.equal(throttled.headers['retry-after'] !== undefined, true);
  assert.ok(Number(throttled.headers['retry-after']) > 0);
  // REV-02: browser klien cross-origin harus bisa membaca Retry-After.
  assert.equal(throttled.headers['access-control-allow-origin'], 'http://localhost:5173');
  assert.match(throttled.headers['access-control-expose-headers'] ?? '', /Retry-After/iu);
  assert.equal('fields' in throttled.body.error, false);

  // Counters are hashed: neither the raw e-mail nor the raw IP is persisted.
  const counters = await db.collection('authRateLimits').find({}).toArray();
  assert.equal(counters.length >= 2, true);
  assert.equal(JSON.stringify(counters).includes(email), false);
  assert.equal(JSON.stringify(counters).includes('127.0.0.1'), false);

  // TTL monitor belum tentu menghapus tepat waktu; checker harus tetap reset.
  await db.collection('authRateLimits').updateMany(
    {},
    { $set: { expiresAt: new Date(Date.now() - 1000) } },
  );
  const recovered = await api.post('/api/v1/auth/login').send({ email, password });
  assert.equal(recovered.status, 200);
  assert.equal(typeof recovered.body.data.token, 'string');
  assert.ok(jwt.decode(recovered.body.data.token).jti);
  // Login sukses hanya menghapus bucket akun, bukan bucket IP bersama.
  assert.ok(await db.collection('authRateLimits').findOne({ scope: 'ip' }));
  assert.equal(await db.collection('authRateLimits').findOne({ scope: 'account' }), null);
});

test('F-02: overlapping login attempts share one atomic counter across requests', { skip: !TEST_MONGODB_URI }, async (t) => {
  const { db, api } = await createTestContext(t, {
    loginRateLimit: { windowMs: 60_000, ipLimit: 3, accountLimit: 100 },
  });
  const email = 'race-login@test.local';
  await seedUser(db, { email });
  const results = await Promise.all(
    Array.from({ length: 5 }, () => api.post('/api/v1/auth/login').send({ email, password: 'salah' })),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [401, 401, 401, 429, 429]);
  const ipCounter = await db.collection('authRateLimits').findOne({ scope: 'ip' });
  assert.equal(ipCounter.count, 5);
});

test('F-02: forwarded headers are ignored unless trust proxy is explicitly configured', { skip: !TEST_MONGODB_URI }, async (t) => {
  const untrusted = await createTestContext(t, {
    loginRateLimit: { windowMs: 60_000, ipLimit: 2, accountLimit: 100 },
  });
  const emailA = 'spoof-a@test.local';
  await seedUser(untrusted.db, { email: emailA });
  assert.equal((await untrusted.api
    .post('/api/v1/auth/login')
    .set('X-Forwarded-For', '203.0.113.1')
    .send({ email: emailA, password: 'salah' })).status, 401);
  assert.equal((await untrusted.api
    .post('/api/v1/auth/login')
    .set('X-Forwarded-For', '203.0.113.2')
    .send({ email: emailA, password: 'salah' })).status, 401);
  assert.equal((await untrusted.api
    .post('/api/v1/auth/login')
    .set('X-Forwarded-For', '203.0.113.3')
    .send({ email: emailA, password: 'salah' })).status, 429);
});

test('F-02: with trust proxy enabled, separate accounts keep independent counters', { skip: !TEST_MONGODB_URI }, async (t) => {
  const { db, api } = await createTestContext(t, {
    trustProxy: 1,
    loginRateLimit: { windowMs: 60_000, ipLimit: 100, accountLimit: 1 },
  });
  const emailA = 'proxy-a@test.local';
  const emailB = 'proxy-b@test.local';
  await seedUser(db, { email: emailA });
  await seedUser(db, { email: emailB });

  const attempt = (email, forwardedFor) => api
    .post('/api/v1/auth/login')
    .set('X-Forwarded-For', forwardedFor)
    .send({ email, password: 'salah' });

  assert.equal((await attempt(emailA, '198.51.100.1')).status, 401);
  assert.equal((await attempt(emailB, '198.51.100.2')).status, 401);
  assert.equal((await attempt(emailA, '198.51.100.3')).status, 429);
});

test('REV-03: serverless fallback throttles by account only when IP is untrusted', { skip: !TEST_MONGODB_URI }, async (t) => {
  const { db, api } = await createTestContext(t, {
    loginRateLimit: {
      windowMs: 60_000,
      ipLimit: 1,
      accountLimit: 1,
      rateLimitByIp: false,
    },
  });
  const emailA = 'no-ip-a@test.local';
  const emailB = 'no-ip-b@test.local';
  await seedUser(db, { email: emailA });
  await seedUser(db, { email: emailB });

  const attempt = (email) => api.post('/api/v1/auth/login').send({ email, password: 'salah' });
  assert.equal((await attempt(emailA)).status, 401);
  assert.equal((await attempt(emailB)).status, 401);
  const throttled = await attempt(emailA);
  assert.equal(throttled.status, 429);
  assert.ok(throttled.headers['retry-after']);
  assert.equal(await db.collection('authRateLimits').countDocuments({ scope: 'ip' }), 0);
  assert.equal(await db.collection('authRateLimits').countDocuments({ scope: 'account' }), 2);
});

test('F-03: logout contract rejects missing/invalid bearer and revokes only the presented session', { skip: !TEST_MONGODB_URI }, async (t) => {
  const { db, api, signToken } = await createTestContext(t);
  const adminId = await seedUser(db, { email: 'revoke-admin@test.local' });
  const petugasId = await seedUser(db, { email: 'revoke-petugas@test.local', role: ROLES.PETUGAS });
  const inactiveId = await seedUser(db, { email: 'revoke-inactive@test.local', isActive: false });

  const missingBearer = await api.post('/api/v1/auth/logout').send({});
  assert.equal(missingBearer.status, 401);
  assert.deepEqual(missingBearer.body, { error: { code: 'UNAUTHENTICATED' } });
  const invalidBearer = await api
    .post('/api/v1/auth/logout')
    .set('Authorization', 'Bearer token-tidak-valid')
    .send({});
  assert.equal(invalidBearer.status, 401);
  assert.deepEqual(invalidBearer.body, { error: { code: 'UNAUTHENTICATED' } });

  const firstLogin = await api.post('/api/v1/auth/login').send({ email: 'revoke-admin@test.local', password });
  const secondLogin = await api.post('/api/v1/auth/login').send({ email: 'revoke-admin@test.local', password });
  assert.equal(firstLogin.status, 200);
  assert.equal(secondLogin.status, 200);
  const tokenA = firstLogin.body.data.token;
  const tokenB = secondLogin.body.data.token;
  assert.notEqual(jwt.decode(tokenA).jti, jwt.decode(tokenB).jti);

  const authA = (path) => api.get(path).set('Authorization', `Bearer ${tokenA}`);
  assert.equal((await authA('/api/v1/items')).status, 200);

  const logout = await api.post('/api/v1/auth/logout').set('Authorization', `Bearer ${tokenA}`);
  assert.equal(logout.status, 204);
  const logoutAgain = await api.post('/api/v1/auth/logout').set('Authorization', `Bearer ${tokenA}`);
  assert.equal(logoutAgain.status, 204);
  assert.equal(await db.collection('tokenRevocations').countDocuments({ jti: jwt.decode(tokenA).jti }), 1);

  const revoked = await authA('/api/v1/items');
  assert.equal(revoked.status, 401);
  assert.deepEqual(revoked.body, { error: { code: 'UNAUTHENTICATED' } });
  const unrelated = await api.get('/api/v1/items').set('Authorization', `Bearer ${tokenB}`);
  assert.equal(unrelated.status, 200);

  // Dua logout bersamaan untuk token ketiga tetap idempotent (tanpa 500 karena 11000).
  const thirdLogin = await api.post('/api/v1/auth/login').send({ email: 'revoke-admin@test.local', password });
  const thirdToken = thirdLogin.body.data.token;
  const concurrentLogout = await Promise.all([
    api.post('/api/v1/auth/logout').set('Authorization', `Bearer ${thirdToken}`),
    api.post('/api/v1/auth/logout').set('Authorization', `Bearer ${thirdToken}`),
  ]);
  assert.deepEqual(concurrentLogout.map((r) => r.status).sort(), [204, 204]);

  // Token lama tanpa jti masih diterima (kompatibilitas), tidak dapat dicabut per sesi.
  const legacy = signToken(adminId, ROLES.ADMIN);
  assert.equal((await api.get('/api/v1/items').set('Authorization', `Bearer ${legacy}`)).status, 200);
  assert.equal((await api.post('/api/v1/auth/logout').set('Authorization', `Bearer ${legacy}`)).status, 204);
  assert.equal((await api.get('/api/v1/items').set('Authorization', `Bearer ${legacy}`)).status, 200);

  // DJ role from JWT tetap ditolak; token kedaluwarsa/akun nonaktif ditolak.
  const forged = signToken(petugasId, ROLES.ADMIN);
  assert.equal((await api.get('/api/v1/users').set('Authorization', `Bearer ${forged}`)).status, 403);
  const expired = signToken(adminId, ROLES.ADMIN, '-1s');
  assert.equal((await api.get('/api/v1/items').set('Authorization', `Bearer ${expired}`)).status, 401);
  const inactive = signToken(inactiveId, ROLES.ADMIN);
  assert.equal((await api.get('/api/v1/items').set('Authorization', `Bearer ${inactive}`)).status, 401);
  assert.equal((await api.get('/api/v1/items')).status, 401);
});
