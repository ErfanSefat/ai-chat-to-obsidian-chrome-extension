/*
 * Runs the export so it survives the popup being closed (or the tab being
 * switched). The popup only starts a job and later reads its state from
 * chrome.storage.session.
 *
 *   job = { id, state: "running" | "done" | "error", tabId, value (0..1),
 *           text, result?, message?, updatedAt }
 */
const KEY = "job";
const store = chrome.storage.session;

async function getJob() {
  return (await store.get(KEY))[KEY] || null;
}

async function putJob(job) {
  try {
    await store.set({ [KEY]: { ...job, updatedAt: Date.now() } });
  } catch (e) {
    // most likely the finished note is too big for session storage
    await store.set({
      [KEY]: {
        id: job.id,
        state: "error",
        message: "The conversation is too large to hand over. Try again.",
        updatedAt: Date.now(),
      },
    });
  }
}

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (!msg) return;
  if (msg.type === "export-start") {
    startExport(msg).then(respond);
    return true; // async response
  }
  if (msg.type === "obsidianize-progress") {
    onProgress(msg, sender);
  }
});

async function onProgress(msg, sender) {
  const job = await getJob();
  if (!job || job.state !== "running") return;
  if (sender.tab && sender.tab.id !== job.tabId) return;
  await putJob({
    ...job,
    text: msg.text || job.text,
    value: Math.max(
      job.value || 0,
      typeof msg.value === "number" ? msg.value : 0,
    ),
  });
}

async function startExport({ tabId, opts }) {
  const current = await getJob();
  if (
    current &&
    current.state === "running" &&
    Date.now() - current.updatedAt < 60000
  ) {
    return { ok: false, error: "An export is already running." };
  }
  const job = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    state: "running",
    tabId,
    value: 0.03,
    text: "Starting…",
  };
  await putJob(job);
  run(job, opts); // not awaited: the popup may close at any time
  return { ok: true };
}

async function run(job, opts) {
  // keep the service worker alive while the page script works
  const ping = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
  try {
    await chrome.scripting.executeScript({
      target: { tabId: job.tabId },
      files: ["content.js"],
    });
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: job.tabId },
      func: (o) => window.__aiChatToObsidian(o),
      args: [opts],
    });
    const out = res && res.result;
    if (!out || out.error)
      throw new Error((out && out.error) || "Export failed.");
    await putJob({
      ...job,
      state: "done",
      value: 1,
      text: "Done",
      result: out,
    });
  } catch (e) {
    await putJob({
      ...job,
      state: "error",
      message: (e && e.message) || "Export failed.",
    });
  } finally {
    clearInterval(ping);
  }
}

// a job that was running when the browser or worker stopped can never finish
chrome.runtime.onStartup.addListener(() => store.remove(KEY));
chrome.runtime.onInstalled.addListener(() => store.remove(KEY));
