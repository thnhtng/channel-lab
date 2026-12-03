# Channel Lab v0.3

Local, single-user YouTube channel testing workspace. 100 simulated channels in the original workspace, and a separate read-only dashboard for real, individually authorized YouTube channels. No automated channel creation or verification bypass. Studio adds optional, explicitly authorized real uploads.

## Quick start

Requires Node.js 22+. No npm dependencies.

```sh
npm test
npm start
```

Open http://127.0.0.1:8765 (not localhost). The mock workspace runs without Google credentials. CSV, JSON backup, channel provisioning checklist, mock publishing queue and simulated analytics use browser localStorage. Back up JSON before changing browsers or clearing storage.

## Connect real channels

1. Create a Google Cloud project for this application. Enable YouTube Data API v3 and YouTube Analytics API.
2. Configure Google Auth Platform consent screen and authorized test users as appropriate. Create an OAuth client of type **Web application**. Register exact authorized redirect URI `http://127.0.0.1:8765/oauth/callback` (change port if using PORT).
3. Copy `.env.example` to `.env` and fill in the client ID and secret. Never commit `.env`.
4. Restart `npm start`; open Live YouTube connections. Click Connect, choose the owned channel in Google's chooser and consent. Repeat separately for each channel. If Google returns zero or multiple channels, the app refuses to save that connection rather than guessing.
5. Click Refresh for channel totals or Analytics for a 30-day daily report. Reports may have missing recent days due to Google processing delays. Disconnect revokes the grant; other channels using the same Google grant may require reconnecting.

By default the backend requests `youtube.readonly` and `yt-analytics.readonly`, uses OAuth state bound to a local browser session, PKCE, offline token refresh, CSRF protection and loopback-only binding. Tokens are never sent to the browser; the vault uses AES-256-GCM and a local key in `.data/` with restricted file permissions. Key and vault on the same disk are not a substitute for a production secrets manager. This is not a multi-user or internet-hosted service. Keep the data directory private. Do not expose the port remotely. OAuth external testing may have expiring refresh tokens and limits; follow Google's verification requirements. Live Google integration is untested until credentials are configured.

## Studio (v0.3)

Open `/studio`. Connect again using the upload permission button, choose a channel, stage an original MP4 (100 MiB max), explicitly select audience and synthetic-content disclosures, approve the exact target and visibility, then manually Run. Private is the default. The earliest execution time is enforced; there is no automatic scheduler. Upload sessions and job metadata are encrypted in the local vault. The same file hash cannot be staged twice in the workspace. Interrupted uploads resume the stored session; uncertain initiation is marked reconcile, never silently restarted. Local quota budget is 100 initiations/day (not a guarantee of Google quota). Google may restrict visibility depending on project status. Actual upload remains untested without credentials. Experiments support hypotheses, A/B descriptions, metrics and manual observations. Content planning is a deterministic template, not an LLM integration. PostgreSQL schema is a proposal, not connected. See docs/production.md.

## Tests and roadmap

`npm test` verifies encryption/tamper detection, date range, local page/API responses, CSRF rejection, invalid OAuth callback, missing configuration and no vault exposure. Original mock UI retained; browser end-to-end and Google integration not verified in this environment.

Remaining: production database + auth/tenant isolation; durable automatic worker; hosted deployment; data retention/compliance review. The official channel creation flow remains manual. Real API data must not be mixed across unrelated channel owners in violation of YouTube policies. Mock and real data are separate.

Official docs:
- https://developers.google.com/identity/protocols/oauth2/web-server
- https://developers.google.com/youtube/data/reference/rest/v3/channels/list
- https://developers.google.com/youtube/analytics/reference/reports/query
- https://developers.google.com/youtube/data/guides/using_resumable_upload_protocol
- https://developers.google.com/youtube/terms/developer-policies
