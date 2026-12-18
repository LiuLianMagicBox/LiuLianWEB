import { t, useLocale } from './lib/i18n.mjs';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { NavBar } from './components/NavBar.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { NotFoundPage } from './pages/NotFoundPage.jsx';
import { TermsPage } from './pages/TermsPage.jsx';
import { LanguageSelect } from './components/LanguageSelect.jsx';
import { Brand, Icon } from './components/Icon.jsx';

// Small screens that every visitor may need stay in the main bundle. The heavy
// authenticated screens (admin, remote desktop, Chromium, file browser) are
// code-split so the login and public share pages do not download them.
export const PAGE_LOADERS = Object.freeze({
  mail: () => import('./pages/MailPage.jsx').then(module => ({ default: module.MailPage })),
  dashboard: () => import('./pages/DashboardPage.jsx').then(module => ({ default: module.DashboardPage })),
  account: () => import('./pages/AccountPage.jsx').then(module => ({ default: module.AccountPage })),
  roller: () => import('./pages/RollerPage.jsx').then(module => ({ default: module.RollerPage })),
  events: () => import('./pages/EventsPage.jsx').then(module => ({ default: module.EventsPage })),
  'guild-manager': () => import('./pages/GuildManagerPage.jsx').then(module => ({ default: module.GuildManagerPage })),
  admin: () => import('./pages/AdminPage.jsx').then(module => ({ default: module.AdminPage })),
  remote: () => import('./pages/RemotePage.jsx').then(module => ({ default: module.RemotePage })),
  chromium: () => import('./pages/ChromiumPage.jsx').then(module => ({ default: module.ChromiumPage })),
  'vless-tunnel': () => import('./pages/VlessTunnelPage.jsx').then(module => ({ default: module.VlessTunnelPage })),
  files: () => import('./pages/FilesPage.jsx').then(module => ({ default: module.FilesPage })),
  share: () => import('./pages/SharePage.jsx').then(module => ({ default: module.SharePage })),
});

export const STATIC_PAGE_COMPONENTS = Object.freeze({
  login: LoginPage,
  terms: TermsPage,
});

export const PAGE_COMPONENTS = Object.freeze({
  ...STATIC_PAGE_COMPONENTS,
  ...Object.fromEntries(
    Object.entries(PAGE_LOADERS).map(([page, load]) => [page, lazy(load)]),
  ),
});

// Pages that keep the shared navigation. Login, terms, the public share page and
// the 404 page are standalone screens, matching the previous markup.
export const PAGES_WITH_NAV = new Set([
  'mail',
  'dashboard',
  'account',
  'roller',
  'events',
  'guild-manager',
  'admin',
  'remote',
  'chromium',
  'vless-tunnel',
  'files',
]);

// Shown in the app frame's top bar, mirroring the sidebar entry that is open.
export const PAGE_TITLES = Object.freeze({
  mail: 'Mail',
  dashboard: 'Workspace',
  account: 'Account settings',
  roller: 'R6 Roller',
  events: 'R6 Events',
  'guild-manager': 'Discord servers',
  admin: 'Admin panel',
  remote: 'Remote workspace',
  chromium: 'Chromium',
  'vless-tunnel': 'VLESS Tunnel',
  files: 'Files & folders',
});

function PageFallback() {
  useLocale();
  return (
    <div className="page-loading" role="status" aria-live="polite">
      <span className="page-loading-spinner" aria-hidden="true" />
      <span>{t("Loading page…")}</span>
    </div>
  );
}

const NAV_COLLAPSED_KEY = 'liulianbot.nav-collapsed';

export function App({ page = globalThis.document?.body?.dataset.page } = {}) {
  const locale = useLocale();
  const Page = PAGE_COMPONENTS[page] || NotFoundPage;
  const withNav = PAGES_WITH_NAV.has(page);

  useEffect(() => {
    document.documentElement.lang = locale;
    const title = PAGE_TITLES[page] || ({ login: 'Login', terms: 'Terms of Service and Privacy Policy', share: 'File sharing' })[page] || 'Page not found';
    document.title = `LiuLianBot - ${t(title)}`;
  }, [locale, page]);

  // `navOpen` drives the drawer on narrow screens, `navCollapsed` the icon rail
  // that the sidebar toggle switches to on wide screens.
  const [navOpen, setNavOpen] = useState(false);
  const [navCollapsed, setNavCollapsed] = useState(() => {
    try {
      return globalThis.localStorage?.getItem(NAV_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const navToggleRef = useRef(null);
  const closeNav = useCallback(() => setNavOpen(false), []);
  const toggleCollapsed = useCallback(() => {
    setNavCollapsed(value => {
      const next = !value;
      try {
        globalThis.localStorage?.setItem(NAV_COLLAPSED_KEY, String(next));
      } catch {
        // Private browsing and blocked storage should not affect navigation.
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!withNav) return undefined;
    const media = globalThis.matchMedia?.('(max-width: 1080px)');
    if (!media) return undefined;
    const closeOnDesktop = () => {
      if (!media.matches) closeNav();
    };
    closeOnDesktop();
    if (typeof media.addEventListener === 'function') media.addEventListener('change', closeOnDesktop);
    else media.addListener?.(closeOnDesktop);
    return () => {
      if (typeof media.removeEventListener === 'function') media.removeEventListener('change', closeOnDesktop);
      else media.removeListener?.(closeOnDesktop);
    };
  }, [closeNav, withNav]);

  const previousNavOpen = useRef(false);
  useEffect(() => {
    const wasOpen = previousNavOpen.current;
    previousNavOpen.current = navOpen;
    if (!wasOpen || navOpen) return undefined;
    const restore = () => {
      // A viewport resize closes the drawer too, but the mobile toggle is
      // hidden on desktop. Keep focus on the now-visible sidebar in that case.
      const media = globalThis.matchMedia?.('(max-width: 1080px)');
      if (media && !media.matches) return;
      navToggleRef.current?.focus();
    };
    if (typeof globalThis.requestAnimationFrame === 'function') {
      const frame = globalThis.requestAnimationFrame(restore);
      return () => globalThis.cancelAnimationFrame?.(frame);
    }
    restore();
    return undefined;
  }, [navOpen]);

  useEffect(() => {
    if (!navOpen) return undefined;

    const onKeyDown = event => {
      if (event.key !== 'Escape') return;
      closeNav();
    };
    document.addEventListener('keydown', onKeyDown);

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [closeNav, navOpen]);

  const content = (
    <Suspense fallback={<PageFallback />}>
      <Page />
    </Suspense>
  );

  const footer = (
    <footer className="legal-footer">
      <a href="/terms.html">{t('Terms of Service and User Agreement')}</a>
      <span>{t('Governing law and courts: Hong Kong SAR')}</span>
    </footer>
  );

  if (!withNav) {
    return (
      <div className="standalone-shell">
        <header className="standalone-head"><Brand /><LanguageSelect /></header>
        <ErrorBoundary>{content}</ErrorBoundary>
        {footer}
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <div
        className="app-shell"
        data-nav-open={navOpen ? 'true' : 'false'}
        data-nav-collapsed={navCollapsed ? 'true' : 'false'}
      >
        <NavBar
          collapsed={navCollapsed}
          mobileOpen={navOpen}
          onNavigate={closeNav}
          onToggleCollapse={toggleCollapsed}
        />

        {navOpen && (
          <button
            className="nav-backdrop"
            type="button"
            aria-label={t("Close navigation")}
            onClick={closeNav}
          />
        )}

        <div className="app-main">
          <header className="topbar">
            <button
              ref={navToggleRef}
              className="topbar-toggle"
              type="button"
              aria-expanded={navOpen}
              aria-controls="siteNav"
              aria-label={navOpen ? t("Close navigation") : t("Open navigation")}
              onClick={() => setNavOpen(open => !open)}
            >
              <Icon name="menu" size={20} />
              <span className="sr-only">{t("Toggle navigation")}</span>
            </button>
            <a className="topbar-root" href="/index.html" aria-label={t("Home")}>~</a>
            <span className="topbar-slash" aria-hidden="true">/</span>
            <p className="topbar-title">{t(PAGE_TITLES[page] || 'LiuLianBot')}</p>
            <LanguageSelect />
          </header>

          {content}
          {footer}
        </div>
      </div>
    </ErrorBoundary>
  );
}
