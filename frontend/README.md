# CROSSGUARD AI – Frontend Command Centre

**Intelligent Road Intersection Collision Prevention System**  
Developed for the **IIT Madras Road Safety Innovation Challenge & Hackathon 2027**.

## Phase 1 Scope (Frontend + Firebase Authentication)
This repository contains the complete React + Vite frontend command centre with:
- Real **Firebase Authentication** (Spark plan, Email/Password sign-up, login, password reset, persistent sessions, protected routes).
- **8 Command Modules**: Overview, Live Monitoring (local MP4 video preview + illustrative UI overlay), Risk Analysis, Hotspot Map (Leaflet + OpenStreetMap), Analytics, Incident History (with CSV export), Camera Configuration (with interactive Polygon Zone Editor), and Settings.
- **Honest Demo Data Architecture**: All telemetry, risk events, and sample Bengaluru camera locations are served from `src/data/demoData.js` via FastAPI-ready adapters in `src/services/api/`, clearly marked as `DEMO DATA` until the Phase 2 Python FastAPI + YOLO/ByteTrack backend is connected.

## Local Setup

1. Install dependencies:
   ```bash
   cd frontend
   npm install
   ```

2. Configure Firebase environment variables:
   ```bash
   cp .env.example .env
   ```
   Fill in your Firebase Web App credentials in `.env`:
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
   - `VITE_API_BASE_URL=http://localhost:8000`

3. Run the development server:
   ```bash
   npm run dev
   ```

4. Build for production:
   ```bash
   npm run build
   ```
