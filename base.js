/* ============================================================
   BASE.JS — the frame around the room: name at the top, the
   little menu on the left, and the pop-up picture viewer.
   The room itself is room.js; its starting lists are room-data.js.
   ============================================================ */

/* the name across the top of the page: the plus platform, just a + for now.
   (click it to go to the home page) */
const SITE_NAME = "333";

/* where your own work comes from: your portfolio site. The strip of 2026
   work across the top reads that site's works.js + images, so it stays up
   to date on its own. When trinitylester.com points at the new site,
   change this line to "https://trinitylester.com" (and the works.js
   line in index.html). */
const PORTFOLIO = "https://trinitylester.trinityl-lester.workers.dev";

/* the menu on the left: one grid square per page, each with its own little
   drawing. [page (the part after # in the address), name (shows on hover), icon].
   Add, remove or reorder pages here. (The color bank is off the menu since Dec 24;
   it still opens at #bank. To put it back: ["bank", "color bank", "swatches"].) The icons are in MENU_ICONS below. */
const MENU = [
  ["home", "home", "home"],
  ["recent", "recent", "clock"],
  ["collection", "collection", "rock"],
  ["archive", "archive", "frame"],
  ["grids", "grids", "grids"],
  ["sheet", "lineup", "sheet"],
  ["log", "log", "log"],
  ["font", "font", "font"],
  ["fitness", "fitness", "walk"],
  ["wall", "studio wall", "wall"],
  ["order", "order of operations", "steps"],
  ["images", "images", "image"],
  ["pet", "pet", "paw"],
  ["media", "books & movies", "media"],
  ["library", "library", "book"],
  ["bin", "list", "list"],
  ["goals", "goals", "flag"],
  ["save", "save code", "key"],
  ["star", "today's stars", "star"]
];
/* MENU_TOP = how many grid squares down from the top the first square sits;
   MENU_EVERY = a square every this many rows (1 = stacked, 2 = one empty square between). */
const MENU_TOP = 1;
const MENU_EVERY = 1;

/* the little drawings: 15 x 15, one thin line */
const MENU_ICONS = {
  home: `<path d="M2.5 7.5 7.5 3l5 4.5M4 6.5V12h7V6.5"/>`,
  list: `<path d="M3 4.5h9M3 7.5h9M3 10.5h6"/>`,
  frame: `<rect x="2.5" y="2.5" width="10" height="10"/><rect x="4.5" y="4.5" width="6" height="6"/>`,
  rock: `<path d="M3 11.5 2.5 8l2-3.5L8 3.5l3.5 1.5 1 4-1.5 2.5-4 .5z"/><path d="M6 6.5h.01M9 8.5h.01"/>`,
  image: `<rect x="2.5" y="3.5" width="10" height="8"/><path d="m2.5 10 3-3 2.5 2.5 1.5-1.5 3 3"/>`,
  book: `<path d="M7.5 4.5c-1.5-1-3.5-1-5-.5v7.5c1.5-.5 3.5-.5 5 .5 1.5-1 3.5-1 5-.5V4c-1.5-.5-3.5-.5-5 .5zM7.5 4.5V12"/>`,
  drop: `<path d="M7.5 2.5S4 6.5 4 9a3.5 3.5 0 0 0 7 0c0-2.5-3.5-6.5-3.5-6.5z"/>`,
  swatches: `<rect x="3" y="3" width="4" height="4" fill="currentColor"/><rect x="8" y="3" width="4" height="4"/><rect x="3" y="8" width="4" height="4"/><rect x="8" y="8" width="4" height="4" fill="currentColor"/>`,
  steps: `<path d="M3 11.5h3v-3h3v-3h3v-3"/>`,
  flag: `<path d="M4 13V2.5M4 3h7.5l-1.5 2.5 1.5 2.5H4"/>`,
  walk: `<circle cx="8" cy="3" r="1.2"/><path d="M7.5 5.5 6 9l2 1.5L7 13.5M7.5 5.5l2 2.5 2 .5M6.5 7l-2 1.5M6 9l-2 4"/>`,
  pixel: `<path d="M3 3h3v3H3zM9 3h3v3H9zM6 6h3v3H6zM3 9h3v3H3zM9 9h3v3H9z" fill="currentColor" stroke="none"/>`,
  wall: `<rect x="2.5" y="3.5" width="5" height="6"/><rect x="8.5" y="5.5" width="4" height="3"/><rect x="5.5" y="10.5" width="4" height="2"/>`,
  key: `<circle cx="5" cy="7.5" r="2.5"/><path d="M7.5 7.5h5.5M11 7.5v2M12.5 7.5v1.5"/>`,
  media: `<rect x="2.5" y="3" width="4" height="9.5"/><rect x="8.5" y="3" width="4" height="9.5"/><path d="M4.5 5.5v1M10.5 5.5v1"/>`,
  paw: `<path d="M7.5 12.5 2.8 7.9a2.6 2.6 0 0 1 3.7-3.7l1 1 1-1a2.6 2.6 0 0 1 3.7 3.7z"/>`,
  log: `<path d="M3 4h1.5M6 4h6M3 7.5h1.5M6 7.5h6M3 11h1.5M6 11h4"/>`,
  clock: `<circle cx="7.5" cy="7.5" r="5.5"/><path d="M7.5 4.5v3.2l2.2 1.4"/>`,
  sheet: `<rect x="3.5" y="1.5" width="8" height="12"/><path d="M5.5 4.5h4v4h-4z"/>`,
  font: `<path d="M6 2h3v3H6zM3 5h3v3H3zM9 5h3v3H9zM3 8h9v2H3zM3 10h3v3H3zM9 10h3v3H9z" fill="currentColor" stroke="none"/>`,
  grids: `<rect x="2.5" y="2.5" width="10" height="10"/><path d="M4.5 2.5v10M6.5 2.5v10M8.5 2.5v10M10.5 2.5v10M2.5 7.5h10"/>`
};

/* THE CURSOR: gray plus signs falling from the mouse. false = off. */
const PLUS_CURSOR = true;
const PLUS_SHADES = ["#4a4a4a", "#666666", "#808080", "#999999", "#b3b3b3", "#cccccc"];

/* THE GRID: click any empty white space and a small circle of grid shows through.
   GRID_SIZE = size of each square, GRID_RADIUS = size of the circle (pixels),
   GRID_STAYS = seconds before it fades. */
const GRID_SIZE = 28;
const GRID_RADIUS = 90;
const GRID_STAYS = 1.6;
/* GRID_ALWAYS = true: the grid shows on the whole page, all the time (a click
   still makes a darker circle of grid). false = back to grid-only-on-click.
   To hide it on one page, add that page to GRID_OFF, e.g. ["bank", "web"].
   (the page names are the words after # in the address) */
const GRID_ALWAYS = true;
const GRID_OFF = [];

/* ---------- YOUR WORKS (from the portfolio) ---------- */

const ALL = (window.WORKS || []).map((w) => ({
  ...w,
  file: /^https?:/.test(w.file) ? w.file : PORTFOLIO + "/" + String(w.file).replace(/^\//, ""),
  tagList: (w.tags || "").toLowerCase().split(/\s+/).filter(Boolean)
}));

// every work that has ALL of the given tags (room.js uses this for the 2026 strip)
function worksWithTags(tags) {
  return ALL.filter((w) => tags.every((t) => w.tagList.includes(t)));
}

/* ---------- TOP: NAME + LEFT MENU ---------- */

function currentPage() {
  const p = location.pathname.split("/").pop();
  return p === "" ? "index.html" : p;
}

function renderHeader() {
  const header = document.getElementById("site-header");
  if (!header) return;
  // one grid square per page; the name shows next to it on hover
  const items = MENU.map(([k, label, icon], n) => `<a class="menu-sq${icon === "star" ? " menu-star" : ""}" href="#${k}" data-page="${k}" aria-label="${label}" data-name="${label}" style="--n:${n}">`
    + (icon === "star" ? `<span aria-hidden="true">*</span>` : `<svg viewBox="0 0 15 15" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.1" aria-hidden="true">${MENU_ICONS[icon] || ""}</svg>`) + `</a>`).join("");
  header.innerHTML = `<nav class="menu" aria-label="${SITE_NAME}">${items}</nav>`;
  const nav = header.querySelector("nav.menu");
  nav.style.setProperty("--g", GRID_SIZE + "px");
  nav.style.setProperty("--menu-top", MENU_TOP);
  nav.style.setProperty("--menu-every", MENU_EVERY);
  markMenu();
  window.addEventListener("hashchange", markMenu);
}

/* where square n of the menu column is (star.js puts the star there).
   On a phone the column sits against the left edge. */
function menuSlot(n) {
  const left = window.innerWidth < 760 ? 0 : GRID_SIZE;
  return { left, top: (MENU_TOP + n * MENU_EVERY) * GRID_SIZE };
}

/* ---------- THE SITE'S COLORS: from your color bank ----------
   The grays in your color bank (any color with almost no color in it) color the
   site: the page you're on, buttons, filled-in squares. No grays yet: plain grays.
   --tone-light, --tone, --tone-dark = your lightest, middle and darkest grays
   (close to these lightnesses). --grays = how many grays you have.             */
function hslOf(hex) {
  const n = parseInt(String(hex).slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return { h: 0, s: 0, l };
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}
function bankGrays() {
  let bank = [];
  try { bank = JSON.parse(localStorage.getItem("room:colors")) || []; } catch (e) {}
  const seen = new Set();
  return bank.map((c) => c.hex).filter((h) => /^#[0-9a-f]{6}$/i.test(h) && !seen.has(h) && seen.add(h))
    .map((hex) => ({ hex, ...hslOf(hex) })).filter((c) => c.s < 0.16 || (c.l > 0.2 && c.l < 0.85 && c.s * (1 - Math.abs(2 * c.l - 1)) < 0.06))
    .sort((a, b) => b.l - a.l);
}
function sitePalette() {
  const grays = bankGrays();
  const near = (l, d) => grays.length ? grays.reduce((a, b) => Math.abs(b.l - l) < Math.abs(a.l - l) ? b : a).hex : d;
  const root = document.documentElement.style;
  root.setProperty("--tone-light", near(0.88, "#ececec"));
  root.setProperty("--tone", near(0.72, "#bdbdbd"));
  root.setProperty("--tone-dark", near(0.45, "#6f6f6f"));
  root.setProperty("--grays", grays.length);
  window.SITE_GRAYS = grays.map((g) => g.hex);
}

/* ---------- THE GRID IS THE PAPER ----------
   The grid moves with the page, like grid paper, so everything on it stays in
   its squares. When you stop scrolling, the page settles onto the nearest grid
   line, so the menu squares (which stay put) line up with the paper again. */
function startSnap() {
  const G = GRID_SIZE;
  // make the page's length a whole number of squares, so the bottom settles too
  const pad = document.createElement("div");
  pad.className = "grid-pad"; pad.setAttribute("aria-hidden", "true");
  document.body.appendChild(pad);
  const fit = () => {
    pad.style.height = "0px";
    const room = document.documentElement.scrollHeight - window.innerHeight;
    pad.style.height = room > 0 ? ((G - room % G) % G) + "px" : "0px";
  };
  new ResizeObserver(() => requestAnimationFrame(fit)).observe(document.body);
  window.addEventListener("resize", fit);
  let t = null, touching = false;
  const settle = () => {
    if (touching) return;
    const y = window.scrollY, want = Math.round(y / G) * G;
    if (Math.abs(want - y) > 0.5) window.scrollTo({ top: want, behavior: "smooth" });
  };
  window.addEventListener("touchstart", () => { touching = true; }, { passive: true });
  window.addEventListener("touchend", () => { touching = false; clearTimeout(t); t = setTimeout(settle, 180); }, { passive: true });
  window.addEventListener("scroll", () => { clearTimeout(t); t = setTimeout(settle, 160); }, { passive: true });
}

// underline the page you're on
function markMenu() {
  const h = decodeURIComponent(location.hash.slice(1));
  const page = h.startsWith("artist/") ? "images" : h.startsWith("read/") ? "library" : h || "home";
  document.querySelectorAll("#site-header [data-page]").forEach((a) => a.classList.toggle("current", a.dataset.page === page));
}

/* ---------- THE GRID: shows through wherever you click on empty space ---------- */

function startGrid() {
  if (GRID_ALWAYS) {
    document.documentElement.classList.add("grid-always");
    document.documentElement.style.setProperty("--grid", GRID_SIZE + "px");
    const off = () => {
      const page = location.hash.slice(1).split("/")[0] || "home";
      document.documentElement.classList.toggle("grid-off", GRID_OFF.includes(page));
    };
    off(); window.addEventListener("hashchange", off);
  }
  const layer = document.createElement("div");
  layer.className = "grid-layer";
  layer.style.setProperty("--grid", GRID_SIZE + "px");
  document.body.appendChild(layer);
  let timer = null, raf = null;
  const BUSY = "a, button, input, textarea, select, label, canvas, img, pre, summary, [contenteditable], .rm-tile, .rm-panel, #lightbox, .rm-cpop, .g-board, .rm-spread, .g-wall, .g-paper, .g-post, .g-sthings";
  document.addEventListener("click", (e) => {
    if (e.target.closest && e.target.closest(BUSY)) return;
    if (window.getSelection && String(window.getSelection())) return;      // selecting text isn't a click on the white
    const x = e.clientX, y = e.clientY, far = GRID_RADIUS;
    layer.style.setProperty("--gx", x + "px"); layer.style.setProperty("--gy", y + "px");
    layer.classList.add("on");
    cancelAnimationFrame(raf);
    const t0 = performance.now();
    const grow = (t) => {           // a little circle of grid opens around where you clicked
      const k = Math.min(1, (t - t0) / 350), r = far * (1 - Math.pow(1 - k, 3));
      layer.style.setProperty("--gr", r + "px");
      if (k < 1) raf = requestAnimationFrame(grow);
    };
    raf = requestAnimationFrame(grow);
    clearTimeout(timer);
    timer = setTimeout(() => layer.classList.remove("on"), GRID_STAYS * 1000);
  });
}

/* ---------- THE CURSOR: plus signs falling from the mouse ---------- */

function startPlusCursor() {
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let last = 0;
  document.addEventListener("mousemove", (e) => {
    const now = performance.now();
    if (now - last < 45) return;                                       // a few at a time, not a flood
    if (e.target.closest && e.target.closest("canvas")) return;          // not while drawing or picking colors
    last = now;
    const p = document.createElement("span");
    p.className = "fallplus";
    p.textContent = "+";
    p.style.left = e.clientX + "px"; p.style.top = e.clientY + "px";
    p.style.color = PLUS_SHADES[Math.floor(Math.random() * PLUS_SHADES.length)];
    p.style.setProperty("--dx", (Math.random() * 24 - 12).toFixed(1) + "px");
    p.style.setProperty("--dy", (34 + Math.random() * 40).toFixed(1) + "px");
    p.style.fontSize = (10 + Math.random() * 6).toFixed(0) + "px";
    p.addEventListener("animationend", () => p.remove());
    document.body.appendChild(p);
  });
}

/* ---------- THE PICTURE VIEWER (click a picture: it opens big) ----------
   Click the picture to zoom, move the mouse to look around, scroll to zoom
   more or less, arrow keys for next / previous, escape to close. */

let lbList = [], lbIndex = 0, lbZoom = 1;

function buildLightbox() {
  const lb = document.createElement("div");
  lb.id = "lightbox";
  lb.innerHTML = `<span class="lb-close">close</span>
    <span class="lb-prev">‹</span><span class="lb-next">›</span>
    <div class="lb-stage"><img class="lb-img" alt=""></div>
    <div class="lb-caption"></div>`;
  document.body.appendChild(lb);
  const stage = lb.querySelector(".lb-stage");

  lb.addEventListener("click", (e) => {
    if (e.target.classList.contains("lb-prev")) return step(-1);
    if (e.target.classList.contains("lb-next")) return step(1);
    if (e.target.closest(".lb-stage")) return setZoom(lbZoom > 1 ? 1 : 2.5, e.clientX, e.clientY);
    if (e.target === lb || e.target.classList.contains("lb-close")) closeLightbox();
  });
  stage.addEventListener("mousemove", (e) => { if (lbZoom > 1) panTo(e.clientX, e.clientY); });
  stage.addEventListener("touchmove", (e) => {
    if (lbZoom > 1) { e.preventDefault(); panTo(e.touches[0].clientX, e.touches[0].clientY); }
  }, { passive: false });
  stage.addEventListener("wheel", (e) => {
    e.preventDefault();
    setZoom(lbZoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e.clientX, e.clientY);
  }, { passive: false });

  document.addEventListener("keydown", (e) => {
    if (!lb.classList.contains("show")) return;
    if (e.key === "Escape") closeLightbox();
    if (e.key === "ArrowLeft") step(-1);
    if (e.key === "ArrowRight") step(1);
  });
}

function setZoom(z, x, y) {
  const stage = document.querySelector(".lb-stage");
  lbZoom = Math.min(6, Math.max(1, z));
  if (lbZoom > 1 && x !== undefined) panTo(x, y);
  stage.querySelector("img").style.transform = `scale(${lbZoom})`;
  stage.classList.toggle("zoomed", lbZoom > 1);
}

function panTo(x, y) {
  const stage = document.querySelector(".lb-stage");
  const r = stage.getBoundingClientRect();
  stage.querySelector("img").style.transformOrigin =
    `${((x - r.left) / r.width) * 100}% ${((y - r.top) / r.height) * 100}%`;
}

function openLightbox(list, i) {
  lbList = list;
  lbIndex = i;
  const w = lbList[i];
  const lb = document.getElementById("lightbox");
  const img = lb.querySelector("img");
  img.style.transformOrigin = "50% 50%";
  setZoom(1);
  img.src = w.file;
  lb.querySelector(".lb-caption").innerHTML =
    [w.title ? `<b>${w.title}</b>` : "", w.details || ""].filter(Boolean).join(" :: ");
  lb.classList.add("show");
}

function closeLightbox() { document.getElementById("lightbox").classList.remove("show"); }

function step(d) {
  if (!lbList.length) return;
  openLightbox(lbList, (lbIndex + d + lbList.length) % lbList.length);
}

/* ---------- GO ---------- */

/* a visitor (a browser without your save code): no menu, only the home cloud (room.js) */
const VISITOR = (() => { try { return !(JSON.parse(localStorage.getItem("room:share")) || {}).code; } catch (e) { return true; } })();
document.documentElement.classList.toggle("visitor", VISITOR);

document.addEventListener("DOMContentLoaded", () => {
  sitePalette();
  window.addEventListener("hashchange", sitePalette);
  if (!VISITOR) renderHeader();
  buildLightbox();
  startGrid();
  startSnap();
  if (PLUS_CURSOR) startPlusCursor();
});
