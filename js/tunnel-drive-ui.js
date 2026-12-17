/* Controls for the metre-scale first-person inspection. */
(function () {
  'use strict';
  const markup = `<section class="bore-drive" aria-label="驾驶漫游" hidden>
    <output class="bore-ahead" hidden></output>
    <div class="bore-readout"><span>行驶桩号</span><strong data-station></strong><b data-section></b></div>
    <div class="bore-track"><nav aria-label="跳至照明分段"></nav><input type="range" step="1" aria-label="漫游位置"></div>
    <div class="bore-actions"><button type="button" data-play></button>
      <select aria-label="漫游车速"><option value="40">40 km/h</option><option value="60" selected>60 km/h</option><option value="80">80 km/h</option></select>
      <select aria-label="定位沿途设备" data-landmark><option value="">沿途设备</option></select>
      <button type="button" data-fault aria-label="下一处异常">下一处异常 <span data-fault-count></span></button><button type="button" data-leave>退出漫游</button></div></section>`;
  function mount(panel, getTwin, show, clear, stateChange) {
    const range = panel.querySelector('input'), nav = panel.querySelector('nav');
    const speed = panel.querySelector('[aria-label="漫游车速"]'), play = panel.querySelector('[data-play]');
    const landmark = panel.querySelector('[data-landmark]');
    const station = panel.querySelector('[data-station]'), section = panel.querySelector('[data-section]');
    const fault = panel.querySelector('[data-fault]');
    const count = panel.querySelector('[data-fault-count]');
    const ahead = panel.querySelector('.bore-ahead');
    let lastState, lastSection, alerts = [], stops = [], lastStop = -1;
    play.onclick = () => {
      const drive = getTwin().drive;
      clear(); drive.play(!drive.playing);
    };
    speed.onchange = () => { getTwin().drive.speed = Number(speed.value); };
    landmark.onchange = () => {
      const twin=getTwin(), record=twin.boreLayout.byCode.get(landmark.value);
      landmark.value='';
      if(record) {twin.drive.inspect(record);show(record);}
    };
    function seek(m) {
      lastStop = -1;
      clear(); getTwin().drive.seek(m);
    }
    range.oninput = () => seek(Number(range.value));
    nav.onclick = event => {
      const button = event.target.closest('[data-from]');
      if (button) seek(Number(button.dataset.view));
    };
    fault.onclick = () => {
      const twin = getTwin(), drive = twin.drive;
      if (!stops.length) return;
      const next = lastStop >= 0 ? stops[(lastStop+1)%stops.length][0]
        : alerts.find(r => r.m >= drive.distance) || alerts[0];
      drive.inspect(next); show(next);
    };
    panel.querySelector('[data-leave]').onclick = () => getTwin().stopTour();
    function refreshFaults() {
      const twin = getTwin();
      stops = TunnelLayout.faultStops(twin.boreLayout.records,twin.equip);
      alerts = stops.flat().sort((a,b)=>a.m-b.m);
      lastStop = -1;
      fault.disabled = !stops.length;
      fault.title = stops.length ? '当前图层共 '+stops.length+' 处异常，涉及 '+alerts.length+' 台设备' : '当前图层没有异常设备';
      for(const option of landmark.options){
        const record=twin.boreLayout.byCode.get(option.value);
        if(record)option.disabled=twin.equip[record.group]===false;
      }
      if(twin.drive?.inspected && twin.equip[twin.drive.inspected.group]===false){
        clear(); twin.drive.seek(twin.drive.distance);
      }
      updateAhead(twin.drive.distance);
    }
    function updateAhead(m) {
      const selected = getTwin().drive.inspected;
      // On resume the camera is still upstream of the inspected asset. Skip its incident until we pass it.
      if(selected) lastStop = stops.findIndex(stop => stop.includes(selected));
      else if(lastStop >= 0 && m > stops[lastStop].at(-1).m) lastStop = -1;
      const progress = lastStop >= 0 ? (lastStop+1)+'/'+stops.length : '共'+stops.length+'处';
      if(count.textContent!==progress) count.textContent=progress;
      const next = !selected && alerts.find(r => r.m >= m && r.m <= m+75 && !stops[lastStop]?.includes(r));
      ahead.hidden = !next;
      if(next) ahead.textContent = '前方 '+Math.round(next.m-m)+' m · '+next.name+' '+DB.STATUS[next.status].name+' · '+next.code;
    }
    function faultBetween(from,to) {
      if(lastStop>=0 && from>stops[lastStop].at(-1).m)lastStop=-1;
      return stops.filter((stop,index)=>index!==lastStop)
        .map(stop=>stop.filter(record=>getTwin().equip[record.group]!==false)
          .sort((a,b)=>a.m-b.m)[0])
        .filter(record=>record && record.m>from && record.m<=to)
        .sort((a,b)=>a.m-b.m)[0]||null;
    }
    return {
      open() {
        const {layout} = getTwin().drive;
        range.min = layout.driveStart;
        range.max = layout.driveEnd;
        const fan=layout.records.find(r=>r.type==='fan' && layout.section(r.m).name==='中间段');
        const shots=[2,layout.segments[1].from+14,fan?fan.m-19:layout.segments[2].from+24,layout.length-30];
        nav.innerHTML = layout.segments.map((s,i) => '<button type="button" data-from="' + s.from + '" data-view="'+shots[i]+'">' + s.name + '</button>').join('');
        landmark.replaceChildren(new Option('沿途设备',''));
        const groups = new Map();
        const examples = new Set();
        for(const r of layout.records){
          let label;
          if(r.outdoor || r.type==='luminance')label='洞口设施';
          else if(r.type==='camera')label='洞内视频监控';
          else if(r.type==='fan')label='通风机组';
          else if(r.group==='env')label='通风环境检测';
          else if(r.type==='videoFire'||r.type==='smoke')label='火灾探测';
          else if(r.group==='signals')label='交通指示';
          else {
            if(examples.has(r.type))continue;
            examples.add(r.type);label='其他沿途设施';
          }
          if(!groups.has(label)){
            const group=document.createElement('optgroup');group.label=label;
            groups.set(label,group);landmark.append(group);
          }
          groups.get(label).append(new Option(r.name+' · '+r.detail+' · '+r.code,r.code));
        }
        lastSection = lastState = null;
        speed.value = String(getTwin().drive.speed); refreshFaults(); panel.hidden = false;
      },
      close() { clear(); panel.hidden = true; stateChange('idle'); }, refreshFaults, faultBetween,
      groupFor(record) { return stops.find(stop=>stop.includes(record)) || []; },
      frame(m, playing, ended) {
        const layout = getTwin().boreLayout;
        const here = m < 0 ? '入口引道' : m > layout.length ? '出口引道' : layout.section(m).name;
        station.textContent = layout.station(m); range.value = Math.round(m); range.setAttribute('aria-valuetext',station.textContent);
        updateAhead(m);
        if (here !== lastSection) {
          lastSection = here; section.textContent = here;
          for (const button of nav.children) button.setAttribute('aria-current', String(button.textContent === here));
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
