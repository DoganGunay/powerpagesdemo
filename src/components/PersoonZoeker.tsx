// Zoekveld voor personen uit Microsoft Entra ID (combobox met suggesties).
import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from './Icon'
import { initials } from '../services/auth'
import { gebruikersService } from '../services/gebruikersService'
import type { Persoon } from '../types'

const MIN_TEKENS = 2

export const zelfdePersoon = (a: Persoon, b: Persoon): boolean =>
  (a.id && b.id ? a.id === b.id : false) || a.email.toLowerCase() === b.email.toLowerCase()

interface ZoekerProps {
  id?: string
  onKies: (p: Persoon) => void
  /** Personen die al gekozen zijn en dus niet meer als suggestie verschijnen. */
  uitsluiten?: Persoon[]
  placeholder?: string
  invalid?: boolean
  autoFocus?: boolean
}

export function PersoonZoeker({ id, onKies, uitsluiten = [], placeholder = 'Zoek op naam of e-mailadres', invalid, autoFocus }: ZoekerProps) {
  const lijstId = useId()
  const [tekst, setTekst] = useState('')
  const [resultaten, setResultaten] = useState<Persoon[]>([])
  const [open, setOpen] = useState(false)
  const [actief, setActief] = useState(0)
  const [bezig, setBezig] = useState(false)
  const [fout, setFout] = useState<string | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const q = tekst.trim()
    if (q.length < MIN_TEKENS) {
      setResultaten([])
      setFout(null)
      setBezig(false)
      return
    }
    const ctrl = new AbortController()
    setBezig(true)
    const t = window.setTimeout(() => {
      gebruikersService
        .zoek(q, ctrl.signal)
        .then((r) => {
          setResultaten(r)
          setActief(0)
          setFout(null)
        })
        .catch((e: Error) => {
          if (e.name !== 'AbortError') setFout(e.message)
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setBezig(false)
        })
    }, 250)
    return () => {
      window.clearTimeout(t)
      ctrl.abort()
    }
  }, [tekst])

  useEffect(() => {
    const sluit = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', sluit)
    return () => document.removeEventListener('mousedown', sluit)
  }, [])

  const zichtbaar = resultaten.filter((r) => !uitsluiten.some((u) => zelfdePersoon(u, r)))

  const kies = (p: Persoon) => {
    onKies(p)
    setTekst('')
    setResultaten([])
    setOpen(false)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActief((i) => Math.min(i + 1, zichtbaar.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActief((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (open && zichtbaar[actief]) kies(zichtbaar[actief])
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  const toonLijst = open && tekst.trim().length >= MIN_TEKENS

  return (
    <div className="people-picker" ref={wrapRef}>
      <div className="people-input">
        <Icon name="search" size={16} />
        <input
          id={id}
          className="input"
          role="combobox"
          aria-expanded={toonLijst}
          aria-controls={lijstId}
          aria-autocomplete="list"
          aria-activedescendant={toonLijst && zichtbaar[actief] ? `${lijstId}-${actief}` : undefined}
          aria-invalid={invalid}
          autoComplete="off"
          autoFocus={autoFocus}
          placeholder={placeholder}
          value={tekst}
          onChange={(e) => {
            setTekst(e.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
        {bezig && <span className="spinner" aria-hidden />}
      </div>
      {toonLijst && (
        <ul className="people-results" id={lijstId} role="listbox">
          {fout && <li className="people-empty error">{fout}</li>}
          {!fout && !bezig && zichtbaar.length === 0 && <li className="people-empty">Geen personen gevonden in Entra ID.</li>}
          {!fout && zichtbaar.map((p, i) => (
            <li
              key={p.id ?? p.email}
              id={`${lijstId}-${i}`}
              role="option"
              aria-selected={i === actief}
              className={i === actief ? 'active' : undefined}
              onMouseEnter={() => setActief(i)}
              onMouseDown={(e) => {
                e.preventDefault()
                kies(p)
              }}
            >
              <span className="avatar sm">{initials(p.naam)}</span>
              <span className="people-text">
                <strong>{p.naam}</strong>
                <span className="muted small">{[p.functie, p.afdeling].filter(Boolean).join(' · ') || p.email}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <span className="hint">Typ minimaal {MIN_TEKENS} tekens om te zoeken in Microsoft Entra ID.</span>
    </div>
  )
}

/** Kaartje voor een gekozen persoon. */
export function PersoonChip({ persoon, onVerwijder }: { persoon: Persoon; onVerwijder?: () => void }) {
  return (
    <span className="chip">
      <span className="avatar sm">{initials(persoon.naam)}</span>
      <span>
        {persoon.naam}
        {(persoon.functie || persoon.email) && <span className="muted small"> · {persoon.functie ?? persoon.email}</span>}
      </span>
      {onVerwijder && (
        <button type="button" aria-label={`${persoon.naam} verwijderen`} onClick={onVerwijder}>
          <Icon name="x" size={14} />
        </button>
      )}
    </span>
  )
}

interface KiezerProps {
  id?: string
  waarde: Persoon | null
  onChange: (p: Persoon | null) => void
  invalid?: boolean
}

/** Kies precies één persoon (bijvoorbeeld de verantwoordelijke). */
export function PersoonKiezer({ id, waarde, onChange, invalid }: KiezerProps) {
  if (waarde) {
    return (
      <div className="people-selected">
        <PersoonChip persoon={waarde} />
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(null)}>Wijzigen</button>
      </div>
    )
  }
  return <PersoonZoeker id={id} onKies={onChange} invalid={invalid} />
}
