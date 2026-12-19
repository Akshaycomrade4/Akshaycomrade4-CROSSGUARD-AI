export const appConfig = {
  appName: 'CROSSGUARD AI',
  appSubtitle: 'Intelligent Road Intersection Collision Prevention System',
  eventContext: 'IIT Madras Road Safety Innovation Challenge & Hackathon 2027',
  version: '2.0.0',
  apiBaseUrl:
    import.meta.env.VITE_API_BASE_URL ||
    (import.meta.env.PROD
      ? 'https://crossguard-ai-backend.onrender.com'
      : 'http://localhost:8000'),
  isDemoMode: false,
  backendStatus: 'System Offline',
  aiEngineStatus: 'AI Monitoring Standby',
  mapConfig: {
    defaultCenter: [12.9716, 77.5946],
    defaultZoom: 12,
    tileUrl: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
  zoneTypes: [
    {
      id: 'road_region',
      label: 'Road Region Polygon',
      kind: 'polygon',
      color: '#14B8A6',
      fill: 'rgba(20, 184, 166, 0.16)',
      description: 'Active roadway surface boundary; filters out off-road background pedestrians.',
    },
    {
      id: 'pedestrian_crossing',
      label: 'Pedestrian Crossing Zone',
      kind: 'polygon',
      color: '#22D3EE',
      fill: 'rgba(34, 211, 238, 0.22)',
      description: 'Crosswalk corridor monitored for pedestrian occupancy and vehicle intrusions.',
    },
    {
      id: 'vehicle_lane',
      label: 'Vehicle Lane',
      kind: 'polygon',
      color: '#60A5FA',
      fill: 'rgba(96, 165, 250, 0.20)',
      description: 'Primary motorized traffic lane corridor.',
    },
    {
      id: 'motorcycle_approach',
      label: 'Motorcycle Approach Zone',
      kind: 'polygon',
      color: '#3B82F6',
      fill: 'rgba(59, 130, 246, 0.22)',
      description: 'Inbound lane vector where two-wheelers filter or weave toward intersection.',
    },
    {
      id: 'conflict_zone',
      label: 'Conflict Zone',
      kind: 'polygon',
      color: '#EF4444',
      fill: 'rgba(239, 68, 68, 0.24)',
      description: 'Primary overlap area where pedestrian and vehicle paths intersect.',
    },
    {
      id: 'restricted_zone',
      label: 'Restricted Zone',
      kind: 'polygon',
      color: '#EC4899',
      fill: 'rgba(236, 72, 153, 0.22)',
      description: 'Pedestrian-only or no-entry area triggering alerts if entered by vehicles.',
    },
    {
      id: 'warning_zone',
      label: 'Warning Zone',
      kind: 'polygon',
      color: '#F59E0B',
      fill: 'rgba(245, 158, 11, 0.22)',
      description: 'Buffer perimeter triggering early amber warnings prior to conflict entry.',
    },
    {
      id: 'counting_line',
      label: 'Virtual Counting Line (2-Point)',
      kind: 'line',
      color: '#22C55E',
      fill: 'rgba(34, 197, 94, 0.22)',
      description: '2-point virtual line counting unique tracked objects & crossing direction.',
    },
  ],
};
