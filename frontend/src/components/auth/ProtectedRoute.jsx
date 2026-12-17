import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Loader2, Shield } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';

function FullScreenAuthLoader() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#0B1220] px-4 text-slate-100">
      <div className="flex flex-col items-center gap-4 rounded-2xl border border-slate-800 bg-[#111C2E] px-8 py-7 shadow-2xl">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-blue-500/30 bg-blue-500/10 text-blue-400">
          <Shield className="h-6 w-6" />
        </div>
        <div className="flex items-center gap-2.5 text-sm font-medium text-slate-200">
          <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
          Restoring CROSSGUARD AI session...
        </div>
        <p className="text-xs text-slate-400">Verifying Firebase Authentication state</p>
      </div>
    </div>
  );
}

export function ProtectedRoute({ children }) {
  const { isAuthenticated, authLoading } = useAuth();
  const location = useLocation();

  if (authLoading) {
    return <FullScreenAuthLoader />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return children;
}

export function PublicOnlyRoute({ children }) {
  const { isAuthenticated, authLoading } = useAuth();

  if (authLoading) {
    return <FullScreenAuthLoader />;
  }

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
}
