// Achtergrondproces voor Teams-aanvragen (Dataverse-tabel zs_teamsaanvraag).
//
//   POST /api/teams-aanmaken   status Goedgekeurd: team aanmaken met de informatiebeheerders als eigenaar,
//                              plus de gevraagde kanalen. Daarna zet de Logic App de status op Aangemaakt.
//   POST /api/teams-vrijgeven  status Vrijgeven: de eigenaren uit de aanvraag toevoegen aan het team
//                              en aan alle privékanalen, en ze vastleggen in zs_teameigenaar (Mijn teams).
//                              Daarna zet de Logic App de status op Vrijgegeven.
//   POST /api/teams-archiveren status Archiveren: het team archiveren en Bewaren tot bepalen uit de gekozen
//                              informatiecategorieën. Daarna zet de Logic App Gearchiveerd en zs_bewarentot.
//   POST /api/teams-verwijderen status Verwijderen: de Microsoft 365-groep van het team verwijderen, alleen als
//                              de eigenaar daarom vroeg en het bevestigde. Daarna zet de Logic App Verwijderd.
//   timer teameigenaren-bijwerken (elke 5 minuten): legt voor alle bestaande teams de eigenaren vast in
//                              zs_teameigenaar en koppelt ze aan hun contactpersoon zodra die bestaat.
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
import {
  leesAanvraag,
  InvoerFout,
  STATUS_GOEDGEKEURD,
  STATUS_VRIJGEVEN,
  STATUS_ARCHIVEREN,
  STATUS_VERWIJDEREN,
  STATUSSEN_MET_EIGENAREN,
  teamEigenaren,
} from '../lib/aanvraag.js'
import {
  maakAanmaakOrchestratie,
  maakVrijgeefOrchestratie,
  maakArchiveerOrchestratie,
  maakVerwijderOrchestratie,
  ACTIVITEITEN,
} from '../lib/orchestratie.js'
import * as stappen from '../lib/stappen.js'
import { haalAanvragenMetStatus, registreerEigenaren, instellingen } from '../lib/dataverse.js'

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

proces({
  naam: 'teams-archiveren',
  orchestrator: 'teamsArchiverenOrchestrator',
  maakOrchestratie: maakArchiveerOrchestratie,
  opties: { status: STATUS_ARCHIVEREN, teamVerplicht: true, eigenarenVerplicht: false, afsluitwijze: 'archiveren' },
})

proces({
  naam: 'teams-verwijderen',
  orchestrator: 'teamsVerwijderenOrchestrator',
  maakOrchestratie: maakVerwijderOrchestratie,
  opties: { status: STATUS_VERWIJDEREN, teamVerplicht: true, eigenarenVerplicht: false, afsluitwijze: 'verwijderen' },
})

// Vangnet voor Mijn teams: een eigenaar die zich na het vrijgeven voor het eerst aanmeldt, krijgt pas dan een
// contactpersoon. Deze timer koppelt hem alsnog, en vult ook teams aan die vóór deze functie zijn vrijgegeven.
app.timer('teameigenaren-bijwerken', {
  schedule: '0 */5 * * * *',
  handler: async (_timer, context) => {
    if (!instellingen().url) return
    const aanvragen = await haalAanvragenMetStatus(STATUSSEN_MET_EIGENAREN)
    for (const rij of aanvragen) {
      try {
        const t = await registreerEigenaren(rij, teamEigenaren)
        if (t.aangemaakt || t.gekoppeld) context.log(`${rij.zs_nummer}: ${t.aangemaakt} eigenaren vastgelegd, ${t.gekoppeld} gekoppeld`)
      } catch (e) {
        context.warn(`${rij.zs_nummer}: eigenaren bijwerken mislukt: ${e.message}`)
      }
    }
  },
})
