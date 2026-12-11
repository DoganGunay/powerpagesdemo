// De losse stappen (activity functions) van het aanmaken van een team via Microsoft Graph.
// Elke stap is los te herhalen: de orchestrator roept ze aan met een retrybeleid.
import { graph, eigenaarLid, odataTekst, GRAPH } from './graph.js'
import { kenmerkTekst, teamBeschrijving, leesPersonenLijst } from './aanvraag.js'

const ZICHTBAARHEID = () => (process.env.TEAMS_ZICHTBAARHEID === 'public' ? 'public' : 'private')

/**
 * Zoekt de Entra-ID van elke persoon op en controleert of het account actief is.
 * @param {{naam?: string, upn?: string, entraId?: string}[]} personen
 * @returns {{ eigenaren: {naam: string, entraId: string}[], nietGevonden: string[] }}
 */
export const bepaalEigenaren = async (personen) => {
  const eigenaren = []
  const nietGevonden = []
  for (const e of personen) {
    const sleutel = e.entraId ?? e.upn
    const { status, body } = await graph(
      'GET',
      `/users/${encodeURIComponent(sleutel)}?$select=id,displayName,accountEnabled`,
      undefined,
      { toegestaan: [404] },
    )
    if (status === 404) nietGevonden.push(`${e.naam} (niet gevonden in Entra ID)`)
    else if (body.accountEnabled === false) nietGevonden.push(`${e.naam} (account uitgeschakeld)`)
    else if (!eigenaren.some((x) => x.entraId === body.id)) eigenaren.push({ naam: body.displayName ?? e.naam, entraId: body.id })
  }
  return { eigenaren, nietGevonden }
}

/**
 * De informatiebeheerders worden de eerste eigenaren van een nieuw team. Ze komen uit app-instelling
 * INFORMATIEBEHEERDERS_GROEP_ID (Entra-groep, leden incl. geneste groepen) en/of INFORMATIEBEHEERDERS
 * (UPN's of object-ID's, gescheiden door komma's).
 * @returns {{naam: string, upn?: string, entraId?: string}[]}
 */
export const bepaalInformatiebeheerders = async () => {
  const personen = leesPersonenLijst(process.env.INFORMATIEBEHEERDERS)
  const groepId = (process.env.INFORMATIEBEHEERDERS_GROEP_ID ?? '').trim()
  if (groepId) {
    let volgende = `/groups/${encodeURIComponent(groepId)}/transitiveMembers?$select=id,displayName&$top=100`
    while (volgende) {
      const { body } = await graph('GET', volgende)
      for (const lid of body?.value ?? []) {
        if (lid['@odata.type'] !== '#microsoft.graph.user') continue
        if (!personen.some((p) => p.entraId === lid.id)) personen.push({ naam: lid.displayName ?? lid.id, entraId: lid.id })
      }
      volgende = body?.['@odata.nextLink']
    }
  }
  return personen
}

/**
 * Zoekt een bestaand team met dezelfde naam.
 * @returns {{ teamId?: string, conflict?: boolean }} teamId als het team bij deze aanvraag hoort,
 *   conflict als er een ander team met deze naam is.
 */
export const zoekBestaandTeam = async (aanvraag) => {
  const filter = `displayName eq '${odataTekst(aanvraag.naam)}'`
  const { body } = await graph(
    'GET',
    `/groups?$filter=${encodeURIComponent(filter)}&$select=id,description,resourceProvisioningOptions`,
  )
  const teams = (body?.value ?? []).filter((g) => (g.resourceProvisioningOptions ?? []).includes('Team'))
  const eigen = teams.find((g) => (g.description ?? '').includes(kenmerkTekst(aanvraag.kenmerk)))
  if (eigen) return { teamId: eigen.id }
  return teams.length ? { conflict: true } : {}
}

/**
 * Start het aanmaken van het team (POST /teams). Graph antwoordt met 202 en een Location-header
 * naar een teamsAsyncOperation. Bestaat het team van deze aanvraag al (herhaalde poging), dan
 * komt meteen het teamId terug.
 * @returns {{ teamId?: string, operatie?: string }}
 */
export const startTeam = async ({ aanvraag, eigenaar }) => {
  const bestaand = await zoekBestaandTeam(aanvraag)
  if (bestaand.teamId) return { teamId: bestaand.teamId }
  if (bestaand.conflict) throw new Error(`Er bestaat al een ander team met de naam "${aanvraag.naam}"`)

  const { headers } = await graph('POST', '/teams', {
    'template@odata.bind': `${GRAPH}/teamsTemplates('standard')`,
    displayName: aanvraag.naam,
    description: teamBeschrijving(aanvraag),
    visibility: ZICHTBAARHEID(),
    // Met applicatierechten moet er precies één eigenaar in members staan; de rest volgt daarna.
    members: [eigenaarLid(eigenaar.entraId)],
  })
  const locatie = headers.get('location')
  if (!locatie) throw new Error('Graph gaf geen Location-header terug bij het aanmaken van het team')
  return { operatie: locatie.startsWith('https://') ? locatie : `${GRAPH}${locatie.startsWith('/') ? '' : '/'}${locatie}` }
}

/**
 * Leest de stand van de teamsAsyncOperation.
 * @returns {{ status: 'notStarted'|'inProgress'|'succeeded'|'failed'|string, teamId?: string, fout?: string }}
 */
export const controleerOperatie = async (operatie) => {
  const { body } = await graph('GET', operatie)
  return {
    status: body?.status,
    teamId: body?.targetResourceId ?? undefined,
    fout: body?.error ? `${body.error.code ?? ''} ${body.error.message ?? ''}`.trim() : undefined,
  }
}

/** Voegt een eigenaar toe aan het team. 409 (al lid) telt als gelukt. */
export const voegEigenaarToe = async ({ teamId, eigenaar }) => {
  await graph('POST', `/teams/${teamId}/members`, eigenaarLid(eigenaar.entraId), { toegestaan: [409] })
  return true
}

/** @returns {{ id: string, naam: string, prive: boolean }[]} */
export const haalKanalenOp = async (teamId) => {
  const { body } = await graph('GET', `/teams/${teamId}/channels?$select=id,displayName,membershipType`)
  return (body?.value ?? []).map((c) => ({ id: c.id, naam: c.displayName, prive: c.membershipType === 'private' }))
}

/**
 * Maakt een kanaal. Een privékanaal krijgt met applicatierechten verplicht een eigenaar mee;
 * de overige eigenaren volgen met voegKanaalEigenaarToe.
 * @returns {{ id: string }}
 */
export const maakKanaal = async ({ teamId, kanaal, eigenaar }) => {
  const body = {
    displayName: kanaal.naam,
    ...(kanaal.omschrijving ? { description: kanaal.omschrijving } : {}),
    membershipType: kanaal.prive ? 'private' : 'standard',
    ...(kanaal.prive ? { members: [eigenaarLid(eigenaar.entraId)] } : {}),
  }
  const res = await graph('POST', `/teams/${teamId}/channels`, body, { toegestaan: [409] })
  if (res.status !== 409) return { id: res.body.id }
  // Bestond al (bijv. bij een herhaalde poging): zoek het id op.
  const bestaand = (await haalKanalenOp(teamId)).find((c) => c.naam.toLowerCase() === kanaal.naam.toLowerCase())
  if (!bestaand) throw new Error(`Kanaal "${kanaal.naam}" gaf 409 maar is niet te vinden`)
  return { id: bestaand.id }
}

export const voegKanaalEigenaarToe = async ({ teamId, kanaalId, eigenaar }) => {
  await graph('POST', `/teams/${teamId}/channels/${kanaalId}/members`, eigenaarLid(eigenaar.entraId), {
    toegestaan: [409],
  })
  return true
}

/** @returns {{ teamId: string, teamUrl: string }} */
export const teamGegevens = async (teamId) => {
  const { body } = await graph('GET', `/teams/${teamId}?$select=id,webUrl`)
  return { teamId, teamUrl: body?.webUrl ?? '' }
}
