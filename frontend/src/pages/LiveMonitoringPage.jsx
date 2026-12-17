import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Bike,
  Bus,
  Car,
  CheckCircle2,
  Clock,
  Cpu,
  Eye,
  FileVideo,
  Footprints,
  GitCommitHorizontal,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Radio,
  ShieldAlert,
  Trash2,
  Truck,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/common/ui/Card';
import { Button } from '@/components/common/ui/Button';
import { Badge } from '@/components/common/ui/Badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/ui/Select';
import { Switch } from '@/components/common/ui/Switch';
import { Label } from '@/components/common/ui/Input';
import { BackendPendingBadge, DemoBadge, RiskBadge } from '@/components/common/StatusBadges';
import { DetectionPreviewOverlay } from '@/components/monitoring/DetectionPreviewOverlay';
import { RealDetectionOverlay } from '@/components/monitoring/RealDetectionOverlay';
import { useAppData } from '@/hooks/useAppData';
import { videoService } from '@/services/api/videoService';
import { formatVideoClock } from '@/utils/formatters';

const ACTIVE_JOB_STORAGE_KEY = 'crossguard_active_video_job_v1';
const POLL_INTERVAL_MS = 2500;
const MAX_POLL_DURATION_MS = 10 * 60 * 1000; // 10 minutes

function loadSavedActiveJob() {
  try {
    const raw = sessionStorage.getItem(ACTIVE_JOB_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveActiveJob(payload) {
  try {
    if (!payload) {
      sessionStorage.removeItem(ACTIVE_JOB_STORAGE_KEY);
    } else {
      sessionStorage.setItem(ACTIVE_JOB_STORAGE_KEY, JSON.stringify(payload));
    }
  } catch {
    // Ignore storage errors
  }
}

export default function LiveMonitoringPage() {
  const { cameras, events, videoJobs, backendConnected, preferences, refreshAllFromBackend } = useAppData();
  const [selectedCameraId, setSelectedCameraId] = useState(cameras[0]?.id || '__unassigned__');

  const [videoFile, setVideoFile] = useState(null);
  const [videoUrl, setVideoUrl] = useState('');
  const [annotatedVideoUrl, setAnnotatedVideoUrl] = useState('');
  const [annotatedVideoLoading, setAnnotatedVideoLoading] = useState(false);
  const [videoSourceMode, setVideoSourceMode] = useState('annotated'); // annotated | original
  const [videoDetStats, setVideoDetStats] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [showSampleOverlay, setShowSampleOverlay] = useState(false);
  const [showRealOverlay, setShowRealOverlay] = useState(true);
  const [showTrajectories, setShowTrajectories] = useState(true);
  const [showZones, setShowZones] = useState(true);
  const [trailFrames, setTrailFrames] = useState(20);

  const [uiPhase, setUiPhase] = useState('WAITING'); // WAITING | UPLOADING | QUEUED | PROCESSING | COMPLETED | FAILED
  const [jobStatus, setJobStatus] = useState(null);
  const [timelineFrames, setTimelineFrames] = useState([]);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [pollWarning, setPollWarning] = useState('');
  const [backendError, setBackendError] = useState('');

  const videoRef = useRef(null);
  const playerContainerRef = useRef(null);
  const fileInputRef = useRef(null);
  const pollTimerRef = useRef(null);
  const elapsedTimerRef = useRef(null);
  const jobStartedAtRef = useRef(null);

  // Synchronize camera selection strictly against real cameras list
  useEffect(() => {
    const exists = cameras.some((c) => c.id === selectedCameraId);
    if (!exists) {
      setSelectedCameraId(cameras[0]?.id || '__unassigned__');
    }
  }, [cameras, selectedCameraId]);

  useEffect(() => {
    return () => {
      if (videoUrl) {
        URL.revokeObjectURL(videoUrl);
      }
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      if (elapsedTimerRef.current) clearInterval(elapsedTimerRef.current);
    };
  }, [videoUrl]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const stopAllTimers = () => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (elapsedTimerRef.current) {
      clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
  };

  const startElapsedClock = (startedAtMs) => {
    jobStartedAtRef.current = startedAtMs;
    if (elapsedTimerRef.current) clearInterval(elapsedTimerRef.current);
    setElapsedSec(Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000)));
    elapsedTimerRef.current = setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000)));
    }, 1000);
  };

  const startPollingJob = (videoId, startedAtMs) => {
    stopAllTimers();
    startElapsedClock(startedAtMs);

    const pollOnce = async () => {
      if (Date.now() - startedAtMs > MAX_POLL_DURATION_MS) {
        stopAllTimers();
        saveActiveJob(null);
        setUiPhase('FAILED');
        setBackendError(
          'Polling exceeded the 10-minute ceiling. Check backend logs or inspect job status later.'
        );
        return;
      }

      try {
        const latest = await videoService.getVideoStatus(videoId);
        setPollWarning('');
        setJobStatus(latest);
        setUiPhase(latest.status || 'PROCESSING');

        if (latest.status === 'COMPLETED' || latest.status === 'FAILED') {
          stopAllTimers();
          saveActiveJob(null);
          if (latest.status === 'COMPLETED') {
            refreshAllFromBackend();
          } else if (latest.error_message) {
            setBackendError(latest.error_message);
          }
        }
      } catch (err) {
        const statusCode = err?.status || err?.response?.status;
        if (statusCode === 404 || statusCode === 401) {
          stopAllTimers();
          saveActiveJob(null);
          setUiPhase('FAILED');
          setBackendError(
            err?.response?.data?.detail || err?.message || 'Unable to fetch video job status.'
          );
          return;
        }
        // Keep polling on transient timeout or temporary network hiccup
        setPollWarning(
          `Transient status poll notice (${err?.message || 'retrying...'}). Polling continues.`
        );
      }
    };

    pollOnce();
    pollTimerRef.current = setInterval(pollOnce, POLL_INTERVAL_MS);
  };

  // Fetch frame-level timeline from /api/videos/{id}/timeline when summary omits inline keyframes (>300 frames)
  useEffect(() => {
    let active = true;
    const vid = jobStatus?.video_id;
    const inlineFrames = jobStatus?.summary?.frame_timeline;

    if (jobStatus?.status !== 'COMPLETED' || !vid) {
      setTimelineFrames([]);
      return undefined;
    }

    if (Array.isArray(inlineFrames) && inlineFrames.length > 0) {
      setTimelineFrames(inlineFrames);
      return undefined;
    }

    if (!backendConnected) return undefined;

    setTimelineLoading(true);
    videoService
      .getVideoTimeline(vid)
      .then((res) => {
        if (!active) return;
        setTimelineFrames(Array.isArray(res?.frames) ? res.frames : []);
      })
      .catch(() => {
        if (active) setTimelineFrames([]);
      })
      .finally(() => {
        if (active) setTimelineLoading(false);
      });

    return () => {
      active = false;
    };
  }, [jobStatus?.video_id, jobStatus?.status, jobStatus?.summary?.frame_timeline, backendConnected]);

  useEffect(() => {
    return () => {
      if (annotatedVideoUrl) {
        URL.revokeObjectURL(annotatedVideoUrl);
      }
    };
  }, [annotatedVideoUrl]);

  // Fetch server-generated annotated MP4 & detailed detection stats when job completes
  useEffect(() => {
    let active = true;
    const vid = jobStatus?.video_id;
    if (jobStatus?.status !== 'COMPLETED' || !vid || !backendConnected) {
      setAnnotatedVideoUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return '';
      });
      setVideoDetStats(null);
      return undefined;
    }

    setAnnotatedVideoLoading(true);
    videoService
      .fetchProcessedVideoBlobUrl(vid)
      .then((blobUrl) => {
        if (!active) {
          if (blobUrl) URL.revokeObjectURL(blobUrl);
          return;
        }
        setAnnotatedVideoUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return blobUrl || '';
        });
        if (blobUrl) {
          setVideoSourceMode('annotated');
        }
      })
      .catch(() => {
        if (active) setAnnotatedVideoUrl('');
      })
      .finally(() => {
        if (active) setAnnotatedVideoLoading(false);
      });

    videoService
      .getVideoDetectionStats(vid)
      .then((statsRes) => {
        if (active) setVideoDetStats(statsRes || null);
      })
      .catch(() => {
        if (active) setVideoDetStats(null);
      });

    return () => {
      active = false;
    };
  }, [jobStatus?.video_id, jobStatus?.status, backendConnected]);

  // Restore active job across browser refresh when backend is connected
  useEffect(() => {
    if (!backendConnected) return;
    const saved = loadSavedActiveJob();
    if (saved?.videoId && !jobStatus) {
      if (saved.cameraId && cameras.some((c) => c.id === saved.cameraId)) {
        setSelectedCameraId(saved.cameraId);
      }
      setUiPhase('PROCESSING');
      startPollingJob(saved.videoId, saved.startedAt || Date.now());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backendConnected]);

  const selectedCamera = cameras.find((c) => c.id === selectedCameraId) || null;
  const isJobRunning =
    uiPhase === 'UPLOADING' || uiPhase === 'QUEUED' || uiPhase === 'PROCESSING';
  const isJobCompleted = uiPhase === 'COMPLETED' && Boolean(jobStatus?.summary);
  const hasRealContext = Boolean(videoFile || jobStatus || backendConnected);

  const handleFileSelect = (file) => {
    if (!file || isJobRunning) return;
    if (videoUrl) {
      URL.revokeObjectURL(videoUrl);
    }
    stopAllTimers();
    saveActiveJob(null);

    const nextUrl = URL.createObjectURL(file);
    setVideoFile(file);
    setVideoUrl(nextUrl);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setJobStatus(null);
    setTimelineFrames([]);
    setUiPhase('WAITING');
    setElapsedSec(0);
    setPollWarning('');
    setBackendError('');
  };

  const handleFileChange = (event) => {
    const file = event.target.files?.[0];
    handleFileSelect(file);
  };

  const handleDrop = (event) => {
    event.preventDefault();
    const file = event.dataTransfer.files?.[0];
    if (file && file.type.startsWith('video/')) {
      handleFileSelect(file);
    }
  };

  const clearVideo = () => {
    if (isJobRunning) return;
    if (videoUrl) {
      URL.revokeObjectURL(videoUrl);
    }
    stopAllTimers();
    saveActiveJob(null);
    setVideoFile(null);
    setVideoUrl('');
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setJobStatus(null);
    setTimelineFrames([]);
    setUiPhase('WAITING');
    setElapsedSec(0);
    setPollWarning('');
    setBackendError('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleLoadSavedJob = (videoId) => {
    if (isJobRunning || !videoId || videoId === '__none__') return;
    const found = videoJobs.find((j) => j.video_id === videoId);
    if (!found) return;
    setTimelineFrames([]);
    setJobStatus(found);
    setUiPhase(found.status || 'COMPLETED');
    setBackendError(found.error_message || '');
    setPollWarning('');
    if (found.camera_id && cameras.some((c) => c.id === found.camera_id)) {
      setSelectedCameraId(found.camera_id);
    } else if (!found.camera_id) {
      setSelectedCameraId('__unassigned__');
    }
  };

  const activeVideoSrc =
    videoSourceMode === 'annotated' && annotatedVideoUrl
      ? annotatedVideoUrl
      : videoUrl || annotatedVideoUrl;
  const isPlayingServerAnnotated = Boolean(
    activeVideoSrc && annotatedVideoUrl && activeVideoSrc === annotatedVideoUrl
  );

  const togglePlay = () => {
    if (!videoRef.current || !activeVideoSrc) return;
    if (videoRef.current.paused) {
      videoRef.current.play();
      setIsPlaying(true);
    } else {
      videoRef.current.pause();
      setIsPlaying(false);
    }
  };

  const toggleMute = () => {
    if (!videoRef.current) return;
    videoRef.current.muted = !videoRef.current.muted;
    setIsMuted(videoRef.current.muted);
  };

  const handleSeek = (event) => {
    const nextTime = Number(event.target.value);
    setCurrentTime(nextTime);
    if (videoRef.current) {
      videoRef.current.currentTime = nextTime;
    }
  };

  const toggleFullscreen = async () => {
    if (!playerContainerRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await playerContainerRef.current.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen browser restrictions
    }
  };

  const handleBackendAnalysisClick = async () => {
    if (isJobRunning) return;
    setBackendError('');
    setPollWarning('');

    if (!backendConnected) {
      setBackendError(
        'Python FastAPI backend is currently disconnected. Start uvicorn on port 8000 to upload and run YOLO11 + ByteTrack analysis.'
      );
      return;
    }

    if (!videoFile) {
      setBackendError('Select an MP4, AVI, or MOV video file first.');
      return;
    }

    const effectiveCameraId =
      selectedCameraId && selectedCameraId !== '__unassigned__' ? selectedCameraId : undefined;
    const startedAt = Date.now();

    setUiPhase('UPLOADING');
    startElapsedClock(startedAt);

    try {
      const uploaded = await videoService.uploadVideo(videoFile, effectiveCameraId);
      setUiPhase('QUEUED');
      const queued = await videoService.startProcessing(uploaded.video_id, {
        cameraId: effectiveCameraId,
        confidenceThreshold: preferences.confidenceThresholdPlaceholder,
      });
      setJobStatus(queued);
      setUiPhase(queued.status || 'QUEUED');
      saveActiveJob({
        videoId: uploaded.video_id,
        fileName: videoFile.name,
        cameraId: effectiveCameraId || null,
        startedAt,
      });
      startPollingJob(uploaded.video_id, startedAt);
    } catch (err) {
      stopAllTimers();
      saveActiveJob(null);
      setUiPhase('FAILED');
      setBackendError(
        err?.response?.data?.detail ||
          err?.message ||
          'Failed to upload or queue video for AI processing.'
      );
    }
  };

  const liveSummary = jobStatus?.summary || {};
  const frameCounts = liveSummary.frame_detections?.by_class || liveSummary.class_counts || {};
  const uniqueCounts = liveSummary.unique_tracked_objects?.by_class || {};
  const lineCrossings = liveSummary.counting_line_crossings || {
    total: 0,
    by_direction: { inbound: 0, outbound: 0 },
    by_class: {},
    lines: [],
  };

  const jobIncidents = useMemo(() => {
    if (!jobStatus?.video_id) return [];
    return events.filter((e) => !e.isDemo && (e.cameraId === jobStatus.camera_id || true)).slice(0, 8);
  }, [events, jobStatus]);

  const progressPct =
    jobStatus?.frame_count && jobStatus?.processed_frames
      ? Math.min(
          100,
          Math.round(
            (jobStatus.processed_frames /
              Math.max(1, Math.ceil(jobStatus.frame_count / (liveSummary.frame_stride || 2)))) *
              100
          )
        )
      : null;

  return (
    <div className="space-y-6">
      {/* Backend Connection Status Banner */}
      {backendConnected ? (
        <div className="flex flex-col gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <div>
              <p className="text-xs font-bold tracking-wide text-emerald-300">
                FASTAPI BACKEND CONNECTED — YOLO11 + BYTETRACK PIPELINE READY
              </p>
              <p className="mt-0.5 text-xs text-slate-300">
                Upload an MP4, AVI, or MOV road clip to run server-side object detection, unique
                vehicle counting, virtual line crossings, and uncalibrated trajectory risk analysis.
              </p>
            </div>
          </div>
          <Badge variant="low" className="font-mono text-[10px]">
            BACKEND ONLINE
          </Badge>
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <p className="text-xs font-bold tracking-wide text-amber-300">
                AI PROCESSING WILL BE ENABLED WHEN THE PYTHON BACKEND IS CONNECTED.
              </p>
              <p className="mt-0.5 text-xs text-slate-300">
                Local MP4 video upload and playback run strictly in your browser. Start FastAPI on
                port 8000 for real inference.
              </p>
            </div>
          </div>
          <BackendPendingBadge label="BACKEND OFFLINE" />
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Video Player + Synchronized Real Detection Overlay */}
        <div className="space-y-4 xl:col-span-8">
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle>Intersection Video Monitor</CardTitle>
                  {isJobCompleted ? (
                    <Badge variant="low" className="font-mono text-[10px]">
                      REAL DETECTIONS
                    </Badge>
                  ) : (
                    <Badge variant="neutral" className="font-mono text-[10px]">
                      {uiPhase}
                    </Badge>
                  )}
                </div>
                <CardDescription>
                  Upload local MP4/AVI/MOV footage and visualize synchronized YOLO11 + ByteTrack
                  bounding boxes
                </CardDescription>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".mp4,.avi,.mov,video/*"
                  onChange={handleFileChange}
                  className="hidden"
                  id="video-upload-input"
                  disabled={isJobRunning}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isJobRunning}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Select Video
                </Button>
                {videoUrl && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={clearVideo}
                    disabled={isJobRunning}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear
                  </Button>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {/* Video Viewport */}
              <div
                ref={playerContainerRef}
                data-keep-dark="true"
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
                className="relative aspect-video w-full overflow-hidden rounded-xl border border-slate-800 bg-[#070C16]"
              >
                {activeVideoSrc ? (
                  <video
                    ref={videoRef}
                    src={activeVideoSrc}
                    muted={isMuted}
                    playsInline
                    onTimeUpdate={() => setCurrentTime(videoRef.current?.currentTime || 0)}
                    onLoadedMetadata={() => setDuration(videoRef.current?.duration || 0)}
                    onEnded={() => setIsPlaying(false)}
                    className="h-full w-full object-contain bg-black"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center">
                    <div
                      className="pointer-events-none absolute inset-0 opacity-20"
                      style={{
                        backgroundImage:
                          'linear-gradient(to right, #1E2F4A 1px, transparent 1px), linear-gradient(to bottom, #1E2F4A 1px, transparent 1px)',
                        backgroundSize: '40px 40px',
                      }}
                    />
                    <div className="relative z-10 flex max-w-md flex-col items-center gap-3 rounded-xl border border-slate-800 bg-[#111C2E]/90 p-6 backdrop-blur-sm">
                      <FileVideo className="h-9 w-9 text-blue-400" />
                      <div>
                        <p className="text-sm font-semibold text-white">
                          {isJobRunning
                            ? 'Server-Side AI Job Running'
                            : isJobCompleted
                            ? 'Job Completed (Re-select clip to replay)'
                            : 'No Local Video Loaded'}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          {isJobRunning
                            ? `Job ${jobStatus?.video_id || ''} is actively processing on the backend.`
                            : 'Drag and drop an MP4, AVI, or MOV clip here, or click Select Video.'}
                        </p>
                      </div>
                      {!isJobRunning && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          <Upload className="h-3.5 w-3.5" />
                          Browse Video File
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                {/* Real synchronized YOLO11 + ByteTrack canvas overlay after processing (hidden when playing server-annotated MP4 to avoid duplicate boxes) */}
                {isJobCompleted && !isPlayingServerAnnotated && (
                  <RealDetectionOverlay
                    visible={showRealOverlay}
                    frameTimeline={timelineFrames}
                    currentTime={currentTime}
                    videoWidth={jobStatus?.width || 848}
                    videoHeight={jobStatus?.height || 480}
                    cameraZones={selectedCamera?.zones || []}
                    trailFrames={trailFrames}
                    showTrajectories={showTrajectories}
                    showZones={showZones}
                    videoElementRef={videoRef}
                  />
                )}

                {/* Sample UI Overlay ONLY when offline & no real video is loaded */}
                <DetectionPreviewOverlay
                  visible={showSampleOverlay && !hasRealContext}
                  showTrajectories={showTrajectories}
                  showZones={showZones}
                />

                <div className="absolute right-3 top-3 flex items-center gap-2 rounded-lg border border-slate-700/80 bg-[#0B1220]/85 px-2.5 py-1 text-[11px] text-slate-200 backdrop-blur">
                  <Radio
                    className={`h-3 w-3 ${
                      uiPhase === 'COMPLETED'
                        ? 'text-emerald-400'
                        : uiPhase === 'FAILED'
                        ? 'text-red-400'
                        : isJobRunning
                        ? 'text-cyan-400 animate-pulse'
                        : 'text-amber-400'
                    }`}
                  />
                  <span className="font-mono">{uiPhase}</span>
                </div>
              </div>

              {/* Transport Controls */}
              <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#0B1220] p-3.5">
                <div className="flex items-center gap-3">
                  <Button
                    type="button"
                    size="icon"
                    variant="secondary"
                    onClick={togglePlay}
                    disabled={!activeVideoSrc}
                    aria-label={isPlaying ? 'Pause video' : 'Play video'}
                  >
                    {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  </Button>

                  <span className="w-24 font-mono text-xs text-slate-300">
                    {formatVideoClock(currentTime)} / {formatVideoClock(duration)}
                  </span>

                  <input
                    type="range"
                    min={0}
                    max={duration || 0}
                    step={0.1}
                    value={currentTime}
                    onChange={handleSeek}
                    disabled={!activeVideoSrc || duration === 0}
                    className="h-1.5 flex-1 cursor-pointer accent-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label="Video timeline"
                  />

                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={toggleMute}
                    disabled={!activeVideoSrc}
                    aria-label={isMuted ? 'Unmute video' : 'Mute video'}
                  >
                    {isMuted ? (
                      <VolumeX className="h-4 w-4 text-slate-400" />
                    ) : (
                      <Volume2 className="h-4 w-4 text-cyan-400" />
                    )}
                  </Button>

                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={toggleFullscreen}
                    aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
                  >
                    {isFullscreen ? (
                      <Minimize2 className="h-4 w-4" />
                    ) : (
                      <Maximize2 className="h-4 w-4" />
                    )}
                  </Button>
                </div>

                {videoFile ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5 text-[11px] text-slate-400">
                    <span className="truncate font-mono text-slate-300">
                      File: {videoFile.name} ({(videoFile.size / (1024 * 1024)).toFixed(2)} MB)
                    </span>
                    <span className={backendConnected ? 'text-cyan-300' : 'text-amber-300'}>
                      {isJobCompleted
                        ? `Processed ${liveSummary.frames_analyzed ?? 0} frames • Real overlay ${
                            showRealOverlay ? 'ON' : 'OFF'
                          }`
                        : isJobRunning
                        ? `Processing on server (${formatVideoClock(elapsedSec)} elapsed)`
                        : backendConnected
                        ? 'Ready to upload to FastAPI'
                        : 'Browser preview only — backend offline'}
                    </span>
                  </div>
                ) : null}
              </div>

              {/* Overlay toggles */}
              <div className="space-y-3 rounded-xl border border-slate-800 bg-[#0B1220] p-4">
                {isJobCompleted ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
                      <span className="text-xs font-medium text-slate-300">
                        Playback Source:{' '}
                        <strong className="text-cyan-300">
                          {isPlayingServerAnnotated
                            ? 'Server-Generated Annotated MP4'
                            : 'Original Video + Canvas Overlay'}
                        </strong>
                        {annotatedVideoLoading ? ' (loading annotated MP4...)' : ''}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant={videoSourceMode === 'annotated' ? 'default' : 'outline'}
                          disabled={!annotatedVideoUrl}
                          onClick={() => setVideoSourceMode('annotated')}
                        >
                          Server Annotated MP4
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={videoSourceMode === 'original' ? 'default' : 'outline'}
                          disabled={!videoUrl}
                          onClick={() => setVideoSourceMode('original')}
                        >
                          Original + Canvas
                        </Button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                      <div className="flex items-center justify-between gap-2 sm:col-span-2">
                        <Label htmlFor="toggle-real-overlay" className="flex items-center gap-2 text-xs">
                          <Eye className="h-3.5 w-3.5 text-emerald-400" />
                          Real Canvas Overlay ({timelineLoading ? 'loading...' : `${timelineFrames.length} frames`})
                        </Label>
                        <Switch
                          id="toggle-real-overlay"
                          checked={showRealOverlay}
                          onCheckedChange={setShowRealOverlay}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="toggle-real-traj" className="text-xs">
                          Trajectories
                        </Label>
                        <Switch
                          id="toggle-real-traj"
                          checked={showTrajectories}
                          onCheckedChange={setShowTrajectories}
                          disabled={!showRealOverlay}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="toggle-real-zones" className="text-xs">
                          Zones / Lines
                        </Label>
                        <Switch
                          id="toggle-real-zones"
                          checked={showZones}
                          onCheckedChange={setShowZones}
                          disabled={!showRealOverlay}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5 text-[11px]">
                      <div className="flex flex-wrap items-center gap-2 text-slate-300">
                        <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#22C55E]" />Car (Green)</span>
                        <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#F97316]" />Motorcycle (Orange)</span>
                        <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#3B82F6]" />Bus (Blue)</span>
                        <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#A855F7]" />Truck (Purple)</span>
                        <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#22D3EE]" />Pedestrian (Cyan)</span>
                        <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#EC4899]" />Bicycle (Pink)</span>
                        <span className="text-slate-600">|</span>
                        <span className="text-slate-400">Risk pills: <strong className="text-emerald-400">LOW</strong> / <strong className="text-yellow-400">MED</strong> / <strong className="text-red-400">HIGH</strong></span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-400">Trail:</span>
                        <select
                          aria-label="Trajectory trail length"
                          value={trailFrames}
                          onChange={(e) => setTrailFrames(Number(e.target.value))}
                          className="rounded border border-slate-700 bg-[#111C2E] px-1.5 py-0.5 font-mono text-[11px] text-slate-200"
                        >
                          <option value={10}>10 frames</option>
                          <option value={20}>20 frames</option>
                          <option value={40}>40 frames</option>
                        </select>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="toggle-overlay" className="flex items-center gap-2 text-xs">
                        <Eye className="h-3.5 w-3.5 text-cyan-400" />
                        Sample UI Overlay (Offline Only)
                      </Label>
                      <Switch
                        id="toggle-overlay"
                        checked={showSampleOverlay && !hasRealContext}
                        onCheckedChange={setShowSampleOverlay}
                        disabled={hasRealContext}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="toggle-traj" className="text-xs">
                        Sample Trajectory Paths
                      </Label>
                      <Switch
                        id="toggle-traj"
                        checked={showTrajectories}
                        onCheckedChange={setShowTrajectories}
                        disabled={hasRealContext || !showSampleOverlay}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="toggle-zones" className="text-xs">
                        Sample Conflict Zone
                      </Label>
                      <Switch
                        id="toggle-zones"
                        checked={showZones}
                        onCheckedChange={setShowZones}
                        disabled={hasRealContext || !showSampleOverlay}
                      />
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Detailed Counting & Tracking Results Grid (Visible when job completes) */}
          {isJobCompleted && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* A. Object Detection Counts (Frame vs Unique) */}
              <Card>
                <CardHeader>
                  <CardTitle>Object Counts: Frame vs Unique Tracked</CardTitle>
                  <CardDescription>
                    Distinguishes raw per-frame detections from deduplicated ByteTrack object IDs
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 bg-[#0B1220]/70 text-[11px] uppercase text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5">Class</th>
                        <th className="px-4 py-2.5 text-right">Frame Detections</th>
                        <th className="px-4 py-2.5 text-right">Unique Tracked IDs</th>
                        <th className="px-4 py-2.5 text-right">Line Crossings</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70 font-mono">
                      {[
                        { key: 'person', label: 'Pedestrian' },
                        { key: 'motorcycle', label: 'Motorcycle / Scooter' },
                        { key: 'bicycle', label: 'Bicycle' },
                        { key: 'car', label: 'Car' },
                        { key: 'bus', label: 'Bus' },
                        { key: 'truck', label: 'Truck' },
                        {
                          key: 'auto_rickshaw',
                          label: 'Auto-Rickshaw',
                          pending: !liveSummary.custom_rickshaw_supported,
                        },
                      ].map((row) => (
                        <tr key={row.key} className="hover:bg-[#1E2F4A]/30">
                          <td className="px-4 py-2 font-sans font-medium text-slate-200">
                            {row.label}
                            {row.pending && (
                              <span className="ml-1.5 text-[10px] text-amber-400">
                                (Custom model needed)
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2 text-right text-slate-300">
                            {row.pending ? '—' : frameCounts[row.key] ?? 0}
                          </td>
                          <td className="px-4 py-2 text-right font-semibold text-cyan-300">
                            {row.pending ? '—' : uniqueCounts[row.key] ?? 0}
                          </td>
                          <td className="px-4 py-2 text-right text-emerald-300">
                            {row.pending ? '—' : lineCrossings.by_class?.[row.key] ?? 0}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </CardContent>
              </Card>

              {/* B & C. Counting Line & Tracked Objects */}
              <Card>
                <CardHeader>
                  <CardTitle>Virtual Counting Lines &amp; ByteTrack Paths</CardTitle>
                  <CardDescription>
                    Direction-based crossings and persistent tracked object velocities (uncalibrated px/s)
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 text-xs">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-2.5">
                      <p className="text-[11px] text-slate-400">Line Crossings</p>
                      <p className="mt-1 font-mono text-base font-bold text-emerald-300">
                        {lineCrossings.total ?? 0}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-2.5">
                      <p className="text-[11px] text-slate-400">Inbound</p>
                      <p className="mt-1 font-mono text-base font-bold text-cyan-300">
                        {lineCrossings.by_direction?.inbound ?? 0}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-2.5">
                      <p className="text-[11px] text-slate-400">Outbound</p>
                      <p className="mt-1 font-mono text-base font-bold text-blue-300">
                        {lineCrossings.by_direction?.outbound ?? 0}
                      </p>
                    </div>
                  </div>

                  {Array.isArray(liveSummary.sample_trajectories) &&
                  liveSummary.sample_trajectories.length > 0 ? (
                    <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1 font-mono text-[11px]">
                      {liveSummary.sample_trajectories.slice(0, 12).map((tr) => (
                        <div
                          key={tr.track_id}
                          className="flex items-center justify-between rounded border border-slate-800 bg-[#0B1220] px-2.5 py-1.5"
                        >
                          <span className="text-cyan-300">
                            #{tr.track_id} {tr.object_class} ({tr.direction || 'STATIONARY'})
                          </span>
                          <span className="text-slate-300">
                            {tr.points_count} pts &bull; {tr.velocity_px_per_sec?.speed ?? 0} px/s
                            {tr.speed_kmh !== null && tr.speed_kmh !== undefined ? ` (${tr.speed_kmh} km/h cal.)` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-slate-400">0 active tracked trajectories recorded.</p>
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </div>

        {/* Right: AI Monitoring Control & Telemetry Panel */}
        <div className="space-y-4 xl:col-span-4">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>AI Monitoring Panel</CardTitle>
                {isJobCompleted ? (
                  <Badge variant="low" className="font-mono text-[10px]">
                    JOB RESULTS
                  </Badge>
                ) : backendConnected ? (
                  <Badge variant="neutral" className="font-mono text-[10px]">
                    {uiPhase}
                  </Badge>
                ) : (
                  <DemoBadge label="BACKEND OFFLINE" />
                )}
              </div>
              <CardDescription>
                Server-side YOLO11 + ByteTrack analysis status, elapsed time, and risk summary
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>Target Camera Feed (SQLite Registry)</Label>
                <Select
                  value={selectedCameraId}
                  onValueChange={setSelectedCameraId}
                  disabled={isJobRunning}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select a camera (optional)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__unassigned__">Unassigned (Standalone Clip)</SelectItem>
                    {cameras.map((cam) => (
                      <SelectItem key={cam.id} value={cam.id}>
                        {cam.id} — {cam.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {backendConnected && videoJobs.length > 0 && (
                <div className="space-y-1.5">
                  <Label>Load Processed Video</Label>
                  <Select
                    value={jobStatus?.video_id || '__none__'}
                    onValueChange={handleLoadSavedJob}
                    disabled={isJobRunning}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Inspect a previous SQLite job" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Select a processed video job...</SelectItem>
                      {videoJobs.map((j) => (
                        <SelectItem key={j.video_id} value={j.video_id}>
                          {j.video_id} — {j.original_filename} ({j.status})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Current Camera</span>
                  <span className="font-mono font-semibold text-slate-200">
                    {selectedCamera?.id || 'Unassigned'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Job Status</span>
                  <span className="font-mono text-cyan-300">{uiPhase}</span>
                </div>
                {(isJobRunning || elapsedSec > 0) && (
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1 text-slate-400">
                      <Clock className="h-3 w-3" /> Elapsed Time
                    </span>
                    <span className="font-mono text-slate-200">
                      {formatVideoClock(elapsedSec)}
                    </span>
                  </div>
                )}
                {progressPct !== null && isJobRunning && (
                  <div className="space-y-1 pt-1">
                    <div className="flex justify-between text-[11px] text-slate-400">
                      <span>Frames Processed</span>
                      <span className="font-mono text-cyan-300">
                        {jobStatus.processed_frames} (~{progressPct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full bg-cyan-400 transition-all"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                )}
                {jobStatus?.width && jobStatus?.height ? (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Video Metadata</span>
                    <span className="font-mono text-slate-200">
                      {jobStatus.width}x{jobStatus.height} @ {jobStatus.fps} fps
                    </span>
                  </div>
                ) : null}
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Highest Risk Flagged</span>
                  <RiskBadge
                    level={
                      liveSummary.risk_counts?.HIGH > 0
                        ? 'HIGH'
                        : liveSummary.risk_counts?.MEDIUM > 0
                        ? 'MEDIUM'
                        : 'LOW'
                    }
                  />
                </div>
              </div>

              {/* Real Telemetry Cards (0 when backend returns 0; never fake sample numbers) */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <Footprints className="h-3.5 w-3.5 text-cyan-400" />
                    Unique Pedestrians
                  </div>
                  <p className="mt-1 font-mono text-lg font-bold text-white">
                    {isJobCompleted ? uniqueCounts.person ?? 0 : 0}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500">
                    Frame dets: {isJobCompleted ? frameCounts.person ?? 0 : 0}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <Bike className="h-3.5 w-3.5 text-orange-400" />
                    Unique Motorcycles
                  </div>
                  <p className="mt-1 font-mono text-lg font-bold text-white">
                    {isJobCompleted ? uniqueCounts.motorcycle ?? 0 : 0}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500">
                    Frame dets: {isJobCompleted ? frameCounts.motorcycle ?? 0 : 0}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <Car className="h-3.5 w-3.5 text-blue-400" />
                    Unique Cars
                  </div>
                  <p className="mt-1 font-mono text-lg font-bold text-white">
                    {isJobCompleted ? uniqueCounts.car ?? 0 : 0}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500">
                    Frame dets: {isJobCompleted ? frameCounts.car ?? 0 : 0}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <Bus className="h-3.5 w-3.5 text-yellow-400" />
                    Unique Buses
                  </div>
                  <p className="mt-1 font-mono text-lg font-bold text-white">
                    {isJobCompleted ? uniqueCounts.bus ?? 0 : 0}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500">
                    Frame dets: {isJobCompleted ? frameCounts.bus ?? 0 : 0}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <Truck className="h-3.5 w-3.5 text-fuchsia-400" />
                    Unique Trucks
                  </div>
                  <p className="mt-1 font-mono text-lg font-bold text-white">
                    {isJobCompleted ? uniqueCounts.truck ?? 0 : 0}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500">
                    Frame dets: {isJobCompleted ? frameCounts.truck ?? 0 : 0}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <Bike className="h-3.5 w-3.5 text-pink-400" />
                    Unique Bicycles
                  </div>
                  <p className="mt-1 font-mono text-lg font-bold text-white">
                    {isJobCompleted ? uniqueCounts.bicycle ?? 0 : 0}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500">
                    Frame dets: {isJobCompleted ? frameCounts.bicycle ?? 0 : 0}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <ShieldAlert className="h-3.5 w-3.5 text-slate-400" />
                    Unknown Vehicles
                  </div>
                  <p className="mt-1 font-mono text-lg font-bold text-white">
                    {isJobCompleted ? uniqueCounts.unknown_vehicle ?? 0 : 0}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500">
                    Uncertain class: {isJobCompleted ? frameCounts.unknown_vehicle ?? 0 : 0}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    Auto-Rickshaws
                  </div>
                  <p className="mt-1 font-mono text-lg font-bold text-white">
                    {isJobCompleted ? uniqueCounts.auto_rickshaw ?? 0 : 0}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500">
                    {liveSummary.custom_rickshaw_supported ? `Frame dets: ${frameCounts.auto_rickshaw ?? 0}` : 'Custom model required'}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    E-Rickshaws
                  </div>
                  <p className="mt-1 font-mono text-lg font-bold text-white">
                    {isJobCompleted ? uniqueCounts.e_rickshaw ?? 0 : 0}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500">
                    {liveSummary.custom_rickshaw_supported ? `Frame dets: ${frameCounts.e_rickshaw ?? 0}` : 'Custom model required'}
                  </p>
                </div>

                <div className="col-span-2 rounded-xl border border-slate-800 bg-[#0B1220] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <GitCommitHorizontal className="h-3.5 w-3.5 text-emerald-400" />
                    Virtual Line Crossings
                  </div>
                  <div className="mt-1 flex items-baseline justify-between">
                    <p className="font-mono text-lg font-bold text-white">
                      {isJobCompleted ? lineCrossings.total ?? 0 : 0}
                    </p>
                    <p className="font-mono text-[11px] text-slate-400">
                      Total Unique Track IDs: <strong className="text-cyan-300">{isJobCompleted ? liveSummary.unique_track_ids ?? 0 : 0}</strong>
                    </p>
                  </div>
                </div>
              </div>

              {/* Collision Risk & Video Analysis Details */}
              {isJobCompleted && (
                <div className="space-y-3">
                  <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-3.5 text-xs space-y-2">
                    <p className="font-semibold text-slate-200">
                      Collision Analysis ({liveSummary.incidents_created ?? 0} incident(s) stored)
                    </p>
                    <div className="grid grid-cols-3 gap-2 font-mono text-center">
                      <div className="rounded border border-red-500/30 bg-red-500/10 py-1.5 text-red-300">
                        HIGH: {liveSummary.risk_counts?.HIGH ?? 0}
                      </div>
                      <div className="rounded border border-amber-500/30 bg-amber-500/10 py-1.5 text-amber-300">
                        MED: {liveSummary.risk_counts?.MEDIUM ?? 0}
                      </div>
                      <div className="rounded border border-emerald-500/30 bg-emerald-500/10 py-1.5 text-emerald-300">
                        LOW: {liveSummary.risk_counts?.LOW ?? 0}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-3.5 text-xs space-y-1.5">
                    <p className="flex items-center gap-1.5 font-semibold text-cyan-300">
                      <Activity className="h-3.5 w-3.5" /> Video Analysis Telemetry
                    </p>
                    <div className="grid grid-cols-2 gap-1 font-mono text-[11px] text-slate-200">
                      <span>Model: {liveSummary.model_used || 'yolo11n.pt'}</span>
                      <span>ImgSz: {liveSummary.imgsz || 960}px</span>
                      <span>Analyzed: {liveSummary.frames_analyzed ?? 0} frames</span>
                      <span>Duration: {liveSummary.processing_duration_sec ?? 0}s</span>
                      <span>Avg YOLO: {liveSummary.avg_inference_ms ?? 0} ms</span>
                      <span>Base Conf: {liveSummary.confidence_config?.base_threshold ?? 0.22}</span>
                      {videoDetStats?.processing_fps != null && (
                        <span>Throughput: {Number(videoDetStats.processing_fps).toFixed(2)} fps</span>
                      )}
                      {videoDetStats?.frames_skipped != null && (
                        <span>Skipped: {videoDetStats.frames_skipped} frames</span>
                      )}
                    </div>
                    {videoDetStats?.avg_confidence_by_class &&
                      Object.keys(videoDetStats.avg_confidence_by_class).length > 0 && (
                        <div className="pt-1.5 border-t border-cyan-500/20">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-cyan-300 mb-1">
                            Avg Confidence per Class
                          </p>
                          <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                            {Object.entries(videoDetStats.avg_confidence_by_class).map(([cls, conf]) => (
                              <span
                                key={cls}
                                className="rounded border border-slate-700 bg-[#0B1220] px-1.5 py-0.5 text-slate-200"
                              >
                                {cls}: {(Number(conf) * 100).toFixed(1)}%
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    <p className="pt-1 text-[11px] leading-relaxed text-slate-300">
                      {liveSummary.measurement_note}
                    </p>
                  </div>
                </div>
              )}

              {/* Upload & Run Action */}
              <div className="space-y-2 border-t border-slate-800 pt-3">
                <Button
                  type="button"
                  variant={backendConnected ? 'default' : 'secondary'}
                  className="w-full justify-center"
                  onClick={handleBackendAnalysisClick}
                  disabled={isJobRunning}
                >
                  {isJobRunning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {uiPhase} ({formatVideoClock(elapsedSec)})...
                    </>
                  ) : (
                    <>
                      <Cpu className="h-4 w-4" />
                      {backendConnected
                        ? 'Upload & Analyze Video'
                        : 'Run AI Analysis (Service Offline)'}
                    </>
                  )}
                </Button>

                {pollWarning ? (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                    {pollWarning}
                  </div>
                ) : null}

                {backendError ? (
                  <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-[11px] leading-relaxed text-red-200">
                    <div className="flex items-start gap-2">
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                      <span>{backendError}</span>
                    </div>
                  </div>
                ) : null}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
