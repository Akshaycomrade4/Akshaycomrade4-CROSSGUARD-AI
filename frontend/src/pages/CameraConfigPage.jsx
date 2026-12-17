import React, { useEffect, useState } from 'react';
import {
  Camera,
  Edit3,
  Eye,
  MapPin,
  Plus,
  RotateCcw,
  Ruler,
  Trash2,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/common/ui/Card';
import { Button } from '@/components/common/ui/Button';
import { Badge } from '@/components/common/ui/Badge';
import { Input, Label } from '@/components/common/ui/Input';
import { Switch } from '@/components/common/ui/Switch';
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
import {
  CameraStatusBadge,
  DemoBadge,
  RiskBadge,
} from '@/components/common/StatusBadges';
import { DemoNoticeBanner, EmptyState } from '@/components/common/FeedbackStates';
import { CameraFormDialog } from '@/components/cameras/CameraFormDialog';
import { PolygonZoneEditor } from '@/components/cameras/PolygonZoneEditor';
import { useAppData } from '@/hooks/useAppData';

const DEFAULT_IMAGE_PTS = [
  { x: 0.25, y: 0.45 },
  { x: 0.75, y: 0.45 },
  { x: 0.90, y: 0.90 },
  { x: 0.10, y: 0.90 },
];

const DEFAULT_WORLD_PTS = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 15 },
  { x: 0, y: 15 },
];

export default function CameraConfigPage() {
  const {
    cameras,
    videoJobs,
    backendConnected,
    addCamera,
    updateCamera,
    deleteCamera,
    saveCameraZones,
    saveCameraCalibration,
    resetDemoCameras,
    preferences,
  } = useAppData();

  const [selectedCameraId, setSelectedCameraId] = useState(cameras[0]?.id || null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingCamera, setEditingCamera] = useState(null);
  const [inspectCamera, setInspectCamera] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Per-camera calibration state
  const [calEnabled, setCalEnabled] = useState(false);
  const [calMethod, setCalMethod] = useState('pixels_per_meter');
  const [calPpm, setCalPpm] = useState('25');
  const [calImgPts, setCalImgPts] = useState(DEFAULT_IMAGE_PTS);
  const [calWorldPts, setCalWorldPts] = useState(DEFAULT_WORLD_PTS);
  const [calFocal, setCalFocal] = useState('');
  const [calNotes, setCalNotes] = useState('');
  const [calMsg, setCalMsg] = useState('');
  const [calErr, setCalErr] = useState('');

  useEffect(() => {
    if (cameras.length === 0) {
      setSelectedCameraId(null);
      return;
    }
    if (!cameras.some((c) => c.id === selectedCameraId)) {
      setSelectedCameraId(cameras[0].id);
    }
  }, [cameras, selectedCameraId]);

  const activeZoneCamera =
    cameras.find((c) => c.id === selectedCameraId) || cameras[0] || null;

  useEffect(() => {
    const cal = activeZoneCamera?.calibration || {};
    setCalEnabled(Boolean(cal.enabled));
    setCalMethod(cal.method && cal.method !== 'none' ? cal.method : 'pixels_per_meter');
    setCalPpm(cal.pixels_per_meter ? String(cal.pixels_per_meter) : '25');
    setCalImgPts(
      Array.isArray(cal.image_points) && cal.image_points.length === 4
        ? cal.image_points
        : DEFAULT_IMAGE_PTS
    );
    setCalWorldPts(
      Array.isArray(cal.world_points_m) && cal.world_points_m.length === 4
        ? cal.world_points_m
        : DEFAULT_WORLD_PTS
    );
    setCalFocal(cal.focal_length_px ? String(cal.focal_length_px) : '');
    setCalNotes(cal.notes || '');
    setCalMsg('');
    setCalErr('');
  }, [activeZoneCamera?.id]);

  const handleOpenAdd = () => {
    setEditingCamera(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (camera) => {
    setEditingCamera(camera);
    setFormOpen(true);
  };

  const handleFormSubmit = async (payload) => {
    if (editingCamera) {
      await updateCamera(editingCamera.id, payload);
    } else {
      const created = await addCamera(payload);
      setSelectedCameraId(created.id);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteCamera(deleteTarget.id);
      if (selectedCameraId === deleteTarget.id) {
        const next = cameras.find((c) => c.id !== deleteTarget.id);
        setSelectedCameraId(next?.id || null);
      }
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(
        err?.response?.data?.detail || err?.message || 'Unable to delete camera.'
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleSaveCalibration = async (e) => {
    e.preventDefault();
    if (!activeZoneCamera) return;
    setCalMsg('');
    setCalErr('');

    const ppmVal = Number(calPpm);
    if (calEnabled && calMethod === 'pixels_per_meter' && (!Number.isFinite(ppmVal) || ppmVal <= 0)) {
      setCalErr('Pixels-per-meter must be a positive number.');
      return;
    }

    const parsedImgPts = calImgPts.map((p) => ({ x: Number(p.x), y: Number(p.y) }));
    const parsedWorldPts = calWorldPts.map((p) => ({ x: Number(p.x), y: Number(p.y) }));
    if (calEnabled && calMethod === 'homography_4pt') {
      const badImg = parsedImgPts.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y));
      const badWorld = parsedWorldPts.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y));
      if (badImg || badWorld) {
        setCalErr('All 4 normalized image points and 4 ground-plane meter points must be numeric.');
        return;
      }
    }

    const payload = {
      enabled: calEnabled,
      method: calEnabled ? calMethod : 'none',
      pixels_per_meter: calEnabled && calMethod === 'pixels_per_meter' ? ppmVal : null,
      image_points: calEnabled && calMethod === 'homography_4pt' ? parsedImgPts : [],
      world_points_m: calEnabled && calMethod === 'homography_4pt' ? parsedWorldPts : [],
      focal_length_px: calFocal ? Number(calFocal) : null,
      notes: calNotes.trim(),
    };

    try {
      await saveCameraCalibration(activeZoneCamera.id, payload);
      setCalMsg(
        backendConnected
          ? `Calibration saved to SQLite for ${activeZoneCamera.id}.`
          : `Calibration saved locally for ${activeZoneCamera.id}.`
      );
    } catch (err) {
      setCalErr(
        err?.response?.data?.detail || err?.message || 'Failed to save camera calibration.'
      );
    }
  };

  return (
    <div className="space-y-6">
      {preferences.showDemoBanners && (
        <DemoNoticeBanner
          title={
            backendConnected
              ? 'CAMERA REGISTRY, ZONES & CALIBRATION'
              : 'CAMERA REGISTRY & POLYGON ZONE EDITOR (OFFLINE)'
          }
          message={
            backendConnected
              ? 'Cameras, normalized polygon zones, counting lines, and optional calibration parameters are persisted in SQLite and applied directly during video AI processing.'
              : 'FastAPI is offline. Camera additions and zone geometries are stored locally in browser state.'
          }
          rightSlot={
            backendConnected ? (
              <Badge variant="low" className="font-mono text-[10px]">
                SQLITE LIVE
              </Badge>
            ) : (
              <DemoBadge />
            )
          }
        />
      )}

      {/* Camera Management Section */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <CardTitle>Intersection Camera Registry</CardTitle>
              {backendConnected ? (
                <Badge variant="low" className="font-mono text-[10px]">
                  SQLITE
                </Badge>
              ) : (
                <DemoBadge label="LOCAL STATE" />
              )}
            </div>
            <CardDescription>
              {backendConnected
                ? 'Manage registered SQLite cameras and select a node for zones, counting lines, and calibration'
                : 'Manage sample camera definitions and select a node for polygon zone calibration'}
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!backendConnected && (
              <Button type="button" variant="outline" size="sm" onClick={resetDemoCameras}>
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Demo Cameras
              </Button>
            )}
            <Button type="button" size="sm" onClick={handleOpenAdd}>
              <Plus className="h-3.5 w-3.5" />
              Add Camera
            </Button>
          </div>
        </CardHeader>

        <CardContent>
          {cameras.length === 0 ? (
            <EmptyState
              title="No cameras configured"
              description={
                backendConnected
                  ? 'Click Add Camera to register your first intersection camera in SQLite (or upload standalone videos without a camera).'
                  : 'Add a prototype camera record or restore the sample Bengaluru demonstration registry.'
              }
              actionLabel={backendConnected ? 'Add Camera' : 'Restore Demo Cameras'}
              onAction={backendConnected ? handleOpenAdd : resetDemoCameras}
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {cameras.map((cam) => {
                const isSelectedForZones = activeZoneCamera?.id === cam.id;
                return (
                  <div
                    key={cam.id}
                    className={`flex flex-col justify-between rounded-xl border p-4 transition-colors ${
                      isSelectedForZones
                        ? 'border-blue-500/70 bg-blue-600/10'
                        : 'border-slate-800 bg-[#0B1220] hover:border-slate-700'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <Camera className="h-4 w-4 shrink-0 text-cyan-400" />
                            <span className="font-mono text-xs font-bold text-cyan-300">
                              {cam.id}
                            </span>
                          </div>
                          <h4 className="mt-1 truncate text-sm font-semibold text-white">
                            {cam.name}
                          </h4>
                        </div>
                        <CameraStatusBadge status={cam.status} />
                      </div>

                      <div className="mt-2.5 space-y-1 text-xs text-slate-400">
                        <p className="truncate text-slate-300">{cam.intersection}</p>
                        <p className="flex items-center gap-1 truncate">
                          <MapPin className="h-3 w-3 shrink-0 text-slate-500" />
                          {cam.gpsAvailable !== false && cam.latitude != null && cam.longitude != null
                            ? `${Number(cam.latitude).toFixed(4)}, ${Number(cam.longitude).toFixed(4)}`
                            : 'GPS Location Pending'}
                        </p>
                        <p className="font-mono text-[11px] text-slate-400">
                          {cam.recordedEvents ?? 0} incident(s) &bull; {cam.videosProcessed ?? 0} video(s)
                        </p>
                        <p className="line-clamp-2 text-[11px] text-slate-500">
                          {cam.description || 'No description provided.'}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                      <div className="flex items-center gap-2">
                        <RiskBadge level={cam.highestRiskLevel || cam.latestRiskLevel} />
                        <span className="font-mono text-[11px] text-slate-400">
                          {cam.zones?.length || 0} zone(s)
                        </span>
                      </div>

                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant={isSelectedForZones ? 'cyan' : 'ghost'}
                          onClick={() => setSelectedCameraId(cam.id)}
                        >
                          Zones
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={() => setInspectCamera(cam)}
                          aria-label={`View ${cam.id} details`}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={() => handleOpenEdit(cam)}
                          aria-label={`Edit ${cam.id}`}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="text-red-400 hover:bg-red-500/15 hover:text-red-300"
                          onClick={() => {
                            setDeleteError('');
                            setDeleteTarget(cam);
                          }}
                          aria-label={`Delete ${cam.id}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Interactive Polygon Zone & Counting Line Configuration */}
      {activeZoneCamera && (
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>
                  Camera Zone &amp; Counting Line Calibration — {activeZoneCamera.name}
                </CardTitle>
                <CardDescription>
                  Define normalized (0–1) Pedestrian Crossing, Vehicle Lane, Conflict, Restricted,
                  Warning zones and 2-point Virtual Counting Lines
                </CardDescription>
              </div>
              <span className="font-mono text-xs text-cyan-300">
                Active Node: {activeZoneCamera.id}
              </span>
            </div>
          </CardHeader>
          <CardContent>
            <PolygonZoneEditor
              camera={activeZoneCamera}
              onSaveZones={saveCameraZones}
              isLiveBackend={backendConnected}
            />
          </CardContent>
        </Card>
      )}

      {/* Per-Camera Optional Real-World Calibration */}
      {activeZoneCamera && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Ruler className="h-4 w-4 text-cyan-400" />
                <CardTitle>
                  Camera Ground-Plane Calibration (Optional) — {activeZoneCamera.id}
                </CardTitle>
              </div>
              <Badge variant={calEnabled ? 'low' : 'neutral'} className="font-mono text-[10px]">
                {calEnabled ? 'CALIBRATED MODE' : 'UNCALIBRATED (IMAGE PIXELS)'}
              </Badge>
            </div>
            <CardDescription>
              Without calibration, CROSSGUARD AI reports distances in pixels (px) and velocities in
              px/s. Enable calibration only when you have measured road scale or homography points.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveCalibration} className="space-y-4">
              <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0B1220] p-3.5">
                <div>
                  <Label className="text-xs text-slate-100">
                    Enable Metric Calibration (meters &amp; km/h)
                  </Label>
                  <p className="text-[11px] text-slate-400">
                    Leave disabled unless camera scale has been physically measured on-site.
                  </p>
                </div>
                <Switch checked={calEnabled} onCheckedChange={setCalEnabled} />
              </div>

              {calEnabled && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label>Calibration Method</Label>
                      <Select value={calMethod} onValueChange={setCalMethod}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="pixels_per_meter">Uniform Pixels / Meter</SelectItem>
                          <SelectItem value="homography_4pt">4-Point Planar Homography</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {calMethod === 'pixels_per_meter' && (
                      <div className="space-y-1.5">
                        <Label htmlFor="cal-ppm">Pixels per Meter (px/m)</Label>
                        <Input
                          id="cal-ppm"
                          type="number"
                          step="0.1"
                          min="1"
                          value={calPpm}
                          onChange={(e) => setCalPpm(e.target.value)}
                        />
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <Label htmlFor="cal-focal">Focal Length (px, optional)</Label>
                      <Input
                        id="cal-focal"
                        type="number"
                        step="any"
                        placeholder="e.g., 850"
                        value={calFocal}
                        onChange={(e) => setCalFocal(e.target.value)}
                      />
                    </div>
                  </div>

                  {calMethod === 'homography_4pt' && (
                    <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-800 bg-[#0B1220] p-3.5 md:grid-cols-2">
                      <div className="space-y-2">
                        <Label className="text-xs text-cyan-300">
                          4 Image Reference Points (Normalized 0.0–1.0)
                        </Label>
                        {calImgPts.map((pt, idx) => (
                          <div key={`img-pt-${idx}`} className="grid grid-cols-3 items-center gap-2 text-xs">
                            <span className="font-mono text-slate-400">Point {idx + 1}</span>
                            <Input
                              type="number"
                              step="0.01"
                              value={pt.x}
                              onChange={(e) =>
                                setCalImgPts((prev) =>
                                  prev.map((p, i) => (i === idx ? { ...p, x: e.target.value } : p))
                                )
                              }
                              aria-label={`Image point ${idx + 1} X`}
                            />
                            <Input
                              type="number"
                              step="0.01"
                              value={pt.y}
                              onChange={(e) =>
                                setCalImgPts((prev) =>
                                  prev.map((p, i) => (i === idx ? { ...p, y: e.target.value } : p))
                                )
                              }
                              aria-label={`Image point ${idx + 1} Y`}
                            />
                          </div>
                        ))}
                      </div>

                      <div className="space-y-2">
                        <Label className="text-xs text-emerald-300">
                          4 Ground-Plane Coordinates (Meters)
                        </Label>
                        {calWorldPts.map((pt, idx) => (
                          <div key={`w-pt-${idx}`} className="grid grid-cols-3 items-center gap-2 text-xs">
                            <span className="font-mono text-slate-400">Ground {idx + 1}</span>
                            <Input
                              type="number"
                              step="0.1"
                              value={pt.x}
                              onChange={(e) =>
                                setCalWorldPts((prev) =>
                                  prev.map((p, i) => (i === idx ? { ...p, x: e.target.value } : p))
                                )
                              }
                              aria-label={`World point ${idx + 1} X meters`}
                            />
                            <Input
                              type="number"
                              step="0.1"
                              value={pt.y}
                              onChange={(e) =>
                                setCalWorldPts((prev) =>
                                  prev.map((p, i) => (i === idx ? { ...p, y: e.target.value } : p))
                                )
                              }
                              aria-label={`World point ${idx + 1} Y meters`}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="cal-notes">Calibration Notes</Label>
                <Input
                  id="cal-notes"
                  placeholder="Reference crosswalk width, camera height, or site survey date..."
                  value={calNotes}
                  onChange={(e) => setCalNotes(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" size="sm">
                  Save Calibration
                </Button>
                {calMsg && <span className="text-xs text-cyan-300">{calMsg}</span>}
                {calErr && <span className="text-xs text-red-400">{calErr}</span>}
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Associated Video Processing History & Metrics for Selected Camera */}
      {backendConnected && activeZoneCamera && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle>
                  Camera History &amp; Risk Metrics — {activeZoneCamera.name} ({activeZoneCamera.id})
                </CardTitle>
                <CardDescription>
                  {activeZoneCamera.recordedEvents ?? 0} SQLite incident(s) &bull; Highest risk:{' '}
                  {activeZoneCamera.highestRiskLevel || activeZoneCamera.latestRiskLevel || 'LOW'}
                </CardDescription>
              </div>
              <Badge variant="low" className="font-mono text-[10px]">
                SQLITE
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            {videoJobs.filter((j) => j.camera_id === activeZoneCamera.id).length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-400">
                No videos have been processed for camera {activeZoneCamera.id} yet.
              </p>
            ) : (
              <div className="space-y-2">
                {videoJobs
                  .filter((j) => j.camera_id === activeZoneCamera.id)
                  .map((job) => (
                    <div
                      key={job.video_id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#0B1220] px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-mono font-semibold text-cyan-300">
                          {job.video_id} &mdash; {job.original_filename}
                        </p>
                        <p className="font-mono text-[11px] text-slate-400">
                          Status: {job.status} &bull; Unique IDs: {job.summary?.unique_track_ids ?? 0} &bull;
                          Incidents: {job.summary?.incidents_created ?? 0}
                        </p>
                      </div>
                      <Badge
                        variant={job.status === 'COMPLETED' ? 'low' : job.status === 'FAILED' ? 'high' : 'neutral'}
                        className="font-mono text-[10px]"
                      >
                        {job.status}
                      </Badge>
                    </div>
                  ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Add / Edit Dialog */}
      <CameraFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        initialCamera={editingCamera}
        onSubmit={handleFormSubmit}
        isLiveBackend={backendConnected}
      />

      {/* Delete Confirmation Modal */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && !deleting && setDeleteTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Camera Deletion</DialogTitle>
            <DialogDescription>
              Are you sure you want to remove camera{' '}
              <span className="font-mono text-white">{deleteTarget?.id}</span> (
              {deleteTarget?.name})? Associated incident records will remain with an unassigned
              camera link.
            </DialogDescription>
          </DialogHeader>
          {deleteError ? (
            <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-2.5 text-xs text-red-300">
              {deleteError}
            </div>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={deleting}
            >
              {deleting ? 'Deleting...' : 'Delete Camera'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Inspect Camera Details Modal */}
      <Dialog
        open={Boolean(inspectCamera)}
        onOpenChange={(open) => !open && setInspectCamera(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{inspectCamera?.name}</DialogTitle>
            <DialogDescription>{inspectCamera?.id} — Camera Metadata</DialogDescription>
          </DialogHeader>
          {inspectCamera && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3">
                  <p className="text-slate-400">Intersection</p>
                  <p className="mt-1 font-medium text-white">{inspectCamera.intersection}</p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3">
                  <p className="text-slate-400">Location</p>
                  <p className="mt-1 font-medium text-white">{inspectCamera.location}</p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3">
                  <p className="text-slate-400">Coordinates</p>
                  <p className="mt-1 font-mono text-cyan-300">
                    {inspectCamera.gpsAvailable !== false &&
                    inspectCamera.latitude != null &&
                    inspectCamera.longitude != null
                      ? `${inspectCamera.latitude}, ${inspectCamera.longitude}`
                      : 'Location Pending (No GPS set)'}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3">
                  <p className="text-slate-400">Zones &amp; Calibration</p>
                  <p className="mt-1 font-mono text-white">
                    {inspectCamera.zones?.length || 0} zone(s) &bull;{' '}
                    {inspectCamera.calibration?.enabled ? 'Calibrated' : 'Uncalibrated'}
                  </p>
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3">
                <p className="text-slate-400">Description</p>
                <p className="mt-1 leading-relaxed text-slate-200">
                  {inspectCamera.description || 'No description provided.'}
                </p>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
