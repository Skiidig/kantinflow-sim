import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MongoClient, ObjectId, MongoServerError } from 'mongodb';
import {
  findDuplicateBatchCodes,
  prepareBatchCodeUniqueness,
  verifyBatchCodeUniqueness,
} from './db-indexes.mjs';
import { addDaysToDateString, toLocalDateString } from './lib/format.mjs';
import { createTestContext, TEST_MONGODB_URI } from './lib/http-context.mjs';
import { ROLES } from './middleware/auth.mjs';

const backendDir = fileURLToPath(new URL('.', import.meta.url));
const handlerUrl = pathToFileURL(fileURLToPath(new URL('./api/index.mjs', import.meta.url))).href;

function runNode(args, env) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      args,
      { cwd: backendDir, env: { ...process.env, ...env }, timeout: 20_000 },
      (err, stdout, stderr) => resolve({
        code: err?.code ?? 0,
        stdout: String(stdout),
        stderr: String(stderr),
      }),
    );
  });
}

async function seedAdmin(db) {
  const _id = new ObjectId();
  await db.collection('users').insertOne({
    _id,
    name: 'Admin Batch',
    email: 'batch-admin@test.local',
    role: ROLES.ADMIN,
    isActive: true,
  });
  return _id;
}

async function createItem(api, token, code, name) {
  const res = await api
    .post('/api/v1/items')
    .set('Authorization', `Bearer ${token}`)
    .send({
      code,
      name,
      baseUnit: 'kotak',
      minimumStock: '0',
      quantityScale: 0,
    });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.id;
}

async function postReceipt(api, token, itemId, key, dates) {
  return api
    .post('/api/v1/stock/receipts')
    .set('Authorization', `Bearer ${token}`)
    .set('Idempotency-Key', key)
    .send({
      itemId,
      quantity: '1',
      unitCost: '4000',
      receivedOn: dates.receivedOn,
      expiresOn: dates.expiresOn,
    });
}

test('INT-02: concurrent cross-item receipts with the same sanitised name get unique codes', { skip: !TEST_MONGODB_URI }, async (t) => {
  const { db, api, signToken } = await createTestContext(t);
  const adminId = await seedAdmin(db);
  const token = signToken(adminId, ROLES.ADMIN);
  const today = toLocalDateString();
  const dates = {
    receivedOn: addDaysToDateString(today, -1),
    expiresOn: addDaysToDateString(today, 5),
  };

  // Both names sanitise to the same 20-character base SUSU_KOTAK_FULL_CREA.
  const itemA = await createItem(api, token, 'BATCH-NAME-1', 'Susu Kotak Full Cream 250ml');
  const itemB = await createItem(api, token, 'BATCH-NAME-2', 'Susu Kotak Full Cream 1L');

  const results = await Promise.all([
    postReceipt(api, token, itemA, 'batch-race-1', dates),
    postReceipt(api, token, itemB, 'batch-race-2', dates),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 201], JSON.stringify(results.map((r) => r.body)));
  const codes = results.map((r) => r.body.data.batchCode);
  assert.notEqual(codes[0], codes[1], 'kode batch lintas barang harus unik');

  const stored = await db.collection('batches').find({ batchCode: { $in: codes } }).toArray();
  assert.equal(stored.length, 2);
  assert.deepEqual(await findDuplicateBatchCodes(db), []);

  const indexes = await db.collection('batches').indexes();
  assert.equal(indexes.some((i) => i.name === 'batchCode_1' && i.unique === true), true);
  assert.equal(await verifyBatchCodeUniqueness(db), true);
});

test('INT-02: legacy duplicate codes fail preflight without renaming existing batches', { skip: !TEST_MONGODB_URI }, async (t) => {
  const client = new MongoClient(TEST_MONGODB_URI, { serverSelectionTimeoutMS: 6000 });
  await client.connect();
  const dbName = `kantinflow_test_batch_dup_${randomBytes(6).toString('hex')}`;
  const db = client.db(dbName);
  t.after(async () => {
    await db.dropDatabase();
    await client.close();
  });

  const batches = db.collection('batches');
  await batches.insertMany([
    { batchCode: 'LEGACY-DUP', note: 'first' },
    { batchCode: 'LEGACY-DUP', note: 'second' },
  ]);

  const duplicates = await findDuplicateBatchCodes(db);
  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0]._id, 'LEGACY-DUP');
  assert.equal(duplicates[0].count, 2);

  await assert.rejects(
    prepareBatchCodeUniqueness(db),
    (err) => err.code === 'BATCH_CODE_DUPLICATES' && err.status === 503,
  );

  const unchanged = await batches.find({}).sort({ _id: 1 }).toArray();
  assert.deepEqual(unchanged.map((b) => b.batchCode), ['LEGACY-DUP', 'LEGACY-DUP']);
  assert.deepEqual(unchanged.map((b) => b.note), ['first', 'second']);
  const indexesAfterFailure = await batches.indexes();
  assert.equal(indexesAfterFailure.some((i) => i.name === 'batchCode_1'), false);

  // The owner resolves the legacy data manually; after that the index can build.
  await batches.deleteOne({ _id: unchanged[0]._id });
  assert.equal(await prepareBatchCodeUniqueness(db), true);
  assert.equal(await verifyBatchCodeUniqueness(db), true);

  await assert.rejects(
    batches.insertOne({ batchCode: 'LEGACY-DUP', note: 'third' }),
    (err) => err instanceof MongoServerError && err.code === 11000,
  );
  assert.equal(await batches.countDocuments({ batchCode: 'LEGACY-DUP' }), 1);
});

test('INT-02: an incompatible existing batchCode index fails closed', { skip: !TEST_MONGODB_URI }, async (t) => {
  const client = new MongoClient(TEST_MONGODB_URI, { serverSelectionTimeoutMS: 6000 });
  await client.connect();
  const dbName = `kantinflow_test_batch_index_${randomBytes(6).toString('hex')}`;
  const db = client.db(dbName);
  t.after(async () => {
    await db.dropDatabase();
    await client.close();
  });

  const batches = db.collection('batches');
  await batches.insertOne({ batchCode: 'LEGACY-OK', note: 'keep' });
  await batches.createIndex({ batchCode: 1 }); // default name batchCode_1, not unique

  await assert.rejects(
    prepareBatchCodeUniqueness(db),
    (err) => err.code === 'BATCH_CODE_INDEX_INVALID' && err.status === 503,
  );
  assert.equal((await batches.findOne({ batchCode: 'LEGACY-OK' })).note, 'keep');
  const index = (await batches.indexes()).find((i) => i.name === 'batchCode_1');
  assert.equal(index.unique, undefined);
});

test('INT-02: a same-name unique index on the wrong key fails exact-spec verification', { skip: !TEST_MONGODB_URI }, async (t) => {
  const client = new MongoClient(TEST_MONGODB_URI, { serverSelectionTimeoutMS: 6000 });
  await client.connect();
  const dbName = `kantinflow_test_batch_index_key_${randomBytes(6).toString('hex')}`;
  const db = client.db(dbName);
  t.after(async () => {
    await db.dropDatabase();
    await client.close();
  });

  const batches = db.collection('batches');
  await batches.insertOne({ itemId: '507f1f77bcf86cd799439011', batchCode: 'KEY-1' });
  // Same name and unique flag, but it does not constrain batchCode at all.
  await batches.createIndex({ itemId: 1 }, { unique: true, name: 'batchCode_1' });

  await assert.rejects(
    prepareBatchCodeUniqueness(db),
    (err) => err.code === 'BATCH_CODE_INDEX_INVALID' && err.status === 503,
  );
  await assert.rejects(
    verifyBatchCodeUniqueness(db),
    (err) => err.code === 'BATCH_CODE_INDEX_INVALID' && err.status === 503,
  );
  assert.equal(await batches.countDocuments({ batchCode: 'KEY-1' }), 1);
});

test('INT-02: serverless entrypoint surfaces duplicate preflight as 503 without rewriting data', { skip: !TEST_MONGODB_URI }, async (t) => {
  const client = new MongoClient(TEST_MONGODB_URI, { serverSelectionTimeoutMS: 6000 });
  await client.connect();
  const dbName = `kantinflow_test_batch_serverless_${randomBytes(6).toString('hex')}`;
  const db = client.db(dbName);
  t.after(async () => {
    await db.dropDatabase();
    await client.close();
  });

  const batches = db.collection('batches');
  await batches.insertMany([
    { batchCode: 'LEGACY-SERVERLESS', note: 'first' },
    { batchCode: 'LEGACY-SERVERLESS', note: 'second' },
  ]);

  const script = [
    `const { default: handler } = await import('${handlerUrl}');`,
    'let status = null; let body = null;',
    'const res = { status(code) { status = code; return this; }, json(payload) { body = payload; } };',
    "await handler({}, res);",
    'console.log(JSON.stringify({ status, body }));',
  ].join('\n');
  const result = await runNode(['--input-type=module', '-e', script], {
    MONGODB_URI: TEST_MONGODB_URI,
    MONGODB_DB: dbName,
    JWT_SECRET: 'x'.repeat(48),
  });
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout.trim()), {
    status: 503,
    body: { error: { code: 'BATCH_CODE_DUPLICATES' } },
  });

  const unchanged = await batches.find({}).sort({ _id: 1 }).toArray();
  assert.deepEqual(unchanged.map((b) => b.batchCode), ['LEGACY-SERVERLESS', 'LEGACY-SERVERLESS']);
  assert.deepEqual(unchanged.map((b) => b.note), ['first', 'second']);
  assert.equal((await batches.indexes()).some((i) => i.name === 'batchCode_1'), false);
});
