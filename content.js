/*
 * Injected on demand by the popup. Reads the conversation from the page,
 * converts each message to Markdown and wraps everything in a ```chat block
 * for the Obsidian "Chat View" plugin (https://github.com/adifyr/obsidian-chat-view).
 * Works on ChatGPT (chatgpt.com) and Claude (claude.ai).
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
    el.classList.contains("sr-only") ||
    el.hasAttribute("data-footnote-backref");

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
        // same-page anchors (footnote refs, etc.) are just text
        if ((n.getAttribute("href") || "").startsWith("#")) return text;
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

  // ---------- which site are we on ----------

  const SITES = {
    chatgpt: {
      key: "chatgpt",
      name: "ChatGPT",
      user: "[data-user-message-bubble='true']",
      userText: ".whitespace-pre-wrap",
      bot: ["[data-markdown-text-style='assistant-message']"],
      botFallback: ["[data-message-author-role='assistant'] .markdown"],
      turn: "article, [data-testid^='conversation-turn']",
      // ChatGPT has used <article> and <section> for a turn; match either.
      // Newest layout: a virtual list of turns keyed by data-turn-key. Older
      // layouts used conversation-turn-N / data-turn-id / data-turn.
      row: "[data-turn-key], [data-testid^='conversation-turn'], [data-turn-id], [data-turn]",
      // ChatGPT keeps several chats mounted and hides all but the open one.
      scroller: "[data-mcp-app-scroll-host], .thread-scroll-container",
      generating:
        "[data-testid='stop-button'], button[aria-label='Stop streaming']",
      idPath: /\/c\/([\w-]+)/,
    },
    claude: {
      key: "claude",
      name: "Claude",
      user: "[data-testid='user-message']",
      userText: "",
      // One assistant message; its text lives in one or more .standard-markdown blocks.
      bot: ["[data-testid='assistant-message']"],
      botText: ".standard-markdown",
      botFallback: [".font-claude-response", ".font-claude-message"],
      turn: "[data-testid='transcript-row']",
      scroller: "[data-autoscroll-container='true']",
      row: "[data-testid='transcript-row']",
      generating:
        "[data-is-streaming='true'], button[aria-label='Stop response']",
      idPath: /\/chat\/([\w-]+)/,
    },
  };
  const SITE = /(^|\.)claude\.ai$/.test(location.hostname)
    ? SITES.claude
    : SITES.chatgpt;

  // ---------- reading the conversation ----------
  //
  // ChatGPT is a single-page app: when you open another chat, parts of the
  // previous conversation can linger in the DOM (hidden, or still being
  // swapped out). So we only read nodes that are really on screen, make sure
  // they belong to one conversation, and wait for the page to settle first.

  const TURN_SEL = SITE.turn;

  function isVisible(el) {
    if (el.closest("[hidden], [inert]")) return false;
    if (typeof el.checkVisibility === "function") {
      return el.checkVisibility({ visibilityProperty: true });
    }
    return el.getClientRects().length > 0;
  }

  // Drop elements nested inside another match (avoids duplicated replies).
  function outermost(els) {
    const set = new Set(els);
    return els.filter((el) => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (set.has(p)) return false;
      }
      return true;
    });
  }

  function firstMatching(selectors) {
    for (const sel of selectors) {
      const found = [...document.querySelectorAll(sel)];
      if (found.length) return found;
    }
    return [];
  }

  function candidates() {
    let bots = firstMatching(SITE.bot);
    if (!bots.length) bots = firstMatching(SITE.botFallback);
    const users = [...document.querySelectorAll(SITE.user)];
    return [
      ...outermost(users).map((el) => ({ role: "user", el })),
      ...outermost(bots).map((el) => ({ role: "assistant", el })),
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

  function readUser(el) {
    const src = (SITE.userText && el.querySelector(SITE.userText)) || el;
    let text = (src.innerText || "").trim() || (src.textContent || "").trim();
    const imgs = el.querySelectorAll("img").length;
    if (imgs) {
      const marks = Array(imgs).fill("*[image attached]*").join("\n\n");
      text = text ? text + "\n\n" + marks : marks;
    }
    return text;
  }

  function readBot(el) {
    if (SITE.botText) {
      const blocks = outermost([...el.querySelectorAll(SITE.botText)]);
      if (blocks.length) {
        return blocks
          .map((b) => container(b).trim())
          .filter(Boolean)
          .join("\n\n");
      }
    }
    return container(el).trim();
  }

  function byDocumentOrder(list) {
    return list.sort((a, b) => {
      const pos = a._el.compareDocumentPosition(b._el);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    });
  }

  function collectVisible() {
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
      const text = role === "user" ? readUser(el) : readBot(el);
      if (!text) continue;
      out.push({
        role,
        text,
        model: role === "assistant" ? modelOf(el) : "",
        _el: el,
      });
    }
    return byDocumentOrder(out).map(({ _el, ...rest }) => rest);
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Long chats take a while: tell the popup how far along we are (0..1).
  let lastProgress = 0;
  function progress(text, value, force) {
    const now = Date.now();
    if (!force && now - lastProgress < 300) return;
    lastProgress = now;
    try {
      chrome.runtime.sendMessage({
        type: "obsidianize-progress",
        text,
        value,
      });
    } catch (_) {
      /* popup closed */
    }
  }

  // Claude only keeps the rows near the viewport in the page, so long chats
  // are read by scrolling through the whole transcript and remembering each
  // row by its index, then putting the scroll position back.
  async function harvestRows() {
    const scroller = findScroller();
    if (!scroller || scroller === document.documentElement) return null;
    const rows = new Map();

    const grab = () => {
      for (const row of scroller.querySelectorAll(SITE.row)) {
        const idx = Number(row.getAttribute("data-rs-index"));
        if (!Number.isFinite(idx) || !isVisible(row)) continue;
        const userEl = row.querySelector(SITE.user);
        const botEl = row.querySelector(SITE.bot[0]);
        let msg = null;
        if (userEl) {
          const text = readUser(userEl);
          if (text) msg = { role: "user", text, model: "" };
        } else if (botEl) {
          const text = readBot(botEl);
          if (text) msg = { role: "assistant", text, model: "" };
        }
        const old = rows.get(idx);
        if (msg && (!old || msg.text.length >= old.text.length)) {
          rows.set(idx, msg);
        }
      }
    };

    const startTop = scroller.scrollTop;
    const prevBehavior = scroller.style.scrollBehavior;
    scroller.style.scrollBehavior = "auto";
    try {
      scroller.scrollTop = 0;
      await sleep(250);
      grab();
      for (let i = 0; i < 600; i++) {
        await whileHidden();
        const atEnd =
          scroller.scrollTop + scroller.clientHeight >=
          scroller.scrollHeight - 2;
        if (atEnd) break;
        scroller.scrollTop += Math.max(200, scroller.clientHeight * 0.7);
        await sleep(140);
        grab();
        {
          const pct = Math.min(
            1,
            scroller.scrollTop /
              Math.max(1, scroller.scrollHeight - scroller.clientHeight),
          );
          progress(`Reading messages… ${Math.round(pct * 100)}%`, pct);
        }
      }
      await sleep(150);
      grab();
    } finally {
      scroller.scrollTop = startTop;
      scroller.style.scrollBehavior = prevBehavior;
    }
    return [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, m]) => m);
  }

  // ChatGPT loads older messages only when you scroll to the top (several
  // times in a long chat) and may drop turns that are far from the viewport.
  // So: scroll up until nothing older appears, then scroll down once while
  // remembering every turn, merged into the right order.
  // The scroll container of the conversation that is actually on screen.
  // ChatGPT keeps other chats mounted (display:none), so only visible ones count.
  function findScroller() {
    if (SITE.scroller) {
      const found = [...document.querySelectorAll(SITE.scroller)].filter(
        isVisible,
      );
      if (found.length) {
        found.sort((a, b) => b.scrollHeight - a.scrollHeight);
        return found[0];
      }
    }
    const first = [...document.querySelectorAll(SITE.row)].find(isVisible);
    for (let p = first && first.parentElement; p; p = p.parentElement) {
      const oy = getComputedStyle(p).overflowY;
      if (/(auto|scroll)/.test(oy) && p.scrollHeight > p.clientHeight + 1) {
        return p;
      }
    }
    return document.scrollingElement || document.documentElement;
  }

  // Turn elements of the open conversation. If the site's markup changes and
  // the row selector stops matching, fall back to the message elements.
  function getRows(scroller) {
    const root = scroller || document;
    let rows = [...root.querySelectorAll(SITE.row)];
    if (!rows.length) {
      const sel = [SITE.user].concat(SITE.bot, SITE.botFallback).join(",");
      const set = new Set();
      for (const el of root.querySelectorAll(sel)) {
        set.add(el.closest("[data-message-id]") || el);
      }
      rows = [...set];
    }
    return outermost(rows).filter(isVisible);
  }

  function turnKey(row) {
    if (!row) return "";
    const m = row.querySelector(
      "[data-message-id], [data-chatgpt-selection-message-id]",
    );
    return (
      row.getAttribute("data-turn-key") ||
      row.getAttribute("data-turn-id") ||
      (m &&
        (m.getAttribute("data-message-id") ||
          m.getAttribute("data-chatgpt-selection-message-id"))) ||
      row.getAttribute("data-testid") ||
      ""
    );
  }

  // matches inside the row, or the row itself (when rows are the messages)
  function within(row, sel) {
    return outermost(row.matches(sel) ? [row] : [...row.querySelectorAll(sel)]);
  }

  function readTurn(row) {
    const out = [];
    for (const el of within(row, SITE.user)) {
      const text = readUser(el);
      if (text) out.push({ role: "user", text, model: "" });
    }
    let bots = [];
    for (const sel of SITE.bot.concat(SITE.botFallback)) {
      bots = within(row, sel);
      if (bots.length) break;
    }
    for (const el of bots) {
      const text = readBot(el);
      if (text) out.push({ role: "assistant", text, model: modelOf(el) });
    }
    return out;
  }

  // Hidden tabs get no animation frames and slow timers, so the page stops
  // rendering rows. Wait here until the tab is shown again.
  let lastValue = 0;
  async function whileHidden() {
    while (document.visibilityState === "hidden") {
      progress("Paused. Open the chat tab to continue.", lastValue, true);
      await sleep(800);
    }
  }
  const report = (text, value) => {
    lastValue = value;
    progress(text, value);
  };

  // let the page react to a scroll (one frame, but never wait long)
  const nextFrame = () =>
    Promise.race([
      new Promise((r) => requestAnimationFrame(() => r())),
      sleep(90),
    ]);

  async function harvestTurns() {
    const scroller = findScroller();
    if (!scroller || !getRows(scroller).length) return null;
    const isRoot = scroller === document.scrollingElement;
    const view = isRoot ? window.innerHeight : scroller.clientHeight;
    const maxTop = () => scroller.scrollHeight - view;
    const prev = scroller.style.scrollBehavior;
    const startTop = scroller.scrollTop;
    scroller.style.scrollBehavior = "auto";

    const order = []; // keys in conversation order
    const data = new Map(); // key -> messages
    const len = (a) => a.reduce((n, m) => n + m.text.length, 0);

    // Put unknown turns next to the known turns they sit beside in the page.
    const place = (keys) => {
      for (let j = 0; j < keys.length; j++) {
        const k = keys[j];
        if (order.includes(k)) continue;
        let idx = -1;
        for (let n = j + 1; n < keys.length && idx < 0; n++) {
          idx = order.indexOf(keys[n]); // before the next known turn
        }
        if (idx < 0) {
          for (let n = j - 1; n >= 0 && idx < 0; n--) {
            const at = order.indexOf(keys[n]);
            if (at >= 0) idx = at + 1; // after the previous known turn
          }
        }
        if (idx < 0) order.push(k);
        else order.splice(idx, 0, k);
      }
    };

    // Remember every turn in the page right now. Returns true when a turn on
    // screen is still empty (content not rendered yet).
    const grab = () => {
      let pending = false;
      const keys = [];
      for (const row of getRows(scroller)) {
        const msgs = readTurn(row);
        if (!msgs.length) {
          const r = row.getBoundingClientRect();
          if (r.bottom > 0 && r.top < window.innerHeight) pending = true;
          continue;
        }
        // The page's own turn ids can be re-used while it recycles rows, so
        // the start of the text is part of the key too.
        const key = `${turnKey(row)}#${msgs[0].role}:${msgs[0].text.slice(0, 80)}`;
        const old = data.get(key);
        if (!old || len(msgs) >= len(old)) data.set(key, msgs);
        keys.push(key);
      }
      place(keys);
      return pending;
    };

    const grabPatiently = async () => {
      for (let tries = 0; tries < 4; tries++) {
        if (!grab()) return;
        await sleep(80);
      }
    };

    // How far we can move so the next screen still overlaps what is rendered.
    const stepSize = () => {
      const top = isRoot ? 0 : scroller.getBoundingClientRect().top;
      let lastBottom = top;
      for (const row of getRows(scroller)) {
        lastBottom = Math.max(lastBottom, row.getBoundingClientRect().bottom);
        // a row's slot in the virtual list is usually its parent (fixed height)
        const slot =
          row.parentElement && row.parentElement.getBoundingClientRect();
        if (slot && slot.height < view * 6)
          lastBottom = Math.max(lastBottom, slot.bottom);
      }
      const rendered = lastBottom - top;
      return Math.max(200, Math.min(view * 2.2, rendered * 0.85));
    };

    // Catch turns that render between our scroll steps.
    let observing = false;
    let queued = 0;
    const observer = new MutationObserver(() => {
      if (!observing || queued) return;
      queued = setTimeout(() => {
        queued = 0;
        grab();
      }, 40);
    });

    try {
      // 1) bring in older messages: jump to the top until nothing new loads
      const topKey = () => turnKey(getRows(scroller)[0]);
      let calm = 0;
      let rounds = 0;
      let loadedMore = false;
      const t0 = Date.now();
      while (Date.now() - t0 < 240000) {
        await whileHidden();
        const h = scroller.scrollHeight;
        const firstKey = topKey();
        scroller.scrollTop = 0;
        let changed = false;
        // older messages may take a moment to arrive
        for (let w = 0; w < 18 && !changed; w++) {
          await sleep(100);
          changed = scroller.scrollHeight !== h || topKey() !== firstKey;
          if (scroller.scrollTop > 2) scroller.scrollTop = 0;
        }
        rounds += 1;
        if (changed) {
          loadedMore = true;
          calm = 0;
          // keep at the top until the list stops growing
          for (let q = 0; q < 40; q++) {
            const h2 = scroller.scrollHeight;
            await sleep(250);
            if (scroller.scrollTop > 2) scroller.scrollTop = 0;
            if (scroller.scrollHeight === h2) break;
          }
        } else {
          calm += 1;
          if (calm >= (loadedMore ? 2 : 1)) break;
        }
        report("Loading older messages…", Math.min(0.1, 0.01 * rounds));
      }

      // 2) read downwards in big, overlapping steps
      observer.observe(scroller, { childList: true, subtree: true });
      observing = true;
      scroller.scrollTop = 0;
      await nextFrame();
      await sleep(120);
      await grabPatiently();
      let stuck = 0;
      let empty = 0;
      for (let i = 0; i < 4000; i++) {
        await whileHidden();
        if (scroller.scrollTop >= maxTop() - 2) break;
        const before = scroller.scrollTop;
        scroller.scrollTop += stepSize();
        await nextFrame();
        await grabPatiently();
        const pct = Math.min(1, scroller.scrollTop / Math.max(1, maxTop()));
        report(`Reading messages… ${Math.round(pct * 100)}%`, 0.1 + 0.9 * pct);
        stuck = scroller.scrollTop === before ? stuck + 1 : 0;
        if (stuck >= 3) break; // cannot scroll any further
        // past the last turn (the list can be taller than its content)
        empty = getRows(scroller).length === 0 ? empty + 1 : 0;
        if (empty >= 6) break;
      }
      scroller.scrollTop = maxTop();
      await nextFrame();
      await sleep(150);
      await grabPatiently();
    } finally {
      observing = false;
      observer.disconnect();
      clearTimeout(queued);
      scroller.scrollTop = startTop;
      scroller.style.scrollBehavior = prev;
    }
    // drop a half-rendered copy of a turn that was later read in full
    const flat = order.flatMap((k) => data.get(k) || []);
    return flat.filter((m, i) => {
      const next = flat[i + 1];
      return !(
        next &&
        next.role === m.role &&
        next.text.length > m.text.length &&
        next.text.startsWith(m.text)
      );
    });
  }

  async function collect() {
    if (SITE.key === "chatgpt") {
      const turns = await harvestTurns();
      if (turns && turns.length) return turns;
    }
    if (SITE.scroller) {
      const harvested = await harvestRows();
      if (harvested && harvested.length) return harvested;
    }
    return collectVisible();
  }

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
    return !!document.querySelector(SITE.generating);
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
    // Empty (or the old "ChatGPT" default) means "use the site's own name".
    const custom = (opts.assistantName || "").trim();
    const auto = !custom || (SITE.key !== "chatgpt" && custom === "ChatGPT");
    const bot = cleanName(auto ? SITE.name : custom, SITE.name);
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
      return {
        error: `${SITE.name} is still replying. Wait for it to finish.`,
      };
    }
    await settle();
    const msgs = await collect();
    if (!msgs.length) {
      return { error: "No messages found. Open a conversation and try again." };
    }
    let title = document.title
      .replace(/\s*[-|–]\s*(ChatGPT|Claude)\s*$/i, "")
      .trim();
    if (!title || /^(ChatGPT|Claude)$/i.test(title)) {
      title = `${SITE.name} conversation`;
    }
    const chatId = (location.pathname.match(SITE.idPath) || [])[1] || "";
    let md = "";
    if (opts.frontmatter) {
      md +=
        "---\n" +
        `title: "${title.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"\n` +
        `source: ${location.origin}${location.pathname}\n` +
        (chatId ? `chat_id: ${chatId}\n` : "") +
        `exported: ${new Date().toISOString().slice(0, 10)}\n` +
        `tags:\n  - ${SITE.key}\n` +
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
