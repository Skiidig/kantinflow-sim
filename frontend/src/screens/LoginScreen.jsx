import { useEffect, useRef, useState } from 'react';
import { useFocusFirstInvalid } from '../a11y.js';
import { ApiError, NetworkError, login } from '../api.js';
import { BrandLockup } from '../components/Brand.jsx';
import Icon from '../components/Icon.jsx';
import { formatRateLimitMessage, parseRetryAfter } from '../rate-limit.js';

export default function LoginScreen({ onLogin, notice, theme = 'light', onThemeChange }) {
  const [email, setEmail] = useState(import.meta.env.VITE_DEMO_EMAIL ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
    if (!password) nextErrors.password = 'Kata sandi wajib diisi';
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
        setFormError('Tidak dapat terhubung. Periksa koneksi lalu coba lagi.');
      } else if (error instanceof ApiError) {
        if (error.status === 429) {
          const seconds = parseRetryAfter(error.retryAfter);
          setCooldownUntil(Date.now() + seconds * 1000);
          setCooldownSeconds(seconds);
          setFieldErrors({});
          setFormError('');
        } else if (error.status === 401) {
          setFormError('Email atau kata sandi salah.');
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
      {onThemeChange && (
        <div className="login-theme-corner">
          <div className="theme-switch" role="group" aria-label="Pilih tema tampilan">
            <button
              type="button"
              className={`theme-switch-btn${theme === 'light' ? ' theme-switch-btn--active' : ''}`}
              onClick={() => onThemeChange('light')}
              aria-label="Mode terang"
              aria-pressed={theme === 'light'}
              title="Mode terang"
            >
              <Icon name="sun" size={14} />
            </button>
            <button
              type="button"
              className={`theme-switch-btn${theme === 'dark' ? ' theme-switch-btn--active' : ''}`}
              onClick={() => onThemeChange('dark')}
              aria-label="Mode gelap"
              aria-pressed={theme === 'dark'}
              title="Mode gelap"
            >
              <Icon name="moon" size={14} />
            </button>
          </div>
        </div>
      )}

      <div className="login-stack">
        <section className="login-card" aria-labelledby="login-title">
          <BrandLockup className="login-brand" size={26} nameClassName="brand-name--lg" />

          <header className="login-header">
            <h1 id="login-title" tabIndex={-1}>Masuk ke KantinFlow</h1>
            <p className="lede">Gunakan akun Admin atau Petugas yang terdaftar.</p>
          </header>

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
              <label htmlFor="password">Kata sandi<span className="req" aria-hidden="true">*</span></label>
              <div className="password-input-wrap">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    clearFieldError('password');
                  }}
                  placeholder="Masukkan kata sandi"
                  aria-required="true"
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={fieldErrors.password ? 'password-error' : undefined}
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  aria-pressed={showPassword}
                >
                  <Icon name={showPassword ? 'eyeOff' : 'eye'} size={17} />
                </button>
              </div>
              {fieldErrors.password && (
                <p className="field-error" id="password-error">{fieldErrors.password}</p>
              )}
            </div>

            <button className="btn-primary btn-login-submit" type="submit" disabled={submitting || cooldownSeconds > 0}>
              {submitting && <span className="spinner" aria-hidden="true" />}
              {submitting ? 'Memeriksa…' : 'Masuk'}
            </button>
          </form>

          {import.meta.env.DEV && (
            <p className="dev-hint">
              Akun demo: <strong>{import.meta.env.VITE_DEMO_EMAIL || 'petugas@kantinflow.local'}</strong>.
              Kata sandi ada di <code>backend/.env</code>.
            </p>
          )}
        </section>
      </div>
    </main>
  );
}
