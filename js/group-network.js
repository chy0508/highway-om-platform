/* 集团路网演示；青岭示范段直接读业务台账，其他线路使用独立的汇总样本。 */
(function () {
  'use strict';
  const D = window.DB;
  const categories = ['monitor', 'comm', 'toll', 'power', 'tunnel', 'room'];
  const sample = {
    id: 'qingling', name: '青岭示范段', km: D.ROAD.end - D.ROAD.start,
    path: 'M669 475 C709 496 727 491 753 479 S791 462 814 465 S859 461 876 448 Q892 437 912 432',
    label: [790, 509], trafficWork: 2.6
  };
  // 路径、桩号和地貌为演示示意，不代表实际地理坐标。设备对为 [纳管, 在线]。
  const lines = [sample, {
    id:'yunjiang', name:'云江高速', km:586, label:[547,556], trafficWork:24,
    path:'M242 729 C290 688 327 686 358 656 S416 600 449 594 S481 557 515 549 S553 524 579 526 S630 503 669 475',
    inventory:[[2850,2800],[1690,1671],[2320,2288],[1550,1530],[2460,2415],[796,788]],
    boundaries:[0,205,393,586], areas:['云西','云江','云东'], energy:[3.34,3.26,3.25,3.21,3.13,3.09],
    plan:['周三 13:00—16:00','云江大桥供电巡检','桥下配电间']
  },{
    id:'linhai', name:'临海高速', km:542, label:[1089,333], trafficWork:21,
    path:'M912 432 C942 421 947 384 979 373 S1037 365 1066 339 S1091 306 1122 298 S1160 268 1202 266 S1267 238 1324 211',
    inventory:[[2460,2402],[1610,1587],[2244,2214],[1438,1420],[1957,1910],[744,732]],
    boundaries:[0,170,355,542],areas:['临江西','滨海','东港'],energy:[3.27,3.20,3.14,3.08,3.10,3.03],
    plan:['周四 09:00—12:00','东港收费站天线检测','收费广场']
  },{
    id:'nanyue', name:'南岳高速', km:504, label:[985,641], trafficWork:18,
    path:'M606 844 C641 784 676 772 715 747 S768 690 808 678 S864 655 889 636 S927 611 957 610 S993 583 1028 575 S1092 534 1144 521 S1249 472 1331 465',
    inventory:[[2205,2175],[1380,1362],[1975,1948],[1308,1278],[2247,2199],[650,643]],
    boundaries:[0,162,348,504],areas:['南麓','岳岭','东麓'],energy:[3.44,3.41,3.32,3.28,3.21,3.17],
    plan:['周四 13:00—16:00','岳岭隧道风机巡检','隧道风机房']
  },{
    id:'xichuan', name:'西川高速', km:468, label:[535,303], trafficWork:15,
    path:'M365 146 C404 174 424 195 465 211 S513 246 527 274 S548 298 565 315 S581 350 603 368 S623 416 647 447 Q658 464 669 475 C696 521 719 541 735 575 S765 609 779 638 Q790 660 808 678',
    inventory:[[1948,1920],[1266,1250],[1865,1840],[1184,1166],[1984,1962],[584,573]],
    boundaries:[0,155,319,468],areas:['西川北','川中','西川南'],energy:[3.17,3.14,3.11,3.06,3.02,2.98],
    plan:['周五 09:00—11:00','川中通信光缆抽检','川中管理站']
  },{
    id:'beilan', name:'北岚高速', km:442, label:[918,258], trafficWork:14,
    path:'M816 132 C825 170 853 190 856 219 S891 269 885 306 S904 346 902 378 Q899 408 912 432 C934 463 923 496 945 522 S960 567 957 610',
    inventory:[[1853,1815],[1192,1171],[1684,1663],[1133,1118],[1791,1761],[512,504]],
    boundaries:[0,138,294,442],areas:['北岚','岚谷','南岚'],energy:[3.31,3.28,3.23,3.20,3.15,3.11],
    plan:['周五 13:00—15:00','岚谷机房蓄电池检测','岚谷监控站']
  }];
  const extraEvents = [
    ['yunjiang',318.4,'云江大桥','桥面监控视频中断','重要',2,'10:12','待现场确认','两路视频无信号，已安排核查桥头光纤接入点。'],
    ['yunjiang',189.6,'云西收费站','收费车道通信超时','一般',1,'08:35','关联分析','同一车道报文连续超时，待复核接入交换机。'],
    ['linhai',388.2,'东港收费站','ETC 天线响应异常','重要',3,'09:18','现场复核','三条车道天线响应延迟，现场人员正在核对控制器。'],
    ['linhai',124.7,'临江隧道','照明反馈异常','一般',2,'07:48','关联分析','照明回路电流与控制反馈不一致。'],
    ['nanyue',206.3,'岳岭隧道','风机振动超限','重要',1,'09:06','待现场确认','风机驱动端振动超过阈值，已安排轴承检查。'],
    ['beilan',273.5,'岚谷监控站','机房温度偏高','一般',2,'08:51','关联分析','两个温度探头同时偏高，需核查空调回风。']
  ].map(([line,km,site,title,level,affected,time,status,summary],i) =>
    ({id:'NET-'+(i+1),line,km,site,title,level,affected,time,status,summary}));
  function events() {
    const local = D.events.filter(e => !e.status.includes('已恢复')).map(e => ({
      id:e.id, line:sample.id, km:e.km, site:e.place, title:e.name, level:e.level,
      affected:e.affected.length, time:D.fmtTime(e.time,'hm'), status:e.status, summary:e.summary
    }));
    return local.concat(extraEvents);
  }
  function devices(line, key) {
    if (line === sample) return D.catStats[key];
    const [total, online] = line.inventory[categories.indexOf(key)];
    return {total, online};
  }
  function totals(scope, key) {
    let total=0, online=0;
    for (const line of scope) for (const category of key ? [key] : categories) {
      const counts=devices(line,category);
      total+=counts.total; online+=counts.online;
    }
    return {total, online, km:scope.reduce((sum,line)=>sum+line.km,0)};
  }
  function sections(line) {
    if (line===sample) return D.SECTIONS.map(s=>({name:s.name.replace(/^\S+ /,''),from:s.from,to:s.to}));
    return line.areas.map((name,i)=>({name:name+'段',from:line.boundaries[i],to:line.boundaries[i+1]}));
  }
  function plans(scope) {
    return scope.flatMap(line => line===sample
      ? D.tasks.map(t=>({line, time:t.window, title:t.type, site:t.tunnel, task:t.id}))
      : [{line, time:line.plan[0], title:line.plan[1], site:line.plan[2]}]);
  }
  function energy(scope) {
    const sampleTrend=D.kpis.find(k=>k.key==='energy').trend;
    const weight=scope.reduce((sum,l)=>sum+l.trafficWork,0);
    return sampleTrend.map((_,i)=>scope.reduce((sum,l)=>sum+(l.energy||sampleTrend)[i]*l.trafficWork,0)/weight);
  }
  window.GroupNetwork={lines,sample,categories,events,totals,sections,plans,energy};
})();
