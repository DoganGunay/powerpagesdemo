# Achtergrondproces: team aanmaken en vrijgeven

Azure Function (Node.js, Durable Functions) die via Microsoft Graph het Teams-team maakt voor een goedgekeurde
aanvraag uit Dataverse-tabel `zs_teamsaanvraag`, en bij vrijgeven de eigenaren toegang geeft. Een Logic App
reageert op de statuswijziging in Dataverse, roept de Function aan en schrijft het resultaat terug.

```
Portaal / kanbanbord            Dataverse                    Logic App                         Azure Function → Graph
───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
status → Goedgekeurd  ──►  zs_status = 100000002  ──►  POST /api/teams-aanmaken  ──►  team maken, eigenaren =
                                                                                       informatiebeheerders, kanalen
                           zs_teamid, zs_teamurl,  ◄──  rij bijwerken             ◄──  { gelukt, teamId, teamUrl }
                           zs_status = Aangemaakt
informatiebeheerder controleert het team in Teams
status → Vrijgegeven  ──►  zs_status = 100000004  ──►  POST /api/teams-vrijgeven ──►  eigenaren uit de aanvraag
                                                                                       → team + alle privékanalen
                           notitie bijwerken       ◄──                            ◄──  { gelukt, toegevoegd[] }
```

## Wat de Function doet

**`POST /api/teams-aanmaken`** (status *Goedgekeurd*)

1. Zoekt de informatiebeheerders op (app-instellingen, zie hieronder). Zij worden de eerste eigenaren, zodat zij het
   team kunnen controleren voordat de aanvragers erbij kunnen.
2. Maakt het team met `POST /teams` (sjabloon *standard*, privé, beschrijving uit `zs_omschrijving` met het
   aanvraagnummer en de markering `[aanvraag:<guid>]` erachter). Graph werkt dit asynchroon af; de Function controleert de `teamsAsyncOperation` elke
   30 seconden, maximaal 15 minuten.
3. Voegt de overige informatiebeheerders toe als eigenaar.
4. Maakt de kanalen uit `zs_kanalen`. *Algemeen* slaat ze over (dat kanaal maakt Teams zelf). Privékanalen krijgen de
   informatiebeheerders als eigenaar. Ongeldige tekens in kanaalnamen worden vervangen door `-`.
5. Geeft `teamId` en `teamUrl` terug.

**`POST /api/teams-vrijgeven`** (status *Vrijgegeven*, `zs_teamid` gevuld)

1. Zoekt de eigenaren uit `zs_eigenaren` op in Entra ID (op object-ID, anders op UPN).
2. Voegt ze toe als eigenaar van het team en van alle privékanalen. Is iemand al gewoon lid, dan wordt de rol
   omgezet naar eigenaar.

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
| `INFORMATIEBEHEERDERS_GROEP_ID` | Object-ID van de Entra-groep met informatiebeheerders (geneste groepen tellen mee). |
| `INFORMATIEBEHEERDERS` | Of/en: UPN's of object-ID's, gescheiden door komma's. Handig voor de demo. |
| `TEAMS_ZICHTBAARHEID` | `private` (standaard) of `public`. |
| `AzureWebJobsStorage` | Opslagaccount van de Function App (nodig voor Durable Functions). |

Minstens één van de twee informatiebeheerder-instellingen is verplicht.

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
   `Channel.ReadBasic.All`, `ChannelMember.ReadWrite.All`, `Group.Read.All`, `User.Read.All`.
4. **App-instellingen** uit de tabel hierboven zetten.
5. **Functiesleutel** ophalen: Function App → *App keys* → `default`. Die gebruikt de Logic App.

Lokaal draaien kan met `func start` (Core Tools 4.x, Azurite voor opslag) en een `local.settings.json` op basis van
`local.settings.sample.json`; lokaal gebruikt `DefaultAzureCredential` dan de app-registratie uit die instellingen.

## Logic App inrichten

Eén Logic App (Consumption of Standard) met een Dataverse-verbinding. De verbinding moet de rij mogen bijwerken;
gebruik bij voorkeur een service principal (application user in de omgeving) in plaats van een persoonlijk account.

1. **Trigger** *Microsoft Dataverse → When a row is added, modified or deleted*
   - Change type: **Modified**
   - Table name: **Teams-aanvragen** (`zs_teamsaanvraag`)
   - Scope: **Organization**
   - Select columns: `zs_status`
   - Filter rows: `zs_status eq 100000002 or zs_status eq 100000004`

   Doordat de trigger alleen op `zs_status` reageert en alleen op Goedgekeurd en Vrijgegeven, start het bijwerken
   naar *Aangemaakt* of van de notitie de Logic App niet opnieuw.

2. **Switch** op `@triggerBody()?['zs_status']`.

3. **Case `100000002` (Goedgekeurd)**
   - *HTTP* (ingebouwd), naam `Team_aanmaken`: POST naar `https://<function-app>.azurewebsites.net/api/teams-aanmaken`,
     header `x-functions-key` = functiesleutel, body `@triggerBody()`. Laat *Asynchronous pattern* aan staan
     (standaard). In code view:
     ```json
     "Team_aanmaken": {
       "type": "Http",
       "inputs": {
         "method": "POST",
         "uri": "https://<function-app>.azurewebsites.net/api/teams-aanmaken",
         "headers": { "x-functions-key": "@parameters('functiesleutel')" },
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

4. **Case `100000004` (Vrijgegeven)**
   - *HTTP* `Team_vrijgeven` op dezelfde manier naar `/api/teams-vrijgeven`.
   - *Update a row*: notitie bijwerken met `@body('Team_vrijgeven')?['output']?['samenvatting']`.

**Notitie** (voegt de uitkomst toe aan wat de informatiebeheerder al had geschreven):

```
@{concat(coalesce(triggerBody()?['zs_beoordelingsnotitie'], ''), decodeUriComponent('%0A%0A'), '[Achtergrondproces] ', body('Team_aanmaken')?['output']?['samenvatting'])}
```

**Opnieuw proberen.** Statussen gaan in het portaal alleen vooruit, dus na een mislukking blijft de aanvraag op
*Goedgekeurd* (of *Vrijgegeven*) staan met de reden in de notitie. Los de oorzaak op en kies in de Logic App bij de
mislukte run **Resubmit**. De Function pakt het veilig opnieuw op.

Zet ook een *Configure run after* op *has failed / has timed out* achter de HTTP-actie, met een *Update a row* die
"Achtergrondproces niet bereikbaar" in de notitie zet. Zo blijft een aanvraag nooit zonder uitleg hangen.

## Testen

```bash
npm test
```

De tests bootsen Graph na en lopen beide orchestraties stap voor stap door (invoercontrole, kanaalnamen,
idempotentie, privékanalen, foutafhandeling). Ze raken geen tenant.
