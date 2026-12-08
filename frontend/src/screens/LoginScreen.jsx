import { useEffect, useRef, useState } from 'react';
import { useFocusFirstInvalid } from '../a11y.js';
import { ApiError, NetworkError, login } from '../api.js';
import { formatRateLimitMessage, parseRetryAfter } from '../rate-limit.js';

export default function LoginScreen({ onLogin, notice }) {
  const [email, setEmail] = useState(import.meta.env.VITE_DEMO_EMAIL ?? '');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const formRef = useRef(null);
  const focusRequestedRef = useRef(false);
  useFocusFirstInvalid(fieldErrors, formRef, focusRequestedRef);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  useEffect(() => {
    if (!cooldownUntil) return undefined;
    const timer = setTimeout(() => {
      setCooldownUntil(0);
      setCooldownSeconds(0);
    }, Math.max(0, cooldownUntil - Date.now()));
    return () => clearTimeout(timer);
  }, [cooldownUntil]);

  const rateLimitMessage = cooldownSeconds > 0 ? formatRateLimitMessage(cooldownSeconds) : '';
  const alertMessage = rateLimitMessage || formError;

  function clearFieldError(name) {
    setFieldErrors((previous) => {
      if (!previous[name]) return previous;
      const next = { ...previous };
      delete next[name];
      return next;
    });
    setFormError('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting || (cooldownUntil && Date.now() < cooldownUntil)) return;

    const nextErrors = {};
    if (!email.trim()) nextErrors.email = 'Email wajib diisi';
    if (!password) nextErrors.password = 'Password wajib diisi';
    focusRequestedRef.current = Object.keys(nextErrors).length > 0;
    setFieldErrors(nextErrors);
    setFormError('');
    if (Object.keys(nextErrors).length) return;

    setSubmitting(true);
    try {
      const data = await login(email.trim(), password);
      onLogin(data);
    } catch (error) {
      if (error instanceof NetworkError) {
        setFormError('Tidak dapat terhubung ke server. Pastikan backend berjalan di port 3000.');
      } else if (error instanceof ApiError) {
        if (error.status === 429) {
          const seconds = parseRetryAfter(error.retryAfter);
          setCooldownUntil(Date.now() + seconds * 1000);
          setCooldownSeconds(seconds);
          setFieldErrors({});
          setFormError('');
        } else if (error.status === 401) {
          setFormError('Email atau password salah.');
        } else if (error.fields) {
          focusRequestedRef.current = true;
          setFieldErrors(error.fields);
        } else {
          setFormError('Login belum berhasil. Periksa koneksi lalu coba lagi.');
        }
      } else {
        setFormError('Terjadi kesalahan tak terduga. Coba lagi.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <div className="login-stack">
        <div className="login-shell">
          <aside className="login-aside" aria-label="Tentang KantinFlow SIM">
            <div className="brand-lockup">
              <span className="brand-mark" aria-hidden="true">KF</span>
              <span className="brand-name">KantinFlow <em>SIM</em></span>
            </div>

            <div className="login-aside-copy">
              <p className="login-aside-title">Operasional stok kantin, tanpa catatan tercecer.</p>
              <p className="login-aside-lede">
                Catat penerimaan, pakai batch terdekat, dan buang sisa kedaluwarsa
                dari satu alur kerja.
              </p>
              <ol className="login-steps">
                <li>Catat stok masuk</li>
                <li>Pakai batch FEFO terdekat</li>
                <li>Buang sisa yang kedaluwarsa</li>
              </ol>
            </div>

            <p className="login-aside-foot">Waktu operasional: WITA (Asia/Makassar)</p>
          </aside>

          <section className="login-card" aria-labelledby="login-title">
            <h1 id="login-title" tabIndex={-1}>Masuk ke KantinFlow</h1>
            <p className="lede">Gunakan akun admin atau petugas yang diberikan pengelola kantin.</p>

            {notice && (
              <div className="notice notice--info" role="status">
                {notice}
              </div>
            )}
            {alertMessage && (
              <div className="form-alert" role="alert">
                {alertMessage}
              </div>
            )}

            <form ref={formRef} className="login-form" onSubmit={handleSubmit} noValidate>
              <div className="field">
                <label htmlFor="email">Email<span className="req" aria-hidden="true">*</span></label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    clearFieldError('email');
                  }}
                  placeholder="nama@kantinflow.local"
                  aria-required="true"
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'email-error' : undefined}
                />
                {fieldErrors.email && (
                  <p className="field-error" id="email-error">{fieldErrors.email}</p>
                )}
              </div>

              <div className="field">
                <label htmlFor="password">Password<span className="req" aria-hidden="true">*</span></label>
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    clearFieldError('password');
                  }}
                  placeholder="Masukkan password"
                  aria-required="true"
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={fieldErrors.password ? 'password-error' : undefined}
                />
                {fieldErrors.password && (
                  <p className="field-error" id="password-error">{fieldErrors.password}</p>
                )}
              </div>

              <button className="btn-primary" type="submit" disabled={submitting || cooldownSeconds > 0}>
                {submitting && <span className="spinner" aria-hidden="true" />}
                {submitting ? 'Memeriksa…' : 'Masuk'}
              </button>
            </form>

            {import.meta.env.DEV && (
              <p className="dev-hint">
                Akun demo: <strong>{import.meta.env.VITE_DEMO_EMAIL || 'petugas@kantinflow.local'}</strong>.
                Password ada di <code>backend/.env</code>.
              </p>
            )}
          </section>
        </div>

        <p className="login-foot">KantinFlow SIM · Pengelolaan stok &amp; kedaluwarsa kantin</p>
      </div>
    </main>
  );
}
