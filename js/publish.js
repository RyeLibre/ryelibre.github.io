// Owner-only: publish a post's photo changes (new photos, removals, new order)
// straight from the page by committing to the GitHub repo through the GitHub API.
// Needs a GitHub access token pasted once into "Publishing setup"; the token is
// kept only in this browser (localStorage) and is sent only to api.github.com.
(function () {
  const TOKEN_KEY = "portfolio.ghToken";
  const REPO_KEY = "portfolio.ghRepo";
  const BRANCH_KEY = "portfolio.ghBranch";
  const DEFAULT_REPO = "RyeLibre/ryelibre.github.io";
  const DEFAULT_BRANCH = "main";
  const PROJECTS_PATH = "data/projects.js";

  function store(key, value) {
    try {
      if (value == null || value === "") localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {}
  }
  function read(key, fallback) {
    try { return localStorage.getItem(key) || fallback || ""; } catch { return fallback || ""; }
  }
  const getToken = () => read(TOKEN_KEY);
  const getRepo = () => read(REPO_KEY, DEFAULT_REPO);
  const getBranch = () => read(BRANCH_KEY, DEFAULT_BRANCH);

  // ---- GitHub API ----
  async function gh(path, options) {
    const token = getToken();
    if (!token) throw new Error("No GitHub token yet — open Publishing setup first.");
    const res = await fetch("https://api.github.com" + path, {
      ...options,
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        Authorization: "Bearer " + token,
        ...(options && options.body ? { "Content-Type": "application/json" } : {}),
      },
    });
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok) {
      const msg = (data && data.message) || res.statusText || "request failed";
      const err = new Error(
        res.status === 401 ? "GitHub rejected the token (401). Check it in Publishing setup."
        : res.status === 403 && /rate limit/i.test(msg) ? "GitHub is busy (rate limit) — wait a minute and try again."
        : res.status === 403 ? "Your GitHub key can read the site but not change it. On GitHub: Settings → Developer settings → Fine-grained tokens → this key → Repository permissions → Contents: Read and write → Update. The key stays the same, so there's no need to log in again."
        : res.status === 404 ? "GitHub can't find that (404) — check the repo name and that the token covers it."
        : "GitHub error " + res.status + ": " + msg
      );
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function bytesToBase64(bytes) {
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return btoa(bin);
  }
  const textToBase64 = (text) => bytesToBase64(new TextEncoder().encode(text));
  function base64ToText(b64) {
    const bin = atob(b64.replace(/\s/g, ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  const dataUrlToBase64 = (dataUrl) => dataUrl.slice(dataUrl.indexOf(",") + 1);

  async function getFile(path) {
    const data = await gh("/repos/" + getRepo() + "/contents/" + path + "?ref=" + encodeURIComponent(getBranch()));
    return { sha: data.sha, text: base64ToText(data.content) };
  }

  async function putFile(path, base64Content, message, sha) {
    const body = { message, content: base64Content, branch: getBranch() };
    if (sha) body.sha = sha;
    return gh("/repos/" + getRepo() + "/contents/" + path, { method: "PUT", body: JSON.stringify(body) });
  }

  // ---- editing data/projects.js text ----
  // Replaces one post's "images" array and returns the new source. Throws if the
  // post can't be found or the result wouldn't be valid.
  function setImagesInSource(text, postId, list) {
    const idIdx = text.indexOf('"id": "' + postId + '"');
    if (idIdx === -1) throw new Error("Couldn't find this post in data/projects.js.");
    const nextIdx = text.indexOf('"id":', idIdx + 10);
    const end = nextIdx === -1 ? text.lastIndexOf("];") : nextIdx;
    const block = text.slice(idIdx, end);
    const m = /"images":\s*\[[^\]]*\]/.exec(block);
    if (!m) throw new Error("This post has no images list to update.");
    const json = list.map((p) => JSON.stringify(p));
    const replacement =
      list.length === 0 ? '"images": []'
      : list.length <= 3 ? '"images": [' + json.join(", ") + "]"
      : '"images": [\n      ' + json.join(",\n      ") + "\n    ]";
    const newBlock = block.slice(0, m.index) + replacement + block.slice(m.index + m[0].length);
    return text.slice(0, idIdx) + newBlock + text.slice(end);
  }

  function assertValid(text, expectedPostCount) {
    let projects;
    try {
      projects = new Function(text + "\n;return PROJECTS;")();
    } catch (e) {
      throw new Error("The updated projects file didn't validate, so nothing was published.");
    }
    if (!Array.isArray(projects) || (expectedPostCount && projects.length !== expectedPostCount)) {
      throw new Error("The updated projects file changed the number of posts, so nothing was published.");
    }
    return projects;
  }

  function stamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return "" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }

  // ---- what's waiting to be published for a post ----
  function describeChanges(project) {
    const overrides = (loadGalleryOverrides()[project.id] || []).length;
    const hidden = (loadHiddenGallery()[project.id] || []).length;
    const ordered = Array.isArray(loadGalleryOrder()[project.id]) && loadGalleryOrder()[project.id].length > 0;
    return { overrides, hidden, ordered, any: overrides + hidden > 0 || ordered };
  }

  // Publishes this post's new photos, removals and order. onStatus(text) reports progress.
  async function publishPostChanges(project, onStatus) {
    const say = (t) => { if (onStatus) onStatus(t); };
    const pending = loadPendingImages()[project.id];
    const inverse = {};
    if (pending) Object.keys(pending.dataUrls).forEach((p) => { inverse[pending.dataUrls[p]] = p; });

    // Final ordered list: what's visible now (existing paths, in the chosen order,
    // minus removals) followed by newly added photos.
    const visible = getVisibleDataImages(project).map((src) => inverse[src] || src);
    const newOnes = [];
    const finalList = [];
    visible.forEach((src) => {
      if (src.startsWith("data:")) newOnes.push({ dataUrl: src });
      else finalList.push(src);
    });
    (loadGalleryOverrides()[project.id] || []).forEach((dataUrl) => newOnes.push({ dataUrl }));

    const uploaded = {};
    const base = stamp();
    let n = 0;
    for (const item of newOnes) {
      n += 1;
      const path = "images/pool/" + project.id + "-" + base + "-" + n + ".jpg";
      say("Uploading photo " + n + " of " + newOnes.length + "…");
      await putFile(path, dataUrlToBase64(item.dataUrl), "Add photo to " + project.id + " (published from the site)");
      uploaded[path] = item.dataUrl;
      finalList.push(path);
    }

    say("Updating the post…");
    const expected = typeof PROJECTS !== "undefined" ? PROJECTS.length : 0;
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const file = await getFile(PROJECTS_PATH);
        const updated = setImagesInSource(file.text, project.id, finalList);
        assertValid(updated, expected);
        await putFile(
          PROJECTS_PATH,
          textToBase64(updated),
          "Update photos for " + project.id + " (published from the site)",
          file.sha
        );
        lastErr = null;
        break;
      } catch (e) {
        lastErr = e;
        if (e.status !== 409 && e.status !== 422) break; // only retry edit conflicts
      }
    }
    if (lastErr) throw lastErr;

    // Keep showing the result locally until the site finishes deploying.
    savePendingImages(project.id, { paths: finalList, dataUrls: uploaded, at: Date.now() });
    const overrides = loadGalleryOverrides();
    delete overrides[project.id];
    saveGalleryOverrides(overrides);
    unhideGalleryImages(project.id);
    saveGalleryOrder(project.id, null);
    return { photos: newOnes.length, total: finalList.length };
  }

  // ---- setup dialog ----
  function ensureDialog() {
    let dlg = document.getElementById("publish-dialog");
    if (dlg) return dlg;
    dlg = document.createElement("dialog");
    dlg.id = "publish-dialog";
    dlg.className = "dialog";
    dlg.innerHTML =
      '<form class="dialog-form" method="dialog" id="publish-form">' +
      "<h3>Publishing setup</h3>" +
      '<p class="section-hint">Lets this page publish photo changes straight to your site. The token stays in this browser only. ' +
      'Create a <strong>fine-grained</strong> token at GitHub → Settings → Developer settings → Personal access tokens, ' +
      'limited to <strong>only this repository</strong> with <strong>Contents: Read and write</strong>, and a short expiry.</p>' +
      '<label for="publish-token">GitHub token</label>' +
      '<input id="publish-token" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_…">' +
      '<label for="publish-repo">Repository</label>' +
      '<input id="publish-repo" type="text" autocomplete="off">' +
      '<label for="publish-branch">Branch</label>' +
      '<input id="publish-branch" type="text" autocomplete="off">' +
      '<p id="publish-status" class="section-hint"></p>' +
      '<div class="dialog-actions">' +
      '<button type="button" class="btn-secondary" id="publish-forget">Forget token</button>' +
      '<button type="button" class="btn-secondary" id="publish-test">Test</button>' +
      '<button type="button" class="btn-secondary" data-close-dialog>Close</button>' +
      '<button type="submit" class="btn-primary">Save</button>' +
      "</div></form>";
    document.body.appendChild(dlg);

    const $ = (id) => dlg.querySelector("#" + id);
    const status = (t) => { $("publish-status").textContent = t; };
    dlg.querySelector("[data-close-dialog]").addEventListener("click", () => dlg.close());
    $("publish-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const tok = $("publish-token").value.trim();
      if (tok) store(TOKEN_KEY, tok);
      store(REPO_KEY, $("publish-repo").value.trim() || DEFAULT_REPO);
      store(BRANCH_KEY, $("publish-branch").value.trim() || DEFAULT_BRANCH);
      $("publish-token").value = "";
      status("Saved." + (getToken() ? " Token is stored in this browser." : " No token yet."));
    });
    $("publish-forget").addEventListener("click", () => {
      store(TOKEN_KEY, "");
      status("Token removed from this browser.");
    });
    $("publish-test").addEventListener("click", async () => {
      const tok = $("publish-token").value.trim();
      if (tok) store(TOKEN_KEY, tok);
      store(REPO_KEY, $("publish-repo").value.trim() || DEFAULT_REPO);
      store(BRANCH_KEY, $("publish-branch").value.trim() || DEFAULT_BRANCH);
      $("publish-token").value = "";
      status("Testing…");
      try {
        const repo = await gh("/repos/" + getRepo());
        const can = repo.permissions && repo.permissions.push;
        status(can ? "Connected to " + repo.full_name + " — this token can publish." : "Connected to " + repo.full_name + ", but this token can't write. It needs Contents: Read and write.");
      } catch (e) {
        status(e.message);
      }
    });
    return dlg;
  }

  function openPublishSetup() {
    const dlg = ensureDialog();
    dlg.querySelector("#publish-token").value = "";
    dlg.querySelector("#publish-repo").value = getRepo();
    dlg.querySelector("#publish-branch").value = getBranch();
    dlg.querySelector("#publish-status").textContent = getToken()
      ? "A token is saved in this browser. Paste a new one to replace it."
      : "No token saved yet.";
    dlg.showModal();
  }

  // ---- log in / log out ----
  // GitHub Pages has no server, so the GitHub key is the login: it's checked with GitHub, and only a key that
  // can write to this site's repository turns on the editing tools. Nothing is stored anywhere but this browser.
  function ensureLogin() {
    let dlg = document.getElementById("login-dialog");
    if (dlg) return dlg;
    dlg = document.createElement("dialog");
    dlg.id = "login-dialog";
    dlg.className = "dialog";
    dlg.innerHTML =
      '<form class="dialog-form" method="dialog" id="login-form">' +
      "<h3>Log in</h3>" +
      '<p class="section-hint">Paste your GitHub access key. It is checked with GitHub — only a key that can change this site logs you in. ' +
      "It stays in this browser and is only ever sent to GitHub.</p>" +
      '<label for="login-token">GitHub access key</label>' +
      '<input id="login-token" type="password" autocomplete="current-password" spellcheck="false" placeholder="github_pat_…">' +
      '<p class="section-hint">No key yet? <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Create one on GitHub</a> — ' +
      "choose <strong>Only select repositories</strong> → <strong>" + DEFAULT_REPO.split("/")[1] + "</strong>, set <strong>Contents</strong> to <strong>Read and write</strong>, and pick an expiry.</p>" +
      '<p id="login-status" class="section-hint" role="status"></p>' +
      '<div class="dialog-actions">' +
      '<button type="button" class="btn-secondary" data-close-dialog>Cancel</button>' +
      '<button type="submit" class="btn-primary" id="login-go">Log in</button>' +
      "</div></form>";
    document.body.appendChild(dlg);
    const $ = (id) => dlg.querySelector("#" + id);
    dlg.querySelector("[data-close-dialog]").addEventListener("click", () => dlg.close());
    $("login-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const tok = $("login-token").value.trim();
      if (!tok) { $("login-status").textContent = "Paste your key first."; return; }
      $("login-status").textContent = "Checking with GitHub…";
      $("login-go").disabled = true;
      try {
        const res = await fetch("https://api.github.com/repos/" + getRepo(), {
          headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" },
        });
        if (res.status === 401) throw new Error("GitHub didn't accept that key — check it was copied in full, and hasn't expired.");
        if (!res.ok) throw new Error("This key can't see " + getRepo() + " — when creating it, choose that repository.");
        const repo = await res.json();
        if (!(repo.permissions && repo.permissions.push)) throw new Error("This key can only read the site. It needs Contents: Read and write.");
        store(TOKEN_KEY, tok);
        store("portfolio.owner", "1");
        $("login-status").textContent = "Logged in.";
        location.href = location.pathname + location.search.replace(/([?&])owner=1&?/, "$1").replace(/[?&]$/, "") + location.hash;
      } catch (err) {
        $("login-status").textContent = err.message || "Couldn't reach GitHub — check your connection.";
      } finally {
        $("login-go").disabled = false;
      }
    });
    return dlg;
  }
  function openLogin() {
    if (document.documentElement.classList.contains("owner")) {
      if (!confirm("Log out? The editing tools switch off and your key is forgotten on this browser.")) return;
      store("portfolio.owner", "");
      store(TOKEN_KEY, "");
      location.reload();
      return;
    }
    const dlg = ensureLogin();
    dlg.querySelector("#login-token").value = "";
    dlg.querySelector("#login-status").textContent = "";
    dlg.showModal();
    dlg.querySelector("#login-token").focus();
  }
  window.openLogin = openLogin;
  document.addEventListener("DOMContentLoaded", () => {
    const link = document.getElementById("login-link");
    const owner = document.documentElement.classList.contains("owner");
    if (link) {
      link.textContent = owner ? "Log out" : "Log in";
      link.addEventListener("click", (e) => { e.preventDefault(); openLogin(); });
    }
    // The old ?owner=1 address now opens the log-in box.
    if (!owner && new URLSearchParams(location.search).get("owner") === "1") openLogin();
  });

  // ---- publishing an edited post ----
  // Finds the post's { ... } in data/projects.js (by its id), merges the edited fields in, and writes it back.
  function findPostBlock(text, postId) {
    const idIdx = text.indexOf('"id": ' + JSON.stringify(postId));
    if (idIdx === -1) throw new Error("Couldn't find this post in data/projects.js.");
    const start = text.lastIndexOf("{", idIdx);
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true;
      else if (ch === "{") depth++;
      else if (ch === "}") { depth--; if (depth === 0) return { start, end: i + 1 }; }
    }
    throw new Error("Couldn't read this post's entry in data/projects.js.");
  }
  const OPTIONAL = ["excerpt", "stealDetails", "supportDetails"];
  async function publishPostEdit(postId, fields) {
    const file = await getFile(PROJECTS_PATH);
    const text = file.text;
    const before = new Function(text + "\n;return PROJECTS;")().length;
    const { start, end } = findPostBlock(text, postId);
    const current = new Function("return (" + text.slice(start, end) + ");")();
    const merged = { ...current, ...fields, id: current.id };
    for (const k of OPTIONAL) if (!merged[k]) delete merged[k];
    // Keep the file's layout: two-space indent inside the PROJECTS array.
    const lineStart = text.lastIndexOf("\n", start) + 1;
    const indent = text.slice(lineStart, start).match(/^\s*/)[0];
    const nl = text.includes("\r\n") ? "\r\n" : "\n";
    const block = JSON.stringify(merged, null, 2).split("\n").join(nl + indent);
    const next = text.slice(0, start) + block + text.slice(end);
    assertValid(next, before);
    await putFile(PROJECTS_PATH, textToBase64(next), "Edit post: " + (merged.title || postId), file.sha);
    return merged;
  }
  window.publishPostEdit = publishPostEdit;

  // ---- publishing a new post ----
  // Adds it at the top of the PROJECTS list with a readable id made from its title (e.g. "my-new-post").
  async function publishNewPost(post) {
    const file = await getFile(PROJECTS_PATH);
    const text = file.text;
    const existing = new Function(text + "\n;return PROJECTS;")();
    const base = String(post.title || "post").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "post";
    let id = base, n = 2;
    while (existing.some((p) => String(p.id) === id)) id = base + "-" + n++;
    const entry = {
      id, title: post.title, categories: post.categories || [], date: post.date || "", description: post.description || "",
      link: post.link || "", image: "", images: [], location: post.location || "", place: post.place || "", featured: !!post.featured,
    };
    for (const k of OPTIONAL) if (post[k]) entry[k] = post[k];
    const nl = text.includes("\r\n") ? "\r\n" : "\n";
    const marker = "const PROJECTS = [" + nl;
    const at = text.indexOf(marker);
    if (at === -1) throw new Error("Couldn't find the list of posts in data/projects.js.");
    const block = "  " + JSON.stringify(entry, null, 2).split("\n").join(nl + "  ") + "," + nl;
    const next = text.slice(0, at + marker.length) + block + text.slice(at + marker.length);
    assertValid(next, existing.length + 1);
    await putFile(PROJECTS_PATH, textToBase64(next), "New post: " + entry.title, file.sha);
    return entry;
  }
  window.publishNewPost = publishNewPost;

  // Replace a whole text file in the site's repository (e.g. data/featured-order.js).
  async function publishTextFile(path, text, message) {
    let sha;
    try { sha = (await getFile(path)).sha; } catch {}
    await putFile(path, textToBase64(text), message, sha);
  }
  window.publishTextFile = publishTextFile;

  window.publishPostChanges = publishPostChanges;
  window.describePublishChanges = describeChanges;
  window.openPublishSetup = openPublishSetup;
  window.hasPublishToken = () => !!getToken();
  window.__publishInternals = { setImagesInSource, assertValid }; // for testing

  document.addEventListener("DOMContentLoaded", () => {
    const btn = document.getElementById("publish-setup-btn");
    if (btn) btn.addEventListener("click", openPublishSetup);
  });
})();
