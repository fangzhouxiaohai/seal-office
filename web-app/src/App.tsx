import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext';
import { CloudProvider } from './cloud/CloudContext';
import { AppShell } from './components/AppShell';
import { RequireAuth } from './components/RequireAuth';
import { HomePage } from './pages/HomePage';
import { TemplatesPage } from './pages/TemplatesPage';
import { AssistantPage } from './pages/AssistantPage';
import { SettingsPage } from './pages/SettingsPage';
import { LoginPage } from './pages/LoginPage';
import { SharePage } from './pages/SharePage';
import { WriterPage } from './pages/editors/WriterPage';
import { SheetPage } from './pages/editors/SheetPage';
import { SlidePage } from './pages/editors/SlidePage';
import { PdfPage } from './pages/editors/PdfPage';

function NotFoundPage() {
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg)' }}>
      <div style={{ textAlign: 'center' }}>
        <h1 style={{ fontSize: 40, marginBottom: 8 }}>404</h1>
        <p style={{ color: 'var(--t2)', marginBottom: 16 }}>页面不存在或链接已失效</p>
        <a className="btn btn-primary" href={import.meta.env.BASE_URL + 'home'}>
          返回首页
        </a>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <CloudProvider>
        <BrowserRouter basename="/office">
          <Routes>
            <Route path="/login" element={<LoginPage />} />

            {/* 强制登录：未登录用户无法访问任何文档页面（含分享页） */}
            <Route element={<RequireAuth />}>
              <Route element={<AppShell />}>
                <Route index element={<Navigate to="/home" replace />} />
                <Route path="/home" element={<HomePage />} />
                <Route path="/templates" element={<TemplatesPage />} />
                <Route path="/ai" element={<AssistantPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/share/:token" element={<SharePage />} />
              </Route>
              <Route path="/doc/:id" element={<WriterPage />} />
              <Route path="/sheet/:id" element={<SheetPage />} />
              <Route path="/slide/:id" element={<SlidePage />} />
              <Route path="/pdf/:id" element={<PdfPage />} />
            </Route>

            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </BrowserRouter>
      </CloudProvider>
    </AuthProvider>
  );
}