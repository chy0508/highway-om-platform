/* All stations are metres from the entrance of one single-direction, two-lane bore. */
(function(root){
  'use strict';
  const types={
    lamp:['照明灯具','light'],fan:['射流风机','fan'],camera:['监控摄像机','cam'],sensor:['CO/VI 检测器','env'],
    wind:['风速风向仪','env'],door:['人行横通道','escape'],guide:['疏散诱导标志','escape'],lane:['车道指示器','signals'],
    message:['可变信息标志','signals'],phone:['紧急电话','sos'],fire:['消防箱','fire'],alarm:['手动报警按钮','fire'],
    speaker:['隧道广播','sos'],power:['照明配电柜','power']
  };
  const layerNames={env:'环境检测',escape:'横通道与疏散诱导',signals:'交通指示',sos:'紧急呼叫与广播',fire:'消防设施'};
  const rules={
    fire:'单洞双车道，右侧消防箱间距 50 m（JTG D70/2—2014 10.2.3）。',
    alarm:'与消防箱同址，间距 50 m（9.4.1）。', guide:'两侧检修道上方，每侧间距 50 m（4.2.9）。',
    door:'按约 250 m 均分，人行横通道间距不大于 350 m（JTG 3370.1—2018）。',
    lane:'洞口和洞内车道中心线上方，示范间距不超过 250 m，直线段上限 500 m（7.3.3）。',
    phone:'洞外两端设分机，洞内从入口 205 m 起每 200 m 布点（8.2.1）。',
    speaker:'洞口、横通道及沿线约每 50 m（8.3.2）。',
    sensor:'按一个纵向通风分段，侧壁设两套组合检测器（5.6.2、5.6.3）。',
    lamp:'按四段亮度需求布置基本与加强照明；示范灯距以米计，工程取值需光度计算。',
    fan:'优先采用设备台账桩号；其余为示范机位，工程取值需通风计算。'
  };
  function create(t,devices){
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
      const status=device?.status||(type==='phone'&&n===3?'offline':'online');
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
    add('wind',Math.round(length*.55),-1);
    records.sort((a,b)=>a.m-b.m);
    return {t,length,records,byCode:new Map(records.map(r=>[r.code,r])),segments,station,section};
  }
  const api={create,types,layerNames,rules};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.TunnelLayout=api;
})(globalThis);
