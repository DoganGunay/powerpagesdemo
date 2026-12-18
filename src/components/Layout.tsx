import { useEffect, type ReactNode } from 'react'
import { NavLink, Link, useLocation } from 'react-router-dom'
import { Icon } from './Icon'
import {
  displayName,
  getCurrentUser,
  getDemoRol,
  initials,
  isInformatiebeheerder,
  isPowerPages,
  login,
  logout,
  setDemoRol,
  type DemoRol,
} from '../services/auth'
import { resetDemoData } from '../services/aanvraagService'

function DemoBar() {
  if (isPowerPages()) return null
  return (
    <div className="demo-bar" role="region" aria-label="Demo-instellingen">
      <div className="container-wide">
        <strong>Demo-modus</strong>
        <span>Lokale data, geen verbinding met Dataverse.</span>
        <span className="spacer" />
        <label htmlFor="demo-rol">Bekijk als</label>
        <select id="demo-rol" value={getDemoRol()} onChange={(e) => setDemoRol(e.target.value as DemoRol)}>
          <option value="medewerker">Medewerker (Lotte)</option>
          <option value="beheerder">Informatiebeheerder (Mehmet)</option>
          <option value="uitgelogd">Niet aangemeld</option>
        </select>
        <button type="button" onClick={resetDemoData}>Voorbeelddata herstellen</button>
      </div>
    </div>
  )
}

/** Paginatitel per route. Power Pages kent de SPA-routes niet en zet anders "Page Not Found" in de titel. */
function paginaTitel(pad: string): string {
  if (pad === '/aanvragen/nieuw') return 'Nieuwe aanvraag'
  if (pad === '/aanvragen') return 'Mijn aanvragen'
  if (pad.startsWith('/aanvragen/')) return 'Aanvraag'
  if (pad === '/beheer') return 'Aanvragen beoordelen'
  if (pad === '/vrijgegeven') return 'Teams'
  if (pad === '/teams') return 'Mijn teams'
  if (pad.startsWith('/teambeheer')) return 'Teambeheer'
  if (pad === '/instellingen') return 'Instellingen'
  return 'Start'
}

export default function Layout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  useEffect(() => {
    document.title = `${paginaTitel(pathname)} · Teams Aanvragen`
  }, [pathname])
  const user = getCurrentUser()
  const beheerder = isInformatiebeheerder(user)

  return (
    <>
      <a href="#main" className="sr-only">Naar inhoud</a>
      <DemoBar />
      <header className="site-header">
        <div className="container-wide">
          <Link to="/" className="brand" aria-label="Teams Aanvragen, naar start">
            <span className="brand-mark"><Icon name="teams" size={20} /></span>
            <span className="brand-name">
              Teams Aanvragen
              <small>Informatiebeheer</small>
            </span>
          </Link>
          <nav className="main-nav" aria-label="Hoofdmenu">
            <NavLink to="/" end>Start</NavLink>
            {user && <NavLink to="/aanvragen/nieuw">Nieuwe aanvraag</NavLink>}
            {user && <NavLink to="/aanvragen" end>Mijn aanvragen</NavLink>}
            {user && <NavLink to="/teams">Mijn teams</NavLink>}
            {beheerder && <NavLink to="/beheer">Beoordelen</NavLink>}
            {beheerder && <NavLink to="/teambeheer">Teambeheer</NavLink>}
            {beheerder && <NavLink to="/instellingen">Instellingen</NavLink>}
          </nav>
          <span className="spacer" />
          {user ? (
            <div className="user-chip">
              <span className="avatar" aria-hidden="true">{initials(displayName(user))}</span>
              <span className="who">
                {displayName(user)}
                <small>{beheerder ? 'Informatiebeheerder' : 'Medewerker'}</small>
              </span>
              <button className="btn btn-ghost btn-sm" onClick={logout} title="Afmelden">
                <Icon name="logout" size={16} />
                <span className="sr-only">Afmelden</span>
              </button>
            </div>
          ) : (
            <button className="btn btn-primary btn-sm" onClick={() => login()}>Aanmelden</button>
          )}
        </div>
      </header>
      <main id="main">{children}</main>
    </>
  )
}
