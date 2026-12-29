/* Erstellt zwei getrennte Dokumente: das Rohrnetz mit Schriftfeld in A3, bei geladenem Grundriss ohne und mit diesem,
   oder den Bericht zur Berechnung in A4. */
(function (root) {
  'use strict';
  // state: part ('plan' oder 'report'), project, renderViewport, pdfPage, hasPlan, currentResult, resultState, version
  // tools: sourceBytes, edgePoints, riserMarkers, layoutLabels, format, calculationRows, materialRows, settingText
  async function create(state, tools) {
    if (!root.PDFLib) throw new Error('PDF-Erstellung ist nicht verfügbar.');
    const {project, renderViewport, pdfPage, version, details = {title: state.project.name}} = state,
      {sourceBytes, edgePoints, layoutLabels, format} = tools;
    const {PDFDocument, rgb, StandardFonts} = root.PDFLib,
      vw = renderViewport?.width || 1200,
      vh = renderViewport?.height || 800;
    const isReport = state.part === 'report';
    const rotation = (((pdfPage?.rotate || 0) % 360) + 360) % 360;
    const doc = await PDFDocument.create(),
      font = await doc.embedFont(StandardFonts.Helvetica),
      bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const title = details.title || 'Rohrnetz',
      // Zweite Zeile des Schriftfelds; ohne Kundenzuordnung entfällt sie.
      belongs = [details.customer, details.city, details.plant && `Anlage ${details.plant}`]
        .filter(Boolean)
        .join(' · ');
    doc.setTitle(`${[title, details.plant].filter(Boolean).join(' · ')} · ${isReport ? 'Berechnung' : 'Rohrnetz'}`);
    doc.setCreator('RohrRunner');
    doc.setProducer('RohrRunner');
    // Helvetica kennt nur WinAnsi. Andere lateinische Buchstaben verlieren ihr Zusatzzeichen (ź wird z),
    // Symbole erhalten eine lesbare Entsprechung; nur was dann noch fehlt, wird zum Fragezeichen.
    const substitutes = {
        '↔': '–',
        '→': '->',
        '↑': '^',
        Δ: 'd',
        '≈': '~',
        '≤': '<=',
        '≥': '>=',
        '−': '-',
        μ: 'µ',
        '\u202f': ' ',
        Ł: 'L',
        ł: 'l',
        Đ: 'D',
        đ: 'd',
        Ħ: 'H',
        ħ: 'h',
        ı: 'i',
        ẞ: 'SS'
      },
      safeCache = new Map(),
      encodable = text => {
        try {
          font.widthOfTextAtSize(text, 1);
          return true;
        } catch {
          return false;
        }
      },
      safe = text =>
        Array.from(String(text ?? '').normalize('NFC'), ch => {
          if (!safeCache.has(ch))
            safeCache.set(
              ch,
              [substitutes[ch] ?? ch, ch.normalize('NFD').replace(/\p{M}/gu, '')].find(
                option => option && encodable(option)
              ) ?? '?'
            );
          return safeCache.get(ch);
        }).join('');
    const ink = rgb(0.1, 0.19, 0.22),
      muted = rgb(0.36, 0.44, 0.47),
      pipe = rgb(0.02, 0.55, 0.42),
      white = rgb(1, 1, 1);
    const result = state.currentResult,
      secondary = result?.mode === 'secondary' || project.settings?.mode === 'secondary',
      now = new Date(),
      pad2 = n => String(n).padStart(2, '0'),
      stamp = `${pad2(now.getDate())}.${pad2(now.getMonth() + 1)}.${now.getFullYear()} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
    const fluidName =
        result?.fluid ||
        tools.settingText?.(secondary ? 'secondaryFluid' : 'fluid') ||
        (secondary ? '' : project.settings?.fluid) ||
        '',
      medium = secondary
        ? ['Kälteträgerkreis', fluidName].filter(Boolean).join(' · ')
        : `Kältemittel ${fluidName}`.trim(),
      // Gedrehte Seiten lassen sich nicht unterlegen; dort bleibt es bei einem Plan mit entsprechendem Hinweis.
      withFloorPlan = Boolean(state.hasPlan && pdfPage),
      plans = withFloorPlan && rotation === 0 ? [false, true] : [false];
    const drawPlan = async hasBackground => {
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
        footer = belongs || details.person ? 74 : 62,
        area = {x: margin, y: margin + footer, w: pageW - 2 * margin, h: pageH - 2 * margin - footer},
        s = Math.min(area.w / bw, area.h / bh);
      const ox = area.x + (area.w - bw * s) / 2,
        oy = area.y + (area.h - bh * s) / 2,
        conv = p => ({x: ox + (p.x - box.x0) * s, y: oy + (box.y1 - p.y) * s});
      const page = doc.addPage([pageW, pageH]);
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
          view = pdfPage.view || [0, 0, vw, vh],
          embedded = await doc.embedPage(source.getPage(0), {
            left: view[0] + box.x0,
            right: view[0] + box.x1,
            bottom: view[3] - box.y1,
            top: view[3] - box.y0
          });
        page.drawPage(embedded, {x: ox, y: oy, width: bw * s, height: bh * s});
        page.drawRectangle({x: ox, y: oy, width: bw * s, height: bh * s, color: white, opacity: 0.58});
      } else if (withFloorPlan && rotation !== 0)
        page.drawText(safe('Hinweis: Gedrehte PDF-Seiten werden ohne Grundriss ausgegeben.'), {
          x: margin,
          y: pageH - margin + 6,
          size: 7,
          font,
          color: muted
        });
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
      // Dieselbe Lage wie im Rohrschema der Oberfläche
      const riserMarkers = project.settings?.mode === 'secondary' ? [] : tools.riserMarkers();
      for (const marker of riserMarkers) {
        const p = conv(marker);
        page.drawCircle({x: p.x, y: p.y, size: 6, color: white, borderColor: pipe, borderWidth: 1});
        const symbol = marker.double ? 'S+' : 'S',
          symbolSize = marker.double ? 6 : 7;
        page.drawText(symbol, {
          x: p.x - bold.widthOfTextAtSize(symbol, symbolSize) / 2,
          y: p.y - (marker.double ? 2.2 : 2.5),
          size: symbolSize,
          font: bold,
          color: pipe
        });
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
      const top = margin + footer - 12;
      page.drawLine({
        start: {x: margin, y: top + 4},
        end: {x: pageW - margin, y: top + 4},
        thickness: 0.6,
        color: rgb(0.78, 0.83, 0.85)
      });
      const legendX = pageW / 2 - 90,
        // Lange Angaben enden vor der Legende.
        fitted = (text, size, face) => {
          let shown = safe(text);
          if (face.widthOfTextAtSize(shown, size) <= legendX - margin - 14) return shown;
          while (shown.length > 1 && face.widthOfTextAtSize(`${shown}...`, size) > legendX - margin - 14)
            shown = shown.slice(0, -1);
          return `${shown.trimEnd()}...`;
        },
        shift = belongs ? 12 : 0;
      page.drawText(fitted(title, 12, bold), {x: margin, y: top - 12, size: 12, font: bold, color: ink});
      if (belongs) page.drawText(fitted(belongs, 8.5, font), {x: margin, y: top - 25, size: 8.5, font, color: ink});
      const load = result ? ` · Gesamtleistung ${format(result.totalCoolingKW, 1)} kW` : '';
      page.drawText(safe(`Rohrnetz${hasBackground ? ' mit Grundriss' : ''} · ${medium}${load}`), {
        x: margin,
        y: top - 26 - shift,
        size: 8.5,
        font,
        color: ink
      });
      page.drawText(
        safe(
          result
            ? result.valid
              ? 'Berechnung: Grenzen eingehalten'
              : state.resultState === 'reviewed'
                ? 'Berechnung: geprüft und bestätigt'
                : 'Berechnung: Hinweise prüfen'
            : 'Ohne aktuelle Berechnung – Rohrgrößen nicht ausgewiesen'
        ),
        {x: margin, y: top - 38 - shift, size: 8, font, color: muted}
      );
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
      page.drawText(safe(`Leitung · Beschriftung ${secondary ? 'VL / RL' : 'SL / FL'}`), {
        x: legendX + 97,
        y: top - 12,
        size: 8,
        font,
        color: ink
      });
      page.drawText(safe('Länge in m · Rohrmaße in mm'), {x: legendX + 97, y: top - 23, size: 8, font, color: muted});
      if (riserMarkers.length)
        page.drawText(
          safe(
            riserMarkers.some(marker => marker.double)
              ? 'S = Steigleitung, S+ = doppelt; Lage offen'
              : 'S = Steigleitung auf Strecke; Lage offen'
          ),
          {
            x: legendX + 97,
            y: top - 34,
            size: 7,
            font,
            color: muted
          }
        );
      const paperPerUnitMm = (s * 25.4) / 72,
        ratio = project.calibration > 0 ? (project.calibration * 1000) / paperPerUnitMm : null,
        ratioText = ratio
          ? `Maßstab ca. 1:${ratio >= 1000 ? Math.round(ratio / 10) * 10 : Math.round(ratio)} (A3)`
          : 'Maßstab: nicht kalibriert';
      [
        ...(details.person ? [[`Bearbeiter ${details.person}`, font, ink]] : []),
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
    };
    if (!isReport) {
      for (const hasBackground of plans) await drawPlan(hasBackground);
      return await doc.save();
    }
    // Bericht in A4 hochkant, mit den Farben und Linien des Plans.
    // Ergebnisse und Material stammen aus denselben aufbereiteten Zeilen wie die CSV-Ausgaben.
    const A4 = {w: 595.28, h: 841.89, x: 40, top: 768, bottom: 62},
      contentW = A4.w - 2 * A4.x,
      hairline = rgb(0.86, 0.89, 0.9),
      rule = rgb(0.78, 0.83, 0.85),
      tint = rgb(0.955, 0.97, 0.972),
      blue = rgb(0.13, 0.58, 0.72),
      amber = rgb(0.78, 0.55, 0.18),
      red = rgb(0.76, 0.27, 0.18),
      reportPages = [];
    let sheet = null,
      y = 0;
    const width = (text, size, face = font) => face.widthOfTextAtSize(text, size),
      write = (text, x, baseline, size, {face = font, color = ink, align = 'left', w = 0} = {}) => {
        const t = safe(text),
          shift =
            align === 'right' ? w - width(t, size, face) : align === 'center' ? (w - width(t, size, face)) / 2 : 0;
        sheet.drawText(t, {x: x + shift, y: baseline, size, font: face, color});
      },
      line = (x0, x1, at, color = hairline, thickness = 0.5) =>
        sheet.drawLine({start: {x: x0, y: at}, end: {x: x1, y: at}, thickness, color}),
      wrap = (input, maxWidth, size, face = font) => {
        const lines = [];
        let current = '';
        for (const word of safe(input).replace(/\s+/g, ' ').trim().split(' ')) {
          const joined = current ? `${current} ${word}` : word;
          if (width(joined, size, face) <= maxWidth) {
            current = joined;
            continue;
          }
          if (current) lines.push(current);
          current = word;
          // Überlange Wörter ohne Leerzeichen hart umbrechen.
          while (current.length > 1 && width(current, size, face) > maxWidth) {
            let take = current.length - 1;
            while (take > 1 && width(current.slice(0, take), size, face) > maxWidth) take--;
            lines.push(current.slice(0, take));
            current = current.slice(take);
          }
        }
        if (current || !lines.length) lines.push(current);
        return lines;
      };
    const newSheet = () => {
      sheet = doc.addPage([A4.w, A4.h]);
      reportPages.push(sheet);
      const name = wrap([title, details.plant].filter(Boolean).join(' · '), contentW - 110, 10, bold);
      write(name.length > 1 ? `${name[0]} ...` : name[0], A4.x, A4.h - 44, 10, {face: bold});
      write('Berechnungsbericht', A4.x, A4.h - 44, 8.5, {color: muted, align: 'right', w: contentW});
      line(A4.x, A4.w - A4.x, A4.h - 52, rule, 0.6);
      y = A4.top;
    };
    const pageSpace = A4.top - A4.bottom,
      // Zusammengehöriges bleibt auf einer Seite, solange es höchstens eine halbe Seite braucht.
      reserve = (height, minimum = height) => {
        if (y - (height <= pageSpace / 2 ? height : Math.min(height, minimum)) < A4.bottom) newSheet();
      };
    const heading = text => {
      sheet.drawLine({start: {x: A4.x, y: y - 8}, end: {x: A4.x + 16, y: y - 8}, thickness: 2.4, color: pipe});
      write(text, A4.x + 23, y - 12, 12, {face: bold});
      y -= 26;
    };
    const paragraph = (text, {size = 8.5, color = muted, gap = 10} = {}) => {
      for (const part of wrap(text, contentW, size)) {
        reserve(size + 4);
        write(part, A4.x, y - size, size, {color});
        y -= size + 3.5;
      }
      y -= gap;
    };
    const stateColor = text =>
      /^(OK|Grenzwerte eingehalten|Geprüft|Geprüft und bestätigt)$/.test(text)
        ? pipe
        : /^(Kritisch|Grenzwert)/.test(text)
          ? red
          : /^Hinweis$/.test(text)
            ? blue
            : amber;
    // Wertepaare in zwei Spalten, spaltenweise zu lesen.
    const pairs = (title, items) => {
      if (!items.length) return;
      const gap = 24,
        colW = (contentW - gap) / 2,
        half = Math.ceil(items.length / 2),
        cells = items.map(([name, text]) => {
          const values = wrap(text, colW * 0.55, 8.5, bold),
            valueW = Math.max(...values.map(part => width(part, 8.5, bold)));
          return {names: wrap(name, colW - valueW - 8, 8.5), values};
        }),
        lines = Array.from({length: half}, (_, i) => {
          const row = [cells[i], cells[i + half]].filter(Boolean);
          return {row, height: Math.max(...row.map(c => Math.max(c.names.length, c.values.length))) * 10.5 + 6};
        });
      reserve(26 + lines.reduce((sum, item) => sum + item.height, 0), 80);
      heading(title);
      for (const {row, height} of lines) {
        reserve(height);
        row.forEach((cell, side) => {
          const x = A4.x + side * (colW + gap);
          cell.names.forEach((part, i) => write(part, x, y - 11 - i * 10.5, 8.5, {color: muted}));
          cell.values.forEach((part, i) =>
            write(part, x, y - 11 - i * 10.5, 8.5, {face: bold, align: 'right', w: colW})
          );
          line(x, x + colW, y - height);
        });
        y -= height;
      }
      y -= 22;
    };
    // columns: {head, unit, w, align, group, strong, color, dot, state, get}; genau eine Spalte ohne w füllt den Rest.
    const table = (title, columns, rows, note = '') => {
      const size = 8,
        step = 10,
        pad = 4,
        fixed = columns.reduce((sum, col) => sum + (col.w || 0), 0);
      let left = A4.x;
      const cols = columns.map(col => {
        const w = col.w || contentW - fixed,
          x = left;
        left += w;
        return {...col, x, w, inner: w - 2 * pad, heads: wrap(col.head, w - 2 * pad, 7, bold)};
      });
      const grouped = cols.some(col => col.group),
        headLines = Math.max(...cols.map(col => col.heads.length + (col.unit ? 1 : 0))),
        headH = headLines * 9 + 7 + (grouped ? 14 : 0),
        body = rows.map(row => {
          const cells = cols.map(col => {
            const indent = col.dot || col.state ? 9 : 0;
            return wrap(col.get(row) ?? '', col.inner - indent, size, col.strong ? bold : font);
          });
          return {cells, height: Math.max(...cells.map(cell => cell.length)) * step + 7};
        }),
        noteLines = note ? wrap(note, contentW, 8).length * 11.5 + 5 : 0,
        lead = 26 + noteLines + headH;
      const drawHead = () => {
        if (grouped)
          for (let i = 0; i < cols.length; i++) {
            if (!cols[i].group || cols[i - 1]?.group === cols[i].group) continue;
            let last = i;
            while (cols[last + 1]?.group === cols[i].group) last++;
            const x = cols[i].x + pad,
              end = cols[last].x + cols[last].w - pad;
            write(cols[i].group, x, y - 9, 7.5, {face: bold, color: pipe, align: 'center', w: end - x});
            line(x, end, y - 13, pipe, 0.6);
          }
        for (const col of cols) {
          const texts = [...col.heads.map(text => [text, bold, ink]), ...(col.unit ? [[col.unit, font, muted]] : [])];
          texts.forEach(([text, face, color], i) =>
            write(text, col.x + pad, y - headH + 6 + (texts.length - 1 - i) * 9, 7, {
              face,
              color,
              align: col.align,
              w: col.inner
            })
          );
        }
        y -= headH;
        line(A4.x, A4.w - A4.x, y, ink, 0.8);
      };
      reserve(
        lead + body.reduce((sum, row) => sum + row.height, 0),
        lead + body.slice(0, 3).reduce((sum, row) => sum + row.height, 0)
      );
      heading(title);
      if (note) paragraph(note, {size: 8, gap: 5});
      drawHead();
      body.forEach(({cells, height}, index) => {
        if (y - height < A4.bottom) {
          newSheet();
          write(`${title} (Fortsetzung)`, A4.x, y - 8, 8.5, {color: muted});
          y -= 18;
          drawHead();
        }
        if (index % 2) sheet.drawRectangle({x: A4.x, y: y - height, width: contentW, height, color: tint});
        cols.forEach((col, i) => {
          const text = cells[i].join(' '),
            mark = col.state && text ? stateColor(text) : col.dot,
            indent = col.dot || col.state ? 9 : 0;
          if (mark) sheet.drawCircle({x: col.x + pad + 2.6, y: y - 8.8, size: 2.6, color: mark});
          cells[i].forEach((part, n) =>
            write(part, col.x + pad + indent, y - 11.5 - n * step, size, {
              face: col.strong ? bold : font,
              color: col.color || ink,
              align: col.align,
              w: col.inner - indent
            })
          );
        });
        y -= height;
        line(A4.x, A4.w - A4.x, y);
      });
      y -= 24;
    };
    // Aufbereitete Zeilen in Abschnitte teilen: Überschrift, optionale Kopfzeile, Zeilen.
    const sectionsOf = rows => {
      const sections = [];
      let current = null;
      for (const source of rows || []) {
        const cells = source.map(cell => String(cell ?? '').replace(/^'(?=[\s\u0000-\u001f]*[=+\-@])/, ''));
        if (!cells.length || cells.every(cell => cell === '')) {
          current = null;
          continue;
        }
        if (!current) {
          current = {title: '', headers: null, rows: []};
          sections.push(current);
          if (cells.length === 1) {
            current.title = cells[0];
            continue;
          }
        }
        if (
          !current.headers &&
          !current.rows.length &&
          ['Parameter', 'Kennwert', 'Kühlstelle', 'Nr.', 'Bewertung', 'Pos.', 'Gruppe'].includes(cells[0])
        )
          current.headers = cells;
        else current.rows.push(cells);
      }
      return sections;
    };
    const section = (sections, start) => sections.find(item => item.title.startsWith(start)),
      cell = (part, name) => {
        const index = part.headers?.indexOf(name) ?? -1;
        return row => (index < 0 ? '' : row[index]);
      },
      has = (part, name) => Boolean(part.headers?.includes(name)),
      // Spalten nach Kopfnamen; „Name [Einheit]“ wird zweizeilig gesetzt, fehlende Spalten entfallen.
      column = (part, name, w, options = {}) => {
        if (!has(part, name)) return [];
        const [, text, unit = ''] = name.match(/^(.*?)(?:\s*\[(.*)\])?$/);
        return [{head: text, unit, w, align: 'right', get: cell(part, name), ...options}];
      },
      route = part => {
        const from = cell(part, 'Von'),
          to = cell(part, 'Nach');
        return {head: 'Rohrstrecke', get: row => `${from(row)} – ${to(row)}`};
      },
      // Die Einheit steht im Spaltenkopf, wenn alle Rohrgrößen in mm angegeben sind.
      sizeColumn = (part, name, w, options = {}) => {
        const get = cell(part, name),
          metric = part.rows.every(row => /^(—|)$| mm$/.test(get(row)));
        return column(part, name, w, {
          head: 'Rohr',
          unit: metric ? 'mm' : '',
          strong: true,
          color: pipe,
          get: row => (metric ? get(row).replace(/ mm$/, '') : get(row)),
          ...options
        });
      };
    const value = input =>
        input === null || input === undefined || input === ''
          ? '–'
          : typeof input === 'number'
            ? Number.isFinite(input)
              ? input.toLocaleString('de-DE', {maximumSignificantDigits: 6, useGrouping: false})
              : '–'
            : String(input),
      settingNames = {
        fluid: ['Kältemittel'],
        evaporationC: ['Verdampfungstemperatur', '°C'],
        condensationC: ['Verflüssigungstemperatur', '°C'],
        superheatK: ['Sauggasüberhitzung', 'K'],
        usefulSuperheatK: ['davon Nutzüberhitzung', 'K'],
        subcoolingK: ['Unterkühlung', 'K'],
        suctionLimitK: ['Druckverlust Saugleitung max.', 'K'],
        liquidLimitK: ['Druckverlust Flüssigkeitsl. max.', 'K'],
        maxVelocityMS: ['Sauggasgeschwindigkeit max.', 'm/s'],
        minVelocityMS: ['Steigleitung Mindestgeschw.', 'm/s'],
        minPartLoadPercent: ['Minimale Teillast', '%'],
        secondaryFluid: ['Kälteträger'],
        glycolConcentrationMassPercent: ['Glykolkonzentration', 'Masse-%'],
        supplyTemperatureC: ['Vorlauftemperatur', '°C'],
        returnTemperatureC: ['Rücklauftemperatur', '°C'],
        secondaryPipeSeries: ['Rohrsystem'],
        secondaryMaxVelocityMS: ['Geschwindigkeit max.', 'm/s'],
        secondaryPressureLimitKPa: ['Druckverlust Kreis max.', 'kPa'],
        secondaryRoughnessMicroM: ['Rohrrauheit', 'µm'],
        simultaneity: ['Gleichzeitigkeit'],
        designPressureBar: ['Auslegungsdruck', 'bar Ü'],
        roughnessMicroM: ['Rohrrauheit', 'µm'],
        fittingsFactor: ['Reibungszuschlag'],
        viscosityMarginPercent: ['Viskositätszuschlag', '%']
      },
      secondaryKeys = [
        'secondaryFluid',
        'supplyTemperatureC',
        'returnTemperatureC',
        'secondaryPipeSeries',
        'glycolConcentrationMassPercent',
        'secondaryMaxVelocityMS',
        'secondaryPressureLimitKPa',
        'secondaryRoughnessMicroM'
      ],
      settings = project.settings || {},
      isSecondary = settings.mode === 'secondary',
      endpoints = project.nodes.filter(item => item.type === 'endpoint'),
      calculation = result ? sectionsOf(tools.calculationRows?.()) : [],
      materials = result ? sectionsOf(tools.materialRows?.()) : [];

    // Titelbereich
    newSheet();
    write('Berechnungsbericht', A4.x, y - 18, 20, {face: bold});
    y -= 34;
    write(`Rohrnetz · ${medium} · Stand ${stamp}`, A4.x, y - 6, 9, {color: muted});
    y -= 24;
    if (details.customer)
      pairs(
        'Projekt',
        [
          ['Kunde', details.customer],
          ['Kundennummer', details.customerNumber],
          ['Projekt', details.name],
          ['Projektnummer', details.number],
          ['Standort', details.city],
          ['Anlage', details.plant],
          ['Bearbeiter', details.person]
        ].filter(([, text]) => text)
      );
    else if (details.person) {
      write(`Bearbeiter ${details.person}`, A4.x, y + 5, 9, {color: muted});
      y -= 8;
    }
    const connected = endpoints.reduce((sum, node) => sum + (Number(node.coolingKW) || 0), 0),
      overview = section(calculation, 'Ergebnisübersicht'),
      statusText = !result
        ? 'Nicht berechnet'
        : overview?.rows.find(row => row[0] === 'Status')?.[1] ||
          (result.valid === false ? 'Hinweise prüfen' : 'Grenzwerte eingehalten'),
      tiles = [
        [
          isSecondary ? 'Kälteträger' : 'Kältemittel',
          result?.fluid || tools.settingText?.(isSecondary ? 'secondaryFluid' : 'fluid') || settings.fluid || '–'
        ],
        ['Gesamtleistung', `${format(result?.totalCoolingKW ?? connected, 1)} kW`],
        ['Kühlstellen', String(endpoints.length)],
        ['Berechnung', statusText, stateColor(statusText)]
      ],
      tileGap = 10,
      tileW = (contentW - 3 * tileGap) / 4;
    tiles.forEach(([name, text, color], i) => {
      const x = A4.x + i * (tileW + tileGap);
      sheet.drawRectangle({x, y: y - 50, width: tileW, height: 50, color: tint});
      sheet.drawLine({start: {x, y}, end: {x: x + tileW, y}, thickness: 1.6, color: color || pipe});
      write(name, x + 9, y - 16, 7.5, {color: muted});
      let size = 13;
      while (size > 9 && wrap(text, tileW - 18, size, bold).length > 1) size--;
      const parts = wrap(text, tileW - 18, size, bold).slice(0, 2);
      parts.forEach((part, n) =>
        write(part, x + 9, y - (parts.length > 1 ? 29 : 35) - n * 11, size, {face: bold, color: color || ink})
      );
    });
    y -= 74;
    if (!result)
      paragraph(
        'Keine aktuelle Berechnung. Der Bericht zeigt nur die Vorgaben. Für Ergebnisse und Materialliste das Netz neu berechnen.',
        {color: ink, gap: 14}
      );
    if (overview)
      pairs(
        'Ergebnisübersicht',
        overview.rows
          .filter(
            ([name]) =>
              !['Status', 'Gesamtleistung', 'Kühlstellen', 'Hinweise', 'davon geprüft und bestätigt'].includes(name)
          )
          .map(([name, text, unit]) => [name, `${text || '–'} ${unit === '–' ? '' : unit || ''}`.trim()])
      );
    pairs('Auslegungsvorgaben', [
      ...Object.keys(settingNames)
        .filter(
          key =>
            settings[key] !== undefined &&
            (key === 'simultaneity' || secondaryKeys.includes(key) === isSecondary) &&
            !(key === 'glycolConcentrationMassPercent' && settings.secondaryFluid === 'WATER')
        )
        .map(key => {
          if (key === 'minPartLoadPercent' && !(Number(settings[key]) > 0))
            return [settingNames[key][0], 'kleinste Kühlstelle'];
          const [name, unit = ''] = settingNames[key],
            text = typeof settings[key] === 'string' && tools.settingText?.(key);
          return [name, `${text || value(settings[key])} ${unit}`.trim()];
        }),
      ['Maßstab, 1 Planpunkt', project.calibration > 0 ? `${value(project.calibration)} m` : 'nicht kalibriert']
    ]);
    const hints = section(calculation, 'Hinweise');
    if (hints?.headers)
      table(
        'Hinweise zur Berechnung',
        [
          {head: 'Bewertung', w: 72, state: true, get: row => row[0]},
          {head: 'Meldung', get: row => row[1]}
        ],
        hints.rows
      );
    const ends = section(calculation, 'Kühlstellen');
    if (ends?.headers && ends.rows.length)
      table(
        'Kühlstellen',
        [
          {head: 'Kühlstelle', dot: blue, strong: true, get: cell(ends, 'Kühlstelle')},
          ...column(ends, 'Leistung [kW]', 48),
          ...column(ends, 'Volumenstrom [m³/h]', 66),
          ...column(ends, 'Massenstrom [kg/s]', 62),
          ...column(ends, 'Druckverlust Kreis [kPa]', 70),
          ...column(ends, 'Leitungslänge bis Start [m]', 60, {head: 'Länge bis Start'}),
          ...column(ends, 'Verdampfungstemperatur [°C]', 60, {head: 'Verdampfung'}),
          ...column(ends, 'Druckverlust Saugleitung [K]', 58, {head: 'Verlust SL'}),
          ...column(ends, 'Druckverlust Flüssigkeitsleitung [K]', 58, {head: 'Verlust FL'}),
          ...column(ends, 'Verbleibende Unterkühlung [K]', 62, {head: 'Unterkühlung'}),
          ...column(ends, 'Status', 62, {align: 'left', state: true})
        ],
        ends.rows
      );
    else if (endpoints.length)
      table(
        'Kühlstellen',
        [
          {head: 'Kühlstelle', dot: blue, strong: true, get: node => node.name || node.id},
          {head: 'Leistung', unit: 'kW', w: 90, align: 'right', get: node => value(node.coolingKW)}
        ],
        endpoints
      );
    const pipes = section(calculation, 'Rohrstrecken');
    if (pipes?.headers && pipes.rows.length) {
      const suction = {group: 'Saugleitung (SL)'},
        liquid = {group: 'Flüssigkeitsleitung (FL)'};
      table(
        'Rohrstrecken',
        [
          ...column(pipes, 'Nr.', 22),
          route(pipes),
          ...column(pipes, 'Länge [m]', 36),
          ...column(pipes, 'Leistung [kW]', 42),
          ...column(pipes, 'Massenstrom [kg/h]', 38, {head: 'Strom'}),
          ...sizeColumn(pipes, 'Saugleitung', 46, suction),
          ...column(pipes, 'Geschwindigkeit SL [m/s]', 32, {head: 'v', ...suction}),
          ...column(pipes, 'Druckverlust SL [K]', 36, {head: 'Verlust', ...suction}),
          ...sizeColumn(pipes, 'Flüssigkeitsleitung', 44, liquid),
          ...column(pipes, 'Geschwindigkeit FL [m/s]', 30, {head: 'v', ...liquid}),
          ...column(pipes, 'Druckverlust FL [K]', 36, {head: 'Verlust', ...liquid}),
          ...column(pipes, 'Status', 50, {align: 'left', state: true})
        ],
        pipes.rows,
        'Reihenfolge von der Kühlstelle zum Start. Längen einschließlich Zusatz- und Steigleitungslängen.'
      );
      const riser = cell(pipes, 'davon Steigleitung [m]'),
        risers = pipes.rows.filter(row => Number(riser(row).replace(',', '.')) > 0),
        hasDouble = has(pipes, 'Steigleitung Ausführung');
      if (risers.length)
        table(
          'Steigleitungen',
          [
            ...column(pipes, 'Nr.', 22),
            route(pipes),
            ...column(pipes, 'Steigleitung Ausführung', 54, {align: 'left', head: 'Ausführung'}),
            ...column(pipes, 'davon Steigleitung [m]', hasDouble ? 38 : 70, {head: 'Länge'}),
            ...sizeColumn(pipes, 'Steigleitung Rohr', hasDouble ? 54 : 80),
            ...sizeColumn(pipes, 'Steigleitung zweites Rohr', 54, {head: 'Zweites Rohr'}),
            ...column(pipes, 'Steigleitung min. Geschwindigkeit [m/s]', 42, {head: 'min.', group: 'Geschwindigkeit'}),
            ...column(pipes, 'Steigleitung max. Geschwindigkeit [m/s]', 42, {head: 'max.', group: 'Geschwindigkeit'}),
            ...column(pipes, 'Steigleitung Teillast [kW]', 46, {head: 'Teillast'}),
            ...column(pipes, 'Steigleitung bei Teillast [m/s]', 52, {head: 'Bei Teillast'})
          ],
          risers,
          hasDouble
            ? 'Im PDF Rohrnetz mit S, doppelte Steigleitungen mit S+ markiert. Die Markierung bezeichnet die Rohrstrecke, nicht die genaue Einbaulage. Doppelte Steigleitungen: Länge je Leitung, Rohr = kleine Leitung, zweites Rohr = große Leitung mit Ölsiphon.'
            : 'Im PDF Rohrnetz mit S markiert. Die Markierung bezeichnet die Rohrstrecke, nicht die genaue Einbaulage.'
        );
      table(
        'Rohrstrecken im Detail',
        [
          ...column(pipes, 'Nr.', 22),
          route(pipes),
          ...column(pipes, 'davon Zusatzlänge [m]', 56, {head: 'Zusatzlänge'}),
          ...column(pipes, 'Auswahl SL', 54, {align: 'left', head: 'Auswahl', group: 'Saugleitung (SL)'}),
          ...column(pipes, 'Druckverlust SL [bar]', 46, {head: 'Verlust', group: 'Saugleitung (SL)'}),
          ...column(pipes, 'Verdampfungstemperatur [°C]', 58, {head: 'Verdampfung', group: 'Saugleitung (SL)'}),
          ...column(pipes, 'Auswahl FL', 54, {align: 'left', head: 'Auswahl', group: 'Flüssigkeitsleitung (FL)'}),
          ...column(pipes, 'Druckverlust FL [bar]', 46, {head: 'Verlust', group: 'Flüssigkeitsleitung (FL)'}),
          ...column(pipes, 'Flüssigkeitstemperatur [°C]', 58, {head: 'Temperatur', group: 'Flüssigkeitsleitung (FL)'})
        ],
        pipes.rows
      );
    }
    const lines = section(calculation, 'Leitungen');
    if (lines?.headers && lines.rows.length)
      table(
        'Leitungen',
        [
          ...column(lines, 'Nr.', 24),
          route(lines),
          ...column(lines, 'Fließrichtung', 48, {head: 'Richtung', align: 'left'}),
          ...sizeColumn(lines, 'Rohrgröße', 52),
          ...column(lines, 'Länge [m]', 38),
          ...column(lines, 'Volumenstrom [m³/h]', 42, {head: 'Volumen'}),
          ...column(lines, 'Massenstrom [kg/s]', 38, {head: 'Masse'}),
          ...column(lines, 'Geschwindigkeit [m/s]', 34, {head: 'v'}),
          ...column(lines, 'Druckverlust [kPa]', 40, {head: 'Verlust'}),
          ...column(lines, 'Reynolds-Zahl', 48, {head: 'Reynolds'}),
          ...column(lines, 'Status', 50, {align: 'left', state: true})
        ],
        lines.rows,
        'Reihenfolge von der Kühlstelle zum Start, Bezeichnung der Strecke in Fließrichtung.'
      );
    // Eingaben je Strecke nur, wo sie vom Standard abweichen; der Rest steht im Hinweis darunter.
    const nodesById = new Map(project.nodes.map(node => [node.id, node])),
      shownRiser = edge => !isSecondary && edge.pipeRiser,
      heights = edge => ['suction', 'liquid'].map(type => Number(edge.thermal?.[type]?.deltaZ) || 0),
      sizeText = id => String(id).replace(/x/g, ' × ').replace(/\./g, ','),
      riserChoice = edge => {
        const ids = edge.pipeRiserDouble ? [edge.riserSmallSizeId, edge.riserLargeSizeId] : [edge.riserSizeId];
        if (!ids.every(Boolean)) return 'automatisch';
        // Zwei Rohre ohne Leerzeichen im Maß, damit die schmale Spalte zwischen ihnen umbricht.
        return edge.pipeRiserDouble ? ids.map(id => sizeText(id).replace(/ /g, '')).join(' + ') : sizeText(ids[0]);
      },
      choice = (edge, type) =>
        edge.thermal?.[type]?.mode === 'manual' ? sizeText(edge.thermal[type].sizeId || 'manuell') : 'automatisch',
      special = project.edges.filter(
        edge =>
          Number(edge.extraLengthM) ||
          Number(edge.zeta) ||
          shownRiser(edge) ||
          heights(edge).some(Boolean) ||
          (!isSecondary && ['suction', 'liquid'].some(type => choice(edge, type) !== 'automatisch'))
      );
    if (special.length)
      table(
        'Vorgaben je Rohrstrecke',
        [
          {
            head: 'Rohrstrecke',
            get: edge => `${nodesById.get(edge.from)?.name || edge.from} – ${nodesById.get(edge.to)?.name || edge.to}`
          },
          {head: 'Zusatzlänge', unit: 'm', w: 54, align: 'right', get: edge => value(Number(edge.extraLengthM) || 0)},
          {head: 'Zeta', unit: '–', w: 36, align: 'right', get: edge => value(Number(edge.zeta) || 0)},
          {head: 'Höhe SL', unit: 'm', w: 46, align: 'right', get: edge => value(heights(edge)[0])},
          {head: 'Höhe FL', unit: 'm', w: 46, align: 'right', get: edge => value(heights(edge)[1])},
          ...(isSecondary
            ? []
            : [
                {
                  head: 'Steigleitung',
                  unit: 'm',
                  w: 58,
                  align: 'right',
                  get: edge =>
                    shownRiser(edge)
                      ? `${edge.pipeRiserDouble ? '2 × ' : ''}${value(Number(edge.pipeRiserLengthM) || 0)}`
                      : '–'
                },
                {
                  head: 'Rohr Steigl.',
                  w: 60,
                  align: 'right',
                  get: edge => (shownRiser(edge) ? riserChoice(edge) : '–')
                },
                {head: 'Rohr SL', w: 62, align: 'right', get: edge => choice(edge, 'suction')},
                {head: 'Rohr FL', w: 62, align: 'right', get: edge => choice(edge, 'liquid')}
              ])
        ],
        special,
        'Nur Strecken mit eigenen Eingaben. Alle übrigen Strecken: ohne Zusatzlänge, Einzelwiderstand und Höhendifferenz, Rohrgröße automatisch.'
      );
    if (isSecondary && project.edges.some(edge => edge.pipeRiser))
      paragraph('Gespeicherte Steigleitungen werden im Kälteträgerkreis nicht berücksichtigt.', {gap: 18});

    const assumptions = section(calculation, 'Annahmen');
    if (assumptions?.rows.length) {
      const texts = assumptions.rows.map(row => wrap(row.join(' '), contentW - 12, 8.5));
      reserve(26 + texts.reduce((sum, parts) => sum + parts.length * 11 + 3, 0), 80);
      heading('Annahmen der Berechnung');
      for (const parts of texts) {
        reserve(parts.length * 11 + 3);
        sheet.drawCircle({x: A4.x + 2.5, y: y - 6, size: 1.5, color: pipe});
        parts.forEach((part, i) => write(part, A4.x + 12, y - 9 - i * 11, 8.5));
        y -= parts.length * 11 + 3;
      }
      y -= 22;
    }

    // Materialliste: Gruppen nebeneinander in zwei Spalten
    const items = materials.find(part => part.headers?.[0] === 'Pos.');
    if (items?.rows.length) {
      const facts = materials
          .filter(part => !part.headers)
          .flatMap(part => part.rows)
          .filter(row => row.length === 2 && ['Rohrsystem', 'Werkstoff', 'Norm'].includes(row[0])),
        amountNote = materials.flatMap(part => part.rows).find(row => row[0] === 'Hinweis Mengen')?.[1],
        sums = new Map(
          (section(materials, 'Summen je Gruppe')?.rows || []).map(row => [`${row[0]}\u0000${row[2]}`, row[1]])
        ),
        groups = new Map(),
        gap = 24,
        colW = (contentW - gap) / 2;
      for (const [, group, name, amount, unit] of items.rows) {
        const key = `${group}\u0000${unit}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push({name, amount: `${amount} ${unit}`.trim()});
      }
      const blocks = [...groups].flatMap(([key, entries]) => {
        const [group, unit] = key.split('\u0000'),
          sum = sums.get(key),
          title = {
            head: true,
            names: wrap(group, colW - 70, 9, bold),
            amount: entries.length > 1 && sum ? `${sum} ${unit}` : ''
          };
        return [
          {...title, height: title.names.length * 11 + 8},
          ...entries.map(entry => {
            const names = wrap(entry.name, colW - width(safe(entry.amount), 8.5) - 12, 8.5);
            return {names, amount: entry.amount, height: names.length * 10.5 + 6};
          })
        ].map((block, i, all) => ({...block, last: i === all.length - 1}));
      });
      const spacing = 14,
        total = list => list.reduce((sum, block) => sum + block.height + (block.last ? spacing : 0), 0),
        // Höhe, bei der beide Spalten den Rest gerade aufnehmen; kleine Gruppen werden nicht geteilt.
        fill = (start, limit) => {
          let used = 0,
            at = start;
          while (at < blocks.length) {
            let need = blocks[at].height;
            if (blocks[at].head) {
              // Kleine Gruppen bleiben ganz, große behalten mindestens eine Zeile beim Kopf.
              const end = blocks.findIndex((block, i) => i >= at && block.last),
                whole = blocks.slice(at, end + 1).reduce((sum, block) => sum + block.height, 0);
              need = whole <= pageSpace / 2 ? whole : need + blocks[at + 1].height;
            }
            if (used + need > limit && at > start) break;
            used += blocks[at].height + (blocks[at].last ? spacing : 0);
            at++;
          }
          return at;
        };
      const factText = facts.map(row => `${row[0]}: ${row[1]}`).join(' · '),
        intro = [factText, amountNote].filter(Boolean);
      reserve(60 + intro.length * 24 + total(blocks) / 2, 200);
      heading('Materialliste');
      for (const text of intro) paragraph(text, {size: 8, gap: 2});
      y -= 8;
      let start = 0;
      while (start < blocks.length) {
        if (y - A4.bottom < 60) newSheet();
        const available = y - A4.bottom;
        let limit = Math.min(available, total(blocks.slice(start)) / 2);
        while (limit < available && fill(fill(start, limit), limit) < blocks.length) limit += 4;
        limit = Math.min(limit, available);
        const top = y;
        let low = y;
        for (const side of [0, 1]) {
          const end = fill(start, limit),
            x = A4.x + side * (colW + gap);
          let at = top;
          for (const block of blocks.slice(start, end)) {
            const face = block.head ? bold : font,
              size = block.head ? 9 : 8.5,
              step = block.head ? 11 : 10.5;
            block.names.forEach((part, i) => write(part, x, at - 11 - i * step, size, {face}));
            write(block.amount, x, at - 11, 8.5, {
              face,
              color: block.head ? pipe : ink,
              align: 'right',
              w: colW
            });
            at -= block.height;
            line(x, x + colW, at, block.head ? ink : hairline, block.head ? 0.8 : 0.5);
            if (block.last) at -= spacing;
          }
          low = Math.min(low, at);
          start = end;
        }
        y = low - 10;
        if (start < blocks.length) newSheet();
      }
    } else if (result) {
      reserve(50);
      heading('Materialliste');
      paragraph('Keine Materialpositionen vorhanden.');
    }
    // Fußzeile erst am Ende, weil die Seitenzahl dann feststeht.
    reportPages.forEach((item, index) => {
      sheet = item;
      line(A4.x, A4.w - A4.x, 44, rule, 0.6);
      write('Technische Vorbemessung – keine Ausführungsfreigabe', A4.x, 32, 7.5, {color: muted});
      write(`RohrRunner ${version} · Stand ${stamp}`.replace(/\s+/g, ' '), A4.x, 21, 7.5, {color: muted});
      write(`Seite ${index + 1} von ${reportPages.length}`, A4.x, 32, 8, {align: 'right', w: contentW});
    });
    return await doc.save();
  }
  root.RohrRunnerPlanPdf = {create};
})(typeof window !== 'undefined' ? window : globalThis);
