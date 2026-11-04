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

function readOptions() {
  return {
    userName: $("userName").value.trim() || DEFAULTS.userName,
    assistantName: $("assistantName").value.trim() || DEFAULTS.assistantName,
    showModel: $("showModel").checked,
    frontmatter: $("frontmatter").checked,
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

  const opts = readOptions();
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

$("download").addEventListener("click", () =>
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

(async () => {
  const s = await chrome.storage.sync.get(DEFAULTS);
  $("userName").value = s.userName;
  $("assistantName").value = s.assistantName;
  $("showModel").checked = s.showModel;
  $("frontmatter").checked = s.frontmatter;
})();
