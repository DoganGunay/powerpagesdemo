// Teambeheer voor informatiebeheerders: alle Teams-teams bekijken en beheren zonder eigenaar te zijn.
//
// In Power Pages praat de SPA met de Azure Function (teams-proces, /api/beheer/...). De SPA vraagt met MSAL stil een
// Entra ID-toegangstoken (de gebruiker is al via Entra aangemeld); de Function controleert dat token en het lidmaatschap
// van de Entra-groep Informatiebeheerders, en doet de wijziging met haar eigen identiteit via Microsoft Graph.
// Lokaal (npm run dev) werkt het scherm met verzonnen teams.
import type { PublicClientApplication } from '@azure/msal-browser'
import { getCurrentUser, isPowerPages } from './auth'
import { TEAMBEHEER_AUTH_PAD } from './teambeheerAuth'

export type Privacy = 'prive' | 'openbaar'
export type LidRol = 'eigenaar' | 'lid' | 'gast'

export interface TeamSamenvatting {
  id: string
  naam: string
  omschrijving: string
  privacy: Privacy
  aangemaakt?: string
  mail?: string
  /** Id van de aanvraag als het team via het portaal is gemaakt. */
  aanvraagId?: string
}

export interface TeamLid {
  /** Lidmaatschap-id in Teams (niet het gebruikers-id). */
  id: string
  userId?: string
  naam: string
  email: string
  rol: LidRol
}

export interface TeamKanaal {
  id: string
  naam: string
  omschrijving: string
  type: 'standaard' | 'prive' | 'gedeeld'
  algemeen: boolean
}

export interface TeamDetail extends TeamSamenvatting {
  gearchiveerd: boolean
  teamsUrl?: string
  siteUrl?: string
  aanvraag?: { id: string; nummer: string }
  leden: TeamLid[]
  kanalen: TeamKanaal[]
}

export interface LogRegel {
  actie: string
  details: string
  door: string
  op: string
}

export interface SiteTaak {
  status: string
  fout?: string
  van?: string
  naar?: string
}

export interface SiteAdresResultaat {
  huidig: string
  nieuw: string
  vrij: boolean
  gestart?: boolean
  taak?: SiteTaak
  waarschuwingen?: string[]
}

export interface Resultaat {
  waarschuwingen: string[]
}

export interface TeambeheerService {
  lijst(vernieuw?: boolean): Promise<TeamSamenvatting[]>
  team(id: string): Promise<TeamDetail>
  wijzig(id: string, w: { naam?: string; privacy?: Privacy }): Promise<Resultaat>
  voegLidToe(id: string, p: { entraId: string; naam: string; email: string; rol: 'eigenaar' | 'lid' }): Promise<Resultaat>
  wijzigRol(id: string, lidId: string, rol: 'eigenaar' | 'lid'): Promise<Resultaat>
  verwijderLid(id: string, lidId: string): Promise<Resultaat>
  maakKanaal(id: string, k: { naam: string; omschrijving?: string; prive: boolean }): Promise<Resultaat>
  verwijderKanaal(id: string, kanaalId: string): Promise<Resultaat>
  siteAdres(id: string, nieuweNaam: string, alleenControleren: boolean): Promise<SiteAdresResultaat>
  siteAdresStatus(id: string, bron: string): Promise<{ taak?: SiteTaak }>
  logboek(id: string): Promise<LogRegel[]>
}

/** Maakt van een teamnaam een voorstel voor het laatste deel van het siteadres (zelfde regels als de Function). */
export const siteNaam = (tekst: string): string =>
  tekst
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 100)

// ── Function (Power Pages) ──────────────────────────────────────────────────

const API = (import.meta.env.VITE_TEAMBEHEER_API_URL ?? '').replace(/\/$/, '')
const CLIENT_ID = import.meta.env.VITE_TEAMBEHEER_CLIENT_ID ?? ''
// MSAL wordt pas geladen als een informatiebeheerder Teambeheer opent, zodat het niet in de hoofdbundel zit.
const laadMsal = () => import('@azure/msal-browser')
const SCOPES = [`api://${CLIENT_ID}/Teambeheer.Beheren`]
const REDIRECT_KEY = 'teambeheer-msal-redirect'

let msal: Promise<PublicClientApplication> | null = null
const haalMsal = () => {
  msal ??= (async () => {
    const tenant = window.Microsoft?.Dynamic365?.Portal?.tenant
    if (!tenant) throw new Error('Tenant van de site onbekend; meld je opnieuw aan.')
    const { PublicClientApplication } = await laadMsal()
    const app = new PublicClientApplication({
      auth: { clientId: CLIENT_ID, authority: `https://login.microsoftonline.com/${tenant}`, redirectUri: `${window.location.origin}${TEAMBEHEER_AUTH_PAD}` },
      cache: { cacheLocation: 'sessionStorage' },
    })
    await app.initialize()
    const terug = await app.handleRedirectPromise()
    if (terug?.account) app.setActiveAccount(terug.account)
    return app
  })()
  return msal
}

const haalToken = async (vernieuw = false): Promise<string> => {
  const app = await haalMsal()
  const user = getCurrentUser()
  const loginHint = user?.email || user?.userName
  // Alleen een account uit de cache gebruiken als het bij de huidige portaalgebruiker hoort; anders (bijv. na
  // afmelden en aanmelden als iemand anders in hetzelfde tabblad) stil opnieuw aanmelden met de juiste loginHint.
  const namen = [user?.email, user?.userName].filter(Boolean).map((n) => n!.toLowerCase())
  const account = app.getAllAccounts().find((a) => namen.includes(a.username.toLowerCase()))
  try {
    const r = account
      ? await app.acquireTokenSilent({ scopes: SCOPES, account, forceRefresh: vernieuw })
      : await app.ssoSilent({ scopes: SCOPES, loginHint })
    app.setActiveAccount(r.account)
    sessionStorage.removeItem(REDIRECT_KEY)
    return r.accessToken
  } catch (e) {
    // Stil lukt niet (bijv. geblokkeerde cookies van derden of nog geen toestemming): één keer volledig doorsturen.
    const { BrowserAuthError, InteractionRequiredAuthError } = await laadMsal()
    const interactie = e instanceof InteractionRequiredAuthError || e instanceof BrowserAuthError
    if (interactie && !sessionStorage.getItem(REDIRECT_KEY)) {
      sessionStorage.setItem(REDIRECT_KEY, '1')
      await app.acquireTokenRedirect({ scopes: SCOPES, loginHint, redirectStartPage: window.location.href })
      return new Promise<string>(() => {}) // de pagina wordt verlaten
    }
    throw new Error(`Aanmelden voor Teambeheer mislukt: ${(e as Error).message}`)
  }
}

const api = async <T>(methode: string, pad: string, body?: unknown, poging = 1): Promise<T> => {
  if (!API || !CLIENT_ID) throw new Error('Teambeheer is niet ingesteld (VITE_TEAMBEHEER_API_URL / VITE_TEAMBEHEER_CLIENT_ID).')
  const res = await fetch(`${API}/api/beheer/${pad}`, {
    method: methode,
    headers: { Authorization: `Bearer ${await haalToken(poging > 1)}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.status === 401 && poging === 1) return api<T>(methode, pad, body, 2)
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 403) throw new Error('Alleen informatiebeheerders kunnen teams beheren.')
    throw new Error(json?.error ?? `Verzoek mislukt (${res.status})`)
  }
  return json as T
}

const t = (id: string) => `teams/${encodeURIComponent(id)}`

const functionService: TeambeheerService = {
  lijst: async (vernieuw) => (await api<{ teams: TeamSamenvatting[] }>('GET', `teams${vernieuw ? '?vernieuw=1' : ''}`)).teams,
  team: (id) => api('GET', t(id)),
  wijzig: (id, w) => api('PATCH', t(id), w),
  voegLidToe: (id, p) => api('POST', `${t(id)}/leden`, p),
  wijzigRol: (id, lidId, rol) => api('PATCH', `${t(id)}/leden/${encodeURIComponent(lidId)}`, { rol }),
  verwijderLid: (id, lidId) => api('DELETE', `${t(id)}/leden/${encodeURIComponent(lidId)}`),
  maakKanaal: (id, k) => api('POST', `${t(id)}/kanalen`, k),
  verwijderKanaal: (id, kanaalId) => api('DELETE', `${t(id)}/kanalen/${encodeURIComponent(kanaalId)}`),
  siteAdres: (id, nieuweNaam, alleenControleren) => api('POST', `${t(id)}/siteadres`, { nieuweNaam, alleenControleren }),
  siteAdresStatus: (id, bron) => api('GET', `${t(id)}/siteadres?bron=${encodeURIComponent(bron)}`),
  logboek: async (id) => (await api<{ regels: LogRegel[] }>('GET', `${t(id)}/logboek`)).regels,
}

// ── Demo (lokaal) ───────────────────────────────────────────────────────────

const SP = 'https://ziekenhuis-demo.sharepoint.com/sites/'
const persoon = (i: number, naam: string, rol: LidRol): TeamLid => ({
  id: `lid-${i}`,
  userId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  naam,
  email: `${naam.split(' ')[0][0].toLowerCase()}.${naam.split(' ').slice(1).join('').toLowerCase()}@ziekenhuis-demo.nl`,
  rol,
})
const kanaal = (naam: string, type: TeamKanaal['type'] = 'standaard'): TeamKanaal => ({
  id: `k-${naam}`, naam, omschrijving: '', type, algemeen: naam === 'Algemeen',
})

const demoTeams: (TeamDetail & { log: LogRegel[] })[] = [
  ['PRJ - EPD-migratie', 'prive', 'aanvraag-1', 'TA-1001'],
  ['Kennis - Wondzorg', 'openbaar', undefined, undefined],
  ['Overleg - MT Cardiologie', 'prive', 'aanvraag-2', 'TA-1004'],
  ['SAM - Regionale acute zorg', 'prive', undefined, undefined],
  ['Spoedeisende Hulp', 'prive', undefined, undefined],
  ['PRJ - Nieuwbouw OK-complex', 'prive', undefined, undefined],
  ['Apotheek medicatieveiligheid', 'openbaar', undefined, undefined],
  ['Kennis - Kinderchirurgie', 'openbaar', undefined, undefined],
].map(([naam, privacy, aanvraagId, nummer], i) => ({
  id: `demo-team-${i + 1}`,
  naam: naam as string,
  omschrijving: `Demo-team ${naam}`,
  privacy: privacy as Privacy,
  aangemaakt: new Date(Date.UTC(2026, 9, 1 + i * 7)).toISOString(),
  mail: `${siteNaam(naam as string)}@ziekenhuis-demo.nl`,
  aanvraagId: aanvraagId as string | undefined,
  aanvraag: aanvraagId ? { id: aanvraagId as string, nummer: nummer as string } : undefined,
  gearchiveerd: i === 7,
  teamsUrl: 'https://teams.microsoft.com',
  siteUrl: `${SP}${siteNaam(naam as string)}`,
  leden: [persoon(1, 'Sanne Jansen', 'eigenaar'), persoon(2, 'Joris Visser', i % 2 ? 'eigenaar' : 'lid'), persoon(3, 'Noor Smit', 'lid'), persoon(4, 'Eva Bos', 'lid')],
  kanalen: [kanaal('Algemeen'), kanaal('Planning'), ...(i % 3 === 0 ? [kanaal('Directie', 'prive')] : [])],
  log: [],
}))

const wacht = () => new Promise((r) => setTimeout(r, 250))
const vind = (id: string) => {
  const team = demoTeams.find((x) => x.id === id)
  if (!team) throw new Error('Team niet gevonden')
  if (team.gearchiveerd) throw new Error('Dit team is gearchiveerd en kan niet worden gewijzigd')
  return team
}
const logDemo = (team: (typeof demoTeams)[number], actie: string, details: string): Resultaat => {
  team.log.unshift({ actie, details, door: 'Mehmet Bakker', op: new Date().toISOString() })
  return { waarschuwingen: [] }
}
const kopie = <T>(x: T): T => JSON.parse(JSON.stringify(x))

const demoService: TeambeheerService = {
  async lijst() {
    await wacht()
    return demoTeams.map(({ id, naam, omschrijving, privacy, aangemaakt, mail, aanvraagId }) => ({ id, naam, omschrijving, privacy, aangemaakt, mail, aanvraagId }))
  },
  async team(id) {
    await wacht()
    const team = demoTeams.find((x) => x.id === id)
    if (!team) throw new Error('Team niet gevonden')
    const { log: _log, ...rest } = team
    return kopie(rest)
  },
  async wijzig(id, w) {
    await wacht()
    const team = vind(id)
    if (w.naam && w.naam !== team.naam) {
      logDemo(team, 'Naam gewijzigd', `"${team.naam}" → "${w.naam}"`)
      team.naam = w.naam
    }
    if (w.privacy && w.privacy !== team.privacy) {
      logDemo(team, 'Privacy gewijzigd', w.privacy === 'openbaar' ? 'Privé → Openbaar' : 'Openbaar → Privé')
      team.privacy = w.privacy
    }
    return { waarschuwingen: [] }
  },
  async voegLidToe(id, p) {
    await wacht()
    const team = vind(id)
    const bestaand = team.leden.find((l) => l.userId === p.entraId)
    if (bestaand) return demoService.wijzigRol(id, bestaand.id, p.rol)
    team.leden.push({ id: `lid-${Date.now()}`, userId: p.entraId, naam: p.naam, email: p.email, rol: p.rol })
    return logDemo(team, p.rol === 'eigenaar' ? 'Eigenaar toegevoegd' : 'Lid toegevoegd', `${p.naam} (${p.email})`)
  },
  async wijzigRol(id, lidId, rol) {
    await wacht()
    const team = vind(id)
    const lid = team.leden.find((l) => l.id === lidId)
    if (!lid) throw new Error('Lid niet gevonden')
    if (rol === 'lid' && team.leden.filter((l) => l.rol === 'eigenaar').length <= 1) throw new Error('Een team moet minstens één eigenaar houden')
    lid.rol = rol
    return logDemo(team, rol === 'eigenaar' ? 'Lid eigenaar gemaakt' : 'Eigenaar lid gemaakt', `${lid.naam} (${lid.email})`)
  },
  async verwijderLid(id, lidId) {
    await wacht()
    const team = vind(id)
    const lid = team.leden.find((l) => l.id === lidId)
    if (!lid) throw new Error('Lid niet gevonden')
    if (lid.rol === 'eigenaar' && team.leden.filter((l) => l.rol === 'eigenaar').length <= 1) throw new Error('De laatste eigenaar kan niet worden verwijderd')
    team.leden = team.leden.filter((l) => l.id !== lidId)
    return logDemo(team, lid.rol === 'eigenaar' ? 'Eigenaar verwijderd' : 'Lid verwijderd', `${lid.naam} (${lid.email})`)
  },
  async maakKanaal(id, k) {
    await wacht()
    const team = vind(id)
    if (team.kanalen.some((x) => x.naam.toLowerCase() === k.naam.trim().toLowerCase())) throw new Error(`Er is al een kanaal "${k.naam}"`)
    team.kanalen.push({ ...kanaal(k.naam.trim(), k.prive ? 'prive' : 'standaard'), omschrijving: k.omschrijving ?? '' })
    return logDemo(team, 'Kanaal toegevoegd', `${k.naam}${k.prive ? ' (privé)' : ''}`)
  },
  async verwijderKanaal(id, kanaalId) {
    await wacht()
    const team = vind(id)
    const k = team.kanalen.find((x) => x.id === kanaalId)
    if (!k || k.algemeen) throw new Error('Dit kanaal kan niet worden verwijderd')
    team.kanalen = team.kanalen.filter((x) => x.id !== kanaalId)
    return logDemo(team, 'Kanaal verwijderd', k.naam)
  },
  async siteAdres(id, nieuweNaam, alleenControleren) {
    await wacht()
    const team = vind(id)
    const huidig = team.siteUrl ?? ''
    const nieuw = `${SP}${nieuweNaam}`
    const vrij = !demoTeams.some((x) => x.siteUrl?.toLowerCase() === nieuw.toLowerCase())
    if (alleenControleren || !vrij) return { huidig, nieuw, vrij }
    team.siteUrl = nieuw
    logDemo(team, 'Siteadres wijzigen gestart', `${huidig} → ${nieuw}`)
    return { huidig, nieuw, vrij, gestart: true, taak: { status: 'Success', van: huidig, naar: nieuw }, waarschuwingen: [] }
  },
  async siteAdresStatus() {
    await wacht()
    return { taak: { status: 'Success' } }
  },
  async logboek(id) {
    await wacht()
    return kopie(demoTeams.find((x) => x.id === id)?.log ?? [])
  },
}

export const teambeheerService: TeambeheerService = isPowerPages() ? functionService : demoService
