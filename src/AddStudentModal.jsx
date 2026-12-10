// Admin: enroll a registered student directly into a room, without an invite
// link. Searchable list of approved student accounts; rows already in the
// room show as joined. Adding is idempotent server-side.
import React, { useMemo, useState } from "react";
import { X, Search, UserPlus, Check } from "lucide-react";
import { useT } from "./i18n.jsx";
import { useUI } from "./ui.jsx";
import { api } from "./api.js";

export default function AddStudentModal({ room, users, endpoint, onAdded, onClose }) {
  const { t } = useT();
  const ui = useUI();
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState(null);
  // roomId set of users added in this session, on top of existing memberships
  const [joined, setJoined] = useState(() => new Set());

  const inRoom = (u) =>
    joined.has(u.id) || (u.rooms || []).some((r) => r.roomId === room.id && !r.banned && !r.pending);

  const students = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (users || [])
      .filter((u) => u.approved && !u.isAdmin && u.accountRole === "student")
      .filter((u) => !q || u.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, "ar"));
  }, [users, query]);

  async function add(u) {
    if (busyId || inRoom(u)) return;
    setBusyId(u.id);
    try {
      const r = await api(endpoint || `/admin/rooms/${room.id}/members`, { method: "POST", body: { userId: u.id } });
      if (r.added) {
        setJoined((prev) => new Set(prev).add(u.id));
        ui.toast(t.studentAdded, "success");
        onAdded?.();
      } else {
        ui.toast(t.studentAlreadyIn, "info");
      }
    } catch {
      ui.toast(t.err, "error");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}
      >
        <div className="modal-head">
          <div>
            <h3>{t.addStudent} — {room.name}</h3>
            <p className="modal-sub">{t.addStudentSub}</p>
          </div>
          <button type="button" className="ghost icon-sm" onClick={onClose} aria-label={t.cancel}>
            <X size={16} />
          </button>
        </div>
        <div className="search-box" style={{ marginBottom: 10 }}>
          <Search size={15} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.searchStudents} autoFocus />
        </div>
        <div className="add-student-list">
          {students.length === 0 && <div className="muted" style={{ padding: 8 }}>{t.noStudentsFound}</div>}
          {students.map((u) => {
            const member = inRoom(u);
            return (
              <div className="add-student-row" key={u.id}>
                <span className="add-student-name">{u.name}</span>
                {member ? (
                  <span className="tag ok add-student-joined">
                    <Check size={12} />
                    {t.addedTag}
                  </span>
                ) : (
                  <button type="button" className="primary sm" disabled={busyId === u.id} onClick={() => add(u)}>
                    <UserPlus size={13} />
                    <span>{t.add}</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
