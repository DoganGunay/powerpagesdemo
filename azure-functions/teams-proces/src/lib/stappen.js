// De losse stappen (activity functions) van het aanmaken van een team via Microsoft Graph.
// Elke stap is los te herhalen: de orchestrator roept ze aan met een retrybeleid.
import { graph, alles, eigenaarLid, odataTekst, GRAPH } from './graph.js'
import { EXTENSIE, groepHoortBijAanvraag, hoortBijAanvraag, zonderMarkering, teamBeschrijving, leesPersonenLijst, teamEigenaren, langsteTermijn } from './aanvraag.js'
import { haalWebrolContacten, haalAanvraag, registreerEigenaren, haalCategorieen } from './dataverse.js'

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
    let gebruiker = status === 404 ? undefined : body
    if (!gebruiker && !e.entraId && e.upn) {
      // Het e-mailadres van een contactpersoon is meestal de UPN; anders zoeken op het mailadres.
      const filter = `mail eq '${odataTekst(e.upn)}' or proxyAddresses/any(p:p eq 'smtp:${odataTekst(e.upn)}')`
      const { body: lijst } = await graph(
        'GET',
        `/users?$filter=${encodeURIComponent(filter)}&$select=id,displayName,accountEnabled&$count=true`,
        undefined,
        { headers: { ConsistencyLevel: 'eventual' } },
      )
      gebruiker = lijst?.value?.length === 1 ? lijst.value[0] : undefined
    }
    if (!gebruiker) nietGevonden.push(`${e.naam} (niet gevonden in Entra ID)`)
    else if (gebruiker.accountEnabled === false) nietGevonden.push(`${e.naam} (account uitgeschakeld)`)
    else if (!eigenaren.some((x) => x.entraId === gebruiker.id))
      eigenaren.push({ naam: gebruiker.displayName ?? e.naam, entraId: gebruiker.id })
  }
  return { eigenaren, nietGevonden }
}

/**
 * De informatiebeheerders worden de eerste eigenaren van een nieuw team. Bron: de contactpersonen met de
 * Power Pages-webrol Informatiebeheerder (DATAVERSE_URL + INFORMATIEBEHEERDER_WEBROL_ID). Optioneel aangevuld met
 * INFORMATIEBEHEERDERS_GROEP_ID (Entra-groep) en INFORMATIEBEHEERDERS (UPN's of object-ID's).
 * @returns {{ personen: {naam: string, upn?: string, entraId?: string}[], zonderEmail: string[] }}
 */
export const bepaalInformatiebeheerders = async () => {
  const webrol = await haalWebrolContacten()
  const personen = [...(webrol?.personen ?? [])]
  const voegToe = (p) => {
    if (!personen.some((x) => (p.entraId && x.entraId === p.entraId) || (p.upn && x.upn === p.upn))) personen.push(p)
  }
  leesPersonenLijst(process.env.INFORMATIEBEHEERDERS).forEach(voegToe)
  const groepId = (process.env.INFORMATIEBEHEERDERS_GROEP_ID ?? '').trim()
  if (groepId) {
    const leden = await alles(`/groups/${encodeURIComponent(groepId)}/transitiveMembers?$select=id,displayName&$top=100`)
    for (const lid of leden) {
      if (lid['@odata.type'] === '#microsoft.graph.user') voegToe({ naam: lid.displayName ?? lid.id, entraId: lid.id })
    }
  }
  return { personen, zonderEmail: webrol?.zonderEmail ?? [] }
}

/**
 * Zoekt een bestaand team met dezelfde naam.
 * @returns {{ teamId?: string, conflict?: boolean }} teamId als het team bij deze aanvraag hoort,
 *   conflict als er een ander team met deze naam is.
 */
export const zoekBestaandTeam = async (aanvraag) => {
  const filter = `displayName eq '${odataTekst(aanvraag.naam)}'`
  const groepen = await alles(`/groups?$filter=${encodeURIComponent(filter)}&$select=id,description,resourceProvisioningOptions&$expand=extensions`)
  const teams = groepen.filter((g) => (g.resourceProvisioningOptions ?? []).includes('Team'))
  const eigen = teams.find((g) => groepHoortBijAanvraag(g, aanvraag.aanvraagId))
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

  // Instellingen van het sjabloon (vastgelegd bij Goedkeuren); zonder sjabloon de standaard van Teams.
  const { visibility, ...instellingen } = aanvraag.teaminstellingen ?? {}
  const { headers } = await graph('POST', '/teams', {
    'template@odata.bind': `${GRAPH}/teamsTemplates('standard')`,
    displayName: aanvraag.naam,
    description: teamBeschrijving(aanvraag),
    visibility: visibility ?? ZICHTBAARHEID(),
    ...instellingen,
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

/**
 * Maakt iemand eigenaar van een team of privékanaal (`ledenPad` = .../members). Is de persoon al lid,
 * dan geeft Graph 409 en verandert er niets; dan zoeken we het lidmaatschap op en zetten we de rol met
 * PATCH op eigenaar.
 * @returns {'toegevoegd'|'gepromoveerd'|'alEigenaar'}
 */
export const maakEigenaar = async (ledenPad, entraId) => {
  const res = await graph('POST', ledenPad, eigenaarLid(entraId), { toegestaan: [409] })
  if (res.status !== 409) return 'toegevoegd'
  const id = String(entraId).toLowerCase()
  const lid = (await alles(ledenPad)).find((m) => String(m.userId ?? '').toLowerCase() === id)
  if (!lid) throw new Error(`Graph meldt dat ${entraId} al lid is, maar het lidmaatschap is niet te vinden`)
  if ((lid.roles ?? []).includes('owner')) return 'alEigenaar'
  await graph('PATCH', `${ledenPad}/${lid.id}`, {
    '@odata.type': '#microsoft.graph.aadUserConversationMember',
    roles: ['owner'],
  })
  return 'gepromoveerd'
}

/** Maakt een persoon eigenaar van het team. */
export const voegEigenaarToe = ({ teamId, eigenaar }) => maakEigenaar(`/teams/${teamId}/members`, eigenaar.entraId)

/** @returns {{ id: string, naam: string, prive: boolean }[]} */
export const haalKanalenOp = async (teamId) => {
  const kanalen = await alles(`/teams/${teamId}/channels?$select=id,displayName,membershipType`)
  return kanalen.map((c) => ({ id: c.id, naam: c.displayName, prive: c.membershipType === 'private' }))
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

/** Maakt een persoon eigenaar van een privékanaal (hij moet al lid van het team zijn). */
export const voegKanaalEigenaarToe = ({ teamId, kanaalId, eigenaar }) =>
  maakEigenaar(`/teams/${teamId}/channels/${kanaalId}/members`, eigenaar.entraId)

/**
 * Legt de aanvraag vast in een extensie op de groep en haalt daarna de technische markering uit de teambeschrijving
 * (Teams neemt die ook over in het kanaal Algemeen). De beschrijving wijzigt pas als de extensie er staat.
 */
export const legAanvraagVast = async ({ teamId, aanvraagId }) => {
  const pad = `/groups/${teamId}/extensions`
  const inhoud = { '@odata.type': '#microsoft.graph.openTypeExtension', extensionName: EXTENSIE, aanvraagId }
  const { status } = await graph('GET', `${pad}/${EXTENSIE}`, undefined, { toegestaan: [404] })
  if (status === 404) await graph('POST', pad, inhoud)
  else await graph('PATCH', `${pad}/${EXTENSIE}`, inhoud)
  const { body } = await graph('GET', `/teams/${teamId}?$select=id,description`)
  const schoon = zonderMarkering(body?.description)
  if (schoon !== (body?.description ?? '')) await graph('PATCH', `/teams/${teamId}`, { description: schoon })
}

/** @returns {{ teamId: string, teamUrl: string }} */
export const teamGegevens = async (teamId) => {
  const { body } = await graph('GET', `/teams/${teamId}?$select=id,webUrl`)
  return { teamId, teamUrl: body?.webUrl ?? '' }
}

/**
 * Start het archiveren van het team (POST /teams/{id}/archive). Graph antwoordt met 202 en een Location-header
 * naar een teamsAsyncOperation. Is het team al gearchiveerd (herhaalde poging), dan komt dat meteen terug.
 * De SharePoint-site alleen-lezen maken (shouldSetSpoSiteReadOnlyForMembers) kan Graph niet met applicatierechten.
 * @returns {{ gearchiveerd?: true, operatie?: string }}
 */
export const archiveerTeam = async (teamId) => {
  const { body } = await graph('GET', `/teams/${teamId}?$select=id,isArchived`)
  if (body?.isArchived) return { gearchiveerd: true }
  const { headers } = await graph('POST', `/teams/${teamId}/archive`)
  const locatie = headers.get('location')
  if (!locatie) throw new Error('Graph gaf geen Location-header terug bij het archiveren van het team')
  return { operatie: locatie.startsWith('https://') ? locatie : `${GRAPH}${locatie.startsWith('/') ? '' : '/'}${locatie}` }
}

/** Legt de eigenaren van de aanvraag vast in zs_teameigenaar, zodat ze het team in het portaal zien. */
export const registreerTeamEigenaren = async (aanvraagId) =>
  registreerEigenaren(await haalAanvraag(aanvraagId), teamEigenaren)

/**
 * Bewaartermijn bij archiveren. Neemt de actuele termijn uit zs_informatiecategorie (informatiebeheer kan die
 * hebben aangepast); een categorie die niet meer bestaat houdt de termijn van het moment van aanvragen.
 * @param {{ id: string, naam: string, jaren: number }[]} categorieen momentopname uit het verzoek
 * @returns {{ categorieen: { id: string, naam: string, jaren: number }[], jaren: number, nietGevonden: string[] }}
 */
export const bepaalBewaartermijn = async (categorieen) => {
  const actueel = await haalCategorieen(categorieen.map((c) => c.id).filter(Boolean))
  const nietGevonden = []
  const uit = categorieen.map((c) => {
    const a = actueel.find((x) => x.id === c.id)
    if (!a) nietGevonden.push(c.naam || c.id)
    return a ?? c
  })
  return { categorieen: uit, jaren: langsteTermijn(uit), nietGevonden }
}

/**
 * Verwijdert het team door de Microsoft 365-groep te verwijderen (DELETE /groups/{id}); daarmee gaan ook de
 * gesprekken, de SharePoint-site en de mailbox weg. Een beheerder kan de groep 30 dagen herstellen.
 * Alleen een groep met de extensie of de markering van deze aanvraag wordt verwijderd, zodat een verkeerde
 * team-id nooit een ander team raakt. Bestaat de groep niet meer (herhaalde poging), dan is dat goed.
 * @returns {{ verwijderd: true, alWeg?: true }}
 */
export const verwijderTeam = async ({ teamId, aanvraagId }) => {
  const { status, body } = await graph('GET', `/groups/${teamId}?$select=id,description,resourceProvisioningOptions&$expand=extensions`, undefined, {
    toegestaan: [404],
  })
  if (status === 404) return { verwijderd: true, alWeg: true }
  if (!groepHoortBijAanvraag(body, aanvraagId)) {
    // De beschrijving van de groep kan na het aanmaken zijn aangepast; die van het team ook bekijken.
    const team = await graph('GET', `/teams/${teamId}?$select=id,description`, undefined, { toegestaan: [404] })
    if (!hoortBijAanvraag(team.body?.description, aanvraagId))
      throw new Error(`De groep ${teamId} draagt niet de markering van deze aanvraag; verwijderen geweigerd`)
  }
  await graph('DELETE', `/groups/${teamId}`, undefined, { toegestaan: [404] })
  return { verwijderd: true }
}
