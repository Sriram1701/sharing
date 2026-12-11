import {
  Activity,
  Archive,
  Bell,
  Clock,
  Cloud,
  Download,
  FileText,
  FolderOpen,
  Home,
  Image,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  Shield,
  Smartphone,
  Stethoscope,
  Sun,
  UploadCloud,
  Users,
  Video,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { usePwaStatus } from '@/hooks/usePwaStatus';
import { formatBytes } from '@/lib/format';

export interface NavItem {
  id: string;
  label: string;
  to: string;
  icon: typeof Home;
  adminOnly?: boolean;
  clinicalOnly?: boolean;
  dividerAfter?: boolean;
}

export const SIDEBAR_NAV_ITEMS: readonly NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', to: '/dashboard', icon: Home },
  {
    id: 'patients',
    label: 'Patient Records',
    to: '/patients',
    icon: Stethoscope,
    clinicalOnly: true,
    dividerAfter: true,
  },
  { id: 'all-files', label: 'All Files', to: '/files', icon: FolderOpen },
  { id: 'photos', label: 'Photos', to: '/photos', icon: Image },
  { id: 'videos', label: 'Videos', to: '/videos', icon: Video },
  { id: 'documents', label: 'Documents', to: '/documents', icon: FileText },
  { id: 'archives', label: 'Archives', to: '/archives', icon: Archive, dividerAfter: true },
  { id: 'my-uploads', label: 'My Uploads', to: '/my-uploads', icon: UploadCloud },
  { id: 'recent-uploads', label: 'Recent Uploads', to: '/recent', icon: Clock },
  { id: 'downloads', label: 'Downloads', to: '/downloads', icon: Download, dividerAfter: true },
  { id: 'members', label: 'Members', to: '/members', icon: Users },
  { id: 'activity', label: 'Activity History', to: '/activity', icon: Activity },
  { id: 'settings', label: 'Settings', to: '/settings', icon: Settings },
  { id: 'admin', label: 'Admin Panel', to: '/admin', icon: Shield, adminOnly: true },
];

export function AppShell({
  children,
  searchQuery,
  onSearchChange,
  onOpenUpload,
}: {
  children: ReactNode;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenUpload: () => void;
}) {
  const { profile, storageUsage, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const pwa = usePwaStatus();
  const navigate = useNavigate();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  const isAdmin = profile?.role === 'ADMIN';
  const isClinical = profile?.role === 'ADMIN' || profile?.role === 'DOCTOR';
  const visibleNavItems = SIDEBAR_NAV_ITEMS.filter(
    (item) => (!item.adminOnly || isAdmin) && (!item.clinicalOnly || isClinical),
  );

  const usagePercent = storageUsage ? Math.min(100, Math.round(storageUsage.usagePercent)) : 0;
  const warningLevel = storageUsage?.warningLevel ?? 0;

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  const sidebarContent = (
    <div className="flex h-full flex-col text-white">
      <div className="flex items-center justify-between px-5 pt-5 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
            <Cloud className="h-6 w-6 text-white" />
          </div>
          <div>
            <div className="text-lg font-bold tracking-tight">TeamVault</div>
            <div className="text-[11px] text-blue-100/80">Share • Store • Access</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="rounded-lg p-1.5 text-blue-100 hover:bg-white/10 lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-2" aria-label="Main navigation">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.id}>
              <NavLink
                to={item.to}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-blue-500/85 text-white shadow-sm ring-1 ring-white/25'
                      : 'text-blue-100/90 hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
              {item.dividerAfter ? <div className="my-2 border-t border-white/10" /> : null}
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            void handleLogout();
          }}
          className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-blue-100/90 transition-colors hover:bg-white/10 hover:text-white"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span>Logout</span>
        </button>
      </nav>

      <div className="border-t border-white/15 p-4">
        <div className="grid grid-cols-2 rounded-full bg-white/10 p-1">
          <button
            type="button"
            onClick={() => setTheme('light')}
            className={`flex items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-semibold transition ${
              theme === 'light' ? 'bg-white text-blue-900 shadow-xs' : 'text-blue-100'
            }`}
          >
            <Sun className="h-3.5 w-3.5" />
            Light
          </button>
          <button
            type="button"
            onClick={() => setTheme('dark')}
            className={`flex items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-semibold transition ${
              theme === 'dark' ? 'bg-slate-900 text-white shadow-xs' : 'text-blue-100'
            }`}
          >
            <Moon className="h-3.5 w-3.5" />
            Dark
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F4F7FB] text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="tv-sidebar-gradient hidden w-64 shrink-0 lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="tv-sidebar-gradient relative z-10 w-72 max-w-[85vw] shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col pb-20 lg:pb-0">
        {!pwa.isOnline ? (
          <div className="flex items-center justify-center gap-2 bg-amber-500 px-4 py-1.5 text-xs font-semibold text-slate-950">
            <WifiOff className="h-3.5 w-3.5" />
            Offline mode — cloud file operations resume when your connection returns.
          </div>
        ) : null}

        {/* Top Header */}
        <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 px-4 py-3 backdrop-blur-md lg:px-6 dark:border-slate-800 dark:bg-slate-900/90">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-xl border border-slate-200 p-2 text-slate-700 hover:bg-slate-100 lg:hidden dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="relative max-w-xl flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search files, members..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-4 pl-10 text-sm text-slate-900 outline-hidden transition focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-900"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenUpload}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-700"
              >
                <UploadCloud className="h-4 w-4" />
                <span className="hidden sm:inline">Upload</span>
              </button>

              {pwa.canInstallPrompt ? (
                <button
                  type="button"
                  onClick={() => void pwa.triggerInstall()}
                  className="hidden items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 sm:inline-flex dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  Install App
                </button>
              ) : pwa.isIosSafari ? (
                <button
                  type="button"
                  onClick={() => setIosGuideOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-2 text-xs font-semibold text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Add to Home</span>
                </button>
              ) : null}

              <span
                title={pwa.isOnline ? 'Connected' : 'Offline'}
                className={`hidden items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium md:inline-flex ${
                  pwa.isOnline
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                }`}
              >
                {pwa.isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                {pwa.isOnline ? 'Online' : 'Offline'}
              </span>

              {/* Notification Center */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((o) => !o)}
                  className="relative rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  aria-label="Notifications"
                >
                  <Bell className="h-4 w-4" />
                  {warningLevel >= 70 ? (
                    <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-[10px] font-bold text-white">
                      !
                    </span>
                  ) : null}
                </button>

                {notifOpen ? (
                  <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-sm font-semibold">Notifications</span>
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-xs text-slate-500 hover:text-slate-700"
                      >
                        Close
                      </button>
                    </div>
                    {storageUsage ? (
                      <div className="space-y-2 text-xs">
                        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
                          <div className="font-semibold text-slate-800 dark:text-slate-100">
                            Storage Usage: {usagePercent}%
                          </div>
                          <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                            {formatBytes(storageUsage.usedBytes)} of{' '}
                            {formatBytes(storageUsage.maxStorageBytes)} used.
                          </div>
                          {warningLevel >= 70 ? (
                            <div className="mt-1.5 font-medium text-amber-600 dark:text-amber-400">
                              Warning threshold reached ({warningLevel}%).
                            </div>
                          ) : null}
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">No new notifications.</p>
                    )}
                  </div>
                ) : null}
              </div>

              {/* Member Profile Pill */}
              <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800/80">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
                  {profile?.fullName
                    ? profile.fullName
                        .split(' ')
                        .map((part) => part[0])
                        .join('')
                        .slice(0, 2)
                        .toUpperCase()
                    : 'TV'}
                </div>
                <div className="hidden text-left sm:block">
                  <div className="max-w-32 truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {profile?.fullName ?? 'Member'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {profile?.role ?? 'MEMBER'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 lg:p-6">{children}</main>

        {/* Mobile Bottom Navigation */}
        <nav
          aria-label="Mobile navigation"
          className="fixed right-0 bottom-0 left-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white/95 py-1.5 backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-slate-900/95"
        >
          <NavLink
            to="/dashboard"
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${
                isActive ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
              }`
            }
          >
            <Home className="h-5 w-5" />
            <span>Home</span>
          </NavLink>
          <NavLink
            to="/files"
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${
                isActive ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
              }`
            }
          >
            <FolderOpen className="h-5 w-5" />
            <span>Files</span>
          </NavLink>
          <button
            type="button"
            onClick={onOpenUpload}
            className="flex flex-col items-center gap-0.5 py-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400"
          >
            <UploadCloud className="h-5 w-5" />
            <span>Upload</span>
          </button>
          {isClinical ? (
            <NavLink
              to="/patients"
              className={({ isActive }) =>
                `flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${
                  isActive
                    ? 'text-teal-600 dark:text-teal-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`
              }
            >
              <Stethoscope className="h-5 w-5" />
              <span>Patients</span>
            </NavLink>
          ) : (
            <NavLink
              to="/my-uploads"
              className={({ isActive }) =>
                `flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${
                  isActive
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`
              }
            >
              <Clock className="h-5 w-5" />
              <span>Mine</span>
            </NavLink>
          )}
          <NavLink
            to="/settings"
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${
                isActive ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
              }`
            }
          >
            <Settings className="h-5 w-5" />
            <span>Settings</span>
          </NavLink>
        </nav>
      </div>

      {/* iOS Safari Add to Home Screen Modal */}
      {iosGuideOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-base font-bold">Install TeamVault on iPhone / iPad</h3>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-600 dark:text-slate-300">
              <li>Tap the <strong>Share</strong> icon in Safari’s toolbar.</li>
              <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
              <li>Tap <strong>Add</strong> to launch TeamVault as a standalone app.</li>
            </ol>
            <button
              type="button"
              onClick={() => setIosGuideOpen(false)}
              className="mt-5 w-full rounded-xl bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Got it
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
