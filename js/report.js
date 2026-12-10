/* QuietMind — reflection report (PDF via jsPDF, with a print-view fallback). */
(function () {
  'use strict';
  const QM = (window.QM = window.QM || {});
  const S = QM.store;
  const { MOODS } = S;

  const MOOD_RGB = [null, [124, 134, 184], [154, 143, 199], [199, 185, 160], [226, 186, 112], [240, 160, 124]];

  function collect(days) {
    const range = S.inRange(days);
    const entries = range.filter((d) => d.entry).map((d) => ({ key: d.key, date: d.date, ...d.entry }));
    const avg = S.average(entries);
    const counts = [0, 0, 0, 0, 0, 0];
    entries.forEach((e) => counts[e.mood]++);
    let most = 0;
    for (let m = 1; m <= 5; m++) if (counts[m] > (counts[most] || 0)) most = m;
    const tagCounts = {};
    entries.forEach((e) => e.tags.forEach((t) => (tagCounts[t] = (tagCounts[t] || 0) + 1)));
    const topTags = Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t, n]) => `${S.TAG_BY_ID[t].label} (${n})`);
    return { days, range, entries, avg, counts, most, topTags };
  }

  const fmtLong = (d) => d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

  function pdf(days) {
    if (!window.jspdf) return false;
    const r = collect(days);
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const PW = doc.internal.pageSize.getWidth();
    const PH = doc.internal.pageSize.getHeight();
    const M = 54;
    const CW = PW - M * 2;
    const ink = [34, 37, 54], soft = [98, 102, 122], faint = [150, 153, 170];

    // header band
    doc.setFillColor(14, 17, 30);
    doc.rect(0, 0, PW, 150, 'F');
    doc.setFillColor(246, 231, 193);
    doc.circle(PW - 90, 66, 26, 'F');
    doc.setFillColor(14, 17, 30);
    doc.circle(PW - 78, 58, 24, 'F');
    doc.setTextColor(235, 237, 245);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(26);
    doc.text('QuietMind.', M, 70);
    doc.setFontSize(12);
    doc.setTextColor(180, 184, 204);
    doc.text(`A gentle reflection · your last ${days} day${days === 1 ? '' : 's'}`, M, 94);
    doc.setFontSize(9);
    doc.text(`Prepared ${fmtLong(new Date())}`, M, 114);

    let y = 190;
    const h2 = (t) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...ink); doc.text(t, M, y); y += 22; doc.setFont('helvetica', 'normal'); };

    h2('Summary');
    doc.setFontSize(10.5);
    doc.setTextColor(...soft);
    if (r.entries.length) {
      const lines = [
        `Check-ins: ${r.entries.length} of ${days} day${days === 1 ? '' : 's'}`,
        `Average: ${MOODS[Math.round(r.avg)].label} (${r.avg.toFixed(1)} of 5)`,
        `Felt most often: ${MOODS[r.most].label}`,
        r.topTags.length ? `Often part of your days: ${r.topTags.join(', ')}` : null,
      ].filter(Boolean);
      lines.forEach((l) => { doc.text(l, M, y); y += 16; });

      // distribution bar
      y += 8;
      let x = M;
      for (let m = 1; m <= 5; m++) {
        if (!r.counts[m]) continue;
        const wdt = (r.counts[m] / r.entries.length) * CW;
        doc.setFillColor(...MOOD_RGB[m]);
        doc.rect(x, y, wdt, 10, 'F');
        x += wdt;
      }
      y += 24;
      doc.setFontSize(8.5);
      let lx = M;
      for (let m = 1; m <= 5; m++) {
        doc.setFillColor(...MOOD_RGB[m]);
        doc.circle(lx + 4, y - 3, 3.5, 'F');
        doc.setTextColor(...soft);
        const t = `${MOODS[m].label} ${r.counts[m]}`;
        doc.text(t, lx + 12, y);
        lx += doc.getTextWidth(t) + 30;
      }
      y += 28;

      // mini chart
      h2('Mood over time');
      const ch = 110, cy0 = y;
      doc.setDrawColor(225, 227, 236);
      doc.setLineWidth(0.6);
      for (let m = 1; m <= 5; m++) {
        const gy = cy0 + ch - ((m - 1) / 4) * ch;
        doc.line(M + 40, gy, M + CW, gy);
        doc.setFontSize(7.5);
        doc.setTextColor(...faint);
        doc.text(MOODS[m].label, M, gy + 3);
      }
      const n = r.range.length;
      const px = (i) => M + 40 + (n === 1 ? (CW - 40) / 2 : (i * (CW - 40)) / (n - 1));
      const py = (m) => cy0 + ch - ((m - 1) / 4) * ch;
      let prev = null;
      doc.setLineWidth(1.6);
      doc.setDrawColor(200, 160, 120);
      r.range.forEach((d, i) => {
        if (!d.entry) return;
        if (prev) doc.line(prev[0], prev[1], px(i), py(d.entry.mood));
        prev = [px(i), py(d.entry.mood)];
      });
      r.range.forEach((d, i) => {
        if (!d.entry) return;
        doc.setFillColor(...MOOD_RGB[d.entry.mood]);
        doc.circle(px(i), py(d.entry.mood), 3, 'F');
      });
      y = cy0 + ch + 40;
    } else {
      doc.setFont('helvetica', 'italic');
      doc.text("Nothing logged in this window — and that's okay.", M, y);
      y += 30;
    }

    if (r.entries.length) {
      h2('Your reflections');
      [...r.entries].reverse().forEach((e) => {
        const noteLines = e.note ? doc.splitTextToSize(`“${e.note}”`, CW - 16) : [];
        const need = 44 + noteLines.length * 14;
        if (y + need > PH - 60) { doc.addPage(); y = M + 10; }
        doc.setFillColor(...MOOD_RGB[e.mood]);
        doc.roundedRect(M, y - 10, 4, need - 18, 2, 2, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10.5);
        doc.setTextColor(...ink);
        doc.text(fmtLong(e.date), M + 14, y);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(...soft);
        const tags = e.tags.map((t) => S.TAG_BY_ID[t].label).join(', ');
        doc.text(`${MOODS[e.mood].label}${tags ? '  ·  ' + tags : ''}`, M + 14, y + 15);
        let ny = y + 31;
        doc.setTextColor(...ink);
        doc.setFont('helvetica', 'italic');
        noteLines.forEach((l) => { doc.text(l, M + 14, ny); ny += 14; });
        doc.setFont('helvetica', 'normal');
        y += need;
      });
    }

    const pages = doc.internal.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setTextColor(...faint);
      doc.text(`QuietMind · check in. be kind.`, M, PH - 28);
      doc.text(`Private · page ${i} of ${pages}`, PW - M, PH - 28, { align: 'right' });
    }
    doc.save(`quietmind-reflection-${S.dateKey()}-${days}d.pdf`);
    return r.entries.length;
  }

  function print(days) {
    const r = collect(days);
    const esc = QM.esc;
    const w = window.open('', '_blank');
    if (!w) return false;
    const rows = [...r.entries].reverse().map((e) => `
      <li style="border-left:4px solid rgb(${MOOD_RGB[e.mood]})">
        <strong>${fmtLong(e.date)}</strong>
        <span>${MOODS[e.mood].emoji} ${MOODS[e.mood].label}${e.tags.length ? ' · ' + e.tags.map((t) => S.TAG_BY_ID[t].label).join(', ') : ''}</span>
        ${e.note ? `<em>“${esc(e.note)}”</em>` : ''}
      </li>`).join('');
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>QuietMind reflection</title>
      <style>body{font:14px/1.6 Inter,system-ui,sans-serif;color:#222536;max-width:720px;margin:40px auto;padding:0 24px}
      h1{font-weight:400;font-size:28px;margin:0}p{color:#62667a}ul{list-style:none;padding:0}
      li{padding:10px 14px;margin:0 0 12px;display:flex;flex-direction:column;break-inside:avoid}
      li span{color:#62667a;font-size:13px}em{margin-top:4px}</style></head><body>
      <h1>QuietMind.</h1><p>Your last ${days} day${days === 1 ? '' : 's'} · ${r.entries.length} check-in${r.entries.length === 1 ? '' : 's'}${r.entries.length ? ` · average ${MOODS[Math.round(r.avg)].label} (${r.avg.toFixed(1)}/5)` : ''}</p>
      <ul>${rows || '<li>Nothing logged in this window — and that\'s okay.</li>'}</ul>
      <p style="font-size:12px">Private · check in. be kind.</p>
      <script>window.onload=function(){window.print()}<\/script></body></html>`);
    w.document.close();
    return true;
  }

  QM.report = { pdf, print, collect };
})();
