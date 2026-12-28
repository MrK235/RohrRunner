(() => {
  'use strict';
  const encoder = new TextEncoder();
  const crcTable = Uint32Array.from({length: 256}, (_, value) => {
    let crc = value;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    return crc >>> 0;
  });
  const crc32 = bytes => {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };
  function dosDateTime(date) {
    const value = typeof date?.getTime === 'function' && !Number.isNaN(date.getTime()) ? date : new Date();
    const year = Math.min(2107, Math.max(1980, value.getFullYear()));
    return {
      time: (value.getHours() << 11) | (value.getMinutes() << 5) | Math.floor(value.getSeconds() / 2),
      date: ((year - 1980) << 9) | ((value.getMonth() + 1) << 5) | value.getDate()
    };
  }
  function create(files, modified = new Date()) {
    const stamp = dosDateTime(modified);
    if (files.length > 0xffff) throw new Error('Zu viele Dateien für ein ZIP-Archiv.');
    const localParts = [],
      directoryParts = [];
    let offset = 0;
    for (const file of files) {
      const name = encoder.encode(file.name),
        data = typeof file.data === 'string' ? encoder.encode(file.data) : new Uint8Array(file.data);
      if (!name.length) throw new Error('ZIP-Dateiname darf nicht leer sein.');
      if (name.length > 0xffff || data.length > 0xffffffff || offset > 0xffffffff)
        throw new Error('Datei ist für ein ZIP-Archiv zu groß.');
      const crc = crc32(data),
        local = new Uint8Array(30 + name.length),
        localView = new DataView(local.buffer);
      localView.setUint32(0, 0x04034b50, true);
      localView.setUint16(4, 20, true);
      localView.setUint16(6, 0x0800, true);
      localView.setUint16(8, 0, true);
      localView.setUint16(10, stamp.time, true);
      localView.setUint16(12, stamp.date, true);
      localView.setUint32(14, crc, true);
      localView.setUint32(18, data.length, true);
      localView.setUint32(22, data.length, true);
      localView.setUint16(26, name.length, true);
      local.set(name, 30);
      localParts.push(local, data);
      const entry = new Uint8Array(46 + name.length),
        view = new DataView(entry.buffer);
      view.setUint32(0, 0x02014b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, 20, true);
      view.setUint16(8, 0x0800, true);
      view.setUint16(10, 0, true);
      view.setUint16(12, stamp.time, true);
      view.setUint16(14, stamp.date, true);
      view.setUint32(16, crc, true);
      view.setUint32(20, data.length, true);
      view.setUint32(24, data.length, true);
      view.setUint16(28, name.length, true);
      view.setUint32(42, offset, true);
      entry.set(name, 46);
      directoryParts.push(entry);
      offset += local.length + data.length;
    }
    const directorySize = directoryParts.reduce((sum, part) => sum + part.length, 0);
    if (offset + directorySize > 0xffffffff) throw new Error('ZIP-Archiv ist zu groß.');
    const end = new Uint8Array(22),
      endView = new DataView(end.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(8, files.length, true);
    endView.setUint16(10, files.length, true);
    endView.setUint32(12, directorySize, true);
    endView.setUint32(16, offset, true);
    const parts = [...localParts, ...directoryParts, end],
      archive = new Uint8Array(offset + directorySize + end.length);
    let cursor = 0;
    for (const part of parts) {
      archive.set(part, cursor);
      cursor += part.length;
    }
    return archive;
  }
  const isArchive = bytes => bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;
  async function inflate(data, limit) {
    if (typeof DecompressionStream !== 'function')
      throw new Error('Dieser Browser kann das ZIP-Archiv nicht entpacken. Bitte zuerst selbst entpacken.');
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),
      parts = [];
    let size = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.length;
      // Die Größenangabe im Archiv kann falsch sein; begrenzt wird deshalb beim Entpacken.
      if (size > limit) {
        reader.cancel().catch(() => {});
        throw new Error('Datei im ZIP-Archiv ist zu groß.');
      }
      parts.push(value);
    }
    const result = new Uint8Array(size);
    let cursor = 0;
    for (const part of parts) {
      result.set(part, cursor);
      cursor += part.length;
    }
    return result;
  }
  // Liefert den Inhalt der einzigen Datei mit dieser Endung. limit begrenzt die entpackte Größe in Bytes.
  async function extract(archive, extension, limit) {
    const broken = () => new Error('ZIP-Archiv ist beschädigt.'),
      view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength),
      decoder = new TextDecoder();
    // Das Verzeichnis steht am Ende, dahinter höchstens ein Kommentar von 65535 Bytes.
    let end = archive.length - 22;
    const first = Math.max(0, end - 0xffff);
    while (end >= first && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < first) throw broken();
    const matches = [];
    let offset = view.getUint32(end + 16, true);
    for (let i = view.getUint16(end + 10, true); i > 0; i--) {
      if (offset + 46 > archive.length || view.getUint32(offset, true) !== 0x02014b50) throw broken();
      const nameLength = view.getUint16(offset + 28, true),
        name = decoder.decode(archive.subarray(offset + 46, offset + 46 + nameLength));
      // Von macOS gepackte Archive enthalten zusätzlich Begleitdateien.
      if (name.toLowerCase().endsWith(extension) && !name.startsWith('__MACOSX/')) matches.push(offset);
      offset += 46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    }
    if (!matches.length) throw new Error(`Das ZIP-Archiv enthält keine ${extension}-Datei.`);
    if (matches.length > 1) throw new Error(`Das ZIP-Archiv enthält mehrere ${extension}-Dateien.`);
    const [entry] = matches,
      method = view.getUint16(entry + 10, true),
      packedSize = view.getUint32(entry + 20, true),
      local = view.getUint32(entry + 42, true);
    if (view.getUint16(entry + 8, true) & 1) throw new Error('Verschlüsselte ZIP-Archive werden nicht unterstützt.');
    if (view.getUint32(entry + 24, true) > limit) throw new Error('Datei im ZIP-Archiv ist zu groß.');
    if (local + 30 > archive.length || view.getUint32(local, true) !== 0x04034b50) throw broken();
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (start + packedSize > archive.length) throw broken();
    const packed = archive.subarray(start, start + packedSize);
    if (method !== 0 && method !== 8) throw new Error('Komprimierung des ZIP-Archivs wird nicht unterstützt.');
    // Fehlerhafte Deflate-Daten meldet der Browser als TypeError.
    const data =
      method === 8
        ? await inflate(packed, limit).catch(error => {
            throw error instanceof TypeError ? broken() : error;
          })
        : packed;
    if (crc32(data) !== view.getUint32(entry + 16, true)) throw broken();
    return data;
  }
  window.RohrRunnerZip = {create, isArchive, extract};
})();
