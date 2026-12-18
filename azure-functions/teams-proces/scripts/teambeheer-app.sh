#!/usr/bin/env bash
# Maakt (of werkt bij) de app-registratie waarmee het portaal het scherm Teambeheer aanroept:
#  - SPA-platform met het adres van de site als redirect-URI (MSAL in de browser, geen geheim);
#  - een eigen API-scope Teambeheer.Beheren, v2-tokens, en admin consent voor die scope;
# en zet de app-instellingen van de Function App (TEAMBEHEER_CLIENT_ID, ENTRA_TENANT_ID).
# Draai met `az login` als Application Administrator of Global Administrator (admin consent).
#
#   ./teambeheer-app.sh <function-app-naam> <resourcegroep> <site-url>
#   bijv. ./teambeheer-app.sh func-teams-aanvragen-bjl3 rg-teams-aanvragen https://falcotademo.powerappsportals.com
set -euo pipefail
FUNC="${1:?Naam van de Function App}"
RG="${2:?Resourcegroep}"
SITE="${3:?Adres van de site}"
SITE="${SITE%/}"
NAAM="Teams Aanvragen - Teambeheer"
SCOPE_ID=7d6c2f9e-3b1a-4c5e-9f20-5a8b1c3d4e6f   # vaste id, zodat opnieuw draaien niets dubbel maakt

TENANT=$(az account show --query tenantId -o tsv)
APP_ID=$(az ad app list --display-name "$NAAM" --query "[0].appId" -o tsv)
if [ -z "$APP_ID" ]; then
  APP_ID=$(az ad app create --display-name "$NAAM" --sign-in-audience AzureADMyOrg --query appId -o tsv)
  echo "+ app-registratie $APP_ID"
else
  echo "= app-registratie $APP_ID"
fi
OBJ=$(az ad app show --id "$APP_ID" --query id -o tsv)

# API: identifier, scope en v2-tokens; SPA-redirects (de pagina's van Teambeheer).
az rest --method PATCH --uri "https://graph.microsoft.com/v1.0/applications/$OBJ" --headers "Content-Type=application/json" --body "{
  \"identifierUris\": [\"api://$APP_ID\"],
  \"api\": {
    \"requestedAccessTokenVersion\": 2,
    \"oauth2PermissionScopes\": [{
      \"id\": \"$SCOPE_ID\", \"value\": \"Teambeheer.Beheren\", \"type\": \"User\", \"isEnabled\": true,
      \"adminConsentDisplayName\": \"Teams beheren via het portaal\",
      \"adminConsentDescription\": \"Laat het portaal Teams Aanvragen namens de aangemelde informatiebeheerder het scherm Teambeheer aanroepen.\",
      \"userConsentDisplayName\": \"Teams beheren via het portaal\",
      \"userConsentDescription\": \"Teambeheer in het portaal Teams Aanvragen gebruiken.\"
    }]
  },
  \"spa\": { \"redirectUris\": [\"$SITE/teambeheer/auth\"] },
  \"requiredResourceAccess\": [{ \"resourceAppId\": \"$APP_ID\", \"resourceAccess\": [{ \"id\": \"$SCOPE_ID\", \"type\": \"Scope\" }] }]
}" >/dev/null
echo "  API-scope api://$APP_ID/Teambeheer.Beheren, SPA-redirect $SITE/teambeheer/auth"

az ad sp show --id "$APP_ID" >/dev/null 2>&1 || { az ad sp create --id "$APP_ID" >/dev/null; echo "+ service principal"; }
sleep 10
az ad app permission admin-consent --id "$APP_ID" && echo "  admin consent gegeven"

az functionapp config appsettings set -n "$FUNC" -g "$RG" --settings "TEAMBEHEER_CLIENT_ID=$APP_ID" "ENTRA_TENANT_ID=$TENANT" >/dev/null
echo "  app-instellingen TEAMBEHEER_CLIENT_ID en ENTRA_TENANT_ID gezet op $FUNC"
echo
echo "Zet in .env.production: VITE_TEAMBEHEER_CLIENT_ID=$APP_ID en bouw en upload daarna de site."
