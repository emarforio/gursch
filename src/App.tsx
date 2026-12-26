import { Route, Routes } from 'react-router-dom'
import { useT } from './i18n'
import { Layout } from './ui/Layout'
import { EmotesPage } from './ui/pages/EmotesPage'
import { HistoryPage, StatsRedirect } from './ui/pages/HistoryPage'
import { HomePage } from './ui/pages/HomePage'
import { LobbyPage } from './ui/pages/LobbyPage'
import { NewSessionPage } from './ui/pages/NewSessionPage'
import { OnlinePage } from './ui/pages/OnlinePage'
import { Placeholder } from './ui/pages/Placeholder'
import { PlayersPage } from './ui/pages/PlayersPage'
import { RoundEditPage } from './ui/pages/RoundEditPage'
import { RulesPage } from './ui/pages/RulesPage'
import { SeatingPage } from './ui/pages/SeatingPage'
import { SessionPage } from './ui/pages/SessionPage'
import { SettingsPage } from './ui/pages/SettingsPage'
import { SharedPage } from './ui/pages/SharedPage'

export function App() {
  const t = useT()
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="new" element={<NewSessionPage />} />
        <Route path="session/:id" element={<SessionPage />} />
        <Route path="session/:id/seating" element={<SeatingPage />} />
        <Route path="session/:id/round/:roundId" element={<RoundEditPage />} />
        <Route path="s/:id" element={<SharedPage />} />
        <Route path="online" element={<OnlinePage />} />
        <Route path="lobby/:id" element={<LobbyPage />} />
        <Route path="history" element={<HistoryPage />} />
        <Route path="stats" element={<StatsRedirect />} />
        <Route path="players" element={<PlayersPage />} />
        <Route path="rules" element={<RulesPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="emotes" element={<EmotesPage />} />
        <Route path="*" element={<Placeholder title={t.nav.notFound} note={t.nav.notFoundNote} />} />
      </Route>
    </Routes>
  )
}
