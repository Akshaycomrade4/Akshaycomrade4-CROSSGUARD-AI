import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, Bike, Calendar, CheckCircle2, Cpu, Footprints, Gauge, Play, ShieldAlert, Target } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/common/ui/Card';
import { Button } from '@/components/common/ui/Button';
import { Badge } from '@/components/common/ui/Badge';
import { StatCard } from '@/components/common/StatCard';
import { BackendPendingBadge, DemoBadge, RiskBadge } from '@/components/common/StatusBadges';
import { DemoNoticeBanner, ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import { analyticsService } from '@/services/api/analyticsService';
import { useAppData } from '@/hooks/useAppData';
import { formatNumber } from '@/utils/formatters';

function ChartEmptyState({ title = 'No data available', detail }) {
  return (
    <div className="flex h-[260px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 px-4 text-center">
      <p className="text-xs font-semibold text-slate-300">{title}</p>
      <p className="mt-1 max-w-sm text-[11px] text-slate-400">
        {detail || 'Process a road video or widen the active date filter to populate this chart.'}
      </p>
    </div>
  );
}

export default function AnalyticsPage() {
  const { preferences, backendConnected, dataSyncVersion, videoJobs } = useAppData();
  const [dateRange, setDateRange] = useState('all'); // all | today | 7d | 30d | custom
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [evalRunning, setEvalRunning] = useState(false);
  const [evalNotice, setEvalNotice] = useState('');

  const loadAnalytics = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await analyticsService.getDetailedAnalytics({
        liveBackend: backendConnected,
        range: dateRange,
        startDate: customStart,
        endDate: customEnd,
      });
      setData(res.data);
    } catch (err) {
      setError(err?.response?.data?.detail || err.message || 'Unable to load analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (dateRange === 'custom' && !customStart && !customEnd) return;
    loadAnalytics();
  }, [backendConnected, dataSyncVersion, dateRange, customStart, customEnd]);

  const telemetrySummary = useMemo(() => {
    const done = (videoJobs || []).filter((j) => j.status === 'COMPLETED' && j.summary);
    if (done.length === 0) return null;
    const avgMsList = done
      .map((j) => Number(j.summary?.avg_inference_ms))
      .filter((v) => Number.isFinite(v) && v > 0);
    const totalFrames = done.reduce((acc, j) => acc + Number(j.summary?.frames_analyzed || 0), 0);
    const avgMs =
      avgMsList.length > 0
        ? (avgMsList.reduce((a, b) => a + b, 0) / avgMsList.length).toFixed(1)
        : null;
    return {
      jobsCount: done.length,
      totalFrames,
      avgInfMs: avgMs,
      modelUsed: done[0]?.summary?.model_used || 'yolo11n.pt',
    };
  }, [videoJobs]);

  if (loading) {
    return <LoadingState message="Loading road safety analytics..." />;
  }

  if (error || !data) {
    return <ErrorState description={error} onRetry={loadAnalytics} />;
  }

  const {
    stats,
    hourlyTraffic,
    dailyTraffic,
    nearMissSummary,
    detectionStats,
    alertLatency,
    falseAlarmRate,
    detectionAccuracy,
    trackingPerformance,
    modelComparison,
    performancePlaceholders,
  } = data;

  const handleRunEvaluation = async () => {
    setEvalRunning(true);
    setEvalNotice('');
    try {
      const res = await analyticsService.runModelEvaluation({
        config_label: 'phase5_tuned',
        imgsz: 960,
        conf_threshold: 0.25,
        iou_threshold: 0.45,
      });
      setEvalNotice(
        `Evaluation completed on ${res.frames_evaluated} frame(s): Precision ${(res.precision * 100).toFixed(1)}%, Recall ${(res.recall * 100).toFixed(1)}%, mAP50 ${(res.map50 * 100).toFixed(1)}%.`
      );
      await loadAnalytics();
    } catch (err) {
      setEvalNotice(
        err?.response?.data?.detail ||
          err?.message ||
          'Ground-truth annotations required before running evaluation.'
      );
    } finally {
      setEvalRunning(false);
    }
  };

  const statusBadgeFor = (status) => {
    const s = String(status || 'INSUFFICIENT DATA').toUpperCase();
    if (s === 'VALIDATED' || s === 'LIVE SQLITE' || s === 'MEASURED') {
      return (
        <Badge variant="low" className="font-mono text-[10px]">
          {s}
        </Badge>
      );
    }
    if (s === 'PENDING REVIEW') {
      return (
        <Badge variant="medium" className="font-mono text-[10px]">
          {s}
        </Badge>
      );
    }
    return (
      <Badge variant="outline" className="font-mono text-[10px] text-amber-300 border-amber-500/40">
        {s}
      </Badge>
    );
  };

  const isLive = !stats.isDemo;
  const liveBadge = isLive ? (
    <Badge variant="low" className="text-[10px] uppercase">
      Live
    </Badge>
  ) : (
    <DemoBadge label="Offline" />
  );

  const uniqueClassBreakdown = isLive
    ? [
        { name: 'Pedestrians', value: stats.uniqueByClass?.person ?? 0, color: '#22D3EE' },
        { name: 'Cars', value: stats.uniqueByClass?.car ?? 0, color: '#22C55E' },
        { name: 'Motorcycles', value: stats.uniqueByClass?.motorcycle ?? 0, color: '#F97316' },
        { name: 'Bicycles', value: stats.uniqueByClass?.bicycle ?? 0, color: '#EC4899' },
        { name: 'Buses', value: stats.uniqueByClass?.bus ?? 0, color: '#3B82F6' },
        { name: 'Trucks', value: stats.uniqueByClass?.truck ?? 0, color: '#A855F7' },
        { name: 'Auto-Rickshaws', value: stats.uniqueByClass?.auto_rickshaw ?? 0, color: '#EAB308' },
        { name: 'E-Rickshaws', value: stats.uniqueByClass?.e_rickshaw ?? 0, color: '#FACC15' },
        { name: 'Unknown Vehicles', value: stats.uniqueByClass?.unknown_vehicle ?? 0, color: '#94A3B8' },
      ].filter((item) => item.value > 0)
    : [
        { name: 'Pedestrians (Demo)', value: stats.pedestriansDetected, color: '#22D3EE' },
        { name: 'Two-Wheelers (Demo)', value: stats.twoWheelersDetected, color: '#3B82F6' },
      ];

  const riskDistribution = [
    { name: 'HIGH', value: stats.highRiskEvents, color: '#EF4444' },
    { name: 'MEDIUM', value: stats.mediumRiskEvents, color: '#F59E0B' },
    { name: 'LOW', value: stats.lowRiskEvents, color: '#22C55E' },
  ];
  const totalRiskCount = stats.highRiskEvents + stats.mediumRiskEvents + stats.lowRiskEvents;

  const tooltipStyle = {
    backgroundColor: 'var(--cg-tooltip-bg)',
    borderColor: 'var(--cg-tooltip-border)',
    borderRadius: '0.5rem',
    fontSize: '12px',
    color: 'var(--cg-tooltip-text)',
  };

  return (
    <div className="space-y-6">
      {!isLive && preferences.showDemoBanners && (
        <DemoNoticeBanner
          title="ANALYTICS OFFLINE PREVIEW"
          message="Monitoring service is disconnected. Live analytics will appear once connected."
          rightSlot={<DemoBadge label="OFFLINE PREVIEW" />}
        />
      )}

      {/* Date Range Filters */}
      {isLive && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <Calendar className="mr-1 h-4 w-4 text-cyan-400" />
              <span className="mr-1 font-medium text-slate-400">Date Filter:</span>
              {[
                { id: 'all', label: 'All Time' },
                { id: 'today', label: 'Today' },
                { id: '7d', label: 'Last 7 Days' },
                { id: '30d', label: 'Last 30 Days' },
                { id: 'custom', label: 'Custom' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDateRange(opt.id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    dateRange === opt.id
                      ? 'border-blue-500 bg-blue-600 text-white'
                      : 'border-slate-700/80 bg-[#0B1220] text-slate-300 hover:border-slate-600'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {dateRange === 'custom' && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  aria-label="Analytics start date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="rounded-lg border border-slate-700/80 bg-[#0B1220] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                />
                <span className="text-slate-400">to</span>
                <input
                  type="date"
                  aria-label="Analytics end date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="rounded-lg border border-slate-700/80 bg-[#0B1220] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* A. Road User Analytics Summary */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          title={isLive ? 'Unique Pedestrians Tracked' : 'Pedestrian Detection Count'}
          value={formatNumber(
            isLive ? stats.uniquePedestriansTracked : stats.pedestriansDetected
          )}
          subtitle={
            isLive
              ? `${formatNumber(stats.pedestriansDetected)} frame detections`
              : 'Cumulative sample detections'
          }
          icon={Footprints}
          accent="cyan"
          badge={liveBadge}
        />
        <StatCard
          title={isLive ? 'Unique Vehicles Tracked' : 'Two-Wheeler Detection Count'}
          value={formatNumber(
            isLive ? stats.uniqueVehiclesTracked : stats.twoWheelersDetected
          )}
          subtitle={
            isLive
              ? `Moto: ${stats.uniqueByClass?.motorcycle ?? 0} • Car: ${
                  stats.uniqueByClass?.car ?? 0
                } • Line cross: ${stats.countingLineCrossingsTotal ?? 0}`
              : 'Motorcycles & bicycles'
          }
          icon={Bike}
          accent="blue"
          badge={liveBadge}
        />
        <StatCard
          title="Near-Miss Risk Incidents"
          value={formatNumber(nearMissSummary.totalRecordedNearMisses)}
          subtitle="HIGH + MEDIUM risk conflicts"
          icon={ShieldAlert}
          accent="high"
          badge={liveBadge}
        />
      </section>

      {/* Road User Distribution + Risk Distribution */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>
                {isLive ? 'Unique Tracked Road Users by Class' : 'Road User Distribution'}
              </CardTitle>
              {liveBadge}
            </div>
            <CardDescription>
              {isLive
                ? 'Deduplicated ByteTrack object IDs per class across processed videos'
                : 'Proportion of pedestrians vs two-wheelers (Demo)'}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            {uniqueClassBreakdown.length === 0 ? (
              <ChartEmptyState
                title="0 tracked objects in this range"
                detail="Process a video in Live Monitoring to view per-class tracked counts."
              />
            ) : (
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={uniqueClassBreakdown}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={88}
                      paddingAngle={4}
                      stroke="none"
                    >
                      {uniqueClassBreakdown.map((item) => (
                        <Cell key={item.name} fill={item.color} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Risk Severity Breakdown</CardTitle>
              {liveBadge}
            </div>
            <CardDescription>
              {isLive
                ? 'Recorded HIGH, MEDIUM, and LOW incident counts'
                : 'Sample distribution across HIGH, MEDIUM, and LOW tiers'}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            {isLive && totalRiskCount === 0 ? (
              <ChartEmptyState title="0 risk incidents in this date range" />
            ) : (
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={riskDistribution}
                    margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E2F4A" vertical={false} />
                    <XAxis dataKey="name" stroke="#64748B" tick={{ fill: '#94A3B8', fontSize: 12 }} />
                    <YAxis stroke="#64748B" tick={{ fill: '#94A3B8', fontSize: 12 }} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Bar
                      dataKey="value"
                      name={isLive ? 'Incidents' : 'Events (Offline)'}
                      radius={[6, 6, 0, 0]}
                    >
                      {riskDistribution.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Daily Traffic Trends (All 6 road classes) */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>Daily Traffic Trends by Vehicle Class</CardTitle>
            {liveBadge}
          </div>
          <CardDescription>
            {isLive
              ? 'Frame-level detections by class per day from deduplicated VideoJob summaries'
              : 'Sample 7-day class detections (Demo)'}
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          {dailyTraffic.length === 0 ? (
            <ChartEmptyState title="No daily traffic trends for this window" />
          ) : (
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyTraffic} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E2F4A" vertical={false} />
                  <XAxis dataKey="day" stroke="#64748B" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                  <YAxis stroke="#64748B" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="pedestrians" name="Pedestrians" fill="#22D3EE" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="motorcycles" name="Motorcycles" fill="#F97316" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="cars" name="Cars" fill="#3B82F6" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="bicycles" name="Bicycles" fill="#A855F7" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="buses" name="Buses" fill="#EAB308" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="trucks" name="Trucks" fill="#D946EF" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* B. Risk Analytics: Daily & Hourly Risk Activity */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Daily Risk Events</CardTitle>
              {liveBadge}
            </div>
            <CardDescription>
              {isLive
                ? 'Incidents grouped by day and severity'
                : '7-day stacked severity profile (Demo)'}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            {dailyTraffic.length === 0 ? (
              <ChartEmptyState title="No daily risk events recorded in this range" />
            ) : (
              <div className="h-[270px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailyTraffic} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E2F4A" vertical={false} />
                    <XAxis dataKey="day" stroke="#64748B" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                    <YAxis stroke="#64748B" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="highRisk" name="High" stackId="a" fill="#EF4444" />
                    <Bar dataKey="mediumRisk" name="Medium" stackId="a" fill="#F59E0B" />
                    <Bar dataKey="lowRisk" name="Low" stackId="a" fill="#22C55E" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Hourly Risk Activity Trend</CardTitle>
              {liveBadge}
            </div>
            <CardDescription>
              {isLive
                ? 'Incident timestamps grouped by hour'
                : 'Sample peak commute vs off-peak conflict intensity'}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            {hourlyTraffic.length === 0 ? (
              <ChartEmptyState title="No hourly risk timestamps recorded in this range" />
            ) : (
              <div className="h-[270px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={hourlyTraffic} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E2F4A" vertical={false} />
                    <XAxis dataKey="hour" stroke="#64748B" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                    <YAxis stroke="#64748B" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Line
                      type="monotone"
                      dataKey="highRisk"
                      name="High Risk"
                      stroke="#EF4444"
                      strokeWidth={2.5}
                      dot={{ r: 3 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="mediumRisk"
                      name="Medium Risk"
                      stroke="#F59E0B"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="lowRisk"
                      name="Low Risk"
                      stroke="#22C55E"
                      strokeWidth={2}
                      dot={{ r: 2 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Camera-wise Risk Comparison & C. Repeated Conflict Locations */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Card className="xl:col-span-7">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Camera-Wise Risk Comparison</CardTitle>
              {liveBadge}
            </div>
            <CardDescription>
              {isLive
                ? 'Registered cameras grouped by recorded incident severity'
                : 'Sample intersections grouped by severity count'}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            {nearMissSummary.cameraComparison.length === 0 ? (
              <ChartEmptyState
                title="No registered cameras yet"
                detail="Register a camera in Camera Configuration and process footage to compare intersections."
              />
            ) : (
              <div className="h-[280px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={nearMissSummary.cameraComparison}
                    margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E2F4A" vertical={false} />
                    <XAxis dataKey="name" stroke="#64748B" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                    <YAxis stroke="#64748B" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="high" name="High" fill="#EF4444" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="medium" name="Medium" fill="#F59E0B" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="low" name="Low" fill="#22C55E" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="xl:col-span-5">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Repeated Conflict Locations</CardTitle>
              {liveBadge}
            </div>
            <CardDescription>
              {isLive
                ? 'Ranked cameras with recorded incidents'
                : 'Ranked sample hotspots by near-miss frequency'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {nearMissSummary.repeatedConflictLocations.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-400">
                No repeated conflict locations recorded for this filter yet.
              </p>
            ) : (
              nearMissSummary.repeatedConflictLocations.map((loc) => (
                <div
                  key={loc.location}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#0B1220] px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-200">{loc.location}</p>
                    <p className="font-mono text-[11px] text-slate-400">
                      {loc.count} recorded event(s) {isLive ? '(Live)' : '(Offline)'}
                    </p>
                  </div>
                  <RiskBadge level={loc.primaryRisk} />
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </section>

      {/* D. Phase 5 AI Engine Performance Analytics (Live SQLite + Measured + Validated) */}
      <section className="space-y-6">
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>AI Engine Performance Analytics</CardTitle>
                {isLive ? (
                  statusBadgeFor(
                    detectionStats?.videos_measured > 0 ? 'LIVE' : 'INSUFFICIENT DATA'
                  )
                ) : (
                  <BackendPendingBadge />
                )}
              </div>
              <CardDescription>
                Real CPU inference latency, alert generation latency, operator-validated false alarm
                rate, ByteTrack stability, and ground-truth detection accuracy
              </CardDescription>
            </div>
            {isLive && (
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleRunEvaluation}
                  disabled={evalRunning}
                >
                  <Play className="mr-1.5 h-3.5 w-3.5" />
                  {evalRunning ? 'Evaluating...' : 'Run Ground-Truth Eval'}
                </Button>
                <Cpu className="hidden h-5 w-5 text-cyan-400 sm:block" />
              </div>
            )}
          </CardHeader>

          {evalNotice && (
            <div className="mx-6 mb-4 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3.5 py-2 text-xs text-cyan-200">
              {evalNotice}
            </div>
          )}

          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {!isLive ? (
              performancePlaceholders.map((metric) => (
                <div
                  key={metric.id}
                  className="rounded-xl border border-slate-800 bg-[#0B1220] p-4 space-y-1.5"
                >
                  <p className="text-xs font-medium text-slate-400">{metric.label}</p>
                  <p className="font-mono text-xs font-semibold text-amber-300">{metric.value}</p>
                  <p className="text-[11px] leading-relaxed text-slate-500">{metric.description}</p>
                </div>
              ))
            ) : (
              <>
                {/* 1. Average Inference Latency */}
                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-medium text-slate-400">Avg Inference Latency</p>
                    {statusBadgeFor(detectionStats?.avg_inference_ms != null ? 'MEASURED' : 'INSUFFICIENT DATA')}
                  </div>
                  <p className="font-mono text-base font-semibold text-emerald-400">
                    {detectionStats?.avg_inference_ms != null
                      ? `${detectionStats.avg_inference_ms.toFixed(1)} ms`
                      : telemetrySummary?.avgInfMs
                      ? `${telemetrySummary.avgInfMs} ms`
                      : 'No data yet'}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Across {detectionStats?.videos_measured ?? telemetrySummary?.jobsCount ?? 0} processed video(s)
                  </p>
                </div>

                {/* 2. Alert Generation Latency */}
                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-medium text-slate-400">Alert Gen Latency</p>
                    {statusBadgeFor(alertLatency?.status || 'INSUFFICIENT DATA')}
                  </div>
                  <p className="font-mono text-base font-semibold text-cyan-400">
                    {alertLatency?.alerts_measured > 0 && alertLatency?.avg_alert_latency_ms != null
                      ? `${alertLatency.avg_alert_latency_ms.toFixed(1)} ms`
                      : 'N/A'}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {alertLatency?.alerts_measured > 0
                      ? `Med: ${alertLatency.median_alert_latency_ms?.toFixed(1) ?? '-'} ms • P95: ${alertLatency.p95_alert_latency_ms?.toFixed(1) ?? '-'} ms (${alertLatency.alerts_measured} alerts)`
                      : 'No alert latency measurements available yet.'}
                  </p>
                </div>

                {/* 3. False Alarm Rate */}
                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-medium text-slate-400">False Alarm Rate</p>
                    {statusBadgeFor(falseAlarmRate?.status || 'INSUFFICIENT DATA')}
                  </div>
                  <p className="font-mono text-base font-semibold text-amber-300">
                    {falseAlarmRate?.false_discovery_rate_pct != null
                      ? `FDR ${falseAlarmRate.false_discovery_rate_pct.toFixed(1)}%`
                      : falseAlarmRate?.false_positive_rate_pct != null
                      ? `FPR ${falseAlarmRate.false_positive_rate_pct.toFixed(1)}%`
                      : 'N/A'}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {falseAlarmRate?.validated_samples > 0
                      ? `TP: ${falseAlarmRate.true_positives} • FP: ${falseAlarmRate.false_positives} • Pending: ${falseAlarmRate.pending_review}`
                      : 'Insufficient validated samples to calculate false alarm rate.'}
                  </p>
                </div>

                {/* 4. Detection Precision */}
                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-medium text-slate-400">Detection Precision</p>
                    {statusBadgeFor(detectionAccuracy?.status || 'INSUFFICIENT DATA')}
                  </div>
                  <p className="font-mono text-base font-semibold text-blue-400">
                    {detectionAccuracy?.precision != null
                      ? `${(detectionAccuracy.precision * 100).toFixed(1)}%`
                      : 'N/A'}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {detectionAccuracy?.frames_evaluated > 0
                      ? `${detectionAccuracy.frames_evaluated} annotated frames evaluated`
                      : 'Ground-truth annotations required for accuracy evaluation.'}
                  </p>
                </div>

                {/* 5. Detection Recall */}
                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-medium text-slate-400">Detection Recall</p>
                    {statusBadgeFor(detectionAccuracy?.status || 'INSUFFICIENT DATA')}
                  </div>
                  <p className="font-mono text-base font-semibold text-blue-400">
                    {detectionAccuracy?.recall != null
                      ? `${(detectionAccuracy.recall * 100).toFixed(1)}%`
                      : 'N/A'}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {detectionAccuracy?.latest_config || 'Awaiting ground-truth labels'}
                  </p>
                </div>

                {/* 6. F1 Score */}
                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-medium text-slate-400">F1 Score</p>
                    {statusBadgeFor(detectionAccuracy?.status || 'INSUFFICIENT DATA')}
                  </div>
                  <p className="font-mono text-base font-semibold text-purple-400">
                    {detectionAccuracy?.f1_score != null
                      ? `${(detectionAccuracy.f1_score * 100).toFixed(1)}%`
                      : 'N/A'}
                  </p>
                  <p className="text-[11px] text-slate-400">Harmonic mean of Precision & Recall</p>
                </div>

                {/* 7. Processing FPS */}
                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-medium text-slate-400">Processing FPS</p>
                    {statusBadgeFor(detectionStats?.avg_processing_fps != null ? 'MEASURED' : 'INSUFFICIENT DATA')}
                  </div>
                  <p className="font-mono text-base font-semibold text-emerald-400">
                    {detectionStats?.avg_processing_fps != null
                      ? `${detectionStats.avg_processing_fps.toFixed(2)} fps`
                      : 'No data yet'}
                  </p>
                  <p className="text-[11px] text-slate-400">CPU end-to-end throughput</p>
                </div>

                {/* 8. Tracking ID Switches */}
                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-medium text-slate-400">Tracking ID Switches</p>
                    {statusBadgeFor(trackingPerformance?.status || 'INSUFFICIENT DATA')}
                  </div>
                  <p className="font-mono text-base font-semibold text-cyan-400">
                    {trackingPerformance?.id_switches != null
                      ? formatNumber(trackingPerformance.id_switches)
                      : `${formatNumber(trackingPerformance?.total_unique_tracks ?? 0)} tracks`}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Re-assoc: {trackingPerformance?.total_id_reassociations ?? 0}
                    {trackingPerformance?.idf1 != null ? ` • IDF1 ${(trackingPerformance.idf1 * 100).toFixed(1)}%` : ''}
                  </p>
                </div>

                {/* 9. mAP50 */}
                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-medium text-slate-400">mAP50</p>
                    {statusBadgeFor(detectionAccuracy?.status || 'INSUFFICIENT DATA')}
                  </div>
                  <p className="font-mono text-base font-semibold text-indigo-400">
                    {detectionAccuracy?.map50 != null
                      ? `${(detectionAccuracy.map50 * 100).toFixed(1)}%`
                      : 'N/A'}
                  </p>
                  <p className="text-[11px] text-slate-400">IoU = 0.50 ground-truth benchmark</p>
                </div>

                {/* 10. mAP50-95 */}
                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-medium text-slate-400">mAP50-95</p>
                    {statusBadgeFor(detectionAccuracy?.status || 'INSUFFICIENT DATA')}
                  </div>
                  <p className="font-mono text-base font-semibold text-indigo-400">
                    {detectionAccuracy?.map50_95 != null
                      ? `${(detectionAccuracy.map50_95 * 100).toFixed(1)}%`
                      : 'N/A'}
                  </p>
                  <p className="text-[11px] text-slate-400">IoU 0.50:0.95 mean average precision</p>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* E. Phase 5 Detailed Charts (Latency Trend, Class Counts, Precision/Recall, FP/TP, Model Comparison) */}
        {isLive && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* 1. Inference & Alert Latency Trend */}
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>Inference &amp; Alert Latency Trend</CardTitle>
                  {statusBadgeFor(alertLatency?.status || 'INSUFFICIENT DATA')}
                </div>
                <CardDescription>
                  Per-alert inference latency vs end-to-end alert generation latency (ms)
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4">
                {!alertLatency?.trend || alertLatency.trend.length === 0 ? (
                  <ChartEmptyState
                    title="No alert latency measurements available yet."
                    detail="Latency samples are recorded whenever collision risk alerts are generated."
                  />
                ) : (
                  <div className="h-[260px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={alertLatency.trend.map((pt, idx) => ({
                          idx: `#${idx + 1}`,
                          inferenceMs: Number(pt.inference_ms?.toFixed(1) ?? 0),
                          alertLatencyMs: Number(pt.alert_generation_latency_ms?.toFixed(1) ?? 0),
                        }))}
                      >
                        <CartesianGrid stroke="var(--cg-chart-grid)" strokeDasharray="3 3" />
                        <XAxis dataKey="idx" stroke="#64748B" fontSize={11} />
                        <YAxis stroke="#64748B" fontSize={11} unit="ms" />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Line
                          type="monotone"
                          dataKey="inferenceMs"
                          name="Inference (ms)"
                          stroke="#22C55E"
                          strokeWidth={2}
                          dot={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="alertLatencyMs"
                          name="Alert Gen Latency (ms)"
                          stroke="#22D3EE"
                          strokeWidth={2}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* 2. Frame-Level vs Unique Tracked Detection Counts by Class */}
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>Detection Counts by Vehicle Class</CardTitle>
                  {statusBadgeFor(detectionStats?.status || 'INSUFFICIENT DATA')}
                </div>
                <CardDescription>
                  Total frame-level detections vs deduplicated unique tracked objects
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4">
                {!detectionStats || Object.keys(detectionStats.by_class_frame || {}).length === 0 ? (
                  <ChartEmptyState
                    title="No class detection statistics yet"
                    detail="Process a video to populate per-class frame and unique tracked counts."
                  />
                ) : (
                  <div className="h-[260px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={Object.keys(detectionStats.by_class_frame || {}).map((cls) => ({
                          cls,
                          frameDetections: detectionStats.by_class_frame?.[cls] ?? 0,
                          uniqueTracked: detectionStats.by_class_unique?.[cls] ?? 0,
                        }))}
                      >
                        <CartesianGrid stroke="var(--cg-chart-grid)" strokeDasharray="3 3" />
                        <XAxis dataKey="cls" stroke="#64748B" fontSize={11} />
                        <YAxis stroke="#64748B" fontSize={11} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Bar dataKey="frameDetections" name="Frame Detections" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="uniqueTracked" name="Unique Tracked" fill="#22D3EE" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* 3. False-Positive vs True-Positive Validation Distribution */}
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>Alert Validation Distribution (TP vs FP)</CardTitle>
                  {statusBadgeFor(falseAlarmRate?.status || 'INSUFFICIENT DATA')}
                </div>
                <CardDescription>
                  Operator-reviewed alert classifications (unreviewed alerts are not assumed TP)
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4">
                {!falseAlarmRate || falseAlarmRate.total_alerts === 0 ? (
                  <ChartEmptyState
                    title="Insufficient validated samples to calculate false alarm rate."
                    detail="Review incidents in Risk Analysis or Incident History to classify True Positives and False Positives."
                  />
                ) : (
                  <div className="h-[260px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={[
                            { name: 'True Positive', value: falseAlarmRate.true_positives, color: '#22C55E' },
                            { name: 'False Positive', value: falseAlarmRate.false_positives, color: '#EF4444' },
                            { name: 'Uncertain', value: falseAlarmRate.uncertain, color: '#F59E0B' },
                            { name: 'Pending Review', value: falseAlarmRate.pending_review, color: '#64748B' },
                          ].filter((d) => d.value > 0)}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={56}
                          outerRadius={88}
                          paddingAngle={4}
                          stroke="none"
                        >
                          {[
                            { name: 'True Positive', value: falseAlarmRate.true_positives, color: '#22C55E' },
                            { name: 'False Positive', value: falseAlarmRate.false_positives, color: '#EF4444' },
                            { name: 'Uncertain', value: falseAlarmRate.uncertain, color: '#F59E0B' },
                            { name: 'Pending Review', value: falseAlarmRate.pending_review, color: '#64748B' },
                          ]
                            .filter((d) => d.value > 0)
                            .map((entry) => (
                              <Cell key={entry.name} fill={entry.color} />
                            ))}
                        </Pie>
                        <Tooltip contentStyle={tooltipStyle} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* 4. Detection Precision vs Recall by Class */}
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>Detection Precision vs Recall</CardTitle>
                  {statusBadgeFor(detectionAccuracy?.status || 'INSUFFICIENT DATA')}
                </div>
                <CardDescription>
                  Per-class evaluation against manually annotated ground-truth frames
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4">
                {!detectionAccuracy?.per_class || Object.keys(detectionAccuracy.per_class).length === 0 ? (
                  <ChartEmptyState
                    title="Ground-truth annotations required for accuracy evaluation."
                    detail="Submit ground-truth frame annotations via /api/evaluation/annotations and run evaluation."
                  />
                ) : (
                  <div className="h-[260px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={Object.entries(detectionAccuracy.per_class).map(([cls, m]) => ({
                          cls,
                          precision: Number(((m.precision ?? 0) * 100).toFixed(1)),
                          recall: Number(((m.recall ?? 0) * 100).toFixed(1)),
                        }))}
                      >
                        <CartesianGrid stroke="var(--cg-chart-grid)" strokeDasharray="3 3" />
                        <XAxis dataKey="cls" stroke="#64748B" fontSize={11} />
                        <YAxis stroke="#64748B" fontSize={11} domain={[0, 100]} unit="%" />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Bar dataKey="precision" name="Precision %" fill="#22C55E" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="recall" name="Recall %" fill="#A855F7" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* 5. Model Performance Comparison */}
            <Card className="lg:col-span-2">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>Model Performance Comparison (Phase 4 vs Phase 5)</CardTitle>
                  {statusBadgeFor(modelComparison?.status || 'INSUFFICIENT DATA')}
                </div>
                <CardDescription>
                  Benchmark comparison across evaluated configurations on the same ground-truth dataset
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4">
                {!modelComparison?.models || modelComparison.models.length === 0 ? (
                  <ChartEmptyState
                    title="No model evaluation runs recorded yet."
                    detail="Run ground-truth evaluations with different configs (e.g. phase4_baseline vs phase5_tuned) to compare Precision, Recall, mAP50, and FPS."
                  />
                ) : (
                  <div className="h-[260px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={modelComparison.models.map((m) => ({
                          label: `${m.config_label} (${m.imgsz})`,
                          precision: Number((m.precision * 100).toFixed(1)),
                          recall: Number((m.recall * 100).toFixed(1)),
                          map50: Number((m.map50 * 100).toFixed(1)),
                        }))}
                      >
                        <CartesianGrid stroke="var(--cg-chart-grid)" strokeDasharray="3 3" />
                        <XAxis dataKey="label" stroke="#64748B" fontSize={11} />
                        <YAxis stroke="#64748B" fontSize={11} domain={[0, 100]} unit="%" />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Bar dataKey="precision" name="Precision %" fill="#22C55E" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="recall" name="Recall %" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="map50" name="mAP50 %" fill="#F59E0B" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </section>
    </div>
  );
}
