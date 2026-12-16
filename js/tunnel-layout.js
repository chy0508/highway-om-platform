/* All stations are metres from the entrance of one single-direction, two-lane bore. */
(function(root){
  'use strict';
  const types={
    lamp:['照明灯具','light'],fan:['射流风机','fan'],camera:['监控摄像机','cam'],sensor:['CO/VI 检测器','env'],
    wind:['风速风向仪','env'],door:['人行横通道','escape'],guide:['疏散诱导标志','escape'],lane:['车道指示器','signals'],
    message:['可变信息标志','signals'],phone:['紧急电话','sos'],fire:['消防箱','fire'],alarm:['手动报警按钮','fire'],
    speaker:['隧道广播','sos'],power:['照明配电柜','power'],
    signal:['入口交通信号灯','signals'],luminance:['亮度检测器','env'],co:['一氧化碳（CO）检测器','env'],
    vi:['能见度（VI）检测器','env'],no2:['二氧化氮（NO₂）检测器','env'],
    smoke:['点型感烟探测器','fire'],videoFire:['视频烟火探测器','fire']
  };
  const layerNames={env:'环境检测',escape:'横通道与疏散诱导',signals:'交通指示',sos:'紧急呼叫与广播',fire:'消防设施'};
  const rules={
    fire:'单洞双车道，右侧消防箱间距 50 m（JTG D70/2—2014 10.2.3）。',
    alarm:'与消防箱同址，间距 50 m（9.4.1）。', guide:'两侧检修道上方，每侧间距 50 m（4.2.9）。',
    door:'按约 250 m 均分，人行横通道间距不大于 350 m（JTG 3370.1—2018）。',
    lane:'洞口和洞内车道中心线上方，示范间距不超过 250 m，直线段上限 500 m（7.3.3）。',
    phone:'洞外两端设分机，洞内从入口 205 m 起每 200 m 布点（8.2.1）。',
    speaker:'洞口、横通道及沿线约每 50 m（8.3.2）。',
    camera:'按 7.2.5 补设洞外、横通道和沿线监控，洞内本模型按不超过 120 m 补点。',
    signal:'入口无洞外联络通道，三色交通信号灯设在一个停车视距处（7.3.2）。',
    luminance:'按 6.8.3 布设，洞外探头看向洞口中心，洞内探头看向前方路面，安装高度 2.5 m。',
    sensor:'台账组合探头同时监测一氧化碳和能见度。',
    co:'纵向通风分段侧壁监测 CO 浓度（5.6.2、5.6.3）。',
    vi:'侧壁光学探头监测能见度，每个纵向通风分段计入两处以上 VI 测点（5.6.2、5.6.3）。',
    no2:'每个纵向通风分段设两套 NO₂ 检测器（表 5.6.2）。',
    wind:'按纵向通风分段监测风速风向，测点避开洞口扰流区（5.6.2、5.6.3）。',
    videoFire:'按 9.2、9.3.6 分区布设图像型火灾探测器，双车道单侧安装，设备底部高于路面 4.5 m。探测覆盖按选型校核。',
    smoke:'人行横通道门内顶棚的辅助烟感点位，具体数量按空间、气流及探测器保护范围核定。',
    lamp:'按四段亮度需求布置基本与加强照明；示范灯距以米计，工程取值需光度计算。',
    fan:'优先采用设备台账桩号；其余为示范机位，工程取值需通风计算。'
  };
  // Only unregistered scene fixtures receive sample faults. Keep asset telemetry authoritative.
  function addSampleFaults(records,length){
    function mark(type,position,status,reason){
      const candidates=records.filter(r=>r.type===type && !r.native);
      if(!candidates.length)return;
      const closest=candidates.reduce((a,b)=>Math.abs(a.m-position)<=Math.abs(b.m-position)?a:b);
      closest.status=status;
      closest.fault=reason;
    }
    mark('luminance',-75,'warn','洞外亮度读数已连续 10 分钟未更新。');
    mark('phone',205,'offline','紧急电话分机离线，呼叫测试未接通。');
    mark('videoFire',length*.22,'warn','探测器画面受遮挡，烟火识别置信度偏低。');
    mark('fan',length*.65,'warn','风机运行振动超过设定上限。');
    mark('vi',length*.8,'warn','接收光强偏低，能见度读数不稳定。');
    mark('lane',length,'offline','出口车道指示器供电中断，显示屏熄灭。');
  }

  // Multiple affected devices in one incident share a stop, with individual positions retained.
  function faultStops(records,equip){
    const stops=new Map();
    for(const r of records){
      if(r.status==='online'||equip[r.group]===false)continue;
      const key=r.eventId||r.code;
      if(!stops.has(key))stops.set(key,[]);
      stops.get(key).push(r);
    }
    return [...stops.values()];
  }

  function create(t,devices,events=[]){
    const length=t.length, start=Math.round(t.start*1000);
    const segments=[{name:'入口段',from:0,to:90,pitch:4},{name:'过渡段',from:90,to:240,pitch:6},
      {name:'中间段',from:240,to:length-60,pitch:10},{name:'出口段',from:length-60,to:length,pitch:5}];
    const section=m=>segments.find(s=>m<s.to)||segments[3];
    const station=m=>{const value=start+Math.round(m);return 'K'+Math.floor(value/1000)+'+'+String(value%1000).padStart(3,'0');};
    const records=[], counts={}, native=devices.filter(d=>d.km>=t.start&&d.km<=t.end);
    const openings=Math.max(2,Math.round(length/250));
    const doors=Array.from({length:openings-1},(_,i)=>Math.round((i+1)*length/openings));
    function add(type,m,side=1,device=null,extra={}){
      const n=counts[type]=(counts[type]||0)+1;
      const code=device?.code||t.id+'-'+type.toUpperCase()+'-'+String(n).padStart(3,'0');
      const status=device?.status||'online';
      const metadata={kind:'tunnel-component',type,group:types[type][1],name:types[type][0],code,m,side,
        detail:station(m),segment:m<0||m>length?'洞外引道':section(m).name,status,native:!!device,
        basis:device?'样例设备台账桩号':(rules[type]||'项目样例点位'),...extra};
      records.push(metadata);return metadata;
    }
    const metres=d=>Math.round(d.km*1000)-start;
    const lights=native.filter(d=>/^LMP-03-/.test(d.code));
    lights.forEach((d,i)=>add('lamp',metres(d),i%2?1:-1,d));
    for(const s of segments)for(let m=s.from+2;m<s.to;m+=s.pitch)for(const side of [-1,1]){
      if(lights.some((d,i)=>(i%2?1:-1)===side&&Math.abs(metres(d)-m)<s.pitch*.6))continue;
      add('lamp',m,side);
    }
    // Separate assets for the higher-output threshold, stepped transition and exit banks.
    for (const segment of [segments[0],segments[1],segments[3]]) {
      for(let m=segment.from+1; m<segment.to;){
        for(const side of [-1,1]) add('lamp',m,side,null,{bank:'boost',name:'加强照明灯组'});
        m+=segment===segments[1] ? (m<150?6:12) : segment===segments[0]?3:5;
      }
    }
    for(let m=25;m<length;m+=50){add('fire',m);add('alarm',m);for(const side of [-1,1]){
      const exits=[0,...doors,length],nearest=exits.reduce((a,b)=>Math.abs(a-m)<Math.abs(b-m)?a:b);
      add('guide',m,side,null,{toExit:nearest-m});
    }}
    for(const m of doors)add('door',m,-1);
    for(const m of [-4,length+4])add('phone',m);
    for(let m=205;m<length;m+=200)add('phone',m);
    for(const m of [...new Set([0,length,...doors,...Array.from({length:Math.floor(length/50)},(_,i)=>(i+1)*50)])])add('speaker',m,-1);
    const spans=Math.ceil(length/250);
    for(let i=0;i<=spans;i++)for(const side of [-1,1])add('lane',Math.round(i*(length-4)/spans)+2,side);
    for(const m of [35,Math.round(length*.53)])add('message',m,0);
    for(const [type,pattern,fractions] of [['fan',/^JF-\d\d$/,[.18,.39,.65,.84]],['sensor',/^COVI-\d\d$/,[.33,.75]],
      ['camera',/^CAM-0[1-4]$/,[.12,.4,.62,.88]],['power',/^PDB-02$/,[.45]]]){
      const listed=native.filter(d=>pattern.test(d.code));
      if(listed.length)listed.forEach((d,i)=>add(type,metres(d),type==='fan'?(i%2?1:-1):1,d));
      else fractions.forEach((f,i)=>add(type,Math.round(f*length),type==='fan'?(i%2?1:-1):1));
    }
    const wind = add('wind',Math.round(length*.55),-1);
    // Keep earlier scene IDs and reuse assets assigned to this bore before filling coverage gaps.
    const registered=new Set(records.map(r=>r.code));
    for(const d of native){
      if(registered.has(d.code)||d.direction==='南向'||!d.place?.includes(t.name)||d.place.includes('机房'))continue;
      const type={'高清枪型摄像机':'camera','射流风机':'fan','CO/VI检测器':'sensor'}[d.type];
      if(!type)continue;
      const m=metres(d);
      const byCabinet=type==='sensor' && records.some(r=>r.type==='fire' && Math.abs(r.m-m)<2);
      add(type,m,byCabinet?-1:1,d);
    }
    const stoppingSight=75,clearance=5; // Project parameters: level, single-direction two-lane approach.
    // Keep the full approach seekable for equipment inspections, but start each ride near the portal.
    const driveStart=-245,playbackStart=-45,driveEnd=length+150,roadMargin=275;
    const portal=(type,m,side,name,extra={})=>add(type,m,side,null,{name,outdoor:true,...extra});
    portal('message',-215,0,'入口可变信息标志',{basis:'入口前 200～300 m 的预告信息发布位置（7.3.5）。'});
    portal('camera',-120,1,'入口全景云台摄像机',{basis:'洞口外 120 m，观察入口和引道（7.2.5、7.2.6）。'});
    portal('camera',length+120,-1,'出口全景云台摄像机',{basis:'洞口外 120 m，观察出口和引道（7.2.5、7.2.6）。'});
    portal('signal',-stoppingSight,1,'入口三色交通信号灯');
    portal('luminance',-stoppingSight,-1,'洞外亮度检测器 L20');
    add('luminance',clearance,1,null,{name:'洞内路面亮度检测器'});
    const localMeter=devices.find(d=>d.type==='洞外亮度检测器'&&d.place?.includes(t.name)&&d.km<t.start);
    if(localMeter)add('luminance',metres(localMeter),1,localMeter,{outdoor:true,name:localMeter.name,basis:'既有台账的洞口补充亮度测点。'});

    const cameras=records.filter(r=>r.type==='camera'&&!r.outdoor);
    for(const m of [8,...doors.map(m=>m-4),length-8]){
      const name=m===8?'入口事件检测摄像机':m===length-8?'出口事件检测摄像机':'横通道监控摄像机';
      const nearby=cameras.find(r=>Math.abs(r.m-m)<=5);
      if(nearby)nearby.name=name;
      else cameras.push(add('camera',m,1,null,{name}));
    }
    cameras.sort((a,b)=>a.m-b.m);
    for(let i=1;i<cameras.length;i++){
      const from=cameras[i-1].m,gap=cameras[i].m-from,intervals=Math.ceil(gap/120);
      for(let j=1;j<intervals;j++)add('camera',Math.round(from+gap*j/intervals));
    }

    const fans=records.filter(r=>r.type==='fan').sort((a,b)=>a.m-b.m);
    const groups=[];
    for(const fan of fans){
      const previous=groups.at(-1);
      if(previous?.length===1 && fan.m-previous[0].m<=8)previous.push(fan);
      else groups.push([fan]);
    }
    const anchors=[0,...groups.map(g=>g[0].m),length];
    for(let i=1;i<anchors.length;i++){
      const gap=anchors[i]-anchors[i-1],n=Math.ceil(gap/400);
      for(let k=1;k<n;k++)groups.push([add('fan',Math.round(anchors[i-1]+k*gap/n),-1)]);
    }
    groups.sort((a,b)=>a[0].m-b[0].m);
    groups.forEach((g,i)=>{
      if(g.length===1)g.push(add('fan',g[0].m,-g[0].side));
      g[1].side=-g[0].side;
      for(const r of g)r.bankName='通风机组 '+String(i+1).padStart(2,'0');
    });
    const zoneCount=length>1000?2:1;
    const centres=groups.slice(1).map((g,i)=>Math.round((groups[i][0].m+g[0].m)/2));
    for(let i=0;i<zoneCount;i++){
      const from=Math.round(i*length/zoneCount),to=Math.round((i+1)*length/zoneCount);
      const midpoints=centres.filter(m=>m>from+20 && m<to-20);
      const stationAt=f=>{
        const goal=from+(to-from)*f;
        return midpoints.reduce((best,m)=>Math.abs(goal-m)<Math.abs(goal-best)?m:best,midpoints[0]??Math.round(goal));
      };
      // Keep wall-mounted probes clear of passage openings and the adjacent fire cabinets.
      const clearStation=m=>{
        while(doors.some(door=>Math.abs(door-m)<3) ||
          records.some(r=>r.type==='fire' && r.m>=m-1 && r.m<=m+3))m++;
        return m;
      };
      const first=stationAt(.28),second=stationAt(.74);
      const a=clearStation(first);
      const b=clearStation(second===first?Math.round(from+.79*(to-from)):second);
      add('co',a,1);add('vi',a,-1);add('vi',b,-1);
      add('no2',a+2,1);add('no2',b+2,1);
      if(wind.m<from||wind.m>=to){
        const centre=stationAt(.5);
        const nearby=[a,b].find(m=>Math.abs(m-centre)<5);
        add('wind',clearStation((nearby??centre)+5),-1);
      }
    }
    for(const r of records.filter(r=>['fan','sensor','co','vi','no2','wind'].includes(r.type))){
      r.ventZone='通风分段 '+Math.min(zoneCount,Math.floor(r.m*zoneCount/length)+1);
    }
    for(const m of doors)add('smoke',m,-1,null,{name:'横通道感烟探测器'});
    const fireZones=Math.ceil(length/75);
    for(let i=0;i<fireZones;i++){
      const from=Math.round(i*length/fireZones),to=Math.round((i+1)*length/fireZones);
      add('videoFire',from+7,-1,null,{area:station(from)+'—'+station(to)});
    }
    records.sort((a,b)=>a.m-b.m);
    addSampleFaults(records,length);
    for(const r of records){
      if(!r.native || r.status==='online')continue;
      const linked=events.filter(e=>e.affected.includes(r.code));
      const open=linked.find(e=>!e.status.includes('已恢复'));
      if(open)r.eventId=open.id;
      else if(linked.length && r.type==='lamp')r.status='online';
    }
    return {t,length,driveStart,playbackStart,driveEnd,roadMargin,records,byCode:new Map(records.map(r=>[r.code,r])),segments,station,section};
  }
  const api={create,types,layerNames,rules,faultStops};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.TunnelLayout=api;
})(globalThis);
