/* QuietMind — mood chart, mood mix and weekly rhythm. */
(function () {
  'use strict';
  const QM = (window.QM = window.QM || {});
  const { MOODS } = QM.store;
  const NS = 'http://www.w3.org/2000/svg';

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  QM.esc = esc;

  function el(name, attrs = {}, parent) {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) {
      const v = attrs[k];
      // CSS variables only resolve through style, not presentation attributes
      if (typeof v === 'string' && v.startsWith('var(')) n.style.setProperty(k, v);
      else n.setAttribute(k, v);
    }
    if (parent) parent.appendChild(n);
    return n;
  }

  /* days: [{key,date,entry}] oldest → newest */
  function lineChart(host, days, opts = {}) {
    host.innerHTML = '';
    const W = 720, H = 260, L = 44, R = 16, T = 18, B = 34;
    const iw = W - L - R, ih = H - T - B;
    const n = days.length;
    const x = (i) => L + (n === 1 ? iw / 2 : (i * iw) / (n - 1));
    const y = (m) => T + ih - ((m - 1) / 4) * ih;

    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-svg', role: 'img', 'aria-label': opts.label || 'Mood over time' });
    const defs = el('defs', {}, svg);
    const grad = el('linearGradient', { id: 'areaGrad', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el('stop', { offset: '0%', 'stop-color': 'var(--accent)', 'stop-opacity': 0.32 }, grad);
    el('stop', { offset: '100%', 'stop-color': 'var(--accent)', 'stop-opacity': 0 }, grad);
    const sgrad = el('linearGradient', { id: 'lineGrad', x1: 0, y1: 1, x2: 0, y2: 0, gradientUnits: 'userSpaceOnUse' }, defs);
    sgrad.setAttribute('y1', T + ih);
    sgrad.setAttribute('y2', T);
    [1, 2, 3, 4, 5].forEach((m, i) => el('stop', { offset: `${i * 25}%`, 'stop-color': MOODS[m].color }, sgrad));

    // grid + emoji axis
    const grid = el('g', { class: 'chart-grid' }, svg);
    for (let m = 1; m <= 5; m++) {
      el('line', { x1: L, x2: W - R, y1: y(m), y2: y(m) }, grid);
      const t = el('text', { x: 14, y: y(m) + 5, class: 'chart-emoji' }, svg);
      t.textContent = MOODS[m].emoji;
    }

    // x labels
    const lab = el('g', { class: 'chart-xlab' }, svg);
    days.forEach((d, i) => {
      let text = null;
      if (n <= 7) text = d.date.toLocaleDateString(undefined, { weekday: 'short' });
      else if (n <= 31) { if ((n - 1 - i) % 5 === 0) text = d.date.getDate(); }
      else if (d.date.getDate() === 1 || i === 0) text = d.date.toLocaleDateString(undefined, { month: 'short' });
      if (text != null) {
        const t = el('text', { x: x(i), y: H - 10 }, lab);
        t.textContent = text;
      }
    });

    // line & area through logged points; break line when gap > 7 days
    const pts = days.map((d, i) => (d.entry ? { i, x: x(i), y: y(d.entry.mood), d } : null)).filter(Boolean);
    const segs = [];
    let seg = [];
    pts.forEach((p, j) => {
      if (j && p.i - pts[j - 1].i > 7) { segs.push(seg); seg = []; }
      seg.push(p);
    });
    if (seg.length) segs.push(seg);

    segs.forEach((s) => {
      if (s.length < 2) return;
      let d = `M${s[0].x} ${s[0].y}`;
      for (let k = 1; k < s.length; k++) {
        const a = s[k - 1], b = s[k], mx = (a.x + b.x) / 2;
        d += ` C${mx} ${a.y}, ${mx} ${b.y}, ${b.x} ${b.y}`;
      }
      el('path', { d: `${d} L${s[s.length - 1].x} ${T + ih} L${s[0].x} ${T + ih} Z`, fill: 'url(#areaGrad)', class: 'chart-area' }, svg);
      const line = el('path', { d, class: 'chart-line', stroke: 'url(#lineGrad)' }, svg);
      requestAnimationFrame(() => {
        const len = line.getTotalLength ? line.getTotalLength() : 1000;
        line.style.strokeDasharray = len;
        line.style.strokeDashoffset = len;
        line.getBoundingClientRect();
        line.style.transition = 'stroke-dashoffset 1.1s cubic-bezier(.4,0,.2,1)';
        line.style.strokeDashoffset = 0;
      });
    });

    // average line
    if (pts.length) {
      const avg = pts.reduce((s, p) => s + p.d.entry.mood, 0) / pts.length;
      el('line', { x1: L, x2: W - R, y1: y(avg), y2: y(avg), class: 'chart-avg' }, svg);
    }

    const dots = el('g', {}, svg);
    pts.forEach((p) => {
      el('circle', { cx: p.x, cy: p.y, r: n > 31 ? 3 : 5, fill: MOODS[p.d.entry.mood].color, class: 'chart-dot', 'data-i': p.i }, dots);
    });

    // today marker
    el('circle', { cx: x(n - 1), cy: T + ih + 8, r: 2.5, class: 'chart-today' }, svg);

    // hover / touch columns
    const hit = el('g', {}, svg);
    const colW = n === 1 ? iw : iw / (n - 1);
    const tip = document.createElement('div');
    tip.className = 'chart-tip';
    const cursor = el('line', { class: 'chart-cursor', y1: T, y2: T + ih }, svg);
    days.forEach((d, i) => {
      const r = el('rect', { x: x(i) - colW / 2, y: T, width: colW, height: ih + B - 6, fill: 'transparent', tabindex: d.entry ? 0 : -1 }, hit);
      const show = () => {
        cursor.setAttribute('x1', x(i));
        cursor.setAttribute('x2', x(i));
        cursor.classList.add('on');
        const date = d.date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
        tip.innerHTML = d.entry
          ? `<strong>${date}</strong> · ${MOODS[d.entry.mood].emoji} ${MOODS[d.entry.mood].label}${d.entry.note ? `<em>“${esc(d.entry.note)}”</em>` : ''}`
          : `<strong>${date}</strong> · <span class="muted">nothing noted</span>`;
        const fx = x(i) / W;
        tip.style.left = `${fx * 100}%`;
        // keep the tooltip inside the card near the edges
        tip.style.setProperty('--tx', fx > 0.78 ? '-92%' : fx < 0.22 ? '-8%' : '-50%');
        tip.style.top = `${((d.entry ? y(d.entry.mood) : T + ih / 2) / H) * 100}%`;
        tip.classList.add('on');
      };
      const hide = () => { tip.classList.remove('on'); cursor.classList.remove('on'); };
      r.addEventListener('pointerenter', show);
      r.addEventListener('pointerdown', show);
      r.addEventListener('focus', show);
      r.addEventListener('pointerleave', hide);
      r.addEventListener('blur', hide);
      if (opts.onPick) r.addEventListener('click', () => opts.onPick(d));
    });

    host.appendChild(svg);
    host.appendChild(tip);
  }

  function mix(host, entries) {
    const counts = [0, 0, 0, 0, 0, 0];
    entries.forEach((e) => counts[e.mood]++);
    const total = entries.length || 1;
    let bar = '<div class="mix-bar">';
    for (let m = 1; m <= 5; m++) {
      if (counts[m]) bar += `<span style="flex:${counts[m]};background:${MOODS[m].color}" title="${MOODS[m].label}: ${counts[m]}"></span>`;
    }
    bar += '</div><ul class="mix-legend">';
    for (let m = 5; m >= 1; m--) {
      const pct = Math.round((counts[m] / total) * 100);
      bar += `<li><span class="dot" style="background:${MOODS[m].color}"></span>${MOODS[m].emoji} ${MOODS[m].label}<span class="muted">${counts[m]} · ${pct}%</span></li>`;
    }
    host.innerHTML = bar + '</ul>';
  }

  function rhythm(host, entries) {
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const by = names.map(() => []);
    entries.forEach((e) => by[e.date.getDay()].push(e.mood));
    host.innerHTML = names
      .map((nm, i) => {
        const v = by[i];
        const avg = v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
        const pct = avg ? 12 + ((avg - 1) / 4) * 88 : 0;
        const m = Math.round(avg);
        return `<div class="rhythm-col" title="${nm}: ${v.length ? avg.toFixed(1) + ' avg · ' + v.length + ' days' : 'no entries'}">
          <div class="rhythm-track"><div class="rhythm-fill" style="height:${pct}%;background:${m ? MOODS[m].color : 'transparent'}"></div></div>
          <span class="rhythm-emoji">${m ? MOODS[m].emoji : '·'}</span>
          <span class="rhythm-day">${nm[0]}</span>
        </div>`;
      })
      .join('');
  }

  QM.charts = { lineChart, mix, rhythm };
})();
