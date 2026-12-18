import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { probeerAutomatischAanmelden } from './services/auth'
import { TEAMBEHEER_AUTH_PAD } from './services/teambeheerAuth'
import './styles/theme.css'

const root = createRoot(document.getElementById('root')!)

const renderApp = () =>
  root.render(
    <StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </StrictMode>,
  )

if (window.location.pathname === TEAMBEHEER_AUTH_PAD) {
  // Antwoord van Entra ID voor Teambeheer (MSAL): doorgeven aan het hoofdvenster of terug naar de startpagina.
  import('@azure/msal-browser/redirect-bridge')
    .then((m) => m.broadcastResponseToMainFrame())
    .catch(() => window.location.replace('/teambeheer'))
} else if (probeerAutomatischAanmelden(renderApp)) {
  // Doorsturen naar Entra ID loopt; toon alleen een korte melding.
  root.render(<div className="sso-bezig" role="status">Bezig met aanmelden…</div>)
} else {
  renderApp()
}
