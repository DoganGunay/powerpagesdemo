#!/usr/bin/env node
// Maakt de Dataverse-tabel zs_teamsaanvraag aan met alle kolommen en de relaties, plus de koppeltabel zs_teameigenaar
// en de sjablonen (zs_teamsjabloon). Bestaande aanvragen krijgen het sjabloon dat bij hun oude type team hoort.
// Gebruik:
//   DATAVERSE_URL=https://<org>.crm4.dynamics.com node dataverse/setup-dataverse.mjs [--solution TeamsAanvragen]
// Aanmelden (in deze volgorde):
//   1. DATAVERSE_TOKEN, als die is gezet;
//   2. de Azure CLI (az account get-access-token), als az is geïnstalleerd en aangemeld;
//   3. anders een apparaatcode: het script toont een code die je invoert op https://microsoft.com/devicelogin.
// Het script is idempotent: bestaande kolommen worden overgeslagen; ontbrekende keuzes in keuzekolommen
// (zoals de later toegevoegde status Vrijgeven) worden wel aangevuld.
import { execSync } from 'node:child_process'

const url = (process.env.DATAVERSE_URL || '').replace(/\/$/, '')
if (!url) {
  console.error('Zet DATAVERSE_URL, bijvoorbeeld https://contoso.crm4.dynamics.com')
  process.exit(1)
}
const solutionIdx = process.argv.indexOf('--solution')
const solution = solutionIdx > -1 ? process.argv[solutionIdx + 1] : undefined

// Openbare client-ID die Microsoft voor ontwikkelen tegen Dataverse documenteert (geen app-registratie nodig).
const DEVICE_CLIENT_ID = process.env.DATAVERSE_CLIENT_ID || '51f81489-12ee-4a9e-aaae-a2591f45987d'
const TENANT = process.env.DATAVERSE_TENANT || 'organizations'

async function haalToken() {
  if (process.env.DATAVERSE_TOKEN) return process.env.DATAVERSE_TOKEN
  try {
    const t = execSync(`az account get-access-token --resource ${url} --query accessToken -o tsv`, {
      stdio: ['ignore', 'pipe', 'ignore'],
    }).toString().trim()
    if (t) {
      console.log('Aangemeld via de Azure CLI.')
      return t
    }
  } catch {
    /* az niet aanwezig of niet aangemeld: val terug op apparaatcode */
  }
  const authority = `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0`
  const scope = `${url}/.default`
  const form = (data) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(data),
  })
  const start = await (await fetch(`${authority}/devicecode`, form({ client_id: DEVICE_CLIENT_ID, scope }))).json()
  if (!start.device_code) throw new Error(`Apparaatcode aanvragen mislukt: ${JSON.stringify(start)}`)
  console.log(`\n${start.message}\n`)
  const einde = Date.now() + start.expires_in * 1000
  let interval = (start.interval || 5) * 1000
  while (Date.now() < einde) {
    await new Promise((r) => setTimeout(r, interval))
    const res = await (
      await fetch(
        `${authority}/token`,
        form({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: DEVICE_CLIENT_ID, device_code: start.device_code }),
      )
    ).json()
    if (res.access_token) {
      console.log('Aangemeld met apparaatcode.')
      return res.access_token
    }
    if (res.error === 'slow_down') interval += 5000
    else if (res.error !== 'authorization_pending') throw new Error(`Aanmelden mislukt: ${res.error_description ?? res.error}`)
  }
  throw new Error('Aanmelden verlopen; start het script opnieuw.')
}

const token = await haalToken()
const api = `${url}/api/data/v9.2`
// Labels worden aangemaakt in de basistaal van de omgeving (bijv. 1033 Engels, 1043 Nederlands).
// Overschrijven kan met DATAVERSE_LCID.
const LCID = Number(process.env.DATAVERSE_LCID) || (await basistaal())

async function basistaal() {
  const res = await fetch(`${api}/organizations?$select=languagecode`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  })
  if (!res.ok) throw new Error(`Basistaal ophalen mislukt: ${res.status} ${await res.text()}`)
  const code = Number((await res.json()).value?.[0]?.languagecode)
  if (!code) throw new Error('Basistaal van de omgeving niet gevonden; zet DATAVERSE_LCID.')
  console.log(`Basistaal omgeving: ${code}`)
  return code
}

const lbl = (text) => ({
  '@odata.type': 'Microsoft.Dynamics.CRM.Label',
  LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: text, LanguageCode: LCID }],
})

async function call(method, path, body) {
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'OData-MaxVersion': '4.0',
    'OData-Version': '4.0',
  }
  if (solution) headers['MSCRM.SolutionUniqueName'] = solution
  const res = await fetch(`${api}/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined })
  if (!res.ok && res.status !== 404) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`)
  if (res.status === 404) return null
  const text = await res.text()
  return text ? JSON.parse(text) : {}
}

const TABLE = 'zs_teamsaanvraag'

const opties = (labels) =>
  labels.map((l, i) => ({ Value: 100000000 + i, Label: lbl(l) }))

const choice = (schema, display, labels, required = 'ApplicationRequired') => ({
  '@odata.type': 'Microsoft.Dynamics.CRM.PicklistAttributeMetadata',
  SchemaName: schema,
  DisplayName: lbl(display),
  RequiredLevel: { Value: required },
  OptionSet: {
    '@odata.type': 'Microsoft.Dynamics.CRM.OptionSetMetadata',
    IsGlobal: false,
    OptionSetType: 'Picklist',
    Options: opties(labels),
  },
})

const text = (schema, display, max = 200, required = 'None', extra = {}) => ({
  '@odata.type': 'Microsoft.Dynamics.CRM.StringAttributeMetadata',
  SchemaName: schema,
  DisplayName: lbl(display),
  RequiredLevel: { Value: required },
  MaxLength: max,
  FormatName: { Value: 'Text' },
  ...extra,
})

const memo = (schema, display, max = 10000) => ({
  '@odata.type': 'Microsoft.Dynamics.CRM.MemoAttributeMetadata',
  SchemaName: schema,
  DisplayName: lbl(display),
  RequiredLevel: { Value: 'None' },
  MaxLength: max,
  Format: 'TextArea',
})

const geheelGetal = (schema, display, min = 0, max = 100) => ({
  '@odata.type': 'Microsoft.Dynamics.CRM.IntegerAttributeMetadata',
  SchemaName: schema,
  DisplayName: lbl(display),
  RequiredLevel: { Value: 'None' },
  MinValue: min,
  MaxValue: max,
  Format: 'None',
})

const jaNee = (schema, display, standaard = false) => ({
  '@odata.type': 'Microsoft.Dynamics.CRM.BooleanAttributeMetadata',
  SchemaName: schema,
  DisplayName: lbl(display),
  RequiredLevel: { Value: 'None' },
  DefaultValue: standaard,
  OptionSet: {
    '@odata.type': 'Microsoft.Dynamics.CRM.BooleanOptionSetMetadata',
    TrueOption: { Value: 1, Label: lbl('Ja') },
    FalseOption: { Value: 0, Label: lbl('Nee') },
  },
})

const datum = (schema, display) => ({
  '@odata.type': 'Microsoft.Dynamics.CRM.DateTimeAttributeMetadata',
  SchemaName: schema,
  DisplayName: lbl(display),
  RequiredLevel: { Value: 'None' },
  Format: 'DateOnly',
  DateTimeBehavior: { Value: 'DateOnly' },
})

/** Keuzes bij Team afsluiten; gedeeld door zs_teamsaanvraag en zs_teameigenaar. */
const AFSLUITWIJZE = ['Archiveren', 'Verwijderen']
const VERWIJDERREDEN = ['Team is klaar, gegevens zijn veiliggesteld', 'Team is verkeerd aangemaakt of niet gebruikt']

const datumTijd = (schema, display) => ({
  '@odata.type': 'Microsoft.Dynamics.CRM.DateTimeAttributeMetadata',
  SchemaName: schema,
  DisplayName: lbl(display),
  RequiredLevel: { Value: 'None' },
  Format: 'DateAndTime',
  DateTimeBehavior: { Value: 'UserLocal' },
})

const KOLOMMEN = [
  text('zs_Nummer', 'Nummer', 20, 'None', { AutoNumberFormat: 'TA-{SEQNUM:4}' }),
  choice('zs_TypeTeam', 'Type team', ['Project', 'Kennis', 'Overleg', 'Samenwerking']),
  memo('zs_Omschrijving', 'Omschrijving', 4000),
  choice('zs_Afdeling', 'Afdeling', [
    'Spoedeisende Hulp', 'Intensive Care', 'Cardiologie', 'Kindergeneeskunde', 'Verloskunde & Gynaecologie',
    'Radiologie', 'Klinische Chemie & Laboratorium', 'Apotheek', 'Operatiekamers',
    'Verpleegafdeling Interne Geneeskunde', 'ICT & Informatiebeheer', 'HR & Opleidingen', 'Facilitair Bedrijf',
    'Kwaliteit & Veiligheid',
  ]),
  text('zs_VerantwoordelijkeNaam', 'Verantwoordelijke', 200, 'ApplicationRequired'),
  text('zs_VerantwoordelijkeEmail', 'UPN verantwoordelijke', 200, 'ApplicationRequired', { FormatName: { Value: 'Email' } }),
  text('zs_VerantwoordelijkeId', 'Entra object-ID verantwoordelijke', 36),
  choice('zs_Thema', 'Thema', [
    'Patiëntenzorg', 'Kwaliteit & Patiëntveiligheid', 'Onderwijs & Opleiding', 'Onderzoek & Innovatie',
    'Bedrijfsvoering', 'ICT & Digitale Zorg', 'Personeel & Organisatie',
  ]),
  memo('zs_Eigenaren', 'Eigenaren (JSON)'),
  memo('zs_Kanalen', 'Aan te maken kanalen (JSON)'),
  choice('zs_Status', 'Status', ['Nieuwe aanvraag', 'In behandeling', 'Goedgekeurd', 'Aangemaakt', 'Vrijgegeven', 'Afgewezen', 'Vrijgeven',
    'Afsluiten aangevraagd', 'Archiveren', 'Gearchiveerd', 'Verwijderen', 'Verwijderd']),
  memo('zs_Beoordelingsnotitie', 'Toelichting informatiebeheer', 4000),
  text('zs_TeamId', 'Teams team-id', 100),
  text('zs_TeamUrl', 'Teams-link', 1000, 'None', { FormatName: { Value: 'Url' } }),
  text('zs_AanvragerNaam', 'Naam aanvrager', 200),
  text('zs_AanvragerEmail', 'E-mail aanvrager', 200, 'None', { FormatName: { Value: 'Email' } }),
  // Gevuld door het portaal wanneer een informatiebeheerder de aanvraag op Vrijgeven zet.
  text('zs_VrijgegevenDoorNaam', 'Vrijgegeven door', 200),
  text('zs_VrijgegevenDoorEmail', 'E-mail vrijgegeven door', 200, 'None', { FormatName: { Value: 'Email' } }),
  datumTijd('zs_VrijgegevenOp', 'Vrijgegeven op'),
  // Team afsluiten. De eigenaar vraagt het aan in het portaal; de Logic App kopieert het verzoek naar de aanvraag.
  memo('zs_ArchiveringsReden', 'Toelichting afsluiten', 2000),
  text('zs_ArchiveringAangevraagdDoor', 'Afsluiten aangevraagd door', 200),
  choice('zs_Afsluitwijze', 'Afsluiten door', AFSLUITWIJZE, 'None'),
  choice('zs_Verwijderreden', 'Reden verwijderen', VERWIJDERREDEN, 'None'),
  memo('zs_Informatiecategorieen', 'Informatiecategorieën (JSON)', 4000),
  jaNee('zs_Bevestigd', 'Eigenaar heeft bevestiging gegeven'),
  // Gezet door het achtergrondproces bij archiveren: vandaag plus de langste bewaartermijn van de categorieën.
  datum('zs_BewarenTot', 'Bewaren tot'),
  // Kopie van de instellingen van het sjabloon, gezet door het portaal op het moment van Goedkeuren (Graph-vorm).
  memo('zs_Teaminstellingen', 'Teaminstellingen (JSON)', 4000),
]

/**
 * Informatiecategorieën met hun bewaartermijn. Bij archiveren kiest de eigenaar welke soorten informatie in het team
 * staan; de langste termijn bepaalt tot wanneer het team bewaard moet blijven. Informatiebeheer beheert de lijst.
 * De termijnen hieronder zijn een indicatieve startset; het ziekenhuis stelt ze vast met de archivaris of FG.
 */
const CATEGORIE_TABLE = 'zs_informatiecategorie'
const CATEGORIE_KOLOMMEN = [
  memo('zs_Omschrijving', 'Omschrijving en voorbeelden', 1000),
  geheelGetal('zs_BewaartermijnJaren', 'Bewaartermijn (jaren)', 0, 100),
  text('zs_TermijnToelichting', 'Toelichting op de termijn', 200),
  geheelGetal('zs_Volgorde', 'Volgorde', 0, 1000),
]
const CATEGORIEEN = [
  { naam: 'Patiëntgerelateerde informatie', omschrijving: 'Casuïstiek, MDO-stukken, informatie over individuele patiënten.', jaren: 20, toelichting: 'WGBO' },
  { naam: 'Wetenschappelijk onderzoek', omschrijving: 'Studiedossiers, protocollen, onderzoeksdata.', jaren: 25, toelichting: '15 jaar; 25 jaar bij geneesmiddelenonderzoek' },
  { naam: 'Kwaliteit en veiligheid', omschrijving: 'Incidentmeldingen, audits, verbetertrajecten.', jaren: 10 },
  { naam: 'Financieel en inkoop', omschrijving: 'Begrotingen, contracten, offertes.', jaren: 7, toelichting: 'fiscale bewaarplicht' },
  { naam: 'Project en beleid', omschrijving: 'Projectplannen, besluiten, beleidsstukken.', jaren: 7 },
  { naam: 'Personeel en opleiding', omschrijving: 'Roosters, opleidingsdossiers, werving.', jaren: 2, toelichting: 'na uitdiensttreding' },
  { naam: 'Overleg en werkafspraken', omschrijving: 'Agenda\'s, notulen, werkafspraken.', jaren: 2 },
  { naam: 'Tijdelijke informatie', omschrijving: 'Concepten en losse afstemming zonder bewaarplicht.', jaren: 0, toelichting: 'geen bewaarplicht: verwijderen ligt voor de hand' },
]

/**
 * Koppeltabel tussen een aanvraag en de eigenaren van het team (eigenaren uit de aanvraag plus de verantwoordelijke).
 * Het achtergrondproces vult hem zodra een team is vrijgegeven en koppelt de contactpersoon in Power Pages zodra
 * die bestaat. Via deze tabel ziet een eigenaar in het portaal alleen zijn eigen teams en vraagt hij archivering aan.
 */
const EIGENAAR_TABLE = 'zs_teameigenaar'
const EIGENAAR_KOLOMMEN = [
  text('zs_Email', 'E-mail (UPN)', 200, 'None', { FormatName: { Value: 'Email' } }),
  memo('zs_ArchiveringsReden', 'Toelichting afsluiten', 2000),
  datumTijd('zs_ArchiveringAangevraagdOp', 'Afsluiten aangevraagd op'),
  choice('zs_Afsluitwijze', 'Afsluiten door', AFSLUITWIJZE, 'None'),
  choice('zs_Verwijderreden', 'Reden verwijderen', VERWIJDERREDEN, 'None'),
  memo('zs_Informatiecategorieen', 'Informatiecategorieën (JSON)', 4000),
  jaNee('zs_Bevestigd', 'Bevestiging gegeven'),
]

/**
 * Logboek van het scherm Teambeheer: elke wijziging die een informatiebeheerder via de Function aan een team doet.
 * Nodig omdat Entra alleen de Function als uitvoerder ziet. Alleen de Function schrijft en leest hier.
 */
const LOG_TABLE = 'zs_teambeheerlog'
const LOG_KOLOMMEN = [
  text('zs_TeamId', 'Team-id', 100),
  text('zs_TeamNaam', 'Teamnaam', 256),
  text('zs_Actie', 'Actie', 100),
  memo('zs_Details', 'Details', 4000),
  text('zs_UitgevoerdDoorNaam', 'Uitgevoerd door', 200),
  text('zs_UitgevoerdDoorEmail', 'Uitgevoerd door (e-mail)', 200),
]

/**
 * Sjablonen (type team) met de Teams-instellingen waarmee het team wordt aangemaakt. Informatiebeheerders beheren ze
 * in het portaal onder Instellingen. Vervangt de keuzekolom zs_typeteam; een aanvraag verwijst er met zs_sjabloon naar.
 * De ja/nee-kolommen volgen de instellingen die Microsoft Graph op een team kent (memberSettings, guestSettings,
 * messagingSettings, funSettings); de standaardwaarden zijn die van Teams zelf.
 */
const SJABLOON_TABLE = 'zs_teamsjabloon'
const SJABLOON_KOLOMMEN = [
  memo('zs_Omschrijving', 'Omschrijving', 1000),
  text('zs_Voorvoegsel', 'Voorvoegsel teamnaam', 10),
  text('zs_Icoon', 'Icoon', 30),
  geheelGetal('zs_Volgorde', 'Volgorde', 0, 1000),
  choice('zs_Zichtbaarheid', 'Zichtbaarheid', ['Privé', 'Openbaar'], 'None'),
  jaNee('zs_LedenKanalenBeheren', 'Leden mogen kanalen maken en bewerken', true),
  jaNee('zs_LedenPrivekanalen', 'Leden mogen privékanalen maken', true),
  jaNee('zs_LedenKanalenVerwijderen', 'Leden mogen kanalen verwijderen', true),
  jaNee('zs_LedenApps', 'Leden mogen apps toevoegen en verwijderen', true),
  jaNee('zs_LedenTabbladen', 'Leden mogen tabbladen beheren', true),
  jaNee('zs_LedenConnectors', 'Leden mogen connectors beheren', true),
  jaNee('zs_GastenKanalenBeheren', 'Gasten mogen kanalen maken en bewerken', false),
  jaNee('zs_GastenKanalenVerwijderen', 'Gasten mogen kanalen verwijderen', false),
  jaNee('zs_BerichtenBewerken', 'Gebruikers mogen hun berichten bewerken', true),
  jaNee('zs_BerichtenVerwijderen', 'Gebruikers mogen hun berichten verwijderen', true),
  jaNee('zs_EigenaarBerichtenVerwijderen', 'Eigenaren mogen berichten verwijderen', true),
  jaNee('zs_TeamVermeldingen', '@team-vermeldingen toestaan', true),
  jaNee('zs_KanaalVermeldingen', '@kanaal-vermeldingen toestaan', true),
  jaNee('zs_Giphy', "GIF's toestaan", true),
  choice('zs_GiphyFilter', "Inhoudsfilter GIF's", ['Gemiddeld', 'Streng'], 'None'),
  jaNee('zs_Stickers', 'Stickers en memes toestaan', true),
  jaNee('zs_AangepasteMemes', 'Aangepaste memes toestaan', true),
  // Waarde van de oude keuzekolom zs_typeteam; alleen gebruikt om bestaande aanvragen om te zetten.
  geheelGetal('zs_OudTypeTeam', 'Oude keuzewaarde type team', 0, 2147483647),
]
/** Startset: de vier typen uit de oude keuzekolom, met de standaardinstellingen van Teams. */
const SJABLONEN = [
  { naam: 'Project', voorvoegsel: 'PRJ', icoon: 'project', oud: 100000000, omschrijving: 'Tijdelijk team rond een project met een duidelijke einddatum.' },
  { naam: 'Kennis', voorvoegsel: 'KEN', icoon: 'kennis', oud: 100000001, omschrijving: 'Kennis delen en vastleggen binnen een vakgebied of netwerk.' },
  { naam: 'Overleg', voorvoegsel: 'OVL', icoon: 'overleg', oud: 100000002, omschrijving: 'Vaste overlegstructuur, zoals een werkgroep of commissie.' },
  { naam: 'Samenwerking', voorvoegsel: 'SAM', icoon: 'samenwerking', oud: 100000003, omschrijving: 'Doorlopende samenwerking binnen of tussen afdelingen.' },
]

// Direct na het aanmaken van een tabel geeft Dataverse soms een algemene fout (0x80040216). Opnieuw proberen
// helpt meestal; lukt een automatisch nummer daarna nog niet, dan maken we de kolom zonder nummering aan.
async function maakKolom(kolom, tabel = TABLE) {
  const pad = `EntityDefinitions(LogicalName='${tabel}')/Attributes`
  for (let poging = 1; ; poging++) {
    try {
      return await call('POST', pad, kolom)
    } catch (e) {
      if (poging >= 4) {
        if (kolom.AutoNumberFormat) {
          console.warn(`  ! ${kolom.SchemaName}: automatisch nummer lukt niet (${e.message.slice(0, 120)}); kolom zonder nummering.`)
          const { AutoNumberFormat, ...zonder } = kolom
          return await call('POST', pad, zonder)
        }
        throw e
      }
      console.warn(`  … ${kolom.SchemaName}: poging ${poging} mislukt, opnieuw over ${poging * 10} s`)
      await new Promise((r) => setTimeout(r, poging * 10_000))
    }
  }
}

/**
 * Voegt keuzes toe die later aan een keuzekolom zijn toegevoegd (zoals Vrijgeven bij zs_status), zodat een
 * bestaande omgeving bij opnieuw draaien van dit script ook bijgewerkt wordt. Bestaande keuzes blijven ongemoeid.
 */
async function vulKeuzesAan(kolom, logical, tabel = TABLE) {
  const gewenst = kolom.OptionSet?.Options
  if (!gewenst) return
  const meta = await call(
    'GET',
    `EntityDefinitions(LogicalName='${tabel}')/Attributes(LogicalName='${logical}')/Microsoft.Dynamics.CRM.PicklistAttributeMetadata?$select=LogicalName&$expand=OptionSet($select=Options)`,
  )
  const bestaand = meta?.OptionSet?.Options ?? []
  const aanwezig = new Set(bestaand.map((o) => o.Value))
  // Gewijzigde labels bijwerken (zoals Archivering aangevraagd → Afsluiten aangevraagd).
  for (const optie of gewenst.filter((o) => aanwezig.has(o.Value))) {
    const nu = bestaand.find((o) => o.Value === optie.Value)?.Label?.LocalizedLabels?.find((l) => l.LanguageCode === LCID)?.Label
    const nieuw = optie.Label.LocalizedLabels[0].Label
    if (nu === undefined || nu === nieuw) continue
    await call('POST', 'UpdateOptionValue', {
      EntityLogicalName: tabel,
      AttributeLogicalName: logical,
      Value: optie.Value,
      Label: optie.Label,
      MergeLabels: true,
      ...(solution ? { SolutionUniqueName: solution } : {}),
    })
    console.log(`    ~ keuze ${optie.Value}: ${nu} → ${nieuw}`)
  }
  for (const optie of gewenst.filter((o) => !aanwezig.has(o.Value))) {
    await call('POST', 'InsertOptionValue', {
      EntityLogicalName: tabel,
      AttributeLogicalName: logical,
      Value: optie.Value,
      Label: optie.Label,
      ...(solution ? { SolutionUniqueName: solution } : {}),
    })
    console.log(`    + keuze ${optie.Value} ${optie.Label.LocalizedLabels[0].Label}`)
  }
}

async function main() {
  const bestaand = await call('GET', `EntityDefinitions(LogicalName='${TABLE}')?$select=LogicalName,EntitySetName`)
  if (!bestaand) {
    console.log(`Tabel ${TABLE} aanmaken…`)
    await call('POST', 'EntityDefinitions', {
      '@odata.type': 'Microsoft.Dynamics.CRM.EntityMetadata',
      SchemaName: 'zs_TeamsAanvraag',
      DisplayName: lbl('Teams-aanvraag'),
      DisplayCollectionName: lbl('Teams-aanvragen'),
      Description: lbl('Aanvraag voor een nieuw Microsoft Teams-team via het portaal'),
      OwnershipType: 'UserOwned',
      HasActivities: false,
      HasNotes: true,
      IsActivity: false,
      Attributes: [
        {
          ...text('zs_Naam', 'Naam van het team', 256, 'ApplicationRequired'),
          IsPrimaryName: true,
        },
      ],
    })
  } else {
    console.log(`Tabel ${TABLE} bestaat al (entity set: ${bestaand.EntitySetName}).`)
  }

  for (const kolom of KOLOMMEN) {
    const logical = kolom.SchemaName.toLowerCase()
    const exists = await call('GET', `EntityDefinitions(LogicalName='${TABLE}')/Attributes(LogicalName='${logical}')?$select=LogicalName`)
    if (exists) {
      console.log(`  = ${logical}`)
      await vulKeuzesAan(kolom, logical)
      continue
    }
    await maakKolom(kolom)
    console.log(`  + ${logical}`)
  }

  const rel = await call('GET', `RelationshipDefinitions(SchemaName='zs_contact_teamsaanvraag_aanvrager')?$select=SchemaName`)
  if (!rel) {
    await call('POST', 'RelationshipDefinitions', {
      '@odata.type': 'Microsoft.Dynamics.CRM.OneToManyRelationshipMetadata',
      SchemaName: 'zs_contact_teamsaanvraag_aanvrager',
      ReferencedEntity: 'contact',
      ReferencingEntity: TABLE,
      CascadeConfiguration: { Assign: 'NoCascade', Delete: 'RemoveLink', Merge: 'NoCascade', Reparent: 'NoCascade', Share: 'NoCascade', Unshare: 'NoCascade' },
      Lookup: {
        '@odata.type': 'Microsoft.Dynamics.CRM.LookupAttributeMetadata',
        SchemaName: 'zs_Aanvrager',
        DisplayName: lbl('Aanvrager'),
        RequiredLevel: { Value: 'None' },
      },
    })
    console.log('  + zs_aanvrager (lookup naar contact)')
  }

  const relUser = await call('GET', `RelationshipDefinitions(SchemaName='zs_systemuser_teamsaanvraag_verantwoordelijke')?$select=SchemaName`)
  if (!relUser) {
    await call('POST', 'RelationshipDefinitions', {
      '@odata.type': 'Microsoft.Dynamics.CRM.OneToManyRelationshipMetadata',
      SchemaName: 'zs_systemuser_teamsaanvraag_verantwoordelijke',
      ReferencedEntity: 'systemuser',
      ReferencingEntity: TABLE,
      CascadeConfiguration: { Assign: 'NoCascade', Delete: 'RemoveLink', Merge: 'NoCascade', Reparent: 'NoCascade', Share: 'NoCascade', Unshare: 'NoCascade' },
      Lookup: {
        '@odata.type': 'Microsoft.Dynamics.CRM.LookupAttributeMetadata',
        SchemaName: 'zs_Verantwoordelijke',
        DisplayName: lbl('Verantwoordelijke (gebruiker)'),
        Description: lbl('Verantwoordelijke uit de Dataverse-tabel User'),
        RequiredLevel: { Value: 'None' },
      },
    })
    console.log('  + zs_verantwoordelijke (lookup naar systemuser)')
  }

  await maakEigenaarTabel()
  await maakCategorieTabel()
  await maakLogTabel()
  await maakSjabloonTabel()

  await call('POST', 'PublishAllXml', {})
  const def = await call('GET', `EntityDefinitions(LogicalName='${TABLE}')?$select=EntitySetName`)
  console.log(`\nKlaar. Entity set: ${def.EntitySetName}`)
  if (def.EntitySetName !== 'zs_teamsaanvraags')
    console.log('Let op: pas ENTITY_SET aan in src/services/aanvraagService.ts.')
}

async function maakRelatie(schema, referenced, referencing, lookupSchema, lookupLabel, deleteCascade = 'RemoveLink') {
  const bestaand = await call('GET', `RelationshipDefinitions(SchemaName='${schema}')?$select=SchemaName`)
  if (bestaand) return
  await call('POST', 'RelationshipDefinitions', {
    '@odata.type': 'Microsoft.Dynamics.CRM.OneToManyRelationshipMetadata',
    SchemaName: schema,
    ReferencedEntity: referenced,
    ReferencingEntity: referencing,
    CascadeConfiguration: { Assign: 'NoCascade', Delete: deleteCascade, Merge: 'NoCascade', Reparent: 'NoCascade', Share: 'NoCascade', Unshare: 'NoCascade' },
    Lookup: {
      '@odata.type': 'Microsoft.Dynamics.CRM.LookupAttributeMetadata',
      SchemaName: lookupSchema,
      DisplayName: lbl(lookupLabel),
      RequiredLevel: { Value: 'None' },
    },
  })
  console.log(`  + ${lookupSchema.toLowerCase()} (lookup naar ${referenced})`)
}

async function maakEigenaarTabel() {
  const bestaand = await call('GET', `EntityDefinitions(LogicalName='${EIGENAAR_TABLE}')?$select=LogicalName`)
  if (!bestaand) {
    console.log(`Tabel ${EIGENAAR_TABLE} aanmaken…`)
    await call('POST', 'EntityDefinitions', {
      '@odata.type': 'Microsoft.Dynamics.CRM.EntityMetadata',
      SchemaName: 'zs_TeamEigenaar',
      DisplayName: lbl('Teameigenaar'),
      DisplayCollectionName: lbl('Teameigenaren'),
      Description: lbl('Eigenaar van een via het portaal aangevraagd team; bepaalt wie het team in het portaal ziet en archivering kan aanvragen'),
      OwnershipType: 'UserOwned',
      HasActivities: false,
      HasNotes: false,
      IsActivity: false,
      Attributes: [{ ...text('zs_Naam', 'Naam', 200, 'ApplicationRequired'), IsPrimaryName: true }],
    })
  } else {
    console.log(`Tabel ${EIGENAAR_TABLE} bestaat al.`)
  }
  for (const kolom of EIGENAAR_KOLOMMEN) {
    const logical = kolom.SchemaName.toLowerCase()
    const exists = await call('GET', `EntityDefinitions(LogicalName='${EIGENAAR_TABLE}')/Attributes(LogicalName='${logical}')?$select=LogicalName`)
    if (exists) {
      console.log(`  = ${logical}`)
      await vulKeuzesAan(kolom, logical, EIGENAAR_TABLE)
      continue
    }
    await maakKolom(kolom, EIGENAAR_TABLE)
    console.log(`  + ${logical}`)
  }
  // Verwijder je een aanvraag, dan verdwijnen ook de koppelingen met de eigenaren.
  await maakRelatie('zs_teamsaanvraag_teameigenaar_aanvraag', TABLE, EIGENAAR_TABLE, 'zs_Aanvraag', 'Aanvraag', 'Cascade')
  await maakRelatie('zs_contact_teameigenaar_contact', 'contact', EIGENAAR_TABLE, 'zs_Contact', 'Contactpersoon')
}

async function maakCategorieTabel() {
  const bestaand = await call('GET', `EntityDefinitions(LogicalName='${CATEGORIE_TABLE}')?$select=LogicalName`)
  if (!bestaand) {
    console.log(`Tabel ${CATEGORIE_TABLE} aanmaken…`)
    await call('POST', 'EntityDefinitions', {
      '@odata.type': 'Microsoft.Dynamics.CRM.EntityMetadata',
      SchemaName: 'zs_Informatiecategorie',
      DisplayName: lbl('Informatiecategorie'),
      DisplayCollectionName: lbl('Informatiecategorieën'),
      Description: lbl('Soort informatie met bewaartermijn; gekozen door de eigenaar bij het archiveren van een team'),
      OwnershipType: 'OrganizationOwned',
      HasActivities: false,
      HasNotes: false,
      IsActivity: false,
      Attributes: [{ ...text('zs_Naam', 'Naam', 200, 'ApplicationRequired'), IsPrimaryName: true }],
    })
  } else {
    console.log(`Tabel ${CATEGORIE_TABLE} bestaat al.`)
  }
  for (const kolom of CATEGORIE_KOLOMMEN) {
    const logical = kolom.SchemaName.toLowerCase()
    const exists = await call('GET', `EntityDefinitions(LogicalName='${CATEGORIE_TABLE}')/Attributes(LogicalName='${logical}')?$select=LogicalName`)
    if (exists) {
      console.log(`  = ${logical}`)
      continue
    }
    await maakKolom(kolom, CATEGORIE_TABLE)
    console.log(`  + ${logical}`)
  }
  // Startset vullen. Bestaande categorieën (op naam) blijven ongemoeid, zodat aanpassingen van informatiebeheer blijven staan.
  await call('POST', 'PublishAllXml', {})
  const { EntitySetName: set } = await call('GET', `EntityDefinitions(LogicalName='${CATEGORIE_TABLE}')?$select=EntitySetName`)
  const rijen = (await call('GET', `${set}?$select=zs_naam`))?.value ?? []
  for (const [i, c] of CATEGORIEEN.entries()) {
    if (rijen.some((r) => r.zs_naam === c.naam)) continue
    await call('POST', set, {
      zs_naam: c.naam,
      zs_omschrijving: c.omschrijving,
      zs_bewaartermijnjaren: c.jaren,
      zs_termijntoelichting: c.toelichting ?? null,
      zs_volgorde: (i + 1) * 10,
    })
    console.log(`    + categorie ${c.naam} (${c.jaren} jaar)`)
  }
  if (set !== 'zs_informatiecategories') console.log(`Let op: entity set is ${set}; pas CATEGORIE_SET aan in de portaalcode.`)
}

async function maakLogTabel() {
  const bestaand = await call('GET', `EntityDefinitions(LogicalName='${LOG_TABLE}')?$select=LogicalName`)
  if (!bestaand) {
    console.log(`Tabel ${LOG_TABLE} aanmaken…`)
    await call('POST', 'EntityDefinitions', {
      '@odata.type': 'Microsoft.Dynamics.CRM.EntityMetadata',
      SchemaName: 'zs_TeambeheerLog',
      DisplayName: lbl('Teambeheerlog'),
      DisplayCollectionName: lbl('Teambeheerlogboek'),
      Description: lbl('Wijzigingen die informatiebeheerders via het scherm Teambeheer aan teams hebben gedaan'),
      OwnershipType: 'OrganizationOwned',
      HasActivities: false,
      HasNotes: false,
      IsActivity: false,
      Attributes: [{ ...text('zs_Naam', 'Omschrijving', 200, 'ApplicationRequired'), IsPrimaryName: true }],
    })
  } else {
    console.log(`Tabel ${LOG_TABLE} bestaat al.`)
  }
  for (const kolom of LOG_KOLOMMEN) {
    const logical = kolom.SchemaName.toLowerCase()
    const exists = await call('GET', `EntityDefinitions(LogicalName='${LOG_TABLE}')/Attributes(LogicalName='${logical}')?$select=LogicalName`)
    if (exists) {
      console.log(`  = ${logical}`)
      continue
    }
    await maakKolom(kolom, LOG_TABLE)
    console.log(`  + ${logical}`)
  }
  await call('POST', 'PublishAllXml', {})
  const { EntitySetName: set } = await call('GET', `EntityDefinitions(LogicalName='${LOG_TABLE}')?$select=EntitySetName`)
  if (set !== 'zs_teambeheerlogs') console.log(`Let op: entity set is ${set}; pas LOG_SET aan in azure-functions/teams-proces/src/lib/teambeheer.js.`)
}

async function maakSjabloonTabel() {
  const bestaand = await call('GET', `EntityDefinitions(LogicalName='${SJABLOON_TABLE}')?$select=LogicalName`)
  if (!bestaand) {
    console.log(`Tabel ${SJABLOON_TABLE} aanmaken…`)
    await call('POST', 'EntityDefinitions', {
      '@odata.type': 'Microsoft.Dynamics.CRM.EntityMetadata',
      SchemaName: 'zs_TeamSjabloon',
      DisplayName: lbl('Teamsjabloon'),
      DisplayCollectionName: lbl('Teamsjablonen'),
      Description: lbl('Type team met de Teams-instellingen waarmee een aangevraagd team wordt aangemaakt'),
      OwnershipType: 'OrganizationOwned',
      HasActivities: false,
      HasNotes: false,
      IsActivity: false,
      Attributes: [{ ...text('zs_Naam', 'Naam', 100, 'ApplicationRequired'), IsPrimaryName: true }],
    })
  } else {
    console.log(`Tabel ${SJABLOON_TABLE} bestaat al.`)
  }
  for (const kolom of SJABLOON_KOLOMMEN) {
    const logical = kolom.SchemaName.toLowerCase()
    const exists = await call('GET', `EntityDefinitions(LogicalName='${SJABLOON_TABLE}')/Attributes(LogicalName='${logical}')?$select=LogicalName`)
    if (exists) {
      console.log(`  = ${logical}`)
      await vulKeuzesAan(kolom, logical, SJABLOON_TABLE)
      continue
    }
    await maakKolom(kolom, SJABLOON_TABLE)
    console.log(`  + ${logical}`)
  }
  // Een sjabloon dat een aanvraag gebruikt, kan niet worden verwijderd (Restrict); deactiveren kan wel.
  await maakRelatie('zs_teamsjabloon_teamsaanvraag_sjabloon', SJABLOON_TABLE, TABLE, 'zs_Sjabloon', 'Type team (sjabloon)', 'Restrict')

  await call('POST', 'PublishAllXml', {})
  const { EntitySetName: set } = await call('GET', `EntityDefinitions(LogicalName='${SJABLOON_TABLE}')?$select=EntitySetName`)
  if (set !== 'zs_teamsjabloons') console.log(`Let op: entity set is ${set}; pas SJABLOON_SET aan in src/services/sjabloonService.ts.`)

  // Startset vullen. Bestaande sjablonen (op naam) blijven ongemoeid, zodat wijzigingen van informatiebeheer blijven staan.
  const lees = async () => (await call('GET', `${set}?$select=zs_teamsjabloonid,zs_naam,zs_oudtypeteam`))?.value ?? []
  let rijen = await lees()
  if (rijen.length === 0) {
    for (const [i, sj] of SJABLONEN.entries()) {
      await call('POST', set, {
        zs_naam: sj.naam,
        zs_omschrijving: sj.omschrijving,
        zs_voorvoegsel: sj.voorvoegsel,
        zs_icoon: sj.icoon,
        zs_volgorde: (i + 1) * 10,
        zs_zichtbaarheid: 100000000,
        zs_giphyfilter: 100000000,
        zs_oudtypeteam: sj.oud,
      })
      console.log(`    + sjabloon ${sj.naam}`)
    }
    rijen = await lees()
  }
  await zetSjabloonOpAanvragen(rijen.filter((r) => r.zs_teamsjabloonid && r.zs_oudtypeteam != null), set)
}

/**
 * Migratie: aanvragen die nog alleen de oude keuzekolom zs_typeteam hebben, krijgen het bijbehorende sjabloon.
 * Veilig om opnieuw te draaien; aanvragen met een sjabloon blijven ongemoeid. De keuzekolom zelf blijft bestaan.
 */
async function zetSjabloonOpAanvragen(sjablonen, sjabloonSet) {
  if (!sjablonen.length) return
  const filter = encodeURIComponent('_zs_sjabloon_value eq null and zs_typeteam ne null')
  let volgende = `zs_teamsaanvraags?$select=zs_teamsaanvraagid,zs_typeteam&$filter=${filter}`
  let aantal = 0
  while (volgende) {
    const res = await call('GET', volgende)
    for (const rij of res?.value ?? []) {
      const sj = sjablonen.find((s) => Number(s.zs_oudtypeteam) === Number(rij.zs_typeteam))
      if (!sj) continue
      await call('PATCH', `zs_teamsaanvraags(${rij.zs_teamsaanvraagid})`, {
        'zs_Sjabloon@odata.bind': `/${sjabloonSet}(${sj.zs_teamsjabloonid})`,
      })
      aantal++
    }
    const next = res?.['@odata.nextLink']
    volgende = next ? next.slice(next.indexOf('/api/data/v9.2/') + '/api/data/v9.2/'.length) : undefined
  }
  console.log(`  Migratie: ${aantal} aanvra${aantal === 1 ? 'ag' : 'gen'} gekoppeld aan een sjabloon.`)
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
