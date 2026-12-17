import { App as AntdApp, ConfigProvider, Skeleton } from 'antd';
import enUS from 'antd/locale/en_US';
import zhCN from 'antd/locale/zh_CN';
import { type ReactNode, lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthPage } from '@/pages/login/AuthPage';
import { useAuthStore } from '@/stores/useAuthStore';
import { buildAntdTheme } from '@/theme/antdTheme';

const CareerLayout = lazy(() => import('@/pages/career/CareerLayout'));
const CareerOverviewPage = lazy(() => import('@/pages/career/CareerOverviewPage'));
const CareerResumePage = lazy(() => import('@/pages/career/CareerResumePage'));
const CareerRecommendationsPage = lazy(() => import('@/pages/career/CareerRecommendationsPage'));
const CareerNetworkPage = lazy(() => import('@/pages/career/CareerNetworkPage'));
const CareerAssessmentPage = lazy(() => import('@/pages/career/CareerAssessmentPage'));
const CareerCoachPage = lazy(() => import('@/pages/career/CareerCoachPage'));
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
  const locale = useAuthStore((s) => s.locale);
  const colorScheme = useAuthStore((s) => s.colorScheme);
  const bootstrapAuth = useAuthStore((s) => s.bootstrapAuth);

  useEffect(() => {
    document.documentElement.style.colorScheme = colorScheme;
    document.documentElement.lang = locale;
  }, [colorScheme, locale]);

  useEffect(() => {
    void bootstrapAuth();
  }, [bootstrapAuth]);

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
                    <CareerLayout />
                  </RequireAuth>
                }
              >
                <Route index element={<CareerOverviewPage />} />
                <Route path="resume" element={<CareerResumePage />} />
                <Route path="recommendations" element={<CareerRecommendationsPage />} />
                <Route path="network" element={<CareerNetworkPage />} />
                <Route path="assessment" element={<CareerAssessmentPage />} />
                <Route path="coach" element={<CareerCoachPage />} />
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
