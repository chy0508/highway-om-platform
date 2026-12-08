const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

function createLedger(){
  const root=path.join(__dirname,'..');
  const stored=new Map();
  const storage={getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v)};
  const app=vm.createContext({localStorage:storage,sessionStorage:storage});
  app.window=app;
  for(const file of ['data','group-network','regional-metrics','corridor-assets','regional-asset-ledger']){
    vm.runInContext(fs.readFileSync(path.join(root,'js',file+'.js'),'utf8'),app,{filename:file+'.js'});
  }
  const geo=JSON.parse(fs.readFileSync(path.join(root,'assets/geography/zhejiang-motorways.geojson'),'utf8'));
  const build=()=>app.RegionalAssetLedger.build(geo);
  return {app,build,ledger:build()};
}

test('every device contributes to exactly one route and all active native alarms are reachable',()=>{
  const {app,ledger}=createLedger();
  const all=[...ledger.byId.values()];
  const total=app.RegionalAssetLedger.counts(all);
  assert.equal(total.total,50166);
  assert.equal(total.fault,total.alarm+total.offline);
  assert.equal(total.online+total.fault,total.total);
  assert.equal(all.filter(x=>x.native).length,app.DB.devices.length);
  for(const row of all){
    assert.equal(ledger.sites.get(row.site).ref,row.ref);
    assert.ok(ledger.sources.has(row.source));
    assert.equal(ledger.details(row).length>0,row.status!=='online',row.id);
  }
  const scopes=ledger.statsByRoute();
  assert.equal([...scopes.values()].reduce((n,s)=>n+s.total,0),total.total);
  assert.equal([...scopes.values()].reduce((n,s)=>n+s.fault,0),total.fault);
  const report=app.RegionalMetrics.report(30,'',scopes);
  assert.equal(report.count,total.total);
  assert.equal(report.fault,total.fault);
  for(const a of app.DB.alarms.filter(x=>x.status==='active')){
    assert.ok(ledger.details(ledger.byId.get(a.asset)).some(f=>f.id===a.id),a.id);
  }
});

test('new sources, recovery, replay, late reports and rejected batches keep the same counts',()=>{
  const {ledger,build}=createLedger();
  const update={id:'CAM-01',source:'DS-01',reportedAt:'2027-01-01T12:00:00Z',status:'online'};
  const newDevice={id:'TEST-01',name:'交换机',cat:'comm',source:'TEST',sourceName:'接入测试',
    ref:'G60',site:'G60-S1',point:[119.5,29.2],reportedAt:update.reportedAt,status:'alarm',faults:[{title:'链路告警'},{title:'端口告警'}]};
  const before=ledger.statsByRoute().get('G60');
  assert.equal(ledger.ingest([update,newDevice]).changed,2);
  assert.equal(ledger.ingest([update]).skipped,1);
  assert.equal(ledger.ingest([{...update,reportedAt:'2026-01-01T12:00:00Z',status:'offline'}]).skipped,1);
  assert.throws(()=>ledger.ingest([{...newDevice,id:'TEST-02'},{...newDevice,id:'TEST-03',point:[]}]));
  const replay=build(),after=replay.statsByRoute().get('G60');
  assert.equal(after.total,before.total+1);
  assert.equal(after.offline,before.offline-1);
  assert.equal(after.alarm,before.alarm+1);
  assert.equal(after.fault,before.fault);
  assert.equal(replay.byId.has('TEST-02'),false);
  assert.equal(replay.details(replay.byId.get('TEST-01')).length,2);
  assert.equal(replay.details(replay.byId.get('CAM-01')).length,0);
});
