(function () {
  'use strict';
  // Zhejiang relief is a georeferenced Web Mercator mosaic of zoom-8 Terrarium tiles.
  const reliefBounds = [[25.7998912, 115.3125], [33.1375512, 125.15625]];
  const dataUrl = 'assets/geography/zhejiang-motorways.geojson';
  function mount(host, callbacks) {
    const map = L.map(host, {
      zoomControl: false, attributionControl: false, renderer: L.canvas({tolerance: 5}),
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
    const bounds = L.latLngBounds([]);
    const abort = new AbortController();
    let active = '', baseZoom = map.getZoom(), destroyed = false, warned = false;
    const resize = new ResizeObserver(() => map.invalidateSize());
    resize.observe(host);
    function framing() {
      const root = host.closest('.network-cockpit');
      const wide = root.clientWidth > 760 && root.dataset.boards === 'on';
      const rail = wide ? (root.querySelector('.network-left').offsetWidth + 22) : 0;
      const usableRail = Math.min(rail, host.clientWidth * .26);
      return {paddingTopLeft: [usableRail + 15, wide ? 96 : 15],
        paddingBottomRight: [usableRail + 15, wide ? 80 : 20], animate: false};
    }
    function style(ref) {
      const selected = ref === active;
      return {color: routes.get(ref).info.color,
        weight: selected ? 5 : 3.5, opacity: active && !selected ? .38 : 1, lineCap: 'round'};
    }
    function select(ref, fit = true) {
      if (ref && !routes.has(ref)) return;
      active = ref;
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
          const layer = L.geoJSON(feature, {style: {color: info.color, weight: 3.5, opacity: 1}})
            .addTo(map).on('click', () => select(info.ref));
          const label = tag(info.label, info.ref, false).on('click', () => select(info.ref));
          label.getElement().style.setProperty('--route', info.color);
          label.getElement().setAttribute('aria-label', info.ref + ' ' + info.name);
          routes.set(info.ref, {info, layer, label});
          bounds.extend(layer.getBounds());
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
