# Invite a client to connect social accounts

From a company workspace, click **Request client access**. Enter the client's email, select the accounts you want connected, then send one request. Select **Select all six** to request Facebook, Instagram, LinkedIn, Threads, TikTok and YouTube in one email. You can return later and request more platforms for the same client.

The email links to the company. The client signs in or signs up with the invited email address and confirms it if required. They can open **Companies → the company → Connections** to authorize the requested accounts one at a time. Each platform asks for its own consent. Clients can see company pages and posts; their invitation does not give them publishing or staff privileges.

**Pages** holds the company directory links and connection status. **Connections** lets staff authorize accounts themselves. Staff can keep an existing page's assignments by choosing **Manage existing pages → Connect this page**. **Clients** shows email delivery status, workspace acceptance, and pending or authorized platforms.

## Supabase setup

1. In Supabase SQL Editor, run any unapplied migrations in filename order. Apply `202612260003_company_roles_and_platforms.sql` separately before 004 because it adds enum values used by later migrations. This feature needs `202612260007_client_platform_requests.sql` after 004 and 005. Skip files you already applied.
2. In **Edge Functions → Secrets**, set `APP_WEB_ORIGIN` to the public HTTPS address where the app is available, and `INVITE_SMTP_PASSWORD` to the Hostinger mailbox password for `info@gridandlogic.com`. Set Supabase Auth Custom SMTP for that same mailbox if new clients need confirmation emails. Keep passwords in Supabase.
3. Deploy both Edge Functions, `invite-company-client` and `social-hub`. The project-specific commands and provider secrets are documented in [LIVE-SOCIAL-SETUP.md](LIVE-SOCIAL-SETUP.md).
4. Authorize the provider apps and add their credentials. A company profile link is useful for opening the page. Live posts are available once that platform's account has completed authorization.

[Supabase Edge Function deployment](https://supabase.com/docs/guides/functions/deploy) · [Supabase Auth custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)
