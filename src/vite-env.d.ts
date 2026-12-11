/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Basis-URL van de Azure Function die in Entra ID zoekt, bv. https://func-teamsaanvragen.azurewebsites.net */
  readonly VITE_GEBRUIKERS_API_URL?: string
  /** Client-ID van de app-registratie die het Power Pages-token accepteert (ImplicitGrantFlow/RegisteredClientId). */
  readonly VITE_GEBRUIKERS_API_CLIENT_ID?: string
}
