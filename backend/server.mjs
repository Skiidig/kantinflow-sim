import { MongoClient } from 'mongodb';
import { ApiError } from './api-error.mjs';
import { createApp } from './app.mjs';
import { assertTransactionSupport, prepareDatabase } from './db-indexes.mjs';
import { parseTrustProxy } from './lib/trust-proxy.mjs';

const {
  MONGODB_URI,
  MONGODB_DB,
  JWT_SECRET,
  JWT_EXPIRES_IN = '8h',
  PORT = '3000',
  HOST = '0.0.0.0',
  CORS_ORIGIN = 'http://localhost:5173',
  TRUST_PROXY = 'false',
} = process.env;

if (!MONGODB_URI || !JWT_SECRET || Buffer.byteLength(JWT_SECRET) < 32) {
  throw new Error('Isi MONGODB_URI dan JWT_SECRET minimal 32 byte.');
}

// Konfigurasi proxy divalidasi lebih awal agar kesalahan TRUST_PROXY=true
// tidak tertutup oleh pesan startup MongoDB yang generik.
const trustProxy = parseTrustProxy(TRUST_PROXY);
const client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
try {
  await client.connect();
  await assertTransactionSupport(client);
  const db = MONGODB_DB ? client.db(MONGODB_DB) : client.db();
  await prepareDatabase(db);
  const server = createApp({
    client,
    db,
    jwtSecret: JWT_SECRET,
    tokenTtl: JWT_EXPIRES_IN,
    corsOrigin: CORS_ORIGIN,
    trustProxy,
    // Server lokal melihat IP soket asli, jadi bucket IP tetap akurat.
    loginRateLimit: { rateLimitByIp: true },
  }).listen(
    Number(PORT),
    HOST,
    () => console.log(`KantinFlow SIM mendengarkan di ${HOST}:${PORT}`),
  );
  server.on('error', async (err) => {
    console.error(err.message);
    await client.close();
    process.exitCode = 1;
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close(() => client.close()));
  }
} catch (err) {
  await client.close();
  // Jangan keluarkan detail host/URI dari error driver ke stderr/log.
  if (err instanceof ApiError) throw err;
  throw new Error('Gagal memulai backend: periksa konfigurasi MongoDB dan JWT.');
}
