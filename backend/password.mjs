import bcrypt from 'bcryptjs';

const BCRYPT_ROUNDS = 10;
const BCRYPT_HASH_PATTERN = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/u;

export async function hashPassword(password) {
  if (typeof password !== 'string' || password === '') {
    throw new TypeError('Password wajib diisi');
  }
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

// Hash dummy valid (cost 10, sama seperti hash asli) untuk menyamakan waktu
// respons saat email tidak terdaftar/hash rusak, sehingga timing tidak dapat
// dipakai membedakan akun yang ada dari yang tidak. Hasil compare dummy
// selalu dibuang; fungsi tetap mengembalikan false.
const DUMMY_PASSWORD_HASH = '$2b$10$.wBuOr5dAfFi5CzrUWLZnucAP7yOOJW.4dacyRVYMh6m.6YA08gBi';

export async function verifyPassword(password, stored) {
  if (typeof password !== 'string') return false;
  const usable = typeof stored === 'string' && BCRYPT_HASH_PATTERN.test(stored);
  try {
    const matches = await bcrypt.compare(password, usable ? stored : DUMMY_PASSWORD_HASH);
    return usable && matches;
  } catch {
    return false;
  }
}
