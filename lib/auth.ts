import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { supabase } from './supabase';

export function authRedirect(path: 'callback' | 'reset-password') {
  return Platform.OS === 'web'
    ? new URL('/auth/' + path, window.location.origin).href
    : 'gridlogicsocial://auth/' + path;
}

let lastExchange: { code: string; promise: Promise<void> } | undefined;

export function exchangeCode(code: string) {
  if (lastExchange?.code === code) return lastExchange.promise;
  const promise = supabase.auth.exchangeCodeForSession(code).then(({ error }) => {
    if (error) throw error;
  });
  lastExchange = { code, promise };
  return promise;
}

export async function googleSignIn() {
  const project = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!project || !key) throw new Error('Supabase is not configured.');
  const response = await fetch(new URL('/auth/v1/settings', project).href, {
    headers: { apikey: key },
  });
  if (!response.ok) throw new Error('Could not reach sign-in settings. Try again.');
  const settings: { external?: { google?: boolean } } = await response.json();
  if (!settings.external?.google) {
    throw new Error('Google sign-in is not set up yet. Sign in with your email and password.');
  }

  const redirectTo = authRedirect('callback');
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: Platform.OS !== 'web' },
  });
  if (error) throw error;
  if (Platform.OS === 'web') return;
  if (!data.url) throw new Error('Google sign-in did not return a URL.');
  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') return;
  const callback = new URL(result.url);
  const code = callback.searchParams.get('code');
  if (!code) throw new Error('Google sign-in did not return a code.');
  await exchangeCode(code);
}

export function errorMessage(error: unknown) {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') return error.message;
  return 'Something went wrong. Try again.';
}
