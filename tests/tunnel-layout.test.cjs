const test = require('node:test');
const assert = require('node:assert/strict');
const {create, types, faultStops} = require('../js/tunnel-layout');
const vm = require('node:vm');
const fs = require('node:fs');
const context = {window:{}};
vm.runInNewContext(fs.readFileSync(require.resolve('../js/data'), 'utf8'), context);
const {TUNNELS, devices, byCode, events} = context.window.DB;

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
});

for(const tunnel of TUNNELS) test(tunnel.name+' 漫游异常按里程和关联事件定位',()=>{
  const {records}=create(tunnel,devices,events);
  const stops=faultStops(records,{});
  const affected=stops.flat();
  assert.equal(stops.length,tunnel.id==='QL'?8:6);
  assert.equal(new Set(affected).size,records.filter(r=>r.status!=='online').length);
  assert.ok(stops.every((stop,i)=>!i || stops[i-1][0].m<stop[0].m));
  assert.ok(stops[0][0].m<0 && stops.at(-1)[0].segment==='出口段');
  assert.ok(affected.every(r=>r.native || r.fault));
  assert.ok(faultStops(records,{env:false}).flat().every(r=>r.group!=='env'));
  const hidden=Object.fromEntries(affected.map(r=>[r.group,false]));
  assert.equal(faultStops(records,hidden).length,0);
  if(tunnel.id==='QL'){
    assert.equal(stops.find(group=>group[0].code==='CAM-01').length,4);
    assert.equal(stops.find(group=>group[0].code==='LMP-03-01').length,18);
    const resolved=events.map(e=>e.id==='EV-1123-02'?{...e,status:'已恢复'}:e);
    assert.ok(faultStops(create(tunnel,devices,resolved).records,{}).flat().every(r=>r.type!=='lamp'));
  }
});

for(const tunnel of TUNNELS) test(tunnel.name+' 洞口、监控、通风及火灾探测覆盖',()=>{
  const layout=create(tunnel,devices);
  const ofType=type=>layout.records.filter(r=>r.type===type);
  assert.equal(layout.playbackStart,-45);
  assert.ok(layout.records.filter(r=>r.outdoor && r.m<0).every(r=>r.m-5>=layout.driveStart));
  for(const r of layout.records) assert.ok(r.m>=layout.driveStart && r.m<=layout.driveEnd,r.code);
  assert.ok(layout.roadMargin>=-layout.driveStart && layout.roadMargin>=layout.driveEnd-layout.length);
  const outside=ofType('camera').filter(r=>r.outdoor);
  assert.deepEqual(outside.map(r=>r.m),[-120,tunnel.length+120]);
  const cameras=ofType('camera').filter(r=>!r.outdoor);
  const covered=[0,...cameras.map(r=>r.m),tunnel.length];
  covered.slice(1).forEach((m,i)=>assert.ok(m-covered[i]<=120));
  for(const door of ofType('door'))assert.ok(cameras.some(r=>Math.abs(r.m-door.m)<=9));
  assert.ok(ofType('signal').some(r=>r.m===-75 && r.outdoor));
  assert.ok(ofType('message').some(r=>r.m<=-200 && r.m>=-300));
  assert.ok(ofType('luminance').some(r=>r.m===-75 && r.outdoor));
  assert.ok(ofType('luminance').some(r=>r.m===5 && !r.outdoor));
  const fans=ofType('fan');
  for(const name of new Set(fans.map(r=>r.bankName))){
    const pair=fans.filter(r=>r.bankName===name);
    assert.equal(pair.length,2);assert.equal(pair[0].side,-pair[1].side);
    assert.ok(Math.abs(pair[0].m-pair[1].m)<=8);
  }
  for(const probe of layout.records.filter(r=>['sensor','co','vi','no2','wind'].includes(r.type))){
    const near=ofType(probe.side<0?'door':'fire');
    assert.ok(near.every(r=>Math.abs(r.m-probe.m)>=2),probe.code+' overlaps fixture');
  }
  const zones=new Set(ofType('wind').map(r=>r.ventZone));
  assert.equal(zones.size,tunnel.length>1000?2:1);
  for(const z of zones)for(const [type,min] of Object.entries({co:1,vi:2,no2:2,wind:1})){
    assert.ok(new Set(ofType(type).filter(r=>r.ventZone===z).map(r=>r.m)).size>=min,z+' '+type);
  }
  assert.deepEqual(ofType('door').map(r=>r.m),ofType('smoke').map(r=>r.m));
  const fire=ofType('videoFire');
  assert.ok(fire[0].m<=10);
  fire.forEach((r,i)=>{
    const from=r.m-7,to=i+1<fire.length?fire[i+1].m-7:tunnel.length;
    assert.equal(r.area,layout.station(from)+'—'+layout.station(to));
    assert.ok(to-from>=50 && to-from<=100);
  });
  if(tunnel.id==='QL')for(const code of ['JF-01','CAM-01','COVI-01','BRT-01','MON-030'])assert.ok(layout.byCode.get(code)?.native);
});
