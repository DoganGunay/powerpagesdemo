// Gedeelde lijst met sjablonen (type team) voor de hele app. Eén keer laden; opnieuw na een wijziging onder Instellingen.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Teamsjabloon } from './types'
import { sjabloonService } from './services/sjabloonService'

interface SjablonenContext {
  /** Alle sjablonen, ook inactieve (bestaande aanvragen kunnen een inactief sjabloon hebben). */
  sjablonen: Teamsjabloon[]
  /** Alleen de actieve sjablonen: die zijn te kiezen in het formulier. */
  actieve: Teamsjabloon[]
  laden: boolean
  fout: string | null
  vind: (id?: string) => Teamsjabloon | undefined
  naam: (id?: string) => string
  icoon: (id?: string) => string
  ververs: () => Promise<void>
}

const Context = createContext<SjablonenContext | null>(null)

export function SjablonenProvider({ children }: { children: ReactNode }) {
  const [sjablonen, setSjablonen] = useState<Teamsjabloon[]>([])
  const [laden, setLaden] = useState(true)
  const [fout, setFout] = useState<string | null>(null)

  const ververs = useCallback(async () => {
    try {
      setSjablonen(await sjabloonService.lijst())
      setFout(null)
    } catch (e) {
      setFout((e as Error).message)
    } finally {
      setLaden(false)
    }
  }, [])

  useEffect(() => {
    ververs()
    const opWijziging = () => { ververs() }
    window.addEventListener('sjablonen-gewijzigd', opWijziging)
    return () => window.removeEventListener('sjablonen-gewijzigd', opWijziging)
  }, [ververs])

  const waarde = useMemo<SjablonenContext>(() => {
    const vind = (id?: string) => (id ? sjablonen.find((s) => s.id === id) : undefined)
    return {
      sjablonen,
      actieve: sjablonen.filter((s) => s.actief),
      laden,
      fout,
      vind,
      naam: (id) => vind(id)?.naam ?? '—',
      icoon: (id) => vind(id)?.icoon ?? 'teams',
      ververs,
    }
  }, [sjablonen, laden, fout, ververs])

  return <Context.Provider value={waarde}>{children}</Context.Provider>
}

export function useSjablonen(): SjablonenContext {
  const ctx = useContext(Context)
  if (!ctx) throw new Error('useSjablonen buiten SjablonenProvider')
  return ctx
}
