import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { formatDatum } from '../hooks'
import { teambeheerService, type TeamSamenvatting } from '../services/teambeheerService'

/** Overzicht van alle teams in de organisatie, voor informatiebeheerders. Zoeken gebeurt in de browser. */
export default function Teambeheer() {
  const [teams, setTeams] = useState<TeamSamenvatting[] | null>(null)
  const [fout, setFout] = useState<string | null>(null)
  const [laden, setLaden] = useState(true)
  const [zoek, setZoek] = useState('')
  const [privacy, setPrivacy] = useState('')
  const [herkomst, setHerkomst] = useState('')

  const laad = (vernieuw = false) => {
    setLaden(true)
    setFout(null)
    teambeheerService
      .lijst(vernieuw)
      .then(setTeams)
      .catch((e: Error) => setFout(e.message))
      .finally(() => setLaden(false))
  }
  useEffect(() => laad(), [])

  const lijst = useMemo(() => {
    const q = zoek.trim().toLowerCase()
    return (teams ?? []).filter(
      (t) =>
        (!q || t.naam.toLowerCase().includes(q)) &&
        (!privacy || t.privacy === privacy) &&
        (!herkomst || (herkomst === 'portaal' ? Boolean(t.aanvraagId) : !t.aanvraagId)),
    )
  }, [teams, zoek, privacy, herkomst])

  return (
    <div className="container">
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <h1 style={{ margin: 0 }}>Teambeheer</h1>
          <p className="muted" style={{ margin: 0 }}>
            Alle teams in de organisatie. Je beheert ze namens informatiebeheer, zonder zelf eigenaar te zijn.
          </p>
        </div>
      </div>

      <div className="board-toolbar">
        <label className="sr-only" htmlFor="tzoek">Zoek op teamnaam</label>
        <input id="tzoek" className="input" type="search" placeholder="Zoek op (een deel van) de teamnaam" value={zoek}
          onChange={(e) => setZoek(e.target.value)} style={{ minWidth: 300 }} autoFocus />
        <label className="sr-only" htmlFor="tprivacy">Privacy</label>
        <select id="tprivacy" className="select" value={privacy} onChange={(e) => setPrivacy(e.target.value)}>
          <option value="">Privé en openbaar</option>
          <option value="prive">Privé</option>
          <option value="openbaar">Openbaar</option>
        </select>
        <label className="sr-only" htmlFor="therkomst">Herkomst</label>
        <select id="therkomst" className="select" value={herkomst} onChange={(e) => setHerkomst(e.target.value)}>
          <option value="">Alle teams</option>
          <option value="portaal">Aangevraagd via portaal</option>
          <option value="anders">Niet via portaal</option>
        </select>
        <span className="spacer" />
        <span className="muted small" aria-live="polite">{teams ? `${lijst.length} van ${teams.length} teams` : ''}</span>
        <button type="button" className="btn" onClick={() => laad(true)} disabled={laden}><Icon name="refresh" /> Vernieuwen</button>
      </div>

      {fout && <div className="alert alert-error" role="alert">{fout}</div>}
      <div className="card req-list">
        {laden && !teams && <div className="empty">Teams laden…</div>}
        {teams && !lijst.length && <div className="empty">Geen teams gevonden{zoek ? ` met "${zoek}" in de naam` : ''}.</div>}
        {lijst.map((t) => (
          <div key={t.id} className="req-row">
            <div className="row" style={{ flexWrap: 'nowrap', gap: 14 }}>
              <span className="team-tile" aria-hidden="true">{t.naam.slice(0, 2).toUpperCase()}</span>
              <div>
                <Link className="title" to={`/teambeheer/${t.id}`}>{t.naam}</Link>
                <div className="meta">
                  <span><Icon name={t.privacy === 'prive' ? 'lock' : 'user'} size={12} /> {t.privacy === 'prive' ? 'Privé' : 'Openbaar'}</span>
                  {t.aangemaakt && <span>Aangemaakt {formatDatum(t.aangemaakt)}</span>}
                  {t.aanvraagId && <span className="tag">Via portaal</span>}
                  {t.mail && <span>{t.mail}</span>}
                </div>
              </div>
            </div>
            <Link className="btn btn-sm" to={`/teambeheer/${t.id}`}>Beheren</Link>
          </div>
        ))}
      </div>
    </div>
  )
}
