import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { firebaseConfigured } from '../data/config'
import { useStore } from '../data/store'
import { useT } from '../i18n'
import { Avatar } from './components/Avatar'
import { Icon, type IconName } from './components/Icon'
import { ImportBanner } from './components/ImportBanner'

export function Layout() {
  const user = useStore((s) => s.user)
  const settings = useStore((s) => s.settings)
  const loading = useStore((s) => s.loading)
  const t = useT()
  const [open, setOpen] = useState(false)
  const location = useLocation()
  const main = useRef<HTMLElement>(null)
  // The shared view is also shown on a wall or a TV, so it uses the whole width.
  // A page that marks itself with `data-wide`, such as the online table, gets most of a wide screen and exactly its height.
  const width = location.pathname.startsWith('/s/') ? 'max-w-none' : 'max-w-3xl wall:group-has-[[data-wide]]/app:max-w-[120rem]'

  const pages: { to: string; label: string; icon: IconName }[] = [
    { to: '/', label: t.nav.game, icon: 'score' },
    ...(firebaseConfigured ? [{ to: '/online', label: t.nav.online, icon: 'globe' as const }] : []),
    { to: '/history', label: t.nav.history, icon: 'history' },
    { to: '/players', label: t.nav.players, icon: 'players' },
    { to: '/rules', label: t.nav.rules, icon: 'rules' },
  ]
  const settingsPage = { to: '/settings', label: t.nav.settings, icon: 'settings' as const }

  // Close the menu whenever the page changes.
  useEffect(() => setOpen(false), [location])

  // Name the page in the tab title, so tabs and screen readers can tell pages apart.
  const section = [...pages, settingsPage, { to: '/lobby', label: t.nav.online }].find((p) => p.to !== '/' && location.pathname.startsWith(p.to))
  useEffect(() => {
    document.title = section ? `${section.label} · Gursch` : 'Gursch'
  }, [section?.label])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <div className="group/app flex h-full flex-col">
      <a
        href="#main"
        onClick={(e) => {
          // Move focus without changing the address, which the router owns.
          e.preventDefault()
          main.current?.focus()
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-30 focus:rounded-lg focus:bg-accent focus:px-3 focus:py-2 focus:text-accent-text"
      >
        {t.nav.skip}
      </a>
      <header className="relative z-20 border-b border-line bg-surface">
        <div className={`mx-auto flex h-12 ${width} items-center gap-2 px-4`}>
          <div className="flex flex-1">
            <NavLink to="/" className="flex items-center gap-2 text-lg font-bold">
              <img src="/favicon.svg" alt="" width={30} height={30} />
              Gursch
            </NavLink>
          </div>

          {/* Desktop: links in the header. The icons need more room than the narrowest of these screens has. */}
          <nav className="hidden items-center gap-1 sm:flex">
            {pages.map((p) => (
              <NavLink
                key={p.to}
                to={p.to}
                end={p.to === '/'}
                className={({ isActive }) => `flex items-center gap-1.5 rounded-md px-2 py-2 text-sm font-medium whitespace-nowrap md:px-1.5 ${isActive ? 'text-accent' : 'text-muted'}`}
              >
                <Icon name={p.icon} size={18} className="hidden md:block" />
                {p.label}
              </NavLink>
            ))}
            <NavLink
              to="/settings"
              aria-label={t.nav.settings}
              className={({ isActive }) => `ml-1 flex items-center gap-1.5 px-1 text-sm font-medium ${isActive ? 'text-accent' : 'text-muted'}`}
            >
              {user ? <Avatar name={settings.displayName ?? ''} avatar={settings.avatar} size={30} /> : (
                <>
                  <Icon name="settings" size={18} className="hidden md:block" />
                  {t.nav.settings}
                </>
              )}
            </NavLink>
          </nav>

          {/* Mobile: one menu button. */}
          <button
            className="-mr-2 flex h-11 w-11 items-center justify-center rounded-lg sm:hidden"
            aria-label={open ? t.nav.closeMenu : t.nav.openMenu}
            aria-expanded={open}
            aria-controls="menu"
            onClick={() => setOpen(!open)}
          >
            <svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              {open ? <path d="M5 5l12 12M17 5L5 17" /> : <path d="M3 6h16M3 11h16M3 16h16" />}
            </svg>
          </button>
        </div>

        {open && (
          <nav id="menu" className="absolute inset-x-0 top-full border-b border-line bg-surface shadow-lg sm:hidden">
            {[...pages, settingsPage].map((p) => (
              <NavLink
                key={p.to}
                to={p.to}
                end={p.to === '/'}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  `flex h-13 items-center gap-3 border-t border-line px-4 text-base font-medium ${isActive ? 'text-accent' : ''}`
                }
              >
                <Icon name={p.icon} />
                {p.label}
              </NavLink>
            ))}
          </nav>
        )}
      </header>

      {/* Tapping outside closes the menu. Keyboard users have the menu button and Escape. */}
      {open && <div className="fixed inset-0 z-10 bg-black/30 sm:hidden" aria-hidden onClick={() => setOpen(false)} />}

      <main
        id="main"
        ref={main}
        tabIndex={-1}
        // `relative` so that text only for screen readers, placed absolutely, scrolls in here and not with the whole window.
        className="relative flex-1 overflow-y-auto outline-none"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className={`mx-auto flex min-h-full ${width} flex-col px-4 py-5 wall:group-has-[[data-wide]]/app:h-full`}>
          {loading ? (
            <p className="text-muted" role="status">
              {t.nav.loading}
            </p>
          ) : (
            <>
              <ImportBanner />
              <Outlet />
            </>
          )}
        </div>
      </main>
    </div>
  )
}
