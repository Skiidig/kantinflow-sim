import { useCallback, useEffect, useRef, useState } from 'react';
import { logout, setAuthToken, setUnauthorizedHandler } from './api.js';
import AppShell from './components/AppShell.jsx';
import ToastContainer from './components/ToastContainer.jsx';
import { logoutResult } from './logout.js';
import { routeLabel } from './navigation.js';
import { applyTheme, persistTheme, resolveInitialTheme } from './theme.js';
import DashboardScreen from './screens/DashboardScreen.jsx';
import DisposalReportScreen from './screens/DisposalReportScreen.jsx';
import DisposalScreen from './screens/DisposalScreen.jsx';
import ItemsScreen from './screens/ItemsScreen.jsx';
import LoginScreen from './screens/LoginScreen.jsx';
import ReceiptScreen from './screens/ReceiptScreen.jsx';
import TransactionsScreen from './screens/TransactionsScreen.jsx';
import UsageScreen from './screens/UsageScreen.jsx';
import UsersScreen from './screens/UsersScreen.jsx';

const SESSION_KEY = 'kantinflow.session';
const VALID_PATHS = new Set([
  '/dashboard',
  '/items',
  '/receipts',
  '/usages',
  '/disposals',
  '/transactions',
  '/users',
  '/reports/disposals',
]);
const ADMIN_ONLY_PATHS = new Set(['/users', '/reports/disposals']);

function normalizePath(pathname) {
  if (!pathname || pathname === '/') return '/dashboard';
  const clean = pathname.replace(/\/+$/u, '') || '/dashboard';
  return VALID_PATHS.has(clean) ? clean : '/dashboard';
}

function readSession() {
  try {
    const session = JSON.parse(sessionStorage.getItem(SESSION_KEY));
    if (typeof session?.token === 'string' && session.user) return session;
  } catch {
    // Session yang rusak diperlakukan seperti belum masuk.
  }
  return null;
}

function ForbiddenScreen({ onBack }) {
  return (
    <div className="page-container">
      <section className="forbidden-state" aria-labelledby="forbidden-title">
        <span className="badge badge--danger">403 · Akses terbatas</span>
        <h1 id="forbidden-title">Halaman ini hanya tersedia untuk peran Admin.</h1>
        <p>Akun petugas hanya dapat mengakses menu operasional stok dan pemantauan.</p>
        <button type="button" className="btn-primary" onClick={onBack}>
          Kembali ke dashboard
        </button>
      </section>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(() => {
    const initial = readSession();
    setAuthToken(initial?.token ?? null);
    return initial;
  });
  const [theme, setTheme] = useState(() => applyTheme(resolveInitialTheme()));
  const [loginNotice, setLoginNotice] = useState('');
  const [currentPath, setCurrentPath] = useState(() => normalizePath(window.location.pathname));
  const [pendingBatchItemId, setPendingBatchItemId] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [routeNotice, setRouteNotice] = useState('');
  const toastSeqRef = useRef(0);
  const toastTimersRef = useRef(new Map());
  const previousViewRef = useRef(null);
  const sessionTokenRef = useRef(session?.token ?? null);
  const loggingOutRef = useRef(false);

  const handleThemeChange = useCallback((nextTheme) => {
    const applied = applyTheme(nextTheme);
    persistTheme(applied);
    setTheme(applied);
  }, []);

  const dismissToast = useCallback((id) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) clearTimeout(timer);
    toastTimersRef.current.delete(id);
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const scheduleToastDismiss = useCallback((id) => {
    const existing = toastTimersRef.current.get(id);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      toastTimersRef.current.delete(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
    toastTimersRef.current.set(id, timer);
  }, []);

  const pushToast = useCallback(({ type = 'info', title = '', message }) => {
    const id = ++toastSeqRef.current;
    setToasts((prev) => [...prev.slice(-3), { id, type, title, message }]);
    scheduleToastDismiss(id);
  }, [scheduleToastDismiss]);

  const pauseToast = useCallback((id) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
  }, []);

  const resumeToast = useCallback((id) => {
    if (toastTimersRef.current.has(id)) return;
    scheduleToastDismiss(id);
  }, [scheduleToastDismiss]);

  useEffect(() => () => {
    for (const timer of toastTimersRef.current.values()) clearTimeout(timer);
    toastTimersRef.current.clear();
  }, []);

  const navigate = useCallback((nextPath) => {
    const normalized = normalizePath(nextPath);
    if (window.location.pathname !== normalized) {
      window.history.pushState({}, '', normalized);
    }
    setCurrentPath(normalized);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleLogout = useCallback(async (message = '') => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;

    const token = sessionTokenRef.current;
    // Clear local state first so no pending or subsequent action can reuse the
    // token while the server-side revocation request is still in flight.
    sessionTokenRef.current = null;
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // Tidak ada yang perlu dibersihkan bila storage tidak tersedia.
    }
    setAuthToken(null);
    setLoginNotice(message || (token
      ? 'Sesi lokal dihapus; memeriksa pencabutan token…'
      : 'Anda sudah keluar.'));
    setSession(null);
    if (window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
    }
    setCurrentPath('/dashboard');

    let result = logoutResult(null);
    try {
      if (token) await logout({ token });
    } catch (error) {
      result = logoutResult(error);
    } finally {
      // Do not overwrite an explicit session-expiry notice. Otherwise state
      // whether the server confirmed revocation or only the local session ended.
      if (!message) setLoginNotice(result.message);
      loggingOutRef.current = false;
    }
  }, []);

  useEffect(() => {
    sessionTokenRef.current = session?.token ?? null;
    setAuthToken(sessionTokenRef.current);
  }, [session]);

  useEffect(() => {
    setUnauthorizedHandler((message) => {
      handleLogout(message);
    });
    return () => setUnauthorizedHandler(null);
  }, [handleLogout]);

  useEffect(() => {
    function handlePopState() {
      setCurrentPath(normalizePath(window.location.pathname));
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    const view = session ? currentPath : '/masuk';
    const previous = previousViewRef.current;
    previousViewRef.current = view;
    if (previous === null || previous === view) return;

    const label = session && ADMIN_ONLY_PATHS.has(currentPath) && session.user.role !== 'admin'
      ? 'Akses terbatas'
      : routeLabel(currentPath);
    setRouteNotice(session ? `Halaman ${label}` : 'Halaman masuk');

    const target = session
      ? document.getElementById('main-content')
      : document.getElementById('login-title');
    target?.focus?.({ preventScroll: true });
  }, [currentPath, session]);

  function handleLogin(data) {
    const next = { token: data.token, user: data.user };
    setAuthToken(next.token);
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
    } catch {
      // Simpan di memori saja bila sessionStorage tidak tersedia.
    }
    setLoginNotice('');
    setSession(next);
    navigate('/dashboard');
    pushToast({
      type: 'success',
      title: 'Berhasil masuk',
      message: `Selamat datang, ${next.user.name ?? next.user.email}.`,
    });
  }

  function handleOpenItemBatches(itemId) {
    setPendingBatchItemId(itemId);
    navigate('/items');
  }

  const isAdmin = Boolean(session) && session.user.role === 'admin';
  const isForbidden = Boolean(session) && ADMIN_ONLY_PATHS.has(currentPath) && !isAdmin;

  let screen = null;
  if (!session) {
    screen = null;
  } else if (isForbidden) {
    screen = <ForbiddenScreen onBack={() => navigate('/dashboard')} />;
  } else {
    switch (currentPath) {
      case '/dashboard':
        screen = (
          <DashboardScreen
            session={session}
            onNavigate={navigate}
            onOpenItemBatches={handleOpenItemBatches}
            onToast={pushToast}
          />
        );
        break;
      case '/items':
        screen = (
          <ItemsScreen
            session={session}
            initialBatchItemId={pendingBatchItemId}
            onClearInitialBatchItem={() => setPendingBatchItemId(null)}
            onToast={pushToast}
          />
        );
        break;
      case '/receipts':
        screen = <ReceiptScreen session={session} onLogout={handleLogout} onToast={pushToast} />;
        break;
      case '/usages':
        screen = <UsageScreen session={session} onToast={pushToast} />;
        break;
      case '/disposals':
        screen = <DisposalScreen session={session} onToast={pushToast} />;
        break;
      case '/transactions':
        screen = <TransactionsScreen session={session} onToast={pushToast} />;
        break;
      case '/users':
        screen = <UsersScreen session={session} onToast={pushToast} />;
        break;
      case '/reports/disposals':
        screen = <DisposalReportScreen session={session} onToast={pushToast} />;
        break;
      default:
        screen = (
          <DashboardScreen
            session={session}
            onNavigate={navigate}
            onOpenItemBatches={handleOpenItemBatches}
            onToast={pushToast}
          />
        );
    }
  }

  return (
    <>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {routeNotice}
      </div>
      {!session ? (
        <LoginScreen
          onLogin={handleLogin}
          notice={loginNotice}
          theme={theme}
          onThemeChange={handleThemeChange}
        />
      ) : (
        <AppShell
          session={session}
          currentPath={currentPath}
          onNavigate={navigate}
          onLogout={handleLogout}
          theme={theme}
          onThemeChange={handleThemeChange}
        >
          {screen}
        </AppShell>
      )}
      <ToastContainer
        toasts={toasts}
        onDismiss={dismissToast}
        onPause={pauseToast}
        onResume={resumeToast}
      />
    </>
  );
}
