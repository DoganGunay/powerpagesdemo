import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon, TYPE_ICON } from '../components/Icon'
import { AFDELINGEN, TYPE_TEAM, label } from '../data/options'
import { formatDatum, useAanvragen } from '../hooks'

/** Alle vrijgegeven aanvragen: de teams die klaar zijn voor gebruik. Ze staan niet meer op het bord. */
export default function Vrijgegeven() {
  const { items, loading, error, refresh } = useAanvragen(false)
  const [zoek, setZoek] = useState('')
  const [afdeling, setAfdeling] = useState('')

  const lijst = useMemo(
    () =>
      items
        .filter((a) => a.status === 'vrijgegeven')
        .filter(
          (a) =>
            (!zoek || `${a.naam} ${a.nummer} ${a.aanvragerNaam} ${a.verantwoordelijke?.naam ?? ''} ${a.vrijgegevenDoorNaam ?? ''}`.toLowerCase().includes(zoek.toLowerCase())) &&
            (!afdeling || a.afdeling === Number(afdeling)),
        )
        .sort((x, y) => y.gewijzigdOp.localeCompare(x.gewijzigdOp)),
    [items, zoek, afdeling],
  )

  return (
    <div className="container">
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <h1 style={{ margin: 0 }}>Vrijgegeven teams</h1>
          <p className="muted" style={{ margin: 0 }}>Aanvragen waarvan het team klaar is en de eigenaren toegang hebben.</p>
        </div>
        <Link to="/beheer" className="btn"><Icon name="board" /> Naar het bord</Link>
      </div>

      <div className="board-toolbar">
        <label className="sr-only" htmlFor="vzoek">Zoeken</label>
        <input id="vzoek" className="input" placeholder="Zoek op naam, nummer, aanvrager, verantwoordelijke of vrijgever" value={zoek} onChange={(e) => setZoek(e.target.value)} style={{ minWidth: 280 }} />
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
        {!loading && !lijst.length && <div className="empty">Er zijn nog geen vrijgegeven teams.</div>}
        {lijst.map((a) => (
          <div key={a.id} className="req-row">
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
                  {a.verantwoordelijke?.naam && <span>Verantwoordelijke {a.verantwoordelijke.naam}</span>}
                  <span>Vrijgegeven {formatDatum(a.vrijgegevenOp ?? a.gewijzigdOp)}{a.vrijgegevenDoorNaam && ` door ${a.vrijgegevenDoorNaam}`}</span>
                </div>
              </div>
            </div>
            {a.teamUrl ? (
              <a className="btn btn-sm" href={a.teamUrl} target="_blank" rel="noreferrer">Openen in Teams <Icon name="external" size={12} /></a>
            ) : <span />}
          </div>
        ))}
      </div>
    </div>
  )
}
