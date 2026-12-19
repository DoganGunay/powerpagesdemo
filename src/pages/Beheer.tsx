import { useMemo, useState, type DragEvent } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { useSjablonen } from '../sjablonen'
import {
  AFDELINGEN, AFSLUIT_KOLOMMEN, BORD_KOLOMMEN, STATUS_OVERGANGEN, isAfsluitAfwijzing, kiesbareStatussen, label, langsteTermijn,
  aanmakenMislukt, magNaarStatus, statusDef, verwijderreden,
} from '../data/options'
import { aanvraagService } from '../services/aanvraagService'
import { initials } from '../services/auth'
import { formatRelatief, useAanvragen } from '../hooks'
import type { Aanvraag, StatusKey } from '../types'

const KOLOMMEN: StatusKey[] = [...BORD_KOLOMMEN, 'afgewezen']

export default function Beheer() {
  const { items, setItems, loading, error, refresh } = useAanvragen(false)
  const sj = useSjablonen()
  const [zoek, setZoek] = useState('')
  const [type, setType] = useState('')
  const [afdeling, setAfdeling] = useState('')
  const [sleepId, setSleepId] = useState<string | null>(null)
  const [over, setOver] = useState<StatusKey | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  /** Afwijzen van een aanvraag, of van een afsluitverzoek (dan gaat het team terug naar Vrijgegeven). */
  const [afwijzen, setAfwijzen] = useState<{ aanvraag: Aanvraag; notitie: string; naar: StatusKey } | null>(null)

  const gefilterd = useMemo(
    () =>
      items.filter(
        (a) =>
          (!zoek || `${a.naam} ${a.nummer} ${a.aanvragerNaam}`.toLowerCase().includes(zoek.toLowerCase())) &&
          (!type || a.sjabloonId === type) &&
          (!afdeling || a.afdeling === Number(afdeling)),
      ),
    [items, zoek, type, afdeling],
  )

  const [vernieuwen, setVernieuwen] = useState(false)
  const vernieuw = async () => {
    setVernieuwen(true)
    try { await refresh() } finally { setVernieuwen(false) }
  }

  const melding = (tekst: string) => {
    setToast(tekst)
    window.setTimeout(() => setToast(null), 3000)
  }

  const verplaats = async (a: Aanvraag, status: StatusKey, notitie?: string) => {
    if (a.status === status) return
    if (!magNaarStatus(a.status, status, a.afsluitwijze, aanmakenMislukt(a))) {
      melding(
        a.status === 'afsluitenAangevraagd' && (status === 'archiveren' || status === 'verwijderen')
          ? `De eigenaar vroeg om ${a.afsluitwijze === 'verwijderen' ? 'verwijderen' : 'archiveren'}; keur dat goed of wijs het verzoek af.`
          : `Van "${statusDef(a.status).label}" kan een aanvraag niet naar "${statusDef(status).label}".`,
      )
      return
    }
    if ((status === 'afgewezen' || isAfsluitAfwijzing(a.status, status)) && notitie === undefined) {
      setAfwijzen({ aanvraag: a, notitie: status === 'afgewezen' ? (a.beoordelingsnotitie ?? '') : '', naar: status })
      return
    }
    const vorige = items
    setItems((xs) => xs.map((x) => (x.id === a.id ? { ...x, status } : x)))
    try {
      await aanvraagService.wijzigStatus(a.id, status, notitie)
      melding(
        status === 'goedgekeurd'
          ? `${a.naam} goedgekeurd. Het team wordt nu aangemaakt.`
          : status === 'vrijgeven'
            ? `${a.naam} wordt vrijgegeven. De eigenaren worden nu toegevoegd.`
            : status === 'archiveren'
              ? `${a.naam} wordt nu gearchiveerd.`
              : status === 'verwijderen'
                ? `${a.naam} wordt nu verwijderd.`
              : isAfsluitAfwijzing(a.status, status)
                ? `Afsluiten van ${a.naam} afgewezen. Het team blijft in gebruik.`
                : `${a.naam} staat nu op "${statusDef(status).label}".`,
      )
      refresh()
    } catch (e) {
      setItems(vorige)
      melding(`Status wijzigen mislukt: ${(e as Error).message}`)
    }
  }

  const onDrop = (e: DragEvent, status: StatusKey) => {
    e.preventDefault()
    const id = e.dataTransfer.getData('text/plain') || sleepId
    const a = items.find((x) => x.id === id)
    setOver(null)
    setSleepId(null)
    if (a) verplaats(a, status)
  }

  const gesleept = sleepId ? items.find((x) => x.id === sleepId) : undefined
  const magDrop = (key: StatusKey) => !!gesleept && magNaarStatus(gesleept.status, key, gesleept.afsluitwijze, aanmakenMislukt(gesleept)) && gesleept.status !== key

  const openstaand = items.filter((a) => a.status === 'nieuw').length
  const teams = items.filter((a) => a.status === 'vrijgegeven' || a.status === 'gearchiveerd' || a.status === 'verwijderd').length

  const bord = (kolommen: StatusKey[], extraKlasse = '') => (
    <div className={`board ${extraKlasse}`}>
        {kolommen.map((key) => {
          const def = statusDef(key)
          const kaarten = gefilterd.filter((a) => a.status === key)
          return (
            <section
              key={key}
              className={`column ${key === 'afgewezen' ? 'afgewezen' : ''} ${over === key && magDrop(key) ? 'drop-target' : ''} ${gesleept && !magDrop(key) && gesleept.status !== key ? 'drop-blocked' : ''}`}
              style={{ ['--col' as string]: `var(--s-${key})` }}
              aria-label={def.label}
              onDragOver={(e) => {
                if (!magDrop(key)) return
                e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== key) setOver(key)
              }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null) }}
              onDrop={(e) => onDrop(e, key)}
            >
              <div className="column-head">
                <span className="stripe" />
                <span className="name">{def.label}</span>
                <span className="count">{kaarten.length}</span>
              </div>
              <div className="column-hint">
                {def.automatisch ? <><Icon name="bolt" size={12} /> Gezet door achtergrondproces</> : def.uitleg}
              </div>
              <div className="column-body">
                {loading && <div className="muted small" style={{ padding: 8 }}>Laden…</div>}
                {kaarten.map((a) => (
                  <KanbanKaart
                    key={a.id}
                    a={a}
                    dragging={sleepId === a.id}
                    onDragStart={(e) => { e.dataTransfer.setData('text/plain', a.id); e.dataTransfer.effectAllowed = 'move'; setSleepId(a.id) }}
                    onDragEnd={() => { setSleepId(null); setOver(null) }}
                    onStatus={(s) => verplaats(a, s)}
                  />
                ))}
                {!loading && !kaarten.length && <div className="muted small" style={{ padding: '18px 6px', textAlign: 'center' }}>Geen aanvragen</div>}
              </div>
            </section>
          )
        })}
    </div>
  )


  return (
    <div className="container-wide">
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <h1 style={{ margin: 0 }}>Aanvragen beoordelen</h1>
          <p className="muted" style={{ margin: 0 }}>
            Sleep een kaart naar de volgende stap of open de aanvraag om deze te controleren. Een aanvraag gaat steeds één stap verder; alleen van In behandeling kan hij terug naar Nieuwe aanvraag, en na een mislukte aanmaak terug naar In behandeling.
            {openstaand > 0 && <> Er {openstaand === 1 ? 'wacht 1 nieuwe aanvraag' : `wachten ${openstaand} nieuwe aanvragen`}.</>}
          </p>
        </div>
        <Link to="/vrijgegeven" className="btn" style={{ whiteSpace: 'nowrap' }}><Icon name="list" /> Vrijgegeven en afgesloten teams ({teams})</Link>
      </div>

      <div className="board-toolbar">
        <label className="sr-only" htmlFor="zoek">Zoeken</label>
        <input id="zoek" className="input" placeholder="Zoek op naam, nummer of aanvrager" value={zoek} onChange={(e) => setZoek(e.target.value)} style={{ minWidth: 280 }} />
        <label className="sr-only" htmlFor="ftype">Type team</label>
        <select id="ftype" className="select" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Alle typen</option>
          {sj.sjablonen.map((o) => <option key={o.id} value={o.id}>{o.naam}{o.actief ? '' : ' (inactief)'}</option>)}
        </select>
        <label className="sr-only" htmlFor="fafd">Afdeling</label>
        <select id="fafd" className="select" value={afdeling} onChange={(e) => setAfdeling(e.target.value)}>
          <option value="">Alle afdelingen</option>
          {AFDELINGEN.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <span className="spacer" />
        <span className="muted small">{gefilterd.length} aanvragen</span>
        <button type="button" className="btn" onClick={() => vernieuw()} disabled={vernieuwen}>
          <Icon name="refresh" /> {vernieuwen ? 'Vernieuwen…' : 'Vernieuwen'}
        </button>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

      {bord(KOLOMMEN)}

      <div className="section-head">
        <div>
          <h2 style={{ margin: 0 }}>Afsluitverzoeken</h2>
          <p className="muted" style={{ margin: 0 }}>
            Eigenaren vragen in Mijn teams om hun team af te sluiten. Sleep naar wat de eigenaar koos (Archiveren of Verwijderen) om goed te keuren, of kies Vrijgegeven om af te wijzen.
          </p>
        </div>
      </div>
      {bord(AFSLUIT_KOLOMMEN, 'archief')}

      {afwijzen && (
        <div role="dialog" aria-modal="true" aria-labelledby="afw-titel"
          style={{ position: 'fixed', inset: 0, background: 'rgba(18,38,58,0.4)', display: 'grid', placeItems: 'center', zIndex: 60 }}>
          <div className="card" style={{ width: 'min(520px, 92vw)' }}>
            <div className="card-head"><h3 id="afw-titel">{afwijzen.naar === 'afgewezen' ? 'Aanvraag afwijzen' : 'Afsluiten afwijzen'}</h3></div>
            <div className="card-body stack">
              <p style={{ margin: 0 }}>
                {afwijzen.naar === 'afgewezen'
                  ? <>Waarom wordt <strong>{afwijzen.aanvraag.naam}</strong> afgewezen? De aanvrager ziet deze toelichting.</>
                  : <>Waarom wordt <strong>{afwijzen.aanvraag.naam}</strong> niet afgesloten? Het team blijft in gebruik en de eigenaren zien deze toelichting.</>}
              </p>
              <textarea className="textarea" autoFocus value={afwijzen.notitie}
                onChange={(e) => setAfwijzen({ ...afwijzen, notitie: e.target.value })} />
            </div>
            <div className="wizard-foot">
              <button className="btn" onClick={() => setAfwijzen(null)}>Annuleren</button>
              <span className="spacer" />
              <button className="btn btn-danger" disabled={!afwijzen.notitie.trim()}
                onClick={() => {
                  const tekst = afwijzen.notitie.trim()
                  // Bij een afsluitverzoek de toelichting toevoegen, zodat de eerdere notities bewaard blijven.
                  const oud = afwijzen.aanvraag.beoordelingsnotitie?.trim()
                  const notitie = afwijzen.naar === 'afgewezen' ? tekst : `${oud ? `${oud}\n\n` : ''}Afsluiten afgewezen: ${tekst}`
                  verplaats(afwijzen.aanvraag, afwijzen.naar, notitie)
                  setAfwijzen(null)
                }}>
                Afwijzen
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  )
}

function KanbanKaart({
  a, dragging, onDragStart, onDragEnd, onStatus,
}: {
  a: Aanvraag
  dragging: boolean
  onDragStart: (e: DragEvent) => void
  onDragEnd: () => void
  onStatus: (s: StatusKey) => void
}) {
  const sj = useSjablonen()
  const mislukt = aanmakenMislukt(a)
  const verplaatsbaar = mislukt || STATUS_OVERGANGEN[a.status].length > 0
  return (
    <article className={`kcard ${dragging ? 'dragging' : ''}`} draggable={verplaatsbaar} onDragStart={onDragStart} onDragEnd={onDragEnd}>
      <div className="row" style={{ gap: 6 }}>
        <span className="k-num">{a.nummer}</span>
        <span className="spacer" />
        <span className="muted" title={sj.naam(a.sjabloonId)}><Icon name={sj.icoon(a.sjabloonId)} size={16} /></span>
      </div>
      <Link className="k-title" to={`/aanvragen/${a.id}`} draggable={false}>{a.naam}</Link>
      <div className="k-meta">
        <span className="tag">{sj.naam(a.sjabloonId)}</span>
        <span className="tag">{label(AFDELINGEN, a.afdeling)}</span>
      </div>
      {mislukt && <span className="tag tag-danger"><Icon name="info" size={12} /> Aanmaken mislukt</span>}
      {a.status === 'goedgekeurd' && !mislukt && (
        <span className="processing"><span className="spinner" /> Team wordt aangemaakt…</span>
      )}
      {a.status === 'vrijgeven' && (
        <span className="processing"><span className="spinner" /> Eigenaren worden toegevoegd…</span>
      )}
      {a.status === 'archiveren' && (
        <span className="processing"><span className="spinner" /> Team wordt gearchiveerd…</span>
      )}
      {a.status === 'verwijderen' && (
        <span className="processing"><span className="spinner" /> Team wordt verwijderd…</span>
      )}
      {a.status === 'afsluitenAangevraagd' && (
        <span className={`tag ${a.afsluitwijze === 'verwijderen' ? 'tag-danger' : ''}`}
          title={a.afsluitwijze === 'verwijderen' ? verwijderreden(a.verwijderreden)?.label : a.informatiecategorieen?.map((c) => c.naam).join(', ')}>
          <Icon name={a.afsluitwijze === 'verwijderen' ? 'trash' : 'archive'} size={12} />{' '}
          {a.afsluitwijze === 'verwijderen'
            ? `Verwijderen${a.verwijderreden === 'nietGebruikt' ? ': niet gebruikt' : a.verwijderreden === 'klaar' ? ': klaar' : ''}`
            : `Archiveren${a.informatiecategorieen?.length ? `, ${langsteTermijn(a.informatiecategorieen)} jaar` : ''}`}
        </span>
      )}
      {a.status === 'afsluitenAangevraagd' && a.archiveringsreden && (
        <span className="small muted" title={a.archiveringsreden}>
          {a.archiveringAangevraagdDoor ? `${a.archiveringAangevraagdDoor}: ` : ''}“{a.archiveringsreden.length > 90 ? `${a.archiveringsreden.slice(0, 90)}…` : a.archiveringsreden}”
        </span>
      )}
      {a.status === 'aangemaakt' && a.teamUrl && (
        <a className="small" href={a.teamUrl} target="_blank" rel="noreferrer">Team controleren <Icon name="external" size={12} /></a>
      )}
      <div className="k-foot">
        <span>{formatRelatief(a.aangemaaktOp)}</span>
        <span className="owners" title={a.eigenaren.map((e) => e.naam).join(', ')}>
          {a.eigenaren.slice(0, 3).map((e, i) => (
            <span key={e.email} className="avatar sm" style={{ marginLeft: i ? -6 : 0, border: '2px solid #fff' }}>{initials(e.naam)}</span>
          ))}
        </span>
      </div>
      {verplaatsbaar && (<>
        <label className="sr-only" htmlFor={`st-${a.id}`}>Status van {a.naam}</label>
        <select id={`st-${a.id}`} value={a.status} onChange={(e) => onStatus(e.target.value as StatusKey)}>
          {kiesbareStatussen(a.status, a.afsluitwijze, mislukt).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
      </>)}
    </article>
  )
}
