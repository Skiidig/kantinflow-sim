import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MongoClient } from 'mongodb';
import {
  assertTransactionSupport,
  getTransactionReadiness,
  verifyAuthProvisioning,
} from './db-indexes.mjs';
import { createTestContext, TEST_MONGODB_URI } from './lib/http-context.mjs';
import { parseTrustProxy, resolveRateLimitConfig } from './lib/trust-proxy.mjs';

const backendDir = fileURLToPath(new URL('.', import.meta.url));
const handlerUrl = pathToFileURL(fileURLToPath(new URL('./api/index.mjs', import.meta.url))).href;
const testUri = process.env.TEST_MONGODB_URI;
const standaloneUri = process.env.TEST_STANDALONE_MONGODB_URI;

function fakeClient(result, shouldThrow = false) {
  return {
    db: () => ({
      command: async () => {
        if (shouldThrow) throw new Error('connection refused');
        return result;
      },
    }),
  };
}

function runNode(args, env) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      args,
      { cwd: backendDir, env: { ...process.env, ...env }, timeout: 20_000 },
      (err, stdout, stderr) => resolve({
        code: err?.code ?? 0,
        killed: err?.killed === true,
        stdout: String(stdout),
        stderr: String(stderr),
      }),
    );
  });
}

test('R-01: transaction readiness distinguishes replica set, standalone, and connection failure', async () => {
  assert.deepEqual(
    await getTransactionReadiness(fakeClient({ setName: 'rsKfFixA', isWritablePrimary: true })),
    { supported: true, setName: 'rsKfFixA', isWritablePrimary: true },
  );
  await assert.rejects(
    assertTransactionSupport(fakeClient({ isWritablePrimary: true })),
    (err) => err.code === 'TRANSACTIONS_UNAVAILABLE',
  );
  await assert.rejects(
    assertTransactionSupport(fakeClient({ setName: 'rsKfFixA', isWritablePrimary: false })),
    (err) => err.code === 'TRANSACTIONS_UNAVAILABLE',
  );
  await assert.rejects(
    assertTransactionSupport(fakeClient({}, true)),
    (err) => err.code === 'MONGODB_UNAVAILABLE',
  );
});

test('F-02: trust proxy rejects blanket true and accepts explicit configuration', async () => {
  assert.equal(parseTrustProxy(undefined), false);
  assert.equal(parseTrustProxy('false'), false);
  assert.equal(parseTrustProxy('nonsense'), false);
  assert.throws(() => parseTrustProxy('true'), /TRUST_PROXY=true/u);
  assert.equal(parseTrustProxy('loopback'), 'loopback');
  assert.equal(parseTrustProxy('2'), 2);
  assert.deepEqual(resolveRateLimitConfig(false), { rateLimitByIp: false });
  assert.deepEqual(resolveRateLimitConfig('loopback'), { rateLimitByIp: true });
  assert.deepEqual(resolveRateLimitConfig(2), { rateLimitByIp: true });
});

test('REV-07: auth index provisioning detects missing or misconfigured indexes', async () => {
  const correctIndexes = {
    authRateLimits: [
      { name: 'scope_1_key_1', key: { scope: 1, key: 1 }, unique: true },
      { name: 'expiresAt_1', key: { expiresAt: 1 }, expireAfterSeconds: 0 },
    ],
    tokenRevocations: [
      { name: 'jti_1', key: { jti: 1 }, unique: true },
      { name: 'expiresAt_1', key: { expiresAt: 1 }, expireAfterSeconds: 0 },
    ],
  };
  const fakeDb = {
    collection: (name) => ({ indexes: async () => correctIndexes[name] }),
  };
  assert.equal(await verifyAuthProvisioning(fakeDb), true);

  const brokenDb = {
    collection: (name) => ({
      indexes: async () => (name === 'authRateLimits' ? [] : correctIndexes[name]),
    }),
  };
  await assert.rejects(
    verifyAuthProvisioning(brokenDb),
    (err) => err.code === 'AUTH_STORE_NOT_READY',
  );
  const wrongTtlDb = {
    collection: (name) => ({
      indexes: async () => correctIndexes[name].map((index) => (
        index.name === 'expiresAt_1' ? { ...index, expireAfterSeconds: 60 } : index
      )),
    }),
  };
  await assert.rejects(
    verifyAuthProvisioning(wrongTtlDb),
    (err) => err.code === 'AUTH_STORE_NOT_READY',
  );

  const wrongKeyDb = {
    collection: (name) => ({
      indexes: async () => correctIndexes[name].map((index) => (
        index.name === 'scope_1_key_1' ? { ...index, key: { scope: 1 } } : index
      )),
    }),
  };
  await assert.rejects(
    verifyAuthProvisioning(wrongKeyDb),
    (err) => err.code === 'AUTH_STORE_NOT_READY',
  );
});

test('REV-07: isolated database provisions unique and TTL indexes for auth collections', { skip: !TEST_MONGODB_URI }, async (t) => {
  const { db } = await createTestContext(t);
  assert.equal(await verifyAuthProvisioning(db), true);
  const rateIndexes = await db.collection('authRateLimits').indexes();
  const revokeIndexes = await db.collection('tokenRevocations').indexes();
  assert.equal(rateIndexes.some((i) => i.name === 'scope_1_key_1' && i.unique === true), true);
  assert.deepEqual(rateIndexes.find((i) => i.name === 'scope_1_key_1').key, { scope: 1, key: 1 });
  assert.equal(rateIndexes.some((i) => i.name === 'expiresAt_1' && i.expireAfterSeconds === 0), true);
  assert.equal(revokeIndexes.some((i) => i.name === 'jti_1' && i.unique === true), true);
  assert.deepEqual(revokeIndexes.find((i) => i.name === 'jti_1').key, { jti: 1 });
  assert.equal(revokeIndexes.some((i) => i.name === 'expiresAt_1' && i.expireAfterSeconds === 0), true);
});

test('R-01: isolated replica set reports readiness and standalone fixture does not', { skip: !testUri || !standaloneUri }, async () => {
  const replica = new MongoClient(testUri, { serverSelectionTimeoutMS: 5000 });
  const standalone = new MongoClient(standaloneUri, { serverSelectionTimeoutMS: 5000 });
  try {
    await replica.connect();
    await standalone.connect();
    assert.equal((await assertTransactionSupport(replica)).supported, true);
    await assert.rejects(
      assertTransactionSupport(standalone),
      (err) => err.code === 'TRANSACTIONS_UNAVAILABLE',
    );
  } finally {
    await replica.close();
    await standalone.close();
  }
});

test('R-01: local server and serverless entrypoint fail closed on a standalone fixture', { skip: !standaloneUri }, async () => {
  const safeSecret = 'x'.repeat(48);
  const server = await runNode(['server.mjs'], {
    MONGODB_URI: standaloneUri,
    MONGODB_DB: 'kantinflow_fix_a_readiness',
    JWT_SECRET: safeSecret,
    PORT: '3101',
  });
  assert.notEqual(server.code, 0);
  assert.equal(server.killed, false);
  assert.match(server.stderr, /TRANSACTIONS_UNAVAILABLE/u);

  const script = [
    `const { default: handler } = await import('${handlerUrl}');`,
    'let status = null; let body = null;',
    'const res = { status(code) { status = code; return this; }, json(payload) { body = payload; return this; } };',
    "await handler({}, res);",
    'console.log(JSON.stringify({ status, body }));',
  ].join('\n');
  const serverless = await runNode(['--input-type=module', '-e', script], {
    MONGODB_URI: standaloneUri,
    MONGODB_DB: 'kantinflow_fix_a_readiness',
    JWT_SECRET: safeSecret,
  });
  assert.equal(serverless.code, 0, serverless.stderr);
  assert.deepEqual(JSON.parse(serverless.stdout.trim()), {
    status: 503,
    body: { error: { code: 'TRANSACTIONS_UNAVAILABLE' } },
  });
});
