import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { probeerAutomatischAanmelden } from './services/auth'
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

if (probeerAutomatischAanmelden(renderApp)) {
  // Doorsturen naar Entra ID loopt; toon alleen een korte melding.
  root.render(<div className="sso-bezig" role="status">Bezig met aanmelden…</div>)
} else {
  renderApp()
}
