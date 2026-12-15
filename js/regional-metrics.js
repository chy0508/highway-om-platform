(function(){
  'use strict';
  const group = window.GroupNetwork;
  const categories = group.categories;
  // Prototype allocation across the six geographic corridors. The source ledger remains separate.
  const corridors = [
    {ref:'G60', name:'沪昆高速', km:620, repair:3.2, energy:186, cost:860, first:98.6, queue:[1,4,2]},
    {ref:'G25', name:'长深高速', km:540, repair:2.6, energy:165, cost:790, first:97.9, queue:[1,3,1]},
    {ref:'G15', name:'沈海高速', km:500, repair:2.1, energy:154, cost:735, first:97.1, queue:[1,2,1]},
    {ref:'G56', name:'杭瑞高速', km:340, repair:2.8, energy:169, cost:810, first:97.8, queue:[0,1,1]},
    {ref:'G1512', name:'甬金高速', km:285, repair:2.4, energy:159, cost:756, first:98.2, queue:[1,1,1]},
    {ref:'G92', name:'杭州湾环线高速', km:315, repair:2.5, energy:172, cost:782, first:98.1, queue:[0,1,0]}
  ];
  const incidents = [
    {ref:'G60',title:'隧道摄像机离线', location:[119.51,29.18], status:'现场处置',record:'DEMO-001'},
    {ref:'G60',title:'配电回路异常',location:[120.31,30.20],status:'已派单',record:'DEMO-002'},
    {ref:'G15',title:'机房 UPS 告警',location:[121.04,28.34],status:'待复核',record:'DEMO-003'}
  ];
  // Keep the captured alarm on the equipment record; its work order can progress independently.
  for(const incident of incidents){
    const sampleStatus=incident.status;
    Object.defineProperty(incident,'status',{enumerable:true,get(){
      const stage=window.MaintenanceWorkspace?.stage(incident.record);
      return window.MaintenanceOrders?.stages[stage]||sampleStatus;
    }});
  }
  function distribute(number, weights) {
    const sum=weights.reduce((a,b)=>a+b,0);
    const exact=weights.map(w=>number*w/sum);
    const counts=exact.map(Math.floor);
    const order=exact.map((x,i)=>({i,rest:x-counts[i]})).sort((a,b)=>b.rest-a.rest);
    const remainder=number-counts.reduce((a,b)=>a+b,0);
    for(let i=0;i<remainder;i++) counts[order[i].i]++;
    return counts;
  }
  for(const row of corridors){row.inventory=[];row.offlineInventory=[];row.offline=0;}
  categories.forEach((key,k)=>{
    const fleet=group.totals(group.lines,key);
    const weights=corridors.map((r,i)=>r.km*(.93+.035*((i+2*k)%5)));
    const counts=distribute(fleet.total,weights);
    const down=distribute(fleet.total-fleet.online,weights.map((w,i)=>w*[1.14,.99,.88,.94,1.06,.97][i]));
    corridors.forEach((r,i)=>{r.inventory.push(counts[i]);r.offlineInventory.push(down[i]);r.offline+=down[i];});
  });
  const end=window.DB.NOW;
  const rhythm=[.94,1.03,.97,1.10,.92,1.04,1.00];
  function dateLabel(offset) {
    const d=new Date(end.getFullYear(),end.getMonth(),end.getDate()-offset);
    return [d.getMonth()+1,d.getDate()].map(v=>String(v).padStart(2,'0')).join('-');
  }
  function report(days,ref,assetStats) {
    const roads=corridors.map(r=>{
      const queue=r.queue.slice();
      const bucket={open:0,assigned:1,active:1,review:2};
      for(const c of window.MaintenanceOrders?.cases||[]){
        if(c.ref!==r.ref)continue;
        const stage=window.MaintenanceWorkspace?.stage(c.id)||c.stage;
        queue[bucket[c.stage]]--;
        if(stage!=='closed')queue[bucket[stage]]++;
      }
      return {...r,...assetStats?.get(r.ref),queue};
    });
    const scope=ref?roads.filter(r=>r.ref===ref):roads;
    const sum=(list,fn)=>list.reduce((s,x)=>s+fn(x),0);
    const km=sum(scope,r=>r.km);
    const inventory=categories.map((_,i)=>sum(scope,r=>r.inventory[i]));
    const count=sum(inventory,n=>n), offline=sum(scope,r=>r.offline);
    const rate=100*(count-offline)/count;
    const periodOffsets=Array.from({length:days},(_,i)=>days-i-1);
    const operations=roads.map((road,i)=>{
      const series=periodOffsets.map(age=>{
        const day=29-age, phase=rhythm[(day+i)%7], work=2+(day+2*i)%5;
        return {date:dateLabel(age),work,
          newCount:1+(day+3*i)%4+(day%7===2?2:0), closed:1+(2*day+i+1)%4+(day%7===4?1:0),
          scheduled:8+(day+i)%5, missed:(day+2*i)%3===0?1:0,
          energy:road.energy*road.km*phase/30, cost:road.cost*road.km*rhythm[(day+2*i)%7]/30,
          repairHours:work*road.repair*phase, outage:(day+3*i)%5===0?(2+i)*.10:0};
      });
      const completed=sum(series,d=>d.work);
      return {...road,series, repair:sum(series,d=>d.repairHours)/completed,
        energy:sum(series,d=>d.energy)/road.km, cost:sum(series,d=>d.cost)/road.km,
        first:100*(completed-Math.round(completed*(1-road.first/100)))/completed};
    });
    const active=operations.filter(r=>!ref||r.ref===ref);
    const daily=periodOffsets.map((age,i)=>{
      const rec={label:dateLabel(age)};
      for(const key of ['newCount','closed','scheduled','missed','energy','cost','work','outage','repairHours'])
        rec[key]=sum(active,r=>r.series[i][key]);
      rec.online=age===0?rate:Math.min(100,Math.max(0,rate+(.18*Math.sin(age*1.3)+.11*Math.cos(age*.69)-.06)));
      return rec;
    });
    const alarm=sum(scope,r=>r.alarm||0);
    const base={km,count,offline,alarm,fault:offline+alarm,rate,inventory,daily,operations,active,days,ref,dates:[dateLabel(days-1),dateLabel(0)],
      aged:Math.round(count*.042),alerts:incidents.filter(e=>(!ref||ref===e.ref) && window.MaintenanceWorkspace?.stage(e.record)!=='closed'),queue:[0,1,2].map(i=>sum(scope,r=>r.queue[i])),
      planned:sum(daily,d=>d.scheduled),missed:sum(daily,d=>d.missed)};
    return base;
  }
  window.RegionalMetrics={corridors,categories,incidents,report};
})();
