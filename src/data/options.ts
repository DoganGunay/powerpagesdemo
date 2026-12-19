// Keuzelijsten. De waarden komen overeen met de choice-kolommen in Dataverse
// (zie dataverse/datamodel.json). Pas ze hier aan als je omgeving andere waarden gebruikt.
import type { Aanvraag, Afsluitwijze, Informatiecategorie, StatusKey, Verwijderreden } from '../types'

export interface Option {
  value: number
  label: string
  omschrijving?: string
}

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
  { key: 'afsluitenAangevraagd', value: 100000007, label: 'Afsluiten aangevraagd', uitleg: 'Een eigenaar vraagt om het team af te sluiten: archiveren of verwijderen. Keur goed, of wijs af: dan gaat het terug naar Vrijgegeven.' },
  { key: 'archiveren', value: 100000008, label: 'Archiveren', uitleg: 'Goedgekeurd. Het achtergrondproces archiveert het team en legt de bewaartermijn vast.' },
  { key: 'gearchiveerd', value: 100000009, label: 'Gearchiveerd', uitleg: 'Het team is gearchiveerd. Leden kunnen het nog lezen, maar er niets meer in plaatsen.', automatisch: true },
  { key: 'verwijderen', value: 100000010, label: 'Verwijderen', uitleg: 'Goedgekeurd. Het achtergrondproces verwijdert het team met alle inhoud.' },
  { key: 'verwijderd', value: 100000011, label: 'Verwijderd', uitleg: 'Het team en de bijbehorende Microsoft 365-groep zijn verwijderd. Herstellen kan nog 30 dagen via een beheerder.', automatisch: true },
]

/** Alle stappen van het proces, in volgorde (zonder Afgewezen). */
export const PROCES_STAPPEN: StatusKey[] = ['nieuw', 'inBehandeling', 'goedgekeurd', 'aangemaakt', 'vrijgeven', 'vrijgegeven']

/** Alle statussen van het afsluiten, na Vrijgegeven. */
export const AFSLUIT_STATUSSEN: StatusKey[] = ['afsluitenAangevraagd', 'archiveren', 'gearchiveerd', 'verwijderen', 'verwijderd']
export const isAfsluitStatus = (s: StatusKey) => AFSLUIT_STATUSSEN.includes(s)

/** Stappen van het afsluiten, afhankelijk van wat de eigenaar koos. */
export const afsluitStappen = (wijze?: Afsluitwijze): StatusKey[] =>
  wijze === 'verwijderen' ? ['afsluitenAangevraagd', 'verwijderen', 'verwijderd'] : ['afsluitenAangevraagd', 'archiveren', 'gearchiveerd']

/** Kolommen op het kanbanbord. Vrijgegeven aanvragen zijn klaar en staan in een eigen lijst. */
export const BORD_KOLOMMEN: StatusKey[] = PROCES_STAPPEN.filter((s) => s !== 'vrijgegeven')
/** Kolommen van het bord met afsluitverzoeken. Gearchiveerde en verwijderde teams staan in de lijst met teams. */
export const AFSLUIT_KOLOMMEN: StatusKey[] = ['afsluitenAangevraagd', 'archiveren', 'verwijderen']

/** Statussen waarin het team bestaat; de eigenaren zien het onder Mijn teams. */
export const TEAM_STATUSSEN: StatusKey[] = ['vrijgegeven', ...AFSLUIT_STATUSSEN]

/** Statussen waarin het achtergrondproces bezig is; dan ververst de app vanzelf. */
export const ACHTERGROND_BEZIG: StatusKey[] = ['goedgekeurd', 'vrijgeven', 'archiveren', 'verwijderen']

/**
 * Toegestane statusovergangen. Een aanvraag schuift steeds één stap op en gaat nooit terug,
 * behalve van In behandeling terug naar Nieuwe aanvraag, en van Goedgekeurd terug naar In behandeling als het
 * aanmaken van het team is mislukt (zie aanmakenMislukt). Afwijzen kan alleen vanuit In behandeling.
 * Goedgekeurd → Aangemaakt en Vrijgeven → Vrijgegeven staan hier niet in: die stappen zet alleen het
 * achtergrondproces, zodra het team is aangemaakt of de eigenaren zijn toegevoegd.
 * Afsluiten: een eigenaar vraagt het aan in Mijn teams (Vrijgegeven → Afsluiten aangevraagd, gezet door het
 * achtergrondproces). De informatiebeheerder keurt goed (Archiveren of Verwijderen, wat de eigenaar koos) of wijst
 * af (terug naar Vrijgegeven). Archiveren → Gearchiveerd en Verwijderen → Verwijderd zet het achtergrondproces.
 */
export const STATUS_OVERGANGEN: Record<StatusKey, StatusKey[]> = {
  nieuw: ['inBehandeling'],
  inBehandeling: ['nieuw', 'goedgekeurd', 'afgewezen'],
  goedgekeurd: [],
  aangemaakt: ['vrijgeven'],
  vrijgeven: [],
  vrijgegeven: [],
  afgewezen: [],
  afsluitenAangevraagd: ['archiveren', 'verwijderen', 'vrijgegeven'],
  archiveren: [],
  gearchiveerd: [],
  verwijderen: [],
  verwijderd: [],
}

const OPNIEUW_GOEDGEKEURD = 'Opnieuw goedgekeurd.'

/**
 * Is het aanmaken van het team mislukt? Het achtergrondproces laat de status dan op Goedgekeurd staan en schrijft de
 * fout in de toelichting. Alleen de laatste melding telt, en alleen als de aanvraag daarna niet opnieuw is goedgekeurd.
 */
export const aanmakenMislukt = (a: { status: StatusKey; beoordelingsnotitie?: string }): boolean =>
  a.status === 'goedgekeurd' && eindigtMetFout(a.beoordelingsnotitie)

const eindigtMetFout = (notitie = ''): boolean => {
  const start = notitie.lastIndexOf('[Achtergrondproces ')
  if (start < 0) return false
  const laatste = notitie.slice(start)
  return (
    /^\[[^\]]*\] (Aanmaken van het team is mislukt|Achtergrondproces niet bereikbaar of mislukt \(Failed\))/.test(laatste) &&
    !laatste.includes(OPNIEUW_GOEDGEKEURD)
  )
}

/** Toelichting bij goedkeuren: sluit een eerdere foutmelding af, zodat die niet voor de nieuwe poging geldt. */
export const notitieBijGoedkeuren = (notitie = ''): string =>
  eindigtMetFout(notitie) ? `${notitie.trimEnd()}\n\n${OPNIEUW_GOEDGEKEURD}` : notitie

/** Wat er nog ontbreekt voordat een aanvraag kan worden goedgekeurd; dezelfde eisen als in het aanvraagformulier. */
export const goedkeurFouten = (a: Pick<Aanvraag, 'naam' | 'eigenaren' | 'verantwoordelijke'>, voorvoegsel?: string): string[] => {
  const naam = a.naam.trim()
  // "PRJ - Naam": het voorvoegsel telt niet mee. Na trimmen blijft van een lege naam "PRJ -" over.
  const eigen = voorvoegsel && naam.startsWith(`${voorvoegsel} -`) ? naam.slice(voorvoegsel.length + 2).trim() : naam
  return [
    ...(eigen.length < 3 ? ['Geef het team een naam van minimaal 3 tekens.'] : []),
    ...(!a.verantwoordelijke?.naam ? ['Kies een verantwoordelijke.'] : []),
    ...(a.eigenaren.length < 2 ? ['Kies minimaal twee eigenaren.'] : []),
  ]
}

/** Een afsluitverzoek afwijzen: de informatiebeheerder zet het team terug op Vrijgegeven, met een toelichting. */
export const isAfsluitAfwijzing = (van: StatusKey, naar: StatusKey) => van === 'afsluitenAangevraagd' && naar === 'vrijgegeven'

/**
 * Mag een aanvraag van `van` naar `naar`? Bij een afsluitverzoek keurt de informatiebeheerder alleen goed wat de
 * eigenaar koos: Archiveren of Verwijderen. (Oudere verzoeken zonder keuze waren archiveringsverzoeken.)
 * `mislukt`: het aanmaken is mislukt (aanmakenMislukt), dan mag een goedgekeurde aanvraag terug naar In behandeling.
 */
export const magNaarStatus = (van: StatusKey, naar: StatusKey, afsluitwijze?: Afsluitwijze, mislukt = false): boolean => {
  if (van === naar) return true
  if (mislukt && van === 'goedgekeurd' && naar === 'inBehandeling') return true
  if (!STATUS_OVERGANGEN[van].includes(naar)) return false
  if (van === 'afsluitenAangevraagd' && (naar === 'archiveren' || naar === 'verwijderen')) return naar === (afsluitwijze ?? 'archiveren')
  return true
}

/** Statussen die je vanuit `van` kunt kiezen (inclusief de huidige), in procesvolgorde. */
export const kiesbareStatussen = (van: StatusKey, afsluitwijze?: Afsluitwijze, mislukt = false): StatusDef[] =>
  STATUSSEN.filter((s) => magNaarStatus(van, s.key, afsluitwijze, mislukt))

/** Vanaf Goedgekeurd liggen de gegevens vast; ook een afgewezen aanvraag is niet meer te wijzigen. */
export const isBewerkbaar = (status: StatusKey): boolean => status === 'nieuw' || status === 'inBehandeling'

export const statusDef = (key: StatusKey): StatusDef => STATUSSEN.find((s) => s.key === key)!
export const statusFromValue = (value: number): StatusKey =>
  STATUSSEN.find((s) => s.value === value)?.key ?? 'nieuw'

export const label = (options: Option[], value: number | undefined): string =>
  options.find((o) => o.value === value)?.label ?? '—'

export const STANDAARD_KANALEN = ['Algemeen']

// ── Team afsluiten ──────────────────────────────────────────────────────────

/** Choice zs_afsluitwijze. */
export const AFSLUITWIJZE: { key: Afsluitwijze; value: number; label: string }[] = [
  { key: 'archiveren', value: 100000000, label: 'Archiveren' },
  { key: 'verwijderen', value: 100000001, label: 'Verwijderen' },
]

/** Choice zs_verwijderreden, met de bevestiging die de eigenaar daarbij moet aanvinken. */
export const VERWIJDERREDENEN: { key: Verwijderreden; value: number; label: string; bevestiging: string }[] = [
  {
    key: 'klaar',
    value: 100000000,
    label: 'Team is klaar, gegevens zijn veiliggesteld',
    bevestiging: 'Ik heb de gegevens die bewaard moeten worden zelf veiliggesteld en ga akkoord met vernietiging van het team en alle inhoud.',
  },
  {
    key: 'nietGebruikt',
    value: 100000001,
    label: 'Team is verkeerd aangemaakt of niet gebruikt',
    bevestiging: 'Het team bevat geen gegevens die bewaard moeten worden.',
  },
]

export const afsluitwijzeFromValue = (v: unknown): Afsluitwijze | undefined => AFSLUITWIJZE.find((o) => o.value === v)?.key
export const verwijderredenFromValue = (v: unknown): Verwijderreden | undefined => VERWIJDERREDENEN.find((o) => o.value === v)?.key
export const verwijderreden = (key?: Verwijderreden) => VERWIJDERREDENEN.find((o) => o.key === key)

/** Langste bewaartermijn van de gekozen categorieën, in jaren. */
export const langsteTermijn = (categorieen: Pick<Informatiecategorie, 'jaren'>[]) =>
  categorieen.reduce((max, c) => Math.max(max, c.jaren), 0)

/** Bewaren tot: vandaag (of `vanaf`) plus de langste termijn, als ISO-datum (jjjj-mm-dd). */
export const bewarenTot = (categorieen: Pick<Informatiecategorie, 'jaren'>[], vanaf = new Date()): string => {
  const d = new Date(Date.UTC(vanaf.getUTCFullYear() + langsteTermijn(categorieen), vanaf.getUTCMonth(), vanaf.getUTCDate()))
  return d.toISOString().slice(0, 10)
}
