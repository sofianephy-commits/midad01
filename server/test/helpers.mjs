// Signup now needs admin approval. Tests create the app with ADMIN_PASSWORD and use this to get a ready user.
export const TEST_ENV = { ADMIN_PASSWORD: "adminpass1" };
const post = (base, path, body, token) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
export async function approvedSignup(base, name, password = "password123", accountRole = "teacher") {
  const su = await post(base, "/api/auth/signup", { name, password });
  if (su.status !== 201) return su.body;
  const ad = (await post(base, "/api/auth/login", { login: "admin", password: TEST_ENV.ADMIN_PASSWORD })).body;
  await fetch(base + "/api/admin/users/" + su.body.user.id, { method: "PATCH", headers: { "content-type": "application/json", authorization: "Bearer " + ad.token }, body: JSON.stringify({ approved: true, accountRole }) });
  return (await post(base, "/api/auth/login", { login: name, password })).body;
}
