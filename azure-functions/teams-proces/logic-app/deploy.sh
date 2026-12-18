#!/usr/bin/env bash
# Rolt de Logic Apps uit (Consumption) met de Dataverse-verbinding:
#   <logic-app-naam> (standaard la-teams-aanvragen)  workflow.json: reageert op statuswijzigingen en roept de Function aan
#   la-teams-archiefverzoek                         archiefverzoek.json: een eigenaar vraagt in het portaal om het team
#                                                   af te sluiten (archiveren of verwijderen); zet de aanvraag op
#                                                   Afsluiten aangevraagd
#
#   ./deploy.sh <resourcegroep> <function-app-naam> <dataverse-url> [logic-app-naam]
#
# De Dataverse-verbinding 'dataverse-teams-aanvragen' wordt aangemaakt als hij nog niet bestaat. Een nieuwe
# verbinding moet je daarna één keer autoriseren in de Azure-portal (API connection → Edit API connection →
# kies bij Authentication type OAuth → Authorize → Save). Maak de verbinding zonder parameterValueSet aan:
# met een lege OAuth-set meldt Azure 'Connected' zonder token en doet Save niets.
set -euo pipefail
RG="${1:?Resourcegroep}"; FUNC="${2:?Function App}"; DV="${3:?Dataverse-URL}"; LA="${4:-la-teams-aanvragen}"
DV="${DV%/}"
DIR="$(cd "$(dirname "$0")" && pwd)"
SUB=$(az account show --query id -o tsv)
LOC=$(az group show -n "$RG" --query location -o tsv)
API="/subscriptions/$SUB/providers/Microsoft.Web/locations/$LOC/managedApis/commondataservice"
CONN="/subscriptions/$SUB/resourceGroups/$RG/providers/Microsoft.Web/connections/dataverse-teams-aanvragen"

if ! az resource show --ids "$CONN" >/dev/null 2>&1; then
  az rest --method PUT --uri "https://management.azure.com$CONN?api-version=2016-06-01" --body \
    "{\"location\":\"$LOC\",\"properties\":{\"displayName\":\"Dataverse (Teams-aanvragen)\",\"api\":{\"id\":\"$API\"}}}" >/dev/null
  echo "Verbinding aangemaakt: autoriseer hem in de portal en draai dit script daarna opnieuw."
  echo "https://portal.azure.com/#resource$CONN/edit"
  exit 0
fi

KEY=$(az functionapp keys list -n "$FUNC" -g "$RG" --query functionKeys.default -o tsv)
HOST=$(az functionapp show -n "$FUNC" -g "$RG" --query defaultHostName -o tsv)
[ -z "$HOST" ] && HOST="$FUNC.azurewebsites.net"

rol_uit() { # <definitie.json> <logic-app-naam>
  python3 - "$DIR/$1" "$LOC" "$API" "$CONN" "https://$HOST" "$KEY" "$DV" > "$DIR/.workflow-deploy.json" <<'PY'
import json, sys
pad, loc, api, conn, url, key, dv = sys.argv[1:]
definitie = json.load(open(pad))
waarden = {"$connections": {"value": {"commondataservice": {"connectionId": conn, "connectionName": "dataverse-teams-aanvragen", "id": api}}},
  "functieUrl": {"value": url}, "functieSleutel": {"value": key}, "dataverseUrl": {"value": dv}}
# Alleen de parameters meegeven die de definitie kent.
parameters = {k: v for k, v in waarden.items() if k in definitie.get("parameters", {})}
print(json.dumps({"location": loc, "properties": {"state": "Enabled", "definition": definitie, "parameters": parameters}}))
PY
  az rest --method PUT --uri "https://management.azure.com/subscriptions/$SUB/resourceGroups/$RG/providers/Microsoft.Logic/workflows/$2?api-version=2019-05-01" \
    --body "@$DIR/.workflow-deploy.json" --query "properties.state" -o tsv
  rm -f "$DIR/.workflow-deploy.json"
  echo "Logic App $2 uitgerold."
}

rol_uit workflow.json "$LA"
rol_uit archiefverzoek.json la-teams-archiefverzoek
