// Teambeheer: Graph, SharePoint en Dataverse worden nagebootst.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } from 'jose'
import { deps } from '../src/lib/graph.js'
import { controleerInformatiebeheerder, GeenToegang, resetCaches, sleutelDeps } from '../src/lib/entratoken.js'
import * as beheer from '../src/lib/teambeheer.js'
import { InvoerFout } from '../src/lib/aanvraag.js'

const DV = 'https://org.crm4.dynamics.com'
const WEBROL = '62e256d5-4217-427f-9735-c899bbc17283'
const TEAM = 'dddddddd-0000-0000-0000-000000000001'
const AANVRAAG = '11111111-2222-3333-4444-555555555555'
const U1 = 'aaaaaaaa-0000-0000-0000-000000000001'
const U2 = 'aaaaaaaa-0000-0000-0000-000000000002'
const DOOR = { naam: 'Mehmet', email: 'm@zaans.nl' }

const TENANT = 'eeeeeeee-0000-0000-0000-000000000001'
const APP = 'ffffffff-0000-0000-0000-000000000001'
const OID = 'aaaaaaaa-0000-0000-0000-0000000000ee'
process.env.ENTRA_TENANT_ID = TENANT
process.env.TEAMBEHEER_CLIENT_ID = APP
delete process.env.INFORMATIEBEHEERDERS_GROEP_ID
delete process.env.INFORMATIEBEHEERDERS
process.env.DATAVERSE_URL = DV
process.env.INFORMATIEBEHEERDER_WEBROL_ID = WEBROL

/** routes: [methode, regex op de volledige URL (gedecodeerd), (url, body) => [status, json]] */
const nep = (routes) => {
  const aanroepen = []
  deps.haalToken = async (scope) => `token:${scope ?? 'graph'}`
  deps.fetch = async (url, init = {}) => {
    const u = decodeURIComponent(url)
    const body = init.body ? JSON.parse(init.body) : undefined
    aanroepen.push({ methode: init.method ?? 'GET', url: u, body })
    const r = routes.find(([m, re]) => m === (init.method ?? 'GET') && re.test(u))
    if (!r) return new Response(JSON.stringify({ error: { message: `geen route ${init.method} ${u}` } }), { status: 500 })
    const [status, json] = r[2](u, body)
    return new Response(json === undefined ? null : typeof json === 'string' ? json : JSON.stringify(json), { status })
  }
  return aanroepen
}

beforeEach(() => {
  resetCaches()
  beheer.leegLijstCache()
})

// ── Token en groep ──
const { publicKey, privateKey } = await generateKeyPair('RS256')
const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' }
sleutelDeps.maakSleutelset = () => createLocalJWKSet({ keys: [jwk] })
const token = ({ aud = APP, iss = `https://login.microsoftonline.com/${TENANT}/v2.0`, scp = 'Teambeheer.Beheren', sleutel = privateKey } = {}) =>
  new SignJWT({ name: 'Mehmet Bakker', preferred_username: 'M@zaans.nl', oid: OID, scp })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(iss)
    .setAudience(aud)
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(sleutel)

// Webrol Informatiebeheerder in Dataverse (contactpersonen) + het Entra-account uit Graph.
const webrolRoutes = ({ ibEmail = 'mehmet.bakker@zaans.nl', mail = 'Mehmet.Bakker@zaans.nl', otherMails = [], proxyAddresses = [] } = {}) => [
  ['GET', new RegExp(`powerpagecomponents\\(${WEBROL}\\)/powerpagecomponent_mspp_webrole_contact`), () => [200, {
    value: [{ fullname: 'Iemand Anders', emailaddress1: 'anders@zaans.nl' }, { fullname: 'Mehmet Bakker', emailaddress1: ibEmail }],
  }]],
  ['GET', new RegExp(`graph\\.microsoft\\.com/v1\\.0/users/${OID}\\?`), () => [200, { id: OID, userPrincipalName: 'mbakker@zaans.onmicrosoft.com', mail, otherMails, proxyAddresses }]],
]

test('informatiebeheerder (webrol, gekoppeld op e-mailadres) met geldig Entra-token komt erdoor', async () => {
  const aanroepen = nep(webrolRoutes())
  const door = await controleerInformatiebeheerder(`Bearer ${await token()}`)
  assert.deepEqual(door, { oid: OID, naam: 'Mehmet Bakker', email: 'm@zaans.nl' })
  await controleerInformatiebeheerder(`Bearer ${await token()}`)
  assert.equal(aanroepen.length, 2, 'tweede keer uit de cache')
})

test('webrol gekoppeld via UPN, otherMails of SMTP-alias telt ook mee', async () => {
  nep(webrolRoutes({ ibEmail: 'MBakker@zaans.onmicrosoft.com', mail: null }))
  await controleerInformatiebeheerder(`Bearer ${await token()}`)
  resetCaches()
  nep(webrolRoutes({ ibEmail: 'mehmet@prive.nl', otherMails: ['mehmet@prive.nl'] }))
  await controleerInformatiebeheerder(`Bearer ${await token()}`)
  resetCaches()
  nep(webrolRoutes({ ibEmail: 'm.bakker@zaans.nl', proxyAddresses: ['SMTP:Mehmet.Bakker@zaans.nl', 'smtp:M.Bakker@zaans.nl', 'x500:/o=iets'] }))
  await controleerInformatiebeheerder(`Bearer ${await token()}`)
})

test('geen webrol 403 (ook al staat het adres in de naam van het token); zonder token, andere app, andere tenant, zonder scope of valse sleutel 401', async () => {
  nep(webrolRoutes({ ibEmail: 'm@zaans.nl' }))
  await assert.rejects(controleerInformatiebeheerder(`Bearer ${await token()}`), (e) => e instanceof GeenToegang && e.status === 403)
  resetCaches()
  nep(webrolRoutes())
  const is401 = (e) => e instanceof GeenToegang && e.status === 401
  await assert.rejects(controleerInformatiebeheerder(undefined), is401)
  await assert.rejects(controleerInformatiebeheerder(`Bearer ${await token({ aud: 'iets-anders' })}`), is401)
  await assert.rejects(controleerInformatiebeheerder(`Bearer ${await token({ iss: 'https://login.microsoftonline.com/andere/v2.0' })}`), is401)
  await assert.rejects(controleerInformatiebeheerder(`Bearer ${await token({ scp: 'User.Read' })}`), is401)
  const ander = await generateKeyPair('RS256')
  await assert.rejects(controleerInformatiebeheerder(`Bearer ${await token({ sleutel: ander.privateKey })}`), is401)
})

// ── Overzicht ──
test('lijstTeams: alle teams, gesorteerd, met aanvraag uit de markering', async () => {
  const aanroepen = nep([
    ['GET', /graph\.microsoft\.com\/v1\.0\/groups\?\$filter=resourceProvisioningOptions/, () => [200, {
      value: [
        { id: 'T2', displayName: 'Zorgpad', description: `Iets (Teams-aanvraag TA-1) [aanvraag:${AANVRAAG}]`, visibility: 'Private' },
        { id: 'T1', displayName: 'Apotheek', description: null, visibility: 'Public' },
      ],
      '@odata.nextLink': 'https://graph.microsoft.com/v1.0/groups?page=2',
    }]],
    ['GET', /groups\?page=2/, () => [200, { value: [{ id: 'T3', displayName: 'Cardiologie', visibility: 'Private' }] }]],
  ])
  const teams = await beheer.lijstTeams()
  assert.deepEqual(teams.map((t) => t.naam), ['Apotheek', 'Cardiologie', 'Zorgpad'])
  assert.equal(teams[2].aanvraagId, AANVRAAG)
  assert.equal(teams[2].omschrijving, 'Iets (Teams-aanvraag TA-1)')
  assert.equal(teams[0].privacy, 'openbaar')
  await beheer.lijstTeams()
  assert.equal(aanroepen.length, 2, 'tweede keer uit de cache')
})

// ── Leden ──
const leden = [
  { id: 'M1', userId: U1, displayName: 'Anna', email: 'anna@zaans.nl', roles: ['owner'] },
  { id: 'M2', userId: U2, displayName: 'Bram', email: 'bram@zaans.nl', roles: [] },
]
const teamRoutes = (extra = []) => [
  ...extra,
  ['GET', new RegExp(`/teams/${TEAM}\\?\\$select=isArchived`), () => [200, { isArchived: false, displayName: 'Zorgpad' }]],
  ['GET', new RegExp(`/teams/${TEAM}/members$`), () => [200, { value: leden }]],
  ['GET', new RegExp(`/groups/${TEAM}\\?\\$select=description`), () => [200, { description: `x [aanvraag:${AANVRAAG}]` }]],
  ['GET', new RegExp(`zs_teamsaanvraags\\(${AANVRAAG}\\)`), () => [200, {
    zs_teamsaanvraagid: AANVRAAG, zs_nummer: 'TA-1', zs_status: 100000004,
    zs_eigenaren: JSON.stringify([{ naam: 'Anna', email: 'anna@zaans.nl', entraId: U1 }]),
    zs_verantwoordelijkenaam: 'Vera', zs_verantwoordelijkeemail: 'vera@zaans.nl',
  }]],
  ['PATCH', new RegExp(`zs_teamsaanvraags\\(${AANVRAAG}\\)`), () => [204]],
  ['GET', /zs_teameigenaars\?/, () => [200, { value: [{ zs_teameigenaarid: 'R1', zs_email: 'anna@zaans.nl', _zs_contact_value: 'C1' }] }]],
  ['GET', /contacts\?/, () => [200, { value: [] }]],
  ['POST', /zs_teameigenaars$/, () => [204]],
  ['DELETE', /zs_teameigenaars\(/, () => [204]],
  ['POST', /zs_teambeheerlogs$/, () => [204]],
]

test('laatste eigenaar kan niet weg of lid worden', async () => {
  nep(teamRoutes())
  await assert.rejects(beheer.verwijderLid(TEAM, 'M1', DOOR), /laatste eigenaar/)
  await assert.rejects(beheer.wijzigRol(TEAM, 'M1', 'lid', DOOR), /minstens één eigenaar/)
})

test('lid eigenaar maken: Graph, aanvraag-eigenaren en logboek', async () => {
  const aanroepen = nep(teamRoutes([['PATCH', new RegExp(`/teams/${TEAM}/members/M2$`), () => [200, {}]]]))
  const r = await beheer.wijzigRol(TEAM, 'M2', 'eigenaar', DOOR)
  assert.deepEqual(r.waarschuwingen, [])
  assert.deepEqual(aanroepen.find((a) => a.methode === 'PATCH' && /members\/M2/.test(a.url)).body.roles, ['owner'])
  const eig = JSON.parse(aanroepen.find((a) => a.methode === 'PATCH' && /zs_teamsaanvraags/.test(a.url)).body.zs_eigenaren)
  assert.deepEqual(eig.map((e) => e.email), ['anna@zaans.nl', 'bram@zaans.nl'])
  assert.ok(aanroepen.some((a) => a.methode === 'POST' && /zs_teameigenaars$/.test(a.url) && a.body.zs_email === 'bram@zaans.nl'))
  const logregel = aanroepen.find((a) => /zs_teambeheerlogs$/.test(a.url)).body
  assert.equal(logregel.zs_actie, 'Lid eigenaar gemaakt')
  assert.equal(logregel.zs_teamid, TEAM)
  assert.equal(logregel.zs_uitgevoerddoornaam, 'Mehmet')
})

test('eigenaar verwijderen haalt hem ook uit Mijn teams', async () => {
  leden[1].roles = ['owner']
  try {
    const aanroepen = nep(teamRoutes([['DELETE', new RegExp(`/teams/${TEAM}/members/M1$`), () => [204]]]))
    await beheer.verwijderLid(TEAM, 'M1', DOOR)
    const eig = JSON.parse(aanroepen.find((a) => a.methode === 'PATCH' && /zs_teamsaanvraags/.test(a.url)).body.zs_eigenaren)
    assert.deepEqual(eig, [])
    assert.ok(aanroepen.some((a) => a.methode === 'DELETE' && /zs_teameigenaars\(R1\)/.test(a.url)))
  } finally {
    leden[1].roles = []
  }
})

test('nieuw lid toevoegen als gewoon lid', async () => {
  const U3 = 'aaaaaaaa-0000-0000-0000-000000000003'
  const aanroepen = nep(teamRoutes([['POST', new RegExp(`/teams/${TEAM}/members$`), () => [201, {}]]]))
  await beheer.voegLidToe(TEAM, { entraId: U3, naam: 'Cas', email: 'cas@zaans.nl', rol: 'lid' }, DOOR)
  const post = aanroepen.find((a) => a.methode === 'POST' && /members$/.test(a.url)).body
  assert.deepEqual(post.roles, [])
  assert.equal(post['user@odata.bind'], `https://graph.microsoft.com/v1.0/users('${U3}')`)
  assert.ok(!aanroepen.some((a) => a.methode === 'PATCH' && /zs_teamsaanvraags/.test(a.url)), 'gewoon lid verandert de aanvraag niet')
})

test('gearchiveerd team is alleen-lezen', async () => {
  nep([['GET', new RegExp(`/teams/${TEAM}\\?\\$select=isArchived`), () => [200, { isArchived: true }]]])
  await assert.rejects(beheer.wijzigTeam(TEAM, { naam: 'X' }, DOOR), (e) => e instanceof InvoerFout && /gearchiveerd/.test(e.message))
})

// ── Naam, privacy, kanalen ──
test('naam en privacy in één PATCH, twee logregels', async () => {
  const aanroepen = nep([
    ['GET', new RegExp(`/teams/${TEAM}\\?\\$select=isArchived`), () => [200, { isArchived: false, displayName: 'Oud' }]],
    ['GET', new RegExp(`/teams/${TEAM}\\?\\$select=visibility`), () => [200, { visibility: 'private' }]],
    ['PATCH', new RegExp(`/teams/${TEAM}$`), () => [204]],
    ['GET', new RegExp(`/groups/${TEAM}\\?`), () => [200, { description: 'Team buiten het portaal' }]],
    ['POST', /zs_teambeheerlogs$/, () => [204]],
  ])
  await beheer.wijzigTeam(TEAM, { naam: '  Nieuw   team ', privacy: 'openbaar' }, DOOR)
  assert.deepEqual(aanroepen.find((a) => a.methode === 'PATCH').body, { displayName: 'Nieuw team', visibility: 'public' })
  assert.deepEqual(aanroepen.filter((a) => /logs$/.test(a.url)).map((a) => a.body.zs_actie), ['Naam gewijzigd', 'Privacy gewijzigd'])
})

test('nieuwe naam komt ook in de aanvraag', async () => {
  const aanroepen = nep(teamRoutes([['PATCH', new RegExp(`/teams/${TEAM}$`), () => [204]]]))
  const r = await beheer.wijzigTeam(TEAM, { naam: 'Nieuwe naam' }, DOOR)
  assert.deepEqual(r.waarschuwingen, [])
  assert.deepEqual(aanroepen.find((a) => a.methode === 'PATCH' && /zs_teamsaanvraags/.test(a.url)).body, { zs_naam: 'Nieuwe naam' })
})

test('eigenaar zonder mailadres in Entra verdwijnt ook uit Mijn teams', async () => {
  const oud = leden[0].email
  leden[0].email = null
  leden[1].roles = ['owner']
  try {
    const aanroepen = nep(teamRoutes([
      ['DELETE', new RegExp(`/teams/${TEAM}/members/M1$`), () => [204]],
      ['GET', new RegExp(`/users/${U1}`), () => [200, { mail: null, userPrincipalName: 'Anna.Upn@zaans.nl' }]],
    ]))
    await beheer.verwijderLid(TEAM, 'M1', DOOR)
    assert.ok(aanroepen.some((a) => a.methode === 'GET' && /zs_teameigenaars\?.*anna@zaans\.nl/.test(a.url)), 'adres uit de aanvraag')
    assert.ok(aanroepen.some((a) => a.methode === 'DELETE' && /zs_teameigenaars\(R1\)/.test(a.url)))
    assert.equal(aanroepen.find((a) => /logs$/.test(a.url)).body.zs_details, 'Anna (anna.upn@zaans.nl)')
  } finally {
    leden[0].email = oud
    leden[1].roles = []
  }
})

const kanaalRoutes = (extra = []) => [
  ...extra,
  ['GET', new RegExp(`/teams/${TEAM}\\?\\$select=isArchived`), () => [200, { isArchived: false, displayName: 'Zorgpad' }]],
  ['GET', /\/channels\?/, () => [200, { value: [{ id: 'K0', displayName: 'General', membershipType: 'standard' }, { id: 'K1', displayName: 'Planning', membershipType: 'standard' }] }]],
  ['GET', /\/primaryChannel/, () => [200, { id: 'K0' }]],
  ['GET', new RegExp(`/teams/${TEAM}/members$`), () => [200, { value: leden }]],
  ['POST', /zs_teambeheerlogs$/, () => [204]],
]

test('kanaal Algemeen kan niet weg, ander kanaal wel', async () => {
  const aanroepen = nep(kanaalRoutes([['DELETE', /\/channels\/K1$/, () => [204]]]))
  await assert.rejects(beheer.verwijderKanaal(TEAM, 'K0', DOOR), /Algemeen/)
  await beheer.verwijderKanaal(TEAM, 'K1', DOOR)
  assert.ok(aanroepen.some((a) => a.methode === 'DELETE' && /channels\/K1$/.test(a.url)))
})

test('privékanaal krijgt de teameigenaren, dubbele naam wordt geweigerd', async () => {
  const aanroepen = nep(kanaalRoutes([['POST', /\/channels$/, () => [201, { id: 'K9' }]]]))
  await assert.rejects(beheer.maakKanaal(TEAM, { naam: 'planning' }, DOOR), /al een kanaal/)
  const r = await beheer.maakKanaal(TEAM, { naam: 'Directie: overleg', prive: true }, DOOR)
  assert.equal(r.naam, 'Directie- overleg')
  const post = aanroepen.find((a) => a.methode === 'POST' && /channels$/.test(a.url)).body
  assert.equal(post.membershipType, 'private')
  assert.deepEqual(post.members.map((m) => m['user@odata.bind']), [`https://graph.microsoft.com/v1.0/users('${U1}')`])
})

// ── Siteadres ──
test('team is te openen als Graph de site na een adreswijziging tijdelijk weigert (401)', async () => {
  nep([
    ['GET', new RegExp(`/groups/${TEAM}/sites/root`), () => [401, { error: { code: 'unauthenticated', message: 'Unauthenticated' } }]],
    ['GET', new RegExp(`/teams/${TEAM}\\?`), () => [200, { displayName: 'Nieuw', visibility: 'private', isArchived: false }]],
    ['GET', new RegExp(`/groups/${TEAM}\\?`), () => [200, { id: TEAM, description: '' }]],
    ['GET', new RegExp(`/teams/${TEAM}/(members|channels)`), () => [200, { value: [] }]],
    ['GET', new RegExp(`/teams/${TEAM}/primaryChannel`), () => [200, { id: 'k' }]],
  ])
  const team = await beheer.haalTeam(TEAM)
  assert.equal(team.naam, 'Nieuw')
  assert.equal(team.siteUrl, undefined)
  await assert.rejects(beheer.wijzigSiteAdres(TEAM, { nieuweNaam: 'Ander' }, DOOR), /nu niet te lezen/)
})

test('siteNaam maakt een geldig adresdeel', () => {
  assert.equal(beheer.siteNaam('PRJ - EPD migratie'), 'PRJ-EPD-migratie')
  assert.equal(beheer.siteNaam('Kennis: Hart & Vaat (é)'), 'Kennis-Hart-Vaat-e')
})

test('siteadres: bezet adres start niets, vrij adres start de hernoemtaak op de admin-site', async () => {
  const OUD = 'https://zaans.sharepoint.com/sites/Oud'
  const routes = (bezet) => [
    ['GET', new RegExp(`/teams/${TEAM}\\?\\$select=isArchived`), () => [200, { isArchived: false, displayName: 'Oud' }]],
    ['GET', new RegExp(`/groups/${TEAM}/sites/root`), () => [200, { webUrl: OUD }]],
    ['GET', /\/sites\/zaans\.sharepoint\.com:\/sites\/Nieuw/, () => (bezet ? [200, { id: 'x' }] : [404, { error: { message: 'nf' } }])],
    ['POST', /zaans-admin\.sharepoint\.com\/_api\/SiteRenameJobs\?api-version=1\.4\.7$/, () => [200, { JobState: 'Queued', SourceSiteUrl: OUD, TargetSiteUrl: 'https://zaans.sharepoint.com/sites/Nieuw' }]],
    ['POST', /zs_teambeheerlogs$/, () => [204]],
  ]
  let aanroepen = nep(routes(true))
  assert.deepEqual(await beheer.wijzigSiteAdres(TEAM, { nieuweNaam: 'Nieuw' }, DOOR), { huidig: OUD, nieuw: 'https://zaans.sharepoint.com/sites/Nieuw', vrij: false })
  assert.ok(!aanroepen.some((a) => /SiteRenameJobs/.test(a.url)))

  aanroepen = nep(routes(false))
  const r = await beheer.wijzigSiteAdres(TEAM, { nieuweNaam: 'Nieuw' }, DOOR)
  assert.equal(r.gestart, true)
  assert.equal(r.taak.status, 'Queued')
  const post = aanroepen.find((a) => /SiteRenameJobs/.test(a.url))
  assert.deepEqual([post.body.SourceSiteUrl, post.body.TargetSiteUrl], [OUD, 'https://zaans.sharepoint.com/sites/Nieuw'])
  await assert.rejects(beheer.wijzigSiteAdres(TEAM, { nieuweNaam: 'met spatie' }, DOOR), /alleen letters/)
})
