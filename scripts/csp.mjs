// Content Security Policy der Webversion. Der lokale Server sendet sie als Header, prepare-web.mjs trägt sie in die
// veröffentlichte index.html ein. Unter file:// gilt sie nicht, weil 'self' dort keine Dateien einschließt.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const inlineHashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`);

export const policy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-eval' ${inlineHashes.join(' ')}`,
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data: blob:",
  "connect-src 'self' https://api.github.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');
