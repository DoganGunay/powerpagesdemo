import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { useSjablonen } from '../sjablonen'
import { AFDELINGEN, label } from '../data/options'
import { datumUitNotitie, formatDatum, useAanvragen } from '../hooks'
import type { Aanvraag } from '../types'

/**
 * Vrijgegeven, gearchiveerde en verwijderde teams. Ze staan niet meer op het bord; afsluitverzoeken staan op het bord
 * in een eigen sectie.
 */
const WEERGAVE = {
  vrijgegeven: { titel: 'Vrijgegeven teams', uitleg: 'Aanvragen waarvan het team klaar is en de eigenaren toegang hebben.', leeg: 'vrijgegeven' },
  gearchiveerd: { titel: 'Gearchiveerde teams', uitleg: 'Teams die op verzoek van een eigenaar zijn gearchiveerd. Ze zijn nog te lezen, maar niet meer te wijzigen.', leeg: 'gearchiveerde' },
  verwijderd: { titel: 'Verwijderde teams', uitleg: 'Teams die op verzoek van een eigenaar zijn verwijderd. Een beheerder kan ze tot 30 dagen na verwijderen nog herstellen.', leeg: 'verwijderde' },
} as const
type Weergave = keyof typeof WEERGAVE

/** "Vrijgegeven 14 dec 2026 door …". De wijzigingsdatum zegt niets: die verandert bij elke latere aanpassing. */
function statusRegel(a: Aanvraag, status: Weergave): string {
  const [woord, melding] =
    status === 'vrijgegeven' ? ['Vrijgegeven', 'Vrijgegeven aan'] : status === 'gearchiveerd' ? ['Gearchiveerd', 'Team gearchiveerd'] : ['Verwijderd', 'Team verwijderd']
  const op = (status === 'vrijgegeven' && a.vrijgegevenOp) || datumUitNotitie(a.beoordelingsnotitie, melding)
  const door = status === 'vrijgegeven' && a.vrijgegevenDoorNaam ? ` door ${a.vrijgegevenDoorNaam}` : ''
  return `${woord}${op ? ` ${formatDatum(op)}` : ''}${door}`
}

export default function Vrijgegeven() {
  const { items, loading, error, refresh } = useAanvragen(false)
  const sj = useSjablonen()
  const [zoek, setZoek] = useState('')
  const [afdeling, setAfdeling] = useState('')
  const [status, setStatus] = useState<Weergave>('vrijgegeven')

  const lijst = useMemo(
    () =>
      items
        .filter((a) => a.status === status)
        .filter(
          (a) =>
            (!zoek || `${a.naam} ${a.nummer} ${a.aanvragerNaam} ${a.verantwoordelijke?.naam ?? ''} ${a.vrijgegevenDoorNaam ?? ''}`.toLowerCase().includes(zoek.toLowerCase())) &&
            (!afdeling || a.afdeling === Number(afdeling)),
        )
        .sort((x, y) => y.gewijzigdOp.localeCompare(x.gewijzigdOp)),
    [items, zoek, afdeling, status],
  )

  return (
    <div className="container">
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <h1 style={{ margin: 0 }}>{WEERGAVE[status].titel}</h1>
          <p className="muted" style={{ margin: 0 }}>{WEERGAVE[status].uitleg}</p>
        </div>
        <Link to="/beheer" className="btn"><Icon name="board" /> Naar het bord</Link>
      </div>

      <div className="board-toolbar">
        <label className="sr-only" htmlFor="vzoek">Zoeken</label>
        <input id="vzoek" className="input" placeholder="Zoek op naam, nummer, aanvrager, verantwoordelijke of vrijgever" value={zoek} onChange={(e) => setZoek(e.target.value)} style={{ minWidth: 280 }} />
        <label className="sr-only" htmlFor="vstatus">Status</label>
        <select id="vstatus" className="select" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
          <option value="vrijgegeven">Vrijgegeven ({items.filter((a) => a.status === 'vrijgegeven').length})</option>
          <option value="gearchiveerd">Gearchiveerd ({items.filter((a) => a.status === 'gearchiveerd').length})</option>
          <option value="verwijderd">Verwijderd ({items.filter((a) => a.status === 'verwijderd').length})</option>
        </select>
        <label className="sr-only" htmlFor="vafd">Afdeling</label>
        <select id="vafd" className="select" value={afdeling} onChange={(e) => setAfdeling(e.target.value)}>
          <option value="">Alle afdelingen</option>
          {AFDELINGEN.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <span className="spacer" />
        <span className="muted small">{lijst.length} teams</span>
        <button type="button" className="btn" onClick={() => refresh()}><Icon name="refresh" /> Vernieuwen</button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      <div className="card req-list">
        {loading && <div className="empty">Laden…</div>}
        {!loading && !lijst.length && <div className="empty">Er zijn nog geen {WEERGAVE[status].leeg} teams.</div>}
        {lijst.map((a) => (
          <div key={a.id} className="req-row">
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
                  {a.verantwoordelijke?.naam && <span>Verantwoordelijke {a.verantwoordelijke.naam}</span>}
                  <span>{statusRegel(a, status)}</span>
                  {status === 'gearchiveerd' && a.bewarenTot && <span>Bewaren tot {formatDatum(a.bewarenTot)}</span>}
                </div>
              </div>
            </div>
            {a.teamUrl && status !== 'verwijderd' ? (
              <a className="btn btn-sm" href={a.teamUrl} target="_blank" rel="noreferrer">Openen in Teams <Icon name="external" size={12} /></a>
            ) : <span />}
          </div>
        ))}
      </div>
    </div>
  )
}
