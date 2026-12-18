// Controle van de aanroeper voor het teambeheerscherm in het portaal.
//
// 1. De SPA vraagt met MSAL (stil, via de bestaande Entra-aanmelding) een toegangstoken voor de app-registratie
//    "Teams Aanvragen - Teambeheer" (scope Teambeheer.Beheren). We controleren handtekening (sleutels van Entra ID),
//    uitgever (onze tenant), audience (die app), scope en verloopdatum.
// 2. Daarna kijken we of de gebruiker informatiebeheerder is, met dezelfde bron als bij het aanmaken van teams:
//    de contactpersonen met de Power Pages-webrol Informatiebeheerder (op e-mailadres gekoppeld aan het
//    Entra-account), aangevuld met INFORMATIEBEHEERDERS en, als die is ingesteld, INFORMATIEBEHEERDERS_GROEP_ID.
//    Het Entra-account zoeken we op via het object-ID uit het token, niet via de naam in het token.
//    Resultaten worden kort onthouden om Dataverse en Graph te sparen.
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { graph } from './graph.js'
import { bepaalInformatiebeheerders } from './stappen.js'

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CACHE_MS = 2 * 60 * 1000
export const SCOPE = 'Teambeheer.Beheren'

export const entraInstellingen = () => ({
  tenantId: (process.env.ENTRA_TENANT_ID ?? process.env.AZURE_TENANT_ID ?? '').trim().toLowerCase(),
  clientId: (process.env.TEAMBEHEER_CLIENT_ID ?? '').trim().toLowerCase(),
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
let ibLijst // { personen, tot }
const gebruikers = new Map() // oid -> { ib, tot }

export const resetCaches = () => {
  sleutelset = undefined
  ibLijst = undefined
  gebruikers.clear()
}

const haalIbLijst = async () => {
  if (ibLijst && ibLijst.tot > Date.now()) return ibLijst.personen
  const { personen } = await bepaalInformatiebeheerders()
  ibLijst = { personen, tot: Date.now() + CACHE_MS }
  return personen
}

const isInformatiebeheerder = async (oid) => {
  const onthouden = gebruikers.get(oid)
  if (onthouden && onthouden.tot > Date.now()) return onthouden.ib
  const personen = await haalIbLijst()
  let ib = personen.some((p) => String(p.entraId ?? '').toLowerCase() === oid)
  if (!ib) {
    const { body } = await graph('GET', `/users/${oid}?$select=id,userPrincipalName,mail,otherMails,proxyAddresses`)
    // proxyAddresses: SMTP-aliassen ("SMTP:" = primair, "smtp:" = alias), zoals bij het opzoeken van eigenaren.
    const aliassen = (body?.proxyAddresses ?? []).filter((a) => /^smtp:/i.test(a)).map((a) => a.slice(5))
    const adressen = [body?.userPrincipalName, body?.mail, ...(body?.otherMails ?? []), ...aliassen]
      .filter(Boolean)
      .map((a) => String(a).toLowerCase())
    ib = personen.some((p) => p.upn && adressen.includes(String(p.upn).toLowerCase()))
  }
  gebruikers.set(oid, { ib, tot: Date.now() + CACHE_MS })
  return ib
}

/**
 * Controleert de Authorization-header en of de gebruiker informatiebeheerder is.
 * @returns {Promise<{ oid: string, naam: string, email: string }>}
 * @throws {GeenToegang} 401 zonder geldig token, 403 als de gebruiker geen informatiebeheerder is
 */
export const controleerInformatiebeheerder = async (authHeader) => {
  const { tenantId, clientId } = entraInstellingen()
  if (!GUID.test(tenantId) || !GUID.test(clientId)) throw new Error('ENTRA_TENANT_ID en TEAMBEHEER_CLIENT_ID moeten zijn ingesteld')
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
  if (!(await isInformatiebeheerder(oid))) throw new GeenToegang(403, 'Alleen voor informatiebeheerders')

  const email = String(payload.preferred_username ?? payload.upn ?? payload.email ?? '').toLowerCase()
  return { oid, naam: String(payload.name ?? email ?? oid), email }
}
