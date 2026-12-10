/* QuietMind — storage, dates, moods, PIN hashing.
   Everything lives in localStorage on this device. */
(function () {
  'use strict';
  const QM = (window.QM = window.QM || {});

  const KEYS = {
    entries: 'quietmind.v2.entries',
    settings: 'quietmind.v2.settings',
    pin: 'quietmind.v2.pin',
    firstUse: 'quietmind.firstUse',
    nudgeDismissed: 'quietmind.v2.nudgeDismissed',
    legacyEntries: 'quietmind_checkins',
    legacyFirstUse: 'quietmind_first_use',
  };

  const MOODS = [
    null,
    { v: 1, label: 'Rough', emoji: '😞', color: 'var(--m1)' },
    { v: 2, label: 'Low', emoji: '😕', color: 'var(--m2)' },
    { v: 3, label: 'Okay', emoji: '😌', color: 'var(--m3)' },
    { v: 4, label: 'Good', emoji: '🙂', color: 'var(--m4)' },
    { v: 5, label: 'Bright', emoji: '😊', color: 'var(--m5)' },
  ];

  const TAGS = [
    { id: 'sleep', label: 'Sleep', emoji: '🛌' },
    { id: 'work', label: 'Work', emoji: '💼' },
    { id: 'study', label: 'Study', emoji: '📚' },
    { id: 'people', label: 'People', emoji: '🫂' },
    { id: 'family', label: 'Family', emoji: '🏡' },
    { id: 'movement', label: 'Movement', emoji: '🚶' },
    { id: 'nature', label: 'Nature', emoji: '🌿' },
    { id: 'food', label: 'Food', emoji: '🍲' },
    { id: 'rest', label: 'Rest', emoji: '☕' },
    { id: 'creative', label: 'Creativity', emoji: '🎨' },
    { id: 'health', label: 'Health', emoji: '🩺' },
    { id: 'weather', label: 'Weather', emoji: '🌦️' },
  ];
  const TAG_BY_ID = Object.fromEntries(TAGS.map((t) => [t.id, t]));

  const DEFAULT_SETTINGS = { theme: 'dark', nudges: false, parallax: true, name: '', autoLock: 5, chatContext: false };
  const NOTE_MAX = 200;
  const DAY = 86400000;

  /* ---------- dates (local time, not UTC) ---------- */
  function dateKey(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function parseKey(k) {
    const [y, m, d] = k.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function startOfDay(d = new Date()) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  function addDays(d, n) {
    const x = new Date(d);
    x.setDate(x.getDate() + n);
    return x;
  }
  function daysBetween(a, b) {
    return Math.round((startOfDay(b) - startOfDay(a)) / DAY);
  }
  const isKey = (k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && !isNaN(parseKey(k));

  /* ---------- json helpers ---------- */
  function read(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v == null ? fallback : JSON.parse(v);
    } catch (e) {
      return fallback;
    }
  }
  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  /* ---------- entries ---------- */
  function clean(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const mood = Math.round(Number(raw.mood));
    if (!(mood >= 1 && mood <= 5)) return null;
    const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, NOTE_MAX) : '';
    const tags = Array.isArray(raw.tags) ? [...new Set(raw.tags.filter((t) => TAG_BY_ID[t]))] : [];
    const updatedAt = Number(raw.updatedAt || raw.timestamp) || Date.now();
    return { mood, note, tags, updatedAt };
  }

  let cache = null;
  function all() {
    if (!cache) {
      const raw = read(KEYS.entries, {});
      cache = {};
      for (const k in raw) {
        const e = clean(raw[k]);
        if (isKey(k) && e) cache[k] = e;
      }
    }
    return cache;
  }
  function persist() {
    write(KEYS.entries, cache);
    QM.emit && QM.emit('entries');
  }
  function get(k) {
    return all()[k] || null;
  }
  function put(k, data) {
    const e = clean({ ...data, updatedAt: Date.now() });
    if (!e || !isKey(k)) return false;
    all()[k] = e;
    persist();
    return true;
  }
  function remove(k) {
    delete all()[k];
    persist();
  }
  function list() {
    const a = all();
    return Object.keys(a)
      .sort()
      .map((k) => ({ key: k, date: parseKey(k), ...a[k] }));
  }
  function importData(obj) {
    const src = obj && obj.entries && typeof obj.entries === 'object' ? obj.entries : obj;
    if (!src || typeof src !== 'object' || Array.isArray(src)) throw new Error('bad');
    let n = 0;
    const a = all();
    for (const k in src) {
      const e = clean(src[k]);
      if (isKey(k) && e) {
        a[k] = e;
        n++;
      }
    }
    if (obj && obj.firstUse && !isNaN(new Date(obj.firstUse))) {
      const cur = firstUse();
      const inc = new Date(obj.firstUse);
      if (inc < cur) localStorage.setItem(KEYS.firstUse, inc.toISOString());
    }
    persist();
    return n;
  }
  function exportData() {
    return { app: 'QuietMind', version: 2, exportedAt: new Date().toISOString(), firstUse: firstUse().toISOString(), entries: all() };
  }
  function clearAll() {
    cache = {};
    localStorage.removeItem(KEYS.entries);
    localStorage.removeItem(KEYS.firstUse);
    localStorage.removeItem(KEYS.nudgeDismissed);
    persist();
  }

  /* Bring over check-ins from the original QuietMind concept, once. */
  function migrate() {
    if (localStorage.getItem(KEYS.entries) != null) return;
    const legacy = read(KEYS.legacyEntries, null);
    if (legacy && typeof legacy === 'object') {
      cache = null;
      const a = all();
      for (const k in legacy) {
        const e = clean(legacy[k]);
        if (isKey(k) && e) a[k] = e;
      }
      write(KEYS.entries, a);
    }
    const lf = localStorage.getItem(KEYS.legacyFirstUse);
    if (lf && !localStorage.getItem(KEYS.firstUse)) localStorage.setItem(KEYS.firstUse, lf);
  }

  /* ---------- first use / history ---------- */
  function firstUse() {
    let v = localStorage.getItem(KEYS.firstUse);
    let d = v ? new Date(v) : null;
    if (!d || isNaN(d)) {
      d = new Date();
      localStorage.setItem(KEYS.firstUse, d.toISOString());
    }
    const l = list();
    if (l.length && l[0].date < d) d = l[0].date;
    return d;
  }
  function daysUsed() {
    return Math.max(0, daysBetween(firstUse(), new Date()));
  }

  /* ---------- settings ---------- */
  function settings() {
    return { ...DEFAULT_SETTINGS, ...read(KEYS.settings, {}) };
  }
  function setSetting(k, v) {
    const s = settings();
    s[k] = v;
    write(KEYS.settings, s);
    QM.emit && QM.emit('settings', { key: k, value: v });
  }

  /* ---------- nudge ---------- */
  const nudgeDismissedToday = () => localStorage.getItem(KEYS.nudgeDismissed) === dateKey();
  const dismissNudge = () => localStorage.setItem(KEYS.nudgeDismissed, dateKey());

  /* ---------- PIN (salted SHA-256 where available) ---------- */
  function fallbackHash(str) {
    let h1 = 0xdeadbeef,
      h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 'f' + (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16);
  }
  async function digest(pin, salt) {
    const input = `${salt}:${pin}:quietmind`;
    if (window.crypto && crypto.subtle) {
      try {
        let buf = new TextEncoder().encode(input);
        for (let i = 0; i < 1000; i++) buf = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
        return 's' + Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
      } catch (e) {}
    }
    return fallbackHash(input);
  }
  const hasPin = () => !!read(KEYS.pin, null);
  async function setPin(pin) {
    const salt = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
    write(KEYS.pin, { salt, hash: await digest(pin, salt) });
  }
  async function checkPin(pin) {
    const p = read(KEYS.pin, null);
    if (!p) return true;
    return (await digest(pin, p.salt)) === p.hash;
  }
  const removePin = () => localStorage.removeItem(KEYS.pin);

  /* ---------- tiny event bus ---------- */
  const handlers = {};
  QM.on = (ev, fn) => (handlers[ev] = handlers[ev] || []).push(fn);
  QM.emit = (ev, data) => (handlers[ev] || []).forEach((fn) => fn(data));

  /* ---------- stats helpers ---------- */
  function average(entries) {
    return entries.length ? entries.reduce((s, e) => s + e.mood, 0) / entries.length : 0;
  }
  function inRange(days, end = new Date()) {
    const out = [];
    const a = all();
    for (let i = days - 1; i >= 0; i--) {
      const d = addDays(startOfDay(end), -i);
      const k = dateKey(d);
      out.push({ key: k, date: d, entry: a[k] || null });
    }
    return out;
  }

  migrate();

  QM.store = {
    KEYS, MOODS, TAGS, TAG_BY_ID, NOTE_MAX,
    dateKey, parseKey, startOfDay, addDays, daysBetween,
    all, get, put, remove, list, inRange, average,
    importData, exportData, clearAll,
    firstUse, daysUsed,
    settings, setSetting,
    nudgeDismissedToday, dismissNudge,
    hasPin, setPin, checkPin, removePin,
  };
})();
