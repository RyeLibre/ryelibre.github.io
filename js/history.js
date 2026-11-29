// Owner-only Back / Forward for your edits. Every change you make in this browser
// to post text edits, excerpts, new posts and tags, category intros, photo
// removals, photo order, featured order and map pins is remembered, so you can
// step back (and forward again). Photo uploads themselves aren't tracked (they
// are large) - remove an added photo with its Remove button instead.
(function () {
  const TRACKED = [
    "portfolio.postEdits",
    "portfolio.draftPosts",
    "portfolio.draftTags",
    "portfolio.tagIntroEdits",
    "portfolio.hiddenGallery",
    "portfolio.galleryOrder",
    "portfolio.featuredOrder",
    "portfolio.cityCoordOverrides",
  ];
  const STACK_KEY = "portfolio.history"; // kept in sessionStorage (this tab's session)
  const MAX_STEPS = 40;
  const GROUP_MS = 600; // changes made within this long count as one step

  const owner = () => document.documentElement.classList.contains("owner");
  let applying = false;
  let lastChangeAt = 0;

  function snapshot() {
    const snap = {};
    TRACKED.forEach((k) => { snap[k] = localStorage.getItem(k); });
    return snap;
  }
  function loadStacks() {
    try {
      const s = JSON.parse(sessionStorage.getItem(STACK_KEY) || "null");
      if (s && Array.isArray(s.undo) && Array.isArray(s.redo)) return s;
    } catch {}
    return { undo: [], redo: [] };
  }
  function saveStacks(s) {
    for (;;) {
      try {
        sessionStorage.setItem(STACK_KEY, JSON.stringify(s));
        return;
      } catch {
        if (s.undo.length > 1) s.undo.shift(); // out of room: forget the oldest step
        else return;
      }
    }
  }

  const origSet = Storage.prototype.setItem;
  const origRemove = Storage.prototype.removeItem;

  function noteChange(key, newValue) {
    if (applying || !owner() || TRACKED.indexOf(key) === -1) return;
    if (localStorage.getItem(key) === newValue) return; // nothing really changes
    const now = Date.now();
    if (now - lastChangeAt > GROUP_MS) {
      const s = loadStacks();
      s.undo.push(snapshot());
      if (s.undo.length > MAX_STEPS) s.undo.shift();
      s.redo = [];
      saveStacks(s);
    }
    lastChangeAt = now;
    setTimeout(refreshButtons, 0);
  }
  Storage.prototype.setItem = function (key, value) {
    if (this === window.localStorage) noteChange(key, String(value));
    return origSet.apply(this, arguments);
  };
  Storage.prototype.removeItem = function (key) {
    if (this === window.localStorage) noteChange(key, null);
    return origRemove.apply(this, arguments);
  };

  function restore(snap) {
    applying = true;
    try {
      TRACKED.forEach((k) => {
        if (snap[k] == null) origRemove.call(localStorage, k);
        else origSet.call(localStorage, k, snap[k]);
      });
    } finally {
      applying = false;
    }
  }

  function step(from, to) {
    const s = loadStacks();
    if (!s[from].length) return;
    const target = s[from].pop();
    s[to].push(snapshot());
    saveStacks(s);
    restore(target);
    location.reload();
  }
  const undo = () => step("undo", "redo");
  const redo = () => step("redo", "undo");

  // ---- buttons ----
  let backBtn = null;
  let fwdBtn = null;
  function refreshButtons() {
    if (!backBtn) return;
    const s = loadStacks();
    backBtn.disabled = s.undo.length === 0;
    fwdBtn.disabled = s.redo.length === 0;
    backBtn.title = s.undo.length ? "Undo your last edit (" + s.undo.length + " step" + (s.undo.length === 1 ? "" : "s") + ")" : "Nothing to undo";
    fwdBtn.title = s.redo.length ? "Redo (" + s.redo.length + " step" + (s.redo.length === 1 ? "" : "s") + ")" : "Nothing to redo";
  }

  function build() {
    if (!owner() || document.getElementById("history-bar")) return;
    const bar = document.createElement("div");
    bar.id = "history-bar";
    bar.className = "history-bar admin-only";
    backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "add-btn";
    backBtn.textContent = "↶ Back";
    backBtn.addEventListener("click", undo);
    fwdBtn = document.createElement("button");
    fwdBtn.type = "button";
    fwdBtn.className = "add-btn";
    fwdBtn.textContent = "Forward ↷";
    fwdBtn.addEventListener("click", redo);
    bar.appendChild(backBtn);
    bar.appendChild(fwdBtn);
    document.body.appendChild(bar);
    refreshButtons();
  }

  document.addEventListener("keydown", (e) => {
    if (!owner() || !(e.ctrlKey || e.metaKey)) return;
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); redo(); }
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build);
  else build();

  window.undoEdit = undo;
  window.redoEdit = redo;
})();
