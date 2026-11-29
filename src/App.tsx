import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { UpdateHinweis } from './components/UpdateHinweis'
import { AnmeldungProvider, useAnmeldung } from './lib/anmeldung'
import { Heute } from './pages/Heute'
import { Veranstaltungen, Technik, NichtGefunden } from './pages/Platzhalter'
import { Leute } from './pages/Leute'
import { Profil } from './pages/Profil'
import { Status } from './pages/Status'
import { Anmelden } from './pages/Anmelden'
import { KeinZugang } from './pages/KeinZugang'

function Seiten() {
  const { laedt, sitzung, ich } = useAnmeldung()

  if (laedt) {
    return (
      <div className="shell">
        <div className="empty" style={{ marginTop: '30vh' }}>
          JuKi Planer wird geladen …
        </div>
      </div>
    )
  }

  // Nicht angemeldet: nur Anmelden und Status (zum Prüfen der Verbindung)
  if (!sitzung || !ich) {
    return (
      <div className="shell">
        <Routes>
          <Route path="status" element={<Status />} />
          <Route path="*" element={sitzung ? <KeinZugang /> : <Anmelden />} />
        </Routes>
        <UpdateHinweis />
      </div>
    )
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Heute />} />
        <Route path="veranstaltungen" element={<Veranstaltungen />} />
        <Route path="technik" element={<Technik />} />
        <Route path="leute" element={<Leute />} />
        <Route path="profil" element={<Profil />} />
        <Route path="status" element={<Status />} />
        <Route path="*" element={<NichtGefunden />} />
      </Route>
    </Routes>
  )
}

export function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <AnmeldungProvider>
        <Seiten />
      </AnmeldungProvider>
    </BrowserRouter>
  )
}
