import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bike,
  Bus,
  Camera,
  Car,
  CheckCircle2,
  FileVideo,
  Footprints,
  ShieldAlert,
  Truck,
  Users,
} from 'lucide-react';
import { analyticsService } from '@/services/api/analyticsService';
import { DEMO_DATA_BANNER_TEXT } from '@/data/demoData';
import { useAppData } from '@/hooks/useAppData';
import { formatNumber } from '@/utils/formatters';
import { StatCard } from '@/components/common/StatCard';
import { Badge } from '@/components/common/ui/Badge';
import { DemoBadge } from '@/components/common/StatusBadges';
import { DemoNoticeBanner, ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import { TrafficActivityChart } from '@/components/dashboard/TrafficActivityChart';
import { RiskDistributionChart } from '@/components/dashboard/RiskDistributionChart';
import { RecentAlertsTable } from '@/components/dashboard/RecentAlertsTable';
import { CameraStatusPanel, RecentActivityPanel } from '@/components/dashboard/CameraStatusPanel';

export default function OverviewPage() {
  const { cameras, events, videoJobs, preferences, backendConnected, dataSyncVersion } = useAppData();
  const [dateRange, setDateRange] = useState('all'); // all | today | 7d | 30d | custom
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchOverview = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await analyticsService.getDashboardOverview({
        liveBackend: backendConnected,
        range: dateRange,
        startDate: customStart,
        endDate: customEnd,
      });
      setOverview(response.data);
    } catch (err) {
      setError(err?.response?.data?.detail || err.message || 'Failed to load dashboard overview.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (dateRange === 'custom' && !customStart && !customEnd) return;
    fetchOverview();
  }, [backendConnected, dataSyncVersion, dateRange, customStart, customEnd]);

  if (loading) {
    return <LoadingState message="Loading CROSSGUARD AI command overview..." />;
  }

  if (error || !overview) {
    return <ErrorState description={error} onRetry={fetchOverview} />;
  }

  const { stats, hourlyTraffic, dailyTraffic, recentActivity } = overview;
  const isLive = !stats.isDemo;
  const statBadge = isLive ? (
    <Badge variant="low" className="text-[10px] uppercase">
      Live
    </Badge>
  ) : (
    <DemoBadge label="Offline" />
  );
  const onlineCameraCount = cameras.filter((c) => String(c.status).toUpperCase() === 'ONLINE').length;
  const latestJob = videoJobs?.[0] || null;

  return (
    <div className="space-y-6">
      {!isLive && preferences.showDemoBanners && (
        <DemoNoticeBanner
          title="OFFLINE PREVIEW (SERVICE UNAVAILABLE)"
          message={DEMO_DATA_BANNER_TEXT}
          rightSlot={<DemoBadge label="OFFLINE PREVIEW" />}
        />
      )}

      {/* Date Range Filter Strip */}
      {isLive && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#162338] px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-medium text-slate-400">Window:</span>
            {[
              { id: 'all', label: 'All Time' },
              { id: 'today', label: 'Today' },
              { id: '7d', label: 'Last 7 Days' },
              { id: '30d', label: 'Last 30 Days' },
              { id: 'custom', label: 'Custom Range' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDateRange(opt.id)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                  dateRange === opt.id
                    ? 'border-blue-500 bg-blue-600 text-white'
                    : 'border-slate-700/80 bg-[#0B1220] text-slate-300 hover:border-slate-600'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {dateRange === 'custom' ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Start date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="rounded-lg border border-slate-700/80 bg-[#0B1220] px-2.5 py-1 font-mono text-xs text-slate-100"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                aria-label="End date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="rounded-lg border border-slate-700/80 bg-[#0B1220] px-2.5 py-1 font-mono text-xs text-slate-100"
              />
            </div>
          ) : (
            <span className="font-mono text-[11px] text-slate-400">
              {stats.uniqueVideosProcessed ?? 0} deduplicated job(s) &bull; {dailyTraffic.length} day(s)
            </span>
          )}
        </section>
      )}

      {/* 6 Primary KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          title={isLive ? 'Unique Tracked Objects' : 'Total Road Users Detected'}
          value={formatNumber(
            isLive ? stats.uniqueObjectsTracked : stats.totalRoadUsersDetected
          )}
          subtitle={
            isLive
              ? `${formatNumber(stats.totalRoadUsersDetected)} frame dets • ${formatNumber(
                  stats.countingLineCrossingsTotal
                )} line cross`
              : 'Pedestrians + two-wheelers'
          }
          icon={Users}
          accent="blue"
          badge={statBadge}
        />
        <StatCard
          title={isLive ? 'Unique Pedestrians' : 'Pedestrians Detected'}
          value={formatNumber(
            isLive ? stats.uniquePedestriansTracked : stats.pedestriansDetected
          )}
          subtitle={
            isLive
              ? `${formatNumber(stats.pedestriansDetected)} frame detections`
              : 'Crosswalk & curb footfall'
          }
          icon={Footprints}
          accent="cyan"
          badge={statBadge}
        />
        <StatCard
          title={isLive ? 'Unique Vehicles' : 'Two-Wheelers Detected'}
          value={formatNumber(
            isLive ? stats.uniqueVehiclesTracked : stats.twoWheelersDetected
          )}
          subtitle={
            isLive
              ? `2W: ${stats.uniqueByClass?.motorcycle ?? 0} moto • ${
                  stats.uniqueByClass?.bicycle ?? 0
                } bike`
              : 'Motorcycles & bicycles'
          }
          icon={Bike}
          accent="blue"
          badge={statBadge}
        />
        <StatCard
          title="High-Risk Events"
          value={formatNumber(stats.highRiskEvents)}
          subtitle="High proximity risk"
          icon={ShieldAlert}
          accent="high"
          badge={statBadge}
        />
        <StatCard
          title="Medium-Risk Events"
          value={formatNumber(stats.mediumRiskEvents)}
          subtitle="Early warning buffer"
          icon={AlertTriangle}
          accent="medium"
          badge={statBadge}
        />
        <StatCard
          title="Low-Risk Events"
          value={formatNumber(stats.lowRiskEvents)}
          subtitle="Low proximity logged"
          icon={CheckCircle2}
          accent="low"
          badge={statBadge}
        />
      </section>

      {/* Fleet Breakdown, Active Cameras & Pipeline Status */}
      {isLive && (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
          <div className="rounded-xl border border-slate-800 bg-[#162338] p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Unique Cars</span>
              <Car className="h-3.5 w-3.5 text-blue-400" />
            </div>
            <p className="mt-1 font-mono text-xl font-bold text-white">
              {formatNumber(stats.uniqueByClass?.car ?? 0)}
            </p>
            <p className="font-mono text-[10px] text-slate-400">
              {formatNumber(stats.frameByClass?.car ?? 0)} frame dets
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#162338] p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Unique Motorcycles</span>
              <Bike className="h-3.5 w-3.5 text-orange-400" />
            </div>
            <p className="mt-1 font-mono text-xl font-bold text-white">
              {formatNumber(stats.uniqueByClass?.motorcycle ?? 0)}
            </p>
            <p className="font-mono text-[10px] text-slate-400">
              {formatNumber(stats.frameByClass?.motorcycle ?? 0)} frame dets
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#162338] p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Unique Bicycles</span>
              <Bike className="h-3.5 w-3.5 text-purple-400" />
            </div>
            <p className="mt-1 font-mono text-xl font-bold text-white">
              {formatNumber(stats.uniqueByClass?.bicycle ?? 0)}
            </p>
            <p className="font-mono text-[10px] text-slate-400">
              {formatNumber(stats.frameByClass?.bicycle ?? 0)} frame dets
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#162338] p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Unique Buses</span>
              <Bus className="h-3.5 w-3.5 text-yellow-400" />
            </div>
            <p className="mt-1 font-mono text-xl font-bold text-white">
              {formatNumber(stats.uniqueByClass?.bus ?? 0)}
            </p>
            <p className="font-mono text-[10px] text-slate-400">
              {formatNumber(stats.frameByClass?.bus ?? 0)} frame dets
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#162338] p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Unique Trucks</span>
              <Truck className="h-3.5 w-3.5 text-fuchsia-400" />
            </div>
            <p className="mt-1 font-mono text-xl font-bold text-white">
              {formatNumber(stats.uniqueByClass?.truck ?? 0)}
            </p>
            <p className="font-mono text-[10px] text-slate-400">
              {formatNumber(stats.frameByClass?.truck ?? 0)} frame dets
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#162338] p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Active Cameras</span>
              <Camera className="h-3.5 w-3.5 text-emerald-400" />
            </div>
            <p className="mt-1 font-mono text-xl font-bold text-white">
              {onlineCameraCount}/{cameras.length}
            </p>
            <p className="font-mono text-[10px] text-slate-400">
              {stats.totalIncidents ?? events.length} total incidents
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#162338] p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Latest Video Job</span>
              <FileVideo className="h-3.5 w-3.5 text-cyan-400" />
            </div>
            <p className="mt-1 truncate font-mono text-sm font-bold text-cyan-300">
              {latestJob ? latestJob.status : `${stats.uniqueVideosProcessed ?? 0} DONE`}
            </p>
            <p className="truncate font-mono text-[10px] text-slate-400">
              {latestJob ? latestJob.original_filename : `${videoJobs.length} video(s)`}
            </p>
          </div>
        </section>
      )}

      {/* Charts Row */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <TrafficActivityChart
            hourlyData={hourlyTraffic}
            dailyData={dailyTraffic}
            isLive={isLive}
          />
        </div>
        <div className="xl:col-span-4">
          <RiskDistributionChart
            highCount={stats.highRiskEvents}
            mediumCount={stats.mediumRiskEvents}
            lowCount={stats.lowRiskEvents}
            isLive={isLive}
          />
        </div>
      </section>

      {/* Recent Alerts Table */}
      <section>
        <RecentAlertsTable events={events.slice(0, 6)} isLive={isLive} />
      </section>

      {/* Camera Status + Recent Activity */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <CameraStatusPanel cameras={cameras} isLive={isLive} />
        </div>
        <div className="lg:col-span-5">
          <RecentActivityPanel activities={recentActivity} isLive={isLive} />
        </div>
      </section>
    </div>
  );
}
