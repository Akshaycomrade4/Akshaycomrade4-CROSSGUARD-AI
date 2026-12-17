import React from 'react';
import {
  AlertTriangle,
  Bell,
  CameraOff,
  CheckCheck,
  CheckCircle2,
  ShieldAlert,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/common/ui/DropdownMenu';
import { Badge } from '@/components/common/ui/Badge';
import { useAppData } from '@/hooks/useAppData';
import { formatShortTime } from '@/utils/formatters';

function getNotificationIcon(category) {
  switch (category) {
    case 'high_risk':
      return <ShieldAlert className="h-4 w-4 text-red-400" />;
    case 'medium_risk':
      return <AlertTriangle className="h-4 w-4 text-amber-400" />;
    case 'camera_offline':
      return <CameraOff className="h-4 w-4 text-red-400" />;
    default:
      return <CheckCircle2 className="h-4 w-4 text-cyan-400" />;
  }
}

export function NotificationDropdown() {
  const {
    notifications,
    unreadCount,
    backendConnected,
    markAllNotificationsRead,
    toggleNotificationRead,
  } = useAppData();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700/80 bg-[#162338] text-slate-300 transition-colors hover:border-slate-600 hover:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          aria-label="Open notifications"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 font-mono text-[10px] font-bold text-white">
              {unreadCount}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent className="w-80 p-0 sm:w-96" align="end">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-white">Notifications</span>
            {backendConnected ? (
              <Badge variant="low" className="font-mono text-[10px]">
                SQLITE
              </Badge>
            ) : (
              <Badge variant="demo" className="text-[10px]">
                DEMO
              </Badge>
            )}
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllNotificationsRead}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-cyan-400 hover:text-cyan-300"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark all read
            </button>
          )}
        </div>

        <div className="max-h-80 divide-y divide-slate-800/70 overflow-y-auto">
          {notifications.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-400">
              No SQLite alerts, offline cameras, or completed video jobs yet.
            </div>
          ) : (
            notifications.map((notif) => (
              <button
                key={notif.id}
                type="button"
                onClick={() => toggleNotificationRead(notif.id)}
                className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-[#162338] ${
                  notif.read ? 'opacity-65' : 'bg-[#162338]/40'
                }`}
              >
                <div className="mt-0.5 shrink-0">
                  {getNotificationIcon(notif.type || notif.category)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-semibold text-slate-100">
                      {notif.title}
                    </p>
                    {!notif.read && (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-cyan-400" />
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    {notif.message}
                  </p>
                  <p className="mt-1 font-mono text-[10px] text-slate-500">
                    {formatShortTime(notif.timestamp)} &bull; Click to mark{' '}
                    {notif.read ? 'unread' : 'read'}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="border-t border-slate-800 bg-[#0B1220] px-4 py-2 text-[10px] text-slate-400">
          {backendConnected
            ? 'Synced from SQLite incidents, camera status, and video processing jobs.'
            : 'Demonstration alerts only. Live notifications activate when FastAPI connects.'}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
