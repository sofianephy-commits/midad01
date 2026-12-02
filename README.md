# Midad (مداد)
Free, self-hosted collaborative classroom whiteboard. No Lovable, no Supabase, no paid services.
Stack: Node 22 (built-in SQLite) + `ws` server, React + Excalidraw (MIT) client.

    npm install && npm run build && npm start     # http://localhost:8787
    npm test                                      # server tests (sync, permissions, persistence)

Env: PORT, DB_PATH, MAX_PARTICIPANTS, MAX_FILE_BYTES.

## Status
See ROADMAP.md. Deployment: DEPLOY.md. Audio is optional (needs LiveKit); video/screen share are built but off (`ENABLE_VIDEO=1`).
