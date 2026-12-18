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
  { key: 'goedgekeurd', value: 100000002, label: 'Goedgekeurd', uitleg: 'Goedgekeurd. Het team wordt aangemaakt met de informatiebeheerders als eigenaar.' },
  { key: 'aangemaakt', value: 100000003, label: 'Aangemaakt', uitleg: 'Het team is aangemaakt. Een informatiebeheerder controleert het resultaat.', automatisch: true },
  { key: 'vrijgeven', value: 100000006, label: 'Vrijgeven', uitleg: 'Het team is gecontroleerd. De eigenaren uit de aanvraag worden nu toegevoegd.' },
  { key: 'vrijgegeven', value: 100000004, label: 'Vrijgegeven', uitleg: 'De eigenaren hebben toegang en het team is klaar voor gebruik.', automatisch: true },
  { key: 'afgewezen', value: 100000005, label: 'Afgewezen', uitleg: 'De aanvraag is niet goedgekeurd. Zie de toelichting.' },
  { key: 'archiveringAangevraagd', value: 100000007, label: 'Archivering aangevraagd', uitleg: 'Een eigenaar vraagt om het team te archiveren. Keur goed met Archiveren, of wijs af: dan gaat het terug naar Vrijgegeven.' },
  { key: 'archiveren', value: 100000008, label: 'Archiveren', uitleg: 'Goedgekeurd. Het achtergrondproces archiveert het team.' },
  { key: 'gearchiveerd', value: 100000009, label: 'Gearchiveerd', uitleg: 'Het team is gearchiveerd. Leden kunnen het nog lezen, maar er niets meer in plaatsen.', automatisch: true },
]

/** Alle stappen van het proces, in volgorde (zonder Afgewezen). */
export const PROCES_STAPPEN: StatusKey[] = ['nieuw', 'inBehandeling', 'goedgekeurd', 'aangemaakt', 'vrijgeven', 'vrijgegeven']

/** Stappen van het archiveren, na Vrijgegeven. */
export const ARCHIEF_STAPPEN: StatusKey[] = ['archiveringAangevraagd', 'archiveren', 'gearchiveerd']
export const isArchiefStatus = (s: StatusKey) => ARCHIEF_STAPPEN.includes(s)

/** Kolommen op het kanbanbord. Vrijgegeven aanvragen zijn klaar en staan in een eigen lijst. */
export const BORD_KOLOMMEN: StatusKey[] = PROCES_STAPPEN.filter((s) => s !== 'vrijgegeven')
/** Kolommen van het bord met archiveringsverzoeken. Gearchiveerde teams staan in de lijst met teams. */
export const ARCHIEF_KOLOMMEN: StatusKey[] = ['archiveringAangevraagd', 'archiveren']

/** Statussen waarin het team bestaat; de eigenaren zien het onder Mijn teams. */
export const TEAM_STATUSSEN: StatusKey[] = ['vrijgegeven', ...ARCHIEF_STAPPEN]

/** Statussen waarin het achtergrondproces bezig is; dan ververst de app vanzelf. */
export const ACHTERGROND_BEZIG: StatusKey[] = ['goedgekeurd', 'vrijgeven', 'archiveren']

/**
 * Toegestane statusovergangen. Een aanvraag schuift steeds één stap op en gaat nooit terug,
 * behalve van In behandeling terug naar Nieuwe aanvraag. Afwijzen kan alleen vanuit In behandeling.
 * Goedgekeurd → Aangemaakt en Vrijgeven → Vrijgegeven staan hier niet in: die stappen zet alleen het
 * achtergrondproces, zodra het team is aangemaakt of de eigenaren zijn toegevoegd.
 * Archiveren: een eigenaar vraagt het aan in Mijn teams (Vrijgegeven → Archivering aangevraagd, gezet door het
 * achtergrondproces). De informatiebeheerder keurt goed (Archiveren) of wijst af (terug naar Vrijgegeven).
 * Archiveren → Gearchiveerd zet het achtergrondproces.
 */
export const STATUS_OVERGANGEN: Record<StatusKey, StatusKey[]> = {
  nieuw: ['inBehandeling'],
  inBehandeling: ['nieuw', 'goedgekeurd', 'afgewezen'],
  goedgekeurd: [],
  aangemaakt: ['vrijgeven'],
  vrijgeven: [],
  vrijgegeven: [],
  afgewezen: [],
  archiveringAangevraagd: ['archiveren', 'vrijgegeven'],
  archiveren: [],
  gearchiveerd: [],
}

/** Een archiveringsverzoek afwijzen: de informatiebeheerder zet het team terug op Vrijgegeven, met een toelichting. */
export const isArchiefAfwijzing = (van: StatusKey, naar: StatusKey) => van === 'archiveringAangevraagd' && naar === 'vrijgegeven'

export const magNaarStatus = (van: StatusKey, naar: StatusKey): boolean =>
  van === naar || STATUS_OVERGANGEN[van].includes(naar)

/** Statussen die je vanuit `van` kunt kiezen (inclusief de huidige), in procesvolgorde. */
export const kiesbareStatussen = (van: StatusKey): StatusDef[] =>
  STATUSSEN.filter((s) => magNaarStatus(van, s.key))

/** Vanaf Goedgekeurd liggen de gegevens vast; ook een afgewezen aanvraag is niet meer te wijzigen. */
export const isBewerkbaar = (status: StatusKey): boolean => status === 'nieuw' || status === 'inBehandeling'

export const statusDef = (key: StatusKey): StatusDef => STATUSSEN.find((s) => s.key === key)!
export const statusFromValue = (value: number): StatusKey =>
  STATUSSEN.find((s) => s.value === value)?.key ?? 'nieuw'

export const label = (options: Option[], value: number | undefined): string =>
  options.find((o) => o.value === value)?.label ?? '—'

export const STANDAARD_KANALEN = ['Algemeen']
