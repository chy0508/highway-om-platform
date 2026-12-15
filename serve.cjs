/* Run with node serve.cjs. Set HOST to the machine's LAN address for phone access. */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const orders = require('./js/maintenance-orders');
const stateDir = process.env.HIGHWAY_STATE_DIR || path.join(os.homedir(), '.highway-om-prototype');
const stateFile = path.join(stateDir, 'orders-v1.json');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.json':'application/json','.geojson':'application/geo+json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg',
  '.jpeg':'image/jpeg','.webp':'image/webp','.mp4':'video/mp4','.glb':'model/gltf-binary','.wasm':'application/wasm','.woff2':'font/woff2'};
function readOrders(){
  try{return JSON.parse(fs.readFileSync(stateFile,'utf8'));}
  catch(err){if(err.code==='ENOENT')return orders.initial();throw err;}
}
function json(res,status,value){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(value));
}
const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');
    if(url.pathname==='/api/maintenance'){
      if(req.method==='GET')return json(res,200,{orders:readOrders()});
      if(req.method!=='POST')return json(res,405,{error:'操作不支持'});
      if(req.headers['content-type']?.split(';')[0]!=='application/json' ||
        (req.headers.origin && new URL(req.headers.origin).host!==req.headers.host))return json(res,403,{error:'请求来源无效'});
      const chunks=[];let size=0;
      for await(const part of req){size+=part.length;if(size>360000)return json(res,413,{error:'附件过大'});chunks.push(part);}
      let input;
      try{input=JSON.parse(Buffer.concat(chunks).toString());}catch{return json(res,400,{error:'工单数据无效'});}
      const state=readOrders();
      if(!input || !Object.hasOwn(state,input.id))return json(res,404,{error:'未找到工单'});
      try{state[input.id]=orders.update(input.id,state[input.id],input);}catch(err){return json(res,409,{error:err.message});}
      // No await between reading the revision and replacing the file in this single-process service.
      fs.mkdirSync(stateDir,{recursive:true});
      fs.writeFileSync(stateFile+'.tmp',JSON.stringify(state));
      fs.renameSync(stateFile+'.tmp',stateFile);
      return json(res,200,{orders:state});
    }
    if(!['GET','HEAD'].includes(req.method))return json(res,405,{error:'操作不支持'});
    const name=decodeURIComponent(url.pathname).slice(1)||'index.html';
    if(!/^(?:(?:assets|js|css|vendor|demo)\/|(?:index|cockpit|workbench)\.html$)/.test(name) ||
      name.split('/').some(s=>s.startsWith('.')) || /[\\:%]/.test(name))return json(res,404,{error:'未找到页面'});
    const file=path.join(__dirname,name);
    const stat=await fs.promises.stat(file).catch(()=>null);
    if(!stat?.isFile())return json(res,404,{error:'未找到文件'});
    res.writeHead(200,{'Content-Type':mime[path.extname(name)]||'application/octet-stream','Content-Length':stat.size,'Cache-Control':'no-cache'});
    if(req.method==='HEAD')res.end();else fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res);
  }catch(err){console.error(err.message);if(!res.headersSent)json(res,500,{error:'无法读取或保存运维数据'});else res.end();}
});
server.listen(Number(process.env.PORT||8768),process.env.HOST||'127.0.0.1',()=>console.log('运维工作台已启动',server.address()));
