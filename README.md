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
| Beoordelen (kanbanbord, knop *Vernieuwen*) | `/beheer` | Webrol **Informatiebeheerder** |
| Vrijgegeven teams (lijst) | `/vrijgegeven` | Webrol **Informatiebeheerder** |
| Instellingen: sjablonen (type team + Teams-instellingen) | `/instellingen` | Webrol **Informatiebeheerder** |

**Proces:** Nieuwe aanvraag → In behandeling → Goedgekeurd → Aangemaakt → Vrijgeven → Vrijgegeven (plus Afgewezen).
De informatiebeheerder zet de status in het formulier of sleept de kaart op het bord. *Goedgekeurd → Aangemaakt* en
*Vrijgeven → Vrijgegeven* zet het achtergrondproces (Logic App / Azure Function). Vrijgegeven aanvragen staan niet
op het bord maar in de lijst *Vrijgegeven teams*.

Regels voor de status (`STATUS_OVERGANGEN` in `src/data/options.ts`):

- Een aanvraag schuift steeds één stap op en gaat nooit terug. Uitzonderingen: *In behandeling → Nieuwe aanvraag*, en
  *Goedgekeurd → In behandeling* als het aanmaken van het team is mislukt.
- Goedkeuren kan alleen met een teamnaam, een verantwoordelijke en minimaal twee eigenaren.
- Afwijzen kan alleen vanuit *In behandeling*. *Afgewezen* en *Vrijgegeven* zijn eindstatussen.
- *Goedgekeurd → Aangemaakt* en *Vrijgeven → Vrijgegeven* kan een informatiebeheerder niet zelf zetten: dat doet
  alleen de Logic App, zodra het team bestaat of de eigenaren zijn toegevoegd. Zulke kaarten zijn niet te verslepen.
- Vanaf *Goedgekeurd* is het formulier alleen-lezen; alleen de toelichting voor de aanvrager kan nog wijzigen.

De portal controleert dit in de app en in de service-laag. Dataverse zelf dwingt het nog niet af; daarvoor is later
een plug-in of Power Automate-controle nodig.

**Velden:** Type team (een sjabloon uit `zs_teamsjabloon`; startset Project, Kennis, Overleg, Samenwerking), Naam van het team (met het voorvoegsel van het sjabloon, zoals PRJ),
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
2. **Datamodel aanmaken** met een account met System Customizer-rechten
   ```bash
   DATAVERSE_URL=https://<org>.crm4.dynamics.com npm run setup:dataverse -- --solution <OplossingNaam>
   ```
   Het script gebruikt de Azure CLI als `az` is aangemeld. Zonder `az` toont het een apparaatcode: open
   https://microsoft.com/devicelogin, voer de code in en meld je aan. Een eigen token kan ook via `DATAVERSE_TOKEN`.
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
     | Gebruikers – lezen | Authenticated Users | Globaal (`systemuser`) | Lezen, Toevoegen aan |
     | Sjablonen – lezen | Authenticated Users | Globaal (`zs_teamsjabloon`) | Lezen, Toevoegen aan |
     | Sjablonen – beheer | Informatiebeheerder | Globaal (`zs_teamsjabloon`) | Lezen, Schrijven, Maken, Verwijderen, Toevoegen, Toevoegen aan |

   - Site-instellingen voor de Web API:

     | Naam | Waarde |
     |---|---|
     | `Webapi/zs_teamsaanvraag/enabled` | `true` |
     | `Webapi/zs_teamsaanvraag/fields` | `zs_teamsaanvraagid,zs_nummer,zs_naam,zs_typeteam,zs_omschrijving,zs_afdeling,zs_verantwoordelijkenaam,zs_verantwoordelijkeemail,zs_verantwoordelijkeid,zs_verantwoordelijke,zs_thema,zs_eigenaren,zs_kanalen,zs_status,zs_beoordelingsnotitie,zs_teamurl,zs_aanvragernaam,zs_aanvrageremail,zs_vrijgegevendoornaam,zs_vrijgegevendooremail,zs_vrijgegevenop,zs_aanvrager,_zs_verantwoordelijke_value,_zs_aanvrager_value,zs_sjabloon,zs_Sjabloon,_zs_sjabloon_value,zs_teaminstellingen,createdon,modifiedon` (lookups ook als `_<naam>_value`, anders weigert de Web API `$select` erop) |
     | `Authentication/OpenIdConnect/AzureAD/LoginClaimsMapping` | `firstname=given_name,lastname=family_name,emailaddress1=upn` |
     | `Authentication/OpenIdConnect/AzureAD/RegistrationClaimsMapping` | `firstname=given_name,lastname=family_name,emailaddress1=upn` |

   Voor sjablonen staan `Webapi/zs_teamsjabloon/enabled` en `.../fields` in `.powerpages-site/site-settings`.

   Ophalen naar lokaal kan met `pac pages download-code-site --path ./site --webSiteId <id>`.

## Sjablonen (type team)

Informatiebeheerders beheren onder **Instellingen** (`/instellingen`) de sjablonen: het type team dat een aanvrager
in stap 1 kiest. Een sjabloon heeft een naam, omschrijving, voorvoegsel voor de teamnaam, icoon, volgorde en de
Teams-instellingen: privé of openbaar, wat leden en gasten mogen, berichten, en GIF's/stickers/memes. Die
instellingen zijn ja/nee-kolommen in `zs_teamsjabloon` en volgen `memberSettings`, `guestSettings`,
`messagingSettings` en `funSettings` van Microsoft Graph. Standaardkanalen horen niet bij een sjabloon.

- **Goedkeuren:** het portaal kopieert de instellingen van het sjabloon (in Graph-vorm) naar `zs_teaminstellingen`
  van de aanvraag. De Azure Function maakt het team daarmee aan; latere wijzigingen aan het sjabloon raken dat team niet.
  Aanvragen zonder vastgelegde instellingen krijgen de Teams-standaard (zichtbaarheid uit `TEAMS_ZICHTBAARHEID`).
- **Verwijderen:** alleen een sjabloon dat geen aanvraag gebruikt. De relatie `zs_teamsjabloon_teamsaanvraag_sjabloon`
  staat op *Restrict*; een gebruikt sjabloon kun je deactiveren. Er blijft altijd minstens één actief sjabloon.
- **Migratie:** `npm run setup:dataverse` maakt de tabel aan, vult de startset (Project, Kennis, Overleg,
  Samenwerking) als de tabel leeg is, en koppelt bestaande aanvragen via hun oude keuzewaarde (`zs_typeteam`) aan
  het juiste sjabloon. De oude keuzekolom `zs_typeteam` wordt niet meer gebruikt; verwijder hem pas als alle
  aanvragen een sjabloon hebben.

## Personen zoeken (Dataverse-tabel User)

*Verantwoordelijke* en *Eigenaren* kies je met een personenkiezer die zoekt in de Dataverse-tabel **User**
(`systemuser`): de medewerkers uit Entra ID die in de omgeving staan. Er wordt geen e-mailadres meer ingetypt.
Lokaal (demo-modus) zoekt de kiezer in een verzonnen adresboek.

- **Zoeken:** `GET /_api/systemusers` op naam, e-mail of UPN; alleen actieve, gewone gebruikers met een Entra-ID
  (`isdisabled eq false and accessmode eq 0 and azureactivedirectoryobjectid ne null`).
- **Opslaan:** de verantwoordelijke is een lookup `zs_verantwoordelijke` → `systemuser`
  (relatie `zs_systemuser_teamsaanvraag_verantwoordelijke`). Naam, UPN en Entra object-ID worden daarnaast
  opgeslagen in `zs_verantwoordelijkenaam`, `zs_verantwoordelijkeemail` en `zs_verantwoordelijkeid`, zodat de
  Logic App ze direct kan gebruiken. Eigenaren staan als JSON `[{naam,email,id,entraId}]` in `zs_eigenaren`
  (`id` = systemuserid, `email` = UPN, `entraId` = Entra object-ID).
- **Power Pages-configuratie** (staat in `.powerpages-site` en gaat mee met `npm run deploy`):

  | Onderdeel | Waarde |
  |---|---|
  | `Webapi/systemuser/enabled` | `true` |
  | `Webapi/systemuser/fields` | `systemuserid,fullname,internalemailaddress,domainname,title,azureactivedirectoryobjectid,isdisabled,accessmode` |
  | Tabelmachtiging *Gebruikers – lezen* | `systemuser`, Globaal, Lezen + Toevoegen aan, webrol Authenticated Users |

Alleen gebruikers die in de Dataverse-omgeving staan, zijn te vinden. Voeg medewerkers toe via een
beveiligingsgroep op de omgeving in het Power Platform-beheercentrum.

De map `azure-functions/zoek-gebruikers` (zoeken via Microsoft Graph) wordt niet meer gebruikt. Hij staat er nog als
alternatief voor als je de hele tenant wilt doorzoeken in plaats van alleen de gebruikers in de omgeving.

## Achtergrondproces

Het aanmaken en vrijgeven van het team staat in [`azure-functions/teams-proces`](azure-functions/teams-proces/README.md):
een Azure Function (Durable Functions) die via Microsoft Graph werkt, aangeroepen door een Logic App die reageert op de
status in Dataverse.

1. **Goedgekeurd** (`100000002`): de Function maakt het team met alleen de **informatiebeheerders** (contactpersonen met de webrol
   Informatiebeheerder) als eigenaar en
   maakt de kanalen uit `zs_kanalen`. De Logic App schrijft `zs_teamid` en `zs_teamurl` terug en zet de status op
   **Aangemaakt** (`100000003`).
2. De informatiebeheerder controleert het team in Teams.
3. **Vrijgeven** (`100000006`, gezet door de informatiebeheerder): de Function voegt de eigenaren uit `zs_eigenaren`
   (JSON `[{naam,email,id,entraId}]`) toe aan het team en aan alle privékanalen. De Logic App zet daarna de status op
   **Vrijgegeven** (`100000004`).

Mislukt een stap, dan blijft de status staan en komt de reden in *Toelichting informatiebeheer*. Een nieuwe poging
start je met *Resubmit* op de run in de Logic App.

## Statuswaarden

| Status | Waarde |
|---|---|
| Nieuwe aanvraag | 100000000 |
| In behandeling | 100000001 |
| Goedgekeurd | 100000002 |
| Aangemaakt | 100000003 |
| Vrijgegeven | 100000004 |
| Afgewezen | 100000005 |
| Vrijgeven | 100000006 |

## Projectstructuur

```
src/
  data/options.ts            keuzelijsten en statussen (waarden = Dataverse-choices)
  data/demoData.ts           voorbeelddata voor demo-modus
  services/auth.ts           Entra ID-aanmelding via Power Pages, webrollen, demo-gebruikers
  services/powerPagesApi.ts  Web API-client met anti-forgery token en retries
  services/aanvraagService.ts  Dataverse- en demo-implementatie
  services/gebruikersService.ts  personen zoeken in de Dataverse-tabel User of demo-adresboek
  components/PersoonZoeker.tsx   personenkiezer voor verantwoordelijke en eigenaren
azure-functions/teams-proces     achtergrondproces: team aanmaken en vrijgeven via Microsoft Graph
azure-functions/zoek-gebruikers  (niet in gebruik) alternatief: zoeken via Microsoft Graph
  pages/                     Start, NieuweAanvraag (wizard), MijnAanvragen, AanvraagDetail, Beheer (kanban)
dataverse/setup-dataverse.mjs  maakt tabel en kolommen aan via de Dataverse Web API
powerpages.config.json       configuratie voor pac pages upload-code-site
```
