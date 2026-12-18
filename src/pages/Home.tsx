import { Link } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { useSjablonen } from '../sjablonen'
import { StatusBadge } from '../components/StatusBadge'
import { PROCES_STAPPEN, statusDef } from '../data/options'
import { displayName, getCurrentUser, isInformatiebeheerder, login } from '../services/auth'
import { formatRelatief, useAanvragen } from '../hooks'

function MijnRecent() {
  const { items, loading } = useAanvragen(true)
  const sj = useSjablonen()
  if (loading) return <div className="card"><div className="empty">Laden…</div></div>
  if (!items.length)
    return (
      <div className="card">
        <div className="empty">
          <p>Je hebt nog geen aanvragen ingediend.</p>
          <Link className="btn btn-primary" to="/aanvragen/nieuw"><Icon name="plus" /> Eerste aanvraag starten</Link>
        </div>
      </div>
    )
  return (
    <div className="card req-list">
      {items.slice(0, 4).map((a) => (
        <Link key={a.id} to={`/aanvragen/${a.id}`} className="req-row">
          <div>
            <div className="title">{a.naam}</div>
            <div className="meta">
              <span>{sj.naam(a.sjabloonId)}</span>
              <span>Ingediend {formatRelatief(a.aangemaaktOp)}</span>
            </div>
          </div>
          <StatusBadge status={a.status} />
        </Link>
      ))}
    </div>
  )
}

export default function Home() {
  const user = getCurrentUser()
  const beheerder = isInformatiebeheerder(user)

  return (
    <div className="container">
      <section className="hero">
        <div>
          <p style={{ textTransform: 'uppercase', letterSpacing: '0.08em', fontSize: '0.78rem', fontWeight: 600, margin: '0 0 12px' }}>
            {user ? `Welkom, ${user.firstName ?? displayName(user)}` : 'Samenwerken in Microsoft Teams'}
          </p>
          <h1>Een Teams-team voor je afdeling, project of overleg</h1>
          <p>
            Vraag in een paar stappen een nieuw team aan. Informatiebeheer controleert je aanvraag en zorgt dat het team
            volgens de afspraken wordt ingericht.
          </p>
          <div className="row" style={{ marginTop: 24 }}>
            {user ? (
              <>
                <Link to="/aanvragen/nieuw" className="btn btn-lg btn-light"><Icon name="plus" /> Team aanvragen</Link>
                {beheerder ? (
                  <Link to="/beheer" className="btn btn-lg btn-outline-light"><Icon name="board" /> Naar beoordelen</Link>
                ) : (
                  <Link to="/aanvragen" className="btn btn-lg btn-outline-light">Mijn aanvragen</Link>
                )}
              </>
            ) : (
              <button className="btn btn-lg btn-light" onClick={() => login()}>Aanmelden met je ziekenhuisaccount</button>
            )}
          </div>
        </div>
        <div className="hero-visual" aria-hidden="true">
          {[
            { n: 'PRJ - Nieuwbouw SEH', s: 'nieuw' as const },
            { n: 'OVL - Medicatieveiligheid', s: 'inBehandeling' as const },
            { n: 'SAM - Hartfalenpoli', s: 'vrijgegeven' as const },
          ].map((c) => (
            <div className="mini-card" key={c.n}>
              <span className="team-tile">{c.n.slice(0, 3)}</span>
              <div style={{ flex: 1 }}>
                <div className="t">{c.n}</div>
                <div className="s">Microsoft Teams</div>
              </div>
              <StatusBadge status={c.s} />
            </div>
          ))}
        </div>
      </section>

      <div className="section-head">
        <div>
          <h2>Zo werkt het</h2>
          <p className="muted" style={{ margin: 0 }}>Elke aanvraag doorloopt dezelfde stappen.</p>
        </div>
      </div>
      <div className="steps-strip">
        {PROCES_STAPPEN.map((key, i) => {
          const s = statusDef(key)
          return (
            <div className="step-tile" key={key}>
              <span className="bar" style={{ background: `var(--s-${key})` }} />
              <span className="n">Stap {i + 1}</span>
              <h3>{s.label}</h3>
              <p>{s.uitleg}</p>
            </div>
          )
        })}
      </div>

      {user && (
        <>
          <div className="section-head">
            <h2>Mijn recente aanvragen</h2>
            <Link to="/aanvragen" className="btn btn-ghost btn-sm">Alles bekijken <Icon name="arrowRight" size={16} /></Link>
          </div>
          <MijnRecent />
        </>
      )}
    </div>
  )
}
