// Toegang tot Teams-aanvragen. Binnen Power Pages gaat dit via de Web API naar Dataverse;
// lokaal (npm run dev) draait een demo-opslag in localStorage met voorbeelddata.
import type { Aanvraag, MijnTeam, NieuweAanvraag, StatusKey } from '../types'
import { STATUSSEN, TEAM_STATUSSEN, isBewerkbaar, magNaarStatus, statusDef, statusFromValue } from '../data/options'
import { getCurrentUser, isPowerPages, displayName } from './auth'
import { odataUrl, powerPagesFetch } from './powerPagesApi'
import { DEMO_AANVRAGEN } from '../data/demoData'

export interface AanvraagService {
  lijst(filter?: { alleenEigen?: boolean }): Promise<Aanvraag[]>
  ophalen(id: string): Promise<Aanvraag | null>
  indienen(aanvraag: NieuweAanvraag): Promise<string>
  wijzigStatus(id: string, status: StatusKey, notitie?: string): Promise<void>
  bijwerken(id: string, velden: Partial<Aanvraag>): Promise<void>
}

// ── Dataverse (Power Pages Web API) ─────────────────────────────────────────

/**
 * Power Pages bewaart het antwoord op een Web API-query op de server, per URL. Wijzigt de Logic App een
 * aanvraag, dan geeft precies dezelfde query nog de oude status terug. Een filter dat altijd waar is maar
 * bij elke aanroep anders luidt, maakt elke URL uniek en levert zo altijd de actuele gegevens op.
 * (Een eigen query-parameter zoals `_=` weigert de Web API.)
 */
const versFilter = () => `modifiedon le ${new Date(Date.now() + 86_400_000).toISOString()}`

export const ENTITY_SET = 'zs_teamsaanvraags'

const KOLOMMEN = [
  'zs_teamsaanvraagid',
  'zs_nummer',
  'zs_naam',
  'zs_typeteam',
  'zs_omschrijving',
  'zs_afdeling',
  'zs_verantwoordelijkenaam',
  'zs_verantwoordelijkeemail',
  'zs_verantwoordelijkeid',
  '_zs_verantwoordelijke_value',
  'zs_thema',
  'zs_eigenaren',
  'zs_kanalen',
  'zs_status',
  'zs_beoordelingsnotitie',
  'zs_teamurl',
  'zs_archiveringsreden',
  'zs_archiveringaangevraagddoor',
  'zs_aanvragernaam',
  'zs_aanvrageremail',
  'zs_vrijgegevendoornaam',
  'zs_vrijgegevendooremail',
  'zs_vrijgegevenop',
  'createdon',
  'modifiedon',
]

type Row = Record<string, unknown>

const parseJson = <T>(value: unknown, fallback: T): T => {
  try {
    return typeof value === 'string' && value ? (JSON.parse(value) as T) : fallback
  } catch {
    return fallback
  }
}

const fromRow = (r: Row): Aanvraag => ({
  id: r.zs_teamsaanvraagid as string,
  nummer: (r.zs_nummer as string) ?? undefined,
  naam: r.zs_naam as string,
  typeTeam: r.zs_typeteam as number,
  omschrijving: (r.zs_omschrijving as string) ?? undefined,
  afdeling: r.zs_afdeling as number,
  verantwoordelijke: {
    naam: (r.zs_verantwoordelijkenaam as string) ?? '',
    email: (r.zs_verantwoordelijkeemail as string) ?? '',
    id: (r._zs_verantwoordelijke_value as string) ?? undefined,
    entraId: (r.zs_verantwoordelijkeid as string) ?? undefined,
  },
  thema: r.zs_thema as number,
  eigenaren: parseJson(r.zs_eigenaren, []),
  kanalen: parseJson(r.zs_kanalen, []),
  status: statusFromValue(r.zs_status as number),
  beoordelingsnotitie: (r.zs_beoordelingsnotitie as string) ?? undefined,
  teamUrl: (r.zs_teamurl as string) ?? undefined,
  archiveringsreden: (r.zs_archiveringsreden as string) ?? undefined,
  archiveringAangevraagdDoor: (r.zs_archiveringaangevraagddoor as string) ?? undefined,
  aanvragerNaam: (r.zs_aanvragernaam as string) ?? undefined,
  aanvragerEmail: (r.zs_aanvrageremail as string) ?? undefined,
  vrijgegevenDoorNaam: (r.zs_vrijgegevendoornaam as string) ?? undefined,
  vrijgegevenDoorEmail: (r.zs_vrijgegevendooremail as string) ?? undefined,
  vrijgegevenOp: (r.zs_vrijgegevenop as string) ?? undefined,
  aangemaaktOp: r.createdon as string,
  gewijzigdOp: r.modifiedon as string,
})

const toRow = (a: Partial<Aanvraag>): Row => {
  const row: Row = {}
  if (a.naam !== undefined) row.zs_naam = a.naam
  if (a.typeTeam !== undefined) row.zs_typeteam = a.typeTeam
  if (a.omschrijving !== undefined) row.zs_omschrijving = a.omschrijving
  if (a.afdeling !== undefined) row.zs_afdeling = a.afdeling
  if (a.verantwoordelijke) {
    row.zs_verantwoordelijkenaam = a.verantwoordelijke.naam
    row.zs_verantwoordelijkeemail = a.verantwoordelijke.email
    row.zs_verantwoordelijkeid = a.verantwoordelijke.entraId ?? null
    // Lookup naar de Dataverse-tabel User (systemuser).
    if (a.verantwoordelijke.id && !a.verantwoordelijke.id.startsWith('demo-'))
      row['zs_Verantwoordelijke@odata.bind'] = `/systemusers(${a.verantwoordelijke.id})`
  }
  if (a.thema !== undefined) row.zs_thema = a.thema
  if (a.eigenaren) row.zs_eigenaren = JSON.stringify(a.eigenaren)
  if (a.kanalen) row.zs_kanalen = JSON.stringify(a.kanalen)
  if (a.status) row.zs_status = statusDef(a.status).value
  if (a.beoordelingsnotitie !== undefined) row.zs_beoordelingsnotitie = a.beoordelingsnotitie
  if (a.teamUrl !== undefined) row.zs_teamurl = a.teamUrl
  return row
}

const dataverseService: AanvraagService = {
  async lijst(filter) {
    const user = getCurrentUser()
    const query: Record<string, string | undefined> = {
      $select: KOLOMMEN.join(','),
      $orderby: 'createdon desc',
    }
    // Tabelmachtigingen bepalen wat iemand mag zien; dit filter is alleen voor de weergave.
    const filters = [versFilter()]
    if (filter?.alleenEigen && user?.contactId) filters.push(`_zs_aanvrager_value eq ${user.contactId}`)
    query.$filter = filters.join(' and ')
    const res = await powerPagesFetch<{ value: Row[] }>(odataUrl(ENTITY_SET, query))
    return (res?.value ?? []).map(fromRow)
  },
  async ophalen(id) {
    // Via de collectie met een filter op id, zodat versFilter() ook hier de cache omzeilt.
    const res = await powerPagesFetch<{ value: Row[] }>(
      odataUrl(ENTITY_SET, { $select: KOLOMMEN.join(','), $filter: `zs_teamsaanvraagid eq ${id} and ${versFilter()}` }),
    )
    const row = res?.value?.[0]
    return row ? fromRow(row) : null
  },
  async indienen(aanvraag) {
    const user = getCurrentUser()
    const row = toRow({ ...aanvraag, status: 'nieuw' })
    if (user) {
      row.zs_aanvragernaam = displayName(user)
      row.zs_aanvrageremail = user.email ?? user.userName
      if (user.contactId) row['zs_Aanvrager@odata.bind'] = `/contacts(${user.contactId})`
    }
    const res = await powerPagesFetch<{ id: string }>(`/_api/${ENTITY_SET}`, {
      method: 'POST',
      body: JSON.stringify(row),
    })
    return res?.id ?? ''
  },
  async wijzigStatus(id, status, notitie) {
    const huidig = await dataverseService.ophalen(id)
    if (!huidig) throw new Error('Aanvraag niet gevonden')
    controleerOvergang(huidig.status, status)
    const row = toRow({ status, ...(notitie !== undefined ? { beoordelingsnotitie: notitie } : {}) })
    if (status === 'vrijgeven') Object.assign(row, vrijgeverVelden())
    await powerPagesFetch(`/_api/${ENTITY_SET}(${id})`, { method: 'PATCH', body: JSON.stringify(row) })
  },
  async bijwerken(id, velden) {
    const { status: _status, ...rest } = velden
    const huidig = await dataverseService.ophalen(id)
    if (!huidig) throw new Error('Aanvraag niet gevonden')
    // Alleen echt gewijzigde velden meesturen: zo gaat er geen ongewijzigde lookup
    // (zs_Verantwoordelijke) mee met een PATCH die alleen bijvoorbeeld de notitie aanpast.
    const gewijzigd = gewijzigdeVelden(huidig, rest)
    if (Object.keys(gewijzigd).length === 0) return
    if (Object.keys(gewijzigd).some((k) => k !== 'beoordelingsnotitie') && !isBewerkbaar(huidig.status))
      throw new Error(`De aanvraag staat op "${statusDef(huidig.status).label}" en kan niet meer worden gewijzigd.`)
    await powerPagesFetch(`/_api/${ENTITY_SET}(${id})`, { method: 'PATCH', body: JSON.stringify(toRow(gewijzigd)) })
  },
}

const BEWERKBARE_VELDEN = [
  'naam', 'typeTeam', 'omschrijving', 'afdeling', 'verantwoordelijke', 'thema',
  'eigenaren', 'kanalen', 'beoordelingsnotitie', 'teamUrl',
] as const

/** Geeft alleen de velden terug die afwijken van de huidige aanvraag. */
function gewijzigdeVelden(huidig: Aanvraag, velden: Partial<Aanvraag>): Partial<Aanvraag> {
  const uit: Partial<Aanvraag> = {}
  for (const k of BEWERKBARE_VELDEN) {
    if (velden[k] === undefined) continue
    const oud = k === 'verantwoordelijke' ? vergelijkbarePersoon(huidig.verantwoordelijke) : huidig[k]
    const nieuw = k === 'verantwoordelijke' ? vergelijkbarePersoon(velden.verantwoordelijke) : velden[k]
    if (JSON.stringify(oud ?? null) !== JSON.stringify(nieuw ?? null)) Object.assign(uit, { [k]: velden[k] })
  }
  return uit
}

const vergelijkbarePersoon = (p?: Aanvraag['verantwoordelijke']) =>
  p ? { id: p.id ?? null, naam: p.naam ?? '', email: p.email ?? '', entraId: p.entraId ?? null } : null

/**
 * Legt vast wie de aanvraag vrijgeeft. Dat is de ingelogde informatiebeheerder op het moment van Vrijgeven;
 * de Logic App zet daarna alleen nog de status op Vrijgegeven. (Gewijzigd door in Dataverse helpt hier niet:
 * alle portaalwijzigingen staan daar op naam van het portaal.)
 */
function vrijgeverVelden(): Row {
  const user = getCurrentUser()
  return {
    zs_vrijgegevendoornaam: user ? displayName(user) : null,
    zs_vrijgegevendooremail: user ? (user.email ?? user.userName ?? null) : null,
    zs_vrijgegevenop: new Date().toISOString(),
  }
}

function controleerOvergang(van: StatusKey, naar: StatusKey) {
  if (!magNaarStatus(van, naar))
    throw new Error(`Van "${statusDef(van).label}" kan een aanvraag niet naar "${statusDef(naar).label}".`)
}

// ── Demo-opslag (lokaal) ────────────────────────────────────────────────────

const STORE_KEY = 'demo-aanvragen-v2'

const load = (): Aanvraag[] => {
  const raw = localStorage.getItem(STORE_KEY)
  if (raw) return JSON.parse(raw) as Aanvraag[]
  localStorage.setItem(STORE_KEY, JSON.stringify(DEMO_AANVRAGEN))
  return structuredClone(DEMO_AANVRAGEN)
}
const save = (items: Aanvraag[]) => localStorage.setItem(STORE_KEY, JSON.stringify(items))
const delay = () => new Promise((r) => setTimeout(r, 150))

export const resetDemoData = () => {
  localStorage.removeItem(STORE_KEY)
  window.location.reload()
}

const slug = (naam: string) =>
  naam
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')

/**
 * Bootst de Logic App na: Goedgekeurd wordt na enkele seconden Aangemaakt, Vrijgeven wordt Vrijgegeven en
 * Archiveren wordt Gearchiveerd.
 */
const simuleerAchtergrondproces = (id: string) => {
  window.setTimeout(() => {
    const items = load()
    const item = items.find((a) => a.id === id)
    if (!item || !['goedgekeurd', 'vrijgeven', 'archiveren'].includes(item.status)) return
    if (item.status === 'vrijgeven') item.status = 'vrijgegeven'
    else if (item.status === 'archiveren') item.status = 'gearchiveerd'
    else {
      item.status = 'aangemaakt'
      item.teamUrl = `https://teams.microsoft.com/l/team/demo-${slug(item.naam)}`
    }
    item.gewijzigdOp = new Date().toISOString()
    save(items)
    window.dispatchEvent(new CustomEvent('aanvragen-gewijzigd'))
  }, 6000)
}

const demoService: AanvraagService = {
  async lijst(filter) {
    await delay()
    const user = getCurrentUser()
    const items = load()
    return filter?.alleenEigen ? items.filter((a) => a.aanvragerEmail === user?.email) : items
  },
  async ophalen(id) {
    await delay()
    return load().find((a) => a.id === id) ?? null
  },
  async indienen(aanvraag) {
    await delay()
    const user = getCurrentUser()
    const items = load()
    const now = new Date().toISOString()
    const nr = 1000 + items.length + 1
    const nieuw: Aanvraag = {
      ...aanvraag,
      id: crypto.randomUUID(),
      nummer: `TA-${nr}`,
      status: 'nieuw',
      aanvragerNaam: user ? displayName(user) : undefined,
      aanvragerEmail: user?.email,
      aangemaaktOp: now,
      gewijzigdOp: now,
    }
    save([nieuw, ...items])
    return nieuw.id
  },
  async wijzigStatus(id, status, notitie) {
    const huidig = load().find((a) => a.id === id)
    if (!huidig) throw new Error('Aanvraag niet gevonden')
    controleerOvergang(huidig.status, status)
    const user = getCurrentUser()
    await demoBewaar(id, {
      status,
      ...(notitie !== undefined ? { beoordelingsnotitie: notitie } : {}),
      ...(status === 'vrijgeven'
        ? { vrijgegevenDoorNaam: user ? displayName(user) : undefined, vrijgegevenDoorEmail: user?.email, vrijgegevenOp: new Date().toISOString() }
        : {}),
    })
    if (status === 'goedgekeurd' || status === 'vrijgeven' || status === 'archiveren') simuleerAchtergrondproces(id)
  },
  async bijwerken(id, velden) {
    const { status: _status, ...rest } = velden
    const huidig = load().find((a) => a.id === id)
    if (huidig && !isBewerkbaar(huidig.status) && Object.keys(rest).some((k) => k !== 'beoordelingsnotitie'))
      throw new Error(`De aanvraag staat op "${statusDef(huidig.status).label}" en kan niet meer worden gewijzigd.`)
    await demoBewaar(id, rest)
  },
}

async function demoBewaar(id: string, velden: Partial<Aanvraag>) {
    await delay()
    const items = load()
    const item = items.find((a) => a.id === id)
    if (!item) throw new Error('Aanvraag niet gevonden')
    Object.assign(item, velden, { gewijzigdOp: new Date().toISOString() })
    save(items)
}

export const aanvraagService: AanvraagService = isPowerPages() ? dataverseService : demoService

export const STATUS_VOLGORDE = STATUSSEN.map((s) => s.key)

// ── Mijn teams: teams waarvan de gebruiker eigenaar of verantwoordelijke is ─────────────────────────────

export interface TeamService {
  mijnTeams(): Promise<MijnTeam[]>
  /** Vraagt archivering aan. De informatiebeheerder keurt het daarna goed of af. */
  archiveringAanvragen(team: MijnTeam, reden: string): Promise<void>
}

const EIGENAAR_SET = 'zs_teameigenaars'

/**
 * Een eigenaar ziet alleen zijn eigen rijen in zs_teameigenaar (tabelmachtiging op contactpersoon) en via die rijen
 * de bijbehorende aanvragen (onderliggende machtiging, alleen lezen). Archivering aanvragen schrijft alleen de reden
 * en het tijdstip in de eigen rij; het achtergrondproces zet daarna de status van de aanvraag.
 */
const dataverseTeamService: TeamService = {
  async mijnTeams() {
    const user = getCurrentUser()
    const filters = [versFilter()]
    if (user?.contactId) filters.push(`_zs_contact_value eq ${user.contactId}`)
    const koppelingen = await powerPagesFetch<{ value: Row[] }>(
      odataUrl(EIGENAAR_SET, {
        $select: 'zs_teameigenaarid,_zs_aanvraag_value,zs_archiveringaangevraagdop',
        $filter: filters.join(' and '),
      }),
    )
    const rijen = (koppelingen?.value ?? []).filter((k) => k._zs_aanvraag_value)
    if (!rijen.length) return []
    const ids = [...new Set(rijen.map((k) => k._zs_aanvraag_value as string))]
    const aanvragen: Aanvraag[] = []
    // In porties, zodat de URL niet te lang wordt.
    for (let i = 0; i < ids.length; i += 15) {
      const deel = ids.slice(i, i + 15).map((id) => `zs_teamsaanvraagid eq ${id}`).join(' or ')
      const res = await powerPagesFetch<{ value: Row[] }>(
        odataUrl(ENTITY_SET, { $select: KOLOMMEN.join(','), $filter: `(${deel}) and ${versFilter()}` }),
      )
      aanvragen.push(...(res?.value ?? []).map(fromRow))
    }
    return rijen
      .map((k) => ({
        koppelingId: k.zs_teameigenaarid as string,
        archiveringAangevraagdOp: (k.zs_archiveringaangevraagdop as string) ?? undefined,
        aanvraag: aanvragen.find((a) => a.id === k._zs_aanvraag_value)!,
      }))
      .filter((t) => t.aanvraag && TEAM_STATUSSEN.includes(t.aanvraag.status))
  },
  async archiveringAanvragen(team, reden) {
    if (team.aanvraag.status !== 'vrijgegeven')
      throw new Error(`Dit team staat op "${statusDef(team.aanvraag.status).label}"; archivering aanvragen kan alleen bij een vrijgegeven team.`)
    await powerPagesFetch(`/_api/${EIGENAAR_SET}(${team.koppelingId})`, {
      method: 'PATCH',
      body: JSON.stringify({ zs_archiveringsreden: reden, zs_archiveringaangevraagdop: new Date().toISOString() }),
    })
  },
}

const isEigenaarVan = (a: Aanvraag, email?: string) => {
  const e = email?.toLowerCase()
  return !!e && (a.eigenaren.some((p) => p.email?.toLowerCase() === e) || a.verantwoordelijke?.email?.toLowerCase() === e)
}

const demoTeamService: TeamService = {
  async mijnTeams() {
    await delay()
    const user = getCurrentUser()
    return load()
      .filter((a) => TEAM_STATUSSEN.includes(a.status) && isEigenaarVan(a, user?.email))
      .map((a) => ({ koppelingId: `demo-eigenaar-${a.id}`, aanvraag: a }))
  },
  async archiveringAanvragen(team, reden) {
    const huidig = load().find((a) => a.id === team.aanvraag.id)
    if (!huidig || huidig.status !== 'vrijgegeven') throw new Error('Archivering aanvragen kan alleen bij een vrijgegeven team.')
    const user = getCurrentUser()
    // Bootst la-teams-archiefverzoek na: die zet de aanvraag op Archivering aangevraagd.
    await demoBewaar(huidig.id, {
      status: 'archiveringAangevraagd',
      archiveringsreden: reden,
      archiveringAangevraagdDoor: user ? displayName(user) : undefined,
    })
    window.dispatchEvent(new CustomEvent('aanvragen-gewijzigd'))
  },
}

export const teamService: TeamService = isPowerPages() ? dataverseTeamService : demoTeamService
