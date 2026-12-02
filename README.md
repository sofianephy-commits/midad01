# Midad (مداد)
Free, self-hosted collaborative classroom whiteboard. No Lovable, no Supabase, no paid services.
Stack: Node 22 (built-in SQLite) + `ws` server, React + Excalidraw (MIT) client.

    npm install && npm run build && npm start     # http://localhost:8787
    npm test                                      # server tests (sync, permissions, persistence)

Env: PORT, DB_PATH, MAX_PARTICIPANTS, MAX_FILE_BYTES.

## Phase status
Phase 1 (board + rooms): done except PDF import/export and LaTeX (see ROADMAP.md).
Phase 2 (per-member permissions, waiting room, chat): roles enforced server-side already; granular toggles pending.
Phase 3 (audio/video): not started. Needs LiveKit OSS self-hosted on a server with a public IP + TURN.
