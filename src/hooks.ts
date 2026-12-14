import { useCallback, useEffect, useState } from 'react'
import type { Aanvraag } from './types'
import { aanvraagService } from './services/aanvraagService'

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

  // Zolang er een aanvraag op Goedgekeurd staat, maakt het achtergrondproces een team aan. Ververs dan
  // regelmatig, zodat de kaart vanzelf naar Aangemaakt gaat.
  const aanHetAanmaken = items.some((a) => a.status === 'goedgekeurd')
  useVerversTijdensAanmaken(aanHetAanmaken, refresh)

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

export const formatRelatief = (iso: string) => {
  const diff = Math.round((Date.now() - new Date(iso).getTime()) / 86400000)
  if (diff <= 0) return 'vandaag'
  if (diff === 1) return 'gisteren'
  if (diff < 14) return `${diff} dagen geleden`
  return formatDatum(iso)
}
