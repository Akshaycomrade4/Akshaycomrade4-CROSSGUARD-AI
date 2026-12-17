import React from 'react';
import { Link } from 'react-router-dom';
import { Activity, ArrowUpRight, Camera, Clock } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/common/ui/Card';
import { Badge } from '@/components/common/ui/Badge';
import { CameraStatusBadge, DemoBadge, RiskBadge } from '@/components/common/StatusBadges';
import { formatShortTime } from '@/utils/formatters';

export function CameraStatusPanel({ cameras, isLive = false }) {
  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <CardTitle>Camera Status</CardTitle>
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
              ? 'Registered intersection feeds in FastAPI SQLite database'
              : 'Sample Bengaluru intersection nodes'}
          </CardDescription>
        </div>
        <Link
          to="/cameras"
          className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300"
        >
          Configure
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </CardHeader>

      <CardContent className="space-y-2.5">
        {cameras.length === 0 ? (
          <p className="rounded-lg border border-slate-800 bg-[#0B1220] p-4 text-center text-xs text-slate-400">
            No cameras registered in SQLite yet. Use Camera Configuration to add a camera.
          </p>
        ) : (
          cameras.map((cam) => (
            <div
              key={cam.id}
              className="flex flex-col gap-2 rounded-lg border border-slate-800/80 bg-[#0B1220] p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Camera className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                  <span className="truncate text-xs font-semibold text-slate-100">{cam.name}</span>
                  <span className="font-mono text-[11px] text-slate-500">{cam.id}</span>
                </div>
                <p className="mt-1 truncate text-[11px] text-slate-400">{cam.location}</p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <CameraStatusBadge status={cam.status} />
                <RiskBadge level={cam.latestRiskLevel} />
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

export function RecentActivityPanel({ activities, isLive = false }) {
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>Recent Activity</CardTitle>
          {isLive ? (
            <Badge variant="low" className="font-mono text-[10px]">
              SQLITE
            </Badge>
          ) : (
            <DemoBadge />
          )}
        </div>
        <CardDescription>Processing milestones and warning log</CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        {activities.map((item) => (
          <div
            key={item.id}
            className="flex items-start gap-3 rounded-lg border border-slate-800/80 bg-[#0B1220] p-3"
          >
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-blue-500/25 bg-blue-500/10 text-cyan-400">
              <Activity className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-100">{item.title}</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">{item.detail}</p>
              <div className="mt-1.5 flex items-center gap-1 font-mono text-[10px] text-slate-500">
                <Clock className="h-3 w-3" />
                {formatShortTime(item.timestamp)}
              </div>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
