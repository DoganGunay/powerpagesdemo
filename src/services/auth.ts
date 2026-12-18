// Authenticatie via Power Pages met Microsoft Entra ID (werknemers-tenant).
// Power Pages maakt bij het aanmaken van de site automatisch de Entra ID-provider aan
// (Authentication/OpenIdConnect/AzureAD/*). De SPA hoeft alleen een form POST te doen naar
// /Account/Login/ExternalLogin met provider https://login.windows.net/{tenantId}/.

export const ROL_INFORMATIEBEHEERDER = 'Informatiebeheerder'

export interface PortalUser {
  userName: string
  firstName?: string
  lastName?: string
  email?: string
  contactId?: string
  userRoles?: string[]
}

interface PortalGlobal {
  User?: PortalUser
  tenant?: string
}

declare global {
  interface Window {
    Microsoft?: { Dynamic365?: { Portal?: PortalGlobal } }
  }
}

/** True wanneer de app binnen een Power Pages-site draait (en niet op de lokale dev server). */
export const isPowerPages = (): boolean => Boolean(window.Microsoft?.Dynamic365?.Portal)

// ── Demo-modus (lokaal, zonder Power Pages) ─────────────────────────────────

const DEMO_KEY = 'demo-gebruiker'

const DEMO_GEBRUIKERS: Record<string, PortalUser> = {
  medewerker: {
    userName: 'l.devries@ziekenhuis-demo.nl',
    firstName: 'Lotte',
    lastName: 'de Vries',
    email: 'l.devries@ziekenhuis-demo.nl',
    contactId: 'demo-contact-1',
    userRoles: ['Authenticated Users'],
  },
  beheerder: {
    userName: 'm.bakker@ziekenhuis-demo.nl',
    firstName: 'Mehmet',
    lastName: 'Bakker',
    email: 'm.bakker@ziekenhuis-demo.nl',
    contactId: 'demo-contact-2',
    userRoles: ['Authenticated Users', ROL_INFORMATIEBEHEERDER],
  },
}

export type DemoRol = 'medewerker' | 'beheerder' | 'uitgelogd'

export const getDemoRol = (): DemoRol => (localStorage.getItem(DEMO_KEY) as DemoRol) || 'medewerker'
export const setDemoRol = (rol: DemoRol): void => {
  localStorage.setItem(DEMO_KEY, rol)
  window.location.reload()
}

// ── Publieke API ───────────────────────────────────────────────────────────

export const getCurrentUser = (): PortalUser | null => {
  if (isPowerPages()) {
    const user = window.Microsoft?.Dynamic365?.Portal?.User
    return user?.userName ? user : null
  }
  const rol = getDemoRol()
  return rol === 'uitgelogd' ? null : DEMO_GEBRUIKERS[rol]
}

export const isInformatiebeheerder = (user: PortalUser | null): boolean =>
  Boolean(user?.userRoles?.some((r) => r.toLowerCase() === ROL_INFORMATIEBEHEERDER.toLowerCase()))

export const displayName = (user: PortalUser): string =>
  [user.firstName, user.lastName].filter(Boolean).join(' ') || user.userName

export const initials = (naam: string): string =>
  naam
    .split(/[\s.@]+/)
    .filter((p) => p && p[0] === p[0].toUpperCase())
    .slice(0, 2)
    .map((p) => p[0])
    .join('') || naam.slice(0, 2).toUpperCase()

const fetchAntiForgeryToken = async (): Promise<string> => {
  const response = await fetch('/_layout/tokenhtml')
  const html = await response.text()
  const start = html.indexOf('value="')
  if (start === -1) return ''
  return html.substring(start + 7, html.indexOf('" />', start))
}

// ── Automatisch aanmelden (één keer inloggen) ──────────────────────────────
// Wie al bij Entra ID is aangemeld (bijvoorbeeld via de toegangspoort van een privé-site
// of via Windows/Edge), wordt zonder klik doorgestuurd en komt stil terug. Twee vlaggen in
// sessionStorage voorkomen een lus: een recente mislukte poging, of een bewuste afmelding.

const SSO_POGING_KEY = 'sso-poging'
const AFGEMELD_KEY = 'sso-afgemeld'
const POGING_WACHTTIJD_MS = 2 * 60 * 1000

/**
 * Stuurt een anonieme bezoeker automatisch naar de Entra ID-aanmelding.
 * Geeft true terug als er wordt doorgestuurd (de app hoeft dan niet te renderen).
 * Lukt het starten niet (bijvoorbeeld een netwerkfout bij het ophalen van het token),
 * dan wordt `bijMislukken` aangeroepen zodat de gewone app met aanmeldknop verschijnt.
 */
export const probeerAutomatischAanmelden = (bijMislukken: () => void): boolean => {
  if (!isPowerPages()) return false
  if (getCurrentUser()) {
    sessionStorage.removeItem(SSO_POGING_KEY)
    return false
  }
  if (sessionStorage.getItem(AFGEMELD_KEY)) return false
  const vorigePoging = Number(sessionStorage.getItem(SSO_POGING_KEY) || 0)
  if (Date.now() - vorigePoging < POGING_WACHTTIJD_MS) return false
  sessionStorage.setItem(SSO_POGING_KEY, String(Date.now()))
  login(window.location.pathname + window.location.search).catch((fout) => {
    console.warn('Automatisch aanmelden mislukt', fout)
    bijMislukken()
  })
  return true
}

/** Start het Entra ID-aanmeldproces (SSO). */
export const login = async (returnUrl = window.location.pathname): Promise<void> => {
  if (!isPowerPages()) {
    setDemoRol('medewerker')
    return
  }
  sessionStorage.removeItem(AFGEMELD_KEY)
  const tenant = window.Microsoft?.Dynamic365?.Portal?.tenant
  const token = await fetchAntiForgeryToken()
  const form = document.createElement('form')
  form.method = 'POST'
  form.action = `/Account/Login/ExternalLogin?ReturnUrl=${encodeURIComponent(returnUrl)}`
  const fields: Record<string, string> = {
    __RequestVerificationToken: token,
    provider: `https://login.windows.net/${tenant}/`,
  }
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement('input')
    input.type = 'hidden'
    input.name = name
    input.value = value
    form.appendChild(input)
  }
  document.body.appendChild(form)
  form.submit()
}

export const logout = (): void => {
  if (!isPowerPages()) {
    setDemoRol('uitgelogd')
    return
  }
  // MSAL-cache van Teambeheer (en overige sessiegegevens) wissen, zodat een volgende gebruiker in dit tabblad
  // niet het token van de vorige krijgt.
  sessionStorage.clear()
  // Na afmelden niet meteen weer stil aanmelden; de knop Aanmelden heft dit op.
  sessionStorage.setItem(AFGEMELD_KEY, '1')
  window.location.href = '/Account/Login/LogOff?returnUrl=%2F'
}
