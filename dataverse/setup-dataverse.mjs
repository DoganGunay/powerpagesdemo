#!/usr/bin/env node
// Maakt de Dataverse-tabel zs_teamsaanvraag aan met alle kolommen en de relatie naar contact.
// Gebruik:
//   az login
//   DATAVERSE_URL=https://<org>.crm4.dynamics.com node dataverse/setup-dataverse.mjs [--solution TeamsAanvragen]
// Het token wordt opgehaald met de Azure CLI (az account get-access-token).
// Het script is idempotent: bestaande kolommen worden overgeslagen.
import { execSync } from 'node:child_process'

const url = (process.env.DATAVERSE_URL || '').replace(/\/$/, '')
if (!url) {
  console.error('Zet DATAVERSE_URL, bijvoorbeeld https://contoso.crm4.dynamics.com')
  process.exit(1)
}
const solutionIdx = process.argv.indexOf('--solution')
const solution = solutionIdx > -1 ? process.argv[solutionIdx + 1] : undefined

const token = execSync(`az account get-access-token --resource ${url} --query accessToken -o tsv`).toString().trim()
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
  text('zs_VerantwoordelijkeEmail', 'E-mail verantwoordelijke', 200, 'ApplicationRequired', { FormatName: { Value: 'Email' } }),
  choice('zs_Thema', 'Thema', [
    'Patiëntenzorg', 'Kwaliteit & Patiëntveiligheid', 'Onderwijs & Opleiding', 'Onderzoek & Innovatie',
    'Bedrijfsvoering', 'ICT & Digitale Zorg', 'Personeel & Organisatie',
  ]),
  memo('zs_Eigenaren', 'Eigenaren (JSON)'),
  memo('zs_Kanalen', 'Aan te maken kanalen (JSON)'),
  choice('zs_Status', 'Status', ['Nieuwe aanvraag', 'In behandeling', 'Goedgekeurd', 'Aangemaakt', 'Vrijgegeven', 'Afgewezen']),
  memo('zs_Beoordelingsnotitie', 'Toelichting informatiebeheer', 4000),
  text('zs_TeamId', 'Teams team-id', 100),
  text('zs_TeamUrl', 'Teams-link', 1000, 'None', { FormatName: { Value: 'Url' } }),
  text('zs_AanvragerNaam', 'Naam aanvrager', 200),
  text('zs_AanvragerEmail', 'E-mail aanvrager', 200, 'None', { FormatName: { Value: 'Email' } }),
]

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
      continue
    }
    await call('POST', `EntityDefinitions(LogicalName='${TABLE}')/Attributes`, kolom)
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

  await call('POST', 'PublishAllXml', {})
  const def = await call('GET', `EntityDefinitions(LogicalName='${TABLE}')?$select=EntitySetName`)
  console.log(`\nKlaar. Entity set: ${def.EntitySetName}`)
  if (def.EntitySetName !== 'zs_teamsaanvraags')
    console.log('Let op: pas ENTITY_SET aan in src/services/aanvraagService.ts.')
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
