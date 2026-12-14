/* ============================================================
   STAR.JS — the star page (the * square at the bottom of the menu).

   No AI and no horoscope website: it works out where the Sun,
   Moon and planets really are (astronomy-engine, in
   vendor/astronomy/), both today and when you were born, draws
   your birth chart (Placidus houses, like Cafe Astrology), and
   puts together today's reading for love, work and yourself from
   the real connections (aspects) between today's sky and your chart.

   Your birth details are kept with the rest of your room (this
   browser, and online under your save code), never in the site's code.

   All the words are in the lists below: change them to sound more like you.
   ============================================================ */

(function () {
  const A = window.Astronomy;
  if (!A) return;

  /* ---------- the words: signs, planets, houses ---------- */

  const SIGNS = ["aries", "taurus", "gemini", "cancer", "leo", "virgo", "libra", "scorpio", "sagittarius", "capricorn", "aquarius", "pisces"];
  const GLYPH = ["♈︎", "♉︎", "♊︎", "♋︎", "♌︎", "♍︎", "♎︎", "♏︎", "♐︎", "♑︎", "♒︎", "♓︎"];
  const SIGN_HOW = {
    aries: "bold, fast and direct. starts things and likes a challenge.",
    taurus: "steady, sensual and patient. builds things that last.",
    gemini: "curious, quick and talkative. needs variety and ideas.",
    cancer: "tender and protective. feels deeply, holds on to home and memory.",
    leo: "warm, proud and playful. wants to make something and be seen.",
    virgo: "precise, practical and helpful. improves whatever it touches.",
    libra: "graceful and fair. looks for balance, beauty and the right partner.",
    scorpio: "intense, private and loyal. goes all the way down.",
    sagittarius: "honest, wide open and adventurous. searches for meaning.",
    capricorn: "ambitious, structured and patient. plays the long game.",
    aquarius: "independent and inventive. thinks about the future and the group.",
    pisces: "dreamy, compassionate and porous. feels everything."
  };
  const PLANET_MEAN = {
    Sun: "your core self: who you're growing into and what gives you energy.",
    Moon: "your feelings and needs: what comforts you, how you react before you think.",
    Mercury: "how you think, talk, write and learn.",
    Venus: "what you love: your taste, how you give and attract affection, pleasure and money.",
    Mars: "your drive: how you go after things, desire, anger and physical energy.",
    Jupiter: "where life is generous with you: luck, growth, faith (and too much of a good thing).",
    Saturn: "your teacher: discipline, limits, fears, and what you build slowly and keep for life. it also rules bones.",
    Uranus: "where you're different: freedom, sudden change, breaking rules.",
    Neptune: "dreams, imagination and spirit; also where things blur and you can fool yourself.",
    Pluto: "deep power and transformation: what has to end so something truer can grow.",
    Node: "the north node: the direction you're growing toward in this life. it feels unfamiliar, but right.",
    ASC: "your rising sign: how you come across, your body and style, how you start things.",
    MC: "the top of your chart: your career, your reputation, what you're known for."
  };
  const NAME = { Sun: "the sun", Moon: "the moon", Mercury: "mercury", Venus: "venus", Mars: "mars", Jupiter: "jupiter", Saturn: "saturn", Uranus: "uranus", Neptune: "neptune", Pluto: "pluto", Node: "the north node", ASC: "your rising", MC: "your midheaven" };
  const PGLYPH = { Sun: "☉", Moon: "☽", Mercury: "☿", Venus: "♀", Mars: "♂", Jupiter: "♃", Saturn: "♄", Uranus: "♅", Neptune: "♆", Pluto: "♇", Node: "☊" };
  const HOUSE_LONG = [
    "you: your body, your look, your first impression and how you start things.",
    "what's yours: money, things, materials, your values and your sense of self-worth.",
    "your everyday mind: writing, talking, siblings, neighbors, short trips, learning.",
    "your roots: home, family, your past and your private foundation.",
    "joy: romance, flirting, play, children, and making things for the fun of it.",
    "daily life: routines, work habits, health and the body, being useful.",
    "partners: love relationships, close collaborators, the people who mirror you.",
    "what's shared and hidden: intimacy, other people's money, loss, change and rebirth.",
    "the big picture: travel, higher learning, beliefs, publishing, adventure.",
    "your public life: career, reputation, ambition, what you're known for.",
    "your people: friends, communities, hopes, and the future you're working toward.",
    "the hidden: solitude, rest, dreams, the unconscious, healing, what you do in private."
  ];
  const HOUSES = ["you: your body, your look, how you start things", "money, materials, what you value", "writing, errands, neighbors, small trips",
    "home and family", "play, romance, making things for joy", "routines, health, the work itself", "partners and collaborators",
    "the private, the shared, the deep", "learning, travel, big ideas", "career and your public work", "friends, community, the future",
    "solitude, rest, the hidden"];
  // the moon passes through a sign every two or three days: the day's weather
  const MOON_IN = {
    aries: "quick starts. begin the thing instead of planning it.",
    taurus: "slow and physical. good for materials, texture, staying put.",
    gemini: "restless and curious. read, talk, make lots of small sketches.",
    cancer: "tender and homeward. work close to home and to memory.",
    leo: "warm and a little showy. make something you'd want people to see.",
    virgo: "precise. tidy the studio, fix the details, finish a list.",
    libra: "balance and pairs. good for arranging, color, other people.",
    scorpio: "deep and private. go further into one thing.",
    sagittarius: "wide open. look far, try the big idea.",
    capricorn: "structure. grids, schedules, the long patient work.",
    aquarius: "strange and new. break one of your own rules.",
    pisces: "dreamy and porous. let edges blur; rest counts as work."
  };
  const PHASES = [
    ["new moon", "plant something: a word, a sketch, an intention."],
    ["waxing crescent", "first small steps. don't judge it yet."],
    ["first quarter", "a decision point. pick a direction and push."],
    ["waxing gibbous", "refine. adjust what's almost there."],
    ["full moon", "things come to light. show the work."],
    ["waning gibbous", "share what you learned; teach it back."],
    ["last quarter", "let go of what isn't working."],
    ["waning crescent", "rest and clear the table for what's next."]
  ];

  /* ---------- the words: today's reading, by area of life ---------- */

  const ASPECTS = [
    { deg: 0, key: "conj", name: "meets", verb: "runs straight into" },
    { deg: 60, key: "sext", name: "sextiles", verb: "gently opens up" },
    { deg: 90, key: "square", name: "squares", verb: "presses on" },
    { deg: 120, key: "trine", name: "trines", verb: "flows easily into" },
    { deg: 180, key: "opp", name: "opposes", verb: "pulls against" }
  ];
  const AREAS = [
    { key: "love", title: "love & friends",
      word: { conj: "intense", sext: "sweet", square: "tense", trine: "easy", opp: "push-pull", quiet: "quiet" },
      tw: { Venus: 1, Mars: .8, Moon: .6, Sun: .4, Mercury: .4, Jupiter: .7, Saturn: .7, Uranus: .6, Neptune: .7, Pluto: .6 },
      nw: { Venus: 1, Mars: .8, Moon: .8, Sun: .5, ASC: .5, Saturn: .4, Jupiter: .3, Mercury: .3, MC: .1 },
      tp: { Sun: "attention", Moon: "your heart", Mercury: "conversation", Venus: "attraction", Mars: "chemistry", Jupiter: "generosity", Saturn: "the need for commitment", Uranus: "surprise", Neptune: "romance", Pluto: "a deep pull" },
      np: { Sun: "who you are with people", Moon: "what makes you feel safe", Mercury: "how you say what you feel", Venus: "what you want in love", Mars: "what you go after", Jupiter: "your generous side", Saturn: "your walls and fears in love", ASC: "how you come across", MC: "your public self" },
      advice: {
        conj: ["feelings are loud today. say the true thing, kindly.", "love takes up a lot of room today. let it, but keep your own center."],
        sext: ["a small opening: reply, reach out, make the plan.", "easy, friendly energy with people. say yes to the small invitation."],
        square: ["some friction, with someone or with what you want. don't swallow it: say it plainly and see who meets you.", "you may feel what's missing. don't rush to fill it; just notice it."],
        trine: ["warm and easy. a good day to be with people who feel good.", "affection comes easily today. let yourself receive it too."],
        opp: ["someone may mirror something back to you. look for the middle without giving yourself away.", "a push-pull between your needs and someone else's. you don't have to choose today."],
        quiet: ["a quiet day for love: nothing pushing. enjoy the people already around you."]
      },
      by: "Venus",
      house: [
        "venus is in your 1st house: you're magnetic right now. dress up a little; people notice.",
        "venus is in your 2nd house: love shows up as comfort, small gifts and treating yourself well.",
        "venus is in your 3rd house: sweet texts, easy conversations, neighbors and siblings.",
        "venus is in your 4th house: love feels like home. family, cozy nights in.",
        "venus is in your 5th house: romance and fun are lit up. go on the date; make something for joy.",
        "venus is in your 6th house: love is in small daily acts. routines and coworkers feel warmer.",
        "venus is in your 7th house: partnership is in focus. good for real talks and closeness.",
        "venus is in your 8th house: deep and intimate. trust and vulnerability matter now.",
        "venus is in your 9th house: you're drawn to someone different, far away or wise. adventure helps love.",
        "venus is in your 10th house: charm at work. love and reputation mix.",
        "venus is in your 11th house: friends and groups are the warmest part of life right now.",
        "venus is in your 12th house: love feels private and quiet. old feelings may come back; be gentle with them."
      ] },
    { key: "work", title: "work",
      word: { conj: "big", sext: "open", square: "pressured", trine: "flowing", opp: "balancing", quiet: "steady" },
      tw: { Saturn: 1, Mercury: .9, Jupiter: .9, Sun: .7, Mars: .7, Uranus: .6, Pluto: .6, Venus: .4, Neptune: .4, Moon: .3 },
      nw: { MC: 1, Saturn: .9, Mercury: .8, Sun: .7, Mars: .6, Jupiter: .6, ASC: .3, Venus: .3, Moon: .2 },
      tp: { Sun: "focus", Moon: "your mood about work", Mercury: "planning", Venus: "teamwork", Mars: "drive", Jupiter: "opportunity", Saturn: "responsibility", Uranus: "sudden change", Neptune: "inspiration", Pluto: "a deep shift" },
      np: { Sun: "your sense of purpose", Moon: "your gut instincts", Mercury: "how you think and communicate", Venus: "your taste and your eye", Mars: "your ambition", Jupiter: "your luck and big ideas", Saturn: "your discipline", ASC: "how you present yourself", MC: "your career" },
      advice: {
        conj: ["big focus today. pick the one thing that matters and give it everything.", "work is loud today: a good day to start something important."],
        sext: ["a small door opens: send the email, ask the question, show the thing.", "good for teamwork and small steps forward."],
        square: ["friction gets things moving. push through one hard part; don't try to fix everything.", "pressure today. lower the bar to \"done\" and keep going."],
        trine: ["work flows. a good day for the thing you've been avoiding.", "ideas come easily. write them down and act on one."],
        opp: ["other people's asks pull at your time. balance them with your own work.", "you may see your work through someone else's eyes. take what's useful, leave the rest."],
        quiet: ["a steady, quiet work day. just do the next thing."]
      },
      by: "Sun",
      house: [
        "this month the sun is in your 1st house: the spotlight is on you. start your own thing; update how you show your work.",
        "this month the sun is in your 2nd house: money and materials. pricing, selling, buying supplies, what your work is worth.",
        "this month the sun is in your 3rd house: writing, emails, short trips, learning a new skill.",
        "this month the sun is in your 4th house: work from home; slow, foundational work.",
        "this month the sun is in your 5th house: creative work for joy. make, play, show it.",
        "this month the sun is in your 6th house: routines and the work itself. organize, fix your process.",
        "this month the sun is in your 7th house: collaborations, clients, working with one other person.",
        "this month the sun is in your 8th house: shared money, grants, contracts, deep research.",
        "this month the sun is in your 9th house: teaching, publishing, travel, big-picture plans.",
        "this month the sun is in your 10th house: career and visibility. apply, pitch, be seen.",
        "this month the sun is in your 11th house: community, networking, your long-term goals.",
        "this month the sun is in your 12th house: behind-the-scenes work. less public, more private making, rest and planning."
      ] },
    { key: "self", title: "you: body, feelings, healing",
      word: { conj: "strong", sext: "gentle", square: "tender", trine: "steady", opp: "pulled", quiet: "calm" },
      tw: { Moon: 1, Mars: .8, Saturn: .8, Sun: .7, Neptune: .6, Pluto: .6, Jupiter: .5, Uranus: .5, Venus: .4, Mercury: .4 },
      nw: { Moon: 1, Sun: .9, ASC: .9, Mars: .7, Saturn: .5, Venus: .4, Mercury: .3, Jupiter: .3, MC: .1 },
      tp: { Sun: "your energy", Moon: "your mood", Mercury: "your thinking", Venus: "self-kindness", Mars: "your body's energy", Jupiter: "optimism", Saturn: "healing time", Uranus: "restlessness", Neptune: "sensitivity", Pluto: "a deep inner change" },
      np: { Sun: "your sense of self", Moon: "your emotional needs", Mercury: "your mind", Venus: "your sense of pleasure", Mars: "your physical drive", Jupiter: "your hope", Saturn: "your bones, structure and patience", ASC: "your body", MC: "your sense of direction" },
      advice: {
        conj: ["a strong day inside. notice what you feel before you act on it.", "energy is concentrated. move your body; it helps everything settle."],
        sext: ["small care goes far today: water, a walk, a good meal.", "a gentle lift. do one kind thing for your body."],
        square: ["you may feel tense or tired. go easy; healing takes the time it takes.", "something may push your buttons. breathe, walk, then decide."],
        trine: ["body and mood line up today. a good day for your walk or your exercises.", "you feel more like yourself. rest and movement both come easily."],
        opp: ["you may feel pulled between what you want and what you need. if you're unsure, choose rest.", "other people's moods may land on you. protect your energy."],
        quiet: ["a calm day inside. keep your routines; they're holding you."]
      },
      by: "Moon",
      house: [
        "the moon is in your 1st house: you feel everything on the surface. take care of your body first.",
        "the moon is in your 2nd house: you feel steadier when your things and money are in order. comfort food, soft clothes.",
        "the moon is in your 3rd house: a busy mind. write it out; a short walk clears your head.",
        "the moon is in your 4th house: you want home. nest, rest, call family.",
        "the moon is in your 5th house: you need play. do something just for fun.",
        "the moon is in your 6th house: good for routines, stretching, your PT exercises.",
        "the moon is in your 7th house: you feel through other people today. company helps.",
        "the moon is in your 8th house: deep feelings come up. let them; don't overthink them.",
        "the moon is in your 9th house: you need space and meaning. go somewhere new, even a new street.",
        "the moon is in your 10th house: you may care what others think more than usual. you're doing fine.",
        "the moon is in your 11th house: friends lift your mood. reach out to one.",
        "the moon is in your 12th house: you need to retreat. sleep, quiet and solitude are medicine today."
      ] }
  ];

  /* ---------- the sky ---------- */

  const norm = (x) => ((x % 360) + 360) % 360;
  const BODY_KEYS = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];
  const ORB = { Sun: 2.5, Moon: 4, Mercury: 2, Venus: 2, Mars: 2, Jupiter: 2, Saturn: 2, Uranus: 1.5, Neptune: 1.5, Pluto: 1.5 };
  const lonOf = (key, d) => key === "Moon" ? A.EclipticGeoMoon(d).lon : key === "Sun" ? A.SunPosition(d).elon : A.Ecliptic(A.GeoVector(key, d, true)).elon;
  const signOf = (lon) => Math.floor(norm(lon) / 30);
  const degIn = (lon) => Math.floor(norm(lon) % 30);
  const R = Math.PI / 180;
  const obliquity = (d) => 23.439291 - 0.0130042 * ((d - Date.UTC(2000, 0, 1, 12)) / (36525 * 864e5));
  const meanNode = (d) => { const T = (d - Date.UTC(2000, 0, 1, 12)) / (36525 * 864e5); return norm(125.04452 - 1934.136261 * T + 0.0020708 * T * T); };

  // the rising sign, the midheaven and the Placidus houses: need the birth time and place
  function houses(d, lat, lonE) {
    const eps = obliquity(d) * R, phi = lat * R;
    const ramc = norm(A.SiderealTime(d) * 15 + lonE);
    const raToLon = (ra) => norm(Math.atan2(Math.sin(ra * R), Math.cos(ra * R) * Math.cos(eps)) / R);
    const asc = norm(Math.atan2(-Math.cos(ramc * R), Math.sin(ramc * R) * Math.cos(eps) + Math.tan(phi) * Math.sin(eps)) / R + 180);
    const mc = raToLon(ramc);
    // a cusp sits a set part of the way along its own day (or night) arc
    const cusp = (above, f) => {
      let ra = ramc + (above ? 30 : 120);
      for (let i = 0; i < 40; i++) {
        const dec = Math.asin(Math.sin(eps) * Math.sin(raToLon(ra) * R));
        const sa = Math.acos(Math.max(-1, Math.min(1, -Math.tan(phi) * Math.tan(dec)))) / R;
        ra = above ? ramc + f * sa : ramc + sa + f * (180 - sa);
      }
      return raToLon(ra);
    };
    const c = new Array(12);
    c[0] = asc; c[9] = mc; c[10] = cusp(true, 1 / 3); c[11] = cusp(true, 2 / 3); c[1] = cusp(false, 1 / 3); c[2] = cusp(false, 2 / 3);
    [[3, 9], [4, 10], [5, 11], [6, 0], [7, 1], [8, 2]].forEach(([i, j]) => { c[i] = norm(c[j] + 180); });
    return { asc, mc, cusps: c };
  }
  const houseOf = (lon, cusps) => {
    for (let i = 0; i < 12; i++) { const a = cusps[i], b = cusps[(i + 1) % 12]; if (norm(lon - a) < norm(b - a)) return i; }
    return 0;
  };

  // a time at the birthplace, in its own time zone (summer time included), as a real moment
  function tzOffsetMin(date, tz) {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(date);
    const g = (k) => +p.find((x) => x.type === k).value;
    return (Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - date.getTime()) / 60000;
  }
  function zonedToUtc(dateStr, timeStr, tz) {
    const [y, mo, d] = dateStr.split("-").map(Number), [h, mi] = (timeStr || "12:00").split(":").map(Number);
    const wall = Date.UTC(y, mo - 1, d, h, mi);
    if (!tz) return new Date(wall);
    let guess = wall;
    for (let k = 0; k < 3; k++) guess = wall - tzOffsetMin(new Date(guess), tz) * 60000;
    return new Date(guess);
  }

  function chartOf(b) {
    const when = zonedToUtc(b.date, b.time, b.place && b.place.tz);
    const pos = {};
    BODY_KEYS.forEach((k) => { pos[k] = lonOf(k, when); });
    pos.Node = meanNode(when);
    let h = null;
    if (b.time && b.place) { h = houses(when, b.place.lat, b.place.lon); pos.ASC = h.asc; pos.MC = h.mc; }
    return { pos, h };
  }

  function sep(a, b) { let s = Math.abs(norm(a - b)); return s > 180 ? 360 - s : s; }
  const ordinal = (n) => n + (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th");

  function reading(b, now = new Date()) {
    const { pos: natal, h } = chartOf(b);
    const sky = {}; BODY_KEYS.forEach((k) => { sky[k] = lonOf(k, now); });
    const phase = PHASES[Math.floor(norm(A.MoonPhase(now) + 22.5) / 45) % 8];
    const moonSign = signOf(sky.Moon);
    const hOf = (lon) => h ? houseOf(lon, h.cusps) : null;
    // every connection between today's sky and your chart
    const targets = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "ASC", "MC"].filter((k) => natal[k] != null);
    const hits = [];
    BODY_KEYS.forEach((t) => targets.forEach((n) => {
      const s = sep(sky[t], natal[n]);
      ASPECTS.forEach((a) => { const off = Math.abs(s - a.deg); if (off <= ORB[t]) hits.push({ t, n, a, off, close: 1 - off / ORB[t] }); });
    }));
    // a different (but steady for the day) choice of words each day
    const day = Math.floor((now.getTime() - now.getTimezoneOffset() * 60000) / 864e5);
    const used = new Set();
    const areas = AREAS.map((ar, ai) => {
      const scored0 = hits.map((x) => ({ ...x, score: x.close * (ar.tw[x.t] || 0) * (ar.nw[x.n] || 0) * (["Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"].includes(x.t) ? 1.25 : 1) }))
        .filter((x) => x.score > 0.08).sort((x, y) => y.score - x.score);
      // lead with a connection another area hasn't already used, if there's a good one
      const fresh = scored0.filter((x) => !used.has(x.t + x.n + x.a.key));
      const scored = fresh.length && fresh[0].score > 0.1 ? fresh.concat(scored0.filter((x) => !fresh.includes(x))) : scored0;
      const top = scored[0];
      if (top) used.add(top.t + top.n + top.a.key);
      const kind = top ? top.a.key : "quiet";
      const pick = (list) => list[(day + ai) % list.length];
      const lead = top ? `${ar.tp[top.t]} ${top.a.verb} ${ar.np[top.n]}.` : "";
      const hb = hOf(sky[ar.by]);
      return {
        key: ar.key, title: ar.title, word: ar.word[kind],
        text: [lead, pick(ar.advice[kind])].filter(Boolean).join(" "),
        house: hb != null ? ar.house[hb] : "",
        details: scored.slice(0, 3).map((x) => `${NAME[x.t]} ${x.a.name} ${x.n === "ASC" ? "your rising" : x.n === "MC" ? "your midheaven" : "your " + NAME[x.n].replace(/^the /, "")}${x.off < 1 ? " (exact)" : ` (${x.off.toFixed(1)}° away)`}`)
      };
    });
    const best = hits.map((x) => ({ ...x, s: x.close * (["Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"].includes(x.t) ? 1.3 : x.t === "Moon" ? 0.8 : 1) })).sort((x, y) => y.s - x.s)[0];
    const WORD = { conj: "intense", sext: "open", square: "push", trine: "easy", opp: "balance" };
    return {
      you: `${SIGNS[signOf(natal.Sun)]} sun · ${SIGNS[signOf(natal.Moon)]} moon${natal.ASC != null ? ` · ${SIGNS[signOf(natal.ASC)]} rising` : ""}`,
      word: best ? WORD[best.a.key] : "quiet",
      moon: { sign: SIGNS[moonSign], glyph: GLYPH[moonSign], deg: degIn(sky.Moon), text: MOON_IN[SIGNS[moonSign]], house: hOf(sky.Moon) != null ? { n: hOf(sky.Moon) + 1, text: HOUSES[hOf(sky.Moon)] } : null },
      phase: { name: phase[0], text: phase[1] },
      areas,
      natal, h
    };
  }
  window.STAR_READING = reading;     // (so it can be checked)

  const KEY = "room:birth";            // kept with your room (this browser + online under your save code)
  const get = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } };
  const set = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); localStorage.setItem("room:localAt", JSON.stringify(Date.now())); } catch (e) {} };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* the horoscope is its own page (#star, the last square in the menu):
     room.js calls drawStarPage with the page's box */
  const pop = document.createElement("div");
  pop.className = "rm-starpage";
  window.drawStarPage = (box) => { box.innerHTML = ""; box.appendChild(pop); draw(); };

  function draw() {
    const b = get();
    if (!b || !b.date) return drawForm(b || {});
    let r;
    try { r = reading(b); } catch (e) { return drawForm(b, "something in your birth details didn't work. check them?"); }
    const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }).toLowerCase();
    pop.innerHTML = `
      <div class="g-star">
        <div class="g-starleft">
          <p class="rm-why">${esc(today)}</p>
          <h3>today: ${esc(r.word)}</h3>
          <p class="rm-why">${esc(r.you)}</p>
          ${r.areas.map((a) => `<section class="rm-sblock g-sarea">
            <h4>${esc(a.title)} <span class="rm-why">· ${esc(a.word)}</span></h4>
            <p>${esc(a.text)}</p>
            ${a.house ? `<p>${esc(a.house)}</p>` : ""}
            ${a.details.length ? `<p class="g-sdetail">${a.details.map(esc).join(" · ")}</p>` : ""}
          </section>`).join("")}
          <section class="rm-sblock g-sarea">
            <h4>${r.moon.glyph} the moon is in ${esc(r.moon.sign)} <span class="rm-why">· ${esc(r.phase.name)}</span></h4>
            <p>${esc(r.moon.text)} ${esc(r.phase.text)}</p>
          </section>
          <p class="rm-why rm-sfoot">worked out from where the planets really are today and where they were when you were born. <button type="button" class="rm-why" id="rm-sedit">change birth details</button></p>
        </div>
        <div class="g-starright">
          ${wheel(r)}
          <div class="g-winfo" id="rm-winfo"><p class="rm-why">${r.h ? "hover over (or tap) any part of your chart to learn what it means." : "add your birth time and place to see your houses and rising sign."}</p></div>
        </div>
      </div>`;
    pop.querySelector("#rm-sedit").addEventListener("click", () => drawForm(b));
    wireWheel(r);
  }

  /* ---------- the birth chart wheel ----------
     your rising sign on the left, like most charts. Outer ring: the signs.
     Spokes: the houses (numbered). The planets sit inside the signs, and the
     lines in the middle are how they talk to each other (aspects). */
  const S = 420, C = S / 2, R_OUT = 206, R_SIGN = 178, R_PLANET = 150, R_HOUSE = 96, R_IN = 84;
  function wheel(r) {
    const n = r.natal, h = r.h, base = n.ASC != null ? n.ASC : 0;
    const ang = (lon) => (180 + norm(lon - base)) * R;                 // ascendant at 9 o'clock, counterclockwise
    const xy = (lon, rad) => [C + rad * Math.cos(ang(lon)), C - rad * Math.sin(ang(lon))];
    const f = (v) => v.toFixed(1);
    const wedge = (a, b, r1, r2) => {
      const [x1, y1] = xy(a, r2), [x2, y2] = xy(b, r2), [x3, y3] = xy(b, r1), [x4, y4] = xy(a, r1);
      const big = norm(b - a) > 180 ? 1 : 0;
      return `M${f(x1)} ${f(y1)} A${r2} ${r2} 0 ${big} 0 ${f(x2)} ${f(y2)} L${f(x3)} ${f(y3)} A${r1} ${r1} 0 ${big} 1 ${f(x4)} ${f(y4)}Z`;
    };
    let out = `<svg class="g-wheel" viewBox="0 0 ${S} ${S}" role="img" aria-label="your birth chart">`;
    // the signs
    for (let i = 0; i < 12; i++) {
      const a = i * 30, [gx, gy] = xy(a + 15, (R_OUT + R_SIGN) / 2);
      out += `<path class="w-sign" data-k="sign:${i}" d="${wedge(a, a + 30, R_SIGN, R_OUT)}"/>`;
      out += `<text class="w-sglyph" x="${f(gx)}" y="${f(gy)}" data-k="sign:${i}">${GLYPH[i]}</text>`;
    }
    // the houses
    if (h) {
      for (let i = 0; i < 12; i++) {
        const a = h.cusps[i], b = h.cusps[(i + 1) % 12], mid = a + norm(b - a) / 2;
        out += `<path class="w-house" data-k="house:${i}" d="${wedge(a, b, R_IN, R_SIGN)}"/>`;
        const [x1, y1] = xy(a, R_IN), [x2, y2] = xy(a, R_SIGN), [tx, ty] = xy(mid, (R_IN + R_HOUSE) / 2 + 2);
        out += `<line class="w-cusp${i % 3 === 0 ? " w-angle" : ""}" x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"/>`;
        out += `<text class="w-hnum" x="${f(tx)}" y="${f(ty)}">${i + 1}</text>`;
      }
      [["ASC", "AC"], ["MC", "MC"]].forEach(([k, lab]) => { const [x, y] = xy(n[k], R_SIGN + 2); out += `<text class="w-angle-l" data-k="pt:${k}" x="${f(x)}" y="${f(y)}">${lab}</text>`; });
    }
    out += `<circle class="w-ring" cx="${C}" cy="${C}" r="${R_OUT}"/><circle class="w-ring" cx="${C}" cy="${C}" r="${R_SIGN}"/><circle class="w-ring" cx="${C}" cy="${C}" r="${R_IN}"/>`;
    // how the planets talk to each other
    const keys = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];
    keys.forEach((p, i) => keys.slice(i + 1).forEach((q) => {
      const s2 = sep(n[p], n[q]);
      const a = [[180, "opp", 7], [120, "trine", 6], [90, "square", 6], [60, "sext", 4]].find(([d, , o]) => Math.abs(s2 - d) <= o);
      if (!a) return;
      const [x1, y1] = xy(n[p], R_IN - 2), [x2, y2] = xy(n[q], R_IN - 2);
      out += `<line class="w-asp w-${a[1]}" data-k="asp:${p}:${q}:${a[1]}" x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"/>`;
    }));
    // the planets, spread apart where they crowd together
    const list = keys.concat("Node").map((k) => ({ k, lon: n[k], show: n[k] })).sort((a, b) => norm(a.lon - base) - norm(b.lon - base));
    for (let pass = 0; pass < 40; pass++) {
      let moved = false;
      for (let i = 0; i < list.length; i++) {
        const a = list[i], b = list[(i + 1) % list.length];
        const gap = norm(b.show - a.show);
        if (gap < 8.5 && list.length > 1) { a.show = norm(a.show - (8.5 - gap) / 2); b.show = norm(b.show + (8.5 - gap) / 2); moved = true; }
      }
      if (!moved) break;
    }
    list.forEach((p) => {
      const [tx1, ty1] = xy(p.lon, R_SIGN), [tx2, ty2] = xy(p.lon, R_SIGN - 7), [gx, gy] = xy(p.show, R_PLANET), [dx, dy] = xy(p.show, R_PLANET - 17);
      out += `<line class="w-tick" x1="${f(tx1)}" y1="${f(ty1)}" x2="${f(tx2)}" y2="${f(ty2)}"/>`;
      out += `<g class="w-planet" data-k="pt:${p.k}" tabindex="0"><circle cx="${f(gx)}" cy="${f(gy)}" r="11"/><text x="${f(gx)}" y="${f(gy)}">${PGLYPH[p.k]}︎</text><text class="w-deg" x="${f(dx)}" y="${f(dy)}">${degIn(p.lon)}°</text></g>`;
    });
    return out + `</svg>`;
  }

  // what each part means, shown under the wheel when you hover (or tap) it
  function infoFor(k, r) {
    const n = r.natal, h = r.h, [type, a, b, c] = k.split(":");
    const hs = (lon) => h ? houseOf(lon, h.cusps) : null;
    if (type === "sign") {
      const i = +a, inIt = Object.keys(n).filter((p) => p !== "ASC" && p !== "MC" && signOf(n[p]) === i);
      return { t: `${GLYPH[i]} ${SIGNS[i]}`, body: [SIGN_HOW[SIGNS[i]], inIt.length ? `in your chart: ${inIt.map((p) => NAME[p]).join(", ")}.` : "none of your planets are in this sign."] };
    }
    if (type === "house") {
      const i = +a, inIt = Object.keys(n).filter((p) => p !== "ASC" && p !== "MC" && hs(n[p]) === i);
      const cs = signOf(h.cusps[i]);
      return { t: `your ${ordinal(i + 1)} house`, body: [HOUSE_LONG[i], `it starts in ${SIGNS[cs]}: you meet this part of life in a ${SIGNS[cs]} way, ${SIGN_HOW[SIGNS[cs]].split(".")[0]}.`,
        inIt.length ? `planets here: ${inIt.map((p) => NAME[p]).join(", ")}. ${inIt.length >= 3 ? "that's a lot of energy in one place: this part of life is a big theme for you." : ""}` : "no planets here: this part of life runs more quietly in the background."] };
    }
    if (type === "pt") {
      const lon = n[a], sg = SIGNS[signOf(lon)], hi = hs(lon);
      if (a === "ASC" || a === "MC") return { t: `${a === "ASC" ? "rising" : "midheaven"} in ${sg} · ${degIn(lon)}°`, body: [PLANET_MEAN[a], `in ${sg}: ${SIGN_HOW[sg]}`] };
      return { t: `${NAME[a]} in ${sg}${hi != null ? `, ${ordinal(hi + 1)} house` : ""} · ${degIn(lon)}°`,
        body: [PLANET_MEAN[a], `in ${sg}: ${SIGN_HOW[sg]}`, hi != null ? `in your ${ordinal(hi + 1)} house, it plays out in ${HOUSE_LONG[hi]}` : ""].filter(Boolean) };
    }
    if (type === "asp") {
      const word = { opp: "opposes", trine: "trines", square: "squares", sext: "sextiles" }[c];
      const what = { opp: "a tug-of-war you learn to balance; often shows up through other people.", trine: "an easy flow, a natural gift. so easy you might not notice it.", square: "friction that pushes you to grow. hard, but it's where a lot of your strength comes from.", sext: "a friendly link. an opportunity that opens when you use it." }[c];
      return { t: `${NAME[a]} ${word} ${NAME[b]}`, body: [what, `${NAME[a]}: ${PLANET_MEAN[a]}`, `${NAME[b]}: ${PLANET_MEAN[b]}`] };
    }
    return null;
  }
  function wireWheel(r) {
    const box = pop.querySelector("#rm-winfo"), svg = pop.querySelector(".g-wheel");
    if (!svg) return;
    let pinned = null;
    const show = (el) => {
      const k = el.getAttribute("data-k"), inf = k && infoFor(k, r);
      if (!inf) return;
      svg.querySelectorAll(".on").forEach((x) => x.classList.remove("on"));
      svg.querySelectorAll(`[data-k="${k}"]`).forEach((x) => x.classList.add("on"));
      box.innerHTML = `<h4>${esc(inf.t)}</h4>${inf.body.map((t) => `<p>${esc(t)}</p>`).join("")}`;
    };
    svg.querySelectorAll("[data-k]").forEach((el) => {
      el.addEventListener("mouseenter", () => { if (!pinned) show(el); });
      el.addEventListener("focus", () => show(el));
      el.addEventListener("click", (e) => { e.stopPropagation(); pinned = el; show(el); });   // tap (phone): it stays
    });
    svg.addEventListener("mouseleave", () => { if (pinned) show(pinned); });
  }

  function drawForm(b, msg) {
    pop.innerHTML = `
      <h3>your birth chart</h3>
      <p class="rm-why">once. the time and place are for your rising sign and houses; leave them out and you still get a reading.</p>
      <form id="rm-sform" autocomplete="off">
        <label>birthday <input type="date" name="date" value="${esc(b.date || "")}" required></label>
        <label>time <input type="time" name="time" value="${esc(b.time || "")}"></label>
        <label>place <input name="place" value="${esc(b.place ? b.place.label : "")}" placeholder="city"></label>
        <ul class="rm-splaces" id="rm-splaces"></ul>
        <p class="rm-row"><button type="submit" class="rm-btn">read the sky</button> <span class="rm-status" id="rm-sst">${esc(msg || "")}</span></p>
      </form>`;
    const f = pop.querySelector("#rm-sform"), list = pop.querySelector("#rm-splaces"), st = pop.querySelector("#rm-sst");
    let place = b.place || null, timer;
    // find the city (its time zone too, for the right birth hour)
    f.place.addEventListener("input", () => {
      place = null; clearTimeout(timer);
      const q = f.place.value.trim();
      if (q.length < 2) { list.innerHTML = ""; return; }
      timer = setTimeout(async () => {
        try {
          const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=5&language=en&format=json`);
          const j = await r.json();
          const res = (j.results || []);
          list.innerHTML = res.map((p, i) => `<li><button type="button" data-i="${i}">${esc(p.name)}<span class="rm-why">${esc([p.admin1, p.country].filter(Boolean).join(", "))}</span></button></li>`).join("");
          list.querySelectorAll("button").forEach((btn) => btn.addEventListener("click", () => {
            const p = res[+btn.dataset.i];
            place = { label: [p.name, p.admin1, p.country].filter(Boolean).join(", "), lat: p.latitude, lon: p.longitude, tz: p.timezone };
            f.place.value = place.label; list.innerHTML = "";
          }));
        } catch (e) { list.innerHTML = `<li class="rm-why">couldn't look up places right now</li>`; }
      }, 300);
    });
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      if (f.place.value.trim() && !place) { st.textContent = "pick your city from the list"; return; }
      set({ date: f.date.value, time: f.time.value, place: f.place.value.trim() ? place : null });
      draw();
    });
  }
})();
