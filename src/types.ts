// Domeinmodel van een Teams-aanvraag. Komt overeen met Dataverse-tabel zs_teamsaanvraag.

export type StatusKey =
  | 'nieuw'
  | 'inBehandeling'
  | 'goedgekeurd'
  | 'aangemaakt'
  | 'vrijgeven'
  | 'vrijgegeven'
  | 'afgewezen'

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
