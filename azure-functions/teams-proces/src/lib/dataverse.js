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

// ── Teameigenaren (koppeltabel zs_teameigenaar) ─────────────────────────────
// Hiermee ziet een eigenaar in het portaal alleen zijn eigen teams en kan hij archivering aanvragen.
// De Function schrijft hier als enige; daarvoor heeft haar application user Create/Write op zs_teameigenaar nodig.

const odataTekst = (s) => String(s).replace(/'/g, "''")

/** Roept de Dataverse Web API aan. Geeft de JSON terug (of undefined bij 204). */
export const dataverse = async (methode, pad, body) => {
  const { url } = instellingen()
  if (!url) throw new Error('DATAVERSE_URL is niet ingesteld')
  const token = await deps.haalToken(`${url}/.default`)
  const res = await deps.fetch(pad.startsWith('https://') ? pad : `${url}/api/data/v9.2/${pad}`, {
    method: methode,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      'OData-Version': '4.0',
      'OData-MaxVersion': '4.0',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const tekst = await res.text()
  if (!res.ok) {
    let melding = tekst
    try {
      melding = JSON.parse(tekst)?.error?.message ?? tekst
    } catch {
      /* geen JSON */
    }
    throw new Error(`Dataverse ${methode} ${pad.split('?')[0]} gaf ${res.status}: ${String(melding).slice(0, 300)}`)
  }
  return tekst ? JSON.parse(tekst) : undefined
}

const allesUitDataverse = async (pad) => {
  const rijen = []
  for (let volgende = pad; volgende; ) {
    const body = await dataverse('GET', volgende)
    rijen.push(...(body?.value ?? []))
    volgende = body?.['@odata.nextLink']
  }
  return rijen
}

const AANVRAAG_KOLOMMEN = 'zs_teamsaanvraagid,zs_nummer,zs_status,zs_eigenaren,zs_verantwoordelijkenaam,zs_verantwoordelijkeemail'

/** De actieve contactpersoon met dit e-mailadres, of undefined als er geen of meer dan één is. */
export const zoekContact = async (email) => {
  const filter = `statecode eq 0 and emailaddress1 eq '${odataTekst(email)}'`
  const body = await dataverse('GET', `contacts?$select=contactid&$top=2&$filter=${encodeURIComponent(filter)}`)
  return body?.value?.length === 1 ? body.value[0].contactid : undefined
}

/**
 * Zorgt dat elke eigenaar van de aanvraag een rij in zs_teameigenaar heeft, gekoppeld aan zijn contactpersoon
 * zodra die bestaat (een contactpersoon ontstaat bij de eerste aanmelding in het portaal). Idempotent.
 * @param {Record<string, unknown>} rij zs_teamsaanvraag met minstens AANVRAAG_KOLOMMEN
 * @param {(rij: object) => {naam: string, email: string}[]} bepaalEigenaren
 * @returns {Promise<{ aangemaakt: number, gekoppeld: number, zonderContact: number }>}
 */
export const registreerEigenaren = async (rij, bepaalEigenaren) => {
  const aanvraagId = String(rij.zs_teamsaanvraagid).toLowerCase()
  if (!GUID.test(aanvraagId)) throw new Error('zs_teamsaanvraagid is geen GUID')
  const bestaand = await allesUitDataverse(
    `zs_teameigenaars?$select=zs_teameigenaarid,zs_email,_zs_contact_value&$filter=${encodeURIComponent(`_zs_aanvraag_value eq ${aanvraagId}`)}`,
  )
  const telling = { aangemaakt: 0, gekoppeld: 0, zonderContact: 0 }
  for (const persoon of bepaalEigenaren(rij)) {
    const rijEigenaar = bestaand.find((b) => String(b.zs_email ?? '').toLowerCase() === persoon.email)
    if (rijEigenaar?._zs_contact_value) continue
    const contactId = await zoekContact(persoon.email)
    if (!rijEigenaar) {
      await dataverse('POST', 'zs_teameigenaars', {
        zs_naam: persoon.naam.slice(0, 200),
        zs_email: persoon.email,
        'zs_Aanvraag@odata.bind': `/zs_teamsaanvraags(${aanvraagId})`,
        ...(contactId ? { 'zs_Contact@odata.bind': `/contacts(${contactId})` } : {}),
      })
      telling.aangemaakt++
    } else if (contactId) {
      await dataverse('PATCH', `zs_teameigenaars(${rijEigenaar.zs_teameigenaarid})`, {
        'zs_Contact@odata.bind': `/contacts(${contactId})`,
      })
      telling.gekoppeld++
    }
    if (!contactId) telling.zonderContact++
  }
  return telling
}

/** Leest één aanvraag met de kolommen die registreerEigenaren nodig heeft. */
export const haalAanvraag = (aanvraagId) =>
  dataverse('GET', `zs_teamsaanvraags(${aanvraagId})?$select=${AANVRAAG_KOLOMMEN}`)

/** Alle aanvragen met een van de gegeven statussen. */
export const haalAanvragenMetStatus = (statussen) => {
  const filter = statussen.map((s) => `zs_status eq ${Number(s)}`).join(' or ')
  return allesUitDataverse(`zs_teamsaanvraags?$select=${AANVRAAG_KOLOMMEN}&$filter=${encodeURIComponent(filter)}`)
}

/**
 * De actuele bewaartermijnen van informatiecategorieën (tabel zs_informatiecategorie), op id.
 * @param {string[]} ids
 * @returns {Promise<{ id: string, naam: string, jaren: number }[]>}
 */
export const haalCategorieen = async (ids) => {
  const geldig = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id))
  if (!geldig.length) return []
  const filter = geldig.map((id) => `zs_informatiecategorieid eq ${id}`).join(' or ')
  const rijen = await allesUitDataverse(
    `zs_informatiecategories?$select=zs_informatiecategorieid,zs_naam,zs_bewaartermijnjaren&$filter=${encodeURIComponent(filter)}`,
  )
  return rijen.map((r) => ({ id: String(r.zs_informatiecategorieid).toLowerCase(), naam: r.zs_naam, jaren: Number(r.zs_bewaartermijnjaren ?? 0) }))
}
