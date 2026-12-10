/* QuietMind — Talk: a gentle AI companion powered by Gemini (via /api/chat).
   Conversation history stays on this device. Messages are sent to the
   QuietMind server function, which forwards them to Google Gemini. */
(function () {
  'use strict';
  const QM = (window.QM = window.QM || {});
  const S = QM.store;
  const esc = QM.esc;
  const $ = (id) => document.getElementById(id);

  const KEY = 'quietmind.v2.chat';
  const CONSENT = 'quietmind.v2.chatConsent';
  const MAX_KEEP = 80;
  const SEND_LAST = 20;

  const CRISIS = /\b(kill(ing)? my ?self|suicid\w*|end (it all|my life|things)|want(ed)? to die|wish i (was|were) dead|better off dead|self[- ]?harm\w*|hurt(ing)? my ?self|cut(ting)? my ?self|no reason to live|overdos\w*|can'?t go on|don'?t want to (live|be here|exist))\b/i;

  const SUGGESTIONS = [
    'I’m feeling overwhelmed',
    'Help me make sense of today',
    'I can’t switch off at night',
    'Something good happened',
    'I feel lonely lately',
  ];

  let history = load();
  let controller = null;

  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(v) ? v.filter((m) => m && (m.role === 'user' || m.role === 'model' || m.role === 'crisis') && typeof m.text === 'string') : [];
    } catch (e) {
      return [];
    }
  }
  function save() {
    history = history.slice(-MAX_KEEP);
    try { localStorage.setItem(KEY, JSON.stringify(history)); } catch (e) {}
  }

  /* tiny, safe markdown: escape first, then **bold**, *italic*, lists, paragraphs */
  function md(text) {
    const lines = esc(text).split('\n');
    let html = '';
    let list = null;
    const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<em>$2</em>');
    for (const raw of lines) {
      const l = raw.trim();
      const bullet = l.match(/^[-*•]\s+(.*)/);
      const num = l.match(/^\d+[.)]\s+(.*)/);
      if (bullet || num) {
        const tag = bullet ? 'ul' : 'ol';
        if (list !== tag) { if (list) html += `</${list}>`; html += `<${tag}>`; list = tag; }
        html += `<li>${inline((bullet || num)[1])}</li>`;
        continue;
      }
      if (list) { html += `</${list}>`; list = null; }
      if (l) html += `<p>${inline(l)}</p>`;
    }
    if (list) html += `</${list}>`;
    return html;
  }

  const crisisCard = () => `
    <div class="crisis">
      <strong>You deserve support right now.</strong>
      <p>If you might act on these thoughts or are in danger, please call your local emergency number now, or reach a free, confidential crisis line:</p>
      <ul>
        <li><a href="https://findahelpline.com" target="_blank" rel="noopener">findahelpline.com</a> — lines in your country</li>
        <li>India: Tele-MANAS <a href="tel:14416">14416</a> · KIRAN <a href="tel:18005990019">1800-599-0019</a></li>
        <li>US: call or text <a href="tel:988">988</a> · UK &amp; Ireland: Samaritans <a href="tel:116123">116 123</a></li>
      </ul>
      <p class="muted">Reaching out to someone you trust nearby can help too. You don’t have to carry this alone.</p>
    </div>`;

  function bubble(m, i) {
    if (m.role === 'crisis') return `<li class="msg crisis-wrap">${crisisCard()}</li>`;
    const who = m.role === 'user' ? 'user' : 'bot';
    const body = m.role === 'user' ? `<p>${esc(m.text).replace(/\n/g, '<br>')}</p>` : md(m.text);
    return `<li class="msg ${who}" data-i="${i}">${who === 'bot' ? '<span class="msg-avatar" aria-hidden="true"></span>' : ''}<div class="msg-body">${body}</div></li>`;
  }

  function render() {
    const consent = localStorage.getItem(CONSENT) === '1';
    $('chatConsent').hidden = consent;
    $('chatMain').hidden = !consent;
    if (!consent) return;
    const log = $('chatLog');
    const empty = !history.length;
    $('chatEmpty').hidden = !empty;
    $('chatNew').hidden = empty;
    log.innerHTML = history.map(bubble).join('');
    $('chatContextNote').textContent = S.settings().chatContext
      ? 'Your recent check-ins are shared to personalise replies.'
      : 'Your check-ins are not shared. You can change this in Settings.';
    scrollDown();
  }

  function scrollDown() {
    const log = $('chatLog');
    requestAnimationFrame(() => {
      const last = log.lastElementChild;
      if (last) last.scrollIntoView({ block: 'end', behavior: 'smooth' });
    });
  }

  function buildContext() {
    if (!S.settings().chatContext) return '';
    const days = S.inRange(14).filter((d) => d.entry);
    if (!days.length) return '';
    return days
      .map((d) => {
        const e = d.entry;
        const tags = e.tags.map((t) => S.TAG_BY_ID[t].label).join(', ');
        return `${d.date.toDateString()}: ${S.MOODS[e.mood].label}${tags ? ` [${tags}]` : ''}${e.note ? ` — "${e.note}"` : ''}`;
      })
      .join('\n');
  }

  function setBusy(b) {
    $('chatSend').hidden = b;
    $('chatStop').hidden = !b;
    $('chatInput').setAttribute('aria-busy', b);
    document.querySelectorAll('#chatSuggest button').forEach((x) => (x.disabled = b));
  }

  const FRIENDLY = {
    not_configured: 'The AI companion isn’t switched on for this site yet. (Site owner: add a GEMINI_API_KEY environment variable in Vercel and redeploy.)',
    rate_limited: 'Lots of messages in a short time — let’s take a breath. Try again in a minute. 🌿',
    busy: 'The AI is very busy right now, so I couldn’t reply. Give it a minute and try again — your message is saved. 🌙',
    offline: 'You seem to be offline. Your message is saved — try again when you’re connected.',
    blocked: 'I want to respond with care, but I can’t answer that one directly. If you’re going through something heavy, please consider reaching out to someone you trust or a crisis line — you deserve support. 🌿',
    generic: 'Something went wrong reaching the companion. Please try again in a moment.',
  };

  async function send(text) {
    text = (text || '').trim();
    if (!text || controller) return;
    $('chatInput').value = '';
    autosize();

    history.push({ role: 'user', text, at: Date.now() });
    if (CRISIS.test(text)) history.push({ role: 'crisis', text: '', at: Date.now() });
    save();
    render();

    const payload = {
      messages: history.filter((m) => m.role !== 'crisis' && !m.error).slice(-SEND_LAST).map((m) => ({ role: m.role, text: m.text })),
      context: buildContext(),
    };

    const reply = { role: 'model', text: '', at: Date.now() };
    history.push(reply);
    const idx = history.length - 1;
    render();
    const li = $('chatLog').querySelector(`[data-i="${idx}"]`);
    const bodyEl = li.querySelector('.msg-body');
    li.classList.add('typing');
    bodyEl.innerHTML = '<span class="dots"><i></i><i></i><i></i></span>';

    controller = new AbortController();
    setBusy(true);
    let failed = null;
    try {
      if (!navigator.onLine) throw Object.assign(new Error('offline'), { code: 'offline' });
      const res = await fetch('api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        let code = 'generic';
        if (res.status === 404) code = 'not_configured';
        try { const j = await res.json(); if (FRIENDLY[j.error]) code = j.error; } catch (e) {}
        throw Object.assign(new Error(code), { code });
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        reply.text += dec.decode(value, { stream: true });
        if (reply.text.includes('[[blocked]]')) throw Object.assign(new Error('blocked'), { code: 'blocked' });
        li.classList.remove('typing');
        bodyEl.innerHTML = md(reply.text);
        scrollDown();
      }
      if (!reply.text.trim()) throw Object.assign(new Error('blocked'), { code: 'blocked' });
    } catch (err) {
      if (err.name === 'AbortError') {
        if (!reply.text.trim()) history.splice(idx, 1);
      } else {
        failed = err.code || (navigator.onLine ? 'generic' : 'offline');
      }
    }
    controller = null;
    setBusy(false);
    if (failed) {
      reply.text = FRIENDLY[failed] || FRIENDLY.generic;
      reply.error = true;
      if (failed === 'blocked' && !history.some((m, i) => m.role === 'crisis' && i > idx - 3)) history.splice(idx, 0, { role: 'crisis', text: '' });
    }
    save();
    render();
    $('chatInput').focus();
  }

  function autosize() {
    const t = $('chatInput');
    t.style.height = 'auto';
    t.style.height = Math.min(t.scrollHeight, 160) + 'px';
  }

  /* ---------- wiring ---------- */
  $('chatSuggest').innerHTML = SUGGESTIONS.map((s) => `<button type="button" class="tag">${esc(s)}</button>`).join('');
  $('chatSuggest').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) send(b.textContent); });
  $('chatForm').addEventListener('submit', (e) => { e.preventDefault(); send($('chatInput').value); });
  $('chatInput').addEventListener('input', autosize);
  $('chatInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send($('chatInput').value); }
  });
  $('chatStop').addEventListener('click', () => controller && controller.abort());
  $('chatAgree').addEventListener('click', () => { localStorage.setItem(CONSENT, '1'); render(); $('chatInput').focus(); });

  async function clearChat(ask = true) {
    if (ask && QM.confirm && !(await QM.confirm('Start a new conversation?', 'This clears the current conversation from this device.', 'Clear'))) return;
    if (controller) controller.abort();
    history = [];
    save();
    render();
  }
  $('chatNew').addEventListener('click', () => clearChat(true));

  QM.chat = {
    render,
    clear: () => clearChat(false),
    hasHistory: () => history.length > 0,
    revokeConsent() { localStorage.removeItem(CONSENT); render(); },
  };
})();
