// Hawks Lunch — motion. Plain 2D: the tiles are measured before and after a change, then moved,
// resized and cross-faded from one to the other. A finger can hold any of it half way.
// Loaded before app.js, which uses window.HawksMotion. Phones set to "reduce motion" skip all of it.
window.HawksMotion = (function () {
  "use strict";

  const less = matchMedia("(prefers-reduced-motion: reduce)");
  const calm = { get matches() { return less.matches || document.documentElement.classList.contains("wide"); } }; // "wide": see start.js
  const clamp = t => Math.max(0, Math.min(1, t));
  const mix = (a, b, t) => a + (b - a) * t;
  const ease = t => { t = clamp(t); return t * t * (3 - 2 * t); };

  // One color on the way to another. Colors come from getComputedStyle, so they're always rgb() or rgba().
  const rgba = c => { const n = (c.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number); return n.length < 4 ? n.concat(1) : n; };
  const blend = (a, b, t) => { const x = rgba(a), y = rgba(b); return "rgba(" + x.map((v, i) => i < 3 ? Math.round(mix(v, y[i], t)) : mix(v, y[i], t).toFixed(3)).join(",") + ")"; };

  function spring({ from, to, v = 0, k = 170, c = 24, on, done }) {
    let x = from, last = null, id = 0;
    const tick = t => {
      let dt = last == null ? 1 / 60 : Math.min(0.05, (t - last) / 1000);
      last = t;
      for (; dt > 0; dt -= 1 / 240) { v += ((to - x) * k - v * c) / 240; x += v / 240; }
      if (Math.abs(to - x) < 0.0008 && Math.abs(v) < 0.02) { on(to); if (done) done(); return; }
      on(x);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return { stop() { cancelAnimationFrame(id); } };
  }

  // Where every tile ([data-k]) and every sliding highlight ([data-t]) is right now, with a copy of each tile.
  function snap(root) {
    const o = root.getBoundingClientRect(), tiles = new Map(), thumbs = new Map();
    const rect = e => { const r = e.getBoundingClientRect(); return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }; };
    const path = e => { const a = []; for (let p = e.parentElement; p && p !== root; p = p.parentElement) a.unshift(p.className); return a; };
    root.querySelectorAll("[data-k]").forEach(e => {
      const r = rect(e);
      if (!r.w) return;
      const c = getComputedStyle(e), copy = e.cloneNode(true);
      [copy, ...copy.querySelectorAll("[id]")].forEach(x => x.removeAttribute("id"));
      copy.setAttribute("aria-hidden", "true");
      tiles.set(e.dataset.k, Object.assign(r, {
        el: e, html: e.innerHTML + e.className, copy, bg: c.backgroundColor, rad: parseFloat(c.borderTopLeftRadius) || 0,
        ink: c.color, path: path(e), still: "still" in e.dataset ? e.dataset.still || "1" : "", sel: "sel" in e.dataset,
      }));
    });
    root.querySelectorAll("[data-t]").forEach(e => {
      const r = rect(e), q = e.closest("[data-k]"), b = q ? rect(q) : { x: 0, y: 0 };
      thumbs.set(e.dataset.t, { x: r.x - b.x, y: r.y - b.y, w: r.w, h: r.h, bg: getComputedStyle(e).backgroundColor, el: e });
    });
    return { tiles, thumbs };
  }

  // In the week and month, the chosen day stands in for the lunch tile, so it can grow into it.
  function alias(m) {
    if (m.has("l")) return;
    for (const [k, t] of m) {
      if (!t.sel) continue;
      m.delete(k); m.set("l", t);
      m.forEach(x => x.copy.querySelectorAll("[data-sel]").forEach(e => { e.style.visibility = "hidden"; }));
      return;
    }
  }
  const same = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.w - b.w) + Math.abs(a.h - b.h) < 1;
  const div = (cls, css) => { const e = document.createElement("div"); e.className = cls; e.style.cssText = css || ""; return e; };
  // A copy laid out on its own, exactly the size the tile was. plain = its colors are drawn by the box around it.
  function lay(t, plain) {
    const e = t.copy;
    e.removeAttribute("data-k");
    Object.assign(e.style, { position: "absolute", left: 0, top: 0, margin: 0, width: t.w + "px", height: t.h + "px", minHeight: 0, transform: "none", visibility: "visible", opacity: 1, zIndex: "auto", color: t.ink });
    if (plain) { e.style.setProperty("background", "transparent", "important"); e.style.boxShadow = "none"; } else e.style.background = t.bg;
    return e;
  }
  // The copy keeps the class names it had around it, so the same styles apply.
  const hang = (to, t, e) => { t.path.forEach(c => { const w = div(c, "display:contents"); to.appendChild(w); to = w; }); to.appendChild(e); };
  const parts = e => [...e.children].flatMap(c => c.classList.contains("row") ? [...c.children] : [c]);
  const sig = e => e.outerHTML.replace(/ (aria-label|data-plan|data-meal|data-food|data-t)="[^"]*"/g, "");
  const fixed = e => e && e.matches(".heart,.seg,.ars,.tod"); // buttons fade in place instead of sliding
  const up = t => /\b(show|away)\b/.test(t.el.className) ? 1 : 0; // the date sits higher when something is under it
  const pressed = e => e.getAttribute("aria-pressed") === "true";
  // The words under a gliding highlight change color as it passes, not before.
  function swap(o, n) {
    if (!o) return {};
    const q = e => [...e.parentElement.querySelectorAll("[aria-pressed]")], a = q(o.el), b = q(n.el), i = a.findIndex(pressed), j = b.findIndex(pressed);
    return a.length === b.length && i >= 0 && j >= 0 && i !== j ? { was: b[i], now: b[j] } : {};
  }

  // how: "slide" (another day: the words slide across their tiles), "acc" (another day of the same week or month),
  // "view" (day, week, month), "tick" (only the small highlights move). dir: 1 forward, -1 back.
  class Move {
    constructor(root, A, B, how, dir) {
      Object.assign(this, { dir, list: [], thumbs: [] });
      const a = A.tiles, b = B.tiles, L = this.layer = div("fx");
      if (how === "view") { alias(a); alias(b); }
      root.appendChild(L);
      const add = (kind, o, n) => {
        const p = { kind, o, n };
        this.list.push(p);
        if (kind === "still" || kind === "in") return;
        if (kind === "out") { p.e = lay(o); hang(L, o, p.e); return; }
        n.el.style.visibility = "hidden";
        p.e = div("mbox");
        p.x = lay(o, true); p.y = lay(n, true);
        hang(p.e, o, p.x); hang(p.e, n, p.y);
        if (kind === "text") p.lift = 17 * (up(n) - up(o));
        if (kind !== "morph") {
          const P = parts(p.x), Q = parts(p.y);
          p.lines = Q.map((e, i) => [P[i], e, P[i] && sig(P[i]) === sig(e)]);
          P.slice(Q.length).forEach(e => p.lines.push([e, null]));
          p.lines.forEach(l => { if (l[2]) l[0].style.visibility = "hidden"; });
        }
        L.appendChild(p.e);
      };
      if (how !== "tick") {
        b.forEach((n, k) => {
          const o = a.get(k);
          if (!o) return add("in", null, n);
          if (o.still && o.still === n.still) { if (!same(o, n)) add("still", o, n); return; }
          if (o.html === n.html && o.bg === n.bg) {
            if (same(o, n)) return;
            if (Math.abs(o.w - n.w) + Math.abs(o.h - n.h) < 2) return add("still", o, n);
          }
          add(k === "dt" ? "text" : how === "slide" && Math.abs(o.w - n.w) <= 2 ? "slide" : "morph", o, n);
        });
        a.forEach((o, k) => { if (!b.has(k)) add("out", o); });
      }
      // New tiles arrive nearest the lunch tile first.
      const hub = b.get("l") || { y: 0 };
      this.list.filter(p => p.kind === "in").sort((p, q) => Math.abs(p.n.y - hub.y) - Math.abs(q.n.y - hub.y))
        .forEach((p, i, l) => { p.wait = l.length > 1 ? i / (l.length - 1) * 0.22 : 0; });
      B.thumbs.forEach((n, k) => { const o = A.thumbs.get(k); if (!o || !same(o, n)) this.thumbs.push(Object.assign({ o, n }, swap(o, n))); });
      this.set(0);
    }

    // p: 0 = the old picture, 1 = the new one.
    set(p) {
      if (this.over) return;
      const dir = this.dir, c = clamp(p);
      for (const q of this.list) {
        const { kind, o, n, e } = q;
        if (kind === "in") { const u = ease((c - 0.1 - q.wait) / 0.5); n.el.style.opacity = u; n.el.style.transform = u < 1 ? "translateY(" + (1 - u) * 18 + "px)" : ""; continue; }
        if (kind === "out") { const u = ease(c / 0.34); e.style.opacity = 1 - u; e.style.transform = "translate(" + o.x + "px," + o.y + "px) scale(" + (1 - u * 0.04) + ")"; continue; }
        if (kind === "still") { n.el.style.transform = p === 1 ? "" : "translate(" + (o.x - n.x) * (1 - p) + "px," + (o.y - n.y) * (1 - p) + "px)"; if (Math.abs(o.w - n.w) > 1) n.el.style.width = mix(o.w, n.w, p) + "px"; continue; }
        const w = Math.max(20, mix(o.w, n.w, p)), h = Math.max(20, mix(o.h, n.h, p));
        Object.assign(e.style, { transform: "translate(" + mix(o.x, n.x, p) + "px," + mix(o.y, n.y, p) + "px)", width: w + "px", height: h + "px", borderRadius: mix(o.rad, n.rad, c) + "px", background: blend(o.bg, n.bg, ease(c)) });
        if (kind === "morph") {
          q.x.style.opacity = 1 - ease(c / 0.4);
          q.y.style.opacity = ease((c - 0.24) / 0.42);
          q.y.style.transform = "translate(" + (1 - ease(c)) * -6 + "px," + (1 - ease(c)) * 10 + "px)";
          continue;
        }
        // Words, one line after another. The date moves a little and fades; the food slides the whole way across.
        const text = kind === "text", far = text ? Math.min(64, h * 0.5) : w;
        q.lines.forEach(([P, Q, eq], i) => {
          const lift = text && !i ? q.lift : 0;
          if (eq) { if (lift) Q.style.transform = "translateY(" + lift * (1 - ease(c)) + "px)"; return; }
          if (fixed(P || Q)) { if (P) P.style.opacity = 1 - ease(c * 2); if (Q) Q.style.opacity = ease(c * 2 - 1); return; }
          const u = text ? c * (1 + 0.06 * q.lines.length) - i * 0.06 : clamp(p * (1 + 0.1 * q.lines.length) - i * 0.1), t = text ? ease(u) : u;
          if (P) { P.style.transform = "translate(" + -dir * t * far + "px," + -lift * ease(c) + "px)"; P.style.opacity = text ? 1 - ease((u - 0.05) / 0.42) : 1 - ease(u * 1.15 - 0.1); }
          if (Q) { Q.style.transform = "translate(" + dir * (1 - t) * far + "px," + lift * (1 - ease(c)) + "px)"; Q.style.opacity = text ? ease((u - 0.36) / 0.44) : ease(u * 1.3); }
        });
      }
      for (const { o, n, was, now } of this.thumbs) {
        const s = n.el.style;
        if (was) { const late = c >= 0.5; [[was, !late], [now, late]].forEach(([e, on]) => { if (pressed(e) !== on) e.setAttribute("aria-pressed", on); }); }
        if (!o) { s.opacity = c; s.scale = mix(0.8, 1, p); continue; }
        if (o.bg !== n.bg) s.background = blend(o.bg, n.bg, ease(c));
        s.translate = (o.x - n.x) * (1 - p) + "px " + (o.y - n.y) * (1 - p) + "px";
        if (Math.abs(o.w - n.w) > 0.5) s.width = mix(o.w, n.w, p) + "px";
        if (Math.abs(o.h - n.h) > 0.5) s.height = mix(o.h, n.h, p) + "px";
      }
    }

    end() {
      if (this.over) return;
      this.over = true;
      this.layer.remove();
      this.list.forEach(({ n }) => { if (n) Object.assign(n.el.style, { visibility: "", opacity: "", transform: "", width: "", height: "" }); });
      this.thumbs.forEach(({ n, was, now }) => {
        if (was) { was.setAttribute("aria-pressed", "false"); now.setAttribute("aria-pressed", "true"); }
        Object.assign(n.el.style, { background: "", translate: "", width: "", height: "", opacity: "", scale: "" });
      });
    }
  }

  // The opening: the full-screen green logo gets smaller and lands in its own tile. It never turns.
  // The whole path is worked out first and handed to the browser as transforms and opacity, so it stays
  // smooth even when the phone is busy with something else.
  // cover: the green screen that is there from the first paint. seen: a promise for when it is on the screen. start: one for when to go.
  // leave: called when the green leaves the edges of the screen. Returns a function that ends it at once; its "moving" says if the logo has set off.
  function opening(cover, root, seen, start, leave, done) {
    const big = cover.querySelector("img"), tile = root.querySelector('[data-k="lo"]'), R = 26;
    const r = e => { const a = e.getBoundingClientRect(); return { x: a.left, y: a.top, w: a.width, h: a.height }; };
    const all = [...root.querySelectorAll("[data-k]"), ...document.querySelectorAll(".tabs")].filter(t => t !== tile);
    let timer = 0, over = false, moves = [];
    const left = () => { if (leave) leave(); leave = null; };
    const ground = () => document.documentElement.classList.remove("op"); // the page's own color again, behind the green
    const end = () => {
      if (over) return;
      over = true; clearTimeout(timer); ground(); moves.forEach(m => m.cancel());
      cover.remove(); tile.style.visibility = "";
      all.forEach(t => { t.style.opacity = t.style.transform = t.style.willChange = ""; });
      left(); done();
    };
    // How far along it is, 60 times a second: a spring that starts gently and settles without a bounce.
    const path = [0];
    for (let x = 0, v = 0; 1 - x > 0.0008;) { for (let i = 0; i < 4; i++) { v += ((1 - x) * 74 - v * 17.2) / 240; x += v / 240; } path.push(x); }
    path.push(1);
    // A browser that has only just started needs a moment to get ready to draw all this, up to a third of a second,
    // and it would stop for that right when the logo starts to move. So it draws a frame from the middle of the move
    // beforehand, while the logo rests: under the green, which lets through too little to see (0.4%).
    const warm = () => {
      if (over) return;
      ground();
      const green = cover.querySelector("i"), under = document.createElement("b"), T = r(tile), W = innerWidth, H = innerHeight;
      for (const [x, y, w, h, round] of [[W * 0.3 + 0.4, H * 0.1 + 0.4, W * 0.6, H * 0.5], [T.x - 9.6, T.y + 9.7, 2 * R, 2 * R, 1]]) {
        const e = document.createElement("i");
        e.style.width = w / 2 + "px"; e.style.height = h / 2 + "px"; if (round) e.style.borderRadius = "50%";
        e.style.transform = "translate(" + x + "px," + y + "px) scale(2,2)";
        under.appendChild(e);
      }
      const bird = big.cloneNode(); bird.style.transform = "translate(9.4px,9.6px) scale(0.7)";
      under.appendChild(bird);
      cover.insertBefore(under, green);
      green.style.opacity = 0.996;
      all.forEach(t => { t.style.opacity = 0.5; t.style.transform = "translateY(8.4px)"; });
      return new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(ok))));
    };
    const go = () => {
      if (over) return;
      const under = cover.querySelector("b");
      if (under) { under.remove(); all.forEach(t => { t.style.opacity = 0; t.style.transform = ""; }); }
      // Measured at the last moment, once the fonts are in and the page has settled.
      const T = r(tile), L = r(tile.querySelector(".logo")), B = r(big), W = innerWidth, H = innerHeight, k = L.w / B.w;
      const run = (e, at) => { const m = e.animate(path.map(at), { duration: (path.length - 1) * 1000 / 60, fill: "both" }); moves.push(m); return m; };
      const px = (x, y) => "translate(" + x.toFixed(2) + "px," + y.toFixed(2) + "px)";
      // The green: it starts a corner's size bigger than the screen, so its round corners come in from outside.
      const box = p => ({ x: mix(-R, T.x, p), y: mix(-R, T.y, p), w: mix(W + 2 * R, T.w, p), h: mix(H + 2 * R, T.h, p) });
      const piece = (w, h, round, at) => {
        const e = document.createElement("i");
        e.style.width = w + "px"; e.style.height = h + "px"; if (round) e.style.borderRadius = "50%";
        cover.insertBefore(e, big);
        run(e, p => ({ transform: at(box(p)) }));
      };
      cover.classList.add("go"); cover.querySelector("i").remove();
      end.moving = true;
      // Held by its place on the page, not by the middle of the screen, which can still change (see "resize" in app.js).
      Object.assign(big.style, { position: "absolute", left: B.x + "px", top: B.y + "px", width: B.w + "px" });
      piece(T.w - 2 * R, T.h, false, b => px(b.x + R, b.y) + " scale(" + (b.w - 2 * R) / (T.w - 2 * R) + "," + b.h / T.h + ")");
      piece(T.w, T.h - 2 * R, false, b => px(b.x, b.y + R) + " scale(" + b.w / T.w + "," + (b.h - 2 * R) / (T.h - 2 * R) + ")");
      [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([i, j]) => piece(2 * R, 2 * R, true, b => px(b.x + i * (b.w - 2 * R), b.y + j * (b.h - 2 * R)) + " scale(1,1)"));
      const last = run(big, p => ({ transform: px((L.x - B.x) * p, (L.y - B.y) * p) + " scale(" + mix(1, k, p) + ")" }));
      // The other tiles come up while it lands, the nearest ones first.
      const rest = all.map(t => { const a = r(t); return { t, d: Math.hypot(a.x + a.w / 2 - T.x - T.w / 2, a.y + a.h / 2 - T.y - T.h / 2) }; });
      const far = Math.max(1, Math.min(H * 1.2, Math.max(...rest.map(q => q.d))));
      rest.forEach(({ t, d }) => run(t, p => { const u = ease((p - 0.1 - 0.34 * d / far) / 0.4); return { opacity: u, transform: "translateY(" + ((1 - u) * 16).toFixed(2) + "px)" }; }));
      timer = setTimeout(left, 130);
      last.onfinish = end;
    };
    tile.style.visibility = "hidden";
    all.forEach(t => { t.style.opacity = 0; t.style.willChange = "transform, opacity"; });
    Promise.all([start, seen.then(warm)]).then(go);
    return end;
  }

  // A small bounce for something just picked.
  const pop = e => { if (!calm.matches && e.animate) e.animate([{ scale: 0.6 }, { scale: 1.18, offset: 0.55 }, { scale: 1 }], { duration: 300, easing: "ease-out" }); };

  return { calm, spring, snap, Move, opening, pop };
})();
