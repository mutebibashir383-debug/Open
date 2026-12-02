// Recovery Mode prompt. When the selected device is found in Recovery Mode, offer to update
// or restore it, then show progress and the time remaining while the work runs.

function waitForRecoveryExit(native, ecid, ms, pollMs = 1000) {
  return new Promise(resolve => {
    let done = false, checking = false, misses = 0, pollTimer = null, timeout = null;
    const finish = value => {
      if (done) return;
      done = true; clearTimeout(pollTimer); clearTimeout(timeout);
      resolve(value);
    };
    const check = async () => {
      if (done || checking) return;
      checking = true;
      try {
        const r = await native.run('irecovery', [...ecid, '-q']);
        if (r.missing) return finish(false);
        misses = r.ok ? 0 : misses + 1;
        if (misses >= 2) return finish(true);
      } catch (e) {
        misses = 0;
      } finally { checking = false; }
      if (!done) pollTimer = setTimeout(check, pollMs);
    };
    timeout = setTimeout(() => finish(false), ms);
    check();
  });
}

const RC = { dev: null, view: null, dismissed: new Set(), started: 0, eta: null, etaAt: 0, downloadStarted: 0, installStarted: 0, clockTimer: null, operation: null, cancelRequested: false, dl: 0, inst: 0, hasDownload: false };
const rcKey = d => d.ecid || d.udid || d.serial || 'device';
const rcBox = () => $('#rcpop');
const rcWord = () => (RC.dev && /^iPad/.test(RC.dev.product || '')) ? 'iPad' : (RC.dev && /^iPod/.test(RC.dev.product || '')) ? 'iPod' : 'iPhone';
const rcName = () => h((RC.dev && RC.dev.model) || rcWord());
const rcBtn = (act, label, cls = '') => `<button class="rc-btn ${cls}" data-act="${act}">${label}</button>`;

function rcShell(body) {
  rcBox().innerHTML = `<div class="rc-back"><div class="rc-card" role="alertdialog" aria-modal="true" aria-labelledby="rc-title">${body}</div></div>`;
  const first = rcBox().querySelector('button');
  if (first) first.focus();
}

function rcAsk() {
  const w = rcWord();
  RC.view = { phase: 'ask' };
  rcShell(`<h2 id="rc-title">The ${w} “${rcName()}” needs to be updated or restored.</h2>
<p>Open found this ${w} in Recovery Mode, so it cannot start normally. Try <b>Update</b> first: it reinstalls iOS and keeps your settings and content. If the problem remains, choose <b>Restore</b>, which erases everything and installs a fresh copy of iOS. If you have a backup of this ${w}, you can bring your data back afterwards. If Find My is on, you will need the Apple ID password.</p>
<div class="rc-row">${rcBtn('rc-update', 'Update', 'primary')}${rcBtn('rc-restore', 'Restore')}${rcBtn('rc-cancel', 'Cancel')}</div>`);
}

async function rcLookup() {
  const d = RC.dev;
  if (!d || !d.product) return null;
  if (S.fwInfo && S.fwInfo.product === d.product && S.fwInfo.fw) return S.fwInfo.fw;
  const fw = await Engine.firmware(d.product);
  S.fw = fw; S.fwProduct = d.product; S.fwInfo = { product: d.product, fw };
  return fw;
}

function rcConfirm(kind) {
  const w = rcWord(), restore = kind === 'restore';
  RC.view = { phase: 'confirm', kind };
  rcShell(restore
    ? `<h2 id="rc-title">Restore the ${w} “${rcName()}”?</h2><p>This erases all settings and content, then installs iOS <b id="rc-ver">…</b>. It cannot be undone. If this ${w} has a backup, you can restore it afterwards. If Find My is on, the Apple ID password will be needed.</p><div class="rc-row">${rcBtn('rc-go', 'Restore and update', 'danger')}${rcBtn('rc-back', 'Back')}</div>`
    : `<h2 id="rc-title">Update the ${w} “${rcName()}” to iOS <span id="rc-ver">…</span>?</h2><p>Your settings and content are kept. The ${w} restarts a few times, so keep it connected until Open says it is finished.</p><div class="rc-row">${rcBtn('rc-go', 'Update', 'primary')}${rcBtn('rc-back', 'Back')}</div>`);
  rcLookup().then(fw => { const el = $('#rc-ver'); if (el) el.textContent = fw ? fw.version : 'the newest version'; })
    .catch(() => { const el = $('#rc-ver'); if (el) el.textContent = 'the newest version'; });
}

function rcDuration(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600), minutes = Math.floor(total % 3600 / 60), remainder = total % 60;
  return hours
    ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

function rcTimeText() {
  const now = Date.now(), elapsed = (now - RC.started) / 1000;
  const phase = RC.operation === 'download' ? 'download'
    : RC.operation === 'restore' ? (RC.view.kind === 'restore' ? 'restore' : 'update')
      : '';
  const progress = phase === 'download' ? RC.dl : phase ? RC.inst : null;
  const phaseStarted = phase === 'download' ? RC.downloadStarted : RC.installStarted;
  const phaseElapsed = phase ? (now - phaseStarted) / 1000 : 0;
  if (!phase) { RC.eta = null; RC.etaAt = now; }
  const wholeSeconds = Math.floor((now - RC.etaAt) / 1000);
  if (RC.eta !== null && wholeSeconds > 0) RC.eta = Math.max(0, RC.eta - wholeSeconds);
  if (wholeSeconds > 0) RC.etaAt += wholeSeconds * 1000;
  if (phase && progress >= 0.03 && phaseElapsed > 5) {
    const estimate = Math.ceil(phaseElapsed * (1 - progress) / progress);
    RC.eta = RC.eta === null ? estimate : Math.min(RC.eta, estimate);
  }
  const phaseLabel = phase === 'download' ? 'download' : phase ? `${phase} phase` : '';
  const remaining = !phase ? 'estimating…'
    : RC.eta === null ? `${phaseLabel} estimating…`
      : RC.eta === 0 ? `${phaseLabel} estimate exceeded; still working`
        : `${phaseLabel} ~${rcDuration(RC.eta)}`;
  return `Elapsed ${rcDuration(elapsed)} · Remaining ${remaining}`;
}

function rcProgress() {
  const v = RC.view;
  if (v.step === 1) return Math.max(0, Math.min(1, RC.dl));
  if (v.step === 2) return 1;
  if (v.step === 3) return RC.inst > 0 ? RC.inst : null;
  if (v.step === 4) return 1;
  return null;
}

function rcSteps() {
  const v = RC.view, verb = v.kind === 'restore' ? 'Restoring' : 'Updating';
  const list = [[0, 'Finding the newest iOS for this model']];
  if (RC.hasDownload) list.push([1, `Downloading iOS ${h(v.version || '')}`], [2, 'Checking the download']);
  list.push([3, `${verb} the ${rcWord()}`], [4, 'Finishing and restarting']);
  return list.map(([i, t]) => `<li class="${v.step > i ? 'done' : v.step === i ? 'now' : ''}">${t}</li>`).join('');
}

function rcPaint() {
  const v = RC.view;
  if (!v || v.phase !== 'work') return;
  const p = rcProgress(), pct = p === null ? null : Math.round(p * 100);
  const fill = $('#rc-fill'), time = $('#rc-time'), steps = $('#rc-steps'), ver = $('#rc-ver');
  const bar = $('#rc-bar');
  if (fill) fill.style.width = pct === null ? '35%' : pct + '%';
  if (bar) {
    if (pct === null) { bar.classList.add('indeterminate'); bar.removeAttribute('aria-valuenow'); }
    else { bar.classList.remove('indeterminate'); bar.setAttribute('aria-valuenow', pct); }
  }
  if (time) time.textContent = rcTimeText();
  if (steps) steps.innerHTML = rcSteps();
  if (ver && v.version) ver.textContent = v.version;
}

async function rcStart() {
  const d = RC.dev, kind = RC.view.kind, restore = kind === 'restore';
  const job = restore ? 'Erase & Restore' : 'Update iOS';
  if (S.devs.length > 1) return rcFail(kind, 'More than one device is connected. Disconnect the others, then try again.');
  if (!window.native) return rcFail(kind, 'Updating and restoring need the Open desktop app.');
  RC.view = { phase: 'work', kind, step: 0, version: '' };
  RC.started = Date.now(); RC.downloadStarted = 0; RC.installStarted = 0; RC.dl = 0; RC.inst = 0; RC.hasDownload = false;
  RC.cancelRequested = false; RC.operation = null; RC.eta = null;
  rcShell(`<h2 id="rc-title">${restore ? 'Restoring' : 'Updating'} “${rcName()}”</h2><p class="rc-sub">iOS <span id="rc-ver">…</span></p><div class="rc-bar" id="rc-bar" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i id="rc-fill"></i></div><p class="rc-time" id="rc-time">Elapsed 00:00 · Remaining estimating…</p><ol class="rc-steps" id="rc-steps"></ol><p class="rc-note">Keep the ${rcWord()} connected. The remaining estimate uses actual download bytes or progress reported by the restore tool; if no reliable progress is available, Open shows “estimating” rather than inventing a countdown. Cancelling during a flash may leave the device in Recovery Mode.</p><div class="rc-row">${rcBtn('rc-cancel-work', 'Cancel operation')}</div>`);
  RC.etaAt = Date.now();
  clearInterval(RC.clockTimer);
  RC.clockTimer = setInterval(rcPaint, 1000);
  rcPaint();
  try {
    let fw = null;
    if (d.product) {
      try { fw = await rcLookup(); } catch (e) { throw new Error('Could not look up iOS for this model. Check your internet connection and try again.'); }
      if (RC.cancelRequested) throw new Error('Operation cancelled by user.');
      if (!fw) throw new Error('Apple is not signing any iOS for this model right now.');
    }
    RC.view.version = fw ? fw.version : 'the newest version';
    let ipsw = null;
    if (fw) {
      native.onFwProgress(p => { if (p.total) { RC.dl = p.got / p.total; rcPaint(); } });
      RC.hasDownload = true; RC.view.step = 1; RC.operation = 'download';
      RC.downloadStarted = Date.now(); RC.eta = null; RC.etaAt = RC.downloadStarted; rcPaint();
      const got = await native.fwDownload({ url: fw.url, sha1: fw.sha1, size: fw.filesize, name: d.product + '_' + fw.version + '_' + fw.buildid + '.ipsw' });
      RC.operation = null; RC.eta = null; RC.etaAt = Date.now();
      if (RC.cancelRequested) throw new Error('Operation cancelled by user.');
      if (!got.ok) throw new Error(got.message || 'The download did not finish.');
      RC.dl = 1;
      ipsw = got.path; RC.view.step = 2; rcPaint();
    }
    RC.view.step = 3; RC.operation = 'restore'; RC.installStarted = Date.now();
    RC.inst = 0; RC.eta = null; RC.etaAt = RC.installStarted; rcPaint();
    native.onOutput(text => {
      const hit = [...text.matchAll(/(\d{1,3})(?:\.\d+)?\s*%/g)].pop();
      if (hit) { RC.inst = Math.max(RC.inst, Math.min(100, +hit[1]) / 100); rcPaint(); }
    });
    const args = [...(restore ? ['-e'] : []), ...(ipsw ? [ipsw] : ['-l'])];
    if (RC.cancelRequested) throw new Error('Operation cancelled by user.');
    const r = await native.run('idevicerestore', args);
    RC.operation = null; RC.eta = null; RC.etaAt = Date.now();
    if (r.missing) throw new Error('The restore tool is missing from this copy of Open. Use the installer built by GitHub, which includes it.');
    if (!r.ok) throw new Error(r.out ? r.out.slice(-1200) : r.code != null ? `The restore tool stopped with exit code ${r.code}.` : 'The restore tool stopped before it finished.');
    clearInterval(RC.clockTimer);
    RC.view = { phase: 'done', kind };
    logJob(job, true, 'iOS ' + (fw ? fw.version : 'latest'), d);
    rcShell(`<h2 id="rc-title">${restore ? 'Restore' : 'Update'} finished</h2><p>The ${rcWord()} is restarting with iOS ${h(fw ? fw.version : 'the newest version')}. Leave it connected until it shows the Hello screen or the lock screen. A long Apple logo screen during the first start is normal.</p><div class="rc-row">${rcBtn('rc-done', 'Done', 'primary')}</div>`);
  } catch (e) {
    RC.operation = null; RC.eta = null;
    if (RC.cancelRequested) rcCancelled(kind);
    else {
      logJob(job, false, e.message, d);
      rcFail(kind, e.message);
    }
  }
}

function rcFail(kind, message) {
  clearInterval(RC.clockTimer);
  RC.view = { phase: 'fail', kind };
  rcShell(`<h2 id="rc-title">The ${kind === 'restore' ? 'restore' : 'update'} could not be finished.</h2><p>${h(message)}</p>${explain(message)}<div class="rc-row">${rcBtn('rc-retry', 'Try again', 'primary')}${rcBtn('rc-close', 'Close')}</div>`);
}

function rcCancelled(kind) {
  clearInterval(RC.clockTimer);
  logJob(kind === 'restore' ? 'Erase & Restore' : 'Update iOS', false, 'Cancelled by user', RC.dev);
  RC.view = { phase: 'cancelled', kind };
  rcShell(`<h2 id="rc-title">Operation cancelled</h2><p>The computer-side ${kind === 'restore' ? 'restore' : 'update'} was stopped. If the ${rcWord()} is still in Recovery Mode, reconnect it and run Update or Restore again. Do not disconnect it while the Apple logo or progress bar is visible.</p><div class="rc-row">${rcBtn('rc-retry', 'Back', 'primary')}${rcBtn('rc-close', 'Close')}</div>`);
}

async function rcCancelWork() {
  if (!RC.view || RC.view.phase !== 'work' || RC.cancelRequested) return;
  RC.cancelRequested = true;
  const button = rcBox().querySelector('[data-act="rc-cancel-work"]');
  if (button) { button.disabled = true; button.textContent = 'Cancelling…'; }
  const time = $('#rc-time');
  if (time) time.textContent = 'Cancelling…';
  try {
    if (RC.operation === 'download') await native.fwCancel();
    else if (RC.operation === 'restore') {
      const stopped = await native.cancelTool();
      if (!stopped && button) button.textContent = 'Finishing…';
    }
  } catch (e) {
    RC.cancelRequested = false;
    if (button) { button.disabled = false; button.textContent = 'Cancel operation'; }
    if (time) rcPaint();
    toast('Could not cancel the operation: ' + e.message);
  }
}

function rcOpen(d) { RC.dev = d; rcAsk(); }
function rcClose() { clearInterval(RC.clockTimer); RC.view = null; RC.operation = null; if (rcBox()) rcBox().innerHTML = ''; }

function recoveryWatch() {
  const d = S.dev, inRecovery = !!d && d.mode === 'Recovery Mode', v = RC.view;
  if (v && (v.phase === 'work' || v.phase === 'done')) return;
  if (!inRecovery) { RC.dismissed.clear(); if (v) rcClose(); return; }
  if (!v && !RC.dismissed.has(rcKey(d))) rcOpen(d);
}

const RCACT = {
  'rc-update': () => rcConfirm('update'),
  'rc-restore': () => rcConfirm('restore'),
  'rc-back': rcAsk,
  'rc-go': rcStart,
  'rc-cancel-work': rcCancelWork,
  'rc-retry': rcAsk,
  'rc-cancel': () => { if (RC.dev) RC.dismissed.add(rcKey(RC.dev)); rcClose(); go('home'); },
  'rc-close': () => { if (RC.dev) RC.dismissed.add(rcKey(RC.dev)); rcClose(); },
  'rc-done': () => { rcClose(); RC.dismissed.clear(); go('home'); }
};
document.addEventListener('click', e => {
  const el = e.target.closest('#rcpop [data-act]');
  if (el && RCACT[el.dataset.act]) RCACT[el.dataset.act]();
});
document.addEventListener('keydown', e => {
  if (!RC.view) return;
  if ((e.ctrlKey || e.metaKey) && /^[cvxaCVXA]$/.test(e.key)) e.preventDefault();
  if (e.key === 'Escape' && RC.view.phase === 'ask') RCACT['rc-cancel']();
}, true);
['copy', 'cut', 'paste', 'contextmenu', 'selectstart', 'dragstart'].forEach(name =>
  document.addEventListener(name, e => { if (RC.view && rcBox() && rcBox().contains(e.target)) e.preventDefault(); }, true));

const _scanWithRecovery = scanAll;
scanAll = async function () { await _scanWithRecovery(); recoveryWatch(); };
autoDetect = scanAll;
scanAll();
