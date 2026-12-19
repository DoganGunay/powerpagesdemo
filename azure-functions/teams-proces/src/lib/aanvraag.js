// Zet een rij uit Dataverse-tabel zs_teamsaanvraag (zoals de Logic App die doorgeeft) om naar
// de invoer voor het aanmaken van een team, en controleert die invoer.
// Puur en zonder netwerk, zodat het ook in de orchestrator en in tests te gebruiken is.

export const STATUS_GOEDGEKEURD = 100000002
export const STATUS_VRIJGEGEVEN = 100000004
/** Door de informatiebeheerder gezet; het achtergrondproces voegt de eigenaren toe en zet daarna Vrijgegeven. */
export const STATUS_VRIJGEVEN = 100000006
/** Door het achtergrondproces gezet zodra een eigenaar in het portaal vraagt om het team af te sluiten. */
export const STATUS_AFSLUITEN_AANGEVRAAGD = 100000007
/** Door de informatiebeheerder gezet; het achtergrondproces archiveert het team en zet daarna Gearchiveerd. */
export const STATUS_ARCHIVEREN = 100000008
export const STATUS_GEARCHIVEERD = 100000009
/** Door de informatiebeheerder gezet; het achtergrondproces verwijdert het team en zet daarna Verwijderd. */
export const STATUS_VERWIJDEREN = 100000010
export const STATUS_VERWIJDERD = 100000011
/**
 * Statussen waarin een team bestaat en de eigenaren het in het portaal onder Mijn teams zien. (Verwijderde teams
 * houden hun koppelingen, maar hoeven niet meer te worden bijgewerkt.)
 */
export const STATUSSEN_MET_EIGENAREN = [
  STATUS_VRIJGEGEVEN,
  STATUS_AFSLUITEN_AANGEVRAAGD,
  STATUS_ARCHIVEREN,
  STATUS_GEARCHIVEERD,
  STATUS_VERWIJDEREN,
]

/** Keuze zs_afsluitwijze: hoe de eigenaar het team wil afsluiten. */
export const AFSLUITWIJZE = { archiveren: 100000000, verwijderen: 100000001 }

/** Namen van het standaardkanaal dat Teams zelf aanmaakt. Die slaan we over. */
const STANDAARDKANAAL = new Set(['algemeen', 'general'])

// Regels voor kanaalnamen in Teams: maximaal 50 tekens, niet ~ # % & * { } + / \ : < > ? | ' " , en geen "..",
// niet beginnen met _ of . en niet eindigen op een punt.
const VERBODEN_IN_KANAAL = /[~#%&*{}+/\\:<>?|'",]/g

export const kanaalNaam = (naam) => {
  let n = String(naam ?? '')
    .replace(VERBODEN_IN_KANAAL, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+/g, ' ')
    .replace(/-{2,}/g, '-')
    .trim()
  n = n.replace(/^[_.\-\s]+/, '').slice(0, 50).replace(/[.\-\s]+$/, '')
  return n
}

const parseJson = (waarde, veld) => {
  if (Array.isArray(waarde)) return waarde
  if (waarde == null || waarde === '') return []
  try {
    const v = JSON.parse(waarde)
    if (!Array.isArray(v)) throw new Error('geen lijst')
    return v
  } catch {
    throw new InvoerFout(`${veld} bevat geen geldige JSON-lijst`)
  }
}

export class InvoerFout extends Error {}

/**
 * Toegestane Teams-instellingen per groep, zoals Graph ze kent bij POST /teams. Alleen deze sleutels gaan mee, zodat
 * een gewijzigde kolom in Dataverse nooit iets anders aan het team kan zetten.
 */
const INSTELLINGEN = {
  memberSettings: ['allowCreateUpdateChannels', 'allowCreatePrivateChannels', 'allowDeleteChannels', 'allowAddRemoveApps',
    'allowCreateUpdateRemoveTabs', 'allowCreateUpdateRemoveConnectors'],
  guestSettings: ['allowCreateUpdateChannels', 'allowDeleteChannels'],
  messagingSettings: ['allowUserEditMessages', 'allowUserDeleteMessages', 'allowOwnerDeleteMessages', 'allowTeamMentions',
    'allowChannelMentions'],
  funSettings: ['allowGiphy', 'allowStickersAndMemes', 'allowCustomMemes'],
}

/**
 * Leest zs_teaminstellingen: de instellingen van het sjabloon, door het portaal vastgelegd bij Goedkeuren.
 * Ontbreekt de kolom (oudere aanvraag), dan undefined: het team krijgt dan de standaard van Teams.
 * @returns {undefined | { visibility?: 'private'|'public', memberSettings?: object, guestSettings?: object,
 *   messagingSettings?: object, funSettings?: object }}
 */
export const leesTeaminstellingen = (waarde) => {
  if (waarde == null || waarde === '') return undefined
  let v = waarde
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v)
    } catch {
      throw new InvoerFout('zs_teaminstellingen bevat geen geldige JSON')
    }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new InvoerFout('zs_teaminstellingen is geen object')
  const uit = {}
  if (v.visibility === 'private' || v.visibility === 'public') uit.visibility = v.visibility
  for (const [groep, sleutels] of Object.entries(INSTELLINGEN)) {
    const bron = v[groep]
    if (!bron || typeof bron !== 'object') continue
    const doel = {}
    for (const k of sleutels) if (typeof bron[k] === 'boolean') doel[k] = bron[k]
    if (groep === 'funSettings' && (bron.giphyContentRating === 'moderate' || bron.giphyContentRating === 'strict'))
      doel.giphyContentRating = bron.giphyContentRating
    if (Object.keys(doel).length) uit[groep] = doel
  }
  return Object.keys(uit).length ? uit : undefined
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * @param {Record<string, unknown>} rij Dataverse-rij met zs_-kolommen
 * @param {{ status?: number, teamVerplicht?: boolean, eigenarenVerplicht?: boolean, afsluitwijze?: 'archiveren' | 'verwijderen' }} [opties]
 *   verwachte status (standaard Goedgekeurd), of zs_teamid gevuld moet zijn (vanaf vrijgeven), en bij afsluiten
 *   welke keuze de eigenaar gemaakt moet hebben
 * @returns {{ aanvraagId: string, kenmerk: string, naam: string, omschrijving: string, teamId?: string,
 *   eigenaren: {naam?: string, upn?: string, entraId?: string}[],
 *   kanalen: {naam: string, omschrijving?: string, prive: boolean}[] }}
 */
export const leesAanvraag = (
  rij,
  { status: verwacht = STATUS_GOEDGEKEURD, teamVerplicht = false, eigenarenVerplicht = true, afsluitwijze } = {},
) => {
  if (!rij || typeof rij !== 'object') throw new InvoerFout('Geen aanvraag ontvangen')

  const aanvraagId = String(rij.zs_teamsaanvraagid ?? '').trim()
  if (!GUID.test(aanvraagId)) throw new InvoerFout('zs_teamsaanvraagid ontbreekt of is geen GUID')

  const naam = String(rij.zs_naam ?? '').trim()
  if (!naam) throw new InvoerFout('zs_naam (naam van het team) ontbreekt')
  if (naam.length > 256) throw new InvoerFout('zs_naam is langer dan 256 tekens')

  const status = rij.zs_status == null ? undefined : Number(rij.zs_status)
  if (status !== undefined && status !== verwacht)
    throw new InvoerFout(`Aanvraag heeft status ${status}; verwacht ${verwacht}`)

  const teamId = String(rij.zs_teamid ?? '').trim() || undefined
  if (teamVerplicht && !GUID.test(teamId ?? '')) throw new InvoerFout('zs_teamid ontbreekt: het team is nog niet aangemaakt')

  // Eigenaren: [{naam,email,id,entraId}], email = UPN, entraId = Entra object-ID
  const gezien = new Set()
  const eigenaren = []
  for (const e of parseJson(rij.zs_eigenaren, 'zs_eigenaren')) {
    const entraId = GUID.test(String(e?.entraId ?? '')) ? String(e.entraId).toLowerCase() : undefined
    const upn = typeof e?.email === 'string' && e.email.includes('@') ? e.email.trim().toLowerCase() : undefined
    if (!entraId && !upn) continue
    const sleutel = entraId ?? upn
    if (gezien.has(sleutel)) continue
    gezien.add(sleutel)
    eigenaren.push({ naam: e?.naam || upn || entraId, upn, entraId })
  }
  if (eigenarenVerplicht && eigenaren.length === 0) throw new InvoerFout('Geen eigenaren met een Entra-ID of UPN in zs_eigenaren')

  // Kanalen: [{naam,omschrijving,prive}]
  const namen = new Set()
  const kanalen = []
  for (const k of parseJson(rij.zs_kanalen, 'zs_kanalen')) {
    const n = kanaalNaam(k?.naam)
    if (!n || STANDAARDKANAAL.has(n.toLowerCase()) || namen.has(n.toLowerCase())) continue
    namen.add(n.toLowerCase())
    kanalen.push({
      naam: n,
      omschrijving: typeof k?.omschrijving === 'string' ? k.omschrijving.slice(0, 1024) : undefined,
      prive: k?.prive === true,
    })
  }

  const afsluiting = afsluitwijze ? leesAfsluiting(rij, afsluitwijze) : undefined
  const teaminstellingen = leesTeaminstellingen(rij.zs_teaminstellingen)

  return {
    aanvraagId: aanvraagId.toLowerCase(),
    // Leesbaar kenmerk voor meldingen en de teambeschrijving.
    kenmerk: String(rij.zs_nummer ?? '').trim() || aanvraagId.toLowerCase(),
    naam,
    omschrijving: String(rij.zs_omschrijving ?? '').trim(),
    teamId: teamId?.toLowerCase(),
    eigenaren,
    kanalen,
    ...(teaminstellingen ? { teaminstellingen } : {}),
    ...(afsluiting ? { afsluiting } : {}),
  }
}

/**
 * Het afsluitverzoek van de eigenaar. Verwijderen gebeurt alleen als de eigenaar daar zelf om vroeg en de
 * bevestiging aanvinkte; zo kan een verkeerd gezette status nooit een team met inhoud vernietigen.
 * Bij archiveren geven oudere verzoeken (van vóór Team afsluiten) geen keuze en geen categorieën mee.
 * @returns {{ wijze: 'archiveren' | 'verwijderen', categorieen: {id: string, naam: string, jaren: number}[], bevestigd: boolean }}
 */
export const leesAfsluiting = (rij, verwacht) => {
  const waarde = rij.zs_afsluitwijze == null ? undefined : Number(rij.zs_afsluitwijze)
  const wijze = Object.keys(AFSLUITWIJZE).find((k) => AFSLUITWIJZE[k] === waarde)
  const bevestigd = rij.zs_bevestigd === true
  if (verwacht === 'verwijderen') {
    if (wijze !== 'verwijderen') throw new InvoerFout('De eigenaar heeft niet om verwijderen gevraagd (zs_afsluitwijze)')
    if (!bevestigd) throw new InvoerFout('De eigenaar heeft het verwijderen niet bevestigd (zs_bevestigd)')
  } else if (wijze && wijze !== verwacht) {
    throw new InvoerFout(`De eigenaar vroeg om ${wijze}, niet om ${verwacht}`)
  }
  const categorieen = []
  for (const c of parseJson(rij.zs_informatiecategorieen, 'zs_informatiecategorieen')) {
    const jaren = Number(c?.jaren)
    if (!c?.naam && !c?.id) continue
    categorieen.push({
      id: GUID.test(String(c?.id ?? '')) ? String(c.id).toLowerCase() : '',
      naam: String(c?.naam ?? '').trim(),
      jaren: Number.isFinite(jaren) && jaren > 0 ? Math.floor(jaren) : 0,
    })
  }
  return { wijze: wijze ?? verwacht, categorieen, bevestigd }
}

/** Langste bewaartermijn in jaren. */
export const langsteTermijn = (categorieen) => categorieen.reduce((m, c) => Math.max(m, c.jaren ?? 0), 0)

/** Bewaren tot: de datum (jjjj-mm-dd, UTC) plus het aantal jaren. 29 februari wordt 1 maart in een gewoon jaar. */
export const bewarenTot = (vanaf, jaren) => {
  const d = new Date(vanaf)
  return new Date(Date.UTC(d.getUTCFullYear() + jaren, d.getUTCMonth(), d.getUTCDate())).toISOString().slice(0, 10)
}

export const kenmerkTekst = (kenmerk) => `Teams-aanvraag ${kenmerk}`

/**
 * Open extensie op de Microsoft 365-groep met de GUID van de aanvraag. Na het aanmaken neemt die de rol van de
 * markering in de beschrijving over, zodat gebruikers in Teams geen technische tekst zien.
 */
export const EXTENSIE = 'nl.teamsaanvragen.aanvraag'

/** Hoort deze groep bij de aanvraag? Kijkt naar de extensie ($expand=extensions) en naar de markering in de beschrijving. */
export const groepHoortBijAanvraag = (groep, aanvraagId) =>
  aanvraagIdVanGroep(groep) === String(aanvraagId).toLowerCase() || hoortBijAanvraag(groep?.description, aanvraagId)

/** GUID van de aanvraag uit de extensie van de groep, of anders uit de markering in de beschrijving. */
export const aanvraagIdVanGroep = (groep) => {
  const id = (groep?.extensions ?? []).find((e) => e.id === EXTENSIE || e.extensionName === EXTENSIE)?.aanvraagId
  if (GUID.test(String(id ?? ''))) return String(id).toLowerCase()
  return MARKERING.exec(String(groep?.description ?? ''))?.[1]?.toLowerCase()
}

export const MARKERING = /\[aanvraag:([0-9a-f-]{36})\]/i
export const zonderMarkering = (tekst) => String(tekst ?? '').replace(MARKERING, '').trim()

/**
 * Vaste, afgebakende markering met de GUID van de aanvraag. Hieraan herkennen we tijdens het aanmaken ons eigen team;
 * de GUID is uniek en onveranderlijk, en door de haken matcht TA-1000 nooit op TA-10000.
 */
export const aanvraagMarkering = (aanvraagId) => `[aanvraag:${String(aanvraagId).toLowerCase()}]`

export const hoortBijAanvraag = (beschrijving, aanvraagId) =>
  String(beschrijving ?? '').toLowerCase().includes(aanvraagMarkering(aanvraagId))

/** Beschrijving van het team (max. 1024 tekens), met het kenmerk en de markering van de aanvraag aan het eind. */
export const teamBeschrijving = (aanvraag) => {
  const staart = `(${kenmerkTekst(aanvraag.kenmerk)}) ${aanvraagMarkering(aanvraag.aanvraagId)}`
  const ruimte = 1024 - staart.length - 1
  const tekst = aanvraag.omschrijving.length > ruimte ? `${aanvraag.omschrijving.slice(0, ruimte - 1)}…` : aanvraag.omschrijving
  return tekst ? `${tekst} ${staart}` : staart
}

/**
 * Leest de informatiebeheerders uit app-instelling INFORMATIEBEHEERDERS: UPN's of Entra object-ID's,
 * gescheiden door komma's, puntkomma's of spaties.
 */
export const leesPersonenLijst = (tekst) => {
  const gezien = new Set()
  const lijst = []
  for (const deel of String(tekst ?? '').split(/[\s,;]+/)) {
    const w = deel.trim().toLowerCase()
    if (!w || gezien.has(w)) continue
    gezien.add(w)
    if (GUID.test(w)) lijst.push({ naam: w, entraId: w })
    else if (w.includes('@')) lijst.push({ naam: w, upn: w })
  }
  return lijst
}

/**
 * De mensen die een team in het portaal als eigenaar zien: de eigenaren uit de aanvraag plus de verantwoordelijke.
 * Op e-mailadres (UPN) ontdubbeld; wie geen e-mailadres heeft, kan niet aan een contactpersoon worden gekoppeld.
 * @returns {{ naam: string, email: string }[]}
 */
export const teamEigenaren = (rij) => {
  const uit = []
  const voegToe = (naam, email) => {
    const e = typeof email === 'string' ? email.trim().toLowerCase() : ''
    if (!e.includes('@') || uit.some((x) => x.email === e)) return
    uit.push({ naam: String(naam ?? '').trim() || e, email: e })
  }
  let eigenaren = []
  try {
    eigenaren = parseJson(rij?.zs_eigenaren, 'zs_eigenaren')
  } catch {
    eigenaren = []
  }
  for (const e of eigenaren) voegToe(e?.naam, e?.email)
  voegToe(rij?.zs_verantwoordelijkenaam, rij?.zs_verantwoordelijkeemail)
  return uit
}
