import { MongoClient } from 'mongodb';
import { ApiError } from '../api-error.mjs';
import { createApp } from '../app.mjs';
import { assertTransactionSupport, prepareDatabase } from '../db-indexes.mjs';
import { parseTrustProxy, resolveRateLimitConfig } from '../lib/trust-proxy.mjs';

let appPromise = null;

async function initApp() {
  const {
    MONGODB_URI,
    MONGODB_DB,
    JWT_SECRET,
    JWT_EXPIRES_IN = '8h',
    CORS_ORIGIN = 'http://localhost:5173',
    TRUST_PROXY = 'false',
  } = process.env;

  if (!MONGODB_URI || !JWT_SECRET || Buffer.byteLength(JWT_SECRET) < 32) {
    throw new Error('Isi MONGODB_URI dan JWT_SECRET minimal 32 byte pada Environment Variables Vercel.');
  }

  const trustProxy = parseTrustProxy(TRUST_PROXY);
  const client = new MongoClient(MONGODB_URI, {
    maxPoolSize: 5,
    serverSelectionTimeoutMS: 10000,
  });

  try {
    await client.connect();
    await assertTransactionSupport(client);
    const db = MONGODB_DB ? client.db(MONGODB_DB) : client.db();
    await prepareDatabase(db);
    return createApp({
      client,
      db,
      jwtSecret: JWT_SECRET,
      tokenTtl: JWT_EXPIRES_IN,
      corsOrigin: CORS_ORIGIN,
      trustProxy,
      // Tanpa proxy tepercaya, IP yang terlihat serverless adalah IP platform
      // bersama. Jangan pakai bucket IP itu; gunakan bucket akun saja.
      loginRateLimit: resolveRateLimitConfig(trustProxy),
    });
  } catch (err) {
    await client.close().catch(() => {});
    throw err;
  }
}

function getApp() {
  if (!appPromise) {
    appPromise = initApp().catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

export default async function handler(req, res) {
  let app;
  try {
    app = await getApp();
  } catch (err) {
    // Kegagalan koneksi, indeks, atau kesiapan transaksi tidak boleh terlihat
    // sebagai health hijau. Pertahankan kode domain yang sudah jelas.
    if (err instanceof ApiError) {
      return res.status(err.status).json({ error: { code: err.code } });
    }
    const code = err?.code === 'TRANSACTIONS_UNAVAILABLE'
      ? 'TRANSACTIONS_UNAVAILABLE'
      : err?.code === 'MONGODB_UNAVAILABLE' ? 'MONGODB_UNAVAILABLE' : 'SERVICE_UNAVAILABLE';
    return res.status(503).json({ error: { code } });
  }
  return app(req, res);
}
