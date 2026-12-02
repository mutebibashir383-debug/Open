const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function recoveryContext(clock) {
  const context = {
    Date: { now: () => clock.now },
    document: { addEventListener() {} },
    window: {},
    S: { dev: null, devs: [] },
    $: () => ({ innerHTML: '', querySelector: () => null }),
    h: String,
    scanAll: async () => {},
    autoDetect: () => {},
    setInterval: () => 1,
    clearInterval() {},
    setTimeout,
    clearTimeout,
    toast() {}
  };
  vm.createContext(context);
  const source = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'recovery.js'), 'utf8');
  vm.runInContext(source, context);
  return context;
}

test('recovery elapsed time displays exact minutes and seconds', () => {
  const clock = { now: 0 }, context = recoveryContext(clock);
  vm.runInContext('RC.started = Date.now(); RC.etaAt = Date.now()', context);
  clock.now = 61_900;
  assert.match(vm.runInContext('rcTimeText()', context), /^Elapsed 01:01 · Remaining estimating…$/);
});

test('recovery remaining-time estimate counts down without increasing', () => {
  const clock = { now: 0 }, context = recoveryContext(clock);
  vm.runInContext("RC.started = Date.now(); RC.installStarted = Date.now(); RC.etaAt = Date.now(); RC.operation = 'restore'; RC.view = { kind: 'update' }; RC.inst = 0.1", context);
  clock.now = 6000;
  vm.runInContext('rcTimeText()', context);
  const first = vm.runInContext('RC.eta', context);
  vm.runInContext('RC.inst = 0.11', context);
  clock.now = 7000;
  vm.runInContext('rcTimeText()', context);
  assert.ok(vm.runInContext('RC.eta', context) <= first);
});

test('recovery timer reports an exceeded estimate instead of zero while still working', () => {
  const clock = { now: 0 }, context = recoveryContext(clock);
  vm.runInContext("RC.started = Date.now(); RC.installStarted = Date.now(); RC.etaAt = Date.now(); RC.eta = 0; RC.inst = 0.5; RC.operation = 'restore'; RC.view = { kind: 'restore' }", context);
  clock.now = 1000;
  assert.match(vm.runInContext('rcTimeText()', context), /Remaining restore phase estimate exceeded; still working$/);
});

test('remaining estimate stays unavailable until the tool reports real progress', () => {
  const clock = { now: 0 }, context = recoveryContext(clock);
  vm.runInContext("RC.started = Date.now(); RC.installStarted = Date.now(); RC.operation = 'restore'; RC.view = { kind: 'update' }", context);
  clock.now = 6000;
  assert.match(vm.runInContext('rcTimeText()', context), /Remaining update phase estimating…$/);
  assert.equal(vm.runInContext('RC.eta', context), null);
});

test('recovery progress uses actual phase progress instead of fixed phase weights', () => {
  const context = recoveryContext({ now: 0 });
  const progress = vm.runInContext(`(() => {
    RC.hasDownload = true;
    RC.dl = 0.6;
    RC.view = { step: 1, kind: 'update' };
    const downloading = rcProgress();
    RC.view.step = 2;
    const checking = rcProgress();
    RC.view.step = 3;
    RC.inst = 0;
    const waitingForToolProgress = rcProgress();
    RC.inst = 0.27;
    const restoring = rcProgress();
    return [downloading, checking, waitingForToolProgress, restoring];
  })()`, context);
  assert.deepEqual(progress, [0.6, 1, null, 0.27]);
});

test('recovery exit completes after two consecutive probes no longer find recovery', async () => {
  const context = recoveryContext({ now: 0 });
  const results = [{ ok: true }, { ok: false }, { ok: false }];
  let calls = 0;
  context.native = { run: async () => results[calls++] };
  const exited = await vm.runInContext('waitForRecoveryExit(native, [], 100, 1)', context);
  assert.equal(exited, true);
  assert.equal(calls, 3);
});

test('recovery exit ignores an intermittent failed probe', async () => {
  const context = recoveryContext({ now: 0 });
  const results = [{ ok: false }, { ok: true }, { ok: false }, { ok: false }];
  let calls = 0;
  context.native = { run: async () => results[calls++] };
  const exited = await vm.runInContext('waitForRecoveryExit(native, [], 100, 1)', context);
  assert.equal(exited, true);
  assert.equal(calls, 4);
});

test('recovery exit wait returns false if the device remains in recovery until timeout', async () => {
  const context = recoveryContext({ now: 0 });
  context.native = { run: async () => ({ ok: true }) };
  const exited = await vm.runInContext('waitForRecoveryExit(native, [], 10, 1)', context);
  assert.equal(exited, false);
});
