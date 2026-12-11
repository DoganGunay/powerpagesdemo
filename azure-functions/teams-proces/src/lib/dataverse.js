// Leest de informatiebeheerders uit Dataverse: de contactpersonen met de Power Pages-webrol Informatiebeheerder.
// De Function meldt zich aan met haar managed identity; die moet als application user in de omgeving staan
// met leesrechten op contact en powerpagecomponent (zie README).
//
// Een code site gebruikt het uitgebreide datamodel: een webrol is een rij in powerpagecomponent en de koppeling
// met contactpersonen loopt via de N:N-relatie powerpagecomponent_mspp_webrole_contact.
import { deps } from './graph.js'

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const instellingen = () => ({
  url: (process.env.DATAVERSE_URL ?? '').trim().replace(/\/$/, ''),
  webrolId: (process.env.INFORMATIEBEHEERDER_WEBROL_ID ?? '').trim(),
  relatie: (process.env.DATAVERSE_WEBROL_RELATIE ?? '').trim() || 'powerpagecomponent_mspp_webrole_contact',
})

/**
 * @returns {Promise<{ personen: {naam: string, upn: string}[], zonderEmail: string[] } | undefined>}
 *   undefined als de webrol niet is ingesteld.
 */
export const haalWebrolContacten = async () => {
  const { url, webrolId, relatie } = instellingen()
  if (!url || !webrolId) return undefined
  if (!GUID.test(webrolId)) throw new Error('INFORMATIEBEHEERDER_WEBROL_ID is geen GUID')

  const token = await deps.haalToken(`${url}/.default`)
  const contacten = []
  let volgende =
    `${url}/api/data/v9.2/powerpagecomponents(${webrolId})/${relatie}` +
    `?$select=fullname,emailaddress1&$filter=${encodeURIComponent('statecode eq 0')}`
  while (volgende) {
    const res = await deps.fetch(volgende, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'OData-Version': '4.0',
        'OData-MaxVersion': '4.0',
      },
    })
    const tekst = await res.text()
    if (!res.ok) {
      let melding = tekst
      try {
        melding = JSON.parse(tekst)?.error?.message ?? tekst
      } catch {
        /* geen JSON */
      }
      throw new Error(`Dataverse gaf ${res.status} bij het lezen van de webrol Informatiebeheerder: ${String(melding).slice(0, 300)}`)
    }
    const body = JSON.parse(tekst)
    contacten.push(...(body.value ?? []))
    volgende = body['@odata.nextLink']
  }

  const personen = []
  const zonderEmail = []
  for (const c of contacten) {
    const email = String(c.emailaddress1 ?? '').trim().toLowerCase()
    const naam = c.fullname || email || 'onbekende contactpersoon'
    if (!email.includes('@')) zonderEmail.push(naam)
    else if (!personen.some((p) => p.upn === email)) personen.push({ naam, upn: email })
  }
  return { personen, zonderEmail }
}
