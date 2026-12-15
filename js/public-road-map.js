(function () {
  'use strict';
  // Zhejiang relief is a georeferenced Web Mercator mosaic of zoom-8 Terrarium tiles.
  const reliefBounds = [[25.7998912, 115.3125], [33.1375512, 125.15625]];
  const inks = {G60:'#65edcd',G25:'#81c3ff',G15:'#50dcf6',G56:'#b8a9ff',G1512:'#b0df98',G92:'#849fff'};
  function mount(host, callbacks) {
    const map = L.map(host, {
      zoomControl: false, attributionControl: false, renderer: L.svg(),
      zoomSnap: .25, minZoom: 3, maxZoom: 17,
      maxBounds: [[-85, -180], [85, 180]], maxBoundsViscosity: .9
    }).setView([29.45, 120.1], 7.5);
    map.createPane('relief').style.zIndex = 180;
    L.imageOverlay('assets/geography/world-relief.webp', [[-85.0511288, -180], [85.0511288, 180]],
      {pane: 'relief', interactive: false}).addTo(map);
    L.imageOverlay('assets/geography/zhejiang-atlas.webp', reliefBounds, {pane: 'relief', interactive: false}).addTo(map);
    const scaleBar=L.control.scale({metric:true,imperial:false,maxWidth:78}).addTo(map);
    callbacks.scaleContainer.append(scaleBar.getContainer());
    const graticule=[];
    for(let lon=116;lon<=125;lon++)graticule.push([[26,lon],[33,lon]]);
    for(let lat=26;lat<=33;lat++)graticule.push([[lat,116],[lat,125]]);
    L.polyline(graticule,{pane:'relief',interactive:false,weight:1,color:'#afd6e2',opacity:.10,dashArray:'2 5'}).addTo(map);
    map.createPane('networkContext').style.zIndex = 350;
    map.createPane('routeGlow').style.zIndex = 380;
    map.createPane('routeHit').style.zIndex = 410;
    const streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, className: 'public-street-tiles'
    });
    const routes = new Map();
    const labels = L.layerGroup().addTo(map);
    let explorer;
    const bounds = L.latLngBounds([]);
    const abort = new AbortController();
    let active = '', baseZoom = map.getZoom(), destroyed = false, warned = false;
    const resize = new ResizeObserver(() => {
      if (destroyed) return;
      map.invalidateSize();
      if(explorer?.refitSite())return;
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
    function select(ref, fit = true) {
      if (ref && !routes.has(ref)) return;
      active = ref;
      explorer?.scope(ref);
      for (const [id, road] of routes) {
        road.layer.setStyle(style(id));
        road.glow.setStyle({opacity:active && id!==active ? .035 : .19});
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
    }
    function cityLabel(point, text) {
      const name = document.createElement('span');
      name.textContent = text;
      return L.marker([point[1], point[0]], {
        icon: L.divIcon({className:'public-city',html:name,iconSize:[0,0]}),
        interactive:false,keyboard:false,title:text,alt:text,zIndexOffset:-1000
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
          routes.set(info.ref, {info, layer, glow});
          bounds.extend(layer.getBounds());
        }
        for (const [name, point] of Object.entries(data.cities)) cityLabel(point,name);
        const ledger=RegionalAssetLedger.build(data);
        explorer=RegionalAssetMap.mount(map,data.features,ledger,{
          framing,select,reset,frame:callbacks.frame,changed:callbacks.onMapScope,updated:()=>callbacks.onInventory(ledger)
        });
        callbacks.onReady(data.features.map(f => f.properties),ledger,explorer);
        reset();
        const saved=callbacks.previousView;
        if(saved){
          select(saved.ref,false);
          explorer.restore(saved.selection);
          map.setView(saved.center,saved.zoom,{animate:false});
        }
      } catch (error) {
        if (!destroyed){console.error(error);callbacks.onError();}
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
      view:()=>explorer?{ref:active,center:map.getCenter(),zoom:map.getZoom(),selection:explorer.selection()}:null,
      scale: factor => map.setZoom(map.getZoom() + (factor > 1 ? .75 : -.75)),
      setStreets: enabled => enabled ? streets.addTo(map) : streets.remove(),
      destroy() {destroyed = true; explorer?.destroy(); abort.abort(); resize.disconnect(); map.remove();}
    };
  }
  window.PublicRoadMap = {mount, inks};
})();
