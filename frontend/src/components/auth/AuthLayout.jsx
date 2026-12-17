import React from 'react';
import { AlertTriangle, ShieldCheck, TrafficCone } from 'lucide-react';
import { appConfig } from '@/config/appConfig';
import { useAuth } from '@/hooks/useAuth';

export function AuthLayout({ title, subtitle, children }) {
  const { isFirebaseConfigured, missingFirebaseKeys } = useAuth();

  return (
    <div className="min-h-screen bg-[#0B1220] text-slate-100 lg:grid lg:grid-cols-12">
      {/* Left Operations Identity Panel */}
      <div className="hidden flex-col justify-between border-r border-slate-800/90 bg-[#111C2E] p-10 lg:col-span-5 lg:flex xl:col-span-5">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-blue-500/40 bg-blue-500/15 text-blue-400">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <p className="text-base font-bold tracking-wider text-white">
                {appConfig.appName}
              </p>
              <p className="text-xs text-cyan-400">Road Intersection Safety Command</p>
            </div>
          </div>

          <div className="mt-12 space-y-5">
            <span className="inline-flex items-center gap-2 rounded-full border border-blue-500/30 bg-blue-500/10 px-3 py-1 text-xs font-medium text-blue-300">
              <TrafficCone className="h-3.5 w-3.5 text-cyan-400" />
              {appConfig.eventContext}
            </span>
            <h1 className="text-2xl font-bold leading-snug tracking-tight text-white">
              Intelligent Pedestrian &amp; Two-Wheeler Collision Prevention
            </h1>
            <p className="text-sm leading-relaxed text-slate-400">
              Centralized intersection monitoring, trajectory conflict forecasting, hotspot
              mapping, and camera zone configuration designed for high-density Indian road
              junctions.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-3">
            <div className="rounded-xl border border-slate-800 bg-[#162338] p-4">
              <p className="text-xs font-semibold text-cyan-300">Frontend Phase Architecture</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Real Firebase Authentication (Spark Plan) is active. Computer vision inference
                and telemetry modules use clearly labelled demonstration data until the Python
                FastAPI + YOLO/ByteTrack backend is connected.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3">
                <p className="text-[11px] text-slate-400">Risk Tiers</p>
                <p className="mt-1 font-mono text-xs font-semibold text-slate-200">
                  LOW / MED / HIGH
                </p>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3">
                <p className="text-[11px] text-slate-400">Map Engine</p>
                <p className="mt-1 font-mono text-xs font-semibold text-cyan-300">
                  Leaflet + OSM
                </p>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3">
                <p className="text-[11px] text-slate-400">Auth SDK</p>
                <p className="mt-1 font-mono text-xs font-semibold text-blue-300">
                  Firebase v11
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-slate-800/80 pt-5 text-xs text-slate-500">
          CROSSGUARD AI Frontend Command Centre &bull; v{appConfig.version}
        </div>
      </div>

      {/* Right Auth Form Panel */}
      <div className="flex min-h-screen flex-col items-center justify-center px-4 py-8 sm:px-8 lg:col-span-7">
        <div className="w-full max-w-md space-y-6">
          {/* Mobile branding */}
          <div className="flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-blue-500/40 bg-blue-500/15 text-blue-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold tracking-wider text-white">{appConfig.appName}</p>
              <p className="text-[11px] text-cyan-400">{appConfig.appSubtitle}</p>
            </div>
          </div>

          {!isFirebaseConfigured && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-200"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <div className="space-y-1.5">
                  <p className="font-semibold text-red-300">
                    Firebase Configuration Missing
                  </p>
                  <p className="leading-relaxed text-red-200/90">
                    Authentication cannot proceed because required environment variables are not
                    configured in <code className="rounded bg-black/30 px-1 py-0.5">.env</code>.
                    No fallback or fake authentication is enabled.
                  </p>
                  <p className="font-mono text-[11px] text-red-300/90">
                    Missing: {missingFirebaseKeys.join(', ')}
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-slate-800/90 bg-[#162338] p-6 shadow-panel sm:p-7">
            <div className="mb-6">
              <h2 className="text-xl font-semibold tracking-tight text-white">{title}</h2>
              {subtitle ? <p className="mt-1 text-xs text-slate-400">{subtitle}</p> : null}
            </div>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
