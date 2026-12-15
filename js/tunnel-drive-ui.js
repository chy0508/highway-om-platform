/* Controls for the metre-scale first-person inspection. */
(function () {
  'use strict';
  const markup = `<section class="bore-drive" aria-label="驾驶漫游" hidden>
    <output class="bore-ahead" hidden></output>
    <div class="bore-readout"><span>行驶桩号</span><strong data-station></strong><b data-section></b></div>
    <div class="bore-track"><nav aria-label="跳至照明分段"></nav><input type="range" min="-18" step="1" aria-label="漫游位置"></div>
    <div class="bore-actions"><button type="button" data-play></button>
      <select aria-label="漫游车速"><option value="40">40 km/h</option><option value="60" selected>60 km/h</option><option value="80">80 km/h</option></select>
      <select aria-label="定位沿途设备" data-landmark><option value="">沿途设备</option></select>
      <button type="button" data-fault>下一处异常</button><button type="button" data-leave>退出漫游</button></div></section>`;
  function mount(panel, getTwin, show, clear, stateChange) {
    const range = panel.querySelector('input'), nav = panel.querySelector('nav');
    const speed = panel.querySelector('[aria-label="漫游车速"]'), play = panel.querySelector('[data-play]');
    const landmark = panel.querySelector('[data-landmark]');
    const station = panel.querySelector('[data-station]'), section = panel.querySelector('[data-section]');
    const fault = panel.querySelector('[data-fault]');
    const ahead = panel.querySelector('.bore-ahead');
    let lastState, lastSection, selectedFault, alerts = [];
    function clearSelection() { selectedFault = null; clear(); }
    play.onclick = () => {
      const drive = getTwin().drive;
      clearSelection(); drive.play(!drive.playing);
    };
    speed.onchange = () => { getTwin().drive.speed = Number(speed.value); };
    landmark.onchange = () => {
      const twin=getTwin(), record=twin.boreLayout.byCode.get(landmark.value);
      landmark.value='';
      if(record) {selectedFault=null;twin.drive.inspect(record);show(record);}
    };
    range.oninput = () => { clearSelection(); getTwin().drive.seek(Number(range.value)); };
    nav.onclick = event => {
      const button = event.target.closest('[data-from]');
      if (button) { clearSelection(); getTwin().drive.seek(Number(button.dataset.view)); }
    };
    fault.onclick = () => {
      const twin = getTwin(), drive = twin.drive;
      if (!alerts.length) return;
      const last = alerts.findIndex(r => r.code === selectedFault);
      const next = last >= 0 ? alerts[(last+1)%alerts.length] : alerts.find(r => r.m >= drive.distance) || alerts[0];
      selectedFault = next.code; drive.inspect(next); show(next);
    };
    panel.querySelector('[data-leave]').onclick = () => getTwin().stopTour();
    function refreshFaults() {
      const twin = getTwin();
      alerts = twin.boreLayout.records.filter(r => r.status !== 'online' && twin.equip[r.group] !== false);
      fault.disabled = !alerts.length;
      for(const option of landmark.options){
        const record=twin.boreLayout.byCode.get(option.value);
        if(record)option.disabled=twin.equip[record.group]===false;
      }
      if(twin.drive?.active) updateAhead(twin.drive.distance);
    }
    function updateAhead(m) {
      const next = alerts.find(r => r.m >= m && r.m <= m+75);
      ahead.hidden = !next;
      if(next) ahead.textContent = '前方 '+Math.round(next.m-m)+' m · '+next.name+' '+DB.STATUS[next.status].name+' · '+next.code;
    }
    return {
      open() {
        const {layout} = getTwin().drive;
        range.max = layout.length + 24;
        const fan=layout.records.find(r=>r.type==='fan' && layout.section(r.m).name==='中间段');
        const shots=[2,layout.segments[1].from+14,fan?fan.m-19:layout.segments[2].from+24,layout.length-30];
        nav.innerHTML = layout.segments.map((s,i) => '<button type="button" data-from="' + s.from + '" data-view="'+shots[i]+'">' + s.name + '</button>').join('');
        landmark.length=1;
        for(const type of ['fan','sensor','door','lane','phone','fire','guide','camera']){
          const record=layout.records.find(r=>r.type===type && r.m>0);
          if(record)landmark.add(new Option(record.name+' · '+record.detail,record.code));
        }
        lastSection = lastState = null;
        speed.value = String(getTwin().drive.speed); refreshFaults(); panel.hidden = false;
      },
      close() { clearSelection(); panel.hidden = true; stateChange('idle'); }, refreshFaults,
      frame(m, playing, ended) {
        const layout = getTwin().boreLayout;
        const here = m < 0 ? '入口引道' : m > layout.length ? '出口引道' : layout.section(m).name;
        station.textContent = layout.station(m); range.value = Math.round(m); range.setAttribute('aria-valuetext',station.textContent);
        updateAhead(m);
        if (here !== lastSection) {
          lastSection = here; section.textContent = here;
          for (const button of nav.children) button.setAttribute('aria-current', String(button.textContent === layout.section(m).name));
        }
        const state = playing ? 'playing' : ended ? 'ended' : 'paused';
        if (state !== lastState) {
          lastState = state; play.textContent = playing ? '暂停' : ended ? '重新播放' : '继续行驶';
          stateChange(playing ? 'playing' : 'paused');
        }
      }
    };
  }
  window.TunnelDriveUI = {markup, mount};
})();
