# Achtergrondproces: team aanmaken, vrijgeven en afsluiten

Azure Function (Node.js, Durable Functions) die via Microsoft Graph het Teams-team maakt voor een goedgekeurde
aanvraag uit Dataverse-tabel `zs_teamsaanvraag`, bij vrijgeven de eigenaren toegang geeft en een team afsluit
(archiveren of verwijderen) als een eigenaar daarom vraagt en een informatiebeheerder dat goedkeurt. Een Logic App
reageert op de statuswijziging in Dataverse, roept de Function aan en schrijft het resultaat terug.

```
Portaal / kanbanbord            Dataverse                    Logic App                         Azure Function → Graph
───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
status → Goedgekeurd  ──►  zs_status = 100000002  ──►  POST /api/teams-aanmaken  ──►  team maken, eigenaren =
                                                                                       informatiebeheerders, kanalen
                           zs_teamid, zs_teamurl,  ◄──  rij bijwerken             ◄──  { gelukt, teamId, teamUrl }
                           zs_status = Aangemaakt
informatiebeheerder controleert het team in Teams
status → Vrijgeven    ──►  zs_status = 100000006  ──►  POST /api/teams-vrijgeven ──►  eigenaren uit de aanvraag
                                                                                       → team + alle privékanalen
                           zs_status = Vrijgegeven ◄──  rij bijwerken             ◄──  { gelukt, toegevoegd[] }
                           zs_teameigenaar-rijen   ◄────────────────────────────────── eigenaren vastleggen (Mijn teams)
eigenaar: Mijn teams →     zs_teameigenaar: keuze, ──►  la-teams-archiefverzoek: kopieert het verzoek,
"Afsluiten"                categorieën of reden +       status → Afsluiten aangevraagd (alleen vanuit Vrijgegeven)
                           bevestiging, datum
IB'er keurt goed:     ──►  zs_status = 100000008  ──►  POST /api/teams-archiveren ──►  POST /teams/{id}/archive,
status → Archiveren        zs_status = Gearchiveerd,◄── rij bijwerken             ◄──  bewaartermijn bepalen
                           zs_bewarentot                                               { gelukt, bewarenTot }
of → Verwijderen      ──►  zs_status = 100000010  ──►  POST /api/teams-verwijderen ─►  DELETE /groups/{id}
                           zs_status = Verwijderd  ◄──  rij bijwerken             ◄──  { gelukt }
(of afwijzen: terug naar Vrijgegeven)
```

## Wat de Function doet

**`POST /api/teams-aanmaken`** (status *Goedgekeurd*)

1. Zoekt de informatiebeheerders op: de contactpersonen met de Power Pages-webrol **Informatiebeheerder**, gelezen
   uit Dataverse. Hun e-mailadres (`emailaddress1`, bij aanmelden gevuld met de UPN) wordt vertaald naar een
   Entra-gebruiker; lukt dat niet op UPN, dan zoekt de Function op mailadres. Zij worden de eerste eigenaren, zodat
   zij het team kunnen controleren voordat de aanvragers erbij kunnen.
2. Maakt het team met `POST /teams` (sjabloon *standard*, privé, beschrijving uit `zs_omschrijving` met het
   aanvraagnummer en de markering `[aanvraag:<guid>]` erachter). Graph werkt dit asynchroon af; de Function controleert de `teamsAsyncOperation` elke
   30 seconden, maximaal 15 minuten.
3. Voegt de overige informatiebeheerders toe als eigenaar.
4. Maakt de kanalen uit `zs_kanalen`. *Algemeen* slaat ze over (dat kanaal maakt Teams zelf). Privékanalen krijgen de
   informatiebeheerders als eigenaar. Ongeldige tekens in kanaalnamen worden vervangen door `-`.
5. Geeft `teamId` en `teamUrl` terug.

**`POST /api/teams-vrijgeven`** (status *Vrijgeven* `100000006`, `zs_teamid` gevuld)

1. Zoekt de eigenaren uit `zs_eigenaren` op in Entra ID (op object-ID, anders op UPN).
2. Voegt ze toe als eigenaar van het team en van alle privékanalen. Is iemand al gewoon lid, dan wordt de rol
   omgezet naar eigenaar.

3. Legt de eigenaren uit de aanvraag plus de verantwoordelijke vast in de koppeltabel `zs_teameigenaar`, gekoppeld
   aan hun contactpersoon in Power Pages. Daarmee zien ze het team in het portaal onder **Mijn teams**. Lukt dat niet,
   dan is dat een aandachtspunt; de timer hieronder probeert het opnieuw.

**Team afsluiten.** Een eigenaar kiest in het portaal onder *Mijn teams* → **Afsluiten**:

- **Archiveren**, met een of meer *informatiecategorieën* (tabel `zs_informatiecategorie`, beheerd door
  informatiebeheer, elk met een bewaartermijn in jaren). De langste termijn bepaalt **Bewaren tot**. Kiest de
  eigenaar alleen categorieën zonder termijn (*Tijdelijke informatie*), dan stelt het portaal verwijderen voor.
- **Verwijderen**, met een reden (*klaar, gegevens veiliggesteld* of *verkeerd aangemaakt / niet gebruikt*) en een
  verplichte bevestiging.

De keuze komt via `zs_teameigenaar` en `la-teams-archiefverzoek` op de aanvraag (`zs_afsluitwijze`,
`zs_informatiecategorieen` als JSON-momentopname, `zs_verwijderreden`, `zs_bevestigd`). De informatiebeheerder kan
alleen goedkeuren wat de eigenaar koos.

**`POST /api/teams-archiveren`** (status *Archiveren* `100000008`, `zs_teamid` gevuld)

1. Weigert als de eigenaar om verwijderen vroeg.
2. Controleert of het team al gearchiveerd is (`isArchived`); zo ja, dan gaat hij meteen door.
3. Archiveert het team met `POST /teams/{id}/archive` en wacht op de `teamsAsyncOperation` (elke 30 s, max. 15 min).
   Leden kunnen daarna alles nog lezen, maar niets meer plaatsen of wijzigen. De SharePoint-site alleen-lezen maken
   (`shouldSetSpoSiteReadOnlyForMembers`) ondersteunt Graph niet met applicatierechten; dat gebeurt dus niet.
4. Leest de actuele bewaartermijnen van de gekozen categorieën uit `zs_informatiecategorie` (een categorie die niet
   meer bestaat houdt de termijn uit het verzoek) en geeft `bewarenTot` (archiveerdatum + langste termijn) en
   `bewaartermijnJaren` terug. De Logic App schrijft `zs_bewarentot`. Daarmee kan het ziekenhuis later
   retentiebeleid of een vernietigingslijst opbouwen; de Function verwijdert zelf niets na afloop van de termijn.

**`POST /api/teams-verwijderen`** (status *Verwijderen* `100000010`, `zs_teamid` gevuld)

1. Weigert (400) als de eigenaar niet om verwijderen vroeg (`zs_afsluitwijze`) of de bevestiging niet aanvinkte
   (`zs_bevestigd`). Een verkeerd gezette status kan zo nooit een team met inhoud vernietigen.
2. Leest de groep en controleert dat de extensie `nl.teamsaanvragen.aanvraag` op de groep, of anders de markering `[aanvraag:<guid>]` in de beschrijving, bij deze aanvraag hoort;
   anders weigert hij.
3. Verwijdert de Microsoft 365-groep met `DELETE /groups/{id}`: team, gesprekken, SharePoint-site en mailbox. Een
   beheerder kan de groep nog **30 dagen** herstellen (Entra-beheercentrum → *Groepen* → *Verwijderde groepen*).
   Is de groep al weg, dan is de stap geslaagd.

**Timer `teameigenaren-bijwerken`** (elke 5 minuten)

Een contactpersoon ontstaat pas als iemand zich voor het eerst aanmeldt in het portaal. De timer loopt alle teams
langs (status Vrijgegeven, Afsluiten aangevraagd, Archiveren, Gearchiveerd, Verwijderen), maakt ontbrekende rijen in
`zs_teameigenaar` en koppelt de contactpersoon zodra die bestaat (op `emailaddress1` = UPN). Teams die vóór deze
functie zijn vrijgegeven, worden zo ook aangevuld.

**Herhaalbaar.** Elke aanvraag krijgt per stap één orchestratie (`teams-aanmaken-<aanvraag-id>`). Wordt dezelfde
aanvraag nog eens gestuurd terwijl hij loopt of al gelukt is, dan krijg je die terug in plaats van een tweede team.
Na een mislukking start een nieuwe poging. Bestaat er al een team met de markering `[aanvraag:<guid>]` van deze
aanvraag in de beschrijving, dan wordt dat team gebruikt. Bestaat er een *ander* team met dezelfde naam, dan stopt de Function met een melding.
Tijdelijke Graph-fouten (429, 5xx, vertraging na het aanmaken) worden tot 5 keer opnieuw geprobeerd.

**Aandachtspunten in plaats van fouten.** Een eigenaar die niet bestaat of een kanaal dat niet lukt, laat het
proces niet mislukken; het komt in `waarschuwingen` en in `samenvatting`. De informatiebeheerder ziet dat bij de
controle in de status *Aangemaakt*.

### Antwoord

De Function antwoordt meteen met `202 Accepted` en een `Location`-header (Durable Functions). De HTTP-actie van de
Logic App volgt die automatisch (asynchroon patroon) en krijgt `200` zodra het klaar is. Het resultaat staat in
`output`:

```json
{
  "runtimeStatus": "Completed",
  "output": {
    "gelukt": true,
    "teamId": "19f2…",
    "teamUrl": "https://teams.microsoft.com/l/team/…",
    "waarschuwingen": [],
    "samenvatting": "Team aangemaakt met de informatiebeheerders als eigenaar. …"
  }
}
```

Bij `gelukt: false` staat de reden in `output.fout`. Ongeldige invoer (geen eigenaren, verkeerde status, kapotte
JSON) geeft direct `400`.

## App-instellingen

| Instelling | Waarde |
|---|---|
| `DATAVERSE_URL` | URL van de omgeving, bijv. `https://<org>.crm4.dynamics.com`. |
| `INFORMATIEBEHEERDER_WEBROL_ID` | Id van de webrol Informatiebeheerder. Voor deze site: `62e256d5-4217-427f-9735-c899bbc17283` (zie `.powerpages-site/web-roles/Informatiebeheerder.webrole.yml`). |
| `DATAVERSE_WEBROL_RELATIE` | Optioneel. N:N-relatie tussen webrol en contactpersoon, standaard `powerpagecomponent_mspp_webrole_contact` (uitgebreid datamodel). |
| `INFORMATIEBEHEERDERS` | Optioneel. Extra eigenaren: UPN's of object-ID's, gescheiden door komma's. |
| `INFORMATIEBEHEERDERS_GROEP_ID` | Optioneel. Extra eigenaren uit een Entra-groep (geneste groepen tellen mee). Leden mogen ook Teambeheer gebruiken. |
| `TEAMS_ZICHTBAARHEID` | `private` (standaard) of `public`. Alleen voor aanvragen zonder `zs_teaminstellingen`; anders bepaalt het sjabloon de zichtbaarheid en de overige Teams-instellingen. |
| `TEAMBEHEER_CLIENT_ID` | Teambeheer: appId van de app-registratie *Teams Aanvragen - Teambeheer* (zet `scripts/teambeheer-app.sh`). Gelijk aan `VITE_TEAMBEHEER_CLIENT_ID` in `.env.production`. |
| `ENTRA_TENANT_ID` | Teambeheer: tenant-id voor de tokencontrole (valt terug op `AZURE_TENANT_ID`). |
| `AzureWebJobsStorage` | Opslagaccount van de Function App (nodig voor Durable Functions). |

Een contactpersoon met de webrol maar zonder e-mailadres, of zonder bijbehorende Entra-gebruiker, wordt overgeslagen
en komt als aandachtspunt in de notitie. Zonder één gevonden informatiebeheerder wordt er geen team gemaakt.

## Inrichten in Azure

1. **Function App maken**: Linux, Node.js 20 of hoger, Functions v4 (Flex Consumption of Consumption).
2. **Code publiceren** vanuit deze map (Azure Functions Core Tools **4.x**):
   ```bash
   npm install
   func azure functionapp publish <function-app-naam>
   ```
3. **Graph-rechten** voor de managed identity (Cloud Shell, als Privileged Role Administrator of Global Admin):
   ```bash
   ./scripts/graph-rechten.sh <function-app-naam> <resourcegroep>
   ```
   Kent toe: `Team.Create`, `Team.ReadBasic.All`, `TeamMember.ReadWrite.All`, `Channel.Create`,
   `Channel.ReadBasic.All`, `ChannelMember.ReadWrite.All`, `Group.Read.All`, `User.Read.All` en
   `TeamSettings.ReadWrite.All` (archiveren) en `Group.ReadWrite.All` (verwijderen). Het script slaat rechten over
   die al zijn toegekend. Voor Teambeheer komen daar `Channel.Delete.All`, `Sites.Read.All` en het
   **SharePoint**-recht `Sites.FullControl.All` bij (zie *Teambeheer* hieronder). `Group.ReadWrite.All` geeft schrijfrechten op alle groepen; de Function gebruikt het alleen
   voor `DELETE /groups/{id}` van een groep met de markering van de aanvraag.
4. **Toegang tot Dataverse** voor de managed identity, om de webrol te lezen:
   - Power Platform-beheercentrum → omgeving → *Instellingen* → *Gebruikers en machtigingen* → **Toepassingsgebruikers**
     → *Nieuwe app-gebruiker* → kies de managed identity van de Function App (zoek op de naam van de Function App of
     op de *Application (client) ID* uit Entra ID → *Enterprise applications*).
   - Geef een beveiligingsrol met **Lezen** op *Contactpersoon* en *Power Pages-onderdeel* (`powerpagecomponent`),
     organisatiebreed. Een eigen rol "Teams-proces lezen" is netter dan *Systeembeheerder*.
   - Voor Mijn teams en archiveren daarnaast, organisatiebreed: **Lezen**, **Toevoegen aan** (*Append To*) op
     *Teams-aanvraag* (`zs_teamsaanvraag`); **Maken**, **Lezen**, **Schrijven**, **Toevoegen** (*Append*) op
     *Teameigenaar* (`zs_teameigenaar`); **Toevoegen aan** op *Contactpersoon*. De Function schrijft alleen in
     `zs_teameigenaar`; de status van aanvragen blijft de Logic App zetten.
   - Voor de bewaartermijn bij archiveren: **Lezen** op *Informatiecategorie* (`zs_informatiecategorie`).
   - Voor Teambeheer: **Maken** en **Lezen** op *Teambeheerlog* (`zs_teambeheerlog`), **Schrijven** op *Teams-aanvraag*
     (alleen om de eigenarenlijst bij te werken als een informatiebeheerder eigenaren wijzigt) en **Verwijderen** op
     *Teameigenaar*.
   - Controleer de relatie (in PPDemo2 op 2026-12-14 gecontroleerd: werkt). Deze query moet de contactpersonen
     met de webrol teruggeven:
     ```
     GET <DATAVERSE_URL>/api/data/v9.2/powerpagecomponents(<webrol-id>)/powerpagecomponent_mspp_webrole_contact?$select=fullname,emailaddress1
     ```
     Wijkt die af, zet dan `DATAVERSE_WEBROL_RELATIE`.
5. **App-instellingen** uit de tabel hierboven zetten.
6. **Functiesleutel** ophalen: Function App → *App keys* → `default`. Die gebruikt de Logic App.

Lokaal draaien kan met `func start` (Core Tools 4.x, Azurite voor opslag) en een `local.settings.json` op basis van
`local.settings.sample.json`; lokaal gebruikt `DefaultAzureCredential` dan de app-registratie uit die instellingen.

## Logic App inrichten

**Snelste weg:** `logic-app/workflow.json` bevat de complete definitie (trigger, switch, terugschrijven, foutafhandeling).
Uitrollen met:

```bash
./logic-app/deploy.sh <resourcegroep> <function-app-naam> <dataverse-url>
```

De eerste keer maakt het script de Dataverse-verbinding aan en stopt. Autoriseer die verbinding in de Azure-portal
(*API connection* → *Edit API connection* → **Authorize** → **Save**) en draai het script opnieuw. De functiesleutel
gaat als beveiligde parameter mee en staat niet in de repo.

Het script rolt ook **`la-teams-archiefverzoek`** uit (`logic-app/archiefverzoek.json`), met dezelfde verbinding.
Die reageert als een eigenaar in het portaal vraagt om het team af te sluiten (`zs_teameigenaar.zs_archiveringaangevraagdop`
gewijzigd), leest de aanvraag en zet die, alleen als hij op *Vrijgegeven* staat, op **Afsluiten aangevraagd**
(`100000007`) met de keuze (archiveren of verwijderen), de categorieën of de reden en bevestiging, de toelichting en
de naam van de eigenaar. Een eigenaar kan in het portaal zelf geen status zetten.
De verbinding heeft daarvoor ook **Lezen** op *Teameigenaar* nodig.

Hieronder staat dezelfde opbouw als stappen in de designer.

Eén Logic App (Consumption of Standard) met een Dataverse-verbinding. De verbinding moet de rij mogen bijwerken;
gebruik bij voorkeur een service principal (application user in de omgeving) in plaats van een persoonlijk account.

1. **Trigger** *Microsoft Dataverse → When a row is added, modified or deleted*
   - Change type: **Modified**
   - Table name: **Teams-aanvragen** (`zs_teamsaanvraag`)
   - Scope: **Organization**
   - Select columns: `zs_status`
   - Filter rows: `zs_status eq 100000002 or zs_status eq 100000006 or zs_status eq 100000008 or zs_status eq 100000010`

   Doordat de trigger alleen op `zs_status` reageert en alleen op Goedgekeurd, Vrijgeven, Archiveren en Verwijderen,
   start het bijwerken naar *Aangemaakt*, *Vrijgegeven*, *Gearchiveerd* of *Verwijderd* of van de notitie de Logic
   App niet opnieuw.

   Wijzigt het filter (zoals bij het toevoegen van Verwijderen), controleer dan na het uitrollen in Dataverse de
   tabel *Callback Registrations* (`callbackregistrations`, filter `entityname eq 'zs_teamsaanvraag'`): er hoort er
   één te zijn, met het nieuwe filter. Verwijder een achtergebleven registratie met het oude filter.

2. **Switch** op `@triggerBody()?['zs_status']`.

3. **Case `100000002` (Goedgekeurd)**
   - *HTTP* (ingebouwd), naam `Team_aanmaken`: POST naar `https://<function-app>.azurewebsites.net/api/teams-aanmaken`,
     query-parameter `code` = functiesleutel (geen `x-functions-key`-header: die stuurt de Logic App ook mee bij het
     pollen van de statuslink van Durable Functions, en dan weigert de Function met 403), body `@triggerBody()`. Laat *Asynchronous pattern* aan staan
     (standaard). In code view:
     ```json
     "Team_aanmaken": {
       "type": "Http",
       "inputs": {
         "method": "POST",
         "uri": "https://<function-app>.azurewebsites.net/api/teams-aanmaken",
         "queries": { "code": "@parameters('functiesleutel')" },
         "body": "@triggerBody()"
       },
       "runAfter": {}
     }
     ```
   - *Condition* `@body('Team_aanmaken')?['output']?['gelukt']` is equal to `true`
     - **Ja** → *Dataverse → Update a row*, Row ID `@triggerBody()?['zs_teamsaanvraagid']`:
       - Teams team-id: `@body('Team_aanmaken')?['output']?['teamId']`
       - Teams-link: `@body('Team_aanmaken')?['output']?['teamUrl']`
       - Status: **Aangemaakt** (`100000003`)
       - Toelichting informatiebeheer: zie *notitie* hieronder
     - **Nee** → *Update a row*: alleen de notitie bijwerken; de status blijft *Goedgekeurd*.

4. **Case `100000006` (Vrijgeven)**
   - *HTTP* `Team_vrijgeven` op dezelfde manier naar `/api/teams-vrijgeven`.
   - Gelukt → *Update a row*: status **Vrijgegeven** (`100000004`) en de notitie bijwerken met
     `@body('Team_vrijgeven')?['output']?['samenvatting']`. Mislukt → alleen de notitie; de status blijft *Vrijgeven*.

5. **Case `100000008` (Archiveren)**
   - *HTTP* `Team_archiveren` op dezelfde manier naar `/api/teams-archiveren`.
   - Gelukt → *Update a row*: status **Gearchiveerd** (`100000009`), **Bewaren tot**
     (`@body('Team_archiveren')?['output']?['bewarenTot']`) en de notitie. Mislukt → alleen de notitie; de status
     blijft *Archiveren*.

6. **Case `100000010` (Verwijderen)**
   - *HTTP* `Team_verwijderen` naar `/api/teams-verwijderen`.
   - Gelukt → status **Verwijderd** (`100000011`) en de notitie. Mislukt → alleen de notitie; de status blijft
     *Verwijderen*.

**Notitie** (voegt de uitkomst toe aan wat de informatiebeheerder al had geschreven):

```
@{concat(coalesce(triggerBody()?['zs_beoordelingsnotitie'], ''), decodeUriComponent('%0A%0A'), '[Achtergrondproces] ', body('Team_aanmaken')?['output']?['samenvatting'])}
```

**Herkenning van het team.** Tijdens het aanmaken staat `[aanvraag:<guid>]` in de beschrijving. Als laatste stap legt de
Function de GUID vast in een open extensie op de groep en haalt ze de markering uit de beschrijving, zodat gebruikers die niet zien.

**Opnieuw proberen.** Statussen gaan in het portaal alleen vooruit, dus na een mislukking blijft de aanvraag op
*Goedgekeurd* (of *Vrijgeven*) staan met de reden in de notitie. Los de oorzaak op en kies in de Logic App bij de
mislukte run **Resubmit**. De Function pakt het veilig opnieuw op.

Zet ook een *Configure run after* op *has failed / has timed out* achter de HTTP-actie, met een *Update a row* die
"Achtergrondproces niet bereikbaar" in de notitie zet. Zo blijft een aanvraag nooit zonder uitleg hangen.

## Teambeheer (scherm voor informatiebeheerders)

Informatiebeheerders beheren in het portaal (menu *Teambeheer*) álle teams in de tenant, zonder eigenaar te zijn: eigenaren
en leden, naam en siteadres, kanalen en privacy. De SPA roept daarvoor `/api/beheer/...` aan (zie `src/functions/beheer.js`);
de Function voert alles uit met haar managed identity.

**Beveiliging.** Deze endpoints hebben geen functiesleutel (die zou in de browser staan). In plaats daarvan:
1. De SPA meldt de gebruiker met MSAL (`@azure/msal-browser`) stil aan bij Entra ID (zelfde sessie als het portaal) en
   vraagt een toegangstoken voor `api://<TEAMBEHEER_CLIENT_ID>/Teambeheer.Beheren`. De app-registratie heeft als
   SPA-redirect-URI `<site>/teambeheer/auth`; die pagina geeft het antwoord alleen door aan het hoofdvenster.
2. De Function controleert handtekening (sleutels van Entra), issuer (`https://login.microsoftonline.com/<tenant>/v2.0`),
   audience, verloopdatum en de scope `Teambeheer.Beheren` (`src/lib/entratoken.js`).
3. De Function controleert of de gebruiker informatiebeheerder is, met dezelfde bron als bij het aanmaken van teams:
   de contactpersonen met de webrol Informatiebeheerder (en eventueel `INFORMATIEBEHEERDERS` en
   `INFORMATIEBEHEERDERS_GROEP_ID`). Het Entra-account wordt via het object-ID uit het token in Graph opgezocht en op
   UPN, mail of otherMails gekoppeld aan het e-mailadres van de contactpersoon. Geen informatiebeheerder: `403`.

Het token van Power Pages zelf (`/_services/auth/token`) gebruiken we niet: daarvoor is een eigen, door een CA
ondertekend certificaat op de site nodig (foutmelding `PortalSTS0018`).

**Logboek.** Elke wijziging komt in Dataverse-tabel `zs_teambeheerlog` (wie, wat, welk team). In het auditlog van Entra
staat alleen de Function als uitvoerder. Het logboek staat per team in het portaal.

**Mijn teams.** Wijzigt een informatiebeheerder de eigenaren van een team dat via het portaal is aangevraagd, dan werkt
de Function ook de eigenarenlijst van de aanvraag en `zs_teameigenaar` bij.

**Siteadres wijzigen.** Graph kan het adres van een site niet wijzigen. De Function gebruikt daarom dezelfde REST-API als
het SharePoint-beheercentrum en `Rename-PnPTenantSite`: `POST https://<tenant>-admin.sharepoint.com/_api/SiteRenameJobs?api-version=1.4.7`.
Deze API is **niet gedocumenteerd** en niet door Microsoft ondersteund; hij kan zonder aankondiging veranderen. Hij vraagt
het SharePoint-applicatierecht `Sites.FullControl.All` (volledige toegang tot alle sites). Vooraf controleert de Function
via Graph of het nieuwe adres vrij is; SharePoint zet een doorverwijzing op het oude adres. Het e-mailadres van de groep
verandert niet mee.

**Inrichten** (bovenop de stappen hierboven):
1. `./scripts/graph-rechten.sh <function-app> <resourcegroep>` opnieuw draaien (kent de nieuwe rechten toe).
2. Dataverse: `node dataverse/setup-dataverse.mjs --solution TeamsAanvragen` (maakt `zs_teambeheerlog`), en de
   beveiligingsrol van de Function uitbreiden zoals in stap 4 hierboven.
3. App-registratie maken en app-instellingen zetten:
   ```bash
   ./scripts/teambeheer-app.sh <function-app> <resourcegroep> https://falcotademo.powerappsportals.com
   ```
   Het script maakt of werkt *Teams Aanvragen - Teambeheer* bij (scope `Teambeheer.Beheren`, SPA-redirect-URI,
   beheerderstoestemming) en zet `TEAMBEHEER_CLIENT_ID` en `ENTRA_TENANT_ID`. Zet de getoonde appId als
   `VITE_TEAMBEHEER_CLIENT_ID` in `.env.production`.
4. **CORS** op de Function App: alleen het adres van de site toestaan:
   ```bash
   az functionapp cors add -n <function-app> -g <resourcegroep> --allowed-origins https://falcotademo.powerappsportals.com
   ```
5. Function publiceren, daarna de site bouwen en uploaden (`npm run build` gebruikt `.env.production` met het adres van
   de Function App; controleer dat met `az functionapp show ... --query defaultHostName`).

## Testen

```bash
npm test
```

De tests bootsen Graph en Dataverse na en lopen de orchestraties voor aanmaken, vrijgeven, archiveren en verwijderen stap voor
stap door (invoercontrole, kanaalnamen, idempotentie, privékanalen, eigenaren vastleggen, foutafhandeling). Ze raken
geen tenant.
