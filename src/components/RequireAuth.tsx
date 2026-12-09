import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { getCurrentUser, isInformatiebeheerder, login } from '../services/auth'
import { Icon } from './Icon'

function MicrosoftLogo() {
  return (
    <svg width="20" height="20" viewBox="0 0 21 21" aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  )
}

export function LoginPanel() {
  const location = useLocation()
  return (
    <div className="container">
      <div className="card login-panel">
        <div className="card-body stack" style={{ alignItems: 'center' }}>
          <span className="brand-mark" style={{ width: 52, height: 52, borderRadius: 14 }}><Icon name="lock" size={24} /></span>
          <h1 style={{ fontSize: '1.6rem', margin: 0 }}>Aanmelden</h1>
          <p className="muted" style={{ margin: 0 }}>
            Meld je aan met je ziekenhuisaccount om een Teams-team aan te vragen of je aanvragen te bekijken.
          </p>
          <button className="ms-btn" onClick={() => login(location.pathname)}>
            <MicrosoftLogo /> Aanmelden met Microsoft
          </button>
          <p className="small muted" style={{ margin: 0 }}>Eenmalige aanmelding via Microsoft Entra ID.</p>
        </div>
      </div>
    </div>
  )
}

export function RequireAuth({ children, rol }: { children: ReactNode; rol?: 'informatiebeheerder' }) {
  const user = getCurrentUser()
  if (!user) return <LoginPanel />
  if (rol === 'informatiebeheerder' && !isInformatiebeheerder(user)) {
    return (
      <div className="container">
        <div className="card login-panel">
          <div className="card-body stack" style={{ alignItems: 'center' }}>
            <h1 style={{ fontSize: '1.5rem', margin: 0 }}>Geen toegang</h1>
            <p className="muted" style={{ margin: 0 }}>
              Deze pagina is alleen beschikbaar voor informatiebeheerders. Neem contact op met de servicedesk als je
              denkt dat dit niet klopt.
            </p>
          </div>
        </div>
      </div>
    )
  }
  return <>{children}</>
}
