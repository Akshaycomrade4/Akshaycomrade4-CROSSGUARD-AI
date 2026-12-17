import axios from 'axios';
import { appConfig } from '@/config/appConfig';
import { firebaseAuth } from '@/firebase/firebase';

export const apiClient = axios.create({
  baseURL: appConfig.apiBaseUrl,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

async function getValidFirebaseToken(forceRefresh = false) {
  if (!firebaseAuth) return null;

  // Wait briefly if Firebase auth is still finishing initial state hydration
  let currentUser = firebaseAuth.currentUser;
  if (!currentUser && typeof firebaseAuth.authStateReady === 'function') {
    try {
      await firebaseAuth.authStateReady();
      currentUser = firebaseAuth.currentUser;
    } catch {
      currentUser = null;
    }
  }

  if (!currentUser) return null;
  return currentUser.getIdToken(forceRefresh);
}

// Attach a valid Firebase ID token to every outgoing backend request
apiClient.interceptors.request.use(async (config) => {
  try {
    const token = await getValidFirebaseToken(false);
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Public endpoints such as /health can proceed without a token
  }
  return config;
});

// Handle HTTP 401 by forcing a single token refresh retry before surfacing an auth error
apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error?.config;
    if (error?.response?.status === 401 && originalRequest && !originalRequest._retriedAuth) {
      originalRequest._retriedAuth = true;
      try {
        const refreshedToken = await getValidFirebaseToken(true);
        if (refreshedToken) {
          originalRequest.headers.Authorization = `Bearer ${refreshedToken}`;
          return apiClient(originalRequest);
        }
      } catch {
        // Token refresh failed; surface normalized 401 error
      }

      const authError = new Error(
        error?.response?.data?.detail ||
          'Unauthorized (HTTP 401). Please sign in again or verify Firebase Admin configuration on the backend.'
      );
      authError.status = 401;
      return Promise.reject(authError);
    }
    return Promise.reject(error);
  }
);

export async function checkBackendHealth() {
  try {
    const response = await apiClient.get('/health', { timeout: 3000 });
    return {
      connected: true,
      data: response.data,
    };
  } catch {
    return {
      connected: false,
      reason: `FastAPI backend is unreachable at ${appConfig.apiBaseUrl}.`,
    };
  }
}

export async function verifyBackendSession() {
  const response = await apiClient.get('/api/auth/me', { timeout: 8000 });
  return response.data;
}
