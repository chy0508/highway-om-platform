(function () {
  'use strict';
  const D = window.DB, U = window.UI;
  const localNames = {
    cam:'摄像机', vms:'情报板', fan:'射流风机', light:'照明设备', power:'供配电与检测', racks:'机柜与柜内设备'
  };
  const colors = {cam:'#5fa4ff', vms:'#65d6a1', fan:'#47cadd', light:'#f8c65c', power:'#ec9d65', racks:'#ad9ef8'};
  function entry(kind, code, name, detail, status, node) {
    return {kind, code, name, detail, status, node};
  }
  function deviceRow(d) { return entry('device', d.code, d.name, d.kmText, d.status); }

  function inventory(twin) {
    const mode = twin.mode;
    const layers = new Map();
    function group(key, name, color) {
      if (!layers.has(key)) layers.set(key, {key, name, color, rows:[]});
      return layers.get(key).rows;
    }
    if (mode === 'macro' || twin.fallbackEl) {
      const devices = mode === 'macro' ? D.devices : Array.from(twin.fallbackEl.querySelectorAll('[data-asset]'), b => D.byCode[b.dataset.asset]).filter(Boolean);
      for (const [cat, meta] of Object.entries(D.CATS)) {
        const rows = devices.filter(d => d.cat === cat && !twin.boreLayout?.byCode.has(d.code)).map(deviceRow);
        if (rows.length) group(cat, meta.name, meta.color).push(...rows);
      }
      if (mode === 'macro') {
        group('events', '未恢复重大事件', '#f16772').push(...D.events.filter(D.isOpenMajor).map(e => entry('event', e.id, e.name, D.kmText(e.km))));
        group('tasks', '现场检测任务', '#ac86fd').push(...D.tasks.map(t => entry('task', t.id, t.type, D.kmText(t.km))));
      }
    } else {
      for (const [key, root] of Object.entries(twin.equipGroups)) {
        const cat = D.CATS[key.replace(/^asset-/, '')];
        const name = mode === 'room' ? ({cam:'动环与监控', fan:'精密空调', power:'供配电与网络'}[key] || localNames[key]) : (mode === 'tunnel' && TunnelLayout.layerNames[key]) || localNames[key];
        const rows = group(key, cat && key.startsWith('asset-') ? cat.name + '点位' : name, colors[key] || cat?.color);
        if (mode === 'room') {
          const model = twin.roomModel;
          if (key === 'racks') {
            for (const rack of model.racks) {
              rows.push(entry('room-rack', rack.id, '机柜 ' + rack.id, rack.slots.length ? rack.slots.length + ' 台设备' : '空柜'));
              for (const slot of rack.slots) rows.push(entry('room-server', slot.device.code, slot.device.name, rack.id + ' · U' + slot.start, slot.layoutOnly ? null : slot.device.status));
            }
          } else {
            for (const [code, node] of model.equipment) {
              if (node.parent === root) rows.push(entry(node.userData.kind || 'device', code, node.name, '', D.byCode[code]?.status, node));
            }
            if (key === 'cam') for (const c of model.cameras.values()) rows.push(entry('room-camera', c.code, c.name));
          }
        } else {
          const seen = new Set();
          root.traverse(node => {
            const {kind, code, name} = node.userData;
            if (!kind || !code || seen.has(code) || twin.boreLayout?.byCode.has(code)) return;
            seen.add(code);
            const dev = kind === 'device' && D.byCode[code];
            rows.push(entry(kind, code, name, dev?.kmText, dev?.status, node));
          });
        }
      }
    }
    if (twin.boreLayout) {
      for (const record of twin.boreLayout.records) {
        group(record.group, TunnelLayout.layerNames[record.group] || localNames[record.group], colors[record.group]).push(record);
      }
    }
    return [...layers.values()].filter(layer => layer.rows.length);
  }

  function mount(host, layers, {isVisible, toggle, locate}) {
    const lists = [];
    const filter = document.createElement('input');
    filter.type = 'search'; filter.className = 'gis-layer-search';
    filter.placeholder = '查找名称或编码'; filter.setAttribute('aria-label', '筛选图层清单');
    const empty = document.createElement('p');
    empty.className = 'gis-layer-empty'; empty.textContent = '没有匹配的设备或记录'; empty.hidden = true;
    host.replaceChildren(filter);
    let selected;
    for (const layer of layers) {
      const section = document.createElement('section');
      section.className = 'gis-layer';
      section.innerHTML = '<div class="gis-layer-head"><button type="button" class="gis-layer-expand" aria-expanded="false"><i></i><span>' + U.esc(layer.name) + '</span><small></small></button><button type="button" class="switch" role="switch" aria-label="' + U.esc(layer.name) + '" data-layer="' + U.esc(layer.key) + '"></button></div><div class="gis-layer-rows" hidden></div>';
      section.style.setProperty('--layer-color', layer.color || '#6bcad7');
      const [expand, sw] = section.querySelectorAll('button');
      const body = section.lastElementChild, count = expand.querySelector('small');
      const id = 'gis-layer-' + layer.key;
      body.id = id; expand.setAttribute('aria-controls', id);
      sw.classList.toggle('on', isVisible(layer.key));
      sw.setAttribute('aria-checked', String(isVisible(layer.key)));
      sw.onclick = () => toggle(layer.key, !isVisible(layer.key));
      let matches = layer.rows, limit = 32, open = false, beforeSearch;
      function draw() {
        count.textContent = String(matches.length);
        expand.setAttribute('aria-expanded', String(open));
        body.hidden = !open;
        if (!open) { body.replaceChildren(); return; }
        body.innerHTML = matches.slice(0, limit).map((row, index) => {
          const status = D.STATUS[row.status];
          return '<button type="button" class="gis-device-row" data-status="' + U.esc(row.status || '') + '" data-row="' + index + '" data-focus="' + U.esc(row.code) + '" aria-pressed="' + (row === selected) + '"><span>' + U.esc(row.name || row.code) + '</span><small>' + U.esc([row.code, row.detail, status?.name].filter(Boolean).join(' · ')) + '</small></button>';
        }).join('') + (matches.length > limit ? '<button type="button" class="gis-layer-more">显示更多（余 ' + (matches.length-limit) + '）</button>' : matches.length ? '' : '<p class="gis-layer-empty">暂无记录</p>');
      }
      expand.onclick = () => { open = !open; draw(); };
      body.onclick = event => {
        const b = event.target.closest('button');
        if (!b) return;
        if (b.classList.contains('gis-layer-more')) { limit += 32; draw(); return; }
        const row = matches[Number(b.dataset.row)];
        if (!isVisible(layer.key)) toggle(layer.key, true);
        host.querySelector('[data-row][aria-pressed="true"]')?.setAttribute('aria-pressed','false');
        selected = row; b.setAttribute('aria-pressed', 'true'); locate(row);
      };
      lists.push(query => {
        matches = layer.rows.filter(r => !query || [r.code,r.name,r.detail,r.segment,D.STATUS[r.status]?.name].join(' ').toLowerCase().includes(query));
        if (query) { beforeSearch ??= open; open = true; }
        else if (beforeSearch !== undefined) { open = beforeSearch; beforeSearch = undefined; }
        section.hidden = Boolean(query && !matches.length);
        limit = 32; draw();
        return !section.hidden;
      });
      draw(); host.append(section);
    }
    host.append(empty);
    filter.oninput = () => {
      const query = filter.value.trim().toLowerCase();
      empty.hidden = lists.map(update => update(query)).some(Boolean);
    };
  }
  window.TwinLayers = {inventory, mount};
})();
