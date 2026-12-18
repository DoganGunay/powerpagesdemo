/** Pad waar Entra ID het antwoord voor Teambeheer (MSAL) heen stuurt; main.tsx handelt het af met de redirect-bridge van MSAL.
 *  Moet als SPA-redirect-URI in de app-registratie staan (zie azure-functions/teams-proces/scripts/teambeheer-app.sh). */
export const TEAMBEHEER_AUTH_PAD = '/teambeheer/auth'
