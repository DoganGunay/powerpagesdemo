import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { PersoonZoeker, PersoonChip } from '../components/PersoonZoeker'
import { formatDatumTijd } from '../hooks'
import {
  siteNaam,
  teambeheerService as svc,
  type LogRegel,
  type Privacy,
  type Resultaat,
  type SiteAdresResultaat,
  type SiteTaak,
  type TeamDetail,
} from '../services/teambeheerService'
import type { Persoon } from '../types'

type Tab = 'leden' | 'kanalen' | 'instellingen' | 'logboek'
const TABS: { key: Tab; label: string }[] = [
  { key: 'leden', label: 'Eigenaren en leden' },
  { key: 'kanalen', label: 'Kanalen' },
  { key: 'instellingen', label: 'Naam en privacy' },
  { key: 'logboek', label: 'Logboek' },
]
const aantal = (n: number, een: string, meer: string) => `${n} ${n === 1 ? een : meer}`
const ROL_LABEL = { eigenaar: 'Eigenaar', lid: 'Lid', gast: 'Gast' }

/** Gemeenschappelijke afhandeling van een wijziging: bezig-status, fout, waarschuwingen, melding en opnieuw laden. */
function useActie(herlaad: () => Promise<void>) {
  const [bezig, setBezig] = useState(false)
  const [fout, setFout] = useState<string | null>(null)
  const [waarschuwingen, setWaarschuwingen] = useState<string[]>([])
  const [melding, setMelding] = useState<string | null>(null)
  useEffect(() => {
    if (!melding) return
    const t = window.setTimeout(() => setMelding(null), 3500)
    return () => window.clearTimeout(t)
  }, [melding])
  const voerUit = async (actie: () => Promise<Resultaat | void>, gelukt: string) => {
    setBezig(true)
    setFout(null)
    setWaarschuwingen([])
    try {
      const r = await actie()
      setWaarschuwingen(r?.waarschuwingen ?? [])
      setMelding(gelukt)
      await herlaad()
      return true
    } catch (e) {
      setFout((e as Error).message)
      return false
    } finally {
      setBezig(false)
    }
  }
  return { bezig, fout, waarschuwingen, melding, voerUit }
}

export default function TeambeheerDetail() {
  const { id = '' } = useParams()
  const [team, setTeam] = useState<TeamDetail | null>(null)
  const [laadFout, setLaadFout] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('leden')

  // Graph geeft een verwijderd kanaal soms nog even terug; dat laten we dan weg.
  const verwijderdeKanalen = useRef(new Set<string>())
  const herlaad = useCallback(async () => {
    try {
      const t = await svc.team(id)
      setTeam({ ...t, kanalen: t.kanalen.filter((k) => !verwijderdeKanalen.current.has(k.id)) })
      setLaadFout(null)
    } catch (e) {
      setLaadFout((e as Error).message)
    }
  }, [id])
  useEffect(() => {
    herlaad()
  }, [herlaad])

  const actie = useActie(herlaad)

  if (laadFout && !team) {
    return (
      <div className="container">
        <Link to="/teambeheer" className="btn btn-ghost btn-sm">← Alle teams</Link>
        <div className="alert alert-error" role="alert" style={{ marginTop: 16 }}>{laadFout}</div>
      </div>
    )
  }
  if (!team) return <div className="container"><div className="empty">Team laden…</div></div>

  const alleenLezen = team.gearchiveerd || actie.bezig

  return (
    <div className="container">
      <Link to="/teambeheer" className="btn btn-ghost btn-sm">← Alle teams</Link>
      <div className="section-head">
        <div className="row" style={{ flexWrap: 'nowrap', gap: 14 }}>
          <span className="team-tile" aria-hidden="true">{team.naam.slice(0, 2).toUpperCase()}</span>
          <div>
            <h1 style={{ margin: 0 }}>{team.naam}</h1>
            <div className="meta muted small row" style={{ gap: 12 }}>
              <span><Icon name={team.privacy === 'prive' ? 'lock' : 'user'} size={12} /> {team.privacy === 'prive' ? 'Privé' : 'Openbaar'}</span>
              <span>{aantal(team.leden.filter((l) => l.rol === 'eigenaar').length, 'eigenaar', 'eigenaren')}, {aantal(team.leden.filter((l) => l.rol !== 'eigenaar').length, 'lid', 'leden')}</span>
              {team.gearchiveerd && <span className="tag">Gearchiveerd</span>}
              {team.aanvraag && <Link to={`/aanvragen/${team.aanvraag.id}`}>Aanvraag {team.aanvraag.nummer}</Link>}
            </div>
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {team.teamsUrl && <a className="btn btn-sm" href={team.teamsUrl} target="_blank" rel="noreferrer">Openen in Teams <Icon name="external" size={12} /></a>}
          {team.siteUrl && <a className="btn btn-sm" href={team.siteUrl} target="_blank" rel="noreferrer">SharePoint <Icon name="external" size={12} /></a>}
        </div>
      </div>

      {team.gearchiveerd && (
        <div className="alert alert-info" role="status"><Icon name="archive" /> Dit team is gearchiveerd. Je kunt het bekijken, maar niet wijzigen.</div>
      )}
      {actie.fout && <div className="alert alert-error" role="alert">{actie.fout}</div>}
      {actie.waarschuwingen.map((w) => <div key={w} className="alert alert-warn" role="status"><Icon name="info" /> {w}</div>)}
      {actie.melding && <div className="toast" role="status">{actie.melding}</div>}

      <div className="tabs" role="tablist" aria-label="Teambeheer">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" id={`tab-${t.key}`} aria-selected={tab === t.key} aria-controls={`paneel-${t.key}`}
            className={tab === t.key ? 'active' : undefined} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="card" role="tabpanel" id={`paneel-${tab}`} aria-labelledby={`tab-${tab}`}>
        <div className="card-body stack">
          {tab === 'leden' && <Leden team={team} alleenLezen={alleenLezen} actie={actie} />}
          {tab === 'kanalen' && <Kanalen team={team} alleenLezen={alleenLezen} actie={actie} onVerwijderd={(k) => verwijderdeKanalen.current.add(k)} />}
          {tab === 'instellingen' && <Instellingen team={team} alleenLezen={alleenLezen} actie={actie} herlaad={herlaad} />}
          {tab === 'logboek' && <Logboek teamId={team.id} />}
        </div>
      </div>
    </div>
  )
}

type ActieProps = { team: TeamDetail; alleenLezen: boolean; actie: ReturnType<typeof useActie> }

function Bevestigknop({ label, vraag, onJa, disabled }: { label: string; vraag: string; onJa: () => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  if (!open) return <button type="button" className="btn btn-ghost btn-sm" disabled={disabled} onClick={() => setOpen(true)} aria-label={vraag}><Icon name="trash" size={14} /> {label}</button>
  return (
    <span className="row" style={{ gap: 6 }}>
      <span className="small">{vraag}</span>
      <button type="button" className="btn btn-danger btn-sm" disabled={disabled} onClick={() => { setOpen(false); onJa() }}>Ja</button>
      <button type="button" className="btn btn-sm" onClick={() => setOpen(false)}>Nee</button>
    </span>
  )
}

function Leden({ team, alleenLezen, actie }: ActieProps) {
  const [nieuw, setNieuw] = useState<Persoon | null>(null)
  const [rol, setRol] = useState<'eigenaar' | 'lid'>('lid')
  const eigenaren = team.leden.filter((l) => l.rol === 'eigenaar').length

  const voegToe = async () => {
    if (!nieuw) return
    if (!nieuw.entraId) {
      actie.voerUit(() => Promise.reject(new Error(`${nieuw.naam} heeft geen Entra ID-koppeling en kan niet worden toegevoegd.`)), '')
      return
    }
    const ok = await actie.voerUit(
      () => svc.voegLidToe(team.id, { entraId: nieuw.entraId!, naam: nieuw.naam, email: nieuw.email, rol }),
      `${nieuw.naam} toegevoegd als ${rol}`,
    )
    if (ok) setNieuw(null)
  }

  return (
    <>
      {!alleenLezen && (
        <div className="field">
          <span style={{ fontWeight: 600 }}>Persoon toevoegen</span>
          {nieuw ? (
            <div className="row" style={{ gap: 8 }}>
              <PersoonChip persoon={nieuw} onVerwijder={() => setNieuw(null)} />
              <label className="sr-only" htmlFor="nieuw-rol">Rol</label>
              <select id="nieuw-rol" className="select" value={rol} onChange={(e) => setRol(e.target.value as 'eigenaar' | 'lid')}>
                <option value="lid">Lid</option>
                <option value="eigenaar">Eigenaar</option>
              </select>
              <button type="button" className="btn btn-primary btn-sm" onClick={voegToe} disabled={actie.bezig}><Icon name="plus" size={14} /> Toevoegen</button>
            </div>
          ) : (
            <PersoonZoeker onKies={setNieuw} uitsluiten={team.leden.map((l) => ({ naam: l.naam, email: l.email, entraId: l.userId }))} />
          )}
        </div>
      )}
      <div className="channel-list">
        {team.leden.map((l) => (
          <div key={l.id} className="channel-item">
            <span className="avatar sm" aria-hidden="true">{l.naam.slice(0, 2).toUpperCase()}</span>
            <span>
              <strong>{l.naam}</strong>
              {l.email && <span className="muted small"> · {l.email}</span>}
            </span>
            <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              {l.rol === 'gast' || alleenLezen ? (
                <span className="tag">{ROL_LABEL[l.rol]}</span>
              ) : (
                <>
                  <label className="sr-only" htmlFor={`rol-${l.id}`}>Rol van {l.naam}</label>
                  <select id={`rol-${l.id}`} className="select" style={{ padding: '4px 28px 4px 10px', minHeight: 0 }} value={l.rol} disabled={actie.bezig || (l.rol === 'eigenaar' && eigenaren <= 1)}
                    title={l.rol === 'eigenaar' && eigenaren <= 1 ? 'Een team moet minstens één eigenaar houden' : undefined}
                    onChange={(e) => {
                      const r = e.target.value as 'eigenaar' | 'lid'
                      actie.voerUit(() => svc.wijzigRol(team.id, l.id, r), `${l.naam} is nu ${r}`)
                    }}>
                    <option value="eigenaar">Eigenaar</option>
                    <option value="lid">Lid</option>
                  </select>
                </>
              )}
              {!alleenLezen && !(l.rol === 'eigenaar' && eigenaren <= 1) && (
                <Bevestigknop label="" vraag={`${l.naam} uit het team verwijderen?`} disabled={actie.bezig}
                  onJa={() => actie.voerUit(() => svc.verwijderLid(team.id, l.id), `${l.naam} verwijderd`)} />
              )}
            </span>
          </div>
        ))}
      </div>
    </>
  )
}

function Kanalen({ team, alleenLezen, actie, onVerwijderd }: ActieProps & { onVerwijderd: (kanaalId: string) => void }) {
  const [naam, setNaam] = useState('')
  const [omschrijving, setOmschrijving] = useState('')
  const [prive, setPrive] = useState(false)

  const maak = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!naam.trim()) return
    const ok = await actie.voerUit(() => svc.maakKanaal(team.id, { naam: naam.trim(), omschrijving: omschrijving.trim() || undefined, prive }), `Kanaal ${naam.trim()} toegevoegd`)
    if (ok) {
      setNaam('')
      setOmschrijving('')
      setPrive(false)
    }
  }

  return (
    <>
      <div className="channel-list">
        {team.kanalen.map((k) => (
          <div key={k.id} className="channel-item">
            <span className="hash" aria-hidden="true">{k.type === 'prive' ? <Icon name="lock" size={14} /> : '#'}</span>
            <span>
              <strong>{k.algemeen ? `${k.naam} (Algemeen)` : k.naam}</strong>
              {k.type !== 'standaard' && <span className="tag" style={{ marginLeft: 8 }}>{k.type === 'prive' ? 'Privé' : 'Gedeeld'}</span>}
              {k.omschrijving && <div className="muted small">{k.omschrijving}</div>}
            </span>
            {!alleenLezen && !k.algemeen ? (
              <Bevestigknop label="Verwijderen" vraag={`Kanaal ${k.naam} verwijderen?`} disabled={actie.bezig}
                onJa={() => actie.voerUit(async () => {
                  const r = await svc.verwijderKanaal(team.id, k.id)
                  onVerwijderd(k.id)
                  return r
                }, `Kanaal ${k.naam} verwijderd`)} />
            ) : <span />}
          </div>
        ))}
      </div>
      {!alleenLezen && (
        <form className="stack" onSubmit={maak} style={{ borderTop: '1px solid var(--line)', paddingTop: 16 }}>
          <strong>Kanaal toevoegen</strong>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="k-naam">Naam</label>
              <input id="k-naam" className="input" maxLength={50} value={naam} onChange={(e) => setNaam(e.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="k-oms">Omschrijving (optioneel)</label>
              <input id="k-oms" className="input" value={omschrijving} onChange={(e) => setOmschrijving(e.target.value)} />
            </div>
          </div>
          <label className="row" style={{ gap: 8 }}>
            <input type="checkbox" checked={prive} onChange={(e) => setPrive(e.target.checked)} />
            Privékanaal (alleen zichtbaar voor de leden van het kanaal; de teameigenaren worden eigenaar)
          </label>
          <div><button type="submit" className="btn btn-primary btn-sm" disabled={actie.bezig || !naam.trim()}><Icon name="plus" size={14} /> Kanaal toevoegen</button></div>
          <p className="muted small" style={{ margin: 0 }}>Een verwijderd kanaal kan een Teams-beheerder nog 30 dagen herstellen.</p>
        </form>
      )}
    </>
  )
}

const KLAAR = new Set(['success', 'succeeded', 'failed', 'error', 'suspended'])

function Instellingen({ team, alleenLezen, actie, herlaad }: ActieProps & { herlaad: () => Promise<void> }) {
  const huidigeSite = team.siteUrl?.split('/').filter(Boolean).pop() ?? ''
  const [naam, setNaam] = useState(team.naam)
  const [metSite, setMetSite] = useState(true)
  const [site, setSite] = useState(huidigeSite)
  const [siteAangepast, setSiteAangepast] = useState(false)
  const [controle, setControle] = useState<SiteAdresResultaat | null>(null)
  const [controleFout, setControleFout] = useState<string | null>(null)
  const [taak, setTaak] = useState<SiteTaak | null>(null)
  const [privacy, setPrivacy] = useState<Privacy>(team.privacy)
  const bron = useRef<string>('')

  // Voorstel voor het siteadres volgt de nieuwe naam, tot de informatiebeheerder het zelf aanpast.
  useEffect(() => {
    if (!siteAangepast) setSite(naam.trim() === team.naam ? huidigeSite : siteNaam(naam))
  }, [naam, siteAangepast, team.naam, huidigeSite])

  const siteWijzigt = metSite && Boolean(team.siteUrl) && site !== '' && site.toLowerCase() !== huidigeSite.toLowerCase()

  // Beschikbaarheid van het nieuwe adres controleren (na even niet typen).
  useEffect(() => {
    setControle(null)
    setControleFout(null)
    if (!siteWijzigt || alleenLezen) return
    const t = window.setTimeout(() => {
      svc.siteAdres(team.id, site, true).then(setControle, (e: Error) => setControleFout(e.message))
    }, 500)
    return () => window.clearTimeout(t)
  }, [site, siteWijzigt, team.id, alleenLezen])

  // Hernoemtaak volgen tot hij klaar is. Elke ronde plant de volgende, ook als een statusvraag mislukt
  // of (nog) geen taak teruggeeft.
  const [peiling, setPeiling] = useState(0)
  useEffect(() => {
    if (!taak || KLAAR.has(taak.status.toLowerCase()) || !bron.current) return
    let actief = true
    const t = window.setTimeout(() => {
      svc
        .siteAdresStatus(team.id, bron.current)
        .then((r) => { if (actief && r.taak) setTaak(r.taak) }, () => undefined)
        .finally(() => { if (actief) setPeiling((n) => n + 1) })
    }, 15000)
    return () => {
      actief = false
      window.clearTimeout(t)
    }
  }, [taak, peiling, team.id])
  useEffect(() => {
    if (taak && taak.status.toLowerCase().startsWith('succe')) herlaad()
  }, [taak, herlaad])

  const naamGewijzigd = naam.trim() !== team.naam
  const opslaan = async (e: React.FormEvent) => {
    e.preventDefault()
    let siteResultaat: SiteAdresResultaat | undefined
    await actie.voerUit(async () => {
      const r = naamGewijzigd ? await svc.wijzig(team.id, { naam: naam.trim() }) : { waarschuwingen: [] }
      if (siteWijzigt) {
        siteResultaat = await svc.siteAdres(team.id, site, false)
        if (!siteResultaat.vrij) throw new Error(`Naam is gewijzigd, maar het adres ${siteResultaat.nieuw} is al in gebruik.`)
        bron.current = siteResultaat.huidig
        setTaak(siteResultaat.taak ?? { status: 'Queued' })
        setSiteAangepast(false)
      }
      return { waarschuwingen: [...r.waarschuwingen, ...(siteResultaat?.waarschuwingen ?? [])] }
    }, siteWijzigt ? 'Naam opgeslagen, siteadres wordt gewijzigd' : 'Naam opgeslagen')
  }

  return (
    <>
      <form className="stack" onSubmit={opslaan}>
        <h3 style={{ margin: 0 }}>Naam</h3>
        <div className="field">
          <label htmlFor="t-naam">Teamnaam</label>
          <input id="t-naam" className="input" value={naam} maxLength={256} disabled={alleenLezen} onChange={(e) => setNaam(e.target.value)} />
        </div>
        {!team.siteUrl && (
          <span className="hint">Het adres van de SharePoint-site is nu niet op te halen. Dat kan gebeuren als het adres net is gewijzigd; probeer het later opnieuw.</span>
        )}
        {team.siteUrl && (
          <>
            <label className="row" style={{ gap: 8 }}>
              <input type="checkbox" checked={metSite} disabled={alleenLezen} onChange={(e) => setMetSite(e.target.checked)} />
              Ook het adres van de SharePoint-site wijzigen
            </label>
            {metSite && (
              <div className="field">
                <label htmlFor="t-site">Siteadres</label>
                <div className="row" style={{ gap: 0, flexWrap: 'nowrap' }}>
                  <span className="muted small" style={{ whiteSpace: 'nowrap' }}>{team.siteUrl.slice(0, team.siteUrl.length - huidigeSite.length)}</span>
                  <input id="t-site" className="input" value={site} disabled={alleenLezen} style={{ minWidth: 0 }}
                    onChange={(e) => { setSite(e.target.value.replace(/\s/g, '')); setSiteAangepast(true) }} />
                </div>
                <span className="hint">
                  {!siteWijzigt && 'Het adres blijft gelijk.'}
                  {siteWijzigt && !controle && !controleFout && 'Beschikbaarheid controleren…'}
                  {controle && (controle.vrij ? '✓ Dit adres is vrij. SharePoint zet een doorverwijzing op het oude adres.' : '✗ Dit adres is al in gebruik.')}
                  {controleFout}
                </span>
              </div>
            )}
          </>
        )}
        {taak && (
          <div className={`alert ${taak.fout || taak.status.toLowerCase() === 'failed' ? 'alert-error' : taak.status.toLowerCase().startsWith('succe') ? 'alert-ok' : 'alert-info'}`} role="status">
            <Icon name="info" />
            <div>
              Siteadres wijzigen: <strong>{taak.status}</strong>
              {taak.fout && <> · {taak.fout}</>}
              {!KLAAR.has(taak.status.toLowerCase()) && ' (dit kan enkele minuten duren; de status wordt elke 15 seconden bijgewerkt)'}
            </div>
          </div>
        )}
        <div>
          <button type="submit" className="btn btn-primary btn-sm"
            disabled={alleenLezen || (!naamGewijzigd && !siteWijzigt) || !naam.trim() || (siteWijzigt && !controle?.vrij)}>
            Naam opslaan
          </button>
        </div>
        <p className="muted small" style={{ margin: 0 }}>Het e-mailadres van de groep ({team.mail ?? 'onbekend'}) verandert niet mee.</p>
      </form>

      <form className="stack" style={{ borderTop: '1px solid var(--line)', paddingTop: 16 }}
        onSubmit={(e) => { e.preventDefault(); actie.voerUit(() => svc.wijzig(team.id, { privacy }), 'Privacy opgeslagen') }}>
        <h3 style={{ margin: 0 }}>Privacy</h3>
        <div className="choice-grid" role="radiogroup" aria-label="Privacy">
          <label className="choice">
            <input type="radio" name="privacy" checked={privacy === 'prive'} disabled={alleenLezen} onChange={() => setPrivacy('prive')} />
            <span className="ico"><Icon name="lock" /></span>
            <span><span className="t">Privé</span><span className="d">Alleen eigenaren kunnen mensen toevoegen.</span></span>
          </label>
          <label className="choice">
            <input type="radio" name="privacy" checked={privacy === 'openbaar'} disabled={alleenLezen} onChange={() => setPrivacy('openbaar')} />
            <span className="ico"><Icon name="user" /></span>
            <span><span className="t">Openbaar</span><span className="d">Iedereen in de organisatie kan het team vinden en lid worden.</span></span>
          </label>
        </div>
        <div><button type="submit" className="btn btn-primary btn-sm" disabled={alleenLezen || privacy === team.privacy}>Privacy opslaan</button></div>
      </form>
    </>
  )
}

function Logboek({ teamId }: { teamId: string }) {
  const [regels, setRegels] = useState<LogRegel[] | null>(null)
  const [fout, setFout] = useState<string | null>(null)
  useEffect(() => {
    svc.logboek(teamId).then(setRegels, (e: Error) => setFout(e.message))
  }, [teamId])
  if (fout) return <div className="alert alert-error" role="alert">{fout}</div>
  if (!regels) return <div className="empty">Laden…</div>
  if (!regels.length) return <div className="empty">Nog geen wijzigingen via Teambeheer.</div>
  return (
    <ul className="timeline">
      {regels.map((r, i) => (
        <li key={i} className="done">
          <span className="tdot"><Icon name="check" size={12} /></span>
          <div>
            <div className="tl">{r.actie}</div>
            <div className="small">{r.details}</div>
            <div className="ts">{formatDatumTijd(r.op)} · {r.door}</div>
          </div>
        </li>
      ))}
    </ul>
  )
}
