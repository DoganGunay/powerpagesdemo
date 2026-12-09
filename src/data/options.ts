// Keuzelijsten. De waarden komen overeen met de choice-kolommen in Dataverse
// (zie dataverse/datamodel.json). Pas ze hier aan als je omgeving andere waarden gebruikt.
import type { StatusKey } from '../types'

export interface Option {
  value: number
  label: string
  omschrijving?: string
}

export const TYPE_TEAM: Option[] = [
  { value: 100000000, label: 'Project', omschrijving: 'Tijdelijk team rond een project met een duidelijke einddatum.' },
  { value: 100000001, label: 'Kennis', omschrijving: 'Kennis delen en vastleggen binnen een vakgebied of netwerk.' },
  { value: 100000002, label: 'Overleg', omschrijving: 'Vaste overlegstructuur, zoals een werkgroep of commissie.' },
  { value: 100000003, label: 'Samenwerking', omschrijving: 'Doorlopende samenwerking binnen of tussen afdelingen.' },
]

export const AFDELINGEN: Option[] = [
  { value: 100000000, label: 'Spoedeisende Hulp' },
  { value: 100000001, label: 'Intensive Care' },
  { value: 100000002, label: 'Cardiologie' },
  { value: 100000003, label: 'Kindergeneeskunde' },
  { value: 100000004, label: 'Verloskunde & Gynaecologie' },
  { value: 100000005, label: 'Radiologie' },
  { value: 100000006, label: 'Klinische Chemie & Laboratorium' },
  { value: 100000007, label: 'Apotheek' },
  { value: 100000008, label: 'Operatiekamers' },
  { value: 100000009, label: 'Verpleegafdeling Interne Geneeskunde' },
  { value: 100000010, label: 'ICT & Informatiebeheer' },
  { value: 100000011, label: 'HR & Opleidingen' },
  { value: 100000012, label: 'Facilitair Bedrijf' },
  { value: 100000013, label: 'Kwaliteit & Veiligheid' },
]

export const THEMAS: Option[] = [
  { value: 100000000, label: 'Patiëntenzorg' },
  { value: 100000001, label: 'Kwaliteit & Patiëntveiligheid' },
  { value: 100000002, label: 'Onderwijs & Opleiding' },
  { value: 100000003, label: 'Onderzoek & Innovatie' },
  { value: 100000004, label: 'Bedrijfsvoering' },
  { value: 100000005, label: 'ICT & Digitale Zorg' },
  { value: 100000006, label: 'Personeel & Organisatie' },
]

export interface StatusDef {
  key: StatusKey
  value: number
  label: string
  uitleg: string
  /** Wordt deze status door een achtergrondproces gezet? */
  automatisch?: boolean
}

export const STATUSSEN: StatusDef[] = [
  { key: 'nieuw', value: 100000000, label: 'Nieuwe aanvraag', uitleg: 'De aanvraag is ingediend en wacht op een informatiebeheerder.' },
  { key: 'inBehandeling', value: 100000001, label: 'In behandeling', uitleg: 'Een informatiebeheerder controleert de ingevulde velden.' },
  { key: 'goedgekeurd', value: 100000002, label: 'Goedgekeurd', uitleg: 'Goedgekeurd. Het team wordt automatisch aangemaakt.' },
  { key: 'aangemaakt', value: 100000003, label: 'Aangemaakt', uitleg: 'Het team is aangemaakt. Een informatiebeheerder controleert het resultaat.', automatisch: true },
  { key: 'vrijgegeven', value: 100000004, label: 'Vrijgegeven', uitleg: 'De eigenaren hebben toegang en het team is klaar voor gebruik.' },
  { key: 'afgewezen', value: 100000005, label: 'Afgewezen', uitleg: 'De aanvraag is niet goedgekeurd. Zie de toelichting.' },
]

/** Kolommen op het kanbanbord, in volgorde van het proces. */
export const BORD_KOLOMMEN: StatusKey[] = ['nieuw', 'inBehandeling', 'goedgekeurd', 'aangemaakt', 'vrijgegeven']

export const statusDef = (key: StatusKey): StatusDef => STATUSSEN.find((s) => s.key === key)!
export const statusFromValue = (value: number): StatusKey =>
  STATUSSEN.find((s) => s.value === value)?.key ?? 'nieuw'

export const label = (options: Option[], value: number | undefined): string =>
  options.find((o) => o.value === value)?.label ?? '—'

export const STANDAARD_KANALEN = ['Algemeen']
