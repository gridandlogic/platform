import { FunctionsHttpError } from '@supabase/supabase-js';
import type { PlatformId } from './companies';
import { supabase } from './supabase';

export type LivePost = { id: string; text: string; publishedAt: string | null; url: string | null };
export type SocialJob = { id: string; stage: 'started' | 'processing' | 'posted' | 'inbox' | 'failed' | 'unknown'; remote_id: string | null; error_message: string | null };
export type ConnectionStatus = {
  phase: 'waiting' | 'exchanging' | 'ready' | 'failed' | 'saved';
  platform: PlatformId;
  message?: string;
  accounts: { id: string; name: string; url: string | null }[];
};
export type TikTokOptions = { mode: 'inbox' } | {
  mode: 'direct'; username: string; nickname: string; privacy: string[]; maxSeconds: number;
  commentDisabled: boolean; duetDisabled: boolean; stitchDisabled: boolean;
};

export async function social<T>(action: string, args: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('social-hub', { body: { action, ...args } });
  if (error instanceof FunctionsHttpError) {
    const response = await error.context.json().catch(() => null);
    const message = typeof response?.message === 'string' ? response.message :
      error.context.status === 404 ? 'Deploy the social-hub Edge Function in Supabase first.' : error.message;
    throw new Error(message);
  }
  if (error) throw error;
  return data as T;
}
