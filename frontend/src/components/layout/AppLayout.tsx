import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Map,
  Activity,
  Camera,
  BarChart3,
  MessageSquareWarning,
  ClipboardCheck,
  Bot,
  Bell,
  ShieldCheck,
  Settings,
  Menu,
  X,
  Search,
  LogOut,
  ChevronRight,
  Check,
  Database,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useDataMode } from '../../contexts/DataModeContext';
import { BrandLogo } from '../common/BrandLogo';
import { DemoDataBanner } from '../common/StateBlocks';
import { api } from '../../services/api';
import { DataMode, UserRole } from '../../types';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles?: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Command Centre', icon: LayoutDashboard },
  { to: '/digital-twin', label: 'GIS Digital Twin', icon: Map },
  { to: '/drain-intelligence', label: 'Drain Intelligence', icon: Activity },
  { to: '/image-inspection', label: 'AI Image Inspection', icon: Camera },
  { to: '/analytics', label: 'Predictive Analytics', icon: BarChart3 },
  { to: '/citizen-reporting', label: 'Citizen Reporting', icon: MessageSquareWarning },
  {
    to: '/officer-workspace',
    label: 'Officer Workspace',
    icon: ClipboardCheck,
    roles: ['SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER', 'TECHNICAL_OPERATOR'],
  },
  { to: '/ai-assistant', label: 'AI Assistant', icon: Bot },
  { to: '/alerts', label: 'Alerts & Rules', icon: Bell },
  {
    to: '/security',
    label: 'Security & Audit',
    icon: ShieldCheck,
    roles: ['SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'TECHNICAL_OPERATOR'],
  },
  { to: '/settings', label: 'Settings', icon: Settings },
];

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Command Centre',
  '/digital-twin': 'Drainage Digital Twin / GIS',
  '/drain-intelligence': 'Drain Intelligence & Telemetry',
  '/image-inspection': 'AI Image Inspection',
  '/analytics': 'Predictive Analytics & Risk Engine',
  '/citizen-reporting': 'Citizen Reporting Portal',
  '/officer-workspace': 'Municipal Officer Workspace',
  '/ai-assistant': 'DRAINCAST AI Assistant',
  '/alerts': 'Unified Alert Centre',
  '/security': 'Security & Audit Trail',
  '/settings': 'Platform Settings',
};

export function AppLayout() {
  const { user, logout } = useAuth();
  const { dataMode, setDataMode, globalSearch, setGlobalSearch } = useDataMode();
  const location = useLocation();
  const navigate = useNavigate();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);
  const notifContainerRef = useRef<HTMLDivElement>(null);
  const profileContainerRef = useRef<HTMLDivElement>(null);

  const visibleNav = NAV_ITEMS.filter((item) => !item.roles || (user && item.roles.includes(user.role)));

  const loadNotifications = async () => {
    try {
      const res = await api.get('/notifications');
      setNotifications(res.data.data || []);
    } catch {
      // Ignore notification background fetch errors
    }
  };

  useEffect(() => {
    loadNotifications();
  }, [location.pathname]);

  useEffect(() => {
    document.title = `${ROUTE_TITLES[location.pathname] || 'Workspace'} | DRAINCAST AI`;
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setProfileOpen(false);
        setMobileOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (notifContainerRef.current && !notifContainerRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (profileContainerRef.current && !profileContainerRef.current.contains(target)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, []);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const markRead = async (id: string) => {
    try {
      await api.patch(`/notifications/${id}/read`);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    } catch {
      // ignore
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const currentPageTitle = ROUTE_TITLES[location.pathname] || 'Workspace';

  const renderSidebarLinks = (onClickItem?: () => void) => (
    <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Primary Navigation">
      {visibleNav.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={onClickItem}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-white ring-1 ring-inset ring-[#77aaee] text-[#273d81] font-semibold'
                  : 'text-slate-600 hover:bg-[#f0f6fe] hover:text-[#2d53c8]'
              }`
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex text-[#102A43]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-[#3666da] focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white text-[#1c274f] border-r border-slate-200 z-30">
        <div className="flex h-16 items-center px-5 border-b border-slate-200">
          <Link to="/dashboard">
            <BrandLogo dark={false} />
          </Link>
        </div>
        {renderSidebarLinks()}
        <div className="border-t border-slate-200 p-4 text-[11px] text-slate-500">
          <div className="font-semibold text-slate-800">Team AQUA KAVACHA AI</div>
          <div className="mt-0.5 leading-snug">
            Sense &rarr; Analyse &rarr; Assess &rarr; Verify &rarr; Act
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#102A43]/60 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative flex w-72 max-w-[85vw] flex-col bg-white text-[#1c274f] shadow-xl z-10">
            <div className="flex h-16 items-center justify-between px-4 border-b border-slate-200">
              <BrandLogo dark={false} />
              <button
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-1.5 text-slate-600 hover:bg-[#f0f6fe] hover:text-[#2d53c8]"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderSidebarLinks(() => setMobileOpen(false))}
            <div className="border-t border-slate-200 p-4 text-[11px] text-slate-500">
              <div className="font-semibold text-slate-800">DRAINCAST AI &middot; AQUA KAVACHA AI</div>
              <div className="mt-0.5">Predictive Urban Drainage Intelligence</div>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="dc-command flex flex-1 flex-col lg:pl-64 min-w-0">
        {/* Top Navigation Bar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 lg:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* Breadcrumbs */}
            <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 truncate">
              <Link to="/dashboard" className="font-medium text-slate-600 hover:text-[#3666da]">
                DRAINCAST AI
              </Link>
              <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
              <span className="font-semibold text-[#102A43] truncate">{currentPageTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Search */}
            <div className="relative hidden md:block w-56 xl:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search drain ID, zone, alert..."
                className="w-full rounded-full border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-[#102A43] placeholder:text-slate-500 focus:border-[#3666da] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3666da]/15"
              />
            </div>

            {/* Data Provenance Mode Switcher */}
            <div className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2 py-1">
              <Database className="h-3.5 w-3.5 text-[#3666da]" />
              <select
                aria-label="Data provenance mode filter"
                value={dataMode}
                onChange={(e) => setDataMode(e.target.value as DataMode)}
                className="bg-transparent text-xs font-medium text-[#102A43] focus:outline-none cursor-pointer"
              >
                <option value="all">All Sources (Demo + Live)</option>
                <option value="demo">Demo Mode Only</option>
                <option value="production">Production Only</option>
              </select>
            </div>

            {/* Notification Centre */}
            <div className="relative" ref={notifContainerRef}>
              <button
                type="button"
                aria-expanded={notifOpen}
                aria-haspopup="true"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setProfileOpen(false);
                }}
                className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                aria-label="Open notifications"
              >
                <Bell className="h-5 w-5" />
                {unreadCount > 0 && (
                  <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#DC4545] px-1 text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl border border-slate-200 bg-white shadow-elevated z-40">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#102A43]">
                      Notification Centre
                    </span>
                    <Link
                      to="/alerts"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs font-medium text-[#3666da] hover:underline"
                    >
                      View Alerts
                    </Link>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500">No recent notifications.</div>
                    ) : (
                      notifications.slice(0, 6).map((n) => (
                        <div
                          key={n.id}
                          className={`p-3 text-xs ${n.isRead ? 'bg-white' : 'bg-sky-50/50'}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-semibold text-[#102A43]">{n.title}</p>
                            {!n.isRead && (
                              <button
                                onClick={() => markRead(n.id)}
                                title="Mark as read"
                                className="rounded p-0.5 text-[#3666da] hover:bg-sky-100"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                          <p className="mt-0.5 text-slate-600 line-clamp-2">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* User Profile Menu */}
            <div className="relative" ref={profileContainerRef}>
              <button
                type="button"
                aria-expanded={profileOpen}
                aria-haspopup="true"
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-2.5 py-1.5 text-left hover:bg-slate-50"
              >
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#102A43] text-xs font-bold text-white">
                  {user?.name?.charAt(0).toUpperCase() || 'U'}
                </div>
                <div className="hidden sm:block leading-tight">
                  <div className="text-xs font-semibold text-[#102A43] max-w-[110px] truncate">
                    {user?.name}
                  </div>
                  <div className="text-[10px] font-medium text-slate-500">
                    {user?.role.replace(/_/g, ' ')}
                  </div>
                </div>
              </button>

              {profileOpen && (
                <div className="absolute right-0 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-elevated z-40">
                  <div className="border-b border-slate-100 px-3 py-2">
                    <div className="text-xs font-semibold text-[#102A43]">{user?.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">{user?.email}</div>
                    <div className="mt-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                      {user?.role}
                    </div>
                  </div>
                  <Link
                    to="/settings"
                    onClick={() => setProfileOpen(false)}
                    className="mt-1 flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Settings className="h-4 w-4" /> Profile &amp; Settings
                  </Link>
                  <button
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#DC4545] hover:bg-red-50"
                  >
                    <LogOut className="h-4 w-4" /> Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Permanent Demo Provenance Banner when demo data is in scope */}
        <DemoDataBanner dataMode={dataMode} />

        {/* Page Content */}
        <main id="main-content" tabIndex={-1} className="flex-1 p-4 sm:p-6 xl:p-8 max-w-[1600px] w-full mx-auto focus:outline-none">
          <Outlet />
        </main>

        {/* Footer */}
        <footer className="border-t border-slate-200 bg-white px-6 py-3 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="font-semibold text-[#102A43]">DRAINCAST AI</span> &mdash; Predictive Urban
            Drainage Intelligence &amp; Waterlogging Decision Support Platform
          </div>
          <div>Built by Team <span className="font-semibold text-[#3666da]">AQUA KAVACHA AI</span></div>
        </footer>
      </div>
    </div>
  );
}
