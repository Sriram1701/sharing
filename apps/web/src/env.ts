export const env = {
  appName: import.meta.env.VITE_APP_NAME || 'TeamVault',
  apiBaseUrl: (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, ''),
  supabaseUrl: (import.meta.env.VITE_SUPABASE_URL || '').trim(),
  supabaseAnonKey: (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim(),
} as const;

export const isSupabaseConfigured =
  Boolean(env.supabaseUrl) &&
  Boolean(env.supabaseAnonKey) &&
  !env.supabaseUrl.includes('YOUR_PROJECT_REF');
