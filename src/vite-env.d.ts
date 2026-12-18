/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Basis-URL van de Azure Function die in Entra ID zoekt, bv. https://func-teamsaanvragen.azurewebsites.net */
  readonly VITE_GEBRUIKERS_API_URL?: string
  /** Client-ID van de app-registratie die het Power Pages-token accepteert (ImplicitGrantFlow/RegisteredClientId). */
  readonly VITE_GEBRUIKERS_API_CLIENT_ID?: string
  /** Basis-URL van de Function App met de teambeheer-endpoints, zonder /api. Zie .env.production. */
  readonly VITE_TEAMBEHEER_API_URL?: string
  /** AppId van de Entra-app-registratie Teams Aanvragen - Teambeheer (MSAL-scope Teambeheer.Beheren). */
  readonly VITE_TEAMBEHEER_CLIENT_ID?: string
}
