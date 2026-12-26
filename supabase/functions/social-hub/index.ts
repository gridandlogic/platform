import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { authorization, discover, env, exchange, platforms, recentPosts, refreshCredentials, SocialError, usesInstagramLogin } from './providers.mjs';
import { advancePublish, creatorInfo, startPublish, validatePost } from './publish.mjs';

const project = env('SUPABASE_URL');
const base = new URL(project);
const callback = new URL('/functions/v1/social-hub', base).href;
const publicKey = env('SUPABASE_ANON_KEY');
const service = createClient(project, env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false },
});
const allowedOrigins = new Set([
  'http://localhost:8081', 'http://127.0.0.1:8081', Deno.env.get('APP_WEB_ORIGIN') ?? '',
]);
const idPattern = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const accountFields = 'id,client_id,platform,external_account_id,disconnected_at';
const jobFields = 'id,stage,remote_id,error_message,updated_at';
const startTimeout = 3 * 60 * 1000;
type Account = { id: string; client_id: string; platform: string; external_account_id: string; disconnected_at: string | null };

function uuid(value: unknown, label: string): string {
  if (typeof value !== 'string' || !idPattern.test(value)) throw new SocialError('Choose a valid ' + label + '.');
  return value;
}
function assertStaff(role: unknown) {
  if (role !== 'admin' && role !== 'super_admin') throw new SocialError('Company management access is required.', 403);
}
async function connectionPlatforms(actor: string, company: string): Promise<string[]> {
  const result = await service.rpc('social_connection_platforms', { actor, company });
  check(result.error, 'Could not check connection permissions. Apply the client platform requests migration in Supabase.');
  return result.data ?? [];
}

async function assertConnector(actor: string, company: string, platform: string) {
  if (!(await connectionPlatforms(actor, company)).includes(platform)) {
    throw new SocialError('This platform has not been requested for your account.', 403);
  }
}

function assertPublisher(role: unknown) {
  if (role !== 'super_admin' && role !== 'manager') throw new SocialError('Your role cannot publish posts.', 403);
}
function check(error: unknown, message: string) {
  if (error) throw new SocialError(message, 502);
}
function safeError(error: unknown, fallback: string) {
  return error instanceof SocialError ? error.message : fallback;
}
function returnToCompany(company: string, state: string, status: string, site: string | null) {
  if (!site || !allowedOrigins.has(site)) {
    return new Response(status === 'ready'
      ? 'Authorization received. Return to Social Suite and choose Check connection.'
      : 'Authorization did not complete. Return to Social Suite and check the connection.',
    { headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
  }
  const location = new URL('/companies/' + company, site);
  location.searchParams.set('social_attempt', state);
  return new Response(null, { status: 303, headers: {
    Location: location.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
  } });
}

async function complete(url: URL) {
  const state = uuid(url.searchParams.get('state'), 'authorization request');
  const { data: attempt, error } = await service.from('social_connection_attempts')
    .update({ phase: 'exchanging' }).eq('id', state).eq('phase', 'waiting')
    .gt('expires_at', new Date().toISOString()).select('id,company_id,platform,actor_id,code_verifier,return_origin').maybeSingle();
  check(error, 'Could not verify the authorization request.');
  if (!attempt) throw new SocialError('The authorization request has expired or was already used.');
  try {
    const code = url.searchParams.get('code');
    if (!code || code.length > 6000 || url.searchParams.has('error')) throw new SocialError('The provider did not grant access.');
    await assertConnector(attempt.actor_id, attempt.company_id, attempt.platform);
    const token = await exchange(attempt.platform, code, attempt.code_verifier, callback);
    const candidates = await discover(attempt.platform, token);
    if (!candidates.length) {
      const message = attempt.platform === 'instagram'
        ? 'Meta did not share any eligible Instagram accounts. Select a professional account from a business portfolio you can manage.'
        : attempt.platform === 'facebook'
        ? 'Meta did not share any eligible Facebook Pages. Sign in with a profile that manages the Page and select it during authorization.'
        : 'The provider did not return any eligible accounts.';
      throw new SocialError(message);
    }
    const saved = await service.from('social_connection_attempts')
      .update({ phase: 'ready', candidates, code_verifier: null }).eq('id', state);
    check(saved.error, 'Could not save the provider accounts.');
    return returnToCompany(attempt.company_id, state, 'ready', attempt.return_origin);
  } catch (error) {
    const saved = await service.from('social_connection_attempts').update({
      phase: 'failed', error_message: safeError(error, 'The provider connection failed. Start again.'),
      code_verifier: null, candidates: null,
    }).eq('id', state);
    check(saved.error, 'Could not save the authorization result.');
    return returnToCompany(attempt.company_id, state, 'failed', attempt.return_origin);
  }
}

async function getAccount(db: SupabaseClient, value: unknown, connected = true): Promise<Account> {
  const { data, error } = await db.from('social_accounts').select(accountFields)
    .eq('id', uuid(value, 'page')).maybeSingle();
  check(error, 'Could not verify page access.');
  if (!data) throw new SocialError('This page is unavailable to your account.', 403);
  if (connected && data.disconnected_at) throw new SocialError('Connect this page to its platform first.', 409);
  return data;
}

type ProviderAccess = { token: string; directInstagram: boolean };
const refreshing = new Map<string, Promise<ProviderAccess>>();
async function providerAccess(account: Account): Promise<ProviderAccess> {
  const { data: current, error } = await service.from('social_account_tokens')
    .select('access_token,refresh_token,scopes,expires_at,updated_at').eq('social_account_id', account.id).maybeSingle();
  check(error, 'Could not load the provider connection.');
  if (!current) throw new SocialError('Reconnect this page to its platform.', 409);
  const access = (row: { access_token: string; scopes: string[] | null }): ProviderAccess => ({
    token: row.access_token, directInstagram: usesInstagramLogin(account.platform, row.scopes),
  });
  const expiresAt = current.expires_at ? Date.parse(current.expires_at) : Infinity;
  const refreshWindow = access(current).directInstagram ? 7 * 86400000 : 60000;
  if (expiresAt > Date.now() + refreshWindow) return access(current);
  const existing = refreshing.get(account.id);
  if (existing) return existing;

  const refresh = (async () => {
    try {
      const updated = await refreshCredentials(account.platform, current);
      const write = await service.from('social_account_tokens').update({
        access_token: updated.accessToken, refresh_token: updated.refreshToken ?? current.refresh_token,
        scopes: updated.scopes, expires_at: updated.expiresAt, updated_at: new Date().toISOString(),
      }).eq('social_account_id', account.id).eq('updated_at', current.updated_at).select('access_token,scopes').maybeSingle();
      check(write.error, 'Could not save refreshed provider access.');
      if (write.data) {
        await service.from('social_accounts').update({ token_expires_at: updated.expiresAt }).eq('id', account.id).is('disconnected_at', null);
        return access(write.data);
      }
    } catch (failure) {
      const latest = await service.from('social_account_tokens').select('access_token,scopes,updated_at')
        .eq('social_account_id', account.id).maybeSingle();
      if (latest.data && latest.data.updated_at !== current.updated_at) return access(latest.data);
      if (latest.data && access(current).directInstagram && expiresAt > Date.now() + 60000) return access(current);
      throw new SocialError(safeError(failure, 'Provider access expired. Reconnect this account.'), 409);
    }
    const latest = await service.from('social_account_tokens').select('access_token,scopes')
      .eq('social_account_id', account.id).maybeSingle();
    if (!latest.data) throw new SocialError('The account was disconnected. Reconnect it to continue.', 409);
    return latest.data.access_token as string;
  })();
  refreshing.set(account.id, refresh);
  try { return await refresh; } finally { refreshing.delete(account.id); }
}

async function saveJob(id: string, result: Record<string, unknown>) {
  const write = await service.from('social_publish_requests').update({ ...result, updated_at: new Date().toISOString() })
    .eq('id', id).eq('stage', 'started').select(jobFields).maybeSingle();
  check(write.error, 'Publishing was started. Check its status before trying again.');
  if (!write.data) throw new SocialError('Publishing state changed. Check the current status.', 409);
  return write.data;
}

async function publishNew(account: Account, actor: string, key: string, payload: unknown) {
  const saved = await service.from('social_publish_requests').select('id,stage,remote_id,error_message,updated_at,account_id')
    .eq('actor_id', actor).eq('request_key', key).maybeSingle();
  check(saved.error, 'Could not check for a previous publishing attempt.');
  if (saved.data) {
    if (saved.data.account_id !== account.id) throw new SocialError('Use a new request for this page.', 409);
    return saved.data;
  }
  const input = validatePost(account.platform, payload, base.origin, account.client_id, actor);
  const { token, directInstagram } = await providerAccess(account);
  if (input.mediaPath) {
    const signed = await service.storage.from('social-video-upload').createSignedUrl(input.mediaPath, 120);
    if (signed.error || !signed.data?.signedUrl) throw new SocialError('The private video upload is unavailable.', 400);
    input.mediaUrl = signed.data.signedUrl;
  }
  const insert = await service.from('social_publish_requests').upsert(
    { actor_id: actor, account_id: account.id, request_key: key },
    { onConflict: 'actor_id,request_key', ignoreDuplicates: true },
  ).select('id').maybeSingle();
  check(insert.error, 'Could not record the publishing request.');
  if (!insert.data) throw new SocialError('This post is already in progress. Check the publishing activity.', 409);
  let result;
  try { result = await startPublish(account.platform, account.external_account_id, token, input, directInstagram); }
  catch (failure) {
    const definite = failure instanceof SocialError && failure.status < 500 && failure.status !== 408;
    result = { stage: definite ? 'failed' : 'unknown', error_message: safeError(failure,
      'The result is uncertain. Check the live feed before sending this post again.') };
  }
  return saveJob(insert.data.id, result);
}

async function jobsAction(account: Account, actor: string, id?: string) {
  let query = service.from('social_publish_requests').select('id,stage,remote_id,error_message,updated_at,provider_reference')
    .eq('account_id', account.id).eq('actor_id', actor);
  if (!id) {
    const { data, error } = await query.order('created_at', { ascending: false }).limit(15);
    check(error, 'Could not load publishing activity.');
    return (data ?? []).map(({ provider_reference: _, ...row }) => row);
  }
  query = query.eq('id', id);
  const { data: job, error } = await query.maybeSingle();
  check(error, 'Could not load the publishing request.');
  if (!job) throw new SocialError('This publishing request is unavailable.', 404);
  const { provider_reference: reference, ...visible } = job;
  if (job.stage === 'started' && Date.now() - Date.parse(job.updated_at) > startTimeout) {
    return saveJob(job.id, { stage: 'unknown', error_message: 'Check the live feed before sending this post again.' });
  }
  if (job.stage !== 'processing' || !reference) return visible;
  const { token, directInstagram } = await providerAccess(account);
  const lock = await service.from('social_publish_requests').update({ stage: 'started', updated_at: new Date().toISOString() })
    .eq('id', job.id).eq('stage', 'processing').eq('updated_at', job.updated_at).select('id').maybeSingle();
  check(lock.error, 'Could not claim this publishing request.');
  if (!lock.data) throw new SocialError('Another check is already running.', 409);
  let result;
  try { result = await advancePublish(account.platform, account.external_account_id, token, reference, directInstagram); }
  catch (failure) {
    if (account.platform === 'tiktok') result = { stage: 'processing', error_message: safeError(failure, 'Could not check TikTok. Try again.') };
    else result = { stage: 'unknown', error_message: safeError(failure, 'Check the live feed before sending this post again.') };
  }
  return saveJob(job.id, { error_message: null, ...result });
}

Deno.serve(async (request) => {
  const headers = new Headers({
    'Cache-Control': 'no-store', 'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  });
  const origin = request.headers.get('origin');
  const respond = (value: unknown, status = 200) => Response.json(value, { status, headers });
  try {
    if (origin && !allowedOrigins.has(origin)) return respond({ message: 'Origin is not allowed.' }, 403);
    if (origin) headers.set('Access-Control-Allow-Origin', origin);
    if (request.method === 'OPTIONS') return new Response(null, { headers, status: 204 });
    if (request.method === 'GET') return await complete(new URL(request.url));
    if (request.method !== 'POST') return respond({ message: 'Method not allowed.' }, 405);

    const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return respond({ message: 'Sign in first.' }, 401);
    const db = createClient(project, publicKey, { global: { headers: { Authorization: 'Bearer ' + token } },
      auth: { persistSession: false, autoRefreshToken: false } });
    const { data: user, error: authError } = await db.auth.getUser(token);
    if (authError || !user.user) return respond({ message: 'Sign in again.' }, 401);
    const actor = user.user.id;
    const { data: role, error: roleError } = await db.rpc('current_user_role');
    check(roleError, 'Could not verify your role.');
    if (!role) return respond({ message: 'Workspace access is required.' }, 403);
    const text = await request.text();
    if (text.length > 20000) return respond({ message: 'Request is too large.' }, 413);
    let body;
    try { body = JSON.parse(text); } catch { return respond({ message: 'Send a valid JSON request.' }, 400); }
    if (!body || typeof body !== 'object') return respond({ message: 'Send a valid JSON object.' }, 400);

    switch (body.action) {
      case 'connection-platforms': {
        const company = uuid(body.companyId, 'company');
        return respond({ platforms: await connectionPlatforms(actor, company) });
      }
      case 'start': {
        const company = uuid(body.companyId, 'company');
        if (!platforms.includes(body.platform)) throw new SocialError('Choose a supported platform.');
        await assertConnector(actor, company, body.platform);
        const visible = await db.from('clients').select('id').eq('id', company).maybeSingle();
        if (!visible.data) throw new SocialError('This company is unavailable.', 403);
        const id = crypto.randomUUID();
        const verifier = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
        const target = await authorization(body.platform, id, verifier, callback);
        await service.from('social_connection_attempts').delete().lt('expires_at', new Date().toISOString());
        const limit = await service.from('social_connection_attempts').select('id', { head: true, count: 'exact' })
          .eq('actor_id', actor).in('phase', ['waiting', 'exchanging', 'ready']);
        check(limit.error, 'Could not count recent connection attempts.');
        if ((limit.count ?? 0) >= 20) throw new SocialError('Too many active connections. Finish one before starting another.', 429);
        const result = await service.from('social_connection_attempts').insert({
          id, actor_id: actor, company_id: company, platform: body.platform, code_verifier: verifier, return_origin: origin,
        });
        check(result.error, 'Could not start the connection.');
        return respond({ attempt: id, url: target });
      }
      case 'status': {
        const result = await service.from('social_connection_attempts').select('platform,phase,error_message,candidates')
          .eq('id', uuid(body.attempt, 'connection')).eq('actor_id', actor).eq('company_id', uuid(body.companyId, 'company'))
          .gt('expires_at', new Date().toISOString()).maybeSingle();
        check(result.error, 'Could not check the connection.');
        if (!result.data) throw new SocialError('This attempt has expired or is unavailable. Start a new connection using the platform button below.', 404);
        const { platform, phase, error_message, candidates } = result.data;
        if (phase === 'ready') await assertConnector(actor, body.companyId, platform);
        return respond({ platform, phase, message: error_message, accounts: (candidates ?? [])
          .map(({ id, name, url }: { id: string; name: string; url: string | null }) => ({ id, name, url })) });
      }
      case 'save': {
        if (typeof body.selection !== 'string' || body.selection.length > 200) throw new SocialError('Choose an account.');
        const { data, error } = await service.rpc('finish_social_connection', {
          attempt: uuid(body.attempt, 'connection'), actor, selection: body.selection,
          existing_page: body.pageId ? uuid(body.pageId, 'page') : null,
        });
        if (error) throw new SocialError(error.code === 'P0001' ? error.message : 'Could not save this connection.', 409);
        return respond({ id: data });
      }
      case 'disconnect': {
        assertStaff(role);
        const account = await getAccount(db, body.accountId, false);
        const { error } = await service.rpc('disconnect_company_social_account', { actor, account: account.id });
        check(error, 'Could not disconnect the account.');
        return respond({ disconnected: true });
      }
      case 'feed': {
        const account = await getAccount(db, body.accountId);
        const cursor = typeof body.cursor === 'string' && body.cursor.length <= 800 ? body.cursor : undefined;
        const { token, directInstagram } = await providerAccess(account);
        return respond(await recentPosts(account.platform, account.external_account_id, token, cursor, directInstagram));
      }
      case 'creator': {
        assertPublisher(role);
        const account = await getAccount(db, body.accountId);
        if (account.platform !== 'tiktok') throw new SocialError('Choose a TikTok account.');
        return respond(await creatorInfo((await providerAccess(account)).token));
      }
      case 'publish': {
        assertPublisher(role);
        const account = await getAccount(db, body.accountId);
        return respond(await publishNew(account, actor, uuid(body.requestKey, 'publishing request'), body.post));
      }
      case 'jobs':
      case 'advance': {
        assertPublisher(role);
        const account = await getAccount(db, body.accountId);
        return respond(await jobsAction(account, actor, body.action === 'advance' ? uuid(body.jobId, 'publishing request') : undefined));
      }
      default: return respond({ message: 'Choose a valid action.' }, 400);
    }
  } catch (error) {
    const message = safeError(error, 'The social provider request could not be completed.');
    const status = error instanceof SocialError ? (error.status >= 400 && error.status <= 599 ? error.status : 502) : 502;
    return respond({ message }, status);
  }
});
