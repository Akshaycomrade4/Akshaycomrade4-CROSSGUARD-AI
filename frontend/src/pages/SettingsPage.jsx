import React, { useState } from 'react';
import {
  Bell,
  Cpu,
  Info,
  Monitor,
  Moon,
  RefreshCw,
  Server,
  ShieldCheck,
  Sliders,
  Sun,
  User,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/common/ui/Card';
import { Button } from '@/components/common/ui/Button';
import { Badge } from '@/components/common/ui/Badge';
import { Input, Label } from '@/components/common/ui/Input';
import { Switch } from '@/components/common/ui/Switch';
import { BackendPendingBadge, DemoBadge } from '@/components/common/StatusBadges';
import { appConfig } from '@/config/appConfig';
import { checkBackendHealth } from '@/services/api/apiClient';
import { useAuth } from '@/hooks/useAuth';
import { useAppData } from '@/hooks/useAppData';

export default function SettingsPage() {
  const { user, isFirebaseConfigured } = useAuth();
  const {
    preferences,
    effectiveTheme,
    updatePreferences,
    backendConnected,
    backendHealth,
    refreshAllFromBackend,
  } = useAppData();

  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [backendCheck, setBackendCheck] = useState({
    checked: false,
    connected: backendConnected,
    message: backendConnected
      ? 'Monitoring service is operational.'
      : 'Click Test Connection to verify service availability.',
    checking: false,
  });

  const handleTestBackend = async () => {
    setBackendCheck((prev) => ({ ...prev, checking: true }));
    const res = await checkBackendHealth();
    await refreshAllFromBackend();
    setBackendCheck({
      checked: true,
      connected: res.connected,
      message: res.connected
        ? `FastAPI OK (DB: ${res.data?.database_connected ? 'OK' : 'ERR'}, Firebase Admin: ${
            res.data?.firebase_admin_configured ? 'Ready' : 'Not configured'
          })`
        : res.reason,
      checking: false,
    });
  };

  return (
    <div className="space-y-6">
      {/* A. Profile */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <User className="h-4 w-4 text-cyan-400" />
            <CardTitle>Operator Profile</CardTitle>
          </div>
          <CardDescription>
            Signed-in operator account and session details
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3.5">
            <p className="text-[11px] text-slate-400">Display Name</p>
            <p className="mt-1 text-sm font-semibold text-white">
              {user?.displayName || 'Not set'}
            </p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3.5">
            <p className="text-[11px] text-slate-400">Email Address</p>
            <p className="mt-1 text-sm font-medium text-cyan-300">{user?.email || '—'}</p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3.5">
            <p className="text-[11px] text-slate-400">Operator ID</p>
            <p className="mt-1 truncate font-mono text-xs text-slate-300">
              {user?.uid || '—'}
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* B. Application Settings */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-blue-400" />
              <CardTitle>Application Preferences</CardTitle>
            </div>
            <CardDescription>
              Display theme and workspace preferences
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2.5 rounded-lg border border-slate-800 bg-[#0B1220] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <Label className="text-sm text-slate-100">Application Theme</Label>
                  <p className="text-[11px] text-slate-400">
                    Applies immediately across sidebar, cards, charts, tables, modals, and maps (Active:{' '}
                    <span className="font-mono font-semibold text-cyan-400 uppercase">{effectiveTheme}</span>)
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1">
                {[
                  { id: 'dark', label: 'Dark Mode', icon: Moon },
                  { id: 'light', label: 'Light Mode', icon: Sun },
                  { id: 'system', label: 'System Default', icon: Monitor },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const active = (preferences.themeMode || 'dark') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updatePreferences({ themeMode: opt.id })}
                      className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'border-blue-500 bg-blue-600 text-white'
                          : 'border-slate-700/80 bg-[#162338] text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#0B1220] p-3.5">
              <div>
                <Label className="text-sm text-slate-100">Show Demo Data Banners</Label>
                <p className="text-[11px] text-slate-400">
                  Keep explicit demonstration notices visible across dashboards
                </p>
              </div>
              <Switch
                checked={preferences.showDemoBanners}
                onCheckedChange={(val) => updatePreferences({ showDemoBanners: val })}
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#0B1220] p-3.5">
              <div>
                <Label className="text-sm text-slate-100">Compact Table Density</Label>
                <p className="text-[11px] text-slate-400">
                  Preference flag for future dense multi-camera monitoring views
                </p>
              </div>
              <Switch
                checked={preferences.compactTables}
                onCheckedChange={(val) => updatePreferences({ compactTables: val })}
              />
            </div>
          </CardContent>
        </Card>

        {/* C. Alert Preferences */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-amber-400" />
              <CardTitle>Alert Preferences</CardTitle>
            </div>
            <CardDescription>
              Configure notification filtering and audio cue settings
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#0B1220] p-3.5">
              <div>
                <Label className="text-sm text-slate-100">High-Risk Event Alerts</Label>
                <p className="text-[11px] text-slate-400">
                  Prioritize red HIGH risk alerts in notification center
                </p>
              </div>
              <Switch
                checked={preferences.highRiskAlerts}
                onCheckedChange={(val) => updatePreferences({ highRiskAlerts: val })}
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#0B1220] p-3.5">
              <div>
                <Label className="text-sm text-slate-100">Medium-Risk Warnings</Label>
                <p className="text-[11px] text-slate-400">
                  Show amber early warnings for buffer zone entries
                </p>
              </div>
              <Switch
                checked={preferences.mediumRiskAlerts}
                onCheckedChange={(val) => updatePreferences({ mediumRiskAlerts: val })}
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#0B1220] p-3.5">
              <div>
                <Label className="text-sm text-slate-100">Sound Notification Toggle</Label>
                <p className="text-[11px] text-slate-400">
                  Play alert chime when real-time WebSocket alerts arrive in Phase 2
                </p>
              </div>
              <Switch
                checked={preferences.soundNotifications}
                onCheckedChange={(val) => updatePreferences({ soundNotifications: val })}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* D. AI Configuration Placeholders & E. System Information */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-cyan-400" />
                <CardTitle>AI Detection Sensitivity</CardTitle>
              </div>
              <Badge variant={backendConnected ? 'low' : 'neutral'} className="text-[10px] uppercase">
                {backendConnected ? 'Active' : 'Standby'}
              </Badge>
            </div>
            <CardDescription>
              Default detection confidence and collision time-to-conflict thresholds
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="conf-thresh">Confidence Threshold</Label>
                <Input
                  id="conf-thresh"
                  type="number"
                  step="0.05"
                  min="0.1"
                  max="0.95"
                  value={preferences.confidenceThresholdPlaceholder}
                  onChange={(e) =>
                    updatePreferences({
                      confidenceThresholdPlaceholder: Number(e.target.value),
                    })
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ttc-high">High Risk TTC (s)</Label>
                <Input
                  id="ttc-high"
                  type="number"
                  step="0.1"
                  min="0.5"
                  max="5"
                  value={preferences.ttcHighThresholdPlaceholder}
                  onChange={(e) =>
                    updatePreferences({
                      ttcHighThresholdPlaceholder: Number(e.target.value),
                    })
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ttc-med">Medium Risk TTC (s)</Label>
                <Input
                  id="ttc-med"
                  type="number"
                  step="0.1"
                  min="1"
                  max="10"
                  value={preferences.ttcMediumThresholdPlaceholder}
                  onChange={(e) =>
                    updatePreferences({
                      ttcMediumThresholdPlaceholder: Number(e.target.value),
                    })
                  }
                />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-blue-400" />
                <CardTitle>Monitoring System Status</CardTitle>
              </div>
              {backendConnected ? (
                <Badge variant="low" className="text-[10px] uppercase">
                  System Operational
                </Badge>
              ) : (
                <DemoBadge label="OFFLINE PREVIEW" />
              )}
            </div>
            <CardDescription>
              Operational readiness of monitoring, authentication, and AI analysis
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0B1220] px-3.5 py-2.5">
              <span className="text-slate-400">Account Security</span>
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5" />
                {isFirebaseConfigured ? 'Active' : 'Unavailable'}
              </span>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0B1220] px-3.5 py-2.5">
              <span className="text-slate-400">Monitoring Service</span>
              <span
                className={`font-medium ${
                  backendConnected || backendCheck.connected ? 'text-emerald-400' : 'text-amber-300'
                }`}
              >
                {backendConnected || backendCheck.connected
                  ? 'System Operational'
                  : 'Service Offline'}
              </span>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0B1220] px-3.5 py-2.5">
              <span className="text-slate-400">AI Analysis</span>
              <span
                className={`font-medium ${
                  backendConnected ? 'text-cyan-300' : 'text-amber-300'
                }`}
              >
                {backendConnected
                  ? 'AI Monitoring Active'
                  : 'AI Monitoring Standby'}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleTestBackend}
                disabled={backendCheck.checking}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${backendCheck.checking ? 'animate-spin' : ''}`}
                />
                Verify System Status
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowDiagnostics((prev) => !prev)}
              >
                {showDiagnostics ? 'Hide Administrator Diagnostics' : 'Administrator Diagnostics'}
              </Button>
            </div>

            {showDiagnostics && (
              <div className="mt-2 space-y-2 rounded-lg border border-slate-800 bg-[#0B1220] p-3 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Release Version</span>
                  <span className="font-mono text-slate-200">v{appConfig.version}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">API Endpoint</span>
                  <span className="font-mono text-slate-200">{appConfig.apiBaseUrl}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Detection Runtime</span>
                  <span className="font-mono text-slate-200">
                    {backendHealth?.yolo_model_loaded
                      ? `Loaded (${backendHealth.yolo_model_path})`
                      : backendHealth?.yolo_model_path || 'yolo11n.pt'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 pt-1 text-slate-400">
                  <Info className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                  <span>{backendCheck.message}</span>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
