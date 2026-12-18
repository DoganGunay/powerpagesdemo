import type { Aanvraag, GekozenCategorie, Informatiecategorie, Kanaal, Persoon, StatusKey } from '../types'

const p = (naam: string): Persoon => ({
  naam,
  email: `${naam.split(' ')[0][0].toLowerCase()}.${naam.split(' ').slice(1).join('').toLowerCase()}@ziekenhuis-demo.nl`,
})

const dagenGeleden = (d: number, uur = 9) => {
  const date = new Date()
  date.setDate(date.getDate() - d)
  date.setHours(uur, 15, 0, 0)
  return date.toISOString()
}

const k = (naam: string, omschrijving?: string, prive = false): Kanaal => ({ naam, omschrijving, prive })

let teller = 1000
const maak = (
  status: StatusKey,
  dagen: number,
  data: Omit<Aanvraag, 'id' | 'nummer' | 'status' | 'aangemaaktOp' | 'gewijzigdOp'>,
): Aanvraag => {
  teller++
  return {
    id: `demo-${teller}`,
    nummer: `TA-${teller}`,
    status,
    aangemaaktOp: dagenGeleden(dagen),
    gewijzigdOp: dagenGeleden(Math.max(0, dagen - 1), 14),
    ...data,
  }
}

const lotte = { aanvragerNaam: 'Lotte de Vries', aanvragerEmail: 'l.devries@ziekenhuis-demo.nl' }

/** Startset informatiecategorieën; gelijk aan dataverse/setup-dataverse.mjs. Termijnen zijn indicatief. */
export const DEMO_CATEGORIEEN: Informatiecategorie[] = [
  { id: 'cat-patient', naam: 'Patiëntgerelateerde informatie', omschrijving: 'Casuïstiek, MDO-stukken, informatie over individuele patiënten.', jaren: 20, toelichting: 'WGBO' },
  { id: 'cat-onderzoek', naam: 'Wetenschappelijk onderzoek', omschrijving: 'Studiedossiers, protocollen, onderzoeksdata.', jaren: 25, toelichting: '15 jaar; 25 jaar bij geneesmiddelenonderzoek' },
  { id: 'cat-kwaliteit', naam: 'Kwaliteit en veiligheid', omschrijving: 'Incidentmeldingen, audits, verbetertrajecten.', jaren: 10 },
  { id: 'cat-financieel', naam: 'Financieel en inkoop', omschrijving: 'Begrotingen, contracten, offertes.', jaren: 7, toelichting: 'fiscale bewaarplicht' },
  { id: 'cat-project', naam: 'Project en beleid', omschrijving: 'Projectplannen, besluiten, beleidsstukken.', jaren: 7 },
  { id: 'cat-personeel', naam: 'Personeel en opleiding', omschrijving: 'Roosters, opleidingsdossiers, werving.', jaren: 2, toelichting: 'na uitdiensttreding' },
  { id: 'cat-overleg', naam: 'Overleg en werkafspraken', omschrijving: "Agenda's, notulen, werkafspraken.", jaren: 2 },
  { id: 'cat-tijdelijk', naam: 'Tijdelijke informatie', omschrijving: 'Concepten en losse afstemming zonder bewaarplicht.', jaren: 0, toelichting: 'geen bewaarplicht: verwijderen ligt voor de hand' },
]

const cat = (id: string): GekozenCategorie => {
  const c = DEMO_CATEGORIEEN.find((x) => x.id === `cat-${id}`)!
  return { id: c.id, naam: c.naam, jaren: c.jaren }
}

export const DEMO_AANVRAGEN: Aanvraag[] = [
  maak('nieuw', 0, {
    sjabloonId: 'sjabloon-project',
    naam: 'PRJ - Nieuwbouw SEH',
    omschrijving: 'Afstemming tussen bouw, medische staf en facilitair over de inrichting van de nieuwe Spoedeisende Hulp.',
    afdeling: 100000000,
    verantwoordelijke: p('Sanne Jansen'),
    thema: 100000004,
    eigenaren: [p('Sanne Jansen'), p('Joris Visser')],
    kanalen: [k('Bouwplanning'), k('Inrichting behandelkamers'), k('Stuurgroep', 'Alleen voor stuurgroepleden', true)],
    ...lotte,
  }),
  maak('nieuw', 1, {
    sjabloonId: 'sjabloon-kennis',
    naam: 'KEN - Wondzorg netwerk',
    omschrijving: 'Wondconsulenten en verpleegkundigen delen protocollen, casuïstiek en scholingsmateriaal.',
    afdeling: 100000009,
    verantwoordelijke: p('Fatima El Amrani'),
    thema: 100000000,
    eigenaren: [p('Fatima El Amrani'), p('Bram Mulder')],
    kanalen: [k('Protocollen'), k('Casuïstiek'), k('Scholing')],
    aanvragerNaam: 'Fatima El Amrani',
    aanvragerEmail: 'f.elamrani@ziekenhuis-demo.nl',
  }),
  maak('inBehandeling', 2, {
    sjabloonId: 'sjabloon-overleg',
    naam: 'OVL - Medicatieveiligheidscommissie',
    omschrijving: 'Maandelijks overleg van de commissie medicatieveiligheid met agenda, notulen en actielijst.',
    afdeling: 100000007,
    verantwoordelijke: p('Peter van Dijk'),
    thema: 100000001,
    eigenaren: [p('Peter van Dijk'), p('Noor Smit')],
    kanalen: [k('Agenda & notulen'), k('Meldingen VIM', 'Vertrouwelijke incidentmeldingen', true)],
    aanvragerNaam: 'Noor Smit',
    aanvragerEmail: 'n.smit@ziekenhuis-demo.nl',
  }),
  maak('inBehandeling', 3, {
    sjabloonId: 'sjabloon-samenwerking',
    naam: 'SAM - Moeder & Kind centrum',
    omschrijving: 'Samenwerking tussen verloskunde, kindergeneeskunde en kraamzorg.',
    afdeling: 100000004,
    verantwoordelijke: p('Eva Bos'),
    thema: 100000000,
    eigenaren: [p('Eva Bos'), p('Thomas de Graaf')],
    kanalen: [k('Roosters'), k('Overdracht'), k('Kwaliteit')],
    ...lotte,
  }),
  maak('goedgekeurd', 4, {
    sjabloonId: 'sjabloon-project',
    naam: 'PRJ - Implementatie digitale ICU-dashboard',
    omschrijving: 'Invoering van een realtime dashboard voor bedbezetting en vitale parameters op de IC.',
    afdeling: 100000001,
    verantwoordelijke: p('Daan Kok'),
    thema: 100000005,
    eigenaren: [p('Daan Kok'), p('Iris Hendriks')],
    kanalen: [k('Requirements'), k('Testen'), k('Livegang')],
    aanvragerNaam: 'Iris Hendriks',
    aanvragerEmail: 'i.hendriks@ziekenhuis-demo.nl',
  }),
  maak('aangemaakt', 6, {
    sjabloonId: 'sjabloon-kennis',
    naam: 'KEN - Echografie kennisplatform',
    omschrijving: 'Kennisdeling over echografie-technieken tussen radiologie en verloskunde.',
    afdeling: 100000005,
    verantwoordelijke: p('Ruben Meijer'),
    thema: 100000002,
    eigenaren: [p('Ruben Meijer'), p('Anouk Peters')],
    kanalen: [k('Beeldbespreking'), k('Literatuur')],
    teamUrl: 'https://teams.microsoft.com/l/team/demo-echografie',
    aanvragerNaam: 'Ruben Meijer',
    aanvragerEmail: 'r.meijer@ziekenhuis-demo.nl',
  }),
  maak('vrijgegeven', 10, {
    sjabloonId: 'sjabloon-samenwerking',
    naam: 'SAM - Hartfalenpoli',
    omschrijving: 'Samenwerking tussen cardiologen, verpleegkundig specialisten en diëtisten.',
    afdeling: 100000002,
    verantwoordelijke: p('Mark de Jong'),
    thema: 100000000,
    eigenaren: [p('Mark de Jong'), p('Sophie Willems'), p('Lotte de Vries')],
    kanalen: [k('Spreekuren'), k('Patiëntvoorlichting')],
    teamUrl: 'https://teams.microsoft.com/l/team/demo-hartfalen',
    vrijgegevenDoorNaam: 'Mehmet Bakker',
    vrijgegevenDoorEmail: 'm.bakker@ziekenhuis-demo.nl',
    vrijgegevenOp: dagenGeleden(9, 11),
    ...lotte,
  }),
  maak('vrijgegeven', 14, {
    sjabloonId: 'sjabloon-overleg',
    naam: 'OVL - Opleidingscommissie AIOS',
    afdeling: 100000011,
    verantwoordelijke: p('Kim van Leeuwen'),
    thema: 100000002,
    eigenaren: [p('Kim van Leeuwen'), p('Jesse Brouwer')],
    kanalen: [k('Vergaderingen'), k('Beoordelingen', undefined, true)],
    teamUrl: 'https://teams.microsoft.com/l/team/demo-aios',
    vrijgegevenDoorNaam: 'Mehmet Bakker',
    vrijgegevenDoorEmail: 'm.bakker@ziekenhuis-demo.nl',
    vrijgegevenOp: dagenGeleden(13, 10),
    aanvragerNaam: 'Kim van Leeuwen',
    aanvragerEmail: 'k.vanleeuwen@ziekenhuis-demo.nl',
  }),
  maak('afsluitenAangevraagd', 120, {
    sjabloonId: 'sjabloon-project',
    naam: 'PRJ - Implementatie spraakherkenning',
    omschrijving: 'Invoering van spraakherkenning bij het dicteren van verslagen.',
    afdeling: 100000005,
    verantwoordelijke: p('Ruben Meijer'),
    thema: 100000005,
    eigenaren: [p('Ruben Meijer'), p('Lotte de Vries')],
    kanalen: [k('Planning'), k('Testen')],
    teamUrl: 'https://teams.microsoft.com/l/team/demo-spraak',
    afsluitwijze: 'archiveren',
    informatiecategorieen: [cat('project'), cat('overleg')],
    archiveringsreden: 'Het project is afgerond en overgedragen aan de lijn.',
    archiveringAangevraagdDoor: 'Ruben Meijer',
    ...lotte,
  }),
  maak('gearchiveerd', 300, {
    sjabloonId: 'sjabloon-project',
    naam: 'PRJ - Verhuizing poliklinieken',
    afdeling: 100000012,
    verantwoordelijke: p('Lotte de Vries'),
    thema: 100000004,
    eigenaren: [p('Lotte de Vries'), p('Jesse Brouwer')],
    kanalen: [k('Planning')],
    teamUrl: 'https://teams.microsoft.com/l/team/demo-verhuizing',
    afsluitwijze: 'archiveren',
    informatiecategorieen: [cat('financieel'), cat('overleg')],
    bewarenTot: '2032-02-21',
    archiveringsreden: 'Verhuizing is klaar.',
    archiveringAangevraagdDoor: 'Lotte de Vries',
    ...lotte,
  }),
  maak('afsluitenAangevraagd', 40, {
    sjabloonId: 'sjabloon-overleg',
    naam: 'OVL - Werkgroep kerstdiner',
    afdeling: 100000012,
    verantwoordelijke: p('Jesse Brouwer'),
    thema: 100000006,
    eigenaren: [p('Jesse Brouwer')],
    kanalen: [],
    teamUrl: 'https://teams.microsoft.com/l/team/demo-kerstdiner',
    afsluitwijze: 'verwijderen',
    verwijderreden: 'nietGebruikt',
    bevestigd: true,
    archiveringsreden: 'Per ongeluk aangemaakt; we gebruiken het bestaande team van Facilitair.',
    archiveringAangevraagdDoor: 'Jesse Brouwer',
    ...lotte,
  }),
  maak('afgewezen', 8, {
    sjabloonId: 'sjabloon-kennis',
    naam: 'Lab',
    omschrijving: 'Team voor het lab.',
    afdeling: 100000006,
    verantwoordelijke: p('Hans Vermeulen'),
    thema: 100000004,
    eigenaren: [p('Hans Vermeulen')],
    kanalen: [],
    beoordelingsnotitie:
      'Er bestaat al een team "SAM - Laboratorium". Naam voldoet niet aan de naamconventie en er is maar één eigenaar opgegeven.',
    aanvragerNaam: 'Hans Vermeulen',
    aanvragerEmail: 'h.vermeulen@ziekenhuis-demo.nl',
  }),
]
