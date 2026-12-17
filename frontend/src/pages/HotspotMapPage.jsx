import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Camera, Layers, Locate, MapPin, RefreshCw } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/common/ui/Card';
import { Badge } from '@/components/common/ui/Badge';
import { Button } from '@/components/common/ui/Button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/ui/Select';
import {
  CameraStatusBadge,
  DemoBadge,
  RiskBadge,
} from '@/components/common/StatusBadges';
import { DemoNoticeBanner, EmptyState } from '@/components/common/FeedbackStates';
import { IntersectionMap } from '@/components/maps/IntersectionMap';
import { useAppData } from '@/hooks/useAppData';

const RISK_FILTERS = ['ALL', 'HIGH', 'MEDIUM', 'LOW'];

export default function HotspotMapPage() {
  const {
    cameras,
    events,
    hotspotStats,
    backendConnected,
    isSyncing,
    refreshAllFromBackend,
    preferences,
  } = useAppData();

  const [riskFilter, setRiskFilter] = useState('ALL');
  const [cameraFilter, setCameraFilter] = useState('ALL');
  const [showHotspotZones, setShowHotspotZones] = useState(true);
  const [selectedCameraId, setSelectedCameraId] = useState(cameras[0]?.id || null);
  const [fitTrigger, setFitTrigger] = useState(0);
  const [userLocation, setUserLocation] = useState(null);
  const [geoStatus, setGeoStatus] = useState('');

  const enrichedCameras = useMemo(() => {
    if (!backendConnected || !hotspotStats?.cameras) {
      return cameras;
    }
    const statsById = new Map(hotspotStats.cameras.map((s) => [s.camera_id, s]));
    return cameras.map((cam) => {
      const st = statsById.get(cam.id);
      if (!st) return cam;
      const risk = st.high_risk > 0 ? 'HIGH' : st.medium_risk > 0 ? 'MEDIUM' : 'LOW';
      return {
        ...cam,
        gpsAvailable: st.gps_available,
        recordedEvents: st.total_incidents,
        highRiskCount: st.high_risk,
        mediumRiskCount: st.medium_risk,
        lowRiskCount: st.low_risk,
        latestRiskLevel: risk,
      };
    });
  }, [cameras, hotspotStats, backendConnected]);

  const filteredCameras = useMemo(() => {
    return enrichedCameras.filter((cam) => {
      if (riskFilter !== 'ALL' && cam.latestRiskLevel !== riskFilter) return false;
      if (cameraFilter !== 'ALL' && cam.id !== cameraFilter) return false;
      return true;
    });
  }, [enrichedCameras, riskFilter, cameraFilter]);

  const mappedCameras = useMemo(
    () =>
      filteredCameras.filter(
        (c) => c.gpsAvailable !== false && c.latitude != null && c.longitude != null
      ),
    [filteredCameras]
  );

  const pendingGpsCameras = useMemo(
    () =>
      filteredCameras.filter(
        (c) => c.gpsAvailable === false || c.latitude == null || c.longitude == null
      ),
    [filteredCameras]
  );

  const filteredHotspotZones = useMemo(() => {
    const zones = hotspotStats?.hotspot_zones || [];
    return zones.filter((z) => {
      if (riskFilter !== 'ALL' && z.risk_level !== riskFilter) return false;
      if (cameraFilter !== 'ALL' && !(z.camera_ids || []).includes(cameraFilter)) return false;
      return true;
    });
  }, [hotspotStats, riskFilter, cameraFilter]);

  useEffect(() => {
    if (mappedCameras.length === 0) {
      setSelectedCameraId(null);
      return;
    }
    const stillExists = mappedCameras.some((c) => c.id === selectedCameraId);
    if (!stillExists) {
      setSelectedCameraId(mappedCameras[0].id);
    }
  }, [mappedCameras, selectedCameraId]);

  const selectedCamera =
    mappedCameras.find((cam) => cam.id === selectedCameraId) || mappedCameras[0] || null;

  const unassignedIncidentCount = useMemo(() => {
    if (!backendConnected) return 0;
    if (typeof hotspotStats?.unassigned_incidents === 'number') {
      return hotspotStats.unassigned_incidents;
    }
    return events.filter((e) => !e.isDemo && (!e.cameraId || e.cameraId === 'UNASSIGNED')).length;
  }, [events, hotspotStats, backendConnected]);

  const handleRequestUserLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoStatus('Browser geolocation API is unavailable in this browser.');
      return;
    }
    setGeoStatus('Requesting browser location permission...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setGeoStatus(
          `Your location plotted (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}). Camera positions remain strictly SQLite coordinates.`
        );
      },
      (err) => {
        setGeoStatus(
          `Location permission denied or unavailable (${err.message}). Only saved SQLite camera coordinates are displayed.`
        );
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  return (
    <div className="space-y-6">
      {preferences.showDemoBanners && (
        <DemoNoticeBanner
          title={backendConnected ? 'SQLITE HOTSPOT MAP & PROXIMITY CLUSTERS' : 'SAMPLE BENGALURU MAP NODES'}
          message={
            backendConnected
              ? 'Camera markers and high-impact proximity clusters come strictly from SQLite coordinates and stored incidents. Cameras without GPS show as location pending.'
              : 'Camera coordinates shown on OpenStreetMap are explicitly labelled sample demonstration locations in Bengaluru, not live deployments.'
          }
          rightSlot={
            backendConnected ? (
              <Badge variant="low" className="font-mono text-[10px]">
                SQLITE LIVE
              </Badge>
            ) : (
              <DemoBadge label="OSM + LEAFLET" />
            )
          }
        />
      )}

      {backendConnected && unassignedIncidentCount > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <span>
            {unassignedIncidentCount} SQLite incident(s) came from standalone video uploads without
            an assigned camera, so they have no geographical coordinates and are excluded from map
            hotspots. Select a registered camera before processing to map future incidents.
          </span>
        </div>
      )}

      {/* Filter & Controls Strip */}
      <Card>
        <CardContent className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-medium text-slate-400">Risk:</span>
            {RISK_FILTERS.map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => setRiskFilter(level)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  riskFilter === level
                    ? 'border-blue-500 bg-blue-600 text-white'
                    : 'border-slate-700/80 bg-[#0B1220] text-slate-300 hover:text-white'
                }`}
              >
                {level === 'ALL' ? 'All Levels' : `${level}`}
              </button>
            ))}

            <div className="w-48 pl-1">
              <Select value={cameraFilter} onValueChange={setCameraFilter}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder="All Cameras" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Cameras</SelectItem>
                  {enrichedCameras.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.id} — {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-red-500" /> High
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Medium
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Low
            </span>

            {backendConnected && (
              <Button
                type="button"
                variant={showHotspotZones ? 'cyan' : 'outline'}
                size="sm"
                onClick={() => setShowHotspotZones((v) => !v)}
              >
                <Layers className="h-3.5 w-3.5" />
                Zones ({filteredHotspotZones.length})
              </Button>
            )}

            <Button type="button" variant="outline" size="sm" onClick={handleRequestUserLocation}>
              <Locate className="h-3.5 w-3.5 text-cyan-400" />
              Locate Me
            </Button>

            {backendConnected && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={refreshAllFromBackend}
                disabled={isSyncing}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {geoStatus && (
        <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-2.5 text-xs text-cyan-200">
          {geoStatus}
        </div>
      )}

      {/* Map + Sidebar */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle>Intersection Risk Hotspot Map</CardTitle>
                  {backendConnected ? (
                    <Badge variant="low" className="font-mono text-[10px]">
                      SQLITE
                    </Badge>
                  ) : (
                    <DemoBadge label="SAMPLE LOCATIONS" />
                  )}
                </div>
                <CardDescription>
                  Click markers or proximity clusters to inspect incident counts and coordinates
                </CardDescription>
              </div>
              <span className="font-mono text-xs text-slate-400">
                {mappedCameras.length} mapped &bull; {pendingGpsCameras.length} GPS pending
              </span>
            </CardHeader>
            <CardContent>
              {mappedCameras.length === 0 ? (
                <EmptyState
                  title="No mappable cameras match this filter"
                  description={
                    pendingGpsCameras.length > 0
                      ? 'Matching cameras have GPS coordinates marked as pending. Edit coordinates in Camera Configuration to display them on the map.'
                      : 'Add cameras with valid latitude/longitude in Camera Configuration or reset filters.'
                  }
                  actionLabel={riskFilter !== 'ALL' || cameraFilter !== 'ALL' ? 'Reset Filters' : undefined}
                  onAction={
                    riskFilter !== 'ALL' || cameraFilter !== 'ALL'
                      ? () => {
                          setRiskFilter('ALL');
                          setCameraFilter('ALL');
                        }
                      : undefined
                  }
                />
              ) : (
                <IntersectionMap
                  cameras={mappedCameras}
                  hotspotZones={filteredHotspotZones}
                  showHotspotZones={showHotspotZones && backendConnected}
                  selectedCamera={selectedCamera}
                  onSelectCamera={(cam) => setSelectedCameraId(cam.id)}
                  userLocation={userLocation}
                  isLive={backendConnected}
                  fitTrigger={fitTrigger}
                  onRequestFitAll={() => setFitTrigger((n) => n + 1)}
                />
              )}
            </CardContent>
          </Card>
        </div>

        {/* Registered Nodes + High-Impact Clusters */}
        <div className="space-y-4 xl:col-span-4">
          <Card>
            <CardHeader>
              <CardTitle>{backendConnected ? 'Registered Cameras' : 'Sample Camera Nodes'}</CardTitle>
              <CardDescription>
                {backendConnected
                  ? 'SQLite cameras with coordinate & incident status'
                  : 'Bengaluru demonstration intersections'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 max-h-[380px] overflow-y-auto">
              {filteredCameras.length === 0 ? (
                <p className="text-xs text-slate-400">No cameras found.</p>
              ) : (
                filteredCameras.map((cam) => {
                  const active = selectedCamera?.id === cam.id;
                  const hasGps = cam.gpsAvailable !== false && cam.latitude != null && cam.longitude != null;
                  return (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => hasGps && setSelectedCameraId(cam.id)}
                      className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                        active
                          ? 'border-blue-500/60 bg-blue-600/15'
                          : 'border-slate-800 bg-[#0B1220] hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <Camera className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                            <span className="font-mono text-xs font-semibold text-cyan-300">
                              {cam.id}
                            </span>
                          </div>
                          <p className="mt-1 truncate text-xs font-semibold text-white">
                            {cam.name}
                          </p>
                        </div>
                        <RiskBadge level={cam.latestRiskLevel} />
                      </div>

                      <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-400">
                        <MapPin className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          {cam.intersection || cam.location}{' '}
                          {!hasGps ? '• (Location Pending)' : ''}
                        </span>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between border-t border-slate-800/80 pt-2 text-[11px]">
                        <CameraStatusBadge status={cam.status} />
                        <span className="font-mono text-slate-300">
                          {cam.recordedEvents} events {backendConnected ? '(SQLite)' : '(Demo)'}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </CardContent>
          </Card>

          {backendConnected && (
            <Card>
              <CardHeader>
                <CardTitle>High-Impact Proximity Zones</CardTitle>
                <CardDescription>
                  Clusters aggregated across nearby mapped cameras (~550m radius)
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 max-h-[220px] overflow-y-auto text-xs">
                {filteredHotspotZones.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-800 p-3 text-center text-slate-400">
                    No geographical incident clusters match this filter yet.
                  </p>
                ) : (
                  filteredHotspotZones.map((zone) => (
                    <div
                      key={zone.zone_id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0B1220] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-200">{zone.label}</p>
                        <p className="font-mono text-[10px] text-slate-400">
                          {zone.total_incidents} incidents &bull; Cameras: {zone.camera_ids?.join(', ')}
                        </p>
                      </div>
                      <RiskBadge level={zone.risk_level} />
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
