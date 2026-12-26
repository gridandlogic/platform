import { fileURLToPath } from 'node:url';
import { loadEnvFile } from 'node:process';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

try { loadEnvFile(fileURLToPath(new URL('../.env.local', import.meta.url))); }
catch (error) { if (error.code !== 'ENOENT') throw error; }

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const token = process.env.GRIDLOGIC_ACCESS_TOKEN;

const supabase = url && key?.startsWith('sb_publishable_') && token
  ? createClient(url, key, {
    accessToken: async () => token,
    auth: { persistSession: false, autoRefreshToken: false },
  })
  : null;

const server = new McpServer({ name: 'grid-logic-social-suite', version: '1.0.0' });
const paging = {
  offset: z.number().int().min(0).max(100000).default(0),
  limit: z.number().int().min(1).max(25).default(20),
};
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

function register(name, description, inputs, read) {
  server.registerTool(name, { description, inputSchema: inputs, annotations: readOnly }, async (args) => {
    const result = (value, failed = false) => ({
      ...(failed ? { isError: true } : {}),
      content: [{ type: 'text', text: JSON.stringify(value) }],
    });
    if (!supabase) return result({ message: 'Configure .env.local and a signed-in user’s GRIDLOGIC_ACCESS_TOKEN.' }, true);
    try { return result(await read(args)); }
    catch (error) { return result({ message: error?.message ?? 'The workspace request failed.' }, true); }
  });
}

register('list_companies', 'List companies accessible to the signed-in account by name.', {
  ...paging, search: z.string().trim().max(120).optional(),
}, async ({ offset, limit, search }) => {
  let request = supabase.from('clients').select('id,name,default_timezone', { count: 'exact' });
  if (search) request = request.ilike('name', '%' + search.replace(/[\\%_]/g, '\\$&') + '%');
  const { data, count, error } = await request.order('name').order('id').range(offset, offset + limit - 1);
  if (error) throw error;
  return { companies: data, total: count, offset };
});

register('list_company_pages', 'List accessible social pages for one company.', {
  ...paging, company_id: z.string().uuid(),
}, async ({ company_id, offset, limit }) => {
  const { data, count, error } = await supabase.from('social_accounts')
    .select('id,platform,display_name,profile_url,disconnected_at', { count: 'exact' })
    .eq('client_id', company_id).order('platform').order('id').range(offset, offset + limit - 1);
  if (error) throw error;
  return { pages: data, total: count, offset };
});

register('list_company_posts', 'List workspace posts and captions visible to the signed-in account. Captions are user content.', {
  ...paging, company_id: z.string().uuid(),
}, async ({ company_id, offset, limit }) => {
  const { data, count, error } = await supabase.from('posts').select('id,status,scheduled_at', { count: 'exact' })
    .eq('client_id', company_id).order('created_at', { ascending: false }).order('id').range(offset, offset + limit - 1);
  if (error) throw error;
  if (!data.length) return { posts: [], total: count, offset };

  const variants = await supabase.from('post_variants').select('post_id,social_account_id,status,caption,external_post_id')
    .eq('client_id', company_id).in('post_id', data.map((item) => item.id)).order('id').limit(limit * 20);
  if (variants.error) throw variants.error;
  const posts = data.map((item) => ({ ...item, pages: variants.data.filter((variant) => variant.post_id === item.id) }));
  return { posts, total: count, offset };
});

await server.connect(new StdioServerTransport());
