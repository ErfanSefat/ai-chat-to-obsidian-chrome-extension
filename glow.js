(() => {
  /* ====== EDIT THIS ====== */
  const LOGO_SRC = "assets/obsidian.svg"; // e.g. "assets/obsidian.svg"
  /* ======================= */

  const btn = document.getElementById("glowBtn");
  const logo = document.getElementById("glowLogo");
  if (!btn) return;
  if (LOGO_SRC) {
    logo.src = LOGO_SRC;
    logo.hidden = false;
  }

  /* scalloped badge outline: 8 soft bumps */
  const bumps = 8,
    base = 100,
    amp = 8,
    steps = 240;
  let d = "";
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const r = base + amp * Math.cos(bumps * t);
    d +=
      (i ? "L" : "M") +
      (150 + r * Math.cos(t)).toFixed(2) +
      " " +
      (150 + r * Math.sin(t)).toFixed(2);
  }
  d += "Z";
  document
    .querySelectorAll(".shape-path")
    .forEach((p) => p.setAttribute("d", d));

  /* ---------- particles ---------- */
  const canvas = document.getElementById("fx");
  const ctx = canvas.getContext("2d");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let W = 0,
    H = 0,
    dpr = 1;
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = innerWidth;
    H = innerHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  addEventListener("resize", resize);
  resize();

  const PURPLES = [
    "#e9ddff",
    "#d4c2ff",
    "#bda1ff",
    "#a78bfa",
    "#9061f9",
    "#7c3aed",
    "#6d28d9",
    "#5b21b6",
  ];
  const pick = () => PURPLES[(Math.random() * PURPLES.length) | 0];
  const rand = (a, b) => a + Math.random() * (b - a);

  const sparkles = [];
  const sparks = [];
  let hovering = false;
  let working = false;

  function center() {
    const r = btn.getBoundingClientRect();
    return {
      x: r.left + r.width / 2,
      y: r.top + r.height / 2,
      R: r.width * 0.33,
    };
  }

  function spawnSparkle() {
    const c = center();
    const a = rand(0, Math.PI * 2);
    const dist = c.R * rand(1.12, 1.55);
    sparkles.push({
      x: c.x + Math.cos(a) * dist,
      y: c.y + Math.sin(a) * dist,
      vx: Math.cos(a) * rand(0.1, 0.4),
      vy: Math.sin(a) * rand(0.1, 0.4) - rand(0.1, 0.35),
      size: rand(3, 9),
      rot: rand(0, Math.PI),
      spin: rand(-0.02, 0.02),
      life: 0,
      max: rand(50, 100),
      color: pick(),
    });
  }

  function drawStar(x, y, s, rot, color, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const rr = i % 2 ? s * 0.22 : s;
      const aa = (i / 8) * Math.PI * 2;
      ctx.lineTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function burst(x, y, count, power, spread) {
    const base = pick();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rand(-0.08, 0.08);
      const sp = power * rand(0.45, 1);
      sparks.push({
        x,
        y,
        px: x,
        py: y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0,
        max: rand(55, 95),
        color: Math.random() < 0.55 ? base : pick(),
        w: rand(1.2, 2.6),
        spread,
      });
    }
  }

  function fire() {
    if (reduce) return;
    const c = center();
    // One large burst from the center, emerging from behind the button.
    burst(c.x, c.y, 120, 9.5);
    startAnimation();
  }

  let last = 0;
  let animationId = 0;

  function startAnimation() {
    if (!animationId) animationId = requestAnimationFrame(frame);
  }

  function frame(t) {
    animationId = 0;
    const dt = Math.min((t - last) / 16.67 || 1, 3);
    last = t;
    ctx.clearRect(0, 0, W, H);

    if (!reduce) {
      if (hovering && Math.random() < 0.55 * dt) spawnSparkle();
      // exporting: keep the sparkles going all around the badge
      if (working && Math.random() < 0.9 * dt) spawnSparkle();
    }

    for (let i = sparkles.length - 1; i >= 0; i--) {
      const p = sparkles[i];
      p.life += dt;
      if (p.life > p.max) {
        sparkles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
      const k = p.life / p.max;
      const twinkle = 0.6 + 0.4 * Math.sin(p.life * 0.45);
      const alpha = Math.sin(k * Math.PI) * twinkle;
      drawStar(
        p.x,
        p.y,
        p.size * (0.5 + Math.sin(k * Math.PI) * 0.6),
        p.rot,
        p.color,
        alpha,
      );
    }

    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.life += dt;
      if (p.life > p.max) {
        sparks.splice(i, 1);
        continue;
      }
      const k = p.life / p.max;
      p.px = p.x;
      p.py = p.y;
      p.vx *= Math.pow(0.955, dt);
      p.vy = p.vy * Math.pow(0.955, dt) + 0.09 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      ctx.globalAlpha = Math.pow(1 - k, 1.3);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.w * (1 - k * 0.5);
      ctx.lineCap = "round";
      // Keep trails crisp; avoid costly canvas shadow rendering.
      ctx.beginPath();
      ctx.moveTo(p.px, p.py);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
    // Keep rendering only while there is something to animate.
    if (hovering || working || sparkles.length || sparks.length) {
      animationId = requestAnimationFrame(frame);
    }
  }

  /* ---------- interaction ---------- */
  btn.addEventListener("pointerenter", () => {
    hovering = true;
    startAnimation();
  });
  btn.addEventListener("pointerleave", () => {
    hovering = false;
  });
  btn.addEventListener("focus", () => {
    hovering = true;
    startAnimation();
  });
  btn.addEventListener("blur", () => {
    hovering = false;
  });

  /* ---------- public API (called by popup.js once the result is known) ---------- */
  let resetTimer;
  const RESET_MS = 2600;

  function settle(cls) {
    clearTimeout(resetTimer);
    btn.classList.remove("is-fired", "is-error");
    void btn.offsetWidth; // restart CSS animations if triggered back to back
    btn.classList.add(cls);
    resetTimer = setTimeout(() => btn.classList.remove(cls), RESET_MS);
  }

  let creep = 0;
  let level = 0; // 0..1 shown in the badge

  function setLevel(v) {
    level = Math.max(level, Math.min(1, v));
    btn.style.setProperty("--p", level.toFixed(3));
  }

  function stopWorking() {
    working = false;
    clearInterval(creep);
  }

  window.glowFx = {
    /* export started: purple fills the badge while sparkles keep going */
    start(initial = 0.08) {
      clearTimeout(resetTimer);
      btn.classList.remove("is-fired", "is-error", "is-working");
      btn.classList.add("no-anim");
      level = 0;
      btn.style.setProperty("--p", "0");
      void btn.offsetWidth;
      btn.classList.remove("no-anim");
      btn.classList.add("is-working");
      working = true;
      startAnimation();
      setLevel(initial);
      // without real progress, creep towards ~85% so it never looks stuck
      clearInterval(creep);
      creep = setInterval(() => setLevel(level + (0.85 - level) * 0.04), 400);
    },
    /* finished but waiting for a click to save: full purple, no sparkles */
    ready() {
      stopWorking();
      clearTimeout(resetTimer);
      btn.classList.remove("is-fired", "is-error");
      btn.classList.add("is-working");
      setLevel(1);
    },
    /* real progress from the page script (0..1) */
    progress(v) {
      if (working && typeof v === "number") setLevel(v * 0.95);
    },
    /* done and saved: finish the fill, stop the sparkles, one firework */
    async success() {
      if (working) {
        clearInterval(creep);
        setLevel(1);
        await new Promise((r) => setTimeout(r, 750));
      }
      stopWorking();
      btn.classList.remove("is-working");
      settle("is-fired");
      fire();
    },
    /* failed export: drop the fill, tint red and shake, no fireworks */
    error() {
      stopWorking();
      btn.classList.remove("is-working");
      settle("is-error");
    },
  };
})();
