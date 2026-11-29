// Recovery Mode prompt. When the selected device is found in Recovery Mode, offer to update
// or restore it, then show progress and the time remaining while the work runs.

const RC = { dev: null, view: null, dismissed: new Set(), started: 0, smooth: null, dl: 0, inst: 0, hasDownload: false };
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

function rcTimeText(p) {
  const elapsed = (Date.now() - RC.started) / 1000;
  if (p >= 0.03 && elapsed > 5) {
    const raw = elapsed * (1 - p) / p;
    RC.smooth = RC.smooth == null ? raw : RC.smooth * 0.8 + raw * 0.2;
  }
  if (RC.smooth == null) return 'Estimating time remaining…';
  const s = RC.smooth;
  if (s < 60) return 'Less than a minute remaining';
  const m = Math.ceil(s / 60);
  return m < 60 ? `About ${m} minute${m > 1 ? 's' : ''} remaining` : `About ${Math.floor(m / 60)} hour${m >= 120 ? 's' : ''} ${m % 60} minutes remaining`;
}

function rcProgress() {
  const v = RC.view, base = RC.hasDownload ? 0.4 : 0;
  if (v.step === 0) return 0;
  if (v.step === 1) return RC.hasDownload ? 0.35 * RC.dl : 0;
  if (v.step === 2) return 0.4;
  return base + (1 - base) * Math.min(0.97, RC.inst);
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
  const p = rcProgress(), pct = Math.round(p * 100);
  const fill = $('#rc-fill'), time = $('#rc-time'), steps = $('#rc-steps'), ver = $('#rc-ver');
  const bar = $('#rc-bar');
  if (fill) fill.style.width = pct + '%';
  if (bar) bar.setAttribute('aria-valuenow', pct);
  if (time) time.textContent = rcTimeText(p);
  if (steps) steps.innerHTML = rcSteps();
  if (ver && v.version) ver.textContent = v.version;
}

async function rcStart() {
  const d = RC.dev, kind = RC.view.kind, restore = kind === 'restore';
  const job = restore ? 'Erase & Restore' : 'Update iOS';
  if (S.devs.length > 1) return rcFail(kind, 'More than one device is connected. Disconnect the others, then try again.');
  if (!window.native) return rcFail(kind, 'Updating and restoring need the Open desktop app.');
  RC.view = { phase: 'work', kind, step: 0, version: '' };
  RC.started = Date.now(); RC.smooth = null; RC.dl = 0; RC.inst = 0; RC.hasDownload = false;
  rcShell(`<h2 id="rc-title">${restore ? 'Restoring' : 'Updating'} “${rcName()}”</h2><p class="rc-sub">iOS <span id="rc-ver">…</span></p><div class="rc-bar" id="rc-bar" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i id="rc-fill"></i></div><p class="rc-time" id="rc-time">Estimating time remaining…</p><ol class="rc-steps" id="rc-steps"></ol><p class="rc-note">Keep the ${rcWord()} connected. It may restart several times and show the Apple logo; this is normal.</p>`);
  rcPaint();
  try {
    let fw = null;
    if (d.product) {
      try { fw = await rcLookup(); } catch (e) { throw new Error('Could not look up iOS for this model. Check your internet connection and try again.'); }
      if (!fw) throw new Error('Apple is not signing any iOS for this model right now.');
    }
    RC.view.version = fw ? fw.version : 'the newest version';
    let ipsw = null;
    if (fw) {
      native.onFwProgress(p => { if (p.total) { RC.dl = p.got / p.total; rcPaint(); } });
      RC.hasDownload = true; RC.view.step = 1; rcPaint();
      const got = await native.fwDownload({ url: fw.url, sha1: fw.sha1, size: fw.filesize, name: d.product + '_' + fw.version + '_' + fw.buildid + '.ipsw' });
      if (!got.ok) throw new Error(got.message || 'The download did not finish.');
      if (got.cached) RC.hasDownload = false;
      ipsw = got.path; RC.view.step = 2; rcPaint();
    }
    RC.view.step = 3; rcPaint();
    native.onOutput(text => {
      const hit = [...text.matchAll(/(\d{1,3})(?:\.\d+)?\s*%/g)].pop();
      if (hit) { RC.inst = Math.max(RC.inst, Math.min(100, +hit[1]) / 100); rcPaint(); }
    });
    const args = [...(restore ? ['-e'] : []), ...(ipsw ? [ipsw] : ['-l'])];
    const r = await native.run('idevicerestore', args);
    if (r.missing) throw new Error('The restore tool is missing from this copy of Open. Use the installer built by GitHub, which includes it.');
    if (!r.ok) throw new Error(r.out ? r.out.slice(-400) : 'The restore tool stopped before it finished.');
    RC.view = { phase: 'done', kind };
    logJob(job, true, 'iOS ' + (fw ? fw.version : 'latest'), d);
    rcShell(`<h2 id="rc-title">${restore ? 'Restore' : 'Update'} finished</h2><p>The ${rcWord()} is restarting with iOS ${h(fw ? fw.version : 'the newest version')}. Leave it connected until it shows the Hello screen or the lock screen. A long Apple logo screen during the first start is normal.</p><div class="rc-row">${rcBtn('rc-done', 'Done', 'primary')}</div>`);
  } catch (e) {
    logJob(job, false, e.message, d);
    rcFail(kind, e.message);
  }
}

function rcFail(kind, message) {
  RC.view = { phase: 'fail', kind };
  rcShell(`<h2 id="rc-title">The ${kind === 'restore' ? 'restore' : 'update'} could not be finished.</h2><p>${h(message)}</p>${explain(message)}<div class="rc-row">${rcBtn('rc-retry', 'Try again', 'primary')}${rcBtn('rc-close', 'Close')}</div>`);
}

function rcOpen(d) { RC.dev = d; rcAsk(); }
function rcClose() { RC.view = null; RC.smooth = null; if (rcBox()) rcBox().innerHTML = ''; }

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
