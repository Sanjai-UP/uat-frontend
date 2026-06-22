# UAT Report Generator — Frontend Setup

## What this is
A React app with:
- Login (your Supabase account)
- A form auto-built from your `report_templates` schema (no hardcoding —
  add a new template row later and the form adapts)
- Drag-and-drop photo zones, one per slot
- "Generate report" button that calls your deployed `generate-docx` Edge
  Function and gives you a download link

## Step 1: Get your Supabase anon key

1. Supabase dashboard → your project → **Settings → API**
2. Copy the value under **Project API keys → anon / public**
   (NOT the `service_role` key — never use that one in frontend code)

## Step 2: Set up environment variables

1. In this folder, copy `.env.example` to a new file named `.env`
2. Open `.env` and paste in your anon key:
   ```
   VITE_SUPABASE_URL=https://sjzeatqpkyeheemcqldc.supabase.co
   VITE_SUPABASE_ANON_KEY=<paste your anon key here>
   ```
3. Save.

## Step 3: Install dependencies

In your terminal, inside this folder:
```
npm install
```

## Step 4: Run it locally

```
npm run dev
```

It'll print a local URL (usually `http://localhost:5173`). Open that in
your browser.

## Step 5: Log in

Use the same email/password you created earlier in Supabase
(Authentication → Users) — the one whose UUID you used in the seed SQL.

If you haven't set a password for that user yet, go to
**Authentication → Users**, click the user, and you can send a password
reset or set one directly.

## What to expect

- The form should load with all 10 SPF/PCS fields and 8 photo drop zones,
  grouped exactly like the report sections.
- Fill in fields, drag photos into each zone (or click to browse).
- Click **Generate report**.
- It will: save your data, upload your photos, call the Edge Function, and
  show a **Download .docx** button when done.

## If something breaks

Most likely failure points, and what they mean:

| Symptom | Likely cause |
|---|---|
| Blank white screen, console error about Supabase env vars | `.env` missing or not saved before `npm run dev` |
| "No active template found" | Check `report_templates` table has the seeded row with `is_active = true` |
| Stuck on "Saving…" | Check browser console (F12) for the exact Supabase error |
| Stuck on "Generating report…", then an error | This is the Edge Function responding — the error message shown IS the function's error, paste it to me verbatim |
| Login fails | Wrong email/password, or the user doesn't exist yet in Authentication → Users |

Paste me the exact error text (and a screenshot if it's easier) — don't
paraphrase it, I need the real wording to diagnose it.

## Deploying for real use (later)

Once this works locally, deploying to Vercel is the same flow as your
other projects (Fusion/WMS): push this folder to a GitHub repo, import it
in Vercel, add the same two env vars (`VITE_SUPABASE_URL`,
`VITE_SUPABASE_ANON_KEY`) in Vercel's project settings, deploy.

We'll do that step once local testing confirms everything works.
