import React from 'react';
import { Badge } from './ui/Badge';
import { AlertTriangle, CheckCircle2, Info, Radio, ShieldAlert } from 'lucide-react';

export function RiskBadge({ level }) {
  const normalized = String(level || '').toUpperCase();
  if (normalized === 'HIGH') {
    return (
      <Badge variant="high">
        <ShieldAlert className="h-3 w-3" />
        HIGH
      </Badge>
    );
  }
  if (normalized === 'MEDIUM') {
    return (
      <Badge variant="medium">
        <AlertTriangle className="h-3 w-3" />
        MEDIUM
      </Badge>
    );
  }
  return (
    <Badge variant="low">
      <CheckCircle2 className="h-3 w-3" />
      LOW
    </Badge>
  );
}

export function CameraStatusBadge({ status }) {
  const isOnline = String(status || '').toUpperCase() === 'ONLINE';
  return (
    <Badge variant={isOnline ? 'low' : 'high'}>
      <span
        className={`h-1.5 w-1.5 rounded-full ${isOnline ? 'bg-emerald-400' : 'bg-red-400'}`}
      />
      {isOnline ? 'ONLINE' : 'OFFLINE'}
    </Badge>
  );
}

export function EventStatusBadge({ status }) {
  const value = String(status || 'Logged');
  if (value === 'Escalated' || value === 'Active Warning') {
    return <Badge variant="high">{value}</Badge>;
  }
  if (value === 'Under Review' || value === 'Acknowledged') {
    return <Badge variant="medium">{value}</Badge>;
  }
  if (value === 'Resolved') {
    return <Badge variant="low">{value}</Badge>;
  }
  return <Badge variant="neutral">{value}</Badge>;
}

export function DemoBadge({ label = 'DEMO DATA' }) {
  return (
    <Badge variant="demo" className="font-mono text-[10px] tracking-wider uppercase">
      <Info className="h-3 w-3" />
      {label}
    </Badge>
  );
}

export function BackendPendingBadge({ label = 'BACKEND PENDING' }) {
  return (
    <Badge variant="neutral" className="font-mono text-[10px] tracking-wider uppercase text-slate-400">
      <Radio className="h-3 w-3 text-amber-400" />
      {label}
    </Badge>
  );
}
