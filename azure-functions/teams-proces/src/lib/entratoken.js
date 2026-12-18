// Controle van de aanroeper voor het teambeheerscherm in het portaal.
//
// 1. De SPA vraagt met MSAL (stil, via de bestaande Entra-aanmelding) een toegangstoken voor de app-registratie
//    "Teams Aanvragen - Teambeheer" (scope Teambeheer.Beheren). We controleren handtekening (sleutels van Entra ID),
//    uitgever (onze tenant), audience (die app), scope en verloopdatum.
// 2. Daarna vragen we Graph of de gebruiker (direct of via een geneste groep) lid is van de Entra-groep
//    Informatiebeheerders. Het resultaat wordt kort onthouden om Graph te sparen.
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { graph } from './graph.js'

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const GROEP_CACHE_MS = 5 * 60 * 1000
export const SCOPE = 'Teambeheer.Beheren'

export const entraInstellingen = () => ({
  tenantId: (process.env.ENTRA_TENANT_ID ?? process.env.AZURE_TENANT_ID ?? '').trim().toLowerCase(),
  clientId: (process.env.TEAMBEHEER_CLIENT_ID ?? '').trim().toLowerCase(),
  groepId: (process.env.INFORMATIEBEHEERDERS_GROEP_ID ?? '').trim().toLowerCase(),
})

export class GeenToegang extends Error {
  constructor(status, melding) {
    super(melding)
    this.status = status
  }
}

/** Voor tests: vervang de sleutelset (standaard die van Entra ID). */
export const sleutelDeps = { maakSleutelset: (tenantId) => createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`)) }

let sleutelset
const leden = new Map() // oid -> { ib, tot }

export const resetCaches = () => {
  sleutelset = undefined
  leden.clear()
}

const isInformatiebeheerder = async (oid, groepId) => {
  const onthouden = leden.get(oid)
  if (onthouden && onthouden.tot > Date.now()) return onthouden.ib
  const { body } = await graph('POST', `/users/${oid}/checkMemberGroups`, { groupIds: [groepId] })
  const ib = (body?.value ?? []).map((g) => String(g).toLowerCase()).includes(groepId)
  leden.set(oid, { ib, tot: Date.now() + GROEP_CACHE_MS })
  return ib
}

/**
 * Controleert de Authorization-header en het lidmaatschap van de groep Informatiebeheerders.
 * @returns {Promise<{ oid: string, naam: string, email: string }>}
 * @throws {GeenToegang} 401 zonder geldig token, 403 zonder lidmaatschap
 */
export const controleerInformatiebeheerder = async (authHeader) => {
  const { tenantId, clientId, groepId } = entraInstellingen()
  if (!GUID.test(tenantId) || !GUID.test(clientId) || !GUID.test(groepId))
    throw new Error('ENTRA_TENANT_ID, TEAMBEHEER_CLIENT_ID en INFORMATIEBEHEERDERS_GROEP_ID moeten zijn ingesteld')
  const token = String(authHeader ?? '').match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) throw new GeenToegang(401, 'Geen token meegestuurd')

  sleutelset ??= sleutelDeps.maakSleutelset(tenantId)
  let payload
  try {
    ;({ payload } = await jwtVerify(token, sleutelset, {
      issuer: `https://login.microsoftonline.com/${tenantId}/v2.0`,
      audience: [clientId, `api://${clientId}`],
      clockTolerance: 60,
    }))
  } catch (e) {
    throw new GeenToegang(401, `Ongeldig token: ${e.code ?? e.message}`)
  }
  const scopes = String(payload.scp ?? '').split(' ')
  if (!scopes.includes(SCOPE)) throw new GeenToegang(401, `Token mist scope ${SCOPE}`)
  const oid = String(payload.oid ?? '').toLowerCase()
  if (!GUID.test(oid)) throw new GeenToegang(401, 'Token bevat geen gebruiker')
  if (!(await isInformatiebeheerder(oid, groepId))) throw new GeenToegang(403, 'Alleen voor informatiebeheerders')

  const email = String(payload.preferred_username ?? payload.upn ?? payload.email ?? '').toLowerCase()
  return { oid, naam: String(payload.name ?? email ?? oid), email }
}
