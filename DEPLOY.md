# Deploying ALITA

Everything here is free and needs no payment card. Set aside about an hour the first time. Do the steps in order, because later ones use values from earlier ones.

Run every command in a terminal opened in this folder, unless a step says otherwise. Values go into the file `.env` in this folder, never into a chat or a commit.

| Part | Where it runs |
|---|---|
| Database, sign-in, scheduler | Supabase, Free plan |
| API (`services/api`) | Vercel, Hobby plan |
| Web app (`apps/web`) | Vercel, Hobby plan |
| Android app (`apps/mobile`) | An APK you install yourself |

## 0. Before you start

1. Install the packages: `pnpm install`
2. Check that `.env` exists. It already holds your Gemini key. If it has fewer lines than `env.example`, copy the missing lines over and leave them empty for now.
3. Create the two secrets ALITA makes for itself: `pnpm run setup`
   This adds `WORKER_SECRET` and `CREDENTIALS_KEY` to `.env`, then lists what is present and what is missing. It never shows a value.
4. Put your own email in `ALLOWED_EMAILS`. Only the addresses listed there can use your ALITA.

Keep a copy of `CREDENTIALS_KEY` in a password manager. If it changes later, connected calendars have to be connected again.

## 1. Supabase

### Create the project
1. Open [supabase.com/dashboard](https://supabase.com/dashboard) and choose **New project**. Region **South Asia (Mumbai)**, plan **Free**. Save the database password.
2. Fill in `.env`:

| In `.env` | Where to find it |
|---|---|
| `SUPABASE_PROJECT_REF` | Project Settings > General > Project ID |
| `SUPABASE_URL` | `https://<project ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Project Settings > API Keys > Publishable key (starts with `sb_publishable_`) |
| `DATABASE_URL` | **Connect** at the top > **Transaction pooler** (port 6543). Replace `[YOUR-PASSWORD]` with the database password. If the password contains characters such as `@`, `#` or `/`, [percent-encode](https://en.wikipedia.org/wiki/Percent-encoding) them |

You never need the secret or `service_role` key. Don't put it anywhere.

### Create the tables
```bash
pnpm exec supabase login
pnpm exec supabase link --project-ref <project ref>
pnpm exec supabase db push --remote --dry-run
pnpm exec supabase db push --remote
```
The dry run must list four migrations, from `20270101000001_init` to `20270101000004_written_at`. **`--remote` matters**: without it the command changes the database on your own computer.

If a migration complains about `pg_cron` or `pg_net`, open Database > Extensions in the dashboard, switch both on, and run the last command again.

### Set up sign-in
In **Authentication > Sign In / Providers > Email**:
- Email provider on.
- **Confirm email off.** The free mail sender only delivers a few messages an hour.
- Minimum password length 8.

## 2. The two Vercel projects

### Create and link them
```bash
pnpm dlx vercel@latest login
pnpm dlx vercel@latest link --cwd services/api
```
Answer: set up a new project, name `alita-api` (or another name you like), directory `./`, keep the detected settings.

Then the web app, **from this folder, not from `apps/web`**, because it needs the shared packages:
```bash
pnpm dlx vercel@latest link
```
Answer: set up a new project, name `alita-web`, and when it asks where the code is, answer **`apps/web`**. Keep the detected Next.js settings.

Check both in the [Vercel dashboard](https://vercel.com/dashboard):

| Project | Settings > Build and Deployment > Root Directory | Framework |
|---|---|---|
| `alita-api` | empty | FastAPI |
| `alita-web` | `apps/web`, with "Include files outside the root directory" on | Next.js |

### Find their addresses
Open each project's **Settings > Domains** and note the `….vercel.app` address. If `alita-api` was taken, Vercel added something to the name. Then fill in `.env`, with `https://` and without a slash at the end:
```
API_URL=https://alita-api.vercel.app
WEB_ORIGIN=https://alita-web.vercel.app
```

### Let the phone and the scheduler in
In **each** project: Settings > Deployment Protection > **Vercel Authentication: off** for production. Otherwise the app and the scheduler get Vercel's sign-in page instead of ALITA.

### Send the settings
```bash
pnpm run check-env
node scripts/push-env.mjs api alita-api --dry-run
node scripts/push-env.mjs api alita-api
node scripts/push-env.mjs web alita-web
```
Use your own project names. The script stops if something is missing or still points at `localhost`, and prints names only.

### Deploy
```bash
pnpm dlx vercel@latest deploy --prod --cwd services/api
pnpm dlx vercel@latest deploy --prod
```
The first is the API, the second is the web app. Compare the production address each one prints with `.env`. If one differs, correct `.env`, send the settings again and deploy both again.

Open `https://<your API>/health`. It should answer `{"status":"ok"}`. If it shows an error, look at the project's **Logs**: ALITA names the settings that are missing.

## 3. Connect the pieces

### Supabase needs to know the web address
**Authentication > URL Configuration**: Site URL = your `WEB_ORIGIN`. Add `<WEB_ORIGIN>/**` to the redirect URLs. Links for a forgotten password lead there, also for the phone.

### The scheduler needs to know the API
Without this step ALITA never speaks first. Open the **SQL Editor** in Supabase and run this with your own two values. `WORKER_SECRET` is in `.env`.
```sql
select vault.create_secret('https://alita-api.vercel.app', 'alita_api_url');
select vault.create_secret('<WORKER_SECRET from .env>',     'alita_worker_secret');
```
Then clear the editor so the secret isn't kept in a saved snippet. To change a value later:
```sql
select vault.update_secret((select id from vault.secrets where name = 'alita_api_url'), 'https://new-address');
```

### Create your account, then close the door
1. Open the web app, choose **Create an account** and use the email from `ALLOWED_EMAILS`.
2. In Supabase, **Authentication > Sign In / Providers**: switch **Allow new users to sign up** off. (`ALLOWED_EMAILS` already keeps strangers out. This keeps them out of the user list too.)

## 4. The Android app

Two ways. Both give an APK that talks to your deployed API.

### A. On this computer (free, no queue)
The Android tools are already inside this folder (`.android-sdk`, `.gradle-home`), so this works on this computer as it is:
```bash
pnpm apk --hosted
```
The result is `alita-arm64-v8a.apk` in this folder. The first build takes 15 to 30 minutes. On another computer, install Android Studio and Java 17 and set `ANDROID_HOME` first.

These builds are signed with Android's standard development key. That is fine for your own phone, but an APK from B can't be installed over one from A: uninstall first. Nothing is lost, because your data is on the server.

### B. In the cloud with Expo (free, with a queue)
```bash
cd apps/mobile
pnpm dlx eas-cli@latest login
pnpm dlx eas-cli@latest init
```
`init` prints a project ID. Because the config is partly code, add it by hand to `apps/mobile/app.json`, inside `"expo"`:
```json
"extra": { "eas": { "projectId": "<the ID>" } }
```
Then set the three addresses (they are public, every copy of the app contains them) and build:
```bash
pnpm dlx eas-cli@latest env:set --environment preview --visibility plaintext --name EXPO_PUBLIC_API_URL --value https://alita-api.vercel.app
pnpm dlx eas-cli@latest env:set --environment preview --visibility plaintext --name EXPO_PUBLIC_SUPABASE_URL --value https://<project ref>.supabase.co
pnpm dlx eas-cli@latest env:set --environment preview --visibility plaintext --name EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY --value sb_publishable_…
pnpm dlx eas-cli@latest build -p android --profile preview
```
Let Expo create and keep the signing key. When the build is done it prints a link and a QR code for the APK.

### Install it
Open the APK on the phone and allow installing from that source, or connect the phone by USB with USB debugging on:
```bash
.android-sdk/platform-tools/adb install -r alita-arm64-v8a.apk
```
From 2027 Google is extending developer verification to all certified Android phones. If yours refuses the APK, install it by USB as above, or see section C of [docs/09-DEPLOYMENT.md](docs/09-DEPLOYMENT.md) for the other ways.

### Later versions
Raise `version` and `android.versionCode` in `apps/mobile/app.json`, build again and install over the old one.

## 5. Optional extras
Each one works on its own. ALITA runs without them.

**Notifications while the app has been closed for long (Firebase, free).** Without this the phone plans its own reminders and checks for changes about once an hour.
1. [Firebase console](https://console.firebase.google.com): new project, no Analytics. Add an Android app with the package name `app.alita.mobile` and download `google-services.json` into this folder. It is ignored by git.
2. You need the Expo project from 4B (`login`, `init` and the project ID in `app.json`), also if you build with A.
3. Firebase > Project settings > Service accounts > generate a private key. Upload it with `pnpm dlx eas-cli@latest credentials -p android`: Google Service Account > Push Notifications (FCM V1). Then delete the file.
4. For A: put `GOOGLE_SERVICES_JSON=google-services.json` in `.env`. For B: `pnpm dlx eas-cli@latest env:set --environment preview --visibility secret --type file --name GOOGLE_SERVICES_JSON --value ../../google-services.json`
5. Build and install again. Settings > Notifications should say that the phone gets notifications even when the app is closed.

**Google Calendar, both ways.** Without this, a private calendar link (ICS) gives ALITA a read-only view.
1. [Google Cloud console](https://console.cloud.google.com), a **different project from the Gemini one**. Enable the Google Calendar API.
2. OAuth consent screen: External, add your email, and **publish it ("In production")**. In "Testing", Google ends the connection every 7 days. Google shows a warning about an unverified app: for your own account choose Advanced > Continue.
3. Create an OAuth client of type Web with the redirect address `<API_URL>/v1/integrations/google/callback`.
4. Put `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` in `.env`, send the API settings again and deploy the API again.

**Gmail.** ALITA searches, reads and drafts. She can't send unless you also set `EMAIL_SENDING=true`, and even then every message waits for your yes.
1. Same Google Cloud project and client as for the calendar. Enable the Gmail API and add the redirect address shown in Settings > Connections.
2. Google counts reading mail among its "restricted" permissions. For your own account the warning can be passed the same way as for the calendar.

**GitHub.** No server setting. On GitHub, open Settings > Developer settings > Fine-grained tokens, choose the repositories, and allow Contents, Pull requests and Actions to be read and Issues to be read and written. Paste the token in Settings > Connections.

**The desktop companion.** `pnpm desktop:pack` makes a program in `apps/desktop/dist`. When it starts and finds no ALITA on this computer, it asks for her address: enter that of the web project.

**Wikipedia.** Its rules ask every program for a way to reach whoever runs it, and it refuses requests without one. Put an email or web address of yours in `WIKIPEDIA_CONTACT`. It is sent to Wikipedia only.

**Better research.** Create a free key at [tavily.com](https://tavily.com), put it in `TAVILY_API_KEY`, send the API settings again and deploy the API again. Without it, research uses Wikipedia (with the contact above), papers, tech news and links you give.

**A computer of your own instead of Vercel for the API.** For one that is always on, with Docker. Supabase stays in the cloud.
1. Fill in `.env` as in steps 1 and 2. ALITA refuses to start when `SUPABASE_URL`, `DATABASE_URL`, `ALLOWED_EMAILS`, `WORKER_SECRET` or `CREDENTIALS_KEY` is missing.
2. `docker compose up -d --build`. This starts the API on port 8000 and a worker that looks for due jobs all the time. Both start again after a crash and with Docker.
3. The phone and the web app need an `https` address for it, for example from a free Cloudflare Tunnel or Tailscale Funnel. Put it in `API_URL`, `NEXT_PUBLIC_API_URL` and `EXPO_PUBLIC_API_URL`.
4. Leave out "The scheduler needs to know the API" in step 3: the worker does that work.

## 6. Check that it really works
Do these once, on the deployed system. Nothing here could be tested before deployment.

1. **Sign in** on the web and on the phone with the same account.
2. **The example from the brief.** Send: *"I have a meeting at 11, I need to work on backend integration, call a friend, and send my CV before Thursday."* You should get one event and three tasks. The line at the top must not say "Demo brain". If it does, `GEMINI_API_KEY` didn't reach the API.
3. **Same everywhere.** Tick off a task on the phone and watch it disappear on the web within 3 seconds, then the other way round.
4. **A reminder with the phone locked.** On the phone allow notifications in Settings > Notifications. Add an event that starts in 20 minutes. Lock the phone. The reminder comes 15 minutes before the event. Without Firebase, open the app once after adding the event if you added it on the web.
5. **The scheduler runs.** In the Supabase SQL Editor:
   ```sql
   select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
   select type, status, run_at, last_error from jobs order by updated_at desc limit 20;
   select status_code, created from net._http_response order by created desc limit 5;
   ```
   The first should say `succeeded` every minute. Jobs that are due become `done`. Status codes should be 200. A 401 there means the secret in the vault differs from `WORKER_SECRET`, or Deployment Protection is still on.
6. **Quiet at night.** The next morning, look at the API's Logs in Vercel. While nothing was due there should be no calls to `/internal/worker/run`.
7. **Strangers stay out.** This only works before you switch sign-ups off: sign up with an address that isn't in `ALLOWED_EMAILS`. Every screen should refuse with a clear message. Delete that user afterwards in Supabase > Authentication > Users.
8. **The deep check.** It needs you to be signed in. In the web app open the browser's developer tools > Network, click any request to the API, copy its `Authorization` header, and run:
   ```bash
   curl -H "Authorization: <the copied value>" https://alita-api.vercel.app/health/deep
   ```
   `ok` should be `true`, with every model listed as available and `late_jobs` at 0.
9. **She follows up, and the team thinks.** Plan a task for a few minutes from now and choose **Closely** in Settings > Notifications. She should say when it starts, and ask how it went after it ends. Then send *"Look at my whole week and tell me what to change."* You should see the names of the specialists while they think, and get an answer in about 20 seconds.

## 7. Changing things later
| You changed | Do this |
|---|---|
| The API | `pnpm dlx vercel@latest deploy --prod --cwd services/api` |
| The web app | `pnpm dlx vercel@latest deploy --prod` |
| The database | Add a new file in `supabase/migrations`, then `pnpm exec supabase db push --remote`. Never edit a migration that has been applied |
| A value in `.env` | `node scripts/push-env.mjs …`, then deploy that project |
| The Android app | Build and install a new APK |

Always run `pnpm check` first. If a deployment is bad, open the project in Vercel > Deployments and choose **Promote to production** on the previous one.

**A free Supabase project pauses after a week without any activity.** ALITA's own scheduler and Vercel's daily call keep it awake. If it does pause, press Restore in the dashboard.
