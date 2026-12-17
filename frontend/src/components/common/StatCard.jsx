import React from 'react';
import { Card, CardContent } from './ui/Card';
import { cn } from '@/utils/cn';

export function StatCard({ title, value, subtitle, icon: Icon, accent = 'blue', badge }) {
  const accentMap = {
    blue: 'bg-blue-500/15 text-blue-400 border-blue-500/25',
    cyan: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/25',
    high: 'bg-red-500/15 text-red-400 border-red-500/25',
    medium: 'bg-amber-500/15 text-amber-400 border-amber-500/25',
    low: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
  };

  return (
    <Card className="transition-colors hover:border-slate-700">
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-slate-400">{title}</p>
            <p className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-slate-100">
              {value}
            </p>
          </div>
          {Icon ? (
            <div
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border',
                accentMap[accent] || accentMap.blue
              )}
            >
              <Icon className="h-4 w-4" />
            </div>
          ) : null}
        </div>
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <span className="truncate text-[11px] text-slate-400">{subtitle}</span>
          {badge}
        </div>
      </CardContent>
    </Card>
  );
}
