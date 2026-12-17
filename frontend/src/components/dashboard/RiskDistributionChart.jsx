import React from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/common/ui/Card';
import { Badge } from '@/components/common/ui/Badge';
import { DemoBadge } from '@/components/common/StatusBadges';

export function RiskDistributionChart({ highCount, mediumCount, lowCount, isLive = false }) {
  const chartData = [
    { name: 'HIGH Risk', value: highCount, color: '#EF4444' },
    { name: 'MEDIUM Risk', value: mediumCount, color: '#F59E0B' },
    { name: 'LOW Risk', value: lowCount, color: '#22C55E' },
  ];

  const total = highCount + mediumCount + lowCount;

  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>Risk Distribution</CardTitle>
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
            ? 'Actual stored incident severity breakdown in SQLite'
            : 'Classified interaction severity breakdown (Demo)'}
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col justify-between gap-4 pt-4">
        {total === 0 ? (
          <div className="flex h-[200px] items-center justify-center rounded-xl border border-dashed border-slate-800 px-4 text-center text-xs text-slate-400">
            0 incidents logged for the active date range.
          </div>
        ) : (
          <div className="h-[200px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={80}
                  paddingAngle={3}
                  stroke="none"
                >
                  {chartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#111C2E',
                    borderColor: '#334155',
                    borderRadius: '0.5rem',
                    fontSize: '12px',
                    color: '#F8FAFC',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        )}

        <div className="space-y-2">
          {chartData.map((item) => {
            const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
            return (
              <div
                key={item.name}
                className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#0B1220] px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="font-medium text-slate-200">{item.name}</span>
                </div>
                <div className="font-mono text-slate-300">
                  {item.value} <span className="text-slate-500">({pct}%)</span>
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
