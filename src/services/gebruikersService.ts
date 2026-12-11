// Zoeken naar gebruikers in de Dataverse-tabel User (systemuser).
//
// Binnen Power Pages zoekt de SPA via de Web API (/_api/systemusers). Daarvoor zijn nodig:
// de site-instellingen Webapi/systemuser/enabled en Webapi/systemuser/fields, en een tabelmachtiging
// op systemuser (Globaal, Lezen en Toevoegen aan) voor Authenticated Users.
// Alleen echte, actieve gebruikers uit Entra ID worden getoond (geen applicatie- of systeemgebruikers).
// Lokaal (npm run dev) zoekt de app in een verzonnen demo-adresboek.
import type { Persoon } from '../types'
import { isPowerPages } from './auth'
import { odataUrl, powerPagesFetch } from './powerPagesApi'

export interface GebruikersService {
  zoek(tekst: string, signal?: AbortSignal): Promise<Persoon[]>
}

// ── Dataverse (Power Pages Web API) ─────────────────────────────────────────

export const SYSTEMUSER_SET = 'systemusers'

interface SystemUserRow {
  systemuserid: string
  fullname?: string
  internalemailaddress?: string
  domainname?: string
  title?: string
  azureactivedirectoryobjectid?: string
}

const odataTekst = (t: string) => t.replace(/'/g, "''")

const dataverseService: GebruikersService = {
  async zoek(tekst, signal) {
    const q = odataTekst(tekst.trim())
    const res = await powerPagesFetch<{ value: SystemUserRow[] }>(
      odataUrl(SYSTEMUSER_SET, {
        $select: 'systemuserid,fullname,internalemailaddress,domainname,title,azureactivedirectoryobjectid',
        $filter:
          `isdisabled eq false and accessmode eq 0 and azureactivedirectoryobjectid ne null and ` +
          `(contains(fullname,'${q}') or contains(internalemailaddress,'${q}') or contains(domainname,'${q}'))`,
        $orderby: 'fullname',
        $top: '10',
      }),
      { signal },
    )
    return (res?.value ?? []).map((u) => ({
      id: u.systemuserid,
      entraId: u.azureactivedirectoryobjectid,
      naam: u.fullname ?? u.domainname ?? '',
      // domainname is de UPN; die gebruikt Graph om eigenaren aan een team toe te voegen.
      email: u.domainname || u.internalemailaddress || '',
      functie: u.title || undefined,
    }))
  },
}

// ── Demo-adresboek (lokaal) ────────────────────────────────────────────────

const DEMO_DIRECTORY: Array<[string, string, string]> = [
  ['Lotte de Vries', 'Verpleegkundige', 'Spoedeisende Hulp'],
  ['Mehmet Bakker', 'Informatiebeheerder', 'ICT & Informatiebeheer'],
  ['Sanne Jansen', 'Teamleider', 'Spoedeisende Hulp'],
  ['Joris Visser', 'Projectleider nieuwbouw', 'Facilitair Bedrijf'],
  ['Fatima El Amrani', 'Cardioloog', 'Cardiologie'],
  ['Bram Mulder', 'Verpleegkundig specialist', 'Cardiologie'],
  ['Peter van Dijk', 'Afdelingshoofd', 'Intensive Care'],
  ['Noor Smit', 'IC-verpleegkundige', 'Intensive Care'],
  ['Eva Bos', 'Kinderarts', 'Kindergeneeskunde'],
  ['Thomas de Graaf', 'Verpleegkundige', 'Kindergeneeskunde'],
  ['Daan Kok', 'Ziekenhuisapotheker', 'Apotheek'],
  ['Iris Hendriks', 'Apothekersassistent', 'Apotheek'],
  ['Ruben Meijer', 'Radioloog', 'Radiologie'],
  ['Anouk Peters', 'Laborant', 'Radiologie'],
  ['Mark de Jong', 'Adviseur kwaliteit', 'Kwaliteit & Veiligheid'],
  ['Sophie Willems', 'Opleidingscoördinator', 'HR & Opleidingen'],
  ['Kim van Leeuwen', 'Gynaecoloog', 'Verloskunde & Gynaecologie'],
  ['Jesse Brouwer', 'Klinisch verloskundige', 'Verloskunde & Gynaecologie'],
  ['Hans Vermeulen', 'Manager bedrijfsvoering', 'Operatiekamers'],
  ['Yara Koster', 'Anesthesioloog', 'Operatiekamers'],
  ['Lucas Janssens', 'Klinisch chemicus', 'Klinische Chemie & Laboratorium'],
  ['Emma de Boer', 'Internist', 'Verpleegafdeling Interne Geneeskunde'],
  ['Milan Vos', 'Functioneel beheerder', 'ICT & Informatiebeheer'],
  ['Sara Dekker', 'HR-adviseur', 'HR & Opleidingen'],
]

const demoEmail = (naam: string) =>
  `${naam.split(' ')[0][0].toLowerCase()}.${naam.split(' ').slice(1).join('').toLowerCase()}@ziekenhuis-demo.nl`

const DEMO_PERSONEN: Persoon[] = DEMO_DIRECTORY.map(([naam, functie, afdeling], i) => ({
  id: `demo-user-${i + 1}`,
  entraId: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
  naam,
  email: demoEmail(naam),
  functie,
  afdeling,
}))

const demoService: GebruikersService = {
  async zoek(tekst) {
    await new Promise((r) => setTimeout(r, 200))
    const q = tekst.trim().toLowerCase()
    return DEMO_PERSONEN.filter((p) =>
      [p.naam, p.email, p.functie, p.afdeling].some((v) => v?.toLowerCase().includes(q)),
    ).slice(0, 8)
  },
}

export const gebruikersService: GebruikersService = isPowerPages() ? dataverseService : demoService
