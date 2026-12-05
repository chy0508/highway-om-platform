/* 路线、风险区间与标记使用同一里程坐标，缩放和平移同时作用于地形与图层。 */
(function () {
  'use strict';
  const N = window.GroupNetwork, U = window.UI;
  const ns='http://www.w3.org/2000/svg';
  const junctions=[[669,475],[912,432],[808,678],[957,610]];
  // The regional terrain extends beyond the managed network's initial camera frame.
  const extent={x:-640,y:-360,width:2880,height:1620};
  const maxZoom=4;
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  const valleyRoad='M200 695 C258 681 275 645 335 627 S424 578 468 582 S535 555 585 541 S642 536 685 517 S733 485 778 477 S852 483 896 459 S955 425 1005 424 S1074 390 1120 373 S1202 347 1236 312 S1304 298 1385 235';
  function mount(host, line, events, onEvent, onSection, onZoom) {
    const visible=line ? [line] : N.lines;
    const valley=line===N.sample, drawn=valley?[line]:N.lines;
    const shape=l=>valley?valleyRoad:l.path;
    let home, box, zoom=1, minZoom, center;
    host.innerHTML=`<svg class="network-atlas" role="group" tabindex="0" aria-label="集团高速路网交互地图，滚轮缩放，拖动平移，触屏可双指缩放" preserveAspectRatio="xMidYMid slice">
      <defs><filter id="atlas-glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3"/></filter></defs>
      <image href="assets/${valley?'qingling-valley':'group-terrain'}.webp" x="${extent.x}" y="${extent.y}" width="${extent.width}" height="${extent.height}" preserveAspectRatio="none"/>
      <rect x="${extent.x}" y="${extent.y}" width="${extent.width}" height="${extent.height}" fill="#041624" opacity=".42"/>
      <g class="atlas-roads">${drawn.map(l=>`<g class="atlas-line${line&&line!==l?' subdued':''}" data-road="${l.id}">
        <path class="road-aura" d="${shape(l)}"/><path class="road-bed" d="${shape(l)}"/>
        <path class="road-edge" d="${shape(l)}"/><path class="road-mid" d="${shape(l)}"/>
        <a href="${U.moduleHref('dashboard',{line:l.id})}" aria-label="查看${l.name}"><path class="road-hit" d="${shape(l)}"/></a></g>`).join('')}</g>
      <g class="atlas-risk"></g>
      <g class="atlas-junctions">${valley?'':junctions.map(([x,y])=>`<circle cx="${x}" cy="${y}" r="4"/>`).join('')}</g>
      <g class="atlas-labels"></g><g class="atlas-sites"></g><g class="atlas-events"></g>
      </svg>`;
    const svg=host.querySelector('svg');
    const paths=new Map(drawn.map(l=>[l.id,svg.querySelector('[data-road="'+l.id+'"] .road-bed')]));
    const risks=svg.querySelector('.atlas-risk'), sites=svg.querySelector('.atlas-sites');
    const labels=svg.querySelector('.atlas-labels'), markers=svg.querySelector('.atlas-events');
    const point=(l,km)=>{const p=paths.get(l.id);return p.getPointAtLength(p.getTotalLength()*Math.min(1,Math.max(0,km/l.km)));};
    // Keep route labels and the selected event legible at every zoom level.
    function tag(l,x,y,text) {
      const width=text.length*14+24;
      return `<a class="atlas-tag" href="${U.moduleHref('dashboard',{line:l.id})}" aria-label="查看${text}" transform="translate(${x} ${y})"><rect x="${-width/2}" y="-13" width="${width}" height="26" rx="5"/><text text-anchor="middle" y="5">${text}</text></a>`;
    }
    labels.innerHTML=line?'':visible.map(l=>tag(l,...l.label,l.name)).join('');
    if(valley){
      const facilities=[
        ...window.DB.TUNNELS.map(t=>({km:(t.start+t.end)/2,name:t.name,kind:'tunnel',href:U.moduleHref('gis',{mode:'tunnel',scene:t.id})})),
        ...window.DB.TOLLS.map(t=>({km:t.km,name:t.name,kind:'toll',href:U.moduleHref('devices',{cat:'toll',q:t.name})}))
      ];
      sites.innerHTML=facilities.map(s=>{
        const p=point(line,s.km), tunnel=s.kind==='tunnel', y=tunnel?27:-24;
        const glyph=tunnel
          ? '<path fill="#637b87" d="M-12 2v-5a12 12 0 0 1 24 0v5l5-4v-5a12 12 0 0 0-24 0z"/><path fill="#c4d1d2" d="M-12 2v-5a12 12 0 0 1 24 0v5h-5v-5a7 7 0 0 0-14 0v5z"/><path fill="#192d3b" d="M-7 2v-5a7 7 0 0 1 14 0v5z"/>'
          : '<path d="M-10 2v-8m20 8v-8" stroke="#c9d8d8" stroke-width="3"/><path fill="#8cbfc5" stroke="#224b5d" d="M-15 -6l5-6h24l-3 6z"/>';
        return `<a class="atlas-facility" href="${s.href}" aria-label="查看${s.name}" transform="translate(${p.x} ${p.y})">${glyph}<text y="${y}" text-anchor="middle">${s.name}</text></a>`;
      }).join('');
    }else if(line){
      const sections=N.sections(line);
      sites.innerHTML=sections.map((s,i)=>{
        const km=(s.from+s.to)/2, p=point(line,km);
        return `<g class="atlas-site" tabindex="0" role="button" aria-label="查看${s.name}" data-section="${i}" transform="translate(${p.x} ${p.y})"><circle r="8"/><circle class="site-core" r="3"/><text y="24" text-anchor="middle">${s.name}</text></g>`;
      }).join('');
      sites.addEventListener('click',e=>{const t=e.target.closest('[data-section]');if(t) onSection(+t.dataset.section);});
    }
    function setEvent(active, reveal=false) {
      const represented = line ? events : visible.map(l=>events.find(e=>e.id===active?.id&&e.line===l.id)||events.find(e=>e.line===l.id)).filter(Boolean);
      risks.replaceChildren();
      for(const e of represented){
        const l=N.lines.find(item=>item.id===e.line), f=e.km/l.km;
        const half=valley ? .014 : l===N.sample ? .055 : .018;
        const start=Math.max(0,f-half), end=Math.min(1,f+half);
        const path=document.createElementNS(ns,'path');
        path.setAttribute('d',shape(l));path.setAttribute('pathLength','1');
        path.setAttribute('stroke-dasharray',`0 ${start} ${end-start} 1`);
        path.setAttribute('class',e.level==='严重'?'critical':'warning');
        risks.appendChild(path);
      }
      const pins=represented.filter(e=>e.id!==active?.id);
      if(active)pins.push(active);
      markers.innerHTML=pins.map(e=>{
        const l=N.lines.find(item=>item.id===e.line), p=point(l,e.km);
        const selected=e===active;
        const caption=e.id==='EV-1123-01'?'4 台摄像机离线':e.title;
        const title=e.id==='EV-1123-01'?'青岭隧道北洞':e.line===N.sample.id?l.name:e.site;
        const width=Math.max(title.length,caption.length)*14+40;
        return `<g class="atlas-pin ${e.level==='严重'?'critical':'warning'} ${selected?'chosen':''}" role="button" tabindex="0" aria-label="${U.esc(e.title)}" data-event="${e.id}" transform="translate(${p.x} ${p.y})">
          <circle class="pin-halo" r="${selected?13:8}"/><circle class="pin-core" r="${selected?5:3}"/>
          ${selected?`<path class="pin-stem"/><g class="pin-card" data-width="${width}">
            <rect width="${width}" height="50" rx="6"/><path class="warning-icon" d="M16 15 L23 28 H9 Z M16 19v4m0 2v1"/>
            <text class="pin-site" x="30" y="21">${U.esc(title)}</text><text x="30" y="39">${U.esc(caption)}</text></g>`:''}
          </g>`;
      }).join('');
      if(reveal&&active&&box){
        const p=point(N.lines.find(l=>l.id===active.line),active.km);
        if(p.x<box.x+box.w*.1||p.x>box.x+box.w*.9||p.y<box.y+box.h*.18||p.y>box.y+box.h*.88){
          center={x:p.x,y:p.y};position();
        }
      }
      sizeMarkers();
    }
    markers.addEventListener('click',e=>{const t=e.target.closest('[data-event]');if(t)onEvent(t.dataset.event);});
    svg.addEventListener('keydown',e=>{
      const t=e.target.closest('[role=button]');
      if(t&&['Enter',' '].includes(e.key)){e.preventDefault();t.dispatchEvent(new MouseEvent('click',{bubbles:true}));}
    });
    function sizeMarkers(){
      if(!box||!host.clientWidth)return;
      const factor=(box.w/host.clientWidth)*Math.min(1.2,Math.max(.83,host.clientWidth/1500));
      for(const item of svg.querySelectorAll('.atlas-tag,.atlas-site,.atlas-pin,.atlas-facility')){
        const at=item.transform.baseVal.getItem(0).matrix;
        item.setAttribute('transform',`translate(${at.e} ${at.f}) scale(${factor})`);
      }
      const pin=markers.querySelector('.chosen');
      if(!pin)return;
      const p=pin.transform.baseVal.getItem(0).matrix;
      const offscreen=p.e<box.x||p.e>box.x+box.w||p.f<box.y||p.f>box.y+box.h;
      pin.style.visibility=offscreen?'hidden':'';
      if(offscreen)return;
      const card=pin.querySelector('.pin-card'), width=Number(card.dataset.width);
      const left=(box.x-p.e)/factor+8, right=(box.x+box.w-p.e)/factor-8;
      const x=Math.max(left,Math.min(right-width,-width*.5-16));
      const above=p.f-box.y>115*factor;
      const y=above?-104:34;
      card.setAttribute('transform',`translate(${x} ${y})`);
      const linkX=Math.max(x+12,Math.min(x+width-12,-16));
      pin.querySelector('.pin-stem').setAttribute('d',`M0 ${above?-4:4} L${linkX} ${above?y+50:y}`);
    }
    function position(){
      const w=home.width/zoom, h=w*host.clientHeight/(host.clientWidth||1);
      center.x=clamp(center.x,extent.x+w/2,extent.x+extent.width-w/2);
      center.y=clamp(center.y,extent.y+h/2,extent.y+extent.height-h/2);
      box={x:center.x-w/2,y:center.y-h/2,w,h};
      svg.setAttribute('viewBox',[box.x,box.y,w,h].join(' '));
      sizeMarkers();
    }
    function resize(){
      if(!host.clientWidth||!host.clientHeight)return;
      const ratio=host.clientWidth/host.clientHeight;
      const fit=Math.min(1600,900*ratio);
      home={x:800,y:450,width:fit};
      if(line&&!valley){
        const bounds=paths.get(line.id).getBBox();
        home={x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2,
          width:Math.min(fit,Math.max(bounds.width*1.8,(bounds.height+160)*ratio,640))};
      }
      minZoom=home.width/Math.min(extent.width,extent.height*ratio);
      zoom=clamp(zoom,minZoom,maxZoom);
      center??={x:home.x,y:home.y};
      updateView();
    }
    function updateView(){
      position();
      onZoom(zoom,zoom<=minZoom+1e-6,zoom>=maxZoom-1e-6);
    }
    function reset(){
      center={x:home.x,y:home.y};zoom=1;updateView();
    }
    function scale(multiplier, from, to=from){
      const rect=svg.getBoundingClientRect();
      const anchor=from||{x:rect.left+rect.width/2,y:rect.top+rect.height/2};
      const target=to||anchor;
      const pixelSize=box.w/rect.width;
      const x=box.x+(anchor.x-rect.left)*pixelSize;
      const y=box.y+(anchor.y-rect.top)*pixelSize;
      const next=clamp(zoom*multiplier,minZoom,maxZoom);
      const nextPixelSize=pixelSize*zoom/next;
      center={x:x-(target.x-rect.left-rect.width/2)*nextPixelSize,
              y:y-(target.y-rect.top-rect.height/2)*nextPixelSize};
      zoom=next;updateView();
    }
    svg.addEventListener('wheel',e=>{
      e.preventDefault();
      const unit=e.deltaMode===1?16:e.deltaMode===2?host.clientHeight:1;
      const delta=clamp(e.deltaY*unit,-300,300);
      if(delta)scale(Math.exp(-delta*.002),{x:e.clientX,y:e.clientY});
    },{passive:false});
    const pointers=new Map();
    let gesturing=false;
    const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
    const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
    svg.addEventListener('dragstart',e=>e.preventDefault());
    svg.addEventListener('pointerdown',e=>{
      if(e.button!==0)return;
      if(!pointers.size)gesturing=false;
      const point={x:e.clientX,y:e.clientY};
      pointers.set(e.pointerId,point);
      if(pointers.size>1)gesturing=true;
      // Capture on the original target so a stationary tap still activates its link.
      e.target.setPointerCapture(e.pointerId);
    });
    svg.addEventListener('pointermove',e=>{
      const before=pointers.get(e.pointerId);
      if(!before)return;
      const after={x:e.clientX,y:e.clientY};
      if(!gesturing&&distance(before,after)<5)return;
      gesturing=true;
      pointers.set(e.pointerId,after);
      if(pointers.size===1){
        scale(1,before,after);
      }else if(pointers.size===2){
        const other=Array.from(pointers.values()).find(p=>p!==after);
        const oldGap=distance(before,other),newGap=distance(after,other);
        if(oldGap>1&&newGap>1)scale(newGap/oldGap,midpoint(before,other),midpoint(after,other));
      }
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture']){
      svg.addEventListener(type,e=>pointers.delete(e.pointerId));
    }
    svg.addEventListener('click',e=>{
      if(gesturing&&e.detail!==0){e.preventDefault();e.stopImmediatePropagation();}
    },true);
    svg.addEventListener('keydown',e=>{
      if(e.target!==svg)return;
      const step=box.w/host.clientWidth*64;
      switch(e.key){
        case '+':case '=':scale(1.25);break;
        case '-':scale(.8);break;
        case 'Home':reset();break;
        case 'ArrowLeft':center.x-=step;position();break;
        case 'ArrowRight':center.x+=step;position();break;
        case 'ArrowUp':center.y-=step;position();break;
        case 'ArrowDown':center.y+=step;position();break;
        default:return;
      }
      e.preventDefault();
    });
    const observer=new ResizeObserver(resize);observer.observe(host);resize();
    return {setEvent,reset,scale,destroy:()=>observer.disconnect()};
  }
  window.GroupTerrainMap={mount};
})();
