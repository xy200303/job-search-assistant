import { App as AntdApp, ConfigProvider, Skeleton } from 'antd';
import enUS from 'antd/locale/en_US';
import zhCN from 'antd/locale/zh_CN';
import { type ReactNode, lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthPage } from '@/pages/login/AuthPage';
import { useAuthStore } from '@/stores/useAuthStore';
import { useChatStore } from '@/stores/useChatStore';
import { buildAntdTheme } from '@/theme/antdTheme';

const WorkspaceLayout = lazy(() => import('@/pages/workspace/WorkspaceLayout'));
const CareerAtlas = lazy(() => import('@/pages/career/CareerAtlas'));
const AdminLayout = lazy(() => import('@/pages/admin/AdminLayout'));

function RequireAuth({ children }: { children: ReactNode }) {
  const ready = useAuthStore((s) => s.ready);
  const accessToken = useAuthStore((s) => s.accessToken);
  const location = useLocation();

  if (!ready) {
    return <Skeleton active paragraph={{ rows: 8 }} style={{ padding: 36 }} />;
  }
  if (!accessToken) {
    const target = `${location.pathname}${location.search}`;
    const qs = target && target !== '/' ? `?redirect=${encodeURIComponent(target)}` : '';
    return <Navigate to={`/login${qs}`} replace />;
  }
  return <>{children}</>;
}

function PublicOnlyAuth({ mode }: { mode: 'login' | 'register' }) {
  const ready = useAuthStore((s) => s.ready);
  const accessToken = useAuthStore((s) => s.accessToken);
  const location = useLocation();

  if (!ready) {
    return <Skeleton active paragraph={{ rows: 8 }} style={{ padding: 36 }} />;
  }
  if (accessToken) {
    const params = new URLSearchParams(location.search);
    const redirect = params.get('redirect');
    const safeTarget =
      redirect && redirect.startsWith('/') && !redirect.startsWith('//') ? redirect : '/';
    return <Navigate to={safeTarget} replace />;
  }
  return <AuthPage mode={mode} />;
}

export function App() {
  const ready = useAuthStore((s) => s.ready);
  const locale = useAuthStore((s) => s.locale);
  const colorScheme = useAuthStore((s) => s.colorScheme);
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const bootstrapAuth = useAuthStore((s) => s.bootstrapAuth);
  const hydrateFromBackend = useChatStore((s) => s.hydrateFromBackend);
  const resetWorkspaceData = useChatStore((s) => s.resetWorkspaceData);

  useEffect(() => {
    document.documentElement.style.colorScheme = colorScheme;
    document.documentElement.lang = locale;
  }, [colorScheme, locale]);

  useEffect(() => {
    void bootstrapAuth();
  }, [bootstrapAuth]);

  useEffect(() => {
    if (!ready) return;
    if (accessToken) {
      void hydrateFromBackend(accessToken, tenantId);
    } else {
      resetWorkspaceData();
    }
  }, [ready, accessToken, tenantId, hydrateFromBackend, resetWorkspaceData]);

  return (
    <ConfigProvider locale={locale === 'en-US' ? enUS : zhCN} theme={buildAntdTheme(colorScheme)}>
      <AntdApp>
        <BrowserRouter>
          <Suspense fallback={<Skeleton active paragraph={{ rows: 6 }} style={{ padding: 24 }} />}>
            <Routes>
              <Route path="/login" element={<PublicOnlyAuth mode="login" />} />
              <Route path="/register" element={<PublicOnlyAuth mode="register" />} />
              <Route
                path="/"
                element={
                  <RequireAuth>
                    <WorkspaceLayout />
                  </RequireAuth>
                }
              >
                <Route path="atlas" element={<CareerAtlas />} />
              </Route>
              <Route
                path="/admin/*"
                element={
                  <RequireAuth>
                    <AdminLayout />
                  </RequireAuth>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AntdApp>
    </ConfigProvider>
  );
}
