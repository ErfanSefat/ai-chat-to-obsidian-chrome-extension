const $ = (id) => document.getElementById(id);
const DEFAULTS = {
  userName: "You",
  assistantName: "ChatGPT",
  showModel: true,
  frontmatter: true,
  theme: "dark",
};

const DB_NAME = "obsidianize";
const STORE = "handles";
const DIR_KEY = "downloadDir";

function setStatus(msg, kind = "") {
  const el = $("status");
  el.textContent = msg;
  el.className = kind;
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

async function writeMarkdown(handle, filename, markdown) {
  const file = await handle.getFileHandle(safeName(filename), { create: true });
  const writable = await file.createWritable();
  await writable.write(markdown);
  await writable.close();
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
  };
}

async function exportChat() {
  if (!globalThis.chrome?.tabs || !chrome.scripting) {
    throw new Error("Open this from the extension popup on a ChatGPT tab.");
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let host = "";
  try {
    host = new URL(tab.url).hostname;
  } catch (_) {
    /* no access */
  }
  if (!/(^|\.)chatgpt\.com$|(^|\.)chat\.openai\.com$/.test(host)) {
    throw new Error("Open a ChatGPT conversation first.");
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

async function withButtons(fn) {
  const buttons = [$("glowBtn"), $("copy")];
  buttons.forEach((b) => (b.disabled = true));
  setStatus("Reading the conversation…");
  try {
    await fn();
  } catch (e) {
    setStatus(e.message, "err");
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}

$("glowBtn").addEventListener("click", () =>
  withButtons(async () => {
    const savedDir = await loadDirHandle();
    let dir = null;
    if (savedDir) {
      let perm = await savedDir.queryPermission({ mode: "readwrite" });
      if (perm !== "granted") {
        perm = await savedDir.requestPermission({ mode: "readwrite" });
      }
      if (perm === "granted") dir = savedDir;
    }
    const r = await exportChat();
    if (dir) {
      try {
        await writeMarkdown(dir, r.filename, r.markdown);
        setStatus(`Saved ${r.count} messages to ${dir.name}`, "ok");
        return;
      } catch (e) {
        downloadMarkdown(r.filename, r.markdown);
        throw new Error(
          `Couldn't write to ${dir.name}. Downloaded ${r.filename} instead.`,
        );
      }
    }
    downloadMarkdown(r.filename, r.markdown);
    const where = savedDir
      ? `${r.filename} (folder access was denied)`
      : r.filename;
    setStatus(`Saved ${r.count} messages as ${where}`, savedDir ? "err" : "ok");
  }),
);

$("copy").addEventListener("click", () =>
  withButtons(async () => {
    const r = await exportChat();
    await navigator.clipboard.writeText(r.markdown);
    setStatus(`Copied ${r.count} messages.`, "ok");
  }),
);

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
  const dark = next === "dark";
  const btn = $("theme");
  btn.setAttribute("aria-pressed", dark ? "true" : "false");
  btn.setAttribute(
    "aria-label",
    dark ? "Switch to light mode" : "Switch to dark mode",
  );
  try {
    localStorage.setItem("theme", next);
  } catch (_) {
    /* private mode */
  }
  return next;
}

applyTheme(document.documentElement.dataset.theme || "dark");

$("theme").addEventListener("click", async () => {
  const next =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  await storage.set({ theme: next });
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
  $("settings-userName").value = s.userName || DEFAULTS.userName;
  $("settings-assistantName").value = s.assistantName || DEFAULTS.assistantName;
  $("settings-showModel").checked = s.showModel;
  $("settings-frontmatter").checked = s.frontmatter;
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
    theme: document.documentElement.dataset.theme || "dark",
  });
}

$("settings-userName").addEventListener("input", persistSettings);
$("settings-assistantName").addEventListener("input", persistSettings);
$("settings-showModel").addEventListener("change", persistSettings);
$("settings-frontmatter").addEventListener("change", persistSettings);
