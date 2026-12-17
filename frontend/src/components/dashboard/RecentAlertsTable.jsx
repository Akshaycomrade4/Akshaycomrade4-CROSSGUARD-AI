import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/common/ui/Card';
import { Badge } from '@/components/common/ui/Badge';
import { DemoBadge, RiskBadge } from '@/components/common/StatusBadges';
import { formatShortTime, formatTimeToConflict } from '@/utils/formatters';

export function RecentAlertsTable({ events, isLive = false }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <CardTitle>Recent Alerts</CardTitle>
            {isLive ? (
              <Badge variant="low" className="font-mono text-[10px]">
                SQLITE
              </Badge>
            ) : (
              <DemoBadge />
            )}
          </div>
          <CardDescription>
            {isLive
              ? 'Latest recorded risk events from FastAPI SQLite storage'
              : 'Latest illustrative pedestrian–two-wheeler alerts'}
          </CardDescription>
        </div>
        <Link
          to="/risk-analysis"
          className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300"
        >
          View all
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </CardHeader>

      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-[#0B1220]/60 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Event ID</th>
                <th className="px-4 py-3 font-medium">Camera ID</th>
                <th className="px-4 py-3 font-medium">Pedestrian ID</th>
                <th className="px-4 py-3 font-medium">Motorcycle ID</th>
                <th className="px-4 py-3 font-medium">Risk Level</th>
                <th className="px-4 py-3 font-medium">Timestamp</th>
                <th className="px-4 py-3 font-medium">Time-to-Conflict</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {events.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                    No recorded alerts in SQLite yet. Process a road clip on Live Monitoring to log risk events.
                  </td>
                </tr>
              ) : (
                events.map((evt) => (
                  <tr key={evt.id} className="transition-colors hover:bg-[#1E2F4A]/40">
                    <td className="whitespace-nowrap px-4 py-3 font-mono font-medium text-blue-300">
                      {evt.id}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-300">
                      {evt.cameraId}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-cyan-300">
                      {evt.pedestrianId}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-200">
                      {evt.twoWheelerId}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <RiskBadge level={evt.riskLevel} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-400">
                      {formatShortTime(evt.timestamp)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-200">
                      {formatTimeToConflict(evt.timeToConflict)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
