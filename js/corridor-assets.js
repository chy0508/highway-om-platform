(function(){
  'use strict';
  const types={
    cam:{name:'监控摄像机',prefix:'CAM',glyph:'cam',part:'C-CCTV01'},
    power:{name:'照明配电柜',prefix:'PDB',glyph:'batt',part:'C-DB01'},
    lamp:{name:'隧道照明灯具',prefix:'LGT',glyph:'bulb',part:'C-L01'}
  };
  const states={online:'在线',alarm:'告警',offline:'离线'};
  const distance=(a,b)=>Math.hypot((a[0]-b[0])*Math.cos((a[1]+b[1])*Math.PI/360),a[1]-b[1]);
  let request;
  function load(){
    if(!request)request=fetch('assets/geography/zhejiang-motorways.geojson')
      .then(r=>{if(!r.ok)throw Error('线路坐标未能加载');return r.json();})
      .catch(e=>{request=undefined;throw e;});
    return request;
  }
  function nearest(lines,target){
    let best=Infinity, chosen;
    for(const line of lines) for(let i=0;i<line.length;i++){
      const d=distance(line[i],target);
      if(d<best){best=d;chosen=[line,i];}
    }
    return chosen;
  }
  function samples(feature){
    const info=feature.properties,lines=feature.geometry.coordinates;
    const tracks=lines.filter(l=>l.length>1).map(line=>{
      const chain=[0];
      for(let i=1;i<line.length;i++)chain.push(chain[i-1]+distance(line[i-1],line[i]));
      return {line,chain,length:chain.at(-1)};
    }).sort((a,b)=>b.length-a.length);
    const main=tracks[0],roadIndex=RegionalMetrics.corridors.findIndex(r=>r.ref===info.ref);
    function record(id,kind,status,line,i,event){
      const a=line[Math.max(0,i-1)],b=line[Math.min(i+1,line.length-1)];
      return {id,kind,status,event,ref:info.ref,road:info.name,point:line[i],
        heading:Math.atan2(b[1]-a[1],(b[0]-a[0])*Math.cos(line[i][1]*Math.PI/180)),...types[kind]};
    }
    const points=['cam','lamp','power'].map((kind,k)=>{
      const fraction=[.15,.48,.81][k]+(roadIndex%3)*.023;
      const i=main.chain.findIndex(v=>v>=main.length*fraction);
      return record(`${info.ref}-${types[kind].prefix}-0${k+1}`,kind,'online',main.line,i);
    });
    for(const e of RegionalMetrics.incidents.filter(x=>x.ref===info.ref)){
      const [line,i]=nearest(lines,e.location);
      const kind=e.title.includes('摄像机')?'cam':'power';
      const row=record(`${info.ref}-${types[kind].prefix}-${e.record.slice(-3)}`,kind,kind==='cam'?'offline':'alarm',line,i,e);
      if(e.title.includes('UPS'))row.name='UPS 监测终端';
      points.push(row);
    }
    return points;
  }
  function href(ref,asset){return UI.moduleHref('gis',{display:'screen',corridor:ref,...(asset?{asset}:{mode:'macro'})});}
  async function drawFootprint(canvas,ref){
    try{
      const data=await load();
      if(!canvas.isConnected)return;
      const line=data.features.find(f=>f.properties.ref===ref);
      if(!line){canvas.hidden=true;return;}
      const ctx=canvas.getContext('2d'),path=new Path2D();
      let west=Infinity,north=Infinity,east=-Infinity,south=-Infinity;
      for(const part of line.geometry.coordinates){
        part.forEach(([lng,lat],i)=>{
          const {x,y}=L.CRS.EPSG3857.project(L.latLng(lat,lng));
          west=Math.min(west,x);east=Math.max(east,x);
          north=Math.min(north,-y);south=Math.max(south,-y);
          if(i===0)path.moveTo(x,-y);else path.lineTo(x,-y);
        });
      }
      const scale=Math.min((canvas.width-10)/Math.max(1,east-west),(canvas.height-10)/Math.max(1,south-north));
      ctx.translate(canvas.width/2,canvas.height/2);ctx.scale(scale,scale);ctx.translate(-(east+west)/2,-(south+north)/2);
      ctx.lineWidth=2.8/scale;ctx.lineCap='round';ctx.strokeStyle='#7de1d3';ctx.stroke(path);
    }catch{canvas.hidden=true;}
  }
  window.CorridorAssets={load,samples,states,href,drawFootprint};
})();
