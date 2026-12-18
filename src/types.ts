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
  typeTeam: number
  naam: string
  omschrijving?: string
  afdeling: number
  verantwoordelijke: Persoon
  thema: number
  eigenaren: Persoon[]
  kanalen: Kanaal[]
  status: StatusKey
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
  'typeTeam' | 'naam' | 'omschrijving' | 'afdeling' | 'verantwoordelijke' | 'thema' | 'eigenaren' | 'kanalen'
>

/** Een team waarvan de aangemelde gebruiker eigenaar of verantwoordelijke is (koppeltabel zs_teameigenaar). */
export interface MijnTeam {
  /** zs_teameigenaarid: de koppeling van deze gebruiker met de aanvraag. */
  koppelingId: string
  aanvraag: Aanvraag
  /** Wanneer deze gebruiker voor het laatst om afsluiten vroeg. */
  archiveringAangevraagdOp?: string
}
