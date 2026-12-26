import { createClient } from 'npm:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@^9';

const project = Deno.env.get('SUPABASE_URL')!;
const publicKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const adminKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const allowedLocal = new Set(['http://localhost:8081', 'http://127.0.0.1:8081']);
const allowedOrigin = Deno.env.get('APP_WEB_ORIGIN');
const networks: Record<string, string> = {
  facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', threads: 'Threads', tiktok: 'TikTok', youtube: 'YouTube',
};

Deno.serve(async (request) => {
  const origin = request.headers.get('origin');
  const headers = new Headers({
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  });
  const respond = (data: object, status = 200) => Response.json(data, { status, headers });
  if (origin) {
    if (origin !== allowedOrigin && !allowedLocal.has(origin)) return respond({ message: 'Origin is not allowed' }, 403);
    headers.set('Access-Control-Allow-Origin', origin);
  }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return respond({ message: 'Method not allowed' }, 405);

  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return respond({ message: 'Sign in first' }, 401);
  const auth = createClient(project, publicKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: user, error: authError } = await auth.auth.getUser(token);
  if (authError || !user.user) return respond({ message: 'Sign in again' }, 401);

  const body = await request.json().catch(() => null);
  if (typeof body?.email !== 'string' || body.email.length > 254 || typeof body?.companyId !== 'string'
      || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.companyId)) {
    return respond({ message: 'Enter a company and a valid email address' }, 400);
  }
  const email = body.email.trim().toLowerCase();
  if (!/^[^\s@<>,;:"\\]+@[^\s@<>,;:"\\]+\.[^\s@<>,;:"\\]+$/.test(email)) {
    return respond({ message: 'Enter a valid email address' }, 400);
  }
  const selected = body.platforms ?? [];
  if (!Array.isArray(selected) || selected.length > 6
      || selected.some((value) => typeof value !== 'string' || !Object.hasOwn(networks, value))) {
    return respond({ message: 'Choose supported platforms.' }, 400);
  }
  const requested = [...new Set<string>(selected)];
  const from = 'info@gridandlogic.com';
  const password = Deno.env.get('INVITE_SMTP_PASSWORD');
  let link: URL;
  try {
    if (!allowedOrigin || !password) throw new Error();
    link = new URL('/companies/' + body.companyId, allowedOrigin);
    if (link.protocol !== 'https:') throw new Error();
  } catch {
    return respond({ message: 'Set APP_WEB_ORIGIN and INVITE_SMTP_PASSWORD in Supabase before sending client invitations.' }, 503);
  }

  const server = createClient(project, adminKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const companyId = body.companyId;
  const { data: invitation, error } = await server.rpc('reserve_company_access_request', {
    actor: user.user.id, company: companyId, address: email, networks: requested,
  }).single<{ company_name: string; reservation: string }>();
  if (error || !invitation) {
    const allowed = ['Company invitations require an admin', 'Enter a valid client email address',
      'Invitation limit reached. Try again in an hour.', 'This address already has staff access',
      'This client already has access or was invited recently', 'This client already has workspace access',
      'This client was invited recently. Try again in a minute.', 'Choose up to six supported platforms'];
    const message = error?.code === 'PGRST202' ? 'Apply the client platform requests migration in Supabase first.'
      : error && allowed.includes(error.message) ? error.message : 'Could not prepare the invitation.';
    return respond({ message }, error?.code === '42501' ? 403 : 400);
  }

  const smtp = nodemailer.createTransport({
    host: 'smtp.hostinger.com', port: 465, secure: true,
    auth: { user: from, pass: password },
    connectionTimeout: 12000, greetingTimeout: 12000, socketTimeout: 15000,
  });
  try {
    await smtp.sendMail({
      from: { name: 'Grid & Logic Social Suite', address: from },
      to: { address: email, name: '' },
      subject: requested.length ? 'Connect your social accounts for Grid & Logic' : 'Your Grid & Logic Social Suite invitation',
      text: [
        'You’ve been invited to view ' + invitation.company_name + ' in Grid & Logic Social Suite.',
        '', 'Open ' + link.href,
        'Sign in or create an account using this email address. If you’re signing up, confirm your email to unlock the invited company.',
        'After signing in, choose Companies and open ' + invitation.company_name + '.',
        ...(requested.length ? ['', 'Accounts requested: ' + requested.map((platform) => networks[platform]).join(', ') + '.',
          'Select Connect accounts and approve each platform in its own sign-in window.'] : []),
        '', 'If you have not accepted access yet, your invitation is valid for seven days.',
      ].join('\n'),
    });
    const receipt = await server.rpc('mark_company_access_email_sent', {
      company: companyId, address: email, reservation: invitation.reservation,
    });
    return respond({ sent: true, tracked: !receipt.error });
  } catch {
    return respond({ message: 'The invitation was saved, but the email could not be sent. Check SMTP and retry in a minute.' }, 502);
  } finally { smtp.close(); }
});
