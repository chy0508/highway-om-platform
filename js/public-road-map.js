(function () {
  'use strict';
  // Zhejiang relief is a georeferenced Web Mercator mosaic of zoom-8 Terrarium tiles.
  const reliefBounds = [[25.7998912, 115.3125], [33.1375512, 125.15625]];
  const inks = {G60:'#49ebdc',G25:'#80cafc',G15:'#48c5fc',G56:'#a99dfa',G1512:'#8bdfbc',G92:'#77a6ff'};
  function mount(host, callbacks) {
    const map = L.map(host, {
      zoomControl: false, attributionControl: false, renderer: L.svg(),
      zoomSnap: .25, minZoom: 3, maxZoom: 17,
      maxBounds: [[-85, -180], [85, 180]], maxBoundsViscosity: .9
    }).setView([29.45, 120.1], 7.5);
    map.createPane('relief').style.zIndex = 180;
    L.imageOverlay('assets/geography/world-relief.webp', [[-85.0511288, -180], [85.0511288, 180]],
      {pane: 'relief', interactive: false}).addTo(map);
    L.imageOverlay('assets/geography/zhejiang-night.webp', reliefBounds, {pane: 'relief', interactive: false}).addTo(map);
    map.createPane('networkContext').style.zIndex = 350;
    map.createPane('routeGlow').style.zIndex = 380;
    map.createPane('routeHit').style.zIndex = 410;
    const streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, className: 'public-street-tiles'
    });
    const routes = new Map();
    const labels = L.layerGroup().addTo(map);
    const devices = [], visibleStates = new Set(Object.keys(CorridorAssets.states));
    const bounds = L.latLngBounds([]);
    const abort = new AbortController();
    let active = '', baseZoom = map.getZoom(), destroyed = false, warned = false;
    const resize = new ResizeObserver(() => {
      if (destroyed) return;
      map.invalidateSize();
      if (bounds.isValid()) map.fitBounds(active ? routes.get(active).layer.getBounds() : bounds, framing());
    });
    resize.observe(host);
    if(callbacks.frameElement)resize.observe(callbacks.frameElement);
    function framing() {
      const full = host.getBoundingClientRect(), frame = callbacks.frame();
      return {paddingTopLeft: [Math.max(0,frame.left-full.left)+10,Math.max(0,frame.top-full.top)+24],
        paddingBottomRight: [Math.max(0,full.right-frame.right)+10,Math.max(0,full.bottom-frame.bottom)+15], animate:false};
    }
    function style(ref) {
      const selected = ref === active;
      return {color: inks[ref], weight: selected ? 4.1 : 2.5,
        opacity: active && !selected ? .32 : .98, lineCap: 'round'};
    }
    function syncDevices(){
      for(const {asset,marker} of devices){
        if((!active || active===asset.ref) && visibleStates.has(asset.status)) marker.addTo(map);
        else marker.remove();
      }
    }
    function select(ref, fit = true) {
      if (ref && !routes.has(ref)) return;
      active = ref;
      syncDevices();
      for (const [id, road] of routes) {
        road.layer.setStyle(style(id));
        road.glow.setStyle({opacity:active && id!==active ? .04 : .16});
        road.label.getElement()?.classList.toggle('selected', id === active);
        road.label.setZIndexOffset(id === active ? 100 : 0);
      }
      if (ref) {
        const road = routes.get(ref);
        road.layer.bringToFront();
        if (fit) map.fitBounds(road.layer.getBounds(), {...framing(), maxZoom: 12});
      }
      callbacks.onSelect(ref);
    }
    function reset() {
      if (!bounds.isValid()) return;
      select('', false);
      map.fitBounds(bounds, framing());
      baseZoom = map.getZoom();
      zoomChanged();
    }
    function zoomChanged() {
      const zoom = map.getZoom();
      callbacks.onZoom(2 ** (zoom - baseZoom), zoom <= map.getMinZoom(), zoom >= map.getMaxZoom());
      arrangeLabels();
    }
    function arrangeLabels(){
      const occupied=devices.filter(d=>map.hasLayer(d.marker)).map(d=>{
        const p=map.latLngToContainerPoint(d.marker.getLatLng());
        return [p.x-11,p.y-11,p.x+11,p.y+11];
      });
      for(const {label} of routes.values()){
        const span=label.getElement()?.firstElementChild;if(!span)continue;
        const p=map.latLngToContainerPoint(label.getLatLng()),w=span.offsetWidth/2,h=span.offsetHeight;
        const offsets=[[0,6],[0,-h-6],[w+10,-h/2],[-w-10,-h/2],[w/2,19],[-w/2,-h-19]];
        let best=Infinity,placement,rect;
        for(const [x,y] of offsets){
          const b=[p.x+x-w,p.y+y,p.x+x+w,p.y+y+h];
          const overlap=occupied.reduce((n,a)=>n+Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1])),0);
          if(overlap<best){best=overlap;placement=[x,y];rect=b;}
          if(!overlap)break;
        }
        span.style.transform='translate(calc(-50% + '+placement[0]+'px), '+placement[1]+'px)';
        occupied.push(rect);
      }
    }
    function activateMarker(marker, name, action) {
      function bindKeys() {
        const el=marker.getElement();
        el.setAttribute('aria-label',name);
        el.onkeydown=e=>{
          if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();action();}
        };
      }
      marker.on('click',action).on('add',bindKeys);
      if(marker.getElement())bindKeys();
      return marker;
    }
    function tag(point, text, city) {
      const name = document.createElement('span');
      name.textContent = text;
      return L.marker([point[1], point[0]], {
        icon: L.divIcon({className: city ? 'public-city' : 'public-shield', html: name, iconSize: [0, 0]}),
        interactive: !city, keyboard: !city, title: text, alt: text,
        zIndexOffset: city ? -1000 : 0
      }).addTo(labels);
    }
    async function load() {
      try {
        const data = await CorridorAssets.load();
        if (destroyed) return;
        for (const feature of data.features) {
          const info = feature.properties;
          const layer = L.geoJSON(feature, {interactive:false,style:{color:info.color,weight:3.5}}).addTo(map);
          const glow=L.geoJSON(feature,{pane:'routeGlow',interactive:false,style:{color:inks[info.ref],weight:9,opacity:.16}}).addTo(map);
          L.geoJSON(feature, {pane:'routeHit',style:{weight:12,opacity:0}})
            .addTo(map).on('click', () => callbacks.onOpen(info.ref));
          const title = info.ref + ' ' + info.name;
          const label = activateMarker(tag(info.label,title,false),title+' · 进入线路孪生',()=>callbacks.onOpen(info.ref));
          label.getElement().style.setProperty('--route', inks[info.ref]);
          routes.set(info.ref, {info, layer, label, glow});
          bounds.extend(layer.getBounds());
          for (const asset of CorridorAssets.samples(feature)){
            const description=[asset.ref,asset.name,CorridorAssets.states[asset.status]].join(' · ');
            const marker=L.marker([asset.point[1],asset.point[0]],{
              icon:L.divIcon({className:'rg-device rg-'+asset.status,html:UI.icon(asset.glyph,14),iconSize:[21,21],iconAnchor:[10,10]}),
              title:description,alt:description,zIndexOffset:asset.status==='online'?80:240
            });
            activateMarker(marker,description,()=>callbacks.onAsset(asset));
            devices.push({asset,marker});
          }
        }
        for (const [name, point] of Object.entries(data.cities)) tag(point, name, true);
        callbacks.onReady(data.features.map(f => f.properties));
        reset();
      } catch (error) {
        if (!destroyed) callbacks.onError();
      }
    }
    streets.on('tileerror', () => {
      if (!warned && map.hasLayer(streets)) {
        warned = true;
        UI.toast('部分在线街道底图未加载，仍可查看本地地形与高速线路');
      }
    });
    map.on('zoomend', zoomChanged);
    fetch('assets/geography/zhejiang-outline.geojson',{signal:abort.signal})
      .then(r => r.ok ? r.json() : null).then(shape => {
        if(shape && !destroyed) L.geoJSON(shape,{pane:'networkContext',interactive:false,
          style:{color:'#5da5d5',weight:1.2,opacity:.7,fill:false}}).addTo(map);
      }).catch(()=>{ /* Road data and the terrain are independently usable. */ });
    fetch('assets/geography/zhejiang-context.geojson',{signal:abort.signal}).then(r=>r.ok?r.json():null).then(g=>{
      if(g && !destroyed)L.geoJSON(g,{pane:'networkContext',interactive:false,style:f=>f.properties.kind==='coast'?
        {color:'#3981b6',weight:1,opacity:.6}:{color:'#79aad7',weight:.9,opacity:.32}}).addTo(map);
    }).catch(()=>{});
    load();
    return {
      select, reset,
      toggleState(state){if(visibleStates.has(state))visibleStates.delete(state);else visibleStates.add(state);syncDevices();arrangeLabels();return visibleStates.has(state);},
      scale: factor => map.setZoom(map.getZoom() + (factor > 1 ? .75 : -.75)),
      setStreets: enabled => enabled ? streets.addTo(map) : streets.remove(),
      destroy() {destroyed = true; abort.abort(); resize.disconnect(); map.remove();}
    };
  }
  window.PublicRoadMap = {mount};
})();
