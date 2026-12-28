/* Symbolische Zeichnung einer Steigleitung. Kennt weder Dialog noch Berechnung: Maße, Beschriftung und Bewertung
   kommen als Werte herein, zurück kommen das SVG und die Stellen, an denen Eingabefelder und Wertetafeln sitzen. */
((root, factory) => {
  root.RohrRunnerRiserFigure = factory();
})(typeof globalThis === 'object' ? globalThis : this, () => {
  'use strict';
  const RIGHT = [1, 0],
    DOWN = [0, 1],
    UP = [0, -1],
    CARD = {width: 172, height: 118};
  // Maße der Fittinge, abgeleitet aus dem gezeichneten Rohrdurchmesser
  const extra = w => Math.max(3.4, w * 0.2),
    depth = w => Math.max(6.5, w * 0.46),
    flare = w => Math.min(2.6, depth(w) * 0.3),
    radius = w => Math.max(14, w * 1.2),
    teeReach = w => w / 2 + 5 + depth(w),
    cone = (large, small) => Math.max(6, (large - small) * 0.7),
    differs = (a, b) => Math.abs(a - b) > 0.01,
    nippleLength = (large, small) => (differs(large, small) ? 2.5 + cone(large, small) + depth(small) : 0);
  const f = value => Number(value.toFixed(2)),
    pair = ([x, y]) => `${f(x)} ${f(y)}`,
    move = ([x, y], [dx, dy], length) => [x + dx * length, y + dy * length],
    normal = ([dx, dy]) => [dy, -dx],
    escape = value => String(value).replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`),
    // Namen aus dem Projekt können beliebig lang sein; etwa 6 Einheiten je Zeichen.
    clip = (value, width) => {
      const most = Math.max(4, Math.floor(width / 6)),
        text = String(value);
      return text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text;
    };
  let drawings = 0;

  // Füllungen, Öl und Konturen liegen in getrennten Ebenen, damit das Öl hinter der Kontur steht.
  class Drawing {
    constructor() {
      Object.assign(this, {
        glow: '',
        fills: '',
        oil: '',
        lines: '',
        details: '',
        over: '',
        id: `riserOil${++drawings}`
      });
    }
    part(path, state, transform = '') {
      const place = transform && ` transform="${transform}"`;
      this.fills += `<path class="rf-fill rf-${state}" d="${path}"${place}/>`;
      this.lines += `<path class="rf-line rf-${state}" d="${path}"${place}/>`;
    }
    // Steckende (a) in der Muffe (i): gestrichelt, dazu der Anschlag als feine Linie
    inserted(spigots, stop, state) {
      this.details += `<path class="rf-spigot rf-${state}" d="${spigots}"/><path class="rf-stop rf-${state}" d="${stop}"/>`;
    }
  }

  // Legt erst die Rohrachse fest und zeichnet danach je Bauteil den Umriss entlang dieser Achse. Dadurch kann eine
  // Muffe auch auf der Verbindung zweier Bögen sitzen, ohne gerades Stück dazwischen.
  class Run {
    constructor(drawing, start, direction, w, state) {
      Object.assign(this, {drawing, p: start, dir: direction, w, state});
      Object.assign(this, {length: 0, path: [], parts: [], collars: [], axis: `M${pair(start)}`});
    }
    line(length) {
      const start = this.p,
        dir = this.dir;
      this.path.push({from: this.length, to: this.length + length, at: t => ({p: move(start, dir, t), dir})});
      this.p = move(start, dir, length);
      this.length += length;
      this.axis += `L${pair(this.p)}`;
    }
    arc(turn, r) {
      const dir = this.dir,
        n = normal(dir),
        side = turn === 'right' ? [-n[0], -n[1]] : n,
        center = move(this.p, side, r),
        length = (Math.PI / 2) * r;
      this.path.push({
        from: this.length,
        to: this.length + length,
        curved: true,
        at: t => {
          const sin = Math.sin(t / r),
            cos = Math.cos(t / r);
          return {
            p: [0, 1].map(i => center[i] - side[i] * r * cos + dir[i] * r * sin),
            dir: [0, 1].map(i => dir[i] * cos + side[i] * sin)
          };
        }
      });
      this.p = move(center, dir, r);
      this.dir = side;
      this.length += length;
      this.axis += `A${f(r)} ${f(r)} 0 0 ${turn === 'right' ? 1 : 0} ${pair(this.p)}`;
    }
    at(t) {
      const collar = this.collars.find(item => t >= item.from - 1e-9 && t <= item.to + 1e-9);
      if (collar) return {p: move(collar.p, collar.dir, t - (collar.from + collar.to) / 2), dir: collar.dir};
      const part = this.path.find(item => t <= item.to + 1e-9) || this.path.at(-1);
      return part.at(Math.max(0, Math.min(t, part.to) - part.from));
    }
    side(t, offset) {
      const {p, dir} = this.at(t);
      return move(p, normal(dir), offset);
    }
    // socket: 'in' = Muffe am Eintritt, 'out' = Muffe am Austritt, '' = beidseitig Steckende
    add(from, to, socket, w, stations = [], s = depth(w)) {
      this.parts.push({from, to, socket, w, stations, s});
      return this;
    }
    // Rohr; mit socket ist das Rohrende aufgeweitet und nimmt ein Steckende auf.
    pipe(length, socket = '') {
      const from = this.length;
      this.line(length);
      return this.add(from, this.length, socket, this.w);
    }
    // I/A-Bogen. joined: Er steckt unmittelbar am vorigen Bogen, die Muffe sitzt mittig auf der Verbindung.
    bend(turn, socket, joined = false) {
      const s = depth(this.w) * (joined ? 0.78 : 1),
        previous = this.parts.at(-1);
      let from = this.length;
      if (joined) {
        this.collars.push({from: this.length - s / 2, to: this.length + s / 2, p: this.p, dir: this.dir});
        previous.to = this.length + (previous.socket === 'out' ? s / 2 : -s / 2);
        if (previous.socket === 'out') previous.s = s;
        from = previous.to;
      } else if (socket === 'in') this.line(s);
      this.arc(turn, radius(this.w));
      return this.add(from, this.length, socket, this.w, [], joined && socket === 'out' ? depth(this.w) : s);
    }
    // Gerade Muffe hinter dem letzten Bogen, wenn danach ein Rohr folgt
    socketForPipe() {
      this.line(depth(this.w));
      this.parts.at(-1).to = this.length;
      return this;
    }
    // Absatznippel a/i: außen im größeren Teil, innen als Muffe für das kleinere
    nipple(large, small, grows) {
      const hold = 2.5,
        slope = cone(large, small),
        s = depth(small),
        from = this.length;
      this.line(hold + slope + s);
      this.add(
        from,
        this.length,
        grows ? 'in' : 'out',
        small,
        grows
          ? [
              [s, small],
              [s + slope, large],
              [s + slope + hold, large]
            ]
          : [
              [0, large],
              [hold, large],
              [hold + slope, small]
            ]
      );
      this.w = grows ? large : small;
      return this;
    }
    // Durchmesser entlang eines Bauteils: Muffen sind weiter, Absatznippel laufen konisch zu.
    profile({from, to, socket, w, stations, s}) {
      const wide = w + extra(w),
        fl = flare(w),
        body = stations.length ? stations.map(([t, value]) => [from + t, value]) : [];
      if (!stations.length) {
        body.push(socket === 'in' ? [from + s, w] : [from, w], socket === 'out' ? [to - s, w] : [to, w]);
      }
      if (socket === 'in') body.unshift([from, wide], [from + s - fl, wide]);
      if (socket === 'out') body.push([to - s + fl, wide], [to, wide]);
      return body;
    }
    // Stützstellen zwischen zwei Punkten der Achse; nur Bögen brauchen Zwischenwerte.
    samples(from, to) {
      const stops = [from, to];
      for (const part of this.path) {
        const start = Math.max(from, part.from),
          end = Math.min(to, part.to);
        if (end <= start) continue;
        const count = part.curved ? Math.ceil(end - start) : 1;
        for (let i = 0; i <= count; i++) stops.push(start + ((end - start) * i) / count);
      }
      return stops.sort((a, b) => a - b);
    }
    finish() {
      const track = (from, to, offset) =>
        `M${this.samples(Math.min(from, to), Math.max(from, to))
          .map(t => pair(this.side(t, offset)))
          .join('L')}`;
      for (const part of this.parts) {
        const {from, to, socket, w, s} = part,
          profile = this.profile(part),
          width = t => {
            for (let i = 1; i < profile.length; i++) {
              const [a, wa] = profile[i - 1],
                [b, wb] = profile[i];
              if (t <= b + 1e-9) return b === a ? wb : wa + ((wb - wa) * (t - a)) / (b - a);
            }
            return profile.at(-1)[1];
          },
          stops = [...this.samples(from, to), ...profile.map(item => item[0])].sort((a, b) => a - b),
          left = stops.map(t => pair(this.side(t, width(t) / 2))),
          right = stops.map(t => pair(this.side(t, -width(t) / 2))).reverse();
        this.drawing.part(`M${[...left, ...right].join('L')}Z`, this.state);
        if (!socket) continue;
        const mouth = socket === 'in' ? from : to,
          stop = socket === 'in' ? from + s - flare(w) : to - s + flare(w),
          edge = (w + extra(w)) / 2 - 0.6;
        this.drawing.inserted(
          track(mouth, stop, w / 2) + track(mouth, stop, -w / 2),
          `M${pair(this.side(stop, edge))}L${pair(this.side(stop, -edge))}`,
          this.state
        );
      }
    }
  }

  // Gleiches T-Stück mit drei Muffen; upright: Durchgang senkrecht, Abgang nach links
  function tee(drawing, [x, y], w, upright) {
    const e = (w + extra(w)) / 2,
      h = teeReach(w),
      s = depth(w),
      fl = flare(w),
      b = w / 2,
      c = 4;
    const points = [
        [-h, -e],
        [-h + s - fl, -e],
        [-h + s, -b],
        [-b - c, -b],
        [-b, -b - c],
        [-b, -h + s],
        [-e, -h + s - fl],
        [-e, -h],
        [e, -h],
        [e, -h + s - fl],
        [b, -h + s],
        [b, -b - c],
        [b + c, -b],
        [h - s, -b],
        [h - s + fl, -e],
        [h, -e],
        [h, e],
        [h - s + fl, e],
        [h - s, b],
        [-h + s, b],
        [-h + s - fl, e],
        [-h, e]
      ],
      // Die beiden Ecken zwischen Durchgang und Abgang sind ausgerundet.
      path = points
        .map((point, i) =>
          i === 4 ? `Q${pair([-b, -b])} ${pair(point)}` : i === 12 ? `Q${pair([b, -b])} ${pair(point)}` : pair(point)
        )
        .reduce((all, item) => (item.startsWith('Q') ? all + item : `${all}L${item}`));
    drawing.part(`M${path}Z`, 'main', `translate(${pair([x, y])})${upright ? ' rotate(-90)' : ''}`);
    for (const out of upright ? [UP, DOWN, [-1, 0]] : [[-1, 0], RIGHT, UP]) {
      const mouth = move([x, y], out, h),
        stop = move([x, y], out, h - s + fl),
        across = (point, offset) => pair(move(point, normal(out), offset));
      drawing.inserted(
        `M${across(mouth, b)}L${across(stop, b)}M${across(mouth, -b)}L${across(stop, -b)}`,
        `M${across(stop, e - 0.6)}L${across(stop, -e + 0.6)}`,
        'main'
      );
    }
  }

  const text = (x, y, value, className, anchor = 'start') =>
      `<text x="${f(x)}" y="${f(y)}" class="${className}" text-anchor="${anchor}">${escape(value)}</text>`,
    arrow = (x, y, angle, w, state) => {
      const s = Math.max(1.9, Math.min(7, w * 0.27));
      return `<path class="rf-arrow rf-${state}" stroke-width="${f(Math.min(2, 0.9 + s * 0.24))}" transform="translate(${pair([x, y])}) rotate(${angle})" d="M${pair([-s * 0.55, -s])}L${pair([s * 0.6, 0])}L${pair([-s * 0.55, s])}"/>`;
    },
    // Maßlinie; in ihrer Mitte sitzt das Eingabefeld für die Länge.
    measure = (x, top, bottom) => {
      const middle = (top + bottom) / 2,
        tip = (y, way) => `M${pair([x - 3, y + 6 * way])}L${pair([x, y])}L${pair([x + 3, y + 6 * way])}`,
        end = y => `M${pair([x - 5, y])}H${f(x + 5)}`;
      return `<path class="rf-measure" d="M${pair([x, top])}V${f(middle - 18)}M${pair([x, middle + 18])}V${f(bottom)}${end(top)}${end(bottom)}${tip(top, 1)}${tip(bottom, -1)}"/>`;
    };

  /* double       zwei parallele Leitungen, sonst eine (dann gilt large)
     mainMm …     Rohr-Außendurchmesser von Saugleitung, kleiner und großer Leitung
     smallState … Bewertung je Leitung: ok, low oder idle (ohne Ergebnis)
     oil          sealed: Öl verschließt den Siphon, pool: etwas Öl am Boden, leer: nichts
     narrow       schmale Bildschirme: Wertetafeln stehen unter der Zeichnung */
  function draw({
    double,
    mainMm,
    smallMm,
    largeMm,
    mainLabel,
    from,
    to,
    smallState = 'idle',
    largeState = 'idle',
    oil = '',
    hint = '',
    narrow = false
  }) {
    const width = narrow ? 326 : 552,
      // Alle Durchmesser im selben Verhältnis, begrenzt durch den Platz für die größte Leitung
      scale = Math.min(0.46, 25 / mainMm),
      wide = mm => Math.max(5.5, mm * scale),
      wm = wide(mainMm),
      ws = double ? wide(smallMm) : 0,
      wl = wide(largeMm),
      r = radius(wl),
      rs = double ? radius(ws) : 0,
      ss = double ? depth(ws) : 0,
      reach = teeReach(wm),
      nippleLarge = nippleLength(wm, wl),
      nippleSmall = double ? nippleLength(wm, ws) : 0,
      // Abstand der kleinen Leitung über dem großen Überbogen; ihr Fallrohr braucht Platz für seine Muffe.
      clear = double ? Math.max(20, ss + 5 + rs + reach + nippleSmall - ws / 2 - wl / 2 - 2 * r) : 0,
      ySmall = 14 + (ws + extra(ws || 1)) / 2,
      yLarge = double ? ySmall + ws / 2 + clear + wl / 2 : 16 + (wl + extra(wl)) / 2,
      yUp = yLarge + 2 * r,
      yLow = yUp + 152,
      xTee = narrow ? 104 : 262,
      xStart = narrow ? 84 : 166,
      d = new Drawing();
    // Große oder einzige Leitung: Unterbogen, Steigrohr, Überbogen
    const large = new Run(d, double ? [xTee, yLow + reach] : [xStart, yLow], double ? DOWN : RIGHT, wl, largeState);
    if (nippleLarge) large.nipple(wm, wl, false);
    if (!double) large.bend('right', 'out');
    const xTrap = large.p[0],
      yTrap = large.p[1] + r;
    large.bend('left', 'out', !double).bend('left', 'out', true).socketForPipe();
    const xRise = large.p[0];
    large.pipe(large.p[1] - (yLarge + r + depth(wl)));
    large.bend('right', 'in').bend('right', 'in', true).bend('left', 'in', true);
    if (nippleLarge) large.nipple(wm, wl, true);
    const xEnd = large.p[0],
      xBack = xEnd + reach;
    // Kleine Leitung: aus dem T-Stück nach oben, über die große hinweg und von oben in die Saugleitung
    let small = null;
    if (double) {
      small = new Run(d, [xTee, yLow - reach], UP, ws, smallState);
      if (nippleSmall) small.nipple(wm, ws, false);
      small.pipe(small.p[1] - (ySmall + rs + ss)).bend('right', 'in');
      small.pipe(xBack - rs - ss - small.p[0], 'in').bend('right', 'in');
      small.pipe(yUp - reach - nippleSmall - small.p[1], 'in');
      if (nippleSmall) small.nipple(wm, ws, true);
    }
    const mainIn = new Run(d, [-12, yLow], RIGHT, wm, 'main'),
      mainOut = new Run(d, [double ? xBack + reach : xEnd, yUp], RIGHT, wm, 'main');
    mainIn.pipe((double ? xTee - reach : xStart) + 12, double ? '' : 'out');
    mainOut.pipe(width + 12 - mainOut.p[0], double ? '' : 'in');
    for (const run of [mainIn, mainOut, large, small]) {
      if (!run) continue;
      run.finish();
      const body = run.state === 'main' ? wm : run === small ? ws + extra(ws) : wl + extra(wl);
      d.glow += `<path class="rf-glow rf-${run.state}" d="${run.axis}" stroke-width="${f(body + 9)}"/>`;
    }
    if (double) {
      tee(d, [xTee, yLow], wm, true);
      tee(d, [xBack, yUp], wm, false);
    }
    if (oil) {
      // Verschließendes Öl steht bis in beide Schenkel; sonst bleibt darüber Platz für das Gas.
      const level = oil === 'sealed' ? yTrap - r + 1 : yTrap + wl * 0.08,
        bend = `A${f(r)} ${f(r)} 0 0 0 `,
        bore = `M${pair([xTrap, yTrap - r - 9])}V${f(yTrap - r)}${bend}${pair([xTrap + r, yTrap])}${bend}${pair([xRise, yTrap - r])}V${f(yTrap - r - 9)}`,
        surface = x => `M${pair([x - wl / 2 + 1, level])}H${f(x + wl / 2 - 1)}`;
      d.oil = `<clipPath id="${d.id}"><rect x="${f(xTrap - wl)}" y="${f(level)}" width="${f(xRise - xTrap + 2 * wl)}" height="${f(r + 2 * wl)}"/></clipPath><path class="rf-oil" d="${bore}" stroke-width="${f(wl - 1)}" clip-path="url(#${d.id})"/>`;
      if (oil === 'sealed') d.oil += `<path class="rf-oil-level" d="${surface(xTrap)}${surface(xRise)}"/>`;
    }
    // Strömungsrichtung
    const middle = (yUp + yLow) / 2;
    for (const x of narrow ? [double ? 44 : 34] : [40, double ? 140 : 112]) d.over += arrow(x, yLow, 0, wm, 'main');
    d.over += arrow(width - (narrow ? 14 : 26), yUp, 0, wm, 'main');
    for (const y of [middle + 44, middle - 38]) d.over += arrow(xRise, y, -90, wl, largeState);
    if (double) {
      for (const y of [middle + 12, middle - 66]) d.over += arrow(xTee, y, -90, ws, smallState);
      d.over += arrow((xTee + xBack) / 2, ySmall, 0, ws, smallState);
    }
    // Beschriftung
    const under = yLow + wm / 2,
      over = yUp + wm / 2,
      right = xRise + wl / 2 + 20,
      cardTop = yUp + 60,
      hintTop = narrow ? yTrap + 4 : Math.max(yTrap + 4, cardTop + CARD.height + 17),
      fromSpace = (double ? xTee - wm / 2 - 6 : xTrap - wl / 2 - 6) - 10;
    if (!narrow) d.over += text(10, under + 21, mainLabel, 'rf-size');
    d.over += text(10, under + (narrow ? 20 : 38), clip(`von ${from}`, fromSpace), 'rf-label');
    d.over += text(width - 10, over + 22, mainLabel, 'rf-size', 'end');
    d.over += text(width - 10, over + 38, clip(`Richtung ${to}`, width - 10 - right), 'rf-label', 'end');
    d.over += text(right, hintTop, clip(hint, width - 10 - right), 'rf-hint');
    const height = Math.ceil(Math.max(yTrap + wl / 2 + 18, under + (narrow ? 34 : 52), hintTop + 14)),
      lineX = double
        ? ((narrow ? 0 : 8 + CARD.width) + xTee - (ws + extra(ws)) / 2 - 4) / 2
        : narrow
          ? xStart - 34
          : xRise - wl / 2 - 50,
      lineBottom = under - wm - 10;
    d.over += measure(lineX, yUp, lineBottom);
    const spot = (x, y) => ({left: f((x / width) * 100), top: f((y / height) * 100)});
    return {
      width,
      height,
      svg: `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Rohrverlauf der ${double ? 'doppelten' : 'einfachen'} Steigleitung">${d.glow}${d.fills}${d.oil}${d.lines}${d.details}${d.over}</svg>`,
      // Lage in Prozent der Zeichnung: Mitte des Längenfeldes, linke obere Ecke der Wertetafeln
      spots: {
        length: spot(lineX, (yUp + lineBottom) / 2),
        small: spot(8, lineBottom - CARD.height - 5),
        large: spot(right, cardTop),
        single: spot(right, cardTop)
      }
    };
  }

  return {draw};
});
