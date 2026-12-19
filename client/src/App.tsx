import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { FullPageLoader } from './components/FullPageLoader';
import { useAuth } from './lib/auth';
import { AuthPages } from './pages/AuthPages';
import { DashboardPage } from './pages/DashboardPage';
import { FilesPage } from './pages/FilesPage';
import { LandingPage } from './pages/LandingPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { PublicSharePage } from './pages/PublicSharePage';
import { SettingsPage } from './pages/SettingsPage';
import { SharedPage } from './pages/SharedPage';
import { StoragePage } from './pages/StoragePage';
import { TrashPage } from './pages/TrashPage';

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageLoader label="Preparing your drive" />;
  if (!user) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<AuthPages mode="login" />} />
      <Route path="/register" element={<AuthPages mode="register" />} />
      <Route path="/verify-email" element={<AuthPages mode="verify" />} />
      <Route path="/forgot-password" element={<AuthPages mode="forgot" />} />
      <Route path="/reset-password" element={<AuthPages mode="reset" />} />
      <Route path="/s/:token" element={<PublicSharePage />} />

      <Route
        path="/app"
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="files" element={<FilesPage mode="all" />} />
        <Route path="files/folder/:folderId" element={<FilesPage mode="all" />} />
        <Route path="recent" element={<FilesPage mode="recent" />} />
        <Route path="starred" element={<FilesPage mode="starred" />} />
        <Route path="shared" element={<SharedPage />} />
        <Route path="trash" element={<TrashPage />} />
        <Route path="storage" element={<StoragePage />} />
        <Route path="settings/account" element={<SettingsPage tab="account" />} />
        <Route path="settings/security" element={<SettingsPage tab="security" />} />
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
