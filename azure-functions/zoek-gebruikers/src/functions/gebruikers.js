// GET /api/gebruikers?zoek=<tekst>
// Zoekt medewerkers in Microsoft Entra ID voor de personenkiezer in het Teams-aanvraagportaal.
//
// 1. De Power Pages-SPA stuurt een token mee van /_services/auth/token (OAuth implicit grant).
//    Dat token is ondertekend met de sleutel van de site; we controleren het met de publieke sleutel
//    van /_services/auth/publickey. Zo kan alleen een aangemelde portalgebruiker zoeken.
// 2. Daarna zoekt de Function met haar eigen identiteit (managed identity of app-registratie met
//    applicatierecht User.Read.All) via Microsoft Graph.
import { app } from '@azure/functions'
import { DefaultAzureCredential } from '@azure/identity'
import { importSPKI, jwtVerify } from 'jose'

const SITE_URL = (process.env.POWERPAGES_SITE_URL ?? '').replace(/\/$/, '')
const CLIENT_ID = process.env.POWERPAGES_CLIENT_ID
const MAX_RESULTATEN = 8

const credential = new DefaultAzureCredential()

let publiekeSleutel
const haalPubliekeSleutel = async () => {
  if (publiekeSleutel) return publiekeSleutel
  const res = await fetch(`${SITE_URL}/_services/auth/publickey`)
  if (!res.ok) throw new Error(`Publieke sleutel van Power Pages ophalen mislukt (${res.status})`)
  publiekeSleutel = await importSPKI((await res.text()).trim(), 'RS256')
  return publiekeSleutel
}

const controleerToken = async (authHeader) => {
  const token = authHeader?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, await haalPubliekeSleutel(), CLIENT_ID ? { audience: CLIENT_ID } : {})
    return payload
  } catch {
    publiekeSleutel = undefined // sleutel kan geroteerd zijn
    return null
  }
}

const zoekInGraph = async (tekst) => {
  const { token } = await credential.getToken('https://graph.microsoft.com/.default')
  const q = tekst.replace(/["\\]/g, '')
  const params = new URLSearchParams({
    $search: `"displayName:${q}" OR "mail:${q}" OR "userPrincipalName:${q}"`,
    $filter: "accountEnabled eq true and userType eq 'Member'",
    $select: 'id,displayName,mail,userPrincipalName,jobTitle,department',
    $orderby: 'displayName',
    $count: 'true',
    $top: String(MAX_RESULTATEN),
  })
  const res = await fetch(`https://graph.microsoft.com/v1.0/users?${params}`, {
    headers: { Authorization: `Bearer ${token}`, ConsistencyLevel: 'eventual' },
  })
  if (!res.ok) throw new Error(`Graph-fout ${res.status}: ${await res.text()}`)
  const data = await res.json()
  return data.value.map((u) => ({
    id: u.id,
    naam: u.displayName,
    // UPN is wat Graph nodig heeft om de gebruiker als eigenaar aan een team toe te voegen.
    email: u.userPrincipalName ?? u.mail,
    functie: u.jobTitle ?? undefined,
    afdeling: u.department ?? undefined,
  }))
}

app.http('gebruikers', {
  methods: ['GET'],
  authLevel: 'anonymous', // beveiligd met het Power Pages-token hieronder
  handler: async (request, context) => {
    const gebruiker = await controleerToken(request.headers.get('authorization'))
    if (!gebruiker) return { status: 401, jsonBody: { error: 'Niet aangemeld' } }

    const tekst = (request.query.get('zoek') ?? '').trim()
    if (tekst.length < 2) return { jsonBody: [] }
    if (tekst.length > 100) return { status: 400, jsonBody: { error: 'Zoektekst te lang' } }

    try {
      return { jsonBody: await zoekInGraph(tekst) }
    } catch (e) {
      context.error(e)
      return { status: 502, jsonBody: { error: 'Zoeken in Entra ID mislukt' } }
    }
  },
})
