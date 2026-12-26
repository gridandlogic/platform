import { supabase } from './supabase';

export const platforms = ['facebook', 'instagram', 'linkedin', 'threads', 'tiktok', 'youtube'] as const;
export type PlatformId = typeof platforms[number];
export const platformLabel: Record<PlatformId, string> = {
  facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', threads: 'Threads', tiktok: 'TikTok', youtube: 'YouTube',
};
export type Company = { id: string; name: string; default_timezone: string; logo_url: string | null };
export type SocialPage = { id: string; platform: PlatformId; display_name: string; profile_url: string | null; disconnected_at: string | null; token_expires_at: string | null; external_account_id?: string };
export function pageConnectionStatus(page: SocialPage) {
  if (page.disconnected_at) {
    return page.external_account_id?.startsWith('link:') ? 'Link saved' : 'Disconnected';
  }
  if (page.token_expires_at && Date.parse(page.token_expires_at) <= Date.now()) return 'Needs refresh';
  return 'Connected';
}

export type Variant = { id: string; post_id: string; social_account_id: string; caption: string; status: string; attempt_count: number };
export type CompanyPost = { id: string; base_caption: string; status: string; scheduled_at: string | null; variants: Variant[] };
export type Manager = { id: string; email: string | null; full_name: string; role: string; is_active: boolean };
export type Assignment = { user_id: string; social_account_id: string | null };

const hostNames: Record<PlatformId, string[]> = {
  facebook: ['facebook.com', 'www.facebook.com', 'm.facebook.com'],
  instagram: ['instagram.com', 'www.instagram.com'],
  linkedin: ['linkedin.com', 'www.linkedin.com'],
  threads: ['threads.com', 'www.threads.com', 'threads.net', 'www.threads.net'],
  tiktok: ['tiktok.com', 'www.tiktok.com'],
  youtube: ['youtube.com', 'www.youtube.com', 'm.youtube.com'],
};

export function normalizePageUrl(value: string, platform: PlatformId) {
  const url = new URL(value.trim());
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.pathname === '/' || !hostNames[platform].includes(url.hostname)) {
    throw new Error('Enter the HTTPS link for the selected platform page.');
  }
  const facebookId = platform === 'facebook' && url.pathname === '/profile.php' ? url.searchParams.get('id') : null;
  url.hash = '';
  url.search = '';
  if (facebookId) url.searchParams.set('id', facebookId);
  return url.toString().replace(/\/$/, '');
}

export async function listCompanyPosts(companyId: string, index: number, size: number) {
  const result = await supabase.from('posts').select('id,base_caption,status,scheduled_at', { count: 'exact' })
    .eq('client_id', companyId).order('created_at', { ascending: false }).order('id').range(index * size, (index + 1) * size - 1);
  if (result.error) throw result.error;
  const posts = result.data ?? [];
  if (!posts.length) return { rows: [] as CompanyPost[], count: result.count ?? 0 };

  const { data, error } = await supabase.from('post_variants').select('id,post_id,social_account_id,caption,status,attempt_count')
    .in('post_id', posts.map((post) => post.id)).order('id').limit(posts.length * 20);
  if (error) throw error;
  const variants = new Map<string, Variant[]>();
  for (const variant of data ?? []) {
    const list = variants.get(variant.post_id) ?? [];
    list.push(variant);
    variants.set(variant.post_id, list);
  }
  return { rows: posts.map((post) => ({ ...post, variants: variants.get(post.id) ?? [] })) as CompanyPost[], count: result.count ?? 0 };
}
