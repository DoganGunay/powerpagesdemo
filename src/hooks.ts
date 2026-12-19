import { useCallback, useEffect, useState } from 'react'
import type { Aanvraag } from './types'
import { aanvraagService } from './services/aanvraagService'
import { ACHTERGROND_BEZIG } from './data/options'

/** Laadt aanvragen en ververst bij wijzigingen (o.a. door het gesimuleerde achtergrondproces). */
export function useAanvragen(alleenEigen = false) {
  const [items, setItems] = useState<Aanvraag[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setItems(await aanvraagService.lijst({ alleenEigen }))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [alleenEigen])

  useEffect(() => {
    refresh()
    const onChange = () => refresh()
    window.addEventListener('aanvragen-gewijzigd', onChange)
    return () => window.removeEventListener('aanvragen-gewijzigd', onChange)
  }, [refresh])

  // Zolang het achtergrondproces met een aanvraag bezig is (Goedgekeurd of Vrijgeven), regelmatig
  // verversen, zodat de kaart vanzelf naar Aangemaakt of Vrijgegeven gaat.
  const bezig = items.some((a) => ACHTERGROND_BEZIG.includes(a.status))
  useVerversTijdensAanmaken(bezig, refresh)

  return { items, setItems, loading, error, refresh }
}

export const VERVERS_INTERVAL_MS = 15_000

/** Roept `ververs` elke 15 seconden aan zolang `actief` waar is en het tabblad zichtbaar is. */
export function useVerversTijdensAanmaken(actief: boolean, ververs: () => void) {
  useEffect(() => {
    if (!actief) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') ververs()
    }, VERVERS_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [actief, ververs])
}

export const formatDatum = (iso: string) =>
  new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })

export const formatDatumTijd = (iso: string) =>
  new Date(iso).toLocaleString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** Datum van de laatste melding van het achtergrondproces die met `tekst` begint, uit de toelichting; of undefined. */
export const datumUitNotitie = (notitie: string | undefined, tekst: string): string | undefined => {
  const meldingen = [...(notitie ?? '').matchAll(/\[Achtergrondproces (\d\d)-(\d\d)-(\d{4}) (\d\d:\d\d) UTC\] ([^\n]*)/g)]
  const m = meldingen.filter((x) => x[5].startsWith(tekst)).pop()
  return m && `${m[3]}-${m[2]}-${m[1]}T${m[4]}:00Z`
}

export const formatRelatief = (iso: string) => {
  const diff = Math.round((Date.now() - new Date(iso).getTime()) / 86400000)
  if (diff <= 0) return 'vandaag'
  if (diff === 1) return 'gisteren'
  if (diff < 14) return `${diff} dagen geleden`
  return formatDatum(iso)
}
