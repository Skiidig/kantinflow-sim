// Hanya percaya header X-Forwarded-For bila operator secara eksplisit
// mengonfigurasi jumlah hop proxy atau 'loopback'. Nilai 'true' ditolak karena
// mempercayai semua proxy membuat req.ip dapat dipalsukan oleh klien.
export function parseTrustProxy(value) {
  if (value === undefined || value === null || value === '' || value === 'false') return false;
  if (value === 'true') {
    throw new Error("TRUST_PROXY=true tidak didukung; gunakan jumlah hop angka atau 'loopback'");
  }
  if (value === 'loopback') return 'loopback';
  const hops = Number(value);
  return Number.isInteger(hops) && hops > 0 ? hops : false;
}

// Serverless melihat IP platform bersama bila proxy tidak dikonfigurasi.
// Dalam kasus itu bucket IP dimatikan dan hanya bucket akun yang dipakai.
export function resolveRateLimitConfig(trustProxy) {
  return { rateLimitByIp: trustProxy !== false };
}
