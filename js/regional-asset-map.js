(function(){
  'use strict';
  const {counts,names}=RegionalAssetLedger,esc=UI.esc;
  const filters={all:'全部状态',fault:'仅看故障',...names};
  const num=n=>n.toLocaleString('zh-CN');
  const group=(rows,key)=>{
    const out=new Map();
    for(const r of rows){const k=r[key];if(!out.has(k))out.set(k,[]);out.get(k).push(r);}
    return out;
  };
  function mount(map,features,ledger,host){
    const routes=new Map(features.map(f=>[f.properties.ref,f.properties]));
    const pins=L.layerGroup().addTo(map);
    const leaders=L.layerGroup().addTo(map);
    let ref='',site='',cat='',filter='all',rows=[],placed=[],frame,disposed=false;
    function describe(){
      return [ref||'全网',site&&ledger.sites.get(site).name,cat&&DB.CATS[cat].name].filter(Boolean).join(' / ');
    }
    function sync(){
      rows=Array.from(ledger.byId.values()).filter(r=>(!ref||r.ref===ref)&&(!site||r.site===site)&&(!cat||r.cat===cat)&&
        (filter==='all'||(filter==='fault'?r.status!=='online':r.status===filter)));
      host.changed({scope:describe(),total:rows.length,filter,up:Boolean(ref)});
      renderPins();
    }
    function fit(items,maxZoom){
      if(!items.length)return;
      const b=L.latLngBounds(items.map(r=>[r.point[1],r.point[0]]));
      map.fitBounds(b,{...host.framing(),maxZoom,animate:false});
    }
    function chooseSite(id){
      site=id;cat='';sync();fit(rows,13);
    }
    function setFilter(mode){
      if(!Object.hasOwn(filters,mode))return;
      filter=mode;sync();
    }
    function back(){
      if(cat){cat='';sync();fit(rows,13);}
      else if(site){host.select(ref);}
      else host.reset();
    }
    function marker(point,html,action,compact=false,road=''){
      const node=document.createElement('div');
      node.className=compact?'ra-pinbody ra-small':'ra-pinbody';node.innerHTML=html;
      if(road)node.style.setProperty('--road-ink',PublicRoadMap.inks[road]);
      L.DomEvent.disableClickPropagation(node);
      node.querySelector('button').onclick=action;
      const latlng=[point[1],point[0]];
      L.marker(latlng,{icon:L.divIcon({className:'ra-pin',html:node,iconSize:[0,0]}),keyboard:false,riseOnHover:true}).addTo(pins);
      placed.push({node,latlng,road});
    }
    function cluster(point,title,items,action,road){
      const s=counts(items),risk=s.fault;
      const titleHtml=road?`<a class="ra-road-tag" href="${CorridorAssets.href(road)}" title="进入${esc(title)}线路孪生"><strong>${esc(road)}</strong> ${esc(routes.get(road).name)} ↗</a>`:`<span>${esc(title)}</span>`;
      marker(point,`${titleHtml}<button type="button" aria-label="展开${esc(title)}，${s.total}台设备，${risk}台故障"><b>${num(s.total)}<small> 台</small></b><em class="${risk?'ra-risk':''}">${risk?'故障 '+num(risk):'正常'}</em> ›</button>`,action,false,road);
    }
    function arrange(){
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        if(disposed)return;
        const occupied=[];
        leaders.clearLayers();
        const view=host.frame(),container=map.getContainer().getBoundingClientRect();
        const left=view.left-container.left,right=view.right-container.left;
        const top=view.top-container.top,bottom=view.bottom-container.top;
        for(const {node,latlng,road} of placed){
          const p=map.latLngToContainerPoint(latlng),w=node.offsetWidth,h=node.offsetHeight;
          const callout=road && view.width>=480;
          const side=p.x<(left+right)/2?-1:1;
          const dx=side*(w/2+Math.min(view.width*.047,60));
          const options=callout?[[dx,-h*.65],[dx,h*.65],[-dx,-h*.65],[-dx,h*.65],[dx,-h*1.8],[-dx,h*1.8],[0,0]]:
            [[0,0],[0,-h-4],[0,h+4],[-w*.64,0],[w*.64,0],[-w*.6,h],[w*.6,h],[0,-h*2],[0,h*2]];
          let best=Infinity,choice;
          for(const [x,y] of options){
            const rect=[p.x+x-w/2-2,p.y+y-h/2-2,p.x+x+w/2+2,p.y+y+h/2+2];
            const overflow=callout?w*(Math.max(0,top-rect[1])+Math.max(0,rect[3]-bottom))+h*(Math.max(0,left-rect[0])+Math.max(0,rect[2]-right)):0;
            const area=occupied.reduce((n,a)=>n+Math.max(0,Math.min(a[2],rect[2])-Math.max(a[0],rect[0]))*Math.max(0,Math.min(a[3],rect[3])-Math.max(a[1],rect[1])),overflow);
            if(area<best){best=area;choice={x,y,rect};}
            if(!area)break;
          }
          node.style.marginLeft=choice.x+'px';node.style.marginTop=choice.y+'px';occupied.push(choice.rect);
          if(callout && choice.x){
            const ink=PublicRoadMap.inks[road],edge=choice.x-Math.sign(choice.x)*w/2;
            const elbow=map.containerPointToLatLng(p.add([edge*.55,choice.y]));
            const end=map.containerPointToLatLng(p.add([edge,choice.y]));
            L.polyline([latlng,elbow,end],{interactive:false,color:ink,opacity:.8,weight:1.3}).addTo(leaders);
            L.circleMarker(latlng,{interactive:false,radius:6,color:ink,weight:1,fillColor:ink,fillOpacity:.18}).addTo(leaders);
            L.circleMarker(latlng,{interactive:false,radius:2.5,stroke:false,fillColor:'#edfffc',fillOpacity:1}).addTo(leaders);
          }
        }
      });
    }
    function renderPins(){
      pins.clearLayers();placed=[];
      if(!site){
        const groups=group(rows,ref?'site':'ref');
        for(const [key,items] of groups){
          if(!ref){
            const r=routes.get(key);
            cluster(r.label,key+' '+r.name,items,()=>host.select(key),key);
          }else{
            const s=ledger.sites.get(key);
            cluster(s.point,s.name,items,()=>{chooseSite(key);browse();});
          }
        }
      }else{
        const cells=new Map(),zoom=map.getZoom(),bounds=map.getBounds().pad(.15);
        for(const d of rows){
          const ll=[d.point[1],d.point[0]];if(!bounds.contains(ll))continue;
          const p=map.project(ll,zoom),key=Math.floor(p.x/68)+','+Math.floor(p.y/68);
          if(!cells.has(key))cells.set(key,[]);cells.get(key).push(d);
        }
        for(const items of cells.values()){
          const d=items[0],point=d.point;
          if(items.length===1){
            marker(point,`<button class="ra-single ${d.status}" type="button" aria-label="${esc(d.id)} ${esc(d.name)} ${names[d.status]}" title="${esc(d.name)} · ${names[d.status]}">${UI.icon(DB.CATS[d.cat].icon,16)}</button>`,()=>assetDetail(d,()=>browse()),true);
          }else{
            const n=items.filter(r=>r.status!=='online').length;
            marker(point,`<button type="button" class="ra-cell ${n?'ra-risk':''}" title="展开附近 ${items.length} 台设备">${num(items.length)} <small>台</small>${n?`<em>故障 ${n}</em>`:''}</button>`,()=>{
              const z=map.getZoom();fit(items,17);
              if(map.getZoom()<=z||items.length<=12)deviceList(items,'相邻设备',()=>browse());
            },true);
          }
        }
      }
      arrange();
    }
    function move(){if(site)renderPins();else arrange();}
    map.on('moveend',move);
    function drawer(title,body){return UI.openDrawer(esc(title),`<div class="ra-drawer">${body}</div>`);}
    function bar(summary){
      return `<div class="ra-totals"><div><b>${num(summary.total)}</b>${filter==='all'?'设备总数':'筛选后设备'}</div><div><b>${num(summary.alarm)}</b>在线告警</div><div><b>${num(summary.offline)}</b>离线</div></div>`;
    }
    function browse(){
      if(cat){deviceList(rows,DB.CATS[cat].name,()=>{cat='';sync();browse();});return;}
      const level=!ref?'ref':!site?'site':'cat';
      const entries=[...group(rows,level)].map(([id,list])=>({id,s:counts(list)})).sort((a,b)=>b.s.fault-a.s.fault||b.s.total-a.s.total);
      const titleFor=id=>level==='ref'?id+' '+routes.get(id).name:level==='site'?ledger.sites.get(id).name:DB.CATS[id].name;
      const pane=drawer('设备分布与故障',`<header><span>${esc(describe())}</span>${ref?'<button data-up>‹ 上一级</button>':''}</header>
        <label>状态范围 <select data-filter>${Object.entries(filters).map(([v,n])=>`<option value="${v}" ${filter===v?'selected':''}>${n}</option>`).join('')}</select></label>
        ${bar(counts(rows))}<h3>${{ref:'按线路',site:'按管养段',cat:'按设备专业'}[level]}查看</h3>
        <div class="ra-rows">${entries.map(({id,s})=>`<button data-id="${esc(id)}"><span>${esc(titleFor(id))}</span><b>${num(s.total)} 台</b><em>故障 ${num(s.fault)}</em> ›</button>`).join('')||'<p>当前范围没有符合条件的设备。</p>'}</div>
        <footer><button data-feed>数据来源与状态接入 ›</button></footer>`);
      pane.querySelector('[data-up]')?.addEventListener('click',()=>{back();browse();});
      pane.querySelector('[data-filter]').onchange=e=>{setFilter(e.target.value);browse();};
      pane.querySelector('[data-feed]').onclick=feed;
      pane.querySelectorAll('[data-id]').forEach(b=>b.onclick=()=>{
        const id=b.dataset.id;
        if(level==='ref')host.select(id);
        else if(level==='site')chooseSite(id);
        else{cat=id;sync();}
        browse();
      });
    }
    function deviceList(items,title,goBack,page=0,query=''){
      const pane=drawer(title,`<header><span>${esc(describe())} · ${filters[filter]}</span><button data-back>‹ 上一级</button></header>
        <input type="search" aria-label="搜索范围内的设备" placeholder="搜索设备编号或名称"><p class="ra-result" aria-live="polite"></p><div class="ra-items"></div>
        <footer><button data-prev>上一页</button><span class="ra-page"></span><button data-next>下一页</button></footer>`);
      const sorted=items.slice().sort((a,b)=>(a.status==='online')-(b.status==='online')||a.id.localeCompare(b.id));
      pane.querySelector('input').value=query;
      function update(){
        const matches=sorted.filter(d=>!query||[d.id,d.name].some(x=>x.toLowerCase().includes(query)));
        const pages=Math.max(1,Math.ceil(matches.length/12));
        pane.querySelector('.ra-result').textContent=`${num(matches.length)} 台设备 · 故障设备优先`;
        const list=pane.querySelector('.ra-items');
        list.innerHTML=matches.slice(page*12,page*12+12).map(d=>`<button data-device="${esc(d.id)}"><span>${esc(d.name)}<small>${esc(d.id)}</small></span><i class="ra-${d.status}">${names[d.status]}</i> ›</button>`).join('')||'<p>没有匹配的设备。</p>';
        pane.querySelector('.ra-page').textContent=`${page+1} / ${pages}`;
        pane.querySelector('[data-prev]').disabled=page===0;pane.querySelector('[data-next]').disabled=page+1>=pages;
        list.querySelectorAll('button').forEach(b=>b.onclick=()=>{const d=ledger.byId.get(b.dataset.device);fit([d],16);assetDetail(d,()=>deviceList(items,title,goBack,page,query));});
      }
      pane.querySelector('[data-back]').onclick=goBack;
      pane.querySelector('input').oninput=e=>{page=0;query=e.target.value.trim().toLowerCase();update();};
      pane.querySelector('[data-prev]').onclick=()=>{page--;update();};
      pane.querySelector('[data-next]').onclick=()=>{page++;update();};update();
    }
    function assetDetail(d,goBack){
      const source=ledger.sources.get(d.source),faults=ledger.details(d);
      const values=[['设备编号',d.id],['所属线路',d.ref+' '+routes.get(d.ref).name],['管养段',ledger.sites.get(d.site).name],['设备专业',DB.CATS[d.cat].name],
        ['点位',d.native?d.native.place+' '+d.native.kmText:d.point.map(n=>n.toFixed(5)+'°').join('，')],['数据来源',d.source+' '+(source?.name||'')],
        ['资产来源',d.origin],['状态来源',d.report?'导入状态快照':'内置演示记录'],['状态快照',d.report?DB.fmtTime(new Date(d.report.time),'full'):DB.fmtTime(DB.NOW,'full')],
        ...(d.native?[['台账最近通信',DB.fmtTime(d.native.lastComm,'full')]]:[])];
      const relatedOrders=MaintenanceOrders.cases.filter(c=>c.id===d.event?.record || (!d.report && c.event && d.events?.some(e=>e.id===c.event)));
      const pane=drawer(d.name,`<header><i class="ra-${d.status}">${names[d.status]}</i><button data-back>‹ 返回设备分布</button></header>
        <h3>当前故障 · ${faults.length}</h3>${faults.map(f=>`<article><strong>${esc(f.title)}</strong> ${esc(f.level||'')}<p>${esc(f.description||'来源未提供说明')}</p><small>${[f.time,f.progress,f.id].filter(Boolean).map(esc).join(' · ')}</small></article>`).join('')||'<p>当前无活动故障。</p>'}
        ${!d.report && d.events?.length?`<h3>关联处置事件</h3>${d.events.map(e=>`<article><strong>${esc(e.name)}</strong><p>${esc(e.summary)}</p><small>${esc(e.id)} · ${esc(e.status)}</small></article>`).join('')}`:''}
        ${relatedOrders.map(c=>`<a class="btn" href="${MaintenanceWorkspace.detailLink(c.id)}">跟踪处置 · ${MaintenanceOrders.stages[MaintenanceWorkspace.stage(c.id)]} ›</a>`).join('')}
        <dl>${values.map(([k,v])=>`<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
        ${d.native?'<button data-native>查看原始设备档案 ›</button>':''}${d.twin?`<a class="btn" href="${CorridorAssets.href(d.ref,d.id)}">查看三维工点 ›</a>`:''}`);
      pane.querySelector('[data-back]').onclick=goBack;
      if(d.native)pane.querySelector('[data-native]').onclick=()=>UI.openDevice(d.id);
    }
    function feed(){
      const groups=group(ledger.byId.values(),'source');
      const pane=drawer('数据来源与状态接入',`<header><span>当前标签页 · 原型演示</span><button data-back>‹ 返回分布</button></header>
        <div class="ra-rows">${[...groups].map(([id,a])=>`<p>${esc(ledger.sources.get(id)?.name||id)} <b>${num(a.length)} 台</b></p>`).join('')}</div>
        <h3>导入设备状态快照</h3><p>按设备编号和数据源更新，同一设备只采用较新的上报。样例包含已有设备更新和新设备登记。首次使用新来源时需填写 sourceName。更新保留在本标签页内。</p>
        <button data-sample>下载 JSON 样例</button><label>导入 JSON 文件 <input type="file" accept=".json,application/json"></label><p role="status"></p>`);
      pane.querySelector('[data-back]').onclick=browse;
      pane.querySelector('[data-sample]').onclick=()=>{
        const reportedAt=new Date().toISOString();
        const sample=[{id:'CAM-01',source:'DS-01',status:'offline',reportedAt,faults:[{title:'视频心跳中断',description:'连续三个周期未收到心跳。',progress:'现场核实'}]},
          {id:'EXT-COM-001',name:'现场接入交换机',source:'DS-02',status:'online',reportedAt,ref:'G60',site:'G60-S1',cat:'comm',point:ledger.sites.get('G60-S1').point}];
        const blob=URL.createObjectURL(new Blob([JSON.stringify(sample,null,2)],{type:'application/json'}));
        const a=document.createElement('a');a.href=blob;a.download='设备状态快照样例.json';a.click();setTimeout(()=>URL.revokeObjectURL(blob),1000);
      };
      pane.querySelector('input').onchange=async e=>{
        const input=e.target,file=input.files[0];if(!file)return;
        try{
          const json=JSON.parse(await file.text());if(disposed)return;
          const result=ledger.ingest(json);sync();host.updated();
          feed();document.querySelector('#drawer .ra-drawer [role=status]').textContent=`已更新 ${result.changed} 台，跳过 ${result.skipped} 条重复或较早上报。`;
        }catch(err){pane.querySelector('[role=status]').textContent=err.message;}finally{input.value='';}
      };
    }
    return {scope(id){ref=id;site='';cat='';sync();},setFilter,browse,back,feed,
      selection:()=>({site,cat,filter}),
      restore(value){
        site=ledger.sites.get(value.site)?.ref===ref?value.site:'';
        cat=site && Object.hasOwn(DB.CATS,value.cat)?value.cat:'';
        setFilter(value.filter);
      },
      refitSite(){if(!site||!rows.length)return false;fit(rows,13);return true;},
      destroy(){disposed=true;cancelAnimationFrame(frame);map.off('moveend',move);pins.remove();leaders.remove();}};
  }
  window.RegionalAssetMap={mount};
})();
