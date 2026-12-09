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

/** Start het Entra ID-aanmeldproces (SSO). */
export const login = async (returnUrl = window.location.pathname): Promise<void> => {
  if (!isPowerPages()) {
    setDemoRol('medewerker')
    return
  }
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
  window.location.href = '/Account/Login/LogOff?returnUrl=%2F'
}
