// Het verloop van aanmaken en vrijgeven van een team. Draait als Durable Functions-orchestrator:
// deterministisch, dus geen netwerk, geen Date.now() en geen random hier; alles via activities.
//
// Aanmaken (status Goedgekeurd): het team krijgt alleen de informatiebeheerders als eigenaar, zodat
//   zij het kunnen controleren voordat de aanvragers erbij kunnen.
// Vrijgeven (status Vrijgeven, daarna zet de Logic App Vrijgegeven): de eigenaren uit de aanvraag worden eigenaar van het team en van
//   alle privékanalen.
// Archiveren en verwijderen: zie onderaan.
import { bewarenTot, langsteTermijn } from './aanvraag.js'

export const ACTIVITEITEN = {
  bepaalInformatiebeheerders: 'teams-bepaalInformatiebeheerders',
  bepaalEigenaren: 'teams-bepaalEigenaren',
  startTeam: 'teams-startTeam',
  controleerOperatie: 'teams-controleerOperatie',
  voegEigenaarToe: 'teams-voegEigenaarToe',
  haalKanalenOp: 'teams-haalKanalenOp',
  maakKanaal: 'teams-maakKanaal',
  voegKanaalEigenaarToe: 'teams-voegKanaalEigenaarToe',
  teamGegevens: 'teams-teamGegevens',
  legAanvraagVast: 'teams-legAanvraagVast',
  archiveerTeam: 'teams-archiveerTeam',
  registreerTeamEigenaren: 'teams-registreerTeamEigenaren',
  bepaalBewaartermijn: 'teams-bepaalBewaartermijn',
  verwijderTeam: 'teams-verwijderTeam',
}

/** Graph vraagt om minstens 30 seconden tussen controles van een teamsAsyncOperation. */
export const WACHTTIJD_MS = 30_000
export const MAX_CONTROLES = 30 // ± 15 minuten

const foutTekst = (e) => String(e?.message ?? e).replace(/^Activity function '[^']+' failed:\s*/i, '')

const samenvatting = (kop, waarschuwingen) =>
  waarschuwingen.length ? `${kop} Aandachtspunten:\n- ${waarschuwingen.join('\n- ')}` : kop

const hulp = (context, retry) => ({
  doe: (naam, invoer) => context.df.callActivityWithRetry(ACTIVITEITEN[naam], retry, invoer),
  zet: (stap) => context.df.setCustomStatus?.({ stap }),
})

/** Voegt eigenaren toe aan een privékanaal; mislukkingen worden waarschuwingen. */
function* kanaalEigenaren(doe, teamId, kanaal, eigenaren, waarschuwingen) {
  for (const eigenaar of eigenaren) {
    try {
      yield doe('voegKanaalEigenaarToe', { teamId, kanaalId: kanaal.id, eigenaar })
    } catch (e) {
      waarschuwingen.push(`${eigenaar.naam} niet toegevoegd aan privékanaal "${kanaal.naam}": ${foutTekst(e)}`)
    }
  }
}

/**
 * @param {object} retry df.RetryOptions voor de activities
 * Uitvoer: { gelukt, teamId?, teamUrl?, waarschuwingen: string[], fout?, samenvatting }
 */
export const maakAanmaakOrchestratie = (retry) =>
  function* teamsAanmaken(context) {
    const aanvraag = context.df.getInput()
    const { doe, zet } = hulp(context, retry)
    const waarschuwingen = []
    let teamId

    try {
      zet('Informatiebeheerders opzoeken')
      // Oudere versies gaven een lijst terug; bij replay van een lopende orchestratie kan die nog voorkomen.
      const resultaat = yield doe('bepaalInformatiebeheerders')
      const kandidaten = Array.isArray(resultaat) ? resultaat : (resultaat?.personen ?? [])
      const zonderEmail = Array.isArray(resultaat) ? [] : (resultaat?.zonderEmail ?? [])
      for (const n of zonderEmail) waarschuwingen.push(`Informatiebeheerder overgeslagen: ${n} (contactpersoon zonder e-mailadres)`)
      if (!kandidaten.length)
        throw new Error('Geen informatiebeheerders gevonden: wijs in Power Pages de webrol Informatiebeheerder toe')
      const { eigenaren, nietGevonden } = yield doe('bepaalEigenaren', kandidaten)
      for (const n of nietGevonden) waarschuwingen.push(`Informatiebeheerder overgeslagen: ${n}`)
      if (!eigenaren.length) throw new Error('Geen van de informatiebeheerders is gevonden in Entra ID')
      const [eerste, ...anderen] = eigenaren

      zet('Team aanmaken')
      const start = yield doe('startTeam', { aanvraag, eigenaar: eerste })
      teamId = start.teamId
      for (let poging = 1; !teamId; poging++) {
        if (poging > MAX_CONTROLES) throw new Error('Het aanmaken van het team duurt te lang (meer dan 15 minuten)')
        yield context.df.createTimer(new Date(context.df.currentUtcDateTime.getTime() + WACHTTIJD_MS))
        const stand = yield doe('controleerOperatie', start.operatie)
        if (stand.status === 'succeeded') {
          teamId = stand.teamId
          if (!teamId) throw new Error('Teams gaf geen team-id terug')
        } else if (stand.status === 'failed') {
          throw new Error(`Teams meldt dat het aanmaken is mislukt: ${stand.fout ?? 'onbekende fout'}`)
        }
      }

      zet('Informatiebeheerders toevoegen')
      for (const eigenaar of anderen) {
        try {
          yield doe('voegEigenaarToe', { teamId, eigenaar })
        } catch (e) {
          waarschuwingen.push(`Informatiebeheerder ${eigenaar.naam} niet toegevoegd: ${foutTekst(e)}`)
        }
      }

      if (aanvraag.kanalen.length) {
        zet('Kanalen aanmaken')
        const bestaande = yield doe('haalKanalenOp', teamId)
        for (const kanaal of aanvraag.kanalen) {
          const bestaand = bestaande.find((c) => c.naam.toLowerCase() === kanaal.naam.toLowerCase())
          try {
            const { id } = bestaand ?? (yield doe('maakKanaal', { teamId, kanaal, eigenaar: eerste }))
            if (kanaal.prive) yield* kanaalEigenaren(doe, teamId, { id, naam: kanaal.naam }, anderen, waarschuwingen)
          } catch (e) {
            waarschuwingen.push(`Kanaal "${kanaal.naam}" niet aangemaakt: ${foutTekst(e)}`)
          }
        }
      }

      zet('Teamlink ophalen')
      const { teamUrl } = yield doe('teamGegevens', teamId)

      // Als laatste stap, zodat een herhaalde poging het team tot hier aan de markering in de beschrijving herkent.
      zet('Beschrijving opschonen')
      try {
        yield doe('legAanvraagVast', { teamId, aanvraagId: aanvraag.aanvraagId })
      } catch (e) {
        waarschuwingen.push(`Technische markering staat nog in de teambeschrijving: ${foutTekst(e)}`)
      }
      zet('Klaar')
      return {
        gelukt: true,
        teamId,
        teamUrl,
        waarschuwingen,
        samenvatting: samenvatting(
          'Team aangemaakt met de informatiebeheerders als eigenaar. De eigenaren uit de aanvraag worden toegevoegd zodra de status op Vrijgeven staat.',
          waarschuwingen,
        ),
      }
    } catch (e) {
      const fout = foutTekst(e)
      zet('Mislukt')
      return { gelukt: false, teamId, waarschuwingen, fout, samenvatting: samenvatting(`Aanmaken van het team is mislukt: ${fout}`, waarschuwingen) }
    }
  }

/**
 * Vrijgeven: de eigenaren uit de aanvraag krijgen toegang tot het team en tot alle privékanalen.
 * Uitvoer: { gelukt, teamId, teamUrl?, toegevoegd: string[], waarschuwingen: string[], fout?, samenvatting }
 */
export const maakVrijgeefOrchestratie = (retry) =>
  function* teamsVrijgeven(context) {
    const aanvraag = context.df.getInput()
    const { doe, zet } = hulp(context, retry)
    const { teamId } = aanvraag
    const waarschuwingen = []

    try {
      zet('Eigenaren opzoeken')
      const { eigenaren, nietGevonden } = yield doe('bepaalEigenaren', aanvraag.eigenaren)
      for (const n of nietGevonden) waarschuwingen.push(`Eigenaar overgeslagen: ${n}`)

      zet('Eigenaren toevoegen')
      const toegevoegd = []
      for (const eigenaar of eigenaren) {
        try {
          yield doe('voegEigenaarToe', { teamId, eigenaar })
          toegevoegd.push(eigenaar)
        } catch (e) {
          waarschuwingen.push(`Eigenaar ${eigenaar.naam} niet toegevoegd: ${foutTekst(e)}`)
        }
      }
      if (!toegevoegd.length) throw new Error('Geen enkele eigenaar kon aan het team worden toegevoegd')

      zet('Privékanalen bijwerken')
      const kanalen = yield doe('haalKanalenOp', teamId)
      for (const kanaal of kanalen.filter((c) => c.prive)) {
        yield* kanaalEigenaren(doe, teamId, kanaal, toegevoegd, waarschuwingen)
      }

      zet('Teamlink ophalen')
      const { teamUrl } = yield doe('teamGegevens', teamId)

      // Na teamGegevens, zodat een lopende orchestratie van een eerdere versie bij replay dezelfde volgorde houdt.
      zet('Eigenaren vastleggen voor het portaal')
      try {
        yield doe('registreerTeamEigenaren', aanvraag.aanvraagId)
      } catch (e) {
        // Niet fataal: de timer 'teameigenaren-bijwerken' probeert het elke 5 minuten opnieuw.
        waarschuwingen.push(`Eigenaren nog niet vastgelegd voor Mijn teams (volgt automatisch): ${foutTekst(e)}`)
      }
      zet('Klaar')
      return {
        gelukt: true,
        teamId,
        teamUrl,
        toegevoegd: toegevoegd.map((e) => e.naam),
        waarschuwingen,
        samenvatting: samenvatting(`Vrijgegeven aan ${toegevoegd.map((e) => e.naam).join(', ')}.`, waarschuwingen),
      }
    } catch (e) {
      const fout = foutTekst(e)
      zet('Mislukt')
      return { gelukt: false, teamId, toegevoegd: [], waarschuwingen, fout, samenvatting: samenvatting(`Vrijgeven is mislukt: ${fout}`, waarschuwingen) }
    }
  }

/**
 * Archiveren (status Archiveren, daarna zet de Logic App Gearchiveerd): het team wordt in Teams gearchiveerd.
 * Daarna bepalen we de bewaartermijn: de langste termijn van de informatiecategorieën die de eigenaar koos.
 * Bewaren tot = het moment van archiveren plus die termijn (context.df.currentUtcDateTime: deterministisch).
 * Uitvoer: { gelukt, teamId, bewarenTot?, bewaartermijnJaren?, waarschuwingen: string[], fout?, samenvatting }
 */
export const maakArchiveerOrchestratie = (retry) =>
  function* teamsArchiveren(context) {
    const aanvraag = context.df.getInput()
    const { doe, zet } = hulp(context, retry)
    const { teamId } = aanvraag
    const waarschuwingen = []

    try {
      zet('Team archiveren')
      const start = yield doe('archiveerTeam', teamId)
      for (let poging = 1; !start.gearchiveerd; poging++) {
        if (poging > MAX_CONTROLES) throw new Error('Het archiveren van het team duurt te lang (meer dan 15 minuten)')
        yield context.df.createTimer(new Date(context.df.currentUtcDateTime.getTime() + WACHTTIJD_MS))
        const stand = yield doe('controleerOperatie', start.operatie)
        if (stand.status === 'succeeded') break
        if (stand.status === 'failed') throw new Error(`Teams meldt dat het archiveren is mislukt: ${stand.fout ?? 'onbekende fout'}`)
      }

      // Na het archiveren (nieuwe activity achteraan, zodat lopende orchestraties gewoon kunnen hervatten).
      const gekozen = aanvraag.afsluiting?.categorieen ?? []
      let termijn
      if (gekozen.length) {
        zet('Bewaartermijn bepalen')
        let categorieen = gekozen
        try {
          const t = yield doe('bepaalBewaartermijn', gekozen)
          categorieen = t.categorieen
          if (t.nietGevonden.length) waarschuwingen.push(`Categorie niet meer gevonden, termijn van de aanvraag gebruikt: ${t.nietGevonden.join(', ')}`)
        } catch (e) {
          waarschuwingen.push(`Actuele bewaartermijnen niet opgehaald, termijnen uit de aanvraag gebruikt: ${foutTekst(e)}`)
        }
        const jaren = langsteTermijn(categorieen)
        termijn = { bewaartermijnJaren: jaren, bewarenTot: bewarenTot(context.df.currentUtcDateTime, jaren) }
      } else {
        waarschuwingen.push('Geen informatiecategorieën opgegeven; Bewaren tot is niet bepaald.')
      }

      zet('Klaar')
      return {
        gelukt: true,
        teamId,
        ...termijn,
        waarschuwingen,
        samenvatting: samenvatting(
          `Team gearchiveerd. Leden kunnen het nog lezen, maar er niets meer in plaatsen of wijzigen.${termijn ? ` Bewaren tot ${termijn.bewarenTot} (${termijn.bewaartermijnJaren} jaar).` : ''}`,
          waarschuwingen,
        ),
      }
    } catch (e) {
      const fout = foutTekst(e)
      zet('Mislukt')
      return { gelukt: false, teamId, waarschuwingen, fout, samenvatting: samenvatting(`Archiveren is mislukt: ${fout}`, waarschuwingen) }
    }
  }

/**
 * Verwijderen (status Verwijderen, daarna zet de Logic App Verwijderd): de Microsoft 365-groep van het team wordt
 * verwijderd, met alle inhoud. leesAanvraag heeft al gecontroleerd dat de eigenaar dit vroeg en bevestigde.
 * Uitvoer: { gelukt, teamId, waarschuwingen: string[], fout?, samenvatting }
 */
export const maakVerwijderOrchestratie = (retry) =>
  function* teamsVerwijderen(context) {
    const aanvraag = context.df.getInput()
    const { doe, zet } = hulp(context, retry)
    const { teamId, aanvraagId } = aanvraag
    const waarschuwingen = []
    try {
      zet('Team verwijderen')
      const r = yield doe('verwijderTeam', { teamId, aanvraagId })
      if (r.alWeg) waarschuwingen.push('Het team bestond al niet meer.')
      zet('Klaar')
      return {
        gelukt: true,
        teamId,
        waarschuwingen,
        samenvatting: samenvatting('Team verwijderd. Een beheerder kan de groep tot 30 dagen na nu herstellen in het Entra-beheercentrum.', waarschuwingen),
      }
    } catch (e) {
      const fout = foutTekst(e)
      zet('Mislukt')
      return { gelukt: false, teamId, waarschuwingen, fout, samenvatting: samenvatting(`Verwijderen is mislukt: ${fout}`, waarschuwingen) }
    }
  }
