(function(){
  'use strict';
  const U=window.UI, M=window.RegionalMetrics, C=window.RegionalCharts;
  const demoHref=U.moduleHref('dashboard',{scope:'demo'});
  const sourceUrl='https://www.openstreetmap.org/copyright';
  const periods=[7,30];
  function render(el) {
    let topic='device', days=30, ref='', streets=false, compare=['G60','G25','G15'];
    let data,charts, explorer,assetStats,roads=[],drawFrame;
    el.innerHTML=`<main class="rg-cockpit" data-boards="on" data-mobile="left" aria-label="集团高速机电运维综合驾驶舱">
      <div class="rg-map" aria-label="浙江高速公路交互地图"></div>
      <div class="rg-layout">
        <header class="rg-summary rg-glass"><div class="rg-brand"><h2>集团路网总览</h2><span>演示数据</span></div><div class="rg-kpis"></div>
          <select class="rg-period" aria-label="统计周期">${periods.map(n=>`<option value="${n}" ${n===30?'selected':''}>近 ${n} 天</option>`).join('')}</select></header>
        <nav class="rg-topics rg-glass" aria-label="七类监管">${C.topics.map(([key,label,icon])=>`<button type="button" data-topic="${key}" aria-pressed="${key===topic}">${U.icon(icon,17)}${label}</button>`).join('')}</nav>
        <aside class="rg-rail rg-left" aria-label="监管指标"></aside>
        <section class="rg-map-window" aria-label="路网视野"><div class="rg-map-head"><div class="rg-scope rg-glass">${U.icon('road',15)}<select aria-label="按线路筛选指标"><option value="">浙江路网 · 全网</option></select><a class="rg-enter" hidden>进入孪生 ›</a></div>
          <button type="button" class="rg-layer rg-glass" data-action="layer" aria-label="切换街道底图" aria-pressed="false" title="切换底图">${U.icon('map',14)} <span>地形</span></button></div>
          <div class="rg-map-actions rg-glass"><button type="button" data-action="home" aria-label="复位地图" title="全网视野">⌖</button><button type="button" data-action="in" aria-label="放大地图">＋</button><button type="button" data-action="out" aria-label="缩小地图">−</button></div>
          <div class="rg-legend rg-glass"><button type="button" data-action="back" aria-label="返回上一级地图" hidden>‹</button><button type="button" data-action="browse" disabled>设备分布</button><select class="ra-filter" aria-label="地图设备状态" disabled><option value="all">全部状态</option><option value="fault">仅看故障</option><option value="alarm">在线告警</option><option value="offline">离线</option><option value="online">在线正常</option></select></div>
        </section>
        <aside class="rg-rail rg-right" aria-label="重点关注"></aside>
        <nav class="rg-mobile-nav rg-glass" aria-label="看板切换"><button data-panel="left" aria-pressed="true">监管指标</button><button data-panel="right" aria-pressed="false">重点关注</button><button data-panel="compare" aria-pressed="false">跨线路对标</button></nav>
        <section class="rg-compare rg-glass" aria-label="跨线路对标"><header><h3>跨线路对标</h3><span class="rg-range"></span><button data-action="compare">选择线路 ${U.icon('opt',13)}</button><button data-action="source">指标来源 ›</button></header><div class="rg-peers"></div></section>
      </div>
      <footer class="rg-foot"><a href="${demoHref}">集团运维演示图 ›</a><span>路线 © <a href="${sourceUrl}" target="_blank" rel="noopener">OpenStreetMap</a> · <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">地形</a></span></footer>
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
    const statsPane=$('.rg-kpis'),left=$('.rg-left'),right=$('.rg-right'),peers=$('.rg-peers');
    const plotState=new Map();
    const periodName=()=>`${data.dates[0]} 至 ${data.dates[1]} · 近 ${days} 天`;
    const scopeName=()=>ref?`${ref} ${M.corridors.find(r=>r.ref===ref).name}`:'全网';
    function queuePlots(){
      cancelAnimationFrame(drawFrame);
      drawFrame=requestAnimationFrame(()=>{for(const [node,c] of plotState)C.plot(node,c);});
    }
    const resize=new ResizeObserver(queuePlots);
    function draw(){
      root.dataset.topic=topic;
      data=M.report(days,ref,assetStats);
      const {list,byRef}=C.catalog(data);
      charts=list;
      const kpis=[['routes','管辖里程',C.fmt(data.km),'km'],['mix','纳管设备',C.fmt(data.count),'台'],
        ['online','设备在线率',C.fmt(data.rate,1),'%'],['faults','故障设备',assetStats?C.fmt(data.fault):'…','台']];
      const captions=[data.active.length+' 条管辖线路',M.categories.length+' 个设备专业','离线 '+C.fmt(data.offline)+' 台',assetStats?'在线告警 '+C.fmt(data.alarm)+' · 离线 '+C.fmt(data.offline):'正在汇总'];
      const icons=['road','db','net','bell'];
      statsPane.innerHTML=kpis.map(([key,name,val,unit],i)=>`<button type="button" data-action="${key}"><i>${U.icon(icons[i],16)}</i><span>${name}</span><strong>${val}<small>${unit}</small></strong><em>${captions[i]}</em></button>`).join('');
      function card(key){
        const c=list[key], tag=c.kind==='bars'||c.kind==='columns'&&c.unit==='h'?c.unit:'';
        return `<article class="rg-card rg-glass" data-chart="${key}"><h3><button type="button" data-detail="${key}" title="查看${c.title}指标来源">${C.heading(c.title,tag)}<i>›</i></button></h3>${C.content(c)}</article>`;
      }
      const keys=C.layouts[topic];
      left.innerHTML=keys.slice(0,4).map(card).join('');
      right.innerHTML=keys.slice(4).map(card).join('');
      root.querySelectorAll('[data-topic]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.topic===topic)));
      $('.rg-range').textContent=`近 ${days} 天 · 同口径`;
      peers.innerHTML=C.comparisons.map(([key,title,unit,digits])=>{
        const c=C.bars(title,compare.map(id=>[id,byRef[id][key]]),unit,digits);
        list['peer-'+key]=c;
        return `<article class="rg-peer" data-chart="peer-${key}"><h4><button type="button" data-detail="peer-${key}">${C.heading(title,unit)}</button></h4>${C.content(c)}</article>`;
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
      const snapshot=['mix','assets','age','ageCounts','offline','orders','critical','coverage'].includes(key);
      const source=key==='mix'||key==='assets'||key==='offline'||key==='coverage'?'按统一设备编号汇总的逐设备演示台账与本标签页状态快照':'集团监管演示样本';
      const explanation={
        'peer-energy':'周期内用电量合计 ÷ 演示管理里程。',
        'peer-cost':'周期内运维费用合计 ÷ 演示管理里程。',
        'peer-repair':'已完成维修累计耗时 ÷ 完成工单数。',
        'peer-first':'一次修复工单数 ÷ 完成工单数。',
        carbon:'演示用电量 × 0.52 kgCO₂/kWh；该系数仅用于演示。',
        inspection:'周期内已完成巡检数 ÷ 计划巡检数。',
        online:'按日期取设备在线率样本，各时段显示期末值。',
        alarms:'各时段的新增与闭环分别汇总。',outage:'各时段的服务中断小时数合计。'
      };
      U.openDrawer(c.title,`<div class="rg-drawer"><dl>${rowsHtml([['统计范围',benchmark?compare.join('、'):scopeName()],['统计周期',snapshot?'期末快照':periodName()],['上报时间',DB.fmtTime(DB.NOW)],['数据来源',source]])}</dl>
        ${explanation[key]?`<p>${explanation[key]}</p>`:''}<h3>指标明细</h3><dl>${rowsHtml(C.tableRows(c))}</dl></div>`);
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
      const body=U.openDrawer('浙江高速路网',`<div class="rg-drawer"><p>选择线路进入数字孪生一张图。管理里程为原型演示值。</p>${roads.map(r=>`<button class="rg-choose btn" data-ref="${r.ref}">${r.ref}　${r.name}</button>`).join('')}<a class="btn" href="${demoHref}">进入集团运维演示图 ›</a></div>`);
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
    const map=window.PublicRoadMap.mount($('.rg-map'),{
      onOpen:id=>{location.hash=CorridorAssets.href(id);},
      onInventory(ledger){assetStats=ledger.statsByRoute();draw();},
      onMapScope(state){
        const b=$('[data-action=browse]');b.textContent=state.scope+' · '+C.fmt(state.total)+' 台 ›';b.title='展开设备分布';b.disabled=false;
        $('[data-action=back]').hidden=!state.up;
        const filter=$('.ra-filter');filter.value=state.filter;filter.disabled=false;
      },
      frame:()=>$('.rg-map-window').getBoundingClientRect(),
      frameElement:$('.rg-map-window'),
      onZoom(_,min,max){$('[data-action=in]').disabled=max;$('[data-action=out]').disabled=min;},
      onReady(items,ledger,view){explorer=view;assetStats=ledger.statsByRoute();draw();roads=items;scopeSelect.innerHTML='<option value="">浙江路网 · 全网</option>'+items.map(x=>`<option value="${x.ref}">${x.ref} ${x.name}</option>`).join('');},
      onSelect(id){scopeSelect.value=id;const link=$('.rg-enter');link.hidden=!id;if(id)link.href=CorridorAssets.href(id);if(ref===id)return;ref=id;draw();},
      onError(){scopeSelect.disabled=true;$('.rg-map-head').insertAdjacentHTML('beforeend','<button type="button" data-action="reload" class="rg-glass">重载线路</button>');}
    });
    const actions={
      routes:routeList,browse:()=>explorer?.browse(),back:()=>explorer?.back(),mix:()=>{explorer?.setFilter('all');explorer?.browse();},
      faults:()=>{explorer?.setFilter('fault');explorer?.browse();},online:()=>detail('online'),
      compare:choosePeers,source,home:map.reset,in:()=>map.scale(1.25),out:()=>map.scale(.8),reload:U.render,
      layer:()=>{streets=!streets;map.setStreets(streets);const b=$('[data-action=layer]');b.setAttribute('aria-pressed',String(streets));b.setAttribute('aria-label',streets?'切换地形底图':'切换街道底图');b.querySelector('span').textContent=streets?'街道':'地形';}
    };
    root.onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.dataset.topic){topic=b.dataset.topic;draw();}
      else if(b.dataset.panel){root.dataset.mobile=b.dataset.panel;root.querySelectorAll('[data-panel]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));queuePlots();}
      else if(b.dataset.detail)detail(b.dataset.detail);
      else if(b.dataset.action)actions[b.dataset.action]?.();
    };
    $('.ra-filter').onchange=e=>explorer?.setFilter(e.target.value);
    scopeSelect.onchange=()=>scopeSelect.value?map.select(scopeSelect.value):map.reset();
    $('.rg-period').onchange=e=>{days=Number(e.target.value);draw();};
    return ()=>{
      window.removeEventListener('resize',updateLayout);
      window.removeEventListener('focus',updateLayout);
      resize.disconnect();cancelAnimationFrame(drawFrame);map.destroy();
    };
  }
  window.RegionalCockpit={render};
})();
