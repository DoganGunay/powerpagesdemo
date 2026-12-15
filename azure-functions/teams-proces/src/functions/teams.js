// Achtergrondproces voor Teams-aanvragen (Dataverse-tabel zs_teamsaanvraag).
//
//   POST /api/teams-aanmaken   status Goedgekeurd: team aanmaken met de informatiebeheerders als eigenaar,
//                              plus de gevraagde kanalen. Daarna zet de Logic App de status op Aangemaakt.
//   POST /api/teams-vrijgeven  status Vrijgeven: de eigenaren uit de aanvraag toevoegen aan het team
//                              en aan alle privékanalen. Daarna zet de Logic App de status op Vrijgegeven.
//
// De Logic App stuurt de Dataverse-rij als body. De Function antwoordt meteen met 202 en een
// Location-header (Durable Functions). De HTTP-actie in de Logic App volgt die Location automatisch
// (asynchroon patroon) en krijgt 200 zodra het klaar is, met in `output`:
//   { gelukt, teamId, teamUrl, waarschuwingen[], fout?, samenvatting }
//
// Beveiliging: functiesleutel (authLevel 'function'). Naar Graph gaat de Function met haar managed
// identity en applicatierechten (zie README).
import { app } from '@azure/functions'
import * as df from 'durable-functions'
import { leesAanvraag, InvoerFout, STATUS_GOEDGEKEURD, STATUS_VRIJGEVEN } from '../lib/aanvraag.js'
import { maakAanmaakOrchestratie, maakVrijgeefOrchestratie, ACTIVITEITEN } from '../lib/orchestratie.js'
import * as stappen from '../lib/stappen.js'

// Tijdelijke fouten (429, 5xx, vertraging in replicatie na het aanmaken) opvangen:
// 5 pogingen, beginnend na 15 s en steeds twee keer zo lang wachten (max. 2 min).
const retry = new df.RetryOptions(15_000, 5)
retry.backoffCoefficient = 2
retry.maxRetryIntervalInMilliseconds = 120_000

for (const [naam, activiteit] of Object.entries(ACTIVITEITEN)) {
  df.app.activity(activiteit, { handler: (invoer) => stappen[naam](invoer) })
}

const LOPEND = new Set(['Pending', 'Running', 'ContinuedAsNew'])

const proces = ({ naam, orchestrator, maakOrchestratie, opties }) => {
  df.app.orchestration(orchestrator, maakOrchestratie(retry))

  app.http(naam, {
    methods: ['POST'],
    route: naam,
    authLevel: 'function',
    extraInputs: [df.input.durableClient()],
    handler: async (request, context) => {
      let aanvraag
      try {
        aanvraag = leesAanvraag(await request.json(), opties)
      } catch (e) {
        if (e instanceof InvoerFout || e instanceof SyntaxError) return { status: 400, jsonBody: { error: e.message } }
        throw e
      }

      const client = df.getClient(context)
      // Eén orchestratie per aanvraag en stap. Loopt die al, of is hij gelukt, dan geven we die terug
      // in plaats van opnieuw te beginnen. Na een mislukking start een nieuwe poging.
      const instanceId = `${naam}-${aanvraag.aanvraagId}`
      const bestaand = await client.getStatus(instanceId).catch(() => undefined) // 404 = bestaat nog niet
      const alGedaan =
        bestaand && (LOPEND.has(bestaand.runtimeStatus) || (bestaand.runtimeStatus === 'Completed' && bestaand.output?.gelukt))
      if (alGedaan) {
        context.log(`${aanvraag.kenmerk}: bestaande ${naam} (${bestaand.runtimeStatus})`)
      } else {
        await client.startNew(orchestrator, { instanceId, input: aanvraag })
        context.log(`${aanvraag.kenmerk}: ${naam} gestart (${instanceId})`)
      }
      return client.createCheckStatusResponse(request, instanceId)
    },
  })
}

proces({
  naam: 'teams-aanmaken',
  orchestrator: 'teamsAanmakenOrchestrator',
  maakOrchestratie: maakAanmaakOrchestratie,
  opties: { status: STATUS_GOEDGEKEURD },
})

proces({
  naam: 'teams-vrijgeven',
  orchestrator: 'teamsVrijgevenOrchestrator',
  maakOrchestratie: maakVrijgeefOrchestratie,
  opties: { status: STATUS_VRIJGEVEN, teamVerplicht: true },
})
