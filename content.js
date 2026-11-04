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

  function collect() {
    const out = [];

    // User messages: data-user-message-bubble="true", text in .whitespace-pre-wrap
    document
      .querySelectorAll("[data-user-message-bubble='true']")
      .forEach((el) => {
        const src = el.querySelector(".whitespace-pre-wrap") || el;
        let text = (src.innerText || src.textContent || "").trim();
        const imgs = el.querySelectorAll("img").length;
        if (imgs) {
          const marks = Array(imgs).fill("*[image attached]*").join("\n\n");
          text = text ? text + "\n\n" + marks : marks;
        }
        if (!text) return;
        out.push({ role: "user", text, model: "", _el: el });
      });

    // Assistant messages: data-markdown-text-style="assistant-message"
    document
      .querySelectorAll("[data-markdown-text-style='assistant-message']")
      .forEach((el) => {
        let text = container(el).trim();
        if (!text) return;
        out.push({ role: "assistant", text, model: "", _el: el });
      });

    // Sort by document order so messages appear in conversation sequence
    out.sort((a, b) => {
      const pos = a._el.compareDocumentPosition(b._el);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    });

    // Strip internal node reference before returning
    return out.map(({ _el, ...rest }) => rest);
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

  window.__aiChatToObsidian = function (opts) {
    const msgs = collect();
    if (!msgs.length) {
      return { error: "No messages found. Open a conversation and try again." };
    }
    const title =
      document.title.replace(/\s*[-|–]\s*ChatGPT\s*$/i, "").trim() ||
      "ChatGPT conversation";
    let md = "";
    if (opts.frontmatter) {
      md +=
        "---\n" +
        `title: "${title.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"\n` +
        `source: ${location.origin}${location.pathname}\n` +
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
    return { markdown: md, filename, count: msgs.length };
  };
})();
