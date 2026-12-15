(function () {
  'use strict';
  const M=MaintenanceOrders, U=UI, esc=U.esc;
  const key='highway.maintenance.v1';
  const endpoint=new URL('api/maintenance',document.baseURI);
  let state=M.initial(), source='', loading, stopView;
  const titles={group:'集团事件跟踪',region:'区域运维工作台',field:'现场作业'};
  const pageFor={group:'supervision',region:'operations',field:'field'};
  const labels={dispatch:'派给班组',accept:'接单',feedback:'记录进展',submit:'提交验收',approve:'验收通过',return:'退回补充'};
  const date=value=>value?new Date(value).toLocaleString('zh-CN',{hour12:false,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'待区域确认';
  function apply(snapshot,mode){
    if(!snapshot || M.cases.some(c=>!snapshot[c.id] || !Number.isInteger(snapshot[c.id].revision)))throw Error('工单数据不完整');
    const changed=source!==mode || M.cases.some(c=>snapshot[c.id].revision>state[c.id].revision);
    if(!changed)return;
    const next={...snapshot};
    if(source===mode)for(const c of M.cases)if(state[c.id].revision>next[c.id].revision)next[c.id]=state[c.id];
    source=mode;state=next;window.dispatchEvent(new Event('maintenance-change'));
  }
  function readLocal(){return JSON.parse(localStorage.getItem(key)||'null') || M.initial();}
  async function refresh(){
    if(loading)return loading;
    loading=(async()=>{
      if(source==='local'){apply(readLocal(),'local');return;}
      const response=await fetch(endpoint,{cache:'no-store'});
      if(source!=='server' && (response.status===404 || response.status===405 || (response.ok && response.headers.get('content-type')?.includes('text/html')))){
        apply(readLocal(),'local');return;
      }
      if(!response.ok)throw Error('共享服务暂时不可用');
      apply((await response.json()).orders,'server');
    })().finally(()=>{loading=null;});
    return loading;
  }
  async function save(input){
    await refresh();
    if(source==='server'){
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
      const result=await response.json();
      if(!response.ok){await refresh();throw Error(result.error||'未能保存');}
      apply(result.orders,'server');return;
    }
    const write=()=>{
      const next=readLocal();
      next[input.id]=M.update(input.id,next[input.id],input);
      try{localStorage.setItem(key,JSON.stringify(next));}catch{throw Error('此浏览器存储空间不足，记录未保存');}
      apply(next,'local');
    };
    if(navigator.locks)await navigator.locks.request(key,write);else write();
  }
  window.addEventListener('storage',ev=>{if(ev.key===key && source==='local')refresh().catch(()=>{});});
  function link(role,params={}){return U.moduleHref(pageFor[role],params);}
  function twin(c,context){return U.moduleHref('gis',{display:'screen',corridor:c.ref,mode:c.mode,scene:c.scene,focus:c.focus,...context});}
  function detailLink(id){return link('group',{id});}
  function active(ref){return M.cases.filter(c=>(!ref||c.ref===ref)&&state[c.id].stage!=='closed');}
  async function photoData(file){
    if(!file)return '';
    if(!file.type.startsWith('image/') || file.size>20*1024*1024)throw Error('请选择 20 MB 以内的现场照片');
    const bitmap=await createImageBitmap(file);
    try{
      const ratio=Math.min(1,840/Math.max(bitmap.width,bitmap.height));
      const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
      return canvas.toDataURL('image/jpeg',.65);
    }finally{bitmap.close();}
  }
  function render(el,params,role){
    const regional=role!=='group';
    const center=Object.hasOwn(M.centers,params.center)?params.center:'west';
    const unit=M.centers[center], scopes=regional?unit.roads:RegionalMetrics.corridors.map(r=>r.ref);
    const ref=scopes.includes(params.ref)?params.ref:'';
    const all=M.cases.filter(c=>scopes.includes(c.ref)&&(!ref||c.ref===ref));
    const selected=all.find(c=>c.id===params.id);
    const scopeParams={...(regional?{center}:{}),...(ref?{ref}:{})};
    const status=params.tab==='closed'?'closed':'open';
    const listParams={...scopeParams,tab:status};
    let displayed='', editingRevision;
    const routeName=id=>RegionalMetrics.corridors.find(r=>r.ref===id)?.name||id;
    const routeSelect='<select aria-label="选择线路" data-filter="ref"><option value="">全部线路</option>'+scopes.map(id=>'<option value="'+id+'" '+(id===ref?'selected':'')+'>'+id+' '+routeName(id)+'</option>').join('')+'</select>';
    const unitSelect='<select aria-label="选择运营中心" data-filter="center">'+Object.entries(M.centers).map(([id,v])=>'<option value="'+id+'" '+(id===center?'selected':'')+'>'+v.name+'</option>').join('')+'</select>';
    function list(){
      const owned=all.filter(c=>role!=='field'||state[c.id].crew===unit.crew);
      const rows=owned.filter(c=>(state[c.id].stage==='closed')===(status==='closed'));
      const numbers=role==='group'?[['关注事件',owned.filter(c=>state[c.id].stage!=='closed').length],['涉及线路',new Set(owned.filter(c=>state[c.id].stage!=='closed').map(c=>c.ref)).size],['已恢复',owned.filter(c=>state[c.id].stage==='closed').length]]:
        (role==='region'?['open','assigned','active','review']:['assigned','active','review']).map(s=>[M.stages[s],owned.filter(c=>state[c.id].stage===s).length]);
      return '<div class="mw-stats">'+numbers.map(([s,n])=>'<div><span>'+s+'</span><strong>'+n+'</strong></div>').join('')+'</div>'+
        '<div class="mw-tabs">'+[['open','进行中'],['closed','已恢复']].map(([k,n])=>'<a aria-current="'+(status===k?'page':'false')+'" href="'+link(role,{...scopeParams,tab:k})+'">'+n+'</a>').join('')+'</div>'+
        '<div class="mw-list">'+(rows.map(c=>{
          const o=state[c.id];
          return '<a class="mw-row" href="'+link(role,{...listParams,id:c.id})+'"><div><small>'+c.ref+' '+routeName(c.ref)+' · '+M.centers[M.centerOf(c.ref)].name+'</small><h3>'+esc(c.title)+'</h3><p>'+esc(c.impact)+'</p></div><div><span class="mw-stage" data-stage="'+o.stage+'">'+M.stages[o.stage]+'</span><small>'+date(o.history.at(-1).time)+' ›</small></div></a>';
        }).join('')||'<p class="mw-empty">当前范围没有'+(status==='closed'?'已恢复事件':'待处理事项')+'。</p>')+'</div>';
    }
    function detail(c){
      const o=state[c.id], actions=Object.entries(M.actions).filter(([,a])=>a[0]===role && a[1]===o.stage);
      const context={order:c.id,desk:role,...(regional?{center}:{}),...(ref?{ref}:{}),tab:status};
      const timeline=o.history.map(h=>'<li><b>'+esc(h.label)+'</b><time>'+esc(date(h.time))+'</time><p>'+esc(h.actor)+' · '+esc(h.note)+'</p>'+(h.photo?'<img src="'+esc(h.photo)+'" alt="现场反馈照片" loading="lazy">':'')+'</li>').reverse().join('');
      return '<a class="mw-back" href="'+link(role,listParams)+'">‹ 返回列表</a><div class="mw-detail"><article><small>'+c.ref+' '+routeName(c.ref)+' · '+esc(c.place)+'</small><h2>'+esc(c.title)+'</h2><span class="mw-stage" data-stage="'+o.stage+'">'+M.stages[o.stage]+'</span><p>'+esc(c.impact)+'</p><dl>'+
        [['责任单位',M.centers[M.centerOf(c.ref)].name],['处理班组',o.crew||'待派工'],['设备编号',c.device],['工单编号','WO-'+c.id.slice(-3)],['预计恢复',date(o.eta)],...(o.stage==='closed'?[['验收时间',date(o.history.at(-1).time)]]:[])].map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>'+
        '<div class="mw-links"><a href="'+twin(c,context)+'">'+(c.mode==='room'?'查看机房孪生':'定位隧道设备')+' ↗</a><a href="'+U.moduleHref('gis',{display:'screen',corridor:c.ref,mode:'macro',...context})+'">路线全景 ↗</a></div></article>'+
        '<article><h3>处置记录</h3><ol class="mw-history">'+timeline+'</ol></article></div>'+
        (actions.length?'<form class="mw-form"><h3>'+ (role==='region'?'区域处置':'现场反馈')+'</h3>'+
          (o.stage==='open'?'<label>处理班组<strong>'+unit.crew+'</strong></label><label>预计恢复时间<input required type="datetime-local" name="eta"></label>':'')+
          '<label>处理记录<textarea name="note" maxlength="400" placeholder="'+(o.stage==='review'?'填写验收意见':'填写检查结果或进展')+'"></textarea></label>'+
          (role==='field'&&o.stage==='active'?'<label>现场照片<input type="file" accept="image/*" name="photo"></label>':'')+
          '<div class="mw-links">'+actions.map(([key])=>'<button type="submit" value="'+key+'">'+labels[key]+'</button>').join('')+'</div></form>':'');
    }
    function draw(){
      if(selected){
        const version=source+':'+state[selected.id].revision;
        if(displayed===version)return;
        displayed=version;editingRevision=state[selected.id].revision;
      }
      const available=selected && (role!=='field'||state[selected.id].crew===unit.crew);
      el.innerHTML='<section class="mw-work"><header class="mw-title"><div><small>'+ (role==='group'?'集团监管':role==='field'?unit.crew:unit.name)+'</small><h1>'+titles[role]+'</h1></div><div class="mw-filters">'+(regional?unitSelect:'')+routeSelect+'</div></header>'+
        (params.id&&!available?'<p class="mw-empty">当前范围没有该工单。 <a href="'+link(role,listParams)+'">返回列表</a></p>':available?detail(selected):list())+
        '<footer>'+ (source==='server'?'共享运维记录':source==='local'?'本机演练 · 记录保存在当前浏览器':'正在读取运维记录')+'</footer></section>';
      el.querySelectorAll('[data-filter]').forEach(s=>s.onchange=()=>{const p=s.dataset.filter==='center'?{center:s.value}:{...scopeParams,ref:s.value};location.hash=link(role,p);});
      const form=el.querySelector('form');
      if(form && !source)for(const control of form.elements)control.disabled=true;
      if(form)form.onsubmit=async ev=>{
        ev.preventDefault();const action=ev.submitter.value, revision=editingRevision;
        const note=form.elements.note.value.trim(),eta=form.elements.eta?.value;
        const controls=Array.from(form.elements);controls.forEach(control=>control.disabled=true);
        try{
          const photo=await photoData(form.elements.photo?.files[0]);
          await save({id:selected.id,revision,role,center,action,note,eta:eta?new Date(eta).toISOString():'',photo});
          U.toast('工单已更新','ok');
        }catch(err){U.toast(esc(err.message),'warn');}
        finally{controls.forEach(control=>control.disabled=false);}
      };
    }
    let alive=true;
    function sync(){refresh().catch(()=>{if(alive)el.querySelector('footer').textContent='运维记录暂时无法同步，请检查连接';});}
    draw();window.addEventListener('maintenance-change',draw);window.addEventListener('focus',sync);
    const timer=setInterval(sync,15000);sync();
    stopView=()=>{alive=false;clearInterval(timer);window.removeEventListener('maintenance-change',draw);window.removeEventListener('focus',sync);};
  }
  for(const [role,page] of Object.entries(pageFor))Pages[page]={title:titles[role],render:(el,p)=>render(el,p,role),destroy:()=>stopView?.()};
  window.MaintenanceWorkspace={refresh,active,detailLink,stage:id=>state[id]?.stage,link};
})();
