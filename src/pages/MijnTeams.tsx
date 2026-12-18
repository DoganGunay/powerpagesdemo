import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon, TYPE_ICON } from '../components/Icon'
import { StatusBadge } from '../components/StatusBadge'
import { AFDELINGEN, TYPE_TEAM, label } from '../data/options'
import { teamService } from '../services/aanvraagService'
import { useVerversTijdensAanmaken } from '../hooks'
import type { MijnTeam } from '../types'

/**
 * Teams waarvan de gebruiker eigenaar of verantwoordelijke is. Hier vraagt een eigenaar archivering aan;
 * een informatiebeheerder keurt dat daarna goed of af.
 */
export default function MijnTeams() {
  const [teams, setTeams] = useState<MijnTeam[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [melding, setMelding] = useState<string | null>(null)
  const [dialoog, setDialoog] = useState<{ team: MijnTeam; reden: string } | null>(null)
  const [bezig, setBezig] = useState(false)
  /** Verzoeken die zijn verstuurd maar nog niet door het achtergrondproces zijn verwerkt. */
  const [verstuurd, setVerstuurd] = useState<Set<string>>(new Set())

  const laad = useCallback(async () => {
    try {
      const lijst = await teamService.mijnTeams()
      setTeams(lijst)
      setVerstuurd((v) => new Set([...v].filter((id) => lijst.find((t) => t.aanvraag.id === id)?.aanvraag.status === 'vrijgegeven')))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    laad()
    window.addEventListener('aanvragen-gewijzigd', laad)
    return () => window.removeEventListener('aanvragen-gewijzigd', laad)
  }, [laad])

  // Na een verzoek, of terwijl het team wordt gearchiveerd, regelmatig verversen.
  useVerversTijdensAanmaken(verstuurd.size > 0 || teams.some((t) => t.aanvraag.status === 'archiveren'), laad)

  const verstuur = async () => {
    if (!dialoog) return
    setBezig(true)
    try {
      await teamService.archiveringAanvragen(dialoog.team, dialoog.reden.trim())
      setVerstuurd((v) => new Set(v).add(dialoog.team.aanvraag.id))
      setMelding(`Je verzoek om ${dialoog.team.aanvraag.naam} te archiveren is verstuurd. Informatiebeheer beoordeelt het.`)
      setDialoog(null)
      laad()
    } catch (e) {
      setMelding(`Versturen mislukt: ${(e as Error).message}`)
    } finally {
      setBezig(false)
    }
  }

  return (
    <div className="container">
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <h1 style={{ margin: 0 }}>Mijn teams</h1>
          <p className="muted" style={{ margin: 0 }}>
            Teams waarvan je eigenaar of verantwoordelijke bent. Is een team niet meer nodig, vraag dan archivering aan.
          </p>
        </div>
        <button type="button" className="btn" onClick={() => laad()}><Icon name="refresh" /> Vernieuwen</button>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}
      {melding && <div className="alert alert-info" role="status" style={{ marginBottom: 16 }}><Icon name="info" /><div>{melding}</div></div>}

      <div className="card req-list">
        {loading && <div className="empty">Laden…</div>}
        {!loading && !teams.length && (
          <div className="empty">
            Je bent nog geen eigenaar van een team uit dit portaal. Net vrijgegeven teams verschijnen hier binnen enkele minuten.
          </div>
        )}
        {teams.map((t) => {
          const a = t.aanvraag
          const inBehandeling = verstuurd.has(a.id) && a.status === 'vrijgegeven'
          return (
            <div key={t.koppelingId} className="req-row">
              <div className="row" style={{ flexWrap: 'nowrap', gap: 14 }}>
                <span className="choice" style={{ padding: 0, border: 0, background: 'none' }}>
                  <span className="ico"><Icon name={TYPE_ICON[a.typeTeam]} /></span>
                </span>
                <div>
                  <Link className="title" to={`/aanvragen/${a.id}`}>{a.naam}</Link>
                  <div className="meta">
                    <span>{a.nummer}</span>
                    <span>{label(TYPE_TEAM, a.typeTeam)}</span>
                    <span>{label(AFDELINGEN, a.afdeling)}</span>
                    {a.status === 'archiveringAangevraagd' && a.archiveringAangevraagdDoor && <span>Aangevraagd door {a.archiveringAangevraagdDoor}</span>}
                  </div>
                </div>
              </div>
              <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                {inBehandeling
                  ? <span className="processing"><span className="spinner" /> Verzoek wordt verwerkt…</span>
                  : <StatusBadge status={a.status} />}
                {a.status === 'archiveren' && <span className="processing"><span className="spinner" /> Wordt gearchiveerd…</span>}
                {a.teamUrl && (
                  <a className="btn btn-sm" href={a.teamUrl} target="_blank" rel="noreferrer">Openen in Teams <Icon name="external" size={12} /></a>
                )}
                {a.status === 'vrijgegeven' && !inBehandeling && (
                  <button type="button" className="btn btn-sm" onClick={() => { setMelding(null); setDialoog({ team: t, reden: '' }) }}>
                    <Icon name="archive" size={14} /> Archiveren aanvragen
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {dialoog && (
        <div role="dialog" aria-modal="true" aria-labelledby="arch-titel"
          style={{ position: 'fixed', inset: 0, background: 'rgba(18,38,58,0.4)', display: 'grid', placeItems: 'center', zIndex: 60 }}>
          <div className="card" style={{ width: 'min(540px, 92vw)' }}>
            <div className="card-head"><h3 id="arch-titel">Archiveren aanvragen</h3></div>
            <div className="card-body stack">
              <p style={{ margin: 0 }}>
                Na goedkeuring door informatiebeheer wordt <strong>{dialoog.team.aanvraag.naam}</strong> gearchiveerd.
                Leden kunnen de berichten en bestanden daarna nog lezen, maar er niets meer in plaatsen of wijzigen.
              </p>
              <div className="field">
                <label htmlFor="arch-reden">Waarom kan het team worden gearchiveerd?</label>
                <textarea id="arch-reden" className="textarea" autoFocus value={dialoog.reden}
                  placeholder="Bijvoorbeeld: het project is afgerond."
                  onChange={(e) => setDialoog({ ...dialoog, reden: e.target.value })} />
              </div>
            </div>
            <div className="wizard-foot">
              <button className="btn" onClick={() => setDialoog(null)} disabled={bezig}>Annuleren</button>
              <span className="spacer" />
              <button className="btn btn-primary" disabled={!dialoog.reden.trim() || bezig} onClick={verstuur}>
                {bezig && <span className="spinner" />} Verzoek versturen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
