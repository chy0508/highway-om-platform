(function(){
  'use strict';
  const categories=RegionalMetrics.categories;
  const originalOffline=new Map(categories.map(cat=>[cat,DB.devices.filter(d=>d.cat===cat&&d.status==='offline').length]));
  const names={online:'在线正常',alarm:'在线告警',offline:'离线'};
  const prototypes={
    monitor:['监控摄像机','可变信息板'],comm:['接入交换机','光传输设备'],toll:['ETC 天线','收费车道控制器'],
    power:['低压配电柜','配电监测终端'],tunnel:['射流风机','照明控制器'],room:['UPS 主机','机房温湿度探头']
  };
  const issues={monitor:'监测信号异常',comm:'链路丢包超限',toll:'车道设备响应超时',power:'供电参数越限',tunnel:'设备反馈异常',room:'机房监测参数越限'};
  const storageKey='regional-asset-snapshots-v1';
  let imports=new Map();
  try{
    const saved=JSON.parse(sessionStorage.getItem(storageKey)||'[]');
    if(Array.isArray(saved))imports=new Map(saved.filter(r=>r&&typeof r.id==='string').map(r=>[r.id,r]));
  }catch{ /* A fresh tab can always use the bundled ledger. */ }
  function counts(rows){
    const s={total:0,online:0,alarm:0,offline:0,fault:0,inventory:categories.map(()=>0)};
    for(const r of rows){s.total++;s[r.status]++;s.inventory[categories.indexOf(r.cat)]++;}
    s.fault=s.alarm+s.offline;
    return s;
  }
  function geometry(feature){
    const tracks=feature.geometry.coordinates.map(line=>{
      let length=0;
      const distances=line.map((p,i)=>{
        if(i)length+=Math.hypot((p[0]-line[i-1][0])*Math.cos(p[1]*Math.PI/180),p[1]-line[i-1][1]);
        return length;
      });
      return {line,length,distances};
    });
    const track=tracks.reduce((a,b)=>a.length>b.length?a:b);
    return fraction=>{
      const d=Math.min(.999999,Math.max(0,fraction))*track.length;
      let lo=0,hi=track.line.length-1;
      while(hi-lo>1){const m=(lo+hi)>>1;if(track.distances[m]<=d)lo=m;else hi=m;}
      const a=track.line[lo],b=track.line[hi],t=(d-track.distances[lo])/(track.distances[hi]-track.distances[lo]||1);
      return [a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])];
    };
  }
  function build(geo){
    const byId=new Map(),sources=new Map(DB.sources.map(s=>[s.id,s])),sites=new Map();
    const sourceFor=cat=>DB.sources.find(s=>s.cat===cat).id;
    function add(record){
      if(byId.has(record.id))throw Error('重复设备编号 '+record.id);
      byId.set(record.id,record);
    }
    for(const road of RegionalMetrics.corridors){
      const {ref}=road,feature=geo.features.find(f=>f.properties.ref===ref),pointAt=geometry(feature);
      const sections=Array.from({length:6},(_,i)=>{
        const start=Math.round(i*road.km/6),end=Math.round((i+1)*road.km/6);
        const site={id:ref+'-S'+(i+1),ref,name:`第${i+1}管养段`,range:`K${start}—K${end}`,point:pointAt((i+.5)/6)};
        sites.set(site.id,site);return site;
      });
      const twin=CorridorAssets.samples(feature);
      for(const d of twin){
        const cat=d.name.includes('UPS')?'room':{cam:'monitor',lamp:'tunnel',power:'power'}[d.kind];
        const site=sections.reduce((a,b)=>Math.hypot(a.point[0]-d.point[0],a.point[1]-d.point[1])<Math.hypot(b.point[0]-d.point[0],b.point[1]-d.point[1])?a:b);
        add({id:d.id,name:d.name,ref,site:site.id,cat,point:d.point,status:d.status,source:sourceFor(cat),twin:true,event:d.event,origin:'三维工点样例'});
      }
      if(ref==='G60'){
        const activeEvents=DB.events.filter(e=>!e.status.includes('已恢复'));
        for(const d of DB.devices){
          const events=activeEvents.filter(e=>e.affected.includes(d.code));
          const section=DB.sectionOf(d.km),id=ref+'-'+section.id+'-demo';
          if(!sites.has(id))sites.set(id,{id,ref,name:'青岭示范段 · '+section.name.split(' ').at(-1),range:section.name.split(' ')[0],point:pointAt(.36+(section.from+section.to)/2/road.km)});
          add({id:d.code,name:d.name,ref,site:id,cat:d.cat,source:d.sourceId,point:pointAt(.36+d.km/road.km),
            status:d.status==='offline'?'offline':d.status==='warn'||d.alarms.some(a=>a.status==='active')||events.length?'alarm':'online',native:d,events,origin:'青岭设备台账 · 线路位置示意'});
        }
      }
      const initial=[...byId.values()].filter(x=>x.ref===ref);
      for(let k=0;k<categories.length;k++){
        const cat=categories[k],existing=initial.filter(r=>r.cat===cat);
        const n=road.inventory[k]-existing.length;
        // Keep the generated fleet stable when a real ledger record changes state.
        const reserved=existing.filter(r=>r.twin&&r.status==='offline').length+(ref==='G60'?originalOffline.get(cat):0);
        const down=Math.max(0,road.offlineInventory[k]-reserved);
        for(let i=0;i<n;i++){
          const fraction=(i+.5)/n,site=sections[Math.min(5,Math.floor(fraction*6))];
          const offline=Math.floor((i+1)*down/n)>Math.floor(i*down/n);
          const status=offline?'offline':(i+13*k)%89===11?'alarm':'online';
          add({id:`${ref}-${cat.toUpperCase()}-${String(i+1).padStart(5,'0')}`,name:prototypes[cat][i%2],ref,site:site.id,cat,
            source:sourceFor(cat),point:pointAt(fraction),status,origin:'集团逐设备演示台账'});
        }
      }
    }
    function details(r){
      if(r.report)return r.report.faults;
      const raw=r.native?.alarms.filter(a=>a.status==='active')||[];
      if(raw.length)return raw.map(a=>({id:a.id,title:a.type,description:a.desc,level:DB.LEVELS[a.level],time:DB.fmtTime(a.start,'full'),progress:r.events?.map(e=>e.status).join('、')||'活动告警',source:a.sourceId}));
      if(r.events?.length)return r.events.map(e=>({id:e.id,title:e.name,description:e.summary,time:DB.fmtTime(e.time,'full'),level:e.level,progress:e.status,source:r.source}));
      if(r.status==='online')return [];
      if(r.native)return [{title:r.status==='offline'?'设备通信中断':'台账状态异常',description:'当前无关联的活动告警，具体原因待现场核实。',progress:'待核实',source:r.source}];
      const n=Number(r.id.match(/\d+$/)?.[0])||1;
      return [{id:r.event?.record||'AL-'+r.id,title:r.event?.title||(r.status==='offline'?'通信心跳中断':issues[r.cat]),
        description:r.status==='offline'?'超过样例采集周期未收到设备心跳。':'采集状态超出样例监测规则，需复核设备读数。',
        level:r.event?'重要':'一般',time:DB.fmtTime(DB.ago(12+n%180),'full'),progress:r.event?.status||['待核实','已派单','现场处置'][n%3],source:r.source}];
    }
    // Snapshots update known asset identities. A new point needs its route, category, site and coordinates.
    function ingest(batch,save=true){
      if(!Array.isArray(batch)||!batch.length)throw Error('请上传含设备记录的 JSON 数组。');
      const changes=new Map(),newSources=new Map();let skipped=0;
      const string=v=>typeof v==='string'&&v.trim().length>0;
      batch.forEach((row,i)=>{
        const fail=why=>{throw Error(`第 ${i+1} 条：${why}`);};
        if(!row||!string(row.id)||!string(row.source)||!Object.hasOwn(names,row.status))fail('请核对设备编号、数据源或状态。');
        if(!sources.has(row.source)&&!newSources.has(row.source)){
          if(!string(row.sourceName))fail('首次接入该来源时请提供 sourceName。');
          newSources.set(row.source,{id:row.source,name:row.sourceName});
        }
        const time=Date.parse(row.reportedAt);if(!string(row.reportedAt)||!Number.isFinite(time))fail('上报时间无效。');
        const prev=changes.get(row.id)||byId.get(row.id);
        if(prev && row.source!==prev.source)fail('数据源与设备台账不一致。');
        if(!prev && (!string(row.name)||!sites.has(row.site)||sites.get(row.site).ref!==row.ref||!categories.includes(row.cat)||
          !Array.isArray(row.point)||row.point.length!==2||!row.point.every(Number.isFinite)||Math.abs(row.point[0])>180||Math.abs(row.point[1])>85))fail('新设备缺少有效的名称、线路、管养段、专业或经纬度。');
        if(row.faults!==undefined&&!Array.isArray(row.faults))fail('faults 必须为数组。');
        const faults=row.faults||[];
        if(faults.some(f=>!f||!string(f.title)||['id','description','level','time','progress'].some(k=>f[k]!=null&&typeof f[k]!=='string')))fail('故障明细格式有误。');
        if(row.status==='online'&&faults.length)fail('正常设备不能携带当前故障。');
        if(prev && time<=(prev.report?.time??DB.NOW.getTime())){skipped++;return;}
        const record=prev?{...prev}:{id:row.id,name:row.name,cat:row.cat,source:row.source,ref:row.ref,site:row.site,point:row.point.slice(),origin:'导入状态快照'};
        record.status=row.status;
        record.report={time,faults:faults.length?faults.map(f=>({...f,source:row.source})):row.status==='online'?[]:[{title:names[row.status],description:'本次上报未附故障原因。',source:row.source}]};
        changes.set(record.id,record);
      });
      if(save && changes.size){
        const next=new Map(imports);
        for(const r of changes.values()){
          next.set(r.id,{id:r.id,name:r.name,source:r.source,sourceName:(sources.get(r.source)||newSources.get(r.source)).name,
            status:r.status,reportedAt:new Date(r.report.time).toISOString(),faults:r.report.faults,ref:r.ref,site:r.site,cat:r.cat,point:r.point});
        }
        try{sessionStorage.setItem(storageKey,JSON.stringify([...next.values()]));}
        catch{throw Error('浏览器未能保存这批上报，可缩小文件或启用标签页存储后重试。');}
        imports=next;
      }
      for(const [id,s] of newSources)sources.set(id,s);
      for(const [id,r] of changes)byId.set(id,r);
      return {changed:changes.size,skipped};
    }
    if(imports.size)ingest([...imports.values()],false);
    function statsByRoute(){
      const routes=new Map(RegionalMetrics.corridors.map(r=>[r.ref,[]]));
      for(const asset of byId.values())routes.get(asset.ref).push(asset);
      return new Map([...routes].map(([ref,rows])=>[ref,counts(rows)]));
    }
    return {byId,sites,sources,details,ingest,statsByRoute};
  }
  function twinState(device){
    const record=imports.get(device.id);
    if(!record)return device;
    const f=record.faults[0];
    return {...device,status:record.status,event:f?{title:f.title,status:f.progress||'待核实'}:null};
  }
  window.RegionalAssetLedger={build,counts,names,twinState};
})();
