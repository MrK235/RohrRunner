/* Liest Kunde, Projekt, Nummer und Standort aus dem Schriftfeld eines Grundrisses und ergänzt sie aus dem
   Dateinamen. Das Ergebnis sind Vorschläge mit Quelle; übernommen wird erst, was der Mensch bestätigt. Das Modul
   rechnet nur mit Texten und Positionen und braucht weder PDF.js noch Oberfläche. */
(function (root) {
  'use strict';
  const Model = root.RohrRunnerModel;

  // Beschriftungen in der Schreibweise von labelKey(). „other“ grenzt Zellen ab, liefert aber keinen Vorschlag.
  const LABELS = {
    customer:
      'bauherr|bauherrin|bauherrschaft|bauherr in|bauherren|bauherr auftraggeber|auftraggeber|auftraggeberin|kunde|kundin|kundenname|kundenadresse|kundenanschrift|besteller|betreiber|eigentuemer|client|customer',
    project:
      'projekt|projektname|projektbezeichnung|bauprojekt|bauvorhaben|bv|vorhaben|objekt|bauobjekt|objektname|projekt objekt|massnahme|baumassnahme|project',
    number:
      'projektnummer|projekt nr|projektnr|projekt no|proj nr|auftragsnummer|auftrags nr|auftragsnr|auftrag nr|kommission|kommissionsnummer|kommissions nr|kom nr|objektnummer|objekt nr|objektnr|vorgangsnummer|project no',
    // Kann auch eine Plannummer sein und gilt deshalb nur, wenn keine Projektnummer beschriftet ist.
    weakNumber: 'nummer',
    site: 'projektadresse|projektanschrift|objektadresse|objektanschrift|bauort|standort|baustelle|bauadresse|einbauort|aufstellort',
    street: 'strasse|str|strasse nr|strasse hausnummer|anschrift|adresse',
    city: 'ort|plz ort|plz stadt|plz|stadt',
    other:
      'planinhalt|planbezeichnung|plantitel|plan|plan nr|plannummer|planart|zeichnung|zeichnungs nr|zeichnungsnr|zeichnungsnummer|zeichnungsname|blatt|blatt nr|blattgroesse|format|massstab|masstab|datum|index|name|aenderung|aenderungen|bemerkung|bemerkungen|gezeichnet|gez|geaendert|geprueft|gepr|bearbeitet|bearbeiter|bearb|sachbearbeiter|planer|planverfasser|architekt|architekten|entwurfsverfasser|bauleitung|projektleitung|projektleiter|projektstatus|status|phase|leistungsphase|freigabe|freigegeben|unterschrift|telefon|tel|telefax|fax|mobil|email|e mail|web|internet|gewerk|geschoss|bauteil|anlage|verteiler|plangroesse|hoehe|inhalt|benennung|bezeichnung|titel|ersteller|erstellt|stand|revision|rev|ansprechpartner|kontakt|leistung'
  };
  const ROLES = new Map(Object.entries(LABELS).flatMap(([role, keys]) => keys.split('|').map(key => [key, role])));
  const labelKey = text =>
    Model.foldBoth(text)[0]
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  const roleOf = text => (text.length <= 40 ? ROLES.get(labelKey(text)) || null : null);

  /* Manche Programme speichern statt der Zeichen die Glyphnummern der Schrift Calibri; aus „Kunde“ wird dann
     „<ƵŶĚĞ“. Die Nummern sind fest, der Text lässt sich zurückübersetzen. */
  const GLYPHS = new Map();
  for (const [chars, numbers] of [
    [
      ' ABCDEFGHIJKLMNOPQRSTUVWXYZ',
      '3 4 17 18 24 28 38 39 44 47 58 60 62 68 69 75 87 89 90 94 100 104 115 116 121 122 127'
    ],
    [
      'abcdefghijklmnopqrstuvwxyz',
      '258 271 272 282 286 296 336 346 349 361 364 367 373 374 381 393 395 396 400 410 437 448 449 454 455 460'
    ],
    ['Ääöüß0123456789', '9 263 386 442 408 1004 1005 1006 1007 1008 1009 1010 1011 1012 1013'],
    ['.,:/-–()&+"@', '856 853 855 876 882 883 894 895 920 1085 919 923']
  ])
    numbers.split(' ').forEach((number, i) => GLYPHS.set(String.fromCharCode(number), [...chars][i]));
  // Liefert lesbaren Text oder '' für Zeichenfolgen ohne erkennbare Bedeutung.
  function decode(text) {
    const chars = [...text],
      visible = chars.filter(char => char.trim() && char > ' ');
    if (visible.filter(char => char >= 'Ā' && GLYPHS.has(char)).length < visible.length * 0.4)
      // Eigene Zeichenbereiche und Steuerzeichen stammen aus Schriften ohne Zeichentabelle.
      return /[\u0001-\u0008\u000e-\u001f\ue000-\uf8ff\ufffd]/.test(text) ? '' : text;
    return chars.every(char => GLYPHS.has(char)) ? chars.map(char => GLYPHS.get(char)).join('') : '';
  }

  // Wandelt die Textausgabe von PDF.js in Texte mit Lage auf der Seite um (y nach unten, Grundlinie).
  function fromPdf(content, viewport) {
    const [a, b, c, d, e, f] = viewport.transform;
    return content.items
      .filter(item => item.str?.trim())
      .map(({str, transform: t, width}) => {
        const m = [
          a * t[0] + c * t[1],
          b * t[0] + d * t[1],
          a * t[2] + c * t[3],
          b * t[2] + d * t[3],
          a * t[4] + c * t[5] + e,
          b * t[4] + d * t[5] + f
        ];
        return {
          text: str,
          x: m[4],
          y: m[5],
          w: width * Math.hypot(a, b),
          h: Math.hypot(m[2], m[3]),
          angle: (Math.atan2(m[1], m[0]) * 180) / Math.PI
        };
      });
  }

  // Zerlegt die Seite nach Leserichtung; gedrehte Schriftfelder werden so gelesen wie aufrechte.
  function frames(items) {
    const byAngle = new Map();
    for (const item of items) {
      const text = decode(item.text).replace(/\s+/g, ' ').trim(),
        turn = Math.round((item.angle || 0) / 90);
      if (!text || !(item.h > 0) || Math.abs((item.angle || 0) - turn * 90) > 3) continue;
      const key = ((turn % 4) + 4) % 4,
        [cos, sin] = [
          [1, 0],
          [0, 1],
          [-1, 0],
          [0, -1]
        ][key],
        w = item.w > 0 ? item.w : text.length * item.h * 0.5,
        corners = [
          [item.x + sin * item.h, item.y - cos * item.h],
          [item.x + cos * w, item.y + sin * w]
        ];
      if (!byAngle.has(key)) byAngle.set(key, []);
      byAngle.get(key).push({
        text,
        x: item.x * cos + item.y * sin,
        y: item.y * cos - item.x * sin,
        w,
        h: item.h,
        box: {
          x0: Math.min(corners[0][0], corners[1][0]),
          y0: Math.min(corners[0][1], corners[1][1]),
          x1: Math.max(corners[0][0], corners[1][0]),
          y1: Math.max(corners[0][1], corners[1][1])
        }
      });
    }
    return [...byAngle.values()].map(segments);
  }
  const union = boxes => ({
    x0: Math.min(...boxes.map(box => box.x0)),
    y0: Math.min(...boxes.map(box => box.y0)),
    x1: Math.max(...boxes.map(box => box.x1)),
    y1: Math.max(...boxes.map(box => box.y1))
  });

  // Fügt nebeneinander stehende Stücke zu Texten zusammen und trennt Beschriftung und Wert in derselben Zeile.
  function segments(items) {
    const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x),
      used = new Set(),
      joined = [];
    for (const [index, first] of sorted.entries()) {
      if (used.has(first)) continue;
      const row = sorted
        .slice(index)
        .filter(item => !used.has(item) && Math.abs(item.y - first.y) <= 0.3 * Math.min(item.h, first.h))
        .sort((a, b) => a.x - b.x);
      let current = null;
      for (const item of row) {
        used.add(item);
        const gap = current ? item.x - (current.x + current.w) : 0,
          text = current && `${current.text}${gap > 0.15 * item.h ? ' ' : ''}${item.text}`,
          fits =
            current &&
            gap <= 0.9 * Math.max(item.h, current.h) &&
            gap > -0.5 * item.h &&
            item.h / current.h > 0.6 &&
            item.h / current.h < 1.7;
        if (fits && (roleOf(text) || !(roleOf(current.text) || roleOf(item.text))))
          Object.assign(current, {text, w: item.x + item.w - current.x, box: union([current.box, item.box])});
        else joined.push((current = {...item}));
      }
    }
    const result = [];
    for (const item of joined) {
      const inline =
          item.text.match(/^([^:]{1,40}):\s*(\S.*)$/) ||
          item.text
            .match(/^(\S+(?:[ -]\S+)?)\s+(\S*\d\S*)$/)
            ?.map((part, i, all) => (i === 1 && ROLES.get(labelKey(all[1])) !== 'number' ? '' : part)),
        role = roleOf(item.text);
      if (role) result.push({...item, role, colon: /:\s*$/.test(item.text)});
      else if (inline && roleOf(inline[1])) {
        const share = (item.w * inline[1].length) / item.text.length;
        result.push({...item, text: inline[1], w: share, role: roleOf(inline[1]), colon: true, inline: inline[2]});
      } else result.push(item);
    }
    return result;
  }

  const PROSE = /§|www\.|https?:|@|\btel(?:efon)?\b|\bfax\b/i;
  const title = label => label.text.replace(/[\s:]+$/, '');
  // Liest die Zelle zu einer Beschriftung: rechts daneben oder darunter, bis zur nächsten Beschriftung.
  function cell(label, texts) {
    if (label.inline) return [{...label, text: label.inline}];
    const labels = texts.filter(item => item.role && item !== label),
      h = label.h,
      right = Math.min(
        Infinity,
        ...labels.filter(item => item.x > label.x + h && Math.abs(item.y - label.y) <= 0.8 * h).map(item => item.x)
      ),
      bottom = Math.min(
        Infinity,
        ...labels
          .filter(
            item => item.y > label.y + 0.6 * h && item.x > label.x - 2 * h && item.x < Math.min(right, label.x + 10 * h)
          )
          .map(item => item.y - 0.4 * item.h)
      ),
      free = texts.filter(item => !item.role && item.x < right && item.y < bottom),
      beside = free
        .filter(
          item =>
            item.x >= label.x + label.w - 0.4 * h &&
            item.x - (label.x + label.w) <= 30 * h &&
            Math.abs(item.y - label.y) <= 0.5 * Math.max(h, item.h)
        )
        .sort((a, b) => a.x - b.x)[0],
      under = free
        .filter(
          item =>
            item.x > label.x - h && item.x < label.x + 10 * h && item.y > label.y + 0.3 * h && item.y <= label.y + 5 * h
        )
        .sort((a, b) => a.y - b.y || a.x - b.x)[0],
      first = beside || under;
    if (!first) return [];
    const lines = [first],
      starts = [first.x, label.x];
    while (lines.length < 6) {
      const last = lines.at(-1),
        next = free
          .filter(
            item =>
              item.y > last.y + 0.4 * last.h &&
              item.y <= last.y + 2.4 * Math.max(last.h, item.h) &&
              item.h / first.h > 0.6 &&
              item.h / first.h < 1.7 &&
              starts.some(x => Math.abs(item.x - x) <= 1.5 * first.h)
          )
          .sort((a, b) => a.y - b.y || a.x - b.x)[0];
      if (!next) break;
      lines.push(next);
    }
    const prose = lines.findIndex(item => item.text.length > 80 || PROSE.test(item.text));
    return prose < 0 ? lines : lines.slice(0, prose);
  }

  const CITY = /(?:^|[\s,;])(?:(?:D|DE)[- ])?(\d{5})\s+(\p{Lu}[\p{L}.'’()/ -]*\p{L}\)?)/u,
    CITY_SHORT = /^(?:(?:A|AT|CH)[- ])?(\d{4})\s+(\p{Lu}[\p{L}.'’()/ -]*\p{L}\)?)$/u,
    STREET =
      /^\p{L}[\p{L}.'’ -]*(?:str\.?|straße|strasse|weg|platz|allee|ring|gasse|damm|ufer|chaussee|markt|graben|steig|pfad|wall|zeile|promenade|höhe)\s*\d+\s?\p{L}?(?:\s?[-–/+]\s?\d+\s?\p{L}?)?$/iu,
    NUMBERED = /^\p{L}[\p{L}.'’ -]*\s\d+\s?\p{L}?(?:\s?[-–/+]\s?\d+\s?\p{L}?)?$/u,
    LEGAL = /\b(?:gmbh|mbh|ag|kg|kgaa|ohg|gbr|ug|se|eg|e\.?\s?k\.?|e\.?\s?v\.?)\b\.?/i,
    PERSON = /^(?:z\.?\s?hd\.?|herrn?|frau|c\/o|vertreten|inh\.?|ansprechpartner)\b/i;
  // Trennt Namen und Anschrift. Eine Zeile „Wort Zahl“ gilt nur direkt vor dem Ort als Straße, sonst als Name.
  function splitLines(lines) {
    const parts = lines.flatMap((line, row) =>
        line.text.split(/\s*[,;]\s+/).map((text, column) => ({text: text.trim(), row, column}))
      ),
      result = {names: [], street: '', city: '', cityName: ''};
    parts.forEach((part, i) => {
      const found = part.text.match(CITY) || part.text.match(CITY_SHORT);
      if (found) {
        if (result.city) return;
        result.cityName = found[2].trim();
        result.city = `${found[1]} ${result.cityName}`;
        // „Hauptstraße 5 12345 Ort“ in einem Stück
        const before = part.text.slice(0, found.index).trim();
        if (before && !result.street && NUMBERED.test(before)) result.street = before;
        return;
      }
      const next = parts[i + 1]?.text || '';
      if (
        !result.street &&
        (STREET.test(part.text) || (NUMBERED.test(part.text) && (CITY.test(next) || CITY_SHORT.test(next))))
      )
        result.street = part.text;
      else if (part.text && !result.street && !result.city) result.names.push(part);
    });
    return result;
  }
  function customerName(names) {
    const parts = [];
    for (const {text, column} of names) {
      if (PERSON.test(text)) break;
      // Nach einem Komma folgt meist die Kontaktperson, außer der Zusatz gehört zur Firma.
      if (column > 0 && !LEGAL.test(text)) continue;
      parts.push(text);
      if (LEGAL.test(text) || parts.length === 3) break;
    }
    return parts.join(' ');
  }
  const placeOf = ({street, city}) => [street, city].filter(Boolean).join(', ');

  // Dateiname: Datum, Maßstab, Index und Fachwörter sind kein Projektname.
  const NOISE =
      /^(?:.*(?:grundri(?:ss|ß)|lageplan|aufstell|einrichtungsplan|bestandsplan|installationsplan).*|plan|pl[aä]ne|ansicht|ansichten|schnitt|eg|ug|dg|og|\d\.?og|\d\.?ug|gr\d+|index|idx|rev|vorabzug|entwurf|anfrage|kopie|final|stand|version|v\d+|a[0-4]q?|din|din-?a\d.*|dwg|pdf|kälte|kälteplan|kältetechnik|kühlung|klima|klimaplan|lüftung|tga|m|\p{L}|\d+)$/iu,
    DATE =
      /^(?:(?:19|20)?\d{2}[-.](?:0?[1-9]|1[0-2])[-.](?:0?[1-9]|[12]\d|3[01])|(?:0?[1-9]|[12]\d|3[01])[-.](?:0?[1-9]|1[0-2])[-.](?:19|20)?\d{2})$/,
    SCALE = /^(?:m\s?)?1[-:]\d{2,3}$/i,
    NUMBER = /^(?:\d{6,10}|(?:19|20)\d{2}[-/]\d{3,5}\p{L}?|\d{2}[-/]\d{3,5}\p{L}?)$/u;
  function readFileName(fileName) {
    const base = String(fileName || '')
        .normalize('NFC')
        .replace(/\.pdf$/i, '')
        .trim(),
      result = {number: '', street: '', city: '', cityName: '', name: ''},
      tokens = base
        .split(/_+|\s+[-–]\s+/)
        .map(token => token.trim())
        .filter(Boolean),
      rest = [];
    for (const token of tokens) {
      const address = splitLines([{text: token}]);
      if (address.city || address.street) {
        for (const key of ['street', 'city', 'cityName']) result[key] = result[key] || address[key];
        continue;
      }
      // Ohne Leerzeichen und Unterstriche trennen Bindestriche die Angaben.
      const words =
        tokens.length === 1 && !/\s/.test(token) && !NUMBER.test(token) ? token.split('-') : token.split(/\s+/);
      for (const word of words) {
        const plain = word.replace(/^\(|\)$/g, '');
        if (!result.number && NUMBER.test(plain) && !DATE.test(plain)) result.number = plain;
        else if (!DATE.test(plain) && !SCALE.test(plain) && !NOISE.test(plain) && !NUMBER.test(plain)) rest.push(word);
      }
    }
    result.name = rest.join(' ');
    return result;
  }

  const GENERIC = new Set(
    'filiale|neubau|umbau|ausbau|anbau|erweiterung|sanierung|modernisierung|renovierung|laden|ladenbau|shop|markt|verkauf|objekt|projekt|bauvorhaben|kuehlung|kaelte|klima'.split(
      '|'
    )
  );
  const digits = value => value.replace(/\D/g, '');

  /* page: {items, width, height} mit Texten aus fromPdf. Ergebnis je Feld: {value, source, boxes}; other nennt eine
     abweichende Angabe aus dem Dateinamen. region ist das Schriftfeld in Seitenkoordinaten. */
  function read({items = [], width, height}, fileName = '') {
    const file = readFileName(fileName),
      fields = {},
      groups = frames(items);
    let best = {score: 0, texts: [], labels: []};
    for (const texts of groups) {
      const labels = texts.filter(item => item.role);
      for (const label of labels) {
        const near = labels.filter(
          item =>
            Math.abs(item.x - label.x) <= 60 * Math.max(item.h, label.h) &&
            Math.abs(item.y - label.y) <= 45 * Math.max(item.h, label.h)
        );
        label.score = new Set(near.map(item => labelKey(item.text))).size;
        if (label.score > best.score) best = {score: label.score, texts, labels: near};
      }
    }
    // Ein einzelnes „Kunde“ irgendwo im Plan ist noch kein Schriftfeld.
    const labels = best.score >= 2 ? best.labels : [],
      cells = new Map(labels.map(label => [label, cell(label, best.texts)])),
      ranked = role =>
        labels
          .filter(label => label.role === role && cells.get(label).length)
          .sort((a, b) => b.score - a.score || Number(b.colon) - Number(a.colon) || b.y - a.y),
      // Straße und Ort gehören zu Kunde oder Projekt, je nachdem, was in derselben Spalte darüber steht.
      ownerOf = label =>
        labels
          .filter(
            item =>
              ['customer', 'project', 'site'].includes(item.role) &&
              item.y < label.y &&
              Math.abs(item.x - label.x) <= 3 * label.h
          )
          .sort((a, b) => b.y - a.y)[0]?.role,
      set = (field, value, source, lines) => {
        const text = value.replace(/\s+/g, ' ').trim().slice(0, 120);
        if (text && !fields[field])
          fields[field] = {value: text, source, boxes: lines.map(line => line.box).filter(Boolean)};
      },
      fromBlock = (...from) =>
        `Aus dem Schriftfeld, Feld ${[...new Set(from.map(title))].map(name => `„${name}“`).join(' und ')}`;

    for (const label of ranked('customer')) {
      const lines = cells.get(label);
      set('customer', customerName(splitLines(lines).names), fromBlock(label), lines);
    }
    for (const role of ['number', 'weakNumber'])
      for (const label of ranked(role)) {
        const [line] = cells.get(label),
          value = line.text.split(/\s{2,}|\s+[-–]\s+/)[0];
        if (
          /\d/.test(value) &&
          value.length <= (role === 'number' ? 30 : 16) &&
          !DATE.test(value) &&
          !SCALE.test(value) &&
          (role === 'number' || digits(value).length >= 4)
        )
          set('number', value, fromBlock(label), [line]);
      }
    const site = {street: '', city: '', cityName: '', lines: [], labels: []},
      addSite = (part, label, lines) => {
        for (const key of ['street', 'city', 'cityName'])
          if (part[key] && !site[key]) {
            site[key] = part[key];
            site.labels.push(label);
            site.lines.push(...lines.filter(line => !site.lines.includes(line)));
          }
      };
    const isVague = name =>
      GENERIC.has(labelKey(name)) || Model.companyKey(name) === Model.companyKey(fields.customer?.value || '');
    let project = null;
    for (const label of ranked('site')) {
      const lines = cells.get(label),
        part = splitLines(lines);
      // „Bauort: Musterstadt“ nennt nur den Ort ohne Postleitzahl.
      if (!part.city && !part.street && part.names.length === 1 && part.names[0].text.length <= 60)
        Object.assign(part, {city: part.names[0].text, cityName: part.names[0].text});
      addSite(part, label, lines);
    }
    for (const label of ranked('project')) {
      const lines = cells.get(label),
        part = splitLines(lines),
        name = part.names
          .map(item => item.text)
          .slice(0, 3)
          .join(' ');
      addSite(part, label, lines);
      // „Bauvorhaben: Umbau Nord“ sagt mehr als „Objekt: Filiale“.
      if (name && (!project || (isVague(project.name) && !isVague(name)))) project = {name, label, lines};
    }
    for (const label of [...ranked('street'), ...ranked('city')])
      if (['project', 'site'].includes(ownerOf(label))) {
        const [line] = cells.get(label),
          part = splitLines([line]);
        if (label.role === 'street' && !part.street && !part.city) part.street = line.text;
        if (label.role === 'city' && !part.city)
          Object.assign(part, {city: line.text, cityName: line.text.replace(/^\d+\s*/, '')});
        addSite(part, label, [line]);
      }
    if (placeOf(site)) set('city', placeOf(site), fromBlock(...site.labels), site.lines);
    else if (placeOf(file)) set('city', placeOf(file), 'Aus dem Dateinamen', []);

    // „Filiale“ oder der Kundenname allein unterscheiden kein Projekt; dann hilft der Standort.
    const placeName = place => [place.cityName, place.street].filter(Boolean).join(', '),
      derived = place => {
        const word =
          project && Model.companyKey(project.name) !== Model.companyKey(fields.customer?.value || '')
            ? project.name
            : '';
        return [word, placeName(place)].filter(Boolean).join(' ');
      };
    const known = placeName(site) ? site : file,
      needsPlace =
        !project || Boolean(project && (GENERIC.has(labelKey(project.name)) || derived(known) === placeName(known)));
    if (!needsPlace) set('name', project.name, fromBlock(project.label), project.lines);
    else if (placeName(known))
      set(
        'name',
        derived(known),
        known === site ? 'Aus dem Standort im Schriftfeld gebildet' : 'Aus dem Standort im Dateinamen gebildet',
        [...(project ? project.lines : []), ...site.lines]
      );
    else if (project) set('name', project.name, fromBlock(project.label), project.lines);
    if (file.name) set('name', file.name, 'Aus dem Dateinamen', []);

    if (file.number) {
      if (!fields.number) set('number', file.number, 'Aus dem Dateinamen', []);
      else if (digits(fields.number.value) === digits(file.number)) fields.number.source += ' und aus dem Dateinamen';
    }
    // Derselbe Ort, anders geschrieben: Eine der beiden Angaben enthält einen Tippfehler.
    if (site.city && file.city && digits(site.city) === digits(file.city) && site.cityName !== file.cityName) {
      const other = {street: site.street || file.street, city: file.city, cityName: file.cityName};
      fields.city.other = {
        value: placeOf(other),
        source: 'Aus dem Dateinamen',
        name: needsPlace && fields.name ? derived(other) : ''
      };
    }

    const boxes = [...labels, ...Object.values(fields).flatMap(field => field.boxes.map(box => ({box})))].map(
        item => item.box
      ),
      block = boxes.length ? union(boxes) : null,
      pad = block ? Math.max(8, 0.03 * Math.max(block.x1 - block.x0, block.y1 - block.y0)) : 0;
    return {
      fields,
      readable: groups.some(texts => texts.length > 0),
      found: labels.length > 0 && Object.values(fields).some(field => field.boxes.length),
      // Ohne erkanntes Schriftfeld zeigt der Ausschnitt die Ecke, in der es üblicherweise steht.
      region: block
        ? {
            x0: Math.max(0, block.x0 - pad),
            y0: Math.max(0, block.y0 - pad),
            x1: Math.min(width, block.x1 + pad),
            y1: Math.min(height, block.y1 + pad)
          }
        : {x0: width * 0.72, y0: height * 0.8, x1: width, y1: height}
    };
  }

  root.RohrRunnerTitleBlock = {fromPdf, read, readFileName, decode};
})(typeof window !== 'undefined' ? window : globalThis);
