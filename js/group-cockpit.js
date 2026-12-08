(function () {
  'use strict';
  const D=window.DB, U=window.UI, N=window.GroupNetwork;
  const num=n=>n.toLocaleString('zh-CN');
  const href=(line)=>U.moduleHref('dashboard',line?{line:line.id}:{scope:'demo'});
  const sectionHref=section=>{
    const road=Twin.ROAD_SCENES.find(r=>r.km>=section.from&&r.km<section.to);
    const tunnel=D.TUNNELS.find(t=>t.start>=section.from&&t.start<section.to);
    return U.moduleHref('gis',road?{mode:'road',scene:road.id}:tunnel?{mode:'tunnel',scene:tunnel.id}:{mode:'macro'});
  };
  function render(el,params) {
    const line=N.lines.find(l=>l.id===params.line);
    const geographic=!line && params.scope!=='demo';
    const demoLabel=geographic?'（演示）':'';
    let publicRoads=[], activeRef='', loadFailed=false, streets=false;
    const scope=line?[line]:N.lines;
    const events=N.events().filter(e=>scope.some(l=>l.id===e.line));
    const stats=N.totals(scope), scopeName=line?.name||'集团路网';
    const sections=line?N.sections(line):[];
    const plans=N.plans(scope), trend=N.energy(scope);
    let selected=events.find(e=>e.id===params.event)||events[0], tab='roads';
    const plansLabel=line?'线路养护':'全网养护';
    const sampleLink=U.moduleHref('dashboard',{scope:'sample'});
    const pct=counts=>(counts.online/counts.total*100).toFixed(1)+'%';
    const lineFor=e=>N.lines.find(l=>l.id===e.line);
    const metric=(label,value,unit,action)=>`<button type="button" data-action="${action}"><strong>${value}<small>${unit}</small></strong><span>${label}${demoLabel}</span></button>`;
    const trendPoints=trend.map((v,i)=>`${4+i*112/(trend.length-1)},${27-(v-Math.min(...trend))/(Math.max(...trend)-Math.min(...trend)||1)*22}`).join(' ');
    el.innerHTML=`<main class="network-cockpit${geographic?' public-cockpit':''}" data-boards="on" aria-label="${scopeName}综合驾驶舱">
      <div class="network-map"${geographic?' aria-label="浙江高速公路交互地图"':''}></div>
      <section class="network-kpis net-glass" aria-label="${scopeName}运行指标">
        ${metric(line?'线路管辖里程':'集团管辖里程',num(stats.km),'km','routes')}
        ${metric('纳管设备',num(stats.total),'台','devices')}
        ${metric('设备在线率',pct(stats),'','devices')}
        ${metric('待处置事件',events.length,'起','all-events')}
      </section>
      <div class="network-compact"><button type="button" data-side="left">管辖路网</button><button type="button" data-side="right">故障处置</button></div>
      <aside class="network-left net-glass" aria-label="管辖路网">
        <header><div><small>${geographic?'公开地理路网':'路网运行监测'}</small><h2>${geographic?'浙江高速路网':line?line.name:'集团路网总览'}</h2></div>
          ${line?`<a href="${href()}" class="net-back">‹ 全网</a>`:`<span class="net-count">${geographic?'':N.lines.length+' 条线路'}</span>`}</header>
        <div class="network-tabs" aria-label="路网看板"><button type="button" data-tab="roads" aria-pressed="true">${U.icon('road',14)} ${geographic?'高速线路':line?'路段':'路线'}</button><button type="button" data-tab="devices" aria-pressed="false">${U.icon('dev',14)} 设备${demoLabel}</button></div>
        <div class="network-inventory"></div>
        ${geographic?`<div class="public-basemap" aria-label="底图选择"><button type="button" data-base="terrain" aria-pressed="true">地形底图</button><button type="button" data-base="streets" aria-pressed="false">街道底图</button></div>`:''}
        ${!line?`<a class="net-panel-foot" href="${geographic?href():U.moduleHref('dashboard')}">${geographic?'查看集团运维演示图':'查看浙江真实高速路网'} <span>›</span></a>`:''}
        ${line===N.sample?`<a class="net-panel-foot" href="${sampleLink}">进入 A 高速示范段驾驶舱 <span>›</span></a>`:''}
      </aside>
      <aside class="network-right net-glass" aria-label="故障处置"><header><div><small>${scopeName}${demoLabel} · 待处置</small><h2>故障处置</h2></div><button type="button" data-action="all-events" class="net-event-count" aria-label="查看全部 ${events.length} 起待处置事件">${events.length}</button></header>
        <div class="network-inspector"></div>
      </aside>
      <div class="network-tools" role="group" aria-label="地图工具">
        <span class="network-zoom" aria-label="当前地图缩放比例"></span>
        <button type="button" data-action="zoom-in" aria-label="放大地图" title="放大地图">＋</button>
        <button type="button" data-action="zoom-out" aria-label="缩小地图" title="缩小地图">−</button>
        <button type="button" data-action="reset" aria-label="复位地图" title="返回初始视野">⌖</button>
      </div>
      <footer class="network-bottom">
        <button type="button" class="net-glass net-plan" data-action="plans">${U.icon('task',20)}<span><small>${plansLabel}${demoLabel} · ${plans.length} 项计划</small><b>${plans[0]?.title||'暂无计划'}</b></span><time>${plans[0]?.time.split('—')[0]||''}</time><i>›</i></button>
        <button type="button" class="net-glass net-energy" data-action="energy">${U.icon('opt',20)}<span><small>单位工况能耗${demoLabel}</small><b>${trend.at(-1).toFixed(2)} <em>kWh/千车·km</em></b></span><svg viewBox="0 0 120 32" aria-hidden="true"><polyline points="${trendPoints}"/></svg><i>›</i></button>
      </footer>
      ${geographic?'':`<div class="network-key"><span><i></i>管辖高速</span><span><i></i>异常</span><span><i></i>严重</span></div>`}
      <small class="network-attribution">${geographic?`路线 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap 贡献者</a> · <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">地形来源</a>`:'示意地形 · 演示数据'}</small>
    </main>`;
    const root=el.querySelector('.network-cockpit');
    const inventory=root.querySelector('.network-inventory');
    const inspector=root.querySelector('.network-inspector');
    function setSide(side){
      root.dataset.side=side;
      root.querySelectorAll('[data-side]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.side===side)));
    }
    function setBoards(open){
      U.cockpitPanelState().lists=open;root.dataset.boards=open?'on':'off';U.syncBoardToggle();
    }
    setSide('left');setBoards(U.cockpitPanelState().lists??true);U.bindBoardToggle(setBoards);
    function drawInventory(){
      root.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===tab)));
      if(geographic && tab==='roads'){
        inventory.classList.remove('net-route-totals');
        inventory.innerHTML=publicRoads.map(road=>`<button type="button" class="public-road" data-road="${road.ref}" aria-pressed="${activeRef===road.ref}" style="--route:${road.color}"><b>${road.ref}</b><span>${road.name}</span><i>⌖</i></button>`).join('') ||
          (loadFailed?'<button type="button" data-action="retry">重新加载高速坐标</button>':'<p>正在载入高速坐标…</p>');
        return;
      }
      const row=(name,val,last,action,accent,kind,link,rate)=> {
        const content=`<span><i></i>${name}</span><b>${val}</b>${rate?`<small>${rate}</small>`:''}<em class="${kind||''}">${last}</em>`;
        return link?`<a class="network-row ${accent}" href="${link}">${content}</a>`:`<button type="button" class="network-row ${accent}" ${action}>${content}</button>`;
      };
      const labels=tab==='devices'?['设备专业','纳管 / 台','在线率']:line?['养护路段','里程 / km','待处置']:['管辖线路','里程/km','在线率','待处置'];
      inventory.classList.toggle('net-route-totals',tab==='roads'&&!line);
      let rows;
      if(tab==='devices'){
        rows=N.categories.map(k=>{
          const c=N.totals(scope,k);
          return row(D.CATS[k].name,num(c.total),pct(c),`data-category="${k}"`,'','',line===N.sample?U.moduleHref('devices',{cat:k}):null);
        });
      }else if(line){
        rows=sections.map((s,i)=>{
          const count=events.filter(e=>e.km>=s.from&&(e.km<s.to||e.km===line.km&&s.to===line.km)).length;
          return row(s.name,s.to-s.from,count,`data-section="${i}"`,selected&&selected.km>=s.from&&selected.km<s.to?'is-linked':'',count?'attention':'',line===N.sample?sectionHref(s):null);
        });
      }else{
        rows=N.lines.map(l=>{
          const count=events.filter(e=>e.line===l.id).length;
          return row(l.name,l.km,count,'',selected?.line===l.id?'is-linked':'',count?'attention':'',href(l),pct(N.totals([l])));
        });
      }
      inventory.innerHTML=`<div class="network-cols">${labels.map(x=>'<span>'+x+'</span>').join('')}</div>`+rows.join('');
    }
    function showEventDetails(e){
      if(e.line===N.sample.id){U.go('diagnosis',{id:e.id,view:'summary'});return;}
      U.openDrawer(e.title,`<div class="kv"><span class="k">管辖线路</span><b>${lineFor(e).name}</b><span class="k">位置</span><span>${e.site} · ${D.kmText(e.km)}</span><span class="k">影响设备</span><b>${e.affected} 台</b><span class="k">处置状态</span><b>${e.status}</b></div><div class="sec-t">诊断记录</div><p>${e.summary}</p>`);
    }
    function drawInspector(){
      if(!selected){inspector.innerHTML='<div class="network-clear">'+U.icon('check',20)+' 当前线路暂无待处置事件</div>';return;}
      const e=selected, critical=e.level==='严重';
      const stage=/现场|复核/.test(e.status)?2:1;
      const others=events.filter(item=>item.id!==e.id);
      inspector.innerHTML=`<article class="net-incident">
        <div class="net-incident-head"><span class="net-level ${critical?'critical':''}">${e.level}</span><strong>${e.title}</strong></div>
        <dl><dt>所属线路</dt><dd>${lineFor(e).name}</dd><dt>位置</dt><dd>${e.site.includes(D.kmText(e.km))?e.site:e.site+' · '+D.kmText(e.km)}</dd><dt>影响设备</dt><dd>${e.affected} 台</dd><dt>发生时间</dt><dd>${e.time}</dd></dl>
        <ol class="net-progress" aria-label="当前状态：${e.status}">${['异常发现','关联分析','现场确认'].map((s,i)=>`<li class="${i<stage?'done':i===stage?'current':''}"><i>${i<stage?'✓':''}</i>${s}</li>`).join('')}</ol>
        <button type="button" class="net-detail" data-action="detail">查看诊断详情 ›</button></article>
        <div class="net-other">${others.slice(0,2).map(item=>`<button type="button" data-incident="${item.id}"><span class="dot ${item.level==='严重'?'critical':''}"></span>${item.title}<i>›</i></button>`).join('')}</div>
        ${others.length>2?`<button type="button" class="net-panel-foot" data-action="all-events">查看全部 ${events.length} 起事件 <span>›</span></button>`:''}`;
    }
    function chooseEvent(id){
      if(geographic){U.go('dashboard',{scope:'demo',event:id});return;}
      selected=events.find(e=>e.id===id)||selected;
      drawInventory();drawInspector();map.setEvent(selected,true);setBoards(true);setSide('right');
    }
    function showSection(i){
      const s=sections[i];if(!s)return;
      if(line===N.sample){location.hash=sectionHref(s);return;}
      const list=events.filter(e=>e.km>=s.from&&e.km<s.to);
      const body=U.openDrawer(line.name+' · '+s.name,`<div class="kv"><span class="k">管辖区间</span><b>${D.kmText(s.from)}—${D.kmText(s.to)}</b><span class="k">管辖里程</span><b>${s.to-s.from} km</b></div><div class="sec-t">待处置事件 · ${list.length} 起</div>${list.map(e=>`<button type="button" class="btn" data-id="${e.id}">${e.title} ›</button>`).join('')||'<p>当前区间暂无待处置事件</p>'}`);
      body.querySelectorAll('[data-id]').forEach(b=>b.onclick=()=>{U.closeDrawer();chooseEvent(b.dataset.id);});
    }
    function allEvents(){
      const body=U.openDrawer(scopeName+' · 待处置事件',events.map(e=>`<button class="evi net-drawer-item" data-id="${e.id}"><strong>${e.title}</strong><small>${lineFor(e).name} · ${D.kmText(e.km)} · ${e.status}</small></button>`).join('')||'<p>当前暂无待处置事件</p>');
      body.querySelectorAll('[data-id]').forEach(b=>b.onclick=()=>{U.closeDrawer();chooseEvent(b.dataset.id);});
    }
    const zoomValue=root.querySelector('.network-zoom');
    const zoomIn=root.querySelector('[data-action=zoom-in]'),zoomOut=root.querySelector('[data-action=zoom-out]');
    const onZoom=(zoom,atMin,atMax)=>{
      zoomValue.textContent=Math.round(zoom*100)+'%';
      zoomIn.disabled=atMax;zoomOut.disabled=atMin;
    };
    const host=root.querySelector('.network-map');
    const map=geographic?window.PublicRoadMap.mount(host,{
      onZoom,
      onReady(roads){publicRoads=roads;root.querySelector('.net-count').textContent=roads.length+' 条高速';drawInventory();},
      onSelect(ref){activeRef=ref;drawInventory();},
      onError(){loadFailed=true;drawInventory();}
    }):window.GroupTerrainMap.mount(host,line,events,chooseEvent,showSection,onZoom);
    if(!geographic) map.setEvent(selected,Boolean(params.event));
    drawInventory();drawInspector();
    const actions={
      retry:U.render,
      routes:()=>{if(geographic){location.hash=href();return;}tab='roads';drawInventory();setBoards(true);setSide('left');},
      devices:()=>{tab='devices';drawInventory();setBoards(true);setSide('left');},
      'all-events':allEvents,detail:()=>showEventDetails(selected),
      plans:()=>U.openDrawer(scopeName+' · 养护计划',plans.map(p=>`<div class="evi"><b>${p.title}</b><div class="src">${p.line.name} · ${p.site} · ${p.time}</div>${p.task?`<a href="${U.moduleHref('tasks',{id:p.task})}">查看任务 ›</a>`:''}</div>`).join('')),
      energy:()=>{
        if(line===N.sample){U.go('kpi',{metric:'energy'});return;}
        U.openDrawer(scopeName+' · 单位工况能耗',`<p>按各线路标准化交通量加权计算，单位为 kWh/千车·km。</p>${scope.map(l=>`<div class="evi"><b>${l.name}</b>　${N.energy([l]).at(-1).toFixed(2)}</div>`).join('')}`);
      },
      'zoom-in':()=>map.scale(1.25),'zoom-out':()=>map.scale(.8),reset:map.reset
    };
    root.addEventListener('click',e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.dataset.road){map.select(b.dataset.road);return;}
      if(b.dataset.base){
        streets=b.dataset.base==='streets';map.setStreets(streets);
        root.querySelectorAll('[data-base]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));return;
      }
      if(b.dataset.action){actions[b.dataset.action]();return;}
      if(b.dataset.tab){tab=b.dataset.tab;drawInventory();return;}
      if(b.dataset.side){setBoards(true);setSide(b.dataset.side);return;}
      if(b.dataset.incident){chooseEvent(b.dataset.incident);return;}
      if(b.hasAttribute('data-section')){showSection(+b.dataset.section);return;}
      if(b.dataset.category){
        const k=b.dataset.category;
        U.openDrawer(D.CATS[k].name+' · 线路分布',scope.map(l=>{
          const c=N.totals([l],k);
          return `<div class="evi"><b>${l.name}</b><div class="src">纳管 ${num(c.total)} 台 · 在线 ${num(c.online)} 台 · 在线率 ${pct(c)}</div>${l===N.sample?`<a href="${U.moduleHref('devices',{cat:k})}">查看示范段设备台账 ›</a>`:''}</div>`;
        }).join(''));
      }
    });
    return map.destroy;
  }
  window.GroupCockpit={render};
})();
