import React from 'react';
import { AlertCircle, Database, Info, Loader2 } from 'lucide-react';
import { Button } from './ui/Button';

export function LoadingState({ message = 'Loading command center data...' }) {
  return (
    <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-xl border border-slate-800 bg-[#162338]/70 p-8 text-center">
      <Loader2 className="h-7 w-7 animate-spin text-blue-400" />
      <p className="text-sm text-slate-300">{message}</p>
    </div>
  );
}

export function EmptyState({
  title = 'No matching records',
  description = 'Adjust your filters or search criteria to view available demonstration entries.',
  actionLabel,
  onAction,
}) {
  return (
    <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-700/80 bg-[#111C2E]/60 p-8 text-center">
      <Database className="h-8 w-8 text-slate-500" />
      <h4 className="text-sm font-semibold text-slate-200">{title}</h4>
      <p className="max-w-md text-xs text-slate-400">{description}</p>
      {actionLabel && onAction ? (
        <Button variant="secondary" size="sm" className="mt-2" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}

export function ErrorState({
  title = 'Unable to load data',
  description = 'An unexpected error occurred while reading data.',
  onRetry,
}) {
  return (
    <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-8 text-center">
      <AlertCircle className="h-8 w-8 text-red-400" />
      <h4 className="text-sm font-semibold text-red-200">{title}</h4>
      <p className="max-w-md text-xs text-red-300/80">{description}</p>
      {onRetry ? (
        <Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>
          Retry
        </Button>
      ) : null}
    </div>
  );
}

export function DemoNoticeBanner({ title, message, rightSlot }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-cyan-500/25 bg-cyan-500/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-2.5">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
        <div className="text-xs leading-relaxed text-slate-200">
          {title ? <span className="font-semibold text-cyan-300">{title}: </span> : null}
          <span>{message}</span>
        </div>
      </div>
      {rightSlot ? <div className="shrink-0">{rightSlot}</div> : null}
    </div>
  );
}
