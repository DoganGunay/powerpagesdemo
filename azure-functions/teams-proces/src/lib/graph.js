// Kleine Microsoft Graph-client. De Function meldt zich aan met haar managed identity
// (in Azure) of met de app-registratie uit local.settings.json (lokaal), via DefaultAzureCredential.
import { DefaultAzureCredential } from '@azure/identity'

export const GRAPH = 'https://graph.microsoft.com/v1.0'

let credential
const haalToken = async (scope = 'https://graph.microsoft.com/.default') => {
  credential ??= new DefaultAzureCredential()
  const { token } = await credential.getToken(scope)
  return token
}

export class GraphFout extends Error {
  constructor(status, methode, pad, tekst) {
    let melding = tekst
    try {
      melding = JSON.parse(tekst)?.error?.message ?? tekst
    } catch {
      /* geen JSON */
    }
    super(`Graph ${methode} ${pad} gaf ${status}: ${String(melding).slice(0, 500)}`)
    this.status = status
  }
}

/** Voor tests: vervang token en fetch. */
export const deps = { haalToken, fetch: (...a) => globalThis.fetch(...a) }

/**
 * Roept Graph aan. Geeft { status, headers, body } terug; gooit GraphFout bij een foutstatus,
 * behalve voor statussen in `toegestaan` (bijv. 404 of 409).
 */
export const graph = async (methode, pad, body, { toegestaan = [], headers = {} } = {}) => {
  const url = pad.startsWith('https://') ? pad : `${GRAPH}${pad.startsWith('/') ? '' : '/'}${pad}`
  const res = await deps.fetch(url, {
    method: methode,
    headers: {
      Authorization: `Bearer ${await deps.haalToken()}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const tekst = await res.text()
  if (!res.ok && !toegestaan.includes(res.status)) throw new GraphFout(res.status, methode, pad, tekst)
  let json
  try {
    json = tekst ? JSON.parse(tekst) : undefined
  } catch {
    json = undefined
  }
  return { status: res.status, headers: res.headers, body: json }
}

export const gebruikerBind = (entraId) => `${GRAPH}/users('${entraId}')`

export const eigenaarLid = (entraId) => ({
  '@odata.type': '#microsoft.graph.aadUserConversationMember',
  roles: ['owner'],
  'user@odata.bind': gebruikerBind(entraId),
})

/** Escape een tekst voor gebruik binnen '...' in een OData-filter. */
export const odataTekst = (s) => String(s).replace(/'/g, "''")

/** Haalt alle pagina's van een lijst op door @odata.nextLink te volgen. */
export const alles = async (pad) => {
  const items = []
  for (let volgende = pad; volgende; ) {
    const { body } = await graph('GET', volgende)
    items.push(...(body?.value ?? []))
    volgende = body?.['@odata.nextLink']
  }
  return items
}
