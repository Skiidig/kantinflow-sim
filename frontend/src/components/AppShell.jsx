import { useCallback, useEffect, useRef, useState } from 'react';
import { getRoleLabel } from '../format.js';
import { NAV_GROUPS } from '../navigation.js';
import { BrandLockup, BrandMark } from './Brand.jsx';
import Icon from './Icon.jsx';

const DRAWER_FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export default function AppShell({
  session,
  currentPath,
  onNavigate,
  onLogout,
  theme = 'light',
  onThemeChange,
  children,
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isCompact, setIsCompact] = useState(
    () => window.matchMedia('(max-width: 1023px)').matches,
  );
  const sidebarRef = useRef(null);
  const topbarMenuRef = useRef(null);
  const bottomMenuRef = useRef(null);
  const sidebarCloseRef = useRef(null);
  const drawerTriggerRef = useRef(null);
  const drawerOpenRef = useRef(false);
  const restoreFocusRef = useRef(false);
  const isAdmin = session.user.role === 'admin';
  const roleLabel = getRoleLabel(session.user.role);
  const initials = (session.user.name ?? roleLabel)
    .split(/\s+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase() || 'KF';

  const visibleGroups = NAV_GROUPS.filter((group) => !group.adminOnly || isAdmin).map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.adminOnly || isAdmin),
  }));

  const activeLabel = visibleGroups
    .flatMap((group) => group.items)
    .find((item) => item.path === currentPath)?.label ?? 'Dashboard';

  const mobileTabs = [
    { path: '/dashboard', label: 'Beranda', icon: 'dashboard' },
    { path: '/items', label: 'Barang', icon: 'items' },
    { path: '/receipts', label: 'Masuk', icon: 'receipts' },
    { path: '/usages', label: 'FEFO', icon: 'usages' },
  ];

  useEffect(() => {
    drawerOpenRef.current = drawerOpen;
  }, [drawerOpen]);

  useEffect(() => {
    const query = window.matchMedia('(max-width: 1023px)');
    const applyBreakpoint = () => {
      const compact = query.matches;
      setIsCompact(compact);
      if (compact) return;
      const wasOpen = drawerOpenRef.current;
      setDrawerOpen(false);
      if (wasOpen) {
        // At desktop width both the close button and the menu toggle are
        // display:none. Move focus to the visible main landmark after the
        // drawer commit removes inertness from the page.
        restoreFocusRef.current = false;
        drawerTriggerRef.current = null;
        window.setTimeout(() => {
          document.getElementById('main-content')?.focus({ preventScroll: true });
        }, 0);
      }
    };
    query.addEventListener('change', applyBreakpoint);
    window.addEventListener('resize', applyBreakpoint);
    return () => {
      query.removeEventListener('change', applyBreakpoint);
      window.removeEventListener('resize', applyBreakpoint);
    };
  }, []);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [drawerOpen]);

  const closeDrawer = useCallback((options = {}) => {
    const restoreFocus = options?.restoreFocus !== false;
    restoreFocusRef.current = restoreFocus;
    setDrawerOpen(false);
  }, []);

  const openDrawer = useCallback((source) => {
    restoreFocusRef.current = false;
    drawerTriggerRef.current = source === 'bottom' ? bottomMenuRef.current : topbarMenuRef.current;
    setDrawerOpen(true);
  }, []);

  useEffect(() => {
    if (drawerOpen || !restoreFocusRef.current) return;
    restoreFocusRef.current = false;
    const trigger = drawerTriggerRef.current;
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    else topbarMenuRef.current?.focus({ preventScroll: true });
  }, [drawerOpen]);

  useEffect(() => {
    if (!drawerOpen || !isCompact) return;
    sidebarCloseRef.current?.focus({ preventScroll: true });
  }, [drawerOpen, isCompact]);

  useEffect(() => {
    if (!drawerOpen || !isCompact) return undefined;
    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeDrawer();
        return;
      }
      if (event.key !== 'Tab') return;

      const sidebar = sidebarRef.current;
      if (!sidebar) return;
      const focusables = Array.from(sidebar.querySelectorAll(DRAWER_FOCUSABLE)).filter(
        (element) => element.getClientRects().length > 0,
      );
      if (focusables.length === 0) {
        event.preventDefault();
        sidebar.focus({ preventScroll: true });
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !sidebar.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !sidebar.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen, isCompact, closeDrawer]);

  function handleSelect(path) {
    closeDrawer({ restoreFocus: path === currentPath });
    onNavigate(path);
  }

  return (
    <div className="shell-layout">
      <a className="skip-link" href="#main-content">Lewati ke konten</a>

      {drawerOpen && (
        <div
          className="drawer-backdrop"
          onClick={closeDrawer}
          aria-hidden="true"
        />
      )}

      <aside
        ref={sidebarRef}
        id="main-navigation"
        className={`shell-sidebar${drawerOpen ? ' shell-sidebar--open' : ''}`}
        aria-label="Navigasi utama"
        aria-hidden={isCompact && !drawerOpen ? true : undefined}
        inert={isCompact && !drawerOpen ? true : undefined}
        tabIndex={-1}
      >
        <div className="sidebar-top">
          <BrandLockup size={22} />
          <button
            ref={sidebarCloseRef}
            type="button"
            className="sidebar-close"
            onClick={closeDrawer}
            aria-label="Tutup menu"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <nav className="sidebar-nav">
          {visibleGroups.map((group) => (
            <div key={group.label} className="nav-group">
              <p className="nav-group-label">{group.label}</p>
              <ul>
                {group.items.map((item) => {
                  const active = currentPath === item.path;
                  return (
                    <li key={item.path}>
                      <button
                        type="button"
                        className={`nav-link${active ? ' nav-link--active' : ''}`}
                        aria-current={active ? 'page' : undefined}
                        onClick={() => handleSelect(item.path)}
                      >
                        <Icon name={item.icon} size={18} />
                        <span>{item.label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          {onThemeChange && (
            <div className="sidebar-theme-row">
              <span className="sidebar-theme-label">Tampilan</span>
              <div
                className="theme-switch"
                role="group"
                aria-label="Pilih tema tampilan"
              >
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

          <div className="sidebar-account-row">
            <div className="sidebar-user">
              <span className="user-avatar" aria-hidden="true">{initials}</span>
              <div className="sidebar-user-meta">
                <strong>{session.user.name ?? roleLabel}</strong>
                <span className="sidebar-user-role">{roleLabel}</span>
              </div>
            </div>
            <button
              type="button"
              className="btn-sidebar-logout-icon"
              onClick={() => onLogout()}
              aria-label="Keluar akun"
              title="Keluar akun"
            >
              <Icon name="logout" size={17} />
            </button>
          </div>
        </div>
      </aside>

      <div
        className="shell-body"
        inert={isCompact && drawerOpen ? true : undefined}
      >
        <header className="shell-topbar">
          <button
            ref={topbarMenuRef}
            type="button"
            className="topbar-menu-btn"
            onClick={() => openDrawer('topbar')}
            aria-label="Buka menu navigasi"
            aria-expanded={drawerOpen}
            aria-controls="main-navigation"
          >
            <Icon name="menu" size={20} />
          </button>

          <div className="topbar-context">
            <BrandMark size={18} className="topbar-brand-mark" />
            <span className="topbar-app">KantinFlow</span>
            <span className="topbar-sep" aria-hidden="true">/</span>
            <strong>{activeLabel}</strong>
          </div>

          <div className="topbar-right">
            {onThemeChange && (
              <button
                type="button"
                className="topbar-theme-btn"
                onClick={() => onThemeChange(theme === 'dark' ? 'light' : 'dark')}
                aria-label={theme === 'dark' ? 'Beralih ke mode terang' : 'Beralih ke mode gelap'}
                title={theme === 'dark' ? 'Mode terang' : 'Mode gelap'}
              >
                <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
              </button>
            )}
            <span className={`role-pill role-pill--${isAdmin ? 'admin' : 'petugas'}`}>
              {roleLabel}
            </span>
            <span className="topbar-avatar" aria-hidden="true">{initials}</span>
          </div>
        </header>

        <main className="shell-content" id="main-content" tabIndex={-1}>
          {children}
        </main>
      </div>

      <nav
        className="mobile-bottom-nav"
        aria-label="Navigasi cepat mobile"
        inert={isCompact && drawerOpen ? true : undefined}
      >
        {mobileTabs.map((tab) => {
          const active = currentPath === tab.path;
          return (
            <button
              key={tab.path}
              type="button"
              className={`bottom-nav-btn${active ? ' bottom-nav-btn--active' : ''}`}
              aria-current={active ? 'page' : undefined}
              onClick={() => handleSelect(tab.path)}
            >
              <Icon name={tab.icon} size={18} />
              <span>{tab.label}</span>
            </button>
          );
        })}
        <button
          ref={bottomMenuRef}
          type="button"
          className="bottom-nav-btn"
          onClick={() => openDrawer('bottom')}
          aria-label="Buka menu navigasi"
          aria-expanded={drawerOpen}
          aria-controls="main-navigation"
        >
          <Icon name="more" size={18} />
          <span>Menu</span>
        </button>
      </nav>
    </div>
  );
}
