// Controle van de aanroeper voor het teambeheerscherm in het portaal.
//
// 1. De SPA haalt bij Power Pages een ID-token op (/_services/auth/token?client_id=...). Dat token is ondertekend met de
//    sleutel van de site; we controleren het met de publieke sleutel van /_services/auth/publickey, plus de
//    audience (de geregistreerde client-id) en de verloopdatum.
// 2. Daarna kijken we in Dataverse of de contactpersoon uit het token de webrol Informatiebeheerder heeft.
//    Pas dan mag de aanroep door. Het resultaat wordt kort onthouden om Dataverse te sparen.
import { importSPKI, jwtVerify } from 'jose'
import { deps } from './graph.js'
import { dataverse, instellingen } from './dataverse.js'

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ROL_CACHE_MS = 5 * 60 * 1000

export const portaalInstellingen = () => ({
  siteUrl: (process.env.POWERPAGES_SITE_URL ?? '').trim().replace(/\/$/, ''),
  clientId: (process.env.POWERPAGES_CLIENT_ID ?? '').trim(),
})

export class GeenToegang extends Error {
  constructor(status, melding) {
    super(melding)
    this.status = status
  }
}

let sleutel
/** PEM uit app-instelling POWERPAGES_PUBLIC_KEY (nodig bij een privé-site: daar stuurt /_services/auth/publickey
 *  anonieme aanroepen door naar de aanmelding). Ook zonder kopregels of met \n in plaats van regeleinden. */
export const pemUitInstelling = (waarde) => {
  const v = String(waarde ?? '').trim().replace(/\\n/g, '\n')
  if (!v) return undefined
  if (v.includes('BEGIN')) return v
  const kern = v.replace(/\s+/g, '')
  return `-----BEGIN PUBLIC KEY-----\n${kern.match(/.{1,64}/g).join('\n')}\n-----END PUBLIC KEY-----`
}

const publiekeSleutel = async (siteUrl) => {
  if (sleutel) return sleutel
  const pem = pemUitInstelling(process.env.POWERPAGES_PUBLIC_KEY)
  if (pem) {
    sleutel = await importSPKI(pem, 'RS256')
    return sleutel
  }
  const res = await deps.fetch(`${siteUrl}/_services/auth/publickey`, { method: 'GET', redirect: 'manual' })
  if (!res.ok)
    throw new Error(`Publieke sleutel van de site ophalen mislukt (${res.status}). Bij een privé-site: zet app-instelling POWERPAGES_PUBLIC_KEY.`)
  sleutel = await importSPKI((await res.text()).trim(), 'RS256')
  return sleutel
}

/** Voor tests. */
export const resetCaches = () => {
  sleutel = undefined
  rollen.clear()
}

const rollen = new Map() // contactId -> { ib: boolean, tot: number }

const heeftWebrol = async (contactId) => {
  const onthouden = rollen.get(contactId)
  if (onthouden && onthouden.tot > Date.now()) return onthouden.ib
  const { webrolId, relatie } = instellingen()
  if (!GUID.test(webrolId)) throw new Error('INFORMATIEBEHEERDER_WEBROL_ID is niet ingesteld')
  const filter = encodeURIComponent(`contactid eq ${contactId} and statecode eq 0`)
  const body = await dataverse('GET', `powerpagecomponents(${webrolId})/${relatie}?$select=contactid&$filter=${filter}`)
  const ib = (body?.value?.length ?? 0) > 0
  rollen.set(contactId, { ib, tot: Date.now() + ROL_CACHE_MS })
  return ib
}

/**
 * Controleert de Authorization-header en de webrol.
 * @returns {Promise<{ contactId: string, naam: string, email: string }>}
 * @throws {GeenToegang} 401 zonder geldig token, 403 zonder de webrol Informatiebeheerder
 */
export const controleerInformatiebeheerder = async (authHeader) => {
  const { siteUrl, clientId } = portaalInstellingen()
  if (!siteUrl || !clientId) throw new Error('POWERPAGES_SITE_URL en POWERPAGES_CLIENT_ID moeten zijn ingesteld')
  const token = String(authHeader ?? '').match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) throw new GeenToegang(401, 'Geen token meegestuurd')

  let payload
  try {
    ;({ payload } = await jwtVerify(token, await publiekeSleutel(siteUrl), { audience: clientId, clockTolerance: 60 }))
  } catch (e) {
    sleutel = undefined // de sleutel kan zijn vervangen; volgende keer opnieuw ophalen
    if (!e.code) throw e // geen tokenfout maar bijv. geen sleutel: als serverfout melden, niet als 401
    throw new GeenToegang(401, `Ongeldig token: ${e.code}`)
  }

  const contactId = String(payload.sub ?? '').toLowerCase()
  if (!GUID.test(contactId)) throw new GeenToegang(401, 'Token bevat geen contactpersoon')
  if (!(await heeftWebrol(contactId))) throw new GeenToegang(403, 'Alleen voor informatiebeheerders')

  const naam = [payload.given_name, payload.family_name].filter(Boolean).join(' ') || String(payload.email ?? payload.preferred_username ?? contactId)
  return { contactId, naam, email: String(payload.email ?? payload.preferred_username ?? '').toLowerCase() }
}
