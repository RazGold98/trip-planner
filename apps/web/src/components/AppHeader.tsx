import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { API_BASE } from '../config';
import { formatErrorMessage } from '../utils/errors';
import { avatarInitials, navStateFor } from '../utils/nav';
import {
  CloseIcon,
  HomeIcon,
  LogoutIcon,
  MapPinIcon,
  MenuIcon,
  PlusIcon,
  UserIcon,
} from './icons/Icons';
import './AppHeader.css';

type Me = { id: string; email: string };

type State =
  { status: 'loading' } | { status: 'ready'; me: Me } | { status: 'error'; message: string };

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';
/** Below this width the sidebar is a drawer (keep in sync with AppHeader.css). */
const DRAWER_QUERY = '(max-width: 900px)';

/**
 * Navigation for logged-in pages. Desktop: a slim white icon rail on the right (RTL start
 * side) with the logo, the home page, a new trip and the current trip, and the account
 * avatar (its menu has the email and logout). Below 900px the same element is a drawer
 * opened from a slim top bar, with full labels, the email and logout.
 */
export function AppHeader() {
  const { token, logout } = useAuth();
  const { pathname } = useLocation();
  const nav = navStateFor(pathname);
  const [state, setState] = useState<State>({ status: 'loading' });
  const [open, setOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();

    async function loadMe() {
      try {
        const res = await fetch(`${API_BASE}/me`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });

        if (res.status === 401) {
          // Token expired or invalid: clearing it sends ProtectedRoute back to /login.
          logout();
          return;
        }
        if (!res.ok) {
          throw new Error(`שגיאה בטעינת המשתמש (${res.status})`);
        }

        const me = (await res.json()) as Me;
        setState({ status: 'ready', me });
      } catch (err) {
        if (controller.signal.aborted) return;
        setState({ status: 'error', message: formatErrorMessage(err, 'שגיאה בטעינת המשתמש') });
      }
    }

    void loadMe();
    return () => controller.abort();
  }, [token, logout]);

  // Drawer open: focus moves in, Escape closes, the page behind does not scroll;
  // on close, focus returns to the menu button.
  useEffect(() => {
    if (!open) return;
    const menuButton = menuButtonRef.current;
    sidebarRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    // Back to desktop width while open: just close.
    const media = window.matchMedia(DRAWER_QUERY);
    const onMedia = () => {
      if (!media.matches) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    media.addEventListener('change', onMedia);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener('keydown', onKey);
      media.removeEventListener('change', onMedia);
      menuButton?.focus();
    };
  }, [open]);

  /** Focus trap inside the open drawer. */
  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (!open || event.key !== 'Tab' || !sidebarRef.current) return;
    const items = Array.from(sidebarRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const close = () => setOpen(false);

  return (
    <>
      {/* Mobile only: slim top bar with the menu button. */}
      <header className="app-topbar" dir="rtl">
        <button
          ref={menuButtonRef}
          type="button"
          className="app-topbar-menu"
          aria-label="פתיחת התפריט"
          aria-expanded={open}
          aria-controls="app-sidebar"
          onClick={() => setOpen(true)}
        >
          <MenuIcon size={22} />
        </button>
        <Link to="/" className="app-topbar-brand" aria-label="Trip Planner – הטיולים שלי">
          <span className="app-wordmark" dir="ltr" translate="no">
            Trip Planner
          </span>
        </Link>
      </header>

      {open && <div className="app-sidebar-overlay" onClick={close} aria-hidden="true" />}

      <aside
        id="app-sidebar"
        ref={sidebarRef}
        className={`app-sidebar${open ? ' is-open' : ''}`}
        dir="rtl"
        aria-label="תפריט"
        onKeyDown={handleKeyDown}
      >
        <div className="app-sidebar-top">
          <Link
            to="/"
            className="app-sidebar-brand"
            aria-label="Trip Planner – הטיולים שלי"
            onClick={close}
          >
            <span className="app-rail-logo" aria-hidden="true">
              <MapPinIcon size={20} />
            </span>
            <span className="app-sidebar-title app-wordmark" dir="ltr" translate="no">
              Trip Planner
            </span>
          </Link>
          <button
            type="button"
            className="app-sidebar-close"
            aria-label="סגירת התפריט"
            onClick={close}
          >
            <CloseIcon size={20} />
          </button>
        </div>

        <nav className="app-sidebar-nav" aria-label="ניווט ראשי">
          <NavItem
            to="/"
            icon={<HomeIcon size={20} />}
            current={nav.active === 'home'}
            short="הטיולים"
            onClick={close}
          >
            הטיולים שלי
          </NavItem>
          <NavItem
            to="/trips/new"
            icon={<PlusIcon size={20} />}
            current={nav.active === 'new'}
            short="טיול חדש"
            onClick={close}
          >
            טיול חדש
          </NavItem>
          {nav.tripId && (
            <NavItem
              to={`/trips/${encodeURIComponent(nav.tripId)}`}
              icon={<MapPinIcon size={20} />}
              current={nav.active === 'trip'}
              short="הנוכחי"
              onClick={close}
            >
              הטיול הנוכחי
            </NavItem>
          )}
        </nav>

        {/* Desktop rail: the avatar opens a menu with the email and logout. */}
        <AccountMenu email={state.status === 'ready' ? state.me.email : null} onLogout={logout} />

        <div className="app-sidebar-user">
          {state.status === 'loading' && (
            <span className="app-sidebar-chip" role="status">
              <span className="skeleton skeleton-line app-sidebar-skeleton" />
              <span className="sr-only">טוען…</span>
            </span>
          )}

          {state.status === 'ready' && (
            <span className="app-sidebar-chip">
              <span className="app-sidebar-avatar">
                <UserIcon size={16} />
              </span>
              <span className="app-sidebar-chip-text">
                מחובר כ־
                <bdi className="app-sidebar-email" dir="ltr">
                  {state.me.email}
                </bdi>
              </span>
            </span>
          )}

          {state.status === 'error' && (
            <span className="app-sidebar-error" role="alert">
              {state.message}
            </span>
          )}

          <button type="button" className="app-sidebar-logout" onClick={logout}>
            <LogoutIcon size={18} />
            התנתק
          </button>
        </div>
      </aside>
    </>
  );
}

/** A link: the full label in the drawer, a short one under the icon on the rail. */
function NavItem({
  to,
  icon,
  current,
  short,
  onClick,
  children,
}: {
  to: string;
  icon: ReactNode;
  current: boolean;
  short: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      className={`app-sidebar-link${current ? ' is-current' : ''}`}
      aria-current={current ? 'page' : undefined}
      onClick={onClick}
    >
      <span className="app-sidebar-link-icon">{icon}</span>
      <span className="app-nav-long">{children}</span>
      <span className="app-nav-short">{short}</span>
    </Link>
  );
}

/** The rail's avatar (initials) and its menu: the signed-in email and "התנתק". */
function AccountMenu({ email, onLogout }: { email: string | null; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  function closeAndFocus() {
    setOpen(false);
    buttonRef.current?.focus();
  }

  return (
    <div
      ref={rootRef}
      className="app-rail-account"
      onKeyDown={(event) => {
        if (open && (event.key === 'Escape' || event.key === 'Tab')) {
          if (event.key === 'Escape') event.preventDefault();
          closeAndFocus();
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className="app-rail-avatar"
        aria-label={email ? `החשבון: ${email}` : 'החשבון'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        {email ? avatarInitials(email) : <UserIcon size={18} />}
      </button>
      {open && (
        <div id={menuId} className="app-rail-menu" role="menu" aria-label="החשבון">
          {email && (
            <p className="app-rail-menu-email" role="none">
              מחובר כ־
              <bdi dir="ltr">{email}</bdi>
            </p>
          )}
          <button type="button" role="menuitem" className="app-rail-menu-item" onClick={onLogout}>
            <LogoutIcon size={18} />
            התנתק
          </button>
        </div>
      )}
    </div>
  );
}
