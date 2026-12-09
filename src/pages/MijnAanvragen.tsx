import { Link } from 'react-router-dom'
import { Icon, TYPE_ICON } from '../components/Icon'
import { StatusBadge } from '../components/StatusBadge'
import { AFDELINGEN, TYPE_TEAM, label } from '../data/options'
import { formatDatum, useAanvragen } from '../hooks'

export default function MijnAanvragen() {
  const { items, loading, error } = useAanvragen(true)

  return (
    <div className="container">
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <h1 style={{ margin: 0 }}>Mijn aanvragen</h1>
          <p className="muted" style={{ margin: 0 }}>Volg de status van de teams die je hebt aangevraagd.</p>
        </div>
        <Link to="/aanvragen/nieuw" className="btn btn-primary"><Icon name="plus" /> Nieuwe aanvraag</Link>
      </div>
      {error && <div className="alert alert-error">{error}</div>}
      <div className="card req-list">
        {loading && <div className="empty">Laden…</div>}
        {!loading && !items.length && <div className="empty">Je hebt nog geen aanvragen ingediend.</div>}
        {items.map((a) => (
          <Link key={a.id} to={`/aanvragen/${a.id}`} className="req-row">
            <div className="row" style={{ flexWrap: 'nowrap', gap: 14 }}>
              <span className="choice" style={{ padding: 0, border: 0, background: 'none', cursor: 'inherit' }}>
                <span className="ico"><Icon name={TYPE_ICON[a.typeTeam]} /></span>
              </span>
              <div>
                <div className="title">{a.naam}</div>
                <div className="meta">
                  <span>{a.nummer}</span>
                  <span>{label(TYPE_TEAM, a.typeTeam)}</span>
                  <span>{label(AFDELINGEN, a.afdeling)}</span>
                  <span>Ingediend {formatDatum(a.aangemaaktOp)}</span>
                </div>
              </div>
            </div>
            <StatusBadge status={a.status} />
          </Link>
        ))}
      </div>
    </div>
  )
}
