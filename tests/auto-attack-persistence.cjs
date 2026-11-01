const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const upstream = fs.readFileSync(__dirname + '/../features/upstream-automation.js', 'utf8');
const dashboard = fs.readFileSync(__dirname + '/../features/plugin/dashboard-equipment.js', 'utf8');
const persistence = upstream.slice(upstream.indexOf('        setAutoAttackPreference:'), upstream.indexOf('        auto_preform_switch:'));
const toggle = dashboard.slice(dashboard.indexOf('      auto_preform_switch:'), dashboard.indexOf('      installAutoAttackStateSync:'));
const disk = new Map();
function session(id) {
  const calls = [];
  const context = {
    G: {id, auto_preform: true}, roleid: id, auto_pfmswitch: '开',
    GM_getValue: (key, fallback) => disk.has(key) ? disk.get(key) : fallback,
    GM_setValue: (key, value) => disk.set(key, value),
    $: () => ({val: () => {}}),
    WG: {auto_preform: value => calls.push(value), syncAutoAttackUiState() {}, reportAutoAttackState() {}}
  };
  vm.createContext(context);
  vm.runInContext('Object.assign(WG, {' + persistence + toggle + '});', context);
  return {...context, calls};
}
let a = session('A');
a.WG.auto_preform_switch();
assert.equal(disk.get('A_auto_pfmswitch'), '关');
assert.equal(a.G.auto_preform, false);
assert.equal(a.calls.at(-1), 'stop');
// A fresh page restores off, including the explicit false assignment.
a = session('A');
a.WG.restoreAutoAttackPreference('A', true);
assert.equal(a.G.auto_preform, false);
assert.deepEqual(a.calls, ['stop']);
a.WG.auto_preform_switch();
assert.equal(disk.get('A_auto_pfmswitch'), '开');
assert.equal(a.G.auto_preform, true);
disk.set('B_auto_pfmswitch', '关');
a.G.id = 'B';
a.WG.restoreAutoAttackPreference('B', true);
assert.equal(a.G.auto_preform, false);
a.G.id = 'A';
a.WG.restoreAutoAttackPreference('A', true);
assert.equal(a.G.auto_preform, true);
// Restoring never starts combat and never overwrites stored preferences.
assert.equal(disk.get('B_auto_pfmswitch'), '关');
let b = session('B');
b.WG.restoreAutoAttackPreference('B', true);
b.WG.restoreAutoAttackPreference('B', true);
assert.equal(b.G.auto_preform, false);
assert.deepEqual(b.calls, ['stop', 'stop']);
// Reloading settings for an enabled role does not stop its running combat timer.
a.calls.length = 0;
a.WG.restoreAutoAttackPreference('A');
assert.deepEqual(a.calls, []);
assert.match(upstream, /G\.id = data\.id;\s*WG\.restoreAutoAttackPreference\(data\.id, true\)/);
assert.match(upstream, /WG\.restoreAutoAttackPreference\(roleid\)/);
console.log('PASS: toggles persist; fresh page, reconnect and role changes restore both states; no automatic combat starts; settings reload preserves enabled timer.');
