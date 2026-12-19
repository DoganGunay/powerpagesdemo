import type { CSSProperties } from 'react'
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
      <section className="welkom">
        <div>
          <p className="groet">{user ? `Welkom, ${user.firstName ?? displayName(user)}` : 'Samenwerken in Microsoft Teams'}</p>
          <h1>Een Teams-team voor je afdeling, project of overleg</h1>
          <p className="intro">
            Vraag in een paar stappen een nieuw team aan. Informatiebeheer controleert je aanvraag en zorgt dat het team
            volgens de afspraken wordt ingericht.
          </p>
          <div className="row">
            {user ? (
              <>
                <Link to="/aanvragen/nieuw" className="btn btn-lg btn-primary"><Icon name="plus" /> Team aanvragen</Link>
                {beheerder ? (
                  <Link to="/beheer" className="btn btn-lg"><Icon name="board" /> Naar beoordelen</Link>
                ) : (
                  <Link to="/aanvragen" className="btn btn-lg">Mijn aanvragen</Link>
                )}
              </>
            ) : (
              <button className="btn btn-lg btn-primary" onClick={() => login()}>Aanmelden met je ziekenhuisaccount</button>
            )}
          </div>
        </div>

        <div className="routebord">
          <div className="routebord-kop">
            <h2>Zo loopt je aanvraag</h2>
            <span>{PROCES_STAPPEN.length} stappen</span>
          </div>
          <ol>
            {PROCES_STAPPEN.map((key, i) => {
              const s = statusDef(key)
              return (
                <li className="route" key={key} style={{ '--col': `var(--s-${key})`, '--i': i } as CSSProperties}>
                  <span className="nr" aria-hidden="true">{i + 1}</span>
                  <span>
                    <span className="naam">
                      {s.label}
                      {s.automatisch && <span className="auto">gaat vanzelf</span>}
                    </span>
                    <span className="uitleg">{s.uitleg}</span>
                  </span>
                </li>
              )
            })}
          </ol>
        </div>
      </section>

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
