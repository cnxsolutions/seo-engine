'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import {
  ChevronRight,
  Clock,
  House,
  Menu,
  Plus,
  Radar,
  SlidersHorizontal,
  X,
  type LucideIcon,
} from 'lucide-react'
import { SHELL_TEXT } from '@/lib/console-labels'
import { LEADS_TEXT } from '@/lib/leads/labels'
import { BrandLockup } from './BrandMark'
import { siteIdFromPathname } from './site-tabs'

// ─── Navigation model ────────────────────────────────────────────────────────
//
// The rail says only WHERE to go (U2, docs/cadrage-ux.md § 2): the home page with
// the count of what waits for the operator, prospecting, one entry per active
// site, the hours of the tasks, the settings. The tabs of a site are in its own page and nowhere else:
// repeated here, they made nine links of the site being viewed, twice on the
// screen. The clients' requests are lines of « À faire ».
//
// The old addresses still resolve: into the tab of the site they name, or to the
// home page (app/(dashboard)/old-screen.ts).
//
// This component never reads the database: the layout (a server component)
// hands it the site list and the environment, and it re-reads the public
// `/api/sites` route on navigation because App Router keeps a layout mounted
// across client navigations — the list computed when the tab opened would
// still miss the site the operator just created.

export interface SidebarSite {
  id: string
  name: string
}

export interface SidebarEnvironment {
  /** « Production » or « Développement » — decided server-side from NODE_ENV. */
  label: string
  /** The host the request came in on, read from the request headers. */
  host: string | null
}

interface ToolLinkModel {
  href: string
  icon: LucideIcon
  label: string
}

const HOME: ToolLinkModel = { href: '/dashboard', icon: House, label: 'Accueil' }
const LEADS: ToolLinkModel = { href: '/leads', icon: Radar, label: LEADS_TEXT.navLabel }
const SCHEDULE: ToolLinkModel = { href: '/horaires', icon: Clock, label: 'Horaires' }
const SETTINGS: ToolLinkModel = { href: '/parametres', icon: SlidersHorizontal, label: 'Paramètres' }

/** Sent by a screen that did something on the spot: the count is read again. */
export const TODO_CHANGED = 'todo-changed'

// ─── Site list ───────────────────────────────────────────────────────────────

/**
 * Starts from what the server rendered, then re-reads on every navigation and
 * on window focus — the moment the list goes stale is right after saving a
 * site, and a failed read keeps the last good list rather than blanking it.
 */
function useSiteList(initial: SidebarSite[], pathname: string): SidebarSite[] {
  const [sites, setSites] = useState(initial)

  useEffect(() => {
    const controller = new AbortController()

    const load = () => {
      fetch('/api/sites', { cache: 'no-store', signal: controller.signal })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (!data || !Array.isArray(data.sites)) return
          setSites(
            (data.sites as Array<{ id: string; name: string; is_active: boolean }>)
              .filter((site) => site.is_active)
              .map((site) => ({ id: site.id, name: site.name }))
              .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
          )
        })
        .catch(() => undefined)
    }

    load()
    window.addEventListener('focus', load)
    return () => {
      controller.abort()
      window.removeEventListener('focus', load)
    }
    // `pathname` is a trigger, not an input: the effect reads none of it, it
    // just has to run again once the operator has moved.
  }, [pathname])

  return sites
}

/**
 * How many things wait for the operator, read like the sites: on every
 * navigation, on focus, and when a screen says so. Nothing is shown before the
 * first answer, and a failed read keeps the last count: a zero would claim there
 * is nothing to do.
 */
function useTodoCount(pathname: string): number | null {
  const [count, setCount] = useState<number | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const load = () => {
      fetch('/api/accueil/compteur', { cache: 'no-store', signal: controller.signal })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (data && typeof data.todo === 'number') setCount(data.todo)
        })
        .catch(() => undefined)
    }
    load()
    window.addEventListener('focus', load)
    window.addEventListener(TODO_CHANGED, load)
    return () => {
      controller.abort()
      window.removeEventListener('focus', load)
      window.removeEventListener(TODO_CHANGED, load)
    }
  }, [pathname])

  return count
}

/**
 * Under 1 024 px the rail is a drawer (UX-5): it used to keep its 248 px and
 * crush every screen to a column of single words.
 *
 * Open is remembered WITH the path it was opened on, so any navigation — a
 * link in the drawer, the back button — closes it without an effect having to
 * reset state. While open: the page does not scroll, Escape closes, Tab stays
 * in the drawer; focus goes into it, then back to the button that opened it.
 */
interface DrawerRefs {
  toggleRef: React.RefObject<HTMLButtonElement | null>
  closeRef: React.RefObject<HTMLButtonElement | null>
  drawerRef: React.RefObject<HTMLElement | null>
}

function useDrawer(pathname: string, { toggleRef, closeRef, drawerRef }: DrawerRefs) {
  const [openAt, setOpenAt] = useState<string | null>(null)
  const open = openAt === pathname
  const wasOpen = useRef(false)

  // Growing past the breakpoint turns the drawer back into the rail.
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 1024px)')
    const onChange = () => {
      if (wide.matches) setOpenAt(null)
    }
    wide.addEventListener('change', onChange)
    return () => wide.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    document.documentElement.classList.toggle('rail-open', open)
    if (!open) {
      if (wasOpen.current) toggleRef.current?.focus()
      wasOpen.current = false
      return
    }

    wasOpen.current = true
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenAt(null)
        return
      }
      if (event.key !== 'Tab' || !drawerRef.current) return
      const focusable = drawerRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, toggleRef, closeRef, drawerRef])

  return {
    open,
    openDrawer: () => setOpenAt(pathname),
    closeDrawer: () => setOpenAt(null),
  }
}

// ─── Component ───────────────────────────────────────────────────────────────

export function Sidebar({ sites: initialSites, environment }: { sites: SidebarSite[]; environment: SidebarEnvironment }) {
  const pathname = usePathname()
  const sites = useSiteList(initialSites, pathname)
  const todoCount = useTodoCount(pathname)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const drawerRef = useRef<HTMLElement>(null)
  const { open: drawerOpen, openDrawer, closeDrawer } = useDrawer(pathname, { toggleRef, closeRef, drawerRef })

  /** One row lights up at a time; a site's own pages light up its entry. */
  const isActive = (href: string): boolean => pathname === href || pathname.startsWith(`${href}/`)

  const currentSiteId = siteIdFromPathname(pathname)
  const activeSiteId = sites.find((site) => site.id === currentSiteId)?.id

  return (
    <>
    {/* Below 1 024 px only (globals.css): the bar that opens the drawer. */}
    <div className="topbar">
      <button
        ref={toggleRef}
        type="button"
        className="topbar__menu"
        aria-label={SHELL_TEXT.openMenu}
        aria-expanded={drawerOpen}
        aria-controls="rail"
        onClick={openDrawer}
      >
        <Menu size={20} aria-hidden="true" />
      </button>
      <Link href="/dashboard" className="topbar__brand" aria-label={SHELL_TEXT.home}>
        <BrandLockup />
      </Link>
      {todoCount !== null && todoCount > 0 && (
        <Link href="/dashboard" className="topbar__count nav-count" aria-label={SHELL_TEXT.todoCount(todoCount)}>{todoCount}</Link>
      )}
    </div>

    <aside
      id="rail"
      ref={drawerRef}
      className={`sidebar${drawerOpen ? ' sidebar--open' : ''}`}
      {...(drawerOpen ? { role: 'dialog', 'aria-modal': true, 'aria-label': SHELL_TEXT.navigation } : {})}
    >
      <Link href="/dashboard" className="sidebar-logo" aria-label={SHELL_TEXT.home}>
        <BrandLockup />
      </Link>
      <button ref={closeRef} type="button" className="sidebar__close" aria-label={SHELL_TEXT.closeMenu} onClick={closeDrawer}>
        <X size={20} aria-hidden="true" />
      </button>

      <nav aria-label="Navigation principale" className="sidebar__nav">
        <div className="sidebar__spacer" />
        <ToolLink {...HOME} active={isActive(HOME.href)} count={todoCount} />
        <ToolLink {...LEADS} active={isActive(LEADS.href)} />

        <p id="nav-sites-label" className="nav-section-label">Vos sites</p>
        {sites.length > 0 && (
          <ul className="nav-sites" aria-labelledby="nav-sites-label">
            {sites.map((site) => {
              const active = site.id === activeSiteId
              return (
                <li key={site.id}>
                  <Link
                    href={`/sites/${site.id}/sujets`}
                    className={`nav-item nav-item--site ${active ? 'active' : ''}`}
                    title={site.name}
                    aria-current={active ? 'page' : undefined}
                  >
                    <span className="nav-item__dot" aria-hidden="true" />
                    <span className="truncate nav-item__label nav-item__label--shrink">{site.name}</span>
                    {active && <ChevronRight size={14} className="nav-item__chevron" aria-hidden="true" />}
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
        <Link href="/sites/new" className={`nav-item nav-item--site ${pathname === '/sites/new' ? 'active' : ''}`} aria-current={pathname === '/sites/new' ? 'page' : undefined}>
          <Plus size={17} strokeWidth={1.8} aria-hidden="true" />
          <span className="nav-item__label">Ajouter un site</span>
        </Link>
      </nav>

      <div className="sidebar__settings">
        <ToolLink {...SCHEDULE} active={isActive(SCHEDULE.href)} />
        <ToolLink {...SETTINGS} active={isActive(SETTINGS.href)} />
      </div>

      {/* Which deployment this tab is talking to. It replaces a hard-coded
          « Admin / Mode local » that read the same in production, where
          publishing is for real. */}
      <div className="sidebar-env">
        <span className={`sidebar-env__dot ${environment.label === 'Production' ? 'sidebar-env__dot--prod' : ''}`} aria-hidden="true" />
        <div className="sidebar-env__text">
          <div className="sidebar-env__label">{environment.label}</div>
          {environment.host && <div className="meta truncate" title={environment.host}>{environment.host}</div>}
        </div>
      </div>
    </aside>
    {/* The rest of the page, dimmed: a click on it closes the drawer (Escape and the close button do too). */}
    <div className={`rail-scrim${drawerOpen ? ' rail-scrim--open' : ''}`} aria-hidden="true" onClick={closeDrawer} />
    </>
  )
}

// ─── Rows ────────────────────────────────────────────────────────────────────

function ToolLink({
  href, icon: Icon, label, active, count,
}: ToolLinkModel & { active: boolean; count?: number | null }) {
  return (
    <Link href={href} className={`nav-item ${active ? 'active' : ''}`} aria-current={active ? 'page' : undefined}>
      <Icon size={17} strokeWidth={active ? 2.2 : 1.8} />
      <span className="nav-item__label">{label}</span>
      {count != null && count > 0 && (
        <span className="nav-count">
          <span aria-hidden="true">{count}</span>
          <span className="sr-only">{SHELL_TEXT.todoCount(count)}</span>
        </span>
      )}
      {active && <ChevronRight size={14} className="nav-item__chevron" />}
    </Link>
  )
}
