#!/usr/bin/env bash
# Geeft de managed identity van de Function App de Microsoft Graph-applicatierechten die nodig zijn
# om teams aan te maken, eigenaren toe te voegen, teams te archiveren en teams te beheren (scherm Teambeheer),
# plus het SharePoint-recht om het adres van een teamsite te wijzigen. Draai dit in Azure Cloud Shell of met `az login`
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
  Channel.Delete.All          # Teambeheer: kanaal verwijderen
  Sites.Read.All              # Teambeheer: adres van de teamsite lezen en controleren of een nieuw adres vrij is
)
# SharePoint Online (niet Graph): het siteadres wijzigen via /_api/SiteRenameJobs op de admin-site.
SHAREPOINT_RECHTEN=(
  Sites.FullControl.All       # Teambeheer: siteadres wijzigen (zelfde API als het SharePoint-beheercentrum)
)

az functionapp identity assign -n "$APP" -g "$RG" >/dev/null
MI=$(az functionapp identity show -n "$APP" -g "$RG" --query principalId -o tsv)
GRAPH_SP=$(az ad sp show --id 00000003-0000-0000-c000-000000000000 --query id -o tsv)
echo "Managed identity: $MI"

SP_SP=$(az ad sp show --id 00000003-0000-0ff1-ce00-000000000000 --query id -o tsv)

ken_toe() { # <resource-app-id> <resource-sp-object-id> <recht>
  local recht="$3"
  ROL=$(az ad sp show --id "$1" \
    --query "appRoles[?value=='$recht' && contains(allowedMemberTypes, 'Application')].id | [0]" -o tsv)
  if az rest --method GET --uri "https://graph.microsoft.com/v1.0/servicePrincipals/$MI/appRoleAssignments" \
      --query "value[?appRoleId=='$ROL'] | length(@)" -o tsv | grep -q '^1$'; then
    echo "  = $recht (al toegekend)"
    return
  fi
  az rest --method POST --uri "https://graph.microsoft.com/v1.0/servicePrincipals/$MI/appRoleAssignments" \
    --headers "Content-Type=application/json" \
    --body "{\"principalId\":\"$MI\",\"resourceId\":\"$2\",\"appRoleId\":\"$ROL\"}" >/dev/null
  echo "  + $recht"
}

echo "Microsoft Graph:"
for recht in "${RECHTEN[@]}"; do ken_toe 00000003-0000-0000-c000-000000000000 "$GRAPH_SP" "$recht"; done
echo "SharePoint Online:"
for recht in "${SHAREPOINT_RECHTEN[@]}"; do ken_toe 00000003-0000-0ff1-ce00-000000000000 "$SP_SP" "$recht"; done
echo "Klaar. Het kan enkele minuten duren voordat de rechten in het token van de Function zitten."
