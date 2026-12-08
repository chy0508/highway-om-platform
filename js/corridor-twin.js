(function(){
  'use strict';
  let engine,cleanup;
  function loadEngine(){
    if(window.Cesium)return Promise.resolve(window.Cesium);
    if(!engine){
      window.CESIUM_BASE_URL=new URL('vendor/cesium/',document.baseURI).href;
      if(!document.getElementById('corridor-widgets')){
        const css=document.createElement('link');css.id='corridor-widgets';css.rel='stylesheet';css.href='vendor/cesium/Widgets/widgets.css';document.head.append(css);
      }
      engine=new Promise((resolve,reject)=>{
        const s=document.createElement('script');s.src=window.CESIUM_BASE_URL+'Cesium.js';
        s.onload=()=>resolve(window.Cesium);
        s.onerror=()=>{engine=null;s.remove();reject(Error('三维引擎加载失败'));};
        document.head.append(s);
      });
    }
    return engine;
  }
  function render(el,params){
    const route=RegionalMetrics.corridors.find(r=>r.ref===params.corridor);
    el.innerHTML=`<section class="ct-stage" aria-label="${route.ref} 线路数字孪生"><div class="ct-view"></div>
      <header class="ct-head"><a href="${UI.moduleHref('dashboard')}">‹ 路网驾驶舱</a><span></span><b>${route.ref}　${route.name}</b><i>线路孪生</i></header>
      <nav class="ct-poses" aria-label="三维视角"><button data-view="network">线路全景</button><button data-view="site">桥隧工点</button><button data-view="detail">设备近景</button></nav>
      <aside class="ct-side" id="ct-list"><h3>沿线设备 <small>样例点位</small></h3><div class="ct-list"></div><div class="ct-info" aria-live="polite"></div></aside>
      <div class="ct-message" role="status">正在加载线路与三维工点…</div>
      <footer><span>公开线形 © OpenStreetMap 贡献者 · 地形 Terrain Tiles · 工点采用示例 BIM 模型</span><a href="${UI.moduleHref('gis',{display:'screen'})}">更多孪生场景 ›</a></footer></section>`;
    const root=el.firstElementChild,host=root.querySelector('.ct-view'),msg=root.querySelector('.ct-message');
    let dead=false,viewer,handler,fallbackMap,feature,devices,active,meta,C,frame,marker,models=[],view='site',loaded=false,failed=false;
    const networkPins=new Map();
    const buttons=root.querySelectorAll('[data-view]');
    function board(open){root.querySelector('aside').hidden=!open;UI.cockpitPanelState().lists=open;UI.syncBoardToggle();}
    board(UI.cockpitPanelState().lists??true);UI.bindBoardToggle(board,'ct-list');
    function stopViewer(){if(handler&&!handler.isDestroyed())handler.destroy();handler=null;if(viewer&&!viewer.isDestroyed())viewer.destroy();viewer=null;}
    cleanup=()=>{dead=true;stopViewer();fallbackMap?.remove();};
    function info(){
      if(!active)return;
      root.querySelector('.ct-list').innerHTML=devices.map(d=>`<button type="button" data-asset="${d.id}" aria-pressed="${d===active}">${UI.icon(d.glyph,16)}<span>${d.name}<small>${d.id}</small></span><i class="ct-${d.status}">${CorridorAssets.states[d.status]}</i></button>`).join('');
      const content=root.querySelector('.ct-info');
      content.innerHTML=`<h3>工点定位</h3><b>${active.id}</b><p>${active.point.map(v=>v.toFixed(5)+'°').join('，')}</p>${active.event?`<p>${UI.esc(active.event.title)} · ${UI.esc(active.event.status)}</p>`:''}`;
      buttons.forEach(b=>{b.setAttribute('aria-pressed',String(view===b.dataset.view));b.disabled=!loaded;});
    }
    function position(xyz){return C.Matrix4.multiplyByPoint(frame,C.Cartesian3.fromArray(xyz),new C.Cartesian3());}
    function updateFrame(){
      const origin=C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(...active.point,6));
      const rotation=C.Matrix4.fromRotationTranslation(C.Matrix3.fromRotationZ(active.heading));
      const center=meta.devices.find(d=>d.id===active.part).position;
      const offset=C.Matrix4.fromTranslation(new C.Cartesian3(-center[0],-center[1],0));
      frame=C.Matrix4.multiply(origin,C.Matrix4.multiply(rotation,offset,new C.Matrix4()),new C.Matrix4());
      const lightDirection=C.Matrix4.multiplyByPointAsVector(frame,new C.Cartesian3(.48,.42,-.83),new C.Cartesian3());
      viewer.scene.light.direction=C.Cartesian3.normalize(lightDirection,lightDirection);
      for(const m of models)m.modelMatrix=frame;
      if(marker)viewer.entities.remove(marker);
      marker=viewer.entities.add({id:active.id,position:position([center[0],center[1],center[2]+1]),
        point:{pixelSize:10,color:C.Color.fromCssColorString({online:'#42d7cd',alarm:'#ffb951',offline:'#ff737a'}[active.status]),outlineWidth:2,outlineColor:C.Color.WHITE,disableDepthTestDistance:Infinity},
        label:{text:active.name+' · '+CorridorAssets.states[active.status],font:'14px sans-serif',showBackground:true,
        backgroundColor:C.Color.fromCssColorString('#0c2337').withAlpha(.9),pixelOffset:new C.Cartesian2(0,-22),disableDepthTestDistance:Infinity}});
      return center;
    }
    function aim(eye,target){
      const to=position(target),from=position(eye);
      const dir=C.Cartesian3.normalize(C.Cartesian3.subtract(to,from,new C.Cartesian3()),new C.Cartesian3());
      const vertical=C.Ellipsoid.WGS84.geodeticSurfaceNormal(to,new C.Cartesian3());
      const right=C.Cartesian3.cross(dir,vertical,new C.Cartesian3());
      const up=C.Cartesian3.normalize(C.Cartesian3.cross(right,dir,new C.Cartesian3()),new C.Cartesian3());
      viewer.camera.setView({destination:from,orientation:{direction:dir,up}});
    }
    function setView(name){
      if(!loaded||!viewer)return;
      view=name;
      const center=updateFrame();
      if(name==='network'){
        const coordinates=feature.geometry.coordinates.flat(),xs=coordinates.map(p=>p[0]),ys=coordinates.map(p=>p[1]);
        viewer.camera.setView({destination:C.Rectangle.fromDegrees(Math.min(...xs)-.16,Math.min(...ys)-.13,Math.max(...xs)+.16,Math.max(...ys)+.13)});
      }else if(name==='detail'){
        const inside=active.kind==='lamp';
        aim([center[0]-(inside?7:16),center[1]-(inside?0:7),center[2]+(inside?-2:4)],center);
      }else aim([151,-61,61],[263,0,30]);
      marker.show=name!=='network';
      for(const pin of networkPins.keys())pin.show=name==='network';
      for(const line of viewer.entities.values)if(line.polyline)line.show=name==='network';
      viewer.scene.requestRender();info();root.dataset.view=name;
    }
    function selectAsset(id){
      active=devices.find(d=>d.id===id)||active;
      if(loaded)setView('detail');
      else{info();if(fallbackMap)fallbackMap.setView([active.point[1],active.point[0]],11);}
    }
    root.addEventListener('click',e=>{
      const btn=e.target.closest('button');if(!btn)return;
      if(btn.dataset.asset)selectAsset(btn.dataset.asset);
      else if(btn.dataset.view)setView(btn.dataset.view);
      else if(btn.hasAttribute('data-retry'))UI.render();
    });
    function fallback(){
      if(dead||failed)return;
      failed=true;loaded=false;stopViewer();host.replaceChildren();info();
      msg.hidden=false;msg.innerHTML='三维场景暂不可用 <button type="button" data-retry>重试</button>';
      if(!feature)return;
      fallbackMap=L.map(host,{attributionControl:false,zoomControl:false});
      L.imageOverlay('assets/geography/zhejiang-night.webp',[[25.7998912,115.3125],[33.1375512,125.15625]]).addTo(fallbackMap);
      const track=L.geoJSON(feature,{style:{color:'#50dfdf',weight:3}}).addTo(fallbackMap);
      for(const d of devices)L.circleMarker([d.point[1],d.point[0]],{radius:6,color:'#fff',weight:1,fillColor:d.status==='online'?'#41c7cb':'#ffae67',fillOpacity:1}).addTo(fallbackMap).on('click',()=>selectAsset(d.id));
      fallbackMap.fitBounds(track.getBounds(),{padding:[45,45]});
    }
    async function init(){
      try{
        const geo=await CorridorAssets.load();if(dead)return;
        feature=geo.features.find(f=>f.properties.ref===route.ref);devices=CorridorAssets.samples(feature).map(RegionalAssetLedger.twinState);
        active=devices.find(d=>d.id===params.asset)||devices.find(d=>d.event)||devices[0];info();
        [C,meta]=await Promise.all([loadEngine(),fetch('assets/3d/songlan-engineering.json').then(r=>{if(!r.ok)throw Error('模型索引读取失败');return r.json();})]);
        if(dead)return;
        viewer=new C.Viewer(host,{animation:false,timeline:false,baseLayerPicker:false,navigationHelpButton:false,geocoder:false,
          homeButton:false,sceneModePicker:false,fullscreenButton:false,infoBox:false,selectionIndicator:false,
          baseLayer:false,skyBox:false,scene3DOnly:true,requestRenderMode:true,maximumRenderTimeChange:Infinity,shouldAnimate:false});
        const scene=viewer.scene;
        viewer.resolutionScale=Math.min(1,1.5/devicePixelRatio);
        scene.globe.baseColor=C.Color.fromCssColorString('#112b43');scene.globe.enableLighting=false;scene.globe.showGroundAtmosphere=false;
        scene.highDynamicRange=false;scene.fog.enabled=false;scene.backgroundColor=C.Color.fromCssColorString('#a4bdcf');
        if(scene.skyAtmosphere)scene.skyAtmosphere.show=false;
        scene.light=new C.DirectionalLight({direction:new C.Cartesian3(-.3,.4,-.8),intensity:2.1});
        scene.renderError.addEventListener(()=>queueMicrotask(fallback));
        const imagery=C.SingleTileImageryProvider.fromUrl('assets/geography/zhejiang-globe.webp',{rectangle:C.Rectangle.fromDegrees(115.3125,25.7998912,125.15625,33.1375512)});
        imagery.then(p=>{if(!dead&&!failed){viewer.imageryLayers.addImageryProvider(p);scene.requestRender();}}).catch(()=>{});
        for(const line of feature.geometry.coordinates){
          viewer.entities.add({polyline:{positions:C.Cartesian3.fromDegreesArrayHeights(line.flatMap(p=>[p[0],p[1],80])),width:4,material:C.Color.AQUA,arcType:C.ArcType.NONE},show:false});
        }
        for(const asset of devices){
          const color={online:'#36dacb',alarm:'#ffc26a',offline:'#ff7285'}[asset.status];
          const pin=viewer.entities.add({show:false,position:C.Cartesian3.fromDegrees(...asset.point,90),
            point:{pixelSize:11,color:C.Color.fromCssColorString(color),outlineWidth:2,outlineColor:C.Color.WHITE,disableDepthTestDistance:Infinity},
            label:{text:asset.name,font:'13px sans-serif',showBackground:true,pixelOffset:new C.Cartesian2(0,-21),disableDepthTestDistance:Infinity}});
          networkPins.set(pin,asset);
        }
        updateFrame();
        const loadModel=async file=>{
          const model=await C.Model.fromGltfAsync({url:'assets/3d/'+file,modelMatrix:frame,forwardAxis:C.Axis.X});
          if(dead||failed){model.destroy();return;}
          models.push(scene.primitives.add(model));scene.requestRender();
        };
        await Promise.all(['songlan-engineering.glb','songlan-valley.glb'].map(loadModel));
        if(dead||failed)return;
        handler=new C.ScreenSpaceEventHandler(scene.canvas);
        handler.setInputAction(({position:p})=>{
          const pick=scene.pick(p)?.id,asset=networkPins.get(pick);
          if(asset)selectAsset(asset.id);else if(pick===marker)setView('detail');
        },C.ScreenSpaceEventType.LEFT_CLICK);
        loaded=true;setView(params.asset?'detail':'site');msg.hidden=true;
      }catch(err){if(!dead)console.warn('线路孪生',err);fallback();}
    }
    init();
  }
  window.CorridorTwin={render,close(){cleanup?.();cleanup=null;}};
})();
