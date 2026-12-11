import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { isSupabaseConfigured } from '@/env';
import { apiRequest, ApiError } from '@/lib/api';
import { clearClientAuthState, getSupabaseClient } from '@/lib/supabase';
import type { MemberProfile, StorageUsageSummary } from '@/types/domain';

interface MeResponse {
  profile: MemberProfile;
  storage: StorageUsageSummary;
}

interface AuthContextValue {
  loading: boolean;
  isConfigured: boolean;
  isAuthenticated: boolean;
  isPasswordRecovery: boolean;
  profile: MemberProfile | null;
  storageUsage: StorageUsageSummary | null;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [loading, setLoading] = useState(true);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.location.search.includes('mode=reset') ||
      window.location.hash.includes('type=recovery')
    );
  });
  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [storageUsage, setStorageUsage] = useState<StorageUsageSummary | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setProfile(null);
      setStorageUsage(null);
      setLoading(false);
      return;
    }

    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      setProfile(null);
      setStorageUsage(null);
      setLoading(false);
      return;
    }

    try {
      const me = await apiRequest<MeResponse>('/api/me');
      setProfile(me.profile);
      setStorageUsage(me.storage);
      setAuthError(null);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setAuthError(err.message);
        await clearClientAuthState();
      } else {
        setAuthError(err instanceof Error ? err.message : 'Unable to verify member session.');
      }
      setProfile(null);
      setStorageUsage(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoading(false);
      return;
    }

    void loadProfile();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      }
      if (!session) {
        setProfile(null);
        setStorageUsage(null);
        setLoading(false);
        return;
      }
      void loadProfile();
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signIn = async (email: string, password: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      throw new Error('Supabase Auth is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
    }
    setAuthError(null);
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) {
      throw new Error(error.message);
    }
    await loadProfile();
  };

  const requestPasswordReset = async (email: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      throw new Error('Supabase Auth is not configured yet.');
    }
    const redirectTo = `${window.location.origin}/login?mode=reset`;
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo,
    });
    if (error) {
      throw new Error(error.message);
    }
  };

  const updatePassword = async (newPassword: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      throw new Error('Supabase Auth is not configured yet.');
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      throw new Error(error.message);
    }
    setIsPasswordRecovery(false);
  };

  const logout = async () => {
    await clearClientAuthState();
    queryClient.clear();
    setIsPasswordRecovery(false);
    setProfile(null);
    setStorageUsage(null);
    setAuthError(null);
  };

  return (
    <AuthContext.Provider
      value={{
        loading,
        isConfigured: isSupabaseConfigured,
        isAuthenticated: Boolean(profile && profile.status === 'ACTIVE'),
        isPasswordRecovery,
        profile,
        storageUsage,
        authError,
        signIn,
        requestPasswordReset,
        updatePassword,
        refreshProfile: loadProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
