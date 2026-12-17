import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, HelpCircle, MapPin, ShieldAlert, Video, XCircle } from 'lucide-react';
import { Badge } from '@/components/common/ui/Badge';
import { Button } from '@/components/common/ui/Button';
import {
  DemoBadge,
  EventStatusBadge,
  RiskBadge,
} from '@/components/common/StatusBadges';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/ui/Select';
import { Input, Label } from '@/components/common/ui/Input';
import { videoService } from '@/services/api/videoService';
import { formatDateTime, formatTimeToConflict } from '@/utils/formatters';

const STATUS_OPTIONS = [
  'Active Warning',
  'Under Review',
  'Escalated',
  'Acknowledged',
  'Resolved',
  'Logged',
];

const VALIDATION_OPTIONS = [
  { value: 'true_positive', label: 'True Positive', icon: CheckCircle2, activeClass: 'border-emerald-500 bg-emerald-500/20 text-emerald-200' },
  { value: 'false_positive', label: 'False Positive', icon: XCircle, activeClass: 'border-red-500 bg-red-500/20 text-red-200' },
  { value: 'uncertain', label: 'Uncertain', icon: HelpCircle, activeClass: 'border-amber-500 bg-amber-500/20 text-amber-200' },
  { value: 'pending_review', label: 'Pending Review', icon: Clock, activeClass: 'border-slate-500 bg-slate-600/25 text-slate-200' },
];

export function EventDetailPanel({ event, onStatusChange, onValidateEvent }) {
  const [evidenceBlobUrl, setEvidenceBlobUrl] = useState(null);
  const [valNotes, setValNotes] = useState('');
  const [savingVal, setSavingVal] = useState(false);

  useEffect(() => {
    setValNotes(event?.validationNotes || '');
  }, [event?.id, event?.validationNotes]);

  useEffect(() => {
    let active = true;
    let createdUrl = null;
    setEvidenceBlobUrl(null);

    if (event?.evidenceImageUrl) {
      videoService
        .fetchEvidenceBlobUrl(event.evidenceImageUrl)
        .then((url) => {
          if (active) {
            createdUrl = url;
            setEvidenceBlobUrl(url);
          } else if (url) {
            URL.revokeObjectURL(url);
          }
        })
        .catch(() => {
          if (active) setEvidenceBlobUrl(null);
        });
    }

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [event?.id, event?.evidenceImageUrl]);

  if (!event) {
    return (
      <div className="flex min-h-[340px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-700/80 bg-[#0B1220]/70 p-6 text-center">
        <ShieldAlert className="h-8 w-8 text-slate-500" />
        <p className="mt-2 text-sm font-medium text-slate-300">Select a Risk Event</p>
        <p className="mt-1 max-w-xs text-xs text-slate-400">
          Choose any row from the table to inspect illustrative trajectories, predicted conflict
          zone, and risk evidence.
        </p>
      </div>
    );
  }

  const rawPed = event.pedestrianTrajectory || [];
  const rawTw = event.twoWheelerTrajectory || [];
  const allPts = [...rawPed, ...rawTw];
  const needsScale = allPts.some((p) => p.x > 520 || p.y > 290 || p.x < 0 || p.y < 0);

  let scalePoint = (p) => ({ x: p.x, y: p.y });
  if (needsScale && allPts.length > 0) {
    const xs = allPts.map((p) => p.x);
    const ys = allPts.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    scalePoint = (p) => ({
      x: Number((60 + ((p.x - minX) / spanX) * 420).toFixed(1)),
      y: Number((45 + ((p.y - minY) / spanY) * 210).toFixed(1)),
    });
  }

  const scaledPed = rawPed.map(scalePoint);
  const scaledTw = rawTw.map(scalePoint);
  const pedPoints = scaledPed.map((p) => `${p.x},${p.y}`).join(' ');
  const twPoints = scaledTw.map((p) => `${p.x},${p.y}`).join(' ');
  const zone = event.predictedConflictZone || { x: 240, y: 185, width: 56, height: 42 };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-bold text-blue-300">{event.id}</span>
            {event.isDemo === false ? (
              <Badge variant="low" className="font-mono text-[10px]">
                SQLITE EVENT
              </Badge>
            ) : (
              <DemoBadge label="DEMO EVENT" />
            )}
          </div>
          <p className="mt-1 text-xs text-slate-400">{event.cameraName}</p>
        </div>
        <div className="flex items-center gap-2">
          <RiskBadge level={event.riskLevel} />
          <EventStatusBadge status={event.status} />
        </div>
      </div>

      {/* Metadata grid */}
      <div className="grid grid-cols-2 gap-2.5 text-xs">
        <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-2.5">
          <p className="text-[11px] text-slate-400">Pedestrian ID</p>
          <p className="mt-0.5 font-mono font-semibold text-cyan-300">{event.pedestrianId}</p>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-2.5">
          <p className="text-[11px] text-slate-400">Two-Wheeler ID</p>
          <p className="mt-0.5 font-mono font-semibold text-blue-300">{event.twoWheelerId}</p>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-2.5">
          <p className="text-[11px] text-slate-400">Time to Conflict</p>
          <p className="mt-0.5 font-mono font-semibold text-white">
            {formatTimeToConflict(event.timeToConflict)}
          </p>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-2.5">
          <p className="flex items-center gap-1 text-[11px] text-slate-400">
            <Video className="h-3 w-3" /> Video Timestamp
          </p>
          <p className="mt-0.5 font-mono font-semibold text-slate-200">
            {event.videoTimestamp || '—'}
          </p>
        </div>
      </div>

      <div className="space-y-1 text-xs text-slate-300">
        <div className="flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 text-slate-400" />
          <span>
            {event.cameraId} &bull; {event.intersection}
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-slate-400">
          <Clock className="h-3.5 w-3.5" />
          <span>{formatDateTime(event.timestamp)}</span>
        </div>
      </div>

      {/* Trajectory & Conflict Zone Schematic */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span className="font-medium text-slate-300">
            {event.isDemo === false
              ? 'Recorded Object Trajectories & Conflict Box'
              : 'Trajectory & Predicted Conflict Zone (Illustrative Demo)'}
          </span>
          <span className="font-mono text-cyan-400">
            {event.riskEvidence?.calibrated ? 'Calibrated' : 'Image-Space'}
          </span>
        </div>
        <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#070C16]">
          <svg viewBox="0 0 540 310" className="h-48 w-full">
            {/* Road grid */}
            <defs>
              <pattern id="riskGrid" width="30" height="30" patternUnits="userSpaceOnUse">
                <path
                  d="M 30 0 L 0 0 0 30"
                  fill="none"
                  stroke="#162338"
                  strokeWidth="1"
                />
              </pattern>
            </defs>
            <rect width="540" height="310" fill="url(#riskGrid)" />

            {/* Crosswalk markings */}
            <rect x="75" y="180" width="390" height="65" fill="rgba(30, 47, 74, 0.35)" />
            <line
              x1="75"
              y1="180"
              x2="465"
              y2="180"
              stroke="#334155"
              strokeDasharray="6 4"
            />
            <line
              x1="75"
              y1="245"
              x2="465"
              y2="245"
              stroke="#334155"
              strokeDasharray="6 4"
            />

            {/* Predicted conflict zone */}
            <rect
              x={zone.x}
              y={zone.y}
              width={zone.width}
              height={zone.height}
              rx="6"
              fill="rgba(239, 68, 68, 0.22)"
              stroke="#EF4444"
              strokeWidth="2"
              strokeDasharray="4 3"
            />
            <text
              x={zone.x + zone.width / 2}
              y={zone.y - 6}
              textAnchor="middle"
              fill="#FCA5A5"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
            >
              CONFLICT ZONE
            </text>

            {/* Pedestrian trajectory */}
            {pedPoints && (
              <>
                <polyline
                  points={pedPoints}
                  fill="none"
                  stroke="#22D3EE"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {scaledPed.map((pt, idx) => (
                  <circle
                    key={`ped-${idx}`}
                    cx={pt.x}
                    cy={pt.y}
                    r={idx === scaledPed.length - 1 ? 5.5 : 3.5}
                    fill="#22D3EE"
                  />
                ))}
              </>
            )}

            {/* Two-wheeler trajectory */}
            {twPoints && (
              <>
                <polyline
                  points={twPoints}
                  fill="none"
                  stroke="#3B82F6"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {scaledTw.map((pt, idx) => (
                  <circle
                    key={`tw-${idx}`}
                    cx={pt.x}
                    cy={pt.y}
                    r={idx === scaledTw.length - 1 ? 5.5 : 3.5}
                    fill="#3B82F6"
                  />
                ))}
              </>
            )}

            {/* Legend inside SVG */}
            <g transform="translate(14, 14)">
              <rect
                width="215"
                height="48"
                rx="6"
                fill="rgba(11, 18, 32, 0.85)"
                stroke="#1E2F4A"
              />
              <circle cx="14" cy="17" r="4" fill="#22D3EE" />
              <text x="24" y="21" fill="#CBD5E1" fontSize="10">
                Pedestrian ({event.pedestrianId})
              </text>
              <circle cx="14" cy="35" r="4" fill="#3B82F6" />
              <text x="24" y="39" fill="#CBD5E1" fontSize="10">
                Two-Wheeler ({event.twoWheelerId})
              </text>
            </g>
          </svg>
        </div>
      </div>

      {/* Evidence Frame Snapshot (when captured by FastAPI backend) */}
      {evidenceBlobUrl ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="font-medium text-slate-300">Annotated Evidence Frame</span>
            <span className="font-mono text-emerald-400">Saved Snapshot</span>
          </div>
          <div className="overflow-hidden rounded-lg border border-slate-800 bg-black">
            <img
              src={evidenceBlobUrl}
              alt={`Evidence frame for ${event.id}`}
              className="max-h-56 w-full object-contain"
            />
          </div>
        </div>
      ) : null}

      {/* Risk Calculation Evidence */}
      <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-3.5 text-xs space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="font-semibold text-slate-200">
            Risk Calculation Evidence{' '}
            {event.isDemo === false
              ? event.riskEvidence?.calibrated
                ? '(SQLite / Calibrated)'
                : '(SQLite / Uncalibrated)'
              : '(Demo Data)'}
          </p>
          {event.alertLatencyMs != null && (
            <span className="font-mono text-[10px] text-cyan-300">
              Alert Latency: {event.alertLatencyMs} ms
            </span>
          )}
        </div>
        <p className="leading-relaxed text-slate-400">{event.riskEvidence?.summary}</p>
        <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
          <div>
            <span className="text-slate-500">Primary Speed:</span>
            <p className="font-mono text-slate-200">
              {event.riskEvidence?.pedestrianSpeedEstimate}
            </p>
          </div>
          <div>
            <span className="text-slate-500">Vehicle Speed:</span>
            <p className="font-mono text-slate-200">
              {event.riskEvidence?.twoWheelerSpeedEstimate}
            </p>
          </div>
          <div>
            <span className="text-slate-500">Min Predicted Gap:</span>
            <p className="font-mono text-slate-200">
              {event.riskEvidence?.minimumPredictedDistance}
            </p>
          </div>
          <div>
            <span className="text-slate-500">Zone / Conflict Basis:</span>
            <p className="font-mono text-slate-200">{event.riskEvidence?.zoneOverlap}</p>
          </div>
        </div>
      </div>

      {/* Operator Alert Validation (False Alarm Evaluation) */}
      {onValidateEvent && event.isDemo === false ? (
        <div className="space-y-2.5 rounded-xl border border-slate-800 bg-[#0B1220] p-3.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <Label className="text-xs font-semibold text-slate-200">
              Operator Collision Validation
            </Label>
            <Badge
              variant={
                event.validationStatus === 'true_positive'
                  ? 'low'
                  : event.validationStatus === 'false_positive'
                  ? 'high'
                  : event.validationStatus === 'uncertain'
                  ? 'medium'
                  : 'neutral'
              }
              className="font-mono text-[10px] uppercase"
            >
              {(event.validationStatus || 'pending_review').replace('_', ' ')}
            </Badge>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {VALIDATION_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const isActive = (event.validationStatus || 'pending_review') === opt.value;
              return (
                <Button
                  key={opt.value}
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={savingVal}
                  onClick={async () => {
                    setSavingVal(true);
                    try {
                      await onValidateEvent(event.id, opt.value, valNotes);
                    } finally {
                      setSavingVal(false);
                    }
                  }}
                  className={`justify-start text-[11px] ${isActive ? opt.activeClass : ''}`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {opt.label}
                </Button>
              );
            })}
          </div>
          <Input
            value={valNotes}
            onChange={(e) => setValNotes(e.target.value)}
            placeholder="Optional reviewer note (e.g., confirmed near-miss / parallel lane false alarm)..."
            className="h-8 text-xs"
          />
        </div>
      ) : null}

      {/* Status updater */}
      {onStatusChange ? (
        <div className="space-y-1.5 border-t border-slate-800 pt-3">
          <Label>Update Workflow Status</Label>
          <Select
            value={event.status}
            onValueChange={(nextStatus) => onStatusChange(event.id, nextStatus)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map((statusOption) => (
                <SelectItem key={statusOption} value={statusOption}>
                  {statusOption}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
    </div>
  );
}
