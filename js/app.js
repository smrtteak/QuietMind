/* QuietMind v2 — app: routing, views, PIN lock, settings. */
(function () {
  'use strict';
  const QM = window.QM;
  const S = QM.store;
  const { MOODS, TAGS, TAG_BY_ID, NOTE_MAX } = S;
  const esc = QM.esc;
  const $ = (id) => document.getElementById(id);

  /* =========================================================
     Small helpers
     ========================================================= */
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), 2600);
  }

  function confirmDialog(title, text, yes = 'Confirm', danger = true) {
    const d = $('confirm');
    $('confirmTitle').textContent = title;
    $('confirmText').textContent = text;
    const y = $('confirmYes');
    y.textContent = yes;
    y.className = 'btn ' + (danger ? 'danger' : 'primary');
    d.returnValue = '';
    d.showModal();
    return new Promise((res) => d.addEventListener('close', () => res(d.returnValue === 'yes'), { once: true }));
  }

  QM.confirm = confirmDialog;

  const buzz = (ms = 8) => navigator.vibrate && navigator.vibrate(ms);
  const fmtShort = (d) => d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const fmtLong = (d) => d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const isTyping = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);

  /* =========================================================
     Reusable pickers
     ========================================================= */
  function moodPicker(host, onChange) {
    let value = 0;
    host.innerHTML = MOODS.slice(1)
      .map((m) => `<button type="button" class="mood" role="radio" aria-checked="false" data-mood="${m.v}" style="--mc:${m.color}">
          <span class="mood-emoji">${m.emoji}</span><span class="mood-label">${m.label}</span></button>`)
      .join('');
    const btns = [...host.querySelectorAll('.mood')];
    function set(v, fromUser) {
      value = v;
      btns.forEach((b) => {
        const on = +b.dataset.mood === v;
        b.classList.toggle('active', on);
        b.setAttribute('aria-checked', on);
        b.tabIndex = on || (!v && b.dataset.mood === '1') ? 0 : -1;
      });
      if (fromUser) { buzz(); onChange && onChange(v); }
    }
    btns.forEach((b) => b.addEventListener('click', () => set(+b.dataset.mood, true)));
    host.addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      const dir = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
      const nv = Math.min(5, Math.max(1, (value || 3) + (value ? dir : 0)));
      set(nv, true);
      btns[nv - 1].focus();
    });
    set(0);
    return { get: () => value, set: (v) => set(v, false) };
  }

  function tagPicker(host, onChange) {
    let sel = new Set();
    host.innerHTML = TAGS.map((t) => `<button type="button" class="tag" data-tag="${t.id}" aria-pressed="false"><span>${t.emoji}</span>${t.label}</button>`).join('');
    const btns = [...host.querySelectorAll('.tag')];
    const paint = () => btns.forEach((b) => { const on = sel.has(b.dataset.tag); b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    btns.forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.tag;
      sel.has(id) ? sel.delete(id) : sel.add(id);
      paint();
      onChange && onChange();
    }));
    return { get: () => TAGS.map((t) => t.id).filter((id) => sel.has(id)), set: (arr) => { sel = new Set(arr || []); paint(); } };
  }

  function counter(textarea, out) {
    const upd = () => { out.textContent = `${textarea.value.length}/${NOTE_MAX}`; out.classList.toggle('near', textarea.value.length > NOTE_MAX - 20); };
    textarea.addEventListener('input', upd);
    return upd;
  }

  function entryItem(e) {
    const tags = e.tags.map((t) => `<span class="mini-tag">${TAG_BY_ID[t].emoji} ${TAG_BY_ID[t].label}</span>`).join('');
    return `<li><button type="button" class="entry" data-key="${e.key}" style="--mc:${MOODS[e.mood].color}">
      <span class="entry-mood" title="${MOODS[e.mood].label}">${MOODS[e.mood].emoji}</span>
      <span class="entry-body">
        <span class="entry-date">${fmtShort(e.date)} · <span class="muted">${MOODS[e.mood].label}</span></span>
        <span class="entry-note ${e.note ? '' : 'muted'}">${e.note ? esc(e.note) : 'No note — just noticed.'}</span>
        ${tags ? `<span class="entry-tags">${tags}</span>` : ''}
      </span></button></li>`;
  }
  function bindEntryList(ul) {
    ul.addEventListener('click', (e) => { const b = e.target.closest('.entry'); if (b) Editor.open(b.dataset.key); });
  }

  /* =========================================================
     Theme
     ========================================================= */
  const lightQuery = matchMedia('(prefers-color-scheme: light)');
  function applyTheme() {
    const pref = S.settings().theme;
    const t = pref === 'auto' ? (lightQuery.matches ? 'light' : 'dark') : pref;
    document.documentElement.setAttribute('data-theme', t);
    $('metaTheme').setAttribute('content', t === 'light' ? '#f4efe6' : '#0b0d17');
    document.querySelectorAll('#themeSeg button').forEach((b) => {
      const on = b.dataset.theme === pref;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on);
    });
    QM.sky.refreshTheme();
  }
  lightQuery.addEventListener && lightQuery.addEventListener('change', applyTheme);
  $('themeQuick').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    S.setSetting('theme', cur === 'dark' ? 'light' : 'dark');
  });

  /* =========================================================
     Router
     ========================================================= */
  const VIEWS = ['today', 'patterns', 'talk', 'breathe', 'settings'];
  let currentView = null;
  function route() {
    const name = (location.hash.replace(/^#\/?/, '') || 'today').split('?')[0];
    const view = VIEWS.includes(name) ? name : 'today';
    const changed = view !== currentView;
    currentView = view;
    document.querySelectorAll('.view').forEach((v) => (v.hidden = v.dataset.view !== view));
    document.querySelectorAll('[data-route]').forEach((a) => {
      const on = a.dataset.route === view;
      a.classList.toggle('active', on);
      on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
    });
    document.body.dataset.view = view;
    if (changed) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      QM.sky.jump();
      if (view !== 'breathe') Breathe.stop();
    }
    ({ today: Today.render, patterns: Patterns.render, talk: QM.chat.render, breathe: Breathe.render, settings: Settings.render })[view]();
    observeReveals();
  }
  window.addEventListener('hashchange', route);

  /* scroll reveal */
  const revealObs = 'IntersectionObserver' in window
    ? new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); revealObs.unobserve(e.target); } }), { rootMargin: '0px 0px -6% 0px', threshold: 0.06 })
    : null;
  function observeReveals() {
    document.querySelectorAll('.view:not([hidden]) .reveal:not(.in)').forEach((el) => (revealObs ? revealObs.observe(el) : el.classList.add('in')));
  }

  /* =========================================================
     TODAY
     ========================================================= */
  const QUOTES = [
    'Rest is not a reward. It is part of the rhythm.',
    'You don’t have to feel better to have done well today.',
    'Noticing is already a kind of care.',
    'Some days are for growing. Some are for getting through.',
    'Be as gentle with yourself as you would be with a friend.',
    'A heavy day is still a day you showed up for.',
    'There is no streak to keep. Only today to notice.',
    'Small, quiet moments count too.',
    'Feelings are weather, not climate.',
    'You can begin again at any moment.',
  ];
  const PROMPTS = [
    'A walk after lunch, a hard call, the light through the window…',
    'A conversation, a meal, a moment of quiet…',
    'Something that surprised you, or drained you…',
    'Who or what took up space in your head today?',
    'One small thing you’d like to remember…',
    'What did your body need today?',
    'Something you’re carrying, or something you put down…',
  ];

  const Today = (function () {
    const note = $('todayNote');
    const save = $('todaySave');
    const status = $('todayStatus');
    const del = $('todayDelete');
    let dirty = false;
    const updCount = counter(note, $('todayCount'));
    const moods = moodPicker($('todayMoods'), () => { dirty = true; refreshState(); });
    const tags = tagPicker($('todayTags'), () => { dirty = true; refreshState(); });
    note.addEventListener('input', () => { dirty = true; refreshState(); });

    function refreshState() {
      const existing = S.get(S.dateKey());
      const m = moods.get();
      save.disabled = !m || (existing && !dirty);
      save.textContent = existing ? 'Update' : 'Save';
      del.hidden = !existing;
      if (!m) status.innerHTML = 'Choose a mood to save.';
      else if (existing && !dirty) status.innerHTML = '<span class="ok">✓</span> Saved for today';
      else if (existing) status.innerHTML = 'Unsaved changes';
      else status.innerHTML = 'Ready when you are.';
    }

    function load() {
      const e = S.get(S.dateKey());
      moods.set(e ? e.mood : 0);
      note.value = e ? e.note : '';
      tags.set(e ? e.tags : []);
      dirty = false;
      updCount();
      refreshState();
    }

    function doSave() {
      const m = moods.get();
      if (!m || save.disabled) return;
      const had = !!S.get(S.dateKey());
      S.put(S.dateKey(), { mood: m, note: note.value, tags: tags.get() });
      dirty = false;
      refreshState();
      save.classList.add('pulse');
      setTimeout(() => save.classList.remove('pulse'), 700);
      toast(had ? 'Updated quietly 🌿' : 'Saved quietly 🌿');
      renderRecent();
      renderNudge();
    }
    save.addEventListener('click', doSave);
    del.addEventListener('click', async () => {
      if (await confirmDialog('Remove today’s check-in?', 'This only removes today’s entry. You can always check in again.', 'Remove')) {
        S.remove(S.dateKey());
        load();
        renderRecent();
        renderNudge();
        toast('Removed');
      }
    });

    document.addEventListener('keydown', (e) => {
      if (currentView !== 'today' || document.body.classList.contains('locked') || document.querySelector('dialog[open]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); doSave(); return; }
      if (!isTyping() && /^[1-5]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        moods.set(+e.key);
        dirty = true;
        refreshState();
        buzz();
      }
    });

    function renderHeader() {
      const now = new Date();
      $('todayDate').textContent = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).replace(',', ' ·');
      const h = now.getHours();
      $('greeting').textContent = h < 5 ? 'Still up' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : h < 22 ? 'Good evening' : 'Good night';
      const name = S.settings().name.trim();
      $('greetName').textContent = name ? `, ${name}` : '';
      const dayIdx = Math.floor(S.startOfDay(now) / 86400000);
      note.placeholder = PROMPTS[dayIdx % PROMPTS.length];
      $('quote').textContent = QUOTES[dayIdx % QUOTES.length];
    }

    function renderRecent() {
      const l = S.list().reverse().slice(0, 5);
      $('recentWrap').hidden = !l.length;
      $('recentList').innerHTML = l.map(entryItem).join('');
    }

    function renderNudge() {
      const show = S.settings().nudges && !S.get(S.dateKey()) && !S.nudgeDismissedToday();
      $('nudge').hidden = !show;
    }
    $('nudgeClose').addEventListener('click', () => { S.dismissNudge(); renderNudge(); });
    $('addPast').addEventListener('click', () => Editor.open(null));
    bindEntryList($('recentList'));

    let lastDay = S.dateKey();
    function render() {
      if (S.dateKey() !== lastDay || !dirty) { lastDay = S.dateKey(); load(); }
      renderHeader();
      renderRecent();
      renderNudge();
    }
    // the date may roll over while the app stays open
    setInterval(() => { if (S.dateKey() !== lastDay && currentView === 'today') { dirty = false; render(); } }, 60000);

    return { render, load };
  })();

  /* =========================================================
     EDITOR (past days, edits, deletes)
     ========================================================= */
  const Editor = (function () {
    const dlg = $('editor');
    const dateIn = $('editorDate');
    const note = $('editorNote');
    const updCount = counter(note, $('editorCount'));
    const moods = moodPicker($('editorMoods'));
    const tags = tagPicker($('editorTags'));
    let key = null;

    function fill(k) {
      const e = S.get(k);
      moods.set(e ? e.mood : 0);
      note.value = e ? e.note : '';
      tags.set(e ? e.tags : []);
      updCount();
      $('editorDelete').hidden = !e;
      $('editorSub').textContent = e ? 'Edit or remove this reflection.' : 'Nothing noted for this day yet.';
    }

    function open(k) {
      const fixed = !!k;
      key = k || S.dateKey(S.addDays(new Date(), -1));
      dateIn.max = S.dateKey();
      dateIn.value = key;
      dateIn.hidden = fixed;
      $('editorDateLabel').hidden = fixed;
      $('editorTitle').textContent = fixed ? fmtLong(S.parseKey(key)) : 'Add a reflection';
      fill(key);
      dlg.showModal();
    }
    dateIn.addEventListener('change', () => {
      if (!dateIn.value) return;
      if (dateIn.value > S.dateKey()) dateIn.value = S.dateKey();
      key = dateIn.value;
      fill(key);
    });

    $('editorSave').addEventListener('click', () => {
      if (!moods.get()) { toast('Pick a mood first'); return; }
      S.put(key, { mood: moods.get(), note: note.value, tags: tags.get() });
      dlg.close();
      toast('Saved quietly 🌿');
    });
    $('editorDelete').addEventListener('click', async () => {
      dlg.close();
      if (await confirmDialog('Delete this reflection?', `${fmtLong(S.parseKey(key))} will be removed. This can’t be undone.`, 'Delete')) {
        S.remove(key);
        toast('Deleted');
      } else dlg.showModal();
    });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    return { open };
  })();

  /* any data change refreshes the visible view */
  QM.on('entries', () => {
    if (currentView === 'today') { Today.render(); }
    else if (currentView === 'patterns') Patterns.render();
    else if (currentView === 'settings') Settings.render();
  });

  /* =========================================================
     PATTERNS
     ========================================================= */
  const Patterns = (function () {
    let range = 7;
    let calMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    let selectedDay = S.dateKey();
    let pageSize = 20;
    const moodFilter = new Set();

    $('rangeSeg').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      range = +b.dataset.range;
      $('rangeSeg').querySelectorAll('button').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-selected', x === b); });
      renderChart();
    });

    function renderStats(all) {
      const last30 = S.inRange(30).filter((d) => d.entry).map((d) => d.entry);
      const avg30 = S.average(last30);
      const counts = [0, 0, 0, 0, 0, 0];
      all.forEach((e) => counts[e.mood]++);
      let most = 1;
      for (let m = 2; m <= 5; m++) if (counts[m] > counts[most]) most = m;
      const days = S.daysUsed() + 1;
      $('stats').innerHTML = [
        ['Reflections', all.length, 'all time'],
        ['Days with you', days, 'since you began'],
        ['30-day average', last30.length ? MOODS[Math.round(avg30)].emoji + ' ' + avg30.toFixed(1) : '—', last30.length ? MOODS[Math.round(avg30)].label.toLowerCase() : 'no entries'],
        ['Felt most', MOODS[most].emoji, MOODS[most].label.toLowerCase()],
      ].map(([k, v, s]) => `<div class="stat"><span class="stat-k">${k}</span><span class="stat-v">${v}</span><span class="stat-s">${s}</span></div>`).join('');
    }

    function renderChart() {
      const days = S.inRange(range);
      QM.charts.lineChart($('chart'), days, { onPick: (d) => d.key <= S.dateKey() && Editor.open(d.key), label: `Mood over the last ${range} days` });
      const logged = days.filter((d) => d.entry);
      if (logged.length) {
        const avg = S.average(logged.map((d) => d.entry));
        const m = MOODS[Math.round(avg)];
        $('chartFoot').innerHTML = `Average over this window: ${m.emoji} ${m.label.toLowerCase()} <span class="muted">(${avg.toFixed(1)})</span> · ${logged.length}/${range} days logged`;
      } else {
        $('chartFoot').textContent = `Nothing logged in the last ${range} days — that’s okay.`;
      }
    }

    function insight(all) {
      const icon = $('insightIcon'), text = $('insightText');
      const set = (i, h) => { icon.textContent = i; text.innerHTML = h; };
      if (all.length < 3) return set('🌱', `<strong>Just getting started.</strong> ${all.length === 1 ? 'One reflection so far.' : plural(all.length, 'reflection') + ' so far.'} Patterns tend to appear after about a week.`);

      const names = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
      const recent = all.slice(-60);
      const ideas = [];

      // weekday pattern
      if (recent.length >= 7) {
        const by = {};
        recent.forEach((e) => (by[e.date.getDay()] = by[e.date.getDay()] || []).push(e.mood));
        const avgs = Object.entries(by).filter(([, v]) => v.length >= 2).map(([d, v]) => ({ d: +d, a: v.reduce((x, y) => x + y, 0) / v.length }));
        if (avgs.length >= 3) {
          avgs.sort((a, b) => a.a - b.a);
          const lo = avgs[0], hi = avgs[avgs.length - 1];
          if (hi.a - lo.a >= 0.8) ideas.push([MOODS[Math.round(hi.a)].emoji, `<strong>A weekly rhythm:</strong> ${names[hi.d]} tend to feel ${MOODS[Math.round(hi.a)].label.toLowerCase()}, while ${names[lo.d]} often feel ${MOODS[Math.round(lo.a)].label.toLowerCase()}. Worth being extra gentle then.`]);
        }
      }
      // recent trend
      if (all.length >= 8) {
        const r = S.average(all.slice(-5)), e = S.average(all.slice(-15, -5));
        if (r - e > 0.5) ideas.push(['🌸', `<strong>Things have been lifting.</strong> Your last few check-ins average ${r.toFixed(1)}, up from ${e.toFixed(1)} before.`]);
        else if (e - r > 0.5) ideas.push(['🌫️', `<strong>Things have felt heavier lately.</strong> Recent days average ${r.toFixed(1)}, down from ${e.toFixed(1)}. That’s worth noticing — and being kind about.`]);
      }
      // tags
      const tagStats = tagStatsFor(recent);
      const overall = S.average(recent);
      const lift = tagStats.filter((t) => t.n >= 3 && t.avg - overall >= 0.5).sort((a, b) => b.avg - a.avg)[0];
      const drag = tagStats.filter((t) => t.n >= 3 && overall - t.avg >= 0.5).sort((a, b) => a.avg - b.avg)[0];
      if (lift) ideas.push([lift.tag.emoji, `<strong>${lift.tag.label} seems to help.</strong> Days with it average ${lift.avg.toFixed(1)}, compared with ${overall.toFixed(1)} overall.`]);
      if (drag) ideas.push([drag.tag.emoji, `<strong>${drag.tag.label} days weigh a little more.</strong> They average ${drag.avg.toFixed(1)}, compared with ${overall.toFixed(1)} overall.`]);

      if (ideas.length) {
        const pick = ideas[Math.floor(S.startOfDay() / 86400000) % ideas.length];
        return set(pick[0], pick[1]);
      }
      const m = MOODS[Math.round(overall)];
      set(m.emoji, `<strong>Overall:</strong> ${plural(recent.length, 'check-in')} averaging <strong>${m.label.toLowerCase()}</strong> (${overall.toFixed(1)}/5). Keep noticing.`);
    }

    function tagStatsFor(entries) {
      const map = {};
      entries.forEach((e) => e.tags.forEach((t) => (map[t] = map[t] || []).push(e.mood)));
      return Object.entries(map).map(([t, v]) => ({ tag: TAG_BY_ID[t], n: v.length, avg: v.reduce((a, b) => a + b, 0) / v.length }));
    }

    function renderTags(all) {
      const st = tagStatsFor(all).sort((a, b) => b.n - a.n);
      $('tagCard').hidden = !st.length;
      if (!st.length) return;
      const max = st[0].n;
      $('tagInsights').innerHTML = st.map((t) => {
        const m = MOODS[Math.round(t.avg)];
        return `<div class="ti"><span class="ti-name">${t.tag.emoji} ${t.tag.label}</span>
          <span class="ti-bar"><span style="width:${(t.n / max) * 100}%;background:${m.color}"></span></span>
          <span class="ti-meta">${t.n}× · ${m.emoji} ${t.avg.toFixed(1)}</span></div>`;
      }).join('');
    }

    function renderCalendar() {
      const y = calMonth.getFullYear(), mo = calMonth.getMonth();
      $('calMonth').textContent = calMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      const first = new Date(y, mo, 1).getDay();
      const n = new Date(y, mo + 1, 0).getDate();
      const today = S.dateKey();
      let html = '';
      for (let i = 0; i < first; i++) html += '<span class="cal-cell blank"></span>';
      for (let d = 1; d <= n; d++) {
        const k = S.dateKey(new Date(y, mo, d));
        const e = S.get(k);
        const cls = ['cal-cell', e ? 'has' : '', k === today ? 'today' : '', k === selectedDay ? 'sel' : '', k > today ? 'future' : ''].join(' ');
        html += `<button type="button" class="${cls}" data-key="${k}" ${k > today ? 'disabled' : ''} style="${e ? `--mc:${MOODS[e.mood].color}` : ''}" aria-label="${fmtLong(new Date(y, mo, d))}${e ? ', ' + MOODS[e.mood].label : ''}">
          ${e ? `<span class="cal-emoji">${MOODS[e.mood].emoji}</span><span class="cal-num small">${d}</span>` : `<span class="cal-num">${d}</span>`}</button>`;
      }
      $('calGrid').innerHTML = html;
      const now = new Date();
      $('calNext').disabled = y > now.getFullYear() || (y === now.getFullYear() && mo >= now.getMonth());
      renderDayDetail();
    }

    function renderDayDetail() {
      const box = $('dayDetail');
      const k = selectedDay;
      const d = S.parseKey(k);
      if (d.getMonth() !== calMonth.getMonth() || d.getFullYear() !== calMonth.getFullYear()) { box.hidden = true; return; }
      const e = S.get(k);
      box.hidden = false;
      box.innerHTML = e
        ? `<div class="dd-head"><strong>${fmtLong(d)}</strong><span class="dd-mood" style="--mc:${MOODS[e.mood].color}">${MOODS[e.mood].emoji} ${MOODS[e.mood].label}</span></div>
           ${e.note ? `<p class="dd-note">“${esc(e.note)}”</p>` : '<p class="muted">No note — just noticed.</p>'}
           ${e.tags.length ? `<div class="entry-tags">${e.tags.map((t) => `<span class="mini-tag">${TAG_BY_ID[t].emoji} ${TAG_BY_ID[t].label}</span>`).join('')}</div>` : ''}
           <button class="btn ghost small" type="button" data-edit="${k}">Edit</button>`
        : `<div class="dd-head"><strong>${fmtLong(d)}</strong></div><p class="muted">Nothing noted — and that’s okay.</p>
           <button class="btn ghost small" type="button" data-edit="${k}">Add a reflection</button>`;
    }
    $('dayDetail').addEventListener('click', (e) => {
      const b = e.target.closest('[data-edit]');
      if (!b) return;
      if (b.dataset.edit === S.dateKey()) { location.hash = '#/'; return; }
      Editor.open(b.dataset.edit);
    });
    $('calGrid').addEventListener('click', (e) => {
      const b = e.target.closest('.cal-cell[data-key]');
      if (!b || b.disabled) return;
      selectedDay = b.dataset.key;
      $('calGrid').querySelectorAll('.sel').forEach((x) => x.classList.remove('sel'));
      b.classList.add('sel');
      renderDayDetail();
    });
    $('calPrev').addEventListener('click', () => { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1); renderCalendar(); });
    $('calNext').addEventListener('click', () => { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1); renderCalendar(); });
    $('calToday').addEventListener('click', () => { const n = new Date(); calMonth = new Date(n.getFullYear(), n.getMonth(), 1); selectedDay = S.dateKey(); renderCalendar(); });

    // all reflections w/ search + mood filter
    $('moodFilter').innerHTML = MOODS.slice(1).map((m) => `<button type="button" class="chip" data-mood="${m.v}" aria-pressed="false" title="${m.label}">${m.emoji}<span class="sr">${m.label}</span></button>`).join('');
    $('moodFilter').addEventListener('click', (e) => {
      const b = e.target.closest('.chip');
      if (!b) return;
      const v = +b.dataset.mood;
      moodFilter.has(v) ? moodFilter.delete(v) : moodFilter.add(v);
      b.classList.toggle('active', moodFilter.has(v));
      b.setAttribute('aria-pressed', moodFilter.has(v));
      pageSize = 20;
      renderList();
    });
    let searchT;
    $('search').addEventListener('input', () => { clearTimeout(searchT); searchT = setTimeout(() => { pageSize = 20; renderList(); }, 120); });
    $('moreBtn').addEventListener('click', () => { pageSize += 20; renderList(); });
    bindEntryList($('allList'));

    function renderList() {
      const q = $('search').value.trim().toLowerCase();
      const l = S.list().reverse().filter((e) => {
        if (moodFilter.size && !moodFilter.has(e.mood)) return false;
        if (!q) return true;
        const hay = [e.note, MOODS[e.mood].label, fmtLong(e.date), ...e.tags.map((t) => TAG_BY_ID[t].label)].join(' ').toLowerCase();
        return hay.includes(q);
      });
      $('allList').innerHTML = l.length ? l.slice(0, pageSize).map(entryItem).join('') : '<li class="muted empty-line">No reflections match.</li>';
      $('moreBtn').hidden = l.length <= pageSize;
    }

    function render() {
      const all = S.list();
      $('patternsEmpty').hidden = !!all.length;
      $('patternsBody').hidden = !all.length;
      $('patternsSub').textContent = all.length
        ? `A gentle look at how your days have been across ${plural(all.length, 'reflection')}.`
        : 'A gentle look at how your days have been.';
      if (!all.length) return;
      renderStats(all);
      renderChart();
      insight(all);
      QM.charts.mix($('mix'), all);
      QM.charts.rhythm($('rhythm'), all);
      renderTags(all);
      renderCalendar();
      renderList();
    }
    return { render };
  })();

  /* =========================================================
     BREATHE
     ========================================================= */
  const Breathe = (function () {
    const PATTERNS = [
      { id: 'calm', name: 'Calm', steps: [4, 0, 6, 0], desc: 'In for 4, out for 6. A longer exhale tells your body it’s safe to slow down.' },
      { id: 'box', name: 'Box', steps: [4, 4, 4, 4], desc: 'In 4, hold 4, out 4, hold 4. Steady and grounding.' },
      { id: '478', name: '4·7·8', steps: [4, 7, 8, 0], desc: 'In 4, hold 7, out 8. Helpful when winding down for sleep.' },
    ];
    const PHASES = ['Breathe in', 'Hold', 'Breathe out', 'Hold'];
    let pattern = PATTERNS[0];
    let minutes = 3;
    let running = false;
    let timers = [];
    let endAt = 0;
    let tick;
    const orb = $('orb');

    $('breathPatterns').innerHTML = PATTERNS.map((p, i) => `<button role="tab" data-id="${p.id}" class="${i ? '' : 'active'}">${p.name}</button>`).join('');
    $('breathPatterns').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      pattern = PATTERNS.find((p) => p.id === b.dataset.id);
      $('breathPatterns').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
      $('breathDesc').textContent = pattern.desc;
      if (running) { stop(); start(); }
    });
    $('breathLength').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      minutes = +b.dataset.min;
      $('breathLength').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    });
    $('breathStart').addEventListener('click', () => (running ? stop(true) : start()));

    function later(fn, ms) { timers.push(setTimeout(fn, ms)); }

    function runPhase(i) {
      if (!running) return;
      if (Date.now() >= endAt && i === 0) return finish();
      const secs = pattern.steps[i];
      if (!secs) return runPhase((i + 1) % 4);
      $('orbPhase').textContent = PHASES[i];
      orb.style.transitionDuration = `${secs}s`;
      if (i === 0) orb.classList.add('big');
      if (i === 2) orb.classList.remove('big');
      orb.dataset.phase = i;
      let left = secs;
      $('orbCount').textContent = left;
      for (let s = 1; s < secs; s++) later(() => { $('orbCount').textContent = secs - s; }, s * 1000);
      if (i === 0 || i === 2) buzz(12);
      later(() => runPhase((i + 1) % 4), secs * 1000);
    }

    function start() {
      running = true;
      endAt = Date.now() + minutes * 60000;
      $('breathStart').textContent = 'Stop';
      document.body.classList.add('breathing');
      updateProgress();
      tick = setInterval(updateProgress, 1000);
      runPhase(0);
    }
    function updateProgress() {
      const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      $('breathProgress').textContent = running ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} remaining` : '';
    }
    function stop(user) {
      running = false;
      timers.forEach(clearTimeout);
      timers = [];
      clearInterval(tick);
      orb.style.transitionDuration = '1.2s';
      orb.classList.remove('big');
      $('breathStart').textContent = 'Begin';
      $('orbPhase').textContent = user ? 'Paused' : 'Ready';
      $('orbCount').textContent = '';
      $('breathProgress').textContent = '';
      document.body.classList.remove('breathing');
    }
    function finish() {
      stop();
      $('orbPhase').textContent = 'Well done';
      $('breathProgress').textContent = 'Take that calm with you. 🌙';
      buzz(30);
    }
    function render() { $('breathDesc').textContent = pattern.desc; }
    return { render, stop };
  })();

  /* =========================================================
     PIN pad (used by the lock screen and settings)
     ========================================================= */
  function pinPad(host, { label, onComplete }) {
    let val = '';
    host.innerHTML = `<p class="pin-label">${label}</p><div class="pin-dots" aria-hidden="true">${'<span></span>'.repeat(4)}</div>
      <p class="pin-msg" role="alert"></p>
      <div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-k="${n}">${n}</button>`).join('')}
      <span></span><button type="button" data-k="0">0</button><button type="button" data-k="del" aria-label="Delete">⌫</button></div>`;
    const dots = [...host.querySelectorAll('.pin-dots span')];
    const lbl = host.querySelector('.pin-label');
    const msg = host.querySelector('.pin-msg');
    let busy = false;
    const paint = () => dots.forEach((d, i) => d.classList.toggle('on', i < val.length));
    async function press(k) {
      if (busy) return;
      if (k === 'del') val = val.slice(0, -1);
      else if (val.length < 4) val += k;
      paint();
      buzz(5);
      if (val.length === 4) {
        busy = true;
        const v = val;
        await new Promise((r) => setTimeout(r, 120));
        await onComplete(v, api);
        busy = false;
      }
    }
    host.querySelector('.keys').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) press(b.dataset.k); });
    const onKey = (e) => {
      if (!host.isConnected || host.closest('[hidden]') || !host.offsetParent) return;
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('del');
    };
    document.addEventListener('keydown', onKey);
    const api = {
      reset(newLabel) { val = ''; paint(); msg.textContent = ''; if (newLabel) lbl.textContent = newLabel; },
      error(text) {
        msg.textContent = text;
        host.classList.remove('shake');
        void host.offsetWidth;
        host.classList.add('shake');
        buzz([20, 40, 20]);
        val = '';
        paint();
      },
      destroy() { document.removeEventListener('keydown', onKey); },
    };
    return api;
  }

  /* =========================================================
     LOCK
     ========================================================= */
  const Lock = (function () {
    let pad = null;
    let hiddenAt = 0;
    function lock() {
      if (!S.hasPin()) return;
      document.querySelectorAll('dialog[open]').forEach((d) => d.close());
      Breathe.stop();
      document.body.classList.add('locked');
      $('lock').hidden = false;
      pad && pad.destroy();
      pad = pinPad($('lockPad'), {
        label: 'Enter your PIN',
        onComplete: async (v, p) => {
          if (await S.checkPin(v)) unlock();
          else p.error('That’s not it. Try again.');
        },
      });
    }
    function unlock() {
      $('lock').classList.add('leaving');
      setTimeout(() => {
        $('lock').hidden = true;
        $('lock').classList.remove('leaving');
        document.body.classList.remove('locked');
        document.documentElement.classList.remove('locked-boot');
        pad && pad.destroy();
        pad = null;
      }, 450);
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && S.hasPin()) {
        const mins = S.settings().autoLock;
        if (mins > 0 && Date.now() - hiddenAt >= mins * 60000) lock();
      }
    });
    $('lockNow').addEventListener('click', lock);
    $('forgotPin').addEventListener('click', async () => {
      const ok = await confirmDialog('Reset QuietMind?', 'Without your PIN the only way back in is to start fresh. This permanently erases every reflection on this device.', 'Erase and reset');
      if (!ok) return;
      S.clearAll();
      S.removePin();
      QM.chat.clear();
      unlock();
      syncLockBtn();
      toast('QuietMind has been reset');
    });
    return { lock };
  })();

  function syncLockBtn() { $('lockNow').hidden = !S.hasPin(); }

  /* =========================================================
     SETTINGS
     ========================================================= */
  const Settings = (function () {
    let reportDays = 7;
    let pad = null;
    const WINDOWS = [1, 2, 3, 4, 5, 6, 7, 14, 30, 90];

    $('themeSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) S.setSetting('theme', b.dataset.theme); });

    function switchSync(el, on) { el.setAttribute('aria-checked', on); el.classList.toggle('on', on); }
    $('parallaxSwitch').addEventListener('click', () => S.setSetting('parallax', !S.settings().parallax));
    $('nudgeSwitch').addEventListener('click', () => S.setSetting('nudges', !S.settings().nudges));
    $('chatContextSwitch').addEventListener('click', () => S.setSetting('chatContext', !S.settings().chatContext));
    $('chatClearBtn').addEventListener('click', async () => {
      if (!QM.chat.hasHistory()) return toast('No conversation to delete');
      if (await confirmDialog('Delete conversation?', 'Your conversation with the companion will be removed from this device.', 'Delete')) {
        QM.chat.clear();
        toast('Conversation deleted');
      }
    });
    $('chatResetConsent').addEventListener('click', () => { QM.chat.revokeConsent(); location.hash = '#/talk'; });
    let nameT;
    $('nameInput').addEventListener('input', (e) => { clearTimeout(nameT); nameT = setTimeout(() => S.setSetting('name', e.target.value.trim()), 250); });

    /* PIN states: idle | set-1 | set-2 | verify-change | verify-remove */
    function pinIdle() {
      pad && pad.destroy();
      pad = null;
      const has = S.hasPin();
      const lockSel = [0, 1, 5, 15, 60].map((m) => `<option value="${m}" ${S.settings().autoLock === m ? 'selected' : ''}>${m === 0 ? 'Only when reopened' : m === 1 ? 'After 1 minute away' : `After ${m} minutes away`}</option>`).join('');
      $('pinArea').innerHTML = has
        ? `<div class="row"><div><span>PIN lock is on</span><p class="row-sub">QuietMind asks for your PIN each time it opens.</p></div><span class="pill-ok">On</span></div>
           <div class="row"><label for="autoLock">Lock again</label><select id="autoLock" class="text-input">${lockSel}</select></div>
           <div class="row-actions wrap"><button class="btn ghost" data-pin="lock">Lock now</button><button class="btn ghost" data-pin="change">Change PIN</button><button class="btn danger ghost" data-pin="remove">Turn off</button></div>`
        : `<button class="btn ghost with-icon" data-pin="setup"><svg viewBox="0 0 24 24"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>Set up a PIN lock</button>`;
      const al = $('autoLock');
      al && al.addEventListener('change', () => S.setSetting('autoLock', +al.value));
    }

    function pinFlow(mode) {
      $('pinArea').innerHTML = '<div class="pinpad inline" id="setPad"></div><button class="link-btn" type="button" data-pin="cancel">Cancel</button>';
      let first = '';
      const needsVerify = mode === 'change' || mode === 'remove';
      let stage = needsVerify ? 'verify' : 'new';
      pad && pad.destroy();
      pad = pinPad($('setPad'), {
        label: needsVerify ? 'Enter your current PIN' : 'Enter a 4-digit PIN',
        onComplete: async (v, p) => {
          if (stage === 'verify') {
            if (!(await S.checkPin(v))) return p.error('That’s not your current PIN.');
            if (mode === 'remove') {
              S.removePin();
              syncLockBtn();
              toast('PIN lock turned off');
              return pinIdle();
            }
            stage = 'new';
            return p.reset('Enter a new 4-digit PIN');
          }
          if (stage === 'new') { first = v; stage = 'confirm'; return p.reset('Enter it once more to confirm'); }
          if (v !== first) { stage = 'new'; first = ''; p.error('Those didn’t match. Let’s start again.'); setTimeout(() => p.reset('Enter a 4-digit PIN'), 1200); return; }
          await S.setPin(v);
          syncLockBtn();
          toast('PIN set 🔒');
          pinIdle();
        },
      });
    }

    $('pinArea').addEventListener('click', (e) => {
      const b = e.target.closest('[data-pin]');
      if (!b) return;
      const a = b.dataset.pin;
      if (a === 'setup') pinFlow('setup');
      else if (a === 'change') pinFlow('change');
      else if (a === 'remove') pinFlow('remove');
      else if (a === 'lock') Lock.lock();
      else if (a === 'cancel') pinIdle();
    });

    /* report */
    function renderReport() {
      const used = S.daysUsed();
      $('reportNote').innerHTML = `You’ve been here for <strong>${plural(used, 'day')}</strong>. A report for a given window appears once you’ve used QuietMind for at least as many days as the window covers.`;
      if (used >= 1 && reportDays > used) reportDays = WINDOWS.filter((w) => w <= used).pop();
      $('reportWindows').innerHTML = WINDOWS.map((w) => `<button type="button" class="chip ${w === reportDays ? 'active' : ''}" data-w="${w}" role="radio" aria-checked="${w === reportDays}" ${w > used ? 'disabled' : ''}>${w}${w > 7 ? 'd' : ''}</button>`).join('');
      const ok = reportDays <= used;
      $('reportPdf').disabled = !ok;
      $('reportPrint').disabled = !ok;
      $('reportHint').textContent = ok
        ? `Your ${reportDays}-day reflection is ready.`
        : `Check back after ${plural(reportDays - used, 'more day')} to unlock a ${reportDays}-day reflection.`;
    }
    $('reportWindows').addEventListener('click', (e) => {
      const b = e.target.closest('.chip');
      if (!b || b.disabled) return;
      reportDays = +b.dataset.w;
      renderReport();
    });
    $('reportPdf').addEventListener('click', () => {
      const n = QM.report.pdf(reportDays);
      if (n === false) {
        toast('PDF tools didn’t load — opening a print view instead');
        QM.report.print(reportDays);
      } else toast(`Report downloaded · ${n === 1 ? '1 entry' : n + ' entries'}`);
    });
    $('reportPrint').addEventListener('click', () => { if (!QM.report.print(reportDays)) toast('Allow pop-ups to open the print view'); });

    /* data */
    function download(name, text, type) {
      const url = URL.createObjectURL(new Blob([text], { type }));
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    $('exportJson').addEventListener('click', () => {
      if (!S.list().length) return toast('Nothing to export yet');
      download(`quietmind-backup-${S.dateKey()}.json`, JSON.stringify(S.exportData(), null, 2), 'application/json');
      toast('Backup downloaded');
    });
    $('exportCsv').addEventListener('click', () => {
      const l = S.list();
      if (!l.length) return toast('Nothing to export yet');
      const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
      const rows = [['date', 'weekday', 'mood', 'mood_label', 'tags', 'note'].join(',')].concat(
        l.map((e) => [e.key, e.date.toLocaleDateString('en-US', { weekday: 'long' }), e.mood, MOODS[e.mood].label, q(e.tags.map((t) => TAG_BY_ID[t].label).join('; ')), q(e.note)].join(','))
      );
      download(`quietmind-${S.dateKey()}.csv`, rows.join('\n'), 'text/csv');
      toast('Spreadsheet downloaded');
    });
    $('importJson').addEventListener('click', () => $('importFile').click());
    $('importFile').addEventListener('change', (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const n = S.importData(JSON.parse(r.result));
          toast(n ? `Imported ${plural(n, 'reflection')}` : 'No reflections found in that file');
        } catch (err) {
          toast('Couldn’t read that file');
        }
      };
      r.readAsText(f);
    });
    $('clearAll').addEventListener('click', async () => {
      if (!S.list().length && !QM.chat.hasHistory()) return toast('Nothing to clear');
      if (await confirmDialog('Clear everything?', 'Every reflection and your companion conversation on this device will be erased. Consider exporting a backup first. This can’t be undone.', 'Clear everything')) {
        S.clearAll();
        QM.chat.clear();
        Today.load();
        toast('All reflections cleared');
      }
    });

    function render() {
      const s = S.settings();
      switchSync($('parallaxSwitch'), s.parallax);
      switchSync($('nudgeSwitch'), s.nudges);
      switchSync($('chatContextSwitch'), !!s.chatContext);
      if (document.activeElement !== $('nameInput')) $('nameInput').value = s.name;
      if (!pad) pinIdle();
      renderReport();
    }
    return { render, pinIdle };
  })();

  QM.on('settings', ({ key }) => {
    if (key === 'theme') applyTheme();
    if (key === 'parallax') QM.sky.setEnabled(S.settings().parallax);
    if (key === 'autoLock') return;
    if (currentView === 'settings') Settings.render();
    if (key === 'nudges' || key === 'name') Today.render();
  });

  /* =========================================================
     Boot
     ========================================================= */
  // close modals on backdrop click
  $('confirm').addEventListener('click', (e) => { if (e.target === $('confirm')) $('confirm').close('no'); });

  applyTheme();
  QM.sky.setEnabled(S.settings().parallax);
  syncLockBtn();
  S.firstUse();
  route();
  if (S.hasPin()) Lock.lock();
  requestAnimationFrame(() => document.body.classList.add('ready'));

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
