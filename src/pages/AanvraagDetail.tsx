import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { useSjablonen } from '../sjablonen'
import { PersoonChip, PersoonKiezer, PersoonZoeker, zelfdePersoon } from '../components/PersoonZoeker'
import { StatusBadge } from '../components/StatusBadge'
import {
  ACHTERGROND_BEZIG, AFDELINGEN, AFSLUITWIJZE, PROCES_STAPPEN, TEAM_STATUSSEN, THEMAS, afsluitStappen, isAfsluitAfwijzing,
  aanmakenMislukt, goedkeurFouten, isAfsluitStatus, isBewerkbaar, kiesbareStatussen, label, langsteTermijn, statusDef, verwijderreden,
} from '../data/options'
import { aanvraagService } from '../services/aanvraagService'
import { getCurrentUser, isInformatiebeheerder } from '../services/auth'
import { formatDatum, formatDatumTijd, useVerversTijdensAanmaken } from '../hooks'
import type { Aanvraag, Afsluitwijze, StatusKey } from '../types'

function Tijdlijn({ status, afsluitwijze }: { status: StatusKey; afsluitwijze?: Afsluitwijze }) {
  const afgewezen = status === 'afgewezen'
  // Na een afsluitverzoek lopen de stappen door met archiveren of verwijderen.
  const stappen = isAfsluitStatus(status) ? [...PROCES_STAPPEN, ...afsluitStappen(afsluitwijze)] : PROCES_STAPPEN
  const huidig = stappen.indexOf(status)
  const eindstap = (key: StatusKey) => key === 'vrijgegeven' || key === 'gearchiveerd' || key === 'verwijderd'
  return (
    <ol className="timeline">
      {stappen.map((key, i) => {
        const cls = afgewezen ? (i === 0 ? 'done' : 'todo') : i < huidig || (i === huidig && eindstap(key)) ? 'done' : i === huidig ? 'current' : 'todo'
        return (
          <li key={key} className={cls}>
            <span className="tdot">{cls === 'done' && <Icon name="check" size={12} />}</span>
            <span>
              <span className="tl">{statusDef(key).label}</span>
              {i === huidig && <span className="ts" style={{ display: 'block' }}>{statusDef(key).uitleg}</span>}
            </span>
          </li>
        )
      })}
      {afgewezen && (
        <li className="rejected">
          <span className="tdot"><Icon name="x" size={12} /></span>
          <span><span className="tl">Afgewezen</span><span className="ts" style={{ display: 'block' }}>{statusDef('afgewezen').uitleg}</span></span>
        </li>
      )}
    </ol>
  )
}

export default function AanvraagDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const beheerder = isInformatiebeheerder(getCurrentUser())
  const sj = useSjablonen()
  const [a, setA] = useState<Aanvraag | null>(null)
  const [concept, setConcept] = useState<Aanvraag | null>(null)
  const [loading, setLoading] = useState(true)
  const [bezig, setBezig] = useState(false)
  const [melding, setMelding] = useState<{ type: 'ok' | 'error'; tekst: string } | null>(null)
  // Tijdens het wijzigen van de verantwoordelijke is er even geen keuze; de opgeslagen waarde blijft dan staan.
  const [verantwoordelijke, setVerantwoordelijke] = useState<Aanvraag['verantwoordelijke'] | null>(null)

  useEffect(() => {
    const laad = () =>
      aanvraagService.ophalen(id!).then((r) => {
        setA(r)
        setConcept(r)
        setVerantwoordelijke(r?.verantwoordelijke ?? null)
        setLoading(false)
      }).catch((e: Error) => {
        setMelding({ type: 'error', tekst: e.message })
        setLoading(false)
      })
    laad()
    window.addEventListener('aanvragen-gewijzigd', laad)
    return () => window.removeEventListener('aanvragen-gewijzigd', laad)
  }, [id])

  // Tijdens het aanmaken van het team de status bijhouden. Bij een andere status nemen we de opgeslagen
  // gegevens over, maar blijft een notitie die de informatiebeheerder aan het typen is staan.
  const status = a?.status
  const huidig = useRef({ a, concept })
  huidig.current = { a, concept }
  const controleerStatus = useCallback(() => {
    aanvraagService.ophalen(id!).then((r) => {
      const { a: oud, concept: c } = huidig.current
      const oudeTekst = oud?.beoordelingsnotitie ?? ''
      // Mislukt het proces, dan blijft de status gelijk en verandert alleen de toelichting.
      if (!r || (r.status === status && (r.beoordelingsnotitie ?? '') === oudeTekst)) return
      const getypt = c?.beoordelingsnotitie ?? ''
      const notitieGewijzigd = !!c && !!oud && getypt !== oudeTekst
      // De melding van het achtergrondproces blijft staan; wat er is getypt komt erachter.
      const eigen = (getypt.startsWith(oudeTekst) ? getypt.slice(oudeTekst.length) : getypt).trim()
      setA(r)
      setConcept(notitieGewijzigd ? { ...r, beoordelingsnotitie: [r.beoordelingsnotitie, eigen].filter(Boolean).join('\n\n') } : r)
      setVerantwoordelijke(r.verantwoordelijke ?? null)
      if (notitieGewijzigd) setMelding({ type: 'ok', tekst: 'De aanvraag is bijgewerkt. Je notitie is nog niet opgeslagen.' })
    }).catch(() => {})
  }, [id, status])
  useVerversTijdensAanmaken(!!status && ACHTERGROND_BEZIG.includes(status), controleerStatus)

  if (loading) return <div className="container"><div className="empty">Laden…</div></div>
  if (!a || !concept)
    return (
      <div className="container">
        {melding && <div className={`alert alert-${melding.type}`} style={{ marginBottom: 16 }}>{melding.tekst}</div>}
        <div className="card"><div className="empty">Aanvraag niet gevonden.</div></div>
      </div>
    )

  // Vanaf Goedgekeurd liggen de gegevens vast: het team wordt (of is) aangemaakt op basis van deze gegevens.
  const bewerkbaar = isBewerkbaar(a.status)
  const mislukt = aanmakenMislukt(a)
  const statusKeuzes = kiesbareStatussen(a.status, a.afsluitwijze, mislukt)
  const fouten = bewerkbaar && concept.status === 'goedgekeurd' ? goedkeurFouten(concept, sj.vind(concept.sjabloonId)?.voorvoegsel) : []
  const naamLeeg = bewerkbaar && !concept.naam.trim()
  const set = <K extends keyof Aanvraag>(k: K, v: Aanvraag[K]) => setConcept({ ...concept, [k]: v })
  /** Ander type team: het voorvoegsel van de teamnaam gaat mee (PRJ - Naam wordt KEN - Naam). */
  const kiesSjabloon = (id: string) => {
    const oud = sj.vind(concept.sjabloonId)?.voorvoegsel
    const nieuw = sj.vind(id)?.voorvoegsel
    const naam = oud && nieuw && concept.naam.startsWith(`${oud} - `) ? `${nieuw} - ${concept.naam.slice(oud.length + 3)}` : concept.naam
    setConcept({ ...concept, sjabloonId: id, naam })
  }
  const gewijzigd = JSON.stringify(a) !== JSON.stringify(concept)
  // Afsluiten afwijzen vraagt om een nieuwe, niet-lege toelichting die de eerdere notities niet wist.
  const oudeNotitie = (a.beoordelingsnotitie ?? '').trim()
  const nieuweNotitie = (concept.beoordelingsnotitie ?? '').trim()
  const archiefToelichtingOk = nieuweNotitie !== '' && nieuweNotitie !== oudeNotitie && nieuweNotitie.startsWith(oudeNotitie)

  const opslaan = async () => {
    setBezig(true)
    setMelding(null)
    try {
      const { status, ...velden } = concept
      if (bewerkbaar) await aanvraagService.bijwerken(a.id, velden)
      // Bij een statuswijziging gaat de toelichting daarmee mee.
      else if (status === a.status && concept.beoordelingsnotitie !== a.beoordelingsnotitie)
        await aanvraagService.bijwerken(a.id, { beoordelingsnotitie: concept.beoordelingsnotitie })
      if (status !== a.status) await aanvraagService.wijzigStatus(a.id, status, concept.beoordelingsnotitie)
      const nieuw = await aanvraagService.ophalen(a.id)
      setA(nieuw)
      setConcept(nieuw)
      setVerantwoordelijke(nieuw?.verantwoordelijke ?? null)
      setMelding({
        type: 'ok',
        tekst:
          status !== a.status && status === 'goedgekeurd' ? 'Goedgekeurd. Het achtergrondproces maakt het team nu aan.'
          : status !== a.status && status === 'vrijgeven' ? 'Het achtergrondproces voegt de eigenaren nu toe en zet daarna de status op Vrijgegeven.'
          : status !== a.status && status === 'archiveren' ? 'Het achtergrondproces archiveert het team nu en zet daarna de status op Gearchiveerd.'
          : status !== a.status && status === 'verwijderen' ? 'Het achtergrondproces verwijdert het team nu en zet daarna de status op Verwijderd.'
          : isAfsluitAfwijzing(a.status, status) ? 'Afsluiten afgewezen. Het team staat weer op Vrijgegeven.'
          : 'Wijzigingen opgeslagen.',
      })
    } catch (e) {
      setMelding({ type: 'error', tekst: (e as Error).message })
    } finally {
      setBezig(false)
    }
  }

  const Readonly = (
    <div className="summary">
      <dl>
        <dt>Type team</dt><dd>{sj.naam(a.sjabloonId)}</dd>
        <dt>Naam van het team</dt><dd>{a.naam}</dd>
        {a.omschrijving && (<><dt>Omschrijving</dt><dd>{a.omschrijving}</dd></>)}
        <dt>Afdeling</dt><dd>{label(AFDELINGEN, a.afdeling)}</dd>
        <dt>Thema</dt><dd>{label(THEMAS, a.thema)}</dd>
        <dt>Verantwoordelijke</dt><dd><PersoonChip persoon={a.verantwoordelijke} /></dd>
        <dt>Eigenaren</dt>
        <dd><div className="chips">{a.eigenaren.map((p) => <PersoonChip key={p.id ?? p.email} persoon={p} />)}</div></dd>
        <dt>Kanalen</dt>
        <dd><div className="chips"><span className="tag"># Algemeen</span>{a.kanalen.map((k) => <span className="tag" key={k.naam}># {k.naam}{k.prive ? ' (privé)' : ''}</span>)}</div></dd>
      </dl>
    </div>
  )

  const Bewerken = (
    <div className="stack" style={{ gap: 18 }}>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="d-type">Type team</label>
          <select id="d-type" className="select" value={concept.sjabloonId} onChange={(e) => kiesSjabloon(e.target.value)}>
            {/* Actieve sjablonen, plus het huidige als dat inmiddels inactief is. */}
            {sj.sjablonen.filter((o) => o.actief || o.id === a.sjabloonId).map((o) => (
              <option key={o.id} value={o.id}>{o.naam}{o.actief ? '' : ' (inactief)'}</option>
            ))}
          </select>
          <span className="hint">De Teams-instellingen van dit type worden bij Goedkeuren vastgelegd.</span>
        </div>
        <div className="field">
          <label htmlFor="d-naam">Naam van het team</label>
          <input id="d-naam" className="input" value={concept.naam} onChange={(e) => set('naam', e.target.value)} />
          {naamLeeg && <span className="error">Vul een naam in.</span>}
        </div>
        <div className="field">
          <label htmlFor="d-afd">Afdeling</label>
          <select id="d-afd" className="select" value={concept.afdeling} onChange={(e) => set('afdeling', Number(e.target.value))}>
            {AFDELINGEN.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="d-thema">Thema</label>
          <select id="d-thema" className="select" value={concept.thema} onChange={(e) => set('thema', Number(e.target.value))}>
            {THEMAS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="d-vn">Verantwoordelijke</label>
        <PersoonKiezer id="d-vn" waarde={verantwoordelijke} invalid={!verantwoordelijke}
          onChange={(p) => {
            setVerantwoordelijke(p)
            if (p) set('verantwoordelijke', p)
          }} />
        {!verantwoordelijke && <span className="error">Kies een verantwoordelijke.</span>}
      </div>
      <div className="field">
        <label htmlFor="d-oms">Omschrijving</label>
        <textarea id="d-oms" className="textarea" value={concept.omschrijving ?? ''} onChange={(e) => set('omschrijving', e.target.value)} />
      </div>
      <div className="field">
        <span className="field-label">Eigenaren</span>
        <div className="chips">
          {concept.eigenaren.map((p) => (
            <PersoonChip key={p.id ?? p.email} persoon={p} onVerwijder={() => set('eigenaren', concept.eigenaren.filter((x) => x !== p))} />
          ))}
        </div>
        <PersoonZoeker id="d-eigenaar" placeholder="Eigenaar toevoegen: zoek op naam of e-mailadres" uitsluiten={concept.eigenaren}
          onKies={(p) => { if (!concept.eigenaren.some((x) => zelfdePersoon(x, p))) set('eigenaren', [...concept.eigenaren, p]) }} />
        {concept.eigenaren.length < 2 && <span className="error">Minder dan twee eigenaren opgegeven.</span>}
      </div>
      <div className="field">
        <span className="field-label">Kanalen</span>
        <div className="chips">
          <span className="tag"># Algemeen</span>
          {concept.kanalen.map((k) => (
            <span className="chip" key={k.naam} style={{ paddingLeft: 10 }}>
              # {k.naam}{k.prive ? ' (privé)' : ''}
              <button type="button" aria-label={`Kanaal ${k.naam} verwijderen`} onClick={() => set('kanalen', concept.kanalen.filter((x) => x !== k))}><Icon name="x" size={14} /></button>
            </span>
          ))}
        </div>
      </div>
    </div>
  )

  return (
    <div className="container">
      <button className="btn btn-ghost btn-sm" onClick={() => navigate(-1)} style={{ marginBottom: 12 }}>
        <Icon name="arrowLeft" size={16} /> Terug
      </button>
      <div className="row" style={{ marginBottom: 20 }}>
        <div>
          <span className="muted small">{a.nummer} · ingediend {formatDatum(a.aangemaaktOp)}{a.aanvragerNaam && ` door ${a.aanvragerNaam}`}</span>
          <h1 style={{ margin: '4px 0 0' }}>{a.naam}</h1>
        </div>
        <span className="spacer" />
        <StatusBadge status={a.status} />
      </div>

      {melding && <div className={`alert alert-${melding.type}`} style={{ marginBottom: 16 }}>{melding.tekst}</div>}

      <div className="detail-grid">
        <div className="card">
          <div className="card-head"><h2>Gegevens aanvraag</h2></div>
          <div className="card-body">
            {beheerder && mislukt && (
              <div className="alert alert-error" style={{ marginBottom: 16 }}>
                <Icon name="info" />
                <div><strong>Het aanmaken van het team is mislukt.</strong> Zet de status terug naar In behandeling, controleer de gegevens en keur de aanvraag opnieuw goed.</div>
              </div>
            )}
            {beheerder && !bewerkbaar && !mislukt && (
              <div className="alert alert-info" style={{ marginBottom: 16 }}>
                <Icon name="info" />
                <div>Deze aanvraag staat op <strong>{statusDef(a.status).label}</strong>. De gegevens kunnen niet meer worden gewijzigd.</div>
              </div>
            )}
            {beheerder && bewerkbaar ? Bewerken : Readonly}
          </div>
        </div>

        <aside className="stack">
          {beheerder && (
            <div className="card">
              <div className="card-head"><h3>Beoordeling</h3></div>
              <div className="card-body stack">
                <div className="field">
                  <label htmlFor="d-status">Status</label>
                  <select id="d-status" className="select" value={concept.status} disabled={statusKeuzes.length < 2}
                    onChange={(e) => set('status', e.target.value as StatusKey)}>
                    {statusKeuzes.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                  </select>
                  <span className="hint">{statusDef(concept.status).uitleg}</span>
                </div>
                <div className="field">
                  <label htmlFor="d-notitie">Toelichting voor de aanvrager</label>
                  <textarea id="d-notitie" className="textarea" value={concept.beoordelingsnotitie ?? ''}
                    onChange={(e) => set('beoordelingsnotitie', e.target.value)} />
                </div>
                {isAfsluitAfwijzing(a.status, concept.status) && !archiefToelichtingOk && (
                  <span className="error small">Voeg aan de toelichting toe waarom het team niet wordt afgesloten. Laat de eerdere notities staan.</span>
                )}
                {fouten.length > 0 && <span className="error small">Goedkeuren kan nog niet. {fouten.join(' ')}</span>}
                <button className="btn btn-primary" disabled={!gewijzigd || bezig || naamLeeg || fouten.length > 0 || (bewerkbaar && !verantwoordelijke) || (concept.status === 'afgewezen' && !concept.beoordelingsnotitie?.trim()) || (isAfsluitAfwijzing(a.status, concept.status) && !archiefToelichtingOk)} onClick={opslaan}>
                  {bezig && <span className="spinner" />} Opslaan
                </button>
                {gewijzigd && <button className="btn btn-ghost btn-sm" onClick={() => { setConcept(a); setVerantwoordelijke(a.verantwoordelijke) }}>Wijzigingen ongedaan maken</button>}
              </div>
            </div>
          )}

          <div className="card">
            <div className="card-head"><h3>Voortgang</h3></div>
            <div className="card-body">
              <Tijdlijn status={a.status} afsluitwijze={a.afsluitwijze} />
              {a.status === 'goedgekeurd' && !mislukt && <span className="processing"><span className="spinner" /> Team wordt aangemaakt…</span>}
              {a.status === 'vrijgeven' && <span className="processing"><span className="spinner" /> Eigenaren worden toegevoegd…</span>}
              {a.status === 'archiveren' && <span className="processing"><span className="spinner" /> Team wordt gearchiveerd…</span>}
              {a.status === 'verwijderen' && <span className="processing"><span className="spinner" /> Team wordt verwijderd…</span>}
              {a.vrijgegevenDoorNaam && (a.status === 'vrijgeven' || a.status === 'vrijgegeven') && (
                <p className="muted small" style={{ margin: '8px 0 0' }}>
                  Vrijgegeven door <strong>{a.vrijgegevenDoorNaam}</strong>
                  {a.vrijgegevenOp && ` op ${formatDatumTijd(a.vrijgegevenOp)}`}
                </p>
              )}
              {a.teamUrl && a.status !== 'verwijderd' && (TEAM_STATUSSEN.includes(a.status) || (beheerder && (a.status === 'aangemaakt' || a.status === 'vrijgeven'))) && (
                <a className="btn btn-teams" href={a.teamUrl} target="_blank" rel="noreferrer" style={{ marginTop: 8, width: '100%' }}>
                  <Icon name="teams" /> Openen in Teams
                </a>
              )}
            </div>
          </div>

          {isAfsluitStatus(a.status) && a.archiveringsreden && <AfsluitVerzoek a={a} />}
          {!beheerder && a.beoordelingsnotitie && (
            <div className={`alert ${a.status === 'afgewezen' ? 'alert-error' : 'alert-info'}`}>
              <Icon name="info" />
              <div><strong>Toelichting informatiebeheer</strong><br />{a.beoordelingsnotitie}</div>
            </div>
          )}
          {beheerder && <Link to="/beheer" className="btn btn-ghost btn-sm"><Icon name="board" size={16} /> Naar het bord</Link>}
        </aside>
      </div>
    </div>
  )
}

/** Wat de eigenaar opgaf bij Team afsluiten, en bij archiveren tot wanneer het team bewaard moet blijven. */
function AfsluitVerzoek({ a }: { a: Aanvraag }) {
  const wijze = a.afsluitwijze ?? 'archiveren'
  const reden = verwijderreden(a.verwijderreden)
  const cats = a.informatiecategorieen ?? []
  return (
    <div className={`alert ${wijze === 'verwijderen' ? 'alert-error' : 'alert-warn'}`}>
      <Icon name={wijze === 'verwijderen' ? 'trash' : 'archive'} />
      <div className="stack" style={{ gap: 6 }}>
        <strong>
          {AFSLUITWIJZE.find((o) => o.key === wijze)!.label} aangevraagd
          {a.archiveringAangevraagdDoor ? ` door ${a.archiveringAangevraagdDoor}` : ''}
        </strong>
        {wijze === 'archiveren' && cats.length > 0 && (
          <div>
            Informatie in het team:
            <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
              {cats.map((c) => <li key={c.id}>{c.naam} ({c.jaren ? `${c.jaren} jaar` : 'geen bewaartermijn'})</li>)}
            </ul>
          </div>
        )}
        {wijze === 'archiveren' && (
          <div>
            {a.bewarenTot
              ? <>Bewaren tot <strong>{formatDatum(a.bewarenTot)}</strong></>
              : cats.length > 0 && <>Bewaartermijn: <strong>{langsteTermijn(cats)} jaar</strong> vanaf het archiveren</>}
          </div>
        )}
        {wijze === 'verwijderen' && reden && (
          <div>
            Reden: {reden.label}
            {a.bevestigd && <div className="small" style={{ marginTop: 4 }}>✓ Bevestigd: “{reden.bevestiging}”</div>}
          </div>
        )}
        <div><em>{a.archiveringsreden}</em></div>
      </div>
    </div>
  )
}
