import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import { supabase } from './supabase';
import type { Profile, Theme } from './types';

const themeKey = 'gridlogic.theme';
type Account = {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  refreshing: boolean;
  theme: Theme;
  error: string;
  refresh: () => Promise<void>;
  update: (changes: Partial<Pick<Profile, 'theme' | 'full_name' | 'avatar_url'>>) => Promise<void>;
};
const Context = createContext<Account | null>(null);

export function AccountProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [theme, setTheme] = useState<Theme>('black');
  const [ready, setReady] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const userId = session?.user.id;
  const [loadedId, setLoadedId] = useState<string>();
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    void AsyncStorage.getItem(themeKey).then((saved) => {
      if (alive && (saved === 'black' || saved === 'white')) setTheme(saved);
    }).catch(() => {});
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, next) => {
      setSession(next);
      if (!next) {
        setProfile(null);
        setLoadedId(undefined);
        setRefreshing(false);
      }
      setReady(true);
    });
    if (Platform.OS !== 'web' && AppState.currentState !== 'active') {
      void supabase.auth.stopAutoRefresh();
    }
    const app = Platform.OS === 'web' ? null : AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void supabase.auth.startAutoRefresh();
        setReload((value) => value + 1);
      } else void supabase.auth.stopAutoRefresh();
    });
    return () => { alive = false; subscription.unsubscribe(); app?.remove(); };
  }, []);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    setError('');
    setRefreshing(true);
    async function loadProfile() {
      const read = () => supabase.from('profiles').select('id,full_name,avatar_url,theme,role,is_active')
        .eq('id', userId!).single();
      const current = await read();
      if (current.data && ((!current.data.is_active && current.data.role === 'manager') || current.data.role === 'client')) {
        const claim = await supabase.rpc('claim_company_client_access');
        if (claim.data === true) return read();
      }
      return current;
    }
    void loadProfile().then(({ data, error: failure }) => {
        if (!alive) return;
        setLoadedId(userId);
        if (failure) {
          setProfile(null);
          setError(failure.message);
          return;
        }
        const next = data as Profile;
        setProfile(next);
        setTheme(next.theme);
        void AsyncStorage.setItem(themeKey, next.theme).catch(() => {});
      }).catch((failure: unknown) => {
        if (!alive) return;
        setLoadedId(userId);
        setProfile(null);
        setError(failure instanceof Error ? failure.message : 'Could not load your profile.');
      }).finally(() => { if (alive) setRefreshing(false); });
    return () => { alive = false; };
  }, [userId, reload]);

  const refresh = useCallback(async () => { setReload((value) => value + 1); }, []);
  const update: Account['update'] = async (changes) => {
    if (!userId) throw new Error('Sign in again to change your settings.');
    const { data, error: failure } = await supabase.from('profiles').update(changes)
      .eq('id', userId).select('id,full_name,avatar_url,theme,role,is_active').single();
    if (failure) throw failure;
    const next = data as Profile;
    setProfile(next);
    setTheme(next.theme);
    void AsyncStorage.setItem(themeKey, next.theme).catch(() => {});
  };
  return <Context.Provider value={{
    session, profile: profile?.id === userId ? profile : null, theme, error, refresh, update,
    loading: !ready || (!!userId && loadedId !== userId), refreshing,
  }}>{children}</Context.Provider>;
}

export function useAccount() {
  const value = useContext(Context);
  if (!value) throw new Error('The account provider is missing.');
  return value;
}
