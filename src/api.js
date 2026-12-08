export const getToken = () => localStorage.getItem("token");
export const setToken = (t) => (t ? localStorage.setItem("token", t) : localStorage.removeItem("token"));
export async function api(path, { method = "GET", body, keepalive } = {}) {
  const t = getToken();
  const r = await fetch("/api" + path, {
    method,
    ...(keepalive ? { keepalive: true } : {}),
    headers: { "content-type": "application/json", ...(t ? { authorization: "Bearer " + t } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(data.error || "error"); e.status = r.status; e.code = data.error; throw e; }
  return data;
}
export const nav = (to) => { history.pushState({}, "", to); window.dispatchEvent(new Event("navigate")); };
