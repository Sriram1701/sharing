import { Moon, Smartphone, Sun, UserCheck } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { usePwaStatus } from '@/hooks/usePwaStatus';
import { formatBytes } from '@/lib/format';

export function SettingsPage() {
  const { profile, storageUsage } = useAuth();
  const { theme, setTheme } = useTheme();
  const pwa = usePwaStatus();

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <UserCheck className="h-5 w-5 text-blue-600" />
          <h1 className="text-lg font-bold">Account & App Settings</h1>
        </div>
        <dl className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-slate-500">Full Name</dt>
            <dd className="font-semibold">{profile?.fullName ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Email</dt>
            <dd className="font-semibold">{profile?.email ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Role</dt>
            <dd className="font-semibold">{profile?.role ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Account Status</dt>
            <dd className="font-semibold text-emerald-600">{profile?.status ?? '—'}</dd>
          </div>
        </dl>
      </section>

      <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-base font-semibold">Appearance</h2>
        <div className="mt-3 flex gap-3">
          <button
            type="button"
            onClick={() => setTheme('light')}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium ${
              theme === 'light'
                ? 'border-blue-600 bg-blue-50 text-blue-700'
                : 'border-slate-200 dark:border-slate-700'
            }`}
          >
            <Sun className="h-4 w-4" /> Light Mode
          </button>
          <button
            type="button"
            onClick={() => setTheme('dark')}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium ${
              theme === 'dark'
                ? 'border-blue-500 bg-blue-950 text-blue-300'
                : 'border-slate-200 dark:border-slate-700'
            }`}
          >
            <Moon className="h-4 w-4" /> Dark Mode
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <Smartphone className="h-5 w-5 text-blue-600" />
          <h2 className="text-base font-semibold">Progressive Web App (PWA)</h2>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Install TeamVault on Android, Windows, macOS, or iPhone Safari without an APK or IPA.
        </p>
        <div className="mt-4 space-y-2 text-sm">
          <p>
            Install mode:{' '}
            <span className="font-semibold">
              {pwa.isStandalone ? 'Running as installed standalone app' : 'Browser tab'}
            </span>
          </p>
          {pwa.canInstallPrompt ? (
            <button
              type="button"
              onClick={() => void pwa.triggerInstall()}
              className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Install TeamVault Now
            </button>
          ) : pwa.isIosSafari ? (
            <p className="rounded-xl bg-blue-50 p-3 text-xs text-blue-900 dark:bg-blue-950/50 dark:text-blue-200">
              On iPhone/iPad Safari: tap <strong>Share</strong> → <strong>Add to Home Screen</strong>.
            </p>
          ) : null}
        </div>
      </section>

      {storageUsage ? (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-base font-semibold">Workspace Upload Limits</h2>
          <dl className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
              <dt className="text-slate-500">Max Individual File Size</dt>
              <dd className="mt-1 text-sm font-bold">{formatBytes(storageUsage.maxFileSizeBytes)}</dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
              <dt className="text-slate-500">Daily Upload Cap</dt>
              <dd className="mt-1 text-sm font-bold">
                {formatBytes(storageUsage.maxDailyUploadBytes)}
              </dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
              <dt className="text-slate-500">Max Concurrent Uploads</dt>
              <dd className="mt-1 text-sm font-bold">{storageUsage.maxConcurrentUploads}</dd>
            </div>
          </dl>
        </section>
      ) : null}
    </div>
  );
}
