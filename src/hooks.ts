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

  return { items, setItems, loading, error, refresh }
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
