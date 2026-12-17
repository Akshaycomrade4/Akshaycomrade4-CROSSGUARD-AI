import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FilterX,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/common/ui/Card';
import { Button } from '@/components/common/ui/Button';
import { Input, Label } from '@/components/common/ui/Input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/ui/Select';
import { StatCard } from '@/components/common/StatCard';
import { Badge } from '@/components/common/ui/Badge';
import {
  DemoBadge,
  EventStatusBadge,
  RiskBadge,
} from '@/components/common/StatusBadges';
import { DemoNoticeBanner, EmptyState } from '@/components/common/FeedbackStates';
import { EventDetailPanel } from '@/components/alerts/EventDetailPanel';
import { useAppData } from '@/hooks/useAppData';
import { formatDateTime, formatTimeToConflict } from '@/utils/formatters';

export default function RiskAnalysisPage() {
  const { events, cameras, updateEventStatus, validateEvent, globalSearch, preferences, backendConnected } = useAppData();
  const sourceBadge = backendConnected ? (
    <Badge variant="low" className="text-[10px] uppercase">
      Live
    </Badge>
  ) : (
    <DemoBadge label="Offline" />
  );

  const [riskFilter, setRiskFilter] = useState('ALL');
  const [cameraFilter, setCameraFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedEventId, setSelectedEventId] = useState(events[0]?.id || null);

  const filteredEvents = useMemo(() => {
    const query = globalSearch.trim().toLowerCase();
    return events.filter((evt) => {
      if (riskFilter !== 'ALL' && evt.riskLevel !== riskFilter) return false;
      if (cameraFilter !== 'ALL' && evt.cameraId !== cameraFilter) return false;
      if (statusFilter !== 'ALL' && evt.status !== statusFilter) return false;

      if (startDate) {
        const evtDate = evt.timestamp.slice(0, 10);
        if (evtDate < startDate) return false;
      }
      if (endDate) {
        const evtDate = evt.timestamp.slice(0, 10);
        if (evtDate > endDate) return false;
      }

      if (query) {
        const haystack = `${evt.id} ${evt.cameraId} ${evt.cameraName} ${evt.pedestrianId} ${evt.twoWheelerId} ${evt.riskLevel}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [events, riskFilter, cameraFilter, statusFilter, startDate, endDate, globalSearch]);

  const counts = useMemo(() => {
    return {
      total: events.length,
      high: events.filter((e) => e.riskLevel === 'HIGH').length,
      medium: events.filter((e) => e.riskLevel === 'MEDIUM').length,
      low: events.filter((e) => e.riskLevel === 'LOW').length,
    };
  }, [events]);

  const selectedEvent =
    events.find((e) => e.id === selectedEventId) || filteredEvents[0] || null;

  const statuses = useMemo(
    () => Array.from(new Set(events.map((e) => e.status))),
    [events]
  );

  const resetFilters = () => {
    setRiskFilter('ALL');
    setCameraFilter('ALL');
    setStatusFilter('ALL');
    setStartDate('');
    setEndDate('');
  };

  return (
    <div className="space-y-6">
      {preferences.showDemoBanners && (
        <DemoNoticeBanner
          title={backendConnected ? 'SQLITE RISK ANALYSIS LOG' : 'ILLUSTRATIVE RISK LOG'}
          message={
            backendConnected
              ? 'Displaying trajectory conflict incidents stored in SQLite by the YOLO11 + ByteTrack collision risk pipeline.'
              : 'Risk classification, TTC estimates, and trajectory coordinates below are demonstration data until live YOLO + ByteTrack collision prediction is connected.'
          }
          rightSlot={sourceBadge}
        />
      )}

      {/* KPI Summary */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Total Risk Events"
          value={counts.total}
          subtitle={backendConnected ? 'Stored SQLite events' : 'Recorded demo scenarios'}
          icon={ShieldCheck}
          accent="blue"
          badge={sourceBadge}
        />
        <StatCard
          title="High-Risk Events"
          value={counts.high}
          subtitle="Immediate conflict risk"
          icon={ShieldAlert}
          accent="high"
          badge={sourceBadge}
        />
        <StatCard
          title="Medium-Risk Events"
          value={counts.medium}
          subtitle="Amber warning zone overlap"
          icon={AlertTriangle}
          accent="medium"
          badge={sourceBadge}
        />
        <StatCard
          title="Low-Risk Events"
          value={counts.low}
          subtitle="Routine safe passage"
          icon={CheckCircle2}
          accent="low"
          badge={sourceBadge}
        />
      </section>

      {/* Filter Bar */}
      <Card>
        <CardContent className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-6">
          <div className="space-y-1.5">
            <Label>Risk Level</Label>
            <Select value={riskFilter} onValueChange={setRiskFilter}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Risk Levels</SelectItem>
                <SelectItem value="HIGH">HIGH</SelectItem>
                <SelectItem value="MEDIUM">MEDIUM</SelectItem>
                <SelectItem value="LOW">LOW</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Camera ID</Label>
            <Select value={cameraFilter} onValueChange={setCameraFilter}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Cameras</SelectItem>
                {cameras.map((cam) => (
                  <SelectItem key={cam.id} value={cam.id}>
                    {cam.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Event Status</Label>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Statuses</SelectItem>
                {statuses.map((st) => (
                  <SelectItem key={st} value={st}>
                    {st}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="risk-start-date">From Date</Label>
            <Input
              id="risk-start-date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="risk-end-date">To Date</Label>
            <Input
              id="risk-end-date"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>

          <div className="flex items-end">
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={resetFilters}
            >
              <FilterX className="h-4 w-4" />
              Reset Filters
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Main Split: Alert Table + Event Detail Panel */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Card className="xl:col-span-7">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle>Risk Event Queue</CardTitle>
                  {sourceBadge}
                </div>
                <CardDescription>
                  Showing {filteredEvents.length} of {events.length}{' '}
                  {backendConnected ? 'SQLite incident records' : 'demonstration records'}
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            {filteredEvents.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  actionLabel="Reset Filters"
                  onAction={resetFilters}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 bg-[#0B1220]/70 text-[11px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="px-4 py-3 font-medium">Event ID</th>
                      <th className="px-4 py-3 font-medium">Timestamp</th>
                      <th className="px-4 py-3 font-medium">Camera</th>
                      <th className="px-4 py-3 font-medium">IDs (Ped / Moto)</th>
                      <th className="px-4 py-3 font-medium">Risk</th>
                      <th className="px-4 py-3 font-medium">TTC</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Validation</th>
                      <th className="px-4 py-3 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {filteredEvents.map((evt) => {
                      const isSelected = selectedEvent?.id === evt.id;
                      return (
                        <tr
                          key={evt.id}
                          onClick={() => setSelectedEventId(evt.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-blue-600/15' : 'hover:bg-[#1E2F4A]/40'
                          }`}
                        >
                          <td className="whitespace-nowrap px-4 py-3 font-mono font-semibold text-blue-300">
                            {evt.id}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-400">
                            {formatDateTime(evt.timestamp)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-200">
                            {evt.cameraId}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono">
                            <span className="text-cyan-300">{evt.pedestrianId}</span>
                            <span className="mx-1 text-slate-500">/</span>
                            <span className="text-slate-200">{evt.twoWheelerId}</span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <RiskBadge level={evt.riskLevel} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-200">
                            {formatTimeToConflict(evt.timeToConflict)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <EventStatusBadge status={evt.status} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <Badge
                              variant={
                                evt.validationStatus === 'true_positive'
                                  ? 'low'
                                  : evt.validationStatus === 'false_positive'
                                  ? 'high'
                                  : evt.validationStatus === 'uncertain'
                                  ? 'medium'
                                  : 'outline'
                              }
                              className="font-mono text-[10px]"
                            >
                              {evt.validationStatus === 'true_positive'
                                ? 'TP'
                                : evt.validationStatus === 'false_positive'
                                ? 'FP'
                                : evt.validationStatus === 'uncertain'
                                ? 'UNCERTAIN'
                                : 'PENDING'}
                            </Badge>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant={isSelected ? 'default' : 'ghost'}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedEventId(evt.id);
                              }}
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Details
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Detailed Event Panel */}
        <Card className="xl:col-span-5">
          <CardHeader>
            <CardTitle>Detailed Event Inspection</CardTitle>
            <CardDescription>
              Trajectory paths, conflict zone overlap, and risk evidence
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EventDetailPanel
              event={selectedEvent}
              onStatusChange={updateEventStatus}
              onValidateEvent={validateEvent}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
