<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules (Midad whiteboard)

- Board engine is `@excalidraw/excalidraw` (MIT), loaded only through `React.lazy` from `src/components/board/Board.tsx`. Why: browser-only; chosen over tldraw, which needs a paid production licence.
- Every drawing write goes through the `save_elements` database function; `page_elements` has no direct write grant. Why: permissions must be enforced on the server, and the function resolves conflicts.
- Conflict rule is higher `version` wins, lower `versionNonce` on ties; `src/lib/board-sync.ts` and `save_elements` must stay identical. Why: all devices converge and replays after reconnect are idempotent.
- Room roles live in `room_members` and change only through SECURITY DEFINER functions, never a client insert/update. Why: a participant must not promote themselves.
- Pages are soft-deleted (`deleted_at`). Why: realtime DELETE events cannot be filtered per room.
- Board images live in the private `room-files` bucket at `<room_id>/<file_id>`; limits are constants in `src/lib/rooms.ts` and the bucket settings. Why: storage policies read the room id from the path.
- All interface text goes through `src/lib/i18n.tsx` (ar + en); layout uses logical classes (`ms-`, `end-`, `border-s`). Why: RTL and LTR must both work.
- Schema changes go through the migration tool, which writes `drizzle/migrations/`.
