# Achtergrondproces: team aanmaken, vrijgeven en archiveren

Azure Function (Node.js, Durable Functions) die via Microsoft Graph het Teams-team maakt voor een goedgekeurde
aanvraag uit Dataverse-tabel `zs_teamsaanvraag`, bij vrijgeven de eigenaren toegang geeft en een team archiveert
als een eigenaar daarom vraagt en een informatiebeheerder dat goedkeurt. Een Logic App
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
eigenaar: Mijn teams →     zs_teameigenaar:        ──►  la-teams-archiefverzoek:
"Archiveren aanvragen"     reden + datum                status → Archivering aangevraagd (alleen vanuit Vrijgegeven)
IB'er keurt goed:     ──►  zs_status = 100000008  ──►  POST /api/teams-archiveren ──►  POST /teams/{id}/archive
status → Archiveren        zs_status = Gearchiveerd ◄── rij bijwerken             ◄──  { gelukt }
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

**`POST /api/teams-archiveren`** (status *Archiveren* `100000008`, `zs_teamid` gevuld)

1. Controleert of het team al gearchiveerd is (`isArchived`); zo ja, dan is het meteen klaar.
2. Archiveert het team met `POST /teams/{id}/archive` en wacht op de `teamsAsyncOperation` (elke 30 s, max. 15 min).
   Leden kunnen daarna alles nog lezen, maar niets meer plaatsen of wijzigen. De SharePoint-site alleen-lezen maken
   (`shouldSetSpoSiteReadOnlyForMembers`) ondersteunt Graph niet met applicatierechten; dat gebeurt dus niet.

**Timer `teameigenaren-bijwerken`** (elke 5 minuten)

Een contactpersoon ontstaat pas als iemand zich voor het eerst aanmeldt in het portaal. De timer loopt alle teams
langs (status Vrijgegeven, Archivering aangevraagd, Archiveren, Gearchiveerd), maakt ontbrekende rijen in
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
| `INFORMATIEBEHEERDERS_GROEP_ID` | Optioneel. Extra eigenaren uit een Entra-groep (geneste groepen tellen mee). |
| `TEAMS_ZICHTBAARHEID` | `private` (standaard) of `public`. |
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
   `TeamSettings.ReadWrite.All` (archiveren). Het script slaat rechten over die al zijn toegekend.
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
Die reageert als een eigenaar in het portaal archivering aanvraagt (`zs_teameigenaar.zs_archiveringaangevraagdop`
gewijzigd), leest de aanvraag en zet die, alleen als hij op *Vrijgegeven* staat, op **Archivering aangevraagd**
(`100000007`) met de reden en de naam van de eigenaar. Een eigenaar kan in het portaal zelf geen status zetten.
De verbinding heeft daarvoor ook **Lezen** op *Teameigenaar* nodig.

Hieronder staat dezelfde opbouw als stappen in de designer.

Eén Logic App (Consumption of Standard) met een Dataverse-verbinding. De verbinding moet de rij mogen bijwerken;
gebruik bij voorkeur een service principal (application user in de omgeving) in plaats van een persoonlijk account.

1. **Trigger** *Microsoft Dataverse → When a row is added, modified or deleted*
   - Change type: **Modified**
   - Table name: **Teams-aanvragen** (`zs_teamsaanvraag`)
   - Scope: **Organization**
   - Select columns: `zs_status`
   - Filter rows: `zs_status eq 100000002 or zs_status eq 100000006 or zs_status eq 100000008`

   Doordat de trigger alleen op `zs_status` reageert en alleen op Goedgekeurd, Vrijgeven en Archiveren, start het
   bijwerken naar *Aangemaakt*, *Vrijgegeven* of *Gearchiveerd* of van de notitie de Logic App niet opnieuw.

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
   - Gelukt → *Update a row*: status **Gearchiveerd** (`100000009`) en de notitie. Mislukt → alleen de notitie; de
     status blijft *Archiveren*.

**Notitie** (voegt de uitkomst toe aan wat de informatiebeheerder al had geschreven):

```
@{concat(coalesce(triggerBody()?['zs_beoordelingsnotitie'], ''), decodeUriComponent('%0A%0A'), '[Achtergrondproces] ', body('Team_aanmaken')?['output']?['samenvatting'])}
```

**Opnieuw proberen.** Statussen gaan in het portaal alleen vooruit, dus na een mislukking blijft de aanvraag op
*Goedgekeurd* (of *Vrijgeven*) staan met de reden in de notitie. Los de oorzaak op en kies in de Logic App bij de
mislukte run **Resubmit**. De Function pakt het veilig opnieuw op.

Zet ook een *Configure run after* op *has failed / has timed out* achter de HTTP-actie, met een *Update a row* die
"Achtergrondproces niet bereikbaar" in de notitie zet. Zo blijft een aanvraag nooit zonder uitleg hangen.

## Testen

```bash
npm test
```

De tests bootsen Graph en Dataverse na en lopen de orchestraties voor aanmaken, vrijgeven en archiveren stap voor
stap door (invoercontrole, kanaalnamen, idempotentie, privékanalen, eigenaren vastleggen, foutafhandeling). Ze raken
geen tenant.
