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
  assert.match(vm.runInContext('rcTimeText(0)', context), /^Elapsed 01:01 · Remaining estimating…$/);
});

test('recovery remaining-time estimate counts down without increasing', () => {
  const clock = { now: 0 }, context = recoveryContext(clock);
  vm.runInContext('RC.started = Date.now(); RC.etaAt = Date.now()', context);
  clock.now = 6000;
  vm.runInContext('rcTimeText(0.1)', context);
  const first = vm.runInContext('RC.eta', context);
  clock.now = 7000;
  vm.runInContext('rcTimeText(0.09)', context);
  assert.ok(vm.runInContext('RC.eta', context) <= first);
});

test('recovery timer reports an exceeded estimate instead of zero while still working', () => {
  const clock = { now: 0 }, context = recoveryContext(clock);
  vm.runInContext('RC.started = Date.now(); RC.etaAt = Date.now(); RC.eta = 0', context);
  clock.now = 1000;
  assert.match(vm.runInContext('rcTimeText(0)', context), /Remaining estimate exceeded; still working$/);
});

test('recovery progress does not reset when firmware checking finishes', () => {
  const context = recoveryContext({ now: 0 });
  const progress = vm.runInContext(`(() => {
    RC.hasDownload = true;
    RC.dl = 1;
    RC.view = { step: 2, kind: 'update' };
    const checking = rcProgress();
    RC.view.step = 3;
    RC.inst = 0;
    return [checking, rcProgress()];
  })()`, context);
  assert.ok(progress[1] >= progress[0]);
});
