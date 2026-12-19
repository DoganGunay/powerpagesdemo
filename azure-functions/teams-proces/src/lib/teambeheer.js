// Teambeheer door informatiebeheerders: alle teams bekijken en beheren zonder zelf eigenaar te zijn.
// Alles gaat met de identiteit van de Function (applicatierechten), nooit met die van de informatiebeheerder.
// Elke wijziging komt in het logboek (Dataverse-tabel zs_teambeheerlog), omdat Entra alleen de Function als
// uitvoerder ziet.
import { graph, alles, deps, eigenaarLid, gebruikerBind, odataTekst } from './graph.js'
import { dataverse, registreerEigenaren } from './dataverse.js'
import { kanaalNaam, teamEigenaren, InvoerFout, aanvraagIdVanGroep, zonderMarkering } from './aanvraag.js'

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const LIJST_CACHE_MS = 2 * 60 * 1000

export const PRIVACY = { prive: 'private', openbaar: 'public' }
const privacyUitGraph = (v) => (String(v).toLowerCase() === 'public' ? 'openbaar' : 'prive')

export const controleerId = (id, wat = 'team') => {
  if (!GUID.test(String(id ?? ''))) throw new InvoerFout(`Ongeldig ${wat}-id`)
  return String(id).toLowerCase()
}

// ── Overzicht ──────────────────────────────────────────────────────────────

let lijstCache
export const leegLijstCache = () => {
  lijstCache = undefined
}

/** Alle teams in de tenant (Microsoft 365-groepen met een team). Twee minuten onthouden; zoeken doet de browser. */
export const lijstTeams = async ({ vernieuw = false } = {}) => {
  if (!vernieuw && lijstCache && lijstCache.tot > Date.now()) return lijstCache.teams
  const groepen = await alles(
    "/groups?$filter=resourceProvisioningOptions/Any(x:x eq 'Team')" +
      '&$select=id,displayName,description,visibility,createdDateTime,mail&$expand=extensions&$top=999',
  )
  const teams = groepen
    .map((g) => ({
      id: g.id,
      naam: g.displayName ?? '',
      omschrijving: zonderMarkering(g.description),
      privacy: privacyUitGraph(g.visibility),
      aangemaakt: g.createdDateTime,
      mail: g.mail,
      aanvraagId: aanvraagIdVanGroep(g),
    }))
    .sort((a, b) => a.naam.localeCompare(b.naam, 'nl'))
  lijstCache = { teams, tot: Date.now() + LIJST_CACHE_MS }
  return teams
}

// ── Details ────────────────────────────────────────────────────────────────

const ROL = (roles = []) => (roles.includes('owner') ? 'eigenaar' : roles.includes('guest') ? 'gast' : 'lid')

export const haalLeden = async (teamId) => {
  const leden = await alles(`/teams/${teamId}/members`)
  return leden
    .map((m) => ({ id: m.id, userId: m.userId, naam: m.displayName ?? m.email ?? '', email: (m.email ?? '').toLowerCase(), rol: ROL(m.roles) }))
    .sort((a, b) => (a.rol === b.rol ? a.naam.localeCompare(b.naam, 'nl') : a.rol === 'eigenaar' ? -1 : b.rol === 'eigenaar' ? 1 : 0))
}

export const haalKanalen = async (teamId) => {
  const [kanalen, primair] = await Promise.all([
    alles(`/teams/${teamId}/channels?$select=id,displayName,description,membershipType,createdDateTime`),
    graph('GET', `/teams/${teamId}/primaryChannel?$select=id`).then((r) => r.body?.id, () => undefined),
  ])
  return kanalen
    .map((c) => ({
      id: c.id,
      naam: c.displayName,
      omschrijving: zonderMarkering(c.description),
      type: c.membershipType === 'private' ? 'prive' : c.membershipType === 'shared' ? 'gedeeld' : 'standaard',
      algemeen: c.id === primair,
    }))
    .sort((a, b) => (a.algemeen ? -1 : b.algemeen ? 1 : a.naam.localeCompare(b.naam, 'nl')))
}

/**
 * Adres van de SharePoint-site van de groep, of undefined als die (nog) niet te lezen is. Na het wijzigen van het
 * siteadres geeft Graph hier tijdelijk 401, ook met geldige rechten; het team moet dan gewoon te openen zijn.
 */
export const haalSiteUrl = async (teamId) => {
  const res = await graph('GET', `/groups/${teamId}/sites/root?$select=webUrl`, undefined, { toegestaan: [401, 403, 404] })
  return res.status === 200 ? res.body?.webUrl : undefined
}

export const haalTeam = async (teamId) => {
  const id = controleerId(teamId)
  const [{ body: team }, { body: groep }, leden, kanalen, siteUrl] = await Promise.all([
    graph('GET', `/teams/${id}?$select=id,displayName,description,visibility,isArchived,webUrl`),
    graph('GET', `/groups/${id}?$select=id,description,mail,createdDateTime&$expand=extensions`),
    haalLeden(id),
    haalKanalen(id),
    haalSiteUrl(id),
  ])
  const aanvraagId = aanvraagIdVanGroep(groep)
  let aanvraag
  if (aanvraagId) {
    aanvraag = await dataverse('GET', `zs_teamsaanvraags(${aanvraagId})?$select=zs_teamsaanvraagid,zs_nummer`).then(
      (r) => ({ id: r.zs_teamsaanvraagid, nummer: r.zs_nummer }),
      () => undefined,
    )
  }
  return {
    id,
    naam: team.displayName,
    omschrijving: zonderMarkering(team.description),
    privacy: privacyUitGraph(team.visibility),
    gearchiveerd: Boolean(team.isArchived),
    teamsUrl: team.webUrl,
    siteUrl,
    mail: groep?.mail,
    aangemaakt: groep?.createdDateTime,
    aanvraag,
    leden,
    kanalen,
  }
}

const weigerAlsGearchiveerd = async (teamId) => {
  const { body } = await graph('GET', `/teams/${teamId}?$select=isArchived,displayName`)
  if (body?.isArchived) throw new InvoerFout('Dit team is gearchiveerd en kan niet worden gewijzigd')
  return body
}

// ── Logboek ────────────────────────────────────────────────────────────────

export const LOG_SET = 'zs_teambeheerlogs'

/** Schrijft een logregel. Een mislukte logregel maakt de wijziging niet ongedaan, maar wordt wel gemeld. */
export const log = async ({ teamId, teamNaam, actie, details, door }) => {
  try {
    await dataverse('POST', LOG_SET, {
      zs_naam: `${actie}: ${teamNaam ?? teamId}`.slice(0, 200),
      zs_teamid: teamId,
      zs_teamnaam: String(teamNaam ?? '').slice(0, 256),
      zs_actie: actie.slice(0, 100),
      zs_details: String(details ?? '').slice(0, 4000),
      zs_uitgevoerddoornaam: String(door?.naam ?? '').slice(0, 200),
      zs_uitgevoerddooremail: String(door?.email ?? '').slice(0, 200),
    })
    return undefined
  } catch (e) {
    return `Wijziging is uitgevoerd, maar niet in het logboek gezet: ${e.message}`
  }
}

export const haalLogboek = async (teamId) => {
  const id = controleerId(teamId)
  const filter = encodeURIComponent(`zs_teamid eq '${id}'`)
  const body = await dataverse(
    'GET',
    `${LOG_SET}?$select=zs_actie,zs_details,zs_uitgevoerddoornaam,zs_uitgevoerddooremail,createdon&$filter=${filter}&$orderby=createdon desc&$top=100`,
  )
  return (body?.value ?? []).map((r) => ({
    actie: r.zs_actie,
    details: r.zs_details,
    door: r.zs_uitgevoerddoornaam || r.zs_uitgevoerddooremail,
    op: r.createdon,
  }))
}

// ── Eigenaren en leden ────────────────────────────────────────────────────

/** Mijn teams in het portaal bijwerken als het team bij een aanvraag hoort. Geeft een waarschuwing of undefined terug. */
const werkAanvraagEigenarenBij = async (teamId, wijzig) => {
  try {
    const { body: groep } = await graph('GET', `/groups/${teamId}?$select=description&$expand=extensions`)
    const aanvraagId = aanvraagIdVanGroep(groep)
    if (!aanvraagId) return undefined
    const rij = await dataverse(
      'GET',
      `zs_teamsaanvraags(${aanvraagId})?$select=zs_teamsaanvraagid,zs_nummer,zs_status,zs_eigenaren,zs_verantwoordelijkenaam,zs_verantwoordelijkeemail`,
    )
    let eigenaren = []
    try {
      eigenaren = JSON.parse(rij.zs_eigenaren || '[]')
    } catch {
      eigenaren = []
    }
    const nieuw = wijzig(Array.isArray(eigenaren) ? eigenaren : [])
    if (!nieuw) return undefined
    const zs_eigenaren = JSON.stringify(nieuw)
    await dataverse('PATCH', `zs_teamsaanvraags(${aanvraagId})`, { zs_eigenaren })
    return { aanvraagId, rij: { ...rij, zs_eigenaren } }
  } catch (e) {
    return { waarschuwing: `Teamwijziging gelukt, maar Mijn teams niet bijgewerkt: ${e.message}` }
  }
}

const zelfde = (a, email, entraId) =>
  (entraId && String(a?.entraId ?? '').toLowerCase() === entraId) || (email && String(a?.email ?? '').toLowerCase() === email)

const eigenaarErbij = async (teamId, persoon) => {
  const r = await werkAanvraagEigenarenBij(teamId, (lijst) =>
    lijst.some((a) => zelfde(a, persoon.email, persoon.entraId)) ? undefined : [...lijst, persoon],
  )
  if (r?.rij) await registreerEigenaren(r.rij, teamEigenaren).catch(() => undefined)
  return r?.waarschuwing
}

const eigenaarEraf = async (teamId, persoon) => {
  // De koppeling staat op het e-mailadres uit de aanvraag; dat kan afwijken van het mailadres in Entra.
  const adressen = new Set(persoon.email ? [persoon.email] : [])
  const r = await werkAanvraagEigenarenBij(teamId, (lijst) => {
    const weg = lijst.filter((a) => zelfde(a, persoon.email, persoon.entraId))
    for (const a of weg) if (a?.email) adressen.add(String(a.email).trim().toLowerCase())
    return weg.length ? lijst.filter((a) => !weg.includes(a)) : undefined
  })
  if (r?.aanvraagId) {
    // Koppeling voor Mijn teams weghalen. De verantwoordelijke blijft (die staat los van de eigenarenlijst).
    for (const email of adressen) {
      if (String(r.rij.zs_verantwoordelijkeemail ?? '').toLowerCase() === email) continue
      const filter = encodeURIComponent(`_zs_aanvraag_value eq ${r.aanvraagId} and zs_email eq '${odataTekst(email)}'`)
      const rijen = (await dataverse('GET', `zs_teameigenaars?$select=zs_teameigenaarid&$filter=${filter}`).catch(() => undefined))?.value ?? []
      for (const x of rijen) await dataverse('DELETE', `zs_teameigenaars(${x.zs_teameigenaarid})`).catch(() => undefined)
    }
  }
  return r?.waarschuwing
}

/** Voegt een persoon toe als lid of eigenaar. Is hij al lid, dan wordt alleen de rol aangepast. */
export const voegLidToe = async (teamId, { entraId, naam, email, rol }, door) => {
  const id = controleerId(teamId)
  const gebruiker = controleerId(entraId, 'gebruiker')
  if (!['eigenaar', 'lid'].includes(rol)) throw new InvoerFout('Rol moet eigenaar of lid zijn')
  const team = await weigerAlsGearchiveerd(id)
  const bestaand = (await haalLeden(id)).find((l) => l.userId?.toLowerCase() === gebruiker)
  if (bestaand) return wijzigRol(id, bestaand.id, rol, door)

  const lid = rol === 'eigenaar' ? eigenaarLid(gebruiker) : { '@odata.type': '#microsoft.graph.aadUserConversationMember', roles: [], 'user@odata.bind': gebruikerBind(gebruiker) }
  await graph('POST', `/teams/${id}/members`, lid)
  const persoon = { naam: naam || email || gebruiker, email: String(email ?? '').toLowerCase(), entraId: gebruiker }
  const waarschuwingen = [
    rol === 'eigenaar' ? await eigenaarErbij(id, persoon) : undefined,
    await log({ teamId: id, teamNaam: team.displayName, actie: rol === 'eigenaar' ? 'Eigenaar toegevoegd' : 'Lid toegevoegd', details: `${persoon.naam} (${persoon.email || gebruiker})`, door }),
  ]
  return { waarschuwingen: waarschuwingen.filter(Boolean) }
}

const vindLid = async (teamId, lidId) => {
  const leden = await haalLeden(teamId)
  const lid = leden.find((l) => l.id === lidId)
  if (!lid) throw new InvoerFout('Deze persoon is geen lid (meer) van het team')
  if (!lid.email && lid.userId) {
    // Een account zonder mailbox heeft in Teams geen e-mailadres; dan de aanmeldnaam gebruiken.
    const { body } = await graph('GET', `/users/${lid.userId}?$select=mail,userPrincipalName`, undefined, { toegestaan: [403, 404] })
    lid.email = String(body?.mail ?? body?.userPrincipalName ?? '').toLowerCase()
  }
  return { lid, eigenaren: leden.filter((l) => l.rol === 'eigenaar') }
}

export const wijzigRol = async (teamId, lidId, rol, door) => {
  const id = controleerId(teamId)
  if (!['eigenaar', 'lid'].includes(rol)) throw new InvoerFout('Rol moet eigenaar of lid zijn')
  const team = await weigerAlsGearchiveerd(id)
  const { lid, eigenaren } = await vindLid(id, String(lidId))
  if (lid.rol === 'gast') throw new InvoerFout('De rol van een gast kan niet worden gewijzigd')
  if (lid.rol === rol) return { waarschuwingen: [] }
  if (rol === 'lid' && eigenaren.length <= 1) throw new InvoerFout('Een team moet minstens één eigenaar houden')
  await graph('PATCH', `/teams/${id}/members/${encodeURIComponent(lid.id)}`, {
    '@odata.type': '#microsoft.graph.aadUserConversationMember',
    roles: rol === 'eigenaar' ? ['owner'] : [],
  })
  const persoon = { naam: lid.naam, email: lid.email, entraId: lid.userId?.toLowerCase() }
  const waarschuwingen = [
    rol === 'eigenaar' ? await eigenaarErbij(id, persoon) : await eigenaarEraf(id, persoon),
    await log({ teamId: id, teamNaam: team.displayName, actie: rol === 'eigenaar' ? 'Lid eigenaar gemaakt' : 'Eigenaar lid gemaakt', details: `${lid.naam} (${lid.email})`, door }),
  ]
  return { waarschuwingen: waarschuwingen.filter(Boolean) }
}

export const verwijderLid = async (teamId, lidId, door) => {
  const id = controleerId(teamId)
  const team = await weigerAlsGearchiveerd(id)
  const { lid, eigenaren } = await vindLid(id, String(lidId))
  if (lid.rol === 'eigenaar' && eigenaren.length <= 1) throw new InvoerFout('De laatste eigenaar kan niet worden verwijderd')
  await graph('DELETE', `/teams/${id}/members/${encodeURIComponent(lid.id)}`)
  const waarschuwingen = [
    lid.rol === 'eigenaar' ? await eigenaarEraf(id, { naam: lid.naam, email: lid.email, entraId: lid.userId?.toLowerCase() }) : undefined,
    await log({ teamId: id, teamNaam: team.displayName, actie: lid.rol === 'eigenaar' ? 'Eigenaar verwijderd' : lid.rol === 'gast' ? 'Gast verwijderd' : 'Lid verwijderd', details: `${lid.naam} (${lid.email})`, door }),
  ]
  return { waarschuwingen: waarschuwingen.filter(Boolean) }
}

/** De nieuwe naam ook in de aanvraag zetten, zodat Mijn teams en het bord hem tonen. Geeft een waarschuwing of undefined. */
const werkAanvraagNaamBij = async (teamId, naam) => {
  try {
    const { body: groep } = await graph('GET', `/groups/${teamId}?$select=description&$expand=extensions`)
    const aanvraagId = aanvraagIdVanGroep(groep)
    if (aanvraagId) await dataverse('PATCH', `zs_teamsaanvraags(${aanvraagId})`, { zs_naam: naam })
    return undefined
  } catch (e) {
    return `Naam van het team is gewijzigd, maar niet in de aanvraag: ${e.message}`
  }
}

// ── Naam en privacy ───────────────────────────────────────────────────────

export const wijzigTeam = async (teamId, { naam, privacy }, door) => {
  const id = controleerId(teamId)
  const team = await weigerAlsGearchiveerd(id)
  const wijziging = {}
  const regels = []
  if (naam !== undefined) {
    const n = String(naam).replace(/\s+/g, ' ').trim()
    if (!n) throw new InvoerFout('Naam mag niet leeg zijn')
    if (n.length > 256) throw new InvoerFout('Naam mag maximaal 256 tekens zijn')
    if (n !== team.displayName) {
      wijziging.displayName = n
      regels.push({ actie: 'Naam gewijzigd', details: `"${team.displayName}" → "${n}"` })
    }
  }
  if (privacy !== undefined) {
    if (!PRIVACY[privacy]) throw new InvoerFout('Privacy moet prive of openbaar zijn')
    const { body } = await graph('GET', `/teams/${id}?$select=visibility`)
    if (privacyUitGraph(body?.visibility) !== privacy) {
      wijziging.visibility = PRIVACY[privacy]
      regels.push({ actie: 'Privacy gewijzigd', details: privacy === 'openbaar' ? 'Privé → Openbaar' : 'Openbaar → Privé' })
    }
  }
  if (!Object.keys(wijziging).length) return { waarschuwingen: [] }
  await graph('PATCH', `/teams/${id}`, wijziging)
  leegLijstCache()
  const waarschuwingen = []
  if (wijziging.displayName) waarschuwingen.push(await werkAanvraagNaamBij(id, wijziging.displayName))
  for (const r of regels) waarschuwingen.push(await log({ teamId: id, teamNaam: wijziging.displayName ?? team.displayName, ...r, door }))
  return { waarschuwingen: waarschuwingen.filter(Boolean) }
}

// ── Kanalen ───────────────────────────────────────────────────────────────

export const maakKanaal = async (teamId, { naam, omschrijving, prive }, door) => {
  const id = controleerId(teamId)
  const team = await weigerAlsGearchiveerd(id)
  const n = kanaalNaam(naam)
  if (!n) throw new InvoerFout('Geef een geldige kanaalnaam')
  if ((await haalKanalen(id)).some((k) => k.naam.toLowerCase() === n.toLowerCase())) throw new InvoerFout(`Er is al een kanaal "${n}"`)
  const body = { displayName: n, membershipType: prive ? 'private' : 'standard', ...(omschrijving ? { description: String(omschrijving).slice(0, 1024) } : {}) }
  if (prive) {
    // Een privékanaal heeft bij aanmaken met applicatierechten een eigenaar nodig; we nemen de teameigenaren.
    const eigenaren = (await haalLeden(id)).filter((l) => l.rol === 'eigenaar' && l.userId)
    if (!eigenaren.length) throw new InvoerFout('Het team heeft geen eigenaar; voeg eerst een eigenaar toe')
    body.members = eigenaren.slice(0, 20).map((e) => eigenaarLid(e.userId))
  }
  const res = await graph('POST', `/teams/${id}/channels`, body)
  const w = await log({ teamId: id, teamNaam: team.displayName, actie: 'Kanaal toegevoegd', details: `${n}${prive ? ' (privé)' : ''}`, door })
  return { id: res.body?.id, naam: n, waarschuwingen: w ? [w] : [] }
}

export const verwijderKanaal = async (teamId, kanaalId, door) => {
  const id = controleerId(teamId)
  const team = await weigerAlsGearchiveerd(id)
  const kanaal = (await haalKanalen(id)).find((k) => k.id === kanaalId)
  if (!kanaal) throw new InvoerFout('Kanaal niet gevonden')
  if (kanaal.algemeen) throw new InvoerFout('Het kanaal Algemeen kan niet worden verwijderd')
  await graph('DELETE', `/teams/${id}/channels/${encodeURIComponent(kanaal.id)}`)
  const w = await log({ teamId: id, teamNaam: team.displayName, actie: 'Kanaal verwijderd', details: kanaal.naam, door })
  return { waarschuwingen: w ? [w] : [] }
}

// ── SharePoint-siteadres ──────────────────────────────────────────────────
// Graph kan het adres van een site niet wijzigen. Het SharePoint-beheercentrum gebruikt daarvoor de
// (niet-gedocumenteerde) REST-API SiteRenameJobs op de admin-site; dezelfde aanroep als Rename-PnPTenantSite.
// Vereist het SharePoint-applicatierecht Sites.FullControl.All voor de managed identity.

const SITE_API_VERSIE = '1.4.7'

/** Maakt van een teamnaam een geldig laatste deel van een site-adres, bijv. "PRJ - EPD migratie" → "PRJ-EPD-migratie". */
export const siteNaam = (tekst) =>
  String(tekst ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 100)

const adminHost = (siteUrl) => {
  const host = new URL(siteUrl).host
  if (!/^[a-z0-9-]+\.sharepoint\.(com|us|de|cn)$/i.test(host)) throw new Error(`Onverwacht SharePoint-adres: ${host}`)
  const [tenant, ...rest] = host.split('.')
  return `${tenant}-admin.${rest.join('.')}`
}

const sharepoint = async (methode, url, body) => {
  const host = new URL(url).host
  const token = await deps.haalToken(`https://${host}/.default`)
  const res = await deps.fetch(url, {
    method: methode,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json;odata=nometadata',
      ...(body ? { 'Content-Type': 'application/json;odata=nometadata' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const tekst = await res.text()
  let json
  try {
    json = tekst ? JSON.parse(tekst) : undefined
  } catch {
    json = undefined
  }
  if (!res.ok) {
    const melding = json?.['odata.error']?.message?.value ?? json?.error?.message ?? json?.error_description ?? tekst
    throw new Error(`SharePoint ${methode} ${new URL(url).pathname} gaf ${res.status}: ${String(melding).slice(0, 400)}`)
  }
  return json
}

/** Is er al een site op dit adres? */
const siteBestaat = async (siteUrl) => {
  const u = new URL(siteUrl)
  const res = await graph('GET', `/sites/${u.host}:${u.pathname}?$select=id`, undefined, { toegestaan: [404] })
  return res.status !== 404
}

const doelUrl = (huidig, nieuweNaam) => {
  const u = new URL(huidig)
  const pad = u.pathname.split('/').filter(Boolean)
  if (pad.length < 2 || !['sites', 'teams'].includes(pad[0].toLowerCase())) throw new Error(`Onverwacht siteadres: ${huidig}`)
  return `${u.origin}/${pad[0]}/${nieuweNaam}`
}

/**
 * Controleert (en start, tenzij alleenControleren) het wijzigen van het siteadres.
 * @returns {Promise<{ huidig: string, nieuw: string, vrij: boolean, gestart?: boolean, taak?: object, waarschuwingen?: string[] }>}
 */
export const wijzigSiteAdres = async (teamId, { nieuweNaam, alleenControleren }, door) => {
  const id = controleerId(teamId)
  const team = await weigerAlsGearchiveerd(id)
  const naam = siteNaam(nieuweNaam)
  if (!naam || naam !== String(nieuweNaam ?? '')) throw new InvoerFout('Gebruik alleen letters, cijfers, - en _ (geen spaties)')
  const huidig = await haalSiteUrl(id)
  if (!huidig) throw new InvoerFout('De SharePoint-site van dit team is nu niet te lezen. Is het adres net gewijzigd, probeer het dan later opnieuw.')
  const nieuw = doelUrl(huidig, naam)
  if (nieuw.toLowerCase() === huidig.toLowerCase()) throw new InvoerFout('Dit is al het huidige adres')
  const vrij = !(await siteBestaat(nieuw))
  if (alleenControleren || !vrij) return { huidig, nieuw, vrij }

  const taak = await sharepoint('POST', `https://${adminHost(huidig)}/_api/SiteRenameJobs?api-version=${SITE_API_VERSIE}`, {
    SourceSiteUrl: huidig,
    TargetSiteUrl: nieuw,
    TargetSiteTitle: null,
    Option: 0,
    Reserve: '',
    OperationId: '00000000-0000-0000-0000-000000000000',
  })
  const w = await log({ teamId: id, teamNaam: team.displayName, actie: 'Siteadres wijzigen gestart', details: `${huidig} → ${nieuw}`, door })
  return { huidig, nieuw, vrij, gestart: true, taak: taakStatus(taak), waarschuwingen: w ? [w] : [] }
}

const taakStatus = (t) =>
  t && {
    status: t.JobState ?? t.State ?? 'Onbekend',
    fout: t.ErrorDescription || undefined,
    van: t.SourceSiteUrl,
    naar: t.TargetSiteUrl,
  }

/** Laatste hernoemtaak voor de site met dit (oude) adres. */
export const statusSiteAdres = async (teamId, bronUrl) => {
  controleerId(teamId)
  const u = new URL(String(bronUrl ?? ''))
  if (!/\.sharepoint\./i.test(u.host)) throw new InvoerFout('Ongeldig siteadres')
  const bron = `${u.origin}${u.pathname.replace(/\/$/, '')}`
  const body = await sharepoint(
    'GET',
    `https://${adminHost(bron)}/_api/SiteRenameJobs/GetJobsBySiteUrl(url='${encodeURIComponent(bron.replace(/'/g, "''"))}')?api-version=${SITE_API_VERSIE}`,
  )
  const taken = body?.value ?? []
  return { taak: taakStatus(taken[taken.length - 1]) }
}
