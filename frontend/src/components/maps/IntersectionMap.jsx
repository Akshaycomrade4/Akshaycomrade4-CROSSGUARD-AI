import React, { useEffect } from 'react';
import { Circle, CircleMarker, MapContainer, Popup, TileLayer, useMap } from 'react-leaflet';
import { LocateFixed } from 'lucide-react';
import { appConfig } from '@/config/appConfig';
import { CameraStatusBadge, RiskBadge } from '@/components/common/StatusBadges';

function riskColor(level) {
  const normalized = String(level || '').toUpperCase();
  if (normalized === 'HIGH') return '#EF4444';
  if (normalized === 'MEDIUM') return '#F59E0B';
  return '#22C55E';
}

function isValidGeoPoint(c) {
  return (
    c &&
    c.gpsAvailable !== false &&
    c.latitude !== null &&
    c.latitude !== undefined &&
    c.longitude !== null &&
    c.longitude !== undefined &&
    Number.isFinite(Number(c.latitude)) &&
    Number.isFinite(Number(c.longitude))
  );
}

function MapViewportController({ cameras, hotspotZones, focusCamera, userLocation, fitTrigger }) {
  const map = useMap();

  useEffect(() => {
    const valid = cameras.filter(isValidGeoPoint);
    const pts = valid.map((c) => [Number(c.latitude), Number(c.longitude)]);
    for (const z of hotspotZones || []) {
      if (Number.isFinite(Number(z.center_lat)) && Number.isFinite(Number(z.center_lng))) {
        pts.push([Number(z.center_lat), Number(z.center_lng)]);
      }
    }
    if (pts.length === 1) {
      map.setView(pts[0], 14);
    } else if (pts.length > 1) {
      map.fitBounds(pts, { padding: [45, 45], maxZoom: 14 });
    }
  }, [cameras.length, hotspotZones?.length, fitTrigger, map]);

  useEffect(() => {
    if (isValidGeoPoint(focusCamera)) {
      map.flyTo([Number(focusCamera.latitude), Number(focusCamera.longitude)], 14, {
        duration: 0.65,
      });
    }
  }, [focusCamera, map]);

  useEffect(() => {
    if (userLocation && Number.isFinite(userLocation.lat) && Number.isFinite(userLocation.lng)) {
      map.flyTo([userLocation.lat, userLocation.lng], 14, { duration: 0.65 });
    }
  }, [userLocation, map]);

  return null;
}

export function IntersectionMap({
  cameras = [],
  hotspotZones = [],
  showHotspotZones = true,
  selectedCamera,
  onSelectCamera,
  userLocation = null,
  isLive = false,
  fitTrigger = 0,
  onRequestFitAll,
}) {
  const geoCameras = cameras.filter(isValidGeoPoint);

  return (
    <div className="relative h-[480px] w-full overflow-hidden rounded-xl border border-slate-800 bg-[#0B1220] lg:h-[560px]">
      {onRequestFitAll && geoCameras.length > 0 && (
        <button
          type="button"
          onClick={onRequestFitAll}
          className="absolute right-3 top-3 z-[400] inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#111C2E]/95 px-2.5 py-1.5 text-xs font-medium text-slate-200 shadow-lg hover:border-cyan-500/60 hover:text-white"
          title="Fit all camera markers"
        >
          <LocateFixed className="h-3.5 w-3.5 text-cyan-400" />
          Fit All
        </button>
      )}

      <MapContainer
        center={appConfig.mapConfig.defaultCenter}
        zoom={appConfig.mapConfig.defaultZoom}
        zoomControl
        scrollWheelZoom
        className="h-full w-full z-0"
      >
        <TileLayer
          url={appConfig.mapConfig.tileUrl}
          attribution={appConfig.mapConfig.attribution}
        />

        <MapViewportController
          cameras={geoCameras}
          hotspotZones={showHotspotZones ? hotspotZones : []}
          focusCamera={selectedCamera}
          userLocation={userLocation}
          fitTrigger={fitTrigger}
        />

        {/* Geographical Proximity High-Impact Hotspot Zones */}
        {showHotspotZones &&
          hotspotZones.map((zone) => {
            const color = riskColor(zone.risk_level);
            return (
              <Circle
                key={zone.zone_id}
                center={[Number(zone.center_lat), Number(zone.center_lng)]}
                radius={Math.max(150, Number(zone.radius_m) || 220)}
                pathOptions={{
                  color,
                  weight: 1.8,
                  fillColor: color,
                  fillOpacity: zone.risk_level === 'HIGH' ? 0.24 : 0.16,
                }}
              >
                <Popup>
                  <div className="min-w-[230px] space-y-2 text-xs">
                    <div className="border-b border-slate-700/70 pb-1.5">
                      <p className="font-mono text-[11px] text-cyan-300">
                        HOTSPOT {zone.zone_id}
                      </p>
                      <p className="font-semibold text-white">{zone.label}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">Zone Risk:</span>
                      <RiskBadge level={zone.risk_level} />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">Aggregated Incidents:</span>
                      <span className="font-mono font-semibold text-white">
                        {zone.total_incidents}
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded bg-[#0B1220] px-2 py-1 font-mono text-[10px]">
                      <span className="text-red-400">H:{zone.high_risk}</span>
                      <span className="text-amber-300">M:{zone.medium_risk}</span>
                      <span className="text-emerald-400">L:{zone.low_risk}</span>
                    </div>
                    <p className="text-[10px] text-slate-400">
                      Cameras: {zone.camera_ids?.join(', ')} (~{Math.round(zone.radius_m)}m cluster)
                    </p>
                  </div>
                </Popup>
              </Circle>
            );
          })}

        {/* Registered Cameras */}
        {geoCameras.map((cam) => {
          const lat = Number(cam.latitude);
          const lng = Number(cam.longitude);
          const color = riskColor(cam.latestRiskLevel);
          const isOnline = cam.status === 'ONLINE';
          const isSelected = selectedCamera?.id === cam.id;

          return (
            <CircleMarker
              key={cam.id}
              center={[lat, lng]}
              radius={isSelected ? 13 : 10}
              pathOptions={{
                color: isOnline ? '#F8FAFC' : '#94A3B8',
                weight: isSelected ? 3 : 2,
                dashArray: isOnline ? undefined : '4 3',
                fillColor: color,
                fillOpacity: isOnline ? 0.9 : 0.5,
              }}
              eventHandlers={{
                click: () => onSelectCamera?.(cam),
              }}
            >
              <Popup>
                <div className="min-w-[240px] space-y-2 text-xs">
                  <div className="border-b border-slate-700/70 pb-1.5">
                    <p className="font-mono text-[11px] text-cyan-300">{cam.id}</p>
                    <p className="font-semibold text-white">{cam.name}</p>
                    <p className="text-[11px] text-slate-400">
                      {cam.intersection || cam.location}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Status:</span>
                    <CameraStatusBadge status={cam.status} />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Risk Level:</span>
                    <RiskBadge level={cam.latestRiskLevel} />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Recorded Incidents:</span>
                    <span className="font-mono font-semibold text-white">
                      {cam.recordedEvents} {isLive ? '(SQLite)' : '(Demo)'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-slate-400">
                    <span>Saved Coords:</span>
                    <span>
                      {lat.toFixed(4)}, {lng.toFixed(4)}
                    </span>
                  </div>

                  {isLive ? (
                    <div className="flex items-center justify-between rounded bg-[#0B1220] px-2 py-1 font-mono text-[10px]">
                      <span className="text-red-400">HIGH: {cam.highRiskCount ?? 0}</span>
                      <span className="text-amber-300">MED: {cam.mediumRiskCount ?? 0}</span>
                      <span className="text-emerald-400">LOW: {cam.lowRiskCount ?? 0}</span>
                    </div>
                  ) : (
                    <p className="rounded bg-[#0B1220] px-2 py-1 text-[10px] text-slate-400">
                      Sample Bengaluru demonstration coordinates — not a real installation.
                    </p>
                  )}
                </div>
              </Popup>
            </CircleMarker>
          );
        })}

        {/* Opt-in Browser Geolocation Marker (never used as camera coordinates) */}
        {userLocation && (
          <CircleMarker
            center={[userLocation.lat, userLocation.lng]}
            radius={8}
            pathOptions={{
              color: '#FFFFFF',
              weight: 2.5,
              fillColor: '#0EA5E9',
              fillOpacity: 0.95,
            }}
          >
            <Popup>
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-cyan-300">Your Browser Location</p>
                <p className="font-mono text-[10px] text-slate-300">
                  {userLocation.lat.toFixed(5)}, {userLocation.lng.toFixed(5)}
                </p>
                <p className="text-[10px] text-slate-400">
                  Granted via browser geolocation. Separate from registered cameras.
                </p>
              </div>
            </Popup>
          </CircleMarker>
        )}
      </MapContainer>
    </div>
  );
}
