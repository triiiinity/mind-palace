/* ============================================================
   ROOM.JS — mind palace: a research room in four steps.
   1 remembering · 2 engaging · 3 creating · 4 sharing

   artists   your list. type a name in the bar, each artist gets a page
             of their work (made CUTOFF_YEAR or earlier) from the open
             museum collections (Art Institute of Chicago, The Met,
             Cleveland Museum of Art).
   explore   artists suggested from the ones on your list.
   lineages  a family tree for each artist on your list.
   mind palace  a word bank: every word that inspires you, as a cloud,
             a plain list (the inspiration bin) and a web of strings.

   Everything you add is saved in THIS browser. "backup" (bottom of
   collection) downloads a copy; "restore" loads it on another computer.
   ============================================================ */

(function () {
  const R = window.ROOM;
  const root = document.getElementById("room");
  if (!R || !root) return;

  const CUT = R.CUTOFF_YEAR || 2010;
  const CACHE_DAYS = 7;          // museum results are remembered this long ("refresh" re-asks)
  const MET_MAX = 40;            // The Met needs one request per object, so it's capped

  /* ---------- helpers ---------- */

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const plain = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const localDay = (d) => { const x = new Date(d); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); };
  const today = () => localDay(Date.now());     // your own day, not London's (it used to flip at 7pm in New York)
  const artistHref = (name) => "#artist/" + encodeURIComponent(name);

  // everything that's saved online under your save code (the rest is just this device's settings)
  const SYNC_KEYS = new Set(["mine", "dismissed", "lineAdds", "collection", "ideas", "commissions", "palace", "legend", "natureTags", "colors", "combos", "lists", "goals", "notes", "books", "fit", "grids", "things", "thingsStarted", "art", "artSeeded", "birth", "pixels", "walls", "palettes", "sheets", "pet", "media", "fonts", "log", "siteFont"]);
  // colors picked from the same picture share it: in this browser only the first one keeps the picture, the others
  // say "@c:" and that color's id (a phone's browser holds very little). Everywhere else they're whole colors.
  function shrinkColors(list) {
    if (!Array.isArray(list)) return list;
    const first = new Map(), ids = new Set();
    return list.map((c) => {
      const th = c && c.from && c.from.thumb, dup = c && ids.has(c.id); if (c) ids.add(c.id);
      if (typeof th !== "string" || th.length < 60) return c;
      if (first.has(th)) return { ...c, from: { ...c.from, thumb: "@c:" + first.get(th) } };
      if (c.id != null && !dup) first.set(th, c.id);
      return c;
    });
  }
  function wholeColors(list) {
    if (!Array.isArray(list)) return list;
    const ref = (c) => { const th = c && c.from && c.from.thumb; return typeof th === "string" && th.startsWith("@c:") ? th.slice(3) : null; };
    if (!list.some((c) => ref(c) != null)) return list;
    const by = new Map(); list.forEach((c) => { if (c && ref(c) == null && c.from && !by.has(String(c.id))) by.set(String(c.id), c.from.thumb); });
    return list.map((c) => ref(c) != null ? { ...c, from: { ...c.from, thumb: by.get(ref(c)) || "" } } : c);
  }
  const store = {
    get(k, d) { try { let v = JSON.parse(localStorage.getItem("room:" + k)); if (k === "colors") v = wholeColors(v); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) {
      if (catchingUp) return;
      try {
        const text = JSON.stringify(k === "colors" ? shrinkColors(v) : v);
        // remember which parts of the room changed on this device since it last synced, so two devices can be combined
        if (SYNC_KEYS.has(k) && localStorage.getItem("room:" + k) !== text) {
          let dirty = {}; try { dirty = JSON.parse(localStorage.getItem("room:dirty")) || {}; } catch (e) {}
          dirty[k] = Date.now(); localStorage.setItem("room:dirty", JSON.stringify(dirty));
        }
        try { localStorage.setItem("room:" + k, text); }
        catch (e) { dropCaches(); localStorage.setItem("room:" + k, text); }     // full: let go of the caches and try once more
      } catch (e) {
        // storage full or blocked: save online right away instead (see saveDue). What's kept in this browser is now
        // behind, so it isn't trusted the next time the site opens (see pullCloud)
        if (SYNC_KEYS.has(k)) { storageFull = true; try { localStorage.removeItem("room:syncOk"); } catch (e2) {} }
      }
    }
  };
  function dropCaches() {
    Object.keys(localStorage).filter((k) => k.startsWith("room:c:") || k === "siteFontFile").forEach((k) => localStorage.removeItem(k));
  }
  let tooFull = false;         // the online room doesn't fit in this browser: this page is showing an older room, so it must never save online
  let storageFull = false;     // this browser couldn't keep a change, so it has to go online soon
  let catchingUp = false;      // true while this page swaps in your other device's newer room and reloads: nothing old gets saved over it
  // when this device last changed something, as the page opens (for catching up with your other device)
  const OPENED_AT = store.get("localAt", 0);
  // colors kept the old way (every color with its own picture): make them smaller, without counting it as a change
  try {
    const was = localStorage.getItem("room:colors");
    if (was) { const small = JSON.stringify(shrinkColors(wholeColors(JSON.parse(was)))); if (small.length < was.length) localStorage.setItem("room:colors", small); }
  } catch (e) { /* storage blocked */ }
  // museum answers are cached so pages open fast; keep that cache under about 1.5 MB (0.4 on a phone, whose browser holds less) so the browser's
  // storage (about 5 MB for the whole site) always has room for your own things
  (function pruneCache() {
    try {
      const keys = Object.keys(localStorage).filter((k) => k.startsWith("room:c:"));
      let size = keys.reduce((t, k) => t + localStorage.getItem(k).length, 0);
      const phone = matchMedia("(pointer: coarse)").matches;
      if (size < (phone ? 4e5 : 1.5e6)) return;
      const aged = keys.map((k) => { let t = 0; try { t = JSON.parse(localStorage.getItem(k)).t || 0; } catch (e) {} return [k, t]; }).sort((a, b) => a[1] - b[1]);
      for (const [k] of aged) { if (size < (phone ? 2.5e5 : 1e6)) break; size -= localStorage.getItem(k).length; localStorage.removeItem(k); }
    } catch (e) { /* storage blocked */ }
  })();
  const cacheGet = (k, days) => { const c = store.get("c:" + k, null); return c && Date.now() - c.t < days * 864e5 ? c.v : null; };
  const cacheSet = (k, v) => store.set("c:" + k, { t: Date.now(), v });

  /* ---------- your saved things ---------- */

  let mine = store.get("mine", null) || R.STARTING_ARTISTS.map((name) => ({ name, note: "", added: today() }));
  let dismissed = store.get("dismissed", []);             // explore suggestions you said no to
  let lineAdds = store.get("lineAdds", {});               // names you added under someone in lineages
  let collection = store.get("collection", []);
  let ideas = store.get("ideas", []);
  let commissions = store.get("commissions", []);
  let legend = store.get("legend", null) || R.STRING_COLORS.map((c) => ({ ...c }));
  let natureTags = store.get("natureTags", null) || R.NATURE_TAGS.map((t) => ({ t, on: true }));
  let colors = store.get("colors", []);                   // picked colors: {id, hex, side, from:{title, artist, thumb}}
  let combos = store.get("combos", []);                   // saved color combinations: {id, name, hexes, layout}
  let lists = store.get("lists", null) || (R.STARTING_LISTS || []).map((l) => ({ id: uid(), name: l.name, items: l.items.map((t) => ({ id: uid(), t, done: false })) }));
  let gardenReady = false;                                // the garden (bottom of the page) draws once everything is set up
  let goals = store.get("goals", []);                     // progress tracker: {id, name, start, end, days:{date:true}}
  let notes = store.get("notes", null) || [{ id: uid(), title: "notes", text: "", draw: "" }];
  let books = store.get("books", []);   // your library: {id, title, author, pages, size, added, page, thumb, cloud}. the PDFs themselves live in IndexedDB
  let share = store.get("share", null) || { roomName: R.ROOM_NAME || "my room", artist: true, instagram: "", now: (R.NOW || []).map((x) => ({ ...x })), posts: [] };
  // someone without a save code (anyone but you): no menu, only the home cloud of pictures (see showPublic).
  // you get in on a new device with the address ending in #save: type your save code there.
  const VISITOR = !share.code;

  function saveAll() {
    store.set("localAt", Date.now());
    store.set("mine", mine); store.set("dismissed", dismissed); store.set("lineAdds", lineAdds);
    store.set("collection", collection); store.set("ideas", ideas); store.set("commissions", commissions);
    store.set("palace", palace); store.set("legend", legend);
    store.set("natureTags", natureTags); store.set("colors", colors); store.set("combos", combos);
    store.set("lists", lists); store.set("share", share); store.set("goals", goals); store.set("notes", notes);
    store.set("books", books);
    if (gardenReady) { drawGarden(); cloudSoon(); }
  }

  const isMine = (name) => mine.some((m) => plain(m.name) === plain(name));
  const mineEntry = (name) => mine.find((m) => plain(m.name) === plain(name));
  const savedWork = (id) => collection.find((w) => w.id === id);

  // 3 · the mind palace: every word, its group, where it sits on the web, and the strings between
  const GROUPS = R.GROUPS;
  const OLD_TYPE = { concept: "ideas", artist: "artists", work: "works", "place + time": "places", source: "sources", note: "ideas" };
  let palace = store.get("palace", null);
  if (!palace) { palace = buildPalace(); store.set("palace", palace); }   // first visit: the old web (or the grid) becomes words
  Object.defineProperty(palace, "nodes", { get() { return this.words; }, enumerable: false });   // the board code calls them nodes
  saveAll();

  function addArtist(name) {
    name = name.trim();
    if (!name || isMine(name)) return;
    mine.push({ name, note: "", added: today() });
    dismissed = dismissed.filter((d) => plain(d) !== plain(name));
    saveAll();
  }

  /* ============================================================
     MUSEUMS (pictures)
     ============================================================ */

  async function getJSON(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }

  async function fromChicago(q, limit = 100) {
    const fields = "id,title,artist_title,artist_display,date_display,date_end,image_id,medium_display,classification_title,thumbnail";
    const j = await getJSON(`https://api.artic.edu/api/v1/artworks/search?q=${encodeURIComponent(q)}&limit=${limit}&fields=${fields}`);
    const iiif = (j.config && j.config.iiif_url) || "https://www.artic.edu/iiif/2";
    return (j.data || []).map((a) => ({
      id: "aic-" + a.id, museum: "Art Institute of Chicago",
      title: a.title, artist: a.artist_title || (a.artist_display || "").split("\n")[0],
      date: a.date_display, year: a.date_end, medium: a.medium_display, kind: a.classification_title,
      thumb: a.image_id ? `${iiif}/${a.image_id}/full/400,/0/default.jpg` : "",
      img: a.image_id ? `${iiif}/${a.image_id}/full/843,/0/default.jpg` : "",
      ratio: a.thumbnail && a.thumbnail.width && a.thumbnail.height ? a.thumbnail.width / a.thumbnail.height : null,
      url: `https://www.artic.edu/artworks/${a.id}`
    }));
  }

  async function fromMet(q) {
    const s = await getJSON(`https://collectionapi.metmuseum.org/public/collection/v1/search?artistOrCulture=true&q=${encodeURIComponent(q)}`);
    const ids = (s.objectIDs || []).slice(0, MET_MAX);
    const objs = await Promise.all(ids.map((id) =>
      getJSON(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`).catch(() => null)));
    return objs.filter(Boolean).map((o) => ({
      id: "met-" + o.objectID, museum: "The Met",
      title: o.title, artist: o.artistDisplayName || "",
      date: o.objectDate, year: o.objectEndDate, medium: o.medium, kind: o.classification || o.objectName,
      thumb: o.primaryImageSmall || "", img: o.primaryImage || o.primaryImageSmall || "",
      ratio: null, url: o.objectURL
    }));
  }

  async function fromCleveland(q) {
    const j = await getJSON(`https://openaccess-api.clevelandart.org/api/artworks/?q=${encodeURIComponent(q)}&limit=80&created_before=${CUT}`);
    return (j.data || []).map((a) => {
      const web = (a.images && a.images.web) || {};
      const big = (a.images && (a.images.print || a.images.web)) || {};
      const who = (a.creators && a.creators[0] && a.creators[0].description) || "";
      return {
        id: "cma-" + a.id, museum: "Cleveland Museum of Art",
        title: a.title, artist: String(who).replace(/\s*\(.*$/, ""),
        date: a.creation_date, year: a.creation_date_latest, medium: a.technique, kind: a.type,
        thumb: web.url || "", img: big.url || web.url || "",
        ratio: Number(web.width) && Number(web.height) ? Number(web.width) / Number(web.height) : null,
        url: a.url
      };
    });
  }

  const SOURCES = [
    { key: "chicago", run: (q) => fromChicago(q) },
    { key: "met", run: (q) => fromMet(q) },
    { key: "cleveland", run: (q) => fromCleveland(q) }
  ];

  // is this work really by this artist? every part of the name has to be in the credit
  function byArtist(name, w) {
    const credit = plain(w.artist);
    return plain(name).split(/[\s-]+/).filter((t) => t.length > 1).every((t) => credit.includes(t));
  }
  function inRange(w) {
    const y = Number(w.year);
    return w.year == null || w.year === "" || isNaN(y) || y <= CUT;
  }

  // every work by one artist, from all three museums
  async function worksBy(name, fresh) {
    const key = "works:" + plain(name);
    if (!fresh) { const c = cacheGet(key, CACHE_DAYS); if (c) return c; }
    const counts = {}, failed = [];
    const lists = await Promise.all(SOURCES.map((src) => src.run(name)
      .then((list) => { const ok = list.filter((w) => byArtist(name, w) && inRange(w)); counts[src.key] = ok.length; return ok; })
      .catch(() => { failed.push(src.key); return []; })));
    const seen = new Set();
    const items = lists.flat().filter((w) => !seen.has(w.id) && seen.add(w.id));
    const res = { items, counts, failed };
    if (items.length) cacheSet(key, res);
    return res;
  }

  // a few pictures fast (Chicago only), for previews on cards
  async function previewOf(name) {
    const key = "pv:" + plain(name);
    const c = cacheGet(key, 30) || (cacheGet("works:" + plain(name), CACHE_DAYS) || {}).items;
    if (c) return c.filter((w) => w.thumb).slice(0, 4);
    try {
      const list = (await fromChicago(name, 40)).filter((w) => byArtist(name, w) && inRange(w) && w.thumb);
      cacheSet(key, list.slice(0, 6));
      return list.slice(0, 4);
    } catch (e) { return []; }
  }

  /* ============================================================
     WIKIDATA (spelling + life dates while you type, and who
     influenced whom, for explore + lineages)
     ============================================================ */

  const ARTISTY = /artist|painter|sculptor|photographer|printmaker|draughtsman|draftsman|weaver|textile|designer|illustrator|architect/i;

  async function wdSearch(q) {
    const j = await getJSON(`https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(q)}&language=en&uselang=en&type=item&limit=10&format=json&origin=*`);
    const list = (j.search || []).map((s) => ({ id: s.id, label: s.label, desc: s.description || "" }));
    return list.filter((s) => ARTISTY.test(s.desc)).concat(list.filter((s) => !ARTISTY.test(s.desc))).slice(0, 6);
  }

  async function sparql(query) {
    const j = await getJSON("https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(query));
    return j.results.bindings;
  }

  // {desc, by:[names], on:[names], movements:[names], peers:[names]}
  async function aboutArtist(name) {
    const key = "wd:" + plain(name);
    const c = cacheGet(key, 30);
    if (c) return c;
    const out = { desc: "", by: [], on: [], movements: [], peers: [] };
    try {
      const hits = await wdSearch(name);
      const hit = hits.find((h) => ARTISTY.test(h.desc) && plain(h.label) === plain(name)) || hits.find((h) => ARTISTY.test(h.desc));
      if (!hit) { cacheSet(key, out); return out; }
      out.desc = hit.desc;
      const Q = hit.id;
      const rows = await sparql(`SELECT ?kind ?oLabel WHERE {
        { wd:${Q} wdt:P737 ?o . BIND("by" AS ?kind) }
        UNION { ?o wdt:P737 wd:${Q} . ?o wdt:P31 wd:Q5 . BIND("on" AS ?kind) }
        UNION { wd:${Q} wdt:P135 ?o . BIND("movement" AS ?kind) }
        SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } LIMIT 80`);
      rows.forEach((r) => {
        const label = r.oLabel && r.oLabel.value;
        if (!label || /^Q\d+$/.test(label)) return;
        ({ by: out.by, on: out.on, movement: out.movements })[r.kind.value].push(label);
      });
      if (out.movements.length) {
        const peers = await sparql(`SELECT DISTINCT ?oLabel ?sl WHERE {
          wd:${Q} wdt:P135 ?m . ?o wdt:P135 ?m ; wdt:P31 wd:Q5 ; wikibase:sitelinks ?sl . FILTER(?o != wd:${Q})
          SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } ORDER BY DESC(?sl) LIMIT 14`).catch(() => []);
        out.peers = peers.map((r) => r.oLabel && r.oLabel.value).filter((l) => l && !/^Q\d+$/.test(l));
      }
    } catch (e) { return out; }   // don't cache a failure
    cacheSet(key, out);
    return out;
  }

  // hand-made relations first, Wikidata after
  function curatedNear(name) {
    const tree = Object.keys(R.LINEAGE).find((k) => plain(k) === plain(name));
    const rel = Object.keys(R.RELATED).find((k) => plain(k) === plain(name));
    const fromTree = tree ? R.LINEAGE[tree].flatMap((b) => b.artists) : [];
    const fromRel = rel ? R.RELATED[rel] : [];
    // and anyone whose own list mentions this artist
    const back = Object.keys(R.RELATED).filter((k) => R.RELATED[k].some((n) => plain(n) === plain(name)));
    return [...new Set(fromTree.concat(fromRel, back))];
  }

  /* ============================================================
     FRAME + ROUTES
     ============================================================ */

  /* the pages. The menu itself is in the left column (base.js).
     Put away for now (the code is still below, and everything people saved stays saved):
     blog, profile, the visitor's view, splitscreen, idea board, color picker (Dec 18: she picks colors in grids instead). */
  const PAGE_LIST = [["home", "home"], ["recent", "recent"], ["pet", "pet"], ["media", "media"], ["collection", "collection"], ["archive", "archive"], ["sheet", "lineup"], ["log", "log"], ["bin", "list"], ["images", "images"], ["library", "library"], ["bank", "color bank"], ["order", "order of operations"],
    ["goals", "goals"], ["fitness", "fitness"], ["grids", "grids"], ["pixel", "pixel art"], ["font", "font"], ["wall", "studio wall"], ["save", "save code"], ["star", "today's stars"]];
  const PAGES = PAGE_LIST.map(([k]) => k);
  // pages that were folded into others or put away, so old links still land somewhere
  const MOVED = { pure: "images", nature: "images", artists: "images", obliterate: "bank", progress: "order", notes: "home",
    split: "bank", ideas: "order", picker: "bank", blog: "home", visit: "home", share: "home" };
  // the way through, start to finish (the little "next" line at the bottom of each page)
  const TRAIL = ["bin", "images", "bank", "order"];
  const TRAIL_WHY = { bin: "write down what inspires you", images: "see real art and real pictures of it", picker: "pick the colors out",
    bank: "your colors, all together", order: "list the steps" };
  const LABEL = Object.fromEntries(PAGE_LIST);

  root.innerHTML = `
    <section id="rm-view"></section>
    <nav class="rm-trail" id="rm-trail" aria-label="next step"></nav>
    <aside class="rm-panel" id="rm-panel" hidden></aside>`;

  const TRAIL_ON = false;    // the "next:" line at the bottom of each page, put away
  function drawTrail(page) {
    const t = $("rm-trail"), k = TRAIL.indexOf(page);
    if (!t) return;
    if (!TRAIL_ON) { t.innerHTML = ""; return; }
    if (k < 0 || page === "bank") { t.innerHTML = ""; return; }
    const prev = TRAIL[k - 1], next = TRAIL[k + 1];
    t.innerHTML = `<span class="rm-trailsteps">${TRAIL.map((p, i) => `<a href="#${p}" class="${i < k ? "past" : i === k ? "here" : ""}" title="${esc(LABEL[p])}"></a>`).join("")}</span>`
      + (prev ? `<a href="#${prev}" class="rm-why">← ${esc(LABEL[prev])}</a>` : "")
      + (next ? `<a href="#${next}" class="rm-trailnext">next: ${esc(LABEL[next])} <span class="rm-why">${esc(TRAIL_WHY[next])}</span> →</a>` : `<span class="rm-why">that's the whole way through. start again with a new word →</span> <a href="#bin">list</a>`);
  }

  /* your 2026 work: a strip of small pictures across the top of every room page.
     Newest first (the last lines in works.js). Click one to see it big. */
  // works come from your portfolio site (see PORTFOLIO in base.js); small copies live in its images/thumbs/ folder
  const thumbOf = (file) => String(file).replace(/(^|\/)images\//, "$1images/thumbs/").replace(/\.[a-z0-9]+$/i, ".webp");
  function drawMyWork(box) {
    if (!box) return;
    if (!share.artist) { box.hidden = true; box.innerHTML = ""; return; }
    box.hidden = false;
    const list = (typeof worksWithTags === "function" ? worksWithTags([String(R.MY_WORK_TAG || "2026")]) : []).slice().reverse();
    if (!list.length) { box.hidden = true; return; }
    box.innerHTML = `<span class="rm-mylabel">${esc(R.MY_WORK_TAG || "2026")}</span>` + list.map((w, i) =>
      `<button type="button" data-i="${i}" title="${esc(w.title || "")}"><img src="${esc(thumbOf(w.file))}" data-full="${esc(w.file)}" alt="${esc(w.title || "")}" loading="lazy"></button>`).join("");
    // small copies (images/thumbs/…) keep the strip quick; a work without one yet just shows the full picture
    box.querySelectorAll("img").forEach((im) => im.addEventListener("error", () => { if (im.src.indexOf(im.dataset.full) < 0) im.src = im.dataset.full; }, { once: true }));
    box.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
      if (typeof openLightbox === "function") openLightbox(list, +b.dataset.i);
    }));
  }
  function route() {
    const h = decodeURIComponent(location.hash.slice(1));
    const isArtist = h.startsWith("artist/");
    const isBook = h.startsWith("read/");
    if (MOVED[h]) { location.replace("#" + MOVED[h]); return; }
    if (h === "save") { const back = route.last || "home"; history.replaceState(null, "", "#" + back); if (!route.last) route(); openSavePop(); return; }
    if (VISITOR) { route.last = "home"; root.dataset.page = "home"; closePanel(); showPublic(); return; }
    route.last = h || "home";
    if (thingSel && h !== "collection") { thingSel = null; drawSelBar(); }
    const page = isArtist ? "images" : isBook ? "library" : PAGES.includes(h) ? h : "home";
    closePanel();
    root.classList.toggle("on-web", page === "web");
    root.classList.toggle("on-bank", page === "bank");
    root.dataset.page = page;
    if (page === "bank") bankOrder = "new";      // the color bank opens newest first
    if (isArtist) showArtist(h.slice(7));
    else if (isBook) showBook(h.slice(5));
    else ({ home: showHome, images: showImages, library: showLibrary, picker: showPicker, bank: showBank, order: showOrder, bin: showBin,
            goals: showGoals, fitness: showFitness, grids: showGrids, collection: showThings, archive: showArchive, save: showSave, star: showStar, pixel: showPixel, font: showFont, wall: showWall, sheet: showSheet, log: showLog, recent: showFeed, pet: showPet, media: showMedia })[page]();
    drawTrail(page);
    closeMachine();
    petWalker();
    drawGarden();
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", route);

  /* ---------- the typing bar (with name suggestions) ---------- */

  function typingBar(box, { placeholder, onPick, suggest = true }) {
    box.innerHTML = `<form class="rm-bigbar g-bar" autocomplete="off">
        <input type="text" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}">
        <button type="submit" class="rm-btn">add</button>
        <ul class="rm-suggest" hidden></ul>
      </form>`;
    const form = box.querySelector("form"), input = form.querySelector("input"), list = form.querySelector(".rm-suggest");
    let timer, items = [], active = -1;
    const draw = () => {
      list.hidden = !items.length;
      list.innerHTML = items.map((s, i) => `<li class="${i === active ? "on" : ""}" data-i="${i}"><b>${esc(s.label)}</b> <span>${esc(s.desc)}</span></li>`).join("");
    };
    const pick = (name, item) => { input.value = ""; items = []; draw(); if (name.trim()) onPick(name.trim(), item || null); };
    input.addEventListener("input", () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 3 || !suggest) { items = []; draw(); return; }
      timer = setTimeout(() => wdSearch(q).then((r) => { if (input.value.trim() === q) { items = r; active = -1; draw(); } }).catch(() => {}), 250);
    });
    input.addEventListener("keydown", (e) => {
      if (!items.length) return;
      if (e.key === "ArrowDown") { active = (active + 1) % items.length; draw(); e.preventDefault(); }
      if (e.key === "ArrowUp") { active = (active - 1 + items.length) % items.length; draw(); e.preventDefault(); }
      if (e.key === "Escape") { items = []; draw(); }
    });
    list.addEventListener("mousedown", (e) => { const li = e.target.closest("li"); if (li) { e.preventDefault(); pick(items[+li.dataset.i].label, items[+li.dataset.i]); } });
    form.addEventListener("submit", (e) => { e.preventDefault(); pick(active >= 0 ? items[active].label : input.value, active >= 0 ? items[active] : null); });
    return input;
  }

  /* ============================================================
     ARTISTS: your list
     ============================================================ */

  /* ---------- one artist ---------- */

  const view = store.get("view", { medium: "all", squares: false, sort: "oldest" });

  async function showArtist(name) {
    const v = $("rm-view");
    const m = mineEntry(name);
    const others = mine.filter((x) => x !== m);
    const searchLinks = [
      ["MoMA", `https://www.moma.org/collection/?q=${encodeURIComponent(name)}`],
      ["Tate", `https://www.tate.org.uk/search?q=${encodeURIComponent(name)}`],
      ["Google Arts & Culture", `https://artsandculture.google.com/search?q=${encodeURIComponent(name)}`],
      ["Wikipedia", `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(name)}`]
    ];
    const curatedKey = Object.keys(R.ELSEWHERE).find((k) => plain(k) === plain(name));
    const elsewhere = curatedKey ? R.ELSEWHERE[curatedKey] : [];

    v.innerHTML = `
      <div class="rm-ahead">
        <div>
          <p class="rm-crumbs"><a href="#images">images</a>${others.length ? " · " + others.slice(-6).map((o) => `<a href="${artistHref(o.name)}">${esc(o.name)}</a>`).join(" · ") : ""}</p>
          <h1>${esc(name)}</h1>
          <p class="rm-why" id="rm-adesc"></p>
        </div>
        <div class="rm-aact">
          ${m ? `<button type="button" class="rm-btn quiet" id="rm-remove">remove from my list</button>` : `<button type="button" class="rm-btn" id="rm-addme">+ add to my artists</button>`}
          <button type="button" class="rm-btn quiet" id="rm-toweb">${palace.words.some((w) => plain(w.label) === plain(name)) ? "in the mind palace ✓" : "+ add to the mind palace"}</button>
        </div>
      </div>
      ${m ? `<textarea id="rm-anote" rows="2" placeholder="what I love about ${esc(name)}…">${esc(m.note)}</textarea>` : ""}
      <div class="rm-filters">
        <span>show <select id="rm-medium">
          <option value="all">everything</option><option value="paper">works on paper</option>
          <option value="painting">paintings</option><option value="other">other</option></select></span>
        <label><input type="checkbox" id="rm-squares"> squares only</label>
        <span>order <select id="rm-sort"><option value="oldest">oldest first</option><option value="newest">newest first</option><option value="shuffle">shuffle</option></select></span>
        <button type="button" id="rm-refresh">refresh</button>
        <span class="rm-status" id="rm-status">asking the museums…</span>
      </div>
      <div class="rm-grid big" id="rm-grid"><div class="rm-loading">${"<i></i>".repeat(12)}</div></div>
      <div class="rm-near" id="rm-near"></div>
      <div class="rm-elsewhere">
        <h3>${esc(name)} elsewhere</h3>
        <p class="rm-note">for work the open collections can't show. opens in a new tab.</p>
        <ul>
          ${elsewhere.map((e) => `<li${e.onview ? ' class="onview"' : ""}><a href="${esc(e.href)}" target="_blank" rel="noopener"><b>${esc(e.where)}</b> ${esc(e.what)}</a>${e.onview ? " <em>on view now</em>" : ""}</li>`).join("")}
          ${searchLinks.map(([w, h]) => `<li><a href="${h}" target="_blank" rel="noopener"><b>${w}</b> search for ${esc(name)}</a></li>`).join("")}
        </ul>
      </div>`;

    $("rm-medium").value = view.medium; $("rm-sort").value = view.sort; $("rm-squares").checked = view.squares;
    if (m) {
      $("rm-anote").addEventListener("input", (e) => { m.note = e.target.value; saveAll(); });
      $("rm-remove").addEventListener("click", () => {
        if (!confirmTwice($("rm-remove"), "click again to remove")) return;
        mine = mine.filter((x) => x !== m); saveAll(); location.hash = "#images";
      });
    } else $("rm-addme").addEventListener("click", () => { addArtist(name); showArtist(name); });
    $("rm-toweb").addEventListener("click", () => {
      const had = palace.words.find((w) => plain(w.label) === plain(name));
      if (!had) { const [w] = addWords(name); if (w) { w.type = "artists"; placeWord(palace, w); saveAll(); } }
      $("rm-toweb").textContent = "in the mind palace ✓";
    });

    let items = [], res = null;
    const draw = () => {
      const grid = $("rm-grid");
      if (!grid) return;
      const list = arrange(items, view);
      grid.classList.toggle("sq-only", view.squares);
      grid.innerHTML = list.length ? list.map(tileHTML).join("")
        : `<p class="rm-empty">${res && res.failed.length === SOURCES.length ? "the museums didn't answer. check your connection and press refresh." : items.length ? "nothing for this filter." : `nothing by ${esc(name)} in the open collections. try the links below, or check the spelling.`}</p>`;
      wireTiles(grid, list);
      if (res) $("rm-status").textContent = `${list.length} works · ` + SOURCES.map((s) => res.failed.includes(s.key) ? `${s.key} didn't answer` : `${s.key} ${res.counts[s.key] || 0}`).join(" · ");
    };
    const load = async (fresh) => {
      $("rm-status").textContent = "asking the museums…";
      res = await worksBy(name, fresh);
      if (decodeURIComponent(location.hash.slice(1)) !== "artist/" + name) return;   // you moved on
      items = res.items; draw();
    };
    $("rm-medium").addEventListener("change", (e) => { view.medium = e.target.value; store.set("view", view); draw(); });
    $("rm-sort").addEventListener("change", (e) => { view.sort = e.target.value; store.set("view", view); draw(); });
    $("rm-squares").addEventListener("change", (e) => { view.squares = e.target.checked; store.set("view", view); $("rm-grid").classList.toggle("sq-only", view.squares); });
    $("rm-refresh").addEventListener("click", () => load(true));
    load(false);

    // description + nearby artists (hand-made first, then Wikidata)
    const about = await aboutArtist(name);
    if (!$("rm-adesc")) return;
    $("rm-adesc").textContent = about.desc || "";
    const near = [...new Set(curatedNear(name).concat(about.by, about.on))].filter((n) => plain(n) !== plain(name)).slice(0, 24);
    if (near.length) $("rm-near").innerHTML = `<h3>near ${esc(name)}</h3><p class="rm-chips">${near.map((n) => `<a href="${artistHref(n)}" class="${isMine(n) ? "mine" : ""}">${esc(n)}</a>`).join("")}</p>`;
  }

  /* ---------- tiles ---------- */

  const PAPER = /paper|drawing|print|watercolou?r|graphite|pencil|ink|gouache|pastel|charcoal|lithograph|etching|screenprint|serigraph|woodcut|engraving|aquatint|crayon/i;
  const PAINT = /oil|acrylic|canvas|tempera|painting|panel|linen|enamel/i;
  function mediumOf(w) {
    const s = (w.medium || "") + " " + (w.kind || "");
    if (PAINT.test(s) && !/on paper/i.test(s)) return "painting";
    if (PAPER.test(s)) return "paper";
    return "other";
  }
  const squareish = (r) => r && r > 0.9 && r < 1.11;
  function shuffle(list) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function arrange(items, f) {
    let list = items.filter((w) => f.medium === "all" || mediumOf(w) === f.medium);
    if (f.sort === "oldest") list.sort((a, b) => (a.year || 9999) - (b.year || 9999));
    else if (f.sort === "newest") list.sort((a, b) => (b.year || 0) - (a.year || 0));
    else list = shuffle(list);
    return list;
  }

  function tileHTML(w) {
    const pic = w.thumb
      ? `<img src="${esc(w.thumb)}" alt="${esc(w.title)}" loading="lazy" referrerpolicy="no-referrer">`
      : `<span class="rm-pencil"><i>${esc(w.title || "untitled")}</i><small>no shareable image</small></span>`;
    const sq = squareish(w.ratio) ? " is-sq" : w.ratio ? " not-sq" : "";
    return `<button class="rm-tile${sq}${savedWork(w.id) ? " saved" : ""}" data-id="${esc(w.id)}" type="button">
      <span class="rm-pic">${pic}</span>
      <span class="rm-quick" role="button" tabindex="0" aria-label="save to my collection"><span class="q-plus">+</span><span class="q-x">×</span></span>
      <span class="rm-cap"><b>${esc(w.title || "untitled")}</b>${w.year ? ", " + esc(w.year) : ""}<br>${esc(w.artist || "")}</span>
    </button>`;
  }

  function wireTiles(box, list) {
    box.querySelectorAll(".rm-tile").forEach((el) => {
      const w = list.find((x) => x.id === el.dataset.id);
      el.addEventListener("click", () => openPanel(w));
      // the little + saves it straight to the collection (no tags or notes needed); × takes it out again
      const q = el.querySelector(".rm-quick");
      const quick = (e) => {
        e.stopPropagation(); e.preventDefault();
        if (savedWork(w.id)) {
          collection = collection.filter((x) => x.id !== w.id);
          ideas.forEach((i) => { i.refs = i.refs.filter((r) => r !== w.id); });
          saveAll(); markTile(w.id, false);
          if (location.hash === "#images" && imgView === "saved") showImages();
        } else {
          collection = collection.concat({ ...w, tags: [], note: "", saved: today(), at: new Date().toISOString() });
          saveAll(); markTile(w.id, true);
        }
      };
      q.addEventListener("click", quick);
      q.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") quick(e); });
      const img = el.querySelector("img");
      if (!img) return;
      img.addEventListener("load", () => {
        if (!img.naturalWidth) return;
        w.ratio = img.naturalWidth / img.naturalHeight;
        el.classList.toggle("is-sq", squareish(w.ratio));
        el.classList.toggle("not-sq", !squareish(w.ratio));
      });
      img.addEventListener("error", () => { img.outerHTML = `<span class="rm-pencil"><i>${esc(w.title || "untitled")}</i><small>image didn't load</small></span>`; });
    });
  }

  /* ============================================================
     EXPLORE: suggestions from your list
     ============================================================ */

  // how famous is each name? (number of Wikipedia languages it has a page in — fewer = more niche)
  async function fameOf(names) {
    const need = names.filter((n) => cacheGet("fame:" + plain(n), 30) == null).slice(0, 60);
    if (need.length) {
      try {
        const values = need.map((n) => `"${n.replace(/["\\]/g, "")}"@en`).join(" ");
        const rows = await sparql(`SELECT ?name (MAX(?sl) AS ?s) WHERE { VALUES ?name { ${values} } ?o rdfs:label ?name ; wdt:P31 wd:Q5 ; wikibase:sitelinks ?sl . } GROUP BY ?name`);
        const got = {};
        rows.forEach((r) => { got[plain(r.name.value)] = +r.s.value; });
        need.forEach((n) => cacheSet("fame:" + plain(n), got[plain(n)] != null ? got[plain(n)] : -1));
      } catch (e) { /* unknown for now */ }
    }
    const out = {};
    names.forEach((n) => { const f = cacheGet("fame:" + plain(n), 30); out[plain(n)] = f == null ? -1 : f; });
    return out;
  }
  const fameWord = (f) => f < 0 ? "" : f >= 80 ? "well known" : f >= 40 ? "known" : f >= 15 ? "lesser known" : "niche";

  const exOpts = store.get("exOpts", { order: "close", deeper: false });

  async function showExplore() {
    const v = $("rm-view");
    v.innerHTML = `
      <p class="rm-intro">artists near the ones on your list. add the ones you like and the suggestions move with you, further out each time. you decide who stays.</p>
      <div class="rm-filters">
        <span>order <select id="rm-exorder"><option value="close">closest to my list</option><option value="niche">most niche first</option></select></span>
        <label><input type="checkbox" id="rm-deeper"${exOpts.deeper ? " checked" : ""}> go deeper (artists near the suggestions)</label>
      </div>
      <div class="rm-recs" id="rm-recs"><div class="rm-loading">${"<i></i>".repeat(8)}</div></div>
      ${dismissed.length ? `<p class="rm-why rm-backup">${dismissed.length} passed on · <button type="button" id="rm-undismiss">bring them back</button></p>` : ""}`;
    $("rm-exorder").value = exOpts.order;
    $("rm-exorder").addEventListener("change", (e) => { exOpts.order = e.target.value; store.set("exOpts", exOpts); showExplore(); });
    $("rm-deeper").addEventListener("change", (e) => { exOpts.deeper = e.target.checked; store.set("exOpts", exOpts); showExplore(); });
    if ($("rm-undismiss")) $("rm-undismiss").addEventListener("click", () => { dismissed = []; saveAll(); showExplore(); });

    // score: a point for each of your artists they're near (hand-made links count a bit more)
    const cand = new Map();
    const bump = (n, because, pts) => {
      if (!n || isMine(n) || dismissed.some((d) => plain(d) === plain(n))) return;
      const k = plain(n);
      const c = cand.get(k) || { name: n, score: 0, because: new Set() };
      c.score += pts; c.because.add(because); cand.set(k, c);
    };
    const abouts = await Promise.all(mine.map((m) => aboutArtist(m.name)));
    mine.forEach((m, i) => {
      curatedNear(m.name).forEach((n) => bump(n, m.name, 1.5));
      abouts[i].by.forEach((n) => bump(n, m.name, 1));
      abouts[i].on.forEach((n) => bump(n, m.name, 1));
      abouts[i].peers.forEach((n) => bump(n, m.name, 0.5));
    });
    if (exOpts.deeper) {
      const first = [...cand.values()].sort((a, b) => b.score - a.score).slice(0, 15);
      const deeper = await Promise.all(first.map((c) => aboutArtist(c.name)));
      first.forEach((c, i) => {
        curatedNear(c.name).concat(deeper[i].by, deeper[i].on).forEach((n) => { if (!cand.has(plain(n))) bump(n, "via " + c.name, 0.3); else bump(n, "via " + c.name, 0.2); });
      });
    }
    let recs = [...cand.values()].sort((a, b) => b.because.size - a.because.size || b.score - a.score).slice(0, 40);
    const fame = await fameOf(recs.map((r) => r.name));
    if (exOpts.order === "niche") recs.sort((a, b) => {
      const fa = fame[plain(a.name)], fb = fame[plain(b.name)];
      return (fa < 0 ? 999 : fa) - (fb < 0 ? 999 : fb) || b.score - a.score;
    });
    recs = recs.slice(0, 30);
    const box = $("rm-recs");
    if (!box) return;
    box.innerHTML = recs.map((r) => `
      <div class="rm-rec" data-name="${esc(r.name)}">
        <a class="rm-strip" href="${artistHref(r.name)}"><i></i><i></i><i></i><i></i></a>
        <a href="${artistHref(r.name)}"><b>${esc(r.name)}</b></a>
        <span class="rm-why">${fameWord(fame[plain(r.name)]) ? `<span class="rm-fame f-${fameWord(fame[plain(r.name)]).replace(/ /g, "-")}">${fameWord(fame[plain(r.name)])}</span> · ` : ""}near ${[...r.because].slice(0, 3).map(esc).join(" + ")}</span>
        <span class="rm-row"><button type="button" class="rm-btn" data-add>+ add</button><button type="button" class="rm-del" data-no>not for me</button></span>
      </div>`).join("") || `<p class="rm-empty">add a few artists first, then come back.</p>`;

    box.querySelectorAll(".rm-rec").forEach(async (card) => {
      const name = card.dataset.name;
      card.querySelector("[data-add]").addEventListener("click", (e) => { addArtist(name); e.target.textContent = "added ✓"; e.target.disabled = true; });
      card.querySelector("[data-no]").addEventListener("click", () => { dismissed.push(name); saveAll(); card.remove(); });
      const pics = await previewOf(name);
      const cells = card.querySelectorAll(".rm-strip i");
      pics.forEach((w, i) => { if (cells[i]) cells[i].innerHTML = `<img src="${esc(w.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">`; });
    });
  }

  /* ============================================================
     LINEAGES: one tree per artist on your list
     ============================================================ */

  async function showLineages() {
    const v = $("rm-view");
    v.innerHTML = `<p class="rm-intro">a tree for each artist on your list. click any name to see their work. add your own names at the bottom of each tree.</p>
      <div class="rm-trees" id="rm-trees"><div class="rm-loading">${"<i></i>".repeat(6)}</div></div>
      <div class="rm-bridges" id="rm-bridges"></div>`;

    const trees = await Promise.all(mine.map(async (m) => {
      const key = Object.keys(R.LINEAGE).find((k) => plain(k) === plain(m.name));
      let branches;
      if (key) branches = R.LINEAGE[key].map((b) => ({ label: b.label, artists: b.artists.slice() }));
      else {
        const a = await aboutArtist(m.name);
        const near = curatedNear(m.name);
        branches = [
          { label: "influenced by", artists: a.by },
          { label: "influenced", artists: a.on },
          { label: a.movements.length ? a.movements.join(", ") : "movement", artists: a.peers.slice(0, 8) },
          { label: "related", artists: near }
        ].filter((b) => b.artists.length);
      }
      const adds = lineAdds[m.name] || [];
      if (adds.length) branches.push({ label: "my additions", artists: adds, mine: true });
      return { root: m.name, branches };
    }));
    if (!$("rm-trees")) return;

    // bridges: names that show up under two or more of your artists (or are on your list and under another)
    const where = new Map();
    trees.forEach((t) => t.branches.forEach((b) => b.artists.forEach((n) => {
      const k = plain(n); const e = where.get(k) || { name: n, roots: new Set() }; e.roots.add(t.root); where.set(k, e);
    })));
    mine.forEach((m) => { const e = where.get(plain(m.name)); if (e) e.roots.add(m.name); });
    const bridges = [...where.values()].filter((e) => e.roots.size > 1);
    const bridgeSet = new Set(bridges.map((b) => plain(b.name)));

    const nameLink = (n, rootName, mineList) => `<li><a href="${artistHref(n)}" class="${isMine(n) ? "mine" : ""}${bridgeSet.has(plain(n)) ? " bridge" : ""}">${esc(n)}</a>${mineList ? ` <button type="button" class="rm-del" data-root="${esc(rootName)}" data-del="${esc(n)}">×</button>` : ""}</li>`;
    $("rm-trees").innerHTML = trees.map((t) => `
      <div class="rm-tree">
        <h2><a href="${artistHref(t.root)}">${esc(t.root)}</a></h2>
        ${t.branches.map((b) => `<div class="rm-branch"><h4>${esc(b.label)}</h4><ul>${b.artists.map((n) => nameLink(n, t.root, b.mine)).join("")}</ul></div>`).join("") || `<p class="rm-why">no family tree found yet. add names below.</p>`}
        <form class="rm-lineadd" data-root="${esc(t.root)}"><input placeholder="+ add a name under ${esc(t.root)}"></form>
      </div>`).join("") || `<p class="rm-empty">add artists to your list first.</p>`;
    $("rm-bridges").innerHTML = bridges.length ? `<h4>bridges</h4><p class="rm-why">names that connect two or more of your artists</p>
      ${bridges.map((b) => `<a href="${artistHref(b.name)}" class="${isMine(b.name) ? "mine" : ""}">${esc(b.name)}</a> <span class="rm-why">${[...b.roots].filter((r) => plain(r) !== plain(b.name)).map(esc).join(" + ")}</span>`).join("<br>")}` : "";

    v.querySelectorAll(".rm-lineadd").forEach((f) => f.addEventListener("submit", (e) => {
      e.preventDefault();
      const n = f.querySelector("input").value.trim();
      if (!n) return;
      (lineAdds[f.dataset.root] = lineAdds[f.dataset.root] || []).push(n); saveAll(); showLineages();
    }));
    v.querySelectorAll(".rm-del[data-root]").forEach((b) => b.addEventListener("click", () => {
      lineAdds[b.dataset.root] = (lineAdds[b.dataset.root] || []).filter((n) => n !== b.dataset.del); saveAll(); showLineages();
    }));
  }

  /* ============================================================
     3 · THE MIND PALACE: a word bank.
     Every word you put in (the grid, gray, jellyfish, alaska…) is one
     list: the palace. It sorts itself into groups (artists, places,
     nature, colors, materials…) and shows three ways:
       mind palace       the landing page: a slow cloud of every word
       inspiration bin   just the words, as a list
       web               the words floating in their groups; tie them
                         together with colored strings
     ============================================================ */


  // a first guess at a word's group, from the word itself
  function guessGroup(label) {
    const p = plain(label);
    const known = new Set([...R.STARTING_ARTISTS, ...Object.keys(R.LINEAGE), ...Object.values(R.LINEAGE).flat().flatMap((b) => b.artists),
      ...Object.keys(R.RELATED), ...Object.values(R.RELATED).flat()].map(plain));
    if (isMine(label) || known.has(p)) return "artists";
    for (const [g, words] of Object.entries(R.GROUP_WORDS)) {
      if (words.some((w) => new RegExp("(^|\\W)" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "s?(\\W|$)").test(p))) return g;
    }
    if (/^["“]|\bessay\b|\bbook\b|\bletter\b/.test(p)) return "sources";
    return "ideas";
  }
  // a second guess from Wikipedia's one-line description, for words the first guess didn't know
  function groupFromDescription(d) {
    d = plain(d);
    if (!d) return "";
    if (/painter|artist|sculptor|photographer|printmaker|illustrator|designer|architect|weaver|textile/.test(d)) return "artists";
    if (/video game|website|film|television|tv series|band|album|song|franchise|virtual pet|social network|cartoon|anime|comic|toy|brand|singer|musician|rapper|actor|actress/.test(d)) return "culture";
    if (/\b(state|city|country|island|region|province|county|town|capital|mountain|river|lake|borough|neighborhood|village|national park|desert|peninsula|archipelago)\b/.test(d)) return "places";
    if (/species|genus|family of|order of|invertebrate|animal|plant|fung|tree|bird|fish|mammal|insect|flower|weather|phenomenon|cnidaria|mineral/.test(d)) return "nature";
    if (/\bcolou?r\b|hue|shade/.test(d)) return "colors";
    if (/material|pigment|fabric|textile|allotrope|medium|paper/.test(d)) return "materials";
    if (/essay|book|novel|article|poem|treatise/.test(d)) return "sources";
    return "";
  }

  function buildPalace() {
    const old = store.get("webs", null) || [seedWeb(R.GRID_WEB)];
    const P = { words: [], links: [], view: null };
    const byLabel = {}, remap = {};
    old.forEach((W) => {
      W.nodes.forEach((n) => {
        const k = plain(n.label);
        if (!byLabel[k]) {
          let g = OLD_TYPE[n.type] || "ideas";
          if (g === "ideas") { const guess = guessGroup(n.label); if (guess !== "ideas") g = guess; }
          byLabel[k] = { id: n.id, label: n.label, type: g, notes: n.notes || "", url: n.url || "", added: today(), x: 0, y: 0 };
          P.words.push(byLabel[k]);
        }
        remap[n.id] = byLabel[k].id;
      });
      W.links.forEach((l) => {
        const a = remap[l.a], b = remap[l.b];
        if (a && b && a !== b && !P.links.some((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))) P.links.push({ ...l, a, b });
      });
    });
    sortIntoGroups(P);
    return P;
  }

  // where each group sits: around a ring, in the order of GROUPS
  function groupCenters(P) {
    const present = GROUPS.filter((g) => P.words.some((w) => w.type === g));
    const r = 240 + present.length * 30;
    const out = {};
    present.forEach((g, i) => {
      const a = (i / present.length) * Math.PI * 2 - Math.PI / 2;
      out[g] = { x: Math.round(Math.cos(a) * r * 1.35), y: Math.round(Math.sin(a) * r) };
    });
    return out;
  }
  function spot(c, k) {          // the k-th place in a group: a loose sunflower spiral
    const a = k * 2.399963, d = 64 * Math.sqrt(k + 0.4);
    return { x: Math.round(c.x + Math.cos(a) * d * 1.6), y: Math.round(c.y + Math.sin(a) * d * 0.8) };
  }
  function sortIntoGroups(P) {
    const C = groupCenters(P);
    GROUPS.forEach((g) => P.words.filter((w) => w.type === g).forEach((w, k) => Object.assign(w, spot(C[g], k))));
  }
  function placeWord(P, w) {
    const C = groupCenters(P);
    const k = P.words.filter((x) => x.type === w.type && x !== w).length;
    const s = spot(C[w.type] || { x: 0, y: 0 }, k);
    w.x = s.x + Math.round((Math.random() - 0.5) * 20); w.y = s.y + Math.round((Math.random() - 0.5) * 14);
  }

  // add one word (or several, separated by commas). Returns the words added.
  function addWords(text, near) {
    const added = [];
    text.split(",").map((t) => t.trim()).filter(Boolean).forEach((label) => {
      if (palace.words.some((w) => plain(w.label) === plain(label))) return;
      const w = { id: uid(), label, type: guessGroup(label), notes: "", url: "", added: today(), x: 0, y: 0 };
      palace.words.push(w);
      if (near) { w.x = Math.round(near.x + 150 + Math.random() * 60); w.y = Math.round(near.y + (Math.random() - 0.5) * 200); }
      else placeWord(palace, w);
      added.push(w);
      if (w.type === "ideas") refineGroup(w);
    });
    saveAll();
    return added;
  }
  // ask Wikipedia what the word is; move it to that group (and its spot) if it fits one better
  async function refineGroup(w) {
    const s = await wikiSummary(w.label);
    const g = s && groupFromDescription(s.description);
    if (!g || w.type !== "ideas" || !palace.words.includes(w)) return;
    w.type = g; placeWord(palace, w); saveAll();
    const h = location.hash.slice(1);
    if (h === "bin") showBin(); else if (h === "palace") showPalace(); else if (h === "web") drawBoard();
  }

  function deleteWord(id) {
    palace.words.splice(palace.words.findIndex((x) => x.id === id), 1);
    palace.links = palace.links.filter((l) => l.a !== id && l.b !== id);
    saveAll();
  }

  // the add bar on all three pages
  function wordBar(box, onAdd, extra = "") {
    box.innerHTML = `<form class="rm-bigbar g-bar" autocomplete="off">
        <input id="rm-wlabel" placeholder="add something" aria-label="add something">
        <button type="submit" class="rm-btn">add</button>
      </form>${extra}<span class="rm-status rm-wsaid"></span>`;
    const input = box.querySelector("input");
    box.querySelector("form").addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      const added = onAdd(text);
      const said = box.querySelector(".rm-wsaid");
      said.textContent = added.length ? "" : "already in the palace";
      setTimeout(() => { said.textContent = ""; }, 2500);
      input.value = "";
      input.focus();
    });
    if (window.innerWidth >= 760) input.focus();
    return input;
  }
  let goTo = null;            // a word to select when the web opens
  const toWeb = (id) => { goTo = id; location.hash = "#web"; };

  /* ---------- the mind palace: a cloud of every word ---------- */

  function showPalace() {
    const v = $("rm-view");
    v.innerHTML = `
      <div class="rm-webtop" id="rm-pbar"></div>
      <div class="rm-cloud" id="rm-cloud"></div>
      <p class="rm-why rm-pfoot">${palace.words.length} words · <a href="#bin">inspiration bin</a> · <a href="#web">web</a></p>`;
    wordBar($("rm-pbar"), (t) => { const a = addWords(t); drawCloud(a.map((w) => w.id)); return a; });
    drawCloud([]);
  }
  function drawCloud(fresh) {
    const box = $("rm-cloud");
    if (!box) return;
    const W = palace.words;
    if (!W.length) { box.innerHTML = `<p class="rm-empty">the palace is empty: type a word above.</p>`; return; }
    const xs = W.map((w) => w.x), ys = W.map((w) => w.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const ties = (w) => palace.links.filter((l) => l.a === w.id || l.b === w.id).length;
    box.innerHTML = W.map((w, i) => {
      const left = maxX > minX ? 6 + ((w.x - minX) / (maxX - minX)) * 88 : 50;
      const top = maxY > minY ? 6 + ((w.y - minY) / (maxY - minY)) * 86 : 50;
      const size = 13 + Math.min(11, ties(w) * 1.6);
      const dx = (Math.sin(i * 7.1) * 10).toFixed(1), dy = (Math.cos(i * 3.7) * 8).toFixed(1);
      return `<button type="button" class="rm-cw g-${w.type}${fresh.includes(w.id) ? " fresh" : ""}" data-id="${w.id}"
        style="left:${left}%;top:${top}%;font-size:${size}px;--dx:${dx}px;--dy:${dy}px;animation-duration:${(11 + (i % 7) * 1.3).toFixed(1)}s;animation-delay:-${(i * 1.7) % 11}s"
        title="${esc(w.type)}">${esc(w.label)}</button>`;
    }).join("");
    // nudge words apart so none sit on top of each other (biggest first keep their place)
    const bw = box.clientWidth, bh = box.clientHeight, placed = [];
    [...box.querySelectorAll(".rm-cw")].sort((a, b) => parseFloat(b.style.fontSize) - parseFloat(a.style.fontSize)).forEach((el) => {
      const w = el.offsetWidth + 14, h = el.offsetHeight + 6;
      let x = el.offsetLeft, y = el.offsetTop;
      const hit = (x, y) => placed.some((p) => Math.abs(p.x - x) < (p.w + w) / 2 && Math.abs(p.y - y) < (p.h + h) / 2);
      for (let k = 0; k < 400 && hit(x, y); k++) { const a = k * 0.6, d = 6 + k * 2.2; x = el.offsetLeft + Math.cos(a) * d * 1.6; y = el.offsetTop + Math.sin(a) * d; }
      x = Math.max(w / 2, Math.min(bw - w / 2, x)); y = Math.max(h / 2, Math.min(bh - h / 2, y));
      el.style.left = x + "px"; el.style.top = y + "px";
      placed.push({ x, y, w, h });
    });
    box.querySelectorAll(".rm-cw").forEach((b) => b.addEventListener("click", () => toWeb(b.dataset.id)));
    const foot = document.querySelector(".rm-pfoot");
    if (foot) foot.firstChild.textContent = `${W.length} words · `;
  }

  /* ---------- the inspiration bin: just the words ---------- */

  function showBin() {
    const v = $("rm-view");
    const order = store.get("binOrder", "new");
    v.innerHTML = `
      <div class="rm-webtop" id="rm-bbar"></div>
      <div class="g-row">
        <select id="rm-border" aria-label="order"><option value="new">newest first</option><option value="az">a to z</option><option value="group">by group</option></select>
        <span class="rm-why">${palace.words.length}</span>
      </div>
      <div class="rm-bin" id="rm-bin"></div>
      <div class="rm-prompts" id="rm-prompts"></div>`;
    wordBar($("rm-bbar"), (t) => { const a = addWords(t); showBin(); return a; });
    $("rm-border").value = order;
    $("rm-border").addEventListener("change", (e) => { store.set("binOrder", e.target.value); showBin(); });
    const row = (w) => `<li>
        <a class="rm-bword" data-word="${esc(w.label)}" href="${esc(w.url || "https://en.wikipedia.org/wiki/Special:Search?search=" + encodeURIComponent(w.label))}" target="_blank" rel="noopener">${esc(w.label)}</a>
        <select class="rm-bgroup" data-id="${w.id}" aria-label="group">${GROUPS.map((g) => `<option${g === w.type ? " selected" : ""}>${g}</option>`).join("")}</select>
        <span class="rm-why rm-bdate">${esc(w.added || "")}</span>
        <button type="button" class="rm-del" data-del="${w.id}" aria-label="delete ${esc(w.label)}">×</button>
      </li>`;
    const list = palace.words.slice();
    let html;
    if (order === "group") {
      html = GROUPS.filter((g) => list.some((w) => w.type === g)).map((g) => `<h4>${g}</h4><ul>${list.filter((w) => w.type === g)
        .sort((a, b) => a.label.localeCompare(b.label)).map(row).join("")}</ul>`).join("");
    } else {
      if (order === "az") list.sort((a, b) => a.label.localeCompare(b.label));
      else list.reverse();
      html = `<ul>${list.map(row).join("")}</ul>`;
    }
    $("rm-bin").innerHTML = html || `<p class="rm-empty">the bin is empty: type a word above.</p>`;
    v.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => toWeb(b.dataset.go)));
    hoverPictures($("rm-bin"));
    drawPrompts(() => showBin());
    v.querySelectorAll(".rm-bgroup").forEach((s) => s.addEventListener("change", () => {
      const w = palace.words.find((x) => x.id === s.dataset.id);
      w.type = s.value; placeWord(palace, w); saveAll(); if (order === "group") showBin();
    }));
    v.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => {
      if (!confirmTwice(b, "delete?")) return;
      deleteWord(b.dataset.del); showBin();
    }));
  }

  /* ---------- the web: the words in their groups, tied with strings ---------- */

  function seedWeb(src) {
    return {
      id: uid(), name: src.name,
      nodes: src.nodes.map((n) => ({ ...n })),
      links: src.links.map(([a, b, c, label]) => ({ id: uid(), a, b, color: (R.STRING_COLORS[c] || R.STRING_COLORS[0]).color, label: label || "" })),
      view: null
    };
  }

  let sel = null;          // {kind:"node"|"link", id}
  let stringColor = legend[0].color;
  let outline = false;

  function showWeb() {
    const v = $("rm-view");
    const W = palace;
    v.innerHTML = `
      <div class="rm-webtop" id="rm-wbar"></div>
      <div class="rm-webtools">
        <button type="button" id="rm-wsort">sort into groups</button>
        <span class="rm-legend">string: ${legend.map((l, i) => `<button type="button" class="rm-sw${l.color === stringColor ? " on" : ""}" data-i="${i}" style="--c:${l.color}" title="${esc(l.means)}"></button><input class="rm-means" data-i="${i}" value="${esc(l.means)}" size="${Math.max(5, Math.round(l.means.length * 0.8))}">`).join("")}</span>
        <span class="rm-zoom"><button type="button" data-z="-1">−</button><button type="button" data-z="1">+</button><button type="button" data-z="0">fit</button>
        <button type="button" id="rm-woutline">${outline ? "board" : "outline"}</button></span>
      </div>
      <div class="rm-board rm-wordboard" id="rm-board"${outline ? " hidden" : ""}>
        <div class="rm-plane" id="rm-plane"><svg class="rm-strings" id="rm-strings" viewBox="-5000 -5000 10000 10000"></svg></div>
      </div>
      <div class="rm-outline" id="rm-outline"${outline ? "" : " hidden"}></div>
      <p class="rm-why rm-hint">drag a word to move it · drag empty space to move around · click a word, then shift-click another to tie a string · click a string to recolor or cut it · ctrl + scroll (or pinch) to zoom</p>`;

    wordBar($("rm-wbar"), (t) => {
      const from = sel && sel.kind === "node" && $("rm-wauto") && $("rm-wauto").checked ? W.words.find((n) => n.id === sel.id) : null;
      const added = addWords(t, from);
      if (from) added.forEach((w) => W.links.push({ id: uid(), a: from.id, b: w.id, color: stringColor, label: "" }));
      saveAll(); drawBoard(); if (outline) drawOutline(W);
      if (added.length) select({ kind: "node", id: added[added.length - 1].id }, false);
      return added;
    }, `<label class="rm-why rm-auto"><input type="checkbox" id="rm-wauto" ${store.get("wauto", false) ? "checked" : ""}> tie it to the selected word</label>`);
    $("rm-wauto").addEventListener("change", (e) => store.set("wauto", e.target.checked));

    $("rm-wsort").addEventListener("click", () => {
      if (!confirmTwice($("rm-wsort"), "click again: this moves every word back into its group")) return;
      sortIntoGroups(W); saveAll(); drawBoard(); fitView(W);
    });
    v.querySelectorAll(".rm-sw").forEach((b) => b.addEventListener("click", () => {
      stringColor = legend[+b.dataset.i].color;
      v.querySelectorAll(".rm-sw").forEach((x) => x.classList.toggle("on", x === b));
      if (sel && sel.kind === "link") { W.links.find((l) => l.id === sel.id).color = stringColor; saveAll(); drawStrings(); openLinkPanel(sel.id); }
    }));
    v.querySelectorAll(".rm-means").forEach((inp) => inp.addEventListener("input", () => { legend[+inp.dataset.i].means = inp.value; inp.size = Math.max(5, Math.round(inp.value.length * 0.8)); saveAll(); }));
    v.querySelectorAll(".rm-zoom [data-z]").forEach((b) => b.addEventListener("click", () => {
      const z = +b.dataset.z;
      if (!z) fitView(W); else zoomAt(W, z > 0 ? 1.2 : 1 / 1.2);
    }));
    $("rm-woutline").addEventListener("click", () => { outline = !outline; showWeb(); });

    if (outline) drawOutline(W);
    else {
      setupBoard(W); drawBoard();
      if (!W.view) fitView(W); else applyView(W);
      if (goTo && W.words.some((w) => w.id === goTo)) {
        const w = W.words.find((x) => x.id === goTo), b = $("rm-board");
        W.view = { z: Math.max(W.view.z, 0.9), x: 0, y: 0 };
        W.view.x = b.clientWidth / 2 - w.x * W.view.z; W.view.y = b.clientHeight / 2 - w.y * W.view.z;
        applyView(W); select({ kind: "node", id: goTo });
      }
    }
    goTo = null;
  }

  const NODE_W = 150;

  function screenCenter(W) {
    const b = $("rm-board"); const v = W.view || { x: 0, y: 0, z: 1 };
    if (!b) return { x: 0, y: 0 };
    return { x: (b.clientWidth / 2 - v.x) / v.z + (Math.random() - 0.5) * 80, y: (b.clientHeight / 2 - v.y) / v.z + (Math.random() - 0.5) * 80 };
  }

  function applyView(W) {
    const p = $("rm-plane"); if (!p) return;
    const v = W.view;
    p.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.z})`;
  }
  function fitView(W) {
    const b = $("rm-board"); if (!b) return;
    const bw = b.clientWidth, bh = b.clientHeight;
    if (!W.nodes.length) { W.view = { x: bw / 2, y: bh / 2, z: 1 }; applyView(W); saveAll(); return; }
    const xs = W.nodes.map((n) => n.x), ys = W.nodes.map((n) => n.y);
    const minX = Math.min(...xs) - NODE_W, maxX = Math.max(...xs) + NODE_W, minY = Math.min(...ys) - 70, maxY = Math.max(...ys) + 60;
    const z = Math.min(1.3, Math.max(0.3, Math.min(bw / (maxX - minX), bh / (maxY - minY))));
    W.view = { z, x: bw / 2 - ((minX + maxX) / 2) * z, y: bh / 2 - ((minY + maxY) / 2) * z };
    applyView(W); saveAll();
  }
  function zoomAt(W, f, cx, cy) {
    const b = $("rm-board"); if (!b) return;
    const v = W.view;
    if (cx == null) { cx = b.clientWidth / 2; cy = b.clientHeight / 2; }
    const z = Math.min(2.5, Math.max(0.2, v.z * f));
    v.x = cx - (cx - v.x) * (z / v.z); v.y = cy - (cy - v.y) * (z / v.z); v.z = z;
    applyView(W); saveAll();
  }

  function drawBoard() {
    const W = palace, plane = $("rm-plane");
    if (!plane) return;
    plane.querySelectorAll(".rm-node, .rm-glabel").forEach((n) => n.remove());
    // a faint name over each group
    GROUPS.forEach((g) => {
      const ws = W.words.filter((w) => w.type === g);
      if (!ws.length) return;
      const el = document.createElement("div");
      el.className = "rm-glabel";
      el.style.left = Math.round(ws.reduce((t, w) => t + w.x, 0) / ws.length) + "px";
      el.style.top = (Math.min(...ws.map((w) => w.y)) - 46) + "px";
      el.textContent = g;
      plane.appendChild(el);
    });
    const ties = (n) => W.links.filter((l) => l.a === n.id || l.b === n.id).length;
    W.words.forEach((n) => {
      const el = document.createElement("div");
      el.className = "rm-node rm-word g-" + n.type + (sel && sel.kind === "node" && sel.id === n.id ? " sel" : "") + (n.notes ? " has-notes" : "");
      el.dataset.id = n.id;
      el.style.left = n.x + "px"; el.style.top = n.y + "px";
      el.style.fontSize = (15 + Math.min(9, ties(n) * 1.4)) + "px";
      el.textContent = n.label;
      plane.appendChild(el);
    });
    drawStrings();
  }

  function stringPath(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy);
    const sag = Math.min(70, dist * 0.14);
    return `M${a.x},${a.y} Q${(a.x + b.x) / 2},${(a.y + b.y) / 2 + sag} ${b.x},${b.y}`;
  }
  function drawStrings() {
    const W = palace, svg = $("rm-strings");
    if (!svg) return;
    const byId = Object.fromEntries(W.words.map((n) => [n.id, n]));
    svg.innerHTML = W.links.filter((l) => byId[l.a] && byId[l.b]).map((l) => {
      const d = stringPath(byId[l.a], byId[l.b]);
      const on = sel && sel.kind === "link" && sel.id === l.id;
      const a = byId[l.a], b = byId[l.b];
      return `<g data-link="${l.id}" class="${on ? "sel" : ""}">
        <path d="${d}" class="rm-hit"/>
        <path d="${d}" class="rm-str" stroke="${esc(l.color)}" stroke-width="${on ? 3 : 1.6}"/>
        ${l.label ? `<text x="${(a.x + b.x) / 2}" y="${(a.y + b.y) / 2 + Math.min(70, Math.hypot(b.x - a.x, b.y - a.y) * 0.14) / 2 + 14}" class="rm-strlabel">${esc(l.label)}</text>` : ""}
      </g>`;
    }).join("");
  }

  function select(s, openIt = true) {
    sel = s;
    document.querySelectorAll(".rm-node").forEach((n) => n.classList.toggle("sel", !!s && s.kind === "node" && n.dataset.id === s.id));
    drawStrings();
    if (!s) closePanel();
    else if (openIt || s.kind === "node") s.kind === "node" ? openNodePanel(s.id) : openLinkPanel(s.id);
  }

  function setupBoard(W) {
    const board = $("rm-board");
    let drag = null;   // {mode:"node"|"pan", id, sx, sy, ox, oy, moved}

    board.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const nodeEl = e.target.closest(".rm-node");
      const linkEl = e.target.closest("[data-link]");
      if (linkEl && !nodeEl) { select({ kind: "link", id: linkEl.dataset.link }); return; }
      board.setPointerCapture(e.pointerId);
      if (nodeEl) {
        const n = W.words.find((x) => x.id === nodeEl.dataset.id);
        drag = { mode: "node", id: n.id, el: nodeEl, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, moved: false, shift: e.shiftKey };
      } else {
        drag = { mode: "pan", sx: e.clientX, sy: e.clientY, ox: W.view.x, oy: W.view.y, moved: false };
      }
    });
    board.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      if (!drag.moved) return;
      if (drag.mode === "node") {
        const n = W.words.find((x) => x.id === drag.id);
        n.x = Math.round(drag.ox + dx / W.view.z); n.y = Math.round(drag.oy + dy / W.view.z);
        drag.el.style.left = n.x + "px"; drag.el.style.top = n.y + "px";
        drawStrings();
      } else {
        W.view.x = drag.ox + dx; W.view.y = drag.oy + dy; applyView(W);
      }
    });
    board.addEventListener("pointerup", () => {
      if (!drag) return;
      const d = drag; drag = null;
      if (d.moved) { saveAll(); if (d.mode === "node") drawBoard(); return; }
      if (d.mode === "pan") { select(null); return; }
      if ((d.shift || connecting) && sel && sel.kind === "node" && sel.id !== d.id) {
        tie(W, sel.id, d.id);
        connecting = false;
        select({ kind: "node", id: d.id });
      } else select({ kind: "node", id: d.id });
    });
    board.addEventListener("wheel", (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = board.getBoundingClientRect();
      zoomAt(W, e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    board.addEventListener("dblclick", (e) => {
      if (e.target.closest(".rm-node")) return;
      $("rm-wlabel").focus();
    });
  }

  let connecting = false;
  function tie(W, a, b) {
    if (W.links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) return;
    W.links.push({ id: uid(), a, b, color: stringColor, label: "" });
    saveAll(); drawBoard();
  }

  function meansOf(color) { const l = legend.find((x) => x.color === color); return l ? l.means : ""; }

  function openNodePanel(id) {
    const W = palace, n = W.words.find((x) => x.id === id);
    if (!n) return;
    const links = W.links.filter((l) => l.a === id || l.b === id);
    const other = (l) => W.words.find((x) => x.id === (l.a === id ? l.b : l.a));
    const p = $("rm-panel");
    p.innerHTML = `
      <button class="rm-x" id="rm-x" type="button" aria-label="close">×</button>
      <div class="rm-nedit">
        <input id="rm-nlabel" class="rm-ititle" value="${esc(n.label)}">
        <span class="rm-why">group <select id="rm-ntype">${GROUPS.map((t) => `<option${t === n.type ? " selected" : ""}>${t}</option>`).join("")}</select></span>
        <textarea id="rm-nnotes" rows="8" placeholder="notes: why it's here, what it reminds you of, where it's from…">${esc(n.notes)}</textarea>
        <input id="rm-nurl" placeholder="a link (optional)" value="${esc(n.url || "")}">
        <div class="rm-row">
          <button type="button" class="rm-btn quiet" id="rm-lookup">look it up on Wikipedia</button>
          ${n.url ? `<a href="${esc(n.url)}" target="_blank" rel="noopener">open link ↗</a>` : ""}
        </div>
        <span class="rm-status" id="rm-lookst"></span>
        ${n.type === "artists" ? `<div class="rm-row"><a href="${artistHref(n.label)}">see their work →</a>${isMine(n.label) ? "" : ` <button type="button" class="rm-btn quiet" id="rm-nmine">+ add to my artists</button>`}</div>` : ""}
        <div class="rm-row"><button type="button" class="rm-btn" id="rm-ntie">tie a string to…</button><span class="rm-why">then click another word</span></div>
        <h4>strings (${links.length})</h4>
        <ul class="rm-nlinks">${links.map((l) => { const o = other(l); return o ? `<li><span class="rm-dot" style="--c:${esc(l.color)}"></span><button type="button" data-go="${o.id}">${esc(o.label)}</button>${l.label ? ` <span class="rm-why">${esc(l.label)}</span>` : ` <span class="rm-why">${esc(meansOf(l.color))}</span>`} <button type="button" class="rm-del" data-cut="${l.id}">cut</button></li>` : ""; }).join("") || `<li class="rm-why">no strings yet</li>`}</ul>
        <button type="button" class="rm-del" id="rm-ndel">delete this word</button>
      </div>`;
    p.hidden = false; requestAnimationFrame(() => p.classList.add("open"));

    const refresh = () => { saveAll(); drawBoard(); };
    $("rm-x").addEventListener("click", () => select(null));
    $("rm-nlabel").addEventListener("input", (e) => { n.label = e.target.value; refresh(); });
    $("rm-ntype").addEventListener("change", (e) => { n.type = e.target.value; placeWord(W, n); refresh(); openNodePanel(id); });
    $("rm-nnotes").addEventListener("input", (e) => { n.notes = e.target.value; saveAll(); });
    $("rm-nurl").addEventListener("change", (e) => { n.url = e.target.value.trim(); saveAll(); openNodePanel(id); });
    $("rm-lookup").addEventListener("click", async () => {
      $("rm-lookst").textContent = "looking…";
      const s = await wikiSummary(n.label);
      if (!s) { $("rm-lookst").textContent = "nothing found on Wikipedia under that name"; return; }
      n.notes = (n.notes ? n.notes.trim() + "\n\n" : "") + `[wikipedia: ${s.title}] ${s.extract}`;
      if (!n.url) n.url = s.url;
      saveAll(); openNodePanel(id); drawBoard();
    });
    if ($("rm-nmine")) $("rm-nmine").addEventListener("click", (e) => { addArtist(n.label); e.target.textContent = "added ✓"; e.target.disabled = true; });
    $("rm-ntie").addEventListener("click", () => { connecting = true; $("rm-ntie").textContent = "now click a word…"; });
    p.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => select({ kind: "node", id: b.dataset.go })));
    p.querySelectorAll("[data-cut]").forEach((b) => b.addEventListener("click", () => {
      W.links = W.links.filter((l) => l.id !== b.dataset.cut); saveAll(); drawBoard(); openNodePanel(id);
    }));
    $("rm-ndel").addEventListener("click", () => {
      if (!confirmTwice($("rm-ndel"), "click again to delete")) return;
      deleteWord(id); select(null); drawBoard();
    });
  }

  function openLinkPanel(id) {
    const W = palace, l = W.links.find((x) => x.id === id);
    if (!l) return;
    const a = W.words.find((x) => x.id === l.a), b = W.words.find((x) => x.id === l.b);
    const p = $("rm-panel");
    p.innerHTML = `
      <button class="rm-x" id="rm-x" type="button" aria-label="close">×</button>
      <div class="rm-nedit">
        <h4>string</h4>
        <p><button type="button" data-go="${a.id}">${esc(a.label)}</button> — <button type="button" data-go="${b.id}">${esc(b.label)}</button></p>
        <div class="rm-row">${legend.map((g) => `<button type="button" class="rm-sw${g.color === l.color ? " on" : ""}" data-c="${esc(g.color)}" style="--c:${g.color}" title="${esc(g.means)}"></button> <span class="rm-why">${esc(g.means)}</span>`).join(" ")}</div>
        <input id="rm-llabel" placeholder="what connects them (optional, shows on the string)" value="${esc(l.label)}">
        <button type="button" class="rm-del" id="rm-lcut">cut this string</button>
      </div>`;
    p.hidden = false; requestAnimationFrame(() => p.classList.add("open"));
    $("rm-x").addEventListener("click", () => select(null));
    p.querySelectorAll("[data-c]").forEach((s) => s.addEventListener("click", () => { l.color = s.dataset.c; saveAll(); drawStrings(); openLinkPanel(id); }));
    p.querySelectorAll("[data-go]").forEach((s) => s.addEventListener("click", () => select({ kind: "node", id: s.dataset.go })));
    $("rm-llabel").addEventListener("input", (e) => { l.label = e.target.value; saveAll(); drawStrings(); });
    $("rm-lcut").addEventListener("click", () => { W.links = W.links.filter((x) => x.id !== id); saveAll(); select(null); drawBoard(); });
  }

  async function wikiSummary(q) {
    const sum = (t) => getJSON(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t.replace(/ /g, "_"))}`);
    try {
      let s;
      try { s = await sum(q); } catch (e) {
        const o = await getJSON(`https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=1&namespace=0&format=json&origin=*`);
        if (!o[1] || !o[1][0]) return null;
        s = await sum(o[1][0]);
      }
      if (!s || !s.extract || s.type === "disambiguation") return null;
      return { title: s.title, extract: s.extract, description: s.description || "", thumb: s.thumbnail ? s.thumbnail.source : "", url: s.content_urls && s.content_urls.desktop ? s.content_urls.desktop.page : "" };
    } catch (e) { return null; }
  }

  // the web as text: every word by group, its notes, and what it's tied to
  function drawOutline(W) {
    const byType = {};
    W.words.forEach((n) => (byType[n.type] = byType[n.type] || []).push(n));
    const ties = (n) => W.links.filter((l) => l.a === n.id || l.b === n.id).map((l) => {
      const o = W.words.find((x) => x.id === (l.a === n.id ? l.b : l.a));
      return o ? `<span class="rm-tie"><span class="rm-dot" style="--c:${esc(l.color)}"></span>${esc(o.label)}${l.label ? ` (${esc(l.label)})` : ""}</span>` : "";
    }).join("");
    $("rm-outline").innerHTML = GROUPS.filter((t) => byType[t]).map((t) => `
      <h4>${esc(t)}</h4>
      ${byType[t].sort((a, b) => a.label.localeCompare(b.label)).map((n) => `
        <div class="rm-oitem"><b>${esc(n.label)}</b>${n.url ? ` <a href="${esc(n.url)}" target="_blank" rel="noopener">↗</a>` : ""}
          ${n.notes ? `<p>${esc(n.notes).replace(/\n/g, "<br>")}</p>` : ""}
          <p class="rm-ties">${ties(n)}</p></div>`).join("")}`).join("") || `<p class="rm-empty">the palace is empty: type a word in the bar above.</p>`;
  }

  /* ============================================================
     2 · NATURE: photographs of the earth, from your tags.
     The pictures come from Wikimedia Commons, only from its
     "featured" and "quality" photographs (the best-rated ones),
     so it stays close to a nature magazine. Each one is credited.
     ============================================================ */

  async function natureFor(tag) {
    const key = "nat:" + plain(tag);
    const c = cacheGet(key, 1);
    if (c) return c;
    const q = `${tag} filetype:bitmap incategory:Featured_pictures_on_Wikimedia_Commons|Quality_images`;
    const page = (off) => getJSON(`https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=40&gsroffset=${off}&gsrsearch=${encodeURIComponent(q)}&prop=imageinfo&iiprop=url|extmetadata|size&iiurlwidth=600&iiextmetadatafilter=Artist|LicenseShortName|DateTimeOriginal|ObjectName`)
      .then((j) => Object.values((j.query && j.query.pages) || {})).catch(() => []);
    const pages = (await Promise.all([page(0), page(40 + Math.floor(Math.random() * 120))])).flat();
    const text = (html) => { const d = document.createElement("div"); d.innerHTML = html || ""; return d.textContent.trim(); };
    const seen = new Set();
    const list = pages.filter((p) => p.imageinfo && p.imageinfo[0] && p.imageinfo[0].thumburl && !seen.has(p.pageid) && seen.add(p.pageid)).map((p) => {
      const ii = p.imageinfo[0], m = ii.extmetadata || {};
      const thumb = ii.thumburl;
      return {
        id: "wm-" + p.pageid, kind: "nature", museum: "Wikimedia Commons", tag,
        title: text(m.ObjectName && m.ObjectName.value) || p.title.replace(/^File:/, "").replace(/\.[a-z]+$/i, "").replace(/_/g, " "),
        artist: "photo: " + (text(m.Artist && m.Artist.value).slice(0, 80) || "unknown"),
        date: text(m.DateTimeOriginal && m.DateTimeOriginal.value).slice(0, 10),
        medium: m.LicenseShortName ? text(m.LicenseShortName.value) : "",
        thumb, img: thumb.replace(/\/600px-/, "/1600px-"),
        ratio: ii.thumbwidth && ii.thumbheight ? ii.thumbwidth / ii.thumbheight : null,
        url: ii.descriptionurl
      };
    });
    if (list.length) cacheSet(key, list);
    return list;
  }

  /* ============================================================
     3 · SPLIT SCREEN: art you saved on the left, nature on the
     right. Click a picture to put it on its side's table, then
     click anywhere on it to pick that color.
     ============================================================ */

  let splitLeft = "art";   // "art" (saved from step 1) or "mine" (your 2026 work)

  function myWorkAsItems() {
    const list = typeof worksWithTags === "function" ? worksWithTags([String(R.MY_WORK_TAG || "2026")]).slice().reverse() : [];
    return list.map((w) => ({ id: "me-" + w.file, kind: "mine", title: w.title || "", artist: "me", thumb: w.file, img: w.file }));
  }

  function showSplit() {
    const v = $("rm-view");
    const art = collection.filter((w) => w.kind !== "nature" && w.kind !== "wreck" && (w.img || w.thumb));
    const nat = collection.filter((w) => w.kind === "nature" || w.kind === "wreck");
    const leftList = splitLeft === "mine" ? myWorkAsItems() : art;
    v.innerHTML = `
      <p class="rm-intro">art on the left, the world on the right. roll the dice on each side for a new pair. pick colors, or change a photograph: pixelate it, blur it, burn it. (the tools work on real photographs and your own work; other artists' work stays as it is.)</p>
      <div class="rm-mbtns rm-tools" id="rm-tools">${SPLIT_TOOLS.map(([k, l]) => `<button type="button" data-tool="${k}" class="${k === splitTool ? "on" : ""}">${l}</button>`).join("")}
        <span>size <input type="range" id="rm-wsize" min="6" max="120" value="${store.get("wsize", 40)}"></span>
        <button type="button" id="rm-wundo">undo</button><button type="button" id="rm-wreset">start over</button>
        <button type="button" id="rm-wsave">keep this version</button><button type="button" id="rm-wdl">download</button>
        <span class="rm-status" id="rm-wst"></span></div>
      <div class="rm-split">
        <div class="rm-side">
          <h4><button type="button" class="${splitLeft === "art" ? "on" : ""}" data-left="art">art I saved (${art.length})</button> · <button type="button" class="${splitLeft === "mine" ? "on" : ""}" data-left="mine">my work</button></h4>
          <div class="rm-stage" id="rm-stageL"></div>
          <div class="rm-minis" id="rm-minisL"></div>
        </div>
        <div class="rm-side">
          <h4>nature I saved (${nat.length})</h4>
          <div class="rm-stage" id="rm-stageR"></div>
          <div class="rm-minis" id="rm-minisR"></div>
        </div>
      </div>
      <div class="rm-picked">
        <h4>picked <a href="#bank" class="rm-why">the color bank →</a></h4>
        <div class="rm-swatches" id="rm-recent"></div>
      </div>
      <div class="rm-loupe" id="rm-loupe" hidden></div>`;

    v.querySelectorAll("[data-left]").forEach((b) => b.addEventListener("click", () => { splitLeft = b.dataset.left; showSplit(); }));
    setupSide("L", leftList, splitLeft === "mine" ? "mine" : "art",
      splitLeft === "mine" ? "nothing tagged " + (R.MY_WORK_TAG || "2026") + " in works.js yet." : `nothing saved yet: press + on art in <a href="#images">1 · images</a>.`);
    setupSide("R", nat, "nature", `nothing saved yet: press + on photographs in <a href="#images">1 · images</a>.`);
    drawRecent();

    // the tool bar works on whichever picture you touched last
    const st = $("rm-wst");
    v.querySelectorAll("[data-tool]").forEach((b) => b.addEventListener("click", () => {
      splitTool = b.dataset.tool; store.set("splitTool", splitTool);
      v.querySelectorAll("[data-tool]").forEach((x) => x.classList.toggle("on", x === b));
      v.classList.toggle("rm-wrecking", splitTool !== "pick");
    }));
    v.classList.toggle("rm-wrecking", splitTool !== "pick");
    $("rm-wsize").addEventListener("change", (e) => store.set("wsize", +e.target.value));
    const last = () => lastStage && lastStage.isConnected && lastStage._wreck;
    $("rm-wundo").addEventListener("click", () => { const k = last(); if (k && k.undo.length) k.ctx.putImageData(k.undo.pop(), 0, 0); });
    $("rm-wreset").addEventListener("click", () => { const k = last(); if (k) loadStage(lastStage, k.w, k.side, { tools: true }); });
    $("rm-wdl").addEventListener("click", () => {
      const k = last(); if (!k || !k.changed) { st.textContent = "change a photograph first"; return; }
      const a = document.createElement("a"); a.href = k.cv.toDataURL("image/png"); a.download = "changed-" + today() + ".png"; a.click();
    });
    $("rm-wsave").addEventListener("click", () => {
      const k = last(); if (!k || !k.changed) { st.textContent = "change a photograph first"; return; }
      const sc = Math.min(1, 700 / Math.max(k.cv.width, k.cv.height)), c = document.createElement("canvas");
      c.width = Math.round(k.cv.width * sc); c.height = Math.round(k.cv.height * sc);
      c.getContext("2d").drawImage(k.cv, 0, 0, c.width, c.height);
      const data = c.toDataURL("image/jpeg", 0.8);
      collection.push({ id: "wr-" + uid(), kind: "wreck", museum: "+", title: "changed: " + (k.w.title || "untitled"), artist: "me", thumb: data, img: data, url: "", tags: ["changed"], note: "", saved: today(), at: new Date().toISOString() });
      saveAll(); st.textContent = "kept: it's with your saved pictures now";
    });
  }

  /* the tools from obliterate, now in the split screen: pick a color (the default),
     or pixelate, blur, burn, smear with water, pour, scratch. Only on real photographs
     and your own work: never on someone else's art. */
  const SPLIT_TOOLS = [["pick", "pick a color"], ["pixelate", "pixelate"], ["blur", "blur"], ["burn", "burn"], ["water", "smear with water"], ["pour", "pour (click)"], ["scratch", "scratch"]];
  let splitTool = store.get("splitTool", "pick");
  let lastStage = null;
  const canChange = (side) => side === "nature" || side === "mine";

  function wreckDab(k, tool, x, y, lx, ly) {
    const { ctx, cv } = k, r = +(($("rm-wsize") || {}).value || 40) / 2;
    const circle = () => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip(); };
    ctx.save();
    if (tool === "pixelate") {
      const b = Math.max(6, Math.round(r / 2.5));
      const x0 = Math.floor((x - r) / b) * b, y0 = Math.floor((y - r) / b) * b;
      for (let yy = y0; yy < y + r; yy += b) for (let xx = x0; xx < x + r; xx += b) {
        if (xx < 0 || yy < 0 || xx >= cv.width || yy >= cv.height) continue;
        const d = ctx.getImageData(xx, yy, Math.min(b, cv.width - xx), Math.min(b, cv.height - yy)).data;
        let R2 = 0, G = 0, B = 0; const n = d.length / 4;
        for (let i = 0; i < d.length; i += 4) { R2 += d[i]; G += d[i + 1]; B += d[i + 2]; }
        ctx.fillStyle = `rgb(${R2 / n | 0},${G / n | 0},${B / n | 0})`; ctx.fillRect(xx, yy, b, b);
      }
    } else if (tool === "blur") {
      circle(); ctx.filter = `blur(${Math.max(2, r / 6)}px)`; ctx.drawImage(cv, 0, 0);
    } else if (tool === "burn") {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, "rgba(20,8,0,0.35)"); g.addColorStop(0.6, "rgba(90,40,5,0.18)"); g.addColorStop(1, "rgba(120,60,10,0)");
      ctx.globalCompositeOperation = "multiply"; ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    } else if (tool === "water" && lx != null) {
      circle(); ctx.globalAlpha = 0.55; ctx.drawImage(cv, lx - r, ly - r, r * 2, r * 2, x - r, y - r, r * 2, r * 2);
      ctx.globalAlpha = 0.04; ctx.fillStyle = "#dfe9ee"; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    } else if (tool === "scratch") {
      ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.lineWidth = Math.max(1, r / 14);
      for (let q = 0; q < 3; q++) { ctx.beginPath(); ctx.moveTo(x + (Math.random() - 0.5) * r, y + (Math.random() - 0.5) * r); ctx.lineTo(x + (Math.random() - 0.5) * r * 2, y + (Math.random() - 0.5) * r * 2); ctx.stroke(); }
    } else if (tool === "pour") {      // water runs down from where you click, dragging the picture with it
      const streams = 3 + Math.floor(Math.random() * 4);
      for (let q = 0; q < streams; q++) {
        let sx = x + (Math.random() - 0.5) * r * 2, sy = y; const w = 3 + Math.random() * r / 3, len = cv.height * (0.15 + Math.random() * 0.5);
        for (let j = 0; j < len && sy < cv.height; j += 2) { ctx.globalAlpha = 0.5; ctx.drawImage(cv, sx, sy, w, 3, sx, sy + 2, w, 3); sx += (Math.random() - 0.5) * 1.5; sy += 2; }
      }
    }
    ctx.restore();
    k.changed = true;
  }

  function setupSide(k, list, side, emptyMsg) {
    const stage = $("rm-stage" + k), minis = $("rm-minis" + k);
    if (!list.length) { stage.innerHTML = `<p class="rm-empty">${emptyMsg}</p>`; return; }
    minis.innerHTML = list.map((w, i) => `<button type="button" data-i="${i}">${w.thumb ? `<img src="${esc(w.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}</button>`).join("");
    minis.hidden = true;
    minis.insertAdjacentHTML("beforebegin", `<div class="rm-dicerow"><button type="button" class="rm-dice" title="roll for another">⚄ roll</button> <button type="button" class="rm-why rm-choose">or choose</button></div>`);
    let at = -1;
    const show = (i) => {
      at = i;
      minis.querySelectorAll("button").forEach((b) => b.classList.toggle("on", +b.dataset.i === i));
      loadStage(stage, list[i], side, { tools: true });
    };
    const roll = () => show(list.length < 2 ? 0 : (at + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length);
    minis.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => show(+b.dataset.i)));
    minis.previousElementSibling.querySelector(".rm-dice").addEventListener("click", (e) => {
      const d = e.currentTarget; d.classList.remove("spin"); void d.offsetWidth; d.classList.add("spin"); roll();
    });
    minis.previousElementSibling.querySelector(".rm-choose").addEventListener("click", () => { minis.hidden = !minis.hidden; });
    roll();
  }

  // draw a picture on a canvas so its colors can be read
  function loadStage(stage, w, side, opts = {}) {
    stage.innerHTML = `<canvas></canvas><p class="rm-why rm-stagecap">${esc(w.title || "")}${w.artist ? " · " + esc(w.artist) : ""}</p>`;
    const cv = stage.querySelector("canvas"), ctx = cv.getContext("2d", { willReadFrequently: true });
    const img = new Image();
    let readable = true;
    const draw = () => {
      const maxW = stage.clientWidth, maxH = stage.classList.contains("rm-fixed") ? stage.clientHeight - 28 : Math.max(260, window.innerHeight * 0.48);
      const s = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1.5);
      cv.width = Math.round(img.naturalWidth * s); cv.height = Math.round(img.naturalHeight * s);
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      try { ctx.getImageData(0, 0, 1, 1); } catch (e) { readable = false; }
      if (!readable) stage.querySelector(".rm-stagecap").innerHTML += `<br>this museum doesn't let browsers read its pictures' colors. try another one.`;
    };
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    img.onload = draw;
    img.onerror = () => {   // the museum won't allow color reading: show it anyway
      if (img.crossOrigin) { readable = false; img.crossOrigin = null; img.src = (w.img || w.thumb) + ""; }
    };
    img.src = w.img || w.thumb;

    const loupe = $("rm-loupe");
    const colorAt = (e) => {
      const r = cv.getBoundingClientRect();
      const x = Math.floor((e.clientX - r.left) * cv.width / r.width), y = Math.floor((e.clientY - r.top) * cv.height / r.height);
      // average a little 5 x 5 square so one stray pixel doesn't decide
      const d = ctx.getImageData(Math.max(0, x - 2), Math.max(0, y - 2), 5, 5).data;
      let rr = 0, gg = 0, bb = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; rr += d[i]; gg += d[i + 1]; bb += d[i + 2]; n++; }
      return n ? toHex(rr / n, gg / n, bb / n) : null;
    };
    cv.addEventListener("mousemove", (e) => {
      if (!readable) return;
      const hex = colorAt(e);
      if (!hex) { loupe.hidden = true; return; }
      loupe.hidden = false;
      loupe.style.left = e.clientX + 16 + "px"; loupe.style.top = e.clientY + 16 + "px";
      loupe.innerHTML = `<i style="background:${hex}"></i>${hex}`;
    });
    cv.addEventListener("mouseleave", () => { loupe.hidden = true; });
    // the split screen's tools: drag on a photograph to change it
    if (opts.tools) {
      const k = stage._wreck = { cv, ctx, w, side, undo: [], changed: false };
      let down = false, lx = null, ly = null;
      const at = (e) => { const r = cv.getBoundingClientRect(), p = e.touches ? e.touches[0] : e; return [(p.clientX - r.left) * cv.width / r.width, (p.clientY - r.top) * cv.height / r.height]; };
      const start = (e) => {
        lastStage = stage;
        if (splitTool === "pick" || !readable) return;
        e.preventDefault();
        if (!canChange(side)) { const st = $("rm-wst"); if (st) st.textContent = "other artists' work stays as it is: try a photograph, or your own work"; return; }
        k.undo.push(ctx.getImageData(0, 0, cv.width, cv.height)); if (k.undo.length > 12) k.undo.shift();
        const [x, y] = at(e);
        wreckDab(k, splitTool, x, y);
        if (splitTool !== "pour") { down = true; lx = x; ly = y; }
      };
      const move = (e) => { if (!down) return; e.preventDefault(); const [x, y] = at(e); wreckDab(k, splitTool, x, y, lx, ly); lx = x; ly = y; };
      cv.addEventListener("mousedown", start); cv.addEventListener("mousemove", move); window.addEventListener("mouseup", () => { down = false; });
      cv.addEventListener("touchstart", start, { passive: false }); cv.addEventListener("touchmove", move, { passive: false }); cv.addEventListener("touchend", () => { down = false; });
    }
    cv.addEventListener("click", (e) => {
      if (opts.tools && splitTool !== "pick") return;
      if (!readable) return;
      const hex = colorAt(e);
      if (!hex) return;
      colors.push({ id: uid(), hex, side, from: { title: w.title || "", artist: w.artist || "", thumb: w.keepThumb || w.thumb || "" }, t: today() });
      saveAll(); drawRecent(hex);
    });
  }

  const toHex = (r, g, b) => "#" + [r, g, b].map((x) => Math.round(x).toString(16).padStart(2, "0")).join("");
  // a color you picked off a picture goes into the color bank too (once per color)
  function bankColor(hex, where) {
    hex = String(hex).toLowerCase();
    const had = colors.find((c) => String(c.hex).toLowerCase() === hex);
    // picked again: it moves back to the top of the color bank
    if (had) { had.at = Date.now(); had.updated = new Date().toISOString(); saveAll(); return; }
    colors.push({ id: uid(), hex, side: "picked", from: { title: "picked on the " + where + " page" }, t: today() });
    saveAll();
  }
  // the color picker's magnifier: follows the mouse (or your finger) over a picture and shows the
  // little square of colors under it, the one in the middle being the one you'd take. Click / lift to take it.
  // Stays on so you can take several; press "pick color" again or Esc to stop.
  function pickLoupe(box, getImg, isOn, stop, take) {
    let lp = null, cache = null, cacheFor = null, last = null;
    const N = 9, C = 12;
    const grid = () => {
      const img = getImg(); if (!img || !img.naturalWidth) return null;
      if (cacheFor !== img.src) {
        cacheFor = img.src; cache = null;
        try { const cv = document.createElement("canvas"); cv.width = img.naturalWidth; cv.height = img.naturalHeight;
          const c = cv.getContext("2d", { willReadFrequently: true }); c.drawImage(img, 0, 0); c.getImageData(0, 0, 1, 1); cache = c;
        } catch (e) { cache = false; }
      }
      return cache;
    };
    const hide = () => { if (lp) lp.hidden = true; last = null; };
    const show = (e) => {
      const img = getImg(), c = grid(); if (!img || !c) { hide(); return; }
      const r = img.getBoundingClientRect();
      const x = Math.floor((e.clientX - r.left) / r.width * img.naturalWidth), y = Math.floor((e.clientY - r.top) / r.height * img.naturalHeight);
      if (x < 0 || y < 0 || x >= img.naturalWidth || y >= img.naturalHeight) { hide(); return; }
      if (!lp) {
        lp = document.createElement("div"); lp.className = "g-loupe";
        lp.innerHTML = `<canvas width="${N * C}" height="${N * C}"></canvas><span><i></i><b></b></span>`;
        document.body.appendChild(lp);
      }
      lp.hidden = false;
      const d = c.getImageData(x - 4, y - 4, N, N).data, g = lp.querySelector("canvas").getContext("2d");
      g.clearRect(0, 0, N * C, N * C);
      for (let i = 0; i < N * N; i++) { const k = i * 4; if (d[k + 3] < 20) continue; g.fillStyle = `rgb(${d[k]},${d[k + 1]},${d[k + 2]})`; g.fillRect((i % N) * C, Math.floor(i / N) * C, C, C); }
      g.strokeStyle = "#000"; g.lineWidth = 2; g.strokeRect(4 * C, 4 * C, C, C); g.strokeStyle = "#fff"; g.lineWidth = 1; g.strokeRect(4 * C - 2, 4 * C - 2, C + 4, C + 4);
      const m = 40 * 4, a = d[m + 3];
      last = a > 100 ? toHex(d[m], d[m + 1], d[m + 2]) : null;
      lp.querySelector("i").style.background = last || "transparent"; lp.querySelector("b").textContent = last || "see-through";
      const touch = e.pointerType === "touch", W = N * C + 8;
      let lx = e.clientX + (touch ? -W / 2 : 20), ly = e.clientY + (touch ? -W - 70 : 20);
      lx = Math.max(4, Math.min(innerWidth - W - 4, lx)); if (ly < 4) ly = e.clientY + 30; if (ly + W + 30 > innerHeight) ly = e.clientY - W - 40;
      lp.style.left = lx + "px"; lp.style.top = ly + "px";
    };
    let down = false;
    box.addEventListener("pointermove", (e) => { if (isOn()) { if (e.pointerType !== "touch" || down) show(e); } else hide(); });
    box.addEventListener("pointerleave", () => { if (!down) hide(); });
    addEventListener("keydown", (e) => { if (e.key === "Escape" && isOn()) { stop(); hide(); } });
    return {
      down(e) {     // returns true when the picker handled it
        if (!isOn()) return false;
        if (grid() === false) { take(null); return true; }
        down = true; box.setPointerCapture(e.pointerId); show(e);
        const up = (ev) => { down = false; box.removeEventListener("pointerup", up); show(ev); if (last) take(last); if (ev.pointerType === "touch") hide(); };
        box.addEventListener("pointerup", up);
        return true;
      },
      hide,
    };
  }
  function hexToHsl(hex) {
    const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return { h: 0, s: 0, l };
    const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    const h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h * 60, s, l };
  }

  function swatchHTML(c, extra = "") {
    return `<button type="button" class="rm-swatch" data-id="${c.id}" title="${esc(c.hex)} · from ${esc(c.from ? c.from.title : "")}" ${extra}><i style="background:${esc(c.hex)}"></i><span>${esc(c.hex)}</span></button>`;
  }

  function drawRecent(flash) {
    const box = $("rm-recent");
    if (!box) return;
    const last = colors.slice(-48).reverse();
    box.innerHTML = last.map((c) => swatchHTML(c)).join("") || `<span class="rm-why">nothing picked yet</span>`;
    if (flash) { const first = box.querySelector(".rm-swatch"); if (first) first.classList.add("new"); }
    box.querySelectorAll(".rm-swatch").forEach((b) => b.addEventListener("click", () => copyHex(colors.find((c) => c.id === b.dataset.id).hex, b)));
  }

  function copyHex(hex, el) {
    const done = () => { const s = el.querySelector("span"); if (s) { s.textContent = "copied"; setTimeout(() => { s.textContent = hex; }, 900); } };
    if (navigator.clipboard) navigator.clipboard.writeText(hex).then(done, done); else done();
  }

  /* ============================================================
     3 · COLORS: every color you've picked, and the color machine
     ============================================================ */

  let colorSort = "picked";
  let table = store.get("table", []);           // hexes on the table right now
  let layout = store.get("layout", { kind: "grid", n: 4 });
  let rollSeed = Math.random();

  // a repeatable random so "re-roll" changes the arrangement and nothing else
  function seeded(seed) { let x = Math.floor(seed * 2147483646) + 1; return () => (x = x * 16807 % 2147483647) / 2147483647; }

  function composition(hexes, lay, seed, small) {
    if (!hexes.length) return `<div class="rm-comp empty"><span class="rm-why">put colors on the table</span></div>`;
    const rnd = seeded(seed);
    const pick = () => hexes[Math.floor(rnd() * hexes.length)];
    if (lay.kind === "bands") return `<div class="rm-comp bands">${Array.from({ length: Math.max(hexes.length, lay.n * 2) }, (_, i) => `<i style="background:${hexes[i % hexes.length]}"></i>`).join("")}</div>`;
    if (lay.kind === "squares") {   // squares inside squares
      const hs = hexes.slice(0, 5);
      let inner = "";
      for (let i = hs.length - 1; i >= 0; i--) inner = `<i style="background:${hs[i]}">${inner}</i>`;
      return `<div class="rm-comp squares">${inner}</div>`;
    }
    const n = lay.n;
    const cells = Array.from({ length: n * n }, (_, i) => lay.kind === "checker" ? hexes[((i % n) + Math.floor(i / n)) % hexes.length] : pick());
    return `<div class="rm-comp grid" style="--n:${n}">${cells.map((c) => `<i style="background:${c};box-shadow:0 0 0 .6px ${c}"></i>`).join("")}</div>`;   // the thin shadow in the same color closes hairline seams at any size
  }

  function machine(mode, k) {
    const lib = colors.map((c) => ({ ...c, ...hexToHsl(c.hex) }));
    if (lib.length < 2) return null;
    const take = (list, m) => shuffle(list).slice(0, m);
    const seed = lib[Math.floor(Math.random() * lib.length)];
    const hueGap = (a, b) => { const d = Math.abs(a.h - b.h) % 360; return d > 180 ? 360 - d : d; };
    let out;
    if (mode === "random") out = take(lib, k);
    else if (mode === "near") out = lib.slice().sort((a, b) => hueGap(a, seed) - hueGap(b, seed) || Math.abs(a.l - seed.l) - Math.abs(b.l - seed.l)).slice(0, k);
    else if (mode === "opposite") {
      const opp = { h: (seed.h + 180) % 360 };
      const near = lib.slice().sort((a, b) => hueGap(a, seed) - hueGap(b, seed)).slice(0, Math.ceil(k / 2));
      const far = lib.slice().sort((a, b) => hueGap(a, opp) - hueGap(b, opp)).filter((c) => !near.includes(c)).slice(0, Math.floor(k / 2));
      out = near.flatMap((c, i) => far[i] ? [c, far[i]] : [c]);
    }
    else if (mode === "light") out = take(lib, k).sort((a, b) => b.l - a.l);
    else if (mode === "quiet") out = lib.filter((c) => c.s < 0.25).length >= 2 ? take(lib.filter((c) => c.s < 0.25), k) : take(lib, k).sort((a, b) => a.s - b.s);
    else if (mode === "meet") {      // art meets nature
      const a = lib.filter((c) => c.side !== "nature"), n = lib.filter((c) => c.side === "nature");
      if (!a.length || !n.length) return take(lib, k);
      const A = take(a, Math.ceil(k / 2)), N = take(n, Math.floor(k / 2));
      out = A.flatMap((c, i) => N[i] ? [c, N[i]] : [c]);
    }
    return [...new Set(out.map((c) => c.hex))];
  }

  function showColors() {
    const v = $("rm-cpopbody");
    if (!v) return;
    const sorted = colors.slice();
    if (colorSort === "hue") sorted.sort((a, b) => { const A = hexToHsl(a.hex), B = hexToHsl(b.hex); return (A.s < 0.1) - (B.s < 0.1) || A.h - B.h || A.l - B.l; });
    else if (colorSort === "light") sorted.sort((a, b) => hexToHsl(b.hex).l - hexToHsl(a.hex).l);
    else if (colorSort === "source") sorted.sort((a, b) => String(a.side).localeCompare(String(b.side)));
    else sorted.reverse();

    v.innerHTML = `
      <p class="rm-intro">${colors.length ? `${colors.length} colors picked.` : `no colors yet: pick some in the color picker.`} click colors to put them on the table, then put them in order: the machine arranges them, or save the combination.</p>
      <div class="rm-filters">
        <span>sort <select id="rm-csort">
          <option value="picked">newest picked</option><option value="hue">by hue</option><option value="light">light to dark</option><option value="source">art / mine / nature</option></select></span>
        <form id="rm-hexadd" class="rm-row"><input placeholder="#a1b2c3" size="9"><button type="submit">+ add a color by hand</button></form>
      </div>
      <div class="rm-swatches lib" id="rm-lib">${sorted.map((c) => `<span class="rm-libitem${table.includes(c.hex) ? " on" : ""}">${swatchHTML(c)}<button type="button" class="rm-del" data-del="${c.id}" title="delete">×</button></span>`).join("")}</div>

      <div class="rm-machine">
        <div class="rm-mleft">
          <h4>the table</h4>
          <div class="rm-swatches" id="rm-table">${table.map((h) => `<button type="button" class="rm-swatch" data-hex="${esc(h)}" title="click to copy, shift-click to take off"><i style="background:${esc(h)}"></i><span>${esc(h)}</span></button>`).join("") || `<span class="rm-why">empty</span>`}</div>
          <h4>the machine</h4>
          <div class="rm-mbtns">
            <span>how many <select id="rm-k">${[2, 3, 4, 5, 6, 8].map((k) => `<option${k === (store.get("k", 4)) ? " selected" : ""}>${k}</option>`).join("")}</select></span>
            <button type="button" data-m="random">random</button>
            <button type="button" data-m="near">near one color</button>
            <button type="button" data-m="opposite">opposites</button>
            <button type="button" data-m="light">light to dark</button>
            <button type="button" data-m="quiet">quiet / grays</button>
            <button type="button" data-m="meet">art meets nature</button>
            <button type="button" id="rm-tclear" class="rm-del">clear the table</button>
          </div>
          <h4>arrangement</h4>
          <div class="rm-mbtns">
            ${["grid", "checker", "bands", "squares"].map((k) => `<button type="button" data-lay="${k}" class="${layout.kind === k ? "on" : ""}">${k}</button>`).join("")}
            <span>size <input type="range" id="rm-n" min="2" max="12" value="${layout.n}"></span>
            <button type="button" id="rm-reroll">re-roll</button>
          </div>
          <form class="rm-row" id="rm-csave"><input placeholder="name this combination" size="22"><button type="submit" class="rm-btn">save</button><button type="button" id="rm-copyall">copy hex codes</button></form>
        </div>
        <div class="rm-mright" id="rm-comp">${composition(table, layout, rollSeed)}</div>
      </div>

      ${combos.length ? `<h4 class="rm-gap">saved combinations</h4><div class="rm-combos">${combos.slice().reverse().map((c) => `
        <div class="rm-combo" data-id="${c.id}">
          <button type="button" data-load="${c.id}">${composition(c.hexes, c.layout, c.seed || 0.5, true)}</button>
          <b>${esc(c.name || "untitled")}</b><span class="rm-why">${c.hexes.map(esc).join(" ")}</span>
          <button type="button" class="rm-del" data-cdel="${c.id}">delete</button>
        </div>`).join("")}</div>` : ""}`;

    $("rm-csort").value = colorSort;
    $("rm-csort").addEventListener("change", (e) => { colorSort = e.target.value; showColors(); });
    $("rm-hexadd").addEventListener("submit", (e) => {
      e.preventDefault();
      let h = e.target.querySelector("input").value.trim().replace(/^#?/, "#").toLowerCase();
      if (/^#[0-9a-f]{3}$/.test(h)) h = "#" + h.slice(1).split("").map((c) => c + c).join("");
      if (!/^#[0-9a-f]{6}$/.test(h)) return;
      colors.push({ id: uid(), hex: h, side: "by hand", from: { title: "added by hand" }, t: today() }); saveAll(); showColors();
    });
    const setTable = (t) => { table = t; store.set("table", table); showColors(); };
    v.querySelectorAll("#rm-lib .rm-swatch").forEach((b) => b.addEventListener("click", () => {
      const hex = colors.find((c) => c.id === b.dataset.id).hex;
      setTable(table.includes(hex) ? table.filter((h) => h !== hex) : table.concat(hex));
    }));
    v.querySelectorAll("#rm-lib [data-del]").forEach((b) => b.addEventListener("click", () => {
      if (!confirmTwice(b, "×?")) return;
      colors = colors.filter((c) => c.id !== b.dataset.del); saveAll(); showColors();
    }));
    v.querySelectorAll("#rm-table .rm-swatch").forEach((b) => b.addEventListener("click", (e) => {
      if (e.shiftKey) setTable(table.filter((h) => h !== b.dataset.hex)); else copyHex(b.dataset.hex, b);
    }));
    $("rm-k").addEventListener("change", (e) => store.set("k", +e.target.value));
    v.querySelectorAll("[data-m]").forEach((b) => b.addEventListener("click", () => {
      const out = machine(b.dataset.m, +$("rm-k").value);
      if (!out) return alertLine("pick at least two colors first");
      rollSeed = Math.random(); setTable(out);
    }));
    $("rm-tclear").addEventListener("click", () => setTable([]));
    v.querySelectorAll("[data-lay]").forEach((b) => b.addEventListener("click", () => { layout.kind = b.dataset.lay; store.set("layout", layout); showColors(); }));
    $("rm-n").addEventListener("input", (e) => { layout.n = +e.target.value; store.set("layout", layout); $("rm-comp").innerHTML = composition(table, layout, rollSeed); });
    $("rm-reroll").addEventListener("click", () => { rollSeed = Math.random(); $("rm-comp").innerHTML = composition(table, layout, rollSeed); });
    $("rm-copyall").addEventListener("click", (e) => {
      const b = e.target, txt = table.join(" ");
      const done = () => { b.textContent = "copied"; setTimeout(() => { b.textContent = "copy hex codes"; }, 1000); };
      if (navigator.clipboard) navigator.clipboard.writeText(txt).then(done, done); else done();
    });
    $("rm-csave").addEventListener("submit", (e) => {
      e.preventDefault();
      if (!table.length) return;
      combos.push({ id: uid(), name: e.target.querySelector("input").value.trim(), hexes: table.slice(), layout: { ...layout }, seed: rollSeed }); saveAll(); showColors();
    });
    v.querySelectorAll("[data-load]").forEach((b) => b.addEventListener("click", () => {
      const c = combos.find((x) => x.id === b.dataset.load);
      layout = { ...c.layout }; rollSeed = c.seed || 0.5; store.set("layout", layout); setTable(c.hexes.slice()); $("rm-cpop").scrollTo(0, 0);
    }));
    v.querySelectorAll("[data-cdel]").forEach((b) => b.addEventListener("click", () => {
      if (!confirmTwice(b)) return;
      combos = combos.filter((x) => x.id !== b.dataset.cdel); saveAll(); showColors();
    }));
  }

  /* ============================================================
     DETAIL PANEL for a work (opens from any tile)
     ============================================================ */

  const QUICK_TAGS = ["grid", "square", "paper", "painting", "color", "line", "to paint"];
  const NATURE_QUICK = ["rock", "water", "moss", "ice", "light", "texture", "color", "pattern"];

  function openPanel(w) {
    if (!w) return;
    const p = $("rm-panel");
    const s = savedWork(w.id);
    const tags = s ? s.tags : [];
    const nature = w.kind === "nature";
    const QUICK = nature ? NATURE_QUICK : QUICK_TAGS;
    p.innerHTML = `
      <button class="rm-x" id="rm-x" type="button" aria-label="close">×</button>
      <div class="rm-big">${w.img || w.thumb
        ? `<a href="${esc(w.img || w.thumb)}" target="_blank" rel="noopener"><img src="${esc(w.img || w.thumb)}" alt="${esc(w.title)}" referrerpolicy="no-referrer"></a>`
        : `<span class="rm-pencil big"><i>${esc(w.title || "untitled")}</i><small>no shareable image: open it at the museum</small></span>`}</div>
      <p class="rm-meta"><b>${esc(w.title || "untitled")}</b><br>${nature ? esc(w.artist || "") : `<a href="${artistHref(w.artist)}">${esc(w.artist || "")}</a>`}${w.date ? "<br>" + esc(w.date) : ""}${w.medium ? "<br>" + (nature ? "license: " : "") + esc(w.medium) : ""}</p>
      <p class="rm-meta"><a href="${esc(w.url)}" target="_blank" rel="noopener">see it ${nature ? "on" : "at"} ${esc(w.museum)} ↗</a></p>
      <div class="rm-save">
        <div class="rm-qtags">${QUICK.map((t) => `<button type="button" class="${tags.includes(t) ? "on" : ""}" data-t="${t}">${t}</button>`).join("")}</div>
        <input id="rm-tags" placeholder="more tags, separated by commas" value="${esc(tags.filter((t) => !QUICK.includes(t)).join(", "))}">
        <textarea id="rm-noteb" rows="4" placeholder="why this one? what to take from it?">${esc(s ? s.note : "")}</textarea>
        ${ideas.length ? `<select id="rm-toidea"><option value="">pin to an idea…</option>${ideas.map((i) => `<option value="${i.id}"${i.refs.includes(w.id) ? " disabled" : ""}>${esc(i.title || "untitled idea")}${i.refs.includes(w.id) ? " (pinned)" : ""}</option>`).join("")}</select>` : ""}
        <div class="rm-row">
          <button type="button" class="rm-btn" id="rm-keep">${s ? "update" : "save to collection"}</button>
          ${s ? `<button type="button" class="rm-btn quiet" id="rm-drop">remove</button>` : ""}
          <span class="rm-status" id="rm-saved"></span>
        </div>
      </div>`;
    p.hidden = false;
    requestAnimationFrame(() => p.classList.add("open"));

    p.querySelectorAll(".rm-qtags button").forEach((b) => b.addEventListener("click", () => b.classList.toggle("on")));
    $("rm-x").addEventListener("click", closePanel);
    $("rm-keep").addEventListener("click", () => {
      const chosen = [...p.querySelectorAll(".rm-qtags button.on")].map((b) => b.dataset.t)
        .concat($("rm-tags").value.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean));
      const entry = { ...w, tags: [...new Set(chosen)], note: $("rm-noteb").value.trim(), saved: (s && s.saved) || today() };
      collection = collection.filter((x) => x.id !== w.id).concat(entry);
      const idea = $("rm-toidea") && $("rm-toidea").value;
      if (idea) { const i = ideas.find((x) => x.id === idea); if (i && !i.refs.includes(w.id)) i.refs.push(w.id); }
      saveAll(); markTile(w.id, true);
      $("rm-saved").textContent = idea ? "saved + pinned" : "saved";
      setTimeout(() => openPanel(entry), 500);
    });
    if (s) $("rm-drop").addEventListener("click", () => {
      collection = collection.filter((x) => x.id !== w.id);
      ideas.forEach((i) => { i.refs = i.refs.filter((r) => r !== w.id); });
      saveAll(); markTile(w.id, false); closePanel();
      if (location.hash === "#images") showImages();
    });
  }

  function markTile(id, on) {
    document.querySelectorAll(`.rm-tile[data-id="${CSS.escape(id)}"]`).forEach((t) => t.classList.toggle("saved", on));
  }
  function closePanel() {
    const p = $("rm-panel");
    if (!p) return;
    p.classList.remove("open"); p.hidden = true;
  }
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (location.hash === "#web") select(null); else closePanel();
  });

  // first click arms the button, second click within 3s does it (no pop-up dialogs)
  function confirmTwice(btn, msg) {
    if (btn.dataset.armed) return true;
    const label = btn.textContent;
    btn.dataset.armed = "1"; btn.textContent = msg || "click again to delete";
    setTimeout(() => { delete btn.dataset.armed; btn.textContent = label; }, 3000);
    return false;
  }

  /* ============================================================
     COLLECTION
     ============================================================ */

  function showCompare(pair) {
    const c = $("rm-compare");
    c.innerHTML = `<button class="rm-x" type="button" aria-label="close">×</button>
      <div class="rm-pair">${pair.map((w) => `<figure>${w.img || w.thumb ? `<img src="${esc(w.img || w.thumb)}" alt="" referrerpolicy="no-referrer">` : `<span class="rm-pencil big"><i>${esc(w.title)}</i></span>`}
        <figcaption><b>${esc(w.title)}</b>, ${esc(w.year || "")}<br>${esc(w.artist)}${w.note ? `<br><span class="rm-why">${esc(w.note)}</span>` : ""}</figcaption></figure>`).join("")}</div>`;
    c.hidden = false;
    c.querySelector(".rm-x").addEventListener("click", () => { c.hidden = true; });
  }

  // saving smaller: the color bank repeats the same little picture for every color picked from it,
  // so online each picture is kept once (in "thumbs") and the colors point to it
  function packColors(list, table) {
    const seen = new Map();
    return list.map((c) => {
      const th = c.from && c.from.thumb;
      if (!th || !/^data:/.test(th)) return c;
      if (!seen.has(th)) { seen.set(th, "@t" + table.length); table.push(th); }
      return { ...c, from: { ...c.from, thumb: seen.get(th) } };
    });
  }
  function unpackRoom(d) {
    if (d && d.thumbs && Array.isArray(d.colors))
      d.colors = d.colors.map((c) => { const th = c.from && c.from.thumb; return th && /^@t\d+$/.test(th) ? { ...c, from: { ...c.from, thumb: d.thumbs[+th.slice(2)] || "" } } : c; });
    if (d) delete d.thumbs;
    if (d && Array.isArray(d.colors)) d.colors = wholeColors(d.colors);
    return d;
  }
  // big pictures kept inside the room (changed photos): move them to file storage, keep a small preview
  async function moveBigPictures() {
    if (!share.code || moveBigPictures.busy) return; moveBigPictures.busy = true;
    let moved = false;
    for (const w of collection.filter((x) => /^data:/.test(x.img || "") && x.img.length > 20000)) {
      try {
        const id = ("pic" + String(w.id).replace(/[^a-z0-9]/gi, "").toLowerCase()).slice(0, 24);
        const blob = await (await fetch(w.img)).blob();
        const r = await fetch(fileUrl(id), { method: "PUT", headers: { "content-type": blob.type || "image/jpeg" }, body: blob });
        if (!r.ok) continue;
        const im = await blobImage(blob), k = Math.min(1, 240 / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(im.naturalWidth * k)); cv.height = Math.max(1, Math.round(im.naturalHeight * k)); cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height);
        w.img = fileUrl(id); if (/^data:/.test(w.thumb || "")) w.thumb = cv.toDataURL("image/jpeg", 0.8); w.updated = new Date().toISOString(); moved = true;
      } catch (e) {}
    }
    if (moved) { store.set("collection", collection); cloudSoon(); }
    moveBigPictures.busy = false;
  }
  function exportData() {
    const thumbs = [];
    return { thumbs, v: 2, ...exportRaw(), colors: packColors(colors, thumbs) };
  }
  function exportRaw() {
    return { room: 4, exported: new Date().toISOString(), savedAt: store.get("localAt", 0), mine, dismissed, lineAdds, collection, ideas, commissions, palace, legend, natureTags, colors, combos, lists, share, goals, notes, books,
      fit, grids: pieces, things, thingsStarted: store.get("thingsStarted", []), art, artSeeded: store.get("artSeeded", []), birth: store.get("birth", null), pixels, walls, palettes, sheets, media, pet, fonts, log, siteFont: store.get("siteFont", "Helvetica") };
  }

  function exportAll() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(exportData(), null, 2)], { type: "application/json" }));
    a.download = `mind-palace-backup-${today()}.json`;
    a.click();
  }

  // bring a backup (or a room saved under a code) into this browser.
  // merge: anything already here stays, the backup adds what's missing.
  // fresh = this browser has nothing of its own yet, so the room's name, "now" and settings come along too
  function importData(d, fresh) {
    if (!d || !d.room) throw new Error("not a room backup");
    unpackRoom(d);
    const merge = (here, there, key) => here.concat((there || []).filter((t) => !here.some((m) => m[key] === t[key])));
    mine = mine.concat((d.mine || []).filter((t) => !isMine(t.name)));
    collection = merge(collection, d.collection, "id");
    ideas = merge(ideas, d.ideas, "id");
    commissions = merge(commissions, d.commissions, "id");
    (d.palace ? d.palace.words : []).forEach((w) => { if (!palace.words.some((x) => plain(x.label) === plain(w.label))) palace.words.push(w); });
    (d.palace ? d.palace.links : []).forEach((l) => { if (palace.words.some((w) => w.id === l.a) && palace.words.some((w) => w.id === l.b) && !palace.links.some((x) => x.id === l.id)) palace.links.push(l); });
    dismissed = [...new Set(dismissed.concat(d.dismissed || []))];
    colors = merge(colors, d.colors, "id");
    combos = merge(combos, d.combos, "id");
    books = merge(books, d.books, "id");
    lists = fresh && d.lists ? d.lists : merge(lists, d.lists, "id");
    goals = merge(goals, d.goals, "id");
    if (d.grids) { pieces = merge(pieces, d.grids, "id"); store.set("grids", pieces); }
    if (d.things) { things = merge(things, d.things, "id"); dedupeThings(); store.set("things", things); }
    if (d.birth && !store.get("birth", null)) store.set("birth", d.birth);
    if (d.pixels) { pixels = merge(pixels, d.pixels, "id"); store.set("pixels", pixels); }
    if (d.sheets) { sheets = merge(sheets, d.sheets, "id"); store.set("sheets", sheets); }
    if (d.fonts) { fonts = merge(fonts, d.fonts, "id"); store.set("fonts", fonts); }
    if (Array.isArray(d.log)) { log = merge(log, d.log, "id").sort((a, b) => String(a.at).localeCompare(String(b.at))); store.set("log", log); }
    if (d.palettes) { palettes = merge(palettes, d.palettes, "id"); store.set("palettes", palettes); }
    if (d.walls) { walls = merge(walls, d.walls, "id"); store.set("walls", walls); }
    if (Array.isArray(d.media)) { media = merge(media, d.media, "id"); store.set("media", media); }
    if (d.pet && typeof d.pet === "object") {
      const a = pet || {}, b = d.pet;
      pet = { ...a, ...b, seen: { ...(a.seen || {}), ...(b.seen || {}) }, start: { ...(b.start || {}), ...(a.start || {}) }, care: { ...(a.care || {}), ...(b.care || {}) },
        fed: Math.max(a.fed || 0, b.fed || 0), petted: Math.max(a.petted || 0, b.petted || 0) };
      store.set("pet", pet);
    }
    if (d.art) { art = merge(art, d.art, "id"); store.set("art", art); }
    if (d.artSeeded) store.set("artSeeded", [...new Set(store.get("artSeeded", []).concat(d.artSeeded))]);
    if (d.thingsStarted) store.set("thingsStarted", [...new Set(store.get("thingsStarted", []).concat(d.thingsStarted))]);
    if (d.fit && (fresh || !Object.keys(fit.steps).length)) { fit = d.fit; store.set("fit", fit); }
    notes = fresh && d.notes ? d.notes : merge(notes, d.notes, "id");
    if (d.share) {
      share.posts = merge(share.posts, d.share.posts, "id");
      if (!share.instagram) share.instagram = d.share.instagram || "";
      if (fresh) { share.roomName = d.share.roomName || share.roomName; share.now = d.share.now || share.now; share.artist = d.share.artist !== false; }
      if (d.share.code && !share.code) share.code = d.share.code;
    }
    natureTags = natureTags.concat((d.natureTags || []).filter((t) => !natureTags.some((n) => plain(n.t) === plain(t.t))));
    Object.entries(d.lineAdds || {}).forEach(([k, list]) => { lineAdds[k] = [...new Set((lineAdds[k] || []).concat(list))]; });
    saveAll();
  }

  function importAll(e) {
    const file = e.target.files[0];
    if (!file) return;
    file.text().then((txt) => { importData(JSON.parse(txt)); store.set("setup", true); showShare(); })
      .catch(() => alertLine("that file isn't a room backup"));
  }

  /* ---------- SAVE CODE: your room, saved online under a code ----------
     After the intro you get a code like trinity-k3x9qa. Everything you do is
     saved in this browser right away, and online under the code twice a day
     (SAVE_HOURS) or whenever you press "save now". On another browser,
     type the code on the intro page and your room comes back.
     Keep the code private: it's the key to your room.                  */

  let cloudTimer = null, cloudState = "";
  const makeCode = (name) => (plain(name).replace(/[^a-z0-9]+/g, "").slice(0, 16) || "room") + "-" +
    Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => "abcdefghjkmnpqrstuvwxyz23456789"[n % 31]).join("");

  let caughtUp = false, savePending = false;     // no saving online until this device has caught up (see pullCloud)
  function cloudSoon() {
    store.set("localAt", Date.now());
    if (!share.code || !gardenReady) return;
    if (!caughtUp) { savePending = true; return; }
    if (!saveDue()) return;
    clearTimeout(cloudTimer);
    cloudTimer = setTimeout(cloudSave, 4000);
  }
  // saving online by itself: twice a day, at these hours (24-hour clock, your own time). If the site was closed
  // then, it saves the next time it's open. "save now" saves any time.
  const SAVE_HOURS = [13, 21];
  let triedAt = 0;                                       // after a try that didn't work, wait 15 minutes
  const unsaved = () => Object.keys(store.get("dirty", {})).some((k) => SYNC_KEYS.has(k));
  function saveDue() {
    if (storageFull) return true;
    if (!unsaved() || Date.now() - triedAt < 9e5) return false;
    const now = new Date(), slots = [];
    [-1, 0].forEach((d) => SAVE_HOURS.forEach((h) => slots.push(new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, h).getTime())));
    const last = Math.max(...slots.filter((t) => t <= now.getTime()));
    return store.get("cloudAt", 0) < last;
  }
  setInterval(() => { if (share.code && caughtUp && !catchingUp && !cloudTimer && !storageFull && saveDue()) cloudSave(); }, 60000);
  const savedLine = () => {
    const at = store.get("cloudAt", 0);
    return (at ? "last saved " + new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).toLowerCase() : "") +
      (unsaved() ? (at ? " · " : "") + "newer changes are only on this device" : "");
  };
  async function cloudSave() {
    if (!share.code) return false;
    if (tooFull) { cloudState = "this browser is out of room, so it can't save"; const el = $("rm-cloudst"); if (el) el.textContent = cloudState; return false; }
    clearTimeout(cloudTimer); cloudTimer = null; triedAt = Date.now();
    try {
      const data = exportData(), started = Date.now();
      data.base = store.get("syncedAt", null);
      const r = await fetch("/api/room/" + encodeURIComponent(share.code), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
      if (r.ok) { store.set("pushedAt", data.savedAt); store.set("syncedAt", data.savedAt); store.set("saveAgain", false); storageFull = false; clearDirty(started); }
      if (r.status === 409) { store.set("saveAgain", true); pullCloud().then((newer) => { if (newer) location.reload(); }); return false; }   // your other device saved something since: combine them
      cloudState = r.ok ? "saved " + new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase() : r.status === 503 ? "online saving isn't switched on yet" : "couldn't save (" + r.status + ")";
      store.set("cloudAt", r.ok ? Date.now() : store.get("cloudAt", 0));
    } catch (e) { cloudState = "couldn't reach the site (saved in this browser)"; }
    const el = $("rm-cloudst"); if (el) el.textContent = cloudState;
    return cloudState.startsWith("saved");
  }
  async function cloudLoad(code) {
    const r = await fetch("/api/room/" + encodeURIComponent(code.trim().toLowerCase()), { cache: "no-store" });
    if (r.status === 404) throw new Error("no room with that code");
    if (!r.ok) throw new Error(r.status === 503 ? "online saving isn't switched on yet" : "couldn't reach the site");
    const d = await r.json();
    importData(d, !store.get("setup"));
    share.code = code.trim().toLowerCase(); store.set("setup", true); saveAll();
  }

  function alertLine(msg) {
    const p = document.createElement("p");
    p.className = "rm-status"; p.textContent = msg;
    $("rm-view").prepend(p);
    setTimeout(() => p.remove(), 3000);
  }

  /* ============================================================
     COMMISSIONS
     ============================================================ */

  const COMM_STATES = ["not started", "in progress", "waiting", "done", "delivered"];

  function dueLine(due) {
    if (!due) return "";
    const days = Math.round((new Date(due + "T12:00") - new Date().setHours(12, 0, 0, 0)) / 864e5);
    if (days < 0) return `<span class="rm-late">${-days} day${days === -1 ? "" : "s"} late</span>`;
    if (days === 0) return `<span class="rm-late">due today</span>`;
    return `in ${days} day${days === 1 ? "" : "s"}`;
  }

  function showCommissions() {
    const v = $("rm-view");
    const finished = (c) => c.status === "done" || c.status === "delivered";
    const sorted = commissions.slice().sort((a, b) => (finished(a) - finished(b)) || (a.due || "9999").localeCompare(b.due || "9999"));
    v.innerHTML = `
      <p class="rm-intro">commissions + things you owe people. soonest first; finished ones sink to the bottom.</p>
      <form class="rm-add rm-cform" id="rm-cform">
        <input name="what" placeholder="what (e.g. 12 x 12 grid drawing)" required>
        <input name="who" placeholder="for whom">
        <input name="due" type="date">
        <button type="submit" class="rm-btn">add</button>
      </form>
      <div class="rm-comms">${sorted.map((c) => {
        const doneSteps = c.steps.filter((s) => s.done).length;
        return `<div class="rm-comm${finished(c) ? " finished" : ""}" data-id="${c.id}">
          <div class="rm-crow">
            <b>${esc(c.what)}</b>${c.who ? ` <span class="rm-years">for ${esc(c.who)}</span>` : ""}
            <span class="rm-due">${c.due ? esc(c.due) + " · " : ""}${finished(c) ? "" : dueLine(c.due)}</span>
            <select class="rm-cstate">${COMM_STATES.map((s) => `<option${c.status === s ? " selected" : ""}>${s}</option>`).join("")}</select>
          </div>
          <ul class="rm-steps">${c.steps.map((s, k) => `<li><label><input type="checkbox" data-k="${k}"${s.done ? " checked" : ""}> <span>${esc(s.t)}</span></label> <button type="button" class="rm-del" data-k="${k}">×</button></li>`).join("")}
            <li><input class="rm-newstep" placeholder="+ add a step, press enter"></li></ul>
          ${c.steps.length ? `<span class="rm-why">${doneSteps} of ${c.steps.length} steps</span>` : ""}
          <textarea class="rm-cnotes" rows="2" placeholder="notes: size, price, contact, details…">${esc(c.notes)}</textarea>
          <button type="button" class="rm-del rm-cdel">delete</button>
        </div>`;
      }).join("") || `<p class="rm-empty">nothing on the list.</p>`}</div>`;

    const form = $("rm-cform");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      commissions.push({ id: uid(), what: form.what.value.trim(), who: form.who.value.trim(), due: form.due.value, status: "not started", notes: "",
        steps: ["sketch / plan", "make it", "photograph", "deliver + invoice"].map((t) => ({ t, done: false })) });
      saveAll(); showCommissions();
    });
    v.querySelectorAll(".rm-comm").forEach((card) => {
      const c = commissions.find((x) => x.id === card.dataset.id);
      card.querySelector(".rm-cstate").addEventListener("change", (e) => { c.status = e.target.value; saveAll(); showCommissions(); });
      card.querySelectorAll('.rm-steps input[type="checkbox"]').forEach((b) => b.addEventListener("change", () => { c.steps[+b.dataset.k].done = b.checked; saveAll(); showCommissions(); }));
      card.querySelectorAll(".rm-steps .rm-del").forEach((b) => b.addEventListener("click", () => { c.steps.splice(+b.dataset.k, 1); saveAll(); showCommissions(); }));
      card.querySelector(".rm-newstep").addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || !e.target.value.trim()) return;
        c.steps.push({ t: e.target.value.trim(), done: false }); saveAll(); showCommissions();
      });
      card.querySelector(".rm-cnotes").addEventListener("input", (e) => { c.notes = e.target.value; saveAll(); });
      const del = card.querySelector(".rm-cdel");
      del.addEventListener("click", () => { if (confirmTwice(del)) { commissions = commissions.filter((x) => x.id !== c.id); saveAll(); showCommissions(); } });
    });
  }

  /* ============================================================
     HELPERS FOR THE NEW PAGES
     ============================================================ */

  // hover a word: a small picture of it (from wikipedia) appears by the mouse
  function hoverPictures(box) {
    let tip = $("rm-tip");
    if (!tip) { tip = document.createElement("div"); tip.id = "rm-tip"; tip.className = "rm-tip"; tip.hidden = true; document.body.appendChild(tip); }
    let timer = null, current = "";
    const place = (e) => { tip.style.left = Math.min(e.clientX + 18, window.innerWidth - 230) + "px"; tip.style.top = Math.min(e.clientY + 18, window.innerHeight - 260) + "px"; };
    box.querySelectorAll("[data-word]").forEach((a) => {
      a.addEventListener("mouseenter", (e) => {
        const word = a.dataset.word; current = word; place(e);
        clearTimeout(timer);
        timer = setTimeout(async () => {
          let s = cacheGet("wk:" + plain(word), 30);
          if (!s) { s = (await wikiSummary(word)) || { none: true }; cacheSet("wk:" + plain(word), s); }
          if (current !== word) return;
          tip.innerHTML = s.none ? `<span class="rm-why">nothing on wikipedia yet</span>`
            : `${s.thumb ? `<img src="${esc(s.thumb)}" alt="" referrerpolicy="no-referrer">` : ""}<b>${esc(s.title)}</b><br><span class="rm-why">${esc(s.description || s.extract.slice(0, 90) + "…")}</span>`;
          tip.hidden = false;
        }, 220);
      });
      a.addEventListener("mousemove", place);
      a.addEventListener("mouseleave", () => { current = ""; clearTimeout(timer); tip.hidden = true; });
    });
  }

  // "need a start?" words to fill the inspiration list to the brim
  function drawPrompts(after) {
    const box = $("rm-prompts");
    if (!box) return;
    const have = new Set(palace.words.map((w) => plain(w.label)));
    const left = shuffle((R.INSPIRATION_PROMPTS || []).filter((t) => !have.has(plain(t)))).slice(0, 40);
    if (!left.length) { box.innerHTML = ""; return; }
    box.innerHTML = `<div class="g-row rm-why">need a start?</div><div class="g-cells">${left.slice(0, 24).map((t) => `<button type="button" data-add="${esc(t)}" title="${esc(t)}">+ ${esc(t)}</button>`).join("")}</div>`;
    box.querySelectorAll("[data-add]").forEach((b) => b.addEventListener("click", () => { addWords(b.dataset.add); saveAll(); after(); }));
  }

  // shrink a picture you upload so it fits in the browser's storage
  function resizeImage(file, max = 900) {
    return new Promise((ok, no) => {
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        ok(c.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = no;
      img.src = URL.createObjectURL(file);
    });
  }

  function sideOf(w) { return w.kind === "nature" ? "nature" : w.kind === "mine" || w.kind === "thing" ? "mine" : "art"; }

  /* ============================================================
     HOME: the opening page. It fills up as you use the room:
     words, saved pictures, colors, ideas, lists. Until then,
     real photographs of rocks hold the places.
     ============================================================ */

  function showHome() {
    const v = $("rm-view");
    const on = homeShow();
    v.innerHTML = `<div class="g-row g-tabs g-hshow">${HOME_GROUPS.map(([k, l]) => `<button type="button" data-hs="${k}" class="${on.includes(k) ? "on" : ""}" aria-pressed="${on.includes(k)}">${l}</button>`).join("")}</div>
      <div class="rm-cloud" id="rm-cloud" aria-hidden="true"></div>`;
    v.querySelectorAll("[data-hs]").forEach((b) => b.addEventListener("click", () => {
      let now = homeShow(); const k = b.dataset.hs;
      now = now.includes(k) ? now.filter((x) => x !== k) : now.concat(k);
      store.set("homeShow", now.length ? now : HOME_GROUPS.map(([g]) => g));      // all off = all on
      showHome();
    }));
    startCloud($("rm-cloud"));
  }
  // what floats on the home page: turn kinds on and off (saved, and the same on your phone)
  const HOME_GROUPS = [["words", "words"], ["pictures", "pictures"], ["collection", "collection"], ["grids", "grids"], ["colors", "colors"]];
  const homeShow = () => { const h = store.get("homeShow", null); return Array.isArray(h) && h.length ? h : HOME_GROUPS.map(([g]) => g); };

  /* THE CLOUD: everything you've gathered (words, colors, pictures, artists,
     ideas, what you're into right now) floating in a slow oval, drifting to
     the front and back again. Just to look at. */
  async function startCloud(box, pub) {
    const on = pub ? ["pictures", "collection", "grids", "colors"] : homeShow(), more = on.length === 1 ? 3 : on.length === 2 ? 2 : 1;     // fewer kinds showing: more of each
    const savedGrids = collection.filter((w) => w.kind === "grid" && w.thumb);
    const list1 = (a) => Array.isArray(a) ? a.filter((x) => typeof x === "string") : [];
    const items = pub ? [     // a visitor: your published copy (no words)
      ...shuffle(list1(pub.pictures)).slice(0, 18).map((src) => ({ t: "pic", src })),
      ...shuffle(list1(pub.art)).slice(0, 8).map((src) => ({ t: "pic", src })),
      ...shuffle(list1(pub.grids)).slice(0, 8).map((src) => ({ t: "pic", src })),
      ...shuffle(list1(pub.colors)).slice(0, 14).map((hex) => ({ t: "color", hex })),
      ...shuffle(list1(pub.collection)).slice(0, 24).map((src) => ({ t: "thing", src }))
    ] : [
      ...(on.includes("words") ? [
        ...shuffle(palace.words).slice(0, 26 * more).map((w) => ({ t: "word", text: w.label })),
        ...mine.slice(0, 8 * more).map((m) => ({ t: "word", text: m.name, big: true })),
        ...ideas.filter((i) => i.title).slice(0, 6 * more).map((i) => ({ t: "word", text: i.title, italic: true })),
        ...share.now.filter((n) => n.title).map((n) => ({ t: "word", text: n.title, small: n.label }))] : []),
      ...(on.includes("pictures") ? [
        ...shuffle(collection.filter((w) => w.thumb && w.kind !== "grid")).slice(0, 18 * more).map((w) => ({ t: "pic", src: w.thumb })),
        ...share.posts.filter((p) => p.img).slice(0, 6).map((p) => ({ t: "pic", src: p.img })),
        ...shuffle(sheets.filter((x) => x.format === "post" && x.thumb)).slice(0, 4 * more).map((x) => ({ t: "pic", src: x.thumb })),
        // your archive: finished artworks, cropped
        ...(await Promise.all(shuffle(art).slice(0, 8 * more).map(async (a) => (await artUrl(a).catch(() => "")) || a.pixel))).filter(Boolean).map((src) => ({ t: "pic", src }))] : []),
      // your grids: the ones you saved as pictures, and the rest drawn small
      ...(on.includes("grids") ? shuffle([...savedGrids.map((w) => w.thumb),
        ...pieces.filter((p) => !savedGrids.some((w) => w.id === "gr-" + p.id) && p.cells.some(Boolean)).map((p) => gridThumb(p))]).slice(0, 8 * more).map((src) => ({ t: "pic", src })) : []),
      ...(on.includes("colors") ? shuffle(colors).slice(0, 14 * more).map((c) => ({ t: "color", hex: c.hex })) : []),
      // your collection: the pixel versions, tiny, like little icons
      ...(on.includes("collection") ? shuffle(things.filter((x) => x.pixel)).slice(0, 24 * more).map((x) => ({ t: "thing", src: x.pixel })) : [])
    ];
    if (on.includes("pictures") && items.filter((x) => x.t === "pic").length < 8) {      // not many pictures yet: real photographs of rocks hold the places
      const rocks = shuffle(await natureFor("rocks").catch(() => [])).slice(0, 10);
      rocks.forEach((w) => items.push({ t: "pic", src: w.thumb, rock: true }));
    }
    if (!box.isConnected) return;
    const list = shuffle(items);
    const n = list.length;
    box.innerHTML = list.map((x) => x.t === "thing" ? `<span class="rm-cl thing"><img src="${esc(x.src)}" alt=""></span>`
      : x.t === "pic" ? `<span class="rm-cl pic${x.rock ? " rock" : ""}"><img src="${esc(x.src)}" alt="" referrerpolicy="no-referrer"></span>`
      : x.t === "color" ? `<span class="rm-cl color" style="background:${esc(x.hex)}"></span>`
      : `<span class="rm-cl word${x.big ? " big" : ""}${x.italic ? " it" : ""}">${esc(x.text)}${x.small ? `<i>${esc(x.small)}</i>` : ""}</span>`).join("");
    const els = [...box.children];
    // each thing gets a place on an egg-shaped cloud (spread evenly, like seeds in a sunflower)
    const pts = els.map((el, k) => {
      const y = 1 - (k + 0.5) / n * 2, r = Math.sqrt(1 - y * y), th = k * 2.39996;
      return { el, y, r, th, bob: Math.random() * 6.28, sp: 0.6 + Math.random() * 0.8 };
    });
    let t0 = performance.now();
    const frame = (now) => {
      if (!box.isConnected) return;                            // left the home page: stop
      const W = box.clientWidth, H = box.clientHeight, t = (now - t0) / 1000, spin = t * 0.07;
      pts.forEach((p) => {
        const a = p.th + spin, z = p.r * Math.sin(a);           // z: -1 at the back, 1 at the front
        const x = W / 2 + p.r * Math.cos(a) * W * 0.42;
        const y = H / 2 + p.y * H * 0.36 + Math.sin(t * p.sp + p.bob) * 8;
        const k = (z + 1) / 2;                                  // 0 back … 1 front
        p.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) scale(${(0.45 + 0.7 * k).toFixed(3)})`;
        p.el.style.opacity = (0.18 + 0.82 * k).toFixed(3);
        p.el.style.zIndex = Math.round(k * 100);
        p.el.style.filter = k < 0.4 ? `blur(${((0.4 - k) * 4).toFixed(1)}px)` : "none";
      });
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  /* WHAT VISITORS SEE: only the cloud, with your pictures, collection, grids and colors (no words, no menu).
     Your device sends a copy of just those to the site (publishCloud) whenever they change;
     nothing else from your room goes public, and your save code never does. */
  async function showPublic() {
    const v = $("rm-view");
    v.innerHTML = `<div class="rm-cloud" id="rm-cloud" aria-hidden="true"></div>`;
    let pub = {};
    try { const r = await fetch("/api/public", { cache: "no-store" }); if (r.ok) pub = await r.json(); } catch (e) {}
    if ($("rm-cloud")) startCloud($("rm-cloud"), pub);
  }
  // small copies of your newest archive pieces (kept on this device so they're made once)
  async function artThumbs(n) {
    const kept = store.get("pubArt", {}), out = {}, list = [];
    for (const a of art.slice(-n)) {
      let u = kept[a.id];
      if (!u) {
        try {
          const b = await thingBlob(a.id, "c"); if (!b) continue;
          const im = await blobImage(b), k = Math.min(1, 240 / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement("canvas");
          cv.width = Math.max(1, Math.round(im.naturalWidth * k)); cv.height = Math.max(1, Math.round(im.naturalHeight * k));
          cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height); u = cv.toDataURL("image/jpeg", 0.75);
        } catch (e) { continue; }
      }
      out[a.id] = u; list.push(u);
    }
    store.set("pubArt", out);
    return list;
  }
  async function publishCloud() {
    if (tooFull) return;
    if (!share.code) return;
    try {
      const ok = (u) => typeof u === "string" && u && !/\/api\/|^blob:|^pic:/.test(u);     // never a link with your save code in it
      const last = (a, n) => a.filter(ok).slice(-n);
      const savedGrids = collection.filter((w) => w.kind === "grid" && w.thumb);
      const pub = {
        pictures: last([...collection.filter((w) => w.thumb && w.kind !== "grid").map((w) => w.thumb), ...share.posts.filter((p) => p.img).map((p) => p.img),
          ...sheets.filter((x) => x.format === "post" && x.thumb).map((x) => x.thumb)], 54),
        grids: last([...savedGrids.map((w) => w.thumb), ...pieces.filter((p) => !savedGrids.some((w) => w.id === "gr-" + p.id) && p.cells.some(Boolean)).map((p) => gridThumb(p))], 24),
        colors: colors.map((c) => c.hex).filter((h) => /^#[0-9a-f]{3,8}$/i.test(h)).slice(-42),
        collection: last(things.filter((x) => x.pixel).map((x) => x.pixel), 72),
        art: await artThumbs(24)
      };
      let text = JSON.stringify(pub);
      while (text.length > 3e6) {      // keep it small: drop the oldest of the biggest kind
        const k = ["pictures", "grids", "collection", "art"].sort((a, b) => JSON.stringify(pub[b]).length - JSON.stringify(pub[a]).length)[0];
        pub[k].shift(); text = JSON.stringify(pub);
      }
      let h = 0; for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
      if (store.get("pubHash", null) === h) return;
      const r = await fetch("/api/public/" + encodeURIComponent(share.code), { method: "PUT", headers: { "content-type": "application/json" }, body: text });
      if (r.ok) store.set("pubHash", h);
    } catch (e) { /* try again next time */ }
  }

  /* THE INTRO: three quick questions the first time someone opens the site.
     The answers start their room. Question 3 can be anything: change it here. */
  const QUIZ = [
    { key: "name", q: "what's your name?", ph: "your name" },
    { key: "artist", q: "who is your favorite artist?", ph: "an artist you love" },
    { key: "word", q: "what do you want to see?", ph: "one word is enough: moss, the grid, the ocean…" }
  ];

  function showQuiz(step = 0, ans = {}) {
    const v = $("rm-view");
    if (step === "code") {
      v.innerHTML = `<div class="rm-quiz">
        <p class="rm-why">your room is ready.</p>
        <h2>${esc(share.roomName)}</h2>
        <p>your save code:</p>
        <p class="rm-code">${esc(share.code)}</p>
        <p class="rm-why">everything you do here is saved under this code. write it down: type it on any browser to open your room there. keep it to yourself, it's the key.</p>
        <p class="rm-why" id="rm-cloudst">saving…</p>
        <button type="button" class="rm-btn" id="rm-enter">go in →</button></div>`;
      cloudSave();
      $("rm-enter").addEventListener("click", () => { location.hash = "#home"; showHome(); });
      return;
    }
    if (step === "load") {
      v.innerHTML = `<div class="rm-quiz"><p class="rm-why">open your room</p><h2>what's your save code?</h2>
        <form id="rm-qform"><input name="a" placeholder="name-abc123" autocomplete="off" required><button type="submit" class="rm-btn">open</button></form>
        <p class="rm-why" id="rm-qst"></p><button type="button" class="rm-why" id="rm-qback">← start a new room instead</button></div>`;
      $("rm-qform").a.focus();
      $("rm-qback").addEventListener("click", () => showQuiz(0));
      $("rm-qform").addEventListener("submit", async (e) => {
        e.preventDefault(); $("rm-qst").textContent = "looking…";
        try { await cloudLoad(e.target.a.value); showHome(); } catch (err) { $("rm-qst").textContent = err.message; }
      });
      return;
    }
    const Q = QUIZ[step];
    v.innerHTML = `<div class="rm-quiz">
      <p class="rm-why">${step + 1} / ${QUIZ.length}</p>
      <h2>${Q.q}</h2>
      <form id="rm-qform"><input name="a" placeholder="${esc(Q.ph)}" value="${esc(ans[Q.key] || "")}" autocomplete="off" required><button type="submit" class="rm-btn">${step < QUIZ.length - 1 ? "next" : "start"}</button></form>
      ${step === 0 ? `<p class="rm-why"><button type="button" class="rm-why" id="rm-qload">already have a room? enter your save code</button></p>` : `<button type="button" class="rm-why" id="rm-qback">← back</button>`}
    </div>`;
    const f = $("rm-qform");
    f.a.focus();
    if (step === 0) $("rm-qload").addEventListener("click", () => showQuiz("load"));
    else $("rm-qback").addEventListener("click", () => showQuiz(step - 1, ans));
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      ans[Q.key] = f.a.value.trim();
      if (step < QUIZ.length - 1) return showQuiz(step + 1, ans);
      share.roomName = ans.name.replace(/'s room$/i, "") + "'s room";
      addArtist(ans.artist);
      addWords(ans.word);
      share.code = share.code || makeCode(ans.name);
      store.set("setup", true);
      saveAll();
      showQuiz("code");
    });
  }

  /* ============================================================
     1 · PURE ART: a feed of real work by your favorite artists
     (and a few recommended ones), plus the way out: official
     websites, foundations, wikipedia, galleries. Go explore.
     ============================================================ */

  async function officialLinks(name) {
    const key = "ol:" + plain(name);
    const c = cacheGet(key, 30);
    if (c) return c;
    const out = { site: "", wiki: "" };
    try {
      const hits = await wdSearch(name);
      const hit = hits.find((h) => ARTISTY.test(h.desc) && plain(h.label) === plain(name)) || hits.find((h) => ARTISTY.test(h.desc));
      if (hit) {
        const rows = await sparql(`SELECT ?site ?article WHERE {
          OPTIONAL { wd:${hit.id} wdt:P856 ?site . }
          OPTIONAL { ?article schema:about wd:${hit.id} ; schema:isPartOf <https://en.wikipedia.org/> . } } LIMIT 3`);
        rows.forEach((r) => { if (r.site && !out.site) out.site = r.site.value; if (r.article && !out.wiki) out.wiki = r.article.value; });
      }
    } catch (e) { return out; }
    cacheSet(key, out);
    return out;
  }

  async function pureFeedFor(name) {
    const cached = (cacheGet("works:" + plain(name), CACHE_DAYS) || {}).items || cacheGet("pf:" + plain(name), CACHE_DAYS);
    if (cached) return cached;
    try {
      const list = (await fromChicago(name, 60)).filter((w) => byArtist(name, w) && inRange(w));
      cacheSet("pf:" + plain(name), list);
      return list;
    } catch (e) { return []; }
  }

  /* ---------- PURE ART: your artists + their work, on one page ----------
     Type an artist at the top: they join your list, the feed fills with their
     real work, and the "you might love" names change to follow your list. */

  // suggestions from your whole list: hand-made links first, Wikidata after
  async function suggestionsFor(list, n) {
    const score = new Map();
    const bump = (name, pts, because) => {
      if (!name || isMine(name) || dismissed.some((d) => plain(d) === plain(name))) return;
      const k = plain(name), c = score.get(k) || { name, pts: 0, because: new Set() };
      c.pts += pts; c.because.add(because); score.set(k, c);
    };
    list.forEach((m) => curatedNear(m.name).forEach((x) => bump(x, 1.5, m.name)));
    const abouts = await Promise.all(list.map((m) => aboutArtist(m.name).catch(() => ({ by: [], on: [], peers: [] }))));
    list.forEach((m, i) => {
      abouts[i].by.forEach((x) => bump(x, 1, m.name));
      abouts[i].on.forEach((x) => bump(x, 1, m.name));
      (abouts[i].peers || []).forEach((x) => bump(x, 0.4, m.name));
    });
    // the more of your artists someone is near, the higher they go; a little shuffle keeps it fresh
    return shuffle([...score.values()]).sort((x, y) => (y.because.size + y.pts / 4) - (x.because.size + x.pts / 4)).slice(0, n);
  }

  /* ============================================================
     1 · IMAGES: real art and real photographs, all in one feed,
     from the words on your inspiration list. Type anything in the
     bar (an artist from any time, a place, a thing: agnes martin,
     alaska, tarot cards): it joins the list and the feed.
       artists  → their work in museum collections (made CUTOFF_YEAR or earlier)
       anything else → old museum objects of it + the best-rated real
                       photographs of it on Wikimedia Commons
     ============================================================ */

  const IMG_PAGE = 48;           // pictures at a time (a multiple of 3 and 2, so the rows come out even); "more" adds another 48
  let imgOff = new Set(store.get("imgOff", []));     // words you switched off in the feed
  let imgView = "feed", imgFirst = "";

  /* ANY PICTURE OF ANYTHING: people, places, objects, ideas.
     1. the pictures on the thing's own Wikipedia page (a person's portrait, a place, a book cover)
     2. all of Wikimedia Commons (millions of real, credited photos and scans)
     3. Openverse (openly licensed photos from Flickr and other sites)
     Every picture keeps its credit and a link back to where it came from. */
  const textOf = (html) => { const d = document.createElement("div"); d.innerHTML = html || ""; return d.textContent.trim(); };
  const okPicture = (title, ii) => ii && ii.thumburl && !/\.(svg|gif|tif|tiff|pdf|djvu|webm|ogv|ogg)$/i.test(title)
    && !/(logo|icon|symbol|flag of|signature|coat of arms|map of|locator|wiki letter|commons-|question book|edit-clear|ambox|crystal clear)/i.test(title)
    && (ii.width || 999) >= 200 && (ii.height || 999) >= 200;
  const commonsItem = (p, from) => {
    const ii = p.imageinfo[0], m = ii.extmetadata || {};
    return {
      id: "wm-" + (p.pageid || p.title), kind: "nature", museum: from,
      title: textOf(m.ObjectName && m.ObjectName.value) || p.title.replace(/^File:/, "").replace(/\.[a-z]+$/i, "").replace(/_/g, " "),
      artist: (textOf(m.Artist && m.Artist.value).slice(0, 80) || "unknown"),
      date: textOf(m.DateTimeOriginal && m.DateTimeOriginal.value).slice(0, 10),
      medium: m.LicenseShortName ? textOf(m.LicenseShortName.value) : "",
      thumb: ii.thumburl, img: ii.thumburl.replace(/\/600px-/, "/1600px-"),
      ratio: ii.thumbwidth && ii.thumbheight ? ii.thumbwidth / ii.thumbheight : null,
      url: ii.descriptionurl
    };
  };
  const II = "prop=imageinfo&iiprop=url|extmetadata|size&iiurlwidth=600&iiextmetadatafilter=Artist|LicenseShortName|DateTimeOriginal|ObjectName";
  async function fromWikipediaPage(q) {
    // find the right page (spelling and accents don't have to be exact: "anais nin" finds "Anaïs Nin")
    const o = await getJSON(`https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=1&namespace=0&format=json&origin=*`);
    const title = o[1] && o[1][0];
    if (!title) return [];
    const j = await getJSON(`https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=images&gimlimit=40&titles=${encodeURIComponent(title)}&${II}`);
    const pages = Object.values((j.query && j.query.pages) || {}).filter((p) => okPicture(p.title, p.imageinfo && p.imageinfo[0]));
    // the page's main picture first
    let lead = "";
    try { const pi = await getJSON(`https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&prop=pageimages&piprop=name&titles=${encodeURIComponent(title)}`); lead = (Object.values(pi.query.pages)[0] || {}).pageimage || ""; } catch (e) {}
    pages.sort((a, b) => (b.title.replace(/^File:/, "").replace(/ /g, "_") === lead) - (a.title.replace(/^File:/, "").replace(/ /g, "_") === lead));
    return pages.map((p) => commonsItem(p, "Wikipedia: " + title));
  }
  async function fromCommons(q) {
    const j = await getJSON(`https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=40&gsrsearch=${encodeURIComponent(q + " filetype:bitmap")}&${II}`);
    return Object.values((j.query && j.query.pages) || {}).sort((a, b) => (a.index || 0) - (b.index || 0))
      .filter((p) => okPicture(p.title, p.imageinfo && p.imageinfo[0])).map((p) => commonsItem(p, "Wikimedia Commons"));
  }
  async function fromOpenverse(q) {
    const j = await getJSON(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=40&mature=false`);
    return (j.results || []).filter((r) => r.thumbnail || r.url).map((r) => ({
      id: "ov-" + r.id, kind: "nature", museum: r.source ? r.source.replace(/_/g, " ") : "Openverse",
      title: r.title || q, artist: r.creator || "unknown", medium: r.license ? ("CC " + r.license).toUpperCase().replace("CC CC", "CC") : "",
      thumb: r.thumbnail || r.url, img: r.url || r.thumbnail, url: r.foreign_landing_url || r.url,
      ratio: r.width && r.height ? r.width / r.height : null
    }));
  }
  async function webFor(word) {
    const key = "web:" + plain(word);
    const c = cacheGet(key, CACHE_DAYS);
    if (c) return c;
    const [wp, cm, ov] = await Promise.all([fromWikipediaPage(word).catch(() => []), fromCommons(word).catch(() => []), fromOpenverse(word).catch(() => [])]);
    const seen = new Set(), list = [];
    // the page's own pictures first, then the rest mixed
    wp.forEach((x) => { if (!seen.has(x.thumb)) { seen.add(x.thumb); list.push({ ...x, top: true }); } });
    const mix = [cm, ov];
    while (mix.some((m) => m.length)) mix.forEach((m) => { const x = m.shift(); if (x && !seen.has(x.thumb)) { seen.add(x.thumb); list.push(x); } });
    if (list.length) cacheSet(key, list.slice(0, 70));
    return list.slice(0, 70);
  }

  async function picturesFor(w) {
    const word = w.label;
    const tag = (list) => list.filter((x) => x.thumb).map((x) => ({ ...x, word }));
    if (w.type === "artists" || isMine(word)) {
      const [art, web] = await Promise.all([pureFeedFor(word).catch(() => []), webFor(word).catch(() => [])]);
      if (art.some((x) => x.thumb)) return tag(web.filter((x) => x.top)).concat(tag(art), tag(web.filter((x) => !x.top)));
    }
    const key = "kw:" + plain(word);
    let museum = cacheGet(key, CACHE_DAYS);
    if (!museum) {
      const [a, c] = await Promise.all([fromChicago(word, 40).catch(() => []), fromCleveland(word).catch(() => [])]);
      museum = a.concat(c).filter((x) => x.thumb && inRange(x)).slice(0, 40);
      if (museum.length) cacheSet(key, museum);
    }
    const [photos, web] = await Promise.all([natureFor(word).catch(() => []), webFor(word).catch(() => [])]);
    // the thing itself first (its own page's pictures), then everything else
    return tag(web.filter((x) => x.top)).concat(tag(web.filter((x) => !x.top)), tag(museum), tag(photos));
  }

  async function showImages() {
    const v = $("rm-view");
    const words = palace.words.slice().reverse();
    const saved = collection.filter((w) => w.img || w.thumb).slice().reverse();
    v.innerHTML = `
      <div id="rm-imgbar" class="g-barbox"></div>
      <div class="g-row">
        <span class="g-tabs"><button type="button" data-view="feed" class="${imgView === "feed" ? "on" : ""}">feed</button><button type="button" data-view="saved" class="${imgView === "saved" ? "on" : ""}">saved${saved.length ? ` ${saved.length}` : ""}</button></span>
        ${imgView === "feed" ? `<button type="button" id="rm-ishuffle">shuffle</button><span class="rm-status" id="rm-ist">looking…</span>`
          : `<form id="rm-realadd" class="rm-row"><input name="src" placeholder="paste an image link" required><input name="title" placeholder="what is it"><button type="submit">+ save</button></form>`}
      </div>
      <div class="rm-grid four" id="rm-igrid">${imgView === "saved" ? (saved.map(tileHTML).join("") || `<p class="rm-empty">nothing saved yet: press + on any picture in the feed.</p>`) : `<div class="rm-loading">${"<i></i>".repeat(8)}</div>`}</div>`;

    const input = typingBar($("rm-imgbar"), { placeholder: "search", onPick: (name, item) => {
      let w = palace.words.find((x) => plain(x.label) === plain(name));
      if (!w) [w] = addWords(name);
      if (w && item && ARTISTY.test(item.desc)) { w.type = "artists"; placeWord(palace, w); addArtist(name); }
      if (w) { imgOff.delete(w.id); store.set("imgOff", [...imgOff]); imgFirst = w.id; }
      imgView = "feed"; saveAll(); showImages();
    } });
    if (window.innerWidth >= 760) input.focus();
    v.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => { imgView = b.dataset.view; showImages(); }));
    v.querySelectorAll("[data-w]").forEach((b) => b.addEventListener("click", () => {
      const id = b.dataset.w;
      imgOff.has(id) ? imgOff.delete(id) : imgOff.add(id); store.set("imgOff", [...imgOff]);
      if (!imgOff.has(id)) imgFirst = id;
      imgView = "feed"; showImages();
    }));
    if (imgView === "saved") {
      wireTiles($("rm-igrid"), saved);
      $("rm-realadd").addEventListener("submit", (e) => {
        e.preventDefault();
        const f = e.target, src = f.src.value.trim();
        let host = ""; try { host = new URL(src).hostname.replace(/^www\./, ""); } catch (err) { return; }
        collection.push({ id: "ln-" + uid(), kind: "nature", museum: host, title: f.title.value.trim() || "photo from " + host, artist: "found on " + host, thumb: src, img: src, url: src, tags: [], note: "", saved: today(), at: new Date().toISOString() });
        saveAll(); showImages();
      });
      return;
    }
    $("rm-ishuffle").addEventListener("click", () => { palace.words.forEach((w) => store.set("c:nat:" + plain(w.label), null)); imgFirst = ""; showImages(); });

    // up to 14 words at a time (shuffle for others); the word you just added goes first
    let on = shuffle(palace.words.filter((w) => !imgOff.has(w.id)));
    const first = on.find((w) => w.id === imgFirst);
    if (first) on = [first].concat(on.filter((w) => w !== first));
    on = on.slice(0, 14);
    const grid = $("rm-igrid");
    if (!on.length) { grid.innerHTML = `<p class="rm-empty">switch on a word above, or type a new one.</p>`; $("rm-ist").textContent = ""; return; }
    // pictures show up as each word comes back (instead of waiting for the slowest one):
    // a few from each word as it arrives, then the rest mixed in at the end
    let limit = IMG_PAGE;
    const shown = [], seen = new Set(), stay = () => $("rm-igrid") === grid && root.dataset.page === "images";
    const put = (items) => {
      items = items.filter((w) => !seen.has(w.id)).slice(0, Math.max(0, limit - shown.length));
      if (!items.length || !stay()) return;
      if (!shown.length) grid.innerHTML = "";
      items.forEach((w) => { seen.add(w.id); shown.push(w); });
      const tmp = document.createElement("div");
      tmp.innerHTML = items.map(tileHTML).join("");
      wireTiles(tmp, items);
      grid.append(...tmp.children);
      $("rm-ist").textContent = `${shown.length} pictures`;
    };
    const lists = await Promise.all(on.map((w, i) => picturesFor(w).catch(() => []).then((l) => {
      // the word you just searched: its own page's pictures stay first, and you get more of it
      l = w === first ? l.filter((x) => x.top).concat(shuffle(l.filter((x) => !x.top))) : shuffle(l);
      put(l.slice(0, w === first ? 24 : 4)); return l;
    })));
    if (!stay()) return;
    // everything left, mixed: fills up the first 48, the rest waits for "more"
    const pools = lists.map((l) => l.filter((w) => !seen.has(w.id)));
    const rest = [];
    while (pools.some((p) => p.length)) pools.forEach((p) => { if (p.length) rest.push(p.pop()); });
    put(rest.splice(0, limit - shown.length));
    const more = () => {
      let m = $("rm-imore");
      if (!rest.length) { if (m) m.remove(); return; }
      if (!m) { grid.insertAdjacentHTML("afterend", `<div class="g-row"><button type="button" id="rm-imore">more</button></div>`); m = $("rm-imore"); m.addEventListener("click", () => { limit += IMG_PAGE; put(rest.splice(0, IMG_PAGE)); more(); }); }
    };
    more();
    if (!shown.length && $("rm-ist")) $("rm-ist").textContent = "";
    if (!shown.length) grid.innerHTML = `<p class="rm-empty">nothing came back for these words. try another, or check your connection.</p>`;
  }

  /* ============================================================
     1 · LIBRARY: your PDFs, read two pages at a time.
     The PDFs are kept in this browser (IndexedDB, which holds big
     files), and online under your save code if you have one, so
     they follow your room to other computers. They are never on
     the public site.
     ============================================================ */

  let pdfjsLoading = null;
  function pdfjs() {
    return pdfjsLoading || (pdfjsLoading = import(new URL("vendor/pdfjs/pdf.min.mjs", location.href).href).then((m) => {
      m.GlobalWorkerOptions.workerSrc = new URL("vendor/pdfjs/pdf.worker.min.mjs", location.href).href;
      return m;
    }));
  }
  const openPdf = (bytes) => pdfjs().then((m) => m.getDocument({ data: bytes, standardFontDataUrl: new URL("vendor/pdfjs/standard_fonts/", location.href).href }).promise);

  // the shelf in this browser
  let shelfDb = null;
  function shelf() {
    return shelfDb || (shelfDb = new Promise((res, rej) => {
      const r = indexedDB.open("mind-palace-library", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("files");
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    }));
  }
  async function shelfDo(mode, fn) {
    const db = await shelf();
    return new Promise((res, rej) => { const q = fn(db.transaction("files", mode).objectStore("files")); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  }
  const shelfGet = (id) => shelfDo("readonly", (s) => s.get(id));
  const shelfPut = (id, blob) => shelfDo("readwrite", (s) => s.put(blob, id));
  const shelfDel = (id) => shelfDo("readwrite", (s) => s.delete(id));

  const fileUrl = (id) => "/api/file/" + encodeURIComponent(share.code) + "/" + encodeURIComponent(id);
  async function cloudPutBook(b) {
    if (!share.code) return false;
    try {
      const blob = await shelfGet(b.id);
      if (!blob) return false;
      const r = await fetch(fileUrl(b.id), { method: "PUT", headers: { "content-type": "application/pdf" }, body: blob });
      if (r.ok) { b.cloud = true; saveAll(); }
      return r.ok;
    } catch (e) { return false; }
  }

  // the PDF's bytes: from this browser, or from your room online
  async function bookBlob(b) {
    let blob = await shelfGet(b.id).catch(() => null);
    if (!blob && share.code) {
      try {
        const r = await fetch(fileUrl(b.id), { cache: "no-store" });
        if (r.ok) { blob = await r.blob(); shelfPut(b.id, blob).catch(() => {}); }
      } catch (e) { /* offline */ }
    }
    return blob;
  }

  async function addBooks(files, status) {
    for (const f of files) {
      if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) { status(`${f.name} isn't a PDF`); continue; }
      status(`adding ${f.name}…`);
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const doc = await openPdf(bytes.slice());
        const meta = await doc.getMetadata().catch(() => ({ info: {} }));
        const info = meta.info || {};
        // a small picture of the first page for the shelf
        const pg = await doc.getPage(1);
        const vp0 = pg.getViewport({ scale: 1 });
        const vp = pg.getViewport({ scale: 260 / vp0.width });
        const cv = document.createElement("canvas");
        cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
        await pg.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
        const b = {
          id: uid(), title: String(info.Title || "").trim() || f.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " "),
          author: String(info.Author || "").trim(), pages: doc.numPages, size: f.size, added: today(), page: 1,
          thumb: cv.toDataURL("image/jpeg", 0.72), cloud: false
        };
        await shelfPut(b.id, new Blob([bytes], { type: "application/pdf" }));
        books.push(b); saveAll();
        doc.destroy();
        if (share.code) { status(`putting ${b.title} in your room online…`); await cloudPutBook(b); }
        status(`added ${b.title}`);
      } catch (e) {
        status(`couldn't open ${f.name}` + (e && e.name === "QuotaExceededError" ? ": this browser is out of room" : ""));
      }
    }
  }

  function showLibrary() {
    const v = $("rm-view");
    v.innerHTML = `
      <p class="rm-wide">your library. add a PDF and it stays with your room${share.code ? " (in this browser, and online under your save code)" : " (in this browser)"}. open one to read it two pages at a time.</p>
      <label class="rm-libdrop" id="rm-libdrop">
        <input type="file" id="rm-libfile" accept="application/pdf,.pdf" multiple hidden>
        <b>+ add a PDF</b> <span class="rm-why">or drop one here</span>
      </label>
      <p class="rm-status" id="rm-libst"></p>
      <div class="rm-books">${books.slice().reverse().map((b) => `
        <div class="rm-book" data-id="${b.id}">
          <a href="#read/${b.id}" class="rm-cover">${b.thumb ? `<img src="${b.thumb}" alt="">` : `<span class="rm-pencil"><i>${esc(b.title)}</i></span>`}</a>
          <a href="#read/${b.id}"><b>${esc(b.title)}</b></a>
          <span class="rm-why">${b.author ? esc(b.author) + " · " : ""}${b.pages} pages${b.page > 1 ? ` · on page ${b.page}` : ""}</span>
          <span class="rm-row"><button type="button" class="rm-del" data-ren="${b.id}">rename</button><button type="button" class="rm-del" data-del="${b.id}">delete</button></span>
        </div>`).join("") || `<p class="rm-empty">nothing on the shelf yet.</p>`}</div>`;

    const status = (t) => { const el = $("rm-libst"); if (el) el.textContent = t; };
    const add = async (files) => { await addBooks([...files], status); if (root.dataset.page === "library" && !location.hash.startsWith("#read/")) { const keep = $("rm-libst") && $("rm-libst").textContent; showLibrary(); status(keep); } };
    $("rm-libfile").addEventListener("change", (e) => add(e.target.files));
    const drop = $("rm-libdrop");
    ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
    ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, () => drop.classList.remove("over")));
    drop.addEventListener("drop", (e) => { e.preventDefault(); add(e.dataTransfer.files); });

    v.querySelectorAll("[data-del]").forEach((btn) => btn.addEventListener("click", async () => {
      if (!confirmTwice(btn)) return;
      const id = btn.dataset.del;
      books = books.filter((b) => b.id !== id); saveAll();
      await shelfDel(id).catch(() => {});
      if (share.code) fetch(fileUrl(id), { method: "DELETE" }).catch(() => {});
      showLibrary();
    }));
    v.querySelectorAll("[data-ren]").forEach((btn) => btn.addEventListener("click", () => {
      const b = books.find((x) => x.id === btn.dataset.ren);
      const card = btn.closest(".rm-book"), title = card.querySelector("b");
      title.outerHTML = `<input class="rm-rename" value="${esc(b.title)}">`;
      const inp = card.querySelector(".rm-rename"); inp.focus(); inp.select();
      const done = () => { b.title = inp.value.trim() || b.title; saveAll(); showLibrary(); };
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") done(); if (e.key === "Escape") showLibrary(); });
      inp.addEventListener("blur", done);
    }));

    // books added before you had a save code: put them online now, quietly
    if (share.code) books.filter((b) => !b.cloud).forEach((b) => cloudPutBook(b));
  }

  /* ---------- the reader: two pages side by side ---------- */

  const openDocs = new Map();       // books already opened this visit
  let readerKeys = null;

  async function showBook(id) {
    const v = $("rm-view");
    const b = books.find((x) => x.id === id);
    if (!b) { v.innerHTML = `<p class="rm-empty">that book isn't on your shelf. <a href="#library">back to the library</a></p>`; return; }
    const opts = store.get("readOpts", { cover: true, single: false, zoom: 1 });
    opts.zoom = Math.min(5, Math.max(1, opts.zoom || 1));
    v.innerHTML = `
      <div class="rm-reader">
        <div class="rm-rtop">
          <a href="#library">library</a>
          <span class="rm-rtitle"><b>${esc(b.title)}</b>${b.author ? ` <span class="rm-why">${esc(b.author)}</span>` : ""}</span>
          <span class="rm-rctl">
            <button type="button" id="rm-rprev" aria-label="back">‹</button>
            <span class="rm-why">page <input id="rm-rpage" value="${b.page || 1}" size="3" inputmode="numeric"> of ${b.pages}</span>
            <button type="button" id="rm-rnext" aria-label="forward">›</button>
            <button type="button" id="rm-rsingle" class="${opts.single ? "on" : ""}">one page</button>
            <button type="button" id="rm-rcover" class="${opts.cover ? "on" : ""}" title="the first page sits alone, like a cover, so pages pair up the way the book was printed">cover alone</button>
            <button type="button" data-z="-1" aria-label="zoom out">−</button><button type="button" data-z="0" id="rm-rfit">fit</button><button type="button" data-z="1" aria-label="zoom in">+</button>
          </span>
        </div>
        <div class="rm-spread" id="rm-spread"><p class="rm-status">opening…</p></div>
        <input type="range" class="rm-rbar" id="rm-rbar" min="1" max="${b.pages}" value="${b.page || 1}" aria-label="where you are in the book">
      </div>`;

    let doc = openDocs.get(id);
    if (!doc) {
      const blob = await bookBlob(b);
      if (!$("rm-spread")) return;
      if (!blob) { $("rm-spread").innerHTML = `<p class="rm-empty">this PDF isn't in this browser${share.code ? " or in your room online" : ""}. add it again on the <a href="#library">library</a> page.</p>`; return; }
      try { doc = await openPdf(new Uint8Array(await blob.arrayBuffer())); openDocs.set(id, doc); }
      catch (e) { $("rm-spread").innerHTML = `<p class="rm-empty">couldn't open this PDF.</p>`; return; }
    }
    if (location.hash !== "#read/" + id) return;

    const N = doc.numPages;
    const narrow = () => window.innerWidth < 760;
    // which pages sit together: [1], [2, 3], [4, 5] … (cover alone) or [1, 2], [3, 4] …
    const spreadOf = (p) => {
      if (opts.single || narrow()) return [p];
      const first = opts.cover ? (p === 1 ? 1 : p % 2 === 0 ? p : p - 1) : (p % 2 === 1 ? p : p - 1);
      return opts.cover && first === 1 ? [1] : [first, first + 1].filter((x) => x <= N);
    };
    let cur = Math.min(Math.max(1, b.page || 1), N);
    let tasks = [];
    const draw = async () => {
      const box = $("rm-spread");
      if (!box) return;
      const pages = spreadOf(cur);
      cur = pages[0];
      tasks.forEach((t) => { try { t.cancel(); } catch (e) {} });
      tasks = [];
      box.className = "rm-spread n" + pages.length + (opts.cover && pages[0] === 1 && pages.length === 1 && !opts.single && !narrow() ? " cover" : "");
      box.innerHTML = pages.map((n) => `<figure class="rm-pg" data-n="${n}"><canvas></canvas><figcaption>${n}</figcaption></figure>`).join("");
      const availH = Math.max(280, window.innerHeight - Math.max(0, box.getBoundingClientRect().top) - 84);
      const availW = (box.clientWidth - 2 * (pages.length - 1)) / (opts.cover && pages.length === 1 && !opts.single && !narrow() ? 2 : pages.length);
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      await Promise.all(pages.map(async (n, i) => {
        const page = await doc.getPage(n);
        const vp1 = page.getViewport({ scale: 1 });
        const scale = Math.min(availH / vp1.height, availW / vp1.width) * opts.zoom;
        const vp = page.getViewport({ scale: scale * dpr });
        const cv = box.querySelectorAll("canvas")[i];
        if (!cv) return;
        cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
        cv.style.width = Math.round(vp.width / dpr) + "px"; cv.style.height = Math.round(vp.height / dpr) + "px";
        const t = page.render({ canvasContext: cv.getContext("2d"), viewport: vp });
        tasks.push(t);
        try { await t.promise; } catch (e) { /* turned the page before it finished */ }
      }));
      $("rm-rpage").value = cur;
      $("rm-rbar").value = cur;
      if (b.page !== cur) { b.page = cur; saveAll(); }
      // read ahead: get the next pages ready
      spreadOf(Math.min(N, pages[pages.length - 1] + 1)).forEach((n) => doc.getPage(n).catch(() => {}));
    };
    const go = (p) => { p = Math.min(Math.max(1, p | 0), N); if (spreadOf(p)[0] === spreadOf(cur)[0] && p === cur) return; cur = p; draw(); };
    const next = () => { const s = spreadOf(cur); if (s[s.length - 1] < N) go(s[s.length - 1] + 1); };
    const prev = () => { const s = spreadOf(cur); if (s[0] > 1) go(spreadOf(s[0] - 1)[0]); };

    $("rm-rnext").addEventListener("click", next);
    $("rm-rprev").addEventListener("click", prev);
    $("rm-rpage").addEventListener("change", (e) => go(+e.target.value));
    $("rm-rbar").addEventListener("input", (e) => { $("rm-rpage").value = e.target.value; });
    $("rm-rbar").addEventListener("change", (e) => go(+e.target.value));
    $("rm-rsingle").addEventListener("click", (e) => { opts.single = !opts.single; e.target.classList.toggle("on", opts.single); store.set("readOpts", opts); draw(); });
    $("rm-rcover").addEventListener("click", (e) => { opts.cover = !opts.cover; e.target.classList.toggle("on", opts.cover); store.set("readOpts", opts); draw(); });
    // zoom: − fit +, ctrl + scroll (or pinch on a trackpad), two fingers on a phone.
    // Zoomed in, drag the page to look around. "fit" = the whole page fits on the screen.
    const spread = $("rm-spread");
    let zt = null;
    const zoomTo = (z, cx, cy) => {
      z = Math.min(5, Math.max(1, z));
      if (Math.abs(z - opts.zoom) < 0.001) return;
      // keep the spot under your finger / mouse where it is
      const r = spread.getBoundingClientRect();
      const px = cx == null ? r.width / 2 : cx - r.left, py = cy == null ? r.height / 2 : cy - r.top;
      const fx = (spread.scrollLeft + px) / opts.zoom, fy = (spread.scrollTop + py) / opts.zoom;
      const old = opts.zoom;
      opts.zoom = z; store.set("readOpts", opts);
      spread.querySelectorAll("canvas").forEach((cv) => {      // stretch now, redraw sharp in a moment
        cv.style.width = parseFloat(cv.style.width) * z / old + "px"; cv.style.height = parseFloat(cv.style.height) * z / old + "px";
      });
      spread.classList.toggle("zoomed", z > 1.01);
      spread.scrollLeft = fx * z - px; spread.scrollTop = fy * z - py;
      clearTimeout(zt); zt = setTimeout(() => { const sl = spread.scrollLeft, st = spread.scrollTop; draw().then(() => { spread.scrollLeft = sl; spread.scrollTop = st; }); }, 250);
    };
    v.querySelectorAll(".rm-rctl [data-z]").forEach((btn) => btn.addEventListener("click", () => {
      const d = +btn.dataset.z;
      if (!d) { opts.zoom = 1; store.set("readOpts", opts); spread.classList.remove("zoomed"); draw(); return; }
      zoomTo(opts.zoom * (d > 0 ? 1.25 : 0.8));
    }));
    spread.addEventListener("wheel", (e) => {
      if (!e.ctrlKey) return;                       // plain scrolling still scrolls
      e.preventDefault();
      zoomTo(opts.zoom * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
    }, { passive: false });
    // fingers and mouse: two fingers pinch, one finger / mouse drags when zoomed in
    const pts = new Map();
    let pinch = null, drag = null, moved = false;
    spread.addEventListener("pointerdown", (e) => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = false;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: opts.zoom };
      } else if (opts.zoom > 1.01) {
        drag = { x: e.clientX, y: e.clientY, sl: spread.scrollLeft, st: spread.scrollTop };
        spread.setPointerCapture(e.pointerId);
      }
    });
    spread.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()];
        zoomTo(pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2);
        moved = true;
      } else if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
        spread.scrollLeft = drag.sl - dx; spread.scrollTop = drag.st - dy;
      }
    });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) drag = null; };
    spread.addEventListener("pointerup", up); spread.addEventListener("pointercancel", up);
    spread.classList.toggle("zoomed", opts.zoom > 1.01);
    // click the left page to go back, the right page to go forward (only when the page fits)
    $("rm-spread").addEventListener("click", (e) => {
      if (moved || opts.zoom > 1.01) return;
      const fig = e.target.closest(".rm-pg");
      if (!fig) return;
      const r = fig.getBoundingClientRect();
      const pages = spreadOf(cur);
      if (pages.length === 2) (+fig.dataset.n === pages[0] ? prev : next)();
      else (e.clientX < r.left + r.width / 2 ? prev : next)();
    });
    if (readerKeys) document.removeEventListener("keydown", readerKeys);
    readerKeys = (e) => {
      if (!location.hash.startsWith("#read/")) { document.removeEventListener("keydown", readerKeys); readerKeys = null; return; }
      if (e.target.closest("input, textarea")) return;
      if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); next(); }
      if (e.key === "ArrowLeft") { e.preventDefault(); prev(); }
    };
    document.addEventListener("keydown", readerKeys);
    let rt;
    const onResize = () => { if (!location.hash.startsWith("#read/" + id)) return window.removeEventListener("resize", onResize); clearTimeout(rt); rt = setTimeout(draw, 150); };
    window.addEventListener("resize", onResize);
    draw();
  }

  /* ============================================================
     2 · COLOR PICKER: any picture you saved (or your own work).
     Click on it to pick a color; every color goes to the bank.
     ============================================================ */

  // the color picker's sources: art (museum art you saved + your own work), photos (real photographs you saved),
  // collection (your things, as their cut-out photos, not the pixel versions)
  const PICK_SRC = [["all", "all"], ["art", "art"], ["photos", "photos"], ["collection", "collection"]];
  let pickSrc = store.get("pickSrc", "all");
  async function thingsAsItems() {
    const out = [];
    for (const t of things) {
      const u = await cutUrl(t).catch(() => "");
      if (u) out.push({ id: "th-" + t.id, kind: "thing", title: t.title || "", artist: "", tags: t.tags || [], thumb: u, img: u, keepThumb: t.pixel });
    }
    return out;
  }
  async function showPicker() {
    const v = $("rm-view");
    const saved = collection.filter((w) => w.img || w.thumb).slice().reverse().concat(share.artist ? myWorkAsItems() : []);
    const mine = await thingsAsItems();
    if (root.dataset.page !== "picker") return;
    const all = saved.concat(mine);
    const inSrc = (w) => pickSrc === "all" || (pickSrc === "collection" ? w.kind === "thing" : pickSrc === "photos" ? w.kind === "nature" : w.kind !== "nature" && w.kind !== "thing");
    v.innerHTML = `
      <div class="g-row rm-pfilter">
        <input id="rm-pfind" placeholder="search" aria-label="search your saved pictures">
        <span class="rm-hues" id="rm-hues">${HUES.map(([k, label, c]) => `<button type="button" data-hue="${k}" class="${pickHue === k ? "on" : ""}" style="--c:${c}" title="${label}" aria-label="${label}"></button>`).join("")}</span>
        <span class="rm-why" id="rm-pcount"></span>
      </div>
      <div class="rm-pickwrap">
        <div class="rm-stage rm-fixed" id="rm-pstage"></div>
        <div class="rm-pside">
          <div class="g-row g-tabs rm-psrc">${PICK_SRC.map(([k, l]) => `<button type="button" data-src="${k}" class="${pickSrc === k ? "on" : ""}">${l}</button>`).join("")}</div>
          <div class="rm-minis open" id="rm-pminis"></div>
        </div>
      </div>
      <div class="rm-picked"><div class="g-row"><a href="#bank">color bank →</a></div><div class="rm-swatches" id="rm-recent"></div></div>
      <div class="rm-loupe" id="rm-loupe" hidden></div>`;
    const stage = $("rm-pstage"), minis = $("rm-pminis");
    let q = "", shownKey = "";
    const draw = () => {
      let list = all.filter(inSrc).filter((w) => !q || plain([w.title, w.artist, (w.tags || []).join(" "), w.tag].join(" ")).includes(plain(q)));
      // a color square is on: only pictures with a good amount of that color, the most of it first
      if (pickHue) list = list.filter((w) => (imgHues[w.id] || {})[pickHue] >= 0.08).sort((a, b) => imgHues[b.id][pickHue] - imgHues[a.id][pickHue]);
      const key = list.map((w) => w.id).join(",");
      const todo = all.filter((w) => !(w.id in imgHues)).length;
      $("rm-pcount").textContent = `${list.length}` + (pickHue && todo ? ` · sorting ${todo} more…` : "");
      if (key === shownKey) return;
      shownKey = key;
      minis.innerHTML = list.map((w, i) => `<button type="button" data-i="${i}" title="${esc(w.title || "")}" class="${w.kind === "thing" ? "thing" : ""}"><img src="${esc(w.thumb || w.img)}" alt="" loading="lazy" referrerpolicy="no-referrer"></button>`).join("");
      minis.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
        minis.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
        loadStage(stage, list[+b.dataset.i], sideOf(list[+b.dataset.i]));
      }));
      if (list.length) minis.querySelector("button").click();
      else stage.innerHTML = `<p class="rm-empty">${pickSrc === "collection" && !mine.length ? "nothing in your collection yet." : all.length ? "nothing matches." : "nothing saved yet: press + on pictures in images."}</p>`;
    };
    v.querySelectorAll("[data-src]").forEach((b) => b.addEventListener("click", () => {
      pickSrc = b.dataset.src; store.set("pickSrc", pickSrc);
      v.querySelectorAll("[data-src]").forEach((x) => x.classList.toggle("on", x.dataset.src === pickSrc));
      draw();
    }));
    $("rm-pfind").addEventListener("input", (e) => { q = e.target.value; draw(); });
    v.querySelectorAll("[data-hue]").forEach((b) => b.addEventListener("click", () => {
      pickHue = pickHue === b.dataset.hue ? "" : b.dataset.hue; store.set("pickHue", pickHue);
      v.querySelectorAll("[data-hue]").forEach((x) => x.classList.toggle("on", x.dataset.hue === pickHue));
      draw();
    }));
    draw();
    drawRecent();
    // look at the colors of every saved picture once (a few at a time, in the background)
    sortByColor(all, () => { if (root.dataset.page === "picker" && pickHue) draw(); else if ($("rm-pcount")) draw(); });
  }

  /* SORT BY COLOR: how much of each color is in each saved picture. Worked out
     once per picture (a tiny copy, 40 x 40) and kept, so it's quick next time. */
  const HUES = [["red", "red", "#c8372d"], ["orange", "orange", "#e07b2a"], ["yellow", "yellow", "#e8c43a"], ["green", "green", "#4f8a3c"],
    ["blue", "blue", "#2f5fb3"], ["purple", "purple", "#6d4a9b"], ["pink", "pink", "#e58fb0"], ["brown", "brown", "#7a5232"],
    ["light", "white / light", "#f3f1ea"], ["gray", "gray", "#8d8d8d"], ["dark", "black / dark", "#1e1e1e"]];
  let imgHues = store.get("imgHues", {});
  let pickHue = store.get("pickHue", "");
  let hueRun = null;
  function hueOf(r, g, b) {
    const { h, s, l } = hexToHsl(toHex(r, g, b));
    if (s < 0.14 || l < 0.08 || l > 0.94) return l > 0.75 ? "light" : l < 0.22 ? "dark" : "gray";
    if (l < 0.42 && s < 0.65 && h >= 10 && h < 50) return "brown";
    if (h < 12 || h >= 345) return "red";
    if (h < 42) return l > 0.7 ? "pink" : "orange";
    if (h < 68) return "yellow";
    if (h < 165) return "green";
    if (h < 255) return "blue";
    if (h < 290) return "purple";
    return "pink";
  }
  function hueMix(w) {
    return new Promise((done) => {
      const img = new Image();
      img.crossOrigin = "anonymous"; img.referrerPolicy = "no-referrer";
      const t = setTimeout(() => done(null), 12000);
      img.onload = () => {
        clearTimeout(t);
        try {
          const N = 40, cv = document.createElement("canvas"); cv.width = cv.height = N;
          const ctx = cv.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, N, N);
          const d = ctx.getImageData(0, 0, N, N).data, out = {};
          let seen = 0;
          for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; seen++; const k = hueOf(d[i], d[i + 1], d[i + 2]); out[k] = (out[k] || 0) + 1; }
          Object.keys(out).forEach((k) => { out[k] = Math.round(out[k] / Math.max(1, seen) * 100) / 100; });
          done(out);
        } catch (e) { done({}); }       // the museum doesn't let browsers read its colors
      };
      img.onerror = () => { clearTimeout(t); done({}); };
      img.src = w.thumb || w.img;
    });
  }
  function sortByColor(list, onSome) {
    const todo = list.filter((w) => !(w.id in imgHues));
    if (!todo.length || hueRun) return;
    hueRun = true;
    let i = 0, since = 0;
    const worker = async () => {
      while (i < todo.length) {
        const w = todo[i++];
        imgHues[w.id] = (await hueMix(w)) || {};
        if (++since >= 6) { since = 0; store.set("imgHues", imgHues); onSome(); }
      }
    };
    Promise.all([worker(), worker(), worker(), worker()]).then(() => { hueRun = null; store.set("imgHues", imgHues); onSome(); });
  }

  /* ============================================================
     3 · COLOR BANK: every color you picked, filling the whole
     page, no gaps. Click one for its pop-up.
     ============================================================ */

  function drawPals() {
    const box = $("rm-pals");
    if (!box) return;
    const making = palettes.find((p) => p.id === palState.edit);
    if (!making && palState.edit) { palState.edit = ""; }
    document.querySelectorAll("#rm-bank button").forEach((b) => b.classList.toggle("inpal", !!making && making.hexes.includes(b.dataset.hex)));
    $("rm-bank")?.classList.toggle("making", !!making);
    const sw = (p, edit) => `<div class="g-palsw${edit ? " edit" : ""}">${p.hexes.map((h, i) => `<button type="button" data-ph="${i}" style="background:${esc(h)}" title="${esc(h)}${edit ? " — click to take it out, drag to move it" : ""}"${edit ? ' draggable="true"' : ""}></button>`).join("") || (edit ? `<span class="rm-why">click colors in the bank to put them in.</span>` : "")}</div>`;
    box.innerHTML = `<div class="g-row g-palhead"><b>palettes</b><button type="button" id="rm-palnew">+ new palette</button></div>
      ${palettes.filter((p) => p !== making).slice().reverse().map((p) => `<div class="g-row g-pal" data-pal="${p.id}">
        <span class="g-palname">${esc(p.name || "palette")}</span>${sw(p)}
        <button type="button" data-pa="edit">change</button><button type="button" data-pa="copy">copy hex codes</button></div>`).join("") || (making ? "" : `<p class="rm-why">make a palette, then click colors in the bank to put them in.</p>`)}
      ${making ? `<div class="g-paledit" data-pal="${making.id}">
        <div class="g-row"><input id="rm-palname" value="${esc(making.name || "")}" placeholder="name it" aria-label="palette name"><span class="rm-why">click colors in the bank to put them in or take them out</span></div>
        <div class="g-row">${sw(making, true)}</div>
        <div class="g-row"><button type="button" id="rm-paldone" class="g-paldone">done</button><button type="button" id="rm-paldel" class="rm-why">delete palette</button></div>
      </div>` : ""}`;
    $("rm-palnew").addEventListener("click", () => {
      const p = { id: uid().replace(/[^a-z0-9]/g, ""), name: "palette " + (palettes.length + 1), hexes: [], updated: new Date().toISOString() };
      palettes.push(p); palState.edit = p.id; savePals(); drawPals();
      $("rm-palname")?.select();
    });
    box.querySelectorAll(".g-pal").forEach((row) => {
      const p = palettes.find((x) => x.id === row.dataset.pal);
      row.querySelector('[data-pa="edit"]').addEventListener("click", () => { palState.edit = p.id; savePals(); drawPals(); });
      row.querySelector('[data-pa="copy"]').addEventListener("click", (e) => { if (navigator.clipboard) navigator.clipboard.writeText(p.hexes.join(" ")); e.target.textContent = "copied"; setTimeout(() => { e.target.textContent = "copy hex codes"; }, 1000); });
      row.querySelectorAll("[data-ph]").forEach((b) => b.addEventListener("click", () => { if (navigator.clipboard) navigator.clipboard.writeText(b.title); }));
    });
    if (!making) return;
    $("rm-palname").addEventListener("input", (e) => { making.name = e.target.value; making.updated = new Date().toISOString(); savePals(); });
    $("rm-paldone").addEventListener("click", () => { palState.edit = ""; savePals(); drawPals(); });
    const del = $("rm-paldel");
    del.addEventListener("click", () => { if (!confirmTwice(del, "delete?")) return; palettes = palettes.filter((x) => x !== making); palState.edit = ""; savePals(); drawPals(); });
    let dragI = -1;
    box.querySelectorAll(".g-palsw.edit [data-ph]").forEach((b) => {
      const i = +b.dataset.ph;
      b.addEventListener("click", () => { making.hexes.splice(i, 1); making.updated = new Date().toISOString(); savePals(); drawPals(); });
      b.addEventListener("dragstart", () => { dragI = i; });
      b.addEventListener("dragover", (e) => e.preventDefault());
      b.addEventListener("drop", (e) => { e.preventDefault(); if (dragI < 0 || dragI === i) return; const [h] = making.hexes.splice(dragI, 1); making.hexes.splice(i, 0, h); dragI = -1; making.updated = new Date().toISOString(); savePals(); drawPals(); });
    });
  }

  function showBank() {
    const v = $("rm-view");
    // newest picked first (top left), or organized by hue. roll shuffles them for now only:
    // next time the page opens they're back to newest first.
    const sorted = bankOrder === "hue" ? byHue(colors) : newestFirst(colors);
    v.innerHTML = `
      <div class="rm-banktop g-row"><span class="rm-why">${colors.length}</span><button type="button" id="rm-roll" class="rm-dice" title="roll: move every color somewhere new">⚄ roll</button><button type="button" id="rm-hue" class="${bankOrder === "hue" ? "on" : ""}">by hue</button><button type="button" id="rm-move">move the colors around →</button></div>
      ${sorted.length
        ? `<div class="rm-bank" id="rm-bank">${sorted.map((c) => `<button type="button" data-id="${c.id}" data-hex="${esc(c.hex)}" style="background:${esc(c.hex)}" aria-label="${esc(c.hex)}"></button>`).join("")}</div>`
        : `<p class="rm-empty">the bank is empty. pick colors in <a href="#grids">grids</a>.</p>`}
      <div class="g-pals" id="rm-pals"></div>
      <div class="rm-hexchip" id="rm-hexchip" hidden></div>
      <div class="rm-pop" id="rm-pop" hidden></div>`;
    $("rm-move").addEventListener("click", openMachine);
    drawPals();
    $("rm-roll").addEventListener("click", () => { bankOrder = "new"; $("rm-hue").classList.remove("on"); rollBank(); });
    $("rm-hue").addEventListener("click", () => { bankOrder = bankOrder === "hue" ? "new" : "hue"; $("rm-hue").classList.toggle("on", bankOrder === "hue"); sortBank(bankOrder === "hue" ? byHue : newestFirst); });
    placeBank();
    const chip = $("rm-hexchip"), pop = $("rm-pop");
    v.querySelectorAll("#rm-bank button").forEach((b) => {
      b.addEventListener("mouseenter", () => { const r = b.getBoundingClientRect(); chip.textContent = b.dataset.hex; chip.style.left = r.left + r.width / 2 + "px"; chip.style.top = r.top - 4 + "px"; chip.hidden = false; });
      b.addEventListener("mouseleave", () => { chip.hidden = true; });
      b.addEventListener("click", () => {
        const c = colors.find((x) => x.id === b.dataset.id);
        const making = palettes.find((p) => p.id === palState.edit);
        if (making) {      // making a palette: the color goes in (or comes back out)
          making.hexes = making.hexes.includes(c.hex) ? making.hexes.filter((h) => h !== c.hex) : making.hexes.concat(c.hex);
          making.updated = new Date().toISOString(); savePals(); drawPals(); return;
        }
        const onTable = table.includes(c.hex);
        pop.innerHTML = `<button class="rm-x" type="button" aria-label="close">×</button>
          <div class="rm-popsw" style="background:${esc(c.hex)}"></div>
          <p><b>${esc(c.hex)}</b>${c.from && c.from.title ? `<br><span class="rm-why">from ${esc(c.from.title)}${c.from.artist ? ", " + esc(c.from.artist) : ""}</span>` : ""}</p>
          ${c.from && c.from.thumb ? `<img src="${esc(c.from.thumb)}" alt="" referrerpolicy="no-referrer">` : ""}
          <div class="rm-mbtns"><button type="button" data-a="copy">copy hex</button><button type="button" data-a="table">${onTable ? "on the table ✓" : "put on the table"}</button><button type="button" data-a="move">move the colors around →</button><button type="button" class="rm-del" data-a="del">delete</button></div>`;
        pop.hidden = false;
        pop.querySelector(".rm-x").addEventListener("click", () => { pop.hidden = true; });
        pop.querySelector('[data-a="copy"]').addEventListener("click", (e) => { if (navigator.clipboard) navigator.clipboard.writeText(c.hex); e.target.textContent = "copied"; });
        pop.querySelector('[data-a="table"]').addEventListener("click", (e) => { if (!table.includes(c.hex)) { table.push(c.hex); store.set("table", table); } e.target.textContent = "on the table ✓"; });
        pop.querySelector('[data-a="move"]').addEventListener("click", () => { pop.hidden = true; openMachine(); });
        const del = pop.querySelector('[data-a="del"]');
        del.addEventListener("click", () => { if (!confirmTwice(del)) return; colors = colors.filter((x) => x.id !== c.id); saveAll(); showBank(); });
      });
    });
  }

  // the bank always opens newest first; roll and by hue last until you leave the page
  let bankOrder = "new";
  // the order you picked them in, newest first
  // when a color was picked: picked again (at), else the time hidden in its id, else its day
  const pickedAt = (c) => {
    if (c.at) return +c.at;
    const fromId = parseInt(String(c.id || "").slice(0, 8), 36);
    if (fromId > 1.5e12 && fromId < 4e12) return fromId;
    return c.t ? new Date(c.t + "T12:00:00").getTime() || 0 : 0;
  };
  const newestFirst = (list) => {
    const when = new Map(colors.map((c, i) => [c.hex, [pickedAt(c), i]]));
    const w = (x) => when.get(x.hex) || [0, -1];
    return list.slice().sort((a, b) => { const A = w(a), B = w(b); return B[0] - A[0] || B[1] - A[1]; });
  };
  /* PALETTES: little sets of colors you pick out of the bank. They show up in
     pixel art and grids too. palState.edit = the one you're making right now. */
  let palettes = store.get("palettes", []);          // {id, name, hexes: [], updated}
  let palState = store.get("palState", { edit: "", pixel: "", grids: "" });
  const savePals = () => { store.set("palettes", palettes); store.set("palState", palState); cloudSoon(); };
  const palPick = (where, id) => `<select class="g-palpick" data-palfor="${where}" aria-label="palette"><option value="">${palettes.length ? "palettes…" : "no palettes yet"}</option>${palettes.map((p) => `<option value="${p.id}"${p.id === id ? " selected" : ""}>${esc(p.name || "palette")}</option>`).join("")}</select>`;
  // grays at the end, everything else around the color wheel, light to dark inside each hue
  const byHue = (list) => list.slice().sort((a, b) => { const A = hexToHsl(a.hex), B = hexToHsl(b.hex); return (A.s < 0.1) - (B.s < 0.1) || Math.round(A.h / 12) - Math.round(B.h / 12) || B.l - A.l; });
  // every square slides to its place in hue order
  function sortBank(how = byHue) {
    const box = $("rm-bank");
    if (!box) return;
    const kids = [...box.children];
    const before = new Map(kids.map((k) => [k, k.getBoundingClientRect()]));
    const order = how(kids.map((k) => ({ hex: k.dataset.hex, k })));
    order.forEach((o) => box.appendChild(o.k));
    kids.forEach((k) => {
      const a = before.get(k), b = k.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
      if (dx || dy) k.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 500 + Math.random() * 250, easing: "cubic-bezier(.2,.7,.2,1)" });
    });
  }
  // the bank sits right on the page's grid: one color per grid square. It stays where it
  // was (under the count + roll, right of the menu), nudged onto the nearest grid lines,
  // and holds still while the grid holds still. More colors than squares: it scrolls a whole row at a time.
  function placeBank() {
    const box = $("rm-bank");
    if (!box) return;
    // the squares are in the page now, on the paper's own grid (see .rm-bank in grid.css)
    if (!box.dataset.filled) {
      box.dataset.filled = "1";
      [...box.children].forEach((c, i) => c.style.setProperty("--d", Math.min(i * 6, 900) + "ms"));
      setTimeout(() => box.classList.add("filled"), 1400);
    }
  }
  function placeBankOld() {
    const box = $("rm-bank"), top = document.querySelector(".rm-banktop"), view = $("rm-view");
    if (!box || !top || !view) return;
    const G = typeof GRID_SIZE === "number" ? GRID_SIZE : 28;
    window.scrollTo(0, 0);
    const x = Math.round(view.getBoundingClientRect().left / G) * G;
    const y = Math.ceil((top.getBoundingClientRect().bottom + 4) / G) * G;
    const cols = Math.max(1, Math.floor((window.innerWidth - x - G) / G));
    box.classList.add("on-grid");
    box.style.setProperty("--g", G + "px");
    box.style.setProperty("--x", x + "px");
    box.style.setProperty("--y", y + "px");
    box.style.setProperty("--cols", cols);
    // the colors fill in, one square at a time, like collecting them (only when the page opens)
    if (!box.dataset.filled) {
      box.dataset.filled = "1";
      [...box.children].forEach((c, i) => c.style.setProperty("--d", Math.min(i * 6, 900) + "ms"));
      setTimeout(() => box.classList.add("filled"), 1400);
    }
    // after scrolling, settle back onto the grid lines
    if (!box.dataset.snaps) {
      box.dataset.snaps = "1";
      let t;
      box.addEventListener("scroll", () => {
        clearTimeout(t);
        t = setTimeout(() => {
          const want = Math.round(box.scrollTop / G) * G;
          if (Math.abs(want - box.scrollTop) > 0.5) box.scrollTo({ top: want, behavior: "smooth" });
        }, 120);
      });
    }
  }
  window.addEventListener("resize", () => { if (root.dataset.page === "bank") placeBank(); });

  // the dice: every box slides to a new random place
  function rollBank() {
    const box = $("rm-bank");
    if (!box) return;
    const kids = [...box.children];
    const before = new Map(kids.map((k) => [k, k.getBoundingClientRect()]));
    shuffle(kids).forEach((k) => box.appendChild(k));
    kids.forEach((k) => {
      const a = before.get(k), b = k.getBoundingClientRect();
      const dx = a.left - b.left, dy = a.top - b.top;
      if (!dx && !dy) return;
      k.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 450 + Math.random() * 300, easing: "cubic-bezier(.2,.7,.2,1)" });
    });
    const d = $("rm-roll");
    if (d) { const faces = "⚀⚁⚂⚃⚄⚅"; d.textContent = faces[Math.floor(Math.random() * 6)] + " roll"; }
  }

  // the color machine, in a pop-up over the page (like a picture opening big)
  function openMachine() {
    let pop = $("rm-cpop");
    if (!pop) {
      pop = document.createElement("div");
      pop.id = "rm-cpop"; pop.className = "rm-cpop";
      pop.innerHTML = `<button type="button" class="rm-cpopx">close</button><div class="room rm-cpopbody" id="rm-cpopbody"></div>`;
      document.body.appendChild(pop);
      pop.querySelector(".rm-cpopx").addEventListener("click", closeMachine);
      pop.addEventListener("click", (e) => { if (e.target === pop) closeMachine(); });
    }
    pop.classList.add("show");
    document.body.classList.add("rm-noscroll");
    showColors();
  }
  function closeMachine() {
    const pop = $("rm-cpop");
    if (!pop || !pop.classList.contains("show")) return;
    pop.classList.remove("show");
    document.body.classList.remove("rm-noscroll");
    if (root.dataset.page === "bank") showBank();
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMachine(); });

  /* ============================================================
     3 · ORDER OF OPERATIONS: lists. Everything that has to
     happen before something is done, wishlists, anything.
     ============================================================ */

  function showOrder() {
    const v = $("rm-view");
    v.innerHTML = `
      <p class="rm-intro">lists: what has to happen, in order, before something is done. wishlists. anything.</p>
      <button type="button" class="rm-btn" id="rm-newlist">+ new list</button>
      <div class="rm-lists">${lists.map((l) => {
        const done = l.items.filter((x) => x.done).length;
        return `<div class="rm-list" data-id="${l.id}">
          <input class="rm-ltitle" value="${esc(l.name)}" placeholder="name this list">
          <span class="rm-why">${l.items.length ? `${done} of ${l.items.length} done` : "empty"}</span>
          <ol>${l.items.map((it, k) => `<li class="${it.done ? "done" : ""}"><input type="checkbox" data-k="${k}"${it.done ? " checked" : ""}><input class="rm-ltext" data-k="${k}" value="${esc(it.t)}"><span class="rm-lbtns"><button type="button" data-up="${k}" title="move up">↑</button><button type="button" data-dn="${k}" title="move down">↓</button><button type="button" class="rm-del" data-x="${k}">×</button></span></li>`).join("")}</ol>
          <input class="rm-lnew" placeholder="+ add, press enter">
          <button type="button" class="rm-del rm-ldel">delete list</button>
        </div>`;
      }).join("")}</div>`;
    $("rm-newlist").addEventListener("click", () => { lists.unshift({ id: uid(), name: "", items: [] }); saveAll(); showOrder(); v.querySelector(".rm-ltitle").focus(); });
    v.querySelectorAll(".rm-list").forEach((card) => {
      const l = lists.find((x) => x.id === card.dataset.id);
      card.querySelector(".rm-ltitle").addEventListener("input", (e) => { l.name = e.target.value; saveAll(); });
      card.querySelectorAll('input[type="checkbox"]').forEach((b) => b.addEventListener("change", () => {
        l.items[+b.dataset.k].done = b.checked;
        if (b.checked) ideas.forEach((i) => { if (i.list === l.id) i.watered = Date.now(); });
        saveAll(); showOrder();
      }));
      card.querySelectorAll(".rm-ltext").forEach((b) => b.addEventListener("input", () => { l.items[+b.dataset.k].t = b.value; saveAll(); }));
      const swap = (a, b) => { if (b < 0 || b >= l.items.length) return; [l.items[a], l.items[b]] = [l.items[b], l.items[a]]; saveAll(); showOrder(); };
      card.querySelectorAll("[data-up]").forEach((b) => b.addEventListener("click", () => swap(+b.dataset.up, +b.dataset.up - 1)));
      card.querySelectorAll("[data-dn]").forEach((b) => b.addEventListener("click", () => swap(+b.dataset.dn, +b.dataset.dn + 1)));
      card.querySelectorAll("[data-x]").forEach((b) => b.addEventListener("click", () => { l.items.splice(+b.dataset.x, 1); saveAll(); showOrder(); }));
      card.querySelector(".rm-lnew").addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || !e.target.value.trim()) return;
        l.items.push({ id: uid(), t: e.target.value.trim(), done: false }); saveAll(); showOrder();
        const again = v.querySelector(`.rm-list[data-id="${l.id}"] .rm-lnew`); if (again) again.focus();
      });
      const del = card.querySelector(".rm-ldel");
      del.addEventListener("click", () => { if (!confirmTwice(del)) return; lists = lists.filter((x) => x.id !== l.id); ideas.forEach((i) => { if (i.list === l.id) i.list = ""; }); saveAll(); showOrder(); });
    });
  }

  // on an idea card: its connected list + colors
  function ideaLinks(i) {
    const l = i.list && lists.find((x) => x.id === i.list);
    const c = i.combo && combos.find((x) => x.id === i.combo);
    if (!l && !c) return "";
    return `<div class="rm-ilinked">${c ? `<span class="rm-istrip">${c.hexes.map((h) => `<i style="background:${esc(h)}"></i>`).join("")}</span>` : ""}
      ${l ? `<a href="#order">${esc(l.name || "list")}: ${l.items.filter((x) => x.done).length} of ${l.items.length} done →</a>` : ""}</div>`;
  }

  /* ============================================================
     4 · WHAT DID YOU MAKE: your room's name, what's inspiring
     you right now, and progress posts.
     ============================================================ */

  /* ============================================================
     THE BLOG: the heart of the site. Share what you're working on:
     pictures, words, what you're listening to / watching / reading,
     colors you've been collecting, and how an idea is growing.

     Pictures are kept like the library's PDFs: in this browser
     (IndexedDB holds a lot) and online under your save code, so
     they don't fill up the browser's small storage.
     ============================================================ */

  const NOW_KINDS = [["listening", "♪"], ["watching", "▶"], ["reading", "❏"], ["loving", "♥"], ["making", "✎"]];
  const picUrls = new Map();          // picture id → a URL the page can show

  async function savePic(file) {
    const blob = await new Promise((ok, no) => {
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        c.toBlob((b) => b ? ok(b) : no(new Error("no picture")), "image/jpeg", 0.86);
      };
      img.onerror = no;
      img.src = URL.createObjectURL(file);
    });
    const id = "p" + uid();
    await shelfPut(id, blob);
    picUrls.set(id, URL.createObjectURL(blob));
    if (share.code) fetch(fileUrl(id), { method: "PUT", headers: { "content-type": "image/jpeg" }, body: blob }).catch(() => {});
    return "pic:" + id;
  }
  // put the real pictures into every <img data-pic> on the page
  function showPics(box) {
    box.querySelectorAll("img[data-pic]").forEach(async (im) => {
      const id = im.dataset.pic;
      if (!picUrls.has(id)) {
        let blob = await shelfGet(id).catch(() => null);
        if (!blob && share.code) {
          try { const r = await fetch(fileUrl(id)); if (r.ok) { blob = await r.blob(); shelfPut(id, blob).catch(() => {}); } } catch (e) {}
        }
        if (!blob) { im.replaceWith(Object.assign(document.createElement("span"), { className: "rm-vblank" })); return; }
        picUrls.set(id, URL.createObjectURL(blob));
      }
      im.src = picUrls.get(id);
    });
  }
  const picsOf = (p) => p.images || (p.img ? [p.img] : []);
  const picTag = (src, i) => /^pic:/.test(src) ? `<img data-pic="${esc(src.slice(4))}" data-i="${i}" alt="">` : `<img src="${esc(src)}" data-i="${i}" alt="" referrerpolicy="no-referrer">`;
  const niceDate = (d) => { const t = new Date((d || "") + "T12:00"); return isNaN(t) ? esc(d || "") : t.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }).toLowerCase(); };

  // one post, the same on the blog and in the visitor's view
  function postHTML(p, editable) {
    const pics = picsOf(p);
    const idea = p.idea;
    return `<article class="rm-bpost" data-id="${esc(p.id)}">
      <header><span class="rm-why">${niceDate(p.date)}</span>${p.title ? `<h3>${esc(p.title)}</h3>` : ""}</header>
      ${pics.length ? `<div class="rm-bpics n${Math.min(pics.length, 4)}">${pics.map(picTag).join("")}</div>` : ""}
      ${p.text ? `<div class="rm-btext">${esc(p.text).split(/\n{2,}/).map((para) => `<p>${para.replace(/\n/g, "<br>")}</p>`).join("")}</div>` : ""}
      ${(p.now || []).filter((n) => n.title).length ? `<ul class="rm-bnow">${p.now.filter((n) => n.title).map((n) => { const k = NOW_KINDS.find((x) => x[0] === n.kind) || ["", "·"]; return `<li><span class="rm-nowicon">${k[1]}</span> <span class="rm-why">now ${esc(n.kind)}</span> ${esc(n.title)}</li>`; }).join("")}</ul>` : ""}
      ${(p.colors || []).length ? `<div class="rm-bcolors">${p.colors.map((h) => `<i style="background:${esc(h)}" title="${esc(h)}"></i>`).join("")}</div>` : ""}
      ${idea ? `<div class="rm-bidea"><pre class="rm-plant">${idea.art || ""}</pre><div><span class="rm-why">working on</span><br><b>${esc(idea.title || "an idea")}</b><br><span class="rm-why">${esc(idea.line || "")}</span></div></div>` : ""}
      ${editable ? `<footer><button type="button" class="rm-del" data-edit="${esc(p.id)}">edit</button><button type="button" class="rm-del" data-pdel="${esc(p.id)}">delete</button></footer>` : ""}
    </article>`;
  }
  function wirePosts(box, list) {
    showPics(box);
    // click a picture: see it big (arrows go through that post's pictures)
    box.querySelectorAll(".rm-bpics").forEach((g) => g.addEventListener("click", (e) => {
      const im = e.target.closest("img"); if (!im || typeof openLightbox !== "function") return;
      const p = list.find((x) => x.id === g.closest(".rm-bpost").dataset.id);
      const imgs = [...g.querySelectorAll("img")];
      openLightbox(imgs.map((x) => ({ file: x.src, title: p.title || niceDate(p.date), tagList: [] })), +im.dataset.i);
    }));
  }

  // what you're writing right now (kept if you leave the page)
  let draft = store.get("blogDraft", null);
  const newDraft = () => ({ id: "", title: "", text: "", images: [], now: [], colors: [], ideaId: "" });

  function showBlog() {
    const v = $("rm-view");
    const fromIdea = store.get("postDraft", null);
    if (!draft) draft = newDraft();
    if (fromIdea) { draft.title = draft.title || fromIdea.title; draft.text = draft.text || fromIdea.text; draft.ideaId = fromIdea.ideaId || draft.ideaId; store.set("postDraft", null); }
    const posts = share.posts.slice().sort((a, b) => (b.date || "").localeCompare(a.date || "") || share.posts.indexOf(b) - share.posts.indexOf(a));
    const lastNow = Object.fromEntries((share.now || []).map((n) => [String(n.label || "").replace(/^now\s+/, ""), n.title]));
    const bank = [...new Set(colors.slice().reverse().map((c) => c.hex))].slice(0, 40);
    v.innerHTML = `
      <div class="rm-blog">
        <div class="rm-bhead"><h1>${esc(share.roomName || "my room")}</h1><span class="rm-why">studio blog · ${posts.length} post${posts.length === 1 ? "" : "s"} · <a href="#visit">as a visitor sees it →</a></span></div>

        <form class="rm-compose" id="rm-compose" autocomplete="off">
          <input name="title" placeholder="title (or don't)" value="${esc(draft.title)}">
          <textarea name="text" rows="4" placeholder="what's happening in the studio?">${esc(draft.text)}</textarea>
          <div class="rm-cpics" id="rm-cpics">${draft.images.map((src, i) => `<span class="rm-cpic">${picTag(src, i)}<button type="button" data-unpic="${i}" aria-label="take out">×</button></span>`).join("")}
            <label class="rm-cadd" title="add pictures (or drop them here, or paste)">+<input type="file" id="rm-cfile" accept="image/*" multiple hidden></label></div>
          <div class="rm-cnow">${draft.now.map((n, i) => { const k = NOW_KINDS.find((x) => x[0] === n.kind); return `<label class="rm-cnowrow"><span class="rm-nowicon">${k ? k[1] : "·"}</span> now ${esc(n.kind)} <input data-now="${i}" value="${esc(n.title)}" placeholder="${esc(lastNow[n.kind] || "")}"><button type="button" class="rm-del" data-unnow="${i}">×</button></label>`; }).join("")}</div>
          ${draft.showColors ? `<div class="rm-cbank">${bank.length ? bank.map((h) => `<button type="button" data-hex="${esc(h)}" style="--c:${esc(h)}" class="${draft.colors.includes(h) ? "on" : ""}" title="${esc(h)}"></button>`).join("") : `<span class="rm-why">no colors yet: pick some in <a href="#grids">grids</a>.</span>`}</div>` : ""}
          ${draft.colors.length ? `<div class="rm-bcolors small">${draft.colors.map((h) => `<i style="background:${esc(h)}"></i>`).join("")}</div>` : ""}
          ${draft.showIdea || draft.ideaId ? `<select id="rm-cidea"><option value="">no idea attached</option>${ideas.filter((i) => !i.harvested || true).map((i) => `<option value="${i.id}"${draft.ideaId === i.id ? " selected" : ""}>${esc(i.title || "untitled idea")} · ${PLANT_NAMES[plantOf(i).stage]}</option>`).join("")}</select>` : ""}
          <div class="rm-cbar">
            <span class="rm-cadds">${NOW_KINDS.map(([k, icon]) => `<button type="button" data-addnow="${k}">${icon} ${k}</button>`).join("")}<button type="button" id="rm-ccolors" class="${draft.showColors ? "on" : ""}">■ colors</button><button type="button" id="rm-cideabtn" class="${draft.showIdea || draft.ideaId ? "on" : ""}">✿ an idea</button></span>
            <span class="rm-status" id="rm-cst"></span>
            ${draft.id ? `<button type="button" class="rm-del" id="rm-cancel">cancel edit</button>` : ""}
            <button type="submit" class="rm-btn">${draft.id ? "update" : "post"}</button>
          </div>
        </form>

        <div class="rm-bfeed" id="rm-bfeed">${posts.map((p) => postHTML(p, true)).join("") || `<p class="rm-empty">your first post goes here. a picture of the wall, what you're listening to, half a thought: it all counts.</p>`}</div>
      </div>`;

    const form = $("rm-compose"), st = $("rm-cst");
    const keep = () => store.set("blogDraft", draft);
    form.title.addEventListener("input", (e) => { draft.title = e.target.value; keep(); });
    form.text.addEventListener("input", (e) => { draft.text = e.target.value; keep(); e.target.style.height = "auto"; e.target.style.height = Math.max(96, e.target.scrollHeight + 2) + "px"; });
    showPics($("rm-cpics"));

    // pictures: the + button, dropping files anywhere on the box, or pasting
    const addFiles = async (files) => {
      const imgs = [...files].filter((f) => /^image\//.test(f.type));
      if (!imgs.length) return;
      st.textContent = `adding ${imgs.length} picture${imgs.length === 1 ? "" : "s"}…`;
      for (const f of imgs) { try { draft.images.push(await savePic(f)); } catch (e) { st.textContent = "a picture didn't open"; } }
      keep(); st.textContent = ""; showBlog();
    };
    $("rm-cfile").addEventListener("change", (e) => addFiles(e.target.files));
    ["dragenter", "dragover"].forEach((t) => form.addEventListener(t, (e) => { e.preventDefault(); form.classList.add("over"); }));
    ["dragleave", "drop"].forEach((t) => form.addEventListener(t, () => form.classList.remove("over")));
    form.addEventListener("drop", (e) => { e.preventDefault(); addFiles(e.dataTransfer.files); });
    form.addEventListener("paste", (e) => { const f = [...(e.clipboardData || {}).files || []]; if (f.length) { e.preventDefault(); addFiles(f); } });
    v.querySelectorAll("[data-unpic]").forEach((b) => b.addEventListener("click", () => { draft.images.splice(+b.dataset.unpic, 1); keep(); showBlog(); }));

    // now listening / watching / reading / loving / making
    v.querySelectorAll("[data-addnow]").forEach((b) => b.addEventListener("click", () => { draft.now.push({ kind: b.dataset.addnow, title: "" }); keep(); showBlog(); const all = v.querySelectorAll("[data-now]"); const last = $("rm-view").querySelectorAll("[data-now]"); if (last.length) last[last.length - 1].focus(); }));
    v.querySelectorAll("[data-now]").forEach((inp) => inp.addEventListener("input", () => { draft.now[+inp.dataset.now].title = inp.value; keep(); }));
    v.querySelectorAll("[data-unnow]").forEach((b) => b.addEventListener("click", () => { draft.now.splice(+b.dataset.unnow, 1); keep(); showBlog(); }));

    // colors from the bank, and an idea from the idea board
    $("rm-ccolors").addEventListener("click", () => { draft.showColors = !draft.showColors; keep(); showBlog(); });
    v.querySelectorAll(".rm-cbank [data-hex]").forEach((b) => b.addEventListener("click", () => {
      const h = b.dataset.hex; draft.colors = draft.colors.includes(h) ? draft.colors.filter((x) => x !== h) : draft.colors.concat(h); keep(); showBlog();
    }));
    $("rm-cideabtn").addEventListener("click", () => { draft.showIdea = !(draft.showIdea || draft.ideaId); if (!draft.showIdea) draft.ideaId = ""; keep(); showBlog(); });
    if ($("rm-cidea")) $("rm-cidea").addEventListener("change", (e) => { draft.ideaId = e.target.value; keep(); });
    if ($("rm-cancel")) $("rm-cancel").addEventListener("click", () => { draft = newDraft(); keep(); showBlog(); });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = draft.text.trim(), title = draft.title.trim();
      const now = draft.now.map((n) => ({ kind: n.kind, title: n.title.trim() })).filter((n) => n.title);
      if (!text && !title && !draft.images.length && !now.length) { st.textContent = "write something or add a picture first"; return; }
      // an idea is saved as it looks today, so the post shows how far along it was
      const i = draft.ideaId && ideas.find((x) => x.id === draft.ideaId);
      const idea = i ? { id: i.id, title: i.title, art: plantHTML(i).replace(/^<pre[^>]*>|<\/pre>$/g, ""), line: (() => { const pl = plantOf(i); return PLANT_NAMES[pl.stage] + (pl.total ? ` · ${pl.done} of ${pl.total} steps` : ""); })() } : null;
      const old = draft.id && share.posts.find((p) => p.id === draft.id);
      const post = { id: draft.id || uid(), date: old ? old.date : today(), title, text, images: draft.images.slice(), now, colors: draft.colors.slice(), idea: idea || (old ? old.idea : null) };
      if (old) share.posts[share.posts.indexOf(old)] = post; else share.posts.push(post);
      // the newest "now" becomes your room's current now listening / watching…
      now.forEach((n) => { const k = "now " + n.kind, row = share.now.find((x) => x.label === k); if (row) row.title = n.title; else share.now.push({ label: k, title: n.title }); });
      if (i) i.watered = Date.now();
      saveAll();
      draft = newDraft(); keep(); showBlog();
    });

    const feed = $("rm-bfeed");
    wirePosts(feed, posts);
    feed.querySelectorAll("[data-pdel]").forEach((b) => b.addEventListener("click", () => {
      if (!confirmTwice(b)) return;
      const p = share.posts.find((x) => x.id === b.dataset.pdel);
      share.posts = share.posts.filter((x) => x !== p); saveAll();
      picsOf(p).filter((s) => /^pic:/.test(s)).forEach((s) => { shelfDel(s.slice(4)).catch(() => {}); if (share.code) fetch(fileUrl(s.slice(4)), { method: "DELETE" }).catch(() => {}); });
      showBlog();
    }));
    feed.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => {
      const p = share.posts.find((x) => x.id === b.dataset.edit);
      draft = { id: p.id, title: p.title || "", text: p.text || "", images: picsOf(p).slice(), now: (p.now || []).map((n) => ({ ...n })), colors: (p.colors || []).slice(), ideaId: p.idea ? p.idea.id : "" };
      keep(); showBlog(); window.scrollTo(0, 0);
    }));
  }

  function showShare() {
    const v = $("rm-view");
    v.innerHTML = `
      <div class="rm-profile">
        <input id="rm-rname" class="rm-roomtitle" value="${esc(share.roomName)}" placeholder="name your room" aria-label="your room's name">
        <div class="rm-savebox">
          ${share.code
            ? `<span class="rm-why">save code</span> <span class="rm-code small" title="type it on any browser to open your room there. keep it private.">${esc(share.code)}</span> <button type="button" id="rm-savenow">save now</button>`
            : `<button type="button" class="rm-btn" id="rm-makecode">make my save code</button> <span class="rm-why">so your room opens on any computer</span>`}
          <span class="rm-why" id="rm-cloudst">${esc(cloudState || (store.get("cloudAt", 0) ? "last saved " + new Date(store.get("cloudAt")).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).toLowerCase() : ""))}</span>
          <p class="rm-row rm-backrow rm-why"><button type="button" id="rm-dlback">download a backup</button> · <label class="rm-file">restore a backup<input type="file" id="rm-import" accept=".json" hidden></label> · <a href="#visit">see your room as a visitor →</a></p>
        </div>
        <p class="rm-why">write posts on your <a href="#blog">blog</a>.</p>
      </div>`;
    if ($("rm-savenow")) $("rm-savenow").addEventListener("click", () => { $("rm-cloudst").textContent = "saving…"; cloudSave(); });
    if ($("rm-makecode")) $("rm-makecode").addEventListener("click", () => { share.code = makeCode(share.roomName.replace(/'s room$/i, "")); store.set("setup", true); saveAll(); cloudSave(); showShare(); });
    $("rm-dlback").addEventListener("click", exportAll);
    $("rm-import").addEventListener("change", importAll);
    $("rm-rname").addEventListener("input", (e) => { share.roomName = e.target.value; saveAll(); });
    // the secret moved here: click your room's name three times for the instagram follower counts
    $("rm-rname").addEventListener("click", (e) => { if (e.detail === 3) openFollowers(); });
  }

  /* ---------- a visitor's view of a room (a preview: nobody else can see rooms yet) ----------
     The idea: a room is an archive of a studio practice. Posts in order, month by month,
     with the colors the person has been collecting. Their lists, plants and research stay private. */
  function showVisit() {
    const v = $("rm-view");
    const posts = share.posts.slice().sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    const months = [];
    posts.forEach((p) => { const m = (p.date || "").slice(0, 7); let g = months.find((x) => x.m === m); if (!g) months.push(g = { m, posts: [] }); g.posts.push(p); });
    const monthName = (m) => { const d = new Date(m + "-15T12:00"); return isNaN(d) ? "undated" : d.toLocaleString("en-US", { month: "long", year: "numeric" }).toLowerCase(); };
    const strip = colors.slice(-60).map((c) => c.hex);
    v.innerHTML = `
      <p class="rm-visitnote rm-why">a preview of your room the way a visitor would see it. nobody else can see it yet. <a href="#blog">← back to your blog</a></p>
      <div class="rm-visit">
        <h1 class="rm-vname">${esc(share.roomName || "my room")}</h1>
        <p class="rm-why">${posts.length} post${posts.length === 1 ? "" : "s"}${posts.length ? ` · since ${esc(monthName(posts[posts.length - 1].date.slice(0, 7)))}` : ""}</p>
        ${(share.now || []).filter((n) => n.title).length ? `<ul class="rm-bnow">${share.now.filter((n) => n.title).map((n) => { const kind = String(n.label || "").replace(/^now\s+/, ""); const k = NOW_KINDS.find((x) => x[0] === kind) || ["", "·"]; return `<li><span class="rm-nowicon">${k[1]}</span> <span class="rm-why">now ${esc(kind)}</span> ${esc(n.title)}</li>`; }).join("")}</ul>` : ""}
        ${strip.length ? `<div class="rm-vcolors" title="colors collected">${strip.map((h) => `<i style="background:${esc(h)}"></i>`).join("")}</div>` : ""}
        <div class="rm-archive" id="rm-archive">${months.map((g) => `
          <section><h4>${esc(monthName(g.m))}</h4>${g.posts.map((p) => postHTML(p, false)).join("")}</section>`).join("") || `<p class="rm-empty">no posts yet: a visitor would see an empty room. write one on your <a href="#blog">blog</a>.</p>`}</div>
      </div>`;
    if ($("rm-archive")) wirePosts($("rm-archive"), posts);
  }

  /* ============================================================
     THE GARDEN: every idea is a plant.
     A new idea is a seed. Connect it to a list on order of
     operations and every step you check off waters it and it
     grows: sprout, seedling, bud, flower, a big flower ready to
     harvest. Forget about it and it gets thirsty, then shrinks.
     ============================================================ */

  const PLANT_ART = [["           ", "           ", "           ", "           ", "           ", "     .     ", "~~~~~o~~~~~", ":.:.:.:.:.:"],
    ["           ", "           ", "           ", "           ", "     ,_    ", "     |     ", "~~~~~|~~~~~", ":.:.:.:.:.:"],
    ["           ", "           ", "           ", "   _\\ /_   ", "     |     ", "   \\_|     ", "~~~~~|~~~~~", ":.:.:.:.:.:"],
    ["           ", "     _     ", "    (o)    ", "   \\_|_/   ", "     |     ", "   \\_|_/   ", "~~~~~|~~~~~", ":.:.:.:.:.:"],
    ["           ", "   \\ ' /   ", "  -.(@).-  ", "   / | \\   ", "   \\_|_/   ", "     |     ", "~~~~~|~~~~~", ":.:.:.:.:.:"],
    ["  .-'-'-.  ", " ( (\\@/) ) ", "  '-.|.-'  ", "  \\\\_|_//  ", "   \\_|_/   ", "     |     ", "~~~~~|~~~~~", ":.:.:.:.:.:"],
    ["           ", "  @ @ @ @  ", "   \\\\|//   ", " ___\\|/___ ", " \\       / ", "  \\_____/  ", "           ", "           "]];
  // the rows that are flower (petals) at each stage
  const BLOOM_ROWS = [[], [], [], [1, 2], [1, 2], [0, 1, 2], []];
  // every flower gets its own colors (picked from the idea, so they stay the same)
  const PETALS = ["#e86fa0", "#f49ac1", "#f2c230", "#ef8a5a", "#b98ee6", "#ff6f91", "#f6d55c", "#e85d75"];
  const PLANT_COLORS = { g: "#6aa84f", s: "#4e8f3a", d: "#8b5e3c", e: "#5a3a1e", v: "#b5714a" };
  const PLANT_NAMES = ["seed", "sprout", "seedling", "bud", "flower", "ready to harvest", "harvested"];

  function plantOf(i) {
    const l = i.list && lists.find((x) => x.id === i.list);
    const total = l ? l.items.length : 0, done = l ? l.items.filter((x) => x.done).length : 0;
    const p = total ? done / total : 0;
    if (i.harvested) return { stage: 6, grown: 6, p: 1, done, total, days: 0, thirsty: false, wilting: false };
    const grown = !l ? 0 : p >= 1 ? 5 : p >= 0.75 ? 4 : p >= 0.5 ? 3 : p >= 0.2 ? 2 : 1;
    const last = i.watered || (i.planted ? new Date(i.planted + "T12:00").getTime() : Date.now());
    const days = Math.floor((Date.now() - last) / 864e5);
    // a plant you haven't worked on gets thirsty after 4 days, then shrinks a stage every week
    const shrink = grown === 5 || grown < 2 ? 0 : Math.max(0, Math.floor((days - 4) / 7) + (days >= 11 ? 1 : 0));
    const stage = Math.max(1, grown - shrink);
    return { stage: grown === 0 ? 0 : stage, grown, p, done, total, days, thirsty: grown > 0 && grown < 5 && days >= 4, wilting: stage < grown };
  }

  // the petal color: the one picked on the idea card, or one of the PETALS by default
  function petalOf(i) {
    if (i.color) return i.color;
    let h = 0; for (const ch of String(i.id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return PETALS[h % PETALS.length];
  }
  function centerFor(hex) {      // a center that shows up against the petals
    const { h, l } = hexToHsl(hex);
    return (h > 35 && h < 70 && l > 0.45) ? "#c0587e" : "#f2c230";
  }

  function plantHTML(i, size = "") {
    const pl = plantOf(i), st = pl.stage;
    const petal = petalOf(i), center = centerFor(petal);
    let h = 0; for (const ch of String(i.id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    let flowerN = 0;
    const kind = (li, ch) => {
      if (ch === " ") return "";
      if (st === 6) return ch === "@" ? (flowerN++ % 2 ? petal : PETALS[(h + flowerN * 3) % PETALS.length]) : li <= 2 ? PLANT_COLORS.s : PLANT_COLORS.v;
      if (li === 7) return ch === "o" ? PLANT_COLORS.e : PLANT_COLORS.d;
      if (li === 6) return ch === "~" ? PLANT_COLORS.g : ch === "o" ? PLANT_COLORS.e : PLANT_COLORS.s;
      if (BLOOM_ROWS[st].includes(li)) return ch === "@" ? center : ch === "|" ? PLANT_COLORS.s : petal;
      return PLANT_COLORS.s;
    };
    const art = PLANT_ART[st].map((line, li) => [...line].map((ch) => { const c = kind(li, ch); return c ? `<b style="color:${c}">${esc(ch)}</b>` : " "; }).join("")).join("\n");
    return `<pre class="rm-plant s${st}${pl.thirsty ? " thirsty" : ""} ${size}" aria-label="${PLANT_NAMES[st]}">${art}</pre>`;
  }

  function plantLine(i) {
    const pl = plantOf(i);
    if (pl.stage === 6) return `harvested ${esc(i.harvested)}`;
    if (!i.list) return `a seed. connect a list from <a href="#order">order of operations</a> and every step you check off waters it.`;
    const bar = "[" + "#".repeat(Math.round(pl.p * 10)) + "-".repeat(10 - Math.round(pl.p * 10)) + "]";
    return `${PLANT_NAMES[pl.stage]} <span class="rm-bar">${bar}</span> ${pl.done} of ${pl.total}`
      + (pl.thirsty ? ` · <span class="rm-late">thirsty: ${pl.days} days since you worked on it${pl.wilting ? ", it's shrinking" : ""}</span>` : "");
  }

  // the garden: in the left column under the menu, every flower exactly 2 x 2 grid squares,
  // lined up on the page's grid. Click a flower to go to its idea.
  const GARDEN_ON = false;   // the garden grows from the idea board, which is put away for now
  function drawGarden() {
    let g = $("rm-garden");
    if (!GARDEN_ON) { if (g) g.remove(); return; }
    const live = ideas.filter((i) => !i.harvested || i.harvested >= new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10));
    if (!live.length) { if (g) g.remove(); return; }
    if (!g) { g = document.createElement("div"); g.id = "rm-garden"; g.className = "rm-garden"; g.setAttribute("aria-label", "your garden"); document.body.appendChild(g); }
    g.innerHTML = live.map((i) => `<a href="#ideas" data-idea="${esc(i.id)}" class="rm-gplant" title="${esc(i.title || "untitled idea")} · ${PLANT_NAMES[plantOf(i).stage]}">${plantHTML(i, "plot")}</a>`).join("");
    g.querySelectorAll("[data-idea]").forEach((a) => a.addEventListener("click", () => { showIdea = a.dataset.idea; if (location.hash === "#ideas") showIdeas(); }));
    placeGarden();
  }
  let showIdea = "";
  function placeGarden() {
    const g = $("rm-garden"), nav = document.querySelector("#site-header nav");
    if (!g) return;
    const G = typeof GRID_SIZE === "number" ? GRID_SIZE : 28;
    if (window.innerWidth < 760 || !nav) { g.classList.remove("side"); return; }
    const r = nav.getBoundingClientRect();
    const top = Math.ceil((r.bottom + G / 2) / G) * G;
    const cols = Math.max(1, Math.floor((Math.min(r.right, window.innerWidth) - G) / (2 * G)));
    g.classList.add("side");
    g.style.setProperty("--g", G + "px");
    g.style.setProperty("--top", top + "px");
    g.style.setProperty("--cols", cols);
  }
  window.addEventListener("resize", placeGarden);

  /* ============================================================
     IDEAS (the idea board)
     ============================================================ */

  const IDEA_STATES = ["seed", "sketching", "making", "done"];

  // flower colors to choose from: the usual petals, plus the newest colors in your bank
  function flowerChoices() {
    const fromBank = [...new Set(colors.slice().reverse().map((c) => c.hex))].slice(0, 8);
    return [...new Set(PETALS.concat(fromBank))];
  }

  function showIdeas() {
    const v = $("rm-view");
    v.innerHTML = `
      <p class="rm-intro">one card per idea: a drawing, a website, anything. every idea starts as a seed. connect it to a list from <a href="#order">order of operations</a>: each step you check off waters it until it flowers. pin reference pictures from any picture's panel, and colors from the color bank.</p>
      <button type="button" class="rm-btn" id="rm-newidea">+ plant a new idea</button>
      <div class="rm-ideas">${ideas.slice().reverse().map((i) => {
        const pl = plantOf(i);
        return `
        <div class="rm-idea${pl.stage === 6 ? " harvested" : ""}" data-id="${i.id}">
          <div class="rm-ihead">${plantHTML(i)}<div>
            <input class="rm-ititle" value="${esc(i.title)}" placeholder="working title">
            <p class="rm-why rm-iline">${plantLine(i)}</p>
            ${pl.stage === 5 ? `<button type="button" class="rm-btn" data-harvest="1">harvest it</button>` : ""}
            ${pl.stage === 6 ? `<a href="#blog" data-postit="1">post it on your blog →</a>` : ""}
          </div></div>
          <div class="rm-states">${IDEA_STATES.map((s) => `<button type="button" data-s="${s}" class="${i.status === s ? "on" : ""}">${s}</button>`).join("")}</div>
          <div class="rm-icolors"><span class="rm-why">flower</span>${flowerChoices().map((h) => `<button type="button" data-petal="${esc(h)}" style="--c:${esc(h)}" class="${petalOf(i) === h ? "on" : ""}" title="${esc(h)}"></button>`).join("")}</div>
          <textarea class="rm-inotes" rows="4" placeholder="size, materials, colors, the feeling, what it's in conversation with…">${esc(i.notes)}</textarea>
          <div class="rm-ilinks">
            <select class="rm-ilist" aria-label="order of operations list"><option value="">connect a list…</option>${lists.map((l) => `<option value="${l.id}"${i.list === l.id ? " selected" : ""}>${esc(l.name || "untitled list")}</option>`).join("")}<option value="new">+ a new list for this idea</option></select>
            <select class="rm-icombo" aria-label="color combination"><option value="">connect colors…</option>${combos.map((c) => `<option value="${c.id}"${i.combo === c.id ? " selected" : ""}>${esc(c.name || "untitled colors")}</option>`).join("")}</select>
          </div>
          ${ideaLinks(i)}
          <div class="rm-refs">${i.refs.map((id) => { const w = savedWork(id); return w ? `<button type="button" class="rm-ref" data-ref="${esc(id)}" title="${esc(w.title)}, ${esc(w.artist)}">${w.thumb ? `<img src="${esc(w.thumb)}" alt="" referrerpolicy="no-referrer">` : `<span class="rm-pencil"></span>`}</button>` : ""; }).join("") || `<span class="rm-why">no references pinned yet</span>`}</div>
          <button type="button" class="rm-del" data-del="${i.id}">delete idea</button>
        </div>`; }).join("")}</div>`;

    $("rm-newidea").addEventListener("click", () => {
      ideas.push({ id: uid(), title: "", notes: "", status: "seed", refs: [], planted: today(), watered: Date.now() }); saveAll(); showIdeas();
      const first = v.querySelector(".rm-ititle"); if (first) first.focus();
    });
    v.querySelectorAll(".rm-idea").forEach((card) => {
      const i = ideas.find((x) => x.id === card.dataset.id);
      card.querySelector(".rm-ititle").addEventListener("input", (e) => { i.title = e.target.value; saveAll(); });
      card.querySelector(".rm-inotes").addEventListener("input", (e) => { i.notes = e.target.value; saveAll(); });
      card.querySelector(".rm-ilist").addEventListener("change", (e) => {
        if (e.target.value === "new") {
          const l = { id: uid(), name: i.title || "new idea", items: [] };
          lists.unshift(l); i.list = l.id; i.watered = Date.now(); saveAll(); location.hash = "#order"; return;
        }
        i.list = e.target.value; i.watered = Date.now(); saveAll(); showIdeas();
      });
      card.querySelector(".rm-icombo").addEventListener("change", (e) => { i.combo = e.target.value; saveAll(); showIdeas(); });
      card.querySelectorAll(".rm-states button").forEach((b) => b.addEventListener("click", () => {
        i.status = b.dataset.s; saveAll();
        card.querySelectorAll(".rm-states button").forEach((x) => x.classList.toggle("on", x === b));
      }));
      card.querySelectorAll("[data-petal]").forEach((b) => b.addEventListener("click", () => { i.color = b.dataset.petal; saveAll(); showIdeas(); }));
      const pi = card.querySelector("[data-postit]");
      if (pi) pi.addEventListener("click", () => { store.set("postDraft", { title: i.title || "", text: i.notes || "", ideaId: i.id }); });
      const hv = card.querySelector("[data-harvest]");
      if (hv) hv.addEventListener("click", () => { i.harvested = today(); i.status = "done"; saveAll(); showIdeas(); });
      card.querySelectorAll(".rm-ref").forEach((b) => b.addEventListener("click", () => openPanel(savedWork(b.dataset.ref))));
      const del = card.querySelector(".rm-del");
      del.addEventListener("click", () => {
        if (!confirmTwice(del)) return;
        ideas = ideas.filter((x) => x.id !== i.id); saveAll(); showIdeas();
      });
    });
    // came from a flower in the garden: go to its card
    if (showIdea) {
      const card = v.querySelector(`.rm-idea[data-id="${CSS.escape(showIdea)}"]`);
      showIdea = "";
      if (card) { card.scrollIntoView({ block: "center" }); card.classList.add("lit"); setTimeout(() => card.classList.remove("lit"), 1600); }
    }
  }

  /* (the progress tracker and notes pages are put away for now: their saved data
     (goals, notes) is still kept and still goes in backups.) */

  const IG_HANDLES = ["projectgallery", "triiinity.lester"];

  async function openFollowers() {
    let pop = $("rm-igpop");
    if (!pop) {
      pop = document.createElement("div");
      pop.id = "rm-igpop"; pop.className = "rm-igpop";
      document.body.appendChild(pop);
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") pop.hidden = true; });
    }
    const draw = (rows, note) => {
      pop.innerHTML = `<button type="button" class="rm-x" aria-label="close">×</button>
        ${rows.map((a) => `<div class="rm-igrow"><a href="https://instagram.com/${esc(a.handle)}" target="_blank" rel="noopener">@${esc(a.handle)}</a>
          <b>${a.followers != null ? Number(a.followers).toLocaleString("en-US") : a.loading ? "…" : "–"}</b>${a.followers != null ? `<span class="rm-why">followers</span>` : a.error ? `<span class="rm-why">${esc(a.error)}</span>` : ""}</div>`).join("")}
        <p class="rm-why">${note}</p>
        <button type="button" class="rm-why" id="rm-igagain">refresh</button>`;
      pop.hidden = false;
      pop.querySelector(".rm-x").addEventListener("click", () => { pop.hidden = true; });
      pop.querySelector("#rm-igagain").addEventListener("click", openFollowers);
    };
    draw(IG_HANDLES.map((h) => ({ handle: h, loading: true })), "checking…");
    try {
      const r = await fetch("/api/followers", { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      const t = new Date(j.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase();
      draw(j.accounts, j.accounts.some((a) => a.error) ? `as of ${t} · see INSTAGRAM-SETUP.md for the one-time setup` : `live, as of ${t}`);
    } catch (e) {
      draw(IG_HANDLES.map((h) => ({ handle: h, error: "not set up yet" })), "the follower counter works once the site is on Cloudflare with your instagram keys (INSTAGRAM-SETUP.md).");
    }
  }


  /* ============================================================
     DAYS: your own days (not the world's clock), for the trackers
     ============================================================ */
  const dayOf = (d) => { const x = new Date(d); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); };
  const lastDays = (n) => Array.from({ length: n }, (_, i) => dayOf(Date.now() - (n - 1 - i) * 864e5));
  const DAY_LETTER = ["s", "m", "t", "w", "t", "f", "s"];
  const letterOf = (d) => DAY_LETTER[new Date(d + "T12:00").getDay()];
  // how many day squares fit next to a name 7 squares wide (on a phone: a week)
  function dayCount() {
    const G = GRID_SIZE, w = $("rm-view").clientWidth;
    return Math.max(7, Math.min(28, Math.floor(w / G) - 10));
  }
  // one row of a tracker: name, a square per day, how many
  // every goal / habit gets its own color from your color bank: your grays first
  function rowColors() {
    const bank = [...new Set(colors.map((c) => c.hex))];
    const grays = (typeof bankGrays === "function" ? bankGrays().map((g) => g.hex) : []).filter((h) => hexToHsl(h).l < 0.82);
    return { grays, rest: byHue(bank.filter((h) => !grays.includes(h)).map((hex) => ({ hex }))).map((c) => c.hex) };
  }
  function giveColors(items, save) {
    const { grays, rest } = rowColors(), pool = grays.length ? grays : rest;
    let changed = false;
    items.forEach((it, i) => { if (!it.color && pool.length) { it.color = pool[(items.indexOf(it) * 3) % pool.length]; changed = true; } });
    if (changed) save();
  }
  function trackRows(items, days, opts) {
    const todayD = dayOf(Date.now());
    const head = `<div class="g-track g-trackhead"><span class="g-name"></span>${days.map((d) => `<span class="g-day${d === todayD ? " today" : ""}" title="${d}">${letterOf(d)}</span>`).join("")}<span class="g-n"></span><span class="g-x"></span></div>`;
    return head + items.map((it) => {
      const got = days.filter((d) => it.days && it.days[d]).length;
      return `<div class="g-track${it.done ? " done" : ""}" data-id="${it.id}" style="--c:${esc(it.color || "var(--tone-dark)")}">
        <button type="button" class="g-sw" data-sw="${it.id}" aria-label="color for ${esc(it.name)}" title="pick a color from your color bank"></button>
        <input class="g-name" value="${esc(it.name)}" aria-label="name" data-name="${it.id}">
        ${days.map((d) => `<button type="button" class="g-day${it.days && it.days[d] ? " on" : ""}${d === todayD ? " today" : ""}" data-day="${d}" aria-label="${esc(it.name)} ${d}"></button>`).join("")}
        <span class="g-n rm-why">${got}</span>
        ${opts.done ? `<button type="button" class="g-x" data-done="${it.id}" title="${it.done ? "not done yet" : "done!"}">${it.done ? "↺" : "✓"}</button>` : ""}
        <button type="button" class="g-x" data-del="${it.id}" aria-label="delete">×</button>
      </div>`;
    }).join("");
  }
  function wireTrack(box, items, save, redraw) {
    // the color square at the start of a row: pick another color from the bank
    box.querySelectorAll("[data-sw]").forEach((sw) => sw.addEventListener("click", (e) => {
      e.stopPropagation();
      const it = items.find((x) => x.id === sw.dataset.sw);
      document.querySelectorAll(".g-cpick").forEach((x) => x.remove());
      const { grays, rest } = rowColors();
      const all = grays.concat(rest).slice(0, 120);
      if (!all.length) { sw.title = "pick some colors in grids first"; return; }
      const pop = document.createElement("div");
      pop.className = "g-cpick";
      pop.innerHTML = all.map((h) => `<button type="button" data-h="${esc(h)}" style="background:${esc(h)}" class="${h === it.color ? "on" : ""}" aria-label="${esc(h)}"></button>`).join("")
        + `<div class="g-row g-cpickrow">${"done" in it || box.querySelector("[data-done]") ? `<button type="button" data-pdone>${it.done ? "not done yet" : "done ✓"}</button>` : ""}<button type="button" data-pdel class="rm-why">delete</button></div>`;
      sw.closest(".g-track").after(pop);
      const pd = pop.querySelector("[data-pdone]");
      if (pd) pd.addEventListener("click", () => { it.done = !it.done; save(); redraw(); });
      const px = pop.querySelector("[data-pdel]");
      px.addEventListener("click", () => { if (!confirmTwice(px, "delete?")) return; items.splice(items.indexOf(it), 1); save(); redraw(); });
      pop.querySelectorAll("[data-h]").forEach((b) => b.addEventListener("click", () => {
        it.color = b.dataset.h; save(); pop.remove();
        sw.closest(".g-track").style.setProperty("--c", it.color);
      }));
      setTimeout(() => document.addEventListener("click", function off(ev) { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener("click", off); } }), 0);
    }));
    box.style.setProperty("--days", box.querySelectorAll(".g-trackhead .g-day").length);
    if (!box.querySelector(".g-track[data-id]")) box.style.setProperty("--days", 0);
    box.querySelectorAll(".g-track[data-id]").forEach((row) => {
      const it = items.find((x) => x.id === row.dataset.id);
      row.querySelectorAll("[data-day]").forEach((b) => b.addEventListener("click", () => {
        it.days = it.days || {};
        if (it.days[b.dataset.day]) delete it.days[b.dataset.day]; else it.days[b.dataset.day] = true;
        b.classList.toggle("on", !!it.days[b.dataset.day]);
        row.querySelector(".g-n").textContent = [...row.querySelectorAll("[data-day]")].filter((x) => x.classList.contains("on")).length;
        save();
      }));
      row.querySelector("[data-name]").addEventListener("change", (e) => { it.name = e.target.value.trim() || it.name; save(); });
      const dn = row.querySelector("[data-done]");
      if (dn) dn.addEventListener("click", () => { it.done = !it.done; save(); redraw(); });
      const del = row.querySelector("[data-del]");
      del.addEventListener("click", () => { if (!confirmTwice(del, "×?")) return; items.splice(items.indexOf(it), 1); save(); redraw(); });
    });
  }
  // the little add bar: white, on the grid, the same on every page
  function addBar(box, placeholder, onAdd) {
    box.innerHTML = `<form class="g-bar" autocomplete="off"><input placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}"><button type="submit">add</button></form>`;
    const input = box.querySelector("input");
    box.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); const t = input.value.trim(); if (!t) return; input.value = ""; onAdd(t); });
    return input;
  }

  /* ============================================================
     GOALS: your goals, and a square for every day you worked on one
     (the old progress tracker's goals are here too)
     ============================================================ */
  function showGoals() {
    const v = $("rm-view");
    const live = goals.filter((g) => !g.done), done = goals.filter((g) => g.done);
    v.innerHTML = `<div id="rm-gbar"></div>
      <div class="g-trackbox" id="rm-glive"></div>
      ${done.length ? `<div class="g-row rm-why">done</div><div class="g-trackbox" id="rm-gdone"></div>` : ""}`;
    const input = addBar($("rm-gbar"), "add a goal", (t) => { goals.push({ id: uid(), name: t, start: dayOf(Date.now()), end: "", days: {} }); saveAll(); showGoals(); });
    if (window.innerWidth >= 760) input.focus();
    const days = lastDays(dayCount());
    giveColors(goals, saveAll);
    $("rm-glive").innerHTML = live.length ? trackRows(live, days, { done: true }) : "";
    wireTrack($("rm-glive"), goals, saveAll, showGoals);
    if (done.length) { $("rm-gdone").innerHTML = trackRows(done, days, { done: true }); wireTrack($("rm-gdone"), goals, saveAll, showGoals); }
  }

  /* ============================================================
     LOG: one-line thoughts, each with the time you wrote it
     (like a live blog). Newest on top, by day. Click a line to fix it.
     ============================================================ */
  let log = store.get("log", []);         // {id, at (ISO time), t}
  const saveLog = () => { store.set("log", log); cloudSoon(); };
  const logTime = (iso) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).toLowerCase().replace(/\s/g, "");
  function showLog() {
    const v = $("rm-view");
    let mode = store.get("logMode", "thought");
    v.innerHTML = `<div class="g-row g-tabs g-ltabs"><button type="button" data-lm="thought">thought</button><button type="button" data-lm="song">song</button></div>
      <form class="g-bar g-lbar" id="rm-lbar" autocomplete="off"><textarea rows="2" aria-label="log"></textarea><button type="submit">add</button><ul class="rm-suggest" hidden></ul></form>
      <div class="g-log" id="rm-log"></div>`;
    const form = $("rm-lbar"), input = form.querySelector("textarea"), sug = form.querySelector(".rm-suggest");
    let songs = [], active = -1, timer;
    const drawSug = () => {
      sug.hidden = !songs.length;
      sug.innerHTML = songs.map((x, i) => `<li class="g-lsug${i === active ? " on" : ""}" data-i="${i}">${x.art ? `<img src="${esc(x.art)}" alt="">` : ""}<b>${esc(x.t)}</b> <span>${esc(x.by)}</span></li>`).join("");
    };
    const setMode = (m) => {
      mode = m; store.set("logMode", m);
      v.querySelectorAll("[data-lm]").forEach((b) => b.classList.toggle("on", b.dataset.lm === m));
      input.placeholder = m === "song" ? "a song (title, artist, or both)" : "a thought";
      songs = []; drawSug();
    };
    const add = (x) => { log.push({ id: uid(), at: new Date().toISOString(), ...x }); saveLog(); input.value = ""; songs = []; drawSug(); draw(); };
    const submit = () => {
      if (mode === "song" && active >= 0) { add({ kind: "song", ...songs[active] }); return; }
      const t = input.value.replace(/\s+/g, " ").trim(); if (!t) return;
      add(mode === "song" ? { kind: "song", t, by: "" } : { t });
    };
    form.addEventListener("submit", (e) => { e.preventDefault(); submit(); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); return; }
      if (!songs.length) return;
      if (e.key === "ArrowDown") { active = (active + 1) % songs.length; drawSug(); e.preventDefault(); }
      if (e.key === "ArrowUp") { active = (active - 1 + songs.length) % songs.length; drawSug(); e.preventDefault(); }
      if (e.key === "Escape") { songs = []; drawSug(); }
    });
    // songs: look it up on Apple Music as you type, so it comes with its cover and a link
    input.addEventListener("input", () => {
      clearTimeout(timer); active = -1;
      const q = input.value.trim();
      if (mode !== "song" || q.length < 2) { songs = []; drawSug(); return; }
      timer = setTimeout(async () => {
        try {
          const r = await (await fetch("https://itunes.apple.com/search?limit=8&media=music&entity=song&term=" + encodeURIComponent(q))).json();
          if (input.value.trim() !== q) return;
          songs = (r.results || []).map((d) => ({ t: d.trackName || "", by: d.artistName || "", art: d.artworkUrl100 || d.artworkUrl60 || "", url: d.trackViewUrl || "" }));
          drawSug();
        } catch (e) { /* offline: the song is kept as typed */ }
      }, 250);
    });
    sug.addEventListener("mousedown", (e) => { const li = e.target.closest("li"); if (li) { e.preventDefault(); add({ kind: "song", ...songs[+li.dataset.i] }); } });
    input.addEventListener("blur", () => setTimeout(() => { songs = []; drawSug(); }, 150));
    v.querySelectorAll("[data-lm]").forEach((b) => b.addEventListener("click", () => { setMode(b.dataset.lm); input.focus(); }));
    setMode(mode);
    if (window.innerWidth >= 760) input.focus();
    const draw = () => {
      let lastDay = "", html = "";
      log.filter((x) => !x.gone).sort((a, b) => String(b.at).localeCompare(String(a.at))).forEach((x) => {
        const day = dayLabel(x.at);
        if (day !== lastDay) { html += `<div class="g-row g-fday">${esc(day)}</div>`; lastDay = day; }
        const song = x.kind === "song" ? `<span class="g-lsong">${x.art ? `<img src="${esc(x.art)}" alt="" referrerpolicy="no-referrer">` : `<i>♪</i>`}${x.url && /^https:/.test(x.url) ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.t)}</a>` : esc(x.t)}${x.by ? ` <span class="rm-why">${esc(x.by)}</span>` : ""}</span>` : "";
        html += `<div class="g-lline" data-id="${esc(x.id)}"><b>${esc(logTime(x.at))}</b>${song ? `<span class="g-ltext">${song}</span>` : `<span class="g-ltext" data-edit tabindex="0">${esc(x.t)}</span>`}<button type="button" class="rm-del" data-del aria-label="delete">×</button></div>`;
      });
      $("rm-log").innerHTML = html || `<p class="rm-empty">nothing yet. type a line above and press enter.</p>`;
    };
    const entry = (el) => log.find((x) => x.id === el.closest("[data-id]").dataset.id);
    $("rm-log").addEventListener("click", (e) => {
      const del = e.target.closest("[data-del]");
      if (del) { if (!confirmTwice(del, "×?")) return; const x = entry(del); Object.keys(x).forEach((k) => { if (k !== "id" && k !== "at") delete x[k]; }); x.gone = true; x.updated = new Date().toISOString(); saveLog(); draw(); return; }
      const t = e.target.closest("[data-edit]");
      if (t && !t.isContentEditable) { t.contentEditable = "plaintext-only"; if (!t.isContentEditable) t.contentEditable = "true"; t.focus(); }
    });
    $("rm-log").addEventListener("keydown", (e) => {
      const t = e.target.closest("[data-edit]"); if (!t) return;
      if (e.key === "Enter" && !t.isContentEditable) { e.preventDefault(); t.click(); }
      else if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); if (e.key === "Escape") t.textContent = entry(t).t; t.blur(); }
    });
    $("rm-log").addEventListener("focusout", (e) => {
      const t = e.target.closest("[data-edit]"); if (!t || !t.isContentEditable) return;
      t.contentEditable = "false";
      const x = entry(t), val = t.textContent.replace(/\s+/g, " ").trim();
      if (val && val !== x.t) { x.t = val; x.updated = new Date().toISOString(); saveLog(); }
      t.textContent = x.t;
    });
    draw();
  }

  /* ============================================================
     FITNESS: steps (each square is 1,000 steps), your own habits
     with a square for every day, the month, and your plan.
     Change the starting habits right on the page.
     ============================================================ */
  let fit = store.get("fit", null) || { target: 8000, habits: ["walk", "lower body", "stretch"].map((name) => ({ id: uid(), name, days: {} })), steps: {}, plan: "" };
  const saveFit = () => { store.set("fit", fit); cloudSoon(); };
  function showFitness() {
    const v = $("rm-view"), G = GRID_SIZE, todayD = dayOf(Date.now());
    const days = lastDays(dayCount());
    const top = Math.max(fit.target, ...days.map((d) => fit.steps[d] || 0));
    const rowsK = Math.min(20, Math.max(6, Math.ceil(top / 1000)));
    const tk = Math.round(fit.target / 1000);
    v.innerHTML = `
      <div class="g-row g-fitday">
        <span>steps today</span><input id="rm-fsteps" inputmode="numeric" value="${fit.steps[todayD] || ""}" placeholder="0" aria-label="steps today">
        <span class="rm-why">goal</span><input id="rm-ftarget" inputmode="numeric" value="${fit.target}" aria-label="daily step goal">
      </div>
      <div class="g-steps" style="--rows:${rowsK}">
        <span class="g-name rm-why">1 square = 1,000</span>
        ${days.map((d) => { const k = Math.min(rowsK, Math.floor((fit.steps[d] || 0) / 1000)); return `<button type="button" class="g-stepcol${d === todayD ? " today" : ""}${(fit.steps[d] || 0) >= fit.target ? " hit" : ""}" data-d="${d}" title="${d}: ${(fit.steps[d] || 0).toLocaleString()} steps">${Array.from({ length: rowsK }, (_, r) => `<i class="${rowsK - r <= k ? "on" : ""}${rowsK - r === tk ? " goal" : ""}"></i>`).join("")}<b>${letterOf(d)}</b></button>`; }).join("")}
      </div>
      <div id="rm-food"></div>
      <div class="g-row rm-why">every day</div>
      <div id="rm-fbar"></div>
      <div class="g-trackbox" id="rm-fhab"></div>
      <div class="g-row rm-why">${new Date().toLocaleDateString("en-US", { month: "long" }).toLowerCase()}</div>
      <div class="g-month" id="rm-fmonth"></div>
      <div class="g-row rm-why">high protein snacks</div>
      <div id="rm-snacks"></div>`;
    const num = (x) => Math.max(0, parseInt(String(x).replace(/[^0-9]/g, ""), 10) || 0);
    $("rm-fsteps").addEventListener("change", (e) => { const n = num(e.target.value); if (n) fit.steps[todayD] = n; else delete fit.steps[todayD]; saveFit(); showFitness(); });
    $("rm-ftarget").addEventListener("change", (e) => { fit.target = num(e.target.value) || 8000; saveFit(); showFitness(); });
    // a past day's steps: click its column
    v.querySelectorAll(".g-stepcol").forEach((b) => b.addEventListener("click", () => {
      const d = b.dataset.d, n = prompt(`steps on ${d}`, fit.steps[d] || "");
      if (n === null) return;
      const k = num(n); if (k) fit.steps[d] = k; else delete fit.steps[d];
      saveFit(); showFitness();
    }));
    addBar($("rm-fbar"), "add a habit", (t) => { fit.habits.push({ id: uid(), name: t, days: {} }); saveFit(); showFitness(); });
    giveColors(fit.habits, saveFit);
    $("rm-fhab").innerHTML = trackRows(fit.habits, days, {});
    wireTrack($("rm-fhab"), fit.habits, () => { saveFit(); drawMonth(); }, showFitness);
    drawFood();
    drawSnacks();
    // the month: each day gets darker with every habit done; a black corner = step goal
    const drawMonth = () => {
      const now = new Date(), y = now.getFullYear(), m = now.getMonth();
      const first = new Date(y, m, 1).getDay(), n = new Date(y, m + 1, 0).getDate();
      const cells = DAY_LETTER.map((l) => `<span class="g-mh">${l}</span>`).concat(Array.from({ length: first }, () => `<span></span>`));
      for (let i = 1; i <= n; i++) {
        const d = dayOf(new Date(y, m, i));
        const k = fit.habits.length ? fit.habits.filter((h) => h.days && h.days[d]).length / fit.habits.length : 0;
        cells.push(`<span class="g-md${d === todayD ? " today" : ""}${(fit.steps[d] || 0) >= fit.target ? " hit" : ""}" style="--k:${k.toFixed(2)}" title="${d}">${i}</span>`);
      }
      $("rm-fmonth").innerHTML = cells.join("");
    };
    drawMonth();
  }

  /* FOOD: what you ate today, with its calories and protein (you type the numbers,
     from the label or wherever). Every food you add is remembered: start typing it
     next time and its numbers fill in. Goals are yours to set (or leave blank).
     The squares: one per 100 calories, one per 10 g of protein. */
  function drawFood() {
    const box = $("rm-food");
    if (!box) return;
    fit.food = fit.food || {}; fit.foods = fit.foods || {};
    const d = dayOf(Date.now()), list = fit.food[d] = fit.food[d] || [];
    const sum = (l, k) => l.reduce((t, x) => t + (+x[k] || 0), 0);
    const kc = sum(list, "kcal"), pr = sum(list, "protein");
    const squares = (n, goal, label) => {
      const count = Math.max(n, goal || 0);
      return `<div class="g-fsq" aria-label="${label}">${Array.from({ length: count }, (_, i) => `<i class="${i < n ? "on" : ""}${goal && i === goal - 1 ? " goal" : ""}${goal && i >= goal ? " over" : ""}"></i>`).join("")}</div>`;
    };
    const week = lastDays(7);
    box.innerHTML = `
      <div class="g-fboth">
      <div class="g-fleft">
      <div class="g-row rm-why">food today</div>
      <form class="g-frow g-fadd" id="rm-fadd" autocomplete="off">
        <input name="name" list="rm-foods" placeholder="add a food" aria-label="food">
        <input name="kcal" inputmode="numeric" placeholder="cal" aria-label="calories">
        <input name="protein" inputmode="decimal" placeholder="prot g" aria-label="protein in grams">
        <button type="submit">add</button>
        <datalist id="rm-foods">${Object.values(fit.foods).map((f) => `<option value="${esc(f.name)}">${f.kcal || 0} cal · ${f.protein || 0} g</option>`).join("")}</datalist>
      </form>
      ${list.map((x) => `<div class="g-frow" data-fid="${x.id}"><span class="g-fname">${esc(x.name)}</span><span class="g-fnum">${x.kcal || ""}</span><span class="g-fnum">${x.protein ? x.protein + " g" : ""}</span><button type="button" class="g-x" data-fdel="${x.id}" aria-label="delete">×</button></div>`).join("")}
      <div class="g-frow g-ftotal"><span class="g-fname">today</span><span class="g-fnum">${kc}</span><span class="g-fnum">${pr ? Math.round(pr) + " g" : "0 g"}</span></div>
      </div>
      <div class="g-fright">
      <div class="g-row g-fgoals">
        <label class="rm-why">calorie goal <input id="rm-fkgoal" inputmode="numeric" value="${fit.kcalGoal || ""}"></label>
        <label class="rm-why">protein goal <input id="rm-fpgoal" inputmode="numeric" value="${fit.proteinGoal || ""}"> g</label>
      </div>
      <div class="g-row rm-why">calories · 1 square = 100</div>
      ${squares(Math.round(kc / 100), fit.kcalGoal ? Math.round(fit.kcalGoal / 100) : 0, "calories")}
      <div class="g-row rm-why">protein · 1 square = 10 g</div>
      ${squares(Math.round(pr / 10), fit.proteinGoal ? Math.round(fit.proteinGoal / 10) : 0, "protein")}
      <div class="g-row rm-why">${fit.kcalGoal || fit.proteinGoal ? `left today: ${fit.kcalGoal ? Math.max(0, fit.kcalGoal - kc) + " cal" : ""}${fit.kcalGoal && fit.proteinGoal ? " · " : ""}${fit.proteinGoal ? Math.max(0, Math.round(fit.proteinGoal - pr)) + " g protein" : ""}` : ""}</div>
      </div>
      </div>
      <div class="g-row rm-why">this week</div>
      <div class="g-fweek g-gapb">${week.map((w) => { const l = fit.food[w] || []; return `<span class="${w === d ? "today" : ""}"><b>${letterOf(w)}</b><span>${l.length ? sum(l, "kcal") : ""}</span><span>${l.length ? Math.round(sum(l, "protein")) + " g" : ""}</span></span>`; }).join("")}</div>`;
    const f = $("rm-fadd");
    // a food you've had before: its numbers fill in
    f.name.addEventListener("input", () => {
      const k = fit.foods[plain(f.name.value)];
      if (k) { f.kcal.value = k.kcal || ""; f.protein.value = k.protein || ""; }
    });
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = f.name.value.trim(); if (!name) return;
      const kcal = Math.max(0, parseInt(f.kcal.value, 10) || 0), protein = Math.max(0, Math.round((parseFloat(f.protein.value) || 0) * 10) / 10);
      list.push({ id: uid(), name, kcal, protein });
      fit.foods[plain(name)] = { name, kcal, protein };
      saveFit(); drawFood();
      const again = $("rm-fadd"); if (again && window.innerWidth >= 760) again.name.focus();
    });
    box.querySelectorAll("[data-fdel]").forEach((b) => b.addEventListener("click", () => {
      fit.food[d] = list.filter((x) => x.id !== b.dataset.fdel); saveFit(); drawFood();
    }));
    const goal = (id, k) => $(id).addEventListener("change", (e) => { fit[k] = Math.max(0, parseInt(e.target.value, 10) || 0) || ""; saveFit(); drawFood(); });
    goal("rm-fkgoal", "kcalGoal"); goal("rm-fpgoal", "proteinGoal");
  }


  /* ============================================================
     COLLECTION: your things. Photograph something on a white
     background, upload it, and it's cut out of the background and
     made into a 48 x 48 pixel picture. Each thing sits in a 3 x 3
     square on the grid. Switch between the pixels and the photo,
     roll them, put them in your own order (drag), add titles + tags.
     The cut-out photos (and the originals, to redo a cut-out) are
     kept in this browser, and online under your save code.
     ============================================================ */
  let things = store.get("things", []);     // {id, title, date, tags:[], pixel (48px png), hue, tol, cloud}
  let thingsView = store.get("thingsView", { show: "pixel", sort: "mine", tag: "" });
  const PIXELS = 48;                         // how many pixels across the pixel version is
  const saveThings = () => { store.set("things", things); store.set("thingsView", thingsView); cloudSoon(); };
  /* ---- the archive record ----
     every thing gets a catalog number (year it came in . running number, e.g. 2026.0083) that never changes,
     the date it was photographed (read from the photo itself when it can be), and a history of every change. */
  function logThing(t, what) { t.updated = new Date().toISOString(); (t.log = t.log || []).push({ at: t.updated, what }); }
  function numberThings() {
    if (!caughtUp) return;        // only once this device has the latest from your other device, so numbers never clash
    let n = things.reduce((m, t) => Math.max(m, t.acc ? +String(t.acc).split(".")[1] || 0 : 0), 0), changed = false;
    things.filter((t) => !t.acc).sort((a, b) => String(a.added || a.date || "").localeCompare(String(b.added || b.date || ""))).forEach((t) => {
      t.acc = String(t.added || t.date || today()).slice(0, 4) + "." + String(++n).padStart(4, "0");
      if (!t.taken && !t.starter) t.taken = t.date || "";
      changed = true;
    });
    if (changed) saveThings();
  }
  // when the photo was taken: from the camera's own note inside the picture (EXIF), else the file's date
  async function takenDate(file) {
    const fromFile = file.lastModified ? dayOf(file.lastModified) : "";
    try {
      if (!/jpe?g|heic|heif|tiff/i.test(file.type + file.name)) return fromFile;
      const txt = new TextDecoder("latin1").decode(await file.slice(0, 196608).arrayBuffer());
      const m = txt.match(/(\d{4}):(\d{2}):(\d{2}) \d{2}:\d{2}:\d{2}/);
      return m && +m[1] > 1900 ? `${m[1]}-${m[2]}-${m[3]}` : fromFile;
    } catch (e) { return fromFile; }
  }
  function catalogCsv() {
    const cols = [["catalog no.", (t) => t.acc], ["title", (t) => t.title], ["photographed", (t) => t.taken || ""], ["added", (t) => String(t.added || t.date || "").slice(0, 10)],
      ["tags", (t) => (t.tags || []).join("; ")], ["whose / from", (t) => t.from || ""], ["where it is now", (t) => t.where || ""], ["story", (t) => t.story || ""],
      ["on pages", (t) => sheets.filter((x) => (x.cells || []).includes(t.id)).map((x) => x.name).join("; ")],
      ["history", (t) => (t.log || []).map((l) => l.at.slice(0, 10) + " " + l.what).join(" | ")], ["id", (t) => t.id]];
    const q = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    return [cols.map((c) => q(c[0])).join(",")].concat(things.slice().sort((a, b) => String(a.acc).localeCompare(String(b.acc))).map((t) => cols.map((c) => q(c[1](t))).join(","))).join("\r\n");
  }
  let thingSel = null;            // picking several things at once to change their tags
  const thingFile = (id, k) => id + k;     // k: "c" = the cut-out, "o" = the original photo
  async function thingBlob(id, k) {
    let blob = await shelfGet(thingFile(id, k)).catch(() => null);
    if (!blob && share.code) {
      try { const r = await fetch(fileUrl(thingFile(id, k)), { cache: "no-store" }); if (r.ok) { blob = await r.blob(); shelfPut(thingFile(id, k), blob).catch(() => {}); } } catch (e) {}
    }
    return blob;
  }
  async function thingPut(id, k, blob) {
    await shelfPut(thingFile(id, k), blob);
    if (share.code) fetch(fileUrl(thingFile(id, k)), { method: "PUT", headers: { "content-type": blob.type }, body: blob }).catch(() => {});
  }
  const blobImage = (blob) => new Promise((ok, no) => { const url = URL.createObjectURL(blob), im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = url; });
  const canvasBlob = (cv, type = "image/png", q) => new Promise((ok) => cv.toBlob(ok, type, q));

  /* THE CUT-OUT: the background is whatever color is around the edges (white, black, anything plain).
     Everything touching the edges that's close to it goes clear, softly at the
     border. Light shadows count as background too. tol = how much counts as
     background (higher cuts more). Then it's cropped to the thing, square. */
  function cutOut(img, tol = 40) {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;      // a picture or a canvas
    const MAX = 900, k = Math.min(1, MAX / Math.max(iw, ih));
    const W = Math.round(iw * k), H = Math.round(ih * k);
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, W, H);
    const im = ctx.getImageData(0, 0, W, H), d = im.data;
    // the background: the middle color of everything along the edges
    const edge = [];
    for (let x = 0; x < W; x += 2) { edge.push(x * 4, ((H - 1) * W + x) * 4); }
    for (let y = 0; y < H; y += 2) { edge.push(y * W * 4, (y * W + W - 1) * 4); }
    const mid = (c) => { const v = edge.map((i) => d[i + c]).sort((a, b) => a - b); return v[v.length >> 1]; };
    const bg = [mid(0), mid(1), mid(2)], bgL = (bg[0] + bg[1] + bg[2]) / 3;
    // how far each pixel is from the background: color counts fully, plain darkening (shadow) counts less
    const far = new Float32Array(W * H);
    for (let i = 0, p = 0; p < W * H; p++, i += 4) {
      const L = (d[i] + d[i + 1] + d[i + 2]) / 3;
      const cr = Math.max(Math.abs((d[i] - L) - (bg[0] - bgL)), Math.abs((d[i + 1] - L) - (bg[1] - bgL)), Math.abs((d[i + 2] - L) - (bg[2] - bgL)));
      far[p] = Math.max(cr * 1.6, Math.abs(L - bgL) * 0.55);
    }
    const band = 16, seen = new Uint8Array(W * H), q = [];
    const push = (p) => { if (!seen[p] && far[p] < tol + band) { seen[p] = 1; q.push(p); } };
    for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
    for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
    while (q.length) {
      const p = q.pop(), x = p % W, y = (p / W) | 0;
      d[p * 4 + 3] = far[p] <= tol ? 0 : Math.round(255 * (far[p] - tol) / band);
      if (far[p] > tol) continue;          // the soft edge: don't go further in
      if (x > 0) push(p - 1); if (x < W - 1) push(p + 1); if (y > 0) push(p - W); if (y < H - 1) push(p + W);
    }
    // on a dark background, the holes count too (the black showing through a handle or a ring):
    // patches inside the thing that are clearly the background color, and not tiny
    if (bgL < 90) {
      const hole = new Uint8Array(W * H), strict = tol * 0.6;
      for (let s0 = 0; s0 < W * H; s0++) {
        if (seen[s0] || hole[s0] || far[s0] >= strict) continue;
        const part = [s0]; hole[s0] = 1;
        for (let j = 0; j < part.length; j++) {
          const p = part[j], x = p % W;
          for (const n of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) if (n >= 0 && n < W * H && !seen[n] && !hole[n] && far[n] < strict) { hole[n] = 1; part.push(n); }
        }
        if (part.length > W * H * 0.0008) part.forEach((p) => { d[p * 4 + 3] = 0; });
      }
    }
    ctx.putImageData(im, 0, 0);
    // crop to the thing
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) { x0 = 0; y0 = 0; x1 = W - 1; y1 = H - 1; }
    const side = Math.max(x1 - x0, y1 - y0) + 1, pad = Math.round(side * 0.04), S = side + pad * 2;
    const out = document.createElement("canvas"); out.width = out.height = Math.min(S, 700);
    const o = out.getContext("2d"), sc = out.width / S;
    o.imageSmoothingQuality = "high";
    o.drawImage(cv, x0, y0, x1 - x0 + 1, y1 - y0 + 1, (pad + (side - (x1 - x0 + 1)) / 2) * sc, (pad + (side - (y1 - y0 + 1)) / 2) * sc, (x1 - x0 + 1) * sc, (y1 - y0 + 1) * sc);
    return out;
  }
  /* THE COLOR CHECK: lamps make a white sheet look yellow. The background (the
     brightest stuff around the edges) should be white, so every color is shifted
     by the same amount that makes it white, and a little brighter. On a black
     background the colors are left alone. */
  function whiteBalance(cv) {
    const ctx = cv.getContext("2d", { willReadFrequently: true }), W = cv.width, H = cv.height;
    const im = ctx.getImageData(0, 0, W, H), d = im.data, edge = [];
    const take = (x, y) => { const i = (y * W + x) * 4; edge.push([d[i], d[i + 1], d[i + 2]]); };
    const band = Math.round(Math.min(W, H) * 0.08);
    for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) if (x < band || y < band || x > W - band || y > H - band) take(x, y);
    edge.sort((a, b) => (b[0] + b[1] + b[2]) - (a[0] + a[1] + a[2]));
    const top = edge.slice(Math.floor(edge.length * 0.1), Math.floor(edge.length * 0.5));    // the bright sheet, not its shadows
    const mid = [0, 1, 2].map((c) => { const v = top.map((p) => p[c]).sort((a, b) => a - b); return v[v.length >> 1] || 245; });
    // a dark background (a white thing on black): its color says nothing about the light, so the colors are left as they are
    const all = [0, 1, 2].map((c) => { const v = edge.map((p) => p[c]).sort((a, b) => a - b); return v[v.length >> 1] || 0; });
    if ((all[0] + all[1] + all[2]) / 3 < 90) return cv;
    const gain = mid.map((m) => Math.min(1.6, Math.max(0.8, 245 / Math.max(1, m))));
    for (let i = 0; i < d.length; i += 4) { d[i] = Math.min(255, d[i] * gain[0]); d[i + 1] = Math.min(255, d[i + 1] * gain[1]); d[i + 2] = Math.min(255, d[i + 2] * gain[2]); }
    ctx.putImageData(im, 0, 0);
    return cv;
  }
  /* THE PIXELS, in pixel-art style: the cut-out made 48 x 48 with a small set of
     its own colors (14), smooth flat areas instead of photo texture, and no stray
     single pixels. Pale colors (a soft pink on white) are kept as their own colors.
     The same recipe as the things Claude prepares (things/…-pixel.png). */
  const PIXEL_STYLE = 2;
  const srgb = (v) => { v /= 255; return v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92; };
  const unsrgb = (v) => { v = v > 0.0031308 ? 1.055 * Math.pow(v, 1 / 2.4) - 0.055 : 12.92 * v; return Math.max(0, Math.min(255, Math.round(v * 255))); };
  function toLab(r, g, b) {
    const R = srgb(r), G = srgb(g), B = srgb(b);
    const f = (t) => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
    const x = f((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047), y = f(R * 0.2126 + G * 0.7152 + B * 0.0722), z = f((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  function fromLab(L, a, b) {
    const y = (L + 16) / 116, x = a / 500 + y, z = y - b / 200;
    const fi = (t) => t * t * t > 0.008856 ? t * t * t : (t - 16 / 116) / 7.787;
    const X = fi(x) * 0.95047, Y = fi(y), Z = fi(z) * 1.08883;
    return [unsrgb(X * 3.2406 - Y * 1.5372 - Z * 0.4986), unsrgb(-X * 0.9689 + Y * 1.8758 + Z * 0.0415), unsrgb(X * 0.0557 - Y * 0.2040 + Z * 1.0570)];
  }
  function pixelOf(cut) {
    const N = PIXELS, M = N * 2;
    // 1. smooth the photo texture: down to 96, a soft median, then down to 48
    let src = cut;
    while (src.width / 2 > M) { const h = document.createElement("canvas"); h.width = h.height = Math.round(src.width / 2); const c = h.getContext("2d"); c.imageSmoothingQuality = "high"; c.drawImage(src, 0, 0, h.width, h.height); src = h; }
    const mid = document.createElement("canvas"); mid.width = mid.height = M;
    const mc = mid.getContext("2d", { willReadFrequently: true }); mc.imageSmoothingQuality = "high"; mc.drawImage(src, 0, 0, M, M);
    const md = mc.getImageData(0, 0, M, M), d0 = md.data, d1 = new Uint8ClampedArray(d0);
    for (let y = 1; y < M - 1; y++) for (let x = 1; x < M - 1; x++) for (let ch = 0; ch < 3; ch++) {
      const v = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) v.push(d0[((y + dy) * M + x + dx) * 4 + ch]);
      v.sort((a, b) => a - b); d1[(y * M + x) * 4 + ch] = v[4];
    }
    md.data.set(d1); mc.putImageData(md, 0, 0);
    const cv = document.createElement("canvas"); cv.width = cv.height = N;
    const ctx = cv.getContext("2d", { willReadFrequently: true }); ctx.imageSmoothingQuality = "high"; ctx.drawImage(mid, 0, 0, N, N);
    const im = ctx.getImageData(0, 0, N, N), d = im.data;
    // 2. a few colors, picked from the thing itself (color differences count more than light/dark)
    const CW = 1.8, K = 14, pts = [], at = [];
    for (let p = 0; p < N * N; p++) { if (d[p * 4 + 3] < 120) continue; const l = toLab(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]); pts.push([l[0], l[1] * CW, l[2] * CW]); at.push(p); }
    const out = new Uint8ClampedArray(N * N * 4);
    if (pts.length) {
      const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
      const cent = [pts[Math.floor(pts.length / 2)].slice()];
      while (cent.length < Math.min(K, pts.length)) {          // spread the starting colors out
        let best = 0, bi = 0;
        pts.forEach((q, i) => { const m = Math.min(...cent.map((c) => dist(q, c))); if (m > best) { best = m; bi = i; } });
        if (best < 1) break; cent.push(pts[bi].slice());
      }
      let lab = new Array(pts.length).fill(0);
      for (let it = 0; it < 24; it++) {
        lab = pts.map((q) => { let bi = 0, bd = Infinity; cent.forEach((c, i) => { const e = dist(q, c); if (e < bd) { bd = e; bi = i; } }); return bi; });
        const sum = cent.map(() => [0, 0, 0, 0]);
        pts.forEach((q, i) => { const s = sum[lab[i]]; s[0] += q[0]; s[1] += q[1]; s[2] += q[2]; s[3]++; });
        sum.forEach((s, i) => { if (s[3]) cent[i] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
      }
      // a little more contrast and color in the palette
      const pal = cent.map((c) => fromLab(Math.min(100, Math.max(0, (c[0] - 50) * 1.12 + 50)), c[1] / CW * 1.3, c[2] / CW * 1.3));
      const idx = new Int16Array(N * N).fill(-1);
      at.forEach((p, i) => { idx[p] = lab[i]; });
      // 3. tidy: a lone pixel unlike all 4 neighbours takes the most common neighbour color
      for (let pass = 0; pass < 2; pass++) {
        const nx = idx.slice();
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const p = y * N + x; if (idx[p] < 0) continue;
          const nb = [[y - 1, x], [y + 1, x], [y, x - 1], [y, x + 1]].filter(([yy, xx]) => yy >= 0 && xx >= 0 && yy < N && xx < N && idx[yy * N + xx] >= 0).map(([yy, xx]) => idx[yy * N + xx]);
          if (nb.length && !nb.includes(idx[p])) { const cnt = {}; nb.forEach((v) => { cnt[v] = (cnt[v] || 0) + 1; }); nx[p] = +Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0]; }
        }
        idx.set(nx);
      }
      for (let p = 0; p < N * N; p++) if (idx[p] >= 0) { const c = pal[idx[p]]; out[p * 4] = c[0]; out[p * 4 + 1] = c[1]; out[p * 4 + 2] = c[2]; out[p * 4 + 3] = 255; }
    }
    im.data.set(out); ctx.putImageData(im, 0, 0);
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < out.length; i += 4) if (out[i + 3]) { r += out[i]; g += out[i + 1]; b += out[i + 2]; n++; }
    return { url: cv.toDataURL("image/png"), avg: n ? toHex(r / n, g / n, b / n) : "#808080" };
  }
  // the things already in the collection get the new style once: prepared ones from things/, yours from their cut-out photo
  async function restylePixels() {
    let changed = false;
    for (const t of things.slice()) {
      if ((t.px || 1) >= PIXEL_STYLE) continue;
      try {
        if (t.starter) {
          const r = await fetch("things/" + t.starter + "-pixel.png"); if (!r.ok) continue;
          const blob = await r.blob();
          t.pixel = await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(blob); });
        } else {
          const blob = await thingBlob(t.id, "c"); if (!blob) continue;
          const img = await blobImage(blob), side = Math.max(img.naturalWidth, img.naturalHeight);
          const sq = document.createElement("canvas"); sq.width = sq.height = side;
          sq.getContext("2d").drawImage(img, (side - img.naturalWidth) / 2, (side - img.naturalHeight) / 2);
          const px = pixelOf(sq); t.pixel = px.url; t.color = px.avg;
        }
        t.px = PIXEL_STYLE; changed = true;
      } catch (e) { /* try again next time */ }
    }
    if (changed) saveThings();
    return changed;
  }

  async function makeThing(file, status) {
    const TAKEN = await takenDate(file);
    const img = await blobImage(file);
    // ALREADY CUT OUT (a PNG with a see-through background, like the ones Claude makes):
    // keep it exactly as it is, no color change, no cutting; just square it up and make the pixels
    if (/png$/i.test(file.type) || /\.png$/i.test(file.name)) {
      const cv = document.createElement("canvas"); cv.width = img.naturalWidth; cv.height = img.naturalHeight;
      const c = cv.getContext("2d", { willReadFrequently: true }); c.drawImage(img, 0, 0);
      const d = c.getImageData(0, 0, cv.width, cv.height).data;
      let clear = 0; for (let i = 3; i < d.length; i += 4 * 7) if (d[i] < 20) clear++;
      if (clear / (d.length / 28) > 0.02) {
        const side = Math.max(cv.width, cv.height), sq = document.createElement("canvas"); sq.width = sq.height = Math.min(side, 700);
        const k = sq.width / side;
        sq.getContext("2d").drawImage(cv, (side - cv.width) / 2 * k, (side - cv.height) / 2 * k, cv.width * k, cv.height * k);
        const px = pixelOf(sq);
        const t = { id: uid().replace(/[^a-z0-9]/g, ""), title: file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " "), date: dayOf(Date.now()), added: new Date().toISOString(), taken: TAKEN, log: [{ at: new Date().toISOString(), what: "added from " + file.name + (TAKEN ? ", photographed " + TAKEN : "") }], tags: [], pixel: px.url, color: px.avg, tol: 40, cutBy: "prepared", px: PIXEL_STYLE };
        await thingPut(t.id, "o", file);
        await thingPut(t.id, "c", await canvasBlob(sq));
        return t;
      }
    }
    // keep the original (made smaller) so the cut-out can be redone
    const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
    const oc = document.createElement("canvas"); oc.width = Math.round(img.naturalWidth * k); oc.height = Math.round(img.naturalHeight * k);
    oc.getContext("2d").drawImage(img, 0, 0, oc.width, oc.height);
    whiteBalance(oc);
    const orig = await canvasBlob(oc, "image/jpeg", 0.9);
    const cut = cutOut(oc);
    const px = pixelOf(cut);
    const t = { id: uid().replace(/[^a-z0-9]/g, ""), title: file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " "), date: dayOf(Date.now()), added: new Date().toISOString(), taken: TAKEN, log: [{ at: new Date().toISOString(), what: "added from " + file.name + (TAKEN ? ", photographed " + TAKEN : "") }], tags: [], pixel: px.url, color: px.avg, tol: 40, px: PIXEL_STYLE };
    await thingPut(t.id, "o", orig);
    await thingPut(t.id, "c", await canvasBlob(cut));
    return t;
  }

  const cutUrls = new Map();           // cut-out photos already opened this visit
  async function cutUrl(t) {
    if (cutUrls.has(t.id)) return cutUrls.get(t.id);
    const b = await thingBlob(t.id, "c");
    const u = b ? URL.createObjectURL(b) : "";
    cutUrls.set(t.id, u);
    return u;
  }

  function sortedThings() {
    let list = things.slice();
    const onPage = new Set(sheets.flatMap((x) => x.cells || []).filter(Boolean));
    if (thingsView.tag === ":onpage") list = list.filter((t) => onPage.has(t.id));
    else if (thingsView.tag === ":offpage") list = list.filter((t) => !onPage.has(t.id));
    else if (thingsView.tag === "rocks" && !things.some((t) => t.tags.includes("rocks"))) list = list.filter(isRock);
    else if (thingsView.tag) list = list.filter((t) => t.tags.includes(thingsView.tag));
    const s = thingsView.sort;
    if (s === "new") list.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    else if (s === "old") list.sort((a, b) => (a.date || "").localeCompare(b.date || ""));
    else if (s === "az") list.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
    else if (s === "color") list = byHue(list.map((t) => ({ ...t, hex: t.color || "#808080" }))).map((x) => things.find((t) => t.id === x.id));
    return list;
  }

  /* THINGS MADE FOR YOU: cut out + pixelated ahead of time (in the things/ folder).
     Each one comes into your collection once; delete it and it stays deleted. */
  const STARTER = [
    { key: "pink-flamingo", title: "pink flamingo", tags: ["plush"] },
    { key: "manatee", title: "manatee", tags: ["plush"] },
    { key: "pink-cow", title: "pink cow", tags: ["plush"] },
    { key: "union-jack-wallet", title: "union jack wallet", tags: ["wallet"] },
    { key: "master-chief", title: "master chief", tags: ["figure"] },
    { key: "sand-dollar-1988", title: "sand dollar, 1988", tags: ["ornament"] },
    { key: "painted-oval", title: "painted oval", tags: ["keepsake"] },
    { key: "pills", title: "pills", tags: [] },
    { key: "music-box", title: "music box", tags: ["keepsake"] },
    { key: "glass-apple", title: "glass apple", tags: ["glass"] },
    { key: "pink-glass-cube", title: "pink glass cube", tags: ["glass"] },
    { key: "glass-flower-bottle", title: "glass flower bottle", tags: ["glass", "perfume"] },
    { key: "little-dog", title: "little dog", tags: ["figure"] },
    { key: "dolphin-paperweight", title: "dolphin paperweight", tags: ["glass"] },
    { key: "perfume-bottle", title: "perfume bottle", tags: ["perfume", "glass"] },
    { key: "pill-cutter", title: "pill cutter", tags: [] },
    { key: "fantasia-eyeshadow", title: "fantasia eyeshadow", tags: ["makeup"] },
    { key: "purple-chalk-grid", title: "purple chalk grid", tags: ["my work"] },
    { key: "red-haired-doll", title: "red haired doll", tags: ["doll"] },
    { key: "elvis-doll", title: "elvis doll", tags: ["doll"] },
    { key: "grand-teton-snow-globe", title: "grand teton snow globe", tags: ["glass", "souvenir"] },
    { key: "love-you-ring-box", title: "i love you ring box", tags: ["keepsake"] },
    { key: "green-velvet-doll", title: "green velvet doll", tags: ["doll"] },
    { key: "buddha", title: "buddha", tags: ["figure"] },
    { key: "shell", title: "shell", tags: ["nature"] },
    { key: "bear-figure", title: "bear figure", tags: ["figure"] },
    { key: "harry-the-cat", title: "harry the cat", tags: ["plush"] },
    { key: "cherub", title: "cherub", tags: ["figure"] },
    { key: "boy-with-bunnies-box", title: "boy with bunnies box", tags: ["porcelain", "keepsake"] },
    { key: "pink-controller", title: "pink controller", tags: ["games"] },
    { key: "panda", title: "panda", tags: ["plush"] },
    { key: "little-ceramic-figure", title: "little ceramic figure", tags: ["figure"] },
    { key: "lady-with-fan", title: "lady with fan", tags: ["porcelain", "figure"] },
    { key: "heart-coin-dish", title: "heart dish with coins", tags: ["keepsake"] },
    { key: "white-bunny", title: "white bunny", tags: ["plush"] },
    { key: "ink-painting", title: "black ink painting", tags: ["my work"] },
    { key: "december-shell-angel", title: "december shell angel", tags: ["keepsake"] },
    { key: "flower-dish-with-jewelry", title: "flower dish with jewelry", tags: ["porcelain"] },
    { key: "flower-creamer", title: "flower creamer", tags: ["porcelain"] },
    { key: "pink-brush", title: "pink brush" },
    { key: "bandage-roll", title: "bandage roll" },
    { key: "happy-new-year-headband", title: "happy new year headband" },
    { key: "frog-bobblehead", title: "frog bobblehead", tags: ["figure"] },
    { key: "raccoon-plush", title: "raccoon plush", tags: ["plush"] },
    { key: "purple-dragon-plush", title: "purple dragon plush", tags: ["plush"] },
    { key: "thinking-of-you-magnet", title: "thinking of you magnet", tags: ["magnet"] },
    { key: "friends-therapy-magnet", title: "friends therapy magnet", tags: ["magnet"] },
    { key: "dominican-republic-magnet", title: "dominican republic magnet", tags: ["magnet"] },
    { key: "columbia-crown-magnet", title: "columbia crown magnet", tags: ["magnet"] },
    { key: "fish-magnet", title: "fish magnet", tags: ["magnet"] },
    { key: "bad-dog-magnet", title: "bad dog magnet", tags: ["magnet"] },
    { key: "purple-stanley", title: "purple stanley cup with monster keychain", tags: ["plush"] },
    { key: "mr-sloan-ornament", title: "mr. sloan teacher ornament", tags: ["ornament", "keepsake"] },
    { key: "roku-remote", title: "roku remote with charms", tags: ["plush"] }
  ];
  /* NO DOUBLES: the same prepared thing twice (added on two devices), or the exact
     same picture uploaded twice, keeps only the first one. */
  function dedupeThings() {
    const seenKey = new Set(), seenPx = new Set(), before = things.length;
    things = things.filter((t) => {
      if (t.starter) { if (seenKey.has(t.starter)) return false; seenKey.add(t.starter); }
      if (t.pixel) { if (seenPx.has(t.pixel)) return false; seenPx.add(t.pixel); }
      return true;
    });
    return things.length !== before;
  }
  async function bringStarters() {
    const had = new Set(store.get("thingsStarted", []).concat(things.map((t) => t.starter).filter(Boolean)));
    const todo = STARTER.filter((x) => !had.has(x.key));
    if (!todo.length) return false;
    for (const x of todo) {
      try {
        const get = (f) => fetch("things/" + x.key + "-" + f).then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); });
        const [px, cut, orig] = await Promise.all([get("pixel.png"), get("cut.png"), get("orig.jpg")]);
        const pixel = await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(px); });
        const t = { id: uid().replace(/[^a-z0-9]/g, ""), title: x.title, date: dayOf(Date.now()), added: new Date().toISOString(), tags: (x.tags || []).slice(), pixel, color: "#808080", tol: 40, cutBy: "prepared", starter: x.key, px: PIXEL_STYLE };
        const im = await blobImage(px), cv = document.createElement("canvas"); cv.width = cv.height = PIXELS;
        const c = cv.getContext("2d"); c.drawImage(im, 0, 0);
        const d = c.getImageData(0, 0, PIXELS, PIXELS).data; let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
        if (n) t.color = toHex(r / n, g / n, b / n);
        await thingPut(t.id, "c", cut); await thingPut(t.id, "o", orig);
        things.push(t); had.add(x.key);
      } catch (e) { /* try again next time */ }
    }
    store.set("thingsStarted", [...had]); saveThings();
    return true;
  }

  // the bar for changing many things at once
  function drawSelBar() {
    let bar = $("rm-tselbar");
    if (!thingSel || root.dataset.page !== "collection") { if (bar) bar.remove(); return; }
    if (!bar) { bar = document.createElement("div"); bar.id = "rm-tselbar"; bar.className = "g-selbar"; document.body.appendChild(bar); }
    const picked = things.filter((t) => thingSel.has(t.id)), their = [...new Set(picked.flatMap((t) => t.tags || []))].sort();
    bar.innerHTML = `<span>${picked.length} picked</span> <button type="button" data-sb="all">pick all shown</button> <button type="button" data-sb="none">none</button>
      <input id="rm-sbadd" list="rm-sbtags" placeholder="add a tag"><datalist id="rm-sbtags">${[...new Set(things.flatMap((t) => t.tags || []))].sort().map((g) => `<option value="${esc(g)}">`).join("")}</datalist>
      <select id="rm-sbrem"><option value="">take a tag off…</option>${their.map((g) => `<option>${esc(g)}</option>`).join("")}</select>
      <input id="rm-sbfrom" placeholder="whose / from (all)"> <button type="button" data-sb="done">done</button>`;
    const apply = (fn, what) => { picked.forEach((t) => { if (fn(t) !== false) logThing(t, what); }); saveThings(); showThings(); };
    bar.querySelector('[data-sb="all"]').onclick = () => { document.querySelectorAll("#rm-view .g-thing").forEach((b) => thingSel.add(b.dataset.id)); showThings(); };
    bar.querySelector('[data-sb="none"]').onclick = () => { thingSel.clear(); showThings(); };
    bar.querySelector('[data-sb="done"]').onclick = () => { thingSel = null; showThings(); };
    const add = $("rm-sbadd"); const doAdd = () => { const g = add.value.trim().toLowerCase(); if (g) apply((t) => { if (t.tags.includes(g)) return false; t.tags.push(g); }, "tag added: " + g); };
    add.addEventListener("keydown", (e) => { if (e.key === "Enter") doAdd(); }); add.addEventListener("change", doAdd);
    $("rm-sbrem").addEventListener("change", (e) => { const g = e.target.value; if (g) apply((t) => { if (!t.tags.includes(g)) return false; t.tags = t.tags.filter((x) => x !== g); }, "tag taken off: " + g); });
    $("rm-sbfrom").addEventListener("change", (e) => { const f = e.target.value.trim(); if (f) apply((t) => { t.from = f; }, "whose / from: " + f); });
  }
  function showThings() {
    numberThings();
    const v = $("rm-view");
    if (!showThings.started && caughtUp) { showThings.started = true; bringStarters().then(restylePixels).then((got) => { if (root.dataset.page === "collection") showThings(); }); }
    const tags = [...new Set(things.flatMap((t) => t.tags))].sort();
    if (!tags.includes("rocks") && things.some(isRock)) tags.unshift("rocks");     // your rocks, whatever they're tagged
    v.innerHTML = `
      <div class="g-row g-ttop">
        <label class="g-upload">upload<input type="file" id="rm-tfile" accept="image/*" multiple hidden></label>
        <span class="g-tabs"><button type="button" data-show="pixel" class="${thingsView.show === "pixel" ? "on" : ""}">pixel</button><button type="button" data-show="photo" class="${thingsView.show === "photo" ? "on" : ""}">photo</button></span>
        <button type="button" id="rm-troll" title="roll: everything somewhere new">⚄ roll</button>
        <button type="button" id="rm-tselect" class="${thingSel ? "on" : ""}" title="pick several things to change their tags">select</button>
        <button type="button" id="rm-tcat" title="the whole archive as a spreadsheet file">catalog</button>
        <select id="rm-tsort" aria-label="order"><option value="mine">my order</option><option value="new">newest</option><option value="old">oldest</option><option value="az">a to z</option><option value="color">by color</option></select>
        <span class="rm-why" id="rm-tst">${things.length || ""}</span>
      </div>
      ${tags.length ? `<div class="g-row g-tabs g-ttags"><button type="button" data-tag="" class="${thingsView.tag ? "" : "on"}">all</button>${tags.map((t) => `<button type="button" data-tag="${esc(t)}" class="${thingsView.tag === t ? "on" : ""}">${esc(t)}</button>`).join("")}</div>` : ""}
      ${(() => {      // how many are on 8 by 11 pages already, and how many are left for new pages
        const onPage = new Set(sheets.flatMap((x) => x.cells || []).filter(Boolean)), used = things.filter((t) => onPage.has(t.id)).length, left = things.length - used;
        const letters = sheets.filter((x) => x.format !== "post");
        if (!letters.length || !things.length) return "";
        const cur = letters.find((x) => x.id === sheetState.cur) || letters[letters.length - 1], per = cur.cols * cur.rows;
        return `<div class="g-row g-tabs g-ttags g-tpages"><button type="button" data-tag=":onpage" class="${thingsView.tag === ":onpage" ? "on" : ""}">on a page · ${used}</button><button type="button" data-tag=":offpage" class="${thingsView.tag === ":offpage" ? "on" : ""}">not on a page yet · ${left}</button><span class="rm-why">${left >= per ? `enough for ${Math.floor(left / per)} more full page${Math.floor(left / per) === 1 ? "" : "s"}` : `${per - left} more to fill a page of ${per}`}</span></div>`;
      })()}
      <div class="g-things${thingsView.show === "photo" ? " photo" : ""}" id="rm-things"></div>
      <div class="g-tpop" id="rm-tpop" hidden></div>`;
    $("rm-tsort").value = thingsView.sort;
    const grid = $("rm-things"), list = sortedThings();
    // the pixel picture's size: whole screen pixels per pixel, as big as fits in the 3 x 3 square
    const dpr = window.devicePixelRatio || 1;
    grid.style.setProperty("--pxs", Math.floor(GRID_SIZE * 3 * dpr / PIXELS) * PIXELS / dpr + "px");
    const onPageNow = new Set(sheets.flatMap((x) => x.cells || []).filter(Boolean));
    grid.innerHTML = list.map((t) => `<button type="button" class="g-thing${onPageNow.has(t.id) ? " onpage" : ""}" data-id="${t.id}" title="${esc(t.title)}${onPageNow.has(t.id) ? " (on a page)" : ""}"><img src="${thingsView.show === "photo" ? "" : t.pixel}" alt="${esc(t.title)}" draggable="false"></button>`).join("")
      || `<p class="rm-empty">${things.length ? "nothing with that tag." : "upload a photo of something on a white background."}</p>`;
    if (thingsView.show === "photo") grid.querySelectorAll(".g-thing").forEach(async (b) => { const u = await cutUrl(things.find((t) => t.id === b.dataset.id)); const im = b.querySelector("img"); if (u) im.src = u; else im.src = things.find((t) => t.id === b.dataset.id).pixel; });

    $("rm-tfile").addEventListener("change", async (e) => {
      const files = [...e.target.files]; if (!files.length) return;
      const st = $("rm-tst");
      for (let i = 0; i < files.length; i++) {
        st.textContent = `making ${i + 1} of ${files.length}…`;
        try { const t = await makeThing(files[i]); things.push(t); saveThings(); }
        catch (err) { console.warn("collection upload", err); st.textContent = `couldn't open ${files[i].name}`; await new Promise((r) => setTimeout(r, 1200)); }
      }
      showThings();
    });
    v.querySelectorAll("[data-show]").forEach((b) => b.addEventListener("click", () => { thingsView.show = b.dataset.show; saveThings(); showThings(); }));
    $("rm-tcat").addEventListener("click", (e) => {
      if (!confirmTwice(e.currentTarget, "click again to download")) return;
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + catalogCsv()], { type: "text/csv" }));
      a.download = "collection catalog " + today() + ".csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    });
    $("rm-tselect").addEventListener("click", () => { thingSel = thingSel ? null : new Set(); showThings(); });
    if (thingSel) v.querySelectorAll(".g-thing").forEach((b) => b.classList.toggle("sel", thingSel.has(b.dataset.id)));
    drawSelBar();
    v.querySelectorAll("[data-tag]").forEach((b) => b.addEventListener("click", () => { thingsView.tag = b.dataset.tag; saveThings(); showThings(); }));
    $("rm-tsort").addEventListener("change", (e) => { thingsView.sort = e.target.value; saveThings(); showThings(); });
    // roll: everything slides somewhere new, and that becomes your order
    $("rm-troll").addEventListener("click", () => {
      const kids = [...grid.children].filter((k) => k.dataset.id);
      const before = new Map(kids.map((k) => [k, k.getBoundingClientRect()]));
      shuffle(kids).forEach((k) => grid.appendChild(k));
      kids.forEach((k) => { const a = before.get(k), b = k.getBoundingClientRect(); if (a.left !== b.left || a.top !== b.top) k.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: "none" }], { duration: 450 + Math.random() * 300, easing: "cubic-bezier(.2,.7,.2,1)" }); });
      keepOrder();
    });
    // your order: whatever is on the page now (others, hidden by a tag, keep their places at the end)
    const keepOrder = () => {
      const ids = [...grid.children].map((k) => k.dataset.id).filter(Boolean);
      things = ids.map((id) => things.find((t) => t.id === id)).concat(things.filter((t) => !ids.includes(t.id)));
      thingsView.sort = "mine"; $("rm-tsort").value = "mine"; saveThings();
    };
    // drag one onto another's square to move it there; a tap opens it
    let drag = null;
    grid.addEventListener("pointerdown", (e) => {
      const b = e.target.closest(".g-thing"); if (!b) return;
      drag = { b, x: e.clientX, y: e.clientY, moved: false };
      b.setPointerCapture(e.pointerId);
    });
    grid.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 8) return;
      drag.moved = true; drag.b.classList.add("lifted");
      drag.b.style.transform = `translate(${dx}px, ${dy}px)`;
      drag.b.style.pointerEvents = "none";
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const over = under && under.closest(".g-thing");
      grid.querySelectorAll(".g-thing.over").forEach((x) => x.classList.remove("over"));
      if (over && over !== drag.b) over.classList.add("over");
    });
    const drop = (e) => {
      if (!drag) return;
      const { b, moved } = drag; drag = null;
      b.style.pointerEvents = ""; b.style.transform = ""; b.classList.remove("lifted");
      const over = grid.querySelector(".g-thing.over");
      grid.querySelectorAll(".g-thing.over").forEach((x) => x.classList.remove("over"));
      if (!moved) { if (thingSel) { thingSel.has(b.dataset.id) ? thingSel.delete(b.dataset.id) : thingSel.add(b.dataset.id); b.classList.toggle("sel"); drawSelBar(); return; } return openThing(b.dataset.id); }
      if (over) {
        const kids = [...grid.children];
        if (kids.indexOf(b) < kids.indexOf(over)) over.after(b); else over.before(b);
        keepOrder();
      }
    };
    grid.addEventListener("pointerup", drop); grid.addEventListener("pointercancel", drop);
  }

  /* ---- fix the mask by hand: paint what to keep and what to take away, on the original photo ---- */
  // find where the cut-out sits in the original photo (scale + position), by trying sizes and places
  function findCut(orig, cut) {
    const SM = 160, ks = SM / Math.max(orig.width, orig.height), ow = Math.round(orig.width * ks), oh = Math.round(orig.height * ks);
    const oc = document.createElement("canvas"); oc.width = ow; oc.height = oh; const og = oc.getContext("2d", { willReadFrequently: true }); og.drawImage(orig, 0, 0, ow, oh);
    const od = og.getImageData(0, 0, ow, oh).data, CS = cut.naturalWidth || cut.width;
    const cc = document.createElement("canvas"), cg = cc.getContext("2d", { willReadFrequently: true });
    let best = { e: 1e9 };
    const tryScale = (s, step, around) => {
      const n = Math.max(4, Math.round(CS * s)); cc.width = cc.height = n; cg.clearRect(0, 0, n, n); cg.drawImage(cut, 0, 0, n, n);
      const cd = cg.getImageData(0, 0, n, n).data, pts = [];
      for (let i = 0; i < n * n; i += Math.max(1, Math.floor(n * n / 900))) if (cd[i * 4 + 3] > 230) pts.push([i % n, (i / n) | 0, cd[i * 4], cd[i * 4 + 1], cd[i * 4 + 2]]);
      if (pts.length < 20) return;
      const sample = pts.filter((_, j) => j % Math.ceil(pts.length / 160) === 0);
      const x0 = around ? around.x - 3 : -n, x1 = around ? around.x + 3 : ow, y0 = around ? around.y - 3 : -n, y1 = around ? around.y + 3 : oh;
      for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) {
        let e = 0, k = 0;
        for (const p of sample) { const X = x + p[0], Y = y + p[1]; if (X < 0 || Y < 0 || X >= ow || Y >= oh) { e += 120; k++; continue; } const q = (Y * ow + X) * 4; e += Math.abs(od[q] - p[2]) + Math.abs(od[q + 1] - p[3]) + Math.abs(od[q + 2] - p[4]); k++; if (e / k > best.e * 1.5 && k > 30) break; }
        e /= k; if (e < best.e) best = { e, s, x, y };
      }
    };
    for (let s = 0.08; s <= 1.6 * Math.max(ow, oh) / CS; s *= 1.06) tryScale(s, 2);
    if (best.s) { const b = best; for (let f = 0.97; f <= 1.031; f += 0.01) tryScale(b.s * f, 1, b); }
    return best.e < 45 ? { s: best.s / ks, x: best.x / ks, y: best.y / ks } : null;     // in original pixels
  }
  // rectSave (the archive): keep the photo as a rectangle around what's painted, instead of a square cut-out
  async function maskEditor(t, done, rectSave) {
    const ob = await thingBlob(t.id, "o");
    if (!ob) { alert("the original photo isn't here, so the mask can't be painted for this one"); return; }
    const oim = await blobImage(ob), k = Math.min(1, 1400 / Math.max(oim.naturalWidth, oim.naturalHeight));
    const W = Math.round(oim.naturalWidth * k), H = Math.round(oim.naturalHeight * k);
    const photo = document.createElement("canvas"); photo.width = W; photo.height = H; photo.getContext("2d").drawImage(oim, 0, 0, W, H);
    const mask = document.createElement("canvas"); mask.width = W; mask.height = H; const mg = mask.getContext("2d");
    const ed = document.createElement("div"); ed.className = "g-masked";
    ed.innerHTML = `<div class="g-row g-tabs"><button type="button" data-mt="keep" class="on">keep</button><button type="button" data-mt="cut">take away</button><button type="button" data-mt="move">move</button>
      <label class="rm-why">brush <input type="range" id="rm-mbr" min="4" max="120" value="28"></label><button type="button" data-mz="1">+</button><button type="button" data-mz="-1">−</button>
      <button type="button" id="rm-mundo">undo</button><button type="button" id="rm-mview">see the cut-out</button><button type="button" id="rm-msave">save</button><button type="button" id="rm-mx">cancel</button><span class="rm-why" id="rm-mst">finding the cut-out…</span></div>
      <div class="g-maskwin"><canvas id="rm-mcv"></canvas></div>`;
    document.body.appendChild(ed);
    const cv = ed.querySelector("#rm-mcv"), g = cv.getContext("2d"); cv.width = W; cv.height = H;
    const win = ed.querySelector(".g-maskwin"), st = ed.querySelector("#rm-mst");
    let tool = "keep", view = false, z = 1, ox = 0, oy = 0; const undo = [];
    const place = () => { cv.style.transform = `translate(${ox}px,${oy}px) scale(${z})`; };
    const fit = () => { z = Math.min(win.clientWidth / W, win.clientHeight / H); ox = (win.clientWidth - W * z) / 2; oy = (win.clientHeight - H * z) / 2; place(); };
    let raf = 0;
    const draw = () => { raf = 0;
      g.clearRect(0, 0, W, H);
      if (view) { g.fillStyle = "#d9d9d9"; g.fillRect(0, 0, W, H); const tmp = document.createElement("canvas"); tmp.width = W; tmp.height = H; const tg = tmp.getContext("2d"); tg.drawImage(photo, 0, 0); tg.globalCompositeOperation = "destination-in"; tg.drawImage(mask, 0, 0); g.drawImage(tmp, 0, 0); return; }
      g.drawImage(photo, 0, 0);
      const tmp = document.createElement("canvas"); tmp.width = W; tmp.height = H; const tg = tmp.getContext("2d");
      tg.fillStyle = "rgba(255,0,120,.45)"; tg.fillRect(0, 0, W, H); tg.globalCompositeOperation = "destination-out"; tg.drawImage(mask, 0, 0); g.drawImage(tmp, 0, 0);
    };
    const redraw = () => { if (!raf) raf = requestAnimationFrame(draw); };
    // the starting mask: the cut-out it has now, laid back onto the photo
    const cb = rectSave ? null : await thingBlob(t.id, "c");
    if (rectSave) { const b = t.cutBox || { x: 0, y: 0, w: W / k, h: H / k }; mg.fillStyle = "#fff"; mg.fillRect(b.x * k, b.y * k, b.w * k, b.h * k); st.textContent = "pink = cropped away. paint to fix it."; }
    else if (cb) {
      const cim = await blobImage(cb), at = t.cutBox || findCut(photo, cim);
      if (at) { const s = at.s * (t.cutBox ? k : 1), cs = cim.naturalWidth; const x = t.cutBox ? at.x * k : at.x, y = t.cutBox ? at.y * k : at.y;
        mg.drawImage(cim, x, y, cs * s, cs * s); mg.globalCompositeOperation = "source-in"; mg.fillStyle = "#fff"; mg.fillRect(0, 0, W, H); mg.globalCompositeOperation = "source-over";
        st.textContent = "pink = taken away. paint to fix it."; }
      else st.textContent = "couldn't line up the old cut-out: paint what to keep";
    } else st.textContent = "paint what to keep";
    fit(); draw();
    const at = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H]; };
    const brush = () => +ed.querySelector("#rm-mbr").value / z;
    const pts = new Map(); let last = null, pan = null, pinch = null;
    win.addEventListener("pointerdown", (e) => {
      win.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { last = null; const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; return; }
      if (tool === "move" || view) { pan = { x: e.clientX, y: e.clientY, ox, oy }; return; }
      undo.push(mg.getImageData(0, 0, W, H)); if (undo.length > 20) undo.shift();
      last = at(e); stroke(last, last);
    });
    const stroke = (a, b) => {
      mg.globalCompositeOperation = tool === "keep" ? "source-over" : "destination-out";
      mg.strokeStyle = "#fff"; mg.lineCap = "round"; mg.lineWidth = brush(); mg.beginPath(); mg.moveTo(a[0], a[1]); mg.lineTo(b[0] + 0.01, b[1]); mg.stroke();
      mg.globalCompositeOperation = "source-over"; redraw();
    };
    win.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, r = win.getBoundingClientRect();
        const f = d / pinch.d, px = pinch.cx - r.left, py = pinch.cy - r.top; ox = px - (px - ox) * f + (cx - pinch.cx); oy = py - (py - oy) * f + (cy - pinch.cy); z *= f; pinch = { d, cx, cy }; place(); return; }
      if (pan) { ox = pan.ox + e.clientX - pan.x; oy = pan.oy + e.clientY - pan.y; place(); return; }
      if (last) { const p = at(e); stroke(last, p); last = p; }
    });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) { last = null; pan = null; } };
    win.addEventListener("pointerup", up); win.addEventListener("pointercancel", up);
    win.addEventListener("wheel", (e) => { e.preventDefault(); const f = Math.exp(-e.deltaY * 0.0015), r = win.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top; ox = px - (px - ox) * f; oy = py - (py - oy) * f; z *= f; place(); }, { passive: false });
    ed.querySelectorAll("[data-mt]").forEach((b) => b.addEventListener("click", () => { tool = b.dataset.mt; ed.querySelectorAll("[data-mt]").forEach((x) => x.classList.toggle("on", x === b)); }));
    ed.querySelectorAll("[data-mz]").forEach((b) => b.addEventListener("click", () => { const f = +b.dataset.mz > 0 ? 1.4 : 1 / 1.4, cx = win.clientWidth / 2, cy = win.clientHeight / 2; ox = cx - (cx - ox) * f; oy = cy - (cy - oy) * f; z *= f; place(); }));
    ed.querySelector("#rm-mundo").addEventListener("click", () => { const u = undo.pop(); if (u) { mg.putImageData(u, 0, 0); redraw(); } });
    ed.querySelector("#rm-mview").addEventListener("click", (e) => { view = !view; e.target.classList.toggle("on", view); redraw(); });
    ed.querySelector("#rm-mx").addEventListener("click", () => ed.remove());
    ed.querySelector("#rm-msave").addEventListener("click", async () => {
      st.textContent = "saving…";
      const soft = document.createElement("canvas"); soft.width = W; soft.height = H; const sg = soft.getContext("2d"); sg.filter = "blur(0.8px)"; sg.drawImage(mask, 0, 0);
      const full = document.createElement("canvas"); full.width = W; full.height = H; const fg = full.getContext("2d"); fg.drawImage(photo, 0, 0); fg.globalCompositeOperation = "destination-in"; fg.drawImage(soft, 0, 0);
      const d = mg.getImageData(0, 0, W, H).data; let x0 = W, y0 = H, x1 = -1, y1 = -1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 < 0) { st.textContent = "nothing is kept yet"; return; }
      if (rectSave) {
        const bw = x1 - x0 + 1, bh = y1 - y0 + 1, rk = Math.min(1, 1000 / Math.max(bw, bh)), out = document.createElement("canvas");
        out.width = Math.round(bw * rk); out.height = Math.round(bh * rk);
        const og = out.getContext("2d"); og.imageSmoothingQuality = "high"; og.drawImage(full, x0, y0, bw, bh, 0, 0, out.width, out.height);
        await rectSave(out, { x: x0 / k, y: y0 / k, w: bw / k, h: bh / k }); ed.remove(); done(); return;
      }
      const side = Math.max(x1 - x0, y1 - y0) + 1, pad = Math.round(side * 0.04), S = side + pad * 2, out = document.createElement("canvas"); out.width = out.height = Math.min(S, 700);
      const sc = out.width / S, bx = x0 - pad - (side - (x1 - x0 + 1)) / 2, by = y0 - pad - (side - (y1 - y0 + 1)) / 2;
      const og = out.getContext("2d"); og.imageSmoothingQuality = "high"; og.drawImage(full, -bx * sc, -by * sc, W * sc, H * sc);
      const px = pixelOf(out);
      t.pixel = px.url; t.color = px.avg; t.px = PIXEL_STYLE; t.cutBy = "mask"; t.cutBox = { s: 1 / (sc * k) * (700 / out.width) * (out.width / 700), x: bx / k, y: by / k };
      t.cutBox.s = 1 / (sc * k);
      await thingPut(t.id, "c", await canvasBlob(out)); cutUrls.delete(t.id);
      logThing(t, "mask fixed by hand"); saveThings(); ed.remove(); done();
    });
  }
  // one thing, big: both versions, its title, date, tags; redo the cut-out; download
  async function openThing(id) {
    const t = things.find((x) => x.id === id), pop = $("rm-tpop");
    if (!t || !pop) return;
    pop.hidden = false;
    pop.innerHTML = `<button type="button" class="rm-x" aria-label="close">×</button>
      <div class="g-tbig"><img class="px" src="${t.pixel}" alt=""><img class="ph" id="rm-tph" alt=""></div>
      <input id="rm-ttitle" value="${esc(t.title)}" placeholder="what is it" aria-label="title">
      <div class="g-row rm-why">no. ${esc(t.acc || "")} · added ${esc(String(t.added || t.date || "").slice(0, 10))}</div>
      <div class="g-row"><label class="rm-why">photographed <input type="date" id="rm-tdate" value="${esc(t.taken || "")}"></label></div>
      <div class="g-row g-tchips" id="rm-tchips"></div>
      <datalist id="rm-tagsl">${[...new Set(things.flatMap((x) => x.tags || []))].sort().map((g) => `<option value="${esc(g)}">`).join("")}</datalist>
      <div class="g-row"><label class="rm-why">whose / from <input id="rm-tfrom" value="${esc(t.from || "")}" placeholder="meemaw, dad's side, a gift from…"></label></div>
      <div class="g-row"><label class="rm-why">where it is now <input id="rm-twhere" value="${esc(t.where || "")}" placeholder="mom's curio cabinet"></label></div>
      <textarea id="rm-tstory" rows="3" placeholder="the story: what it is, where it came from, who remembers it">${esc(t.story || "")}</textarea>
      ${t.log && t.log.length ? `<details class="g-tlog"><summary class="rm-why">history (${t.log.length})</summary>${t.log.slice().reverse().map((l) => `<div class="rm-why">${esc(l.at.slice(0, 10))} · ${esc(l.what)}</div>`).join("")}</details>` : ""}
      ${(() => { const on = sheets.filter((x) => x.cells.includes(t.id)); return on.length ? `<div class="g-row"><span class="rm-why">on ${on.map((x) => esc(x.name)).join(", ")}</span></div>` : ""; })()}
      <div class="g-row"><span class="rm-why">cut-out</span><button type="button" data-tol="-12">less</button><button type="button" data-tol="12">more</button><button type="button" id="rm-trot" title="turn it a quarter turn">rotate ↻</button><button type="button" id="rm-tmask" title="paint what to keep and what to take away">fix the mask</button><span class="rm-why" id="rm-ttolst"></span></div>
      <div class="g-row"><button type="button" id="rm-tdlpx">download pixel</button><button type="button" id="rm-tdlph">download photo</button><button type="button" class="rm-why" id="rm-tdel">delete</button></div>`;
    const ph = $("rm-tph");
    cutUrl(t).then((u) => { if (u) ph.src = u; });
    pop.querySelector(".rm-x").addEventListener("click", () => { pop.hidden = true; });
    const field = (id, key, label) => $(id).addEventListener("change", (e) => { const was = t[key] || "", now = e.target.value.trim(); if (was === now) return; t[key] = now; logThing(t, `${label}: "${was}" → "${now}"`); saveThings(); });
    field("rm-ttitle", "title", "title"); field("rm-tdate", "taken", "photographed"); field("rm-tfrom", "from", "whose / from"); field("rm-twhere", "where", "where it is now"); field("rm-tstory", "story", "story");
    const chips = () => {
      const box = $("rm-tchips");
      box.innerHTML = `<span class="rm-why">tags</span>${(t.tags || []).map((g) => `<button type="button" class="g-chip" data-untag="${esc(g)}" title="take this tag off">${esc(g)} ×</button>`).join("")}<input id="rm-taddtag" list="rm-tagsl" placeholder="add a tag" aria-label="add a tag">`;
      box.querySelectorAll("[data-untag]").forEach((b) => b.addEventListener("click", () => { t.tags = t.tags.filter((g) => g !== b.dataset.untag); logThing(t, "tag taken off: " + b.dataset.untag); saveThings(); chips(); }));
      const inp = $("rm-taddtag");
      const add = () => { const g = inp.value.trim().toLowerCase(); if (!g) return; if (!t.tags.includes(g)) { t.tags.push(g); logThing(t, "tag added: " + g); saveThings(); } chips(); $("rm-taddtag").focus(); };
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); } });
      inp.addEventListener("change", add);
    };
    chips();
    // the cut-out took too much or too little: do it again from the original photo.
    // rotate: turn the original a quarter turn, then cut it out again
    const redo = async (tolStep, turn) => {
      const st = $("rm-ttolst"); st.textContent = "redoing…";
      let orig = await thingBlob(t.id, "o");
      if (!orig) { st.textContent = "the original isn't in this browser"; return; }
      if (turn) {
        const im = await blobImage(orig), cv = document.createElement("canvas");
        cv.width = im.naturalHeight; cv.height = im.naturalWidth;
        const c = cv.getContext("2d"); c.translate(cv.width, 0); c.rotate(Math.PI / 2); c.drawImage(im, 0, 0);
        orig = await canvasBlob(cv, "image/jpeg", 0.9);
        await thingPut(t.id, "o", orig);
      }
      t.tol = Math.max(4, Math.min(140, (t.tol || 40) + tolStep));
      if (t.cutBy === "prepared" && !turn && !tolStep) return;
      delete t.cutBy;
      const cut = cutOut(await blobImage(orig), t.tol), px = pixelOf(cut);
      t.pixel = px.url; t.color = px.avg; t.px = PIXEL_STYLE;
      await thingPut(t.id, "c", await canvasBlob(cut));
      cutUrls.delete(t.id);
      saveThings();
      pop.querySelector(".px").src = t.pixel;
      cutUrl(t).then((u) => { if (u) ph.src = u; });
      const tile = document.querySelector(`.g-thing[data-id="${t.id}"] img`);
      if (tile) tile.src = thingsView.show === "photo" ? await cutUrl(t) : t.pixel;
      st.textContent = turn ? "" : `cutting ${t.tol}`;
    };
    pop.querySelectorAll("[data-tol]").forEach((b) => b.addEventListener("click", () => redo(+b.dataset.tol, false)));
    $("rm-trot").addEventListener("click", () => redo(0, true));
    $("rm-tmask").addEventListener("click", () => maskEditor(t, async () => {
      pop.querySelector(".px").src = t.pixel; cutUrl(t).then((u) => { if (u) ph.src = u; });
      const tile = document.querySelector(`.g-thing[data-id="${t.id}"] img`); if (tile) tile.src = thingsView.show === "photo" ? await cutUrl(t) : t.pixel;
    }));
    const dl = (url, name) => { const a = document.createElement("a"); a.href = url; a.download = name; a.click(); };
    const fname = (t.title || "thing").replace(/[^a-z0-9 _-]+/gi, "").trim().replace(/\s+/g, "-") || "thing";
    // the pixel version, made big (each pixel 10 x 10) so it stays sharp
    $("rm-tdlpx").addEventListener("click", async () => {
      const im = await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = t.pixel; });
      const cv = document.createElement("canvas"); cv.width = cv.height = PIXELS * 10;
      const c = cv.getContext("2d"); c.imageSmoothingEnabled = false; c.drawImage(im, 0, 0, cv.width, cv.height);
      dl(cv.toDataURL("image/png"), fname + "-pixel.png");
    });
    $("rm-tdlph").addEventListener("click", async () => { const u = await cutUrl(t); if (u) dl(u, fname + ".png"); });
    const del = $("rm-tdel");
    del.addEventListener("click", () => {
      if (!confirmTwice(del, "delete?")) return;
      things = things.filter((x) => x !== t); saveThings();
      ["c", "o"].forEach((k) => { shelfDel(thingFile(t.id, k)).catch(() => {}); if (share.code) fetch(fileUrl(thingFile(t.id, k)), { method: "DELETE" }).catch(() => {}); });
      showThings();
    });
  }

  /* ============================================================
     ARCHIVE: your finished artworks (made, not planned or started).
     Like the collection, but for drawings and paintings: each one is
     a rectangle of paper or canvas, so the photo is cropped to the
     edge of the work, not cut out. Started with your 2025 and 2026
     work from your portfolio site (each comes in once; delete it and
     it stays deleted). Catalog number = the year it was made . number.
     The cropped photos (and the originals, to redo a crop) are kept
     in this browser, and online under your save code, like the collection.
     ============================================================ */
  let art = store.get("art", []);           // {id, title, year, size, medium, tags:[], where, story, acc, box:{x,y,w,h}, tol, pixel, color, src, added, log}
  let artView = store.get("artView", { show: "photo", sort: "mine", tag: "" });
  const saveArt = () => { store.set("art", art); store.set("artView", artView); cloudSoon(); };
  const SEED_YEARS = ["2026", "2025"];
  const HIDDEN_TAGS = ["spotlight", "random", "color"];     // the portfolio's behind-the-scenes tags
  function numberArt() {
    if (!caughtUp) return;
    let changed = false;
    art.filter((a) => !a.acc).sort((a, b) => String(a.year || "").localeCompare(String(b.year || "")) || String(a.added || "").localeCompare(String(b.added || ""))).forEach((a) => {
      const y = /^\d{4}$/.test(a.year || "") ? a.year : String(a.added || today()).slice(0, 4);
      const n = art.reduce((m, x) => Math.max(m, x.acc && x.acc.startsWith(y + ".") ? +x.acc.split(".")[1] || 0 : 0), 0);
      a.acc = y + "." + String(n + 1).padStart(3, "0"); changed = true;
    });
    if (changed) saveArt();
  }

  /* THE CROP: the background is whatever plain color is around the edges (a white wall, a table).
     Every row and column that has enough of the work in it counts; the crop is the biggest
     block of those, so specks and shadows near the edge stay out. A picture with no plain
     edge (already cropped) is kept whole. tol = how different from the background counts
     as the work (higher crops in tighter). White paper on a white wall may keep some white:
     "fix the crop" paints it exactly. */
  function findArtBox(img, tol = 16) {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, k = Math.min(1, 700 / Math.max(iw, ih));
    const W = Math.max(1, Math.round(iw * k)), H = Math.max(1, Math.round(ih * k));
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const c = cv.getContext("2d", { willReadFrequently: true }); c.drawImage(img, 0, 0, W, H);
    const d = c.getImageData(0, 0, W, H).data, edge = [];
    for (let x = 0; x < W; x += 2) edge.push(x, (H - 1) * W + x);
    for (let y = 0; y < H; y += 2) edge.push(y * W, y * W + W - 1);
    const mid = (ch) => { const v = edge.map((p) => d[p * 4 + ch]).sort((a, b) => a - b); return v[v.length >> 1]; };
    const bg = [mid(0), mid(1), mid(2)], bgL = (bg[0] + bg[1] + bg[2]) / 3;
    const far = (p) => { const i = p * 4, L = (d[i] + d[i + 1] + d[i + 2]) / 3;
      return Math.max(Math.max(Math.abs(d[i] - L - bg[0] + bgL), Math.abs(d[i + 1] - L - bg[1] + bgL), Math.abs(d[i + 2] - L - bg[2] + bgL)) * 1.6, Math.abs(L - bgL) * 0.8); };
    const whole = { x: 0, y: 0, w: iw, h: ih };
    if (edge.filter((p) => far(p) < tol).length < edge.length * 0.55) return whole;      // no plain edge: it's already cropped
    const cols = new Uint32Array(W), rows = new Uint32Array(H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (far(y * W + x) > tol) { cols[x]++; rows[y]++; }
    const span = (cnt, n, other) => {        // the biggest run of rows (or columns) with the work in them, small gaps allowed
      const on = (i) => cnt[i] > Math.max(2, other * 0.01), gap = Math.max(2, Math.round(n * 0.06));
      let best = null, s = -1, last = -1, mass = 0;
      const close = () => { if (s >= 0 && (!best || mass > best.m)) best = { a: s, b: last, m: mass }; };
      for (let i = 0; i < n; i++) if (on(i)) { if (s < 0 || i - last > gap) { close(); s = i; mass = 0; } last = i; mass += cnt[i]; }
      close(); return best;
    };
    const sx = span(cols, W, H), sy = span(rows, H, W);
    if (!sx || !sy || (sx.b - sx.a) < W * 0.15 || (sy.b - sy.a) < H * 0.15) return whole;
    return { x: Math.round(sx.a / k), y: Math.round(sy.a / k), w: Math.round((sx.b - sx.a + 1) / k), h: Math.round((sy.b - sy.a + 1) / k) };
  }
  // the crop as a picture (longest side up to 1000), and its pixel version (the rectangle fitted in a 48 x 48 square)
  async function artPictures(orig, box) {
    const k = Math.min(1, 1000 / Math.max(box.w, box.h)), out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(box.w * k)); out.height = Math.max(1, Math.round(box.h * k));
    const o = out.getContext("2d"); o.imageSmoothingQuality = "high"; o.drawImage(orig, box.x, box.y, box.w, box.h, 0, 0, out.width, out.height);
    return { blob: await canvasBlob(out), px: artPixel(out) };
  }
  function artPixel(pic) {
    const side = Math.max(pic.width, pic.height), sq = document.createElement("canvas"); sq.width = sq.height = Math.min(side, 700);
    const s = sq.width / side; sq.getContext("2d").drawImage(pic, (side - pic.width) / 2 * s, (side - pic.height) / 2 * s, pic.width * s, pic.height * s);
    return pixelOf(sq);
  }
  // a photo in: keep the original (longest side 1400), find the crop, make the pictures
  async function makeArt(img, fields) {
    const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
    const oc = document.createElement("canvas"); oc.width = Math.round(img.naturalWidth * k); oc.height = Math.round(img.naturalHeight * k);
    oc.getContext("2d").drawImage(img, 0, 0, oc.width, oc.height);
    const box = findArtBox(oc), pics = await artPictures(oc, box), now = new Date().toISOString();
    const a = { id: "ar" + uid().replace(/[^a-z0-9]/g, ""), title: "", year: "", size: "", medium: "", tags: [], where: "", story: "", added: now, box, tol: 16,
      pixel: pics.px.url, color: pics.px.avg, log: [], ...fields };
    a.log.push({ at: now, what: "added" + (fields.src ? " from the portfolio" : "") });
    await thingPut(a.id, "o", await canvasBlob(oc, "image/jpeg", 0.9));
    await thingPut(a.id, "c", pics.blob);
    return a;
  }
  // your 2025 + 2026 work from the portfolio, once each
  async function seedArt(status) {
    if (seedArt.busy || !caughtUp) return false;
    const had = new Set(store.get("artSeeded", []).concat(art.map((a) => a.src).filter(Boolean)));
    const todo = SEED_YEARS.flatMap((y) => worksWithTags([y]).map((w) => ({ w, y }))).filter(({ w }) => !had.has(w.file));
    if (!todo.length) return false;
    seedArt.busy = true;
    for (let i = 0; i < todo.length; i++) {
      const { w, y } = todo[i];
      if (status) status(`bringing in your ${y} work: ${i + 1} of ${todo.length}…`);
      try {
        const img = await new Promise((ok, no) => { const im = new Image(); im.crossOrigin = "anonymous"; im.onload = () => ok(im); im.onerror = no; im.src = w.file; });
        const parts = String(w.details || "").split("::").map((s) => s.trim()).filter(Boolean);
        const a = await makeArt(img, { src: w.file, title: String(w.title || "").replace(/,\s*\d{4}\s*$/, ""), year: y,
          medium: parts.length > 1 ? parts[parts.length - 1] : "", size: parts.slice(0, -1).join(" · ") || (parts.length === 1 ? parts[0] : ""),
          tags: w.tagList.filter((t) => t !== y && !HIDDEN_TAGS.includes(t)).map((t) => t.replace(/-/g, " ")) });
        art.push(a); had.add(w.file); store.set("artSeeded", [...had]); saveArt();
      } catch (e) { console.warn("archive: couldn't bring in", w.file, e); /* try again next time */ }
    }
    seedArt.busy = false;
    return true;
  }
  const artUrls = new Map();
  async function artUrl(a) {
    if (artUrls.has(a.id)) return artUrls.get(a.id);
    const b = await thingBlob(a.id, "c"), u = b ? URL.createObjectURL(b) : "";
    artUrls.set(a.id, u); return u;
  }
  function artCsv() {
    const cols = [["catalog no.", (a) => a.acc], ["title", (a) => a.title], ["year", (a) => a.year], ["size", (a) => a.size], ["medium", (a) => a.medium],
      ["tags", (a) => (a.tags || []).join("; ")], ["where it is now", (a) => a.where || ""], ["notes", (a) => a.story || ""], ["added", (a) => String(a.added || "").slice(0, 10)],
      ["history", (a) => (a.log || []).map((l) => l.at.slice(0, 10) + " " + l.what).join(" | ")], ["id", (a) => a.id]];
    const q = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    return [cols.map((c) => q(c[0])).join(",")].concat(art.slice().sort((a, b) => String(a.acc).localeCompare(String(b.acc))).map((a) => cols.map((c) => q(c[1](a))).join(","))).join("\r\n");
  }
  function sortedArt() {
    let list = artView.tag ? art.filter((a) => (a.tags || []).includes(artView.tag) || a.year === artView.tag) : art.slice();
    const s = artView.sort;
    if (s === "new") list.sort((a, b) => String(b.acc || b.year).localeCompare(String(a.acc || a.year)));
    else if (s === "old") list.sort((a, b) => String(a.acc || a.year).localeCompare(String(b.acc || b.year)));
    else if (s === "az") list.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
    else if (s === "color") list = byHue(list.map((a) => ({ ...a, hex: a.color || "#808080" }))).map((x) => art.find((a) => a.id === x.id));
    return list;
  }
  function showArchive() {
    numberArt();
    const v = $("rm-view");
    const st = (t) => { const e = $("rm-ast"); if (e && root.dataset.page === "archive") e.textContent = t; };
    if (!showArchive.started && caughtUp) { showArchive.started = true; seedArt(st).then((got) => { if (got && root.dataset.page === "archive") showArchive(); }); }
    const parts = `<span class="g-tabs"><button type="button" data-apart="works" class="${artView.part === "grids" ? "" : "on"}">works</button><button type="button" data-apart="grids" class="${artView.part === "grids" ? "on" : ""}">grids</button></span>`;
    const partClicks = () => v.querySelectorAll("[data-apart]").forEach((b) => b.addEventListener("click", () => { artView.part = b.dataset.apart; saveArt(); showArchive(); }));
    if (artView.part === "grids") {       // the grids made on this site: kept apart from the physical works, lined up small
      const made = pieces.filter((p) => (p.cells || []).some(Boolean)).slice().reverse();
      v.innerHTML = `<div class="g-row g-ttop">${parts}<span class="rm-why">${made.length || ""}</span></div>
        <div class="g-things photo g-agrids" id="rm-agrids">${made.map((p) => `<button type="button" class="g-thing" data-g="${p.id}" title="${esc(p.name)}"><img src="${gridImage(p, 168)}" alt="${esc(p.name)}" draggable="false"></button>`).join("")
          || `<p class="rm-empty">no grids yet.</p>`}</div>`;
      partClicks();
      v.querySelectorAll("[data-g]").forEach((b) => b.addEventListener("click", () => { gridState.cur = b.dataset.g; store.set("gridState", gridState); location.hash = "#grids"; }));
      return;
    }
    const years = [...new Set(art.map((a) => a.year).filter(Boolean))].sort().reverse(), tags = [...new Set(art.flatMap((a) => a.tags || []))].sort();
    v.innerHTML = `
      <div class="g-row g-ttop">
        ${parts}
        <label class="g-upload">upload<input type="file" id="rm-afile" accept="image/*" multiple hidden></label>
        <span class="g-tabs"><button type="button" data-ashow="photo" class="${artView.show === "photo" ? "on" : ""}">photo</button><button type="button" data-ashow="pixel" class="${artView.show === "pixel" ? "on" : ""}">pixel</button></span>
        <button type="button" id="rm-acat" title="the whole archive as a spreadsheet file">catalog</button>
        <select id="rm-asort" aria-label="order"><option value="mine">my order</option><option value="new">newest</option><option value="old">oldest</option><option value="az">a to z</option><option value="color">by color</option></select>
        <span class="rm-why" id="rm-ast">${seedArt.busy ? "bringing in your work…" : art.length || ""}</span>
      </div>
      ${years.length + tags.length ? `<div class="g-row g-tabs g-ttags"><button type="button" data-atag="" class="${artView.tag ? "" : "on"}">all</button>${years.concat(tags).map((t) => `<button type="button" data-atag="${esc(t)}" class="${artView.tag === t ? "on" : ""}">${esc(t)}</button>`).join("")}</div>` : ""}
      <div class="g-things${artView.show === "photo" ? " photo" : ""}" id="rm-arts"></div>
      <div class="g-tpop" id="rm-apop" hidden></div>`;
    $("rm-asort").value = artView.sort;
    partClicks();
    const grid = $("rm-arts"), list = sortedArt(), dpr = window.devicePixelRatio || 1;
    grid.style.setProperty("--pxs", Math.floor(GRID_SIZE * 3 * dpr / PIXELS) * PIXELS / dpr + "px");
    grid.innerHTML = list.map((a) => `<button type="button" class="g-thing" data-id="${a.id}" title="${esc(a.title)}${a.year ? ", " + esc(a.year) : ""}"><img src="${artView.show === "photo" ? "" : a.pixel}" alt="${esc(a.title)}" draggable="false"></button>`).join("")
      || `<p class="rm-empty">${art.length ? "nothing with that tag." : seedArt.busy ? "" : "upload a photo of a finished work."}</p>`;
    if (artView.show === "photo") grid.querySelectorAll(".g-thing").forEach(async (b) => { const a = art.find((x) => x.id === b.dataset.id), u = await artUrl(a); b.querySelector("img").src = u || a.pixel; });
    $("rm-afile").addEventListener("change", async (e) => {
      const files = [...e.target.files]; if (!files.length) return;
      for (let i = 0; i < files.length; i++) {
        st(`cropping ${i + 1} of ${files.length}…`);
        try { const img = await blobImage(files[i]); const a = await makeArt(img, { title: files[i].name.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " "), year: String(new Date(files[i].lastModified || Date.now()).getFullYear()) }); art.push(a); saveArt(); }
        catch (err) { console.warn("archive upload", err); st(`couldn't open ${files[i].name}`); await new Promise((r) => setTimeout(r, 1200)); }
      }
      showArchive();
    });
    v.querySelectorAll("[data-ashow]").forEach((b) => b.addEventListener("click", () => { artView.show = b.dataset.ashow; saveArt(); showArchive(); }));
    v.querySelectorAll("[data-atag]").forEach((b) => b.addEventListener("click", () => { artView.tag = b.dataset.atag; saveArt(); showArchive(); }));
    $("rm-asort").addEventListener("change", (e) => { artView.sort = e.target.value; saveArt(); showArchive(); });
    $("rm-acat").addEventListener("click", (e) => {
      if (!confirmTwice(e.currentTarget, "click again to download")) return;
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + artCsv()], { type: "text/csv" }));
      a.download = "archive catalog " + today() + ".csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    });
    // drag one onto another's square to move it there; a tap opens it
    let drag = null;
    grid.addEventListener("pointerdown", (e) => { const b = e.target.closest(".g-thing"); if (!b) return; drag = { b, x: e.clientX, y: e.clientY, moved: false }; b.setPointerCapture(e.pointerId); });
    grid.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 8) return;
      drag.moved = true; drag.b.classList.add("lifted"); drag.b.style.transform = `translate(${dx}px, ${dy}px)`; drag.b.style.pointerEvents = "none";
      const under = document.elementFromPoint(e.clientX, e.clientY), over = under && under.closest("#rm-arts .g-thing");
      grid.querySelectorAll(".over").forEach((x) => x.classList.remove("over")); if (over && over !== drag.b) over.classList.add("over");
    });
    const drop = () => {
      if (!drag) return;
      const { b, moved } = drag; drag = null;
      b.style.pointerEvents = ""; b.style.transform = ""; b.classList.remove("lifted");
      const over = grid.querySelector(".over"); grid.querySelectorAll(".over").forEach((x) => x.classList.remove("over"));
      if (!moved) return openArt(b.dataset.id);
      if (!over) return;
      const kids = [...grid.children]; if (kids.indexOf(b) < kids.indexOf(over)) over.after(b); else over.before(b);
      const ids = [...grid.children].map((x) => x.dataset.id).filter(Boolean);
      art = ids.map((id) => art.find((a) => a.id === id)).concat(art.filter((a) => !ids.includes(a.id)));
      artView.sort = "mine"; $("rm-asort").value = "mine"; saveArt();
    };
    grid.addEventListener("pointerup", drop); grid.addEventListener("pointercancel", drop);
  }
  // one artwork, big: the photo and the pixels, its record, redo the crop, download
  function openArt(id) {
    const a = art.find((x) => x.id === id), pop = $("rm-apop");
    if (!a || !pop) return;
    const log = (what) => { a.updated = new Date().toISOString(); (a.log = a.log || []).push({ at: a.updated, what }); };
    pop.hidden = false;
    pop.innerHTML = `<button type="button" class="rm-x" aria-label="close">×</button>
      <div class="g-tbig"><img class="ph" id="rm-aph" alt=""><img class="px" src="${a.pixel}" alt=""></div>
      <input id="rm-ttitle" value="${esc(a.title)}" placeholder="title" aria-label="title">
      <div class="g-row rm-why">no. ${esc(a.acc || "")} · added ${esc(String(a.added || "").slice(0, 10))}${a.src ? ` · <a href="${esc(a.src)}" target="_blank" rel="noopener">from the portfolio</a>` : ""}</div>
      <div class="g-row"><label class="rm-why">year <input id="rm-ayear" inputmode="numeric" value="${esc(a.year || "")}" style="width:calc(var(--g) * 3)"></label><label class="rm-why">size <input id="rm-asize" value="${esc(a.size || "")}" placeholder="11 x 14 in"></label></div>
      <div class="g-row"><label class="rm-why">medium <input id="rm-amed" value="${esc(a.medium || "")}" placeholder="chalk on raw canvas"></label></div>
      <div class="g-row g-tchips" id="rm-achips"></div>
      <datalist id="rm-atagsl">${[...new Set(art.flatMap((x) => x.tags || []))].sort().map((g) => `<option value="${esc(g)}">`).join("")}</datalist>
      <div class="g-row"><label class="rm-why">where it is now <input id="rm-awhere" value="${esc(a.where || "")}" placeholder="studio, sold, mom's house…"></label></div>
      <textarea id="rm-astory" rows="3" placeholder="notes: how it was made, shows, who has it">${esc(a.story || "")}</textarea>
      ${a.log && a.log.length ? `<details class="g-tlog"><summary class="rm-why">history (${a.log.length})</summary>${a.log.slice().reverse().map((l) => `<div class="rm-why">${esc(l.at.slice(0, 10))} · ${esc(l.what)}</div>`).join("")}</details>` : ""}
      <div class="g-row"><span class="rm-why">crop</span><button type="button" data-atol="-8" title="keep more of the edge">looser</button><button type="button" data-atol="8" title="crop in closer">tighter</button><button type="button" id="rm-awhole">whole photo</button><button type="button" id="rm-arot">rotate ↻</button><button type="button" id="rm-amask" title="paint exactly what to keep">fix the crop</button><span class="rm-why" id="rm-atolst"></span></div>
      <div class="g-row"><button type="button" id="rm-adlph">download photo</button><button type="button" id="rm-adlpx">download pixel</button><button type="button" class="rm-why" id="rm-adel">delete</button></div>`;
    const ph = $("rm-aph"), refresh = async () => {
      artUrls.delete(a.id); const u = await artUrl(a); ph.src = u; pop.querySelector(".px").src = a.pixel;
      const tile = document.querySelector(`#rm-arts .g-thing[data-id="${a.id}"] img`); if (tile) tile.src = artView.show === "photo" ? u : a.pixel;
    };
    artUrl(a).then((u) => { if (u) ph.src = u; });
    pop.querySelector(".rm-x").addEventListener("click", () => { pop.hidden = true; });
    const field = (id, key, label) => $(id).addEventListener("change", (e) => { const was = a[key] || "", now = e.target.value.trim(); if (was === now) return; a[key] = now; log(`${label}: "${was}" → "${now}"`); saveArt(); });
    field("rm-ttitle", "title", "title"); field("rm-ayear", "year", "year"); field("rm-asize", "size", "size"); field("rm-amed", "medium", "medium"); field("rm-awhere", "where", "where it is now"); field("rm-astory", "story", "notes");
    const chips = () => {
      const box = $("rm-achips");
      box.innerHTML = `<span class="rm-why">tags</span>${(a.tags || []).map((g) => `<button type="button" class="g-chip" data-untag="${esc(g)}" title="take this tag off">${esc(g)} ×</button>`).join("")}<input id="rm-aaddtag" list="rm-atagsl" placeholder="add a tag" aria-label="add a tag">`;
      box.querySelectorAll("[data-untag]").forEach((b) => b.addEventListener("click", () => { a.tags = a.tags.filter((g) => g !== b.dataset.untag); log("tag taken off: " + b.dataset.untag); saveArt(); chips(); }));
      const inp = $("rm-aaddtag"), add = () => { const g = inp.value.trim().toLowerCase(); if (!g) return; if (!a.tags.includes(g)) { a.tags.push(g); log("tag added: " + g); saveArt(); } chips(); $("rm-aaddtag").focus(); };
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); } });
      inp.addEventListener("change", add);
    };
    chips();
    // redo the crop from the original: tighter/looser, the whole photo, or a quarter turn
    const redo = async (how, step) => {
      const st = $("rm-atolst"); st.textContent = "redoing…";
      let ob = await thingBlob(a.id, "o");
      if (!ob) { st.textContent = "the original isn't in this browser"; return; }
      let im = await blobImage(ob);
      if (how === "turn") {
        const cv = document.createElement("canvas"); cv.width = im.naturalHeight; cv.height = im.naturalWidth;
        const c = cv.getContext("2d"); c.translate(cv.width, 0); c.rotate(Math.PI / 2); c.drawImage(im, 0, 0);
        ob = await canvasBlob(cv, "image/jpeg", 0.9); await thingPut(a.id, "o", ob); im = await blobImage(ob);
      }
      if (how === "tol") a.tol = Math.max(4, Math.min(140, (a.tol || 16) + step));
      a.box = how === "whole" ? { x: 0, y: 0, w: im.naturalWidth, h: im.naturalHeight } : findArtBox(im, a.tol || 16);
      const pics = await artPictures(im, a.box);
      a.pixel = pics.px.url; a.color = pics.px.avg; await thingPut(a.id, "c", pics.blob);
      log(how === "turn" ? "rotated" : how === "whole" ? "crop: whole photo" : "crop redone"); saveArt(); await refresh();
      st.textContent = how === "tol" ? `cropping at ${a.tol}` : "";
    };
    pop.querySelectorAll("[data-atol]").forEach((b) => b.addEventListener("click", () => redo("tol", +b.dataset.atol)));
    $("rm-awhole").addEventListener("click", () => redo("whole"));
    $("rm-arot").addEventListener("click", () => redo("turn"));
    // fix the crop by hand: the same brush as the collection's mask, saved as a rectangle around what's kept
    $("rm-amask").addEventListener("click", () => maskEditor({ id: a.id, cutBox: a.box }, refresh, async (pic, box) => {
      const px = artPixel(pic); a.pixel = px.url; a.color = px.avg; a.box = box;
      await thingPut(a.id, "c", await canvasBlob(pic)); log("crop fixed by hand"); saveArt();
    }));
    const dl = (url, name) => { const x = document.createElement("a"); x.href = url; x.download = name; x.click(); };
    const fname = (a.title || "artwork").replace(/[^a-z0-9 _-]+/gi, "").trim().replace(/\s+/g, "-") || "artwork";
    $("rm-adlph").addEventListener("click", async () => { const u = await artUrl(a); if (u) dl(u, fname + ".png"); });
    $("rm-adlpx").addEventListener("click", async () => {
      const im = await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = a.pixel; });
      const cv = document.createElement("canvas"); cv.width = cv.height = PIXELS * 10;
      const c = cv.getContext("2d"); c.imageSmoothingEnabled = false; c.drawImage(im, 0, 0, cv.width, cv.height);
      dl(cv.toDataURL("image/png"), fname + "-pixel.png");
    });
    const del = $("rm-adel");
    del.addEventListener("click", () => {
      if (!confirmTwice(del, "delete?")) return;
      art = art.filter((x) => x !== a); saveArt();
      ["c", "o"].forEach((k) => { shelfDel(thingFile(a.id, k)).catch(() => {}); if (share.code) fetch(fileUrl(thingFile(a.id, k)), { method: "DELETE" }).catch(() => {}); });
      showArchive();
    });
  }

  /* HIGH PROTEIN SNACKS: a list to remember (calories + protein, roughly).
     Tap + to put one in today's food. × takes it off the list; add your own. */
  const SNACKS = [
    ["greek yogurt cup, plain (5.3 oz)", 90, 15], ["skyr cup (5.3 oz)", 110, 15], ["cottage cheese, ½ cup", 90, 12],
    ["2 hard-boiled eggs", 140, 12], ["string cheese", 80, 7], ["babybel light", 50, 6],
    ["turkey slices, 3 oz", 90, 15], ["turkey + cheese roll-ups", 140, 15], ["tuna pouch", 80, 17],
    ["beef jerky, 1 oz", 80, 11], ["shrimp cocktail, 3 oz", 85, 18], ["smoked salmon, 2 oz", 70, 11],
    ["edamame, ½ cup", 95, 9], ["chicken breast, 3 oz", 140, 26], ["protein shake (bottle)", 160, 30], ["protein bar", 200, 20]
  ];
  function drawSnacks() {
    const box = $("rm-snacks");
    if (!box) return;
    if (!fit.snacks) { fit.snacks = SNACKS.map(([name, kcal, protein]) => ({ id: uid(), name, kcal, protein })); saveFit(); }
    box.innerHTML = fit.snacks.map((x) => `<div class="g-frow"><span class="g-fname" title="${esc(x.name)}">${esc(x.name)}</span><span class="g-fnum">${x.kcal}</span><span class="g-fnum">${x.protein} g</span><button type="button" class="g-x g-sadd" data-sadd="${x.id}" title="add to food today">+</button><button type="button" class="g-x" data-sdel="${x.id}" aria-label="take off the list">×</button></div>`).join("")
      + `<form class="g-frow g-fadd" id="rm-sadd" autocomplete="off"><input name="name" placeholder="add a snack" aria-label="snack"><input name="kcal" inputmode="numeric" placeholder="cal" aria-label="calories"><input name="protein" inputmode="decimal" placeholder="prot g" aria-label="protein"><button type="submit">add</button></form>`;
    box.querySelectorAll("[data-sadd]").forEach((b) => b.addEventListener("click", () => {
      const x = fit.snacks.find((y) => y.id === b.dataset.sadd), d = dayOf(Date.now());
      fit.food = fit.food || {}; fit.foods = fit.foods || {};
      (fit.food[d] = fit.food[d] || []).push({ id: uid(), name: x.name, kcal: x.kcal, protein: x.protein });
      fit.foods[plain(x.name)] = { name: x.name, kcal: x.kcal, protein: x.protein };
      saveFit(); drawFood();
      b.textContent = "✓"; setTimeout(() => { b.textContent = "+"; }, 900);
    }));
    box.querySelectorAll("[data-sdel]").forEach((b) => b.addEventListener("click", () => {
      if (!confirmTwice(b, "×?")) return;
      fit.snacks = fit.snacks.filter((y) => y.id !== b.dataset.sdel); saveFit(); drawSnacks();
    }));
    const f = $("rm-sadd");
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = f.name.value.trim(); if (!name) return;
      fit.snacks.push({ id: uid(), name, kcal: Math.max(0, parseInt(f.kcal.value, 10) || 0), protein: Math.max(0, parseFloat(f.protein.value) || 0) });
      saveFit(); drawSnacks();
    });
  }


  /* ============================================================
     PIXEL: make pixel art.
     Left: the board (16 to 64 pixels square) and your colors: a color wheel,
     a color code box, the colors you just used, and your color bank.
     Right: a reference picture to look at while you draw: paste a link, or
     use a picture you saved, one of your things, or a file. Zoom way in to
     see someone else's pixels; "trace" puts it faintly under your board.
     Every piece saves by itself (and online under your save code).
     ============================================================ */
  let pixels = store.get("pixels", []);              // {id, name, w, h, px: ["#rrggbb" or "" per pixel], updated}
  let pxState = store.get("pixelState", { cur: "", color: "#222222", tool: "pen", mirror: false, grid: true, recent: [], ref: null, trace: false, traceA: 0.35 });
  const savePx = () => { store.set("pixels", pixels); store.set("pixelState", pxState); cloudSoon(); };
  const newPixelPiece = (w, h, from) => ({ id: uid().replace(/[^a-z0-9]/g, ""), name: from ? from.name + " copy" : "pixel " + (pixels.length + 1), w: from ? from.w : w, h: from ? from.h : h,
    px: from ? from.px.slice() : Array(w * h).fill(""), updated: new Date().toISOString() });
  // sizes to start from: wide like a normal picture, tall, or square
  const PX_SHAPES = [["wide 4:3", [[32, 24], [48, 36], [64, 48], [96, 72], [128, 96]]], ["wide 3:2", [[48, 32], [72, 48], [96, 64], [120, 80]]],
    ["wide 16:9", [[64, 36], [96, 54], [128, 72], [160, 90]]], ["tall 3:4", [[24, 32], [48, 64], [72, 96]]], ["square", [[16, 16], [32, 32], [48, 48], [64, 64]]]];
  const PX_MAX = 256;
  // colors: hex <-> hue/saturation/brightness
  const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  function hsvToHex(h, s, v) {
    const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return toHex(f(5) * 255, f(3) * 255, f(1) * 255);
  }
  function hexToHsv(hex) {
    const [r, g, b] = hexRgb(hex).map((x) => x / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
  }
  let pxRefImg = null, pxRefUrl = "";                 // the reference picture on screen

  /* ============================================================
     WALL: a studio wall. A big white board to put pictures up next to
     each other: drop or paste pictures from your computer, paste a link,
     or put up things you already have (saved pictures, your collection,
     your pixel art, colors from your color bank, a little note).
     Drag to move, the corner to make bigger or smaller.
     Uploaded pictures save here and online under your save code.
     ============================================================ */
  let walls = store.get("walls", []);               // {id, name, items: [{id, kind, src|file|thing|pixel|hex|text, x, y, w, h, ar}], updated}
  let wallState = store.get("wallState", { cur: "", grid: true });
  const saveWalls = () => { store.set("walls", walls); store.set("wallState", wallState); cloudSoon(); };
  const wallFileUrls = new Map();
  async function wallFileUrl(file) {
    if (wallFileUrls.has(file)) return wallFileUrls.get(file);
    let blob = await shelfGet(file).catch(() => null);
    if (!blob && share.code) {
      try { const r = await fetch(fileUrl(file), { cache: "no-store" }); if (r.ok) { blob = await r.blob(); shelfPut(file, blob).catch(() => {}); } } catch (e) {}
    }
    const u = blob ? URL.createObjectURL(blob) : "";
    if (u) wallFileUrls.set(file, u);
    return u;
  }
  // a picture from your computer: made no bigger than 2000 across, kept here and online
  // a picture put up by its link lives on someone else's site. keep our own copy online
  // (item.keep), so if that site ever takes it down the wall shows the copy instead.
  let wallBacking = false;
  async function wallBackupLinks() {
    if (wallBacking || !share.code) return;
    wallBacking = true;
    try {
      for (const wl of walls) for (const it of wl.items) {
        if (it.kind !== "link" || it.keep || it.keepFailed || !/^https?:\/\//i.test(it.src || "")) continue;
        const id = "w" + uid().replace(/[^a-z0-9]/g, "");
        try {
          const r = await fetch("/api/keep/" + encodeURIComponent(share.code) + "/" + id, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ u: it.src }) });
          if (r.ok) it.keep = id; else if (r.status !== 503) it.keepFailed = 1;
        } catch (e) { break; }   // offline: try again next time
        if (it.keep || it.keepFailed) saveWalls();
      }
    } finally { wallBacking = false; }
  }
  async function wallKeep(f) {
    let blob = f;
    try {
      const im = await blobImage(f), iw = im.naturalWidth, ih = im.naturalHeight, k = Math.min(1, 2000 / Math.max(iw, ih));
      if (k < 1 || f.size > 1500000) {
        const cv = document.createElement("canvas"); cv.width = Math.round(iw * k); cv.height = Math.round(ih * k);
        cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height);
        blob = await canvasBlob(cv, "image/webp", 0.9) || blob;
      }
      const file = "w" + uid().replace(/[^a-z0-9]/g, "");
      await shelfPut(file, blob);
      if (share.code) fetch(fileUrl(file), { method: "PUT", headers: { "content-type": blob.type || "image/jpeg" }, body: blob }).catch(() => {});
      wallFileUrls.set(file, URL.createObjectURL(blob));
      return { file, ar: im.naturalWidth / im.naturalHeight };
    } catch (e) { return null; }
  }
  const pixelPicture = (p) => {        // your pixel art as a picture, one screen pixel per pixel (shown sharp)
    const cv = document.createElement("canvas"); cv.width = p.w; cv.height = p.h;
    const c = cv.getContext("2d");
    p.px.forEach((h, i) => { if (h) { c.fillStyle = h; c.fillRect(i % p.w, Math.floor(i / p.w), 1, 1); } });
    return cv.toDataURL("image/png");
  };
  const imgRatio = (src) => new Promise((ok) => { const im = new Image(); im.referrerPolicy = "no-referrer"; im.onload = () => ok(im.naturalWidth / im.naturalHeight || 1); im.onerror = () => ok(0); im.src = src; });

  /* ============================================================
     8 BY 11: printouts for the archive. A letter page (8½ × 11 inches)
     of 1-inch squares. Drag things from your collection into the squares
     (or tap a thing, then tap a square), then print it or download it.
     Printed at real size: each square is exactly one inch.
     ============================================================ */
  const isRock = (t) => /rock/i.test(t.title || "") || (t.tags || []).some((g) => /rock/i.test(g));
  let sheets = store.get("sheets", []);              // {id, name, cols, rows, gap, cells: [thing id or ""], show, lines, caption, updated}
  let sheetState = store.get("sheetState", { cur: "", tag: "" });
  const saveSheets = () => { store.set("sheets", sheets); store.set("sheetState", sheetState); cloudSoon(); };
  const DRAW_PPI = 48;      // the drawing layer: 48 pixels to an inch, same as the pixel versions of your things
  const newSheet = () => ({ id: uid().replace(/[^a-z0-9]/g, ""), name: "sheet " + (sheets.length + 1), cols: 8, rows: 10, gap: 0, cells: Array(80).fill(""),
    show: "photo", lines: true, caption: true, pics: true, drawOn: true, draw: "", updated: new Date().toISOString() });
  // the paper, in inches: 8 by 11 unless it's a poster (24 × 36, either way up)
  const paperW = (sh) => (sh && sh.pw) || 8.5, paperH = (sh) => (sh && sh.ph) || 11, isPoster = (sh) => !!(sh && sh.pw && sh.pw >= 20);
  const sheetKind = (sh) => (isPoster(sh) ? `${sh.pw} × ${sh.ph} poster` : "8 by 11");
  // where each square sits on the paper, in inches (the block of squares is centered)
  const sheetLayout = (sh) => {
    const bw = sh.cols + (sh.cols - 1) * sh.gap, bh = sh.rows + (sh.rows - 1) * sh.gap;
    const x0 = (paperW(sh) - bw) / 2, y0 = (paperH(sh) - bh) / 2;
    return { x0, y0, bw, bh, at: (i) => [x0 + (i % sh.cols) * (1 + sh.gap), y0 + Math.floor(i / sh.cols) * (1 + sh.gap)] };
  };
  const thingSrc = async (t, show) => t.grid ? t.src : show === "pixel" ? t.pixel : (await cutUrl(t)) || t.pixel;
  // what's in a square: one of your things, or one of your grids ("g:" + its id)
  const cellThing = (id) => {
    if (!id) return null;
    if (String(id).startsWith("g:")) { const p = pieces.find((x) => x.id === id.slice(2)); return p ? { id, grid: true, title: p.name, pixel: gridImage(p, 84), src: gridImage(p, 300) } : null; }
    return things.find((x) => x.id === id) || null;
  };

  // the finished page as a picture: 300 dots to an inch (the size printers use)
  async function sheetPicture(sh, dpi, clear) {      // clear: no white paper behind, just the pictures (for printing on tracing paper)
    const cv = document.createElement("canvas"); cv.width = Math.round(paperW(sh) * dpi); cv.height = Math.round(paperH(sh) * dpi);
    const c = cv.getContext("2d"); if (!clear) { c.fillStyle = "#fff"; c.fillRect(0, 0, cv.width, cv.height); }
    const L = sheetLayout(sh), S = dpi;
    for (let i = 0; i < sh.cells.length; i++) {
      if (sh.pics === false) break;
      const t = cellThing(sh.cells[i]); if (!t) continue;
      const src = await thingSrc(t, sh.show); if (!src) continue;
      const im = await new Promise((ok) => { const m = new Image(); m.onload = () => ok(m); m.onerror = () => ok(null); m.src = src; });
      if (!im) continue;
      const [x, y] = L.at(i), k = Math.min(S / im.naturalWidth, S / im.naturalHeight), w = im.naturalWidth * k, h = im.naturalHeight * k;
      c.imageSmoothingEnabled = sh.show !== "pixel" || !!t.grid;
      c.drawImage(im, x * S + (S - w) / 2, y * S + (S - h) / 2, w, h);
    }
    if (sh.lines) {
      c.strokeStyle = "rgba(0,0,0,.22)"; c.lineWidth = Math.max(1, dpi / 150);
      for (let i = 0; i < sh.cols * sh.rows; i++) { const [x, y] = L.at(i); c.strokeRect(x * S, y * S, S, S); }
    }
    if (sh.drawOn !== false && sh.draw) {
      const im = await new Promise((ok) => { const m = new Image(); m.onload = () => ok(m); m.onerror = () => ok(null); m.src = sh.draw; });
      if (im) { c.imageSmoothingEnabled = false; c.drawImage(im, 0, 0, cv.width, cv.height); c.imageSmoothingEnabled = true; }
    }
    if (sh.caption || (sh.titleOn && sh.title)) {
      c.fillStyle = "#777"; c.font = `${Math.round(dpi * 0.09 * Math.max(1, Math.min(paperW(sh), paperH(sh)) / 8.5))}px Helvetica, Arial, sans-serif`; c.textBaseline = "middle";
      const n = sh.cells.filter(Boolean).length, yy = Math.min(paperH(sh) - 0.18, L.y0 + L.bh + (paperH(sh) - L.y0 - L.bh) / 2) * S;
      const titled = sh.titleOn && sh.title, stamp = `${n} thing${n === 1 ? "" : "s"} · ${today()}`;
      if (sh.caption) c.fillText(`${sh.name}`.toLowerCase() + (titled ? " · " + stamp : ""), L.x0 * S, yy);
      const right = titled ? sh.title : sh.caption ? stamp : ""; if (right) c.fillText(right, (L.x0 + L.bw) * S - c.measureText(right).width, yy);
    }
    return cv;
  }

  /* ============================================================
     3 × 4 POSTS (made on the 8 by 11 page): a tall picture the shape of an
     Instagram post (1080 × 1440). Put up things from your collection, your
     grids, pixel art, saved pictures or a picture from your computer; move
     them, make them bigger or smaller; draw on top; download it.
     ============================================================ */
  const POST_DRAW = 4; let POST_W = 1080, POST_H = 1440;      // 3 × 4 post: 1080 × 1440. story: 1080 × 1920. 4 × 3 (wide, for twitter): 1440 × 1080
  const postW = (sh) => (sh && sh.poster ? (sh.poster === "wide" ? 3600 : 2400) : sh && sh.wide ? 1440 : 1080), postH = (sh) => (sh && sh.poster ? (sh.poster === "wide" ? 2400 : 3600) : sh && sh.story ? 1920 : sh && sh.wide ? 1080 : 1440), postKind = (sh) => (sh && sh.poster ? "free poster" : sh && sh.story ? "story" : sh && sh.wide ? "4 × 3 post" : "3 × 4 post");        // the drawing layer: one drawing pixel = 4 post pixels
  const newPost = () => ({ id: uid().replace(/[^a-z0-9]/g, ""), format: "post", name: "post " + (sheets.filter((x) => x.format === "post").length + 1), cells: [], items: [],
    bg: "#ffffff", lines: false, snap: true, pics: true, drawOn: true, draw: "", thumb: "", updated: new Date().toISOString() });
  // free posters (24 × 36, pictures any size): 100 post pixels to an inch, with a 2″ border; downloads at 200 to an inch
  const postUnit = (sh) => (sh && sh.poster ? 100 : 90), postArea = (sh) => sh && sh.poster ? { x0: 200, y0: 200, w: postW(sh) - 400, h: postH(sh) - 400 } : { x0: 0, y0: 0, w: postW(sh), h: postH(sh) };
  // a grid as a picture (its real proportions), for posts
  const gridImage = (pc, max) => {
    const k = max / Math.max(pc.wIn, pc.hIn), cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(pc.wIn * k)); cv.height = Math.max(1, Math.round(pc.hIn * k));
    const c = cv.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, cv.width, cv.height);
    const cw = cv.width / pc.cols, ch = cv.height / pc.rows;
    pc.cells.forEach((h, i) => { if (h) { c.fillStyle = h; c.fillRect((i % pc.cols) * cw, Math.floor(i / pc.cols) * ch, cw + 0.5, ch + 0.5); } });
    c.strokeStyle = "rgba(0,0,0,.18)"; c.lineWidth = 1;
    for (let x = 0; x <= pc.cols; x++) { c.beginPath(); c.moveTo(Math.round(x * cw) + 0.5, 0); c.lineTo(Math.round(x * cw) + 0.5, cv.height); c.stroke(); }
    for (let y = 0; y <= pc.rows; y++) { c.beginPath(); c.moveTo(0, Math.round(y * ch) + 0.5); c.lineTo(cv.width, Math.round(y * ch) + 0.5); c.stroke(); }
    return cv.toDataURL("image/png");
  };
  const postItemSrc = async (it) => {
    if (it.kind === "thing") { const t = things.find((x) => x.id === it.ref); return t ? (it.show === "pixel" ? t.pixel : (await cutUrl(t)) || t.pixel) : ""; }
    if (it.kind === "grid") { const p = pieces.find((x) => x.id === it.ref); return p ? gridImage(p, 1080) : ""; }
    if (it.kind === "pixel") { const p = pixels.find((x) => x.id === it.ref); return p ? pixelPicture(p) : ""; }
    if (it.kind === "file") return wallFileUrl(it.ref);
    if (it.kind === "art") { const a = art.find((x) => x.id === it.ref); return a ? (await artUrl(a)) || a.pixel : ""; }
    return it.ref || "";
  };
  const sharp = (it) => it.kind === "pixel" || (it.kind === "thing" && it.show === "pixel");
  async function postPicture(sh, scale) {
    const PH = postH(sh), PW = postW(sh);
    const cv = document.createElement("canvas"); cv.width = Math.round(PW * scale); cv.height = Math.round(PH * scale);
    const c = cv.getContext("2d"); c.fillStyle = sh.bg || "#fff"; c.fillRect(0, 0, cv.width, cv.height);
    let skipped = 0;
    if (sh.pics !== false) for (const it of sh.items) {
      const src = await postItemSrc(it); if (!src) continue;
      const im = await new Promise((ok) => { const m = new Image(); m.crossOrigin = /^https?:/i.test(src) ? "anonymous" : null; m.referrerPolicy = "no-referrer"; m.onload = () => ok(m); m.onerror = () => ok(null); m.src = src; });
      if (!im) { skipped++; continue; }
      c.imageSmoothingEnabled = !sharp(it);
      c.drawImage(im, it.x * scale, it.y * scale, it.w * scale, it.h * scale);
    }
    c.imageSmoothingEnabled = true;
    if (sh.lines) {
      c.strokeStyle = "rgba(0,0,0,.2)"; c.lineWidth = Math.max(1, scale);
      const step = postUnit(sh) * scale;
      for (let x = step; x < cv.width - 1; x += step) { c.beginPath(); c.moveTo(Math.round(x) + 0.5, 0); c.lineTo(Math.round(x) + 0.5, cv.height); c.stroke(); }
      for (let y = step; y < cv.height - 1; y += step) { c.beginPath(); c.moveTo(0, Math.round(y) + 0.5); c.lineTo(cv.width, Math.round(y) + 0.5); c.stroke(); }
    }
    if (sh.drawOn !== false && sh.draw) {
      const im = await new Promise((ok) => { const m = new Image(); m.onload = () => ok(m); m.onerror = () => ok(null); m.src = sh.draw; });
      if (im) { c.imageSmoothingEnabled = false; c.drawImage(im, 0, 0, cv.width, cv.height); }
    }
    if (sh.poster && sh.titleOn && sh.title) {
      const A = postArea(sh); c.fillStyle = "#777"; c.font = `${Math.round(25 * scale)}px Helvetica, Arial, sans-serif`; c.textBaseline = "top"; c.textAlign = "right";
      c.fillText(sh.title, (A.x0 + A.w) * scale, (A.y0 + A.h + 8) * scale); c.textAlign = "left";
    }
    cv.skipped = skipped;
    return cv;
  }

  /* zoom on a page or post: − fit + buttons, pinch on the trackpad or ⌘/ctrl + scroll.
     box = the window you look through (scrolls when zoomed in); redraw(z) draws at that zoom */
  const sheetZoom = new Map();      // per page, while you're here (not saved)
  const posterBoxW = () => Math.max(9 * GRID_SIZE, $("rm-view").clientWidth - (window.innerWidth > 700 ? 14 * GRID_SIZE : 0));     // the poster's window: everything left of the side list
  function zoomable(sh, box, redraw) {
    const get = () => sheetZoom.get(sh.id) || 1;
    const zoomTo = (z, cx, cy) => {
      z = Math.max(1, Math.min(12, z)); const old = get(); if (Math.abs(z - old) < 0.001) return;
      const r = box.getBoundingClientRect(), el = box.firstElementChild;
      if (cx == null) { cx = r.left + r.width / 2; cy = r.top + r.height / 2; }
      const c1 = el.getBoundingClientRect(), fx = (cx - c1.left) / c1.width, fy = (cy - c1.top) / c1.height;     // the spot under the pointer stays put
      sheetZoom.set(sh.id, z); redraw();
      const c2 = el.getBoundingClientRect();
      box.scrollLeft += c2.left + fx * c2.width - cx; box.scrollTop += c2.top + fy * c2.height - cy;
      box.classList.toggle("zoomed", z > 1.01);
      const lab = document.getElementById("rm-szlab"); if (lab) lab.textContent = z > 1.01 ? Math.round(z * 100) + "%" : "";
    };
    box.addEventListener("wheel", (e) => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); zoomTo(get() * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY); }, { passive: false });
    document.querySelectorAll("[data-sz]").forEach((b) => b.addEventListener("click", () => { const d = +b.dataset.sz; zoomTo(d ? get() * (d > 0 ? 1.5 : 1 / 1.5) : 1); }));
    box.classList.toggle("zoomed", get() > 1.01);
    return get;
  }
  const zoomButtons = `<span class="g-tabs g-szoom"><button type="button" data-sz="-1" aria-label="zoom out">−</button><button type="button" data-sz="0" title="see all of it">fit</button><button type="button" data-sz="1" aria-label="zoom in">+</button><span class="rm-why" id="rm-szlab"></span></span>`;
  const titleControls = (sh) => `<label class="rm-why"><input type="checkbox" id="rm-stitleon"${sh.titleOn ? " checked" : ""}> title</label><input id="rm-stitle" class="g-stitle" value="${esc(sh.title || "")}" placeholder="a few words, bottom right" aria-label="title"${sh.titleOn ? "" : " hidden"}>`;
  const bindTitle = (sh, redraw, touch) => {
    $("rm-stitleon").addEventListener("change", (e) => { sh.titleOn = e.target.checked; $("rm-stitle").hidden = !sh.titleOn; if (sh.titleOn) $("rm-stitle").focus(); touch(); redraw(); });
    $("rm-stitle").addEventListener("input", (e) => { sh.title = e.target.value; touch(); redraw(); });
  };

  function showPost(sh) {
    POST_H = postH(sh); POST_W = postW(sh);
    const v = $("rm-view"), G = GRID_SIZE;
    let sel = null, tool = "pen", mode = sheetState.mode === "draw" ? "draw" : "arrange";
    const src = sheetState.postSrc || "things";
    v.innerHTML = `
      <div class="g-row g-stop">
        <select id="rm-spick" aria-label="your pages and posts">${sheets.map((x) => `<option value="${x.id}"${x.id === sh.id ? " selected" : ""}>${esc(x.name)}${x.format === "post" ? (x.poster ? (x.poster === "wide" ? " (free 36 × 24)" : " (free 24 × 36)") : x.story ? " (story)" : x.wide ? " (4 × 3)" : " (3 × 4)") : isPoster(x) ? ` (${x.pw} × ${x.ph})` : ""}</option>`).join("")}</select>
        <input id="rm-sname" value="${esc(sh.name)}" aria-label="name"><button type="button" id="rm-sgal" title="all your pages, posts and stories, small">gallery</button>
        <select id="rm-snew" aria-label="make a new one"><option value="">new…</option><option value="letter">8 by 11 page</option><option value="poster">poster 24 × 36 (tall)</option><option value="posterw">poster 36 × 24 (wide)</option><option value="free">free poster 24 × 36 (tall)</option><option value="freew">free poster 36 × 24 (wide)</option><option value="post">3 × 4 post</option><option value="wide">4 × 3 post (wide)</option><option value="story">story (9 × 16)</option></select>
        <button type="button" id="rm-scopy">copy</button>
        <button type="button" id="rm-spng" title="${sh.poster ? `${postW(sh) * 2} × ${postH(sh) * 2}, 200 dots to an inch (for the print shop)` : `${postW(sh)} × ${postH(sh)}${sh.wide ? "" : ", the size Instagram uses"}`}">download</button>
        <button type="button" id="rm-pboth" title="two files: one with your collection things as photos, one as pixels">download both</button>
        <button type="button" id="rm-sdel" class="rm-why">delete</button>
      </div>
      <div class="g-row g-slayers">
        <label class="rm-why">squares across <select id="rm-pacross">${[...new Set([4, 6, 8, 10, 12, 15, 18, 20, 24, 30, 32, 36, sh.across || 4])].sort((a, b) => a - b).map((n) => `<option${n === (sh.across || 4) ? " selected" : ""}>${n}</option>`).join("")}</select></label>
        <button type="button" id="rm-pall" title="every thing in your collection, tiny, in order, each in its own square">add all my things</button>
        <span class="g-tabs"><span class="rm-why">collection as</span><button type="button" data-pall="photo" class="${(sh.show || "photo") === "photo" ? "on" : ""}">photo</button><button type="button" data-pall="pixel" class="${sh.show === "pixel" ? "on" : ""}">pixel</button></span>
        <label class="rm-why">background <input type="color" id="rm-pbg" value="${esc(sh.bg || "#ffffff")}"></label>
        <span class="rm-why">layers</span>
        <label><input type="checkbox" id="rm-spics"${sh.pics !== false ? " checked" : ""}> pictures</label>
        <label><input type="checkbox" id="rm-slines"${sh.lines ? " checked" : ""}> grid</label>
        <label><input type="checkbox" id="rm-sdrawon"${sh.drawOn !== false ? " checked" : ""}> drawing</label>
        <label class="rm-why"><input type="checkbox" id="rm-psnap"${sh.snap !== false ? " checked" : ""}> line up</label>
        ${sh.poster ? titleControls(sh) : ""}${zoomButtons}
        <span class="g-tabs"><button type="button" data-smode="arrange">arrange</button><button type="button" data-smode="draw">draw</button></span>
        <span class="rm-why" id="rm-scount"></span>
      </div>
      <div class="g-row g-sdtools" id="rm-sdtools" hidden>
        <span class="g-tabs"><button type="button" data-stool="pen">pen</button><button type="button" data-stool="erase">eraser</button></span>
        <select id="rm-sbrush" aria-label="pen size">${[1, 2, 3, 4, 6].map((n) => `<option value="${n}"${(sheetState.brush || 1) === n ? " selected" : ""}>${n} px</option>`).join("")}</select>
        <input type="color" id="rm-scolor" value="${sheetState.color || "#000000"}" aria-label="color">
        <button type="button" id="rm-sundo">undo</button><button type="button" id="rm-sdclear" class="rm-why">clear drawing</button>
      </div>
      <div class="g-row g-psel" id="rm-psel"></div>
      <div class="g-swork">
        <div class="g-zoombox" id="rm-pzoom"><div class="g-post" id="rm-post"><div class="g-plines"></div><div class="g-pborder" ${sh.poster ? "" : "hidden"}></div><span class="g-ptitle" hidden></span></div></div>
        <div class="g-sside">
          <div class="g-row g-tabs g-stags">${[["things", "collection"], ["art", "archive"], ["grids", "grids"], ["pixel", "pixel art"], ["saved", "saved pictures"]].map(([k, l]) => `<button type="button" data-psrc="${k}"${k === src ? ' class="on"' : ""}>${l}</button>`).join("")}<label class="g-upload">a picture<input type="file" accept="image/*" multiple hidden id="rm-pfile"></label></div>
          <div class="g-sthings g-psrc" id="rm-psrc"></div>
          <p class="rm-why">drag a picture onto the post, or tap it to put it in the middle. drag to move, the corner to make bigger or smaller.</p>
        </div>
        <div class="g-sswatch" id="rm-sswatch" hidden></div>
      </div>`;
    const post = $("rm-post");
    let S = 1, zoomOf = null;          // screen pixels per post pixel
    const half = postUnit(sh) / 2, A = postArea(sh);
    const snapTo = (n) => sh.snap !== false ? Math.round(n / half) * half : Math.round(n);
    const touch = () => { sh.updated = new Date().toISOString(); saveSheets(); thumbSoon(); $("rm-scount").textContent = `${sh.items.length} picture${sh.items.length === 1 ? "" : "s"} · saved ✓`; };
    let thumbT = 0;
    const thumbSoon = () => { clearTimeout(thumbT); thumbT = setTimeout(async () => { try { const cv = await postPicture(sh, 0.1); sh.thumb = cv.toDataURL("image/jpeg", 0.8); saveSheets(); } catch (e) {} }, 1500); };
    const els = new Map();
    const drawItem = async (it) => {
      let el = els.get(it.id);
      if (!el) {
        el = document.createElement("div"); el.className = "g-pitem"; el.dataset.id = it.id;
        el.innerHTML = `<img alt="" draggable="false"><i class="g-whandle" aria-hidden="true"></i>`;
        post.insertBefore(el, dcv); els.set(it.id, el);
        const s = await postItemSrc(it), img = el.querySelector("img");
        img.referrerPolicy = "no-referrer"; if (s) img.src = s; else el.classList.add("g-wgone");
      }
      el.querySelector("img").style.imageRendering = sharp(it) ? "pixelated" : "";
      el.style.left = it.x * S + "px"; el.style.top = it.y * S + "px"; el.style.width = it.w * S + "px"; el.style.height = it.h * S + "px";
      el.style.zIndex = sh.items.indexOf(it) + 1;
      el.classList.toggle("on", sel === it);
    };
    const drawAll = () => {
      const avail = Math.min(sh.poster ? posterBoxW() - 2 * G : $("rm-view").clientWidth - (window.innerWidth >= 1100 ? 22 * G : 0), Math.max(12 * G, (window.innerHeight - (sh.poster ? 8 : 6) * G) * POST_W / POST_H));
      const w0 = Math.max(9 * G, Math.floor(avail / (3 * G / 2)) * (3 * G / 2)), w = w0 * (zoomOf ? zoomOf() : 1);     // stays 3 × 4 and on the grid
      S = w / POST_W;
      const zb = $("rm-pzoom"); zb.classList.toggle("poster", !!sh.poster);
      zb.parentNode.classList.toggle("poster", !!sh.poster);
      if (sh.poster) { zb.style.width = ""; zb.style.height = Math.max(w0 * POST_H / POST_W, window.innerHeight - 6 * G) + "px"; }
      else { zb.style.width = w0 + "px"; zb.style.height = w0 * POST_H / POST_W + "px"; }
      post.style.width = w + "px"; post.style.height = w * POST_H / POST_W + "px"; post.style.background = sh.bg || "#fff";
      post.style.setProperty("--pstep", w * postUnit(sh) / POST_W + "px");
      if (sh.poster) {
        const b = post.querySelector(".g-pborder"); Object.assign(b.style, { left: A.x0 * S + "px", top: A.y0 * S + "px", width: A.w * S + "px", height: A.h * S + "px" });
        const t = post.querySelector(".g-ptitle"); t.hidden = !(sh.titleOn && sh.title); t.textContent = sh.title || "";
        Object.assign(t.style, { right: (POST_W - A.x0 - A.w) * S + "px", top: (A.y0 + A.h + 8) * S + "px", fontSize: Math.max(6, 25 * S) + "px" });
      }
      post.classList.toggle("lines", !!sh.lines); post.classList.toggle("nopics", sh.pics === false);
      dcv.style.display = sh.drawOn === false ? "none" : "";
      els.forEach((el, id) => { if (!sh.items.some((i) => i.id === id)) { el.remove(); els.delete(id); } });
      sh.items.forEach(drawItem);
      drawSel();
      $("rm-scount").textContent = `${sh.items.length} picture${sh.items.length === 1 ? "" : "s"} · saved ✓`;
    };
    const drawSel = () => {
      els.forEach((el, id) => el.classList.toggle("on", !!sel && sel.id === id));
      const box = $("rm-psel");
      if (!sel) { box.innerHTML = ""; return; }
      box.innerHTML = `<button type="button" data-ps="front">to front</button><button type="button" data-ps="back">to back</button><button type="button" data-ps="copy">copy</button>
        ${sel.kind === "thing" ? `<button type="button" data-ps="show">${sel.show === "pixel" ? "photo" : "pixels"}</button>` : ""}
        <button type="button" data-ps="fill" title="as wide as the post">full width</button><button type="button" data-ps="center">center</button>
        <button type="button" data-ps="down" class="rm-why">take off</button>`;
      box.querySelectorAll("[data-ps]").forEach((b) => b.addEventListener("click", () => {
        const k = b.dataset.ps, i = sh.items.indexOf(sel);
        if (k === "front") { sh.items.splice(i, 1); sh.items.push(sel); }
        else if (k === "back") { sh.items.splice(i, 1); sh.items.unshift(sel); }
        else if (k === "copy") { const c = { ...sel, id: uid(), x: sel.x + half, y: sel.y + half }; sh.items.push(c); sel = c; }
        else if (k === "show") { sel.show = sel.show === "pixel" ? "photo" : "pixel"; const el = els.get(sel.id); if (el) { el.remove(); els.delete(sel.id); } }
        else if (k === "fill") { const ar = sel.w / sel.h; sel.x = 0; sel.w = POST_W; sel.h = Math.round(POST_W / ar); }
        else if (k === "center") { sel.x = Math.round((POST_W - sel.w) / 2); sel.y = Math.round((POST_H - sel.h) / 2); }
        else if (k === "down") { sh.items.splice(i, 1); sel = null; }
        touch(); drawAll();
      }));
    };
    const ratioOf = (s) => new Promise((ok) => { if (!s) return ok(1); const m = new Image(); m.referrerPolicy = "no-referrer"; m.onload = () => ok(m.naturalWidth / m.naturalHeight || 1); m.onerror = () => ok(1); m.src = s; });
    const add = async (it, at) => {
      const ar = await ratioOf(await postItemSrc(it)), w = sh.poster ? (it.kind === "thing" ? 100 : 300) : it.kind === "thing" ? 360 : 540, h = Math.round(w / ar);
      if (!at && it.kind === "thing") {      // clicked, not dragged: the next empty square, in order
        const n = sh.across || 4, cell = A.w / n, rows = Math.floor(A.h / cell), used = new Set(sh.items.map((x) => x.slot).filter((x) => x != null));
        let slot = 0; while (used.has(slot) && slot < n * rows) slot++;
        if (slot < n * rows) {
          const k = Math.min(cell / (ar >= 1 ? 1 : 1 / ar), cell), ww = Math.round(ar >= 1 ? k : k * ar), hh = Math.round(ar >= 1 ? k / ar : k);
          const full = { id: uid(), show: sh.show || "photo", ...it, slot, w: ww, h: hh, x: Math.round(A.x0 + (slot % n) * cell + (cell - ww) / 2), y: Math.round(A.y0 + Math.floor(slot / n) * cell + (cell - hh) / 2) };
          sh.items.push(full); sel = full; touch(); drawAll(); return;
        }
      }
      const nudge = at ? 0 : (sh.items.length % 6) * half * 2;      // tapped twice: don't land exactly on the last one
      const cx = at ? at[0] : POST_W / 2 + nudge, cy = at ? at[1] : POST_H / 2 + nudge;
      const full = { id: uid(), show: sh.show || "photo", ...it, w, h, x: snapTo(cx - w / 2), y: snapTo(cy - h / 2) };
      sh.items.push(full); sel = full; touch(); drawAll();
    };

    /* ---- where pictures come from ---- */
    const sources = (k) => k === "things" ? things.map((t) => ({ kind: "thing", ref: t.id, thumb: t.pixel, px: true, title: t.title }))
      : k === "art" ? art.slice().sort((a, b) => String(a.acc || "").localeCompare(String(b.acc || ""))).map((a) => ({ kind: "art", ref: a.id, thumb: a.pixel, px: true, title: a.title || "" }))
      : k === "grids" ? pieces.map((p) => ({ kind: "grid", ref: p.id, thumb: gridThumb(p), title: p.name }))
      : k === "pixel" ? pixels.map((p) => ({ kind: "pixel", ref: p.id, thumb: pixelPicture(p), px: true, title: p.name }))
      : collection.filter((w) => w.img || w.thumb).slice().reverse().map((w) => ({ kind: "pic", ref: w.img || w.thumb, thumb: w.thumb || w.img, title: w.title || "" }));
    let list = [];
    const drawSrc = (k) => {
      sheetState.postSrc = k; saveSheets();
      v.querySelectorAll("[data-psrc]").forEach((b) => b.classList.toggle("on", b.dataset.psrc === k));
      list = sources(k);
      $("rm-psrc").innerHTML = list.map((x, i) => `<button type="button" draggable="true" data-pi="${i}" title="${esc(x.title)}"><img src="${esc(x.thumb)}" alt="" draggable="false" referrerpolicy="no-referrer"${x.px ? "" : ' style="image-rendering:auto"'}></button>`).join("") || `<p class="rm-empty">nothing here yet.</p>`;
    };
    v.querySelectorAll("[data-psrc]").forEach((b) => b.addEventListener("click", () => drawSrc(b.dataset.psrc)));
    $("rm-psrc").addEventListener("click", (e) => { const b = e.target.closest("[data-pi]"); if (b) { const x = list[+b.dataset.pi]; add({ kind: x.kind, ref: x.ref }); } });
    let dragIt = null;
    $("rm-psrc").addEventListener("dragstart", (e) => { const b = e.target.closest("[data-pi]"); if (!b) return; dragIt = list[+b.dataset.pi]; e.dataTransfer.setData("text/plain", "pic"); e.dataTransfer.effectAllowed = "copy"; });
    const toPost = (cx, cy) => { const r = post.getBoundingClientRect(); return [(cx - r.left) / S, (cy - r.top) / S]; };
    post.addEventListener("dragover", (e) => { e.preventDefault(); post.classList.add("drop"); });
    post.addEventListener("dragleave", () => post.classList.remove("drop"));
    post.addEventListener("drop", async (e) => {
      e.preventDefault(); post.classList.remove("drop");
      const at = toPost(e.clientX, e.clientY);
      if (dragIt) { const x = dragIt; dragIt = null; return add({ kind: x.kind, ref: x.ref }, at); }
      for (const f of [...e.dataTransfer.files].filter((f) => /^image\//.test(f.type))) { const kept = await wallKeep(f); if (kept) await add({ kind: "file", ref: kept.file }, at); }
    });
    $("rm-pfile").addEventListener("change", async (e) => { for (const f of [...e.target.files]) { const kept = await wallKeep(f); if (kept) await add({ kind: "file", ref: kept.file }); } e.target.value = ""; });

    /* ---- moving and sizing ---- */
    let act = null;
    post.addEventListener("pointerdown", (e) => {
      if (mode === "draw") return;
      const el = e.target.closest(".g-pitem"), it = el && sh.items.find((i) => i.id === el.dataset.id);
      if (!it) { if (sel) { sel = null; drawSel(); } return; }
      e.preventDefault(); post.setPointerCapture(e.pointerId);
      if (sel !== it) { sel = it; drawSel(); }
      act = { it, size: e.target.classList.contains("g-whandle"), x: e.clientX, y: e.clientY, ix: it.x, iy: it.y, iw: it.w, ih: it.h, moved: false };
    });
    post.addEventListener("pointermove", (e) => {
      if (!act) return;
      const dx = (e.clientX - act.x) / S, dy = (e.clientY - act.y) / S, it = act.it; act.moved = true; if (Math.abs(dx) + Math.abs(dy) > 4) it.slot = null;
      if (act.size) { it.w = Math.max(half, snapTo(act.iw + dx)); it.h = Math.max(10, Math.round(it.w * act.ih / act.iw)); }
      else { it.x = snapTo(act.ix + dx); it.y = snapTo(act.iy + dy); }
      drawItem(it);
    });
    const up = () => { if (act) { if (act.moved) touch(); act = null; } };
    post.addEventListener("pointerup", up); post.addEventListener("pointercancel", up);
    const keys = (e) => {
      if (root.dataset.page !== "sheet" || !document.getElementById("rm-post")) return document.removeEventListener("keydown", keys);
      if (/input|select|textarea/i.test(e.target.tagName)) return;
      if (mode === "draw" && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); $("rm-sundo").click(); return; }
      if (!sel) return;
      if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); sh.items = sh.items.filter((i) => i !== sel); sel = null; touch(); drawAll(); return; }
      const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (mv) { e.preventDefault(); const st = sh.snap !== false ? half : (e.shiftKey ? 10 : 1); sel.x += mv[0] * st; sel.y += mv[1] * st; drawItem(sel); touch(); }
    };
    document.addEventListener("keydown", keys);

    /* ---- drawing on top ---- */
    const DW = POST_W / POST_DRAW, DH = POST_H / POST_DRAW;
    const dcv = document.createElement("canvas"); dcv.width = DW; dcv.height = DH; dcv.className = "g-sdraw";
    post.appendChild(dcv);
    const dctx = dcv.getContext("2d", { willReadFrequently: true });
    if (sh.draw) { const m = new Image(); m.onload = () => dctx.drawImage(m, 0, 0); m.src = sh.draw; }
    const dundo = []; let stroke = null;
    const keepDrawing = () => { const d = dctx.getImageData(0, 0, DW, DH).data; let any = false; for (let i = 3; i < d.length; i += 4) if (d[i]) { any = true; break; } sh.draw = any ? dcv.toDataURL("image/png") : ""; touch(); };
    const dot = (x, y) => { const n = sheetState.brush || 1, x0 = x - Math.floor((n - 1) / 2), y0 = y - Math.floor((n - 1) / 2); if (tool === "erase") dctx.clearRect(x0, y0, n, n); else { dctx.fillStyle = sheetState.color || "#000"; dctx.fillRect(x0, y0, n, n); } };
    const line = (a, b) => { let [x0, y0] = a; const [x1, y1] = b, dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let err = dx + dy;
      for (;;) { dot(x0, y0); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } } };
    const at = (e) => { const r = dcv.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) / r.width * DW), Math.floor((e.clientY - r.top) / r.height * DH)]; };
    dcv.addEventListener("pointerdown", (e) => { if (mode !== "draw") return; e.preventDefault(); dcv.setPointerCapture(e.pointerId); dundo.push(dctx.getImageData(0, 0, DW, DH)); if (dundo.length > 20) dundo.shift(); stroke = at(e); dot(...stroke); });
    dcv.addEventListener("pointermove", (e) => { if (!stroke) return; const p = at(e); line(stroke, p); stroke = p; });
    const endStroke = () => { if (stroke) { stroke = null; keepDrawing(); } };
    dcv.addEventListener("pointerup", endStroke); dcv.addEventListener("pointercancel", endStroke);
    $("rm-sundo").addEventListener("click", () => { if (!dundo.length) return; dctx.putImageData(dundo.pop(), 0, 0); keepDrawing(); });
    const dclr = $("rm-sdclear");
    dclr.addEventListener("click", () => { if (!confirmTwice(dclr, "clear it?")) return; dundo.push(dctx.getImageData(0, 0, DW, DH)); dctx.clearRect(0, 0, DW, DH); keepDrawing(); });
    const markMode = () => {
      v.querySelectorAll("[data-smode]").forEach((b) => b.classList.toggle("on", b.dataset.smode === mode));
      v.querySelectorAll("[data-stool]").forEach((b) => b.classList.toggle("on", b.dataset.stool === tool));
      $("rm-sdtools").hidden = $("rm-sswatch").hidden = mode !== "draw";
      post.classList.toggle("drawing", mode === "draw");
      if (mode === "draw") { sel = null; drawSel(); if (sh.drawOn === false) { sh.drawOn = true; $("rm-sdrawon").checked = true; touch(); drawAll(); } }
    };
    const pal = palettes.flatMap((p) => p.hexes), bank = [...new Set(byHue([...new Set(colors.map((c) => c.hex))].map((hex) => ({ hex }))).map((c) => c.hex))];
    $("rm-sswatch").innerHTML = [...new Set(["#000000", "#ffffff", ...pal, ...bank])].map((h) => `<button type="button" data-sc="${esc(h)}" style="background:${esc(h)}" title="${esc(h)}"></button>`).join("");
    $("rm-sswatch").addEventListener("click", (e) => { const b = e.target.closest("[data-sc]"); if (!b) return; sheetState.color = b.dataset.sc; $("rm-scolor").value = b.dataset.sc; tool = "pen"; saveSheets(); markMode(); });
    $("rm-scolor").addEventListener("input", (e) => { sheetState.color = e.target.value; tool = "pen"; saveSheets(); markMode(); });
    $("rm-sbrush").addEventListener("change", (e) => { sheetState.brush = +e.target.value; saveSheets(); });
    v.querySelectorAll("[data-smode]").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.smode; sheetState.mode = mode; saveSheets(); markMode(); }));
    v.querySelectorAll("[data-stool]").forEach((b) => b.addEventListener("click", () => { tool = b.dataset.stool; markMode(); }));

    /* ---- the post itself ---- */
    $("rm-pbg").addEventListener("input", (e) => { sh.bg = e.target.value; post.style.background = sh.bg; touch(); });
    $("rm-spics").addEventListener("change", (e) => { sh.pics = e.target.checked; touch(); drawAll(); });
    $("rm-slines").addEventListener("change", (e) => { sh.lines = e.target.checked; touch(); drawAll(); });
    $("rm-sdrawon").addEventListener("change", (e) => { sh.drawOn = e.target.checked; touch(); drawAll(); });
    $("rm-psnap").addEventListener("change", (e) => { sh.snap = e.target.checked; touch(); });
    sheetsToolbar(sh);
    // clicking collection things fills the squares in order; change how many squares go across (the ones already placed are redone to fit)
    $("rm-pall").addEventListener("click", async () => {
      const here = new Set(sh.items.filter((x) => x.kind === "thing").map((x) => x.ref)), todo = things.filter((t) => !here.has(t.id));
      const total = todo.length + sh.items.filter((x) => x.slot != null).length;
      let n = sh.poster ? Math.max(sh.across || 4, 4) : 4; while (n < 60 && n * Math.floor(A.h / (A.w / n)) < total) n++;      // small enough squares that everything fits
      sh.across = n; showPost(sh);
      const cell = A.w / n, used = new Set(sh.items.map((x) => x.slot).filter((x) => x != null)); let slot = 0;
      for (const t of todo) {
        while (used.has(slot)) slot++; used.add(slot);
        sh.items.push({ id: uid(), kind: "thing", ref: t.id, show: sh.show || "photo", slot, w: Math.round(cell), h: Math.round(cell), x: Math.round(A.x0 + (slot % n) * cell), y: Math.round(A.y0 + Math.floor(slot / n) * cell) });
      }
      relayout(); touch(); showPost(sh);
    });
    const relayout = () => { const n = sh.across || 4, cell = A.w / n, rows = Math.floor(A.h / cell);
      sh.items.filter((x) => x.slot != null).sort((a, b) => a.slot - b.slot).forEach((x, i) => {
        if (i >= n * rows) { x.slot = null; return; }
        x.slot = i; const ar = x.w / x.h, k = cell, ww = Math.round(ar >= 1 ? k : k * ar), hh = Math.round(ar >= 1 ? k / ar : k);
        x.w = ww; x.h = hh; x.x = Math.round(A.x0 + (i % n) * cell + (cell - ww) / 2); x.y = Math.round(A.y0 + Math.floor(i / n) * cell + (cell - hh) / 2);
      }); };
    $("rm-pacross").addEventListener("change", (e) => {
      sh.across = +e.target.value; const n = sh.across, cell = A.w / n, rows = Math.floor(A.h / cell);
      sh.items.filter((x) => x.slot != null).sort((a, b) => a.slot - b.slot).forEach((x, i) => {
        if (i >= n * rows) { x.slot = null; return; }
        x.slot = i; const ar = x.w / x.h, k = cell, ww = Math.round(ar >= 1 ? k : k * ar), hh = Math.round(ar >= 1 ? k / ar : k);
        x.w = ww; x.h = hh; x.x = Math.round(A.x0 + (i % n) * cell + (cell - ww) / 2); x.y = Math.round(A.y0 + Math.floor(i / n) * cell + (cell - hh) / 2);
      });
      touch(); drawAll();
    });
    // every collection thing on it as photos, or all as pixels (and new ones come in that way)
    $("rm-view").querySelectorAll("[data-pall]").forEach((b) => b.addEventListener("click", () => {
      sh.show = b.dataset.pall;
      sh.items.forEach((it) => { if (it.kind === "thing" && it.show !== sh.show) { it.show = sh.show; const el = els.get(it.id); if (el) { el.remove(); els.delete(it.id); } } });
      $("rm-view").querySelectorAll("[data-pall]").forEach((x) => x.classList.toggle("on", x === b));
      touch(); drawAll();
    }));
    $("rm-pboth").addEventListener("click", async (e) => {
      e.target.textContent = "making…";
      sh.savedAt = new Date().toISOString(); saveSheets();
      const base = (sh.name || "post").replace(/[^a-z0-9 _-]+/gi, "").trim().replace(/\s+/g, "-");
      for (const how of ["photo", "pixel"]) {
        const copy = { ...sh, items: sh.items.map((it) => (it.kind === "thing" ? { ...it, show: how } : it)) };
        const cv = await postPicture(copy, sh.poster ? 2 : 1), b = await canvasBlob(cv);
        if (!b) { $("rm-scount").textContent = "one of the pictures is from a site that won't let it be saved into a download. take it off and try again."; break; }
        const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = base + "-" + how + ".png"; a.click();
        await new Promise((r) => setTimeout(r, 400));
      }
      e.target.textContent = "download both";
    });
    $("rm-spng").addEventListener("click", async (e) => {
      sh.savedAt = new Date().toISOString(); saveSheets();
      e.target.textContent = "making…";
      const cv = await postPicture(sh, sh.poster ? 2 : 1);
      cv.toBlob((b) => {
        e.target.textContent = "download";
        if (!b) { $("rm-scount").textContent = "one of the pictures is from a site that won't let it be saved into a download. take it off and try again."; return; }
        const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = (sh.name || "post").replace(/[^a-z0-9 _-]+/gi, "").trim().replace(/\s+/g, "-") + ".png"; a.click();
        if (cv.skipped) $("rm-scount").textContent = `${cv.skipped} picture${cv.skipped === 1 ? "" : "s"} couldn't be added to the download (the site they're from doesn't allow it).`;
      }, "image/png");
    });

    zoomOf = zoomable(sh, $("rm-pzoom"), () => drawAll());
    if (sh.poster) bindTitle(sh, () => drawAll(), touch);
    drawSrc(src); markMode(); drawAll();
    window.onresize = () => { if (root.dataset.page === "sheet" && document.getElementById("rm-post")) { clearTimeout(showPost.rt); showPost.rt = setTimeout(drawAll, 150); } };
  }

  // the parts of the top row that work the same for pages and posts
  // the gallery: every 8 by 11, post and story, small, so you can see which one you're opening
  function sheetGallery() {
    const pop = document.createElement("div"); pop.className = "g-savepop g-gridgal";
    let show = store.get("sheetGalShow", "all");
    const kindOf = (x) => (x.format !== "post" ? (isPoster(x) ? "poster" : "page") : x.poster ? "poster" : x.story ? "story" : x.wide ? "wide" : "post");
    const draw = () => {
      const list = sheets.slice().reverse().filter((x) => show === "all" || kindOf(x) === show);
      const tab = (k, l) => `<button type="button" data-sg="${k}" class="${show === k ? "on" : ""}">${l}</button>`;
      pop.innerHTML = `<div class="g-savebox g-galbox"><button type="button" class="rm-x" aria-label="close">×</button>
        <p class="g-row g-tabs"><span class="rm-why">${list.length}</span>${tab("all", "all")}${tab("page", "8 by 11s")}${tab("post", "3 × 4 posts")}${tab("wide", "4 × 3 posts")}${tab("story", "stories")}${tab("poster", "posters")}</p>
        ${list.length ? "" : `<p class="rm-why">none yet.</p>`}
        <div class="g-galgrid g-lugal">${list.map((x) => `<button type="button" data-sopen="${x.id}" title="${esc(x.name)}" class="${x.id === sheetState.cur ? "on" : ""}"><span class="g-lupic">${x.format !== "post" ? `<span class="g-fsheet" data-sheet="${x.id}" style="aspect-ratio:${paperW(x)}/${paperH(x)}${paperW(x) / paperH(x) < 0.75 ? ";width:auto;height:100%" : ""}"></span>` : `<img alt="" data-post="${x.id}" class="${x.poster ? (x.poster === "wide" ? "pwide" : "ptall") : x.story ? "story" : x.wide ? "wide" : ""}"${x.thumb ? ` src="${esc(x.thumb)}"` : ""}>`}</span><span>${esc(x.name)}</span></button>`).join("")}</div></div>`;
      pop.querySelector(".rm-x").onclick = () => pop.remove();
      pop.querySelectorAll("[data-sg]").forEach((b) => (b.onclick = () => { show = b.dataset.sg; store.set("sheetGalShow", show); draw(); }));
      pop.querySelectorAll("[data-sopen]").forEach((b) => (b.onclick = () => { pop.remove(); sheetState.cur = b.dataset.sopen; saveSheets(); showSheet(); }));
      pop.querySelectorAll(".g-fsheet").forEach((el) => {       // the 8 by 11s: their things in place, tiny
        const s = sheets.find((x) => x.id === el.dataset.sheet); if (!s) return;
        const L = sheetLayout(s);
        el.innerHTML = s.cells.map((id, i) => { const t = cellThing(id); if (!t) return ""; const [x, y] = L.at(i);
          return `<img src="${esc(t.pixel)}" alt="" style="left:${x / paperW(s) * 100}%;top:${y / paperH(s) * 100}%;width:${100 / paperW(s)}%;height:${100 / paperH(s)}%">`; }).join("");
      });
      pop.querySelectorAll("img[data-post]:not([src])").forEach(async (im) => {     // a post with no little picture yet: make one
        const s = sheets.find((x) => x.id === im.dataset.post); if (!s) return;
        try { const cv = await postPicture(s, 0.1); s.thumb = cv.toDataURL("image/jpeg", 0.8); im.src = s.thumb; saveSheets(); } catch (e) {}
      });
    };
    pop.addEventListener("click", (e) => { if (e.target === pop) pop.remove(); });
    document.body.appendChild(pop); draw();
  }

  function sheetsToolbar(sh) {
    $("rm-sgal").addEventListener("click", sheetGallery);
    $("rm-sname").addEventListener("change", (e) => { sh.name = e.target.value.trim() || sh.name; sh.updated = new Date().toISOString(); saveSheets(); showSheet(); });
    $("rm-spick").addEventListener("change", (e) => { sheetState.cur = e.target.value; saveSheets(); showSheet(); });
    $("rm-snew").addEventListener("change", (e) => {
      const f = e.target.value; if (!f) return;
      let s2;
      if (f === "post") s2 = newPost();
      else if (f === "free" || f === "freew") { s2 = newPost(); s2.poster = f === "free" ? "tall" : "wide"; s2.across = f === "free" ? 20 : 32; s2.name = "free poster " + (sheets.filter((x) => x.poster).length + 1); }
      else if (f === "wide") { s2 = newPost(); s2.wide = true; s2.name = "wide post " + (sheets.filter((x) => x.wide).length + 1); }
      else if (f === "story") { s2 = newPost(); s2.story = true; s2.name = "story " + (sheets.filter((x) => x.story).length + 1); }
      else if (f === "poster" || f === "posterw") { s2 = newSheet(); const w = f === "poster"; Object.assign(s2, { pw: w ? 24 : 36, ph: w ? 36 : 24, cols: w ? 20 : 32, rows: w ? 32 : 20, name: "poster " + (sheets.filter(isPoster).length + 1) }); s2.cells = Array(640).fill(""); }      // 2″ border all round
      else { s2 = newSheet(); if (sh.format !== "post" && !isPoster(sh)) Object.assign(s2, { cols: sh.cols, rows: sh.rows, gap: sh.gap, cells: Array(sh.cols * sh.rows).fill(""), show: sh.show, lines: sh.lines, caption: sh.caption }); }
      sheets.push(s2); sheetState.cur = s2.id; saveSheets(); showSheet();
    });
    $("rm-scopy").addEventListener("click", () => { const s2 = { ...JSON.parse(JSON.stringify(sh)), id: uid().replace(/[^a-z0-9]/g, ""), name: sh.name + " copy", updated: new Date().toISOString() }; sheets.push(s2); sheetState.cur = s2.id; saveSheets(); showSheet(); });
    const del = $("rm-sdel");
    del.addEventListener("click", () => { if (!confirmTwice(del, "delete?")) return; sheets = sheets.filter((x) => x !== sh); sheetState.cur = sheets.length ? sheets[sheets.length - 1].id : ""; saveSheets(); showSheet(); });
  }

  function showSheet() {
    const v = $("rm-view"), G = GRID_SIZE;
    if (!sheets.length) { sheets.push(newSheet()); sheetState.cur = sheets[0].id; saveSheets(); }
    let sh = sheets.find((x) => x.id === sheetState.cur) || sheets[sheets.length - 1];
    sheetState.cur = sh.id;
    if (sh.format === "post") return showPost(sh);
    let picked = null;          // a thing you tapped, waiting for a square
    const tags = [...new Set(things.flatMap((t) => t.tags || []))].sort();
    const hasRocks = things.some(isRock) && !tags.includes("rocks");
    v.innerHTML = `
      <div class="g-row g-stop">
        <select id="rm-spick" aria-label="your pages and posts">${sheets.map((x) => `<option value="${x.id}"${x.id === sh.id ? " selected" : ""}>${esc(x.name)}${x.format === "post" ? (x.poster ? (x.poster === "wide" ? " (free 36 × 24)" : " (free 24 × 36)") : x.story ? " (story)" : x.wide ? " (4 × 3)" : " (3 × 4)") : isPoster(x) ? ` (${x.pw} × ${x.ph})` : ""}</option>`).join("")}</select>
        <input id="rm-sname" value="${esc(sh.name)}" aria-label="name"><button type="button" id="rm-sgal" title="all your pages, posts and stories, small">gallery</button>
        <select id="rm-snew" aria-label="make a new one"><option value="">new…</option><option value="letter">8 by 11 page</option><option value="poster">poster 24 × 36 (tall)</option><option value="posterw">poster 36 × 24 (wide)</option><option value="free">free poster 24 × 36 (tall)</option><option value="freew">free poster 36 × 24 (wide)</option><option value="post">3 × 4 post</option><option value="wide">4 × 3 post (wide)</option><option value="story">story (9 × 16)</option></select><button type="button" id="rm-scopy">copy</button>
        <button type="button" id="rm-sprint"${isPoster(sh) ? " hidden" : ""}>print</button><button type="button" id="rm-spng" title="${isPoster(sh) ? "a picture of the poster, 200 dots to an inch (for the print shop)" : "a picture of the page, 300 dots to an inch"}">download</button><button type="button" id="rm-sclearpng" title="a PNG with nothing behind the pictures, for printing on tracing paper">see-through png</button><button type="button" id="rm-strace" class="${store.get("tracing", false) ? "on" : ""}" title="see the page on tracing paper">tracing paper</button>
        <button type="button" id="rm-sdel" class="rm-why">delete</button>
      </div>
      <div class="g-row g-sset">
        <label><input id="rm-scols" inputmode="numeric" value="${sh.cols}"> across</label>
        <label><input id="rm-srows" inputmode="numeric" value="${sh.rows}"> down</label>
        <select id="rm-sgap" aria-label="space between squares">${[[0, "touching"], [0.125, "⅛″ apart"], [0.25, "¼″ apart"], [0.5, "½″ apart"]].map(([g, l]) => `<option value="${g}"${sh.gap === g ? " selected" : ""}>${l}</option>`).join("")}</select>
        <span class="g-tabs"><button type="button" data-sshow="photo">photo</button><button type="button" data-sshow="pixel">pixel</button></span>
        <label class="rm-why"><input type="checkbox" id="rm-scap"${sh.caption ? " checked" : ""}> name + date</label>
        ${titleControls(sh)}${zoomButtons}
        <span class="rm-why" id="rm-scount"></span>
      </div>
      <div class="g-row g-slayers">
        <span class="rm-why">layers</span>
        <label><input type="checkbox" id="rm-spics"${sh.pics !== false ? " checked" : ""}> pictures</label>
        <label><input type="checkbox" id="rm-slines"${sh.lines ? " checked" : ""}> grid</label>
        <label><input type="checkbox" id="rm-sdrawon"${sh.drawOn !== false ? " checked" : ""}> drawing</label>
        <span class="g-tabs"><button type="button" data-smode="arrange">arrange</button><button type="button" data-smode="draw">draw</button></span>
      </div>
      <div class="g-row g-sdtools" id="rm-sdtools" hidden>
        <span class="g-tabs"><button type="button" data-stool="pen">pen</button><button type="button" data-stool="erase">eraser</button><button type="button" data-stool="pick">pick color</button></span>
        <select id="rm-sbrush" aria-label="pen size">${[1, 2, 3, 4, 6].map((n) => `<option value="${n}"${(sheetState.brush || 1) === n ? " selected" : ""}>${n} px</option>`).join("")}</select>
        <input type="color" id="rm-scolor" value="${sheetState.color || "#000000"}" aria-label="color">
        <button type="button" id="rm-sundo">undo</button><button type="button" id="rm-sdclear" class="rm-why">clear drawing</button>
      </div>
      <div class="g-swork">
        <div class="g-zoombox" id="rm-szoom"><div class="g-paper" id="rm-paper"></div></div>
        <div class="g-sside">
          <div class="g-row g-tabs g-stags"><button type="button" data-stag="">all</button>${hasRocks ? `<button type="button" data-stag="rocks">rocks</button>` : ""}${tags.map((t) => `<button type="button" data-stag="${esc(t)}">${esc(t)}</button>`).join("")}<button type="button" data-stag=":unused">not on a sheet yet</button><button type="button" data-stag=":grids">grids</button></div>
          <div class="g-row"><button type="button" id="rm-sfill">fill the empty squares with these</button><button type="button" id="rm-sclear" class="rm-why">empty the page</button></div>
          <div class="g-sthings" id="rm-sthings"></div>
          <p class="rm-why" id="rm-shint">drag a thing onto a square (or tap it, then tap a square). drag squares to move them; drag one back here to take it off.</p>
        </div>
        <div class="g-sswatch" id="rm-sswatch" hidden></div>
      </div>`;
    const paper = $("rm-paper");
    // the drawing layer: one canvas, kept while you're on the page
    const DW = Math.round(paperW(sh) * DRAW_PPI), DH = Math.round(paperH(sh) * DRAW_PPI);
    const dcv = document.createElement("canvas"); dcv.width = DW; dcv.height = DH; dcv.className = "g-sdraw";
    const dctx = dcv.getContext("2d", { willReadFrequently: true });
    if (sh.draw) { const m = new Image(); m.onload = () => dctx.drawImage(m, 0, 0); m.src = sh.draw; }
    let mode = sheetState.mode === "draw" ? "draw" : "arrange";
    const touch = () => { sh.updated = new Date().toISOString(); saveSheets(); count(); };
    const count = () => {
      const n = sh.cells.filter(Boolean).length, all = sh.cols * sh.rows;
      const onPage = new Set(sheets.flatMap((x) => x.cells || []).filter(Boolean)), left = things.filter((t) => !onPage.has(t.id)).length;
      $("rm-scount").textContent = `${n} of ${all}${n < all ? ` · ${all - n} empty` : " · full"} · ${left} thing${left === 1 ? "" : "s"} not on a page yet · saved ✓`;
    };
    const srcCache = new Map();
    const srcOf = async (t) => { const k = t.id + sh.show; if (!srcCache.has(k)) srcCache.set(k, await thingSrc(t, sh.show)); return srcCache.get(k); };

    /* ---- the paper ---- */
    let zoomOf = null;
    const drawPaper = () => {
      const wide = window.innerWidth >= 1100, avail = $("rm-view").clientWidth - (wide ? 22 * G : 0);
      const fitW = isPoster(sh) ? Math.min((posterBoxW() - 2 * G) / paperW(sh), (window.innerHeight - 8 * G) / paperH(sh)) : avail / paperW(sh);   // a poster fits on the screen; zoom in to work on part of it
      const step = isPoster(sh) ? G / 4 : G / 2, inch0 = Math.max(isPoster(sh) ? G / 4 : G, Math.min(3 * G, Math.floor(fitW / step) * step));   // a whole number of half (or quarter) squares
      const inch = inch0 * (zoomOf ? zoomOf() : 1);
      const zb = $("rm-szoom"); zb.classList.toggle("poster", isPoster(sh));
      zb.parentNode.classList.toggle("poster", isPoster(sh));
      if (isPoster(sh)) { zb.style.width = ""; zb.style.height = Math.max(paperH(sh) * inch0, window.innerHeight - 6 * G) + "px"; }   // a big window to work in, wider than the poster
      else { zb.style.width = paperW(sh) * inch0 + "px"; zb.style.height = paperH(sh) * inch0 + "px"; }
      const L = sheetLayout(sh);
      paper.style.width = paperW(sh) * inch + "px"; paper.style.height = paperH(sh) * inch + "px";
      paper.classList.toggle("lines", !!sh.lines); paper.classList.toggle("pixel", sh.show === "pixel");
      paper.innerHTML = sh.cells.map((id, i) => { const [x, y] = L.at(i); return `<i data-i="${i}" style="left:${x * inch}px;top:${y * inch}px;width:${inch}px;height:${inch}px"${id ? ' draggable="true"' : ""}></i>`; }).join("")
        + ((sh.caption || (sh.titleOn && sh.title)) ? `<span class="g-scap" style="left:${L.x0 * inch}px;width:${L.bw * inch}px;top:${Math.min(paperH(sh) - 0.25, L.y0 + L.bh + 0.05) * inch}px;font-size:${Math.max(6, Math.min(16, inch * 0.09 * Math.max(1, Math.min(paperW(sh), paperH(sh)) / 8.5)))}px"><b>${sh.caption ? esc(sh.name) + (sh.titleOn && sh.title ? ` · ${sh.cells.filter(Boolean).length} things · ${today()}` : "") : ""}</b><span>${sh.titleOn && sh.title ? `<i class="g-stitletext">${esc(sh.title)}</i>` : sh.caption ? `${sh.cells.filter(Boolean).length} things · ${today()}` : ""}</span></span>` : "");
      sh.cells.forEach((id, i) => fillCell(i));
      paper.classList.toggle("nopics", sh.pics === false);
      dcv.style.display = sh.drawOn === false ? "none" : "";
      paper.appendChild(dcv);
      count();
    };
    const fillCell = async (i) => {
      const el = paper.children[i]; if (!el) return;
      const t = cellThing(sh.cells[i]);
      el.draggable = !!t; el.title = t ? t.title : "";
      if (!t) { el.innerHTML = ""; return; }
      const src = await srcOf(t);
      if (paper.children[i] === el && sh.cells[i] === t.id) el.innerHTML = `<img src="${esc(src)}" alt="" draggable="false">`;
    };
    const put = (i, id) => { sh.cells[i] = id; fillCell(i); touch(); drawThings(); };

    /* ---- your collection, to drag from ---- */
    const listed = () => {
      const tg = sheetState.tag;
      const onSheets = new Set(sheets.flatMap((x) => x.cells));
      if (tg === ":grids") return pieces.filter((p) => (p.cells || []).some(Boolean)).slice().reverse().map((p) => cellThing("g:" + p.id));
      return things.filter((t) => !tg ? true : tg === "rocks" && hasRocks ? isRock(t) : tg === ":unused" ? !onSheets.has(t.id) : (t.tags || []).includes(tg));
    };
    const drawThings = () => {
      const here = new Set(sh.cells);
      v.querySelectorAll("[data-stag]").forEach((b) => b.classList.toggle("on", b.dataset.stag === (sheetState.tag || "")));
      $("rm-sthings").innerHTML = listed().map((t) => `<button type="button" draggable="true" data-t="${t.id}" title="${esc(t.title)}" class="${here.has(t.id) ? "used" : ""}${picked === t.id ? " on" : ""}"><img src="${esc(t.pixel)}" alt="" draggable="false"></button>`).join("")
        || `<p class="rm-empty">nothing here.</p>`;
    };
    $("rm-sthings").addEventListener("click", (e) => { const b = e.target.closest("[data-t]"); if (!b) return; picked = picked === b.dataset.t ? null : b.dataset.t; drawThings(); });
    v.querySelectorAll("[data-stag]").forEach((b) => b.addEventListener("click", () => { sheetState.tag = b.dataset.stag; saveSheets(); drawThings(); }));

    // dragging: from the list onto a square, square to square (they swap), or a square back to the list (taken off)
    let dragFrom = null;
    v.addEventListener("dragstart", (e) => {
      const b = e.target.closest && e.target.closest("[data-t]"), c = e.target.closest && e.target.closest("#rm-paper [data-i]");
      if (b) dragFrom = { t: b.dataset.t }; else if (c && sh.cells[+c.dataset.i]) dragFrom = { i: +c.dataset.i }; else return;
      e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", "thing");
    });
    paper.addEventListener("dragover", (e) => { if (!dragFrom) return; e.preventDefault(); const c = e.target.closest("[data-i]"); paper.querySelectorAll(".over").forEach((x) => x !== c && x.classList.remove("over")); if (c) c.classList.add("over"); });
    paper.addEventListener("dragleave", (e) => { if (e.target.closest) { const c = e.target.closest("[data-i]"); if (c) c.classList.remove("over"); } });
    paper.addEventListener("drop", (e) => {
      e.preventDefault(); paper.querySelectorAll(".over").forEach((x) => x.classList.remove("over"));
      const c = e.target.closest("[data-i]"); if (!c || !dragFrom) return;
      const i = +c.dataset.i;
      if (dragFrom.t) put(i, dragFrom.t);
      else if (dragFrom.i !== i) { const a = sh.cells[dragFrom.i]; sh.cells[dragFrom.i] = sh.cells[i]; sh.cells[i] = a; fillCell(dragFrom.i); fillCell(i); touch(); }
      dragFrom = null;
    });
    const side = v.querySelector(".g-sside");
    side.addEventListener("dragover", (e) => { if (dragFrom && dragFrom.i != null) e.preventDefault(); });
    side.addEventListener("drop", (e) => { if (dragFrom && dragFrom.i != null) { e.preventDefault(); put(dragFrom.i, ""); } dragFrom = null; });
    v.addEventListener("dragend", () => { dragFrom = null; paper.querySelectorAll(".over").forEach((x) => x.classList.remove("over")); });
    // tapping (phone): tap a thing, then a square. tap a filled square (with nothing picked) to take it off
    let lastTap = null;
    paper.addEventListener("click", (e) => {
      const c = e.target.closest("[data-i]"); if (!c) return;
      const i = +c.dataset.i;
      if (picked) { put(i, picked); picked = null; drawThings(); return; }
      if (!sh.cells[i]) return;
      if (lastTap && lastTap.i === i && Date.now() - lastTap.t < 2500) { put(i, ""); lastTap = null; paper.querySelectorAll(".ask").forEach((x) => x.classList.remove("ask")); return; }
      paper.querySelectorAll(".ask").forEach((x) => x.classList.remove("ask"));
      c.classList.add("ask"); lastTap = { i, t: Date.now() };
      $("rm-shint").textContent = `${(cellThing(sh.cells[i]) || {}).title || ""}: tap again to take it off.`;
    });

    /* ---- the page settings ---- */
    const resize = () => {
      const gap = +$("rm-sgap").value;
      const fit = (n, room) => Math.max(1, Math.min(Math.round(+n || 1), Math.floor((room + gap) / (1 + gap))));
      const cols = fit($("rm-scols").value, paperW(sh) - 0.5), rows = fit($("rm-srows").value, paperH(sh) - 0.5);   // printers need about ¼″ at the edges
      const cells = [];
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push(r < sh.rows && c < sh.cols ? sh.cells[r * sh.cols + c] : "");
      const lost = sh.cells.filter(Boolean).length - cells.filter(Boolean).length;
      Object.assign(sh, { cols, rows, gap, cells });
      $("rm-scols").value = cols; $("rm-srows").value = rows;
      touch(); drawPaper(); drawThings();
      if (lost > 0) $("rm-shint").textContent = `${lost} thing${lost === 1 ? "" : "s"} didn't fit and came off the page.`;
    };
    ["rm-scols", "rm-srows", "rm-sgap"].forEach((id) => $(id).addEventListener("change", resize));
    const markShow = () => v.querySelectorAll("[data-sshow]").forEach((b) => b.classList.toggle("on", b.dataset.sshow === sh.show));
    v.querySelectorAll("[data-sshow]").forEach((b) => b.addEventListener("click", () => { sh.show = b.dataset.sshow; touch(); markShow(); drawPaper(); }));
    $("rm-slines").addEventListener("change", (e) => { sh.lines = e.target.checked; touch(); drawPaper(); });
    $("rm-scap").addEventListener("change", (e) => { sh.caption = e.target.checked; touch(); drawPaper(); });
    $("rm-sfill").addEventListener("click", () => {
      const here = new Set(sh.cells), add = listed().filter((t) => !here.has(t.id)).map((t) => t.id);
      sh.cells = sh.cells.map((c) => c || add.shift() || ""); touch(); drawPaper(); drawThings();
    });
    const clr = $("rm-sclear");
    clr.addEventListener("click", () => { if (!confirmTwice(clr, "empty it?")) return; sh.cells = sh.cells.map(() => ""); touch(); drawPaper(); drawThings(); });
    zoomOf = zoomable(sh, $("rm-szoom"), () => drawPaper());
    bindTitle(sh, () => drawPaper(), touch);
    sheetsToolbar(sh);

    /* ---- print (real size) and download ---- */
    $("rm-paper").classList.toggle("tracing", store.get("tracing", false));
    $("rm-strace").addEventListener("click", (e) => { const on = !store.get("tracing", false); store.set("tracing", on); e.target.classList.toggle("on", on); $("rm-paper").classList.toggle("tracing", on); });
    $("rm-sclearpng").addEventListener("click", async (e) => {
      e.target.textContent = "making…";
      const cv = await sheetPicture(sh, isPoster(sh) ? 200 : 300, true);
      cv.toBlob((b) => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = (sh.name || "sheet").replace(/[^a-z0-9 _-]+/gi, "").trim().replace(/\s+/g, "-") + "-see-through.png"; a.click(); e.target.textContent = "see-through png"; }, "image/png");
    });
    $("rm-spng").addEventListener("click", async (e) => {
      e.target.textContent = "making…";
      let cv = await sheetPicture(sh, isPoster(sh) ? 200 : 300);
      let b0 = await new Promise((ok) => cv.toBlob(ok, "image/png"));
      if (!b0 && isPoster(sh)) { cv = await sheetPicture(sh, 100); b0 = await new Promise((ok) => cv.toBlob(ok, "image/png")); }
      ((b) => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = (sh.name || "sheet").replace(/[^a-z0-9 _-]+/gi, "").trim().replace(/\s+/g, "-") + ".png"; a.click(); e.target.textContent = "download"; })(b0);
    });
    $("rm-sprint").addEventListener("click", async (e) => {
      e.target.textContent = "making…";
      const cv = await sheetPicture(sh, 300);
      let box = document.getElementById("rm-printout");
      if (!box) { box = document.createElement("div"); box.id = "rm-printout"; document.body.appendChild(box); }
      box.innerHTML = `<img src="${cv.toDataURL("image/png")}" alt="">`;
      await new Promise((ok) => { const im = box.querySelector("img"); if (im.complete) ok(); else im.onload = ok; });
      e.target.textContent = "print";
      window.print();
    });

    /* ---- drawing on top of everything ---- */
    const dundo = [];
    let tool = "pen", stroke = null;
    const markMode = () => {
      v.querySelectorAll("[data-smode]").forEach((b) => b.classList.toggle("on", b.dataset.smode === mode));
      v.querySelectorAll("[data-stool]").forEach((b) => b.classList.toggle("on", b.dataset.stool === tool));
      $("rm-sdtools").hidden = $("rm-sswatch").hidden = mode !== "draw";
      paper.classList.toggle("drawing", mode === "draw");
      if (mode === "draw" && sh.drawOn === false) { sh.drawOn = true; $("rm-sdrawon").checked = true; touch(); drawPaper(); }
    };
    const swatches = () => {
      const pal = palettes.flatMap((p) => p.hexes), bank = [...new Set(byHue([...new Set(colors.map((c) => c.hex))].map((hex) => ({ hex }))).map((c) => c.hex))];
      const all = [...new Set(["#000000", "#ffffff", ...pal, ...bank])];
      $("rm-sswatch").innerHTML = all.map((h) => `<button type="button" data-sc="${esc(h)}" style="background:${esc(h)}" title="${esc(h)}"></button>`).join("");
    };
    $("rm-sswatch").addEventListener("click", (e) => { const b = e.target.closest("[data-sc]"); if (!b) return; sheetState.color = b.dataset.sc; $("rm-scolor").value = b.dataset.sc; if (tool !== "pen") tool = "pen"; saveSheets(); markMode(); });
    $("rm-scolor").addEventListener("input", (e) => { sheetState.color = e.target.value; tool = "pen"; saveSheets(); markMode(); });
    $("rm-sbrush").addEventListener("change", (e) => { sheetState.brush = +e.target.value; saveSheets(); });
    v.querySelectorAll("[data-smode]").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.smode; sheetState.mode = mode; picked = null; saveSheets(); markMode(); drawThings(); }));
    v.querySelectorAll("[data-stool]").forEach((b) => b.addEventListener("click", () => { tool = b.dataset.stool; markMode(); }));
    $("rm-spics").addEventListener("change", (e) => { sh.pics = e.target.checked; touch(); drawPaper(); });
    $("rm-sdrawon").addEventListener("change", (e) => { sh.drawOn = e.target.checked; touch(); drawPaper(); });
    const keepDrawing = () => {
      const d = dctx.getImageData(0, 0, DW, DH).data; let any = false;
      for (let i = 3; i < d.length; i += 4) if (d[i]) { any = true; break; }
      sh.draw = any ? dcv.toDataURL("image/png") : ""; touch();
    };
    const dot = (x, y) => {
      const n = sheetState.brush || 1, x0 = x - Math.floor((n - 1) / 2), y0 = y - Math.floor((n - 1) / 2);
      if (tool === "erase") dctx.clearRect(x0, y0, n, n);
      else { dctx.fillStyle = sheetState.color || "#000000"; dctx.fillRect(x0, y0, n, n); }
    };
    const line = (a, b) => {      // every pixel between two points, so quick strokes don't skip
      let [x0, y0] = a; const [x1, y1] = b, dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
      let err = dx + dy;
      for (;;) { dot(x0, y0); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } }
    };
    const at = (e) => { const r = dcv.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) / r.width * DW), Math.floor((e.clientY - r.top) / r.height * DH)]; };
    // pick color: from the drawing, or from the picture underneath
    const pickAt = async (e) => {
      const [x, y] = at(e), d = dctx.getImageData(x, y, 1, 1).data;
      let hex = d[3] > 100 ? toHex(d[0], d[1], d[2]) : "";
      if (!hex) {
        const under = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.tagName === "IMG" && paper.contains(el));
        if (under) try {
          const r = under.getBoundingClientRect(), cv = document.createElement("canvas"); cv.width = cv.height = 1;
          const c = cv.getContext("2d"); const k = Math.min(r.width / under.naturalWidth, r.height / under.naturalHeight);
          const ix = (e.clientX - r.left - (r.width - under.naturalWidth * k) / 2) / k, iy = (e.clientY - r.top - (r.height - under.naturalHeight * k) / 2) / k;
          c.drawImage(under, Math.floor(ix), Math.floor(iy), 1, 1, 0, 0, 1, 1); const p = c.getImageData(0, 0, 1, 1).data;
          if (p[3] > 100) hex = toHex(p[0], p[1], p[2]);
        } catch (err) {}
      }
      if (hex) { sheetState.color = hex; $("rm-scolor").value = hex; saveSheets(); }
      tool = "pen"; markMode();
    };
    dcv.addEventListener("pointerdown", (e) => {
      if (mode !== "draw") return;
      e.preventDefault();
      if (tool === "pick") return pickAt(e);
      dcv.setPointerCapture(e.pointerId);
      dundo.push(dctx.getImageData(0, 0, DW, DH)); if (dundo.length > 20) dundo.shift();
      stroke = at(e); dot(...stroke);
    });
    dcv.addEventListener("pointermove", (e) => { if (!stroke) return; const p = at(e); line(stroke, p); stroke = p; });
    const endStroke = () => { if (stroke) { stroke = null; keepDrawing(); } };
    dcv.addEventListener("pointerup", endStroke); dcv.addEventListener("pointercancel", endStroke);
    $("rm-sundo").addEventListener("click", () => { if (!dundo.length) return; dctx.putImageData(dundo.pop(), 0, 0); keepDrawing(); });
    const dclr = $("rm-sdclear");
    dclr.addEventListener("click", () => { if (!confirmTwice(dclr, "clear it?")) return; dundo.push(dctx.getImageData(0, 0, DW, DH)); dctx.clearRect(0, 0, DW, DH); keepDrawing(); });
    const keys = (e) => {
      if (root.dataset.page !== "sheet") return document.removeEventListener("keydown", keys);
      if (mode === "draw" && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !/input|select|textarea/i.test(e.target.tagName)) { e.preventDefault(); $("rm-sundo").click(); }
    };
    document.addEventListener("keydown", keys);

    swatches(); markShow(); drawPaper(); drawThings(); markMode();
    window.onresize = () => { if (root.dataset.page === "sheet") { clearTimeout(showSheet.rt); showSheet.rt = setTimeout(drawPaper, 150); } };
  }

  /* ============================================================
     RECENT: a feed of what you've been making and saving, newest first.
     Tap anything to go straight back to it.
     ============================================================ */
  const agoText = (iso) => {
    if (!iso) return "";
    if (iso.length <= 10) return "";
    const d = new Date(iso), mins = Math.round((Date.now() - d) / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return mins + " min ago";
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).toLowerCase();
  };
  const dayLabel = (iso) => {
    const day = (iso || "").slice(0, 10); if (!day) return "some time ago";
    const t = new Date(), y = new Date(Date.now() - 864e5);
    const local = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    const d = iso.length > 10 ? local(new Date(iso)) : day;
    if (d === local(t)) return "today";
    if (d === local(y)) return "yesterday";
    const [yy, mm, dd] = d.split("-").map(Number), when = new Date(yy, mm - 1, dd);
    return when.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(yy !== t.getFullYear() ? { year: "numeric" } : {}) }).toLowerCase();
  };
  const gridThumb = (pc) => {        // a little picture of a grid
    const cv = document.createElement("canvas"), k = 84 / Math.max(pc.wIn, pc.hIn);
    cv.width = Math.max(1, Math.round(pc.wIn * k)); cv.height = Math.max(1, Math.round(pc.hIn * k));
    const c = cv.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, cv.width, cv.height);
    const cw = cv.width / pc.cols, ch = cv.height / pc.rows;
    pc.cells.forEach((h, i) => { if (h) { c.fillStyle = h; c.fillRect((i % pc.cols) * cw, Math.floor(i / pc.cols) * ch, cw + 0.5, ch + 0.5); } });
    return cv.toDataURL("image/png");
  };
  function feedItems() {
    const out = [];
    pieces.forEach((p) => out.push({ at: p.updated, kind: "grid", name: p.name, thumb: gridThumb(p), frame: true, sub: `${p.cells.filter((c) => !c).length ? p.cells.filter((c) => !c).length + " empty" : "all filled"}`,
      go: () => { gridState.cur = p.id; savePieces(); location.hash = "#grids"; } }));
    sheets.forEach((s) => { if (s.format === "post") { out.push({ at: s.updated, kind: postKind(s), name: s.name, thumb: s.thumb, frame: true, sub: `${s.items.length} picture${s.items.length === 1 ? "" : "s"}`, go: () => { sheetState.cur = s.id; saveSheets(); location.hash = "#sheet"; } }); return; }
      const n = s.cells.filter(Boolean).length; out.push({ at: s.updated, kind: sheetKind(s), name: s.name, sheet: s, sub: `${n} of ${s.cols * s.rows}`,
      go: () => { sheetState.cur = s.id; saveSheets(); location.hash = "#sheet"; } }); });
    pixels.forEach((p) => out.push({ at: p.updated, kind: "pixel art", name: p.name, thumb: pixelPicture(p), px: true, sub: `${p.w} × ${p.h}`,
      go: () => { pxState.cur = p.id; savePx(); location.hash = "#pixel"; } }));
    walls.forEach((w) => out.push({ at: w.updated, kind: "studio wall", name: w.name, sub: `${w.items.length} up`, wall: w,
      go: () => { wallState.cur = w.id; saveWalls(); location.hash = "#wall"; } }));
    palettes.forEach((p) => out.push({ at: p.updated, kind: "palette", name: p.name, hexes: p.hexes, sub: `${p.hexes.length} colors`,
      go: () => { location.hash = "#bank"; } }));
    things.forEach((t) => out.push({ at: t.added || t.date, kind: "collection", name: t.title, thumb: t.pixel, px: true, sub: (t.tags || []).join(", "),
      go: () => { location.hash = "#collection"; setTimeout(() => openThing(t.id), 400); } }));
    art.forEach((a) => out.push({ at: a.added, kind: "archive", name: a.title, thumb: a.pixel, px: true, sub: [a.year, a.medium].filter(Boolean).join(", "),
      go: () => { location.hash = "#archive"; setTimeout(() => openArt(a.id), 400); } }));
    collection.filter((w) => w.thumb).forEach((w) => out.push({ at: w.at || w.saved, kind: w.kind === "grid" ? "grid picture" : "saved picture", name: w.title || "untitled", thumb: w.thumb, sub: w.artist || "",
      go: () => { location.hash = "#bin"; } }));
    // colors: one line per day
    const byDay = {};
    colors.forEach((c) => { const d = c.t || ""; (byDay[d] = byDay[d] || []).push(c.hex); });
    Object.entries(byDay).forEach(([d, hexes]) => out.push({ at: d, kind: "color bank", name: `${hexes.length} color${hexes.length === 1 ? "" : "s"} added`, hexes: [...new Set(hexes)].slice(0, 12), go: () => { location.hash = "#bank"; } }));
    // newest first (a time beats a plain date on the same day)
    return out.filter((x) => x.at).sort((a, b) => (b.at.length > 10 ? b.at : b.at + "T00:00") .localeCompare(a.at.length > 10 ? a.at : a.at + "T00:00"));
  }
  /* ============================================================
     PET: a little pixel friend who levels up as you use the site.
     Its experience (XP) is counted from what's saved on the site (things in the
     collection, grid squares filled, full 8 by 11 pages, list items done, colors,
     goals...), plus a little for feeding and petting it. It can't die or get
     sick; it just gets hungry or wants attention, and it gets cuter (never bigger).
     It can walk along the bottom of every page (your choice, per device).
     ============================================================ */
  var pet = store.get("pet", null) || { name: "cow", thing: "", fed: 0, petted: 0, care: {}, seen: {} };
  const savePet = () => { store.set("pet", pet); cloudSoon(); };
  const PET_UNLOCKS = [
    [2, "rosy cheeks"], [3, "a little bow"], [4, "a flower"], [5, "sparkles"], [6, "hearts when it walks"],
    [7, "a tiny hat"], [8, "a striped scarf"], [9, "tiny glasses"], [10, "a star clip"], [11, "a balloon"],
    [12, "a crown (instead of the hat)"], [13, "a pebble friend"], [14, "a butterfly"], [15, "a halo"], [20, "little wings"]];
  // where it lives: little pixel rooms, more open up as it levels
  const PET_ROOMS = [["room", "a cozy room", 1], ["meadow", "a meadow", 1], ["beach", "the beach", 3], ["night", "a starry night", 5], ["rocks", "a rock garden", 7], ["clouds", "pink clouds", 9], ["snow", "snow", 11]];
  const petLevelAt = (L) => 50 * L * (L - 1);            // xp you need for level L: 2 → 100, 3 → 300, 4 → 600, 5 → 1000 ...
  function petXP() {
    const parts = [];
    const add = (label, xp) => { if (xp > 0) parts.push([label, Math.round(xp)]); };
    add("things in your collection", things.length * 15);
    add("grid squares filled", pieces.reduce((n, p) => n + (p.cells || []).filter(Boolean).length, 0));
    const letters = sheets.filter((s) => s.format !== "post");
    add("8 by 11 squares filled", letters.reduce((n, s) => n + (s.cells || []).filter(Boolean).length, 0) * 3);
    add("full 8 by 11 pages", letters.filter((s) => (s.cells || []).length && (s.cells || []).every(Boolean)).length * 100);
    add("things on 3 × 4 posts", sheets.filter((s) => s.format === "post").reduce((n, s) => n + (s.items || []).length, 0) * 5);
    add("pixel art", pixels.reduce((n, p) => n + 10 + (p.px || []).filter(Boolean).length / 20, 0));
    add("things on the studio wall", walls.reduce((n, w) => n + (w.items || []).length, 0) * 4);
    add("list items done", lists.reduce((n, l) => n + (l.items || []).filter((i) => i.done).length, 0) * 10);
    add("list items written", lists.reduce((n, l) => n + (l.items || []).length, 0) * 2);
    add("goal days done", goals.reduce((n, g) => n + Object.keys(g.days || {}).length, 0) * 8);
    add("fitness days done", ((fit && fit.habits) || []).reduce((n, h) => n + Object.keys(h.days || {}).length, 0) * 8);
    add("colors", colors.length * 2);
    add("palettes", palettes.length * 10);
    add("books in the library", books.length * 15);
    add("books, movies and music logged", media.filter((m) => m.status !== "want").length * 10 + media.filter((m) => m.kind === "book").reduce((n, m) => n + Math.floor((+m.page || 0) / 25), 0));
    add("taking care of it", Object.values(pet.care || {}).reduce((n, d) => n + d, 0));
    const total = parts.reduce((n, p) => n + p[1], 0);
    let level = 1; while (petLevelAt(level + 1) <= total) level++;
    const day = today();
    pet.start = pet.start || {};
    if (pet.start[day] == null) {      // where today began: yesterday's (or the last day's) total, or, the first time, everything not added today
      const prev = Object.keys(pet.seen).filter((k) => k < day).sort().pop();
      pet.start[day] = prev ? pet.seen[prev] : total - things.filter((t) => String(t.added || "").slice(0, 10) === day).length * 15 - ((pet.care || {})[day] || 0);
      store.set("pet", pet);
    }
    if ((pet.seen[day] || 0) < total) { pet.seen[day] = total; store.set("pet", pet); }
    return { total, level, parts: parts.sort((a, b) => b[1] - a[1]) };
  }
  // how it's feeling. Nothing bad happens: it just tells you.
  function petMood() {
    const h = (t) => (Date.now() - (t || 0)) / 36e5;
    const food = h(pet.fed) < 8 ? "full" : h(pet.fed) < 30 ? "a little hungry" : "hungry (it's fine, it just wants a snack)";
    const love = h(pet.petted) < 8 ? "happy" : h(pet.petted) < 30 ? "a little lonely" : "wants a pat";
    return { food, love, hungry: h(pet.fed) >= 8, lonely: h(pet.petted) >= 8 };
  }
  function petCare(kind) {
    const day = today(), cap = 30;
    pet.care = pet.care || {};
    if (kind === "feed") pet.fed = Date.now(); else pet.petted = Date.now();
    pet.care[day] = Math.min(cap, (pet.care[day] || 0) + (kind === "feed" ? 5 : 2));
    savePet();
  }
  // the picture: the pink cow (or any thing from your collection) plus what it has unlocked
  let petImg = null, petImgFor = null;
  function petSprite(cb) {
    const t = pet.thing && things.find((x) => x.id === pet.thing);
    const src = (t && t.pixel) || "things/pink-cow-pixel.png";
    if (petImg && petImgFor === src) { if (petImg.complete) cb(petImg); else petImg.addEventListener("load", () => cb(petImg), { once: true }); return; }
    petImg = new Image(); petImgFor = src; petImg.onload = () => cb(petImg); petImg.src = src;
  }
  const PW = 48, PH = 60, PTOP = 10;                       // the pet's canvas: 48 wide, room above for a hat
  function petDraw(cv, img, level, frame) {
    const on = (L) => level >= L && !(pet.off || []).includes(L);
    const c = cv.getContext("2d"); cv.width = PW; cv.height = PH; c.imageSmoothingEnabled = false;
    // where the body is
    if (!img.box) {
      const t = document.createElement("canvas"); t.width = 48; t.height = 48; const tc = t.getContext("2d"); tc.drawImage(img, 0, 0, 48, 48);
      const d = tc.getImageData(0, 0, 48, 48).data; let x0 = 48, x1 = 0, y0 = 48, y1 = 0;
      for (let i = 0; i < 48 * 48; i++) if (d[i * 4 + 3] > 60) { const x = i % 48, y = (i / 48) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const cxx = Math.round((x0 + x1) / 2); let ht = y0; while (ht < y1 && d[(ht * 48 + cxx) * 4 + 3] <= 60) ht++;
      img.box = { x0, x1, y0, y1, cx: cxx, h: y1 - y0, head: ht };
    }
    const b = img.box, bob = frame % 2 ? 1 : 0, top = PTOP + b.y0 + bob, cx = b.cx; const head = PTOP + b.head + bob;
    const px = (x, y, col, w = 1, h = 1) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
    if (on(20)) { [[-1, 1]].forEach(() => { for (let i = 0; i < 6; i++) { px(b.x0 - 6 + i, top + 16 + i - (frame % 2), "#cfe4f7", 3, 1); px(b.x1 + 4 - i, top + 16 + i - (frame % 2), "#cfe4f7", 3, 1); } }); }
    c.drawImage(img, 0, PTOP + bob, 48, 48);
    if (on(2)) { px(cx - 7, top + Math.round(b.h * 0.38), "#ff8fb1aa", 2, 1); px(cx + 5, top + Math.round(b.h * 0.38), "#ff8fb1aa", 2, 1); }
    if (on(3)) { const x = b.x0 + 4, y = top + 2; px(x, y, "#e2407a", 2, 3); px(x + 4, y, "#e2407a", 2, 3); px(x + 2, y + 1, "#b8235a", 2, 1); }
    if (on(4)) { const x = b.x1 - 6, y = top + 3; px(x + 1, y, "#fff3a6"); px(x, y + 1, "#fff3a6"); px(x + 2, y + 1, "#fff3a6"); px(x + 1, y + 2, "#fff3a6"); px(x + 1, y + 1, "#f5a623"); }
    if (on(8)) { const y = top + Math.round(b.h * 0.5); for (let x = cx - 8; x <= cx + 8; x++) px(x, y, (x >> 1) % 2 ? "#7fb2e5" : "#f6f0e6", 1, 2); px(cx + 4, y + 2, "#7fb2e5", 2, 3); }
    if (on(10)) { const x = b.x0 + 8, y = top + 7; px(x + 1, y, "#ffd23f"); px(x, y + 1, "#ffd23f", 3, 1); px(x + 1, y + 2, "#ffd23f"); }
    if (on(15)) { c.strokeStyle = "#ffd23f"; c.lineWidth = 1; c.beginPath(); c.ellipse(cx + 0.5, head - 6.5, 6, 1.5, 0, 0, 7); c.stroke(); }
    if (on(12)) { const y = head - 2; px(cx - 4, y, "#ffc93c", 9, 3); px(cx - 4, y - 2, "#ffc93c"); px(cx, y - 2, "#ffc93c"); px(cx + 4, y - 2, "#ffc93c"); px(cx, y + 1, "#e2407a"); }
    else if (on(7)) { const y = head - 3; px(cx - 5, y + 3, "#4a3b5c", 11, 1); px(cx - 3, y - 1, "#4a3b5c", 7, 4); px(cx - 3, y + 2, "#e2407a", 7, 1); }
    if (on(5) && frame % 4 < 2) { const s = [[b.x0 - 2, top + 4], [b.x1 + 2, top + 12], [b.x0 + 1, top + b.h - 8]][(frame >> 2) % 3]; px(s[0], s[1] - 1, "#fff6b0"); px(s[0] - 1, s[1], "#fff6b0", 3, 1); px(s[0], s[1] + 1, "#fff6b0"); }
    if (on(9)) { const y = top + Math.round(b.h * 0.28); c.strokeStyle = "#3b2f4a"; c.lineWidth = 1; c.strokeRect(cx - 8.5, y - 0.5, 5, 4); c.strokeRect(cx + 3.5, y - 0.5, 5, 4); px(cx - 3, y + 1, "#3b2f4a", 6, 1); }
    if (on(11)) { const sw = frame % 4 < 2 ? 0 : 1, bx = Math.min(44, b.x1 + 4) + sw; for (let y = top - 1; y < top + 18; y++) px(bx - ((y - top) >> 3), y + 6, "#888"); px(bx - 2, top - 7, "#ff7aa8", 5, 6); px(bx - 1, top - 8, "#ff7aa8", 3, 1); px(bx - 1, top - 6, "#ffd0e0"); }
    if (on(13)) { const y = PTOP + b.y1 - 4 + (frame % 4 === 0 ? -1 : 0), x = Math.max(0, b.x0 - 8); px(x + 1, y, "#9a958f", 6, 1); px(x, y + 1, "#a9a39c", 8, 4); px(x + 1, y + 5, "#8a857f", 6, 1); px(x + 2, y + 2, "#333"); px(x + 5, y + 2, "#333"); px(x + 1, y + 3, "#ffb3c7"); px(x + 6, y + 3, "#ffb3c7"); }
    if (on(14)) { const t = frame % 8, x = b.x1 - 2 + (t < 4 ? t : 8 - t), y = top + 2 - (t % 3), o = frame % 2; px(x, y, "#b48cff", 2, 2 - o); px(x + 3, y, "#b48cff", 2, 2 - o); px(x + 2, y, "#3b2f4a", 1, 3); }
  }
  function petPop(el, text) {
    const r = el.getBoundingClientRect(), s = document.createElement("span");
    s.className = "g-petpop"; s.textContent = text; s.style.left = (r.left + r.width / 2 + (Math.random() * 30 - 15)) + "px"; s.style.top = (r.top + 6) + "px";
    document.body.appendChild(s); setTimeout(() => s.remove(), 1200);
  }

  // walking along the bottom of every page (or sitting, or hidden) — saved on this device only
  let walker = null;
  function petWalker() {
    const mode = store.get("petShow", "walk");
    if (mode === "hide" || root.dataset.page === "pet") { if (walker) { walker.el.remove(); cancelAnimationFrame(walker.raf); walker = null; } return; }
    if (walker) { walker.mode = mode; return; }
    const el = document.createElement("div"); el.className = "g-walker"; el.title = "pet me (double-click to visit)";
    const cv = document.createElement("canvas"); el.appendChild(cv); document.body.appendChild(el);
    walker = { el, cv, mode, x: 80, dir: 1, frame: 0, pause: 0, last: 0, level: petXP().level, raf: 0 };
    el.addEventListener("click", () => { petCare("pet"); petPop(el, "♥"); });
    el.addEventListener("dblclick", () => { location.hash = "#pet"; });
    const step = (t) => {
      const w = walker; if (!w) return;
      w.raf = requestAnimationFrame(step);
      if (t - w.last < 120) return; w.last = t;
      const max = innerWidth - 80;
      if (w.mode === "walk") {
        if (w.pause > 0) w.pause--; else {
          w.x += w.dir * 3; w.frame++;
          if (w.x > max || w.x < 50) w.dir *= -1;
          if (Math.random() < 0.01) w.pause = 15 + Math.random() * 30;
          if (Math.random() < 0.004) w.dir *= -1;
          if (w.level >= 6 && !(pet.off || []).includes(6) && w.frame % 14 === 0) petPop(el, "♡");
        }
      } else if (w.frame % 8 === 0 && Math.random() < 0.3) w.frame++;
      w.x = Math.min(Math.max(50, w.x), Math.max(50, max));
      el.style.left = w.x + "px"; cv.style.transform = w.dir < 0 ? "scaleX(-1)" : "";
      petSprite((img) => petDraw(cv, img, w.level, w.mode === "walk" && !w.pause ? w.frame : (w.frame >> 2)));
    };
    walker.raf = requestAnimationFrame(step);
  }

  // the little pixel rooms (96 × 96), drawn by hand in code; frame makes things twinkle and drift
  function petRoom(c, name, frame) {
    const px = (x, y, col, w = 1, h = 1) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
    const rnd = (i) => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
    const cloud = (x, y, col) => { px(x + 2, y, col, 8, 1); px(x, y + 1, col, 13, 3); px(x + 4, y - 1, col, 4, 1); };
    if (name === "room") {
      for (let x = 0; x < 96; x++) px(x, 0, (x >> 3) % 2 ? "#fbe3ec" : "#f6d3e0", 1, 64);
      px(0, 64, "#c9a27e", 96, 32); for (let y = 66; y < 96; y += 6) px(0, y, "#b8916e", 96, 1);
      px(58, 12, "#fff", 26, 22); px(60, 14, "#bfe3ff", 22, 18); px(70, 14, "#fff", 2, 18); px(60, 22, "#fff", 22, 2); cloud(61 + (frame >> 3) % 10, 16, "#fff");
      px(10, 70, "#e88bb0", 30, 5); px(12, 75, "#d46f99", 26, 2);              // a rug
      px(8, 40, "#7a5a3c", 2, 24); px(4, 36, "#ffd36e", 10, 5);               // a lamp
    } else if (name === "meadow") {
      px(0, 0, "#cfeaff", 96, 60); cloud(10 + (frame >> 2) % 96 - 20, 10, "#fff"); cloud(60 - (frame >> 3) % 40, 22, "#fff");
      px(0, 58, "#9fd67f", 96, 38); for (let i = 0; i < 40; i++) px(Math.floor(rnd(i) * 96), 60 + Math.floor(rnd(i + 99) * 34), i % 3 ? "#7fc05f" : "#b8e39a", 1, 2);
      for (let i = 0; i < 12; i++) { const x = Math.floor(rnd(i + 7) * 92), y = 64 + Math.floor(rnd(i + 50) * 28), col = ["#ff8fb1", "#fff", "#ffe066", "#c8a2ff"][i % 4]; px(x, y, col); px(x - 1, y + 1, col); px(x + 1, y + 1, col); px(x, y + 2, col); px(x, y + 1, "#f5b700"); }
    } else if (name === "beach") {
      px(0, 0, "#bfe8ff", 96, 44); px(70, 8, "#ffe27a", 10, 10); px(72, 6, "#ffe27a", 6, 14);
      px(0, 44, "#6cc3e8", 96, 16); for (let i = 0; i < 8; i++) px(((i * 13 + (frame >> 1)) % 100) - 4, 46 + (i % 3) * 4, "#a8e0f5", 5, 1);
      px(0, 58, "#bfeaf7", 96, 2); px(0, 60, "#f3dfb5", 96, 36);
      for (let i = 0; i < 6; i++) { const x = Math.floor(rnd(i + 3) * 90), y = 66 + Math.floor(rnd(i + 30) * 26); px(x, y, "#f7c6d4", 3, 2); px(x + 1, y - 1, "#f7c6d4"); }
    } else if (name === "night") {
      px(0, 0, "#1f2350", 96, 64); px(74, 8, "#fff7cf", 8, 8); px(76, 7, "#fff7cf", 4, 10); px(78, 8, "#1f2350", 5, 6);
      for (let i = 0; i < 30; i++) if ((i + (frame >> 1)) % 7) px(Math.floor(rnd(i) * 96), Math.floor(rnd(i + 40) * 56), i % 4 ? "#fff" : "#ffe9a8");
      px(0, 64, "#263d33", 96, 32); for (let i = 0; i < 6; i++) if ((frame + i * 3) % 10 < 6) px(Math.floor(rnd(i + 9) * 92), 66 + Math.floor(rnd(i + 19) * 24), "#e8ff7a");
    } else if (name === "rocks") {
      px(0, 0, "#e7efe9", 96, 50); cloud(20 + (frame >> 3) % 50, 12, "#fff");
      px(0, 50, "#e8dcc4", 96, 46); for (let y = 54; y < 96; y += 5) for (let x = (y >> 1) % 4; x < 96; x += 8) px(x, y, "#d8caae", 4, 1);   // raked sand
      const rock = (x, y, w, h, col, sh) => { px(x + 1, y, col, w - 2, 1); px(x, y + 1, col, w, h - 2); px(x + 1, y + h - 1, sh, w - 2, 1); px(x + 2, y + 1, "#ffffff55", 2, 1); };
      rock(6, 60, 14, 9, "#9c9a96", "#7e7c78"); rock(70, 66, 18, 11, "#b7a99a", "#978a7c"); rock(30, 80, 9, 6, "#c9c3bb", "#a9a39b"); rock(80, 52, 8, 5, "#8f9a8f", "#717c71"); rock(52, 86, 11, 7, "#d1b9a6", "#b19986");
    } else if (name === "clouds") {
      for (let y = 0; y < 96; y++) px(0, y, `hsl(${330 + y / 6}, 90%, ${92 - y / 12}%)`, 96, 1);
      for (let i = 0; i < 6; i++) cloud(((i * 23 + (frame >> 2)) % 120) - 16, 8 + i * 14, "#fff");
      px(0, 84, "#fff", 96, 12); for (let x = 0; x < 96; x += 6) px(x, 82, "#fff", 4, 2);
    } else if (name === "snow") {
      px(0, 0, "#d8e6f5", 96, 64); px(0, 64, "#fbfdff", 96, 32); for (let x = 0; x < 96; x += 7) px(x, 63, "#fbfdff", 4, 1);
      px(8, 40, "#6b4a30", 3, 24); for (let i = 0; i < 4; i++) px(2 + i * 2, 26 + i * 4, "#2f6b4a", 15 - i * 4, 4);   // a little tree
      for (let i = 0; i < 26; i++) px(Math.floor(rnd(i) * 96), (Math.floor(rnd(i + 70) * 96) + frame) % 96, "#fff");
    }
  }

  function showPet() {
    const v = $("rm-view"), x = petXP(), m = petMood();
    const lo = petLevelAt(x.level), hi = petLevelAt(x.level + 1), pct = (x.total - lo) / (hi - lo);
    const next = PET_UNLOCKS.find(([L]) => L > x.level), nextRoom = PET_ROOMS.find(([, , L]) => L > x.level);
    pet.start = pet.start || {};
    const days = [...Array(7)].map((_, i) => { const d = new Date(Date.now() - (6 - i) * 864e5), k = localDay(d);
      const keys = Object.keys(pet.seen).sort(), prev = keys.filter((q) => q < k).pop(), base = pet.start[k] != null ? pet.start[k] : prev ? pet.seen[prev] : null;
      return { k, label: d.toLocaleDateString("en-US", { weekday: "short" }).toLowerCase().slice(0, 2), got: pet.seen[k] != null && base != null ? Math.max(0, pet.seen[k] - base) : 0 }; });
    const most = Math.max(80, ...days.map((d) => d.got)), mode = store.get("petShow", "walk"), STEP = most / 8;
    const room = PET_ROOMS.find(([k, , L]) => k === pet.room && L <= x.level) ? pet.room : "room";
    const choices = things.filter((t) => t.pixel), off = pet.off || [];
    const bar = [...Array(20)].map((_, i) => `<i class="${i < Math.floor(pct * 20) ? "on" : ""}"></i>`).join("");
    v.innerHTML = `<section class="g-pet">
      <div class="g-pethome"><canvas id="rm-petcv" width="96" height="96"></canvas></div>
      <div class="g-petside">
        <p class="g-row"><input id="rm-petname" value="${esc(pet.name)}" aria-label="its name"> <span class="rm-why">level ${x.level}</span></p>
        <div class="g-petsq" title="${x.total} xp">${bar}</div>
        <p class="rm-why">${x.total - lo} / ${hi - lo} xp to level ${x.level + 1}${next ? " · next: " + next[1] + " at " + next[0] : ""}</p>
        <p class="g-row g-tabs"><button type="button" data-pc="feed">feed</button><button type="button" data-pc="pet">pet</button><button type="button" data-pc="play">play</button> <span class="rm-why">${esc(pet.name)} is ${m.food} and ${m.love}.</span></p>
        <p class="g-row"><label class="rm-why">lives in <select id="rm-petroom">${PET_ROOMS.map(([k, l, L]) => `<option value="${k}"${k === room ? " selected" : ""}${L > x.level ? " disabled" : ""}>${l}${L > x.level ? " (level " + L + ")" : ""}</option>`).join("")}</select></label>
          <label class="rm-why">who <select id="rm-petwho"><option value="">pink cow</option>${choices.map((t) => `<option value="${t.id}"${t.id === pet.thing ? " selected" : ""}>${esc(t.title)}</option>`).join("")}</select></label></p>
        <p class="g-row g-tabs"><span class="rm-why">on other pages</span>${[["walk", "walks"], ["sit", "sits"], ["hide", "stays home"]].map(([k, l]) => `<button type="button" data-pshow="${k}" class="${k === mode ? "on" : ""}">${l}</button>`).join("")}</p>
        <p class="rm-why">xp this week</p>
        <div class="g-petweek">${days.map((d) => `<span title="${d.got} xp"><span class="col">${[...Array(8)].map((_, j) => `<i class="${d.got >= (8 - j - 0.5) * STEP ? "on" : ""}"></i>`).join("")}</span><b>${d.label}</b></span>`).join("")}</div>
        <details class="g-petmore"><summary class="rm-why">cute things it's wearing</summary><div class="g-petwear">${PET_UNLOCKS.map(([L, l]) => L <= x.level
          ? `<label><input type="checkbox" data-wear="${L}"${off.includes(L) ? "" : " checked"}> ${esc(l)}</label>` : `<span class="locked">${esc(l)} · level ${L}</span>`).join("")}</div></details>
        <details class="g-petmore"><summary class="rm-why">where the xp comes from (${x.total})</summary><ul class="g-petparts">${x.parts.map(([l, n]) => `<li><span>${esc(l)}</span><span>${n}</span></li>`).join("")}</ul></details>
        ${nextRoom ? `<p class="rm-why">next room: ${esc(nextRoom[1])} at level ${nextRoom[2]}</p>` : ""}
      </div></section>`;
    const cv = $("rm-petcv"), c = cv.getContext("2d"), sprite = document.createElement("canvas"); let frame = 0, hop = 0;
    const draw = () => petSprite((img) => { c.imageSmoothingEnabled = false; petRoom(c, room, frame); petDraw(sprite, img, x.level, frame >> 1); c.drawImage(sprite, 24, 96 - PH - 4 - hop); });
    clearInterval(showPet.t); showPet.t = setInterval(() => { if (root.dataset.page !== "pet") { clearInterval(showPet.t); return; } frame++; if (hop) hop = Math.max(0, hop - 3); draw(); }, 160);
    draw();
    v.querySelectorAll("[data-pc]").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.pc;
      if (k === "feed") { petCare("feed"); ["🍓", "🍰"].forEach((f, i) => setTimeout(() => petPop(cv, f), i * 200)); }
      else if (k === "pet") { petCare("pet"); for (let i = 0; i < 3; i++) setTimeout(() => petPop(cv, "♥"), i * 150); }
      else { petCare("pet"); hop = 14; petPop(cv, "♪"); }
      setTimeout(showPet, 900);
    }));
    v.querySelectorAll("[data-pshow]").forEach((b) => b.addEventListener("click", () => { store.set("petShow", b.dataset.pshow); showPet(); }));
    v.querySelectorAll("[data-wear]").forEach((b) => b.addEventListener("change", () => { const L = +b.dataset.wear; pet.off = (pet.off || []).filter((q) => q !== L); if (!b.checked) pet.off.push(L); savePet(); if (walker) walker.level = x.level; }));
    $("rm-petroom").addEventListener("change", (e) => { pet.room = e.target.value; savePet(); showPet(); });
    $("rm-petname").addEventListener("change", (e) => { pet.name = e.target.value.trim() || "cow"; savePet(); });
    $("rm-petwho").addEventListener("change", (e) => { pet.thing = e.target.value; savePet(); showPet(); });
  }

  /* ============================================================
     MEDIA: books, movies and music, one archive. Like Goodreads + Letterboxd,
     but yours: who you were with, where, when, tags, pages read, a few stars.
     Covers come from Open Library (books) and Apple's iTunes search (movies, music),
     or Wikipedia, or a link / photo you add. Music can come in from Last.fm.
     ============================================================ */
  var media = store.get("media", []);
  let mediaView = store.get("mediaView", { kind: "book", status: "" });
  const saveMedia = () => { store.set("media", media); cloudSoon(); };
  const MEDIA_KINDS = { book: { one: "book", many: "books", done: "read", now: "reading", want: "want to read" },
    movie: { one: "movie", many: "movies", done: "watched", now: "watching", want: "want to watch" },
    music: { one: "album", many: "music", done: "listened", now: "on repeat", want: "want to hear" },
    knicks: { one: "game", many: "knicks games", done: "watched", now: "watching live", want: "going to" } };
  // a Knicks game: quarters (and overtimes) for the Knicks and the other team; the final adds itself up unless you type one
  // quarter boxes hold the running score at the end of each quarter, so the final is the last one filled in
  const kScore = (m) => { const q = m.q || [], last = (i) => { for (let j = q.length - 1; j >= 0; j--) if (q[j][i] !== "" && q[j][i] != null) return +q[j][i]; return null; };
    const nyk = m.fin && m.fin[0] !== "" && m.fin[0] != null ? +m.fin[0] : last(0), opp = m.fin && m.fin[1] !== "" && m.fin[1] != null ? +m.fin[1] : last(1);
    return { nyk, opp, res: nyk == null || opp == null || nyk === opp ? "" : nyk > opp ? "W" : "L" }; };
  const kCard = (m) => { const k = kScore(m); return `<span class="g-kcard ${k.res}"><b>NYK</b><i>${k.nyk ?? "–"}</i><b>${esc((m.opp || "?").toUpperCase().slice(0, 14))}</b><i>${k.opp ?? "–"}</i><em>${k.res || ""}</em><small>${m.home === false ? "away" : "home"} · ${esc(m.date || m.era || "")}</small></span>`; };
  const big = (u) => String(u || "").replace(/\/\d+x\d+(bb)?\.(jpg|png)$/, "/600x600bb.$2");
  async function mediaSearch(kind, q) {
    const out = [];
    try {
      if (kind === "book") {
        const r = await (await fetch("https://openlibrary.org/search.json?limit=12&fields=key,title,author_name,first_publish_year,cover_i,number_of_pages_median&q=" + encodeURIComponent(q))).json();
        (r.docs || []).forEach((d) => out.push({ title: d.title, by: (d.author_name || [])[0] || "", year: d.first_publish_year || "", cover: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : "", pages: d.number_of_pages_median || "", ext: "ol:" + d.key }));
        if (/modern library|penguin|vintage|translat/i.test(q)) try {      // a particular edition: look for that edition's own cover
          const r2 = await (await fetch("https://openlibrary.org/search.json?limit=6&fields=title,author_name,editions,editions.title,editions.cover_i,editions.number_of_pages,editions.publisher&q=" + encodeURIComponent(q.replace(/modern library|penguin classics|penguin|vintage/ig, "")) + "&publisher=" + encodeURIComponent((q.match(/modern library|penguin|vintage/i) || [""])[0]))).json();
          (r2.docs || []).forEach((d) => ((d.editions || {}).docs || []).forEach((e) => { if (e.cover_i) out.unshift({ title: e.title, by: (d.author_name || [])[0] || "", year: "", cover: `https://covers.openlibrary.org/b/id/${e.cover_i}-L.jpg`, pages: e.number_of_pages || "", ext: "ole:" + e.cover_i }); }));
        } catch (e) {}
      } else if (kind === "music") {
        const r = await (await fetch("https://itunes.apple.com/search?limit=12&media=music&entity=album&term=" + encodeURIComponent(q))).json();
        (r.results || []).forEach((d) => out.push({ title: String(d.collectionName || "").replace(/ - (Single|EP)$/, ""), by: d.artistName, year: String(d.releaseDate || "").slice(0, 4), cover: big(d.artworkUrl100), ext: "it:" + d.collectionId }));
      } else {        // movies: Wikipedia has the posters
        const r = await (await fetch("https://en.wikipedia.org/w/api.php?origin=*&format=json&action=query&generator=search&gsrlimit=10&prop=pageimages&piprop=thumbnail&pithumbsize=500&pilicense=any&gsrsearch=" + encodeURIComponent(q + " film"))).json();
        Object.values((r.query || {}).pages || {}).sort((a, b) => a.index - b.index)
          .filter((p) => p.thumbnail && (/film\)|\(\d{4}/.test(p.title) || /\/wikipedia\/en\//.test(p.thumbnail.source)))
          .forEach((p) => out.push({ title: p.title.replace(/ \((\d{4} )?(American |British )?film\)$/, ""), by: "", year: (p.title.match(/\((\d{4})/) || [])[1] || "", cover: p.thumbnail.source.split("?")[0], ext: "wp:" + p.pageid }));
      }
    } catch (e) {}
    return out;
  }
  // Last.fm: what you listened to, grouped into albums per day
  async function lastfmSync(st) {
    const lf = store.get("lastfm", {}); if (!lf.user || !lf.key) return "add your last.fm name and api key first";
    let added = 0, pageN = 1, pages = 1; const from = lf.since || Math.floor(Date.now() / 1000) - 30 * 86400;
    const byKey = new Map(media.filter((m) => m.lf).map((m) => [m.lf, m]));
    while (pageN <= pages && pageN <= 10) {
      st(`syncing… page ${pageN}`);
      const r = await (await fetch(`https://ws.audioscrobbler.com/2.0/?method=user.getrecenttracks&format=json&limit=200&extended=0&user=${encodeURIComponent(lf.user)}&api_key=${encodeURIComponent(lf.key)}&from=${from}&page=${pageN}`)).json();
      if (r.error) return "last.fm said: " + r.message;
      const rt = r.recenttracks || {}; pages = +((rt["@attr"] || {}).totalPages || 1);
      for (const t of [].concat(rt.track || [])) {
        if (!t.date) continue;            // playing right now
        const day = new Date(+t.date.uts * 1000).toISOString().slice(0, 10), artist = (t.artist || {})["#text"] || "", album = (t.album || {})["#text"] || t.name;
        const key = (artist + "|" + album + "|" + day).toLowerCase();
        let m = byKey.get(key);
        if (!m) { m = { id: uid(), kind: "music", title: album, by: artist, status: "listened", date: day, plays: 0, tags: ["last.fm"], with: [], lf: key, cover: ((t.image || [])[3] || {})["#text"] || "", added: new Date().toISOString(), log: [] }; media.push(m); byKey.set(key, m); added++; }
        m.plays = (m.plays || 0) + 1; m.updated = new Date().toISOString();
      }
      pageN++;
    }
    lf.since = Math.floor(Date.now() / 1000); store.set("lastfm", lf); saveMedia();
    return `added ${added} album days from last.fm`;
  }
  function mediaEdit(m, isNew) {
    const K = MEDIA_KINDS[m.kind], pop = document.createElement("div"); pop.className = "g-savepop";
    const people = [...new Set(media.flatMap((x) => x.with || []))].sort(), tagsAll = [...new Set(media.flatMap((x) => x.tags || []))].sort();
    m.with = m.with || []; m.tags = m.tags || []; m.log = m.log || [];
    const chips = (key, listId) => `<span class="g-tchips" data-chips="${key}">${m[key].map((g) => `<button type="button" class="g-chip" data-un="${esc(g)}">${esc(g)} ×</button>`).join("")}<input list="${listId}" placeholder="add…" data-add="${key}"></span>`;
    const draw = () => {
      pop.innerHTML = `<div class="g-savebox g-medbox"><button type="button" class="rm-x" aria-label="close">×</button>
        <div class="g-medtop"><div class="g-medcov ${m.kind}">${m.kind === "knicks" ? kCard(m) : m.cover ? `<img src="${esc(m.cover)}" referrerpolicy="no-referrer" alt="">` : `<span>${esc(m.title || "")}</span>`}</div>
        <div>
          ${m.kind === "knicks" ? `<input id="rm-mdopp" value="${esc(m.opp || "")}" placeholder="who they played (e.g. celtics)" class="g-medtitle">
          <p class="g-row g-tabs"><button type="button" data-home="1" class="${m.home === false ? "" : "on"}">at home (msg)</button><button type="button" data-home="0" class="${m.home === false ? "on" : ""}">away</button></p>` : `<input id="rm-mdt" value="${esc(m.title || "")}" placeholder="title" class="g-medtitle">
          <p class="g-row"><input id="rm-mdby" value="${esc(m.by || "")}" placeholder="${m.kind === "book" ? "author" : m.kind === "movie" ? "director" : "artist"}"> <input id="rm-mdyr" value="${esc(m.year || "")}" placeholder="year" size="5"></p>`}
          ${m.kind === "book" ? `<p class="g-row"><input id="rm-mded" value="${esc(m.edition || "")}" placeholder="edition / translation (e.g. modern library)"></p>` : ""}
          <p class="g-row g-tabs">${[["done", K.done], ["now", K.now], ["want", K.want]].map(([k, l]) => `<button type="button" data-st="${k}" class="${(m.status || "done") === k ? "on" : ""}">${l}</button>`).join("")}</p>
          <p class="g-row g-stars">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}" class="${(m.stars || 0) >= n ? "on" : ""}">★</button>`).join("")}</p>
        </div></div>
        ${m.kind === "knicks" ? (() => { m.q = m.q && m.q.length ? m.q : [["", ""], ["", ""], ["", ""], ["", ""]]; m.fin = m.fin || ["", ""]; const k = kScore(m);
          return `<table class="g-kq"><tr><th></th>${m.q.map((_, i) => `<th>${i < 4 ? "q" + (i + 1) : "ot" + (i > 4 ? i - 3 : "")}</th>`).join("")}<th>final</th></tr>
          ${[["knicks", 0], [m.opp || "them", 1]].map(([l, t]) => `<tr><td class="rm-why">${esc(l)}</td>${m.q.map((r, i) => `<td><input type="number" min="0" data-q="${i}" data-t="${t}" value="${esc(r[t])}"></td>`).join("")}<td><input type="number" min="0" data-fin="${t}" value="${esc(m.fin[t])}" placeholder="${t ? k.opp ?? "" : k.nyk ?? ""}"></td></tr>`).join("")}</table>
          <p class="g-row"><button type="button" id="rm-mdot">+ overtime</button> <span class="rm-why">${k.res === "W" ? "knicks win" : k.res === "L" ? "knicks lose" : ""}${k.nyk != null && k.opp != null ? ` ${k.nyk}–${k.opp}` : ""} · each box is the score at the end of that quarter; the final is the last one unless you type it</span></p>`; })() : ""}
        ${m.kind === "book" ? `<p class="g-row"><label class="rm-why">on page <input id="rm-mdpg" type="number" min="0" value="${esc(m.page || "")}" style="width:6em"></label> <label class="rm-why">of <input id="rm-mdpgs" type="number" min="0" value="${esc(m.pages || "")}" style="width:6em"></label> ${m.pages ? `<span class="g-medbar"><i style="width:${Math.min(100, Math.round((m.page || 0) / m.pages * 100))}%"></i></span> ${Math.min(100, Math.round((m.page || 0) / m.pages * 100))}%` : ""}</p>` : ""}
        <p class="g-row"><label class="rm-why"><input type="checkbox" id="rm-mdpast"${m.past ? " checked" : ""}> from the past</label> ${m.past ? `<label class="rm-why">when <input id="rm-mdera" value="${esc(m.era || "")}" placeholder="high school, 2014, a summer"></label> <label class="rm-why">date (if you know it) <input type="date" id="rm-mddate" value="${esc(m.date || "")}"></label>` : `<label class="rm-why">when <input type="date" id="rm-mddate" value="${esc(m.date || "")}"></label>`} <label class="rm-why">where <input id="rm-mdwhere" value="${esc(m.where || "")}" placeholder="home, a plane, mom's house"></label></p>
        <p class="g-row"><span class="rm-why">with</span> ${chips("with", "rm-mdppl")} <span class="rm-why">${m.with.length ? "" : "(by myself)"}</span></p>
        <p class="g-row"><span class="rm-why">tags</span> ${chips("tags", "rm-mdtags")}</p>
        <datalist id="rm-mdppl">${people.map((g) => `<option value="${esc(g)}">`).join("")}</datalist><datalist id="rm-mdtags">${tagsAll.map((g) => `<option value="${esc(g)}">`).join("")}</datalist>
        <textarea id="rm-mdnotes" rows="3" placeholder="notes, a line you loved, what it made you think of">${esc(m.notes || "")}</textarea>
        <p class="g-row"${m.kind === "knicks" ? " hidden" : ""}><label class="rm-why">cover <input id="rm-mdcov" value="${esc(String(m.cover || "").startsWith("data:") ? "" : m.cover || "")}" placeholder="paste a picture link"></label> <label class="g-filebtn">upload a photo<input type="file" accept="image/*" id="rm-mdcovf" hidden></label> <button type="button" id="rm-mdfind">find covers</button></p>
        <div class="g-medfind" id="rm-mdfound"></div>
        ${m.log.length ? `<details><summary class="rm-why">history (${m.log.length})</summary>${m.log.slice().reverse().map((l) => `<div class="rm-why">${esc(l.at.slice(0, 10))} · ${esc(l.what)}</div>`).join("")}</details>` : ""}
        <p class="g-row">${isNew ? `<button type="button" id="rm-mdadd">add it</button>` : `<button type="button" id="rm-mddone">done</button> <button type="button" id="rm-mddel" class="rm-why">delete</button>`}</p></div>`;
      const q = (s) => pop.querySelector(s), log = (what) => { m.updated = new Date().toISOString(); m.log.push({ at: m.updated, what }); };
      const field = (sel, key, label, num) => { const el = q(sel); if (el) el.addEventListener("change", () => { const v = num ? +el.value || "" : el.value.trim(); if (v === (m[key] || "")) return; if (!isNew) log(`${label}: ${v}`); m[key] = v; if (!isNew) saveMedia(); if (key === "pages" || key === "page") setTimeout(draw, 0); }); };
      if (m.kind === "knicks") {
        const opp = q("#rm-mdopp"); if (opp) opp.addEventListener("change", () => { m.opp = opp.value.trim().toLowerCase(); m.title = "knicks vs " + m.opp; if (!isNew) saveMedia(); setTimeout(draw, 0); });
        pop.querySelectorAll("[data-home]").forEach((b) => (b.onclick = () => { m.home = b.dataset.home === "1"; if (!isNew) saveMedia(); draw(); }));
        pop.querySelectorAll("[data-q]").forEach((inp) => inp.addEventListener("change", () => { m.q[+inp.dataset.q][+inp.dataset.t] = inp.value === "" ? "" : +inp.value; m.updated = new Date().toISOString(); if (!isNew) saveMedia(); setTimeout(draw, 0); }));
        pop.querySelectorAll("[data-fin]").forEach((inp) => inp.addEventListener("change", () => { m.fin[+inp.dataset.fin] = inp.value === "" ? "" : +inp.value; if (!isNew) { const k = kScore(m); log(`final ${k.nyk}–${k.opp}`); saveMedia(); } setTimeout(draw, 0); }));
        const ot = q("#rm-mdot"); if (ot) ot.onclick = () => { m.q.push(["", ""]); draw(); };
      }
      field("#rm-mdt", "title", "title"); field("#rm-mdby", "by", "by"); field("#rm-mdyr", "year", "year"); field("#rm-mded", "edition", "edition"); field("#rm-mddate", "date", "when"); field("#rm-mdwhere", "where", "where"); field("#rm-mdnotes", "notes", "notes"); field("#rm-mdpg", "page", "on page", true); field("#rm-mdera", "era", "when"); field("#rm-mdpgs", "pages", "pages", true);
      q(".rm-x").onclick = () => { pop.remove(); showMedia(); };
      q("#rm-mdpast").onchange = (e) => { m.past = e.target.checked; if (m.past && m.date === today() && isNew) m.date = ""; if (!m.past && !m.date) m.date = today(); if (!isNew) { log(m.past ? "moved to the past" : "moved to now"); saveMedia(); } setTimeout(draw, 0); };
      pop.querySelectorAll("[data-st]").forEach((b) => (b.onclick = () => { m.status = b.dataset.st; if (m.status === "done" && !m.date && !m.past) m.date = today(); if (!isNew) { log(K[m.status]); saveMedia(); } draw(); }));
      pop.querySelectorAll("[data-star]").forEach((b) => (b.onclick = () => { const n = +b.dataset.star; m.stars = m.stars === n ? 0 : n; if (!isNew) saveMedia(); draw(); }));
      pop.querySelectorAll("[data-chips]").forEach((box) => {
        const key = box.dataset.chips, inp = box.querySelector("input");
        box.querySelectorAll("[data-un]").forEach((b) => (b.onclick = () => { m[key] = m[key].filter((g) => g !== b.dataset.un); if (!isNew) saveMedia(); draw(); }));
        let busy = false;
        const add = () => { if (busy) return; busy = true; const v = inp.value.trim().toLowerCase(); if (v && !m[key].includes(v)) { m[key].push(v); if (!isNew) saveMedia(); } setTimeout(() => { draw(); const n = pop.querySelector(`[data-add="${key}"]`); if (n) n.focus(); }, 0); };
        inp.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); } }); inp.addEventListener("change", add);
      });
      q("#rm-mdcov").addEventListener("change", (e) => { m.cover = e.target.value.trim(); if (!isNew) saveMedia(); draw(); });
      q("#rm-mdcovf").addEventListener("change", async (e) => { const f = e.target.files[0]; if (!f) return; const k = await wallKeep(f); if (!k) return; m.cover = share.code ? fileUrl(k.file) : await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(f); }); if (!isNew) saveMedia(); draw(); });
      q("#rm-mdfind").onclick = async () => {
        const box = q("#rm-mdfound"); box.textContent = "looking…";
        const res = await mediaSearch(m.kind, [m.title, m.by, m.edition].filter(Boolean).join(" "));
        box.innerHTML = res.filter((r) => r.cover).map((r, i) => `<button type="button" data-pick="${i}" title="${esc(r.title)}"><img src="${esc(r.cover)}" referrerpolicy="no-referrer" alt=""></button>`).join("") || "no covers found: paste a link or upload a photo";
        box.querySelectorAll("[data-pick]").forEach((b) => (b.onclick = () => { m.cover = res.filter((r) => r.cover)[+b.dataset.pick].cover; if (!isNew) saveMedia(); draw(); }));
      };
      if (isNew) q("#rm-mdadd").onclick = () => { if (m.kind === "knicks" && !m.title) m.title = "knicks vs " + (m.opp || "?"); if (!m.title) return; m.added = new Date().toISOString(); m.log.push({ at: m.added, what: "logged" + (m.with.length ? " · with " + m.with.join(", ") : "") }); media.push(m); saveMedia(); pop.remove(); showMedia(); };
      else { q("#rm-mddone").onclick = () => { pop.remove(); showMedia(); }; const del = q("#rm-mddel"); del.onclick = () => { if (!confirmTwice(del, "delete?")) return; media = media.filter((x) => x !== m); saveMedia(); pop.remove(); showMedia(); }; }
    };
    pop.addEventListener("click", (e) => { if (e.target === pop) { pop.remove(); showMedia(); } });
    document.body.appendChild(pop); draw();
  }
  function showMedia() {
    if (mediaView.kind === "music") mediaView.kind = "book";
    const v = $("rm-view"), kind = mediaView.kind, K = MEDIA_KINDS[kind] || null;
    const year = String(new Date().getFullYear());
    const mine = media.filter((m) => m.kind !== "music" && (kind === "all" || m.kind === kind));
    const when = (m) => (m.past ? (m.date || "0000") : m.date || String(m.added || "").slice(0, 10));
    const shown = mine.filter((m) => !mediaView.status || (m.status || "done") === mediaView.status)
      .sort((a, b) => (a.past ? 1 : 0) - (b.past ? 1 : 0) || String(when(b)).localeCompare(String(when(a))) || String(b.added || "").localeCompare(String(a.added || "")));
    const now = media.filter((m) => m.status === "now" && (kind === "all" || m.kind === kind));
    const count = (k) => media.filter((m) => m.kind === k && !m.past && (m.status || "done") === "done" && String(m.date || "").startsWith(year)).length, logged = (k) => media.filter((m) => (!k || m.kind === k) && m.status !== "want").length;
    const lf = store.get("lastfm", {});
    v.innerHTML = `<section class="g-media">
      <div class="g-row g-tabs">${[["book", "books"], ["movie", "movies"], ["knicks", "knicks games"], ["all", "everything"]].map(([k, l]) => `<button type="button" data-mk="${k}" class="${k === kind ? "on" : ""}">${l}</button>`).join("")}
        <span class="g-medcount"><b>${logged()}</b> logged · ${logged("book")} books · ${logged("movie")} movies · ${logged("knicks")} knicks games</span>
        <span class="rm-why">this year: ${count("book")} books · ${count("movie")} movies</span>${kind === "knicks" ? (() => { const g = media.filter((m) => m.kind === "knicks").map(kScore); return ` <span class="g-medcount">record <b>${g.filter((k) => k.res === "W").length}–${g.filter((k) => k.res === "L").length}</b></span>`; })() : ""}</div>
      <div class="g-row g-tabs"><span class="rm-why">logging</span><button type="button" data-mpast="0" class="${mediaView.past ? "" : "on"}">now</button><button type="button" data-mpast="1" class="${mediaView.past ? "on" : ""}">from the past</button>${mediaView.past ? `<span class="rm-why">new ones won't get today's date</span>` : ""}</div>
      ${kind === "knicks" ? `<div class="g-row g-medadd"><input id="rm-mq" placeholder="who did they play?" autocomplete="off"> <button type="button" id="rm-mhand">add a game</button></div><div class="g-medfind" id="rm-mres"></div>` : K ? `<div class="g-row g-medadd"><input id="rm-mq" placeholder="add a ${K.one}: type its name" autocomplete="off"> <button type="button" id="rm-mhand" class="rm-why">add by hand</button></div><div class="g-medfind" id="rm-mres"></div>` : ""}
      ${now.length ? `<div class="g-mednow">${now.map((m) => `<div class="g-mednowi"><button type="button" data-med="${m.id}" class="g-medcov ${m.kind}">${m.cover ? `<img src="${esc(m.cover)}" referrerpolicy="no-referrer" alt="">` : `<span>${esc(m.title)}</span>`}</button><div><b>${esc(m.title)}</b><div class="rm-why">${esc(m.by || "")}${m.edition ? " · " + esc(m.edition) : ""}</div>
        ${m.kind === "book" ? `<div class="g-row"><span class="rm-why">page</span> <input type="number" data-pg="${m.id}" value="${esc(m.page || "")}" style="width:5em"> <span class="rm-why">of ${m.pages || "?"}</span> ${m.pages ? `<span class="g-medbar"><i style="width:${Math.min(100, Math.round((m.page || 0) / m.pages * 100))}%"></i></span>` : ""}</div>` : ""}</div></div>`).join("")}</div>` : ""}
      <div class="g-row g-tabs"><button type="button" data-ms="" class="${mediaView.status ? "" : "on"}">all</button>${K ? [["done", K.done], ["now", K.now], ["want", K.want]].map(([k, l]) => `<button type="button" data-ms="${k}" class="${mediaView.status === k ? "on" : ""}">${l}</button>`).join("") : ""}<span class="rm-why">${shown.length}</span>
        ${kind === "music" ? `<span class="rm-why">last.fm</span> <input id="rm-lfu" placeholder="your last.fm name" value="${esc(lf.user || "")}" size="12"> <input id="rm-lfk" placeholder="api key" value="${esc(lf.key || "")}" size="12"> <button type="button" id="rm-lfsync">sync</button> <span class="rm-why" id="rm-lfst"></span>` : ""}</div>
      <div class="g-medwall ${kind}">${shown.map((m) => `<button type="button" data-med="${m.id}" class="g-medcov ${m.kind}">${m.kind === "knicks" ? kCard(m) : m.cover ? `<img src="${esc(m.cover)}" referrerpolicy="no-referrer" alt="" loading="lazy">` : `<span>${esc(m.title)}</span>`}
        <div class="g-medhover"><b>${esc(m.title)}</b>${m.by ? `<div>${esc(m.by)}</div>` : ""}<div>${esc(MEDIA_KINDS[m.kind][m.status || "done"])}${m.past ? " · " + esc(m.era || "a while ago") : ""}${m.date ? " · " + esc(m.date) : ""}${m.plays ? " · " + m.plays + " plays" : ""}</div>
        ${m.stars ? `<div>${"★".repeat(m.stars)}</div>` : ""}<div>${m.with && m.with.length ? "with " + esc(m.with.join(", ")) : m.kind === "music" ? "" : "by myself"}${m.where ? " · " + esc(m.where) : ""}</div>${(m.tags || []).length ? `<div>${m.tags.map((g) => "#" + esc(g)).join(" ")}</div>` : ""}</div></button>`).join("")}</div>
      ${shown.length ? "" : `<p class="rm-why">nothing here yet.</p>`}</section>`;
    v.querySelectorAll("[data-mk]").forEach((b) => b.addEventListener("click", () => { mediaView.kind = b.dataset.mk; mediaView.status = ""; store.set("mediaView", mediaView); showMedia(); }));
    v.querySelectorAll("[data-mpast]").forEach((b) => b.addEventListener("click", () => { mediaView.past = b.dataset.mpast === "1"; store.set("mediaView", mediaView); showMedia(); }));
    v.querySelectorAll("[data-ms]").forEach((b) => b.addEventListener("click", () => { mediaView.status = b.dataset.ms; store.set("mediaView", mediaView); showMedia(); }));
    v.querySelectorAll("[data-med]").forEach((b) => b.addEventListener("click", () => mediaEdit(media.find((m) => m.id === b.dataset.med), false)));
    v.querySelectorAll("[data-pg]").forEach((inp) => inp.addEventListener("change", () => { const m = media.find((x) => x.id === inp.dataset.pg); m.page = +inp.value || ""; m.updated = new Date().toISOString(); (m.log = m.log || []).push({ at: m.updated, what: "on page " + m.page }); if (m.pages && m.page >= m.pages) { m.status = "done"; m.date = today(); m.log.push({ at: m.updated, what: "finished" }); } saveMedia(); setTimeout(showMedia, 0); }));
    if (K) {
      const blank = (r) => ({ id: uid(), kind, status: "done", date: mediaView.past ? "" : today(), past: !!mediaView.past, era: "", with: [], tags: [], log: [], ...r });
      $("rm-mhand").onclick = () => { const t = $("rm-mq").value.trim(); mediaEdit(kind === "knicks" ? blank({ opp: t.toLowerCase(), title: t ? "knicks vs " + t.toLowerCase() : "", home: true, q: [], fin: ["", ""] }) : blank({ title: t }), true); };
      if (kind === "knicks") $("rm-mq").addEventListener("keydown", (e) => { if (e.key === "Enter") $("rm-mhand").click(); });
      let tm = 0; if (kind !== "knicks") $("rm-mq").addEventListener("input", (e) => { clearTimeout(tm); const q = e.target.value.trim(); if (q.length < 2) { $("rm-mres").innerHTML = ""; return; }
        tm = setTimeout(async () => { const box = $("rm-mres"); box.textContent = "looking…"; const res = await mediaSearch(kind, q); if ($("rm-mq").value.trim() !== q) return;
          box.innerHTML = res.map((r, i) => `<button type="button" data-r="${i}" class="g-medcov ${kind}" title="${esc(r.title)} ${esc(r.by)} ${esc(r.year)}">${r.cover ? `<img src="${esc(r.cover)}" referrerpolicy="no-referrer" alt="">` : `<span>${esc(r.title)}</span>`}<i>${esc(r.title)}${r.year ? " (" + esc(r.year) + ")" : ""}<br>${esc(r.by)}</i></button>`).join("") || `<span class="rm-why">nothing found: add it by hand</span>`;
          box.querySelectorAll("[data-r]").forEach((b) => (b.onclick = () => { const r = res[+b.dataset.r]; mediaEdit(blank({ title: r.title, by: r.by, year: r.year, cover: r.cover, pages: r.pages || "", ext: r.ext }), true); }));
        }, 450); });
    }
    if (kind === "music") {
      const keep = () => store.set("lastfm", { ...store.get("lastfm", {}), user: $("rm-lfu").value.trim(), key: $("rm-lfk").value.trim() });
      $("rm-lfu").onchange = keep; $("rm-lfk").onchange = keep;
      $("rm-lfsync").onclick = async () => { keep(); const st = (t) => ($("rm-lfst").textContent = t); try { st(await lastfmSync(st)); setTimeout(showMedia, 1500); } catch (e) { st("couldn't reach last.fm"); } };
    }
  }

  function showFeed() {
    const v = $("rm-view");
    const all = feedItems();
    let shown = 40, kind = store.get("feedKind", "");
    const kinds = [...new Set(all.map((x) => x.kind))];
    const draw = () => {
      const list = all.filter((x) => !kind || x.kind === kind);
      let lastDay = "", html = "";
      list.slice(0, shown).forEach((x, i) => {
        const day = dayLabel(x.at);
        if (day !== lastDay) { html += `<div class="g-row g-fday">${esc(day)}</div>`; lastDay = day; }
        const pic = x.thumb ? `<img src="${esc(x.thumb)}" alt="" class="${x.px ? "px" : ""}${x.frame || x.kind === "grid picture" ? " frame" : ""}" referrerpolicy="no-referrer">`
          : x.hexes ? `<span class="g-fsw">${x.hexes.slice(0, 9).map((h) => `<i style="background:${esc(h)}"></i>`).join("")}</span>`
          : x.sheet ? `<span class="g-fsheet" data-sheet="${x.sheet.id}"${isPoster(x.sheet) ? ` style="width:${paperW(x.sheet) > paperH(x.sheet) ? 67 : 45}px;height:${paperW(x.sheet) > paperH(x.sheet) ? 45 : 67}px"` : ""}></span>`
          : `<span class="g-fwall">${x.wall ? x.wall.items.length : ""}</span>`;
        html += `<button type="button" class="g-fitem" data-i="${all.indexOf(x)}"><span class="g-fpic">${pic}</span><span class="g-ftext"><b>${esc(x.name)}</b><span>${esc(x.kind)}${x.sub ? " · " + esc(x.sub) : ""}</span></span><span class="g-fwhen">${esc(agoText(x.at))}</span></button>`;
      });
      $("rm-feed").innerHTML = html || `<p class="rm-empty">nothing yet.</p>`;
      $("rm-fmore").hidden = list.length <= shown;
      v.querySelectorAll("[data-fk]").forEach((b) => b.classList.toggle("on", b.dataset.fk === kind));
      // little 8 by 11 pages: the things on them, in place
      v.querySelectorAll(".g-fsheet").forEach((el) => {
        const s = sheets.find((x) => x.id === el.dataset.sheet); if (!s) return;
        const L = sheetLayout(s);
        el.innerHTML = s.cells.map((id, i) => { const t = cellThing(id); if (!t) return ""; const [x, y] = L.at(i);
          return `<img src="${esc(t.pixel)}" alt="" style="left:${x / paperW(s) * 100}%;top:${y / paperH(s) * 100}%;width:${100 / paperW(s)}%;height:${100 / paperH(s)}%">`; }).join("");
      });
    };
    // the count: what you've done, all time. Tap one to go there.
    const letters = sheets.filter((s) => s.format !== "post"), posts = sheets.filter((s) => s.format === "post");
    const tally = [
      [pieces.filter((p) => (p.cells || []).length && p.cells.every(Boolean)).length, "grids done"],
      [letters.filter((s) => (s.cells || []).length && s.cells.every(Boolean)).length, "8 by 11s full"],
      [things.length, "collection items"],
      [art.length, "artworks archived"],
      [posts.filter((s) => !s.story).length, "posts made"],
      [posts.filter((s) => s.story).length, "stories made"],
      [colors.length, "colors"],
    ];
    v.innerHTML = `
      <div class="g-row g-tabs g-fkinds"><button type="button" data-fk="">everything</button>${kinds.map((k) => `<button type="button" data-fk="${esc(k)}">${esc(k)}</button>`).join("")}</div>
      <div class="g-fcols"><div><div class="g-row g-tally">${tally.map(([n, label]) => `<span><b>${n}</b> ${esc(label)}</span>`).join("")}</div><div class="g-feed" id="rm-feed"></div>
      <div class="g-row"><button type="button" id="rm-fmore">more</button></div></div>
      <aside class="g-fsaved" id="rm-fsaved"></aside></div>`;
    // on the right: just the pictures you've saved (saved grids and pictures, posts and stories), newest on top
    const saved = [
      ...collection.filter((w) => w.img || w.thumb).map((w) => ({ at: w.at || w.saved || "", src: w.img || w.thumb, name: w.title || "untitled", px: w.kind === "grid", go: () => { location.hash = "#bin"; } })),
      ...sheets.filter((x) => x.format === "post" && x.thumb).map((x) => ({ at: x.savedAt || x.updated || "", src: x.thumb, name: x.name + (x.poster ? " · poster" : x.story ? " · story" : x.wide ? " · wide post" : " · post"), go: () => { sheetState.cur = x.id; saveSheets(); location.hash = "#sheet"; } })),
    ].filter((x) => x.at).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 60);
    $("rm-fsaved").innerHTML = saved.length ? `<p class="rm-why">saved</p>` + saved.map((x, i) => `<button type="button" data-sv="${i}" title="${esc(x.name)}"><img src="${esc(x.src)}" alt="" class="${x.px ? "px" : ""}" loading="lazy" referrerpolicy="no-referrer"><span>${esc(x.name)}</span></button>`).join("") : "";
    $("rm-fsaved").addEventListener("click", (e) => { const b = e.target.closest("[data-sv]"); if (b) saved[+b.dataset.sv].go(); });
    v.querySelectorAll("[data-fk]").forEach((b) => b.addEventListener("click", () => { kind = b.dataset.fk; store.set("feedKind", kind); shown = 40; draw(); }));
    $("rm-fmore").addEventListener("click", () => { shown += 40; draw(); });
    $("rm-feed").addEventListener("click", (e) => { const b = e.target.closest("[data-i]"); if (b) all[+b.dataset.i].go(); });
    draw();
  }

  // wall note text styles. all optional, so older notes look exactly as before (white box, site font, black)
  const NOTE_FONTS = [["", "plain"], ["helvetica", "helvetica"], ["ballet", "ballet"], ["script", "script"], ["typewriter", "typewriter"]];
  const NOTE_FACE = { helvetica: '"Helvetica Neue", Helvetica, Arial, sans-serif', ballet: '"Ballet", cursive', script: '"Pinyon Script", cursive', typewriter: '"Special Elite", "Courier New", monospace' };
  const NOTE_SIZES = [["", "small"], ["18", "medium"], ["32", "big"], ["56", "huge"]];
  const noteFonts = () => {
    if (document.getElementById("rm-notefonts")) return;
    const l = document.createElement("link"); l.id = "rm-notefonts"; l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=Ballet&family=Pinyon+Script&family=Special+Elite&display=swap";
    document.head.appendChild(l);
  };
  const styleNote = (el, it) => {
    const box = it.bg == null ? "" : it.bg;   // "" = white box (old notes), "none" = just words, "#hex" = that color
    el.classList.toggle("g-wbare", box === "none");
    el.style.background = box && box !== "none" ? box : "";
    const n = el.querySelector(".g-wnote"); if (!n) return;
    n.style.fontFamily = NOTE_FACE[it.font] || "";
    n.style.fontSize = it.size ? it.size + "px" : "";
    n.style.lineHeight = it.size ? "1.2" : "";
    n.style.color = it.ink || "";
  };

  function showWall() {
    noteFonts();
    wallBackupLinks();
    const v = $("rm-view"), G = GRID_SIZE;
    if (!walls.length) { walls.push({ id: uid().replace(/[^a-z0-9]/g, ""), name: "wall 1", items: [], updated: new Date().toISOString() }); wallState.cur = walls[0].id; saveWalls(); }
    let wl = walls.find((x) => x.id === wallState.cur) || walls[walls.length - 1];
    wallState.cur = wl.id;
    let sel = null;
    const undo = [];
    v.innerHTML = `
      <div class="g-row g-wtop">
        <select id="rm-wpick" aria-label="your walls">${walls.map((x) => `<option value="${x.id}"${x.id === wl.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
        <input id="rm-wname" value="${esc(wl.name)}" aria-label="name">
        <button type="button" id="rm-wnew">new wall</button>
        <button type="button" id="rm-wgrid" title="show the grid and line things up on it">grid</button>
        <button type="button" id="rm-wundo">undo</button>
        <span class="g-wzoom"><button type="button" data-wz="-1" aria-label="zoom out">−</button><button type="button" data-wz="0" title="see everything">fit</button><button type="button" data-wz="1" aria-label="zoom in">+</button></span>
        <button type="button" id="rm-wdel" class="rm-why">delete wall</button>
      </div>
      <div class="g-row g-wadd">
        <span class="rm-why">put up:</span>
        <label class="g-upload">pictures<input type="file" accept="image/*" multiple hidden id="rm-wfile"></label>
        <span class="g-tabs">${[["link", "a link"], ["saved", "saved pictures"], ["things", "collection"], ["pixel", "pixel art"], ["colors", "colors"]].map(([k, l]) => `<button type="button" data-wadd="${k}">${l}</button>`).join("")}<button type="button" id="rm-wnote">a note</button></span>
      </div>
      <div id="rm-waddsrc"></div>
      <div class="g-row g-wsel" id="rm-wsel"></div>
      <div class="g-wall" id="rm-wall" tabindex="0"><div class="g-wlayer" id="rm-wlayer"></div><p class="g-whint" id="rm-whint">drag pictures here from your computer, paste one (⌘V), or use "put up" above.</p></div>`;
    const wall = $("rm-wall"), layer = $("rm-wlayer");
    let z = wallState.z || 1, ox = wallState.ox || 0, oy = wallState.oy || 0;
    const place = () => {
      layer.style.transform = `translate(${ox}px, ${oy}px) scale(${z})`;
      layer.style.setProperty("--wz", z);
      wall.style.backgroundSize = `${G * z}px ${G * z}px`; wall.style.backgroundPosition = `${ox}px ${oy}px`;
    };
    let viewSave = 0;
    const keepView = () => { clearTimeout(viewSave); viewSave = setTimeout(() => { wallState.z = z; wallState.ox = ox; wallState.oy = oy; store.set("wallState", wallState); }, 300); };
    const zoomAt = (f, cx, cy) => {
      const r = wall.getBoundingClientRect(), px = cx == null ? r.width / 2 : cx - r.left, py = cy == null ? r.height / 2 : cy - r.top;
      const nz = Math.max(0.05, Math.min(8, z * f));
      ox = px - (px - ox) * nz / z; oy = py - (py - oy) * nz / z; z = nz; place(); keepView();
    };
    const fitAll = () => {
      const W = wall.clientWidth, H = wall.clientHeight;
      if (!wl.items.length) { z = 1; ox = 0; oy = 0; place(); keepView(); return; }
      const x0 = Math.min(...wl.items.map((i) => i.x)), y0 = Math.min(...wl.items.map((i) => i.y));
      const x1 = Math.max(...wl.items.map((i) => i.x + i.w)), y1 = Math.max(...wl.items.map((i) => i.y + i.h));
      z = Math.min(1.5, (W - 2 * G) / (x1 - x0), (H - 2 * G) / (y1 - y0));
      ox = (W - (x1 - x0) * z) / 2 - x0 * z; oy = (H - (y1 - y0) * z) / 2 - y0 * z; place(); keepView();
    };
    const snap = (n) => wallState.grid ? Math.round(n / G) * G : Math.round(n);
    const touch = () => { wl.updated = new Date().toISOString(); saveWalls(); };
    const remember = () => { undo.push(JSON.stringify(wl.items)); if (undo.length > 60) undo.shift(); };

    /* ---- what's on the wall ---- */
    const els = new Map();
    const drawItem = async (it) => {
      let el = els.get(it.id);
      if (!el) {
        el = document.createElement("div"); el.className = "g-witem g-w-" + it.kind; el.dataset.id = it.id;
        el.innerHTML = `<i class="g-whandle" aria-hidden="true"></i>`;
        layer.appendChild(el); els.set(it.id, el);
        let inner;
        if (it.kind === "color") { el.style.background = it.hex; el.title = it.hex; inner = document.createElement("span"); inner.className = "g-wlabel"; inner.textContent = it.hex; }
        else if (it.kind === "note") {
          // a note is locked (drags like a picture) until you double-click it or press "edit text"
          inner = document.createElement("div"); inner.className = "g-wnote"; inner.contentEditable = "false"; inner.spellcheck = false; inner.textContent = it.text || "";
          inner.addEventListener("input", () => { it.text = inner.innerText; touch(); });
          inner.addEventListener("pointerdown", (e) => { if (inner.isContentEditable) e.stopPropagation(); });
          inner.addEventListener("blur", () => lockNote());
          inner.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); lockNote(); } });
        } else {
          inner = new Image(); inner.alt = ""; inner.draggable = false; inner.referrerPolicy = "no-referrer";
          if (it.kind === "pixel") inner.style.imageRendering = "pixelated";
          let src = it.src || "";
          if (it.kind === "file") src = await wallFileUrl(it.file);
          else if (it.kind === "thing") { const t = things.find((x) => x.id === it.thing); src = t ? (it.show === "pixel" ? t.pixel : await cutUrl(t)) : ""; inner.style.imageRendering = it.show === "pixel" ? "pixelated" : ""; }
          else if (it.kind === "pixel") { const p = pixels.find((x) => x.id === it.pixel); src = p ? pixelPicture(p) : ""; }
          if (it.kind === "link") inner.onerror = async () => { inner.onerror = null; const u = it.keep ? await wallFileUrl(it.keep) : ""; if (u) inner.src = u; else el.classList.add("g-wgone"); };
          if (src) inner.src = src; else el.classList.add("g-wgone");
        }
        el.prepend(inner);
      }
      el.style.left = it.x + "px"; el.style.top = it.y + "px"; el.style.width = it.w + "px"; el.style.height = it.h + "px";
      el.style.zIndex = wl.items.indexOf(it) + 1 + (it.kind === "note" ? 10000 : 0);     // words always sit on top of the pictures
      if (it.kind === "note") styleNote(el, it);
      el.classList.toggle("on", sel === it);
    };
    // typing in a note: on while editing, locked again when you click away, press escape or "done"
    let editing = null;
    const editNote = (it) => {
      const el = els.get(it.id), n = el && el.querySelector(".g-wnote"); if (!n) return;
      if (editing && editing !== it) lockNote();
      editing = it; if (sel !== it) sel = it;
      n.contentEditable = "true"; el.classList.add("g-wediting"); n.focus();
      const toEnd = () => { const r = document.createRange(); r.selectNodeContents(n); r.collapse(false); const s1 = getSelection(); s1.removeAllRanges(); s1.addRange(r); };
      toEnd(); editNote.at = Date.now(); editNote.toEnd = toEnd;
      drawSel();
    };
    const lockNote = () => {
      if (!editing) return;
      const el = els.get(editing.id), n = el && el.querySelector(".g-wnote");
      editing = null;
      if (n) { n.contentEditable = "false"; el.classList.remove("g-wediting"); if (document.activeElement === n) n.blur(); }
      drawSel();
    };
    const drawAll = () => {
      els.forEach((el, id) => { if (!wl.items.some((i) => i.id === id)) { el.remove(); els.delete(id); } });
      wl.items.forEach(drawItem);
      $("rm-whint").hidden = wl.items.length > 0;
      drawSel();
    };
    const drawSel = () => {
      els.forEach((el, id) => el.classList.toggle("on", !!sel && sel.id === id));
      const box = $("rm-wsel");
      if (!sel) { box.innerHTML = `<span class="rm-why">${wl.items.length ? "click something to move it, make it bigger, or take it down." : ""}</span>`; return; }
      box.innerHTML = `<button type="button" data-ws="front">to front</button><button type="button" data-ws="back">to back</button>
        <button type="button" data-ws="copy">copy</button>${sel.kind === "note" ? `<button type="button" data-ws="edit">${editing === sel ? "done" : "edit text"}</button>` : ""}${sel.kind === "thing" ? `<button type="button" data-ws="show">${sel.show === "pixel" ? "photo" : "pixels"}</button>` : ""}
        ${sel.kind === "file" || sel.kind === "link" ? `<button type="button" data-ws="open">open big</button>` : ""}
        ${sel.kind === "note" ? `<select data-wn="font" aria-label="font">${NOTE_FONTS.map(([k, l]) => `<option value="${k}"${(sel.font || "") === k ? " selected" : ""}>${l}</option>`).join("")}</select>
        <select data-wn="size" aria-label="text size">${NOTE_SIZES.map(([k, l]) => `<option value="${k}"${String(sel.size || "") === k ? " selected" : ""}>${l}</option>`).join("")}</select>
        <select data-wn="bg" aria-label="box behind the words"><option value=""${!sel.bg ? " selected" : ""}>white box</option><option value="none"${sel.bg === "none" ? " selected" : ""}>no box</option><option value="color"${sel.bg && sel.bg !== "none" ? " selected" : ""}>color box</option></select>
        <label class="g-wink" title="box color"${sel.bg && sel.bg !== "none" ? "" : " hidden"}><input type="color" data-wn="bgc" value="${esc(sel.bg && sel.bg !== "none" ? sel.bg : "#ffffff")}"></label>
        <label class="g-wink" title="text color">text <input type="color" data-wn="ink" value="${esc(sel.ink || "#000000")}"></label>` : ""}
        <button type="button" data-ws="down" class="rm-why">take down</button>`;
      box.querySelectorAll("[data-wn]").forEach((f) => f.addEventListener(f.type === "color" ? "input" : "change", () => {
        const it = sel, k = f.dataset.wn, val = f.value;
        if (k === "font") { if (val) it.font = val; else delete it.font; }
        else if (k === "size") { if (val) it.size = +val; else delete it.size; }
        else if (k === "bg") { if (val === "color") it.bg = box.querySelector('[data-wn="bgc"]').value; else if (val) it.bg = val; else delete it.bg; box.querySelector('[data-wn="bgc"]').parentNode.hidden = val !== "color"; }
        else if (k === "bgc") it.bg = val;
        else if (k === "ink") { if (val.toLowerCase() === "#000000") delete it.ink; else it.ink = val; }
        const el = els.get(it.id);
        if (el) {
          styleNote(el, it);
          const n = el.querySelector(".g-wnote");   // bigger words: grow the note so nothing gets cut off
          if (n && (k === "size" || k === "font")) { it.h = Math.max(it.h, Math.ceil(n.scrollHeight / G) * G); el.style.height = it.h + "px"; }
        }
        touch();
      }));
      box.querySelectorAll("[data-ws]").forEach((b) => b.addEventListener("click", async () => {
        const k = b.dataset.ws, i = wl.items.indexOf(sel);
        if (k === "edit") { if (editing === sel) lockNote(); else editNote(sel); return; }
        if (k === "open") { const src = sel.kind === "file" ? await wallFileUrl(sel.file) : sel.src; window.open(src, "_blank", "noopener"); return; }
        remember();
        if (k === "front") { wl.items.splice(i, 1); wl.items.push(sel); }
        else if (k === "back") { wl.items.splice(i, 1); wl.items.unshift(sel); }
        else if (k === "copy") { const c = { ...sel, id: uid(), x: sel.x + G, y: sel.y + G }; wl.items.push(c); sel = c; }
        else if (k === "show") { sel.show = sel.show === "pixel" ? "photo" : "pixel"; const el = els.get(sel.id); if (el) { el.remove(); els.delete(sel.id); } }
        else if (k === "down") { wl.items.splice(i, 1); sel = null; }
        touch(); drawAll();
      }));
    };

    /* ---- putting things up ---- */
    let cascade = 0;
    const where = (w, h) => {       // the middle of what you're looking at, a little lower and righter each time
      const cx = (wall.clientWidth / 2 - ox) / z, cy = (wall.clientHeight / 2 - oy) / z, d = (cascade++ % 6) * G;
      return [snap(cx - w / 2 + d), snap(cy - h / 2 + d)];
    };
    const put = (item, ar, at) => {
      const W = item.kind === "color" ? 4 * G : item.kind === "note" ? 6 * G : 8 * G;
      const w = W, h = item.kind === "color" ? 4 * G : item.kind === "note" ? 3 * G : Math.round(W / (ar || 1));
      const [x, y] = at ? [snap(at[0] - w / 2), snap(at[1] - h / 2)] : where(w, h);
      remember();
      const it = { id: uid(), x, y, w, h, ar: ar || 0, ...item };
      wl.items.push(it); sel = it; touch(); drawAll();
      return it;
    };
    const toWorld = (cx, cy) => { const r = wall.getBoundingClientRect(); return [(cx - r.left - ox) / z, (cy - r.top - oy) / z]; };
    const addFiles = async (files, at) => {
      for (const f of [...files].filter((f) => /^image\//.test(f.type))) {
        const kept = await wallKeep(f);
        if (kept) put({ kind: "file", file: kept.file, name: f.name }, kept.ar, at);
        if (at) at = [at[0] + G, at[1] + G];
      }
    };
    const addLink = async (src, at) => {
      src = src.trim(); if (!/^https?:\/\/|^data:image\//i.test(src)) return false;
      const ar = await imgRatio(src);
      if (!ar) { $("rm-wsel").innerHTML = `<span class="rm-why">that link isn't a picture that will show here. try the picture's own link (right-click it → copy image address).</span>`; return false; }
      put({ kind: "link", src }, ar, at); wallBackupLinks(); return true;
    };
    $("rm-wfile").addEventListener("change", (e) => { addFiles(e.target.files); e.target.value = ""; });
    $("rm-wnote").addEventListener("click", (e) => { e.currentTarget.blur(); const it = put({ kind: "note", text: "" }); editNote(it); });
    const addSrc = $("rm-waddsrc");
    const addTab = (k) => {
      const open = v.querySelector(`[data-wadd="${k}"]`)?.classList.contains("on");
      v.querySelectorAll("[data-wadd]").forEach((b) => b.classList.toggle("on", !open && b.dataset.wadd === k));
      if (open) { addSrc.innerHTML = ""; return; }
      const pick = (inner) => `<div class="g-prefpick g-wpick">${inner}</div>`;
      if (k === "link") {
        addSrc.innerHTML = `<form class="g-bar" id="rm-wlink"><input placeholder="paste a picture's link" aria-label="picture link"><button type="submit">put up</button></form>`;
        $("rm-wlink").addEventListener("submit", async (e) => { e.preventDefault(); const inp = e.target.querySelector("input"); if (await addLink(inp.value)) inp.value = ""; });
        $("rm-wlink").querySelector("input").focus();
      } else if (k === "saved") {
        const saved = collection.filter((w) => w.img || w.thumb).slice().reverse();
        addSrc.innerHTML = pick(saved.map((w, i) => `<button type="button" data-i="${i}" title="${esc(w.title || "")}"><img src="${esc(w.thumb || w.img)}" alt="" loading="lazy" referrerpolicy="no-referrer"></button>`).join("") || `<p class="rm-empty">nothing saved yet.</p>`);
        addSrc.querySelectorAll("[data-i]").forEach((b) => b.addEventListener("click", () => { const w = saved[+b.dataset.i]; addLink(w.img || w.thumb); }));
      } else if (k === "things") {
        addSrc.innerHTML = pick(things.map((t) => `<button type="button" data-t="${t.id}" title="${esc(t.title)}"><img src="${esc(t.pixel)}" alt=""></button>`).join("") || `<p class="rm-empty">nothing in your collection yet.</p>`);
        addSrc.querySelectorAll("[data-t]").forEach((b) => b.addEventListener("click", async () => {
          const t = things.find((x) => x.id === b.dataset.t), u = await cutUrl(t);
          put({ kind: "thing", thing: t.id, show: "photo" }, u ? await imgRatio(u) || 1 : 1);
        }));
      } else if (k === "pixel") {
        addSrc.innerHTML = pick(pixels.map((p) => `<button type="button" data-p="${p.id}" title="${esc(p.name)}"><img src="${pixelPicture(p)}" alt="" style="image-rendering:pixelated"></button>`).join("") || `<p class="rm-empty">no pixel art yet.</p>`);
        addSrc.querySelectorAll("[data-p]").forEach((b) => b.addEventListener("click", () => { const p = pixels.find((x) => x.id === b.dataset.p); put({ kind: "pixel", pixel: p.id }, p.w / p.h); }));
      } else if (k === "colors") {
        const bank = [...new Set(byHue([...new Set(colors.map((c) => c.hex))].map((hex) => ({ hex }))).map((c) => c.hex))];
        addSrc.innerHTML = bank.length ? `<div class="g-pswatches g-wswatches">${bank.map((h) => `<button type="button" data-c="${esc(h)}" style="background:${esc(h)}" title="${esc(h)}"></button>`).join("")}</div>` : `<p class="rm-empty">your color bank is empty.</p>`;
        addSrc.querySelectorAll("[data-c]").forEach((b) => b.addEventListener("click", () => put({ kind: "color", hex: b.dataset.c })));
      }
    };
    v.querySelectorAll("[data-wadd]").forEach((b) => b.addEventListener("click", () => addTab(b.dataset.wadd)));
    // drop pictures (or a picture dragged from another tab) right where you let go
    wall.addEventListener("dragover", (e) => { e.preventDefault(); wall.classList.add("drop"); });
    wall.addEventListener("dragleave", () => wall.classList.remove("drop"));
    wall.addEventListener("drop", async (e) => {
      e.preventDefault(); wall.classList.remove("drop");
      const at = toWorld(e.clientX, e.clientY);
      if (e.dataTransfer.files.length) return addFiles(e.dataTransfer.files, at);
      const html = e.dataTransfer.getData("text/html"), m = html && html.match(/<img[^>]+src="([^"]+)"/i);
      const link = (m && m[1].replace(/&amp;/g, "&")) || (e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain") || "").split("\n")[0];
      if (link) addLink(link, at);
    });
    const paste = (e) => {
      if (root.dataset.page !== "wall") return document.removeEventListener("paste", paste);
      if (/input|textarea/i.test(e.target.tagName) || e.target.isContentEditable) return;
      const files = [...(e.clipboardData?.files || [])];
      if (files.length) { e.preventDefault(); addFiles(files); return; }
      const t = e.clipboardData?.getData("text") || "";
      if (/^https?:\/\//i.test(t.trim())) { e.preventDefault(); addLink(t); }
    };
    document.addEventListener("paste", paste);

    /* ---- moving things, making them bigger, looking around ---- */
    const pts = new Map();
    let act = null, pinch = null, tap = { id: "", t: 0 };
    wall.addEventListener("pointerdown", (e) => {
      if (e.target.isContentEditable && editing && e.target.closest(".g-witem")?.dataset.id === editing.id) return;
      lockNote();
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      wall.setPointerCapture(e.pointerId);
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) }; act = null; return; }
      const el = e.target.closest(".g-witem"), it = el && wl.items.find((i) => i.id === el.dataset.id);
      if (it && it.kind === "note" && tap.id === it.id && Date.now() - tap.t < 450) {     // double-click a note: type in it
        tap.t = 0; pts.delete(e.pointerId); wall.releasePointerCapture(e.pointerId); act = null; e.preventDefault(); editNote(it); return;
      }
      if (it) tap = { id: it.id, t: Date.now() };
      if (it) {
        e.preventDefault();
        if (sel !== it) { sel = it; drawSel(); }
        remember();
        act = { it, kind: e.target.classList.contains("g-whandle") ? "size" : "move", x: e.clientX, y: e.clientY, ix: it.x, iy: it.y, iw: it.w, ih: it.h, moved: false };
      } else {
        if (sel) { sel = null; drawSel(); }
        act = { kind: "pan", x: e.clientX, y: e.clientY, ox, oy };
      }
    });
    wall.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y); zoomAt(d / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2); pinch.d = d; return; }
      if (!act) return;
      const dx = (e.clientX - act.x), dy = (e.clientY - act.y);
      if (act.kind === "pan") { ox = act.ox + dx; oy = act.oy + dy; place(); keepView(); return; }
      act.moved = true;
      const it = act.it;
      if (act.kind === "move") { it.x = snap(act.ix + dx / z); it.y = snap(act.iy + dy / z); }
      else {
        const keepShape = it.kind !== "note" && it.kind !== "color" && !e.shiftKey;
        it.w = Math.max(G, snap(act.iw + dx / z));
        it.h = keepShape ? Math.max(4, Math.round(it.w / (it.ar || act.iw / act.ih))) : Math.max(G, snap(act.ih + dy / z));
      }
      drawItem(it);
    });
    const up = (e) => {
      pts.delete(e.pointerId); if (pts.size < 2) pinch = null;
      if (!pts.size && act) { if (act.it) { if (act.moved) { touch(); tap.t = 0; } else undo.pop(); } act = null; }
    };
    wall.addEventListener("pointerup", up);
    // the double-click that opened a note would select a word: put the cursor at the end instead
    wall.addEventListener("dblclick", () => { if (editing && Date.now() - (editNote.at || 0) < 600) editNote.toEnd(); }); wall.addEventListener("pointercancel", up);
    // scroll to look around; pinch on a trackpad or ⌘/ctrl + scroll to zoom
    wall.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
      else { ox -= e.deltaX; oy -= e.deltaY; place(); keepView(); }
    }, { passive: false });
    v.querySelectorAll("[data-wz]").forEach((b) => b.addEventListener("click", () => { const d = +b.dataset.wz; if (!d) fitAll(); else zoomAt(d > 0 ? 1.25 : 0.8); }));
    const keys = (e) => {
      if (root.dataset.page !== "wall") return document.removeEventListener("keydown", keys);
      if (/input|select|textarea/i.test(e.target.tagName) || e.target.isContentEditable) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); $("rm-wundo").click(); return; }
      if (!sel) return;
      if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); remember(); wl.items = wl.items.filter((i) => i !== sel); sel = null; touch(); drawAll(); return; }
      const step = wallState.grid ? G : (e.shiftKey ? 10 : 1), mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (mv) { e.preventDefault(); sel.x += mv[0] * step; sel.y += mv[1] * step; drawItem(sel); touch(); }
    };
    document.addEventListener("keydown", keys);

    /* ---- the walls themselves ---- */
    $("rm-wundo").addEventListener("click", () => { if (!undo.length) return; wl.items = JSON.parse(undo.pop()); sel = null; touch(); drawAll(); });
    const markGrid = () => { $("rm-wgrid").classList.toggle("on", !!wallState.grid); wall.classList.toggle("g-wplain", !wallState.grid); };
    $("rm-wgrid").addEventListener("click", () => { wallState.grid = !wallState.grid; saveWalls(); markGrid(); });
    $("rm-wpick").addEventListener("change", (e) => { wallState.cur = e.target.value; wallState.z = 1; wallState.ox = wallState.oy = 0; saveWalls(); showWall(); });
    $("rm-wname").addEventListener("change", (e) => { wl.name = e.target.value.trim() || wl.name; touch(); showWall(); });
    $("rm-wnew").addEventListener("click", () => { const w = { id: uid().replace(/[^a-z0-9]/g, ""), name: "wall " + (walls.length + 1), items: [], updated: new Date().toISOString() }; walls.push(w); wallState.cur = w.id; wallState.z = 1; wallState.ox = wallState.oy = 0; saveWalls(); showWall(); });
    const del = $("rm-wdel");
    del.addEventListener("click", () => { if (!confirmTwice(del, "delete this wall?")) return; walls = walls.filter((x) => x !== wl); wallState.cur = walls.length ? walls[walls.length - 1].id : ""; saveWalls(); showWall(); });

    markGrid(); place(); drawAll();
  }

  function showPixel() {
    const v = $("rm-view"), G = GRID_SIZE;
    if (!pixels.length) { pixels.push(newPixelPiece(64, 48)); pxState.cur = pixels[0].id; savePx(); }
    let pc = pixels.find((x) => x.id === pxState.cur) || pixels[pixels.length - 1];
    pxState.cur = pc.id;
    const undo = [], redo = [];
    const bank = [...new Set(byHue([...new Set(colors.map((c) => c.hex))].map((hex) => ({ hex }))).map((c) => c.hex))];
    v.innerHTML = `
      <div class="g-row g-ptop">
        <select id="rm-xpick" aria-label="your pixel art">${pixels.map((x) => `<option value="${x.id}"${x.id === pc.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
        <input id="rm-xname" value="${esc(pc.name)}" aria-label="name">
        <span class="g-xnew">size <input id="rm-xw" type="number" min="1" max="${PX_MAX}" value="${pc.w}" aria-label="width in pixels"> × <input id="rm-xh" type="number" min="1" max="${PX_MAX}" value="${pc.h}" aria-label="height in pixels">
          <select id="rm-xsize" aria-label="pick a shape"><option value="">shapes…</option><option value="ref">like the reference picture</option>${PX_SHAPES.map(([l, list]) => `<optgroup label="${l}">${list.map(([w, h]) => `<option value="${w}x${h}">${w} × ${h}</option>`).join("")}</optgroup>`).join("")}</select>
          <button type="button" id="rm-xnew" title="start a new piece this size">new</button><button type="button" id="rm-xresize" title="make this piece this size (keeps what you drew, in the middle)">resize</button></span>
        <button type="button" id="rm-xcopy">copy</button>
        <button type="button" id="rm-xpng">download</button>
        <button type="button" id="rm-xthing">add to collection</button>
        <button type="button" id="rm-xdel" class="rm-why">delete</button>
      </div>
      <div class="g-pwork">
        <div class="g-pleft">
          <div class="g-row g-ptools">
            <span class="g-tabs">${[["pen", "pen"], ["erase", "eraser"], ["fill", "fill"], ["drop", "pick color"]].map(([k, l]) => `<button type="button" data-xtool="${k}">${l}</button>`).join("")}</span>
            <button type="button" id="rm-xmirror" title="draw on both sides at once">mirror</button>
            <button type="button" id="rm-xgrid">grid</button>
            <button type="button" id="rm-xundo">undo</button><button type="button" id="rm-xredo">redo</button>
            <button type="button" id="rm-xclear" class="rm-why">clear</button>
          </div>
          <div class="g-pboard"><canvas id="rm-xboard"></canvas></div>
          <div class="g-pcolor">
            <canvas id="rm-xwheel" width="196" height="196" aria-label="color wheel"></canvas>
            <div class="g-pcolorside">
              <div class="g-row"><i class="g-pnow" id="rm-xnow"></i><input id="rm-xhex" value="${esc(pxState.color)}" aria-label="color code" spellcheck="false"></div>
              <div class="g-row"><span class="rm-why">light</span><input type="range" id="rm-xval" min="0" max="100"></div>
              <div class="g-row rm-why">just used</div>
              <div class="g-pswatches" id="rm-xrecent"></div>
            </div>
          </div>
          <div class="g-row"><span class="rm-why">palette</span>${palPick("pixel", pxState.pal)}</div>
          ${(() => { const p = palettes.find((x) => x.id === pxState.pal); return p ? `<div class="g-pswatches g-ppal">${p.hexes.map((h) => `<button type="button" data-xc="${esc(h)}" style="background:${esc(h)}" title="${esc(h)}"></button>`).join("")}</div>` : ""; })()}
          ${bank.length ? `<div class="g-row rm-why">color bank</div><div class="g-pswatches g-pbank">${bank.map((h) => `<button type="button" data-xc="${esc(h)}" style="background:${esc(h)}" title="${esc(h)}"></button>`).join("")}</div>` : ""}
        </div>
        <div class="g-pright">
          <div class="g-row g-tabs" id="rm-xreftabs">${[["link", "link"], ["saved", "saved pictures"], ["things", "collection"], ["file", "a file"]].map(([k, l]) => `<button type="button" data-xref="${k}">${l}</button>`).join("")}</div>
          <div id="rm-xrefsrc"></div>
          <div class="g-pref" id="rm-xref"><p class="rm-empty">a reference picture goes here.</p></div>
          <div class="g-row g-prefctl">
            <button type="button" data-xz="-1" aria-label="zoom out">−</button><button type="button" data-xz="0">fit</button><button type="button" data-xz="1" aria-label="zoom in">+</button>
            <button type="button" id="rm-xrefdrop" title="click the picture to take its color">pick color</button>
            <label class="rm-why"><input type="checkbox" id="rm-xtrace"${pxState.trace ? " checked" : ""}> trace</label>
            <input type="range" id="rm-xtraceA" min="10" max="80" value="${Math.round(pxState.traceA * 100)}" aria-label="how faint the tracing is">
          </div>
        </div>
      </div>`;

    /* ---- the board ---- */
    const board = $("rm-xboard"), bctx = board.getContext("2d");
    let cell = 1;
    const sizeBoard = () => {
      const wide = window.innerWidth >= 1100;
      const roomW = $("rm-view").clientWidth - (wide ? 17 * G : 0), roomH = Math.max(12 * G, window.innerHeight - 5 * G);
      cell = Math.max(2, Math.floor(Math.min(roomW / pc.w, (wide ? roomH : 1e9) / pc.h)));
      board.width = pc.w * cell; board.height = pc.h * cell;
      drawBoard();
    };
    const drawBoard = () => {
      const W = board.width, H = board.height;
      bctx.clearRect(0, 0, W, H);
      // see-through shows as a soft checkerboard
      for (let y = 0; y < pc.h; y++) for (let x = 0; x < pc.w; x++) { bctx.fillStyle = (x + y) % 2 ? "#f3f3f3" : "#ffffff"; bctx.fillRect(x * cell, y * cell, cell, cell); }
      if (pxState.trace && pxRefImg && pxRefImg.complete && pxRefImg.naturalWidth) {
        const k = Math.min(W / pxRefImg.naturalWidth, H / pxRefImg.naturalHeight), w = pxRefImg.naturalWidth * k, h = pxRefImg.naturalHeight * k;
        bctx.globalAlpha = pxState.traceA; bctx.imageSmoothingEnabled = true; bctx.drawImage(pxRefImg, (W - w) / 2, (H - h) / 2, w, h); bctx.globalAlpha = 1;
      }
      pc.px.forEach((c, i) => { if (c) { bctx.fillStyle = c; bctx.fillRect((i % pc.w) * cell, Math.floor(i / pc.w) * cell, cell, cell); } });
      if (pxState.grid && cell >= 6) {
        bctx.strokeStyle = "rgba(0,0,0,.08)"; bctx.lineWidth = 1; bctx.beginPath();
        for (let x = 1; x < pc.w; x++) { bctx.moveTo(x * cell + 0.5, 0); bctx.lineTo(x * cell + 0.5, H); }
        for (let y = 1; y < pc.h; y++) { bctx.moveTo(0, y * cell + 0.5); bctx.lineTo(W, y * cell + 0.5); }
        bctx.stroke();
      }
      if (pxState.mirror) { bctx.strokeStyle = "rgba(0,0,0,.35)"; bctx.beginPath(); bctx.moveTo(W / 2 + 0.5, 0); bctx.lineTo(W / 2 + 0.5, H); bctx.stroke(); }
    };
    const snap = () => ({ w: pc.w, h: pc.h, px: pc.px.slice() });
    const touch = () => { pc.updated = new Date().toISOString(); savePx(); };
    const setPx = (x, y, c) => {
      const put = (xx) => { if (xx >= 0 && xx < pc.w && y >= 0 && y < pc.h) pc.px[y * pc.w + xx] = c; };
      put(x); if (pxState.mirror) put(pc.w - 1 - x);
    };
    const fill = (x, y, c) => {
      const from = pc.px[y * pc.w + x];
      if (from === c) return;
      const q = [[x, y]], seen = new Set();
      while (q.length) {
        const [a, b] = q.pop(), i = b * pc.w + a;
        if (a < 0 || b < 0 || a >= pc.w || b >= pc.h || seen.has(i) || pc.px[i] !== from) continue;
        seen.add(i); pc.px[i] = c;
        q.push([a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]);
      }
    };
    const cellAt = (e) => { const r = board.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) / r.width * pc.w), Math.floor((e.clientY - r.top) / r.height * pc.h)]; };
    let down = false, last = null;
    const line = (a, b, c) => {     // every pixel between two points, so fast strokes don't leave gaps
      let [x0, y0] = a; const [x1, y1] = b, dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
      let err = dx + dy;
      for (;;) { setPx(x0, y0, c); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } }
    };
    board.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      const [x, y] = cellAt(e);
      if (x < 0 || y < 0 || x >= pc.w || y >= pc.h) return;
      if (pxState.tool === "drop") { const c = pc.px[y * pc.w + x]; if (c) setColor(c); return; }
      undo.push(snap()); if (undo.length > 80) undo.shift(); redo.length = 0;
      if (pxState.tool === "fill") { fill(x, y, pxState.color); useColor(); drawBoard(); touch(); return; }
      down = true; last = [x, y];
      board.setPointerCapture(e.pointerId);
      setPx(x, y, pxState.tool === "erase" ? "" : pxState.color); drawBoard();
    });
    board.addEventListener("pointermove", (e) => {
      if (!down) return;
      const p = cellAt(e);
      line(last, p, pxState.tool === "erase" ? "" : pxState.color); last = p; drawBoard();
    });
    const up = () => { if (!down) return; down = false; if (pxState.tool === "pen") useColor(); touch(); };
    board.addEventListener("pointerup", up); board.addEventListener("pointercancel", up);
    const back = (o) => { const resized = o.w !== pc.w || o.h !== pc.h; pc.w = o.w; pc.h = o.h; pc.px = o.px; if (resized) { $("rm-xw").value = pc.w; $("rm-xh").value = pc.h; sizeBoard(); } else drawBoard(); touch(); };
    $("rm-xundo").addEventListener("click", () => { if (!undo.length) return; redo.push(snap()); back(undo.pop()); });
    $("rm-xredo").addEventListener("click", () => { if (!redo.length) return; undo.push(snap()); back(redo.pop()); });
    const clr = $("rm-xclear");
    clr.addEventListener("click", () => { if (!confirmTwice(clr, "clear?")) return; undo.push(snap()); pc.px = Array(pc.w * pc.h).fill(""); drawBoard(); touch(); });
    const markTools = () => {
      v.querySelectorAll("[data-xtool]").forEach((b) => b.classList.toggle("on", b.dataset.xtool === pxState.tool));
      $("rm-xmirror").classList.toggle("on", !!pxState.mirror); $("rm-xgrid").classList.toggle("on", !!pxState.grid);
      board.style.cursor = pxState.tool === "drop" ? "copy" : "crosshair";
    };
    v.querySelectorAll("[data-xtool]").forEach((b) => b.addEventListener("click", () => { pxState.tool = b.dataset.xtool; savePx(); markTools(); }));
    $("rm-xmirror").addEventListener("click", () => { pxState.mirror = !pxState.mirror; savePx(); markTools(); drawBoard(); });
    $("rm-xgrid").addEventListener("click", () => { pxState.grid = !pxState.grid; savePx(); markTools(); drawBoard(); });
    // keys: b pen, e eraser, g fill, i pick color, ctrl/cmd z undo (shift: redo)
    const keys = (e) => {
      if (root.dataset.page !== "pixel") return document.removeEventListener("keydown", keys);
      if (/input|select|textarea/i.test(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && k === "z") { e.preventDefault(); $(e.shiftKey ? "rm-xredo" : "rm-xundo").click(); return; }
      const t = { b: "pen", e: "erase", g: "fill", i: "drop" }[k];
      if (t) { pxState.tool = t; savePx(); markTools(); }
    };
    document.addEventListener("keydown", keys);

    /* ---- colors ---- */
    const wheel = $("rm-xwheel"), wctx = wheel.getContext("2d", { willReadFrequently: true });
    let hsv = hexToHsv(pxState.color);
    const drawWheel = () => {
      const N = wheel.width, R0 = N / 2, im = wctx.createImageData(N, N);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const dx = x - R0 + 0.5, dy = y - R0 + 0.5, r = Math.hypot(dx, dy), i = (y * N + x) * 4;
        if (r > R0) continue;
        const [cr, cg, cb] = hexRgb(hsvToHex((Math.atan2(dy, dx) / Math.PI * 180 + 360) % 360, Math.min(1, r / R0), 1));     // the wheel always shows full color; "light" sets how dark
        im.data[i] = cr; im.data[i + 1] = cg; im.data[i + 2] = cb; im.data[i + 3] = r > R0 - 1 ? 255 * (R0 - r) : 255;
      }
      wctx.putImageData(im, 0, 0);
      // where the color is
      const a = hsv.h * Math.PI / 180, rr = hsv.s * R0;
      wctx.strokeStyle = "#000"; wctx.lineWidth = 2;
      wctx.beginPath(); wctx.arc(R0 + Math.cos(a) * rr, R0 + Math.sin(a) * rr, 5, 0, Math.PI * 2); wctx.stroke();
    };
    const showColor = () => {
      $("rm-xnow").style.background = pxState.color;
      if (document.activeElement !== $("rm-xhex")) $("rm-xhex").value = pxState.color;
      $("rm-xval").value = Math.round(hsv.v * 100);
      v.querySelectorAll("[data-xc]").forEach((b) => b.classList.toggle("on", b.dataset.xc === pxState.color));
    };
    const setColor = (hex, fromWheel) => {
      pxState.color = hex.toLowerCase();
      if (!fromWheel) hsv = hexToHsv(pxState.color);
      if (pxState.tool === "erase" || pxState.tool === "drop") pxState.tool = "pen";
      savePx(); drawWheel(); showColor(); markTools();
    };
    const useColor = () => {      // the colors you've been drawing with, newest first
      pxState.recent = [pxState.color].concat((pxState.recent || []).filter((c) => c !== pxState.color)).slice(0, 16);
      drawRecent();
    };
    const drawRecent = () => {
      $("rm-xrecent").innerHTML = (pxState.recent || []).map((h) => `<button type="button" data-xc="${esc(h)}" style="background:${esc(h)}" title="${esc(h)}"></button>`).join("");
      $("rm-xrecent").querySelectorAll("[data-xc]").forEach((b) => b.addEventListener("click", () => setColor(b.dataset.xc)));
      showColor();
    };
    let wdown = false;
    const wheelPick = (e) => {
      const r = wheel.getBoundingClientRect(), N = wheel.width, k = N / r.width;
      const dx = (e.clientX - r.left) * k - N / 2, dy = (e.clientY - r.top) * k - N / 2;
      hsv = { h: (Math.atan2(dy, dx) / Math.PI * 180 + 360) % 360, s: Math.min(1, Math.hypot(dx, dy) / (N / 2)), v: hsv.v || 0.01 };
      setColor(hsvToHex(hsv.h, hsv.s, hsv.v), true);
    };
    wheel.addEventListener("pointerdown", (e) => { wdown = true; wheel.setPointerCapture(e.pointerId); if (hsv.v < 0.2) hsv.v = 1; wheelPick(e); });
    wheel.addEventListener("pointermove", (e) => { if (wdown) wheelPick(e); });
    wheel.addEventListener("pointerup", () => { wdown = false; });
    $("rm-xval").addEventListener("input", (e) => { hsv.v = +e.target.value / 100; setColor(hsvToHex(hsv.h, hsv.s, hsv.v), true); });
    $("rm-xhex").addEventListener("input", (e) => {
      let t = e.target.value.trim().replace(/^#?/, "#");
      if (/^#[0-9a-f]{3}$/i.test(t)) t = "#" + t.slice(1).split("").map((c) => c + c).join("");
      if (/^#[0-9a-f]{6}$/i.test(t)) setColor(t);
    });
    v.querySelectorAll(".g-pbank [data-xc], .g-ppal [data-xc]").forEach((b) => b.addEventListener("click", () => setColor(b.dataset.xc)));
    v.querySelector('[data-palfor="pixel"]').addEventListener("change", (e) => { pxState.pal = e.target.value; savePx(); showPixel(); });

    /* ---- your pieces ---- */
    $("rm-xpick").addEventListener("change", (e) => { pxState.cur = e.target.value; savePx(); showPixel(); });
    $("rm-xname").addEventListener("change", (e) => { pc.name = e.target.value.trim() || pc.name; touch(); showPixel(); });
    const askSize = () => [$("rm-xw"), $("rm-xh")].map((i) => Math.max(1, Math.min(PX_MAX, Math.round(+i.value) || 1)));
    $("rm-xsize").addEventListener("change", (e) => {
      const val = e.target.value; e.target.value = ""; if (!val) return;
      let w, h;
      if (val === "ref" && !(pxRefImg && pxRefImg.naturalWidth)) return;
      if (val === "ref") { w = Math.max(pc.w, pc.h, 64); h = Math.max(1, Math.round(w * pxRefImg.naturalHeight / pxRefImg.naturalWidth)); if (h > PX_MAX) { w = Math.max(1, Math.round(w * PX_MAX / h)); h = PX_MAX; } }
      else [w, h] = val.split("x").map(Number);
      $("rm-xw").value = w; $("rm-xh").value = h;
    });
    $("rm-xnew").addEventListener("click", () => { const [w, h] = askSize(); const p = newPixelPiece(w, h); pixels.push(p); pxState.cur = p.id; savePx(); showPixel(); });
    $("rm-xresize").addEventListener("click", () => {
      const [w, h] = askSize(); if (w === pc.w && h === pc.h) return;
      undo.push(snap()); redo.length = 0;
      const dx = Math.floor((w - pc.w) / 2), dy = Math.floor((h - pc.h) / 2), px = Array(w * h).fill("");
      for (let y = 0; y < pc.h; y++) for (let x = 0; x < pc.w; x++) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < w && ny < h) px[ny * w + nx] = pc.px[y * pc.w + x]; }
      pc.w = w; pc.h = h; pc.px = px; touch(); sizeBoard();
    });
    $("rm-xcopy").addEventListener("click", () => { const p = newPixelPiece(0, 0, pc); pixels.push(p); pxState.cur = p.id; savePx(); showPixel(); });
    const del = $("rm-xdel");
    del.addEventListener("click", () => { if (!confirmTwice(del, "delete?")) return; pixels = pixels.filter((x) => x !== pc); pxState.cur = pixels.length ? pixels[pixels.length - 1].id : ""; savePx(); showPixel(); });
    // a picture of it: each pixel made big and sharp (about 1000 pixels wide), see-through where empty
    const render = (scale) => {
      const cv = document.createElement("canvas"); cv.width = pc.w * scale; cv.height = pc.h * scale;
      const c = cv.getContext("2d");
      pc.px.forEach((h, i) => { if (h) { c.fillStyle = h; c.fillRect((i % pc.w) * scale, Math.floor(i / pc.w) * scale, scale, scale); } });
      return cv;
    };
    const fname = () => (pc.name || "pixel").replace(/[^a-z0-9 _-]+/gi, "").trim().replace(/\s+/g, "-") || "pixel";
    $("rm-xpng").addEventListener("click", () => { const a = document.createElement("a"); a.href = render(Math.max(1, Math.floor(1024 / Math.max(pc.w, pc.h)))).toDataURL("image/png"); a.download = fname() + ".png"; a.click(); });
    // into the collection, as a thing: its pixel version is your pixels exactly
    $("rm-xthing").addEventListener("click", async (e) => {
      const btn = e.target; btn.textContent = "adding…";
      const s48 = document.createElement("canvas"); s48.width = s48.height = PIXELS;
      const k = pc.w <= PIXELS ? Math.floor(PIXELS / Math.max(pc.w, pc.h)) : PIXELS / Math.max(pc.w, pc.h);
      const c48 = s48.getContext("2d"); c48.imageSmoothingEnabled = false;
      c48.drawImage(render(1), (PIXELS - pc.w * k) / 2, (PIXELS - pc.h * k) / 2, pc.w * k, pc.h * k);
      let r = 0, g = 0, b = 0, n = 0;
      pc.px.forEach((h) => { if (h) { const q = hexRgb(h); r += q[0]; g += q[1]; b += q[2]; n++; } });
      const big = render(Math.max(1, Math.floor(700 / Math.max(pc.w, pc.h)))), blob = await canvasBlob(big);
      const t = { id: uid().replace(/[^a-z0-9]/g, ""), title: pc.name, date: dayOf(Date.now()), added: new Date().toISOString(), tags: ["my pixel art"], pixel: s48.toDataURL("image/png"),
        color: n ? toHex(r / n, g / n, b / n) : "#808080", tol: 40, cutBy: "prepared", px: PIXEL_STYLE, made: pc.id };
      await thingPut(t.id, "c", blob); await thingPut(t.id, "o", blob);
      things.push(t); saveThings();
      btn.textContent = "added ✓"; setTimeout(() => { btn.textContent = "add to collection"; }, 1500);
    });

    /* ---- the reference picture ---- */
    const refBox = $("rm-xref");
    let z = 1, ox = 0, oy = 0, refDrop = false;
    const place = () => { if (pxRefImg) { pxRefImg.style.transform = `translate(${ox}px, ${oy}px) scale(${z})`; pxRefImg.style.imageRendering = z > 2 ? "pixelated" : "auto"; } };
    const fit = () => {
      if (!pxRefImg || !pxRefImg.naturalWidth) return;
      const W = refBox.clientWidth, H = refBox.clientHeight;
      z = Math.min(W / pxRefImg.naturalWidth, H / pxRefImg.naturalHeight);
      ox = (W - pxRefImg.naturalWidth * z) / 2; oy = (H - pxRefImg.naturalHeight * z) / 2; place();
    };
    const zoomAt = (f, cx, cy) => {
      const r = refBox.getBoundingClientRect(), px = cx == null ? r.width / 2 : cx - r.left, py = cy == null ? r.height / 2 : cy - r.top;
      const nz = Math.max(0.05, Math.min(80, z * f));
      ox = px - (px - ox) * nz / z; oy = py - (py - oy) * nz / z; z = nz; place();
    };
    const showRef = (src, keep) => {
      pxRefUrl = src;
      if (keep) { pxState.ref = keep; savePx(); }
      refBox.innerHTML = `<p class="rm-empty">loading…</p>`;
      const img = new Image();
      img.crossOrigin = "anonymous"; img.referrerPolicy = "no-referrer"; img.draggable = false;
      img.onload = () => { refBox.innerHTML = ""; refBox.appendChild(img); pxRefImg = img; fit(); drawBoard(); };
      img.onerror = () => {      // some sites don't allow color reading: show it anyway (no color picking from it)
        const plain = new Image(); plain.referrerPolicy = "no-referrer"; plain.draggable = false;
        plain.onload = () => { refBox.innerHTML = ""; refBox.appendChild(plain); pxRefImg = plain; plain.dataset.noread = "1"; fit(); drawBoard(); };
        plain.onerror = () => { refBox.innerHTML = `<p class="rm-empty">that picture didn't load. try another link.</p>`; };
        plain.src = src;
      };
      img.src = src;
    };
    const refSrc = $("rm-xrefsrc");
    const refTab = async (k) => {
      v.querySelectorAll("[data-xref]").forEach((b) => b.classList.toggle("on", b.dataset.xref === k));
      if (k === "link") {
        refSrc.innerHTML = `<form class="g-bar" id="rm-xlink"><input placeholder="paste a picture's link" aria-label="picture link"><button type="submit">show</button></form>`;
        $("rm-xlink").addEventListener("submit", (e) => { e.preventDefault(); const u = e.target.querySelector("input").value.trim(); if (u) showRef(u, { kind: "link", src: u }); });
      } else if (k === "saved") {
        const saved = collection.filter((w) => w.img || w.thumb).slice().reverse();
        refSrc.innerHTML = `<div class="g-prefpick">${saved.map((w, i) => `<button type="button" data-i="${i}" title="${esc(w.title || "")}"><img src="${esc(w.thumb || w.img)}" alt="" loading="lazy" referrerpolicy="no-referrer"></button>`).join("") || `<p class="rm-empty">nothing saved yet.</p>`}</div>`;
        refSrc.querySelectorAll("[data-i]").forEach((b) => b.addEventListener("click", () => { const w = saved[+b.dataset.i]; showRef(w.img || w.thumb, { kind: "link", src: w.img || w.thumb }); }));
      } else if (k === "things") {
        refSrc.innerHTML = `<div class="g-prefpick">${things.map((t) => `<button type="button" data-t="${t.id}" title="${esc(t.title)}"><img src="${esc(t.pixel)}" alt=""></button>`).join("") || `<p class="rm-empty">nothing in your collection yet.</p>`}</div>`;
        refSrc.querySelectorAll("[data-t]").forEach((b) => b.addEventListener("click", async () => { const t = things.find((x) => x.id === b.dataset.t); const u = await cutUrl(t); if (u) showRef(u, { kind: "thing", id: t.id }); }));
      } else {
        refSrc.innerHTML = `<label class="g-upload">choose a picture<input type="file" accept="image/*" hidden id="rm-xfile"></label> <span class="rm-why">just for now (not saved)</span>`;
        $("rm-xfile").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) showRef(URL.createObjectURL(f), null); });
      }
    };
    v.querySelectorAll("[data-xref]").forEach((b) => b.addEventListener("click", () => refTab(b.dataset.xref)));
    // look around: scroll or pinch to zoom, drag to move
    const xStop = () => { refDrop = false; $("rm-xrefdrop").classList.remove("on"); refBox.style.cursor = ""; };
    const xLoupe = pickLoupe(refBox, () => pxRefImg, () => refDrop, xStop, (hex) => {
      if (!hex) { $("rm-xrefdrop").textContent = "can't read this one"; xStop(); return; }
      setColor(hex); bankColor(hex, "pixel art");
    });
    refBox.addEventListener("wheel", (e) => { if (!pxRefImg) return; e.preventDefault(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY); }, { passive: false });
    const pts = new Map(); let pinch = null, drag = null;
    refBox.addEventListener("pointerdown", (e) => {
      if (!pxRefImg) return;
      if (xLoupe.down(e)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); refBox.setPointerCapture(e.pointerId);
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) }; drag = null; }
      else drag = { x: e.clientX, y: e.clientY, ox, oy };
    });
    refBox.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y); zoomAt(d / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2); pinch.d = d; }
      else if (drag) { ox = drag.ox + e.clientX - drag.x; oy = drag.oy + e.clientY - drag.y; place(); }
    });
    const rup = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) drag = null; };
    refBox.addEventListener("pointerup", rup); refBox.addEventListener("pointercancel", rup);
    v.querySelectorAll("[data-xz]").forEach((b) => b.addEventListener("click", () => { const d = +b.dataset.xz; if (!d) fit(); else zoomAt(d > 0 ? 1.5 : 1 / 1.5); }));
    $("rm-xrefdrop").addEventListener("click", (e) => { refDrop = !refDrop; e.target.textContent = "pick color"; e.target.classList.toggle("on", refDrop); refBox.style.cursor = refDrop ? "crosshair" : ""; if (!refDrop) xLoupe.hide(); });
    $("rm-xtrace").addEventListener("change", (e) => { pxState.trace = e.target.checked; savePx(); drawBoard(); });
    $("rm-xtraceA").addEventListener("input", (e) => { pxState.traceA = +e.target.value / 100; savePx(); drawBoard(); });

    // start: the reference you had last time
    refTab(pxState.ref && pxState.ref.kind === "thing" ? "things" : pxState.ref ? "link" : "saved");
    if (pxState.ref && pxState.ref.kind === "link") showRef(pxState.ref.src);
    else if (pxState.ref && pxState.ref.kind === "thing") { const t = things.find((x) => x.id === pxState.ref.id); if (t) cutUrl(t).then((u) => { if (u) showRef(u); }); }
    else if (pxRefImg && pxRefUrl) showRef(pxRefUrl);
    sizeBoard(); drawWheel(); drawRecent(); markTools();
    window.onresize = () => { if (root.dataset.page === "pixel") { sizeBoard(); fit(); } };
  }

  /* ============================================================
     FONT: your own alphabet, drawn freely.
     Each letter is drawn on a big square workspace with brushes (pen,
     brush, calligraphy, pencil, spray, marker, pixel, straight line,
     fill, eraser). The letter's own box (1 em) sits in the middle with
     the baseline and small-letter height marked; there's room all around
     it for letters that go further. A letter from any font can sit faintly
     behind to trace: pick one (or type any Google font), set how faint and
     how big. The strip at the top shows every letter small: yours where
     you've drawn one, the font's own in gray where you haven't.
     "download font" makes a real font file (.otf): your drawings are
     traced into outlines.
     ============================================================ */
  // the workspace, in its own pixels: 800 across, the letter box (1 em = 1000 font units) is the middle 400
  const FW = 800, EM = 400, EX = 200, BASE = 520, CAPH = 280, XH = 200, UNIT = 1000 / EM;
  let fonts = store.get("fonts", []);       // {id, name, v: 2, glyphs: {"A": {png, l, r, at}}, snug, updated}   (l, r: where the ink starts and ends, across)
  const FONT_FACES = [["Helvetica", "Helvetica, Arial, sans-serif"], ["Times", "'Times New Roman', Times, serif"], ["Courier", "'Courier New', Courier, monospace"],
    ...["Ballet", "Pinyon Script", "Great Vibes", "Monsieur La Doulaise", "Pacifico", "Lobster", "Caveat", "Permanent Marker", "UnifrakturMaguntia", "Abril Fatface", "Bodoni Moda", "Playfair Display",
      "Cinzel Decorative", "Shrikhand", "Rye", "Monoton", "Bungee Shade", "Fredericka the Great", "Rubik Puddles", "Major Mono Display", "Silkscreen", "Press Start 2P", "Special Elite"].map((n) => [n, `"${n}", serif`, true])];
  let fontState = store.get("fontState", {});
  fontState = { cur: "", ch: "A", tool: "pen", size: 14, px: 16, guide: true, guideA: 0.25, guideS: 1, face: "Helvetica", lines: true, fill: true, testSize: 5, test: "the quick brown fox jumps over the lazy dog", ...fontState };
  if (["sans", "serif", "mono", "round"].includes(fontState.face)) fontState.face = "Helvetica";
  const saveFonts = () => { store.set("fonts", fonts); store.set("fontState", fontState); cloudSoon(); };
  const keepState = () => store.set("fontState", fontState);
  const FONT_ROWS = [["capitals", "ABCDEFGHIJKLMNOPQRSTUVWXYZ"], ["lowercase", "abcdefghijklmnopqrstuvwxyz"], ["numbers & marks", "0123456789.,:;!?'\"-+=/()&@#$%*"]];
  const FONT_CHARS = FONT_ROWS.map((r) => r[1]).join("");
  const newFont = () => ({ id: uid().replace(/[^a-z0-9]/g, ""), name: "my letters" + (fonts.length ? " " + (fonts.length + 1) : ""), v: 2, glyphs: {}, snug: true, updated: new Date().toISOString() });
  const faceCss = (name) => { const F = FONT_FACES.find((x) => x[0] === name); return F ? F[1] : `"${name}", Helvetica, sans-serif`; };
  const faceLoads = {};
  function loadFace(name) {         // Google fonts load when they're first needed
    const F = FONT_FACES.find((x) => x[0] === name);
    if (F && !F[2]) return Promise.resolve(true);
    if (!faceLoads[name]) faceLoads[name] = new Promise((ok) => {
      const l = document.createElement("link"); l.rel = "stylesheet";
      l.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(name).replace(/%20/g, "+") + "&display=block";
      l.onload = () => document.fonts.load(`100px "${name}"`, "AaBbGg").then((r) => ok(r.length > 0), () => ok(false));
      l.onerror = () => ok(false);
      document.head.appendChild(l);
    });
    return faceLoads[name];
  }
  const blankCanvas = () => { const cv = document.createElement("canvas"); cv.width = cv.height = FW; return cv; };
  // where the ink is, across (null: empty)
  function inkBounds(cv) {
    const d = cv.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, FW, FW).data;
    let l = FW, r = -1;
    for (let y = 0; y < FW; y++) for (let x = 0; x < FW; x++) if (d[(y * FW + x) * 4 + 3] >= 128) { if (x < l) l = x; if (x > r) r = x; }
    return r < 0 ? null : { l, r: r + 1 };
  }
  // the font's own letter: capitals as tall as the cap line, centered, then made bigger or smaller around the middle
  const classicCache = new Map();
  // draws it on c, in workspace pixels (so the board can draw it sharp at any zoom)
  function paintClassic(c, ch, face, scale) {
    const fam = faceCss(face);
    c.save();
    c.font = `100px ${fam}`;
    const cap = c.measureText("H").actualBoundingBoxAscent || 70;
    c.font = `${100 * CAPH / cap}px ${fam}`;
    const m = c.measureText(ch), l = m.actualBoundingBoxLeft || 0, r = m.actualBoundingBoxRight || m.width;
    c.translate(FW / 2, FW / 2); c.scale(scale, scale); c.translate(-FW / 2, -FW / 2);
    c.fillStyle = "#000"; c.fillText(ch, FW / 2 + (l - r) / 2, BASE);
    c.restore();
  }
  function classicLetter(ch, face, scale) {
    const key = [ch, face, scale].join("|");
    if (classicCache.has(key)) return classicCache.get(key);
    const cv = blankCanvas();
    paintClassic(cv.getContext("2d", { willReadFrequently: true }), ch, face, scale);
    const out = { cv, b: inkBounds(cv) };
    if (classicCache.size > 400) classicCache.clear();
    classicCache.set(key, out);
    return out;
  }
  const imgCache = new WeakMap();
  const glyphImg = (g) => {
    if (!imgCache.has(g)) imgCache.set(g, new Promise((ok) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = g.png; }));
    return imgCache.get(g);
  };
  const glyphOf = (f, ch) => (f.glyphs[ch] && f.glyphs[ch].png ? f.glyphs[ch] : null);
  // letters from the first version (squares on a small grid) become drawings
  function upgradeFont(f) {
    if (f.v === 2) return false;
    const g = {};
    Object.entries(f.glyphs || {}).forEach(([ch, bits]) => {
      if (typeof bits !== "string" || !bits.includes("1")) return;
      const w = f.w || 8, base = f.base || 9, cell = CAPH / base, cv = blankCanvas(), c = cv.getContext("2d");
      const x0 = FW / 2 - w * cell / 2, y0 = BASE - base * cell;
      c.fillStyle = "#000";
      for (let i = 0; i < bits.length; i++) if (bits[i] === "1") { const x = i % w, y = Math.floor(i / w); c.fillRect(Math.round(x0 + x * cell), Math.round(y0 + y * cell), Math.round(x0 + (x + 1) * cell) - Math.round(x0 + x * cell), Math.round(y0 + (y + 1) * cell) - Math.round(y0 + y * cell)); }
      const b = inkBounds(cv); if (b) g[ch] = { png: cv.toDataURL("image/png"), l: b.l, r: b.r, at: new Date().toISOString() };
    });
    f.glyphs = g; f.v = 2; delete f.w; delete f.h; delete f.base; delete f.xh;
    return true;
  }
  // how a letter is set: where its box starts (x0) and how far to move on (adv), in workspace pixels
  const fontSet = (f, b) => (f.snug ? (b ? { x0: b.l - 14, adv: b.r - b.l + 28 } : { x0: EX, adv: EM * 0.4 }) : { x0: EX, adv: EM });
  const SPACE = EM * 0.32;

  /* the drawing traced into outlines (the edges of the ink, simplified) */
  function traceInk(cv) {
    const W = FW, d = cv.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, W).data;
    const on = (x, y) => x >= 0 && y >= 0 && x < W && y < W && d[(y * W + x) * 4 + 3] >= 128;
    const next = new Map(), V = (x, y) => y * (W + 1) + x;
    const add = (a, b) => { const l = next.get(a); if (l) l.push(b); else next.set(a, [b]); };
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      if (!on(x, y)) continue;
      if (!on(x - 1, y)) add(V(x, y), V(x, y + 1));
      if (!on(x, y + 1)) add(V(x, y + 1), V(x + 1, y + 1));
      if (!on(x + 1, y)) add(V(x + 1, y + 1), V(x + 1, y));
      if (!on(x, y - 1)) add(V(x + 1, y), V(x, y));
    }
    const polys = [];
    for (const s of [...next.keys()]) {
      while (next.has(s)) {
        const pts = []; let v = s;
        for (let guard = 0; guard < 4e6; guard++) {
          pts.push([v % (W + 1), Math.floor(v / (W + 1))]);
          const l = next.get(v); if (!l) break;
          const n = l.pop(); if (!l.length) next.delete(v);
          v = n; if (v === s) break;
        }
        if (pts.length > 2) polys.push(simplify(pts, 0.9));
      }
    }
    return polys.filter((p) => p.length > 2);
  }
  function simplify(pts, eps) {        // Ramer–Douglas–Peucker, for a closed shape
    const rdp = (a) => {
      if (a.length < 3) return a;
      const [x1, y1] = a[0], [x2, y2] = a[a.length - 1], dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1;
      let far = 0, at = 0;
      for (let i = 1; i < a.length - 1; i++) { const dd = Math.abs(dy * a[i][0] - dx * a[i][1] + x2 * y1 - y2 * x1) / L; if (dd > far) { far = dd; at = i; } }
      return far > eps ? rdp(a.slice(0, at + 1)).slice(0, -1).concat(rdp(a.slice(at))) : [a[0], a[a.length - 1]];
    };
    let far = 0, at = 0;
    pts.forEach((p, i) => { const dd = Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]); if (dd > far) { far = dd; at = i; } });
    return rdp(pts.slice(0, at + 1)).slice(0, -1).concat(rdp(pts.slice(at).concat([pts[0]])).slice(0, -1));
  }
  async function fontFile(f, fill = fontState.fill) {
    if (!window.opentype) await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "vendor/opentype/opentype.min.js"; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
    if (fill) await loadFace(fontState.face);
    const ot = window.opentype;
    const glyphs = [new ot.Glyph({ name: ".notdef", advanceWidth: 600, path: new ot.Path() }), new ot.Glyph({ name: "space", unicode: 32, advanceWidth: Math.round(SPACE * UNIT), path: new ot.Path() })];
    const chars = [...new Set([...FONT_CHARS, ...Object.keys(f.glyphs)])].filter((ch) => ch.length === 1 && ch !== " ");
    for (const ch of chars) {
      const own = glyphOf(f, ch);
      if (!own && !fill) continue;
      let cv, b;
      if (own) { const im = await glyphImg(own); if (!im) continue; cv = blankCanvas(); cv.getContext("2d").drawImage(im, 0, 0); b = { l: own.l, r: own.r }; }
      else { const c = classicLetter(ch, fontState.face, 1); cv = c.cv; b = c.b; }
      if (!b) continue;
      const { x0, adv } = fontSet(f, b), p = new ot.Path();
      traceInk(cv).forEach((poly) => {
        poly.forEach(([x, y], i) => { const X = Math.round((x - x0) * UNIT), Y = Math.round((BASE - y) * UNIT); if (i) p.lineTo(X, Y); else p.moveTo(X, Y); });
        p.close();
      });
      glyphs.push(new ot.Glyph({ name: "uni" + ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0"), unicode: ch.charCodeAt(0), advanceWidth: Math.max(1, Math.round(adv * UNIT)), path: p }));
    }
    const family = (f.name || "my letters").replace(/[^a-z0-9 ]+/gi, "").trim() || "my letters";
    const font = new ot.Font({ familyName: family, styleName: "Regular", unitsPerEm: 1000, ascender: 800, descender: -200, glyphs });
    return { blob: new Blob([font.toArrayBuffer()], { type: "font/otf" }), name: family.replace(/\s+/g, "-") + ".otf" };
  }

  const BRUSHES = [["pen", "pen"], ["brush", "brush"], ["nib", "calligraphy"], ["pencil", "pencil"], ["spray", "spray"], ["marker", "marker"], ["pixel", "pixel"], ["line", "straight line"], ["fill", "fill"], ["erase", "eraser"], ["hand", "move around"]];
  /* THE WHOLE SITE IN ONE FONT: Helvetica (always the default), Ballet, or one of your own.
     Your own font is made from your drawings (letters you haven't drawn yet stay Helvetica);
     it's kept on this device and made again when you change a letter. The choice syncs (siteFont). */
  const SITE_PLAIN = '"Helvetica Neue", Helvetica, Arial, sans-serif';
  let siteFontRun = 0, siteFontTimer = 0;
  async function applySiteFont() {
    const run = ++siteFontRun, pick = store.get("siteFont", "Helvetica") || "Helvetica", html = document.documentElement;
    const plain = () => html.style.removeProperty("--font");
    try {
      if (pick === "Helvetica") return plain();
      if (pick.startsWith("mine:")) {
        const f = fonts.find((x) => x.id === pick.slice(5));
        if (!f || !Object.keys(f.glyphs || {}).length) return plain();
        const stamp = f.id + "|" + f.updated;
        let buf = null;
        try { const c = JSON.parse(localStorage.getItem("siteFontFile") || "null"); if (c && c.stamp === stamp) buf = Uint8Array.from(atob(c.b64), (x) => x.charCodeAt(0)).buffer; } catch (e) {}
        if (!buf) {
          buf = await (await fontFile(f, false)).blob.arrayBuffer();
          try { const u = new Uint8Array(buf); let bin = ""; for (let i = 0; i < u.length; i += 8192) bin += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); localStorage.setItem("siteFontFile", JSON.stringify({ stamp, b64: btoa(bin) })); } catch (e) {}
        }
        if (run !== siteFontRun) return;
        const name = "own-" + f.id + "-" + run, face = new FontFace(name, buf);
        await face.load(); document.fonts.add(face);
        if (run === siteFontRun) html.style.setProperty("--font", `"${name}", ${SITE_PLAIN}`);
        return;
      }
      await loadFace(pick);
      if (run === siteFontRun) html.style.setProperty("--font", `"${pick}", ${SITE_PLAIN}`);
    } catch (e) { if (run === siteFontRun) plain(); }
  }
  applySiteFont();

  function showFont() {
    const v = $("rm-view"), G = GRID_SIZE;
    if (!fonts.length) { fonts.push(newFont()); fontState.cur = fonts[0].id; saveFonts(); }
    if (fonts.map(upgradeFont).some(Boolean)) saveFonts();
    const f = fonts.find((x) => x.id === fontState.cur) || fonts[fonts.length - 1];
    fontState.cur = f.id;
    let ch = fontState.ch || "A", undo = [], redo = [], pngNow = "";
    const which = (c) => (/[A-Z]/.test(c) ? "capital" : /[a-z]/.test(c) ? "lowercase" : /[0-9]/.test(c) ? "number" : "mark");
    const faceOpts = () => FONT_FACES.map(([n]) => `<option value="${esc(n)}"${n === fontState.face ? " selected" : ""}>${esc(n)}</option>`).join("")
      + (FONT_FACES.some(([n]) => n === fontState.face) ? "" : `<option value="${esc(fontState.face)}" selected>${esc(fontState.face)}</option>`);
    v.innerHTML = `
      <div class="g-row g-ptop">
        <select id="rm-fpick" aria-label="your fonts">${fonts.map((x) => `<option value="${x.id}"${x.id === f.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
        <input id="rm-fname" value="${esc(f.name)}" aria-label="the font's name">
        <span class="g-tabs" title="how far apart the letters sit">${[["1", "snug"], ["0", "even"]].map(([k, l]) => `<button type="button" data-fsnug="${k}" class="${+!!f.snug === +k ? "on" : ""}">${l}</button>`).join("")}</span>
        <button type="button" id="rm-fnew">new font</button>
        <span><span class="rm-why">whole site in</span> <select id="rm-fsite" aria-label="the font for the whole site">${[["Helvetica", "Helvetica"], ["Ballet", "Ballet"], ...fonts.map((x) => ["mine:" + x.id, x.name])].map(([k, l]) => `<option value="${esc(k)}"${k === (store.get("siteFont", "Helvetica") || "Helvetica") ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></span>
        <button type="button" id="rm-fdl" title="a font file (.otf) to install and type with">download font</button>
        <button type="button" id="rm-fdel" class="rm-why">delete</button>
      </div>
      <div class="g-ltstrip" id="rm-fstrip"></div>
      <div class="g-ltwork">
        <div class="g-ltleft">
          <div class="g-ltbrushes">${BRUSHES.map(([k, l]) => `<button type="button" data-ftool="${k}">${l}</button>`).join("")}</div>
          <div class="g-row"><span class="rm-why">size</span><b id="rm-fsizen"></b></div>
          <div class="g-row"><input type="range" id="rm-fsize" min="1" max="80" value="${fontState.size}" aria-label="brush size"></div>
          <div class="g-row g-ltgap"><span class="g-tabs"><button type="button" data-fz="-1" aria-label="zoom out">−</button><button type="button" data-fz="0">fit</button><button type="button" data-fz="1" aria-label="zoom in">+</button></span><b id="rm-fzn"></b></div>
          <div class="g-row rm-why g-lthint">pinch or ⌘ scroll</div>
          <div class="g-row rm-why g-lthint">hold space to move</div>
          <div id="rm-fpxrow"><div class="g-row"><span class="rm-why">pixel size</span><b id="rm-fpxn"></b></div>
          <div class="g-row"><input type="range" id="rm-fpx" min="4" max="40" value="${fontState.px}" aria-label="pixel size"></div></div>
        </div>
        <div class="g-ltboard" id="rm-fviewbox"><canvas id="rm-fboard"></canvas></div>
        <div class="g-ltside">
          <div class="g-row"><b class="g-ltnow" id="rm-fnow"></b><span class="rm-why" id="rm-fwhich"></span><span class="g-tabs"><button type="button" id="rm-fprev">← back</button><button type="button" id="rm-fnext">next →</button></span></div>
          <div class="g-row"><button type="button" id="rm-fundo">undo</button><button type="button" id="rm-fredo">redo</button><button type="button" id="rm-fclear" class="rm-why">clear</button></div>
          <div class="g-row"><span class="rm-why">copy</span><select id="rm-fcopy" aria-label="copy another letter here"></select></div>
          <div class="g-row"><span class="rm-why">move</span><span class="g-tabs">${[["-1,0", "←"], ["1,0", "→"], ["0,-1", "↑"], ["0,1", "↓"]].map(([k, l]) => `<button type="button" data-fmove="${k}">${l}</button>`).join("")}<button type="button" id="rm-fflip">flip</button></span></div>
          <div class="g-row g-ltgap"><label><input type="checkbox" id="rm-fguide"${fontState.guide ? " checked" : ""}> letter behind</label></div>
          <div class="g-row"><select id="rm-fface" aria-label="the font behind">${faceOpts()}</select></div>
          <form class="g-row" id="rm-fanyform"><input id="rm-fany" placeholder="any google font" aria-label="any Google font, by name" spellcheck="false"><button type="submit">use</button></form>
          <div class="g-row"><span class="rm-why g-ltlab">faint</span><input type="range" id="rm-fguideA" min="5" max="80" value="${Math.round(fontState.guideA * 100)}" aria-label="how faint the letter behind is"></div>
          <div class="g-row"><span class="rm-why g-ltlab">size</span><input type="range" id="rm-fguideS" min="40" max="200" value="${Math.round(fontState.guideS * 100)}" aria-label="how big the letter behind is"><b id="rm-fguideSn"></b></div>
          <div class="g-row"><button type="button" id="rm-fstart" title="put the letter behind in as ink, to change from there">ink it in</button></div>
          <div class="g-row g-ltgap"><label><input type="checkbox" id="rm-flines"${fontState.lines ? " checked" : ""}> lines</label></div>
        </div>
      </div>
      <div class="g-row g-lttestrow"><input id="rm-ftest" value="${esc(fontState.test)}" aria-label="type to try your letters" spellcheck="false"><span class="g-ltsize"><span class="rm-why">size</span><input type="range" id="rm-ftestsize" min="2" max="16" value="${fontState.testSize}" aria-label="how big the letters are"></span><button type="button" id="rm-ftestpng">download picture</button></div>
      <div class="g-lttest"><canvas id="rm-ftestcv"></canvas></div>
      <div class="g-row"><span class="rm-why">gray = not drawn yet</span><label class="rm-why"><input type="checkbox" id="rm-ffill"${fontState.fill ? " checked" : ""}> put the font behind's letters in the font file for those</label></div>`;

    /* ---- the strip: every letter small ---- */
    const strip = $("rm-fstrip");
    const tile = (b) => {
      const c = b.dataset.fch, own = glyphOf(f, c);
      b.classList.toggle("on", c === ch);
      if (!own) { b.innerHTML = `<span style="font-family:${esc(faceCss(fontState.face))}">${esc(c)}</span>`; return; }
      const cv = document.createElement("canvas"); cv.width = cv.height = G * 2;
      b.innerHTML = ""; b.appendChild(cv);
      glyphImg(own).then((im) => { if (im) cv.getContext("2d").drawImage(im, EX - 60, EX - 60, EM + 120, EM + 120, 0, 0, cv.width, cv.height); });
    };
    const drawStrip = () => {
      strip.innerHTML = FONT_ROWS.map(([label, chars]) => `<div class="g-ltrow"><span class="rm-why g-ltlabel">${label} <b>${[...chars].filter((c) => glyphOf(f, c)).length}</b>/${chars.length}</span><span class="g-lttiles">${[...chars].map((c) => `<button type="button" data-fch="${esc(c)}" title="${esc(c)}"></button>`).join("")}</span></div>`).join("");
      strip.querySelectorAll("[data-fch]").forEach((b) => { tile(b); b.addEventListener("click", () => pick(b.dataset.fch)); });
    };
    const counts = () => FONT_ROWS.forEach(([, chars], i) => { const n = strip.querySelectorAll(".g-ltlabel b")[i]; if (n) n.textContent = [...chars].filter((c) => glyphOf(f, c)).length; });
    const drawCopy = () => {
      const have = [...FONT_CHARS].filter((c) => c !== ch && glyphOf(f, c));
      $("rm-fcopy").innerHTML = `<option value="">${have.length ? "from another letter…" : "(draw a letter first)"}</option>` + have.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    };

    /* ---- the board: ink on its own canvas, everything else drawn around it ---- */
    const board = $("rm-fboard"), bctx = board.getContext("2d");
    const ink = blankCanvas(), ic = ink.getContext("2d", { willReadFrequently: true });
    // zoom: the board is a window onto the workspace. vz = how far in (1 = all of it), vx vy = where the workspace sits in the window (screen pixels)
    const viewBox = $("rm-fviewbox");
    let S = 0, vz = 1, vx = 0, vy = 0;
    const dpr = () => Math.min(3, window.devicePixelRatio || 1);
    const clampView = () => { vz = Math.max(1, Math.min(8, vz)); vx = Math.min(0, Math.max(S - S * vz, vx)); vy = Math.min(0, Math.max(S - S * vz, vy)); const n = $("rm-fzn"); if (n) n.textContent = Math.round(vz * 100) + "%"; };
    const zoomAt = (f, cx, cy) => {
      const r = viewBox.getBoundingClientRect(), px = cx == null ? S / 2 : cx - r.left, py = cy == null ? S / 2 : cy - r.top;
      const nz = Math.max(1, Math.min(8, vz * f));
      vx = px - (px - vx) * nz / vz; vy = py - (py - vy) * nz / vz; vz = nz; clampView(); drawBoard();
    };
    const sizeBoard = () => {
      const wide = window.innerWidth > 900;
      const roomW = $("rm-view").clientWidth - (wide ? 17 * G : 0), roomH = Math.max(16 * G, window.innerHeight - 8 * G);       // the whole board on screen under the strip
      const s = Math.min(Math.max(10 * G, Math.floor(Math.min(roomW, wide ? roomH : 1e9, 30 * G) / G) * G), $("rm-view").clientWidth);
      if (S) { vx *= s / S; vy *= s / S; }
      S = s; viewBox.style.width = viewBox.style.height = board.style.width = board.style.height = s + "px";
      board.width = board.height = Math.round(s * dpr());
      clampView(); drawBoard();
    };
    let hover = null;
    const drawBoard = () => {
      const c = bctx, k = S / FW, q = dpr() * k * vz, hp = 1 / (k * vz);       // hp: one screen pixel, in workspace pixels
      if (!S) return;
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, board.width, board.height);
      c.setTransform(q, 0, 0, q, dpr() * vx, dpr() * vy);
      c.fillStyle = "#f7f7f7"; c.fillRect(0, 0, FW, FW);
      c.fillStyle = "#fff"; c.fillRect(EX, BASE - EM * 0.8, EM, EM);
      if (fontState.guide) { c.globalAlpha = fontState.guideA; paintClassic(c, ch, fontState.face, fontState.guideS); c.globalAlpha = 1; }
      if (fontState.tool === "pixel") {         // the pixel grid, lined up with the letter's box
        const s = fontState.px; c.strokeStyle = "rgba(0,0,0,.07)"; c.lineWidth = hp; c.beginPath();
        for (let x = EX % s; x <= FW; x += s) { c.moveTo(x, 0); c.lineTo(x, FW); }
        for (let y = (BASE - EM * 0.8) % s; y <= FW; y += s) { c.moveTo(0, y); c.lineTo(FW, y); }
        c.stroke();
      }
      c.imageSmoothingEnabled = vz < 2.5;       // zoomed in: the ink's own pixels, sharp
      c.drawImage(ink, 0, 0);
      c.imageSmoothingEnabled = true;
      if (fontState.lines) {
        c.strokeStyle = "#bbb"; c.lineWidth = hp; c.setLineDash([6 * hp, 6 * hp]); c.strokeRect(EX, BASE - EM * 0.8, EM, EM);
        c.beginPath(); c.moveTo(0, BASE - CAPH); c.lineTo(FW, BASE - CAPH); c.moveTo(0, BASE - XH); c.lineTo(FW, BASE - XH); c.stroke();
        c.setLineDash([]); c.strokeStyle = "#808080"; c.lineWidth = 2 * hp; c.beginPath(); c.moveTo(0, BASE); c.lineTo(FW, BASE); c.stroke();
      }
      if (hover && !["fill", "pixel", "line", "hand"].includes(fontState.tool) && !spaceDown) {      // the brush's size, under the pointer
        c.strokeStyle = "rgba(0,0,0,.35)"; c.lineWidth = hp; c.beginPath(); c.arc(hover[0], hover[1], Math.max(hp, fontState.size / 2), 0, Math.PI * 2); c.stroke();
      }
    };
    const setInk = (png) => new Promise((ok) => {
      ic.globalCompositeOperation = "source-over"; ic.clearRect(0, 0, FW, FW);
      if (!png) { drawBoard(); return ok(); }
      const im = new Image(); im.onload = () => { ic.clearRect(0, 0, FW, FW); ic.drawImage(im, 0, 0); drawBoard(); ok(); }; im.onerror = () => ok(); im.src = png;
    });
    // after each change: keep the letter (as a picture), and note where its ink is
    const keep = (pushUndo = true) => {
      const b = inkBounds(ink), png = b ? ink.toDataURL("image/png") : "";
      if (pushUndo) { undo.push(pngNow); if (undo.length > 40) undo.shift(); redo = []; }
      pngNow = png;
      if (b) f.glyphs[ch] = { png, l: b.l, r: b.r, at: new Date().toISOString() }; else delete f.glyphs[ch];
      f.updated = new Date().toISOString(); saveFonts();
      const t = strip.querySelector(`[data-fch="${CSS.escape(ch)}"]`); if (t) tile(t);
      counts(); drawCopy(); drawTest();
      if (store.get("siteFont", "") === "mine:" + f.id) { clearTimeout(siteFontTimer); siteFontTimer = setTimeout(applySiteFont, 4000); }     // the site catches up with your new letter
    };

    /* ---- brushes ---- */
    const at = (e) => { const r = board.getBoundingClientRect(), k = S / FW * vz; return [(e.clientX - r.left - vx) / k, (e.clientY - r.top - vy) / k]; };
    let st = null;          // the stroke being drawn
    const dot = (x, y, r) => { ic.beginPath(); ic.arc(x, y, r, 0, Math.PI * 2); ic.fill(); };
    const pxCell = (x, y) => [Math.floor((x - EX % fontState.px) / fontState.px), Math.floor((y - (BASE - EM * 0.8) % fontState.px) / fontState.px)];
    const pxPut = (cx, cy) => {
      const s = fontState.px, x = EX % s + cx * s, y = (BASE - EM * 0.8) % s + cy * s;
      if (st.paint) ic.fillRect(x, y, s, s); else ic.clearRect(x, y, s, s);
    };
    const seg = (a, b, e) => {
      const t = fontState.tool, S = fontState.size, dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
      ic.globalCompositeOperation = t === "erase" ? "destination-out" : "source-over";
      ic.fillStyle = ic.strokeStyle = "#000";
      if (t === "pen" || t === "erase" || t === "marker") {
        ic.lineCap = t === "marker" ? "square" : "round"; ic.lineJoin = t === "marker" ? "miter" : "round"; ic.lineWidth = t === "marker" ? S * 1.6 : S;
        ic.beginPath(); ic.moveTo(a[0], a[1]); ic.lineTo(b[0] + (dist ? 0 : 0.01), b[1]); ic.stroke();
      } else if (t === "brush") {          // thinner when fast, thicker when slow (and with pen pressure, harder = thicker)
        const dt = Math.max(1, e.timeStamp - st.t), speed = dist / dt;
        const pr = e.pointerType === "pen" && e.pressure ? 0.3 + e.pressure * 1.4 : 1;
        const want = S * pr * Math.max(0.3, Math.min(1.3, 1.3 - speed * 0.35)), w0 = st.w, w1 = w0 + (want - w0) * 0.3;
        const n = Math.max(1, Math.ceil(dist / Math.max(0.5, Math.min(w0, w1) / 4)));
        for (let i = 0; i <= n; i++) { const k = i / n; dot(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, Math.max(0.5, (w0 + (w1 - w0) * k) / 2)); }
        st.w = w1;
      } else if (t === "nib") {            // a flat pen held at an angle: thick one way, thin the other
        const ang = -Math.PI / 4, nx = Math.cos(ang) * S / 2, ny = Math.sin(ang) * S / 2;
        ic.beginPath(); ic.moveTo(a[0] + nx, a[1] + ny); ic.lineTo(a[0] - nx, a[1] - ny); ic.lineTo(b[0] - nx, b[1] - ny); ic.lineTo(b[0] + nx, b[1] + ny); ic.closePath(); ic.fill();
        ic.lineWidth = 1.5; ic.lineCap = "round"; ic.beginPath(); ic.moveTo(b[0] + nx, b[1] + ny); ic.lineTo(b[0] - nx, b[1] - ny); ic.stroke();
      } else if (t === "pencil") {         // grainy: little dots scattered along the line
        const n = Math.max(1, Math.ceil(dist));
        for (let i = 0; i <= n; i++) { const k = i / n; for (let j = 0; j < Math.max(2, S / 2); j++) { const rr = Math.random() * S / 2, aa = Math.random() * Math.PI * 2; ic.fillRect(a[0] + (b[0] - a[0]) * k + Math.cos(aa) * rr, a[1] + (b[1] - a[1]) * k + Math.sin(aa) * rr, 1.4, 1.4); } }
      } else if (t === "spray") {
        for (let j = 0; j < S * 1.5; j++) { const rr = Math.sqrt(Math.random()) * S * 1.5, aa = Math.random() * Math.PI * 2; ic.fillRect(b[0] + Math.cos(aa) * rr, b[1] + Math.sin(aa) * rr, 1.6, 1.6); }
      } else if (t === "pixel") {
        let [x0, y0] = pxCell(a[0], a[1]); const [x1, y1] = pxCell(b[0], b[1]), dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
        let err = dx + dy;
        for (;;) { pxPut(x0, y0); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } }
      }
    };
    const floodFill = (x, y) => {
      x = Math.floor(x); y = Math.floor(y); if (x < 0 || y < 0 || x >= FW || y >= FW) return false;
      const im = ic.getImageData(0, 0, FW, FW), d = im.data;
      if (d[(y * FW + x) * 4 + 3] >= 128) return false;
      const seen = new Uint8Array(FW * FW), stack = [y * FW + x];
      while (stack.length) {
        const i = stack.pop(); if (seen[i]) continue;
        seen[i] = 1;
        if (d[i * 4 + 3] >= 128) continue;
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 0; d[i * 4 + 3] = 255;
        const px = i % FW;
        if (px > 0) stack.push(i - 1); if (px < FW - 1) stack.push(i + 1); if (i >= FW) stack.push(i - FW); if (i < FW * FW - FW) stack.push(i + FW);
      }
      ic.putImageData(im, 0, 0); return true;
    };
    let sprayTimer = 0, spaceDown = false, pan = null;
    const pts = new Map();
    const panStart = () => {
      const v = [...pts.values()], mx = v.reduce((s, p) => s + p.x, 0) / v.length, my = v.reduce((s, p) => s + p.y, 0) / v.length;
      pan = { mx, my, vx, vy, d: v.length > 1 ? Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y) : 0, z: vz };
    };
    const cursor = () => { board.style.cursor = spaceDown || fontState.tool === "hand" ? (pan ? "grabbing" : "grab") : fontState.tool === "fill" ? "copy" : "crosshair"; };
    board.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      board.setPointerCapture(e.pointerId);
      if (pts.size > 1 || spaceDown || fontState.tool === "hand") {       // two fingers, space, or the hand: move around (and pinch to zoom)
        if (st) { clearInterval(sprayTimer); st = null; setInk(pngNow); }     // a second finger landing isn't drawing
        panStart(); cursor(); return;
      }
      const p = at(e), t = fontState.tool;
      if (t === "fill") { if (floodFill(p[0], p[1])) { drawBoard(); keep(); } return; }
      board.setPointerCapture(e.pointerId);
      st = { last: p, start: p, t: e.timeStamp, w: fontState.size * 0.7 };
      if (t === "pixel") {           // start on a filled square: this stroke empties squares
        const [cx, cy] = pxCell(p[0], p[1]), s = fontState.px;
        st.paint = ic.getImageData(EX % s + cx * s + s / 2 | 0, (BASE - EM * 0.8) % s + cy * s + s / 2 | 0, 1, 1).data[3] < 128;
      }
      if (t === "line") st.snap = ic.getImageData(0, 0, FW, FW);
      else seg(p, p, e);
      if (t === "spray") sprayTimer = setInterval(() => { if (st) { seg(st.last, st.last, e); drawBoard(); } }, 40);
      drawBoard();
    });
    board.addEventListener("pointermove", (e) => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pan) {
        const v = [...pts.values()]; if (!v.length) return;
        const mx = v.reduce((s, p) => s + p.x, 0) / v.length, my = v.reduce((s, p) => s + p.y, 0) / v.length;
        if (v.length > 1 && pan.d) {
          const r = viewBox.getBoundingClientRect(), d = Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y), nz = Math.max(1, Math.min(8, pan.z * d / pan.d));
          const px = pan.mx - r.left, py = pan.my - r.top;
          vx = px - (px - pan.vx) * nz / pan.z + (mx - pan.mx); vy = py - (py - pan.vy) * nz / pan.z + (my - pan.my); vz = nz;
        } else { vx = pan.vx + mx - pan.mx; vy = pan.vy + my - pan.my; }
        clampView(); drawBoard(); return;
      }
      const p = at(e); hover = e.pointerType === "mouse" ? p : null;
      if (!st) { if (hover) drawBoard(); return; }
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      if (fontState.tool === "line") {
        ic.putImageData(st.snap, 0, 0); ic.globalCompositeOperation = "source-over"; ic.strokeStyle = "#000"; ic.lineWidth = fontState.size; ic.lineCap = "round";
        ic.beginPath(); ic.moveTo(st.start[0], st.start[1]); ic.lineTo(p[0], p[1]); ic.stroke();
      } else (evs.length ? evs : [e]).forEach((ev) => { const q = at(ev); seg(st.last, q, ev); st.last = q; st.t = ev.timeStamp; });
      st.last = p; drawBoard();
    });
    board.addEventListener("pointerleave", () => { hover = null; if (!st) drawBoard(); });
    const up = (e) => {
      pts.delete(e.pointerId);
      if (pan) { if (pts.size) panStart(); else { pan = null; cursor(); } return; }
      if (!st) return; clearInterval(sprayTimer); st = null; ic.globalCompositeOperation = "source-over"; keep();
    };
    board.addEventListener("pointerup", up); board.addEventListener("pointercancel", up);
    // ⌘ / ctrl + scroll (and trackpad pinch) zooms at the pointer; plain scroll moves around once you're zoomed in
    viewBox.addEventListener("wheel", (e) => {
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomAt(Math.max(0.8, Math.min(1.25, Math.exp(-e.deltaY * 0.01))), e.clientX, e.clientY); return; }
      if (vz > 1) { e.preventDefault(); vx -= e.deltaX; vy -= e.deltaY; clampView(); drawBoard(); }
    }, { passive: false });
    v.querySelectorAll("[data-fz]").forEach((b) => b.addEventListener("click", () => { const d = +b.dataset.fz; if (!d) { vz = 1; vx = vy = 0; clampView(); drawBoard(); } else zoomAt(d > 0 ? 1.5 : 1 / 1.5); }));

    const pick = async (c) => {
      ch = fontState.ch = c; keepState();
      $("rm-fnow").textContent = c; $("rm-fwhich").textContent = which(c);
      strip.querySelectorAll("[data-fch]").forEach((b) => b.classList.toggle("on", b.dataset.fch === c));
      undo = []; redo = []; pngNow = glyphOf(f, c) ? f.glyphs[c].png : "";
      drawCopy(); await setInk(pngNow);
    };
    const step = (d) => { const i = FONT_CHARS.indexOf(ch); pick(FONT_CHARS[(Math.max(0, i) + d + FONT_CHARS.length) % FONT_CHARS.length]); };
    $("rm-fprev").addEventListener("click", () => step(-1));
    $("rm-fnext").addEventListener("click", () => step(1));
    const swap = async (from, to) => { if (!from.length) return; to.push(pngNow); const png = from.pop(); await setInk(png); keep(false); };
    $("rm-fundo").addEventListener("click", () => swap(undo, redo));
    $("rm-fredo").addEventListener("click", () => swap(redo, undo));
    const clr = $("rm-fclear");
    clr.addEventListener("click", () => { if (!confirmTwice(clr, "clear?")) return; ic.clearRect(0, 0, FW, FW); drawBoard(); keep(); });
    $("rm-fstart").addEventListener("click", () => { ic.globalCompositeOperation = "source-over"; ic.drawImage(classicLetter(ch, fontState.face, fontState.guideS).cv, 0, 0); drawBoard(); keep(); });
    $("rm-fcopy").addEventListener("change", async (e) => { const from = e.target.value; e.target.value = ""; if (!from || !glyphOf(f, from)) return; undo.push(pngNow); await setInk(f.glyphs[from].png); keep(false); });
    const redraw = (fn) => { const was = blankCanvas(); was.getContext("2d").drawImage(ink, 0, 0); ic.clearRect(0, 0, FW, FW); ic.save(); fn(); ic.drawImage(was, 0, 0); ic.restore(); drawBoard(); keep(); };
    v.querySelectorAll("[data-fmove]").forEach((b) => b.addEventListener("click", () => {
      const [dx, dy] = b.dataset.fmove.split(",").map(Number), s = fontState.tool === "pixel" ? fontState.px : 8;
      redraw(() => ic.translate(dx * s, dy * s));
    }));
    $("rm-fflip").addEventListener("click", () => redraw(() => { ic.translate(FW, 0); ic.scale(-1, 1); }));

    const markTools = () => {
      v.querySelectorAll("[data-ftool]").forEach((b) => b.classList.toggle("on", b.dataset.ftool === fontState.tool));
      $("rm-fpxrow").hidden = fontState.tool !== "pixel";
      $("rm-fsizen").textContent = fontState.size; $("rm-fpxn").textContent = Math.round(EM / fontState.px) + " across";
      $("rm-fguideSn").textContent = Math.round(fontState.guideS * 100) + "%";
      cursor();
    };
    v.querySelectorAll("[data-ftool]").forEach((b) => b.addEventListener("click", () => { fontState.tool = b.dataset.ftool; keepState(); markTools(); drawBoard(); }));
    $("rm-fsize").addEventListener("input", (e) => { fontState.size = +e.target.value; keepState(); markTools(); });
    $("rm-fpx").addEventListener("input", (e) => { fontState.px = +e.target.value; keepState(); markTools(); drawBoard(); });

    /* ---- the letter behind ---- */
    const useFace = async (name) => {
      fontState.face = name; keepState();
      $("rm-fface").innerHTML = faceOpts();
      const ok = await loadFace(name);
      if (!ok) { $("rm-fany").value = ""; $("rm-fany").placeholder = "couldn't find that one"; }
      classicCache.clear(); drawBoard(); strip.querySelectorAll("[data-fch]").forEach(tile); drawTest();
    };
    $("rm-fface").addEventListener("change", (e) => useFace(e.target.value));
    $("rm-fanyform").addEventListener("submit", (e) => { e.preventDefault(); const n = $("rm-fany").value.trim().replace(/\s+/g, " "); if (n) useFace(n.replace(/\b\w/g, (c) => c.toUpperCase())); });
    $("rm-fguide").addEventListener("change", (e) => { fontState.guide = e.target.checked; keepState(); drawBoard(); });
    $("rm-fguideA").addEventListener("input", (e) => { fontState.guideA = +e.target.value / 100; if (!fontState.guide) { fontState.guide = true; $("rm-fguide").checked = true; } keepState(); drawBoard(); });
    $("rm-fguideS").addEventListener("input", (e) => { fontState.guideS = +e.target.value / 100; keepState(); markTools(); drawBoard(); });
    $("rm-flines").addEventListener("change", (e) => { fontState.lines = e.target.checked; keepState(); drawBoard(); });

    // keys: type a letter to go to it, ← → for the one before / after, cmd z to undo (shift: redo)
    const keys = (e) => {
      if (root.dataset.page !== "font") return document.removeEventListener("keydown", keys);
      if (/input|select|textarea/i.test(e.target.tagName)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); $(e.shiftKey ? "rm-fredo" : "rm-fundo").click(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); step(e.key === "ArrowLeft" ? -1 : 1); return; }
      if (e.key === " ") { e.preventDefault(); if (!spaceDown) { spaceDown = true; cursor(); drawBoard(); } return; }
      if (e.key.length === 1 && FONT_CHARS.includes(e.key)) { e.preventDefault(); pick(e.key); }
    };
    document.addEventListener("keydown", keys);
    const keysUp = (e) => {
      if (root.dataset.page !== "font") return document.removeEventListener("keyup", keysUp);
      if (e.key === " " && spaceDown) { spaceDown = false; cursor(); drawBoard(); }
    };
    document.addEventListener("keyup", keysUp);

    /* ---- your fonts ---- */
    $("rm-fpick").addEventListener("change", (e) => { fontState.cur = e.target.value; saveFonts(); showFont(); });
    $("rm-fname").addEventListener("change", (e) => { f.name = e.target.value.trim() || f.name; f.updated = new Date().toISOString(); saveFonts(); showFont(); });
    v.querySelectorAll("[data-fsnug]").forEach((b) => b.addEventListener("click", () => {
      f.snug = b.dataset.fsnug === "1"; f.updated = new Date().toISOString(); saveFonts();
      v.querySelectorAll("[data-fsnug]").forEach((x) => x.classList.toggle("on", x === b)); drawTest();
    }));
    $("rm-fsite").addEventListener("change", (e) => { store.set("siteFont", e.target.value); cloudSoon(); applySiteFont(); });
    $("rm-fnew").addEventListener("click", () => { const n = newFont(); fonts.push(n); fontState.cur = n.id; saveFonts(); showFont(); });
    const del = $("rm-fdel");
    del.addEventListener("click", () => { if (!confirmTwice(del, "delete this font?")) return; fonts = fonts.filter((x) => x !== f); fontState.cur = fonts.length ? fonts[fonts.length - 1].id : ""; saveFonts(); showFont(); });
    $("rm-fdl").addEventListener("click", async (e) => {
      const btn = e.target; btn.textContent = "making…";
      try { const { blob, name } = await fontFile(f); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); btn.textContent = "download font"; }
      catch (err) { btn.textContent = "didn't work, try again"; setTimeout(() => { btn.textContent = "download font"; }, 2500); }
    });
    $("rm-ffill").addEventListener("change", (e) => { fontState.fill = e.target.checked; keepState(); });

    /* ---- try it: type and see it in your letters ---- */
    let testRun = 0;
    async function testPicture(k, maxW, gray) {       // k: screen pixels per workspace pixel
      const glyph = async (c) => {
        const own = glyphOf(f, c);
        if (own) { const im = await glyphImg(own); return { src: im, b: { l: own.l, r: own.r }, own: true }; }
        const cl = classicLetter(c, fontState.face, 1); return { src: cl.cv, b: cl.b, own: false };
      };
      const cache = new Map(), lines = [];
      for (const para of String(fontState.test || "").split("\n")) {
        let line = [], x = 0;
        for (const [wi, word] of para.split(" ").entries()) {
          const gs = [];
          for (const c of word) { if (!cache.has(c)) cache.set(c, await glyph(c)); const q = cache.get(c); gs.push({ q, ...fontSet(f, q.b) }); }
          const ww = gs.reduce((s, q) => s + q.adv, 0);
          if (wi) { if (x && x + SPACE + ww > maxW) { lines.push(line); line = []; x = 0; } else x += SPACE; }
          gs.forEach((q) => { line.push({ q, x }); x += q.adv; });
        }
        lines.push(line);
      }
      const LH = EM * 1.25, wide = Math.max(EM, ...lines.map((l) => (l.length ? l[l.length - 1].x + l[l.length - 1].q.adv : 0)));
      const cv = document.createElement("canvas"); cv.width = Math.ceil((wide + EM * 0.4) * k); cv.height = Math.ceil((lines.length * LH + EM * 0.3) * k);
      const c = cv.getContext("2d");
      lines.forEach((l, r) => l.forEach(({ q, x }) => {
        if (!q.q.src) return;
        c.globalAlpha = gray && !q.q.own ? 0.3 : 1;
        c.drawImage(q.q.src, (EM * 0.2 + x - q.x0) * k, (r * LH + EM * 0.1 - (BASE - EM * 0.8)) * k, FW * k, FW * k);
      }));
      return cv;
    }
    async function drawTest() {
      const run = ++testRun, k = (G * fontState.testSize) / EM, pic = await testPicture(k, $("rm-view").clientWidth / k - EM * 0.4, true);
      const cv = $("rm-ftestcv"); if (!cv || run !== testRun) return;
      cv.width = pic.width; cv.height = pic.height; cv.getContext("2d").drawImage(pic, 0, 0);
      cv.parentNode.style.height = Math.ceil(pic.height / G) * G + "px";
    }
    $("rm-ftest").addEventListener("input", (e) => { fontState.test = e.target.value; keepState(); drawTest(); });
    $("rm-ftestsize").addEventListener("input", (e) => { fontState.testSize = +e.target.value; keepState(); drawTest(); });
    $("rm-ftestpng").addEventListener("click", async () => {
      const k = 0.5, pic = await testPicture(k, ($("rm-view").clientWidth / (G * 2)) * EM - EM * 0.4, false), cv = document.createElement("canvas");
      cv.width = pic.width; cv.height = pic.height;
      const c = cv.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, cv.width, cv.height); c.drawImage(pic, 0, 0);
      const a = document.createElement("a"); a.href = cv.toDataURL("image/png"); a.download = (f.name || "letters").replace(/[^a-z0-9 _-]+/gi, "").trim().replace(/\s+/g, "-") + ".png"; a.click();
    });

    drawStrip(); markTools(); sizeBoard(); pick(ch); drawTest();
    loadFace(fontState.face).then(() => { classicCache.clear(); drawBoard(); strip.querySelectorAll("[data-fch]").forEach(tile); drawTest(); });
    window.onresize = () => { if (root.dataset.page === "font") { sizeBoard(); drawTest(); } };
  }

  /* ============================================================
     GRIDS: plan a grid piece square by square.
     The canvas (in inches), how many columns and rows, then tap a
     square to fill it with the chalk you picked. Drag to fill a lot.
     Everything saves by itself; "download" makes a picture of it.
     CHALKS = your box of chalks, row by row, as they sit in the box.
     ============================================================ */
  const CHALKS = [["#f0f1f0", "#e8e98a", "#e7eaab", "#f1dd6d", "#ebe6ab", "#f1bb31", "#ecc95e", "#f7933a", "#f7d1b7", "#f37026", "#f5895a", "#c75946", "#f0a2a8", "#a25b58", "#cb7d84"], ["#f3b4cb", "#855774", "#b34971", "#cbbfd3", "#948dc0", "#2452a4", "#6380bf", "#c3d4e6", "#3a516f", "#2e82c4", "#2fa0b7", "#41aeba", "#4d5755", "#4b7372", "#16978b"], ["#37ba97", "#91d3c2", "#70c48d", "#a5d0a9", "#475149", "#66894c", "#abca90", "#4e5644", "#636c3f", "#8b9343", "#cd9f4e", "#e2c898", "#e4d9c4", "#bc8738", "#e29863"], ["#6d6963", "#736d5e", "#8e8977", "#945741", "#a95e3d", "#d1ad8f", "#544743", "#56453e", "#6b5043", "#b69c83", "#56585a", "#9c9d9c", "#59646f", "#919ca6", "#434544"]];
  const chalkName = (hex) => { for (let r = 0; r < CHALKS.length; r++) { const c = CHALKS[r].indexOf(hex); if (c >= 0) return `row ${r + 1}, ${c + 1}`; } return hex; };
  let pieces = store.get("grids", null) || [];
  let gridState = store.get("gridState", { cur: "", color: CHALKS[2][6], tool: "square" });
  const savePieces = () => { store.set("grids", pieces); store.set("gridState", gridState); cloudSoon(); };
  const newPiece = (from) => ({ id: uid(), name: from ? from.name + " copy" : "grid " + (pieces.length + 1), wIn: from ? from.wIn : 35, hIn: from ? from.hIn : 35,
    cols: from ? from.cols : 35, rows: from ? from.rows : 7, cells: from ? from.cells.slice() : Array(35 * 7).fill(""), updated: new Date().toISOString() });

  // the gallery: every grid you've made, as a wall of pictures. the saved ones first; tap one to open it
  function gridGallery(open) {
    const pop = document.createElement("div"); pop.className = "g-savepop g-gridgal";
    let all = store.get("gridGalAll", false);
    const draw = () => {
      const saved = new Map(collection.filter((w) => String(w.id).startsWith("gr-")).map((w) => [w.id.slice(3), w]));
      const list = pieces.slice().reverse().filter((p) => all || saved.has(p.id)).sort((a, b) => (saved.has(b.id) ? 1 : 0) - (saved.has(a.id) ? 1 : 0));
      pop.innerHTML = `<div class="g-savebox g-galbox"><button type="button" class="rm-x" aria-label="close">×</button>
        <p class="g-row g-tabs"><span class="rm-why">${list.length} grid${list.length === 1 ? "" : "s"}</span><button type="button" data-ga="0" class="${all ? "" : "on"}">saved</button><button type="button" data-ga="1" class="${all ? "on" : ""}">all</button></p>
        ${list.length ? "" : `<p class="rm-why">no saved grids yet: press "save to pictures" on one, or look at all of them.</p>`}
        <div class="g-galgrid">${list.map((p) => { const w = saved.get(p.id); return `<button type="button" data-gopen="${p.id}" title="${esc(p.name)}"><img alt="" src="${esc(w ? w.img || w.thumb : gridThumb(p))}"><span>${esc(p.name)}${w ? "" : " ·"}</span></button>`; }).join("")}</div></div>`;
      pop.querySelector(".rm-x").onclick = () => pop.remove();
      pop.querySelectorAll("[data-ga]").forEach((b) => (b.onclick = () => { all = b.dataset.ga === "1"; store.set("gridGalAll", all); draw(); }));
      pop.querySelectorAll("[data-gopen]").forEach((b) => (b.onclick = () => { pop.remove(); open(b.dataset.gopen); }));
    };
    pop.addEventListener("click", (e) => { if (e.target === pop) pop.remove(); });
    document.body.appendChild(pop); draw();
  }
  function showGrids() {
    const v = $("rm-view"), G = GRID_SIZE;
    if (!pieces.length) { pieces.push(newPiece()); gridState.cur = pieces[0].id; savePieces(); }
    let pc = pieces.find((x) => x.id === gridState.cur) || pieces[pieces.length - 1];
    gridState.cur = pc.id;
    const undo = [];
    // more colors under the chalks: your palettes first, then the whole color bank (by hue)
    let morePick = gridState.pal;
    if (!palettes.some((p) => p.id === morePick) && !(morePick === "bank" && colors.length)) morePick = palettes.length ? palettes[0].id : colors.length ? "bank" : "";
    const more = morePick === "bank" ? [...new Set(byHue([...new Set(colors.map((c) => c.hex))].map((hex) => ({ hex }))).map((c) => c.hex))]
      : (palettes.find((p) => p.id === morePick) || { hexes: [] }).hexes;
    v.innerHTML = `
      <div class="g-row g-gtop">
        <select id="rm-gpick" aria-label="your grids">${pieces.map((x) => `<option value="${x.id}"${x.id === pc.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
        <input id="rm-gname" value="${esc(pc.name)}" aria-label="name">
        <button type="button" id="rm-ggal" title="all your grids side by side">gallery</button><button type="button" id="rm-gnew">new</button><button type="button" id="rm-gcopy">copy</button><button type="button" id="rm-gsave" title="keep a picture of it with your saved pictures (it floats on home too)">${collection.some((w) => w.id === "gr-" + pc.id) ? "update picture" : "save to pictures"}</button><button type="button" id="rm-gpng">download</button><button type="button" id="rm-gdel" class="rm-why">delete</button>
      </div>
      <div class="g-row g-gsize">
        <label><input id="rm-gw" inputmode="numeric" value="${pc.wIn}">″ wide</label>
        <label><input id="rm-gh" inputmode="numeric" value="${pc.hIn}">″ tall</label>
        <label><input id="rm-gc" inputmode="numeric" value="${pc.cols}"> across</label>
        <label><input id="rm-gr" inputmode="numeric" value="${pc.rows}"> up</label>
        <span class="rm-why" id="rm-gcell"></span>
      </div>
      <div class="g-gwork">
        <div class="g-board" id="rm-gboard"></div>
        <div class="g-tools">
          <div class="g-row"><span class="g-tabs"><button type="button" data-tool="square">square</button><button type="button" data-tool="bucket">bucket</button><button type="button" data-tool="erase">erase</button></span><button type="button" id="rm-gundo">undo</button></div>
          <div class="g-row rm-why">working palette</div>
          <div class="g-chalks g-gworkpal" id="rm-gworkpal"></div>
          <div class="g-gref">
            <div class="g-row g-tabs"><span class="rm-why">look at</span>${[["link", "a link"], ["saved", "saved pictures"], ["things", "collection"], ["file", "a file"]].map(([k, l]) => `<button type="button" data-gref="${k}">${l}</button>`).join("")}</div>
            <div id="rm-grefsrc"></div>
            <div class="g-pref g-gpref" id="rm-gref" hidden></div>
            <div class="g-row g-prefctl" id="rm-grefctl" hidden>
              <button type="button" data-gz="-1" aria-label="zoom out">−</button><button type="button" data-gz="0">fit</button><button type="button" data-gz="1" aria-label="zoom in">+</button>
              <button type="button" id="rm-grefdrop" title="click the picture to take its color">pick color</button>
              <button type="button" id="rm-grefoff" class="rm-why">put away</button>
            </div>
          </div>
          <div class="g-chalks" id="rm-gchalks">${CHALKS.map((row) => row.map((h) => `<button type="button" data-c="${h}" style="--c:${h}" title="chalk ${chalkName(h)}"></button>`).join("")).join("")}</div>
          ${more.length ? `<div class="g-row"><select id="rm-gmore" aria-label="more colors">${palettes.map((p) => `<option value="${p.id}"${p.id === morePick ? " selected" : ""}>${esc(p.name || "palette")}</option>`).join("")}${colors.length ? `<option value="bank"${morePick === "bank" ? " selected" : ""}>whole color bank</option>` : ""}</select></div>
          <div class="g-chalks g-gpal">${more.map((h) => `<button type="button" data-c="${esc(h)}" style="--c:${esc(h)}" title="${esc(h)}"></button>`).join("")}</div>` : ""}
          <div class="g-row"><label class="rm-why">another color <input type="color" id="rm-gcustom" value="${/^#/.test(gridState.color) ? gridState.color : "#000000"}"></label></div>
          <div class="g-row rm-why">used</div>
          <div class="g-used" id="rm-gused"></div>
        </div>
      </div>`;
    const board = $("rm-gboard");
    const drawBoard = () => {
      // the board is a whole number of grid squares wide, so it sits on the paper's grid
      const avail = Math.min($("rm-view").clientWidth, window.innerWidth >= 1100 ? $("rm-view").clientWidth - 17 * G : 99999, 22 * G);
      const W = Math.max(8, Math.floor(avail / G)) * G;
      const H = Math.max(G, Math.round(W * pc.hIn / pc.wIn / G) * G);
      board.style.width = W + 1 + "px"; board.style.height = H + 1 + "px";
      board.style.gridTemplateColumns = `repeat(${pc.cols}, 1fr)`; board.style.gridTemplateRows = `repeat(${pc.rows}, 1fr)`;
      board.innerHTML = pc.cells.map((c, i) => `<i data-i="${i}" style="${c ? "background:" + c : ""}"></i>`).join("");
      $("rm-gcell").textContent = `each ${+(pc.wIn / pc.cols).toFixed(2)}″ × ${+(pc.hIn / pc.rows).toFixed(2)}″`;
      drawUsed();
    };
    const drawWork = () => {
      const n = {};
      pc.cells.forEach((c) => { if (c) n[c] = (n[c] || 0) + 1; });
      const used = Object.keys(n).sort((a, b) => n[b] - n[a]);
      const list = [...new Set([...used, ...(gridState.recent || [])])].slice(0, 30);
      $("rm-gworkpal").innerHTML = list.map((h) => `<button type="button" data-c="${esc(h)}" style="--c:${esc(h)}" title="${esc(chalkName(h))}${n[h] ? " · " + n[h] + " squares" : ""}"></button>`).join("")
        || `<span class="rm-why">colors you use show up here.</span>`;
      markTools();
    };
    const useColor = (h) => {      // choosing a color: it goes in the working palette too
      gridState.color = h; if (gridState.tool === "erase") gridState.tool = "square";
      gridState.recent = [h, ...(gridState.recent || []).filter((x) => x !== h)].slice(0, 14);
      savePieces(); drawWork();
    };
    const drawUsed = () => {
      const n = {};
      pc.cells.forEach((c) => { if (c) n[c] = (n[c] || 0) + 1; });
      const left = pc.cells.filter((c) => !c).length;
      if ($("rm-gworkpal")) drawWork();
      $("rm-gused").innerHTML = Object.entries(n).sort((a, b) => b[1] - a[1]).map(([h, k]) => `<span><i style="background:${h}"></i>${k} <span class="rm-why">${chalkName(h)}</span></span>`).join("")
        + `<span class="rm-why">${left ? left + " empty" : "all filled"}</span>`;
    };
    const markTools = () => {
      v.querySelectorAll("[data-tool]").forEach((b) => b.classList.toggle("on", b.dataset.tool === gridState.tool));
      v.querySelectorAll("[data-c]").forEach((b) => b.classList.toggle("on", b.dataset.c === gridState.color && gridState.tool !== "erase"));
    };
    const touch = () => { pc.updated = new Date().toISOString(); savePieces(); drawUsed(); };
    const paint = (i) => {
      const c = gridState.tool === "erase" ? "" : gridState.color;
      if (pc.cells[i] === c) return false;
      pc.cells[i] = c;
      const el = board.children[i]; if (el) el.style.background = c || "";
      return true;
    };
    // bucket: every touching square of the same color
    const flood = (i) => {
      const from = pc.cells[i], to = gridState.color;
      if (from === to) return;
      const seen = new Set([i]), q = [i];
      while (q.length) {
        const k = q.pop(), r = Math.floor(k / pc.cols), c = k % pc.cols;
        [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].forEach(([rr, cc]) => {
          if (rr < 0 || cc < 0 || rr >= pc.rows || cc >= pc.cols) return;
          const j = rr * pc.cols + cc;
          if (!seen.has(j) && pc.cells[j] === from) { seen.add(j); q.push(j); }
        });
      }
      seen.forEach((j) => paint(j));
    };
    let down = false;
    const cellAt = (e) => { const el = document.elementFromPoint(e.clientX, e.clientY); return el && el.parentElement === board ? +el.dataset.i : -1; };
    board.addEventListener("pointerdown", (e) => {
      const i = cellAt(e); if (i < 0) return;
      e.preventDefault();
      undo.push(pc.cells.slice()); if (undo.length > 50) undo.shift();
      if (gridState.tool === "bucket") { flood(i); touch(); return; }
      down = true; paint(i);
    });
    board.addEventListener("pointermove", (e) => { if (!down) return; const i = cellAt(e); if (i >= 0) paint(i); });
    const up = () => { if (down) { down = false; touch(); } };
    window.addEventListener("pointerup", up); board.addEventListener("pointercancel", up);
    $("rm-gundo").addEventListener("click", () => { if (!undo.length) return; pc.cells = undo.pop(); touch(); drawBoard(); });
    v.querySelectorAll("[data-tool]").forEach((b) => b.addEventListener("click", () => { gridState.tool = b.dataset.tool; savePieces(); markTools(); }));
    v.querySelectorAll(".g-tools [data-c]:not(.g-gworkpal [data-c])").forEach((b) => b.addEventListener("click", () => useColor(b.dataset.c)));
    $("rm-gworkpal").addEventListener("click", (e) => { const b = e.target.closest("[data-c]"); if (b) useColor(b.dataset.c); });
    if ($("rm-gmore")) $("rm-gmore").addEventListener("change", (e) => { gridState.pal = e.target.value; savePieces(); showGrids(); });
    $("rm-gcustom").addEventListener("change", (e) => { useColor(e.target.value); bankColor(e.target.value, "grids"); });
    // the canvas size and how many squares: the colors you already put in stay where they are
    const resize = () => {
      const num = (id, d) => Math.max(1, Math.min(200, parseFloat($(id).value) || d));
      const cols = Math.round(num("rm-gc", pc.cols)), rows = Math.round(num("rm-gr", pc.rows));
      const cells = [];
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push(r < pc.rows && c < pc.cols ? pc.cells[r * pc.cols + c] : "");
      undo.push(pc.cells.slice());
      Object.assign(pc, { wIn: num("rm-gw", pc.wIn), hIn: num("rm-gh", pc.hIn), cols, rows, cells });
      touch(); drawBoard();
    };
    ["rm-gw", "rm-gh", "rm-gc", "rm-gr"].forEach((id) => $(id).addEventListener("change", resize));
    $("rm-gname").addEventListener("change", (e) => { pc.name = e.target.value.trim() || pc.name; touch(); showGrids(); });
    $("rm-gpick").addEventListener("change", (e) => { gridState.cur = e.target.value; savePieces(); showGrids(); });
    $("rm-ggal").addEventListener("click", () => gridGallery((id) => { gridState.cur = id; savePieces(); showGrids(); }));
    $("rm-gnew").addEventListener("click", () => { const p = newPiece(); pieces.push(p); gridState.cur = p.id; savePieces(); showGrids(); });
    $("rm-gcopy").addEventListener("click", () => { const p = newPiece(pc); pieces.push(p); gridState.cur = p.id; savePieces(); showGrids(); });
    const del = $("rm-gdel");
    del.addEventListener("click", () => { if (!confirmTwice(del, "delete?")) return; pieces = pieces.filter((x) => x !== pc); gridState.cur = pieces.length ? pieces[pieces.length - 1].id : ""; savePieces(); showGrids(); });
    // a picture of the piece: thin gray lines between the squares
    const picture = (px) => {
      const W = Math.round(pc.wIn * px), H = Math.round(pc.hIn * px);
      const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
      const ctx = cv.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
      const cw = W / pc.cols, ch = H / pc.rows;
      pc.cells.forEach((c, i) => { if (!c) return; ctx.fillStyle = c; ctx.fillRect((i % pc.cols) * cw, Math.floor(i / pc.cols) * ch, cw + 0.5, ch + 0.5); });
      ctx.strokeStyle = "rgba(0,0,0,.18)"; ctx.lineWidth = 1;
      for (let c = 0; c <= pc.cols; c++) { ctx.beginPath(); ctx.moveTo(Math.round(c * cw) + 0.5, 0); ctx.lineTo(Math.round(c * cw) + 0.5, H); ctx.stroke(); }
      for (let r = 0; r <= pc.rows; r++) { ctx.beginPath(); ctx.moveTo(0, Math.round(r * ch) + 0.5); ctx.lineTo(W, Math.round(r * ch) + 0.5); ctx.stroke(); }
      return cv;
    };
    // download: 40 pixels to an inch
    $("rm-gpng").addEventListener("click", () => {
      const cv = picture(40);
      const a = document.createElement("a");
      a.href = cv.toDataURL("image/png"); a.download = (pc.name || "grid").replace(/[^a-z0-9 _-]+/gi, "").trim().replace(/\s+/g, "-") + ".png";
      a.click();
    });
    // save to pictures: goes with your saved pictures (list, color picker, the home page), one picture per grid, updated when you save again
    $("rm-gsave").addEventListener("click", (e) => {
      const cv = picture(Math.min(40, 700 / Math.max(pc.wIn, pc.hIn))), data = cv.toDataURL("image/png");
      const item = { id: "gr-" + pc.id, kind: "grid", museum: "my grids", title: pc.name || "grid", artist: "me", thumb: data, img: data, url: "",
        tags: ["my grids"], note: `${+pc.wIn}″ × ${+pc.hIn}″, ${pc.cols} × ${pc.rows} squares`, saved: today(), at: new Date().toISOString() };
      const i = collection.findIndex((w) => w.id === item.id);
      if (i >= 0) collection[i] = { ...collection[i], ...item, note: collection[i].note && !/squares$/.test(collection[i].note) ? collection[i].note : item.note };
      else collection.push(item);
      saveAll();
      e.target.textContent = "saved ✓"; setTimeout(() => { e.target.textContent = "update picture"; }, 1500);
    });

    /* ---- a picture to look at while you work (link, saved pictures, your collection, a file) ---- */
    const refBox = $("rm-gref"), refSrc = $("rm-grefsrc");
    let refImg = null, z = 1, ox = 0, oy = 0, refDrop = false;
    const place = () => { if (refImg) { refImg.style.transform = `translate(${ox}px, ${oy}px) scale(${z})`; refImg.style.imageRendering = z > 2 ? "pixelated" : "auto"; } };
    const fit = () => {
      if (!refImg || !refImg.naturalWidth) return;
      const W = refBox.clientWidth, H = refBox.clientHeight;
      z = Math.min(W / refImg.naturalWidth, H / refImg.naturalHeight);
      ox = (W - refImg.naturalWidth * z) / 2; oy = (H - refImg.naturalHeight * z) / 2; place();
    };
    const zoomAt = (f, cx, cy) => {
      const r = refBox.getBoundingClientRect(), px = cx == null ? r.width / 2 : cx - r.left, py = cy == null ? r.height / 2 : cy - r.top;
      const nz = Math.max(0.05, Math.min(80, z * f));
      ox = px - (px - ox) * nz / z; oy = py - (py - oy) * nz / z; z = nz; place();
    };
    const showRef = (src, keep) => {
      if (keep !== undefined) { gridState.ref = keep; savePieces(); }
      refBox.hidden = false; $("rm-grefctl").hidden = false;
      refBox.innerHTML = `<p class="rm-empty">loading…</p>`;
      const img = new Image();
      img.crossOrigin = "anonymous"; img.referrerPolicy = "no-referrer"; img.draggable = false;
      img.onload = () => { refBox.innerHTML = ""; refBox.appendChild(img); refImg = img; fit(); };
      img.onerror = () => {
        const plain = new Image(); plain.referrerPolicy = "no-referrer"; plain.draggable = false;
        plain.onload = () => { refBox.innerHTML = ""; refBox.appendChild(plain); refImg = plain; plain.dataset.noread = "1"; fit(); };
        plain.onerror = () => { refBox.innerHTML = `<p class="rm-empty">that picture didn't load. try another link.</p>`; };
        plain.src = src;
      };
      img.src = src;
    };
    const refTab = (k) => {
      const open = v.querySelector(`[data-gref="${k}"]`).classList.contains("on");
      v.querySelectorAll("[data-gref]").forEach((b) => b.classList.toggle("on", !open && b.dataset.gref === k));
      if (open) { refSrc.innerHTML = ""; return; }
      const done = () => { refSrc.innerHTML = ""; v.querySelectorAll("[data-gref]").forEach((b) => b.classList.remove("on")); };
      if (k === "link") {
        refSrc.innerHTML = `<form class="g-bar" id="rm-glink"><input placeholder="paste a picture's link" aria-label="picture link"><button type="submit">show</button></form>`;
        $("rm-glink").addEventListener("submit", (e) => { e.preventDefault(); const u = e.target.querySelector("input").value.trim(); if (u) { showRef(u, { kind: "link", src: u }); done(); } });
        $("rm-glink").querySelector("input").focus();
      } else if (k === "saved") {
        const saved = collection.filter((w) => w.img || w.thumb).slice().reverse();
        refSrc.innerHTML = `<div class="g-prefpick">${saved.map((w, i) => `<button type="button" data-i="${i}" title="${esc(w.title || "")}"><img src="${esc(w.thumb || w.img)}" alt="" loading="lazy" referrerpolicy="no-referrer"></button>`).join("") || `<p class="rm-empty">nothing saved yet.</p>`}</div>`;
        refSrc.querySelectorAll("[data-i]").forEach((b) => b.addEventListener("click", () => { const w = saved[+b.dataset.i]; showRef(w.img || w.thumb, { kind: "link", src: w.img || w.thumb }); done(); }));
      } else if (k === "things") {
        refSrc.innerHTML = `<div class="g-prefpick">${things.map((t) => `<button type="button" data-t="${t.id}" title="${esc(t.title)}"><img src="${esc(t.pixel)}" alt=""></button>`).join("") || `<p class="rm-empty">nothing in your collection yet.</p>`}</div>`;
        refSrc.querySelectorAll("[data-t]").forEach((b) => b.addEventListener("click", async () => { const t = things.find((x) => x.id === b.dataset.t); const u = await cutUrl(t); if (u) { showRef(u, { kind: "thing", id: t.id }); done(); } }));
      } else {
        refSrc.innerHTML = `<label class="g-upload">choose a picture<input type="file" accept="image/*" hidden id="rm-gfile"></label> <span class="rm-why">just for now (not saved)</span>`;
        $("rm-gfile").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) { showRef(URL.createObjectURL(f), null); done(); } });
      }
    };
    v.querySelectorAll("[data-gref]").forEach((b) => b.addEventListener("click", () => refTab(b.dataset.gref)));
    const gStop = () => { refDrop = false; $("rm-grefdrop").classList.remove("on"); refBox.style.cursor = ""; };
    const gLoupe = pickLoupe(refBox, () => refImg, () => refDrop, gStop, (hex) => {
      if (!hex) { $("rm-grefdrop").textContent = "can't read this one"; gStop(); return; }
      useColor(hex); $("rm-gcustom").value = gridState.color; bankColor(hex, "grids");
    });
    refBox.addEventListener("wheel", (e) => { if (!refImg) return; e.preventDefault(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY); }, { passive: false });
    const pts = new Map(); let pinch = null, drag = null;
    refBox.addEventListener("pointerdown", (e) => {
      if (!refImg) return;
      if (gLoupe.down(e)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); refBox.setPointerCapture(e.pointerId);
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) }; drag = null; }
      else drag = { x: e.clientX, y: e.clientY, ox, oy };
    });
    refBox.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y); zoomAt(d / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2); pinch.d = d; }
      else if (drag) { ox = drag.ox + e.clientX - drag.x; oy = drag.oy + e.clientY - drag.y; place(); }
    });
    const rup = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) drag = null; };
    refBox.addEventListener("pointerup", rup); refBox.addEventListener("pointercancel", rup);
    v.querySelectorAll("[data-gz]").forEach((b) => b.addEventListener("click", () => { const d = +b.dataset.gz; if (!d) fit(); else zoomAt(d > 0 ? 1.5 : 1 / 1.5); }));
    $("rm-grefdrop").addEventListener("click", (e) => { refDrop = !refDrop; e.target.textContent = "pick color"; e.target.classList.toggle("on", refDrop); refBox.style.cursor = refDrop ? "crosshair" : ""; if (!refDrop) gLoupe.hide(); });
    $("rm-grefoff").addEventListener("click", () => { gridState.ref = null; savePieces(); refImg = null; refBox.hidden = true; $("rm-grefctl").hidden = true; refBox.innerHTML = ""; });
    if (gridState.ref && gridState.ref.kind === "link") showRef(gridState.ref.src);
    else if (gridState.ref && gridState.ref.kind === "thing") { const t = things.find((x) => x.id === gridState.ref.id); if (t) cutUrl(t).then((u) => { if (u) showRef(u); }); }

    drawBoard(); markTools();
    clearTimeout(showGrids.rt);
    window.onresize = () => { if (root.dataset.page === "grids") { clearTimeout(showGrids.rt); showGrids.rt = setTimeout(() => { drawBoard(); fit(); }, 150); } };
  }


  /* ============================================================
     SAVE CODE + SYNC between your computer and your phone.
     Changes are saved online under your save code twice a day, or when
     you press "save now" (see SAVE_HOURS). When the site opens (or you come back to it), it checks
     online: if the room there is newer (you used your other device),
     this one catches up. Whichever device changed last wins.
     ============================================================ */
  const ROOM_KEYS = [...SYNC_KEYS];
  const KEEP_ALL = ["log"];
  // two versions of one part of the room: keep everything from both. Things in both: the newer one.
  const stampOf = (x) => String((x && (x.updated || x.at || x.added || x.saved || x.t)) || "");
  function combine(here, there) {
    if (Array.isArray(here) && Array.isArray(there)) {
      const byId = (a) => a.length && a.every((x) => x && typeof x === "object" && x.id != null);
      if (byId(here) || byId(there)) {
        const out = here.slice(), at = new Map(here.map((x, i) => [x && x.id, i]));
        there.forEach((x) => {
          if (!x || x.id == null) return;
          if (!at.has(x.id)) { out.push(x); return; }
          const i = at.get(x.id); if (stampOf(x) > stampOf(out[i])) out[i] = x;
        });
        return out;
      }
      if (here.every((x) => typeof x !== "object") && there.every((x) => typeof x !== "object")) return [...new Set([...here, ...there])];
      return here;
    }
    if (here && there && typeof here === "object" && typeof there === "object" && !Array.isArray(here) && !Array.isArray(there)) {
      const out = { ...there };
      Object.keys(here).forEach((k) => { out[k] = there[k] === undefined ? here[k] : combine(here[k], there[k]); });
      return out;
    }
    return here === undefined ? there : here;
  }
  const clearDirty = (before) => {
    let dirty = {}; try { dirty = JSON.parse(localStorage.getItem("room:dirty")) || {}; } catch (e) {}
    Object.keys(dirty).forEach((k) => { if (dirty[k] <= before) delete dirty[k]; });
    localStorage.setItem("room:dirty", JSON.stringify(dirty));
  };
  async function pullCloud(since, force) {
    if (!share.code) return false;
    try {
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 6000);
      const r = await fetch("/api/room/" + encodeURIComponent(share.code), { cache: "no-store", signal: ctl.signal });
      clearTimeout(tm);
      if (!r.ok) return false;
      const d = unpackRoom(await r.json());
      const there = d.savedAt || 0, synced = store.get("syncedAt", null);
      // syncOk is only set once a whole room was kept in this browser. Without it, what's here may be an old or half
      // copy (the browser ran out of space), so the online room is taken again and wins over same-aged things here.
      const trusted = store.get("syncOk", 0) === 2;
      const dirty = store.get("dirty", {}), mine = Object.keys(dirty).filter((k) => SYNC_KEYS.has(k));
      if (force) mine.length = 0;
      // first time with this version of the site: anything changed here after the online copy counts as this device's own
      const unknown = synced == null && !force && store.get("localAt", 0) > there;
      const news = !trusted || force || (synced == null ? there !== store.get("localAt", 0) : there !== synced);
      if (news) {
        // all or nothing: if any part doesn't fit, everything goes back to how it was and this device stays unsynced.
        // (Before, the parts that didn't fit were skipped, the device still counted as caught up, and its old
        // things were saved over the newer ones.)
        dropCaches();
        const before = new Map([...ROOM_KEYS, "share", "dirty"].map((k) => [k, localStorage.getItem("room:" + k)]));
        const wasFull = storageFull; storageFull = false;
        ROOM_KEYS.forEach((k) => {
          const local = store.get(k, undefined);
          // the log only ever grows (a deleted line is kept as a blank marker), so it's always combined,
          // never replaced: a phone with an empty or older log can't wipe it. If this device had lines
          // the online copy is missing, they're sent back up.
          if (KEEP_ALL.includes(k) && Array.isArray(local) && local.length) {
            const both = combine(local, Array.isArray(d[k]) ? d[k] : []);
            store.set(k, both);
            if (both.length > (Array.isArray(d[k]) ? d[k].length : 0) && !mine.includes(k)) mine.push(k);
            return;
          }
          if (d[k] === undefined) return;
          store.set(k, (unknown || mine.includes(k)) && local !== undefined ? (trusted ? combine(local, d[k]) : combine(d[k], local)) : d[k]);
        });
        if (storageFull) {
          before.forEach((v, k) => localStorage.removeItem("room:" + k));
          before.forEach((v, k) => { if (v != null) localStorage.setItem("room:" + k, v); });
          tooFull = true;
          alertLine("this browser is out of room for your newest save, so you're seeing an older one. changes here won't save online");
          return false;
        }
        storageFull = wasFull;
        if (d.share) store.set("share", { ...d.share, code: share.code });
        store.set("syncedAt", there); store.set("syncOk", 2);
        if (unknown || mine.length) {     // this device still has things to send: keep them marked, send after reload
          const keep = {}; (unknown ? ROOM_KEYS : mine).forEach((k) => { keep[k] = Date.now(); });
          localStorage.setItem("room:dirty", JSON.stringify(keep)); store.set("localAt", Date.now());
        } else { localStorage.setItem("room:dirty", "{}"); store.set("localAt", there); }
        catchingUp = true; clearTimeout(cloudTimer); cloudTimer = null;
        return true;
      }
      if (synced == null) store.set("syncedAt", there);
      if (!mine.length) store.set("saveAgain", false);
      if (mine.length && (store.get("saveAgain", false) || saveDue())) cloudSave();     // finish a save that had to combine two devices first, or one that's due
    } catch (e) { /* offline: keep going with what's here */ }
    return false;
  }
  // leaving the page (or switching apps): if a save is due, do it right away
  document.addEventListener("visibilitychange", () => {
    if (catchingUp || tooFull) return;
    if (document.visibilityState === "hidden") {
      if (share.code && caughtUp) publishCloud();
      if (share.code && caughtUp && saveDue()) {
        triedAt = Date.now();
        clearTimeout(cloudTimer); cloudTimer = null;
        const data = exportData(), started = Date.now(); data.base = store.get("syncedAt", null);
        fetch("/api/room/" + encodeURIComponent(share.code), { method: "PUT", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify(data) })
          .then((r) => { if (r.ok) { store.set("pushedAt", data.savedAt); store.set("syncedAt", data.savedAt); store.set("cloudAt", Date.now()); storageFull = false; clearDirty(started); } }).catch(() => {});
      }
    } else if (caughtUp) {
      pullCloud().then((newer) => { if (newer) location.reload(); });
    }
  });

  // TODAY'S STARS: your horoscope, worked out from the real sky (star.js)
  function showStar() {
    const v = $("rm-view");
    v.innerHTML = `<div class="g-starpage" id="rm-starbox"></div>`;
    if (typeof window.drawStarPage === "function") window.drawStarPage($("rm-starbox"));
    else window.addEventListener("load", () => { if (root.dataset.page === "star") showStar(); }, { once: true });     // star.js loads just after this file
  }

  // the save code opens as a little window over whatever page you're on
  function openSavePop() {
    let pop = $("rm-savepop");
    if (!pop) {
      pop = document.createElement("div"); pop.id = "rm-savepop"; pop.className = "g-savepop";
      pop.innerHTML = `<div class="g-savebox"><button type="button" class="rm-x" aria-label="close">×</button><div id="rm-saveinner"></div></div>`;
      document.body.appendChild(pop);
      const close = () => { pop.remove(); showSave.into = null; removeEventListener("keydown", esc1); };
      const esc1 = (e) => { if (e.key === "Escape") close(); };
      pop.querySelector(".rm-x").addEventListener("click", close);
      pop.addEventListener("click", (e) => { if (e.target === pop) close(); });
      addEventListener("keydown", esc1);
    }
    showSave.into = $("rm-saveinner"); showSave();
  }
  function showSave() {
    const v = showSave.into || $("rm-view");
    v.innerHTML = `
      ${share.code
        ? `<div class="g-row rm-why">your save code</div>
           <div class="g-code">${esc(share.code)}</div>
           <div class="g-row"><button type="button" id="rm-scopy">copy</button><button type="button" id="rm-snow">save now</button><span class="rm-why" id="rm-cloudst">${savedLine()}</span></div>
           <div class="g-row rm-why">saves online by itself around 1 pm and 9 pm. press save now before switching to another device.</div>`
        : `<div class="g-row"><button type="button" id="rm-smake">make my save code</button></div>`}
      <div class="g-row rm-why g-gap">open your room on this device</div>
      <form class="g-bar" id="rm-sopen" autocomplete="off"><input name="code" placeholder="type a save code" aria-label="save code" autocapitalize="none" spellcheck="false"><button type="submit">open</button></form>
      <div class="g-row rm-why" id="rm-sst"></div>
      <div class="g-row rm-why g-gap">backup</div>
      <div class="g-row"><button type="button" id="rm-sdl">download a backup</button><label class="rm-file">restore a backup<input type="file" id="rm-simport" accept=".json" hidden></label></div>`;
    if ($("rm-scopy")) $("rm-scopy").addEventListener("click", (e) => { if (navigator.clipboard) navigator.clipboard.writeText(share.code); e.target.textContent = "copied"; });
    if ($("rm-snow")) $("rm-snow").addEventListener("click", async () => { $("rm-cloudst").textContent = "saving…"; await cloudSave(); });
    if ($("rm-smake")) $("rm-smake").addEventListener("click", async () => { share.code = makeCode("trinity"); store.set("setup", true); saveAll(); await cloudSave(); showSave(); });
    $("rm-sopen").addEventListener("submit", async (e) => {
      e.preventDefault();
      const code = e.target.code.value.trim().toLowerCase(); if (!code) return;
      $("rm-sst").textContent = "opening…";
      try {
        share.code = code; store.set("share", share); store.set("localAt", 0);
        const newer = await pullCloud(0, true);
        if (!newer) throw new Error(tooFull ? "this browser is out of room for it" : "no room with that code");
        location.hash = "#home"; location.reload();
      } catch (err) { $("rm-sst").textContent = err.message; }
    });
    $("rm-sdl").addEventListener("click", exportAll);
    $("rm-simport").addEventListener("change", (e) => { const f = e.target.files[0]; if (!f) return; f.text().then((t) => { importData(JSON.parse(t)); showSave(); $("rm-sst").textContent = "restored"; }).catch(() => { $("rm-sst").textContent = "that file isn't a room backup"; }); });
  }

  gardenReady = true;
  route();
  // catch up with your other device (once, when the site opens)
  pullCloud(OPENED_AT).then((newer) => {
    if (newer) return location.reload();
    caughtUp = true;
    setTimeout(moveBigPictures, 3000);
    setTimeout(publishCloud, 5000);
    // clean up any doubles from before, then add new prepared things (only now, so two devices can't both add them)
    if (dedupeThings()) saveThings();
    if (root.dataset.page === "collection") showThings();
    if (root.dataset.page === "archive") showArchive();
    if (savePending) cloudSoon();
  });
})();
