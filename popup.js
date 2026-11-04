const $ = (id) => document.getElementById(id);
const DEFAULTS = {
  userName: "You",
  assistantName: "ChatGPT",
  showModel: true,
  frontmatter: true,
};

function setStatus(msg, kind = "") {
  const el = $("status");
  el.textContent = msg;
  el.className = kind;
}

async function readOptions() {
  const s = await chrome.storage.sync.get(DEFAULTS);
  return {
    userName: s.userName || DEFAULTS.userName,
    assistantName: s.assistantName || DEFAULTS.assistantName,
    showModel: s.showModel,
    frontmatter: s.frontmatter,
  };
}

async function exportChat() {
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
  await chrome.storage.sync.set(opts);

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
  const buttons = document.querySelectorAll("button");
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
    const r = await exportChat();
    const url = URL.createObjectURL(
      new Blob([r.markdown], { type: "text/markdown" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = r.filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    setStatus(`Saved ${r.count} messages as ${r.filename}`, "ok");
  }),
);

$("copy").addEventListener("click", () =>
  withButtons(async () => {
    const r = await exportChat();
    await navigator.clipboard.writeText(r.markdown);
    setStatus(`Copied ${r.count} messages.`, "ok");
  }),
);

/* Settings stack overlay */
const settingsPanel = $("settings-panel");
const settingsBackdrop = $("settings-backdrop");
const settingsBack = $("settings-back");

function openSettings() {
  settingsPanel.hidden = false;
  // force reflow then animate in
  requestAnimationFrame(() => {
    settingsPanel.classList.add("open");
  });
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

/* Settings persistence (chrome.storage.sync) */
const SETTING_DEFAULTS = {
  userName: "You",
  assistantName: "ChatGPT",
  showModel: true,
  frontmatter: true,
};

(async () => {
  const s = await chrome.storage.sync.get(SETTING_DEFAULTS);
  $("settings-userName").value = s.userName || SETTING_DEFAULTS.userName;
  $("settings-assistantName").value =
    s.assistantName || SETTING_DEFAULTS.assistantName;
  $("settings-showModel").checked = s.showModel;
  $("settings-frontmatter").checked = s.frontmatter;
})();

function persistSettings() {
  chrome.storage.sync.set({
    userName: $("settings-userName").value.trim() || SETTING_DEFAULTS.userName,
    assistantName:
      $("settings-assistantName").value.trim() ||
      SETTING_DEFAULTS.assistantName,
    showModel: $("settings-showModel").checked,
    frontmatter: $("settings-frontmatter").checked,
  });
}

$("settings-userName").addEventListener("input", persistSettings);
$("settings-assistantName").addEventListener("input", persistSettings);
$("settings-showModel").addEventListener("change", persistSettings);
$("settings-frontmatter").addEventListener("change", persistSettings);
