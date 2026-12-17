import React, { useEffect, useRef } from 'react';

export const CLASS_PALETTE = {
  car: { stroke: '#22C55E', fill: 'rgba(34, 197, 94, 0.12)', pillBg: '#052E16', label: 'CAR' },
  motorcycle: { stroke: '#F97316', fill: 'rgba(249, 115, 22, 0.14)', pillBg: '#431407', label: 'MOTORCYCLE' },
  bus: { stroke: '#3B82F6', fill: 'rgba(59, 130, 246, 0.13)', pillBg: '#172554', label: 'BUS' },
  truck: { stroke: '#A855F7', fill: 'rgba(168, 85, 247, 0.13)', pillBg: '#3B0764', label: 'TRUCK' },
  person: { stroke: '#22D3EE', fill: 'rgba(34, 211, 238, 0.12)', pillBg: '#083344', label: 'PERSON' },
  bicycle: { stroke: '#EC4899', fill: 'rgba(236, 72, 153, 0.13)', pillBg: '#500724', label: 'BICYCLE' },
  auto_rickshaw: { stroke: '#EAB308', fill: 'rgba(234, 179, 8, 0.14)', pillBg: '#422006', label: 'AUTO-RICKSHAW' },
  e_rickshaw: { stroke: '#EAB308', fill: 'rgba(234, 179, 8, 0.14)', pillBg: '#422006', label: 'E-RICKSHAW' },
};

export const RISK_PALETTE = {
  HIGH: { color: '#EF4444', bg: '#7F1D1D', text: '#FEE2E2' },
  MEDIUM: { color: '#EAB308', bg: '#713F12', text: '#FEF9C3' },
  LOW: { color: '#22C55E', bg: '#14532D', text: '#DCFCE7' },
};

const DEFAULT_STYLE = {
  stroke: '#94A3B8',
  fill: 'rgba(148, 163, 184, 0.12)',
  pillBg: '#0F172A',
};

export function getClassVisualStyle(clsName) {
  const key = String(clsName || '').toLowerCase().trim();
  return (
    CLASS_PALETTE[key] || {
      ...DEFAULT_STYLE,
      label: key ? key.toUpperCase() : 'OBJECT',
    }
  );
}

/**
 * Compute exact rendered video rectangle inside a container using object-contain rules
 * so overlaid bounding boxes and trajectories match pixel-for-pixel across window resizes.
 */
export function computeContainRect(containerWidth, containerHeight, mediaWidth, mediaHeight) {
  const cw = Math.max(1, Number(containerWidth) || 1);
  const ch = Math.max(1, Number(containerHeight) || 1);
  const mw = Math.max(1, Number(mediaWidth) || 848);
  const mh = Math.max(1, Number(mediaHeight) || 480);

  const scale = Math.min(cw / mw, ch / mh);
  const width = mw * scale;
  const height = mh * scale;
  const offsetX = (cw - width) / 2;
  const offsetY = (ch - height) / 2;

  return { offsetX, offsetY, width, height, scale };
}

/**
 * Find index of frame closest to playback time `t` within maxGapSec (binary search).
 */
export function findNearestFrameIndex(frameTimeline, t, maxGapSec = 1.0) {
  if (!Array.isArray(frameTimeline) || frameTimeline.length === 0) return -1;

  let lo = 0;
  let hi = frameTimeline.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((frameTimeline[mid].t ?? 0) < t) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }

  let bestIdx = lo;
  if (lo > 0) {
    const prevDiff = Math.abs((frameTimeline[lo - 1].t ?? 0) - t);
    const currDiff = Math.abs((frameTimeline[lo].t ?? 0) - t);
    if (prevDiff < currDiff) bestIdx = lo - 1;
  }

  const gap = Math.abs((frameTimeline[bestIdx].t ?? 0) - t);
  return gap <= maxGapSec ? bestIdx : -1;
}

function drawZones(ctx, cameraZones, rect) {
  for (const zone of cameraZones) {
    const pts = zone?.points || [];
    if (zone.type === 'counting_line' && pts.length >= 2) {
      const x1 = rect.offsetX + pts[0].x * rect.width;
      const y1 = rect.offsetY + pts[0].y * rect.height;
      const x2 = rect.offsetX + pts[1].x * rect.width;
      const y2 = rect.offsetY + pts[1].y * rect.height;

      ctx.save();
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.85)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.strokeStyle = '#22C55E';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);

      const label = zone.name || 'Counting Line';
      ctx.font = '600 11px "JetBrains Mono", monospace';
      const tw = ctx.measureText(label).width;
      const lx = Math.max(rect.offsetX + 4, Math.min(x1 + 6, rect.offsetX + rect.width - tw - 12));
      const ly = Math.max(rect.offsetY + 18, y1 - 8);
      ctx.fillStyle = 'rgba(5, 46, 22, 0.88)';
      ctx.fillRect(lx - 4, ly - 12, tw + 8, 16);
      ctx.fillStyle = '#86EFAC';
      ctx.fillText(label, lx, ly);
      ctx.restore();
    } else if (pts.length >= 3) {
      ctx.save();
      ctx.beginPath();
      pts.forEach((p, idx) => {
        const px = rect.offsetX + p.x * rect.width;
        const py = rect.offsetY + p.y * rect.height;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();

      const zType = zone.type || '';
      const stroke =
        zType === 'conflict_zone'
          ? '#EF4444'
          : zType === 'pedestrian_crossing'
            ? '#22D3EE'
            : zType === 'warning_zone'
              ? '#F59E0B'
              : '#3B82F6';
      const fill =
        zType === 'conflict_zone'
          ? 'rgba(239, 68, 68, 0.10)'
          : zType === 'pedestrian_crossing'
            ? 'rgba(34, 211, 238, 0.10)'
            : zType === 'warning_zone'
              ? 'rgba(245, 158, 11, 0.10)'
              : 'rgba(59, 130, 246, 0.08)';

      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.restore();
    }
  }
}

function drawTrajectories(ctx, frameTimeline, activeIdx, trailFrames, rect) {
  if (activeIdx < 0 || !trailFrames || trailFrames <= 0) return;
  const activeFrame = frameTimeline[activeIdx];
  const activeTids = new Set();
  for (const det of activeFrame?.detections || []) {
    if (det.tid !== null && det.tid !== undefined) {
      activeTids.add(det.tid);
    }
  }
  if (activeTids.size === 0) return;

  const startIdx = Math.max(0, activeIdx - trailFrames + 1);
  const pathsByTid = new Map();

  for (let i = startIdx; i <= activeIdx; i += 1) {
    const fr = frameTimeline[i];
    const tVal = fr.t ?? 0;
    for (const det of fr.detections || []) {
      if (det.tid === null || det.tid === undefined || !activeTids.has(det.tid)) continue;
      const [x1, y1, x2, y2] = det.bbox || [0, 0, 0, 0];
      // Bottom-center anchor tracks ground contact closely for road objects
      const cx = (x1 + x2) * 0.5;
      const cy = y1 + (y2 - y1) * 0.85;
      if (!pathsByTid.has(det.tid)) {
        pathsByTid.set(det.tid, { cls: det.cls, points: [] });
      }
      pathsByTid.get(det.tid).points.push({ x: cx, y: cy, t: tVal });
    }
  }

  for (const [, track] of pathsByTid.entries()) {
    const pts = track.points;
    if (pts.length < 2) continue;
    const style = getClassVisualStyle(track.cls);

    ctx.save();
    // Draw dark halo underneath for high contrast on bright/dark asphalt
    for (let j = 1; j < pts.length; j += 1) {
      const p0 = pts[j - 1];
      const p1 = pts[j];
      if (p1.t - p0.t > 1.25) continue; // Avoid connecting across large gaps

      const x0 = rect.offsetX + p0.x * rect.scale;
      const y0 = rect.offsetY + p0.y * rect.scale;
      const x1 = rect.offsetX + p1.x * rect.scale;
      const y1 = rect.offsetY + p1.y * rect.scale;

      const alpha = 0.28 + 0.72 * (j / (pts.length - 1));
      ctx.lineCap = 'round';

      ctx.strokeStyle = `rgba(2, 6, 23, ${alpha * 0.85})`;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = style.stroke;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Current track head dot + movement direction vector arrowhead
    const last = pts[pts.length - 1];
    const prev = pts[pts.length - 2];
    const lx = rect.offsetX + last.x * rect.scale;
    const ly = rect.offsetY + last.y * rect.scale;
    const px = rect.offsetX + prev.x * rect.scale;
    const py = rect.offsetY + prev.y * rect.scale;
    const dx = lx - px;
    const dy = ly - py;
    const stepDist = Math.hypot(dx, dy);

    if (stepDist >= 1.5) {
      const ang = Math.atan2(dy, dx);
      const ax = lx + Math.cos(ang) * 14;
      const ay = ly + Math.sin(ang) * 14;
      ctx.strokeStyle = style.stroke;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(ax, ay);
      ctx.stroke();

      ctx.fillStyle = style.stroke;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - Math.cos(ang - 0.52) * 7, ay - Math.sin(ang - 0.52) * 7);
      ctx.lineTo(ax - Math.cos(ang + 0.52) * 7, ay - Math.sin(ang + 0.52) * 7);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillStyle = style.stroke;
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(lx, ly, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawDetections(ctx, detections, rect) {
  const fontSize = Math.max(10, Math.min(13, Math.round(rect.height * 0.024)));
  const pillHeight = fontSize + 8;

  for (const det of detections || []) {
    const [bx1, by1, bx2, by2] = det.bbox || [0, 0, 0, 0];
    const x1 = rect.offsetX + bx1 * rect.scale;
    const y1 = rect.offsetY + by1 * rect.scale;
    const bw = Math.max(4, (bx2 - bx1) * rect.scale);
    const bh = Math.max(4, (by2 - by1) * rect.scale);

    const style = getClassVisualStyle(det.cls);
    const tidPart = det.tid !== null && det.tid !== undefined ? ` #${det.tid}` : '';
    const confPct = `${Math.round((Number(det.conf) || 0) * 100)}%`;
    const dirTag = det.dir && det.dir !== 'STATIONARY' ? ` ${det.dir}` : '';
    const mainLabel = `${style.label}${tidPart} ${confPct}${dirTag}`;

    const riskLevel = det.risk ? String(det.risk).toUpperCase() : '';
    const riskStyle = RISK_PALETTE[riskLevel] || null;

    ctx.save();
    // Subtle box fill
    ctx.fillStyle = style.fill;
    ctx.fillRect(x1, y1, bw, bh);

    // High-contrast outer dark halo + crisp class-colored bounding box
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.85)';
    ctx.lineWidth = 4;
    ctx.strokeRect(x1, y1, bw, bh);

    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = 2.2;
    ctx.strokeRect(x1, y1, bw, bh);

    // Measure label pill
    ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
    const mainWidth = ctx.measureText(mainLabel).width + 12;
    const riskLabel = riskStyle ? riskLevel : '';
    const riskWidth = riskStyle ? ctx.measureText(riskLabel).width + 12 : 0;

    const pillY = y1 >= rect.offsetY + pillHeight + 2 ? y1 - pillHeight - 1 : y1 + 1;
    const pillX = Math.max(rect.offsetX, Math.min(x1, rect.offsetX + rect.width - (mainWidth + riskWidth)));

    // Main class + track ID pill
    ctx.fillStyle = style.pillBg;
    ctx.fillRect(pillX, pillY, mainWidth, pillHeight);
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(pillX, pillY, mainWidth, pillHeight);

    ctx.fillStyle = '#F8FAFC';
    ctx.textBaseline = 'middle';
    ctx.fillText(mainLabel, pillX + 6, pillY + pillHeight / 2);

    // Separate risk-level badge beside class pill (never overwrites class color)
    if (riskStyle) {
      const rx = pillX + mainWidth + 2;
      ctx.fillStyle = riskStyle.bg;
      ctx.fillRect(rx, pillY, riskWidth, pillHeight);
      ctx.strokeStyle = riskStyle.color;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(rx, pillY, riskWidth, pillHeight);
      ctx.fillStyle = riskStyle.text;
      ctx.fillText(riskLabel, rx + 6, pillY + pillHeight / 2);
    }

    ctx.restore();
  }
}

/**
 * Synchronized HTML5 <canvas> overlay rendering class-colored YOLO11 bounding boxes,
 * persistent ByteTrack IDs, fading object trajectories, separate risk badges, and camera zones.
 */
export function RealDetectionOverlay({
  visible = true,
  frameTimeline = [],
  currentTime = 0,
  videoWidth = 848,
  videoHeight = 480,
  cameraZones = [],
  trailFrames = 20,
  showTrajectories = true,
  showZones = true,
  videoElementRef = null,
}) {
  const canvasRef = useRef(null);
  const rafRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    let cancelled = false;

    const renderFrame = () => {
      if (cancelled || !canvas) return;
      const parent = canvas.parentElement;
      if (!parent) return;

      const cw = parent.clientWidth || 1;
      const ch = parent.clientHeight || 1;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
        canvas.width = Math.round(cw * dpr);
        canvas.height = Math.round(ch * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cw, ch);

      if (visible) {
        const videoEl = videoElementRef?.current;
        const mw = (videoEl && videoEl.videoWidth) || Number(videoWidth) || 848;
        const mh = (videoEl && videoEl.videoHeight) || Number(videoHeight) || 480;
        const rect = computeContainRect(cw, ch, mw, mh);

        if (showZones && Array.isArray(cameraZones) && cameraZones.length > 0) {
          drawZones(ctx, cameraZones, rect);
        }

        const t =
          videoEl && Number.isFinite(videoEl.currentTime) && !videoEl.paused
            ? videoEl.currentTime
            : currentTime;
        const activeIdx = findNearestFrameIndex(frameTimeline, t, 1.0);

        if (activeIdx >= 0) {
          if (showTrajectories) {
            drawTrajectories(ctx, frameTimeline, activeIdx, trailFrames, rect);
          }
          drawDetections(ctx, frameTimeline[activeIdx]?.detections || [], rect);
        }
      }

      ctx.restore();
    };

    renderFrame();

    const videoEl = videoElementRef?.current;
    const tick = () => {
      renderFrame();
      if (videoEl && !videoEl.paused && !videoEl.ended) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };

    const startLoop = () => {
      if (!rafRef.current) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    const observer = new ResizeObserver(() => renderFrame());
    if (canvas.parentElement) {
      observer.observe(canvas.parentElement);
    }

    if (videoEl) {
      videoEl.addEventListener('play', startLoop);
      videoEl.addEventListener('seeked', renderFrame);
      videoEl.addEventListener('loadedmetadata', renderFrame);
      if (!videoEl.paused && !videoEl.ended) {
        startLoop();
      }
    }

    return () => {
      cancelled = true;
      observer.disconnect();
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (videoEl) {
        videoEl.removeEventListener('play', startLoop);
        videoEl.removeEventListener('seeked', renderFrame);
        videoEl.removeEventListener('loadedmetadata', renderFrame);
      }
    };
  }, [
    visible,
    frameTimeline,
    currentTime,
    videoWidth,
    videoHeight,
    cameraZones,
    trailFrames,
    showTrajectories,
    showZones,
    videoElementRef,
  ]);

  if (!visible) return null;

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-label="Synchronized YOLO11 + ByteTrack detection and trajectory canvas overlay"
    />
  );
}
