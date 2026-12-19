// node --test test/  (geen Azure of Graph nodig: Graph wordt nagebootst)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  leesAanvraag, kanaalNaam, teamBeschrijving, InvoerFout, leesPersonenLijst, STATUS_VRIJGEVEN, STATUS_ARCHIVEREN, STATUS_VERWIJDEREN,
  teamEigenaren, bewarenTot, AFSLUITWIJZE,
} from '../src/lib/aanvraag.js'
import { registreerEigenaren } from '../src/lib/dataverse.js'
import { deps } from '../src/lib/graph.js'
import * as stappen from '../src/lib/stappen.js'
import {
  maakAanmaakOrchestratie, maakVrijgeefOrchestratie, maakArchiveerOrchestratie, maakVerwijderOrchestratie, ACTIVITEITEN, MAX_CONTROLES,
} from '../src/lib/orchestratie.js'

const ID = '11111111-2222-3333-4444-555555555555'
const E1 = 'aaaaaaaa-0000-0000-0000-000000000001'
const E2 = 'aaaaaaaa-0000-0000-0000-000000000002'

const rij = (extra = {}) => ({
  zs_teamsaanvraagid: ID,
  zs_nummer: 'TA-0007',
  zs_naam: 'PRJ - EPD-migratie',
  zs_omschrijving: 'Migratie van het EPD',
  zs_status: 100000002,
  zs_eigenaren: JSON.stringify([
    { naam: 'Anna', email: 'anna@zaans.nl', entraId: E1 },
    { naam: 'Bram', email: 'Bram@zaans.nl' },
    { naam: 'Anna dubbel', email: 'x@zaans.nl', entraId: E1.toUpperCase() },
  ]),
  zs_kanalen: JSON.stringify([
    { naam: 'Algemeen' },
    { naam: 'Planning & Overleg', omschrijving: 'Planning' },
    { naam: 'Directie', prive: true },
    { naam: 'planning - overleg' },
  ]),
  ...extra,
})

test('leesAanvraag normaliseert eigenaren en kanalen', () => {
  const a = leesAanvraag(rij())
  assert.equal(a.kenmerk, 'TA-0007')
  assert.deepEqual(a.eigenaren.map((e) => e.entraId ?? e.upn), [E1, 'bram@zaans.nl'])
  assert.deepEqual(a.kanalen, [
    { naam: 'Planning - Overleg', omschrijving: 'Planning', prive: false },
    { naam: 'Directie', omschrijving: undefined, prive: true },
  ])
})

test('leesAanvraag weigert foute invoer', () => {
  assert.throws(() => leesAanvraag(rij({ zs_teamsaanvraagid: 'x' })), InvoerFout)
  assert.throws(() => leesAanvraag(rij({ zs_naam: ' ' })), InvoerFout)
  assert.throws(() => leesAanvraag(rij({ zs_status: 100000001 })), InvoerFout)
  assert.throws(() => leesAanvraag(rij({ zs_eigenaren: '[]' })), InvoerFout)
  assert.throws(() => leesAanvraag(rij({ zs_kanalen: '{kapot' })), InvoerFout)
})

test('kanaalNaam volgt de Teams-regels', () => {
  assert.equal(kanaalNaam('_Q1/Q2: "plan"?.'), 'Q1-Q2- -plan')
  assert.equal(kanaalNaam('a'.repeat(80)).length, 50)
})

test('teamBeschrijving blijft onder 1024 tekens en eindigt op het kenmerk', () => {
  const b = teamBeschrijving({ omschrijving: 'x'.repeat(2000), kenmerk: 'TA-0007', aanvraagId: ID })
  assert.ok(b.length <= 1024)
  assert.ok(b.endsWith(`(Teams-aanvraag TA-0007) [aanvraag:${ID}]`))
})

// --- Graph nabootsen ---
const nepGraph = (routes) => {
  const aanroepen = []
  deps.haalToken = async () => 'token'
  deps.fetch = async (url, init) => {
    const pad = decodeURIComponent(url.replace('https://graph.microsoft.com/v1.0', ''))
    const body = init.body ? JSON.parse(init.body) : undefined
    aanroepen.push({ methode: init.method, pad, body })
    const route = routes.find(([m, re]) => m === init.method && re.test(pad))
    if (!route) return new Response(JSON.stringify({ error: { message: `geen route ${pad}` } }), { status: 500 })
    const [status, json, headers] = route[2](pad, body)
    return new Response(json === undefined ? null : JSON.stringify(json), { status, headers })
  }
  return aanroepen
}

test('startTeam stuurt één eigenaar mee en geeft de operatie terug', async () => {
  const aanroepen = nepGraph([
    ['GET', /^\/groups\?/, () => [200, { value: [] }]],
    ['POST', /^\/teams$/, () => [202, undefined, { Location: "/teams('T1')/operations('O1')" }]],
  ])
  const r = await stappen.startTeam({ aanvraag: leesAanvraag(rij()), eigenaar: { entraId: E1 } })
  assert.equal(r.operatie, "https://graph.microsoft.com/v1.0/teams('T1')/operations('O1')")
  const post = aanroepen.find((a) => a.methode === 'POST').body
  assert.equal(post.members.length, 1)
  assert.equal(post.members[0]['user@odata.bind'], `https://graph.microsoft.com/v1.0/users('${E1}')`)
  assert.equal(post.visibility, 'private')
  assert.match(post.description, /Teams-aanvraag TA-0007/)
  assert.ok(post.description.includes(`[aanvraag:${ID}]`))
})

test('startTeam zet de Teams-instellingen van het sjabloon', async () => {
  const aanroepen = nepGraph([
    ['GET', /^\/groups\?/, () => [200, { value: [] }]],
    ['POST', /^\/teams$/, () => [202, undefined, { Location: "/teams('T1')/operations('O1')" }]],
  ])
  const instellingen = {
    visibility: 'public',
    memberSettings: { allowCreateUpdateChannels: false, allowDeleteChannels: false, onbekend: true },
    guestSettings: { allowCreateUpdateChannels: 'ja' },
    funSettings: { allowGiphy: true, giphyContentRating: 'strict' },
    rommel: { x: 1 },
  }
  await stappen.startTeam({ aanvraag: leesAanvraag(rij({ zs_teaminstellingen: JSON.stringify(instellingen) })), eigenaar: { entraId: E1 } })
  const post = aanroepen.find((a) => a.methode === 'POST').body
  assert.equal(post.visibility, 'public')
  assert.deepEqual(post.memberSettings, { allowCreateUpdateChannels: false, allowDeleteChannels: false })
  assert.equal(post.guestSettings, undefined)
  assert.deepEqual(post.funSettings, { allowGiphy: true, giphyContentRating: 'strict' })
  assert.equal(post.rommel, undefined)
})

test('leesAanvraag weigert ongeldige teaminstellingen en laat lege weg', () => {
  assert.throws(() => leesAanvraag(rij({ zs_teaminstellingen: '{kapot' })), /zs_teaminstellingen/)
  assert.equal(leesAanvraag(rij({ zs_teaminstellingen: null })).teaminstellingen, undefined)
  assert.equal(leesAanvraag(rij({ zs_teaminstellingen: '{}' })).teaminstellingen, undefined)
})

test('startTeam hergebruikt het eigen team en weigert een vreemd team met dezelfde naam', async () => {
  nepGraph([['GET', /^\/groups\?/, () => [200, { value: [{ id: 'G1', description: `x (Teams-aanvraag TA-0007) [aanvraag:${ID}]`, resourceProvisioningOptions: ['Team'] }] }]]])
  assert.deepEqual(await stappen.startTeam({ aanvraag: leesAanvraag(rij()), eigenaar: { entraId: E1 } }), { teamId: 'G1' })
  nepGraph([['GET', /^\/groups\?/, () => [200, { value: [{ id: 'G2', description: 'iets anders', resourceProvisioningOptions: ['Team'] }] }]]])
  await assert.rejects(stappen.startTeam({ aanvraag: leesAanvraag(rij()), eigenaar: { entraId: E1 } }), /al een ander team/)
})

test('bepaalEigenaren zoekt UPN op en meldt onbekende en uitgeschakelde accounts', async () => {
  nepGraph([
    ['GET', new RegExp(`^/users/${E1}`), () => [200, { id: E1, displayName: 'Anna', accountEnabled: true }]],
    ['GET', /^\/users\/bram@zaans\.nl/, () => [200, { id: E2, displayName: 'Bram', accountEnabled: false }]],
    ['GET', /^\/users\/c@zaans\.nl/, () => [404, { error: { message: 'niet gevonden' } }]],
    ['GET', /^\/users\?\$filter=mail eq 'c@zaans\.nl'/, () => [200, { value: [] }]],
  ])
  const a = leesAanvraag(rij({ zs_eigenaren: JSON.stringify([{ naam: 'Anna', entraId: E1 }, { naam: 'Bram', email: 'bram@zaans.nl' }, { naam: 'C', email: 'c@zaans.nl' }]) }))
  const r = await stappen.bepaalEigenaren(a.eigenaren)
  assert.deepEqual(r.eigenaren, [{ naam: 'Anna', entraId: E1 }])
  assert.deepEqual(r.nietGevonden, ['Bram (account uitgeschakeld)', 'C (niet gevonden in Entra ID)'])
})

test('maakKanaal: privékanaal krijgt een eigenaar, 409 zoekt het bestaande kanaal op', async () => {
  const aanroepen = nepGraph([
    ['POST', /\/channels$/, (p, b) => (b.displayName === 'Bestaat' ? [409, { error: { message: 'dubbel' } }] : [201, { id: 'K1' }])],
    ['GET', /\/channels\?/, () => [200, { value: [{ id: 'K9', displayName: 'bestaat', membershipType: 'standard' }] }]],
  ])
  assert.deepEqual(await stappen.maakKanaal({ teamId: 'T1', kanaal: { naam: 'Directie', prive: true }, eigenaar: { entraId: E1 } }), { id: 'K1' })
  assert.equal(aanroepen[0].body.membershipType, 'private')
  assert.equal(aanroepen[0].body.members.length, 1)
  assert.deepEqual(await stappen.maakKanaal({ teamId: 'T1', kanaal: { naam: 'Bestaat', prive: false }, eigenaar: { entraId: E1 } }), { id: 'K9' })
})

// --- Orchestrator doorlopen met een nepcontext ---
const draai = (maak, invoer, antwoorden) => {
  const aanroepen = []
  const context = {
    df: {
      getInput: () => invoer,
      currentUtcDateTime: new Date('2026-12-11T12:00:00Z'),
      setCustomStatus: () => {},
      callActivityWithRetry: (naam, _r, arg) => ({ naam, arg }),
      createTimer: (d) => ({ timer: d }),
    },
  }
  const gen = maak({})(context)
  let stap = gen.next()
  while (!stap.done) {
    const taak = stap.value
    if (taak.timer) { aanroepen.push('timer'); stap = gen.next(); continue }
    const kort = Object.entries(ACTIVITEITEN).find(([, v]) => v === taak.naam)[0]
    aanroepen.push({ kort, arg: taak.arg })
    try { stap = gen.next(antwoorden[kort](taak.arg)) } catch (e) { stap = gen.throw(e) }
  }
  return { uitvoer: stap.value, aanroepen, namen: aanroepen.map((a) => a.kort ?? a) }
}

const IB1 = 'bbbbbbbb-0000-0000-0000-000000000001'
const IB2 = 'bbbbbbbb-0000-0000-0000-000000000002'
const beheerders = { eigenaren: [{ naam: 'IB1', entraId: IB1 }, { naam: 'IB2', entraId: IB2 }], nietGevonden: [] }
const eigenaren = { eigenaren: [{ naam: 'Anna', entraId: E1 }, { naam: 'Bram', entraId: E2 }], nietGevonden: [] }

test('aanmaken: team krijgt alleen de informatiebeheerders als eigenaar', () => {
  let controles = 0
  const { uitvoer, aanroepen, namen } = draai(maakAanmaakOrchestratie, leesAanvraag(rij()), {
    bepaalInformatiebeheerders: () => ({ personen: [{ naam: 'IB1', entraId: IB1 }, { naam: 'IB2', entraId: IB2 }], zonderEmail: [] }),
    bepaalEigenaren: () => beheerders,
    startTeam: () => ({ operatie: 'op' }),
    controleerOperatie: () => (++controles < 2 ? { status: 'inProgress' } : { status: 'succeeded', teamId: 'T1' }),
    voegEigenaarToe: () => true,
    haalKanalenOp: () => [{ id: 'K0', naam: 'General', prive: false }],
    maakKanaal: ({ kanaal }) => ({ id: `K-${kanaal.naam}` }),
    voegKanaalEigenaarToe: () => true,
    teamGegevens: () => ({ teamId: 'T1', teamUrl: 'https://teams.microsoft.com/l/team/T1' }),
    legAanvraagVast: () => undefined,
  })
  assert.deepEqual(namen, ['bepaalInformatiebeheerders', 'bepaalEigenaren', 'startTeam', 'timer', 'controleerOperatie', 'timer',
    'controleerOperatie', 'voegEigenaarToe', 'haalKanalenOp', 'maakKanaal', 'maakKanaal', 'voegKanaalEigenaarToe', 'teamGegevens', 'legAanvraagVast'])
  const ids = aanroepen.filter((a) => ['startTeam', 'voegEigenaarToe', 'voegKanaalEigenaarToe', 'maakKanaal'].includes(a.kort)).map((a) => a.arg.eigenaar.entraId)
  assert.ok(ids.every((id) => id === IB1 || id === IB2), 'geen aanvrager-eigenaar bij aanmaken')
  assert.equal(uitvoer.gelukt, true)
  assert.equal(uitvoer.teamUrl, 'https://teams.microsoft.com/l/team/T1')
  assert.deepEqual(uitvoer.waarschuwingen, [])
})

test('aanmaken: zonder ingestelde informatiebeheerders mislukt het meteen', () => {
  const { uitvoer, namen } = draai(maakAanmaakOrchestratie, leesAanvraag(rij()), { bepaalInformatiebeheerders: () => ({ personen: [], zonderEmail: ['Piet'] }) })
  assert.equal(uitvoer.gelukt, false)
  assert.match(uitvoer.fout, /Geen informatiebeheerders/)
  assert.match(uitvoer.samenvatting, /Piet \(contactpersoon zonder e-mailadres\)/)
  assert.deepEqual(namen, ['bepaalInformatiebeheerders'])
})

test('aanmaken: mislukt kanaal wordt een waarschuwing, geen fout', () => {
  const { uitvoer } = draai(maakAanmaakOrchestratie, leesAanvraag(rij()), {
    bepaalInformatiebeheerders: () => ({ personen: [{ entraId: IB1 }], zonderEmail: [] }),
    bepaalEigenaren: () => ({ ...beheerders, nietGevonden: ['X (niet gevonden in Entra ID)'] }),
    startTeam: () => ({ teamId: 'T1' }),
    voegEigenaarToe: () => true,
    haalKanalenOp: () => [],
    maakKanaal: ({ kanaal }) => { if (kanaal.prive) throw new Error("Activity function 'teams-maakKanaal' failed: Graph 403"); return { id: 'K1' } },
    teamGegevens: () => ({ teamId: 'T1', teamUrl: 'u' }),
    legAanvraagVast: () => undefined,
  })
  assert.equal(uitvoer.gelukt, true)
  assert.deepEqual(uitvoer.waarschuwingen, ['Informatiebeheerder overgeslagen: X (niet gevonden in Entra ID)', 'Kanaal "Directie" niet aangemaakt: Graph 403'])
})

test('aanmaken: mislukte operatie en te lang wachten geven gelukt=false', () => {
  const basis = { bepaalInformatiebeheerders: () => ({ personen: [{ entraId: IB1 }], zonderEmail: [] }), bepaalEigenaren: () => beheerders, startTeam: () => ({ operatie: 'op' }) }
  const a = draai(maakAanmaakOrchestratie, leesAanvraag(rij()), { ...basis, controleerOperatie: () => ({ status: 'failed', fout: 'Conflict' }) })
  assert.equal(a.uitvoer.gelukt, false)
  assert.match(a.uitvoer.fout, /Conflict/)
  const b = draai(maakAanmaakOrchestratie, leesAanvraag(rij()), { ...basis, controleerOperatie: () => ({ status: 'inProgress' }) })
  assert.equal(b.uitvoer.gelukt, false)
  assert.equal(b.namen.filter((x) => x === 'controleerOperatie').length, MAX_CONTROLES)
})

const vrijRij = () => rij({ zs_status: STATUS_VRIJGEVEN, zs_teamid: 'cccccccc-0000-0000-0000-000000000001' })

test('vrijgeven vereist status Vrijgeven en een team-id', () => {
  assert.throws(() => leesAanvraag(rij({ zs_status: STATUS_VRIJGEVEN }), { status: STATUS_VRIJGEVEN, teamVerplicht: true }), /zs_teamid/)
  assert.throws(() => leesAanvraag(vrijRij(), { teamVerplicht: true }), InvoerFout) // status Goedgekeurd verwacht
  assert.equal(leesAanvraag(vrijRij(), { status: STATUS_VRIJGEVEN, teamVerplicht: true }).teamId, 'cccccccc-0000-0000-0000-000000000001')
})

test('vrijgeven: eigenaren naar team en alle privékanalen', () => {
  const { uitvoer, aanroepen } = draai(maakVrijgeefOrchestratie, leesAanvraag(vrijRij(), { status: STATUS_VRIJGEVEN, teamVerplicht: true }), {
    bepaalEigenaren: () => eigenaren,
    voegEigenaarToe: ({ eigenaar }) => { if (eigenaar.entraId === E2) throw new Error('Graph 400'); return true },
    haalKanalenOp: () => [{ id: 'K0', naam: 'General', prive: false }, { id: 'K1', naam: 'Directie', prive: true }],
    voegKanaalEigenaarToe: () => true,
    registreerTeamEigenaren: () => ({ aangemaakt: 2, gekoppeld: 0, zonderContact: 1 }),
    teamGegevens: () => ({ teamId: 'x', teamUrl: 'u' }),
    legAanvraagVast: () => undefined,
  })
  assert.equal(uitvoer.gelukt, true)
  assert.deepEqual(uitvoer.toegevoegd, ['Anna'])
  assert.equal(aanroepen.find((a) => a.kort === 'registreerTeamEigenaren').arg, ID)
  assert.deepEqual(aanroepen.filter((a) => a.kort === 'voegKanaalEigenaarToe').map((a) => [a.arg.kanaalId, a.arg.eigenaar.entraId]), [['K1', E1]])
  assert.deepEqual(uitvoer.waarschuwingen, ['Eigenaar Bram niet toegevoegd: Graph 400'])
})

test('vrijgeven: niemand toegevoegd is mislukt', () => {
  const { uitvoer } = draai(maakVrijgeefOrchestratie, leesAanvraag(vrijRij(), { status: STATUS_VRIJGEVEN, teamVerplicht: true }), {
    bepaalEigenaren: () => ({ eigenaren: [], nietGevonden: ['Anna (account uitgeschakeld)'] }),
  })
  assert.equal(uitvoer.gelukt, false)
})

test('bepaalInformatiebeheerders combineert lijst en groep', async () => {
  process.env.INFORMATIEBEHEERDERS = `ib@zaans.nl; ${IB1}`
  process.env.INFORMATIEBEHEERDERS_GROEP_ID = 'G9'
  nepGraph([
    ['GET', /^\/groups\/G9\/transitiveMembers/, (p) => p.includes('skip')
      ? [200, { value: [{ '@odata.type': '#microsoft.graph.user', id: IB2, displayName: 'IB2' }] }]
      : [200, { value: [{ '@odata.type': '#microsoft.graph.user', id: IB1, displayName: 'IB1' }, { '@odata.type': '#microsoft.graph.group', id: 'X' }],
          '@odata.nextLink': 'https://graph.microsoft.com/v1.0/groups/G9/transitiveMembers?skip=1' }]],
  ])
  const r = await stappen.bepaalInformatiebeheerders()
  assert.deepEqual(r.personen.map((p) => p.entraId ?? p.upn), ['ib@zaans.nl', IB1, IB2])
  assert.deepEqual(leesPersonenLijst(''), [])
  delete process.env.INFORMATIEBEHEERDERS
  delete process.env.INFORMATIEBEHEERDERS_GROEP_ID
})

test('startTeam: TA-1000 herkent het team van TA-10000 niet als eigen team', async () => {
  const ANDER = '99999999-2222-3333-4444-555555555555'
  nepGraph([['GET', /^\/groups\?/, () => [200, { value: [{ id: 'G3', description: `x (Teams-aanvraag TA-10000) [aanvraag:${ANDER}]`, resourceProvisioningOptions: ['Team'] }] }]]])
  await assert.rejects(
    stappen.startTeam({ aanvraag: leesAanvraag(rij({ zs_nummer: 'TA-1000' })), eigenaar: { entraId: E1 } }),
    /al een ander team/,
  )
})

test('voegEigenaarToe: bestaand lid wordt bij 409 gepromoveerd tot eigenaar', async () => {
  const aanroepen = nepGraph([
    ['POST', /^\/teams\/T1\/members$/, () => [409, { error: { message: 'al lid' } }]],
    ['GET', /^\/teams\/T1\/members$/, () => [200, { value: [{ id: 'M0', userId: E2, roles: ['owner'] }],
      '@odata.nextLink': 'https://graph.microsoft.com/v1.0/teams/T1/members?$skiptoken=2' }]],
    ['GET', /^\/teams\/T1\/members\?\$skiptoken=2$/, () => [200, { value: [{ id: 'M1', userId: E1, roles: [] }] }]],
    ['PATCH', /^\/teams\/T1\/members\/M1$/, () => [200, {}]],
  ])
  assert.equal(await stappen.voegEigenaarToe({ teamId: 'T1', eigenaar: { entraId: E1 } }), 'gepromoveerd')
  const patch = aanroepen.find((a) => a.methode === 'PATCH')
  assert.deepEqual(patch.body.roles, ['owner'])
})

test('voegEigenaarToe: al eigenaar of nieuw lid geeft geen PATCH', async () => {
  let aanroepen = nepGraph([
    ['POST', /\/members$/, () => [409, {}]],
    ['GET', /\/members$/, () => [200, { value: [{ id: 'M1', userId: E1, roles: ['owner'] }] }]],
  ])
  assert.equal(await stappen.voegKanaalEigenaarToe({ teamId: 'T1', kanaalId: 'K1', eigenaar: { entraId: E1 } }), 'alEigenaar')
  assert.ok(!aanroepen.some((a) => a.methode === 'PATCH'))
  assert.equal(aanroepen[0].pad, '/teams/T1/channels/K1/members')
  aanroepen = nepGraph([['POST', /\/members$/, () => [201, { id: 'M2' }]]])
  assert.equal(await stappen.voegEigenaarToe({ teamId: 'T1', eigenaar: { entraId: E1 } }), 'toegevoegd')
})

test('haalKanalenOp volgt alle pagina\'s', async () => {
  nepGraph([
    ['GET', /^\/teams\/T1\/channels\?\$select/, () => [200, { value: [{ id: 'K1', displayName: 'General', membershipType: 'standard' }],
      '@odata.nextLink': 'https://graph.microsoft.com/v1.0/teams/T1/channels?$skiptoken=2' }]],
    ['GET', /^\/teams\/T1\/channels\?\$skiptoken=2$/, () => [200, { value: [{ id: 'K2', displayName: 'Directie', membershipType: 'private' }] }]],
  ])
  assert.deepEqual(await stappen.haalKanalenOp('T1'), [
    { id: 'K1', naam: 'General', prive: false },
    { id: 'K2', naam: 'Directie', prive: true },
  ])
})

const WEBROL = '62e256d5-4217-427f-9735-c899bbc17283'
const DV = 'https://ppdemo.crm4.dynamics.com'

test('bepaalInformatiebeheerders leest de contactpersonen met de webrol uit Dataverse', async () => {
  process.env.DATAVERSE_URL = `${DV}/`
  process.env.INFORMATIEBEHEERDER_WEBROL_ID = WEBROL
  process.env.INFORMATIEBEHEERDERS = 'IB@zaans.nl'
  const scopes = []
  const aanroepen = nepGraph([
    ['GET', new RegExp(`^${DV}/api/data/v9.2/powerpagecomponents\\(${WEBROL}\\)/powerpagecomponent_mspp_webrole_contact\\?`), (p) => p.includes('skip')
      ? [200, { value: [{ fullname: 'Zonder mail', emailaddress1: null }] }]
      : [200, { value: [{ fullname: 'Ilse Beheer', emailaddress1: 'IB@zaans.nl' }, { fullname: 'Ivo', emailaddress1: 'ivo@zaans.nl' }],
          '@odata.nextLink': `${DV}/api/data/v9.2/powerpagecomponents(${WEBROL})/powerpagecomponent_mspp_webrole_contact?$skiptoken=skip` }]],
  ])
  deps.haalToken = async (scope) => { scopes.push(scope); return 'token' }
  const r = await stappen.bepaalInformatiebeheerders()
  assert.deepEqual(r.personen, [{ naam: 'Ilse Beheer', upn: 'ib@zaans.nl' }, { naam: 'Ivo', upn: 'ivo@zaans.nl' }])
  assert.deepEqual(r.zonderEmail, ['Zonder mail'])
  assert.deepEqual(scopes, [`${DV}/.default`])
  assert.match(aanroepen[0].pad, /\$filter=statecode eq 0/)
  delete process.env.DATAVERSE_URL
  delete process.env.INFORMATIEBEHEERDER_WEBROL_ID
  delete process.env.INFORMATIEBEHEERDERS
})

test('bepaalInformatiebeheerders: Dataverse-fout wordt duidelijk gemeld', async () => {
  process.env.DATAVERSE_URL = DV
  process.env.INFORMATIEBEHEERDER_WEBROL_ID = WEBROL
  nepGraph([['GET', /powerpagecomponents/, () => [403, { error: { message: 'Principal user is missing prvReadContact' } }]]])
  await assert.rejects(stappen.bepaalInformatiebeheerders(), /Dataverse gaf 403 .*prvReadContact/)
  delete process.env.DATAVERSE_URL
  delete process.env.INFORMATIEBEHEERDER_WEBROL_ID
})

test('bepaalEigenaren zoekt op mailadres als het e-mailadres geen UPN is', async () => {
  nepGraph([
    ['GET', /^\/users\/ilse@zaans\.nl/, () => [404, { error: { message: 'niet gevonden' } }]],
    ['GET', /^\/users\?\$filter=mail eq 'ilse@zaans\.nl'/, () => [200, { value: [{ id: IB1, displayName: 'Ilse', accountEnabled: true }] }]],
  ])
  const r = await stappen.bepaalEigenaren([{ naam: 'Ilse', upn: 'ilse@zaans.nl' }])
  assert.deepEqual(r, { eigenaren: [{ naam: 'Ilse', entraId: IB1 }], nietGevonden: [] })
})

test('aanmaken: oud resultaat (lijst) van bepaalInformatiebeheerders werkt nog bij replay', () => {
  const { uitvoer } = draai(maakAanmaakOrchestratie, leesAanvraag(rij()), {
    bepaalInformatiebeheerders: () => [{ naam: 'IB1', entraId: IB1 }],
    bepaalEigenaren: () => ({ eigenaren: [{ naam: 'IB1', entraId: IB1 }], nietGevonden: [] }),
    startTeam: () => ({ teamId: 'T1' }),
    haalKanalenOp: () => [],
    maakKanaal: () => ({ id: 'K1' }),
    voegKanaalEigenaarToe: () => true,
    teamGegevens: () => ({ teamId: 'T1', teamUrl: 'u' }),
    legAanvraagVast: () => undefined,
  })
  assert.equal(uitvoer.gelukt, true)
})

test('vrijgeven: eigenaren vastleggen voor Mijn teams mag mislukken', () => {
  const { uitvoer } = draai(maakVrijgeefOrchestratie, leesAanvraag(vrijRij(), { status: STATUS_VRIJGEVEN, teamVerplicht: true }), {
    bepaalEigenaren: () => eigenaren,
    voegEigenaarToe: () => true,
    haalKanalenOp: () => [],
    registreerTeamEigenaren: () => { throw new Error("Activity function 'teams-registreerTeamEigenaren' failed: Dataverse 403") },
    teamGegevens: () => ({ teamId: 'x', teamUrl: 'u' }),
    legAanvraagVast: () => undefined,
  })
  assert.equal(uitvoer.gelukt, true)
  assert.match(uitvoer.waarschuwingen[0], /Mijn teams.*Dataverse 403/)
})

// --- Archiveren ---
const TEAM = 'cccccccc-0000-0000-0000-000000000001'
const archiefRij = (extra = {}) => rij({ zs_status: STATUS_ARCHIVEREN, zs_teamid: TEAM, ...extra })
const ARCHIEF_OPTIES = { status: STATUS_ARCHIVEREN, teamVerplicht: true, eigenarenVerplicht: false, afsluitwijze: 'archiveren' }

test('archiveren vereist status Archiveren en een team-id, maar geen eigenaren', () => {
  assert.equal(leesAanvraag(archiefRij({ zs_eigenaren: '[]' }), ARCHIEF_OPTIES).teamId, TEAM)
  assert.throws(() => leesAanvraag(archiefRij({ zs_teamid: null }), ARCHIEF_OPTIES), /zs_teamid/)
  assert.throws(() => leesAanvraag(vrijRij(), ARCHIEF_OPTIES), InvoerFout)
})

test('archiveerTeam start de archivering, of meldt dat het team al gearchiveerd is', async () => {
  const aanroepen = nepGraph([
    ['GET', new RegExp(`^/teams/${TEAM}\\?`), () => [200, { id: TEAM, isArchived: false }]],
    ['POST', new RegExp(`^/teams/${TEAM}/archive$`), () => [202, undefined, { Location: `/teams('${TEAM}')/operations('O2')` }]],
  ])
  assert.deepEqual(await stappen.archiveerTeam(TEAM), { operatie: `https://graph.microsoft.com/v1.0/teams('${TEAM}')/operations('O2')` })
  assert.equal(aanroepen.find((a) => a.methode === 'POST').body, undefined, 'geen SharePoint-optie: niet toegestaan met applicatierechten')
  nepGraph([['GET', /^\/teams\//, () => [200, { id: TEAM, isArchived: true }]]])
  assert.deepEqual(await stappen.archiveerTeam(TEAM), { gearchiveerd: true })
})

test('archiveren: wacht op de operatie en meldt het resultaat', () => {
  let controles = 0
  const ok = draai(maakArchiveerOrchestratie, leesAanvraag(archiefRij(), ARCHIEF_OPTIES), {
    archiveerTeam: () => ({ operatie: 'op' }),
    controleerOperatie: () => (++controles < 2 ? { status: 'inProgress' } : { status: 'succeeded' }),
  })
  assert.deepEqual(ok.namen, ['archiveerTeam', 'timer', 'controleerOperatie', 'timer', 'controleerOperatie'])
  assert.equal(ok.uitvoer.gelukt, true)
  assert.equal(ok.uitvoer.teamId, TEAM)

  const al = draai(maakArchiveerOrchestratie, leesAanvraag(archiefRij(), ARCHIEF_OPTIES), { archiveerTeam: () => ({ gearchiveerd: true }) })
  assert.deepEqual(al.namen, ['archiveerTeam'])
  assert.equal(al.uitvoer.gelukt, true)

  const mis = draai(maakArchiveerOrchestratie, leesAanvraag(archiefRij(), ARCHIEF_OPTIES), {
    archiveerTeam: () => ({ operatie: 'op' }),
    controleerOperatie: () => ({ status: 'failed', fout: 'Team has no owner' }),
  })
  assert.equal(mis.uitvoer.gelukt, false)
  assert.match(mis.uitvoer.samenvatting, /Archiveren is mislukt: Teams meldt .*no owner/)
})

test('teamEigenaren: eigenaren plus verantwoordelijke, ontdubbeld op e-mail', () => {
  const r = teamEigenaren(rij({ zs_verantwoordelijkenaam: 'Bram B.', zs_verantwoordelijkeemail: 'bram@zaans.nl' }))
  assert.deepEqual(r, [
    { naam: 'Anna', email: 'anna@zaans.nl' },
    { naam: 'Bram', email: 'bram@zaans.nl' },
    { naam: 'Anna dubbel', email: 'x@zaans.nl' },
  ])
  assert.deepEqual(teamEigenaren(rij({ zs_eigenaren: '{kapot', zs_verantwoordelijkenaam: 'V', zs_verantwoordelijkeemail: 'V@zaans.nl' })), [
    { naam: 'V', email: 'v@zaans.nl' },
  ])
})

test('registreerEigenaren maakt ontbrekende rijen en koppelt contactpersonen', async () => {
  process.env.DATAVERSE_URL = DV
  const C1 = 'dddddddd-0000-0000-0000-000000000001'
  const R2 = 'eeeeeeee-0000-0000-0000-000000000002'
  const aanroepen = nepGraph([
    ['GET', /zs_teameigenaars\?/, () => [200, { value: [
      { zs_teameigenaarid: 'R1', zs_email: 'anna@zaans.nl', _zs_contact_value: C1 },
      { zs_teameigenaarid: R2, zs_email: 'bram@zaans.nl', _zs_contact_value: null },
    ] }]],
    ['GET', /contacts\?.*emailaddress1 eq 'bram@zaans\.nl'/, () => [200, { value: [{ contactid: C1 }] }]],
    ['GET', /contacts\?.*emailaddress1 eq 'x@zaans\.nl'/, () => [200, { value: [] }]],
    ['PATCH', /zs_teameigenaars\(/, () => [204, undefined]],
    ['POST', /zs_teameigenaars$/, () => [204, undefined]],
  ])
  const t = await registreerEigenaren(rij(), teamEigenaren)
  assert.deepEqual(t, { aangemaakt: 1, gekoppeld: 1, zonderContact: 1 })
  assert.ok(!aanroepen.some((a) => a.pad.includes("'anna@zaans.nl'")), 'al gekoppelde eigenaar niet opnieuw opzoeken')
  const patch = aanroepen.find((a) => a.methode === 'PATCH')
  assert.match(patch.pad, new RegExp(`zs_teameigenaars\\(${R2}\\)`))
  assert.equal(patch.body['zs_Contact@odata.bind'], `/contacts(${C1})`)
  const post = aanroepen.find((a) => a.methode === 'POST')
  assert.deepEqual(post.body, { zs_naam: 'Anna dubbel', zs_email: 'x@zaans.nl', 'zs_Aanvraag@odata.bind': `/zs_teamsaanvraags(${ID})` })
  delete process.env.DATAVERSE_URL
})

// --- Team afsluiten: bewaartermijn en verwijderen ---
const CAT1 = 'ffffffff-0000-0000-0000-000000000001'
const CAT2 = 'ffffffff-0000-0000-0000-000000000002'
const categorieRij = archiefRij({
  zs_afsluitwijze: AFSLUITWIJZE.archiveren,
  zs_informatiecategorieen: JSON.stringify([{ id: CAT1, naam: 'Project en beleid', jaren: 7 }, { id: CAT2, naam: 'Overleg', jaren: 2 }]),
})

test('archiveren leest de gekozen categorieën en weigert een verzoek om te verwijderen', () => {
  const a = leesAanvraag(categorieRij, ARCHIEF_OPTIES)
  assert.deepEqual(a.afsluiting.categorieen.map((c) => c.jaren), [7, 2])
  assert.equal(a.afsluiting.wijze, 'archiveren')
  // Oudere verzoeken zonder keuze blijven werken.
  assert.equal(leesAanvraag(archiefRij(), ARCHIEF_OPTIES).afsluiting.wijze, 'archiveren')
  assert.throws(() => leesAanvraag(archiefRij({ zs_afsluitwijze: AFSLUITWIJZE.verwijderen }), ARCHIEF_OPTIES), /vroeg om verwijderen/)
})

test('bewarenTot telt jaren op bij de datum (UTC)', () => {
  assert.equal(bewarenTot(new Date('2026-12-18T23:30:00Z'), 7), '2033-12-18')
  assert.equal(bewarenTot(new Date('2028-02-29T10:00:00Z'), 1), '2029-03-01')
  assert.equal(bewarenTot(new Date('2026-12-18T10:00:00Z'), 0), '2026-12-18')
})

test('archiveren bepaalt na het archiveren de langste actuele bewaartermijn', () => {
  const ok = draai(maakArchiveerOrchestratie, leesAanvraag(categorieRij, ARCHIEF_OPTIES), {
    archiveerTeam: () => ({ gearchiveerd: true }),
    bepaalBewaartermijn: () => ({ categorieen: [{ id: CAT1, jaren: 10 }, { id: CAT2, jaren: 2 }], jaren: 10, nietGevonden: [] }),
  })
  assert.deepEqual(ok.namen, ['archiveerTeam', 'bepaalBewaartermijn'], 'nieuwe activity na de bestaande (replay)')
  assert.equal(ok.uitvoer.bewaartermijnJaren, 10)
  assert.equal(ok.uitvoer.bewarenTot, '2036-12-11')

  // Dataverse onbereikbaar: termijnen uit het verzoek, met een waarschuwing.
  const terug = draai(maakArchiveerOrchestratie, leesAanvraag(categorieRij, ARCHIEF_OPTIES), {
    archiveerTeam: () => ({ gearchiveerd: true }),
    bepaalBewaartermijn: () => { throw new Error('Dataverse 403') },
  })
  assert.equal(terug.uitvoer.gelukt, true)
  assert.equal(terug.uitvoer.bewarenTot, '2033-12-11')
  assert.match(terug.uitvoer.waarschuwingen[0], /Dataverse 403/)

  const zonder = draai(maakArchiveerOrchestratie, leesAanvraag(archiefRij(), ARCHIEF_OPTIES), { archiveerTeam: () => ({ gearchiveerd: true }) })
  assert.deepEqual(zonder.namen, ['archiveerTeam'])
  assert.equal(zonder.uitvoer.bewarenTot, undefined)
})

test('bepaalBewaartermijn neemt actuele termijnen en valt terug op het verzoek', async () => {
  process.env.DATAVERSE_URL = DV
  nepGraph([['GET', /zs_informatiecategories\?/, () => [200, { value: [{ zs_informatiecategorieid: CAT1.toUpperCase(), zs_naam: 'Project', zs_bewaartermijnjaren: 10 }] }]]])
  const a = leesAanvraag(categorieRij, ARCHIEF_OPTIES)
  const t = await stappen.bepaalBewaartermijn(a.afsluiting.categorieen)
  assert.equal(t.jaren, 10)
  assert.deepEqual(t.nietGevonden, ['Overleg'])
  delete process.env.DATAVERSE_URL
})

const verwijderRij = (extra = {}) => rij({
  zs_status: STATUS_VERWIJDEREN,
  zs_teamid: TEAM,
  zs_afsluitwijze: AFSLUITWIJZE.verwijderen,
  zs_bevestigd: true,
  ...extra,
})
const VERWIJDER_OPTIES = { status: STATUS_VERWIJDEREN, teamVerplicht: true, eigenarenVerplicht: false, afsluitwijze: 'verwijderen' }

test('verwijderen alleen als de eigenaar erom vroeg en het bevestigde', () => {
  assert.equal(leesAanvraag(verwijderRij(), VERWIJDER_OPTIES).afsluiting.bevestigd, true)
  assert.throws(() => leesAanvraag(verwijderRij({ zs_bevestigd: false }), VERWIJDER_OPTIES), /niet bevestigd/)
  assert.throws(() => leesAanvraag(verwijderRij({ zs_afsluitwijze: AFSLUITWIJZE.archiveren }), VERWIJDER_OPTIES), /niet om verwijderen/)
  assert.throws(() => leesAanvraag(verwijderRij({ zs_afsluitwijze: null }), VERWIJDER_OPTIES), /niet om verwijderen/)
  assert.throws(() => leesAanvraag(verwijderRij({ zs_status: STATUS_ARCHIVEREN }), VERWIJDER_OPTIES), InvoerFout)
})

test('verwijderTeam verwijdert alleen de groep met de markering van de aanvraag', async () => {
  const eigen = `Project (Teams-aanvraag TA-0007) [aanvraag:${ID}]`
  let aanroepen = nepGraph([
    ['GET', new RegExp(`^/groups/${TEAM}\\?`), () => [200, { id: TEAM, description: eigen }]],
    ['DELETE', new RegExp(`^/groups/${TEAM}$`), () => [204, undefined]],
  ])
  assert.deepEqual(await stappen.verwijderTeam({ teamId: TEAM, aanvraagId: ID }), { verwijderd: true })
  assert.ok(aanroepen.some((a) => a.methode === 'DELETE'))

  aanroepen = nepGraph([
    ['GET', new RegExp(`^/groups/${TEAM}\\?`), () => [200, { id: TEAM, description: 'Ander team [aanvraag:99999999-0000-0000-0000-000000000000]' }]],
    ['GET', new RegExp(`^/teams/${TEAM}\\?`), () => [200, { id: TEAM, description: 'Ander team' }]],
    ['DELETE', /^\/groups\//, () => [204, undefined]],
  ])
  await assert.rejects(stappen.verwijderTeam({ teamId: TEAM, aanvraagId: ID }), /verwijderen geweigerd/)
  assert.ok(!aanroepen.some((a) => a.methode === 'DELETE'), 'vreemde groep nooit verwijderen')

  nepGraph([['GET', /^\/groups\//, () => [404, { error: { message: 'weg' } }]]])
  assert.deepEqual(await stappen.verwijderTeam({ teamId: TEAM, aanvraagId: ID }), { verwijderd: true, alWeg: true })
})

test('legAanvraagVast zet de extensie en haalt daarna de markering uit de beschrijving', async () => {
  const aanroepen = nepGraph([
    ['GET', new RegExp(`^/groups/${TEAM}/extensions/`), () => [404, { error: { message: 'nf' } }]],
    ['POST', new RegExp(`^/groups/${TEAM}/extensions$`), () => [201, {}]],
    ['GET', new RegExp(`^/teams/${TEAM}\\?`), () => [200, { description: `Project (Teams-aanvraag TA-0007) [aanvraag:${ID}]` }]],
    ['PATCH', new RegExp(`^/teams/${TEAM}$`), () => [204, undefined]],
  ])
  await stappen.legAanvraagVast({ teamId: TEAM, aanvraagId: ID })
  assert.equal(aanroepen.find((a) => a.methode === 'POST').body.aanvraagId, ID)
  assert.deepEqual(aanroepen.at(-1).body, { description: 'Project (Teams-aanvraag TA-0007)' })
})

test('verwijderTeam herkent de groep aan de extensie en weigert die van een andere aanvraag', async () => {
  const groep = (aanvraagId) => ({ id: TEAM, description: 'Schoon', extensions: [{ id: 'nl.teamsaanvragen.aanvraag', aanvraagId }] })
  const routes = (id) => [
    ['GET', new RegExp(`^/groups/${TEAM}\\?`), () => [200, groep(id)]],
    ['GET', new RegExp(`^/teams/${TEAM}\\?`), () => [200, { description: 'Schoon' }]],
    ['DELETE', new RegExp(`^/groups/${TEAM}$`), () => [204, undefined]],
  ]
  nepGraph(routes(ID))
  assert.deepEqual(await stappen.verwijderTeam({ teamId: TEAM, aanvraagId: ID }), { verwijderd: true })
  const aanroepen = nepGraph(routes('99999999-0000-0000-0000-000000000000'))
  await assert.rejects(stappen.verwijderTeam({ teamId: TEAM, aanvraagId: ID }), /verwijderen geweigerd/)
  assert.ok(!aanroepen.some((a) => a.methode === 'DELETE'))
})

test('verwijderen: orchestratie meldt resultaat en fouten', () => {
  const ok = draai(maakVerwijderOrchestratie, leesAanvraag(verwijderRij(), VERWIJDER_OPTIES), { verwijderTeam: () => ({ verwijderd: true }) })
  assert.deepEqual(ok.namen, ['verwijderTeam'])
  assert.deepEqual(ok.aanroepen[0].arg, { teamId: TEAM, aanvraagId: ID })
  assert.equal(ok.uitvoer.gelukt, true)
  const mis = draai(maakVerwijderOrchestratie, leesAanvraag(verwijderRij(), VERWIJDER_OPTIES), {
    verwijderTeam: () => { throw new Error('verwijderen geweigerd') },
  })
  assert.equal(mis.uitvoer.gelukt, false)
  assert.match(mis.uitvoer.samenvatting, /Verwijderen is mislukt: verwijderen geweigerd/)
})
