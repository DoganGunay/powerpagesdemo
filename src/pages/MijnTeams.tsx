import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { useSjablonen } from '../sjablonen'
import { StatusBadge } from '../components/StatusBadge'
import { AFDELINGEN, VERWIJDERREDENEN, bewarenTot, label, langsteTermijn, verwijderreden } from '../data/options'
import { teamService } from '../services/aanvraagService'
import { formatDatum, useVerversTijdensAanmaken } from '../hooks'
import type { Afsluitverzoek, Afsluitwijze, Informatiecategorie, MijnTeam, Verwijderreden } from '../types'

/**
 * Teams waarvan de gebruiker eigenaar of verantwoordelijke is. Hier vraagt een eigenaar om het team af te sluiten:
 * archiveren (met de soorten informatie, voor de bewaartermijn) of verwijderen. Een informatiebeheerder keurt dat goed of af.
 */
export default function MijnTeams() {
  const sj = useSjablonen()
  const [teams, setTeams] = useState<MijnTeam[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [melding, setMelding] = useState<string | null>(null)
  const [dialoog, setDialoog] = useState<MijnTeam | null>(null)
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

  // Na een verzoek, of terwijl het team wordt gearchiveerd of verwijderd, regelmatig verversen.
  useVerversTijdensAanmaken(verstuurd.size > 0 || teams.some((t) => t.aanvraag.status === 'archiveren' || t.aanvraag.status === 'verwijderen'), laad)

  const verstuurd_ = (team: MijnTeam, v: Afsluitverzoek) => {
    setVerstuurd((x) => new Set(x).add(team.aanvraag.id))
    setMelding(`Je verzoek om ${team.aanvraag.naam} te ${v.wijze === 'verwijderen' ? 'verwijderen' : 'archiveren'} is verstuurd. Informatiebeheer beoordeelt het.`)
    setDialoog(null)
    laad()
  }

  return (
    <div className="container">
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <h1 style={{ margin: 0 }}>Mijn teams</h1>
          <p className="muted" style={{ margin: 0 }}>
            Teams waarvan je eigenaar of verantwoordelijke bent. Is een team niet meer nodig, sluit het dan af: archiveren of verwijderen.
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
                  <span className="ico"><Icon name={sj.icoon(a.sjabloonId)} /></span>
                </span>
                <div>
                  <Link className="title" to={`/aanvragen/${a.id}`}>{a.naam}</Link>
                  <div className="meta">
                    <span>{a.nummer}</span>
                    <span>{sj.naam(a.sjabloonId)}</span>
                    <span>{label(AFDELINGEN, a.afdeling)}</span>
                        {a.status === 'afsluitenAangevraagd' && a.archiveringAangevraagdDoor && (
                      <span>{a.afsluitwijze === 'verwijderen' ? 'Verwijderen' : 'Archiveren'} aangevraagd door {a.archiveringAangevraagdDoor}</span>
                    )}
                    {a.status === 'gearchiveerd' && a.bewarenTot && <span>Bewaren tot {formatDatum(a.bewarenTot)}</span>}
                  </div>
                </div>
              </div>
              <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                {inBehandeling
                  ? <span className="processing"><span className="spinner" /> Verzoek wordt verwerkt…</span>
                  : <StatusBadge status={a.status} />}
                {a.status === 'archiveren' && <span className="processing"><span className="spinner" /> Wordt gearchiveerd…</span>}
                {a.status === 'verwijderen' && <span className="processing"><span className="spinner" /> Wordt verwijderd…</span>}
                {a.teamUrl && a.status !== 'verwijderd' && a.status !== 'verwijderen' && (
                  <a className="btn btn-sm" href={a.teamUrl} target="_blank" rel="noreferrer">Openen in Teams <Icon name="external" size={12} /></a>
                )}
                {a.status === 'vrijgegeven' && !inBehandeling && (
                  <button type="button" className="btn btn-sm" onClick={() => { setMelding(null); setDialoog(t) }}>
                    <Icon name="door" size={14} /> Afsluiten
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {dialoog && <AfsluitenDialoog team={dialoog} onSluit={() => setDialoog(null)} onVerstuurd={(v) => verstuurd_(dialoog, v)} />}
    </div>
  )
}

/**
 * Team afsluiten. Archiveren: de eigenaar kiest welke soorten informatie in het team staan; de langste bewaartermijn
 * bepaalt tot wanneer het team bewaard blijft. Verwijderen: de eigenaar kiest een reden en bevestigt dat er niets
 * bewaard hoeft te worden (of dat zelf heeft veiliggesteld).
 */
function AfsluitenDialoog({ team, onSluit, onVerstuurd }: {
  team: MijnTeam
  onSluit: () => void
  onVerstuurd: (v: Afsluitverzoek) => void
}) {
  const [wijze, setWijze] = useState<Afsluitwijze | null>(null)
  const [categorieen, setCategorieen] = useState<Informatiecategorie[] | null>(null)
  const [gekozen, setGekozen] = useState<string[]>([])
  const [reden, setReden] = useState<Verwijderreden | null>(null)
  const [bevestigd, setBevestigd] = useState(false)
  const [toelichting, setToelichting] = useState('')
  const [bezig, setBezig] = useState(false)
  const [fout, setFout] = useState<string | null>(null)

  useEffect(() => {
    teamService.informatiecategorieen().then(setCategorieen).catch((e: Error) => setFout(`Categorieën laden mislukt: ${e.message}`))
  }, [])

  const keuze = useMemo(() => (categorieen ?? []).filter((c) => gekozen.includes(c.id)), [categorieen, gekozen])
  const jaren = langsteTermijn(keuze)
  const langste = keuze.find((c) => c.jaren === jaren)
  const alleenTijdelijk = keuze.length > 0 && jaren === 0

  const klaar =
    wijze === 'archiveren' ? keuze.length > 0 && !!toelichting.trim()
    : wijze === 'verwijderen' ? !!reden && bevestigd
    : false

  const verstuur = async () => {
    if (!wijze) return
    const r = verwijderreden(reden ?? undefined)
    const v: Afsluitverzoek = wijze === 'archiveren'
      ? { wijze, toelichting, categorieen: keuze.map(({ id, naam, jaren }) => ({ id, naam, jaren })) }
      : { wijze, toelichting: toelichting.trim() || r!.label, verwijderreden: reden!, bevestigd }
    setBezig(true)
    setFout(null)
    try {
      await teamService.afsluitenAanvragen(team, v)
      onVerstuurd(v)
    } catch (e) {
      setFout(`Versturen mislukt: ${(e as Error).message}`)
    } finally {
      setBezig(false)
    }
  }

  const naar = (w: Afsluitwijze) => { setWijze(w); setFout(null) }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="afs-titel"
      style={{ position: 'fixed', inset: 0, background: 'rgba(18,38,58,0.4)', display: 'grid', placeItems: 'center', zIndex: 60 }}>
      <div className="card" style={{ width: 'min(680px, 94vw)', maxHeight: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column' }}>
        <div className="card-head"><h3 id="afs-titel">{team.aanvraag.naam} afsluiten</h3></div>
        <div className="card-body stack" style={{ overflowY: 'auto', minHeight: 0 }}>
          <p style={{ margin: 0 }}>Wat moet er met het team gebeuren? Informatiebeheer beoordeelt je verzoek.</p>
          <div className="choice-grid" role="radiogroup" aria-label="Afsluiten door">
            <label className="choice">
              <input type="radio" name="wijze" checked={wijze === 'archiveren'} onChange={() => naar('archiveren')} />
              <span className="ico"><Icon name="archive" /></span>
              <span>
                <span className="t">Archiveren</span>
                <span className="d">Het team blijft bewaard en leesbaar, maar niemand kan er nog iets in plaatsen of wijzigen.</span>
              </span>
            </label>
            <label className="choice danger">
              <input type="radio" name="wijze" checked={wijze === 'verwijderen'} onChange={() => naar('verwijderen')} />
              <span className="ico"><Icon name="trash" /></span>
              <span>
                <span className="t">Verwijderen</span>
                <span className="d">Het team en alle inhoud (gesprekken, bestanden, mailbox) worden vernietigd.</span>
              </span>
            </label>
          </div>

          {wijze === 'archiveren' && (
            <>
              <div className="field">
                <span className="label" id="cat-label" style={{ fontWeight: 600 }}>Welke soorten informatie staan in het team?</span>
                <span className="hint">Kies alles wat van toepassing is. De langste bewaartermijn bepaalt hoe lang het team bewaard blijft.</span>
                {!categorieen && !fout && <span className="muted small">Laden…</span>}
                <div className="cat-list" role="group" aria-labelledby="cat-label">
                  {(categorieen ?? []).map((c) => (
                    <label key={c.id} className="cat-item">
                      <input type="checkbox" checked={gekozen.includes(c.id)}
                        onChange={(e) => setGekozen((g) => (e.target.checked ? [...g, c.id] : g.filter((x) => x !== c.id)))} />
                      <span>
                        <span className="t">{c.naam}</span>
                        {c.omschrijving && <span className="d">{c.omschrijving}</span>}
                      </span>
                      <span className="jaren" title={c.toelichting}>
                        {c.jaren ? `${c.jaren} jaar` : 'geen termijn'}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              {keuze.length > 0 && !alleenTijdelijk && (
                <div className="alert alert-info" role="status">
                  <Icon name="info" />
                  <div>
                    Bewaartermijn <strong>{jaren} jaar</strong> ({langste?.naam}{langste?.toelichting ? `, ${langste.toelichting}` : ''}).
                    Bij archiveren vandaag: bewaren tot <strong>{formatDatum(bewarenTot(keuze))}</strong>.
                  </div>
                </div>
              )}
              {alleenTijdelijk && (
                <div className="alert alert-warn" role="status">
                  <Icon name="info" />
                  <div>
                    Voor deze informatie geldt geen bewaartermijn. Dan ligt verwijderen meer voor de hand dan archiveren.{' '}
                    <button type="button" className="btn btn-sm" onClick={() => { naar('verwijderen'); setReden('klaar') }}>Kies Verwijderen</button>
                  </div>
                </div>
              )}
              <div className="field">
                <label htmlFor="afs-toel">Waarom kan het team worden gearchiveerd?</label>
                <textarea id="afs-toel" className="textarea" value={toelichting}
                  placeholder="Bijvoorbeeld: het project is afgerond en overgedragen aan de lijn."
                  onChange={(e) => setToelichting(e.target.value)} />
              </div>
            </>
          )}

          {wijze === 'verwijderen' && (
            <>
              <div className="field" role="radiogroup" aria-labelledby="reden-label">
                <span id="reden-label" style={{ fontWeight: 600 }}>Waarom kan het team weg?</span>
                <div className="cat-list">
                  {VERWIJDERREDENEN.map((r) => (
                    <label key={r.key} className="cat-item">
                      <input type="radio" name="reden" checked={reden === r.key} onChange={() => { setReden(r.key); setBevestigd(false) }} />
                      <span className="t">{r.label}</span>
                    </label>
                  ))}
                </div>
              </div>
              {reden && (
                <label className="bevestig">
                  <input type="checkbox" checked={bevestigd} onChange={(e) => setBevestigd(e.target.checked)} />
                  <span>{verwijderreden(reden)!.bevestiging}</span>
                </label>
              )}
              <p className="muted small" style={{ margin: 0 }}>
                Na goedkeuring worden het team, de gesprekken, de bestanden in SharePoint en de groepsmailbox verwijderd.
                Een beheerder kan dit tot 30 dagen daarna nog herstellen.
              </p>
              <div className="field">
                <label htmlFor="afs-toel">Toelichting (optioneel)</label>
                <textarea id="afs-toel" className="textarea" value={toelichting} onChange={(e) => setToelichting(e.target.value)} />
              </div>
            </>
          )}
          {fout && <div className="alert alert-error">{fout}</div>}
        </div>
        <div className="wizard-foot">
          <button className="btn" onClick={onSluit} disabled={bezig}>Annuleren</button>
          <span className="spacer" />
          <button className={`btn ${wijze === 'verwijderen' ? 'btn-danger' : 'btn-primary'}`} disabled={!klaar || bezig} onClick={verstuur}>
            {bezig && <span className="spinner" />} {wijze === 'verwijderen' ? 'Verwijderen aanvragen' : 'Archiveren aanvragen'}
          </button>
        </div>
      </div>
    </div>
  )
}
