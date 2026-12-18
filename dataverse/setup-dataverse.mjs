#!/usr/bin/env node
// Maakt de Dataverse-tabel zs_teamsaanvraag aan met alle kolommen en de relaties, plus de koppeltabel zs_teameigenaar.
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
    'Archivering aangevraagd', 'Archiveren', 'Gearchiveerd']),
  memo('zs_Beoordelingsnotitie', 'Toelichting informatiebeheer', 4000),
  text('zs_TeamId', 'Teams team-id', 100),
  text('zs_TeamUrl', 'Teams-link', 1000, 'None', { FormatName: { Value: 'Url' } }),
  text('zs_AanvragerNaam', 'Naam aanvrager', 200),
  text('zs_AanvragerEmail', 'E-mail aanvrager', 200, 'None', { FormatName: { Value: 'Email' } }),
  // Gevuld door het portaal wanneer een informatiebeheerder de aanvraag op Vrijgeven zet.
  text('zs_VrijgegevenDoorNaam', 'Vrijgegeven door', 200),
  text('zs_VrijgegevenDoorEmail', 'E-mail vrijgegeven door', 200, 'None', { FormatName: { Value: 'Email' } }),
  datumTijd('zs_VrijgegevenOp', 'Vrijgegeven op'),
  memo('zs_ArchiveringsReden', 'Reden archivering', 2000),
  text('zs_ArchiveringAangevraagdDoor', 'Archivering aangevraagd door', 200),
]

/**
 * Koppeltabel tussen een aanvraag en de eigenaren van het team (eigenaren uit de aanvraag plus de verantwoordelijke).
 * Het achtergrondproces vult hem zodra een team is vrijgegeven en koppelt de contactpersoon in Power Pages zodra
 * die bestaat. Via deze tabel ziet een eigenaar in het portaal alleen zijn eigen teams en vraagt hij archivering aan.
 */
const EIGENAAR_TABLE = 'zs_teameigenaar'
const EIGENAAR_KOLOMMEN = [
  text('zs_Email', 'E-mail (UPN)', 200, 'None', { FormatName: { Value: 'Email' } }),
  memo('zs_ArchiveringsReden', 'Reden archivering', 2000),
  datumTijd('zs_ArchiveringAangevraagdOp', 'Archivering aangevraagd op'),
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
  const aanwezig = new Set((meta?.OptionSet?.Options ?? []).map((o) => o.Value))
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
      continue
    }
    await maakKolom(kolom, EIGENAAR_TABLE)
    console.log(`  + ${logical}`)
  }
  // Verwijder je een aanvraag, dan verdwijnen ook de koppelingen met de eigenaren.
  await maakRelatie('zs_teamsaanvraag_teameigenaar_aanvraag', TABLE, EIGENAAR_TABLE, 'zs_Aanvraag', 'Aanvraag', 'Cascade')
  await maakRelatie('zs_contact_teameigenaar_contact', 'contact', EIGENAAR_TABLE, 'zs_Contact', 'Contactpersoon')
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
