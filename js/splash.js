// Splash intro: a square, white-on-black sequence (~58 s).
//   1. Rye Libre / All things Libre
//   2. One run through the topics, in order. For each topic the word fades in on
//      black, whole photos (tall or wide, never cropped) dissolve into one another
//      over it, and the last photo fades away to black before the next word.
//   3. A recap list, ending on "How can I help?"
// Words, photos and the recap come from data/splash.js. Plays once per browser
// session; open the site with ?intro=1 (or use the footer link) to replay it.
//
// Everything on screen is a pure function of the time T, so the same code plays
// the intro live and lets tools/export-splash-video.mjs render it frame by frame
// (?intro=1&capture=1). Live playback waits (like a video buffering) whenever the
// next photos haven't finished loading, so a slow connection never shows a blank
// or half-loaded photo. Photos are loaded from small web-size copies
// (data/splash-web.js, made by tools/build-splash-web.mjs).
(function () {
  const SEEN_KEY = "portfolio.introSeen";
  const params = new URLSearchParams(location.search);
  const forced = params.get("intro") === "1";
  const capture = params.get("capture") === "1";

  let seen = false;
  try { seen = sessionStorage.getItem(SEEN_KEY) === "1"; } catch {}
  const reduceMotion = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!capture && (seen || reduceMotion) && !forced) return;
  if (typeof SPLASH_WORDS === "undefined" || typeof resolveSplashPhotos !== "function") return;

  // ---- pacing (seconds) ----
  const TITLE_SECONDS = 3.0;
  const WORD_SECONDS = 1.0; // a topic word stays up this long, fading in and out
  const WORD_FADE = 0.35;
  const PHOTO_START = 0.4; // first photo starts dissolving in this long after the word
  const PHOTO_STEP = 0.4; // each photo is replaced by the next after this long
  const PHOTO_FADE = 0.3; // dissolve between photos
  const LAST_FADE = 0.7; // the last photo fades away to black over this long
  const BLACK_GAP = 0.25; // a few frames of black before the next topic
  const RECAP_STEP = 0.3; // recap: one line every 0.3 s
  const END_SECONDS = 4.0;
  const LOOKAHEAD = 0.8; // wait for photos that start within this long
  const LOAD_TIMEOUT_MS = 15000; // give up on a photo that never arrives

  const { words, wordImages } = resolveSplashPhotos();
  const web = typeof SPLASH_WEB !== "undefined" ? SPLASH_WEB : {};
  const webSrc = (s) => web[s] || s; // small web copy when there is one
  const recap = typeof SPLASH_RECAP !== "undefined" ? SPLASH_RECAP : words;
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

  // ---- timeline ----
  const texts = [];
  const photos = [];
  let t = 0;
  const addText = (start, end, fin, fout, cls, html, isRecap) =>
    texts.push({ start, end, fin, fout, cls, html, isRecap: !!isRecap });

  addText(t, t + TITLE_SECONDS, 0.6, 0.6, "splash-title", 'Rye Libre<span class="splash-sub">All things Libre</span>');
  t += TITLE_SECONDS + BLACK_GAP;

  words.forEach((w) => {
    addText(t, t + WORD_SECONDS, WORD_FADE, WORD_FADE, "splash-word", esc(w));
    const list = wordImages[w] || [];
    list.forEach((src, i) => {
      const s = t + PHOTO_START + i * PHOTO_STEP;
      photos.push({
        src: webSrc(src),
        start: s,
        inDur: PHOTO_FADE,
        outStart: s + PHOTO_STEP, // the next photo dissolves in as this one goes out
        outDur: i === list.length - 1 ? LAST_FADE : PHOTO_FADE,
        layer: photos.length % 2,
      });
    });
    const lastStart = t + PHOTO_START + Math.max(list.length - 1, 0) * PHOTO_STEP;
    const blockEnd = Math.max(t + WORD_SECONDS, lastStart + PHOTO_STEP + LAST_FADE);
    t = blockEnd + BLACK_GAP;
  });

  const recapEnd = t + recap.length * RECAP_STEP + 1.5;
  addText(t, recapEnd, 0, 0.4, "splash-recap", "", true);
  t = recapEnd + 0.2;
  addText(t, t + END_SECONDS, 0.7, 0.7, "splash-title", "How can I help?");
  t += END_SECONDS;
  const total = t;
  if (window.console && console.debug) console.debug("Splash intro length: " + total.toFixed(1) + "s");

  const photosByStart = photos.slice().sort((a, b) => a.start - b.start);

  // ---- DOM ----
  const root = document.createElement("div");
  root.id = "splash";
  root.innerHTML =
    '<div class="splash-stage">' +
    '<div class="splash-img"></div>' +
    '<div class="splash-img"></div>' +
    '<div class="splash-text"></div>' +
    "</div>" +
    '<button type="button" class="splash-skip">Skip &rsaquo;</button>' +
    '<div class="splash-ring"><svg viewBox="0 0 40 40" aria-hidden="true">' +
    '<circle class="splash-ring-track" cx="20" cy="20" r="17"></circle>' +
    '<circle class="splash-ring-left" cx="20" cy="20" r="17"></circle></svg></div>';
  document.body.appendChild(root);
  document.documentElement.classList.add("splash-active");
  if (capture) root.classList.add("splash-capture");

  const layers = [...root.querySelectorAll(".splash-img")];
  const textEl = root.querySelector(".splash-text");
  const ringEl = root.querySelector(".splash-ring-left");

  // ---- loading ----
  const cache = new Map(); // src -> { state: "loading" | "ready" | "failed", img, promise }
  function load(src) {
    let c = cache.get(src);
    if (c) return c.promise;
    const img = new Image();
    img.alt = "";
    c = { state: "loading", img, promise: null };
    c.promise = new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        c.state = ok ? "ready" : "failed";
        resolve(ok);
      };
      const timer = setTimeout(() => done(false), LOAD_TIMEOUT_MS);
      img.onload = () => {
        // decode() so the photo is ready to paint, not just downloaded
        (img.decode ? img.decode() : Promise.resolve()).then(() => done(true), () => done(true));
      };
      img.onerror = () => done(false);
    });
    cache.set(src, c);
    img.src = src;
    return c.promise;
  }

  // Preload in the order the photos will be needed, a few at a time.
  if (!capture) {
    const order = [];
    photosByStart.forEach((p) => { if (order.indexOf(p.src) === -1) order.push(p.src); });
    let next = 0;
    let active = 0;
    const MAX_ACTIVE = 3;
    const pump = () => {
      while (active < MAX_ACTIVE && next < order.length) {
        active += 1;
        load(order[next++]).then(() => { active -= 1; pump(); });
      }
    };
    pump();
  }

  // The first photo that is about to be needed but isn't loaded yet (or null).
  function blockedBy(T) {
    for (let i = 0; i < photosByStart.length; i++) {
      const p = photosByStart[i];
      if (p.start > T + LOOKAHEAD) break;
      if (p.outStart + p.outDur < T) continue;
      const c = cache.get(p.src);
      if (!c || c.state === "loading") return p;
    }
    return null;
  }

  // ---- drawing: everything is a function of T ----
  const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
  let curText = null;
  let curRecapN = -1;

  function recapHtml(n) {
    return recap
      .map((line, i) => '<div class="' + (i < n ? "on" : "off") + '">' + esc(line) + "</div>")
      .join("");
  }

  function drawText(T) {
    let seg = null;
    for (let i = 0; i < texts.length; i++) {
      if (T >= texts[i].start && T < texts[i].end) { seg = texts[i]; break; }
    }
    if (!seg) { textEl.style.opacity = "0"; return; }
    if (seg !== curText) {
      curText = seg;
      curRecapN = -1;
      textEl.className = "splash-text " + seg.cls;
      if (!seg.isRecap) textEl.innerHTML = seg.html;
    }
    if (seg.isRecap) {
      const n = Math.min(recap.length, Math.floor((T - seg.start) / RECAP_STEP) + 1);
      if (n !== curRecapN) { curRecapN = n; textEl.innerHTML = recapHtml(n); }
    }
    const fadeIn = seg.fin ? ease((T - seg.start) / seg.fin) : 1;
    const fadeOut = seg.fout ? 1 - ease((T - (seg.end - seg.fout)) / seg.fout) : 1;
    textEl.style.opacity = String(fadeIn * fadeOut);
  }

  function drawPhotos(T) {
    for (let L = 0; L < layers.length; L++) {
      let active = null;
      for (let i = 0; i < photos.length; i++) {
        const p = photos[i];
        if (p.layer !== L || T < p.start || T >= p.outStart + p.outDur) continue;
        const c = cache.get(p.src);
        if (c && c.state === "failed") continue; // a photo that never arrived is skipped
        active = p;
      }
      const el = layers[L];
      if (!active) { el.style.opacity = "0"; continue; }
      if (el.dataset.src !== active.src) {
        el.dataset.src = active.src;
        // Put the already-loaded, already-decoded photo itself on screen (not a fresh
        // request for the same address), so it can never appear half-loaded.
        const c = cache.get(active.src);
        if (c) el.replaceChildren(c.img);
      }
      const fadeIn = ease((T - active.start) / active.inDur);
      const fadeOut = ease((T - active.outStart) / active.outDur);
      el.style.opacity = String(fadeIn * (1 - fadeOut));
    }
  }

  function draw(T) {
    drawText(T);
    drawPhotos(T);
    ringEl.style.strokeDashoffset = String(106.8 * Math.min(1, T / total));
  }

  // ---- capture mode (for tools/export-splash-video.mjs) ----
  if (capture) {
    window.__splash = {
      total,
      photos: photos.map((p) => ({ src: p.src, start: p.start, end: p.outStart + p.outDur })),
      seek(T) {
        const need = photosByStart.filter((p) => T >= p.start - 0.01 && T < p.outStart + p.outDur + 0.01);
        return Promise.all(need.map((p) => load(p.src)))
          .then(() => (document.fonts && document.fonts.ready) || null)
          .then(() => {
            draw(T);
            return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))));
          });
      },
    };
    return;
  }

  // ---- live playback ----
  let T = 0;
  let last = performance.now();
  let finished = false;
  let raf = 0;

  function finish() {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(raf);
    try { sessionStorage.setItem(SEEN_KEY, "1"); } catch {}
    root.classList.add("splash-out");
    document.documentElement.classList.remove("splash-active");
    setTimeout(() => root.remove(), 900);
  }

  function frame(now) {
    if (finished) return;
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.1) dt = 0.1; // after a sleeping tab, don't jump ahead
    const waiting = blockedBy(T);
    if (waiting) {
      load(waiting.src); // make sure it is on its way
      root.classList.add("splash-buffering");
    } else {
      root.classList.remove("splash-buffering");
      T += dt;
    }
    draw(T);
    if (T >= total) { finish(); return; }
    raf = requestAnimationFrame(frame);
  }

  root.querySelector(".splash-skip").addEventListener("click", finish);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") finish(); });
  draw(0);
  raf = requestAnimationFrame(frame);

  window.replaySplashIntro = function () {
    location.href = location.pathname + "?intro=1";
  };
})();
