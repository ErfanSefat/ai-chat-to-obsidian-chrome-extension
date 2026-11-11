/*
 * Injected on demand by the popup. Reads the conversation from the page,
 * converts each message to Markdown and wraps everything in a ```chat block
 * for the Obsidian "Chat View" plugin (https://github.com/adifyr/obsidian-chat-view).
 *
 * Chat View syntax used:
 *   > Name                     right-aligns that speaker
 *   {{header|body|subtext}}    one message; the body may span lines and is rendered as Markdown
 *   \|                         a literal pipe inside a message
 */
(() => {
  const SKIP = new Set([
    "BUTTON",
    "SVG",
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "TEXTAREA",
    "INPUT",
    "SELECT",
  ]);
  const BLOCK = new Set([
    "P",
    "DIV",
    "UL",
    "OL",
    "LI",
    "PRE",
    "BLOCKQUOTE",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "TABLE",
    "HR",
    "SECTION",
    "ARTICLE",
    "FIGURE",
  ]);
  const BLOCK_SEL = "p,div,ul,ol,pre,blockquote,h1,h2,h3,h4,h5,h6,table,hr";

  const tag = (n) => (n.tagName || "").toUpperCase();
  const isEl = (n) => n.nodeType === 1;
  const skip = (el) =>
    SKIP.has(tag(el)) ||
    el.hasAttribute("hidden") ||
    el.classList.contains("sr-only");

  // ---------- helpers ----------

  function texOf(el) {
    const a = el.querySelector('annotation[encoding="application/x-tex"]');
    return (a ? a.textContent : el.textContent).trim();
  }

  // Escape characters that Obsidian would otherwise treat as syntax in plain text.
  function esc(s) {
    return s
      .replace(/\\/g, "\\\\")
      .replace(/[*`<$]/g, "\\$&")
      .replace(/\[\[/g, "\\[\\[")
      .replace(/\]\]/g, "\\]\\]")
      .replace(/#(?=\w)/g, "\\#")
      .replace(/==/g, "=\\=")
      .replace(/%%/g, "%\\%")
      .replace(/(^|[\s(])_/g, "$1\\_")
      .replace(/_(?=[\s).,;:!?]|$)/g, "\\_");
  }

  function fence(text, lang) {
    const runs = text.match(/`+/g) || [];
    const n = Math.max(3, ...runs.map((r) => r.length + 1));
    const f = "`".repeat(n);
    return `${f}${lang}\n${text}\n${f}`;
  }

  function inlineCode(t) {
    t = t.replace(/\n/g, " ");
    const runs = t.match(/`+/g) || [];
    const n = runs.length ? Math.max(...runs.map((r) => r.length)) + 1 : 1;
    const f = "`".repeat(n);
    const pad = t.startsWith("`") || t.endsWith("`") ? " " : "";
    return f + pad + t + pad + f;
  }

  // ---------- HTML -> Markdown ----------

  function isBlock(el) {
    if (el.classList.contains("katex-display")) return true;
    if (BLOCK.has(tag(el))) return true;
    return (
      tag(el) === "SPAN" &&
      !el.classList.contains("katex") &&
      !!el.querySelector(BLOCK_SEL)
    );
  }

  function inlineChildren(el) {
    let out = "";
    for (const c of el.childNodes) out += inl(c);
    return out;
  }

  function wrap(el, mark) {
    const inner = inlineChildren(el);
    if (!inner.trim()) return inner;
    const lead = inner.match(/^\s*/)[0];
    const trail = inner.match(/\s*$/)[0];
    return lead + mark + inner.trim() + mark + trail;
  }

  function inl(n) {
    if (n.nodeType === 3) return esc(n.nodeValue.replace(/\s+/g, " "));
    if (!isEl(n) || skip(n)) return "";
    if (n.classList.contains("katex-display"))
      return "\n\n$$\n" + texOf(n) + "\n$$\n\n";
    if (n.classList.contains("katex")) return "$" + texOf(n) + "$";
    switch (tag(n)) {
      case "BR":
        return "\n";
      case "STRONG":
      case "B":
        return wrap(n, "**");
      case "EM":
      case "I":
        return wrap(n, "*");
      case "DEL":
      case "S":
        return wrap(n, "~~");
      case "CODE":
        return inlineCode(n.textContent);
      case "IMG":
        return "*[image]*";
      case "A": {
        const text = inlineChildren(n).trim();
        if (!text) return "";
        const href = n.href || "";
        if (!/^https?:/i.test(href)) return text;
        const safe = href
          .replace(/ /g, "%20")
          .replace(/\(/g, "%28")
          .replace(/\)/g, "%29");
        return `[${text}](${safe})`;
      }
      default:
        return inlineChildren(n);
    }
  }

  function container(el, inLi = false) {
    const parts = [];
    let run = "";
    const flush = () => {
      const t = run.trim();
      if (t) parts.push({ t, list: false });
      run = "";
    };
    for (const child of el.childNodes) {
      if (isEl(child) && !skip(child) && isBlock(child)) {
        flush();
        const t = block(child);
        if (t)
          parts.push({ t, list: tag(child) === "UL" || tag(child) === "OL" });
      } else {
        run += inl(child);
      }
    }
    flush();
    // Keep nested lists tight against their parent item.
    return parts
      .map((p, i) => (i === 0 ? p.t : (inLi && p.list ? "\n" : "\n\n") + p.t))
      .join("");
  }

  function list(el, ordered) {
    let n = parseInt(el.getAttribute("start"), 10) || 1;
    const items = [];
    for (const li of el.children) {
      if (tag(li) !== "LI") continue;
      const marker = ordered ? `${n++}. ` : "- ";
      const indent = " ".repeat(marker.length);
      const body = container(li, true).split("\n");
      items.push(
        marker +
          body.map((l, i) => (i === 0 || !l ? l : indent + l)).join("\n"),
      );
    }
    return items.join("\n");
  }

  function pre(el) {
    const code = el.querySelector("code");
    const text = (code || el).textContent.replace(/\n$/, "");
    const m = ((code && code.className) || "").match(/language-(\S+)/);
    let lang = m ? m[1] : "";
    if (lang === "plaintext" || lang === "text") lang = "";
    return fence(text, lang);
  }

  function table(el) {
    const rows = [...el.querySelectorAll("tr")].map((tr) =>
      [...tr.children]
        .filter((c) => /^(TH|TD)$/.test(tag(c)))
        .map((c) =>
          inlineChildren(c)
            .replace(/\s*\n\s*/g, " ")
            .trim()
            .replace(/\|/g, "&#124;"),
        ),
    );
    if (!rows.length) return "";
    const w = Math.max(...rows.map((r) => r.length));
    const line = (r) => {
      while (r.length < w) r.push("");
      return "| " + r.join(" | ") + " |";
    };
    return [
      line(rows[0]),
      "| " + Array(w).fill("---").join(" | ") + " |",
      ...rows.slice(1).map(line),
    ].join("\n");
  }

  function block(el) {
    if (el.classList.contains("katex-display"))
      return "$$\n" + texOf(el) + "\n$$";
    const t = tag(el);
    switch (t) {
      case "P":
        return inlineChildren(el).trim();
      case "H1":
      case "H2":
      case "H3":
      case "H4":
      case "H5":
      case "H6":
        return (
          "#".repeat(+t[1]) +
          " " +
          inlineChildren(el)
            .replace(/\s*\n\s*/g, " ")
            .trim()
        );
      case "UL":
        return list(el, false);
      case "OL":
        return list(el, true);
      case "PRE":
        return pre(el);
      case "BLOCKQUOTE":
        return container(el)
          .split("\n")
          .map((l) => (l ? "> " + l : ">"))
          .join("\n");
      case "TABLE":
        return table(el);
      case "HR":
        return "---";
      default:
        return container(el);
    }
  }

  // ---------- reading the conversation ----------
  //
  // ChatGPT is a single-page app: when you open another chat, parts of the
  // previous conversation can linger in the DOM (hidden, or still being
  // swapped out). So we only read nodes that are really on screen, make sure
  // they belong to one conversation, and wait for the page to settle first.

  const USER_SEL = "[data-user-message-bubble='true']";
  const BOT_SEL = "[data-markdown-text-style='assistant-message']";
  const BOT_FALLBACK_SEL = "[data-message-author-role='assistant'] .markdown";
  const TURN_SEL = "article, [data-testid^='conversation-turn']";

  function isVisible(el) {
    if (el.closest("[hidden], [inert]")) return false;
    if (typeof el.checkVisibility === "function") {
      return el.checkVisibility({ visibilityProperty: true });
    }
    return el.getClientRects().length > 0;
  }

  function candidates() {
    let bots = [...document.querySelectorAll(BOT_SEL)];
    if (!bots.length) bots = [...document.querySelectorAll(BOT_FALLBACK_SEL)];
    const users = [...document.querySelectorAll(USER_SEL)];
    return [
      ...users.map((el) => ({ role: "user", el })),
      ...bots.map((el) => ({ role: "assistant", el })),
    ].filter((m) => isVisible(m.el));
  }

  // If two different containers hold messages, keep the one the person is
  // actually looking at (most messages inside / near the viewport).
  function pickThread(list) {
    const groups = new Map();
    for (const m of list) {
      const turn = m.el.closest(TURN_SEL);
      const key = (turn && turn.parentElement) || document.body;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(m);
    }
    if (groups.size <= 1) return list;
    const vh = window.innerHeight;
    let best = null;
    let bestScore = -1;
    for (const items of groups.values()) {
      const score = items.filter((m) => {
        const r = m.el.getBoundingClientRect();
        return r.bottom > -vh && r.top < vh * 2;
      }).length;
      if (score >= bestScore) {
        best = items;
        bestScore = score;
      }
    }
    return best;
  }

  function modelOf(el) {
    const holder =
      el.closest("[data-message-model-slug]") ||
      (el.closest(TURN_SEL) || el).querySelector("[data-message-model-slug]");
    return holder ? holder.getAttribute("data-message-model-slug") || "" : "";
  }

  function collect() {
    const picked = pickThread(candidates());
    const seen = new Set();
    const out = [];

    for (const { role, el } of picked) {
      const holder = el.closest("[data-message-id]");
      const id = holder && holder.getAttribute("data-message-id");
      if (id) {
        if (seen.has(id + role)) continue;
        seen.add(id + role);
      }

      let text;
      if (role === "user") {
        const src = el.querySelector(".whitespace-pre-wrap") || el;
        text = (src.innerText || src.textContent || "").trim();
        const imgs = el.querySelectorAll("img").length;
        if (imgs) {
          const marks = Array(imgs).fill("*[image attached]*").join("\n\n");
          text = text ? text + "\n\n" + marks : marks;
        }
      } else {
        text = container(el).trim();
      }
      if (!text) continue;
      out.push({
        role,
        text,
        model: role === "assistant" ? modelOf(el) : "",
        _el: el,
      });
    }

    // Conversation order = document order.
    out.sort((a, b) => {
      const pos = a._el.compareDocumentPosition(b._el);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    });

    return out.map(({ _el, ...rest }) => rest);
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // A cheap fingerprint of what is currently on screen.
  function fingerprint() {
    return pickThread(candidates())
      .map((m) => m.role[0] + m.el.textContent.length)
      .join(",");
  }

  // Wait until the visible messages stop changing (page finished switching chats).
  async function settle(maxMs = 3000) {
    const start = Date.now();
    let prev = fingerprint();
    let stable = 0;
    while (Date.now() - start < maxMs && stable < 3) {
      await sleep(120);
      const now = fingerprint();
      stable = now === prev ? stable + 1 : 0;
      prev = now;
    }
  }

  function isGenerating() {
    return !!document.querySelector(
      "[data-testid='stop-button'], button[aria-label='Stop streaming']",
    );
  }

  // ---------- Chat View output ----------

  // Pipes must be escaped inside a message. A body line that ends in "}}" and
  // contains a pipe would be read as the end of the message (e.g. {{ x | upper }}),
  // so those lines get an invisible zero-width space after the braces.
  function finalizeBody(text) {
    return text
      .replace(/\|/g, "\\|")
      .split("\n")
      .map((l) =>
        l.includes("|") && /\}\}\s*$/.test(l)
          ? l.replace(/\s*$/, "") + "\u200b"
          : l,
      )
      .join("\n");
  }

  const cleanName = (s, fallback) =>
    (s || "").replace(/[|,{}\n]/g, " ").trim() || fallback;

  function buildChat(msgs, opts) {
    const user = cleanName(opts.userName, "You");
    const bot = cleanName(opts.assistantName, "ChatGPT");
    const lines = ["> " + user, ""];
    let prev = "";
    for (const m of msgs) {
      const name = m.role === "user" ? user : bot;
      const header = name === prev ? "" : name; // empty header = continuation bubble
      prev = name;
      const sub = m.role === "assistant" && opts.showModel ? m.model : "";
      const body = finalizeBody(m.text);
      lines.push(
        body.includes("\n")
          ? `{{${header}|\n\n${body}\n\n|${sub}}}`
          : `{{${header}|${body}|${sub}}}`,
      );
      lines.push("");
    }
    const inner = lines.join("\n").trimEnd();
    // Outer fence must be longer than any backtick run inside (code blocks in replies).
    const runs = inner.match(/`+/g) || [];
    const f = "`".repeat(Math.max(3, ...runs.map((r) => r.length + 1)));
    return `${f}chat\n${inner}\n${f}\n`;
  }

  window.__aiChatToObsidian = async function (opts) {
    if (isGenerating()) {
      return { error: "ChatGPT is still replying. Wait for it to finish." };
    }
    await settle();
    const msgs = collect();
    if (!msgs.length) {
      return { error: "No messages found. Open a conversation and try again." };
    }
    let title = document.title.replace(/\s*[-|–]\s*ChatGPT\s*$/i, "").trim();
    if (!title || /^ChatGPT$/i.test(title)) title = "ChatGPT conversation";
    const chatId = (location.pathname.match(/\/c\/([\w-]+)/) || [])[1] || "";
    let md = "";
    if (opts.frontmatter) {
      md +=
        "---\n" +
        `title: "${title.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"\n` +
        `source: ${location.origin}${location.pathname}\n` +
        (chatId ? `chat_id: ${chatId}\n` : "") +
        `exported: ${new Date().toISOString().slice(0, 10)}\n` +
        "tags:\n  - chatgpt\n" +
        "---\n\n";
    }
    md += `# ${title}\n\n` + buildChat(msgs, opts);
    const filename =
      title
        .replace(/[\\/:*?"<>|#^\[\]]/g, "-")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 100) + ".md";
    return { markdown: md, filename, count: msgs.length, chatId };
  };
})();
