# QuietMind

**check in. be kind.**

A gentle daily mood check-in that helps you notice patterns over time, with no streaks, guilt notifications or gamification. Everything stays on your device.

🌙 **Live:** [quiet-mind-lilac.vercel.app](https://quiet-mind-lilac.vercel.app)

This is **v2**. It rebuilds the [v1 prototype](https://quiet-mind.base44.app/) as a refined, dependency-free web app. It keeps everything v1 did, adds a lot more, and runs on a layered **parallax night sky**.

---

## What's inside

### Today
- Time-aware greeting (morning, afternoon, evening, night), with your name if you set one
- Five moods: 😞 Rough · 😕 Low · 😌 Okay · 🙂 Good · 😊 Bright
- One optional line (200 characters) about what shaped the day, with a different gentle prompt each day
- **New:** optional tags (Sleep, Work, People, Movement, Nature, …)
- Save, then update or remove today's check-in
- Recent reflections, plus a quiet thought for the day
- **New:** "Missed a day?" lets you add or edit a reflection for any past day, with no pressure to catch up
- **New:** keyboard shortcuts: <kbd>1</kbd>–<kbd>5</kbd> pick a mood, <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Enter</kbd> saves

### Patterns
- Mood over time across **7, 30 or 90 days**, with an animated line, hover/tap tooltips and an average line
- Average for the window and how many days were logged
- Calendar with month navigation: tap any day to see, edit or add what you noted
- **New:** at-a-glance stats (reflections, days with you, 30-day average, the mood you felt most)
- **New:** gentle insights: weekly rhythms, lifting or heavier trends, and which tags seem to help or weigh
- **New:** your mood mix (distribution), weekly rhythm (average by weekday) and "what shapes your days" (tags and their moods)
- **New:** search all reflections and filter them by mood

### Talk: AI companion (new, powered by Google Gemini)
- A gentle chat companion for putting feelings into words, with streaming replies, suggested openers and a "New conversation" button
- Warm, short, non-judgmental replies. It never diagnoses or gives medication advice, and it suggests professional help when that fits.
- **Safety first:** messages that mention self-harm or suicide show crisis lines straight away, before the AI replies. The AI follows the same safety rules.
- **Privacy:** an intro explains what's shared before the first message. Conversations are kept only on your device. Your check-ins are shared only if you turn on *Share recent check-ins* in Settings.
- The Gemini API key stays on the server (`api/chat.js`, a Vercel Edge Function) and never reaches the browser. The function also blocks requests from other websites and limits how fast one visitor can send messages.

### Breathe (new)
- Guided breathing orb with three patterns: **Calm** (4 in, 6 out), **Box** (4·4·4·4) and **4·7·8**
- 1, 3 or 5 minute sessions, with gentle haptics on phones that support them

### Settings
- Theme: Dark (default), Light or **Auto** (follows your system)
- **New:** turn the parallax sky on or off. It also respects *reduce motion*.
- Gentle "just checking in" nudge. It only appears on days you haven't checked in, and you can dismiss it for the day.
- **4-digit PIN lock** with an on-screen keypad. PINs are salted and SHA-256 hashed. You can change or turn off the PIN, lock the app on demand, and choose when it locks again.
- Forgotten PIN? You can reset the app, which erases your data.
- **Reflection report:** a PDF for windows of 1–7, 14, 30 or 90 days. Each window unlocks once you've used QuietMind for that long, as in v1. There is also a print view.
- **Your data:** JSON backup export and import, CSV spreadsheet export, and clear everything
- **New:** check-ins saved by the original QuietMind concept are migrated automatically

### The parallax sky
A fixed scene sits behind every page:
- Twinkling stars drawn on canvas in three depth layers, with an occasional shooting star
- Soft glows and drifting clouds (in the light theme)
- A crescent moon, or a warm sun in the light theme
- Three procedurally generated ridgelines with pines, plus mist

Each layer moves at its own rate as you **scroll**. The hills sink and the moon rises, as if you were tilting your gaze upward. The layers also follow your **mouse**, or your **phone's tilt**. On the Today page the greeting drifts and fades as the check-in card slides up over it.

### Also
- Installable PWA that works offline (service worker and manifest with app shortcuts)
- Responsive: a floating pill nav on desktop and a bottom tab bar on phones
- Accessible: radio-group mood picker with arrow keys, focus rings, live regions and labelled controls
- Local-first: no accounts and no analytics. Data lives in `localStorage`. The only thing that leaves your device is what you type on the Talk page.

---

## Run it

Use it live at **<https://quiet-mind-lilac.vercel.app>**, or run it locally. There's no build step and nothing to install.

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>. Opening `index.html` directly also works, but the offline service worker only runs over `http(s)`.

## Turning on the AI companion

1. Create a Gemini API key at [Google AI Studio](https://aistudio.google.com/apikey).
2. In Vercel, open the project, go to **Settings → Environment Variables** and add:
   - `GEMINI_API_KEY`: your key (required)
   - `GEMINI_MODEL`: optional, defaults to `gemini-3.8-flash`
   - `GEMINI_FALLBACK_MODELS`: optional, comma-separated models to try when the main one is overloaded (default `gemini-3.6-flash,gemini-2.5-flash`)
3. Redeploy. Without a key, the Talk page explains that the companion isn't switched on yet.

To test locally with the function, run `vercel dev` instead of a static server.

## Project layout

```
index.html            app shell: sky, nav, views, dialogs
css/styles.css        themes, layout, components, parallax layers
js/store.js           storage, dates, moods/tags, PIN hashing, migration
js/sky.js             the parallax engine (stars, layers, scroll, pointer, tilt)
js/charts.js          mood chart, mood mix, weekly rhythm
js/report.js          PDF report (jsPDF) and print view
js/chat.js            Talk page: chat UI, crisis check, local history
api/chat.js           Vercel Edge Function that calls Gemini with the server-side key
js/app.js             router, Today / Patterns / Breathe / Settings, lock screen
sw.js                 offline cache
manifest.webmanifest  install metadata
icons/                app icons
```

---

QuietMind is a working concept, not a medical product. If you're struggling, please reach out to someone you trust or a local support line.
