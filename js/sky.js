/* QuietMind — the parallax sky.
   Layers (stars, glows, clouds, moon/sun, three ridgelines, mist) move at
   different rates with scroll, pointer and device tilt to create depth.
   Respects prefers-reduced-motion and the in-app "Parallax sky" setting. */
(function () {
  'use strict';
  const QM = (window.QM = window.QM || {});

  const sky = document.getElementById('sky');
  const canvas = document.getElementById('starfield');
  const ctx = canvas.getContext('2d');
  const layers = Array.from(sky.querySelectorAll('[data-depth]')).map((el) => ({
    el,
    depth: parseFloat(el.dataset.depth) || 0,
    scroll: parseFloat(el.dataset.scroll) || 0,
  }));
  const reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');

  let w = 0, h = 0, dpr = 1;
  let stars = [];
  let shooting = null;
  let nextShoot = performance.now() + 6000;
  let enabled = true;
  let running = false;
  let starColor = '255,255,255';
  let starAlpha = 1;

  // pointer / tilt target and smoothed value, in range -1..1
  const target = { x: 0, y: 0 };
  const cur = { x: 0, y: 0 };
  let scrollY = window.scrollY;
  let smoothScroll = scrollY;

  /* ---------- ridgelines ---------- */
  function rng(seed) {
    return function () {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
  }
  function ridge(seed, base, amp, opts = {}) {
    const r = rng(seed);
    const waves = Array.from({ length: 5 }, (_, i) => ({
      f: (0.6 + r() * 1.4) * (i + 1) * 0.0018,
      a: amp / (i + 1.2),
      p: r() * Math.PI * 2,
    }));
    const pts = [];
    for (let x = 0; x <= 1600; x += 8) {
      let y = base;
      for (const wv of waves) y -= Math.sin(x * wv.f + wv.p) * wv.a;
      pts.push([x, y]);
    }
    let d = `M0 360 L0 ${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < pts.length; i++) {
      const [x, y] = pts[i];
      d += ` L${x} ${y.toFixed(1)}`;
      // little pines along the nearest ridge
      if (opts.trees && i % 3 === 0 && r() < opts.trees) {
        const th = 14 + r() * 26;
        const tw = th * 0.38;
        d += ` L${(x + 2).toFixed(1)} ${y.toFixed(1)} L${(x + 2 + tw / 2).toFixed(1)} ${(y - th).toFixed(1)} L${(x + 2 + tw).toFixed(1)} ${y.toFixed(1)}`;
      }
    }
    d += ' L1600 360 Z';
    return d;
  }
  function buildRidges() {
    sky.querySelector('.range-far path').setAttribute('d', ridge(7, 170, 70));
    sky.querySelector('.range-mid path').setAttribute('d', ridge(23, 235, 55));
    sky.querySelector('.range-near path').setAttribute('d', ridge(91, 300, 34, { trees: 0.55 }));
  }

  /* ---------- stars ---------- */
  function buildStars() {
    const count = Math.min(420, Math.round((w * h) / 4200));
    const r = rng(1234);
    const DEPTHS = [0.15, 0.35, 0.7];
    stars = Array.from({ length: count }, () => {
      const depth = DEPTHS[Math.floor(r() * 3)];
      return {
        x: r() * w,
        y: r() * h * 1.6,
        r: (0.35 + r() * 0.9) * (0.6 + depth),
        depth,
        tw: r() * Math.PI * 2,
        ts: 0.5 + r() * 1.6,
        base: 0.35 + r() * 0.65,
      };
    });
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    buildStars();
    if (!running) draw(performance.now());
  }

  function readTheme() {
    const cs = getComputedStyle(document.documentElement);
    starColor = (cs.getPropertyValue('--star-rgb') || '255,255,255').trim();
    starAlpha = parseFloat(cs.getPropertyValue('--star-alpha')) || 0;
  }

  /* ---------- drawing ---------- */
  function draw(t) {
    ctx.clearRect(0, 0, w, h);
    if (starAlpha <= 0) return;
    const motion = enabled && !reduceQuery.matches;
    const sy = motion ? smoothScroll : 0;
    const total = h * 1.6;
    for (const s of stars) {
      const px = motion ? cur.x * 28 * s.depth : 0;
      const py = motion ? cur.y * 18 * s.depth : 0;
      let y = (s.y - sy * s.depth * 0.35 + py) % total;
      if (y < 0) y += total;
      if (y > h + 4) continue;
      const x = ((s.x + px) % w + w) % w;
      const tw = motion ? 0.55 + 0.45 * Math.sin(t * 0.001 * s.ts + s.tw) : 0.85;
      ctx.globalAlpha = s.base * tw * starAlpha;
      ctx.fillStyle = `rgb(${starColor})`;
      ctx.beginPath();
      ctx.arc(x, y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    // a rare shooting star
    if (motion && starAlpha > 0.5) {
      if (!shooting && t > nextShoot) {
        shooting = { x: w * (0.2 + Math.random() * 0.7), y: h * Math.random() * 0.35, life: 0, vx: -6 - Math.random() * 4, vy: 2.5 + Math.random() * 2 };
        nextShoot = t + 9000 + Math.random() * 14000;
      }
      if (shooting) {
        const s = shooting;
        s.life += 1;
        s.x += s.vx;
        s.y += s.vy;
        const a = Math.max(0, 1 - s.life / 55);
        const g = ctx.createLinearGradient(s.x, s.y, s.x - s.vx * 12, s.y - s.vy * 12);
        g.addColorStop(0, `rgba(${starColor},${a})`);
        g.addColorStop(1, `rgba(${starColor},0)`);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = g;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x - s.vx * 12, s.y - s.vy * 12);
        ctx.stroke();
        if (a <= 0) shooting = null;
      }
    }
    ctx.globalAlpha = 1;
  }

  function placeLayers() {
    const motion = enabled && !reduceQuery.matches;
    for (const L of layers) {
      if (!motion) {
        L.el.style.transform = '';
        continue;
      }
      const tx = cur.x * L.depth * -40;
      const ty = cur.y * L.depth * -22 + smoothScroll * L.scroll;
      L.el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)`;
    }
    // hero content drifts slower than the page and fades as you scroll
    const hero = document.getElementById('hero');
    if (hero) {
      if (motion) {
        const p = Math.min(1, smoothScroll / (h * 0.6));
        hero.style.transform = `translate3d(0, ${(smoothScroll * 0.35).toFixed(1)}px, 0)`;
        hero.style.opacity = String(1 - p * 0.9);
      } else {
        hero.style.transform = '';
        hero.style.opacity = '';
      }
    }
  }

  function frame(t) {
    if (!running) return;
    cur.x += (target.x - cur.x) * 0.06;
    cur.y += (target.y - cur.y) * 0.06;
    smoothScroll += (scrollY - smoothScroll) * 0.18;
    if (Math.abs(scrollY - smoothScroll) < 0.1) smoothScroll = scrollY;
    placeLayers();
    draw(t);
    requestAnimationFrame(frame);
  }

  function start() {
    if (running) return;
    running = true;
    requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
  }

  function sync() {
    const motion = enabled && !reduceQuery.matches;
    sky.classList.toggle('static', !motion);
    if (motion && !document.hidden) start();
    else {
      stop();
      cur.x = cur.y = 0;
      smoothScroll = scrollY;
      placeLayers();
      draw(performance.now());
    }
  }

  /* ---------- inputs ---------- */
  window.addEventListener('scroll', () => { scrollY = window.scrollY; if (!running) { smoothScroll = scrollY; } }, { passive: true });
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    target.x = (e.clientX / w) * 2 - 1;
    target.y = (e.clientY / h) * 2 - 1;
  }, { passive: true });
  document.addEventListener('pointerleave', () => { target.x = 0; target.y = 0; });
  window.addEventListener('deviceorientation', (e) => {
    if (e.gamma == null) return;
    target.x = Math.max(-1, Math.min(1, e.gamma / 30));
    target.y = Math.max(-1, Math.min(1, (e.beta - 45) / 30));
  }, { passive: true });
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', sync);
  reduceQuery.addEventListener && reduceQuery.addEventListener('change', sync);

  QM.sky = {
    setEnabled(v) { enabled = !!v; sync(); },
    refreshTheme() { readTheme(); draw(performance.now()); },
    jump() { scrollY = smoothScroll = window.scrollY; },
  };

  buildRidges();
  readTheme();
  resize();
  sync();
})();
