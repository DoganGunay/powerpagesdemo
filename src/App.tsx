import { Routes, Route, Navigate } from 'react-router-dom'
import Layout from './components/Layout'
import { RequireAuth } from './components/RequireAuth'
import Home from './pages/Home'
import NieuweAanvraag from './pages/NieuweAanvraag'
import MijnAanvragen from './pages/MijnAanvragen'
import AanvraagDetail from './pages/AanvraagDetail'
import Beheer from './pages/Beheer'
import Vrijgegeven from './pages/Vrijgegeven'
import MijnTeams from './pages/MijnTeams'
import Teambeheer from './pages/Teambeheer'
import TeambeheerDetail from './pages/TeambeheerDetail'
import Instellingen from './pages/Instellingen'
import { SjablonenProvider } from './sjablonen'

export default function App() {
  return (
    <SjablonenProvider>
    <Layout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/aanvragen/nieuw" element={<RequireAuth><NieuweAanvraag /></RequireAuth>} />
        <Route path="/aanvragen" element={<RequireAuth><MijnAanvragen /></RequireAuth>} />
        <Route path="/teams" element={<RequireAuth><MijnTeams /></RequireAuth>} />
        <Route path="/aanvragen/:id" element={<RequireAuth><AanvraagDetail /></RequireAuth>} />
        <Route path="/beheer" element={<RequireAuth rol="informatiebeheerder"><Beheer /></RequireAuth>} />
        <Route path="/vrijgegeven" element={<RequireAuth rol="informatiebeheerder"><Vrijgegeven /></RequireAuth>} />
        <Route path="/teambeheer" element={<RequireAuth rol="informatiebeheerder"><Teambeheer /></RequireAuth>} />
        <Route path="/teambeheer/:id" element={<RequireAuth rol="informatiebeheerder"><TeambeheerDetail /></RequireAuth>} />
        <Route path="/instellingen" element={<RequireAuth rol="informatiebeheerder"><Instellingen /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
    </SjablonenProvider>
  )
}
