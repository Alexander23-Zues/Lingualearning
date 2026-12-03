import {useEffect, useState, useSyncExternalStore} from 'react';
import {uiText, useUiLanguage} from './i18n';
import {Button, Icon, Modal} from './ui';
import './install-app.css';

let promptEvent = null;
let installed = false;
let reminderSeen = false;
const reminderKey = 'linguakids.install-reminder-seen';
const listeners = new Set();
const displayMode = window.matchMedia?.('(display-mode: standalone)');
const mobileLayout = () => window.matchMedia?.('(max-width: 700px), (hover: none) and (pointer: coarse)')?.matches;
const isAppleMobile = userAgent => /iPad|iPhone|iPod/i.test(userAgent) ||
  (/Macintosh/i.test(userAgent) && navigator.maxTouchPoints > 1);

function showOnce() {
  if (reminderSeen) return false;
  reminderSeen = true;
  try {
    if (localStorage.getItem(reminderKey)) return false;
    localStorage.setItem(reminderKey, '1');
  } catch {
    // The in-memory value still prevents duplicate prompts during navigation.
  }
  return true;
}

function notify() {
  for (const listener of listeners) listener();
}
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  promptEvent = event;
  notify();
});
window.addEventListener('appinstalled', () => {
  installed = true;
  promptEvent = null;
  notify();
});
displayMode?.addEventListener?.('change', notify);

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function installState() {
  if (installed || displayMode?.matches || navigator.standalone === true) return 'installed';
  return promptEvent ? 'ready' : 'manual';
}

function InstallSteps() {
  const ua = navigator.userAgent;
  if (!window.isSecureContext) return <p className="install-steps">{uiText('Open the secure HTTPS address to install LinguaKids.')}</p>;
  if (isAppleMobile(ua)) return <ol className="install-steps">
    <li>{uiText('Open LinguaKids in Safari and tap')} <strong>{uiText('Share')}</strong>.</li>
    <li>{uiText('Choose')} <strong>{uiText('Add to Home Screen')}</strong>.</li>
    <li>{uiText('Turn on Open as Web App if shown, then tap Add.')}</li>
  </ol>;
  if (/Macintosh.*Safari/i.test(ua) && !/Chrome|Chromium|Edg|Firefox|OPR/i.test(ua)) {
    return <ol className="install-steps">
      <li>{uiText('In Safari, open the File menu and choose Add to Dock.')}</li>
      <li>{uiText('Confirm by clicking Add.')}</li>
    </ol>;
  }
  return <ol className="install-steps">
    <li>{uiText('Open LinguaKids in Chrome or Edge.')}</li>
    <li>{uiText('Open the browser menu and choose Install app or Add to Home screen, if available.')}</li>
    <li>{uiText('Confirm the installation in your browser.')}</li>
  </ol>;
}

export function InstallApp({autoShow = false}) {
  useUiLanguage();
  const state = useSyncExternalStore(subscribe, installState);
  const [open, setOpen] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (autoShow && window.isSecureContext && mobileLayout() && state !== 'installed' && showOnce()) {
      setShowSteps(isAppleMobile(navigator.userAgent));
      setOpen(true);
    }
  }, [autoShow, state]);
  if (state === 'installed') return null;

  async function promptInstall() {
    const request = promptEvent;
    if (!request) {
      setShowSteps(true);
      setOpen(true);
      return;
    }
    promptEvent = null;
    notify();
    setBusy(true);
    setMessage('');
    try {
      const choice = await request.prompt();
      const result = choice?.outcome ? choice : await request.userChoice;
      if (result?.outcome === 'accepted') setOpen(false);
      else {
        setShowSteps(true);
        setMessage('Installation was postponed. You can also install from the browser menu.');
        setOpen(true);
      }
    } catch {
      setShowSteps(true);
      setOpen(true);
    } finally {
      setBusy(false);
    }
  }

  function begin() {
    showOnce();
    setMessage('');
    setShowSteps(state === 'manual');
    if (mobileLayout() || state === 'manual') setOpen(true);
    else void promptInstall();
  }

  return <>
    <Button type="button" variant="secondary" icon="download" className="install-entry"
      disabled={busy} onClick={begin}>{uiText('Install app')}</Button>
    {open && <Modal title={<><span className="install-app-symbol"><Icon name="download" size={22}/></span>{uiText('Install LinguaKids')}</>}
      className="install-app-sheet" onClose={() => setOpen(false)}>
      <p>{uiText('Add LinguaKids to your device for quick access and a dedicated app window.')}</p>
      {state === 'ready' || busy || !showSteps ? <ul className="install-benefits">
        <li><Icon name="check" size={17}/>{uiText('Open LinguaKids directly from your device.')}</li>
        <li><Icon name="check" size={17}/>{uiText('Use the Offline Library after saving it.')}</li>
      </ul> : <InstallSteps/>}
      {message && <p role="status">{uiText(message)}</p>}
      <div className="install-actions">
        <Button type="button" variant="secondary" onClick={() => setOpen(false)}>{uiText('Not now')}</Button>
        {(state === 'ready' || busy || !showSteps) &&
          <Button type="button" icon="download" onClick={promptInstall} disabled={busy}>{uiText(busy ? 'Opening install prompt…' : 'Install app')}</Button>}
      </div>
    </Modal>}
  </>;
}
