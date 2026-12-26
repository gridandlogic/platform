# Company workspaces

## Enable the database changes

In the existing Supabase project, open SQL Editor. Run the migration files in ascending filename order, in separate queries. If you already applied the signup approval change, start at 002. Each file applies once. Run 003 separately so PostgreSQL commits the new role and platform names before 004 uses them.

## Send client emails

1. Host the Expo web export at a public HTTPS address that serves the Expo app for every application path. The invitation uses its /login page.
2. In Supabase Auth URL Configuration, set that address as the Site URL and add its /auth/callback URL to Redirect URLs.
3. In Supabase Auth Emails, finish Custom SMTP for info@gridandlogic.com so email confirmation works for new clients.
4. Under Edge Function Secrets, add APP_WEB_ORIGIN with the public HTTPS origin and INVITE_SMTP_PASSWORD with the mailbox password. Keep the password in Supabase.
5. Deploy the invite-company-client Edge Function via the Supabase CLI using the project config in this folder. The function validates the caller with Supabase Auth and checks the caller's staff role in the database.
6. In Companies, open a company and go to Clients. Send the invite to the exact address the client will use. Existing approved staff accounts already have their staff access. Clients who create an account first confirm their email, then the app claims the invitation.

## Social pages and posts

Add company profiles as links or connect them through provider authorization. The Posts tab shows workspace posts. Use the Live feed and Publish tabs for connected accounts. See LIVE-SOCIAL-SETUP.md for the Supabase function and provider setup.

## Use with coding assistants

See mcp/README.md for Codex and Claude Code setup.
