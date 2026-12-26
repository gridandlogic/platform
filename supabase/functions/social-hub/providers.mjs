const fb = 'https://graph.facebook.com';
const ig = 'https://graph.instagram.com';
const instagramBasic = 'instagram_business_basic';

export function usesInstagramLogin(platform, scopes) {
  return platform === 'instagram' && scopes?.includes(instagramBasic) === true;
}
const th = 'https://graph.threads.net';
const tt = 'https://open.tiktokapis.com/v2';
const yt = 'https://www.googleapis.com/youtube/v3';
const li = 'https://api.linkedin.com/rest';

export const platforms = ['facebook', 'instagram', 'linkedin', 'threads', 'tiktok', 'youtube'];

export class SocialError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function env(name) {
  const value = Deno.env.get(name);
  if (!value) throw new SocialError('Missing Supabase Edge Function secret ' + name + '.', 503);
  return value;
}

function version(name, pattern) {
  const value = env(name);
  if (!pattern.test(value)) throw new SocialError('Check the format of ' + name + '.', 503);
  return value;
}

const metaVersion = () => version('META_GRAPH_VERSION', /^v\d+\.\d+$/);
export const facebookApi = () => fb + '/' + metaVersion();
export const instagramApi = (direct) => direct ? ig + '/' + metaVersion() : facebookApi();
export const threadsApi = () => th + '/v1.0';
export const tikTokApi = () => tt;
export const tikTokDirect = () => Deno.env.get('TIKTOK_DIRECT_POST_APPROVED') === 'true';
export const youtubeApi = () => yt;
export const linkedinApi = () => li;
export const linkedinHeaders = () => ({
  'LinkedIn-Version': version('LINKEDIN_API_VERSION', /^\d{6}$/),
  'X-Restli-Protocol-Version': '2.0.0',
});

function config(platform) {
  if (platform === 'instagram' && Deno.env.get('META_INSTAGRAM_UNIFIED_CONFIG_ID')) return {
    id: 'META_APP_ID', secret: 'META_APP_SECRET', auth: 'https://www.facebook.com/dialog/oauth',
    token: facebookApi() + '/oauth/access_token', scopes: ['instagram_basic', 'instagram_content_publish'],
    businessConfig: env('META_INSTAGRAM_UNIFIED_CONFIG_ID'),
  };
  if (platform === 'instagram') return {
    id: 'INSTAGRAM_APP_ID', secret: 'INSTAGRAM_APP_SECRET',
    auth: 'https://www.instagram.com/oauth/authorize', token: 'https://api.instagram.com/oauth/access_token',
    scopes: [instagramBasic, 'instagram_business_content_publish'], separator: ',',
  };
  if (platform === 'facebook') return {
    id: 'META_APP_ID', secret: 'META_APP_SECRET',
    auth: 'https://www.facebook.com/' + version('META_GRAPH_VERSION', /^v\d+\.\d+$/) + '/dialog/oauth',
    token: facebookApi() + '/oauth/access_token',
    scopes: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'], separator: ',',
  };
  if (platform === 'threads') return {
    id: 'THREADS_APP_ID', secret: 'THREADS_APP_SECRET', auth: 'https://threads.net/oauth/authorize',
    token: th + '/oauth/access_token', scopes: ['threads_basic', 'threads_content_publish'], separator: ',',
  };
  if (platform === 'linkedin') return {
    id: 'LINKEDIN_ORG_CLIENT_ID', secret: 'LINKEDIN_ORG_CLIENT_SECRET', auth: 'https://www.linkedin.com/oauth/v2/authorization',
    token: 'https://www.linkedin.com/oauth/v2/accessToken',
    scopes: ['r_organization_admin', 'r_organization_social', 'w_organization_social'],
  };
  if (platform === 'tiktok') return {
    id: 'TIKTOK_CLIENT_KEY', secret: 'TIKTOK_CLIENT_SECRET', auth: 'https://www.tiktok.com/v2/auth/authorize/',
    token: tt + '/oauth/token/', scopes: ['user.info.basic', 'video.list', tikTokDirect() ? 'video.publish' : 'video.upload'],
    idField: 'client_key', separator: ',',
  };
  if (platform === 'youtube') return {
    id: 'YOUTUBE_CLIENT_ID', secret: 'YOUTUBE_CLIENT_SECRET', auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scopes: ['https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/youtube.upload'],
  };
  throw new SocialError('Choose a supported platform.');
}

export function withQuery(endpoint, params) {
  const url = new URL(endpoint);
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== null && value !== undefined && value !== '') url.searchParams.set(key, String(value));
  }
  return url;
}

export async function call(endpoint, { token, params, form, json, headers, method, timeout = 18000 } = {}) {
  const outgoing = new Headers(headers);
  if (token) outgoing.set('Authorization', 'Bearer ' + token);
  if (json !== undefined) outgoing.set('Content-Type', 'application/json');
  const response = await fetch(withQuery(endpoint, params), {
    method: method ?? (form || json !== undefined ? 'POST' : 'GET'),
    headers: outgoing, redirect: 'error',
    body: form ? new URLSearchParams(form) : json === undefined ? undefined : JSON.stringify(json),
    signal: AbortSignal.timeout(timeout),
  });
  const value = await response.json().catch(() => ({}));
  const failure = value.error && (typeof value.error !== 'object' || !('code' in value.error) || value.error.code !== 'ok');
  if (!response.ok || failure) {
    const providerCode = String(value.error?.code ?? (typeof value.error === 'string' ? value.error : value.code ?? '')).replace(/[^\w.-]/g, '').slice(0, 48);
    throw new SocialError('Provider request failed (HTTP ' + response.status + (providerCode ? ', ' + providerCode : '') + ').', response.ok ? 502 : response.status);
  }
  return { value, headers: response.headers };
}

export async function authorization(platform, state, verifier, redirect) {
  const settings = config(platform);
  if (platform === 'instagram' && !settings.businessConfig && !Deno.env.get(settings.id)) {
    throw new SocialError('Save the Meta Instagram Unified Login configuration ID in Supabase before connecting Instagram.', 503);
  }
  const id = env(settings.id);
  env(settings.secret);
  const params = {
    [settings.idField ?? 'client_id']: id,
    redirect_uri: redirect, state, response_type: 'code',
    scope: settings.scopes.join(settings.separator ?? ' '),
  };
  if (settings.businessConfig) {
    params.config_id = settings.businessConfig;
    params.display = 'popup';
    params.override_default_response_type = 'true';
    params.prompt = 'login';
    delete params.scope;
  } else if (platform === 'instagram') {
    params.enable_fb_login = '0';
    params.force_authentication = '1';
  }
  if (platform === 'facebook') {
    const configuration = Deno.env.get('META_FACEBOOK_LOGIN_CONFIG_ID');
    if (configuration) { params.config_id = configuration; params.override_default_response_type = 'true'; delete params.scope; }
  }
  if (platform === 'youtube') {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    params.code_challenge = btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    params.code_challenge_method = 'S256';
    params.access_type = 'offline';
    params.prompt = 'consent';
  }
  return withQuery(settings.auth, params).href;
}

function expiry(result) {
  return Number(result.expires_in) > 0 ? new Date(Date.now() + Number(result.expires_in) * 1000).toISOString() : null;
}
function credentials(result, scopes = []) {
  if (!result.access_token) throw new SocialError('The provider did not return a usable access token.', 502);
  return { accessToken: result.access_token, refreshToken: result.refresh_token ?? null, expiresAt: expiry(result),
    scopes: typeof result.scope === 'string' ? result.scope.split(/[ ,]+/).filter(Boolean) : scopes };
}

export async function exchange(platform, code, verifier, redirect) {
  const settings = config(platform);
  const client = env(settings.id), secret = env(settings.secret);
  const fields = { [settings.idField ?? 'client_id']: client, client_secret: secret,
    code, redirect_uri: redirect, grant_type: 'authorization_code' };
  if (platform === 'youtube') fields.code_verifier = verifier;
  if (settings.businessConfig) {
    delete fields.grant_type;
    const { value } = await call(settings.token, { params: fields });
    return credentials(value, settings.scopes);
  }
  if (platform === 'facebook') {
    const first = (await call(settings.token, { params: fields })).value;
    const result = (await call(settings.token, { params: {
      grant_type: 'fb_exchange_token', client_id: client, client_secret: secret, fb_exchange_token: first.access_token,
    } })).value;
    return credentials(result, settings.scopes);
  }
  const first = (await call(settings.token, { form: fields })).value;
  if (platform === 'instagram') {
    const shortLived = credentials(first.data?.[0] ?? first);
    const longLived = (await call(ig + '/access_token', { params: {
      grant_type: 'ig_exchange_token', client_secret: secret, access_token: shortLived.accessToken,
    } })).value;
    return credentials(longLived, settings.scopes);
  }
  if (platform === 'threads') return credentials((await call(th + '/access_token', { token: first.access_token, params: {
    grant_type: 'th_exchange_token', client_secret: secret,
  } })).value, settings.scopes);
  return credentials(first, settings.scopes);
}

export async function refreshCredentials(platform, current) {
  if (usesInstagramLogin(platform, current.scopes)) return credentials((await call(ig + '/refresh_access_token', {
    params: { grant_type: 'ig_refresh_token', access_token: current.access_token },
  })).value, current.scopes);
  if (platform === 'threads') return credentials((await call(th + '/refresh_access_token', {
    token: current.access_token, params: { grant_type: 'th_refresh_token' },
  })).value, current.scopes);
  if (!current.refresh_token || !['youtube', 'tiktok', 'linkedin'].includes(platform)) {
    throw new SocialError('This connection has expired. Reconnect the account.', 409);
  }
  const settings = config(platform);
  return credentials((await call(settings.token, { form: {
    grant_type: 'refresh_token', refresh_token: current.refresh_token,
    [settings.idField ?? 'client_id']: env(settings.id), client_secret: env(settings.secret),
  } })).value, current.scopes);
}

function candidate(id, name, kind, url, credential) {
  if (typeof id !== 'string' || !id || !name) throw new SocialError('The provider returned an incomplete account.', 502);
  return { id, name: String(name), kind, url, ...credential };
}
function entries(value) { return Array.isArray(value) ? value : []; }
function path(id) { return encodeURIComponent(id); }

export async function discover(platform, credential) {
  const token = credential.accessToken;
  if (platform === 'instagram' && !usesInstagramLogin(platform, credential.scopes)) {
    const accounts = new Map();
    const seenCursors = new Set();
    let after;
    for (let page = 0; page < 20; page++) {
      const { value } = await call(facebookApi() + '/me/assigned_instagram_accounts', {
        token, params: { fields: 'id,username', limit: 50, after },
      });
      if (!Array.isArray(value.data)) throw new SocialError('Meta returned an invalid Instagram account list.', 502);
      for (const account of value.data) {
        accounts.set(account.id, candidate(account.id, account.username, 'professional',
          account.username ? 'https://www.instagram.com/' + path(account.username) + '/' : null, credential));
      }
      const next = value.paging?.cursors?.after;
      if (!value.data.length || !next || next === after) return [...accounts.values()];
      if (seenCursors.has(next)) break;
      seenCursors.add(next);
      after = next;
    }
    throw new SocialError('Meta did not return a complete Instagram account list. Try connecting again.', 502);
  }
  if (platform === 'instagram') {
    const { value } = await call(instagramApi(true) + '/me', { token, params: { fields: 'user_id,username' } });
    return [candidate(value.user_id, value.username, 'professional',
      value.username ? 'https://www.instagram.com/' + path(value.username) + '/' : null, credential)];
  }
  if (platform === 'facebook') {
    const graph = facebookApi();
    const candidates = [];
    const seen = new Set();
    let after;
    for (let i = 0; i < 4; i++) {
      const fields = 'id,name,access_token,tasks';
      const { value } = await call(graph + '/me/accounts', { token, params: { fields, limit: 50, after } });
      for (const page of entries(value.data)) {
        if (!page.access_token || seen.has(page.id)) continue;
        seen.add(page.id);
        const pageCredential = { ...credential, accessToken: page.access_token, expiresAt: null };
        candidates.push(candidate(page.id, page.name, 'page', 'https://www.facebook.com/' + path(page.id), pageCredential));
      }
      after = value.paging?.next ? value.paging?.cursors?.after : null;
      if (!after) break;
    }
    return candidates;
  }
  if (platform === 'threads') {
    const { value } = await call(threadsApi() + '/me', { token, params: { fields: 'id,username,name' } });
    return [candidate(value.id, value.name || value.username, 'profile',
      value.username ? 'https://www.threads.com/@' + path(value.username) : null, credential)];
  }
  if (platform === 'linkedin') {
    const headers = linkedinHeaders(), urls = new Set();
    for (let start = 0; start < 100; start += 25) {
      const { value } = await call(li + '/organizationAcls', { token, headers,
        params: { q: 'roleAssignee', state: 'APPROVED', start, count: 25 } });
      const rows = entries(value.elements);
      for (const row of rows) {
        const urn = row.organization ?? row.organizationTarget;
        if (typeof urn === 'string' && /^urn:li:organization:\d+$/.test(urn)) urls.add(urn);
      }
      if (rows.length < 25) break;
    }
    return await Promise.all(Array.from(urls).slice(0, 25).map(async (urn) => {
      const id = urn.split(':').at(-1);
      const { value } = await call(li + '/organizations/' + id, { token, headers });
      return candidate(urn, value.localizedName || 'LinkedIn company ' + id, 'organization',
        'https://www.linkedin.com/company/' + path(value.vanityName || id) + '/', credential);
    }));
  }
  if (platform === 'tiktok') {
    const extra = credential.scopes.includes('user.info.profile') ? ',username,profile_deep_link' : '';
    const { value } = await call(tt + '/user/info/', { token, params: { fields: 'open_id,display_name' + extra } });
    const user = value.data?.user;
    return [candidate(user?.open_id, user?.display_name, 'profile',
      user?.username ? 'https://www.tiktok.com/@' + path(user.username) : null, credential)];
  }
  const { value } = await call(yt + '/channels', { token, params: { part: 'snippet', mine: true, maxResults: 50 } });
  return entries(value.items).map((channel) => candidate(channel.id, channel.snippet?.title, 'page',
    'https://www.youtube.com/channel/' + path(channel.id), credential));
}

function post(id, text, publishedAt, url) {
  let link = null;
  if (typeof url === 'string') {
    try { const parsed = new URL(url); if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) link = parsed.href; } catch { /* optional permalink */ }
  }
  const date = new Date(publishedAt ?? NaN);
  return { id: String(id), text: String(text ?? ''), publishedAt: Number.isFinite(date.getTime()) ? date.toISOString() : null, url: link };
}

export async function recentPosts(platform, id, token, cursor, directInstagram = false) {
  if (platform === 'facebook' || platform === 'instagram' || platform === 'threads') {
    const graph = platform === 'threads' ? threadsApi() : instagramApi(platform === 'instagram' && directInstagram);
    const edge = { facebook: 'posts', instagram: 'media', threads: 'threads' }[platform];
    const fields = {
      facebook: 'id,message,created_time,permalink_url',
      instagram: 'id,caption,timestamp,permalink', threads: 'id,text,timestamp,permalink',
    }[platform];
    const { value } = await call(graph + '/' + path(id) + '/' + edge, { token, params: { fields, limit: 15, after: cursor } });
    return { posts: entries(value.data).map((row) => post(row.id, row.message ?? row.caption ?? row.text,
      row.created_time ?? row.timestamp, row.permalink_url ?? row.permalink)),
      next: value.paging?.next ? value.paging?.cursors?.after ?? null : null };
  }
  if (platform === 'linkedin') {
    const start = typeof cursor === 'string' && /^\d{1,5}$/.test(cursor) ? Number(cursor) : 0;
    const { value } = await call(li + '/posts', { token, headers: linkedinHeaders(),
      params: { q: 'author', author: id, start, count: 15, sortBy: 'LAST_MODIFIED', viewContext: 'READER' } });
    const rows = entries(value.elements);
    return { posts: rows.map((row) => post(row.id, row.commentary, row.publishedAt ?? row.createdAt,
      'https://www.linkedin.com/feed/update/' + path(row.id) + '/')), next: rows.length === 15 ? String(start + 15) : null };
  }
  if (platform === 'tiktok') {
    const { value } = await call(tt + '/video/list/', { token,
      params: { fields: 'id,title,video_description,create_time,share_url' },
      json: { max_count: 15, ...(cursor && /^\d{1,15}$/.test(cursor) ? { cursor: Number(cursor) } : {}) } });
    return { posts: entries(value.data?.videos).map((row) => post(row.id, row.video_description || row.title,
      row.create_time * 1000, row.share_url)), next: value.data?.has_more ? String(value.data.cursor) : null };
  }
  const uploads = await call(yt + '/channels', { token, params: { part: 'contentDetails', mine: true, maxResults: 50 } });
  const channel = entries(uploads.value.items).find((item) => item.id === id);
  const playlistId = channel?.contentDetails?.relatedPlaylists?.uploads;
  if (!playlistId) throw new SocialError('Reconnect the YouTube channel to load its uploads.', 409);
  const { value } = await call(yt + '/playlistItems', { token, params: {
    part: 'snippet,contentDetails,status', playlistId, maxResults: 15, pageToken: cursor,
  } });
  return { posts: entries(value.items).filter((row) => row.status?.privacyStatus === 'public' && row.contentDetails?.videoId)
    .map((row) => post(row.contentDetails.videoId, row.snippet?.title,
      row.contentDetails.videoPublishedAt ?? row.snippet?.publishedAt,
      'https://www.youtube.com/watch?v=' + path(row.contentDetails.videoId))), next: value.nextPageToken ?? null };
}
