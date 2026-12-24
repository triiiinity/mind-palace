/* ============================================================
   WORKER.JS — the little bit of the site that runs on Cloudflare.
   Everything else is plain files; this only answers one address:

     /api/followers   the follower counts of your Instagram accounts,
                      read with Instagram's official API
     /api/room/CODE   a room saved online under its save code
                      (GET opens it, PUT saves it)
     /api/old/CODE    the earlier saves of that room (see keepOld)
     /api/keep/CODE/ID  (POST {u}) fetch a picture from the internet and keep a
                      copy of it as that room's file ID, so a studio wall
                      picture survives the site it came from taking it down.
     /api/file/CODE/ID  a PDF in that room's library, or a picture in its blog (GET, PUT, DELETE).
                      Only someone with the save code can reach it.

   The keys (access tokens) live in Cloudflare as secrets, never in
   these files. Setup steps: INSTAGRAM-SETUP.md.
   ============================================================ */

// your accounts: the handle, and the name of the Cloudflare secret holding its token
const ACCOUNTS = [
  { handle: "projectgallery", secret: "IG_TOKEN_PROJECTGALLERY" },
  { handle: "triiinity.lester", secret: "IG_TOKEN_TRIIINITY" }
];

const API = "https://graph.instagram.com";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/followers") return followers(env);
    if (url.pathname === "/api/public" || url.pathname.startsWith("/api/public/")) return publicCloud(request, env, decodeURIComponent(url.pathname.slice(12)));
    if (url.pathname.startsWith("/api/room/")) return room(request, env, decodeURIComponent(url.pathname.slice(10)));
    if (url.pathname.startsWith("/api/old/")) return old(request, env, url.pathname.slice(9).split("/").map(decodeURIComponent));
    if (url.pathname.startsWith("/api/file/")) return file(request, env, url.pathname.slice(10).split("/").map(decodeURIComponent));
    if (url.pathname.startsWith("/api/keep/")) return keep(request, env, url.pathname.slice(10).split("/").map(decodeURIComponent));
    return env.ASSETS.fetch(request);           // every other address: the site's files
  },

  // once a week: renew each token so it doesn't run out after 60 days
  // (kept in the site's storage space, KV)
  async scheduled(event, env) {
    if (!env.KV) return;
    for (const a of ACCOUNTS) {
      const token = await tokenFor(a, env);
      if (!token) continue;
      try {
        const r = await fetch(`${API}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`);
        const j = await r.json();
        if (j.access_token) await env.KV.put("ig:" + a.secret, j.access_token);
      } catch (e) { /* try again next week */ }
    }
  }
};

async function tokenFor(a, env) {
  return (env.KV && await env.KV.get("ig:" + a.secret)) || env[a.secret] || "";
}

async function followers(env) {
  const out = await Promise.all(ACCOUNTS.map(async (a) => {
    const token = await tokenFor(a, env);
    if (!token) return { handle: a.handle, error: "not connected yet" };
    try {
      const r = await fetch(`${API}/me?fields=username,followers_count&access_token=${encodeURIComponent(token)}`);
      const j = await r.json();
      if (j.error) return { handle: a.handle, error: j.error.code === 190 ? "the key ran out: make a new one" : "instagram said no" };
      return { handle: j.username || a.handle, followers: j.followers_count };
    } catch (e) {
      return { handle: a.handle, error: "couldn't reach instagram" };
    }
  }));
  return new Response(JSON.stringify({ at: new Date().toISOString(), accounts: out }), {
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex" }
  });
}

/* ---------- rooms saved under a code ----------
   The code (like trinity-k3x9qa) is the only key, so it has a random part
   nobody could guess. Rooms are kept in the site's storage space (KV),
   which Cloudflare creates by itself the first time the site deploys. */

const CODE = /^[a-z0-9]{1,16}-[a-z0-9]{6,12}$/;
const MAX = 20 * 1024 * 1024;     // 20 MB per room (pictures you upload make it bigger)

async function room(request, env, code) {
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex" } });
  if (!CODE.test(code)) return json({ error: "that isn't a save code" }, 400);
  if (!env.KV) return json({ error: "online saving isn't switched on" }, 503);
  const key = "room:" + code;
  if (request.method === "GET") {
    const data = await env.KV.get(key);
    return data ? new Response(data, { headers: { "content-type": "application/json", "cache-control": "no-store" } }) : json({ error: "no room with that code" }, 404);
  }
  if (request.method === "PUT") {
    const text = await request.text();
    if (text.length > MAX) return json({ error: "too big" }, 413);
    let incoming;
    try { incoming = JSON.parse(text); if (!incoming.room) throw 0; } catch (e) { return json({ error: "not a room" }, 400); }
    // two devices: a device may only save over the copy it last saw (its "base"). If the other device
    // saved something since, this one is told (409), takes the newer copy, combines it with its own
    // changes and saves again, so nothing from either device is lost.
    const had = await env.KV.get(key);
    let out = text;
    if (had) {
      // pages from before Dec 24 2026 could save an old room over a newer one (see pullCloud in room.js), so they
      // can't save anymore until they're refreshed. Their changes wait in that browser.
      if (incoming.v !== 2) return json({ error: "refresh the page to save" }, 409);
      let was = 0, old = {}; try { old = JSON.parse(had); was = old.savedAt || 0; } catch (e) {}
      if (incoming.base === undefined || incoming.base === null || incoming.base !== was) return json({ error: "a newer copy is saved", savedAt: was }, 409);
      // a page left open from before a new part of the site existed (say, the log) doesn't know about
      // that part and would save without it. Anything the saved copy has that the new one leaves out is kept.
      const missing = Object.keys(old).filter((k) => !(k in incoming));
      if (missing.length) { missing.forEach((k) => { incoming[k] = old[k]; }); out = JSON.stringify(incoming); }
    }
    if (had) await keepOld(env, code, had);
    await env.KV.put(key, out);
    return json({ saved: new Date().toISOString() });
  }
  return json({ error: "no" }, 405);
}

/* ---------- earlier saves ----------
   Before a room is saved over, the copy that was there is kept for 14 days (the newest 20).
   GET /api/old/CODE lists their times, GET /api/old/CODE/TIME gives that copy. */
async function keepOld(env, code, had) {
  try {
    const pre = "old:" + code + ":";
    let at = 0; try { at = JSON.parse(had).savedAt || 0; } catch (e) {}
    await env.KV.put(pre + String(at).padStart(14, "0"), had, { expirationTtl: 14 * 86400 });
    const names = (await env.KV.list({ prefix: pre })).keys.map((k) => k.name).sort();
    for (const n of names.slice(0, -20)) await env.KV.delete(n);
  } catch (e) { /* never stop a save because of this */ }
}
async function old(request, env, [code, at]) {
  const json = (body, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex" } });
  if (request.method !== "GET") return json({ error: "no" }, 405);
  if (!CODE.test(code || "") || (at && !/^\d{1,14}$/.test(at))) return json({ error: "that isn't a save code" }, 400);
  if (!env.KV) return json({ error: "online saving isn't switched on" }, 503);
  const pre = "old:" + code + ":";
  if (!at) return json({ saves: (await env.KV.list({ prefix: pre })).keys.map((k) => +k.name.slice(pre.length)).sort((a, b) => b - a) });
  return json((await env.KV.get(pre + at.padStart(14, "0"))) || { error: "no such save" });
}

/* ---------- what visitors see: the home cloud's pictures, collection, grids and colors ----------
   GET /api/public: the copy anyone can see (no words, nothing else from the room).
   PUT /api/public/CODE: the owner's device sends a new copy. The first saved room to send one
   becomes the owner (kept as "public:owner"); after that only that save code can change it. */
async function publicCloud(request, env, code) {
  const json = (body, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  if (!env.KV) return json({}, 200);
  if (request.method === "GET") return json((await env.KV.get("public:cloud")) || "{}");
  if (request.method !== "PUT") return json({ error: "no" }, 405);
  if (!CODE.test(code || "") || !(await env.KV.get("room:" + code))) return json({ error: "not a save code" }, 403);
  const owner = await env.KV.get("public:owner");
  if (owner && owner !== code) return json({ error: "not yours" }, 403);
  const text = await request.text();
  if (text.length > 4 * 1024 * 1024) return json({ error: "too big" }, 413);
  let d; try { d = JSON.parse(text); } catch (e) { return json({ error: "not a cloud" }, 400); }
  const list = (a, n, ok) => (Array.isArray(a) ? a : []).filter((x) => typeof x === "string" && ok(x)).slice(-n);
  const pic = (u) => !/\/api\//.test(u) && /^(data:image\/|https?:\/\/|[a-z0-9._\/-]+$)/i.test(u);
  const clean = { pictures: list(d.pictures, 60, pic), grids: list(d.grids, 30, pic), colors: list(d.colors, 50, (h) => /^#[0-9a-f]{3,8}$/i.test(h)), collection: list(d.collection, 80, pic), art: list(d.art, 30, pic) };
  if (!owner) await env.KV.put("public:owner", code);
  await env.KV.put("public:cloud", JSON.stringify(clean));
  return json({ saved: true });
}

/* ---------- the library: PDFs kept with a room ----------
   Stored under the room's save code, so only its owner can open them.
   Up to 24 MB each (Cloudflare's storage holds up to 25 MB per thing). */

const FILE_ID = /^[a-z0-9]{6,24}$/;
const FILE_MAX = 24 * 1024 * 1024;

function fileType(data) {
  const head = new Uint8Array(data.slice(0, 12));
  return String.fromCharCode(...head.slice(0, 5)) === "%PDF-" ? "application/pdf"
    : head[0] === 0xff && head[1] === 0xd8 ? "image/jpeg"
    : head[0] === 0x89 && head[1] === 0x50 ? "image/png"
    : String.fromCharCode(...head.slice(0, 4)) === "GIF8" ? "image/gif"
    : String.fromCharCode(...head.slice(8, 12)) === "WEBP" ? "image/webp" : "";
}

async function keep(request, env, [code, id]) {
  const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  if (request.method !== "POST") return json({ error: "POST only" }, 405);
  if (!CODE.test(code || "") || !FILE_ID.test(id || "")) return json({ error: "not a file address" }, 400);
  if (!env.KV) return json({ error: "online saving isn't switched on" }, 503);
  let u = "";
  try { u = String((await request.json()).u || ""); } catch (e) {}
  if (!/^https?:\/\//i.test(u)) return json({ error: "not a picture link" }, 400);
  try {
    const r = await fetch(u, { headers: { "user-agent": "Mozilla/5.0 (mind palace studio wall)", accept: "image/*" }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return json({ error: "the site said no (" + r.status + ")" }, 502);
    const data = await r.arrayBuffer();
    const type = fileType(data);
    if (!type || type === "application/pdf" || data.byteLength > FILE_MAX) return json({ error: "not a picture" }, 415);
    await env.KV.put("file:" + code + ":" + id, data, { metadata: { type } });
    return json({ kept: id, type }, 200);
  } catch (e) { return json({ error: "couldn't reach that picture" }, 502); }
}

async function file(request, env, [code, id]) {
  const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex" } });
  if (!CODE.test(code || "") || !FILE_ID.test(id || "")) return json({ error: "not a file address" }, 400);
  if (!env.KV) return json({ error: "online saving isn't switched on" }, 503);
  const key = "file:" + code + ":" + id;
  if (request.method === "GET") {
    const got = await env.KV.getWithMetadata(key, "arrayBuffer");
    const data = got && got.value;
    if (!data) return json({ error: "no such file" }, 404);
    const type = (got.metadata && got.metadata.type) || "application/pdf";
    return new Response(data, { headers: { "content-type": type, "cache-control": "private, no-store", "x-robots-tag": "noindex" } });
  }
  if (request.method === "PUT") {
    const data = await request.arrayBuffer();
    if (data.byteLength > FILE_MAX) return json({ error: "too big" }, 413);
    // a PDF (the library) or a picture (the blog): check the first bytes
    const type = fileType(data);
    if (!type) return json({ error: "not a PDF or a picture" }, 400);
    await env.KV.put(key, data, { metadata: { type } });
    return json({ saved: new Date().toISOString() }, 200);
  }
  if (request.method === "DELETE") { await env.KV.delete(key); return json({ deleted: true }, 200); }
  return json({ error: "no" }, 405);
}
