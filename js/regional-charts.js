(function(){
  'use strict';
  const M=window.RegionalMetrics;
  const palette=['#36d9f4','#4387ff','#8478ef','#43d5a2','#f3ba62','#71b8e2'];
  const topics=[
    ['device','设备运行','dev'],['asset','资产台账','db'],['work','运维业务','task'],
    ['energy','能耗与双碳','opt'],['safety','安全合规','shield'],['service','服务质量','net'],['cost','成本绩效','cost']
  ];
  const layouts={
    device:[['运行态势','online','alarms'],['设备分布','mix','offline'],['运维进展','orders','inspection'],['资产与服务','age','outage']],
    asset:[['资产构成','mix','assets'],['服役年限','age','ageCounts'],['在线状态','online','offline'],['养护情况','orders','inspection']],
    work:[['工单处置','volume','orders'],['巡检与修复','inspection','repair'],['告警影响','alarms','outage'],['设备状态','offline','online']],
    energy:[['用电分析','energyDay','energyRank'],['能耗与排放','carbon','energyMean'],['费用分析','costDay','costRank'],['运行保障','online','inspection']],
    safety:[['告警处置','alarms','critical'],['巡检执行','inspection','overdue'],['设备状态','online','offline'],['业务影响','orders','outage']],
    service:[['服务连续性','online','outage'],['服务保障','first','coverage'],['告警处置','alarms','orders'],['巡检与修复','inspection','repair']],
    cost:[['成本分析','costDay','costRank'],['能耗与修复','energyRank','repair'],['维修工单','volume','orders'],['运维效能','inspection','first']]
  };
  function comparisons(topic,roads){
    const inventory=r=>r.inventory.reduce((a,b)=>a+b,0);
    const total=(r,key)=>r.series.reduce((n,d)=>n+d[key],0);
    const carbon=r=>total(r,'energy')*.52/1000;
    const rank=(title,unit,precision,read,note,snapshot=false)=>({
      ...bars(title,roads.map(r=>[r.ref,read(r)]),unit,precision),note,snapshot,percent:unit==='%'
    });
    const parts=(title,unit,names,read,note)=>({kind:'parts',title,unit,names,note,snapshot:true,
      rows:roads.map(r=>[r.ref,read(r)])});
    const trend=(title,unit,precision,read,note)=>({kind:'spark',title,unit,precision,note,
      labels:roads[0].series.map(d=>d.date),rows:roads.map(r=>[r.ref,r.series.map(read)])});
    switch(topic){
      case 'device': return [
        rank('设备在线率','%',1,r=>100*(1-r.offline/inventory(r)),'在线设备含正常和在线告警设备。',true),
        parts('故障设备构成','台',['在线告警','离线'],r=>[r.alarm||0,r.offline],'按设备编号去重，右侧为故障设备总数。'),
        rank('百公里故障设备','台',1,r=>100*((r.alarm||0)+r.offline)/r.km,'故障设备数 ÷ 管理里程 × 100。',true),
        trend('每日新增告警','起',0,d=>d.newCount,'按日统计新增告警，右侧显示末日值。')
      ];
      case 'asset': return [
        rank('纳管资产','台',0,inventory,'线路台账中各专业设备数量之和。',true),
        rank('每公里设备','台/km',1,r=>inventory(r)/r.km,'纳管设备数 ÷ 管理里程。',true),
        parts('监控与通信资产','台',['监控','通信'],r=>[r.inventory[M.categories.indexOf('monitor')],r.inventory[M.categories.indexOf('comm')]],'分别统计监控与通信资产，右侧为两类合计。'),
        rank('隧道机电占比','%',1,r=>100*r.inventory[M.categories.indexOf('tunnel')]/inventory(r),'隧道机电设备数 ÷ 线路纳管设备数。',true)
      ];
      case 'work': return [
        trend('每日完成工单','项',0,d=>d.work,'按日汇总完成维修的工单，右侧显示末日值。'),
        parts('在办工单','项',['待派','处理','验收'],r=>r.queue,'按当前工单阶段统计，右侧为三类合计。'),
        rank('平均修复时长','h',1,r=>r.repair,'周期内维修总工时 ÷ 完成工单数。'),
        rank('巡检完成率','%',1,r=>100*(1-total(r,'missed')/total(r,'scheduled')),'已完成巡检数 ÷ 计划巡检数。')
      ];
      case 'energy': return [
        trend('每日用电','万 kWh',2,d=>d.energy/10000,'按日汇总用电量，右侧显示末日值。'),
        rank('单位里程能耗','kWh/km',0,r=>r.energy,'周期内用电总量 ÷ 管理里程。'),
        rank('单日用电峰值','万 kWh',2,r=>Math.max(...r.series.map(d=>d.energy))/10000,'所选周期中用电量最高一天的用电量。'),
        rank('用电折算碳排放','tCO₂',1,carbon,'周期用电量按样例因子 0.52 kgCO₂/kWh 折算为吨。')
      ];
      case 'safety': return [
        rank('未闭环重大告警','起',0,r=>M.incidents.filter(e=>e.ref===r.ref && window.MaintenanceWorkspace?.stage(e.record)!=='closed').length,'按线路统计尚未闭环的重大告警样例。',true),
        rank('新增告警总数','起',0,r=>total(r,'newCount'),'所选周期内新增告警合计。'),
        trend('每日闭环告警','起',0,d=>d.closed,'按日汇总闭环告警，右侧显示末日值。'),
        rank('未完成巡检','项',0,r=>total(r,'missed'),'所选周期内应巡未完成的任务数。')
      ];
      case 'service': return [
        rank('在线服务设备','台',0,r=>inventory(r)-r.offline,'纳管设备数减去离线设备数。',true),
        trend('每日服务中断','h',1,d=>d.outage,'按日汇总服务中断小时数，右侧显示末日值。'),
        rank('一次修复率','%',1,r=>r.first,'一次修复工单数 ÷ 完成维修的工单数。'),
        rank('服务中断天数','天',0,r=>r.series.filter(d=>d.outage>0).length,'所选周期内发生过服务中断的日期数。')
      ];
      case 'cost': return [
        rank('运维费用总额','万元',2,r=>total(r,'cost')/10000,'所选周期内运维费用合计。'),
        trend('每日运维费用','万元',2,d=>d.cost/10000,'按日汇总运维费用，右侧显示末日值。'),
        rank('单位里程运维成本','元/km',0,r=>r.cost,'周期内运维费用 ÷ 管理里程。'),
        rank('单台设备运维成本','元/台',2,r=>total(r,'cost')/inventory(r),'周期内运维费用 ÷ 期末纳管设备数。')
      ];
    }
  }
  const fmt=(n,p=0)=>Number(n).toLocaleString('zh-CN',{minimumFractionDigits:p,maximumFractionDigits:p});
  const colors=['#46e0e6','#67b5f6','#9aa9fb'];
  const legend=(labels,cols)=>labels.map((s,i)=>`<span><i style="--ink:${cols[i]}"></i>${s}</span>`).join('');
  const heading=(name,unit)=>`${name}${unit?` <small>${unit}</small>`:''}`;
  function bars(title,rows,unit,precision=0) {return {kind:'bars',title,rows,unit,precision};}
  function progress(title,value,target) {return {kind:'progress',title,value,target,unit:'%',precision:1};}
  function sampleBuckets(daily,count) {
    return Array.from({length:Math.min(count,daily.length)},(_,i)=>{
      const n=Math.min(count,daily.length);
      return daily.slice(Math.floor(i*daily.length/n),Math.floor((i+1)*daily.length/n));
    });
  }
  function catalog(r){
    const {daily,active,operations}=r;
    const periods=sampleBuckets(daily,7);
    const sum=(arr,k)=>arr.reduce((v,o)=>v+o[k],0);
    const last=arr=>arr[arr.length-1];
    const rank=(title,key,unit,precision=0)=>bars(title,[...active].sort((a,b)=>b[key]-a[key]).slice(0,3).map(x=>[x.ref,x[key]]),unit,precision);
    const series=(kind,title,buckets,keys,names,unit,precision=0,aggregate='sum')=>{
      const labels=buckets.map(g=>g.length===1?g[0].label:`${g[0].label}–${last(g).label}`);
      const values=keys.map(k=>buckets.map(g=>aggregate==='end'?last(g)[k]:sum(g,k)));
      return {kind,title,labels,values,names,unit,precision};
    };
    const snap=(title,labels,values,unit,kind='stages')=>({kind,title,rows:labels.map((s,i)=>[s,values[i]]),unit,precision:0});
    const inspection=100*(r.planned-r.missed)/r.planned;
    const byRef=Object.fromEntries(operations.map(row=>[row.ref,row]));
    const list={
      online:{...series('line','设备在线率',periods,['online'],['在线率'],'%',1,'end'),target:98},
      mix:{kind:'mix',title:'设备专业构成',rows:M.categories.map((k,i)=>[DB.CATS[k].name,r.inventory[i]]),unit:'台',precision:0},
      offline:rank('离线设备分布','offline','台'),
      age:progress('超期服役占比',r.aged/r.count*100),
      alarms:series('columns','告警新增与闭环',periods,['newCount','closed'],['新增','闭环'],'起'),
      orders:snap('工单处置进度',['待派单','处理中','待验收'],r.queue,'项'),
      inspection:progress('巡检计划完成率',inspection,98),
      outage:series('columns','服务中断时长',sampleBuckets(daily,4),['outage'],['中断时长'],'h',1),
      assets:bars('线路资产规模',active.map(v=>[v.ref,v.inventory.reduce((a,b)=>a+b,0)]).sort((a,b)=>b[1]-a[1]).slice(0,3),'台'),
      ageCounts:snap('资产服役状态',['在役期内','超期服役'],[r.count-r.aged,r.aged],'台'),
      volume:series('columns','完成维修工单',periods,['work'],['完成工单'],'项'),
      repair:rank('平均修复时长','repair','h',1),
      energyDay:series('line','日用电量',periods,['energy'],['用电量'],'kWh',0,'end'),
      energyRank:rank('单位里程能耗','energy','kWh/km'),
      carbon:{kind:'value',title:'用电折算排放',value:sum(daily,'energy')*.52/1000,unit:'tCO₂',precision:1,note:'演示因子 0.52 kgCO₂/kWh'},
      energyMean:{kind:'value',title:'日均用电量',value:sum(daily,'energy')/r.days,unit:'kWh',precision:0,note:`${r.days} 日用电合计 ÷ 统计天数`},
      costDay:series('line','日运维费用',periods,['cost'],['运维费用'],'元',0,'end'),
      costRank:rank('单位里程运维成本','cost','元/km'),
      critical:bars('未闭环重大告警',active.map(v=>[v.ref,r.alerts.filter(a=>a.ref===v.ref).length]).sort((a,b)=>b[1]-a[1]).slice(0,3),'起'),
      overdue:snap('巡检执行情况',['已完成','未完成'],[r.planned-r.missed,r.missed],'项'),
      first:rank('一次修复率','first','%',1),
      coverage:{kind:'value',title:'在线服务设备',value:r.count-r.offline,unit:'台',precision:0,note:`当前纳管 ${fmt(r.count)} 台`}
    };
    return {list,byRef};
  }
  function headlines(topic,r,charts){
    const sum=values=>values.reduce((total,n)=>total+n,0);
    const roadRows=read=>r.active.map(road=>[road.ref,read(road)]);
    const dayRows=read=>r.daily.map(day=>[day.label,read(day)]);
    const total=key=>sum(r.daily.map(day=>day[key]));
    const perRoadTotal=(road,key)=>sum(road.series.map(day=>day[key]));
    const count=road=>sum(road.inventory);
    const card=(title,unit,value,rows,options={})=>({
      title,unit,value,rows,precision:0,caption:'各线路对比',...options
    });
    const daily=(title,unit,key,scale=1,precision=0)=>card(title,unit,total(key)*scale,
      dayRows(day=>day[key]*scale),{trend:true,precision,caption:`近 ${r.days} 天累计`});
    const assets=()=>card('纳管设备','台',r.count,charts.mix.rows,{action:'mix',snapshot:true,caption:'按设备专业'});
    const energy=total('energy'),cost=total('cost'),jobs=total('work');
    switch(topic){
      case 'device': return [
        assets(),
        card('设备在线率','%',r.rate,dayRows(d=>d.online),{action:'online',trend:true,precision:1,caption:'期末在线率'}),
        card('故障设备','台',r.fault,[['在线告警',r.alarm],['离线',r.offline]],{action:'faults',snapshot:true,caption:'在线告警与离线'}),
        daily('新增设备告警','起','newCount')
      ];
      case 'asset': return [
        card('管辖里程','km',r.km,roadRows(road=>road.km),{action:'routes',snapshot:true,caption:r.active.length+' 条管辖线路'}),
        {...assets(),title:'在册设备资产'},
        card('每公里设备','台/km',r.count/r.km,roadRows(road=>count(road)/road.km),{snapshot:true,precision:1,note:'纳管设备数 ÷ 管辖里程。'}),
        card('超期服役占比','%',charts.age.value,charts.ageCounts.rows,{snapshot:true,precision:1,rowUnit:'台',rowPrecision:0,caption:'按服役状态',note:'超期设备数 ÷ 在册设备数。'})
      ];
      case 'work': return [
        daily('完成维修工单','项','work'),
        card('在办工单','项',sum(r.queue),charts.orders.rows,{snapshot:true,caption:'待派单 · 处理中 · 待验收'}),
        card('平均修复时长','h',total('repairHours')/jobs,roadRows(road=>road.repair),{precision:1,note:'维修总工时 ÷ 完成维修工单数。'}),
        card('巡检完成率','%',charts.inspection.value,dayRows(d=>100*(1-d.missed/d.scheduled)),{trend:true,precision:1,caption:'计划 '+fmt(r.planned)+' 项',note:'周期内完成巡检数 ÷ 计划巡检数。'})
      ];
      case 'energy': return [
        daily('累计用电量','万 kWh','energy',.0001,2),
        card('单位里程能耗','kWh/km',energy/r.km,roadRows(road=>road.energy),{precision:1,note:'周期用电量 ÷ 管辖里程。'}),
        card('日均用电量','万 kWh',charts.energyMean.value/10000,dayRows(d=>d.energy/10000),{trend:true,precision:2,caption:'逐日用电',note:'周期用电量 ÷ 统计天数。'}),
        card('折算碳排放','tCO₂',charts.carbon.value,dayRows(d=>d.energy*.52/1000),{trend:true,precision:1,caption:'用电折算',note:charts.carbon.note})
      ];
      case 'safety': return [
        card('未闭环重大告警','起',r.alerts.length,roadRows(road=>r.alerts.filter(a=>a.ref===road.ref).length),{action:'tracked',snapshot:true,caption:'查看处置进展'}),
        daily('新增告警','起','newCount'),daily('已闭环告警','起','closed'),daily('未完成巡检','项','missed')
      ];
      case 'service': return [
        card('在线服务设备','台',charts.coverage.value,roadRows(road=>count(road)-road.offline),{snapshot:true,caption:'当前在线设备'}),
        daily('服务中断时长','h','outage',1,1),
        card('服务中断天数','天',r.daily.filter(d=>d.outage>0).length,roadRows(road=>road.series.filter(d=>d.outage>0).length),{note:'所选范围内有服务中断的日期数，同一天按一次计。'}),
        card('一次修复率','%',sum(r.active.map(road=>Math.round(perRoadTotal(road,'work')*road.first/100)))*100/jobs,roadRows(road=>road.first),{precision:1,note:'一次修复工单数 ÷ 完成维修工单数。'})
      ];
      case 'cost': return [
        daily('运维总费用','万元','cost',.0001,2),
        card('单位里程成本','元/km',cost/r.km,roadRows(road=>road.cost),{precision:1,note:'周期运维费用 ÷ 管辖里程。'}),
        card('单台设备成本','元/台',cost/r.count,roadRows(road=>perRoadTotal(road,'cost')/count(road)),{precision:2,note:'周期运维费用 ÷ 期末纳管设备数。'}),
        card('日均运维费用','万元',cost/r.days/10000,dayRows(d=>d.cost/10000),{trend:true,precision:2,caption:'逐日运维费用',note:'周期运维费用 ÷ 统计天数。'})
      ];
    }
  }
  function content(chart) {
    const {kind,rows,unit,precision}=chart;
    if(kind==='parts'){
      const inks=chart.names[0]==='在线告警'?['#ffc075','#90a5cb']:palette;
      const max=Math.max(1,...rows.map(([,v])=>v.reduce((a,b)=>a+b,0)));
      return `<div class="rg-parts-key">${legend(chart.names,inks)}</div><div class="rg-bars">${rows.map(([id,values])=>{
        const summary=values.map((v,i)=>chart.names[i]+' '+fmt(v)+' '+unit).join(' · ');
        return `<div class="rg-bar-row" title="${summary}"><span>${id}</span><i class="rg-stack">${values.map((v,i)=>`<em style="width:${100*v/max}%;background:${inks[i]}"></em>`).join('')}</i><b>${fmt(values.reduce((a,b)=>a+b,0))}</b></div>`;
      }).join('')}</div>`;
    }
    if(kind==='spark'){
      const all=rows.flatMap(([,v])=>v),min=Math.min(...all),max=Math.max(...all);
      return `<div class="rg-bars">${rows.map(([id,values],j)=>{
        const points=values.map((v,i)=>`${100*i/(values.length-1)},${max===min?8:14-12*(v-min)/(max-min)}`).join(' ');
        return `<div class="rg-bar-row" title="${id} · ${chart.labels.at(-1)} · ${fmt(values.at(-1),precision)} ${unit}"><span>${id}</span><svg class="rg-spark" viewBox="0 0 100 16" preserveAspectRatio="none" aria-hidden="true"><polyline points="${points}" fill="none" stroke="${colors[j]}" stroke-width="1.7" vector-effect="non-scaling-stroke"/></svg><b>${fmt(values.at(-1),precision)}</b></div>`;
      }).join('')}</div>`;
    }
    if(kind==='line'||kind==='columns'){
      const inks=kind==='columns'&&chart.names.length>1?['#ffc06c','#66c3f4']:[palette[0]];
      const totals=chart.names.map((name,i)=>{
        const values=chart.values[i];
        const value=kind==='line'?values.at(-1):values.reduce((a,b)=>a+b,0);
        return `<span><small><i style="--ink:${inks[i]}"></i>${kind==='line'?'期末':name+'合计'}</small><b>${fmt(value,precision)}<em>${unit}</em></b></span>`;
      }).join('');
      return `<div class="rg-series"><div class="rg-series-totals">${totals}${chart.target?`<small class="rg-target">目标 ${chart.target}%</small>`:''}</div><div class="rg-plot"></div></div>`;
    }
    if(kind==='mix'){
      const total=rows.reduce((v,row)=>v+row[1],0);
      let pos=0;
      const stops=rows.map(([,n],i)=>{const from=pos;pos+=100*n/total;return `${palette[i]} ${from}% ${Math.max(from,pos-.7)}%, #14283f ${Math.max(from,pos-.7)}% ${pos}%`;});
      return `<div class="rg-mix"><div class="rg-donut" style="--ring:conic-gradient(${stops.join(',')})"><div><strong>${fmt(total)}</strong><small>台</small></div></div><div class="rg-mix-key">${rows.map(([name,n],i)=>`<div title="${name} · ${fmt(n)} 台"><i style="--ink:${palette[i]}"></i><span>${name}</span><b>${fmt(100*n/total,1)}%</b></div>`).join('')}</div></div>`;
    }
    if(kind==='bars'){
      const max=chart.percent?100:Math.max(1,...rows.map(row=>row[1]));
      return `<div class="rg-bars">${rows.map(([name,n],i)=>`<div class="rg-bar-row"><span>${name}</span><i><em style="width:${100*n/max}%;--ink:${colors[i%3]}"></em></i><b>${fmt(n,precision)}</b></div>`).join('')}</div>`;
    }
    if(kind==='stages')return `<div class="rg-stages">${rows.map(([name,n])=>`<div><span>${name}</span><b>${fmt(n)}</b></div>`).join('')}</div>`;
    if(kind==='progress')return `<div class="rg-progress"><strong>${fmt(chart.value,1)}<small>%</small></strong><div class="rg-track"><i style="width:${chart.value}%;--ink:${chart.target?palette[0]:'#edb45e'}"></i>${chart.target?`<em style="left:${chart.target}%"></em>`:''}</div>${chart.target?`<small>目标 ${chart.target}%</small>`:''}</div>`;
    return `<div class="rg-value"><strong>${fmt(chart.value,precision)} <small>${unit}</small></strong><span>${chart.note||''}</span></div>`;
  }
  function plot(el,c){
    const w=el.clientWidth,h=el.clientHeight;
    if(w<40||h<22)return;
    const f=Math.max(9,Math.min(18,Math.round(w*.029))), digits=Math.max(...c.values.flat()).toFixed(0).length;
    const left=Math.max(28,(digits+1)*f*.68+7),right=9,top=f+3,bottom=f+6;
    const height=Math.max(2,h-top-bottom),width=w-left-right, xs=c.labels.length;
    const max=Math.max(1,...c.values.flat()), min=Math.min(...c.values.flat());
    const lo=c.target?Math.floor(Math.min(c.target,min)-.4):0;
    const hi=c.target?Math.min(100,Math.ceil(max+.5)):max*1.12;
    const y=v=>top+height*(1-(v-lo)/(hi-lo));
    const x=i=>left+width*(i+.5)/xs;
    let drawing='';
    const gradient='rg-fill-'+el.closest('[data-chart]').dataset.chart;
    drawing+=`<defs><linearGradient id="${gradient}" x1="0" y1="0" x2="0" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="${palette[0]}" stop-opacity=".47"/><stop offset="1" stop-color="#3774ea" stop-opacity=".03"/></linearGradient></defs>`;
    for(const v of [lo,(lo+hi)/2,hi]){
      const tick=c.target?fmt(v,v%1?1:0):max>=1000?(v/1000).toFixed(1)+'k':fmt(v,max<8?1:0);
      drawing+=`<path d="M${left} ${y(v)}h${width}" class="rg-gridline"/><text x="${left-5}" y="${y(v)+3}" text-anchor="end">${tick}</text>`;
    }
    if(c.target)drawing+=`<path d="M${left} ${y(c.target)}h${width}" class="rg-goal"/>`;
    c.values.forEach((vals,j)=>{
      const ink=c.values.length>1?['#ffc06c','#6ec8fb'][j]:palette[0];
      const barFill=gradient+'-bar-'+j;
      if(c.kind==='columns')drawing+=`<defs><linearGradient id="${barFill}" x2="0%" y2="100%"><stop stop-color="${ink}"/><stop offset="100%" stop-color="${ink}" stop-opacity=".38"/></linearGradient></defs>`;
      if(c.kind==='line'){
        const points=vals.map((v,i)=>x(i)+','+y(v)).join(' ');
        drawing+=`<polygon points="${x(0)},${top+height} ${points} ${x(xs-1)},${top+height}" fill="url(#${gradient})"/>`;
      }
      if(c.kind==='line')drawing+=`<polyline points="${vals.map((v,i)=>`${x(i)},${y(v)}`).join(' ')}" fill="none" stroke="${ink}" stroke-width="2.4"/>`;
      vals.forEach((v,i)=>{
        const tip=`<title>${c.labels[i]} · ${c.names[j]} ${fmt(v,c.precision)} ${c.unit}</title>`;
        if(c.kind==='line'){
          if(i===xs-1)drawing+=`<circle cx="${x(i)}" cy="${y(v)}" r="7" fill="${ink}" fill-opacity=".15"/>`;
          drawing+=`<circle cx="${x(i)}" cy="${y(v)}" r="${i===xs-1?3.5:2}" stroke="${ink}" stroke-width="1.5" fill="${i===xs-1?'#e5fffb':'#102237'}">${tip}</circle>`;
        }
        else {
          const bw=Math.min(width/xs*.68/c.values.length,w*.09);
          drawing+=`<rect x="${x(i)+(j-c.values.length/2)*bw}" y="${y(v)}" width="${Math.max(1,bw-1)}" height="${Math.max(0,y(0)-y(v))}" rx="2" fill="url(#${barFill})">${tip}</rect>`;
          if(c.values.length===1)drawing+=`<text x="${x(i)}" y="${y(v)-3}" text-anchor="middle">${fmt(v,c.precision)}</text>`;
        }
      });
    });
    c.labels.forEach((lbl,i)=>{
      if(xs<=4||i===0||i===Math.floor(xs/2)||i===xs-1)
        drawing+=`<text x="${x(i)}" y="${h-2}" text-anchor="middle">${lbl.split('–').pop()}</text>`;
    });
    el.innerHTML=`<svg viewBox="0 0 ${w} ${h}" style="font-size:${f}px" aria-label="${c.title}">${drawing}</svg>`;
  }
  function tableRows(c){
    if(c.kind==='spark')return c.labels.map((day,i)=>[day,c.rows.map(([id,values])=>id+' '+fmt(values[i],c.precision)+' '+c.unit).join('　')]);
    if(c.kind==='parts')return c.rows.map(([id,values])=>[id,c.names.map((name,i)=>name+' '+fmt(values[i])+' '+c.unit).join('　')]);
    if(c.rows)return c.rows.map(([label,n])=>[label,`${fmt(n,c.rowPrecision??c.precision)} ${c.rowUnit??c.unit}`]);
    if(c.values)return c.labels.map((s,i)=>[s,c.values.map((row,j)=>`${c.names[j]} ${fmt(row[i],c.precision)} ${c.unit}`).join('　')]);
    return [[c.title,`${fmt(c.value,c.precision)} ${c.unit}`],...(c.target?[['目标',c.target+'%']]:[])];
  }
  window.RegionalCharts={topics,layouts,comparisons,headlines,fmt,heading,catalog,content,plot,tableRows,bars};
})();
