import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Search,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/common/ui/Dialog';
import { Badge } from '@/components/common/ui/Badge';
import {
  DemoBadge,
  EventStatusBadge,
  RiskBadge,
} from '@/components/common/StatusBadges';
import { DemoNoticeBanner, EmptyState } from '@/components/common/FeedbackStates';
import { EventDetailPanel } from '@/components/alerts/EventDetailPanel';
import { useAppData } from '@/hooks/useAppData';
import { exportRecordsToCsv, formatDateTime } from '@/utils/formatters';

const PAGE_SIZE = 6;

const riskWeight = { HIGH: 3, MEDIUM: 2, LOW: 1 };

export default function IncidentHistoryPage() {
  const { events, cameras, updateEventStatus, validateEvent, globalSearch, preferences, backendConnected } = useAppData();
  const sourceBadge = backendConnected ? (
    <Badge variant="low" className="text-[10px] uppercase">
      Live
    </Badge>
  ) : (
    <DemoBadge label="Offline" />
  );

  const [localSearch, setLocalSearch] = useState('');
  const [riskFilter, setRiskFilter] = useState('ALL');
  const [cameraFilter, setCameraFilter] = useState('ALL');
  const [sortField, setSortField] = useState('timestamp');
  const [sortDir, setSortDir] = useState('desc');
  const [page, setPage] = useState(1);
  const [modalEventId, setModalEventId] = useState(null);

  const combinedQuery = (localSearch || globalSearch).trim().toLowerCase();

  const filteredAndSorted = useMemo(() => {
    const filtered = events.filter((evt) => {
      if (riskFilter !== 'ALL' && evt.riskLevel !== riskFilter) return false;
      if (cameraFilter !== 'ALL' && evt.cameraId !== cameraFilter) return false;
      if (combinedQuery) {
        const text = `${evt.id} ${evt.cameraId} ${evt.cameraName} ${evt.intersection} ${evt.pedestrianId} ${evt.twoWheelerId} ${evt.riskLevel} ${evt.status}`.toLowerCase();
        if (!text.includes(combinedQuery)) return false;
      }
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'riskLevel') {
        cmp = (riskWeight[a.riskLevel] || 0) - (riskWeight[b.riskLevel] || 0);
      } else {
        cmp = String(a[sortField] || '').localeCompare(String(b[sortField] || ''));
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return sorted;
  }, [events, riskFilter, cameraFilter, combinedQuery, sortField, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = filteredAndSorted.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  const modalEvent = events.find((e) => e.id === modalEventId) || null;

  const toggleSort = (field) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('desc');
    }
    setPage(1);
  };

  const handleExportCsv = () => {
    exportRecordsToCsv(
      filteredAndSorted,
      backendConnected ? 'crossguard-incident-history.csv' : 'crossguard-demo-incident-history.csv'
    );
  };

  return (
    <div className="space-y-6">
      {preferences.showDemoBanners && (
        <DemoNoticeBanner
          title={backendConnected ? 'INCIDENT HISTORY ARCHIVE (SQLITE)' : 'INCIDENT HISTORY ARCHIVE (DEMO DATA)'}
          message={
            backendConnected
              ? 'Search, sort, paginate, inspect, and export recorded near-miss and risk incidents stored in SQLite.'
              : 'Search, sort, paginate, inspect, and export demonstration near-miss records. Connect FastAPI for live SQLite records.'
          }
          rightSlot={sourceBadge}
        />
      )}

      {/* Search, Filters, and Export */}
      <Card>
        <CardContent className="grid grid-cols-1 gap-4 p-4 md:grid-cols-12">
          <div className="space-y-1.5 md:col-span-5">
            <Label htmlFor="history-search">Search Incidents</Label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500" />
              <Input
                id="history-search"
                type="search"
                placeholder="Search by Event ID, Camera, PED-ID, TW-ID..."
                className="pl-9"
                value={localSearch}
                onChange={(e) => {
                  setLocalSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <Label>Risk Level</Label>
            <Select
              value={riskFilter}
              onValueChange={(val) => {
                setRiskFilter(val);
                setPage(1);
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Levels</SelectItem>
                <SelectItem value="HIGH">HIGH</SelectItem>
                <SelectItem value="MEDIUM">MEDIUM</SelectItem>
                <SelectItem value="LOW">LOW</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5 md:col-span-3">
            <Label>Camera</Label>
            <Select
              value={cameraFilter}
              onValueChange={(val) => {
                setCameraFilter(val);
                setPage(1);
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Cameras</SelectItem>
                {cameras.map((cam) => (
                  <SelectItem key={cam.id} value={cam.id}>
                    {cam.id} — {cam.intersection}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-end md:col-span-2">
            <Button
              type="button"
              variant="cyan"
              className="w-full"
              onClick={handleExportCsv}
              disabled={filteredAndSorted.length === 0}
            >
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Historical Events Table */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <CardTitle>Historical Conflict &amp; Near-Miss Records</CardTitle>
              {sourceBadge}
            </div>
            <CardDescription>
              {filteredAndSorted.length} matching{' '}
              {backendConnected ? 'SQLite record(s)' : 'demonstration record(s)'}
            </CardDescription>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {paginatedRows.length === 0 ? (
            <div className="p-4">
              <EmptyState
                actionLabel="Clear Filters"
                onAction={() => {
                  setLocalSearch('');
                  setRiskFilter('ALL');
                  setCameraFilter('ALL');
                  setPage(1);
                }}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-[#0B1220]/70 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort('id')}
                        className="inline-flex items-center gap-1 hover:text-white"
                      >
                        Event ID
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort('timestamp')}
                        className="inline-flex items-center gap-1 hover:text-white"
                      >
                        Date &amp; Time
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort('cameraId')}
                        className="inline-flex items-center gap-1 hover:text-white"
                      >
                        Camera
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort('riskLevel')}
                        className="inline-flex items-center gap-1 hover:text-white"
                      >
                        Risk Level
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3 font-medium">Pedestrian ID</th>
                    <th className="px-4 py-3 font-medium">Two-Wheeler ID</th>
                    <th className="px-4 py-3 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort('status')}
                        className="inline-flex items-center gap-1 hover:text-white"
                      >
                        Status
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3 font-medium">Validation</th>
                    <th className="px-4 py-3 text-right font-medium">View Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {paginatedRows.map((evt) => (
                    <tr key={evt.id} className="transition-colors hover:bg-[#1E2F4A]/40">
                      <td className="whitespace-nowrap px-4 py-3 font-mono font-semibold text-blue-300">
                        {evt.id}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-300">
                        {formatDateTime(evt.timestamp)}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-slate-200">{evt.cameraId}</p>
                        <p className="text-[11px] text-slate-400">{evt.intersection}</p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <RiskBadge level={evt.riskLevel} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-cyan-300">
                        {evt.pedestrianId}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-200">
                        {evt.twoWheelerId}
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
                          variant="ghost"
                          onClick={() => setModalEventId(evt.id)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Inspect
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination Footer */}
          {filteredAndSorted.length > 0 && (
            <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-800 px-4 py-3 text-xs text-slate-400 sm:flex-row">
              <span>
                Page {safePage} of {totalPages} ({filteredAndSorted.length} total)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Previous
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Event Details Modal */}
      <Dialog open={Boolean(modalEvent)} onOpenChange={(open) => !open && setModalEventId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Incident Record Details</DialogTitle>
            <DialogDescription>
              Detailed trajectory and risk evidence for demonstration record
            </DialogDescription>
          </DialogHeader>
          <EventDetailPanel
            event={modalEvent}
            onStatusChange={updateEventStatus}
            onValidateEvent={validateEvent}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
