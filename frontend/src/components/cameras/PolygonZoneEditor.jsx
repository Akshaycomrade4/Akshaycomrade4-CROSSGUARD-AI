import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ImagePlus,
  Info,
  PenTool,
  RotateCcw,
  Save,
  Trash2,
  Undo2,
} from 'lucide-react';
import { appConfig } from '@/config/appConfig';
import { Button } from '@/components/common/ui/Button';
import { Input, Label } from '@/components/common/ui/Input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/ui/Select';
import { DemoBadge } from '@/components/common/StatusBadges';

export function PolygonZoneEditor({ camera, onSaveZones, isLiveBackend = false }) {
  const [zones, setZones] = useState(camera?.zones || []);
  const [selectedZoneType, setSelectedZoneType] = useState(appConfig.zoneTypes[0].id);
  const [zoneName, setZoneName] = useState('');
  const [lineDirection, setLineDirection] = useState('both');
  const [draftPoints, setDraftPoints] = useState([]);
  const [selectedZoneId, setSelectedZoneId] = useState(null);
  const [referenceImageUrl, setReferenceImageUrl] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [draggingVertex, setDraggingVertex] = useState(null);

  const svgRef = useRef(null);
  const imageInputRef = useRef(null);

  useEffect(() => {
    setZones(camera?.zones || []);
    setDraftPoints([]);
    setSelectedZoneId(null);
    setSaveMessage('');
  }, [camera?.id]);

  useEffect(() => {
    return () => {
      if (referenceImageUrl) {
        URL.revokeObjectURL(referenceImageUrl);
      }
    };
  }, [referenceImageUrl]);

  const getNormalizedCoords = (event) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    return { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) };
  };

  const handleCanvasClick = (event) => {
    if (draggingVertex) return;
    const point = getNormalizedCoords(event);
    if (!point) return;
    setDraftPoints((prev) => [...prev, point]);
    setSaveMessage('');
  };

  const activeZoneTypeMeta = appConfig.zoneTypes.find((z) => z.id === selectedZoneType);
  const isLineMode = activeZoneTypeMeta?.kind === 'line';
  const minVertices = isLineMode ? 2 : 3;

  const handleCompletePolygon = () => {
    if (draftPoints.length < minVertices) return;
    const pointsToSave = isLineMode ? draftPoints.slice(0, 2) : draftPoints;
    const newZone = {
      id: `${isLineMode ? 'line' : 'zone'}-${Date.now()}`,
      type: selectedZoneType,
      name:
        zoneName.trim() ||
        `${activeZoneTypeMeta?.label || 'Zone'} #${zones.length + 1}`,
      points: pointsToSave,
      ...(isLineMode ? { intended_direction: lineDirection } : {}),
    };
    setZones((prev) => [...prev, newZone]);
    setDraftPoints([]);
    setZoneName('');
    setSelectedZoneId(newZone.id);
    setSaveMessage(
      `${isLineMode ? 'Counting line' : 'Zone'} added to draft. Click "Save Zones" to persist.`
    );
  };

  const handleDeleteZone = (zoneId) => {
    setZones((prev) => prev.filter((z) => z.id !== zoneId));
    if (selectedZoneId === zoneId) setSelectedZoneId(null);
    setSaveMessage('Zone removed. Click "Save Zones" to apply.');
  };

  const handleImageUpload = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (referenceImageUrl) {
      URL.revokeObjectURL(referenceImageUrl);
    }
    setReferenceImageUrl(URL.createObjectURL(file));
  };

  const handlePointerMove = (event) => {
    if (!draggingVertex) return;
    const point = getNormalizedCoords(event);
    if (!point) return;

    setZones((prev) =>
      prev.map((zone) => {
        if (zone.id !== draggingVertex.zoneId) return zone;
        const nextPoints = zone.points.map((pt, idx) =>
          idx === draggingVertex.pointIndex ? point : pt
        );
        return { ...zone, points: nextPoints };
      })
    );
  };

  const handlePointerUp = () => {
    if (draggingVertex) {
      setDraggingVertex(null);
      setSaveMessage('Vertex adjusted. Click "Save Zones" to persist locally.');
    }
  };

  const handleSave = async () => {
    if (!camera) return;
    setSaving(true);
    setSaveError('');
    setSaveMessage('');
    try {
      await onSaveZones(camera.id, zones);
      setSaveMessage(
        isLiveBackend
          ? `Saved ${zones.length} zone/line definition(s) to SQLite for ${camera.id}.`
          : `Saved ${zones.length} zone/line definition(s) locally for ${camera.id}.`
      );
    } catch (err) {
      setSaveError(
        err?.response?.data?.detail || err?.message || 'Failed to save camera zones.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 rounded-xl border border-blue-500/25 bg-blue-500/10 px-4 py-3 text-xs text-slate-200 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
          <span>
            {isLiveBackend
              ? 'Normalized (0–1) polygon zones and counting lines are persisted in SQLite and applied directly during YOLO11 + ByteTrack processing.'
              : 'Saved polygon coordinates (normalized 0–1) are stored locally while FastAPI is offline.'}
          </span>
        </div>
        {isLiveBackend ? (
          <span className="inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
            SQLITE ZONES
          </span>
        ) : (
          <DemoBadge label="LOCAL STATE" />
        )}
      </div>

      {/* Zone toolbar */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-800 bg-[#0B1220] p-4 lg:grid-cols-12">
        <div className="space-y-1.5 lg:col-span-4">
          <Label>Zone Type</Label>
          <Select value={selectedZoneType} onValueChange={setSelectedZoneType}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {appConfig.zoneTypes.map((z) => (
                <SelectItem key={z.id} value={z.id}>
                  <span className="inline-flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: z.color }}
                    />
                    {z.label}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5 lg:col-span-3">
          <Label htmlFor="zone-label-input">Zone / Line Name</Label>
          <Input
            id="zone-label-input"
            placeholder={isLineMode ? 'e.g., Main Gate Line' : 'e.g., East Zebra Crosswalk'}
            value={zoneName}
            onChange={(e) => setZoneName(e.target.value)}
          />
          {isLineMode && (
            <Select value={lineDirection} onValueChange={setLineDirection}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="both">Count Both Directions</SelectItem>
                <SelectItem value="inbound">Inbound Only (A→B)</SelectItem>
                <SelectItem value="outbound">Outbound Only (B→A)</SelectItem>
              </SelectContent>
            </Select>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-2 lg:col-span-5">
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageUpload}
            className="hidden"
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => imageInputRef.current?.click()}
          >
            <ImagePlus className="h-3.5 w-3.5" />
            Upload Frame
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setDraftPoints((prev) => prev.slice(0, -1))}
            disabled={draftPoints.length === 0}
          >
            <Undo2 className="h-3.5 w-3.5" />
            Undo Point
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setDraftPoints([])}
            disabled={draftPoints.length === 0}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Cancel
          </Button>

          <Button
            type="button"
            variant="cyan"
            size="sm"
            onClick={handleCompletePolygon}
            disabled={draftPoints.length < minVertices}
          >
            <Check className="h-3.5 w-3.5" />
            {isLineMode ? `Finish Line (${draftPoints.length}/2)` : `Finish Polygon (${draftPoints.length})`}
          </Button>
        </div>
      </div>

      {/* Canvas + Saved Zones Sidebar */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-8 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <PenTool className="h-3.5 w-3.5 text-cyan-400" />
              {isLineMode
                ? 'Click 2 points on the frame to define a virtual counting line, then click Finish Line.'
                : 'Click on the frame to place vertices (min 3), then click Finish Polygon. Drag existing vertices to adjust.'}
            </span>
            <span className="font-mono text-slate-300">Camera: {camera?.id}</span>
          </div>

          <div
            className="relative aspect-video w-full overflow-hidden rounded-xl border border-slate-700/80 bg-[#070C16] select-none"
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
          >
            {referenceImageUrl ? (
              <img
                src={referenceImageUrl}
                alt="Uploaded camera reference frame"
                className="pointer-events-none h-full w-full object-contain"
              />
            ) : (
              <div
                className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"
                style={{
                  backgroundImage:
                    'linear-gradient(to right, #162338 1px, transparent 1px), linear-gradient(to bottom, #162338 1px, transparent 1px)',
                  backgroundSize: '36px 36px',
                }}
              >
                <div className="rounded-lg border border-slate-800 bg-[#0B1220]/85 px-4 py-2 text-center text-xs text-slate-400">
                  Reference Intersection Canvas (Upload a camera still frame or draw directly)
                </div>
              </div>
            )}

            {/* Interactive SVG Polygon Layer */}
            <svg
              ref={svgRef}
              viewBox="0 0 1000 562.5"
              preserveAspectRatio="none"
              onClick={handleCanvasClick}
              className="absolute inset-0 h-full w-full cursor-crosshair"
            >
              {/* Saved Zones */}
              {zones.map((zone) => {
                const meta = appConfig.zoneTypes.find((t) => t.id === zone.type);
                const stroke = meta?.color || '#3B82F6';
                const fill = meta?.fill || 'rgba(59,130,246,0.2)';
                const pointsAttr = zone.points
                  .map((p) => `${p.x * 1000},${p.y * 562.5}`)
                  .join(' ');
                const isSelected = selectedZoneId === zone.id;
                const labelAnchor = zone.points[0] || { x: 0.1, y: 0.1 };

                return (
                  <g
                    key={zone.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedZoneId(zone.id);
                    }}
                  >
                    {zone.type === 'counting_line' && zone.points.length >= 2 ? (
                      <line
                        x1={zone.points[0].x * 1000}
                        y1={zone.points[0].y * 562.5}
                        x2={zone.points[1].x * 1000}
                        y2={zone.points[1].y * 562.5}
                        stroke={stroke}
                        strokeWidth={isSelected ? 4 : 3}
                        strokeDasharray="8 5"
                      />
                    ) : (
                      <polygon
                        points={pointsAttr}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={isSelected ? 3.5 : 2}
                      />
                    )}
                    <text
                      x={labelAnchor.x * 1000 + 6}
                      y={Math.max(18, labelAnchor.y * 562.5 - 6)}
                      fill="#F8FAFC"
                      fontSize="13"
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight="600"
                    >
                      {zone.name}
                    </text>

                    {/* Draggable vertices */}
                    {zone.points.map((pt, idx) => (
                      <circle
                        key={`${zone.id}-pt-${idx}`}
                        cx={pt.x * 1000}
                        cy={pt.y * 562.5}
                        r={isSelected ? 7 : 5}
                        fill="#0B1220"
                        stroke={stroke}
                        strokeWidth="2.5"
                        className="cursor-grab active:cursor-grabbing"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelectedZoneId(zone.id);
                          setDraggingVertex({ zoneId: zone.id, pointIndex: idx });
                        }}
                      />
                    ))}
                  </g>
                );
              })}

              {/* Draft Polygon */}
              {draftPoints.length > 0 && (
                <g>
                  <polyline
                    points={draftPoints
                      .map((p) => `${p.x * 1000},${p.y * 562.5}`)
                      .join(' ')}
                    fill={activeZoneTypeMeta?.fill || 'rgba(34,211,238,0.2)'}
                    stroke={activeZoneTypeMeta?.color || '#22D3EE'}
                    strokeWidth="2.5"
                    strokeDasharray="6 4"
                  />
                  {draftPoints.map((pt, idx) => (
                    <circle
                      key={`draft-${idx}`}
                      cx={pt.x * 1000}
                      cy={pt.y * 562.5}
                      r="5.5"
                      fill={activeZoneTypeMeta?.color || '#22D3EE'}
                    />
                  ))}
                </g>
              )}
            </svg>
          </div>
        </div>

        {/* Zone List & Save Controls */}
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-800 bg-[#0B1220] p-4 xl:col-span-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-white">
                Configured Zones ({zones.length})
              </h4>
              <span className="font-mono text-[11px] text-slate-400">{camera?.id}</span>
            </div>

            {zones.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
                No polygon zones defined for this camera yet. Click on the canvas to draw one.
              </p>
            ) : (
              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {zones.map((zone) => {
                  const meta = appConfig.zoneTypes.find((t) => t.id === zone.type);
                  const isSelected = selectedZoneId === zone.id;
                  return (
                    <div
                      key={zone.id}
                      onClick={() => setSelectedZoneId(zone.id)}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border p-2.5 text-xs transition-colors ${
                        isSelected
                          ? 'border-blue-500 bg-blue-600/15'
                          : 'border-slate-800 bg-[#111C2E] hover:border-slate-700'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: meta?.color || '#3B82F6' }}
                          />
                          <span className="truncate font-medium text-slate-100">
                            {zone.name}
                          </span>
                        </div>
                        <p className="mt-0.5 pl-4 text-[10px] text-slate-400">
                          {meta?.label} &bull; {zone.points.length} vertices
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteZone(zone.id);
                        }}
                        className="rounded p-1 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                        aria-label={`Delete ${zone.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Color Legend */}
            <div className="space-y-1.5 border-t border-slate-800 pt-3">
              <p className="text-[11px] font-medium text-slate-400">Zone Color Legend</p>
              <div className="grid grid-cols-1 gap-1 text-[11px]">
                {appConfig.zoneTypes.map((zt) => (
                  <div key={zt.id} className="flex items-center gap-2 text-slate-300">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: zt.color }}
                    />
                    <span>{zt.label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-2 border-t border-slate-800 pt-3">
            <Button type="button" className="w-full" onClick={handleSave} disabled={saving}>
              <Save className="h-4 w-4" />
              {saving
                ? 'Saving...'
                : isLiveBackend
                ? 'Save Zones to SQLite'
                : 'Save Zones Locally'}
            </Button>
            {saveMessage ? (
              <p className="text-center text-[11px] text-cyan-300">{saveMessage}</p>
            ) : null}
            {saveError ? (
              <p className="text-center text-[11px] text-red-400">{saveError}</p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
