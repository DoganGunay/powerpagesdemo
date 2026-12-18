// Sjablonen (type team) met hun Teams-instellingen. Binnen Power Pages via de Web API (tabel zs_teamsjabloon),
// lokaal in localStorage. Iedereen mag ze lezen (het aanvraagformulier heeft ze nodig); alleen informatiebeheerders
// mogen ze aanmaken, wijzigen en verwijderen (tabelmachtigingen).
import type { NieuwSjabloon, Teaminstellingen, Teamsjabloon } from '../types'
import {
  ALLE_SCHAKELAARS, GIPHY_FILTER_WAARDE, STANDAARD_INSTELLINGEN, ZICHTBAARHEID_WAARDE,
} from '../data/teaminstellingen'
import { isPowerPages } from './auth'
import { odataUrl, powerPagesFetch } from './powerPagesApi'

export interface SjabloonService {
  /** Alle sjablonen, ook de inactieve, op volgorde. */
  lijst(): Promise<Teamsjabloon[]>
  /** Maakt een sjabloon aan of werkt het bij; geeft het id terug. */
  opslaan(sjabloon: NieuwSjabloon & { id?: string }): Promise<string>
  /** Verwijdert een sjabloon. Mislukt als een aanvraag het sjabloon gebruikt. */
  verwijderen(id: string): Promise<void>
  /** (De)activeert een sjabloon. Een inactief sjabloon is niet meer te kiezen in het formulier. */
  zetActief(id: string, actief: boolean): Promise<void>
}

export const SJABLOON_SET = 'zs_teamsjabloons'

export const meldWijziging = () => window.dispatchEvent(new CustomEvent('sjablonen-gewijzigd'))

/** Controleert een sjabloon voor het opslaan. Geeft per veld een melding terug; leeg betekent in orde. */
export function controleerSjabloon(s: NieuwSjabloon & { id?: string }, alle: Teamsjabloon[]): Record<string, string> {
  const fouten: Record<string, string> = {}
  const anderen = alle.filter((a) => a.id !== s.id)
  const naam = s.naam.trim()
  if (naam.length < 2) fouten.naam = 'Geef het sjabloon een naam.'
  else if (naam.length > 100) fouten.naam = 'Gebruik maximaal 100 tekens.'
  else if (anderen.some((a) => a.naam.trim().toLowerCase() === naam.toLowerCase())) fouten.naam = 'Er is al een sjabloon met deze naam.'
  const vv = s.voorvoegsel.trim()
  if (!/^[A-Z0-9]{2,6}$/.test(vv)) fouten.voorvoegsel = 'Gebruik 2 tot 6 hoofdletters of cijfers, zoals PRJ.'
  else if (anderen.some((a) => a.voorvoegsel === vv)) fouten.voorvoegsel = `Het voorvoegsel ${vv} hoort al bij een ander sjabloon.`
  if ((s.omschrijving ?? '').length > 1000) fouten.omschrijving = 'Gebruik maximaal 1000 tekens.'
  return fouten
}

/** Het sjabloon zelf mag niet de laatste actieve zijn die verdwijnt: dan kan niemand meer een team aanvragen. */
export const isLaatsteActieve = (id: string, alle: Teamsjabloon[]) =>
  alle.filter((s) => s.actief).every((s) => s.id === id)

// ── Dataverse (Power Pages Web API) ─────────────────────────────────────────

type Row = Record<string, unknown>

const KOLOMMEN = [
  'zs_teamsjabloonid', 'zs_naam', 'zs_omschrijving', 'zs_voorvoegsel', 'zs_icoon', 'zs_volgorde', 'zs_zichtbaarheid',
  'zs_giphyfilter', 'statecode', ...ALLE_SCHAKELAARS.map((s) => s.kolom),
]

/** Power Pages bewaart query-antwoorden; een steeds ander filter dat altijd waar is, geeft verse gegevens. */
const versFilter = () => `modifiedon le ${new Date(Date.now() + 86_400_000).toISOString()}`

const fromRow = (r: Row): Teamsjabloon => {
  const instellingen = { ...STANDAARD_INSTELLINGEN } as Teaminstellingen
  for (const s of ALLE_SCHAKELAARS) {
    const v = r[s.kolom]
    if (typeof v === 'boolean') instellingen[s.key] = v
  }
  instellingen.zichtbaarheid = r.zs_zichtbaarheid === ZICHTBAARHEID_WAARDE.openbaar ? 'openbaar' : 'prive'
  instellingen.giphyFilter = r.zs_giphyfilter === GIPHY_FILTER_WAARDE.streng ? 'streng' : 'gemiddeld'
  return {
    id: r.zs_teamsjabloonid as string,
    naam: (r.zs_naam as string) ?? '',
    omschrijving: (r.zs_omschrijving as string) || undefined,
    voorvoegsel: (r.zs_voorvoegsel as string) ?? '',
    icoon: (r.zs_icoon as string) || 'teams',
    volgorde: (r.zs_volgorde as number) ?? 0,
    actief: (r.statecode as number) !== 1,
    instellingen,
  }
}

const toRow = (s: NieuwSjabloon): Row => {
  const row: Row = {
    zs_naam: s.naam.trim(),
    zs_omschrijving: s.omschrijving?.trim() || null,
    zs_voorvoegsel: s.voorvoegsel.trim(),
    zs_icoon: s.icoon,
    zs_volgorde: s.volgorde,
    zs_zichtbaarheid: ZICHTBAARHEID_WAARDE[s.instellingen.zichtbaarheid],
    zs_giphyfilter: GIPHY_FILTER_WAARDE[s.instellingen.giphyFilter],
  }
  for (const k of ALLE_SCHAKELAARS) row[k.kolom] = s.instellingen[k.key]
  return row
}

const sorteer = (lijst: Teamsjabloon[]) =>
  [...lijst].sort((a, b) => a.volgorde - b.volgorde || a.naam.localeCompare(b.naam, 'nl'))

const dataverseService: SjabloonService = {
  async lijst() {
    const res = await powerPagesFetch<{ value: Row[] }>(
      odataUrl(SJABLOON_SET, { $select: KOLOMMEN.join(','), $filter: versFilter(), $orderby: 'zs_volgorde asc,zs_naam asc' }),
    )
    return sorteer((res?.value ?? []).map(fromRow))
  },
  async opslaan(s) {
    if (s.id) {
      await powerPagesFetch(`/_api/${SJABLOON_SET}(${s.id})`, { method: 'PATCH', body: JSON.stringify(toRow(s)) })
      meldWijziging()
      return s.id
    }
    const res = await powerPagesFetch<{ id: string }>(`/_api/${SJABLOON_SET}`, { method: 'POST', body: JSON.stringify(toRow(s)) })
    meldWijziging()
    return res?.id ?? ''
  },
  async verwijderen(id) {
    try {
      await powerPagesFetch(`/_api/${SJABLOON_SET}(${id})`, { method: 'DELETE' })
    } catch (e) {
      // Dataverse weigert het verwijderen als een aanvraag naar het sjabloon verwijst (relatie op Restrict).
      throw new Error(`Dit sjabloon kan niet worden verwijderd, waarschijnlijk omdat een aanvraag het gebruikt. Deactiveer het in plaats daarvan. (${(e as Error).message})`)
    }
    meldWijziging()
  },
  async zetActief(id, actief) {
    await powerPagesFetch(`/_api/${SJABLOON_SET}(${id})`, {
      method: 'PATCH',
      body: JSON.stringify({ statecode: actief ? 0 : 1, statuscode: actief ? 1 : 2 }),
    })
    meldWijziging()
  },
}

// ── Demo-opslag (lokaal) ────────────────────────────────────────────────────

const STORE_KEY = 'demo-sjablonen-v1'

export const DEMO_SJABLONEN: Teamsjabloon[] = [
  { id: 'sjabloon-project', naam: 'Project', voorvoegsel: 'PRJ', icoon: 'project', volgorde: 10, actief: true,
    omschrijving: 'Tijdelijk team rond een project met een duidelijke einddatum.', instellingen: { ...STANDAARD_INSTELLINGEN } },
  { id: 'sjabloon-kennis', naam: 'Kennis', voorvoegsel: 'KEN', icoon: 'kennis', volgorde: 20, actief: true,
    omschrijving: 'Kennis delen en vastleggen binnen een vakgebied of netwerk.',
    instellingen: { ...STANDAARD_INSTELLINGEN, zichtbaarheid: 'openbaar' } },
  { id: 'sjabloon-overleg', naam: 'Overleg', voorvoegsel: 'OVL', icoon: 'overleg', volgorde: 30, actief: true,
    omschrijving: 'Vaste overlegstructuur, zoals een werkgroep of commissie.',
    instellingen: { ...STANDAARD_INSTELLINGEN, ledenKanalenBeheren: false, ledenKanalenVerwijderen: false, ledenApps: false, giphy: false, stickers: false, aangepasteMemes: false } },
  { id: 'sjabloon-samenwerking', naam: 'Samenwerking', voorvoegsel: 'SAM', icoon: 'samenwerking', volgorde: 40, actief: true,
    omschrijving: 'Doorlopende samenwerking binnen of tussen afdelingen.', instellingen: { ...STANDAARD_INSTELLINGEN } },
]

const load = (): Teamsjabloon[] => {
  const raw = localStorage.getItem(STORE_KEY)
  if (raw) return JSON.parse(raw) as Teamsjabloon[]
  localStorage.setItem(STORE_KEY, JSON.stringify(DEMO_SJABLONEN))
  return structuredClone(DEMO_SJABLONEN)
}
const save = (items: Teamsjabloon[]) => localStorage.setItem(STORE_KEY, JSON.stringify(items))
const delay = () => new Promise((r) => setTimeout(r, 120))

export const resetDemoSjablonen = () => localStorage.removeItem(STORE_KEY)

/** Of een aanvraag in de demo-opslag het sjabloon gebruikt; zo gedraagt de demo zich als Restrict in Dataverse. */
const demoInGebruik = (id: string) => {
  const raw = Object.keys(localStorage).filter((k) => k.startsWith('demo-aanvragen-')).map((k) => localStorage.getItem(k) ?? '[]')
  return raw.some((r) => (JSON.parse(r) as { sjabloonId?: string }[]).some((a) => a.sjabloonId === id))
}

const demoService: SjabloonService = {
  async lijst() {
    await delay()
    return sorteer(load())
  },
  async opslaan(s) {
    await delay()
    const items = load()
    const id = s.id ?? `sjabloon-${crypto.randomUUID()}`
    const nieuw: Teamsjabloon = { ...s, id, naam: s.naam.trim(), voorvoegsel: s.voorvoegsel.trim(), omschrijving: s.omschrijving?.trim() || undefined }
    save(s.id ? items.map((a) => (a.id === id ? nieuw : a)) : [...items, nieuw])
    meldWijziging()
    return id
  },
  async verwijderen(id) {
    await delay()
    if (demoInGebruik(id)) throw new Error('Dit sjabloon kan niet worden verwijderd, omdat een aanvraag het gebruikt. Deactiveer het in plaats daarvan.')
    save(load().filter((a) => a.id !== id))
    meldWijziging()
  },
  async zetActief(id, actief) {
    await delay()
    save(load().map((a) => (a.id === id ? { ...a, actief } : a)))
    meldWijziging()
  },
}

export const sjabloonService: SjabloonService = isPowerPages() ? dataverseService : demoService
