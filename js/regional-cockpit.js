(function(){
  'use strict';
  const U=window.UI, M=window.RegionalMetrics, C=window.RegionalCharts;
  const demoHref=U.moduleHref('dashboard',{scope:'demo'});
  const sourceUrl='https://www.openstreetmap.org/copyright';
  const periods=[7,30];
  let previous;
  function kpiGraphic(metric){
    const values=metric.rows.map(([,value])=>value);
    const highest=Math.max(1,...values);
    if(metric.trend){
      const low=Math.min(...values),range=Math.max(...values)-low;
      const points=values.map((v,i)=>`${100*i/Math.max(1,values.length-1)},${range?23-18*(v-low)/range:14}`).join(' ');
      return `<svg class="rg-mini-trend" viewBox="0 0 100 28" preserveAspectRatio="none"><polygon points="0,28 ${points} 100,28"/><polyline points="${points}"/></svg>`;
    }
    if(metric.action==='routes'){
      const bars=metric.rows.map(([ref,v])=>`<i style="width:${100*v/highest}%;--ink:${PublicRoadMap.inks[ref]}"></i>`);
      return `<span class="rg-mini-roads">${bars.join('')}</span>`;
    }
    if(metric.action==='faults'){
      return metric.value?`<span class="rg-mini-fault" style="--alarm-share:${100*values[0]/metric.value}%"></span>`:'';
    }
    return `<span class="rg-mini-columns">${values.map(v=>`<i style="height:${100*v/highest}%"></i>`).join('')}</span>`;
  }
  function render(el) {
    let {topic='device',chartGroup=0,days=30,compare=['G60','G25','G15']}=previous||{};
    let ref='',streets=false;
    let data,charts, explorer,assetStats,roads=[],drawFrame;
    el.innerHTML=`<main class="rg-cockpit" data-boards="on" data-mobile="left" aria-label="集团高速机电运维综合驾驶舱">
      <div class="rg-map" aria-label="浙江高速公路交互地图"></div>
      <div class="rg-layout">
        <nav class="rg-topics rg-glass" aria-label="七类监管"><div class="rg-topic-options">${C.topics.map(([key,label,icon])=>`<button type="button" data-topic="${key}" aria-pressed="${key===topic}">${U.icon(icon,17)}${label}</button>`).join('')}</div>
          <select class="rg-period" aria-label="统计周期">${periods.map(n=>`<option value="${n}" ${n===30?'selected':''}>近 ${n} 天</option>`).join('')}</select></nav>
        <header class="rg-summary rg-glass" aria-label="路网关键指标"><div class="rg-kpis"></div></header>
        <aside class="rg-rail rg-left" aria-label="设备状态与线路分布">
          <section class="rg-fleet rg-glass"><header class="rg-pane-heading"><h3>设备状态</h3><span class="rg-area-name"></span></header><div class="rg-health"></div></section>
          <section class="rg-routes rg-glass"><header class="rg-pane-heading"><h3>线路故障分布</h3><span class="rg-risk-key"><i></i>告警<i></i>离线</span></header><div class="rg-route-list"></div></section>
        </aside>
        <section class="rg-map-window" aria-label="路网视野"><div class="rg-map-head"><div class="rg-scope rg-glass"><select aria-label="按线路筛选指标"><option value="">浙江高速路网</option></select><a class="rg-enter" hidden>进入孪生 ›</a></div>
          <button type="button" class="rg-layer rg-glass" data-action="layer" aria-label="切换街道底图" aria-pressed="false" title="切换底图">${U.icon('map',14)} <span>地形</span></button><a class="mw-risk-link" href="#/supervision"></a></div>
          <div class="rg-map-bearing"><span class="rg-north" aria-label="正北">N<i></i></span><span class="rg-scale" aria-label="地图比例尺"></span></div>
          <div class="rg-map-actions rg-glass"><button type="button" data-action="home" aria-label="复位地图" title="全网视野">⌖</button><button type="button" data-action="in" aria-label="放大地图">＋</button><button type="button" data-action="out" aria-label="缩小地图">−</button></div>
          <div class="rg-legend rg-glass"><button type="button" data-action="back" aria-label="返回上一级地图" hidden>‹</button><button type="button" data-action="browse" disabled>设备分布</button><select class="ra-filter" aria-label="地图设备状态" disabled><option value="all">全部状态</option><option value="fault">仅看故障</option><option value="alarm">在线告警</option><option value="offline">离线</option><option value="online">在线正常</option></select></div>
        </section>
        <aside class="rg-rail rg-right rg-glass" aria-label="专题分析"><header class="rg-pane-heading"><h3 class="rg-topic-name"></h3><select class="rg-analysis-group" aria-label="选择分析图组"></select></header><div class="rg-analysis"></div></aside>
        <nav class="rg-mobile-nav rg-glass" aria-label="看板切换"><button data-panel="left" aria-pressed="true">线路状态</button><button data-panel="right" aria-pressed="false">专题分析</button><button data-panel="compare" aria-pressed="false">跨线路对标</button></nav>
        <section class="rg-compare rg-glass" aria-labelledby="rg-compare-title"><header><h3 id="rg-compare-title"></h3><button data-action="compare">选择线路 ${U.icon('opt',13)}</button><button data-action="source">指标来源 ›</button></header><div class="rg-peers"></div></section>
      </div>
      <footer class="rg-foot"><span>路线 © <a href="${sourceUrl}" target="_blank" rel="noopener">OpenStreetMap</a> · <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">地形</a></span></footer>
    </main>`;
    const root=el.firstElementChild;
    function updateLayout(){
      // Browser toolbars can make a maximized 16:9 window wider than 2:1.
      const {width,height}=window.screen;
      const wideDisplay=height>0 && width>=2*height;
      const wideWindow=window.innerWidth>=1400 && window.innerWidth>=2*window.innerHeight;
      root.dataset.layout=wideDisplay && wideWindow?'wide':'overlay';
    }
    updateLayout();
    window.addEventListener('resize',updateLayout);
    window.addEventListener('focus',updateLayout);
    const $=sel=>root.querySelector(sel);
    const scopeSelect=$('.rg-scope select');
    const statsPane=$('.rg-kpis'),analysis=$('.rg-analysis'),peers=$('.rg-peers');
    const plotState=new Map();
    const periodName=()=>`${data.dates[0]} 至 ${data.dates[1]} · 近 ${days} 天`;
    const scopeName=()=>ref?`${ref} ${M.corridors.find(r=>r.ref===ref).name}`:'全网';
    function queuePlots(){
      cancelAnimationFrame(drawFrame);
      drawFrame=requestAnimationFrame(()=>{for(const [node,c] of plotState)C.plot(node,c);});
    }
    const resize=new ResizeObserver(queuePlots);
    function drawNetwork(){
      $('.rg-area-name').textContent=ref||'全网';
      const states=[['online','在线正常',data.count-data.fault],['alarm','在线告警',data.alarm],['offline','离线',data.offline]];
      const normal=100*(data.count-data.fault)/data.count;
      const alarmEnd=100*(data.count-data.offline)/data.count;
      const ready=Boolean(assetStats);
      $('.rg-health').innerHTML=`<div class="rg-health-ring" style="--normal:${ready?normal:0}%;--alarm-end:${ready?alarmEnd:0}%;"><div><b>${ready?C.fmt(normal,1):'…'}<small>%</small></b><span>正常占比</span></div></div>
        <div class="rg-health-legend">${states.map(([key,label,n])=>`<button data-health="${key}" ${ready?'':'disabled'} title="查看${label}设备"><i class="${key}"></i><span>${label}</span><b>${ready?C.fmt(n):'…'}</b></button>`).join('')}</div>`;
      const sorted=[...data.operations].sort((a,b)=>(b.fault||0)-(a.fault||0));
      const max=Math.max(1,...sorted.map(r=>r.fault||0));
      $('.rg-route-list').innerHTML=sorted.map(r=>`<div class="rg-route-row" style="--road-ink:${PublicRoadMap.inks[r.ref]}">
        <a class="rg-road-link" href="${CorridorAssets.href(r.ref)}" title="进入${r.ref} ${r.name}路线全景"><span class="rg-road-id">${r.ref}</span><span class="rg-road-name">${r.name}</span></a>
        <button type="button" data-road="${r.ref}" aria-pressed="${r.ref===ref}" aria-label="定位${r.name}的故障设备" title="定位故障设备" ${ready?'':'disabled'}><b>${ready?C.fmt(r.fault):'…'}<small> 台</small></b></button>
        <span class="rg-road-track" aria-hidden="true"><i style="width:${(r.alarm||0)*100/max}%"></i><i style="width:${ready?r.offline*100/max:0}%"></i></span></div>`).join('');
    }
    function draw(){
      root.dataset.topic=topic;
      data=M.report(days,ref,assetStats);
      const riskLink=$('.mw-risk-link');
      riskLink.href=MaintenanceWorkspace.link('group',ref?{ref}:{});
      riskLink.textContent='重点事件 · '+MaintenanceWorkspace.active(ref).length+' 起 ›';
      const {list,byRef}=C.catalog(data);
      charts=list;
      const [ ,topicName,icon]=C.topics.find(([id])=>id===topic);
      $('.rg-summary').setAttribute('aria-label',topicName+'关键指标');
      statsPane.innerHTML=C.headlines(topic,data,list).map((metric,i)=>{
        const key='kpi-'+topic+'-'+i;
        list[key]=metric;
        const pending=metric.action==='faults'&&!assetStats;
        const target=metric.action?`data-action="${metric.action}"`:`data-detail="${key}"`;
        return `<button type="button" ${target} title="${metric.title} · ${metric.caption}"><span class="rg-kpi-name">${U.icon(icon,16)}${metric.title}</span><strong>${pending?'…':C.fmt(metric.value,metric.precision)}<small>${metric.unit}</small></strong><span class="rg-mini" aria-hidden="true">${pending?'':kpiGraphic(metric)}</span><em>${metric.caption}</em></button>`;
      }).join('');
      drawNetwork();
      function card(key){
        const c=list[key], tag=c.kind==='bars'||c.kind==='columns'&&c.unit==='h'?c.unit:'';
        return `<article class="rg-card rg-glass" data-chart="${key}"><h3><button type="button" data-detail="${key}" title="查看${c.title}指标来源">${C.heading(c.title,tag)}<i>›</i></button></h3>${C.content(c)}</article>`;
      }
      const groups=C.layouts[topic];
      $('.rg-analysis-group').innerHTML=groups.map(([label],i)=>`<option value="${i}" ${i===chartGroup?'selected':''}>${label}</option>`).join('');
      analysis.innerHTML=groups[chartGroup].slice(1).map(card).join('');
      root.querySelectorAll('[data-topic]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.topic===topic)));
      $('.rg-topic-name').textContent=topicName;
      $('#rg-compare-title').textContent=topicName+' · 线路对标';
      peers.innerHTML=C.comparisons(topic,compare.map(id=>byRef[id])).map((c,i)=>{
        const key='peer-'+topic+'-'+i;
        list[key]=c;
        return `<article class="rg-peer" data-chart="${key}"><h4><button type="button" data-detail="${key}">${C.heading(c.title,c.unit)}</button></h4>${C.content(c)}</article>`;
      }).join('');
      resize.disconnect();plotState.clear();
      root.querySelectorAll('.rg-plot').forEach(node=>{
        plotState.set(node,list[node.closest('[data-chart]').dataset.chart]);
        resize.observe(node);
      });
      queuePlots();
    }
    function rowsHtml(rows){return rows.map(([k,v])=>`<dt>${k}</dt><dd>${v}</dd>`).join('');}
    function detail(key){
      const c=charts[key];if(!c)return;
      const benchmark=key.startsWith('peer-');
      const snapshot=c.snapshot||['mix','assets','age','ageCounts','offline','orders','critical','coverage'].includes(key);
      const fromLedger=['mix','assets','offline','coverage'].includes(key)||
        (benchmark && snapshot && ['device','asset','service'].includes(topic));
      const source=fromLedger?'按统一设备编号汇总的逐设备演示台账与本标签页状态快照':'集团监管演示样本';
      const explanation={
        carbon:'演示用电量 × 0.52 kgCO₂/kWh；该系数仅用于演示。',
        inspection:'周期内已完成巡检数 ÷ 计划巡检数。',
        online:'按日期取设备在线率样本，各时段显示期末值。',
        alarms:'各时段的新增与闭环分别汇总。',outage:'各时段的服务中断小时数合计。'
      };
      const headline=key.startsWith('kpi-')?[[c.title,C.fmt(c.value,c.precision)+' '+c.unit]]:[];
      U.openDrawer(c.title,`<div class="rg-drawer"><dl>${rowsHtml([...headline,['统计范围',benchmark?compare.join('、'):scopeName()],['统计周期',snapshot?'期末快照':periodName()],['上报时间',DB.fmtTime(DB.NOW)],['数据来源',source]])}</dl>
        ${c.note||explanation[key]?`<p>${c.note||explanation[key]}</p>`:''}<h3>指标明细</h3><dl>${rowsHtml(C.tableRows(c))}</dl></div>`);
    }
    function choosePeers(){
      const body=U.openDrawer('选择对标线路',`<div class="rg-drawer"><p>选择 2 至 3 条高速，以相同周期比较。</p>
        ${M.corridors.map(r=>`<label class="rg-choose"><input type="checkbox" value="${r.ref}" ${compare.includes(r.ref)?'checked':''}> ${r.ref} ${r.name}</label>`).join('')}
        <button type="button" class="btn primary">应用对标</button></div>`);
      const apply=body.querySelector('button');
      const selection=()=>Array.from(body.querySelectorAll('input:checked'),input=>input.value);
      body.onchange=()=>{const n=selection().length;apply.disabled=n<2||n>3;};
      apply.onclick=()=>{compare=selection();draw();U.closeDrawer();};
    }
    function routeList(){
      const scoped=ref?roads.filter(r=>r.ref===ref):roads;
      const body=U.openDrawer('浙江高速路网',`<div class="rg-drawer"><p>选择线路进入数字孪生一张图。管理里程为原型演示值。</p>${scoped.map(r=>`<button class="rg-choose btn" data-ref="${r.ref}">${r.ref}　${r.name}</button>`).join('')}<a class="btn" href="${demoHref}">进入集团运维演示图 ›</a></div>`);
      body.querySelectorAll('[data-ref]').forEach(b=>b.onclick=()=>{U.closeDrawer();location.hash=CorridorAssets.href(b.dataset.ref);});
    }
    function source(){
      U.openDrawer('集团监管指标来源',`<div class="rg-drawer"><dl>${rowsHtml([['统计范围',scopeName()],['演示周期',periodName()],['上报时间',DB.fmtTime(DB.NOW)],['空间数据','OpenStreetMap 浙江高速主线'],['指标数据','集团原型台账与模拟运营记录']])}</dl><p>集团规模使用逐设备样例。青岭示范段保留原台账编号、告警和业务档案，在 G60 上示意定位。设备状态按设备编号去重，故障设备包括在线告警和离线设备。</p><a class="btn" href="${demoHref}">查看集团运维演示图 ›</a></div>`);
    }
    function boards(open){
      root.dataset.boards=open?'on':'off';
      U.cockpitPanelState().lists=open;U.syncBoardToggle();
    }
    boards(U.cockpitPanelState().lists??true);U.bindBoardToggle(boards);
    draw();
    window.addEventListener('maintenance-change',draw);
    const syncOrders=()=>MaintenanceWorkspace.refresh().catch(()=>{});
    window.addEventListener('focus',syncOrders);
    const orderTimer=setInterval(syncOrders,15000);
    syncOrders();
    const map=window.PublicRoadMap.mount($('.rg-map'),{
      previousView:previous?.map,
      onOpen:id=>{location.hash=CorridorAssets.href(id);},
      onInventory(ledger){assetStats=ledger.statsByRoute();draw();},
      onMapScope(state){
        const b=$('[data-action=browse]');b.textContent=state.scope+' · '+C.fmt(state.total)+' 台 ›';b.title='展开设备分布';b.disabled=false;
        $('[data-action=back]').hidden=!state.up;
        const filter=$('.ra-filter');filter.value=state.filter;filter.disabled=false;
      },
      frame:()=>$('.rg-map-window').getBoundingClientRect(),
      frameElement:$('.rg-map-window'),
      scaleContainer:$('.rg-scale'),
      onZoom(_,min,max){$('[data-action=in]').disabled=max;$('[data-action=out]').disabled=min;},
      onReady(items,ledger,view){explorer=view;assetStats=ledger.statsByRoute();draw();roads=items;scopeSelect.innerHTML='<option value="">浙江高速路网</option>'+items.map(x=>`<option value="${x.ref}">${x.ref} ${x.name}</option>`).join('');},
      onSelect(id){scopeSelect.value=id;const link=$('.rg-enter');link.hidden=!id;if(id)link.href=CorridorAssets.href(id);if(ref===id)return;ref=id;draw();},
      onError(){scopeSelect.disabled=true;$('.rg-map-head').insertAdjacentHTML('beforeend','<button type="button" data-action="reload" class="rg-glass">重载线路</button>');}
    });
    function browseScope(filter){
      if(!explorer)return;
      if(ref)map.select(ref);else map.reset();
      explorer.setFilter(filter);explorer.browse();
    }
    const actions={
      tracked:()=>{location.hash=MaintenanceWorkspace.link('group',ref?{ref}:{});},
      routes:routeList,browse:()=>explorer?.browse(),back:()=>explorer?.back(),mix:()=>browseScope('all'),
      faults:()=>browseScope('fault'),online:()=>detail('online'),
      compare:choosePeers,source,home:map.reset,in:()=>map.scale(1.25),out:()=>map.scale(.8),reload:U.render,
      layer:()=>{streets=!streets;map.setStreets(streets);const b=$('[data-action=layer]');b.setAttribute('aria-pressed',String(streets));b.setAttribute('aria-label',streets?'切换地形底图':'切换街道底图');b.querySelector('span').textContent=streets?'街道':'地形';}
    };
    function showPanel(panel){
      root.dataset.mobile=panel;
      root.querySelectorAll('[data-panel]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.panel===panel)));
      queuePlots();
    }
    root.onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.dataset.road){explorer.setFilter('fault');map.select(b.dataset.road);}
      else if(b.dataset.health)browseScope(b.dataset.health);
      else if(b.dataset.topic){
        topic=b.dataset.topic;chartGroup=0;draw();
        if(window.matchMedia('(max-width:820px)').matches && root.dataset.mobile==='left')showPanel('right');
      }
      else if(b.dataset.panel)showPanel(b.dataset.panel);
      else if(b.dataset.detail)detail(b.dataset.detail);
      else if(b.dataset.action)actions[b.dataset.action]?.();
    };
    $('.ra-filter').onchange=e=>explorer?.setFilter(e.target.value);
    $('.rg-analysis-group').onchange=e=>{chartGroup=Number(e.target.value);draw();};
    scopeSelect.onchange=()=>scopeSelect.value?map.select(scopeSelect.value):map.reset();
    $('.rg-period').onchange=e=>{days=Number(e.target.value);draw();};
    $('.rg-period').value=String(days);
    if(previous?.streets)actions.layer();
    if(previous?.panel)showPanel(previous.panel);
    return ()=>{
      previous={topic,chartGroup,days,compare,streets,panel:root.dataset.mobile,map:map.view()||previous?.map};
      clearInterval(orderTimer);
      window.removeEventListener('focus',syncOrders);
      window.removeEventListener('maintenance-change',draw);
      window.removeEventListener('resize',updateLayout);
      window.removeEventListener('focus',updateLayout);
      resize.disconnect();cancelAnimationFrame(drawFrame);map.destroy();
    };
  }
  window.RegionalCockpit={render};
})();
