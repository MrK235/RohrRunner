/* Zeichnet das Rohrnetz mit Schriftfeld auf ein A3-Blatt, auf Wunsch über dem Grundriss. */
(function (root) {
  'use strict';
  // state: project, renderViewport, pdfPage, hasPlan, currentResult, version
  // tools: sourceBytes, edgePoints, layoutLabels, format
  async function create(state, tools, withPdf = true) {
    if (!root.PDFLib) throw new Error('PDF-Erstellung ist nicht verfügbar.');
    const {project, renderViewport, pdfPage, version} = state,
      {sourceBytes, edgePoints, layoutLabels, format} = tools;
    const {PDFDocument, rgb, StandardFonts} = root.PDFLib,
      vw = renderViewport?.width || 1200,
      vh = renderViewport?.height || 800;
    const rotation = (((pdfPage?.rotate || 0) % 360) + 360) % 360,
      hasBackground = Boolean(withPdf && state.hasPlan && pdfPage);
    // Ausschnitt: Begrenzungsrahmen des Netzes mit Rand, sonst ganze Zeichenfläche
    const points = [
      ...project.nodes.map(node => ({x: node.x, y: node.y})),
      ...project.edges.flatMap(edge => edgePoints(edge))
    ].filter(p => Number.isFinite(p.x) && Number.isFinite(p.y));
    let box = points.length
      ? {
          x0: Math.min(...points.map(p => p.x)),
          y0: Math.min(...points.map(p => p.y)),
          x1: Math.max(...points.map(p => p.x)),
          y1: Math.max(...points.map(p => p.y))
        }
      : {x0: 0, y0: 0, x1: vw, y1: vh};
    const span = Math.max(box.x1 - box.x0, box.y1 - box.y0, 1),
      pad = Math.max(span * 0.1, Math.min(vw, vh) * 0.03);
    box = {x0: box.x0 - pad, y0: box.y0 - pad, x1: box.x1 + pad, y1: box.y1 + pad};
    if (hasBackground)
      box = {x0: Math.max(0, box.x0), y0: Math.max(0, box.y0), x1: Math.min(vw, box.x1), y1: Math.min(vh, box.y1)};
    const bw = Math.max(1, box.x1 - box.x0),
      bh = Math.max(1, box.y1 - box.y0),
      landscape = bw >= bh,
      pageW = landscape ? 1190.55 : 841.89,
      pageH = landscape ? 841.89 : 1190.55;
    const margin = 28,
      footer = 62,
      area = {x: margin, y: margin + footer, w: pageW - 2 * margin, h: pageH - 2 * margin - footer},
      s = Math.min(area.w / bw, area.h / bh);
    const ox = area.x + (area.w - bw * s) / 2,
      oy = area.y + (area.h - bh * s) / 2,
      conv = p => ({x: ox + (p.x - box.x0) * s, y: oy + (box.y1 - p.y) * s});
    const doc = await PDFDocument.create(),
      page = doc.addPage([pageW, pageH]),
      font = await doc.embedFont(StandardFonts.Helvetica),
      bold = await doc.embedFont(StandardFonts.HelveticaBold);
    doc.setTitle(`${project.name || 'Rohrnetz'} · Rohrnetz`);
    doc.setCreator('RohrRunner');
    doc.setProducer('RohrRunner');
    // Helvetica kennt nur WinAnsi: Pfeile und Sonderzeichen ersetzen
    const safeCache = new Map(),
      safe = text =>
        String(text ?? '')
          .replace(/[↔]/g, '–')
          .replace(/[→]/g, '->')
          .replace(/[↑]/g, '^')
          .replace(/Δ/g, 'd')
          .replace(/≈/g, '~')
          .split('')
          .map(ch => {
            if (!safeCache.has(ch)) {
              let ok = true;
              try {
                font.widthOfTextAtSize(ch, 1);
              } catch {
                ok = false;
              }
              safeCache.set(ch, ok);
            }
            return safeCache.get(ch) ? ch : '?';
          })
          .join('');
    const ink = rgb(0.1, 0.19, 0.22),
      muted = rgb(0.36, 0.44, 0.47),
      pipe = rgb(0.02, 0.55, 0.42),
      white = rgb(1, 1, 1);
    const label = (text, x, y, size, {anchor = 'middle', face = font, color = ink} = {}) => {
      const t = safe(text),
        w = face.widthOfTextAtSize(t, size),
        left = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
      page.drawRectangle({
        x: left - 1.5,
        y: y - size * 0.32,
        width: w + 3,
        height: size * 1.08,
        color: white,
        opacity: hasBackground ? 0.85 : 0.9
      });
      page.drawText(t, {x: left, y: y - size * 0.32 + size * 0.2, size, font: face, color});
    };
    if (hasBackground) {
      const source = await PDFDocument.load(await sourceBytes()),
        sourcePage = source.getPage(0);
      if (rotation === 0) {
        const view = pdfPage.view || [0, 0, vw, vh],
          embedded = await doc.embedPage(sourcePage, {
            left: view[0] + box.x0,
            right: view[0] + box.x1,
            bottom: view[3] - box.y1,
            top: view[3] - box.y0
          });
        page.drawPage(embedded, {x: ox, y: oy, width: bw * s, height: bh * s});
      } else
        page.drawText(safe('Hinweis: Gedrehte PDF-Seiten werden ohne Grundriss ausgegeben.'), {
          x: margin,
          y: pageH - margin + 6,
          size: 7,
          font,
          color: muted
        });
      if (rotation === 0)
        page.drawRectangle({x: ox, y: oy, width: bw * s, height: bh * s, color: white, opacity: 0.58});
    }
    page.drawRectangle({
      x: ox,
      y: oy,
      width: bw * s,
      height: bh * s,
      borderColor: rgb(0.78, 0.83, 0.85),
      borderWidth: 0.6
    });
    for (const edge of project.edges) {
      const pts = edgePoints(edge).map(conv);
      for (let i = 1; i < pts.length; i++) {
        if (hasBackground)
          page.drawLine({start: pts[i - 1], end: pts[i], thickness: 4.6, color: rgb(0.05, 0.1, 0.13), opacity: 0.85});
        page.drawLine({
          start: pts[i - 1],
          end: pts[i],
          thickness: 2.4,
          color: hasBackground ? rgb(0.26, 0.8, 0.69) : pipe
        });
      }
    }
    // Beschriftungen mit dem Layout der Oberfläche, gerechnet im Maßstab des Blatts
    const layout = layoutLabels(s, {
      left: box.x0 * s + area.x - ox,
      right: box.x0 * s + area.x + area.w - ox,
      top: box.y1 * s - (area.y + area.h - oy),
      bottom: box.y1 * s - (area.y - oy)
    });
    for (const item of layout.annotations)
      if (item.leader) page.drawLine({start: conv(item.leader), end: conv(item), thickness: 0.7, color: pipe});
    for (const item of layout.annotations)
      if (item.text) {
        const p = conv(item);
        label(item.text, p.x, p.y, item.key === 'dimension' ? 9.5 : 8.5, {
          color: item.key === 'dimension' ? pipe : ink
        });
      }
    for (const node of project.nodes) {
      const p = conv(node),
        radius = node.type === 'start' ? 5 : node.type === 'junction' ? 2.6 : 3.8,
        color =
          node.type === 'endpoint' ? rgb(0.13, 0.58, 0.72) : node.type === 'junction' ? rgb(0.78, 0.55, 0.18) : pipe;
      page.drawCircle({x: p.x, y: p.y, size: radius + 1.2, color: white});
      page.drawCircle({x: p.x, y: p.y, size: radius, color});
      const offset = layout.nodeLabels.get(node.id);
      if (offset) {
        const q = conv({x: node.x + offset.dx * offset.distance, y: node.y + offset.dy * offset.distance});
        label(node.name || '', q.x, q.y, hasBackground ? 9 : 8, {
          anchor: offset.anchor === 'end' ? 'end' : 'start',
          face: node.type === 'junction' ? font : bold
        });
      }
    }
    // Schriftfeld
    const result = state.currentResult,
      secondary = result?.mode === 'secondary' || project.settings?.mode === 'secondary',
      now = new Date(),
      pad2 = n => String(n).padStart(2, '0'),
      stamp = `${pad2(now.getDate())}.${pad2(now.getMonth() + 1)}.${now.getFullYear()} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
    const top = margin + footer - 12;
    page.drawLine({
      start: {x: margin, y: top + 4},
      end: {x: pageW - margin, y: top + 4},
      thickness: 0.6,
      color: rgb(0.78, 0.83, 0.85)
    });
    page.drawText(safe(project.name || 'Rohrnetz'), {x: margin, y: top - 12, size: 12, font: bold, color: ink});
    const medium = secondary
        ? `Kälteträgerkreis · ${result?.fluid || ''}`
        : `Kältemittel ${result?.fluid || project.settings?.fluid || ''}`,
      load = result ? ` · Gesamtleistung ${format(result.totalCoolingKW, 1)} kW` : '';
    page.drawText(safe(`Rohrnetz${hasBackground ? ' mit Grundriss' : ''} · ${medium}${load}`), {
      x: margin,
      y: top - 26,
      size: 8.5,
      font,
      color: ink
    });
    page.drawText(
      safe(
        result
          ? result.valid
            ? 'Berechnung: Grenzen eingehalten'
            : 'Berechnung: Hinweise prüfen'
          : 'Ohne aktuelle Berechnung – Rohrgrößen nicht ausgewiesen'
      ),
      {x: margin, y: top - 38, size: 8, font, color: muted}
    );
    const legendX = pageW / 2 - 90;
    [
      ['Start', pipe, 5],
      ['Kühlstelle', rgb(0.13, 0.58, 0.72), 3.8],
      ['T-Stück', rgb(0.78, 0.55, 0.18), 2.6]
    ].forEach(([name, color, size], i) => {
      const y = top - 12 - i * 11;
      page.drawCircle({x: legendX, y: y + 3, size, color});
      page.drawText(name, {x: legendX + 9, y, size: 8, font, color: ink});
    });
    page.drawLine({
      start: {x: legendX + 70, y: top - 9},
      end: {x: legendX + 92, y: top - 9},
      thickness: 2.4,
      color: pipe
    });
    page.drawText(safe('Leitung · Beschriftung SL / FL'), {x: legendX + 97, y: top - 12, size: 8, font, color: ink});
    page.drawText(safe('Länge in m · Rohrmaße in mm'), {x: legendX + 97, y: top - 23, size: 8, font, color: muted});
    const paperPerUnitMm = (s * 25.4) / 72,
      ratio = project.calibration > 0 ? (project.calibration * 1000) / paperPerUnitMm : null,
      ratioText = ratio
        ? `Maßstab ca. 1:${ratio >= 1000 ? Math.round(ratio / 10) * 10 : Math.round(ratio)} (A3)`
        : 'Maßstab: nicht kalibriert';
    [
      [`Stand ${stamp}`, font, ink],
      [ratioText, font, ink],
      [`RohrRunner ${version}`.trim(), font, muted],
      ['Technische Vorbemessung – keine Ausführungsfreigabe', font, muted]
    ].forEach(([text, face, color], i) => {
      const t = safe(text);
      page.drawText(t, {
        x: pageW - margin - face.widthOfTextAtSize(t, 8),
        y: top - 12 - i * 11,
        size: 8,
        font: face,
        color
      });
    });
    // A readable, paginated list also covers dimensions that cannot fit on a crowded plan.
    if (layout.dimensionEntries.length) {
      let sheet = null,
        y = 0;
      const nextSheet = () => {
        sheet = doc.addPage([pageW, pageH]);
        y = pageH - margin;
        sheet.drawText('Rohrdimensionen', {x: margin, y: y - 12, size: 12, font: bold, color: ink});
        y -= 32;
      };
      nextSheet();
      for (const [index, entry] of layout.dimensionEntries.entries()) {
        const from = project.nodes.find(node => node.id === entry.edge.from),
          to = project.nodes.find(node => node.id === entry.edge.to),
          text = safe(`${index + 1}. ${from?.name || entry.edge.from} – ${to?.name || entry.edge.to}: ${entry.text}`),
          maxWidth = pageW - 2 * margin;
        let line = '';
        const write = part => {
          if (y < margin + 14) nextSheet();
          sheet.drawText(part, {x: margin, y, size: 10, font, color: ink});
          y -= 16;
        };
        for (const word of text.split(/\s+/)) {
          let remaining = word;
          while (remaining) {
            let take = remaining.length;
            while (
              take > 1 &&
              font.widthOfTextAtSize((line ? line + ' ' : '') + remaining.slice(0, take), 10) > maxWidth
            )
              take--;
            if (line && font.widthOfTextAtSize(line + ' ' + remaining.slice(0, take), 10) > maxWidth) {
              write(line);
              line = '';
              continue;
            }
            line += (line ? ' ' : '') + remaining.slice(0, take);
            remaining = remaining.slice(take);
            if (remaining) {
              write(line);
              line = '';
            }
          }
        }
        if (line) write(line);
      }
    }
    return await doc.save();
  }
  root.RohrRunnerPlanPdf = {create};
})(typeof window !== 'undefined' ? window : globalThis);
