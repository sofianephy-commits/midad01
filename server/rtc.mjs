// LiveKit (open source SFU, self-hosted) integration. All media permissions are decided here, on the server,
// and pushed to the SFU so a client cannot publish what it was not granted.
import { AccessToken, RoomServiceClient, TrackSource, TrackType } from "livekit-server-sdk";

const SRC = { mic: [TrackSource.MICROPHONE], camera: [TrackSource.CAMERA], screen: [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO] };
export function sourcesFor(p, video = false) { return Object.entries(SRC).flatMap(([k, v]) => (p[k] && (video || k === "mic") ? v : [])); }

export function createRtc(env = process.env) {
  const url = env.LIVEKIT_URL, key = env.LIVEKIT_API_KEY, secret = env.LIVEKIT_API_SECRET;
  const http = env.LIVEKIT_HTTP || (url ? url.replace(/^ws/, "http") : "");
  const video = env.ENABLE_VIDEO === "1";
  const configured = !!(url && key && secret);
  const admin = configured ? new RoomServiceClient(http, key, secret) : null;
  const grantFor = (p) => { const s = sourcesFor(p, video); return { canSubscribe: true, canPublish: s.length > 0, canPublishData: false, canPublishSources: s }; };
  return {
    configured, url, video,
    async token(user, roomId, p) {
      const at = new AccessToken(key, secret, { identity: user.id, name: user.name, ttl: "6h" });
      at.addGrant({ roomJoin: true, room: roomId, ...grantFor(p) });
      return at.toJwt();
    },
    // push the current permissions to a connected participant (publishing stops immediately when revoked)
    async sync(roomId, userId, p) {
      if (!admin) return;
      try { await admin.updateParticipant(roomId, userId, undefined, grantFor(p)); } catch {}
    },
    async muteUser(roomId, userId) {
      if (!admin) return;
      try {
        const part = await admin.getParticipant(roomId, userId);
        for (const t of part.tracks) if (t.source === TrackSource.MICROPHONE && !t.muted) await admin.mutePublishedTrack(roomId, userId, t.sid, true);
      } catch {}
    },
    async remove(roomId, userId) { if (admin) try { await admin.removeParticipant(roomId, userId); } catch {} },
    async end(roomId) { if (admin) try { await admin.deleteRoom(roomId); } catch {} },
  };
}
