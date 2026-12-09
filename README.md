# Teams Aanvragen – Power Pages demo

Demo-portaal voor een ziekenhuis waarin medewerkers een Microsoft Teams-team aanvragen en
informatiebeheerders de aanvragen beoordelen op een kanbanbord. Gebouwd als **Power Pages code site
(React SPA)** met aanmelden via **Microsoft Entra ID (SSO)**. Het project is opgezet met het
`create-site`-sjabloon uit [microsoft/power-platform-skills](https://github.com/microsoft/power-platform-skills)
en wordt met de **PAC CLI** naar Power Pages gebracht.

## Wat zit erin

| Scherm | Route | Voor wie |
|---|---|---|
| Start | `/` | Iedereen |
| Nieuw team aanvragen (5 stappen) | `/aanvragen/nieuw` | Aangemelde medewerkers |
| Mijn aanvragen | `/aanvragen` | Aangemelde medewerkers |
| Aanvraag (detail, beoordelen) | `/aanvragen/:id` | Aanvrager (lezen), informatiebeheerder (bewerken + status) |
| Beoordelen (kanbanbord) | `/beheer` | Webrol **Informatiebeheerder** |

**Proces:** Nieuwe aanvraag → In behandeling → Goedgekeurd → Aangemaakt → Vrijgegeven (plus Afgewezen).
De informatiebeheerder zet de status in het formulier of sleept de kaart op het bord. *Goedgekeurd → Aangemaakt*
wordt gezet door het achtergrondproces (Logic App / Azure Function).

**Velden:** Type team (Project, Kennis, Overleg, Samenwerking), Naam van het team (met voorvoegsel PRJ/KEN/OVL/SAM),
Afdeling, Verantwoordelijke, Thema, Eigenaren (minimaal 2), Aan te maken kanalen (incl. privékanalen), Omschrijving.

## Lokaal draaien (demo-modus)

```bash
npm install
npm run dev
```

Buiten Power Pages draait de app in **demo-modus**: data staat in `localStorage` met voorbeeldaanvragen, en via de
balk bovenin wissel je tussen *Medewerker*, *Informatiebeheerder* en *Niet aangemeld*. Na goedkeuren simuleert de demo
het achtergrondproces: na ±6 seconden springt de kaart naar *Aangemaakt*.

Binnen Power Pages (wanneer `window.Microsoft.Dynamic365.Portal` bestaat) gebruikt de app automatisch de echte
aanmelding en de Power Pages Web API (`/_api/zs_teamsaanvraags`).

## Naar Power Pages brengen

Voorwaarden: PAC CLI 1.44+ ([installeren](https://learn.microsoft.com/power-platform/developer/cli/introduction)),
een Dataverse-omgeving met Power Pages, en in het Power Platform-beheercentrum `js` verwijderd uit
*Blocked Attachments* (Settings → Product → Privacy + Security).

1. **Aanmelden en omgeving kiezen**
   ```bash
   pac auth create --environment https://<org>.crm4.dynamics.com
   ```
2. **Datamodel aanmaken** (Azure CLI, `az login` met een account met System Customizer-rechten)
   ```bash
   DATAVERSE_URL=https://<org>.crm4.dynamics.com npm run setup:dataverse -- --solution <OplossingNaam>
   ```
   Maakt tabel `zs_teamsaanvraag` met alle kolommen, keuzelijsten, automatisch nummer (`TA-0001`) en lookup
   `zs_aanvrager` → `contact`. Gebruikt je publisher een ander voorvoegsel, pas dan `zs_` aan in het script en in
   `src/services/aanvraagService.ts`.
3. **Site uploaden** (de eerste upload maakt de site aan)
   ```bash
   npm run deploy      # = npm run build && pac pages upload-code-site --rootPath .
   ```
   Open daarna [Power Pages](https://make.powerpages.microsoft.com) → *Inactieve sites* → **Opnieuw activeren**.
4. **Beveiliging inrichten** in de Power Pages-ontwerpstudio (*Beveiligen*):
   - Identiteitsprovider: **Microsoft Entra ID** staat standaard aan. Zet andere providers (lokaal) uit.
   - Webrol **Informatiebeheerder** aanmaken en toewijzen aan de juiste contactpersonen.
   - Tabelmachtigingen op `zs_teamsaanvraag`:

     | Naam | Webrol | Toegangstype | Rechten |
     |---|---|---|---|
     | Aanvragen – eigen | Authenticated Users | Contactpersoon (relatie `zs_contact_teamsaanvraag_aanvrager`) | Lezen, Maken, Toevoegen aan |
     | Aanvragen – beheer | Informatiebeheerder | Globaal | Lezen, Schrijven, Maken, Toevoegen, Toevoegen aan |
     | Contact – zelf | Authenticated Users | Zelf (`contact`) | Lezen, Toevoegen |

   - Site-instellingen voor de Web API:

     | Naam | Waarde |
     |---|---|
     | `Webapi/zs_teamsaanvraag/enabled` | `true` |
     | `Webapi/zs_teamsaanvraag/fields` | `zs_teamsaanvraagid,zs_nummer,zs_naam,zs_typeteam,zs_omschrijving,zs_afdeling,zs_verantwoordelijkenaam,zs_verantwoordelijkeemail,zs_thema,zs_eigenaren,zs_kanalen,zs_status,zs_beoordelingsnotitie,zs_teamurl,zs_aanvragernaam,zs_aanvrageremail,zs_aanvrager,createdon,modifiedon` |
     | `Authentication/OpenIdConnect/AzureAD/LoginClaimsMapping` | `firstname=given_name,lastname=family_name,emailaddress1=upn` |
     | `Authentication/OpenIdConnect/AzureAD/RegistrationClaimsMapping` | `firstname=given_name,lastname=family_name,emailaddress1=upn` |

   Ophalen naar lokaal kan met `pac pages download-code-site --path ./site --webSiteId <id>`.

## Achtergrondproces (volgende stap)

Contract voor de Logic App / Azure Function:

1. **Trigger:** Dataverse *When a row is added, modified* op `zs_teamsaanvraag`, filter `zs_status eq 100000002` (Goedgekeurd).
2. **Team maken** via Microsoft Graph (`POST /teams`) met `zs_naam`, `zs_omschrijving`, eigenaren uit `zs_eigenaren`
   (JSON `[{naam,email}]`) en kanalen uit `zs_kanalen` (JSON `[{naam,omschrijving,prive}]`).
3. **Terugschrijven:** `zs_teamid`, `zs_teamurl` en `zs_status = 100000003` (Aangemaakt).
4. De informatiebeheerder controleert het team en zet de aanvraag op **Vrijgegeven** (`100000004`); optioneel stuurt een
   tweede flow dan een bericht naar de eigenaren.

## Statuswaarden

| Status | Waarde |
|---|---|
| Nieuwe aanvraag | 100000000 |
| In behandeling | 100000001 |
| Goedgekeurd | 100000002 |
| Aangemaakt | 100000003 |
| Vrijgegeven | 100000004 |
| Afgewezen | 100000005 |

## Projectstructuur

```
src/
  data/options.ts            keuzelijsten en statussen (waarden = Dataverse-choices)
  data/demoData.ts           voorbeelddata voor demo-modus
  services/auth.ts           Entra ID-aanmelding via Power Pages, webrollen, demo-gebruikers
  services/powerPagesApi.ts  Web API-client met anti-forgery token en retries
  services/aanvraagService.ts  Dataverse- en demo-implementatie
  pages/                     Start, NieuweAanvraag (wizard), MijnAanvragen, AanvraagDetail, Beheer (kanban)
dataverse/setup-dataverse.mjs  maakt tabel en kolommen aan via de Dataverse Web API
powerpages.config.json       configuratie voor pac pages upload-code-site
```
