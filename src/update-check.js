(() => {
  const currentText = document.querySelector('.overview-version')?.textContent || '';
  const notice = document.getElementById('updateNotice');
  const parseVersion = value => {
    const match = String(value)
      .trim()
      .match(/^(?:Version\s+)?v?(\d+)\.(\d+)\.(\d+)$/i);
    return match ? match.slice(1).map(Number) : null;
  };
  const current = parseVersion(currentText);
  if (!current || !notice) return;

  // Die Prüfung fragt bei GitHub nach der neuesten Version und lässt sich dauerhaft abschalten.
  const STORAGE = 'rohrrunner.updateCheck.v1',
    toggle = document.getElementById('updateCheck');
  let enabled = true;
  try {
    enabled = localStorage.getItem(STORAGE) !== '0';
  } catch {}
  if (toggle) {
    toggle.checked = enabled;
    toggle.onchange = () => {
      try {
        localStorage.setItem(STORAGE, toggle.checked ? '1' : '0');
      } catch {}
      if (toggle.checked) checkForUpdate();
      else notice.hidden = true;
    };
  }

  async function checkForUpdate() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    let release;
    try {
      const response = await fetch('https://api.github.com/repos/MrK235/RohrRunner/releases/latest', {
        headers: {Accept: 'application/vnd.github+json'},
        cache: 'no-store',
        signal: controller.signal
      });
      if (!response.ok) return;
      release = await response.json();
    } catch {
      return;
    } finally {
      clearTimeout(timeout);
    }

    if (!release || release.draft || release.prerelease) return;
    const latest = parseVersion(release.tag_name);
    if (!latest) return;
    const difference = latest.findIndex((part, index) => part !== current[index]);
    if (difference < 0 || latest[difference] < current[difference]) return;
    const version = latest.join('.');
    notice.querySelector('[data-update-version]').textContent = version;
    const link = notice.querySelector('[data-update-link]');
    link.href = `https://github.com/MrK235/RohrRunner/releases/tag/v${version}`;
    link.onclick = async event => {
      const invoke = window.__TAURI__?.core?.invoke;
      if (typeof invoke !== 'function') return;
      event.preventDefault();
      try {
        await invoke('open_release_page', {version});
      } catch (error) {
        console.error('Release-Seite konnte nicht geöffnet werden.', error);
        const message = notice.querySelector('[data-update-error]');
        message.textContent = `Browser konnte nicht geöffnet werden. Link: ${link.href}`;
        message.hidden = false;
        const copy = notice.querySelector('[data-update-copy]');
        copy.hidden = !navigator.clipboard?.writeText;
        copy.onclick = async () => {
          try {
            await navigator.clipboard.writeText(link.href);
            copy.textContent = 'Link kopiert';
          } catch {
            message.textContent = `Link bitte manuell kopieren: ${link.href}`;
          }
        };
      }
    };
    notice.hidden = false;
    notice.querySelector('[data-update-dismiss]').onclick = () => {
      notice.hidden = true;
    };
  }
  if (enabled) checkForUpdate();
})();
