import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Decimal128, ObjectId } from 'mongodb';
import {
  addDaysToDateString,
  toLocalDateString,
  toOperationalDateString,
} from './lib/format.mjs';
import { ROLES } from './middleware/auth.mjs';
import { createTestContext, TEST_MONGODB_URI } from './lib/http-context.mjs';
import { recordUsage } from './services/usage.service.mjs';

async function seedActor(db, role, email) {
  const _id = new ObjectId();
  await db.collection('users').insertOne({
    _id,
    name: role === ROLES.ADMIN ? 'Admin Uji' : 'Petugas Uji',
    email,
    role,
    isActive: true,
  });
  return _id;
}

async function seedItem(db, { code, scale = 0, minimumStock = '1' } = {}) {
  const _id = new ObjectId();
  await db.collection('items').insertOne({
    _id,
    code,
    name: `Barang ${code}`,
    baseUnit: 'kotak',
    minimumStock: Decimal128.fromString(minimumStock),
    quantityScale: scale,
    isActive: true,
    stockRevision: 0,
  });
  return _id;
}

async function seedBatch(db, itemId, {
  code, quantity = '5', receivedOn, expiresOn,
}) {
  const _id = new ObjectId();
  await db.collection('batches').insertOne({
    _id,
    itemId,
    batchCode: code,
    receivedOn,
    expiresOn,
    unitCost: Decimal128.fromString('4000'),
    initialQuantity: Decimal128.fromString(quantity),
    remainingQuantity: Decimal128.fromString(quantity),
    recordedAt: new Date(),
  });
  return _id;
}

test('F-06: FEFO eligibility uses the one server WITA date; client usedOn cannot move it', { skip: !TEST_MONGODB_URI }, async (t) => {
  const { client, db, api, signToken } = await createTestContext(t);
  const actorId = await seedActor(db, ROLES.PETUGAS, 'fefo-date@test.local');
  const itemId = await seedItem(db, { code: 'FEFO-DATE' });
  const today = toLocalDateString();
  await seedBatch(db, itemId, {
    code: 'DATE-A', quantity: '2', receivedOn: addDaysToDateString(today, -3), expiresOn: addDaysToDateString(today, 2),
  });
  await seedBatch(db, itemId, {
    code: 'DATE-B', quantity: '5', receivedOn: addDaysToDateString(today, -3), expiresOn: addDaysToDateString(today, 10),
  });
  const token = signToken(actorId, ROLES.PETUGAS);
  const payload = { itemId: itemId.toHexString(), quantity: '1' };
  const revisionBefore = (await db.collection('items').findOne({ _id: itemId })).stockRevision;
  const txBefore = await db.collection('stockTransactions').countDocuments();

  for (const usedOn of [
    addDaysToDateString(today, 1),
    addDaysToDateString(today, -1),
    '2026-13-40',
  ]) {
    const res = await api
      .post('/api/v1/stock/usages')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', `fefo-date-${usedOn}`)
      .send({ ...payload, usedOn });
    assert.equal(res.status, 400, `usedOn=${usedOn}`);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.ok('usedOn' in res.body.error.fields);
  }

  assert.equal(await db.collection('stockTransactions').countDocuments(), txBefore);
  assert.equal((await db.collection('items').findOne({ _id: itemId })).stockRevision, revisionBefore);
  assert.deepEqual(
    (await db.collection('batches').find({ itemId }).sort({ batchCode: 1 }).toArray())
      .map((b) => b.remainingQuantity.toString()),
    ['2', '5'],
  );

  const accepted = await api
    .post('/api/v1/stock/usages')
    .set('Authorization', `Bearer ${token}`)
    .set('Idempotency-Key', 'fefo-date-today')
    .send({ ...payload, usedOn: today });
  assert.equal(accepted.status, 201);
  assert.equal(accepted.body.data.usedOn, today);
  assert.equal(accepted.body.data.allocations[0].batchCode, 'DATE-A');
  const stored = await db.collection('stockTransactions').findOne({ type: 'USAGE' });
  assert.equal(stored.usedOn, today);
  assert.equal(stored.requestHash.length, 64);
});

test('F-06: batches received after the operational date are not FEFO-eligible', { skip: !TEST_MONGODB_URI }, async (t) => {
  const { db, api, signToken } = await createTestContext(t);
  const actorId = await seedActor(db, ROLES.PETUGAS, 'fefo-future@test.local');
  const itemId = await seedItem(db, { code: 'FEFO-FUTURE' });
  const today = toLocalDateString();
  const batchId = await seedBatch(db, itemId, {
    code: 'FUTURE-RECEIPT', quantity: '3',
    receivedOn: addDaysToDateString(today, 1), expiresOn: addDaysToDateString(today, 10),
  });
  const token = signToken(actorId, ROLES.PETUGAS);
  const rejected = await api
    .post('/api/v1/stock/usages')
    .set('Authorization', `Bearer ${token}`)
    .set('Idempotency-Key', 'fefo-future-receipt')
    .send({ itemId: itemId.toHexString(), quantity: '1' });
  assert.equal(rejected.status, 409);
  assert.equal(rejected.body.error.code, 'INSUFFICIENT_USABLE_STOCK');
  assert.equal((await db.collection('batches').findOne({ _id: batchId })).remainingQuantity.toString(), '3');

  await db.collection('batches').updateOne(
    { _id: batchId },
    { $set: { receivedOn: today } },
  );
  const accepted = await api
    .post('/api/v1/stock/usages')
    .set('Authorization', `Bearer ${token}`)
    .set('Idempotency-Key', 'fefo-future-receipt-2')
    .send({ itemId: itemId.toHexString(), quantity: '1' });
  assert.equal(accepted.status, 201);
});

test('F-06: client-visible usable stock excludes future receipts like FEFO does', { skip: !TEST_MONGODB_URI }, async (t) => {
  const { db, api, signToken } = await createTestContext(t);
  const adminId = await seedActor(db, ROLES.ADMIN, 'usable-admin@test.local');
  const petugasId = await seedActor(db, ROLES.PETUGAS, 'usable-petugas@test.local');
  const adminToken = signToken(adminId, ROLES.ADMIN);
  const petugasToken = signToken(petugasId, ROLES.PETUGAS);
  const itemId = await seedItem(db, { code: 'USABLE-FUTURE', minimumStock: '10' });
  const today = toLocalDateString();
  await seedBatch(db, itemId, {
    code: 'USABLE-OK', quantity: '2',
    receivedOn: addDaysToDateString(today, -1), expiresOn: addDaysToDateString(today, 5),
  });
  await seedBatch(db, itemId, {
    code: 'USABLE-FUTURE-B', quantity: '3',
    receivedOn: addDaysToDateString(today, 1), expiresOn: addDaysToDateString(today, 10),
  });

  const item = await api.get(`/api/v1/items/${itemId}`).set('Authorization', `Bearer ${petugasToken}`);
  assert.equal(item.status, 200);
  assert.equal(item.body.data.physicalStock, '5');
  assert.equal(item.body.data.usableStock, '2');
  assert.equal(item.body.data.isLowStock, true);

  const dashboard = await api.get('/api/v1/dashboard').set('Authorization', `Bearer ${adminToken}`);
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.body.data.lowStockItems[0].usableStock, '2');

  const usage = await api
    .post('/api/v1/stock/usages')
    .set('Authorization', `Bearer ${petugasToken}`)
    .set('Idempotency-Key', 'usable-future-usage')
    .send({ itemId: itemId.toHexString(), quantity: '1' });
  assert.equal(usage.status, 201);
  assert.equal(usage.body.data.physicalStock, '4');
  assert.equal(usage.body.data.usableStock, '1');
});

test('F-06: WITA midnight and H-0 remain authoritative in the usage service', { skip: !TEST_MONGODB_URI }, async (t) => {
  const { client, db } = await createTestContext(t);
  const actorId = await seedActor(db, ROLES.PETUGAS, 'fefo-wita@test.local');
  const itemId = await seedItem(db, { code: 'FEFO-WITA' });
  const witaToday = toOperationalDateString(new Date('2026-11-22T18:30:00.000Z'));
  assert.equal(witaToday, '2026-11-23');
  await seedBatch(db, itemId, {
    code: 'WITA-H0', quantity: '2', receivedOn: addDaysToDateString(witaToday, -3), expiresOn: witaToday,
  });
  await seedBatch(db, itemId, {
    code: 'WITA-LATER', quantity: '4', receivedOn: addDaysToDateString(witaToday, -3), expiresOn: addDaysToDateString(witaToday, 5),
  });

  // Layanan mengabaikan usedOn klien meski dipanggil langsung.
  const result = await recordUsage({
    client,
    db,
    actorId,
    key: 'wita-midnight',
    body: {
      itemId: itemId.toHexString(),
      quantity: '3',
      usedOn: addDaysToDateString(witaToday, -1),
    },
    today: witaToday,
  });
  assert.equal(result.status, 201);
  assert.equal(result.data.usedOn, witaToday);
  assert.deepEqual(
    result.data.allocations.map((a) => [a.batchCode, a.quantityUsed]),
    [['WITA-H0', '2'], ['WITA-LATER', '1']],
  );
});

test('F-05: quantityScale downgrade is rejected only when live fractional stock is unrepresentable', { skip: !TEST_MONGODB_URI }, async (t) => {
  const { db, api, signToken } = await createTestContext(t);
  const adminId = await seedActor(db, ROLES.ADMIN, 'scale-admin@test.local');
  const token = signToken(adminId, ROLES.ADMIN);

  const fractionalId = await seedItem(db, { code: 'SCALE-FRAC', scale: 2 });
  const batchId = await seedBatch(db, fractionalId, {
    code: 'SCALE-FRAC-B', quantity: '1.5',
    receivedOn: addDaysToDateString(toLocalDateString(), -1),
    expiresOn: addDaysToDateString(toLocalDateString(), 5),
  });
  const rejected = await api
    .patch(`/api/v1/items/${fractionalId}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ quantityScale: 0 });
  assert.equal(rejected.status, 409);
  assert.equal(rejected.body.error.code, 'QUANTITY_SCALE_INCOMPATIBLE');
  assert.ok('quantityScale' in rejected.body.error.fields);
  assert.equal((await db.collection('items').findOne({ _id: fractionalId })).quantityScale, 2);
  assert.equal((await db.collection('items').findOne({ _id: fractionalId })).stockRevision, 0);
  assert.equal((await db.collection('batches').findOne({ _id: batchId })).remainingQuantity.toString(), '1.5');

  // Riwayat dengan skala lebih tinggi tidak memblokir bila sisa stok sudah bulat.
  const historicId = await seedItem(db, { code: 'SCALE-HIST', scale: 2 });
  await seedBatch(db, historicId, {
    code: 'SCALE-HIST-B', quantity: '1.5',
    receivedOn: addDaysToDateString(toLocalDateString(), -1),
    expiresOn: addDaysToDateString(toLocalDateString(), 5),
  });
  await db.collection('batches').updateOne(
    { itemId: historicId },
    { $set: { remainingQuantity: Decimal128.fromString('0') } },
  );
  const historicPatch = await api
    .patch(`/api/v1/items/${historicId}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ quantityScale: 0 });
  assert.equal(historicPatch.status, 200);
  assert.equal(historicPatch.body.data.quantityScale, 0);

  // Sisa bulat boleh turun; menaikkan skala selalu boleh.
  await db.collection('batches').updateOne(
    { _id: batchId },
    { $set: { remainingQuantity: Decimal128.fromString('2') } },
  );
  const lowered = await api
    .patch(`/api/v1/items/${fractionalId}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ quantityScale: 0 });
  assert.equal(lowered.status, 200);
  assert.equal(lowered.body.data.quantityScale, 0);
  const raised = await api
    .patch(`/api/v1/items/${fractionalId}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ quantityScale: 3 });
  assert.equal(raised.status, 200);
  assert.equal(raised.body.data.quantityScale, 3);
});

test('F-05: concurrent receipt and scale downgrade cannot strand fractional stock', { skip: !TEST_MONGODB_URI }, async (t) => {
  const { db, api, signToken } = await createTestContext(t);
  const adminId = await seedActor(db, ROLES.ADMIN, 'race-admin@test.local');
  const petugasId = await seedActor(db, ROLES.PETUGAS, 'race-petugas@test.local');
  const adminToken = signToken(adminId, ROLES.ADMIN);
  const petugasToken = signToken(petugasId, ROLES.PETUGAS);
  const itemId = await seedItem(db, { code: 'SCALE-RACE', scale: 2 });
  const today = toLocalDateString();

  const [patch, receipt] = await Promise.all([
    api.patch(`/api/v1/items/${itemId}`).set('Authorization', `Bearer ${adminToken}`).send({ quantityScale: 0 }),
    api.post('/api/v1/stock/receipts')
      .set('Authorization', `Bearer ${petugasToken}`)
      .set('Idempotency-Key', 'scale-race-receipt')
      .send({
        itemId: itemId.toHexString(),
        quantity: '1.5',
        unitCost: '4000',
        receivedOn: addDaysToDateString(today, -1),
        expiresOn: addDaysToDateString(today, 5),
      }),
  ]);

  const finalItem = await db.collection('items').findOne({ _id: itemId });
  const batches = await db.collection('batches').find({ itemId }).toArray();
  assert.ok([200, 409].includes(patch.status), `patch status ${patch.status}`);
  assert.ok([201, 400].includes(receipt.status), `receipt status ${receipt.status}`);
  if (finalItem.quantityScale === 0) {
    assert.equal(batches.length, 0, 'downgrade menang: batch pecahan tidak boleh tersimpan');
  } else {
    assert.equal(batches[0].remainingQuantity.toString(), '1.5');
  }
});

test('F-04: item create is atomic and duplicate concurrency is handled by the unique index', { skip: !TEST_MONGODB_URI }, async (t) => {
  const { db, api, signToken } = await createTestContext(t);
  const adminId = await seedActor(db, ROLES.ADMIN, 'create-admin@test.local');
  const token = signToken(adminId, ROLES.ADMIN);
  const items = db.collection('items');
  const originalAggregate = items.aggregate;
  items.aggregate = () => {
    throw new Error('forced post-insert read failure');
  };
  let created;
  try {
    created = await api
      .post('/api/v1/items')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'ATOMIC-1', name: 'Barang Atomik', baseUnit: 'kotak', minimumStock: '2', quantityScale: 1 });
  } finally {
    items.aggregate = originalAggregate;
  }
  assert.equal(created.status, 201);
  assert.equal(created.body.data.code, 'ATOMIC-1');
  assert.equal(created.body.data.physicalStock, '0');
  assert.equal(created.body.data.usableStock, '0');
  assert.equal(created.body.data.isLowStock, true);
  assert.equal(created.body.data.quantityScale, 1);
  assert.ok(typeof created.body.data.createdAt === 'string');
  assert.equal((await api.get(`/api/v1/items/${created.body.data.id}`).set('Authorization', `Bearer ${token}`)).status, 200);

  const body = { code: 'ATOMIC-DUP', name: 'Duplikat', baseUnit: 'kotak', minimumStock: '1' };
  const concurrent = await Promise.all([
    api.post('/api/v1/items').set('Authorization', `Bearer ${token}`).send(body),
    api.post('/api/v1/items').set('Authorization', `Bearer ${token}`).send({ ...body, name: 'Duplikat Dua' }),
  ]);
  assert.deepEqual(concurrent.map((r) => r.status).sort(), [201, 409]);
  assert.equal(await items.countDocuments({ code: 'ATOMIC-DUP' }), 1);
});

test('R-02: usage/disposal require an idempotency key and keep actor-scoped replay semantics', { skip: !TEST_MONGODB_URI }, async (t) => {
  const { db, api, signToken } = await createTestContext(t);
  const adminId = await seedActor(db, ROLES.ADMIN, 'idem-admin@test.local');
  const petugasId = await seedActor(db, ROLES.PETUGAS, 'idem-petugas@test.local');
  const adminToken = signToken(adminId, ROLES.ADMIN);
  const petugasToken = signToken(petugasId, ROLES.PETUGAS);
  const itemId = await seedItem(db, { code: 'IDEM-STOCK' });
  const today = toLocalDateString();
  await seedBatch(db, itemId, {
    code: 'IDEM-BATCH', quantity: '5',
    receivedOn: addDaysToDateString(today, -1), expiresOn: addDaysToDateString(today, 5),
  });

  const noKeyUsage = await api
    .post('/api/v1/stock/usages')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ itemId: itemId.toHexString(), quantity: '1' });
  assert.equal(noKeyUsage.status, 400);
  assert.ok('idempotencyKey' in noKeyUsage.body.error.fields);

  const batchId = (await db.collection('batches').findOne({ itemId }))._id;
  const noKeyDisposal = await api
    .post('/api/v1/stock/disposals')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ batchId: batchId.toHexString(), quantity: '1', reason: 'Uji' });
  assert.equal(noKeyDisposal.status, 400);
  assert.ok('idempotencyKey' in noKeyDisposal.body.error.fields);

  const payload = { itemId: itemId.toHexString(), quantity: '1' };
  const first = await api
    .post('/api/v1/stock/usages')
    .set('Authorization', `Bearer ${adminToken}`)
    .set('Idempotency-Key', 'idem-usage-1')
    .send(payload);
  assert.equal(first.status, 201);
  const replay = await api
    .post('/api/v1/stock/usages')
    .set('Authorization', `Bearer ${adminToken}`)
    .set('Idempotency-Key', 'idem-usage-1')
    .send(payload);
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.body, first.body);
  const conflict = await api
    .post('/api/v1/stock/usages')
    .set('Authorization', `Bearer ${adminToken}`)
    .set('Idempotency-Key', 'idem-usage-1')
    .send({ ...payload, quantity: '2' });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error.code, 'IDEMPOTENCY_CONFLICT');

  const race = await Promise.all([
    api.post('/api/v1/stock/usages').set('Authorization', `Bearer ${adminToken}`).set('Idempotency-Key', 'idem-race').send(payload),
    api.post('/api/v1/stock/usages').set('Authorization', `Bearer ${adminToken}`).set('Idempotency-Key', 'idem-race').send(payload),
  ]);
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 201]);

  const otherActor = await api
    .post('/api/v1/stock/usages')
    .set('Authorization', `Bearer ${petugasToken}`)
    .set('Idempotency-Key', 'idem-usage-1')
    .send(payload);
  assert.equal(otherActor.status, 201);

  // 3 pengurangan nyata: first, pemenang race, dan kunci milik aktor lain.
  const batchAfter = await db.collection('batches').findOne({ itemId });
  assert.equal(batchAfter.remainingQuantity.toString(), '2');
  assert.equal(
    await db.collection('stockTransactions').countDocuments({ itemId, type: 'USAGE' }),
    3,
  );
});
