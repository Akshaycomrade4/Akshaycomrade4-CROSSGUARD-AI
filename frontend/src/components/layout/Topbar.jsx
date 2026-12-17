import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronRight,
  LogOut,
  Menu,
  Search,
  Settings,
  User,
} from 'lucide-react';
import { Badge } from '@/components/common/ui/Badge';
import { DemoBadge } from '@/components/common/StatusBadges';
import { NotificationDropdown } from '@/components/layout/NotificationDropdown';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/common/ui/DropdownMenu';
import { useAuth } from '@/hooks/useAuth';
import { useAppData } from '@/hooks/useAppData';

const routeMeta = {
  '/dashboard': { title: 'Command Overview', breadcrumb: 'Overview' },
  '/monitoring': { title: 'Live Monitoring', breadcrumb: 'Live Monitoring' },
  '/risk-analysis': { title: 'Risk Analysis', breadcrumb: 'Risk Analysis' },
  '/hotspots': { title: 'Hotspot Map', breadcrumb: 'Hotspot Map' },
  '/analytics': { title: 'Safety Analytics', breadcrumb: 'Analytics' },
  '/history': { title: 'Incident History', breadcrumb: 'Incident History' },
  '/cameras': { title: 'Camera Configuration', breadcrumb: 'Camera Configuration' },
  '/settings': { title: 'System Settings', breadcrumb: 'Settings' },
};

export function Topbar({ onOpenMobileMenu }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { globalSearch, setGlobalSearch, backendConnected } = useAppData();

  const meta = routeMeta[location.pathname] || {
    title: 'CROSSGUARD AI',
    breadcrumb: 'Dashboard',
  };

  const displayName = user?.displayName || 'Operator';
  const email = user?.email || '';

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (globalSearch.trim() && location.pathname !== '/history' && location.pathname !== '/risk-analysis') {
      navigate('/history');
    }
  };

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-800/90 bg-[#0B1220]/95 px-4 backdrop-blur sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700/80 bg-[#162338] text-slate-300 hover:text-white lg:hidden"
          aria-label="Open navigation menu"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <Link to="/dashboard" className="hover:text-cyan-400">
              CROSSGUARD AI
            </Link>
            <ChevronRight className="h-3 w-3 text-slate-600" />
            <span className="truncate text-slate-300">{meta.breadcrumb}</span>
          </div>
          <h1 className="truncate text-base font-semibold tracking-tight text-white">
            {meta.title}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-2.5 sm:gap-3">
        {/* Global search */}
        <form onSubmit={handleSearchSubmit} className="relative hidden md:block">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input
            type="search"
            value={globalSearch}
            onChange={(e) => setGlobalSearch(e.target.value)}
            placeholder="Search event, camera, ID..."
            className="h-9 w-56 rounded-lg border border-slate-700/80 bg-[#111C2E] pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 lg:w-64"
            aria-label="Global search"
          />
        </form>

        <div className="hidden sm:block">
          {backendConnected ? (
            <Badge variant="low" className="text-[10px] tracking-wider uppercase">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              System Operational
            </Badge>
          ) : (
            <DemoBadge label="OFFLINE PREVIEW" />
          )}
        </div>

        <NotificationDropdown />

        {/* User profile dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex h-9 items-center gap-2 rounded-lg border border-slate-700/80 bg-[#162338] px-2.5 text-left transition-colors hover:border-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-500"
              aria-label="User menu"
            >
              <div className="flex h-6 w-6 items-center justify-center rounded-md bg-blue-600/25 text-blue-300">
                <User className="h-3.5 w-3.5" />
              </div>
              <span className="hidden max-w-[120px] truncate text-xs font-medium text-slate-200 sm:inline">
                {displayName}
              </span>
            </button>
          </DropdownMenuTrigger>

          <DropdownMenuContent align="end" className="w-60">
            <div className="border-b border-slate-800 px-3 py-2.5">
              <p className="truncate text-xs font-semibold text-white">{displayName}</p>
              <p className="truncate text-[11px] text-slate-400">{email}</p>
            </div>
            <DropdownMenuItem onSelect={() => navigate('/settings')}>
              <Settings className="h-3.5 w-3.5 text-slate-400" />
              Account &amp; System Settings
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => logout()}
              className="text-red-300 focus:bg-red-500/15 focus:text-red-200"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
