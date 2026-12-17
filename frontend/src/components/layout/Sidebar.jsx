import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Camera,
  ChevronLeft,
  ChevronRight,
  History,
  LayoutDashboard,
  LogOut,
  MapPin,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Video,
  X,
} from 'lucide-react';
import { cn } from '@/utils/cn';
import { appConfig } from '@/config/appConfig';
import { useAuth } from '@/hooks/useAuth';
import { useAppData } from '@/hooks/useAppData';

export const navItems = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/monitoring', label: 'Live Monitoring', icon: Video },
  { to: '/risk-analysis', label: 'Risk Analysis', icon: ShieldAlert },
  { to: '/hotspots', label: 'Hotspot Map', icon: MapPin },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/history', label: 'Incident History', icon: History },
  { to: '/cameras', label: 'Camera Configuration', icon: Camera },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function Sidebar({ collapsed, onToggleCollapse, mobileOpen, onCloseMobile }) {
  const { user, logout } = useAuth();
  const { backendConnected } = useAppData();
  const displayName = user?.displayName || 'Operator';
  const email = user?.email || 'No email';
  const initials = displayName
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleLogout = async () => {
    try {
      await logout();
    } catch {
      // Auth state listener handles redirect
    }
  };

  const sidebarContent = (isMobile = false) => (
    <aside
      className={cn(
        'flex h-full flex-col border-r border-slate-800/90 bg-[#111C2E] text-slate-200 transition-all duration-200',
        !isMobile && (collapsed ? 'w-[74px]' : 'w-64'),
        isMobile && 'w-72'
      )}
    >
      {/* Brand header */}
      <div className="flex h-16 items-center justify-between border-b border-slate-800/80 px-4">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-blue-500/40 bg-blue-500/15 text-blue-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-wider text-white">
                {appConfig.appName}
              </p>
              <p className="truncate text-[10px] font-medium text-cyan-400">
                COLLISION PREVENTION
              </p>
            </div>
          )}
        </div>

        {isMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
            aria-label="Close navigation menu"
          >
            <X className="h-5 w-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleCollapse}
            className="hidden rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white lg:inline-flex"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      {/* Navigation links */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-2.5 py-4" aria-label="Main navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={isMobile ? onCloseMobile : undefined}
              title={collapsed && !isMobile ? item.label : undefined}
              className={({ isActive }) =>
                cn(
                  'group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-blue-600/15 text-white border border-blue-500/30'
                    : 'text-slate-400 hover:bg-[#162338] hover:text-slate-100 border border-transparent',
                  collapsed && !isMobile && 'justify-center px-2'
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full bg-cyan-400" />
                  )}
                  <Icon
                    className={cn(
                      'h-4 w-4 shrink-0',
                      isActive ? 'text-cyan-400' : 'text-slate-400 group-hover:text-slate-200'
                    )}
                  />
                  {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      {/* System operational status */}
      {(!collapsed || isMobile) && (
        <div className="mx-3 mb-3 rounded-lg border border-slate-800 bg-[#0B1220] px-3 py-2.5">
          <div className="flex items-center gap-2 text-[11px] font-medium text-slate-300">
            <Activity
              className={`h-3.5 w-3.5 ${backendConnected ? 'text-emerald-400' : 'text-amber-400'}`}
            />
            <span>{backendConnected ? 'Monitoring System' : 'System Offline'}</span>
          </div>
          <p className="mt-0.5 text-[10px] text-slate-500">
            {backendConnected
              ? 'AI Monitoring Active'
              : 'Monitoring service unavailable'}
          </p>
        </div>
      )}

      {/* User profile + logout footer */}
      <div className="border-t border-slate-800/80 p-3">
        <div
          className={cn(
            'flex items-center gap-2.5 rounded-lg bg-[#162338]/70 p-2',
            collapsed && !isMobile && 'justify-center'
          )}
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600/25 font-mono text-xs font-semibold text-blue-300 border border-blue-500/30">
            {initials || 'OP'}
          </div>
          {(!collapsed || isMobile) && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-slate-100">{displayName}</p>
              <p className="truncate text-[11px] text-slate-400">{email}</p>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className={cn(
            'mt-2 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-red-500/15 hover:text-red-300',
            collapsed && !isMobile && 'justify-center px-2'
          )}
          title="Logout"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {(!collapsed || isMobile) && <span>Sign Out</span>}
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <div className="hidden lg:block lg:shrink-0">{sidebarContent(false)}</div>

      {/* Mobile drawer overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarContent(true)}</div>
        </div>
      )}
    </>
  );
}
