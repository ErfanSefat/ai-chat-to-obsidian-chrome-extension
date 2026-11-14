const $ = (id) => document.getElementById(id);
const DEFAULTS = {
  userName: "You",
  assistantName: "",
  showModel: true,
  frontmatter: true,
  theme: "dark",
  showHint: true,
  onConflict: "number",
};

/* Download page of the Obsidian-Chat-View plugin. Add the URL here. */
const PLUGIN_URL = "#";

const TOAST_MS = 10000;

const DB_NAME = "obsidianize";
const STORE = "handles";
const DIR_KEY = "downloadDir";

let toastTimer;

function showToast(msg, kind = "error", sticky = false) {
  const toast = $("toast");
  $("toast-text").textContent = msg;
  toast.className = `toast is-visible is-${kind}`;
  toast.setAttribute("role", kind === "error" ? "alert" : "status");
  toast.setAttribute("aria-hidden", "false");
  document.documentElement.dataset.toast = "on";
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(hideToast, TOAST_MS);
}

function hideToast() {
  clearTimeout(toastTimer);
  const toast = $("toast");
  toast.classList.remove("is-visible");
  toast.setAttribute("aria-hidden", "true");
  delete document.documentElement.dataset.toast;
}

function setDirError(msg) {
  const el = $("settings-dirError");
  el.textContent = msg || "";
  el.hidden = !msg;
}

const storage = {
  async get(defaults) {
    if (globalThis.chrome?.storage?.sync)
      return chrome.storage.sync.get(defaults);
    const saved = JSON.parse(
      localStorage.getItem("obsidianize-settings") || "{}",
    );
    return { ...defaults, ...saved };
  },
  async set(values) {
    if (globalThis.chrome?.storage?.sync)
      return chrome.storage.sync.set(values);
    const saved = JSON.parse(
      localStorage.getItem("obsidianize-settings") || "{}",
    );
    localStorage.setItem(
      "obsidianize-settings",
      JSON.stringify({ ...saved, ...values }),
    );
  },
};

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveDirHandle(handle) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(handle, DIR_KEY);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function loadDirHandle() {
  const db = await openDb();
  const handle = await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(DIR_KEY);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return handle;
}

function renderDirectory(handle) {
  const label = $("settings-dirLabel");
  const btn = $("settings-chooseDir");
  if (handle) {
    label.textContent = handle.name;
    label.title = handle.name;
    btn.textContent = "Change";
  } else {
    label.textContent = "Browser downloads";
    label.title = "";
    btn.textContent = "Choose";
  }
}

function safeName(name) {
  const base = String(name || "chat.md")
    .split(/[/\\]/)
    .pop()
    .replace(/[\u0000-\u001f]/g, "")
    .trim();
  return base || "chat.md";
}

/* Remembers which file each chat (by id, not title) was last saved to. */
const exportIndex = {
  async get() {
    if (globalThis.chrome?.storage?.local) {
      return (await chrome.storage.local.get({ exports: {} })).exports;
    }
    return JSON.parse(localStorage.getItem("obsidianize-exports") || "{}");
  },
  async remember(chatId, entry) {
    const all = await this.get();
    all[chatId] = entry;
    if (globalThis.chrome?.storage?.local) {
      await chrome.storage.local.set({ exports: all });
    } else {
      localStorage.setItem("obsidianize-exports", JSON.stringify(all));
    }
  },
};

async function fileExists(dir, name) {
  try {
    await dir.getFileHandle(name);
    return true;
  } catch (e) {
    if (e && e.name === "NotFoundError") return false;
    throw e;
  }
}

/* First free "Title.md", "Title (2).md", ... */
async function freeName(dir, filename) {
  const name = safeName(filename);
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let i = 1; i < 1000; i++) {
    const candidate = i === 1 ? name : `${stem} (${i})${ext}`;
    if (!(await fileExists(dir, candidate))) return candidate;
  }
  return name;
}

/*
 * Chats are told apart by id. Overwrite mode only reuses the file this exact
 * chat was saved to before; any other chat with the same title gets its own
 * numbered file, so two chats never replace each other.
 */
async function writeMarkdown(dir, r, mode) {
  let name;
  let overwritten = false;
  const known = r.chatId && (await exportIndex.get())[r.chatId];
  if (mode === "overwrite" && known && known.dir === dir.name) {
    name = known.file;
    overwritten = await fileExists(dir, name);
  } else {
    name = await freeName(dir, r.filename);
  }
  const file = await dir.getFileHandle(safeName(name), { create: true });
  const writable = await file.createWritable();
  await writable.write(r.markdown);
  await writable.close();
  if (r.chatId)
    await exportIndex.remember(r.chatId, { file: name, dir: dir.name });
  return { name, overwritten };
}

function downloadMarkdown(filename, markdown) {
  const url = URL.createObjectURL(
    new Blob([markdown], { type: "text/markdown" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = safeName(filename);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function readOptions() {
  const s = await storage.get(DEFAULTS);
  return {
    userName: s.userName || DEFAULTS.userName,
    assistantName: s.assistantName || DEFAULTS.assistantName,
    showModel: s.showModel,
    frontmatter: s.frontmatter,
    onConflict: s.onConflict === "overwrite" ? "overwrite" : "number",
  };
}

async function exportChat() {
  if (!globalThis.chrome?.tabs || !chrome.scripting) {
    throw new Error(
      "Open this from the extension popup on a ChatGPT or Claude tab.",
    );
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let host = "";
  try {
    host = new URL(tab.url).hostname;
  } catch (_) {
    /* no access */
  }
  if (!/(^|\.)(chatgpt\.com|chat\.openai\.com|claude\.ai)$/.test(host)) {
    throw new Error("Open a ChatGPT or Claude conversation first.");
  }

  const opts = await readOptions();
  await storage.set(opts);

  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ["content.js"],
  });
  const [res] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: (o) => window.__aiChatToObsidian(o),
    args: [opts],
  });
  const out = res && res.result;
  if (!out || out.error)
    throw new Error((out && out.error) || "Export failed.");
  return out;
}

const JOB_KEY = "job";
const sessionStore = globalThis.chrome?.storage?.session;
const handled = new Set(); // finished jobs this popup already dealt with
let working = false; // button is showing an export in progress
let pending = null; // finished export waiting for a click to be saved

const readJob = async () =>
  sessionStore ? (await sessionStore.get(JOB_KEY))[JOB_KEY] || null : null;
const clearJob = () => sessionStore && sessionStore.remove(JOB_KEY);

function idle() {
  working = false;
  $("glowBtn").disabled = false;
}

/* Folder permission: only a click may ask for it. Returns the folder, null
   (use a normal download), or "wait" (ask again on the next click). */
async function folderFor(canAsk) {
  const dir = await loadDirHandle();
  if (!dir) return { dir: null, saved: false };
  let perm = await dir.queryPermission({ mode: "readwrite" });
  if (perm !== "granted" && canAsk) {
    perm = await dir.requestPermission({ mode: "readwrite" });
  }
  if (perm === "granted") return { dir, saved: true };
  return { dir: null, saved: true, wait: perm === "prompt" };
}

/* A finished export arrives (right away, or when the popup is reopened). */
async function saveResult(r, id) {
  const btn = $("glowBtn");
  btn.disabled = true;
  if (!working) {
    working = true;
    window.glowFx.start(0.9);
  }
  try {
    const opts = await readOptions();
    const canAsk = !!navigator.userActivation?.isActive;
    const { dir, saved, wait } = await folderFor(canAsk);
    if (wait) {
      // reopened after it finished: the browser wants a click to allow the folder
      pending = { r, id };
      window.glowFx.ready();
      showToast("Export finished. Click the button to save it.", "info", true);
      working = false;
      btn.disabled = false;
      return;
    }
    let message;
    let problem = "";
    if (dir) {
      try {
        const out = await writeMarkdown(dir, r, opts.onConflict);
        message = `${out.overwritten ? "Updated" : "Saved"} ${r.count} messages as ${out.name}`;
      } catch (e) {
        downloadMarkdown(r.filename, r.markdown);
        problem = `Couldn't write to ${dir.name}. Downloaded ${r.filename} instead.`;
      }
    } else {
      downloadMarkdown(r.filename, r.markdown);
      if (saved)
        problem = `Folder access was denied. Downloaded ${r.filename} instead.`;
      else message = `Saved ${r.count} messages as ${r.filename}`;
    }
    await clearJob();
    pending = null;
    if (problem) {
      showToast(problem, "error");
      window.glowFx.error();
    } else {
      showToast(message, "success");
      await window.glowFx.success();
    }
  } catch (e) {
    showToast((e && e.message) || "Export failed.", "error");
    window.glowFx.error();
  } finally {
    if (!pending) idle();
  }
}

/* Show whatever the background job is doing. Safe to call any number of times. */
async function renderJob(job) {
  if (!job) return;
  const btn = $("glowBtn");
  if (job.state === "running") {
    if (Date.now() - job.updatedAt > 60000) {
      await clearJob();
      showToast("The export was interrupted. Please try again.", "error");
      window.glowFx.error();
      idle();
      return;
    }
    btn.disabled = true;
    if (!working) {
      working = true;
      window.glowFx.start(job.value || 0.05);
    }
    window.glowFx.progress(job.value || 0);
    showToast(`${job.text} It keeps running if you close this.`, "info", true);
    return;
  }
  if (handled.has(job.id)) return;
  handled.add(job.id);
  if (job.state === "error") {
    await clearJob();
    showToast(job.message || "Export failed.", "error");
    window.glowFx.error();
    idle();
  } else if (job.state === "done") {
    await saveResult(job.result, job.id);
  }
}

globalThis.chrome?.storage?.onChanged?.addListener((changes, area) => {
  if (area === "session" && changes[JOB_KEY] && changes[JOB_KEY].newValue) {
    renderJob(changes[JOB_KEY].newValue);
  }
});

async function startExport() {
  if (!globalThis.chrome?.tabs || !chrome.scripting) {
    throw new Error(
      "Open this from the extension popup on a ChatGPT or Claude tab.",
    );
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let host = "";
  try {
    host = new URL(tab.url).hostname;
  } catch (_) {
    /* no access */
  }
  if (!/(^|\.)(chatgpt\.com|chat\.openai\.com|claude\.ai)$/.test(host)) {
    throw new Error("Open a ChatGPT or Claude conversation first.");
  }
  const opts = await readOptions();
  await storage.set(opts);
  // ask for the folder now, while the click counts as a user gesture
  await folderFor(true);
  const res = await chrome.runtime.sendMessage({
    type: "export-start",
    tabId: tab.id,
    opts,
  });
  if (!res || !res.ok)
    throw new Error((res && res.error) || "Couldn't start the export.");
}

$("glowBtn").addEventListener("click", async () => {
  const btn = $("glowBtn");
  if (pending) {
    const { r, id } = pending;
    pending = null;
    await saveResult(r, id);
    return;
  }
  btn.disabled = true;
  hideToast();
  try {
    await startExport();
    if (!working) {
      working = true;
      window.glowFx.start();
    }
  } catch (e) {
    showToast((e && e.message) || "Export failed.", "error");
    window.glowFx.error();
    idle();
  }
});

/* reopening the popup picks the export up where it is */
readJob().then(renderJob);

const settingsPanel = $("settings-panel");
const settingsBackdrop = $("settings-backdrop");
const settingsBack = $("settings-back");

function openSettings() {
  settingsPanel.hidden = false;
  requestAnimationFrame(() => {
    settingsPanel.classList.add("open");
  });
  settingsBack.focus();
}

function closeSettings() {
  settingsPanel.classList.remove("open");
  settingsPanel.addEventListener(
    "transitionend",
    () => {
      settingsPanel.hidden = true;
    },
    { once: true },
  );
}

$("settings").addEventListener("click", openSettings);
settingsBackdrop.addEventListener("click", closeSettings);
settingsBack.addEventListener("click", closeSettings);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !settingsPanel.hidden) closeSettings();
});

function applyTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  $("settings-darkMode").checked = next === "dark";
  try {
    localStorage.setItem("theme", next);
  } catch (_) {
    /* private mode */
  }
  return next;
}

function applyHint(show) {
  const visible = show !== false;
  if (visible) delete document.documentElement.dataset.hint;
  else document.documentElement.dataset.hint = "off";
  $("settings-showHint").checked = visible;
  try {
    localStorage.setItem("showHint", String(visible));
  } catch (_) {
    /* private mode */
  }
}

document.querySelectorAll(".plugin-link").forEach((a) => {
  a.href = PLUGIN_URL;
});

$("settings-chooseDir").addEventListener("click", async () => {
  setDirError("");
  if (typeof showDirectoryPicker !== "function") {
    setDirError("This browser can't pick a save folder.");
    return;
  }
  try {
    const handle = await showDirectoryPicker({
      id: "markdown-save",
      mode: "readwrite",
    });
    await saveDirHandle(handle);
    renderDirectory(handle);
  } catch (e) {
    if (e && e.name === "AbortError") return;
    setDirError(e.message || "Couldn't choose a folder.");
  }
});

(async () => {
  const s = await storage.get(DEFAULTS);
  applyTheme(s.theme || DEFAULTS.theme);
  applyHint(s.showHint);
  $("settings-userName").value = s.userName || DEFAULTS.userName;
  $("settings-assistantName").value = s.assistantName || DEFAULTS.assistantName;
  $("settings-showModel").checked = s.showModel;
  $("settings-frontmatter").checked = s.frontmatter;
  $("settings-onConflict").value =
    s.onConflict === "overwrite" ? "overwrite" : "number";
  try {
    renderDirectory(await loadDirHandle());
  } catch (_) {
    renderDirectory(null);
  }
})();

function persistSettings() {
  storage.set({
    userName: $("settings-userName").value.trim() || DEFAULTS.userName,
    assistantName:
      $("settings-assistantName").value.trim() || DEFAULTS.assistantName,
    showModel: $("settings-showModel").checked,
    frontmatter: $("settings-frontmatter").checked,
    onConflict: $("settings-onConflict").value,
    theme: document.documentElement.dataset.theme || "dark",
    showHint: $("settings-showHint").checked,
  });
}

$("settings-userName").addEventListener("input", persistSettings);
$("settings-assistantName").addEventListener("input", persistSettings);
$("settings-showModel").addEventListener("change", persistSettings);
$("settings-frontmatter").addEventListener("change", persistSettings);
$("settings-onConflict").addEventListener("change", persistSettings);
$("settings-darkMode").addEventListener("change", (event) => {
  applyTheme(event.target.checked ? "dark" : "light");
  persistSettings();
});
$("settings-showHint").addEventListener("change", (event) => {
  applyHint(event.target.checked);
  persistSettings();
});
