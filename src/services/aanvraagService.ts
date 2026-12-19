// Toegang tot Teams-aanvragen. Binnen Power Pages gaat dit via de Web API naar Dataverse;
// lokaal (npm run dev) draait een demo-opslag in localStorage met voorbeelddata.
import type { Aanvraag, Afsluitverzoek, Informatiecategorie, MijnTeam, NieuweAanvraag, StatusKey } from '../types'
import {
  AFSLUITWIJZE, STATUSSEN, bewarenTot, TEAM_STATUSSEN, VERWIJDERREDENEN, afsluitwijzeFromValue, isBewerkbaar, magNaarStatus, statusDef,
  aanmakenMislukt, goedkeurFouten, notitieBijGoedkeuren,
  statusFromValue, verwijderredenFromValue,
} from '../data/options'
import { getCurrentUser, isPowerPages, displayName } from './auth'
import { odataUrl, powerPagesFetch } from './powerPagesApi'
import { SJABLOON_SET, resetDemoSjablonen, sjabloonService } from './sjabloonService'
import { naarGraph } from '../data/teaminstellingen'
import { DEMO_AANVRAGEN, DEMO_CATEGORIEEN } from '../data/demoData'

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
  '_zs_sjabloon_value',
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
  'zs_teaminstellingen',
  'zs_archiveringsreden',
  'zs_archiveringaangevraagddoor',
  'zs_afsluitwijze',
  'zs_verwijderreden',
  'zs_informatiecategorieen',
  'zs_bevestigd',
  'zs_bewarentot',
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
  sjabloonId: (r._zs_sjabloon_value as string) ?? '',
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
  teaminstellingen: (r.zs_teaminstellingen as string) ?? undefined,
  archiveringsreden: (r.zs_archiveringsreden as string) ?? undefined,
  archiveringAangevraagdDoor: (r.zs_archiveringaangevraagddoor as string) ?? undefined,
  afsluitwijze: afsluitwijzeFromValue(r.zs_afsluitwijze),
  verwijderreden: verwijderredenFromValue(r.zs_verwijderreden),
  informatiecategorieen: parseJson(r.zs_informatiecategorieen, undefined),
  bevestigd: (r.zs_bevestigd as boolean) ?? undefined,
  bewarenTot: (r.zs_bewarentot as string) ?? undefined,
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
  if (a.sjabloonId) row['zs_Sjabloon@odata.bind'] = `/${SJABLOON_SET}(${a.sjabloonId})`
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
    controleerOvergang(huidig, status)
    const goedkeuren = status === 'goedgekeurd' && huidig.status !== 'goedgekeurd'
    if (goedkeuren) notitie = notitieBijGoedkeuren(notitie ?? huidig.beoordelingsnotitie)
    const row = toRow({ status, ...(notitie !== undefined ? { beoordelingsnotitie: notitie } : {}) })
    if (status === 'vrijgeven') Object.assign(row, vrijgeverVelden())
    if (goedkeuren) row.zs_teaminstellingen = await teaminstellingenVoor(huidig)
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
  'naam', 'sjabloonId', 'omschrijving', 'afdeling', 'verantwoordelijke', 'thema',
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

/**
 * Bij Goedkeuren legt het portaal de Teams-instellingen van het sjabloon vast in de aanvraag. Het achtergrondproces
 * maakt het team daarmee aan, ook als het sjabloon daarna nog verandert of wordt gedeactiveerd. Een onvolledige
 * aanvraag wordt geweigerd: na Goedkeuren liggen de gegevens vast en zou het aanmaken mislukken.
 */
async function teaminstellingenVoor(aanvraag: Aanvraag): Promise<string> {
  const sjabloon = (await sjabloonService.lijst()).find((s) => s.id === aanvraag.sjabloonId)
  if (!sjabloon) throw new Error('Deze aanvraag heeft geen (bestaand) type team. Kies eerst een type team en sla de aanvraag op.')
  const fouten = goedkeurFouten(aanvraag, sjabloon.voorvoegsel)
  if (fouten.length) throw new Error(`Goedkeuren kan nog niet. ${fouten.join(' ')}`)
  return JSON.stringify(naarGraph(sjabloon.instellingen))
}

function controleerOvergang(huidig: Aanvraag, naar: StatusKey) {
  if (!magNaarStatus(huidig.status, naar, huidig.afsluitwijze, aanmakenMislukt(huidig)))
    throw new Error(`Van "${statusDef(huidig.status).label}" kan een aanvraag niet naar "${statusDef(naar).label}".`)
}

// ── Demo-opslag (lokaal) ────────────────────────────────────────────────────

const STORE_KEY = 'demo-aanvragen-v4'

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
  resetDemoSjablonen()
  window.location.reload()
}

const slug = (naam: string) =>
  naam
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')

/**
 * Bootst de Logic App na: Goedgekeurd wordt na enkele seconden Aangemaakt, Vrijgeven wordt Vrijgegeven,
 * Archiveren wordt Gearchiveerd (met Bewaren tot) en Verwijderen wordt Verwijderd.
 */
const ACHTERGROND: StatusKey[] = ['goedgekeurd', 'vrijgeven', 'archiveren', 'verwijderen']

const simuleerAchtergrondproces = (id: string) => {
  window.setTimeout(() => {
    const items = load()
    const item = items.find((a) => a.id === id)
    if (!item || !ACHTERGROND.includes(item.status)) return
    if (item.status === 'vrijgeven') item.status = 'vrijgegeven'
    else if (item.status === 'archiveren') {
      item.status = 'gearchiveerd'
      item.bewarenTot = bewarenTot(item.informatiecategorieen ?? [])
    } else if (item.status === 'verwijderen') {
      item.status = 'verwijderd'
      item.teamUrl = undefined
    } else {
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
    controleerOvergang(huidig, status)
    const user = getCurrentUser()
    const goedkeuren = status === 'goedgekeurd' && huidig.status !== 'goedgekeurd'
    if (goedkeuren) notitie = notitieBijGoedkeuren(notitie ?? huidig.beoordelingsnotitie)
    await demoBewaar(id, {
      status,
      ...(notitie !== undefined ? { beoordelingsnotitie: notitie } : {}),
      ...(goedkeuren ? { teaminstellingen: await teaminstellingenVoor(huidig) } : {}),
      ...(status === 'vrijgeven'
        ? { vrijgegevenDoorNaam: user ? displayName(user) : undefined, vrijgegevenDoorEmail: user?.email, vrijgegevenOp: new Date().toISOString() }
        : {}),
    })
    if (ACHTERGROND.includes(status)) simuleerAchtergrondproces(id)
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
  /** Vraagt aan om het team af te sluiten (archiveren of verwijderen). De informatiebeheerder keurt het goed of af. */
  afsluitenAanvragen(team: MijnTeam, verzoek: Afsluitverzoek): Promise<void>
  /** Informatiecategorieën met bewaartermijn, in de volgorde van informatiebeheer. */
  informatiecategorieen(): Promise<Informatiecategorie[]>
}

const EIGENAAR_SET = 'zs_teameigenaars'
export const CATEGORIE_SET = 'zs_informatiecategories'

/** Controleert het verzoek voordat het wordt verstuurd; dezelfde regels gelden in het achtergrondproces. */
function controleerVerzoek(team: MijnTeam, v: Afsluitverzoek) {
  if (team.aanvraag.status !== 'vrijgegeven')
    throw new Error(`Dit team staat op "${statusDef(team.aanvraag.status).label}"; afsluiten aanvragen kan alleen bij een vrijgegeven team.`)
  if (v.wijze === 'archiveren' && !v.toelichting.trim()) throw new Error('Geef een toelichting.')
  if (v.wijze === 'archiveren' && !v.categorieen?.length) throw new Error('Kies ten minste één informatiecategorie.')
  if (v.wijze === 'verwijderen' && (!v.verwijderreden || !v.bevestigd)) throw new Error('Kies een reden en bevestig het verwijderen.')
}

/**
 * Een eigenaar ziet alleen zijn eigen rijen in zs_teameigenaar (tabelmachtiging op contactpersoon) en via die rijen
 * de bijbehorende aanvragen (onderliggende machtiging, alleen lezen). Afsluiten aanvragen schrijft het verzoek in de
 * eigen rij; het achtergrondproces kopieert het naar de aanvraag en zet de status.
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
  async afsluitenAanvragen(team, v) {
    controleerVerzoek(team, v)
    const verwijderen = v.wijze === 'verwijderen'
    await powerPagesFetch(`/_api/${EIGENAAR_SET}(${team.koppelingId})`, {
      method: 'PATCH',
      body: JSON.stringify({
        zs_afsluitwijze: AFSLUITWIJZE.find((o) => o.key === v.wijze)!.value,
        zs_verwijderreden: verwijderen ? VERWIJDERREDENEN.find((o) => o.key === v.verwijderreden)!.value : null,
        zs_informatiecategorieen: verwijderen ? null : JSON.stringify(v.categorieen),
        zs_bevestigd: verwijderen ? !!v.bevestigd : false,
        zs_archiveringsreden: v.toelichting.trim(),
        // Als laatste: op deze kolom start de Logic App.
        zs_archiveringaangevraagdop: new Date().toISOString(),
      }),
    })
  },
  async informatiecategorieen() {
    const res = await powerPagesFetch<{ value: Row[] }>(
      odataUrl(CATEGORIE_SET, {
        $select: 'zs_informatiecategorieid,zs_naam,zs_omschrijving,zs_bewaartermijnjaren,zs_termijntoelichting,zs_volgorde',
        $filter: 'statecode eq 0',
        $orderby: 'zs_volgorde asc,zs_naam asc',
      }),
    )
    return (res?.value ?? []).map((r) => ({
      id: r.zs_informatiecategorieid as string,
      naam: r.zs_naam as string,
      omschrijving: (r.zs_omschrijving as string) ?? undefined,
      jaren: (r.zs_bewaartermijnjaren as number) ?? 0,
      toelichting: (r.zs_termijntoelichting as string) ?? undefined,
    }))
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
  async afsluitenAanvragen(team, v) {
    const huidig = load().find((a) => a.id === team.aanvraag.id)
    if (!huidig) throw new Error('Team niet gevonden.')
    controleerVerzoek({ ...team, aanvraag: huidig }, v)
    const user = getCurrentUser()
    const verwijderen = v.wijze === 'verwijderen'
    // Bootst la-teams-archiefverzoek na: die kopieert het verzoek en zet de aanvraag op Afsluiten aangevraagd.
    await demoBewaar(huidig.id, {
      status: 'afsluitenAangevraagd',
      afsluitwijze: v.wijze,
      verwijderreden: verwijderen ? v.verwijderreden : undefined,
      informatiecategorieen: verwijderen ? undefined : v.categorieen,
      bevestigd: verwijderen ? !!v.bevestigd : false,
      archiveringsreden: v.toelichting.trim(),
      archiveringAangevraagdDoor: user ? displayName(user) : undefined,
    })
    window.dispatchEvent(new CustomEvent('aanvragen-gewijzigd'))
  },
  async informatiecategorieen() {
    await delay()
    return DEMO_CATEGORIEEN
  },
}

export const teamService: TeamService = isPowerPages() ? dataverseTeamService : demoTeamService
