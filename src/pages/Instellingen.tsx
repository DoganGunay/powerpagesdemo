import { useMemo, useState } from 'react'
import { Icon } from '../components/Icon'
import { useAanvragen } from '../hooks'
import { useSjablonen } from '../sjablonen'
import { INSTELLING_GROEPEN, SJABLOON_ICONEN, STANDAARD_INSTELLINGEN } from '../data/teaminstellingen'
import { controleerSjabloon, isLaatsteActieve, sjabloonService } from '../services/sjabloonService'
import type { NieuwSjabloon, Teamsjabloon } from '../types'

type Concept = NieuwSjabloon & { id?: string }

/**
 * Instellingen voor informatiebeheerders. Voor nu alleen de sjablonen: het type team dat een aanvrager kiest, met de
 * Teams-instellingen waarmee het team wordt aangemaakt.
 */
export default function Instellingen() {
  const sj = useSjablonen()
  const { items: aanvragen } = useAanvragen(false)
  const [concept, setConcept] = useState<Concept | null>(null)
  const [melding, setMelding] = useState<{ type: 'ok' | 'error'; tekst: string } | null>(null)
  const [bezig, setBezig] = useState<string | null>(null)
  const [bevestig, setBevestig] = useState<string | null>(null)

  /** Hoeveel aanvragen elk sjabloon gebruiken. Een gebruikt sjabloon kan alleen worden gedeactiveerd. */
  const gebruik = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of aanvragen) if (a.sjabloonId) m.set(a.sjabloonId, (m.get(a.sjabloonId) ?? 0) + 1)
    return m
  }, [aanvragen])

  const doe = async (sleutel: string, actie: () => Promise<unknown>, ok: string) => {
    setBezig(sleutel)
    setMelding(null)
    try {
      await actie()
      setMelding({ type: 'ok', tekst: ok })
      return true
    } catch (e) {
      setMelding({ type: 'error', tekst: (e as Error).message })
      return false
    } finally {
      setBezig(null)
      setBevestig(null)
    }
  }

  const nieuw = () => {
    setMelding(null)
    setConcept({
      naam: '',
      omschrijving: '',
      voorvoegsel: '',
      icoon: 'teams',
      volgorde: (Math.max(0, ...sj.sjablonen.map((s) => s.volgorde)) || 0) + 10,
      actief: true,
      instellingen: { ...STANDAARD_INSTELLINGEN },
    })
  }

  /** Wisselt de volgorde met de buur erboven of eronder. */
  const verschuif = (s: Teamsjabloon, richting: -1 | 1) => {
    const lijst = sj.sjablonen
    const i = lijst.findIndex((x) => x.id === s.id)
    if (!lijst[i + richting]) return
    // De hele lijst opnieuw nummeren (10, 20, …): na verwijderen kunnen er gaten of gelijke waarden zijn, en dan zou
    // alleen het paar nummeren kunnen botsen met een ander sjabloon. Alleen gewijzigde sjablonen worden opgeslagen.
    const nieuw = [...lijst]
    ;[nieuw[i], nieuw[i + richting]] = [nieuw[i + richting], nieuw[i]]
    const gewijzigd = nieuw.map((x, n) => ({ ...x, volgorde: (n + 1) * 10 })).filter((x) => x.volgorde !== lijst.find((o) => o.id === x.id)!.volgorde)
    doe(`volgorde-${s.id}`, async () => {
      for (const x of gewijzigd) await sjabloonService.opslaan(x)
    }, 'Volgorde aangepast.')
  }

  if (concept)
    return (
      <SjabloonEditor
        concept={concept}
        alle={sj.sjablonen}
        bezig={bezig === 'opslaan'}
        fout={melding?.type === 'error' ? melding.tekst : null}
        onWijzig={setConcept}
        onAnnuleer={() => { setConcept(null); setMelding(null) }}
        onOpslaan={async () => {
          const gelukt = await doe('opslaan', () => sjabloonService.opslaan(concept), `Sjabloon "${concept.naam.trim()}" opgeslagen.`)
          if (gelukt) setConcept(null)
        }}
      />
    )

  return (
    <div className="container">
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <h1 style={{ margin: 0 }}>Instellingen</h1>
          <p className="muted" style={{ margin: 0 }}>
            Sjablonen bepalen welk type team een medewerker kan aanvragen, en met welke Teams-instellingen het team wordt aangemaakt.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={nieuw}><Icon name="plus" /> Nieuw sjabloon</button>
      </div>

      {melding && <div className={`alert alert-${melding.type}`} role={melding.type === 'error' ? 'alert' : 'status'} style={{ marginBottom: 16 }}>{melding.tekst}</div>}
      {sj.fout && <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>{sj.fout}</div>}

      <div className="card req-list">
        {sj.laden && <div className="empty">Sjablonen laden…</div>}
        {!sj.laden && !sj.sjablonen.length && <div className="empty">Er zijn nog geen sjablonen. Maak er een aan, anders kan niemand een team aanvragen.</div>}
        {sj.sjablonen.map((s, i) => {
          const aantal = gebruik.get(s.id) ?? 0
          const laatste = s.actief && isLaatsteActieve(s.id, sj.sjablonen)
          return (
            <div key={s.id} className="req-row sjabloon-row">
              <div className="row" style={{ flexWrap: 'nowrap', gap: 14 }}>
                <span className="team-tile" aria-hidden="true"><Icon name={s.icoon} /></span>
                <div>
                  <button type="button" className="title linkknop" onClick={() => { setMelding(null); setConcept({ ...s }) }}>{s.naam}</button>
                  <div className="meta">
                    <span className="tag">{s.voorvoegsel}</span>
                    <span><Icon name={s.instellingen.zichtbaarheid === 'openbaar' ? 'user' : 'lock'} size={12} /> {s.instellingen.zichtbaarheid === 'openbaar' ? 'Openbaar' : 'Privé'}</span>
                    <span>{aantal === 0 ? 'Nog niet gebruikt' : `Gebruikt door ${aantal} aanvra${aantal === 1 ? 'ag' : 'gen'}`}</span>
                    {!s.actief && <span className="tag tag-danger">Inactief</span>}
                  </div>
                  {s.omschrijving && <div className="small muted" style={{ marginTop: 4 }}>{s.omschrijving}</div>}
                </div>
              </div>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-ghost btn-sm" title="Omhoog" aria-label={`${s.naam} omhoog`} disabled={i === 0 || !!bezig} onClick={() => verschuif(s, -1)}>↑</button>
                <button type="button" className="btn btn-ghost btn-sm" title="Omlaag" aria-label={`${s.naam} omlaag`} disabled={i === sj.sjablonen.length - 1 || !!bezig} onClick={() => verschuif(s, 1)}>↓</button>
                <button type="button" className="btn btn-sm" onClick={() => { setMelding(null); setConcept({ ...s }) }}>Bewerken</button>
                {s.actief ? (
                  <button type="button" className="btn btn-sm" disabled={!!bezig || laatste}
                    title={laatste ? 'Er moet minstens één actief sjabloon blijven.' : 'Niet meer te kiezen in het formulier; bestaande aanvragen houden het.'}
                    onClick={() => doe(`actief-${s.id}`, () => sjabloonService.zetActief(s.id, false), `"${s.naam}" is gedeactiveerd.`)}>
                    Deactiveren
                  </button>
                ) : (
                  <button type="button" className="btn btn-sm" disabled={!!bezig}
                    onClick={() => doe(`actief-${s.id}`, () => sjabloonService.zetActief(s.id, true), `"${s.naam}" is weer actief.`)}>
                    Activeren
                  </button>
                )}
                {bevestig === s.id ? (
                  <>
                    <span className="small">Echt verwijderen?</span>
                    <button type="button" className="btn btn-danger btn-sm" disabled={!!bezig}
                      onClick={() => doe(`verwijder-${s.id}`, () => sjabloonService.verwijderen(s.id), `"${s.naam}" is verwijderd.`)}>
                      Ja, verwijderen
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setBevestig(null)}>Nee</button>
                  </>
                ) : (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={!!bezig || aantal > 0 || laatste}
                    title={aantal > 0 ? 'In gebruik door aanvragen: deactiveer het in plaats daarvan.' : laatste ? 'Er moet minstens één actief sjabloon blijven.' : 'Verwijderen'}
                    onClick={() => setBevestig(s.id)}>
                    <Icon name="trash" size={16} /> Verwijderen
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <p className="small muted" style={{ marginTop: 12 }}>
        Een sjabloon dat een aanvraag gebruikt, kun je niet verwijderen, wel deactiveren. Bij Goedkeuren worden de
        instellingen in de aanvraag vastgelegd; latere wijzigingen aan het sjabloon gelden alleen voor nieuwe goedkeuringen.
      </p>
    </div>
  )
}

function SjabloonEditor({ concept, alle, bezig, fout, onWijzig, onAnnuleer, onOpslaan }: {
  concept: Concept
  alle: Teamsjabloon[]
  bezig: boolean
  fout: string | null
  onWijzig: (c: Concept) => void
  onAnnuleer: () => void
  onOpslaan: () => void
}) {
  const [getoond, setGetoond] = useState(false)
  const fouten = controleerSjabloon(concept, alle)
  const zichtbaar = (veld: string) => (getoond ? fouten[veld] : undefined)
  const set = <K extends keyof Concept>(k: K, v: Concept[K]) => onWijzig({ ...concept, [k]: v })
  const zetInstelling = <K extends keyof Concept['instellingen']>(k: K, v: Concept['instellingen'][K]) =>
    onWijzig({ ...concept, instellingen: { ...concept.instellingen, [k]: v } })

  const opslaan = () => {
    setGetoond(true)
    if (Object.keys(fouten).length === 0) onOpslaan()
  }

  return (
    <div className="container">
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <h1 style={{ margin: 0 }}>{concept.id ? `Sjabloon "${concept.naam || '…'}"` : 'Nieuw sjabloon'}</h1>
          <p className="muted" style={{ margin: 0 }}>Wijzigingen gelden voor aanvragen die hierna worden goedgekeurd.</p>
        </div>
      </div>
      {fout && <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>{fout}</div>}

      <form className="stack" style={{ gap: 18 }} onSubmit={(e) => { e.preventDefault(); opslaan() }}>
        <section className="card">
          <div className="card-head"><h2>Algemeen</h2></div>
          <div className="card-body stack" style={{ gap: 16 }}>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="sj-naam">Naam (type team)</label>
                <input id="sj-naam" className="input" value={concept.naam} maxLength={100} aria-invalid={!!zichtbaar('naam')}
                  placeholder="Bijvoorbeeld: Project" onChange={(e) => set('naam', e.target.value)} autoFocus />
                {zichtbaar('naam') && <span className="error">{fouten.naam}</span>}
              </div>
              <div className="field">
                <label htmlFor="sj-vv">Voorvoegsel teamnaam</label>
                <input id="sj-vv" className="input" value={concept.voorvoegsel} maxLength={6} aria-invalid={!!zichtbaar('voorvoegsel')}
                  placeholder="PRJ" onChange={(e) => set('voorvoegsel', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
                <span className="hint">Het team gaat heten: {concept.voorvoegsel || '…'} - Naam van het team</span>
                {zichtbaar('voorvoegsel') && <span className="error">{fouten.voorvoegsel}</span>}
              </div>
            </div>
            <div className="field">
              <label htmlFor="sj-oms">Omschrijving</label>
              <textarea id="sj-oms" className="textarea" rows={2} maxLength={1000} value={concept.omschrijving ?? ''}
                onChange={(e) => set('omschrijving', e.target.value)} />
              <span className="hint">De aanvrager ziet dit bij het kiezen van een type team.</span>
            </div>
            <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="field-label">Icoon</legend>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                {SJABLOON_ICONEN.map((naam) => (
                  <label key={naam} className={`icoon-keuze ${concept.icoon === naam ? 'gekozen' : ''}`} title={naam}>
                    <input type="radio" name="icoon" className="sr-only" checked={concept.icoon === naam} onChange={() => set('icoon', naam)} />
                    <Icon name={naam} />
                    <span className="sr-only">{naam}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="field-label">Zichtbaarheid van het team</legend>
              <div className="choice-grid">
                {(['prive', 'openbaar'] as const).map((z) => (
                  <label className="choice" key={z}>
                    <input type="radio" name="zichtbaarheid" checked={concept.instellingen.zichtbaarheid === z} onChange={() => zetInstelling('zichtbaarheid', z)} />
                    <span className="ico"><Icon name={z === 'prive' ? 'lock' : 'user'} /></span>
                    <span>
                      <span className="t">{z === 'prive' ? 'Privé' : 'Openbaar'}</span>
                      <span className="d">{z === 'prive' ? 'Alleen leden die een eigenaar toevoegt.' : 'Iedereen in het ziekenhuis kan het team vinden en lid worden.'}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        </section>

        {INSTELLING_GROEPEN.map((g) => (
          <section className="card" key={g.titel}>
            <div className="card-head"><h2>{g.titel}</h2></div>
            <div className="card-body stack" style={{ gap: 10 }}>
              <p className="small muted" style={{ margin: 0 }}>{g.uitleg}</p>
              {g.items.map((it) => (
                <label key={it.key} className="schakelaar">
                  <input type="checkbox" role="switch" checked={concept.instellingen[it.key]} onChange={(e) => zetInstelling(it.key, e.target.checked)} />
                  <span>
                    <span className="t">{it.label}</span>
                    {it.uitleg && <span className="d">{it.uitleg}</span>}
                  </span>
                </label>
              ))}
              {g.items.some((it) => it.key === 'giphy') && concept.instellingen.giphy && (
                <div className="field" style={{ maxWidth: 320 }}>
                  <label htmlFor="sj-giphy">Inhoudsfilter voor GIF’s</label>
                  <select id="sj-giphy" className="select" value={concept.instellingen.giphyFilter}
                    onChange={(e) => zetInstelling('giphyFilter', e.target.value as Concept['instellingen']['giphyFilter'])}>
                    <option value="gemiddeld">Gemiddeld</option>
                    <option value="streng">Streng</option>
                  </select>
                </div>
              )}
            </div>
          </section>
        ))}

        <div className="row" style={{ gap: 8 }}>
          <button type="submit" className="btn btn-primary" disabled={bezig}>{bezig ? 'Opslaan…' : 'Opslaan'}</button>
          <button type="button" className="btn" onClick={onAnnuleer} disabled={bezig}>Annuleren</button>
          <span className="spacer" />
          <button type="button" className="btn btn-ghost" disabled={bezig}
            onClick={() => onWijzig({ ...concept, instellingen: { ...STANDAARD_INSTELLINGEN, zichtbaarheid: concept.instellingen.zichtbaarheid } })}>
            Teams-standaard herstellen
          </button>
        </div>
      </form>
    </div>
  )
}
