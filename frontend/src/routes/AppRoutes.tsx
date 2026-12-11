import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { AppLayout } from '../components/layout/AppLayout';
import { BrandLogo } from '../components/common/BrandLogo';
import { LoadingState } from '../components/common/StateBlocks';
import { UserRole } from '../types';

const LoginPage = lazy(() => import('../pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const DashboardPage = lazy(() => import('../pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const DigitalTwinPage = lazy(() => import('../pages/DigitalTwinPage').then((m) => ({ default: m.DigitalTwinPage })));
const DrainIntelligencePage = lazy(() =>
  import('../pages/DrainIntelligencePage').then((m) => ({ default: m.DrainIntelligencePage }))
);
const ImageInspectionPage = lazy(() =>
  import('../pages/ImageInspectionPage').then((m) => ({ default: m.ImageInspectionPage }))
);
const AnalyticsPage = lazy(() => import('../pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const CitizenReportingPage = lazy(() =>
  import('../pages/CitizenReportingPage').then((m) => ({ default: m.CitizenReportingPage }))
);
const OfficerWorkspacePage = lazy(() =>
  import('../pages/OfficerWorkspacePage').then((m) => ({ default: m.OfficerWorkspacePage }))
);
const AIAssistantPage = lazy(() =>
  import('../pages/AIAssistantPage').then((m) => ({ default: m.AIAssistantPage }))
);
const AlertsPage = lazy(() => import('../pages/AlertsPage').then((m) => ({ default: m.AlertsPage })));
const SecurityPage = lazy(() => import('../pages/SecurityPage').then((m) => ({ default: m.SecurityPage })));
const SettingsPage = lazy(() => import('../pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

function ProtectedRoute({
  children,
  roles,
}: {
  children: React.ReactNode;
  roles?: UserRole[];
}) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <LoadingState message="Verifying authentication session..." />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
}

function PageSuspense({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="py-12">
          <LoadingState message="Loading module..." />
        </div>
      }
    >
      {children}
    </Suspense>
  );
}

export function AppRoutes() {
  const { user } = useAuth();

  return (
    <BrowserRouter>
      <Suspense
        fallback={
          <div className="min-h-screen flex items-center justify-center p-6">
            <LoadingState message="Loading DRAINCAST AI..." />
          </div>
        }
      >
        <Routes>
          <Route path="/login" element={<LoginPage />} />

          {/* Publicly accessible Citizen Reporting if unauthenticated, or inside AppLayout if signed in */}
          {!user && (
            <Route
              path="/citizen-reporting"
              element={
                <div className="dc-command min-h-screen">
                  <header className="border-b border-slate-200 bg-white">
                    <div className="max-w-6xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between">
                      <Link to="/login" aria-label="DRAINCAST AI Sign In">
                        <BrandLogo dark={false} />
                      </Link>
                      <Link to="/login" className="dc-btn-secondary py-1.5 px-3 text-xs">
                        Sign In / Staff Portal
                      </Link>
                    </div>
                  </header>
                  <main className="p-4 sm:p-8 max-w-6xl mx-auto">
                    <CitizenReportingPage />
                  </main>
                </div>
              }
            />
          )}

          <Route
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/dashboard" element={<PageSuspense><DashboardPage /></PageSuspense>} />
            <Route path="/digital-twin" element={<PageSuspense><DigitalTwinPage /></PageSuspense>} />
            <Route path="/drain-intelligence" element={<PageSuspense><DrainIntelligencePage /></PageSuspense>} />
            <Route path="/image-inspection" element={<PageSuspense><ImageInspectionPage /></PageSuspense>} />
            <Route path="/analytics" element={<PageSuspense><AnalyticsPage /></PageSuspense>} />
            <Route path="/citizen-reporting" element={<PageSuspense><CitizenReportingPage /></PageSuspense>} />
            <Route
              path="/officer-workspace"
              element={
                <ProtectedRoute roles={['SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER', 'TECHNICAL_OPERATOR']}>
                  <PageSuspense><OfficerWorkspacePage /></PageSuspense>
                </ProtectedRoute>
              }
            />
            <Route path="/ai-assistant" element={<PageSuspense><AIAssistantPage /></PageSuspense>} />
            <Route path="/alerts" element={<PageSuspense><AlertsPage /></PageSuspense>} />
            <Route
              path="/security"
              element={
                <ProtectedRoute roles={['SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'TECHNICAL_OPERATOR']}>
                  <PageSuspense><SecurityPage /></PageSuspense>
                </ProtectedRoute>
              }
            />
            <Route path="/settings" element={<PageSuspense><SettingsPage /></PageSuspense>} />
          </Route>

          <Route path="/" element={<Navigate to={user ? '/dashboard' : '/login'} replace />} />
          <Route path="*" element={<Navigate to={user ? '/dashboard' : '/login'} replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
