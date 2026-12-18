// Teambeheer voor informatiebeheerders (scherm Teambeheer in het portaal).
//
//   GET    /api/beheer/teams                          alle teams (?vernieuw=1 slaat de cache over)
//   GET    /api/beheer/teams/{id}                     details: leden, kanalen, siteadres, aanvraag
//   PATCH  /api/beheer/teams/{id}                     { naam?, privacy?: 'prive'|'openbaar' }
//   POST   /api/beheer/teams/{id}/leden               { entraId, naam, email, rol: 'eigenaar'|'lid' }
//   PATCH  /api/beheer/teams/{id}/leden/{lidId}       { rol }
//   DELETE /api/beheer/teams/{id}/leden/{lidId}
//   POST   /api/beheer/teams/{id}/kanalen             { naam, omschrijving?, prive? }
//   DELETE /api/beheer/teams/{id}/kanalen/{kanaalId}
//   POST   /api/beheer/teams/{id}/siteadres           { nieuweNaam, alleenControleren? }
//   GET    /api/beheer/teams/{id}/siteadres?bron=<oud adres>   status van de hernoemtaak
//   GET    /api/beheer/teams/{id}/logboek
//
// Beveiliging: geen functiesleutel (die zou in de browser staan), maar een Entra ID-toegangstoken (MSAL) plus een
// controle op lidmaatschap van de Entra-groep Informatiebeheerders (zie lib/entratoken.js). CORS staat op de Function App
// alleen open voor het adres van de site.
import { app } from '@azure/functions'
import { controleerInformatiebeheerder, GeenToegang } from '../lib/entratoken.js'
import { InvoerFout } from '../lib/aanvraag.js'
import { GraphFout } from '../lib/graph.js'
import * as beheer from '../lib/teambeheer.js'

const leesBody = async (request) => {
  try {
    const b = await request.json()
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new InvoerFout('Verwacht een JSON-object')
    return b
  } catch (e) {
    if (e instanceof InvoerFout) throw e
    throw new InvoerFout('Ongeldige JSON')
  }
}

const route = (naam, { methods, route: pad, handler }) =>
  app.http(naam, {
    methods,
    route: pad,
    authLevel: 'anonymous',
    handler: async (request, context) => {
      try {
        const door = await controleerInformatiebeheerder(request.headers.get('authorization'))
        const jsonBody = await handler({ request, params: request.params, door })
        return { status: 200, jsonBody: jsonBody ?? {}, headers: { 'Cache-Control': 'no-store' } }
      } catch (e) {
        if (e instanceof GeenToegang) return { status: e.status, jsonBody: { error: e.message } }
        if (e instanceof InvoerFout) return { status: 400, jsonBody: { error: e.message } }
        if (e instanceof GraphFout && [400, 404, 409].includes(e.status)) return { status: e.status, jsonBody: { error: e.message } }
        context.error(`${naam}: ${e.stack ?? e.message}`)
        return { status: 502, jsonBody: { error: e.message } }
      }
    },
  })

route('beheer-teams', {
  methods: ['GET'],
  route: 'beheer/teams',
  handler: async ({ request }) => ({ teams: await beheer.lijstTeams({ vernieuw: request.query.get('vernieuw') === '1' }) }),
})

route('beheer-team', {
  methods: ['GET', 'PATCH'],
  route: 'beheer/teams/{id}',
  handler: async ({ request, params, door }) => {
    if (request.method === 'GET') return beheer.haalTeam(params.id)
    const b = await leesBody(request)
    return beheer.wijzigTeam(params.id, { naam: b.naam, privacy: b.privacy }, door)
  },
})

route('beheer-leden', {
  methods: ['POST'],
  route: 'beheer/teams/{id}/leden',
  handler: async ({ request, params, door }) => beheer.voegLidToe(params.id, await leesBody(request), door),
})

route('beheer-lid', {
  methods: ['PATCH', 'DELETE'],
  route: 'beheer/teams/{id}/leden/{lidId}',
  handler: async ({ request, params, door }) =>
    request.method === 'DELETE'
      ? beheer.verwijderLid(params.id, params.lidId, door)
      : beheer.wijzigRol(params.id, params.lidId, (await leesBody(request)).rol, door),
})

route('beheer-kanalen', {
  methods: ['POST'],
  route: 'beheer/teams/{id}/kanalen',
  handler: async ({ request, params, door }) => beheer.maakKanaal(params.id, await leesBody(request), door),
})

route('beheer-kanaal', {
  methods: ['DELETE'],
  route: 'beheer/teams/{id}/kanalen/{kanaalId}',
  handler: async ({ params, door }) => beheer.verwijderKanaal(params.id, params.kanaalId, door),
})

route('beheer-siteadres', {
  methods: ['GET', 'POST'],
  route: 'beheer/teams/{id}/siteadres',
  handler: async ({ request, params, door }) => {
    if (request.method === 'GET') return beheer.statusSiteAdres(params.id, request.query.get('bron'))
    const b = await leesBody(request)
    return beheer.wijzigSiteAdres(params.id, { nieuweNaam: b.nieuweNaam, alleenControleren: Boolean(b.alleenControleren) }, door)
  },
})

route('beheer-logboek', {
  methods: ['GET'],
  route: 'beheer/teams/{id}/logboek',
  handler: async ({ params }) => ({ regels: await beheer.haalLogboek(params.id) }),
})
