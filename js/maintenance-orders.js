/* Shared by the browser prototype and its optional, file-backed Node service. */
(function (root) {
  'use strict';
  const stages = {open:'待派工', assigned:'待接单', active:'现场处置', review:'待验收', closed:'已恢复'};
  const centers = {
    west:{name:'浙西运营中心', roads:['G60','G56','G25'], crew:'浙西机电班'},
    east:{name:'浙东运营中心', roads:['G15','G1512','G92'], crew:'浙东机电班'}
  };
  const cases = [
    {id:'DEMO-002', ref:'G60', event:'EV-1123-02', title:'青岭隧道 Z-03 照明分区异常',
      impact:'北洞同一回路的 18 盏灯具反馈异常，需现场核实照明情况。', device:'L-CIR-03',
      mode:'tunnel', scene:'QL', focus:'Z-03', place:'青岭隧道北洞 · K18+750', stage:'open', time:'2026-11-23T08:15:00+08:00'},
    {id:'DEMO-001', ref:'G60', event:'EV-1123-01', title:'青岭隧道北洞视频监测中断',
      impact:'4 路摄像机同时离线，影响北洞视频覆盖。', device:'CAM-01',
      mode:'tunnel', scene:'QL', focus:'CAM-01', place:'青岭隧道北洞 · K18+500', stage:'active', time:'2026-11-23T09:42:00+08:00'},
    {id:'DEMO-003', ref:'G15', title:'监控中心机房 UPS 告警',
      impact:'备用供电能力需复核，当前由市电供电。', device:'G15-PDB-003',
      mode:'room', scene:'MR-01', focus:'UPS-01', place:'沈海高速 · 监控中心机房', stage:'review', time:'2026-11-23T09:10:00+08:00'}
  ];
  const centerOf = ref => Object.keys(centers).find(key=>centers[key].roads.includes(ref));
  function initial() {
    return Object.fromEntries(cases.map(c => {
      const crew = c.stage==='open' ? '' : centers[centerOf(c.ref)].crew;
      const history=[{time:c.time, label:'事件上报', actor:'区域值班员', note:c.impact}];
      if(c.stage!=='open'){
        history.push({time:c.time,label:'区域派工',actor:'区域值班员',note:'已指派'+crew});
        history.push({time:c.time,label:'现场接单',actor:crew,note:'已到场核查'});
      }
      if(c.stage==='review')history.push({time:c.time,label:'提交验收',actor:crew,note:'已复核备用供电，请中心验收。'});
      return [c.id,{stage:c.stage, revision:0, crew, eta:'', history}];
    }));
  }
  const actions={
    dispatch:['region','open','assigned','区域派工'], accept:['field','assigned','active','现场接单'],
    feedback:['field','active','active','进展反馈'], submit:['field','active','review','提交验收'],
    approve:['region','review','closed','验收通过'], return:['region','review','active','退回补充']
  };
  function update(id, order, input, now=new Date()) {
    const c=cases.find(item=>item.id===id), action=actions[input.action];
    if(!c || !Array.isArray(action) || action[0]!==input.role || centerOf(c.ref)!==input.center)
      throw Error('当前工作台无法执行此操作');
    if(order.revision!==input.revision || order.stage!==action[1])throw Error('工单进度已变化，请刷新后核对');
    const crew=centers[input.center].crew;
    if(input.role==='field' && order.crew!==crew)throw Error('工单未派给当前班组');
    const note=typeof input.note==='string'?input.note.trim():'';
    if(note.length>400 || (!note && !['accept','dispatch'].includes(input.action)))throw Error('请填写 1 至 400 字处理记录');
    const photo=input.photo;
    if(photo && (input.role!=='field' || typeof photo!=='string' || photo.length>350000 || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/=]+$/.test(photo)))
      throw Error('照片格式或大小不符合要求');
    let eta=order.eta;
    if(input.action==='dispatch'){
      if(!Number.isFinite(Date.parse(input.eta)) || Date.parse(input.eta)<=now.getTime())throw Error('请选择未来的预计恢复时间');
      eta=new Date(input.eta).toISOString();
    }
    const entry={time:now.toISOString(), label:action[3], actor:input.role==='field'?crew:centers[input.center].name,
      note:note || (input.action==='dispatch'?'已指派'+crew:'班组已接单'), ...(photo?{photo}:{})};
    return {stage:action[2], revision:order.revision+1, crew, eta, history:[...order.history,entry]};
  }
  const model={cases,centers,centerOf,stages,actions,initial,update};
  if(typeof module==='object' && module.exports)module.exports=model;
  else root.MaintenanceOrders=model;
})(globalThis);
