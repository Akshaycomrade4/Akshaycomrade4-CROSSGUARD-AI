import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '@/context/AuthContext';
import { AppDataProvider } from '@/context/AppDataContext';
import { ProtectedRoute, PublicOnlyRoute } from '@/components/auth/ProtectedRoute';
import { AppLayout } from '@/components/layout/AppLayout';

import LoginPage from '@/pages/LoginPage';
import RegisterPage from '@/pages/RegisterPage';
import ForgotPasswordPage from '@/pages/ForgotPasswordPage';

import OverviewPage from '@/pages/OverviewPage';
import LiveMonitoringPage from '@/pages/LiveMonitoringPage';
import RiskAnalysisPage from '@/pages/RiskAnalysisPage';
import HotspotMapPage from '@/pages/HotspotMapPage';
import AnalyticsPage from '@/pages/AnalyticsPage';
import IncidentHistoryPage from '@/pages/IncidentHistoryPage';
import CameraConfigPage from '@/pages/CameraConfigPage';
import SettingsPage from '@/pages/SettingsPage';

export default function App() {
  return (
    <AuthProvider>
      <AppDataProvider>
        <BrowserRouter>
          <Routes>
            {/* Public Authentication Routes */}
            <Route
              path="/login"
              element={
                <PublicOnlyRoute>
                  <LoginPage />
                </PublicOnlyRoute>
              }
            />
            <Route
              path="/register"
              element={
                <PublicOnlyRoute>
                  <RegisterPage />
                </PublicOnlyRoute>
              }
            />
            <Route
              path="/forgot-password"
              element={
                <PublicOnlyRoute>
                  <ForgotPasswordPage />
                </PublicOnlyRoute>
              }
            />

            {/* Protected Command Centre Routes */}
            <Route
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
              <Route path="/dashboard" element={<OverviewPage />} />
              <Route path="/monitoring" element={<LiveMonitoringPage />} />
              <Route path="/live-monitoring" element={<Navigate to="/monitoring" replace />} />
              <Route path="/risk-analysis" element={<RiskAnalysisPage />} />
              <Route path="/hotspots" element={<HotspotMapPage />} />
              <Route path="/analytics" element={<AnalyticsPage />} />
              <Route path="/history" element={<IncidentHistoryPage />} />
              <Route path="/incident-history" element={<Navigate to="/history" replace />} />
              <Route path="/cameras" element={<CameraConfigPage />} />
              <Route path="/settings" element={<SettingsPage />} />
            </Route>

            {/* Default & Fallback Routes */}
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </BrowserRouter>
      </AppDataProvider>
    </AuthProvider>
  );
}
