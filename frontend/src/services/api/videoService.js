import { apiClient, checkBackendHealth } from './apiClient';

export const videoService = {
  async getProcessingCapabilities() {
    const health = await checkBackendHealth();
    if (health.connected) {
      return {
        isDemo: false,
        data: {
          aiProcessingEnabled: true,
          yoloLoaded: Boolean(health.data?.yolo_model_loaded),
          statusLabel: 'AI MONITORING ACTIVE',
          notice:
            'Upload an MP4, AVI, or MOV traffic video to run automated road-user detection, tracking, and collision risk analysis.',
        },
      };
    }

    return {
      isDemo: true,
      data: {
        aiProcessingEnabled: false,
        yoloLoaded: false,
        statusLabel: 'AI PROCESSING DISABLED (BACKEND OFFLINE)',
        notice: 'AI PROCESSING WILL BE ENABLED WHEN THE PYTHON BACKEND IS CONNECTED.',
      },
    };
  },

  async uploadVideo(file, cameraId) {
    const formData = new FormData();
    formData.append('file', file);
    if (cameraId) {
      formData.append('camera_id', cameraId);
    }
    const { data } = await apiClient.post('/api/videos/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000, // 2 minutes for large video file upload
    });
    return data;
  },

  async startProcessing(videoId, { cameraId, confidenceThreshold } = {}) {
    const { data } = await apiClient.post(
      `/api/videos/${videoId}/process`,
      {
        camera_id: cameraId || undefined,
        confidence_threshold: confidenceThreshold || undefined,
      },
      { timeout: 20000 } // Returns 202 Accepted immediately while worker runs in background
    );
    return data;
  },

  async getVideoStatus(videoId) {
    // Short individual request timeout so status polling stays responsive over long jobs
    const { data } = await apiClient.get(`/api/videos/${videoId}/status`, {
      timeout: 10000,
    });
    return data;
  },

  async listVideos() {
    const { data } = await apiClient.get('/api/videos', {
      timeout: 10000,
    });
    return Array.isArray(data) ? data : [];
  },

  async getVideoTimeline(videoId) {
    const { data } = await apiClient.get(`/api/videos/${videoId}/timeline`, {
      timeout: 20000,
    });
    return data;
  },

  async fetchEvidenceBlobUrl(relativePath) {
    if (!relativePath) return null;
    const { data } = await apiClient.get(relativePath, {
      responseType: 'blob',
      timeout: 10000,
    });
    return URL.createObjectURL(data);
  },

  async fetchProcessedVideoBlobUrl(videoId) {
    if (!videoId) return null;
    const { data } = await apiClient.get(`/api/videos/${videoId}/processed`, {
      responseType: 'blob',
      timeout: 60000,
    });
    return URL.createObjectURL(data);
  },

  async getVideoDetectionStats(videoId) {
    const { data } = await apiClient.get(`/api/videos/${videoId}/detection-stats`, {
      timeout: 15000,
    });
    return data;
  },

  async requestVideoAnalysis(file, cameraId) {
    const health = await checkBackendHealth();
    if (!health.connected) {
      return {
        isDemo: true,
        accepted: false,
        status: 'BACKEND_OFFLINE',
        message:
          'FastAPI backend is offline. Start uvicorn on port 8000 to upload and process videos with YOLO11 + ByteTrack.',
      };
    }

    const uploaded = await this.uploadVideo(file, cameraId);
    const queued = await this.startProcessing(uploaded.video_id, { cameraId });
    return {
      isDemo: false,
      accepted: true,
      upload: uploaded,
      job: queued,
    };
  },
};
