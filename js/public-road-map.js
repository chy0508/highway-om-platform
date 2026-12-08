(function () {
  'use strict';
  // Zhejiang relief is a georeferenced Web Mercator mosaic of zoom-8 Terrarium tiles.
  const reliefBounds = [[25.7998912, 115.3125], [33.1375512, 125.15625]];
  const dataUrl = 'assets/geography/zhejiang-motorways.geojson';
  function mount(host, callbacks) {
    const map = L.map(host, {
      zoomControl: false, attributionControl: false, renderer: L.svg(),
      zoomSnap: .25, minZoom: 3, maxZoom: 17,
      maxBounds: [[-85, -180], [85, 180]], maxBoundsViscosity: .9
    }).setView([29.45, 120.1], 7.5);
    map.createPane('relief').style.zIndex = 180;
    L.imageOverlay('assets/geography/world-relief.webp', [[-85.0511288, -180], [85.0511288, 180]],
      {pane: 'relief', interactive: false}).addTo(map);
    L.imageOverlay('assets/geography/zhejiang-relief.webp', reliefBounds, {pane: 'relief', interactive: false}).addTo(map);
    const streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, className: 'public-street-tiles'
    });
    const routes = new Map();
    const labels = L.layerGroup().addTo(map);
    const incidentMarkers = [];
    const bounds = L.latLngBounds([]);
    const abort = new AbortController();
    let active = '', baseZoom = map.getZoom(), destroyed = false, warned = false;
    const resize = new ResizeObserver(() => {
      if (destroyed) return;
      map.invalidateSize();
      if (bounds.isValid()) map.fitBounds(active ? routes.get(active).layer.getBounds() : bounds, framing());
    });
    resize.observe(host);
    function framing() {
      const full = host.getBoundingClientRect(), frame = callbacks.frame();
      return {paddingTopLeft: [Math.max(0,frame.left-full.left)+10,Math.max(0,frame.top-full.top)+24],
        paddingBottomRight: [Math.max(0,full.right-frame.right)+10,Math.max(0,full.bottom-frame.bottom)+15], animate:false};
    }
    function style(ref) {
      const selected = ref === active;
      const accent = selected || (!active && ref === 'G60');
      return {color: accent ? '#48e6e1' : '#83c5ec', weight: accent ? 4.6 : 2.7,
        opacity: active && !selected ? .54 : .98, lineCap: 'round'};
    }
    function select(ref, fit = true) {
      if (ref && !routes.has(ref)) return;
      active = ref;
      for (const item of incidentMarkers) {
        if (!ref || item.ref === ref) item.marker.addTo(map);
        else item.marker.remove();
      }
      for (const [id, road] of routes) {
        road.layer.setStyle(style(id));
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
        const response = await fetch(dataUrl, {signal: abort.signal});
        if (!response.ok) throw new Error('road data');
        const data = await response.json();
        if (destroyed) return;
        for (const feature of data.features) {
          const info = feature.properties;
          const layer = L.geoJSON(feature, {interactive:false,style:{color:info.color,weight:3.5}}).addTo(map);
          L.geoJSON(feature, {style:{weight:12,opacity:0}})
            .addTo(map).on('click', () => select(info.ref));
          const title = info.ref + ' ' + info.name;
          const label = activateMarker(tag(info.label,title,false),title,()=>select(info.ref));
          label.getElement().style.setProperty('--route', info.color);
          routes.set(info.ref, {info, layer, label});
          bounds.extend(layer.getBounds());
          for (const event of callbacks.markers.filter(e => e.ref === info.ref)) {
            let nearest, best = Infinity;
            for (const line of feature.geometry.coordinates) for (const point of line) {
              const distance = ((point[0]-event.location[0])*.87)**2 + (point[1]-event.location[1])**2;
              if (distance < best) {best=distance; nearest=point;}
            }
            if (!nearest) continue;
            const description = '演示告警 · '+event.ref+' '+event.title;
            const marker = L.marker([nearest[1],nearest[0]], {
              icon:L.divIcon({className:'rg-incident-pin',iconSize:[13,13],iconAnchor:[6,6]}),
              title:description,alt:description,zIndexOffset:300
            });
            activateMarker(marker,description,()=>callbacks.onIncident(event));
            incidentMarkers.push({ref:event.ref,marker});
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
        if(shape && !destroyed) L.geoJSON(shape,{interactive:false,
          style:{color:'#b1d8c8',weight:1.2,opacity:.68,fill:false}}).addTo(map).bringToBack();
      }).catch(()=>{ /* Road data and the terrain are independently usable. */ });
    load();
    return {
      select, reset,
      scale: factor => map.setZoom(map.getZoom() + (factor > 1 ? .75 : -.75)),
      setStreets: enabled => enabled ? streets.addTo(map) : streets.remove(),
      destroy() {destroyed = true; abort.abort(); resize.disconnect(); map.remove();}
    };
  }
  window.PublicRoadMap = {mount};
})();
