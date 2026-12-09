import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Icon, TYPE_ICON } from '../components/Icon'
import { AFDELINGEN, STANDAARD_KANALEN, THEMAS, TYPE_TEAM, label } from '../data/options'
import { aanvraagService } from '../services/aanvraagService'
import { displayName, getCurrentUser, initials } from '../services/auth'
import type { Kanaal, Persoon } from '../types'

const PREFIX: Record<number, string> = { 100000000: 'PRJ', 100000001: 'KEN', 100000002: 'OVL', 100000003: 'SAM' }

const KANAAL_SUGGESTIES: Record<number, string[]> = {
  100000000: ['Planning', 'Documenten', 'Stuurgroep', 'Risico’s & issues'],
  100000001: ['Protocollen', 'Literatuur', 'Casuïstiek', 'Scholing'],
  100000002: ['Agenda & notulen', 'Actielijst', 'Besluiten'],
  100000003: ['Roosters', 'Overdracht', 'Werkafspraken', 'Kwaliteit'],
}

const STAPPEN = [
  { titel: 'Type en naam', sub: 'Waarvoor is het team?' },
  { titel: 'Organisatie', sub: 'Afdeling, thema en verantwoordelijke' },
  { titel: 'Eigenaren', sub: 'Wie beheert het team?' },
  { titel: 'Kanalen', sub: 'Hoe is het team ingedeeld?' },
  { titel: 'Controleren', sub: 'Overzicht en indienen' },
]

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

interface FormState {
  typeTeam?: number
  naam: string
  omschrijving: string
  afdeling?: number
  thema?: number
  verantwoordelijkeNaam: string
  verantwoordelijkeEmail: string
  eigenaren: Persoon[]
  kanalen: Kanaal[]
}

type Errors = Partial<Record<string, string>>

function validate(stap: number, f: FormState): Errors {
  const e: Errors = {}
  if (stap === 0) {
    if (!f.typeTeam) e.typeTeam = 'Kies een type team.'
    if (f.naam.trim().length < 3) e.naam = 'Geef het team een naam van minimaal 3 tekens.'
    else if (f.naam.length > 60) e.naam = 'Gebruik maximaal 60 tekens.'
  }
  if (stap === 1) {
    if (!f.afdeling) e.afdeling = 'Kies een afdeling.'
    if (!f.thema) e.thema = 'Kies een thema.'
    if (!f.verantwoordelijkeNaam.trim()) e.verantwoordelijkeNaam = 'Vul de naam van de verantwoordelijke in.'
    if (!EMAIL_RE.test(f.verantwoordelijkeEmail)) e.verantwoordelijkeEmail = 'Vul een geldig e-mailadres in.'
  }
  if (stap === 2 && f.eigenaren.length < 2) e.eigenaren = 'Een team heeft minimaal twee eigenaren nodig.'
  return e
}

export default function NieuweAanvraag() {
  const user = getCurrentUser()!
  const ik: Persoon = { naam: displayName(user), email: user.email ?? user.userName }

  const [stap, setStap] = useState(0)
  const [bereikt, setBereikt] = useState(0)
  const [errors, setErrors] = useState<Errors>({})
  const [bezig, setBezig] = useState(false)
  const [fout, setFout] = useState<string | null>(null)
  const [ingediendId, setIngediendId] = useState<string | null>(null)
  const [f, setF] = useState<FormState>({
    naam: '',
    omschrijving: '',
    verantwoordelijkeNaam: '',
    verantwoordelijkeEmail: '',
    eigenaren: [ik],
    kanalen: [],
  })
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setF((s) => ({ ...s, [key]: value }))

  const volledigeNaam = useMemo(
    () => (f.typeTeam ? `${PREFIX[f.typeTeam]} - ${f.naam.trim() || '…'}` : f.naam.trim() || '…'),
    [f.typeTeam, f.naam],
  )

  const naar = (doel: number) => {
    if (doel > stap) {
      for (let s = stap; s < doel; s++) {
        const e = validate(s, f)
        if (Object.keys(e).length) {
          setStap(s)
          setErrors(e)
          return
        }
      }
    }
    setErrors({})
    setStap(doel)
    setBereikt((b) => Math.max(b, doel))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const indienen = async () => {
    setBezig(true)
    setFout(null)
    try {
      const id = await aanvraagService.indienen({
        typeTeam: f.typeTeam!,
        naam: volledigeNaam,
        omschrijving: f.omschrijving.trim() || undefined,
        afdeling: f.afdeling!,
        thema: f.thema!,
        verantwoordelijke: { naam: f.verantwoordelijkeNaam.trim(), email: f.verantwoordelijkeEmail.trim() },
        eigenaren: f.eigenaren,
        kanalen: f.kanalen,
      })
      setIngediendId(id)
    } catch (e) {
      setFout((e as Error).message)
    } finally {
      setBezig(false)
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (stap < STAPPEN.length - 1) naar(stap + 1)
    else indienen()
  }

  if (ingediendId) {
    return (
      <div className="container">
        <div className="card login-panel" style={{ maxWidth: 560 }}>
          <div className="card-body stack" style={{ alignItems: 'center' }}>
            <span className="brand-mark" style={{ width: 56, height: 56, borderRadius: '50%', background: 'var(--ok)' }}>
              <Icon name="check" size={28} />
            </span>
            <h1 style={{ fontSize: '1.6rem', margin: 0 }}>Aanvraag ingediend</h1>
            <p className="muted" style={{ margin: 0 }}>
              Je aanvraag voor <strong>{volledigeNaam}</strong> staat klaar bij informatiebeheer. Je kunt de voortgang
              volgen bij Mijn aanvragen.
            </p>
            <div className="row" style={{ justifyContent: 'center' }}>
              <Link className="btn btn-primary" to={`/aanvragen/${ingediendId}`}>Aanvraag bekijken</Link>
              <Link className="btn" to="/">Naar start</Link>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="container">
      <h1>Nieuw team aanvragen</h1>
      <p className="muted">Vul de gegevens in. Informatiebeheer controleert je aanvraag voordat het team wordt aangemaakt.</p>

      <div className="wizard" style={{ marginTop: 24 }}>
        <nav aria-label="Stappen" className="card">
          <ol className="stepper">
            {STAPPEN.map((s, i) => (
              <li key={s.titel} className={i === stap ? 'current' : i < stap || i <= bereikt ? (i < stap ? 'done' : '') : ''}>
                <button type="button" onClick={() => naar(i)} disabled={i > bereikt} aria-current={i === stap ? 'step' : undefined}>
                  <span className="dot">{i < stap ? <Icon name="check" size={14} /> : i + 1}</span>
                  <span className="lbl">{s.titel}<small>{s.sub}</small></span>
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <form className="card" onSubmit={onSubmit} noValidate>
          <div className="card-head">
            <h2>{STAPPEN[stap].titel}</h2>
            <span className="spacer" />
            <span className="muted small">Stap {stap + 1} van {STAPPEN.length}</span>
          </div>
          <div className="card-body stack" style={{ gap: 22 }}>
            {stap === 0 && (
              <>
                <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
                  <legend className="field-label" style={{ marginBottom: 8 }}>Type team</legend>
                  <div className="choice-grid">
                    {TYPE_TEAM.map((t) => (
                      <label className="choice" key={t.value}>
                        <input type="radio" name="typeTeam" checked={f.typeTeam === t.value} onChange={() => set('typeTeam', t.value)} />
                        <span className="ico"><Icon name={TYPE_ICON[t.value]} /></span>
                        <span>
                          <span className="t">{t.label}</span>
                          <span className="d">{t.omschrijving}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  {errors.typeTeam && <span className="error">{errors.typeTeam}</span>}
                </fieldset>
                <div className="field">
                  <label htmlFor="naam">Naam van het team</label>
                  <input id="naam" className="input" value={f.naam} maxLength={60} aria-invalid={!!errors.naam}
                    placeholder="Bijvoorbeeld: Nieuwbouw SEH" onChange={(e) => set('naam', e.target.value)} />
                  <span className="hint">Het voorvoegsel volgt uit het type team, volgens de naamconventie.</span>
                  {errors.naam && <span className="error">{errors.naam}</span>}
                  <div className="name-preview" aria-live="polite">
                    <span className="team-tile">{f.typeTeam ? PREFIX[f.typeTeam] : '?'}</span>
                    <div>
                      <div className="small muted">Zo heet het team in Teams</div>
                      <strong>{volledigeNaam}</strong>
                    </div>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="omschrijving">Omschrijving <span className="muted">(optioneel)</span></label>
                  <textarea id="omschrijving" className="textarea" value={f.omschrijving}
                    placeholder="Waarvoor gaat het team gebruikt worden en wie werken erin samen?"
                    onChange={(e) => set('omschrijving', e.target.value)} />
                </div>
              </>
            )}

            {stap === 1 && (
              <>
                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="afdeling">Afdeling</label>
                    <select id="afdeling" className="select" value={f.afdeling ?? ''} aria-invalid={!!errors.afdeling}
                      onChange={(e) => set('afdeling', Number(e.target.value) || undefined)}>
                      <option value="">Kies een afdeling</option>
                      {AFDELINGEN.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                    {errors.afdeling && <span className="error">{errors.afdeling}</span>}
                  </div>
                  <div className="field">
                    <label htmlFor="thema">Thema</label>
                    <select id="thema" className="select" value={f.thema ?? ''} aria-invalid={!!errors.thema}
                      onChange={(e) => set('thema', Number(e.target.value) || undefined)}>
                      <option value="">Kies een thema</option>
                      {THEMAS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                    {errors.thema && <span className="error">{errors.thema}</span>}
                  </div>
                </div>
                <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 12 }}>
                  <legend className="field-label" style={{ marginBottom: 4 }}>Verantwoordelijke</legend>
                  <span className="hint muted small" style={{ marginTop: -6 }}>
                    De leidinggevende of projectleider die inhoudelijk verantwoordelijk is voor het team.
                  </span>
                  <div className="grid-2">
                    <div className="field">
                      <label htmlFor="vnaam">Naam</label>
                      <input id="vnaam" className="input" value={f.verantwoordelijkeNaam} aria-invalid={!!errors.verantwoordelijkeNaam}
                        onChange={(e) => set('verantwoordelijkeNaam', e.target.value)} />
                      {errors.verantwoordelijkeNaam && <span className="error">{errors.verantwoordelijkeNaam}</span>}
                    </div>
                    <div className="field">
                      <label htmlFor="vemail">E-mailadres</label>
                      <input id="vemail" type="email" className="input" value={f.verantwoordelijkeEmail} aria-invalid={!!errors.verantwoordelijkeEmail}
                        onChange={(e) => set('verantwoordelijkeEmail', e.target.value)} />
                      {errors.verantwoordelijkeEmail && <span className="error">{errors.verantwoordelijkeEmail}</span>}
                    </div>
                  </div>
                  <div>
                    <button type="button" className="btn btn-sm" onClick={() => setF((s) => ({ ...s, verantwoordelijkeNaam: ik.naam, verantwoordelijkeEmail: ik.email }))}>
                      Ik ben zelf verantwoordelijk
                    </button>
                  </div>
                </fieldset>
              </>
            )}

            {stap === 2 && <EigenarenStap f={f} set={set} error={errors.eigenaren} ik={ik} />}
            {stap === 3 && <KanalenStap f={f} set={set} />}
            {stap === 4 && (
              <div className="summary stack">
                <dl>
                  <dt>Type team</dt><dd>{label(TYPE_TEAM, f.typeTeam)}</dd>
                  <dt>Naam van het team</dt><dd>{volledigeNaam}</dd>
                  {f.omschrijving && (<><dt>Omschrijving</dt><dd>{f.omschrijving}</dd></>)}
                  <dt>Afdeling</dt><dd>{label(AFDELINGEN, f.afdeling)}</dd>
                  <dt>Thema</dt><dd>{label(THEMAS, f.thema)}</dd>
                  <dt>Verantwoordelijke</dt><dd>{f.verantwoordelijkeNaam} <span className="muted">({f.verantwoordelijkeEmail})</span></dd>
                  <dt>Eigenaren</dt>
                  <dd><div className="chips">{f.eigenaren.map((p) => <span className="chip" key={p.email}><span className="avatar sm">{initials(p.naam)}</span>{p.naam}</span>)}</div></dd>
                  <dt>Kanalen</dt>
                  <dd><div className="chips">{[...STANDAARD_KANALEN.map((n) => ({ naam: n, prive: false })), ...f.kanalen].map((k) => <span className="tag" key={k.naam}># {k.naam}{k.prive ? ' (privé)' : ''}</span>)}</div></dd>
                </dl>
                <div className="alert alert-info"><Icon name="info" /> Na indienen kun je de aanvraag niet meer wijzigen. Informatiebeheer neemt contact op als er iets ontbreekt.</div>
                {fout && <div className="alert alert-error">{fout}</div>}
              </div>
            )}
          </div>
          <div className="wizard-foot">
            {stap > 0 && (
              <button type="button" className="btn" onClick={() => naar(stap - 1)}>
                <Icon name="arrowLeft" size={16} /> Vorige
              </button>
            )}
            <span className="spacer" />
            {stap < STAPPEN.length - 1 ? (
              <button type="submit" className="btn btn-primary">Volgende <Icon name="arrowRight" size={16} /></button>
            ) : (
              <button type="submit" className="btn btn-teams" disabled={bezig}>
                {bezig ? <span className="spinner" /> : <Icon name="check" size={16} />} Aanvraag indienen
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  )
}

type SetFn = <K extends keyof FormState>(key: K, value: FormState[K]) => void

function EigenarenStap({ f, set, error, ik }: { f: FormState; set: SetFn; error?: string; ik: Persoon }) {
  const [naam, setNaam] = useState('')
  const [email, setEmail] = useState('')
  const [fout, setFout] = useState<string | null>(null)

  const toevoegen = (p: Persoon) => {
    if (f.eigenaren.some((e) => e.email.toLowerCase() === p.email.toLowerCase())) {
      setFout(`${p.naam} staat al in de lijst.`)
      return
    }
    set('eigenaren', [...f.eigenaren, p])
    setFout(null)
  }
  const voegToe = () => {
    if (!naam.trim() || !EMAIL_RE.test(email)) {
      setFout('Vul een naam en een geldig e-mailadres in.')
      return
    }
    toevoegen({ naam: naam.trim(), email: email.trim() })
    setNaam('')
    setEmail('')
  }
  const verantwoordelijke = f.verantwoordelijkeEmail ? { naam: f.verantwoordelijkeNaam, email: f.verantwoordelijkeEmail } : null

  return (
    <>
      <p className="muted" style={{ margin: 0 }}>
        Eigenaren beheren de leden, kanalen en instellingen van het team. Kies er minimaal twee, zodat het team
        beheerd blijft bij afwezigheid.
      </p>
      <div className="chips" aria-live="polite">
        {f.eigenaren.map((p) => (
          <span className="chip" key={p.email}>
            <span className="avatar sm">{initials(p.naam)}</span>
            <span>{p.naam} <span className="muted small">{p.email}</span></span>
            <button type="button" aria-label={`${p.naam} verwijderen`} onClick={() => set('eigenaren', f.eigenaren.filter((e) => e !== p))}>
              <Icon name="x" size={14} />
            </button>
          </span>
        ))}
        {!f.eigenaren.length && <span className="muted small">Nog geen eigenaren toegevoegd.</span>}
      </div>
      {error && <span className="error" style={{ color: 'var(--danger)', fontSize: '0.86rem' }}>{error}</span>}
      <div className="grid-2" style={{ alignItems: 'end' }}>
        <div className="field">
          <label htmlFor="enaam">Naam</label>
          <input id="enaam" className="input" value={naam} onChange={(e) => setNaam(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="eemail">E-mailadres</label>
          <input id="eemail" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); voegToe() } }} />
        </div>
      </div>
      {fout && <span style={{ color: 'var(--danger)', fontSize: '0.86rem' }}>{fout}</span>}
      <div className="row">
        <button type="button" className="btn btn-primary btn-sm" onClick={voegToe}><Icon name="plus" size={16} /> Eigenaar toevoegen</button>
        {!f.eigenaren.some((e) => e.email === ik.email) && (
          <button type="button" className="btn btn-sm" onClick={() => toevoegen(ik)}>Mijzelf toevoegen</button>
        )}
        {verantwoordelijke && !f.eigenaren.some((e) => e.email.toLowerCase() === verantwoordelijke.email.toLowerCase()) && (
          <button type="button" className="btn btn-sm" onClick={() => toevoegen(verantwoordelijke)}>
            {verantwoordelijke.naam} (verantwoordelijke) toevoegen
          </button>
        )}
      </div>
    </>
  )
}

function KanalenStap({ f, set }: { f: FormState; set: SetFn }) {
  const [naam, setNaam] = useState('')
  const [omschrijving, setOmschrijving] = useState('')
  const [prive, setPrive] = useState(false)
  const [fout, setFout] = useState<string | null>(null)

  const bestaat = (n: string) =>
    [...STANDAARD_KANALEN, ...f.kanalen.map((k) => k.naam)].some((x) => x.toLowerCase() === n.trim().toLowerCase())

  const voegToe = (k: Kanaal) => {
    if (!k.naam.trim()) return setFout('Geef het kanaal een naam.')
    if (bestaat(k.naam)) return setFout(`Kanaal "${k.naam}" bestaat al.`)
    set('kanalen', [...f.kanalen, { ...k, naam: k.naam.trim() }])
    setNaam('')
    setOmschrijving('')
    setPrive(false)
    setFout(null)
  }

  const suggesties = (f.typeTeam ? KANAAL_SUGGESTIES[f.typeTeam] : []).filter((s) => !bestaat(s))

  return (
    <>
      <p className="muted" style={{ margin: 0 }}>
        Elk team krijgt automatisch het kanaal Algemeen. Voeg de kanalen toe die je vanaf de start nodig hebt.
        Eigenaren kunnen later zelf kanalen toevoegen.
      </p>
      <div className="channel-list">
        <div className="channel-item">
          <span className="hash">#</span>
          <span><strong>Algemeen</strong> <span className="muted small">Standaardkanaal</span></span>
          <span className="tag">Vast</span>
        </div>
        {f.kanalen.map((k) => (
          <div className="channel-item" key={k.naam}>
            <span className="hash">#</span>
            <span>
              <strong>{k.naam}</strong> {k.prive && <span className="tag"><Icon name="lock" size={11} /> Privé</span>}
              {k.omschrijving && <span className="muted small" style={{ display: 'block' }}>{k.omschrijving}</span>}
            </span>
            <button type="button" className="btn btn-ghost btn-sm" aria-label={`Kanaal ${k.naam} verwijderen`}
              onClick={() => set('kanalen', f.kanalen.filter((x) => x !== k))}>
              <Icon name="x" size={16} />
            </button>
          </div>
        ))}
      </div>
      {suggesties.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <span className="small muted">Veelgebruikt bij dit type team:</span>
          <div className="chips">
            {suggesties.map((s) => (
              <button type="button" key={s} className="btn btn-sm" onClick={() => voegToe({ naam: s })}>
                <Icon name="plus" size={14} /> {s}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="card" style={{ boxShadow: 'none', background: 'var(--bg)' }}>
        <div className="card-body stack" style={{ padding: 16, gap: 12 }}>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="knaam">Kanaalnaam</label>
              <input id="knaam" className="input" value={naam} maxLength={50} onChange={(e) => setNaam(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); voegToe({ naam, omschrijving, prive }) } }} />
            </div>
            <div className="field">
              <label htmlFor="komschrijving">Omschrijving <span className="muted">(optioneel)</span></label>
              <input id="komschrijving" className="input" value={omschrijving} onChange={(e) => setOmschrijving(e.target.value)} />
            </div>
          </div>
          <label className="row small" style={{ gap: 8 }}>
            <input type="checkbox" checked={prive} onChange={(e) => setPrive(e.target.checked)} />
            Privékanaal (alleen zichtbaar voor toegevoegde leden)
          </label>
          {fout && <span style={{ color: 'var(--danger)', fontSize: '0.86rem' }}>{fout}</span>}
          <div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => voegToe({ naam, omschrijving, prive })}>
              <Icon name="plus" size={16} /> Kanaal toevoegen
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
