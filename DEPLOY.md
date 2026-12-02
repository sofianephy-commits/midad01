# Free deployment (no card): Render + Neon + LiveKit Cloud + cron-job.org

The built frontend (`dist/`) is committed, so the host does not need to build it (the build needs ~2 GB RAM, more than a free host has).
To rebuild: `NODE_OPTIONS=--max-old-space-size=1500 npm run build`.

1. **Database (Neon free, no card)**: create a project, copy the connection string -> `DATABASE_URL`.
   The app runs on local SQLite and copies the whole database to this Postgres every few seconds after a change, and on shutdown.
   After a restart/wipe it restores itself from that copy. Limit: single instance only; a crash can lose the last ~5 seconds.
2. **Audio (LiveKit Cloud free "Build" plan)**: create a project; set `LIVEKIT_URL` (wss://...livekit.cloud), `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`.
   Audio only (`ENABLE_VIDEO` unset). Check the plan's current minute/connection limits on livekit.io/pricing.
3. **Render**: New Web Service from this repo (free plan; `render.yaml` is included). Set the 4 secrets above in the dashboard.
4. **Keep awake**: free Render services sleep after ~15 idle minutes. Create a cron-job.org job that requests `https://YOUR-APP.onrender.com/healthz` every 10 minutes.
   First request after a sleep takes ~30-60 s.
5. Password reset: no email server is bundled; the reset link is printed in the Render log.

Never commit the secrets above; they are only set in the Render dashboard.
