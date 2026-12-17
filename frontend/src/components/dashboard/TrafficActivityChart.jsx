import React, { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/common/ui/Card';
import { Badge } from '@/components/common/ui/Badge';
import { DemoBadge } from '@/components/common/StatusBadges';

export function TrafficActivityChart({ hourlyData = [], dailyData = [], isLive = false }) {
  const [timeframe, setTimeframe] = useState('daily');
  const [dailyMetricMode, setDailyMetricMode] = useState('unique'); // 'unique' | 'frames'

  const activeData = timeframe === 'hourly' ? hourlyData : dailyData;
  const xKey = timeframe === 'hourly' ? 'hour' : 'day';

  return (
    <Card className="h-full">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <CardTitle>
              {timeframe === 'daily' ? 'Daily Traffic & Detections' : 'Hourly Incident Trend'}
            </CardTitle>
            {isLive ? (
              <Badge variant="low" className="font-mono text-[10px]">
                SQLITE
              </Badge>
            ) : (
              <DemoBadge />
            )}
          </div>
          <CardDescription>
            {isLive
              ? timeframe === 'daily'
                ? dailyMetricMode === 'unique'
                  ? 'Deduplicated unique tracked objects per day (never sums raw frame detections)'
                  : 'Raw per-frame YOLO detections across processed videos grouped by date'
                : 'SQLite risk incidents grouped by UTC timestamp hour'
              : 'Sample demonstration traffic profile (backend offline)'}
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {timeframe === 'daily' && isLive && (
            <div className="inline-flex rounded-lg border border-slate-800 bg-[#0B1220] p-1">
              <button
                type="button"
                onClick={() => setDailyMetricMode('unique')}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  dailyMetricMode === 'unique'
                    ? 'bg-cyan-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Unique Tracked
              </button>
              <button
                type="button"
                onClick={() => setDailyMetricMode('frames')}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  dailyMetricMode === 'frames'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Frame Dets
              </button>
            </div>
          )}

          <div className="inline-flex rounded-lg border border-slate-800 bg-[#0B1220] p-1">
            <button
              type="button"
              onClick={() => setTimeframe('daily')}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                timeframe === 'daily'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Daily
            </button>
            <button
              type="button"
              onClick={() => setTimeframe('hourly')}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                timeframe === 'hourly'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Hourly
            </button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-4">
        {activeData.length === 0 ? (
          <div className="flex h-[280px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 p-6 text-center">
            <p className="text-sm font-medium text-slate-300">
              No SQLite data recorded for this window yet
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-400">
              Upload and process a road video in Live Monitoring (or adjust the date filter) to
              populate daily traffic counts and hourly incident trends.
            </p>
          </div>
        ) : (
          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              {timeframe === 'daily' ? (
                <BarChart data={activeData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E2F4A" vertical={false} />
                  <XAxis
                    dataKey={xKey}
                    stroke="#64748B"
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                    tickLine={false}
                  />
                  <YAxis
                    stroke="#64748B"
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#111C2E',
                      borderColor: '#334155',
                      borderRadius: '0.5rem',
                      fontSize: '12px',
                      color: '#F8FAFC',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  {isLive && dailyMetricMode === 'unique' ? (
                    <>
                      <Bar dataKey="uniquePedestrians" name="Unique Pedestrians" fill="#22D3EE" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="uniqueMotorcycles" name="Unique Motorcycles" fill="#F97316" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="uniqueCars" name="Unique Cars" fill="#3B82F6" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="uniqueObjects" name="Total Unique IDs" fill="#10B981" radius={[3, 3, 0, 0]} />
                    </>
                  ) : isLive ? (
                    <>
                      <Bar dataKey="pedestrians" name="Pedestrians (Frames)" fill="#22D3EE" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="motorcycles" name="Motorcycles (Frames)" fill="#F97316" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="cars" name="Cars (Frames)" fill="#3B82F6" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="buses" name="Buses (Frames)" fill="#EAB308" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="trucks" name="Trucks (Frames)" fill="#D946EF" radius={[3, 3, 0, 0]} />
                    </>
                  ) : (
                    <>
                      <Bar dataKey="pedestrians" name="Pedestrians (Demo)" fill="#22D3EE" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="twoWheelers" name="Two-Wheelers (Demo)" fill="#3B82F6" radius={[3, 3, 0, 0]} />
                    </>
                  )}
                </BarChart>
              ) : (
                <LineChart data={activeData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E2F4A" vertical={false} />
                  <XAxis
                    dataKey={xKey}
                    stroke="#64748B"
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                    tickLine={false}
                  />
                  <YAxis
                    stroke="#64748B"
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#111C2E',
                      borderColor: '#334155',
                      borderRadius: '0.5rem',
                      fontSize: '12px',
                      color: '#F8FAFC',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  {isLive ? (
                    <>
                      <Line type="monotone" dataKey="highRisk" name="High Risk" stroke="#EF4444" strokeWidth={2.2} dot={{ r: 3 }} />
                      <Line type="monotone" dataKey="mediumRisk" name="Medium Risk" stroke="#F59E0B" strokeWidth={2} dot={{ r: 3 }} />
                      <Line type="monotone" dataKey="lowRisk" name="Low Risk" stroke="#22C55E" strokeWidth={2} dot={{ r: 2 }} />
                    </>
                  ) : (
                    <>
                      <Line type="monotone" dataKey="pedestrians" name="Pedestrians (Demo)" stroke="#22D3EE" strokeWidth={2} />
                      <Line type="monotone" dataKey="twoWheelers" name="Two-Wheelers (Demo)" stroke="#3B82F6" strokeWidth={2} />
                    </>
                  )}
                </LineChart>
              )}
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
