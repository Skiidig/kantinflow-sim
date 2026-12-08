import assert from 'node:assert/strict';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import request from 'supertest';
import { createApp } from './app.mjs';
import { hashPassword } from './password.mjs';

const secret = 'x'.repeat(48);

function failingCollection(method, ...methods) {
  const collection = {};
  for (const name of methods) {
    collection[name] = async () => { throw new Error('simulated auth store failure'); };
  }
  collection[method] = async () => { throw new Error('simulated auth store failure'); };
  return collection;
}

test('REV-04: rate-limit store failure fails login closed with a redacted 503', async () => {
  const db = {
    collection: (name) => (name === 'authRateLimits'
      ? failingCollection('findOneAndUpdate')
      : { findOne: async () => { throw new Error('users lookup must not run'); } }),
  };
  const res = await request(createApp({ client: null, db, jwtSecret: secret }))
    .post('/api/v1/auth/login')
    .send({ email: 'a@test.local', password: 'anything' });
  assert.equal(res.status, 503);
  assert.deepEqual(res.body, { error: { code: 'AUTH_STORE_UNAVAILABLE' } });
  assert.equal(res.headers['retry-after'], '5');
  assert.equal(JSON.stringify(res.body).includes('simulated'), false);
});

test('REV-04: revocation lookup failure fails authenticated requests closed', async () => {
  const userId = new ObjectId();
  const db = {
    collection: (name) => {
      if (name === 'users') {
        return { findOne: async () => ({ _id: userId, role: 'admin', isActive: true }) };
      }
      if (name === 'tokenRevocations') return failingCollection('findOne');
      return {};
    },
  };
  const token = jwt.sign({ role: 'admin', jti: '11111111-1111-1111-1111-111111111111' }, secret, {
    algorithm: 'HS256',
    subject: userId.toHexString(),
    expiresIn: '5m',
  });
  const res = await request(createApp({ client: null, db, jwtSecret: secret }))
    .get('/api/v1/items')
    .set('Authorization', `Bearer ${token}`);
  assert.equal(res.status, 503);
  assert.deepEqual(res.body, { error: { code: 'AUTH_STORE_UNAVAILABLE' } });
  assert.equal(res.headers['retry-after'], '5');
});

test('REV-04: revocation write failure fails logout closed', async () => {
  const userId = new ObjectId();
  const db = {
    collection: (name) => {
      if (name === 'users') {
        return { findOne: async () => ({ _id: userId, role: 'admin', isActive: true }) };
      }
      if (name === 'tokenRevocations') return failingCollection('updateOne');
      return {};
    },
  };
  const token = jwt.sign({ role: 'admin', jti: '11111111-1111-1111-1111-111111111111' }, secret, {
    algorithm: 'HS256',
    subject: userId.toHexString(),
    expiresIn: '5m',
  });
  const res = await request(createApp({ client: null, db, jwtSecret: secret }))
    .post('/api/v1/auth/logout')
    .set('Authorization', `Bearer ${token}`);
  assert.equal(res.status, 503);
  assert.deepEqual(res.body, { error: { code: 'AUTH_STORE_UNAVAILABLE' } });
  assert.equal(res.headers['retry-after'], '5');
});

test('REV-04: best-effort counter cleanup failure does not break a valid login', async () => {
  const password = 'GoodPassword123!';
  const userId = new ObjectId();
  const db = {
    collection: (name) => {
      if (name === 'users') {
        return {
          findOne: async () => ({
            _id: userId,
            name: 'Uji',
            email: 'ok@test.local',
            role: 'petugas',
            isActive: true,
            passwordHash: await hashPassword(password),
          }),
        };
      }
      if (name === 'authRateLimits') {
        return {
          findOneAndUpdate: async () => ({ count: 1, expiresAt: new Date(Date.now() + 60_000) }),
          deleteOne: async () => { throw new Error('simulated cleanup failure'); },
        };
      }
      return {};
    },
  };
  const res = await request(createApp({ client: null, db, jwtSecret: secret }))
    .post('/api/v1/auth/login')
    .send({ email: 'ok@test.local', password });
  assert.equal(res.status, 200);
  assert.equal(typeof res.body.data.token, 'string');
});
