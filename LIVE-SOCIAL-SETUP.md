# Enable live social accounts

## 1. Run the SQL

Open Supabase Dashboard → SQL Editor → New query. If the company workspace migrations are already applied, paste and run `supabase/migrations/202612260005_live_social.sql`. For a project that only has the original schema, apply the remaining migration files in filename order, each in its own query. Skip files you already ran. Migration 005 creates private token and request tables and a private video bucket for YouTube and TikTok.

## 2. Deploy the Edge Function

The Supabase CLI is installed on this PC. Open PowerShell in the Social Media Software project folder. Run the first two lines and complete Supabase sign-in in your browser. Then run the deploy line. [Supabase deploy docs](https://supabase.com/docs/guides/functions/deploy)

```powershell
$suiteCli = Get-ChildItem -Path "$env:LOCALAPPDATA\GridLogicDeveloperTools\supabase-cli" -Filter supabase.exe -Recurse | Select-Object -First 1
& $suiteCli.FullName login
& $suiteCli.FullName functions deploy social-hub --project-ref hzlfsqfychwbaflpfzqm --use-api
```

& $suiteCli.FullName functions deploy invite-company-client uses the same project reference and --use-api option. See CLIENT-PLATFORM-ACCESS.md for invitation setup. Deploy the entire `supabase/functions/social-hub` folder through the CLI, including both provider modules. The function config allows provider callbacks without a Supabase JWT. Every in-app request still validates the caller's Supabase session and company access.

## 3. Register provider apps and add secrets

Use this exact OAuth callback for all six platforms.

```text
https://hzlfsqfychwbaflpfzqm.supabase.co/functions/v1/social-hub
```

In Supabase open **Edge Functions → Secrets**, then add the settings below. Start with one provider if you prefer. Other providers won't affect the one you're testing. Keep client secrets out of the app's `.env.local` file and out of chat. If you deploy the app to a public site, set `APP_WEB_ORIGIN` to that site's HTTPS origin with no trailing slash. The localhost preview on port 8081 is also supported.

| Platform | Provider setup | Supabase secrets |
| --- | --- | --- |
| Facebook | Create a Meta app with Facebook Login for Business. Add the callback and Page permissions `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`. | `META_APP_ID`, `META_APP_SECRET`, `META_GRAPH_VERSION`. Optional `META_FACEBOOK_LOGIN_CONFIG_ID` if you use a Business Login configuration with the needed permissions. |
| Instagram | Use **API setup with Unified login**. Create a system-user token configuration with Instagram accounts required and `instagram_basic` and `instagram_content_publish`. Select the configuration and register the callback above. | `META_INSTAGRAM_UNIFIED_CONFIG_ID` and the Meta app secrets above. For apps using **API setup with Instagram login**, use `INSTAGRAM_APP_ID` and `INSTAGRAM_APP_SECRET` with `instagram_business_basic` and `instagram_business_content_publish`. |
| LinkedIn | Request Community Management API for a Company Page. Add the callback and obtain `r_organization_admin`, `r_organization_social`, `w_organization_social`. The authorizing user needs the relevant Company Page permissions. | `LINKEDIN_ORG_CLIENT_ID`, `LINKEDIN_ORG_CLIENT_SECRET`, `LINKEDIN_API_VERSION` (a supported `YYYYMM` version). |
| Threads | Create a Meta app with the Threads use case. Add the callback with `threads_basic` and `threads_content_publish`. | `THREADS_APP_ID`, `THREADS_APP_SECRET`. Use the Threads credentials from the use case. |
| TikTok | Add Login Kit, Display API and Content Posting API. Register the callback. Request `user.info.basic`, `video.list` and `video.upload` for TikTok inbox publishing. | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`. If TikTok approves this app for Direct Post, set `TIKTOK_DIRECT_POST_APPROVED` to `true`, grant `video.publish`, and reconnect the account. TikTok explicitly excludes utilities restricted to an internal team’s accounts from Direct Post eligibility. |
| YouTube | Enable YouTube Data API v3 in Google Cloud. Create a Web OAuth client, add the callback and request `youtube.readonly` and `youtube.upload`. Add test users while your consent screen is in testing. | `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`. These credentials authorize YouTube separately from the optional Google app sign-in. |

Provider dashboards and docs: [Meta apps](https://developers.facebook.com/apps/) · [Instagram publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing) · [Meta Threads collection](https://www.postman.com/meta/threads/overview) · [LinkedIn developer apps](https://www.linkedin.com/developers/apps) · [LinkedIn Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api) · [TikTok Developer Portal](https://developers.tiktok.com/) · [TikTok Content Posting rules](https://developers.tiktok.com/docs/en/content-sharing-guidelines) · [Google Cloud Console](https://console.cloud.google.com/) · [YouTube OAuth](https://developers.google.com/youtube/data/guides/authentication)

## 4. Connect the company's accounts

Open **Companies → your company → Pages → Live connections**. Choose a platform, grant access in the provider's window, check the connection, then select the correct account. To connect a profile link already in the directory and preserve its manager assignments, use **Manage existing pages → Connect this page**. Repeat for the company's other platforms.

**Live feed** loads posts from the selected connected account. **Publish** shows the formats the app currently supports. Facebook supports text and a single image, Instagram supports a single JPEG or an MP4 Reel, LinkedIn Company Pages support text, Threads supports text or a single image or MP4, and TikTok and YouTube support MP4. For TikTok inbox mode, finish the draft from the notification in the TikTok app. For providers that process media, check in-app publishing status until the provider confirms completion. Publishing here is immediate. The separate scheduled queue is not wired to these adapters.

Only Super admins and assigned Managers have the Publish tab. A Client or Manager can see only the live feeds allowed by their company or page access. Connections and publishing are subject to each platform's permissions, review and account eligibility. Uploads used by Facebook, Instagram or Threads must be reachable by the provider. TikTok and YouTube media use a private bucket and short-lived server-only download URLs.

## Deploy the web app on Vercel

Import the GitHub repository into Vercel with the repository root as the Root Directory. The checked-in vercel.json runs the Expo web build, serves dist, and allows direct visits to routes such as /companies and /auth/callback.

In Vercel Project Settings → Environment Variables, add EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY from the local .env.local file to the Production environment. Keep the Supabase service role key, provider secrets, and SMTP credentials out of the frontend. After changing variables, redeploy so the build includes them.

Once Vercel gives you the production URL, set it as the Supabase Auth Site URL and add that URL with /auth/callback and /auth/reset-password as allowed redirect URLs. Use the production origin, with no path, for APP_WEB_ORIGIN in Supabase Edge Function secrets.

The Supabase GitHub integration is separate from Vercel. Check its migration and Edge Function deployment logs before assuming the backend changes are live. If a migration was already run in SQL Editor, reconcile its migration history before retrying a deployment that reports an existing database object.
