const test = require('node:test');
const assert = require('node:assert/strict');
const {create, types} = require('../js/tunnel-layout');
const vm = require('node:vm');
const fs = require('node:fs');
const context = {window:{}};
vm.runInNewContext(fs.readFileSync(require.resolve('../js/data'), 'utf8'), context);
const {TUNNELS, devices, byCode} = context.window.DB;

for (const tunnel of TUNNELS) test(tunnel.name + ' 构件桩号与布设', () => {
  const layout = create(tunnel, devices);
  const points = (type, side) => layout.records.filter(r => r.type === type && (side === undefined || r.side === side)).map(r => r.m);
  function checkInterval(metres, max) {
    for (let i = 1; i < metres.length; i++) assert.ok(metres[i] > metres[i-1] && metres[i]-metres[i-1] <= max);
  }
  assert.deepEqual(layout.segments.map(s => s.name), ['入口段','过渡段','中间段','出口段']);
  assert.equal(layout.segments.at(-1).to, tunnel.length);
  assert.equal(layout.byCode.size, layout.records.length);
  assert.deepEqual(new Set(layout.records.map(r => r.type)), new Set(Object.keys(types)));
  for (const r of layout.records) {
    assert.equal(r.detail, layout.station(r.m));
    if (r.native) {
      assert.equal(r.status, byCode[r.code].status);
      assert.equal(Math.round(tunnel.start*1000)+r.m, Math.round(byCode[r.code].km*1000));
    }
  }
  checkInterval([0,...points('door'),tunnel.length],350);
  checkInterval([0,...points('fire',1),tunnel.length],50);
  assert.deepEqual(points('alarm',1), points('fire',1));
  for (const side of [-1,1]) {
    checkInterval([0,...points('guide',side),tunnel.length],50);
    checkInterval(points('lane',side),250);
  }
  const phones = points('phone').filter(m => m >= 0 && m <= tunnel.length);
  assert.ok(phones[0]>=200); checkInterval(phones,200);
  assert.ok(layout.records.some(r => r.status!=='online'));
});
