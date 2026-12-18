// Domeinmodel van een Teams-aanvraag. Komt overeen met Dataverse-tabel zs_teamsaanvraag.

export type StatusKey =
  | 'nieuw'
  | 'inBehandeling'
  | 'goedgekeurd'
  | 'aangemaakt'
  | 'vrijgeven'
  | 'vrijgegeven'
  | 'afgewezen'
  | 'afsluitenAangevraagd'
  | 'archiveren'
  | 'gearchiveerd'
  | 'verwijderen'
  | 'verwijderd'

/** Hoe de eigenaar het team wil afsluiten. */
export type Afsluitwijze = 'archiveren' | 'verwijderen'
export type Verwijderreden = 'klaar' | 'nietGebruikt'

/** Soort informatie met bewaartermijn (tabel zs_informatiecategorie, beheerd door informatiebeheer). */
export interface Informatiecategorie {
  id: string
  naam: string
  omschrijving?: string
  jaren: number
  toelichting?: string
}

/** Momentopname van een gekozen categorie, zoals bewaard in zs_informatiecategorieen. */
export type GekozenCategorie = Pick<Informatiecategorie, 'id' | 'naam' | 'jaren'>

/** Wat de eigenaar opgeeft bij Team afsluiten. */
export interface Afsluitverzoek {
  wijze: Afsluitwijze
  toelichting: string
  /** Bij archiveren: de soorten informatie in het team. */
  categorieen?: GekozenCategorie[]
  /** Bij verwijderen: de reden, en dat de eigenaar de bijbehorende verklaring heeft aangevinkt. */
  verwijderreden?: Verwijderreden
  bevestigd?: boolean
}

/** Gebruiker uit de Dataverse-tabel User (systemuser). `email` bevat de UPN waarmee Graph de gebruiker vindt. */
export interface Persoon {
  naam: string
  email: string
  /** systemuserid in Dataverse (ontbreekt bij oudere aanvragen). */
  id?: string
  /** Object-ID in Entra ID (azureactivedirectoryobjectid), voor de Logic App. */
  entraId?: string
  functie?: string
  afdeling?: string
}

export interface Kanaal {
  naam: string
  omschrijving?: string
  prive?: boolean
}

export interface Aanvraag {
  id: string
  nummer?: string
  /** Type team: verwijzing naar het sjabloon (zs_teamsjabloon). */
  sjabloonId: string
  naam: string
  omschrijving?: string
  afdeling: number
  verantwoordelijke: Persoon
  thema: number
  eigenaren: Persoon[]
  kanalen: Kanaal[]
  status: StatusKey
  /** Teams-instellingen van het sjabloon, vastgelegd bij Goedkeuren (JSON in de vorm van Microsoft Graph). */
  teaminstellingen?: string
  beoordelingsnotitie?: string
  teamUrl?: string
  /** Toelichting die de eigenaar gaf bij Team afsluiten (kolom zs_archiveringsreden). */
  archiveringsreden?: string
  archiveringAangevraagdDoor?: string
  afsluitwijze?: Afsluitwijze
  verwijderreden?: Verwijderreden
  informatiecategorieen?: GekozenCategorie[]
  bevestigd?: boolean
  /** Gezet door het achtergrondproces bij archiveren (jjjj-mm-dd). */
  bewarenTot?: string
  aanvragerNaam?: string
  aanvragerEmail?: string
  /** Informatiebeheerder die op Vrijgeven drukte, met het moment waarop. */
  vrijgegevenDoorNaam?: string
  vrijgegevenDoorEmail?: string
  vrijgegevenOp?: string
  aangemaaktOp: string
  gewijzigdOp: string
}

export type NieuweAanvraag = Pick<
  Aanvraag,
  'sjabloonId' | 'naam' | 'omschrijving' | 'afdeling' | 'verantwoordelijke' | 'thema' | 'eigenaren' | 'kanalen'
>

/** Een team waarvan de aangemelde gebruiker eigenaar of verantwoordelijke is (koppeltabel zs_teameigenaar). */
export interface MijnTeam {
  /** zs_teameigenaarid: de koppeling van deze gebruiker met de aanvraag. */
  koppelingId: string
  aanvraag: Aanvraag
  /** Wanneer deze gebruiker voor het laatst om afsluiten vroeg. */
  archiveringAangevraagdOp?: string
}

// ── Sjablonen (type team) ───────────────────────────────────────────────────

export type Zichtbaarheid = 'prive' | 'openbaar'
export type GiphyFilter = 'gemiddeld' | 'streng'

/** De Teams-instellingen van een sjabloon. Komen overeen met memberSettings, guestSettings enz. in Microsoft Graph. */
export interface Teaminstellingen {
  zichtbaarheid: Zichtbaarheid
  ledenKanalenBeheren: boolean
  ledenPrivekanalen: boolean
  ledenKanalenVerwijderen: boolean
  ledenApps: boolean
  ledenTabbladen: boolean
  ledenConnectors: boolean
  gastenKanalenBeheren: boolean
  gastenKanalenVerwijderen: boolean
  berichtenBewerken: boolean
  berichtenVerwijderen: boolean
  eigenaarBerichtenVerwijderen: boolean
  teamVermeldingen: boolean
  kanaalVermeldingen: boolean
  giphy: boolean
  giphyFilter: GiphyFilter
  stickers: boolean
  aangepasteMemes: boolean
}

export type Schakelaar = Exclude<keyof Teaminstellingen, 'zichtbaarheid' | 'giphyFilter'>

/** Een type team (tabel zs_teamsjabloon), beheerd door informatiebeheerders onder Instellingen. */
export interface Teamsjabloon {
  id: string
  naam: string
  omschrijving?: string
  /** Voorvoegsel van de teamnaam volgens de naamconventie, bijvoorbeeld PRJ. */
  voorvoegsel: string
  icoon: string
  volgorde: number
  actief: boolean
  instellingen: Teaminstellingen
}

export type NieuwSjabloon = Omit<Teamsjabloon, 'id'>
