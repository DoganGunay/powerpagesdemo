#!/usr/bin/env bash
# Geeft de managed identity van de Function App de Microsoft Graph-applicatierechten die nodig zijn
# om teams aan te maken, eigenaren toe te voegen en teams te archiveren. Draai dit in Azure Cloud Shell of met `az login`
# als Privileged Role Administrator of Global Administrator (app-rollen toekennen vraagt admin consent).
#
#   ./graph-rechten.sh <function-app-naam> <resourcegroep>
set -euo pipefail
APP="${1:?Naam van de Function App}"
RG="${2:?Resourcegroep}"

RECHTEN=(
  Team.Create                 # POST /teams
  Team.ReadBasic.All          # GET /teams/{id} (webUrl)
  TeamMember.ReadWrite.All    # eigenaren toevoegen aan het team
  Channel.Create              # kanalen aanmaken
  Channel.ReadBasic.All       # bestaande kanalen lezen
  ChannelMember.ReadWrite.All # eigenaren toevoegen aan privékanalen
  Group.Read.All              # bestaand team zoeken, leden van de informatiebeheerdersgroep
  User.Read.All               # eigenaren opzoeken op UPN of object-ID
  TeamSettings.ReadWrite.All  # team archiveren (POST /teams/{id}/archive)
  Group.ReadWrite.All         # team verwijderen (DELETE /groups/{id}); alleen groepen met de markering van de aanvraag
)

az functionapp identity assign -n "$APP" -g "$RG" >/dev/null
MI=$(az functionapp identity show -n "$APP" -g "$RG" --query principalId -o tsv)
GRAPH_SP=$(az ad sp show --id 00000003-0000-0000-c000-000000000000 --query id -o tsv)
echo "Managed identity: $MI"

for recht in "${RECHTEN[@]}"; do
  ROL=$(az ad sp show --id 00000003-0000-0000-c000-000000000000 \
    --query "appRoles[?value=='$recht' && contains(allowedMemberTypes, 'Application')].id | [0]" -o tsv)
  if az rest --method GET --uri "https://graph.microsoft.com/v1.0/servicePrincipals/$MI/appRoleAssignments" \
      --query "value[?appRoleId=='$ROL'] | length(@)" -o tsv | grep -q '^1$'; then
    echo "  = $recht (al toegekend)"
    continue
  fi
  az rest --method POST --uri "https://graph.microsoft.com/v1.0/servicePrincipals/$MI/appRoleAssignments" \
    --headers "Content-Type=application/json" \
    --body "{\"principalId\":\"$MI\",\"resourceId\":\"$GRAPH_SP\",\"appRoleId\":\"$ROL\"}" >/dev/null
  echo "  + $recht"
done
echo "Klaar. Het kan enkele minuten duren voordat de rechten in het token van de Function zitten."
