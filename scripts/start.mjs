// Startet den lokalen Server und öffnet den Browser. Läuft RohrRunner bereits, wird nur der Browser geöffnet.
import { spawn } from 'node:child_process';

const port = Number(process.env.ROHRRUNNER_PORT) || 4173, url = `http://127.0.0.1:${port}/`;

async function occupant() {
  try {
    const response = await fetch(`${url}manifest.webmanifest`, { signal: AbortSignal.timeout(1500) });
    return response.ok && (await response.text()).includes('RohrRunner') ? 'rohrrunner' : 'other';
  } catch (error) {
    return error.cause?.code === 'ECONNREFUSED' ? 'free' : 'other';
  }
}
function openBrowser() {
  if (process.env.ROHRRUNNER_NO_BROWSER) return;
  const [command, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  const child = spawn(command, args, { stdio: 'ignore', detached: true });
  child.on('error', () => console.log(`Bitte im Browser öffnen: ${url}`));
  child.unref();
}

const state = await occupant();
if (state === 'other') {
  console.error(`Port ${port} ist durch ein anderes Programm belegt. Anderen Port wählen, zum Beispiel ROHRRUNNER_PORT=${port + 1}.`);
  process.exit(1);
}
if (state === 'rohrrunner') console.log(`RohrRunner läuft bereits: ${url}`);
else {
  await (await import('./serve.mjs')).ready;
  console.log('Zum Beenden Strg+C drücken oder dieses Fenster schließen.');
}
openBrowser();
