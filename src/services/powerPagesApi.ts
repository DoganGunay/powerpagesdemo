// Centrale Power Pages Web API-client (gebaseerd op het webapi-core-client sjabloon uit de
// power-pages skills). Authenticatie loopt via de sessiecookie; mutaties vereisen het
// anti-forgery token van /_layout/tokenhtml.

let cachedToken: string | null = null

const fetchToken = async (): Promise<string> => {
  if (cachedToken) return cachedToken
  const response = await fetch('/_layout/tokenhtml')
  if (response.status !== 200) throw new Error(`Token ophalen mislukt: ${response.status}`)
  const html = await response.text()
  const start = html.indexOf('value="')
  if (start === -1) throw new Error('Token niet gevonden')
  cachedToken = html.substring(start + 7, html.indexOf('" />', start))
  return cachedToken
}

const ANTI_FORGERY_INVALID = '90040107'
const MAX_RETRIES = 3

export const FORMATTED = '@OData.Community.Display.V1.FormattedValue'

export async function powerPagesFetch<T>(url: string, init: RequestInit = {}): Promise<T | null> {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const headers = new Headers({
      __RequestVerificationToken: await fetchToken(),
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Prefer: 'odata.include-annotations="OData.Community.Display.V1.FormattedValue"',
    })
    new Headers(init.headers).forEach((v, k) => headers.set(k, v))

    const response = await fetch(url, { ...init, headers })

    if (response.status === 401) throw new Error('Je sessie is verlopen. Meld je opnieuw aan.')

    if (response.status === 403 && attempt < MAX_RETRIES) {
      const code = await response.clone().json().then((p) => String(p?.error?.code ?? '').toLowerCase(), () => '')
      if (code === ANTI_FORGERY_INVALID) {
        cachedToken = null
        continue
      }
    }

    if ((response.status === 429 || response.status >= 500) && attempt < MAX_RETRIES) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)))
      continue
    }

    if (!response.ok) {
      let message = `Verzoek mislukt (${response.status})`
      try {
        const payload = await response.json()
        if (payload?.error?.message) message = payload.error.message
      } catch {
        /* negeer */
      }
      throw new Error(message)
    }

    if (response.status === 204) {
      const entityId = response.headers.get('OData-EntityId') ?? ''
      const match = entityId.match(/\(([0-9a-fA-F-]{36})\)/)
      return (match ? { id: match[1] } : null) as T | null
    }
    const text = await response.text()
    return text ? (JSON.parse(text) as T) : null
  }
  throw new Error('Maximaal aantal pogingen overschreden')
}

export const odataUrl = (entitySet: string, query: Record<string, string | undefined> = {}): string => {
  const parts = Object.entries(query)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${encodeURIComponent(v!).replace(/%2C/g, ',')}`)
  return `/_api/${entitySet}${parts.length ? `?${parts.join('&')}` : ''}`
}
