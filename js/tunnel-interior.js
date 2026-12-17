/* Metre-scale driving view. Surface UVs follow chainage so paint, joints and light pools follow the bend. */
(function(){
  'use strict';
  const T=window.THREE;
  const PI=Math.PI;
  function painted(w,h,paint,repeat=false){
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    paint(canvas.getContext('2d'),w,h);
    const tex=new T.CanvasTexture(canvas);
    if(repeat)tex.wrapS=tex.wrapT=T.RepeatWrapping;
    tex.encoding=T.sRGBEncoding;tex.anisotropy=4;return tex;
  }
  function surface(kind){
    return painted(512,256,(g,w,h)=>{
      const pixels=g.createImageData(w,h), dark=kind==='road';let seed=739;
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        const grit=(seed/4294967296-.5)*(dark?32:12);
        const u=x/w,v=y/h,pool=(.5+.5*Math.cos(2*PI*u));
        let base,blue=0;
        if(dark){
          const wheelTrack=Math.pow(Math.cos(4*PI*(v-.09)),8);
          base=66+13*pool+9*Math.cos(2*PI*v)-8*wheelTrack+grit;
        }
        else if(kind==='wall'){
          base=153+42*Math.pow(pool,2)*(1-v)+18*(1-v)-22*v+grit;
          if((v>.32&&v<.39)||(v>.81&&v<.842))blue=1;
          if(y%32===0||(x+(Math.floor(y/32)%2)*32)%64===0)base-=20;
          if(y%32===1)base+=9;
        }else{
          base=69+23*(1-Math.sin(PI*v))+27*pool*Math.pow(Math.abs(2*v-1),2)+grit;
          if(x<3)base-=24;if(x===4)base+=15;
          if(y%64===0)base-=8;
        }
        const i=(y*w+x)*4;
        pixels.data[i]=blue?base*.25:base;pixels.data[i+1]=blue?base*.52:base+1;
        pixels.data[i+2]=blue?base*.69:base+(dark?4:-3);pixels.data[i+3]=255;
      }
      g.putImageData(pixels,0,0);
    },true);
  }
  function makeInterior(twin,layout){
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(64,1,.09,620);
    const {length,roadMargin,driveStart,playbackStart,driveEnd}=layout;
    const materials=new Map(),batches=new Map(),textures=new Set(),pickable=[], groups=new Map();
    const bounds=new Map(), pieceBounds=new T.Box3(), alertSprites=[], rotors=[];
    const focusMarker=document.createElement('div');
    focusMarker.className='bore-target';focusMarker.hidden=true;
    const focusLabel=document.createElement('b');focusMarker.append(focusLabel);twin.el.append(focusMarker);
    const unit=new T.BoxGeometry(1,1,1),plane=new T.PlaneGeometry(1,1),cylinder=new T.CylinderGeometry(1,1,1,20);
    const ring=new T.TorusGeometry(1,.09,8,24), transform=new T.Object3D();
    const curve=m=>14*(1-Math.cos(2*PI*m/length));
    const slope=m=>14*2*PI/length*Math.sin(2*PI*m/length);
    const cameraAim=new T.Vector3();
    let distance=playbackStart, playing=false,active=false,speed=60,trafficCount=-1,onFrame,lastHud=-Infinity,lastPlaying,endNotified=false;
    let autoFault=false;
    function group(key){
      if(!groups.has(key)){const node=new T.Group();groups.set(key,node);scene.add(node);}
      return groups.get(key);
    }
    function mat(color,lit=false){
      const key=color+(lit?'-lit':'');
      if(!materials.has(key))materials.set(key,lit?new T.MeshStandardMaterial({color:new T.Color(color).convertSRGBToLinear(),roughness:.72,metalness:.16}):
        new T.MeshBasicMaterial({color,side:T.DoubleSide}));
      return materials.get(key);
    }
    function graphic(key,bg,fg,text,sub=''){
      const id='sign-'+key;
      if(materials.has(id))return materials.get(id);
      const map=painted(256,128,(g,w,h)=>{
        g.fillStyle=bg;g.fillRect(0,0,w,h);
        g.strokeStyle=fg;g.lineWidth=3;g.strokeRect(5,5,w-10,h-10);g.fillStyle=fg;
        g.textAlign='center';g.textBaseline='middle';g.font='bold '+(sub?55:text.length<=2?98:48)+'px "Microsoft YaHei",sans-serif';
        g.fillText(text,w/2,sub?49:66,236);
        if(sub){g.font='bold 27px "Microsoft YaHei",sans-serif';g.fillText(sub,w/2,98,233);}
      });
      const material=new T.MeshBasicMaterial({map,side:T.DoubleSide});materials.set(id,material);textures.add(map);return material;
    }
    function stamp(shape,material,m,y,z,w,h,d,rx=0,ry=0,rz=0,rec=null,key=rec?.group||'shell'){
      const id=key+'/'+shape.uuid+'/'+material.uuid;
      if(!batches.has(id))batches.set(id,{shape,material,key,entries:[],records:[]});
      transform.position.set(m,y,curve(m)+z);transform.rotation.set(rx,ry-Math.atan(slope(m)),rz,'YXZ');
      transform.scale.set(w,h,d);transform.updateMatrix();const batch=batches.get(id);
      if(rec){
        if(!shape.boundingBox)shape.computeBoundingBox();
        pieceBounds.copy(shape.boundingBox).applyMatrix4(transform.matrix);
        if(!bounds.has(rec.code))bounds.set(rec.code,new T.Box3());
        bounds.get(rec.code).union(pieceBounds);
      }
      batch.entries.push(transform.matrix.clone());batch.records.push(rec);
    }
    function box(m,y,z,w,h,d,color,rec,rx=0,ry=0,rz=0){
      stamp(unit,mat(color,true),m,y,z,w,h,d,rx,ry,rz,rec);
    }
    function face(m,y,z,w,h,material,angle,rec){
      stamp(plane,material,m,y,z,w,h,1,0,angle,0,rec);
    }
    // Loft a cross-section along the tunnel centreline. The per-vertex light values bake
    // the low-frequency component of illumination without hundreds of live point lights.
    function loft(profile,a,b,pitch,texture,color,lit){
      const pos=[],uv=[],indices=[],colors=[],steps=Math.ceil((b-a)/4);
      for(let i=0;i<=steps;i++){
        const m=a+(b-a)*i/steps, seg=layout.section(m);
        const progress=Math.max(0,Math.min(1,(m-seg.from)/(seg.to-seg.from)));
        const intensity=!lit?1:m<0||m>length?1.45:seg.name==='入口段'?2.75-1.2*progress:
          seg.name==='过渡段'?1.55-1.14*progress:seg.name==='出口段'?.41+2.2*progress:.41;
        profile.forEach(([z,y,v],j)=>{
          const warmth=lit&&m>=0&&m<240?1-m/240:0;
          pos.push(m,y,z+curve(m));uv.push(m/pitch,v);colors.push(intensity*(1+.12*warmth),intensity,intensity*(1-.18*warmth));
          if(i<steps&&j+1<profile.length){const k=i*profile.length+j,n=k+profile.length;indices.push(k,n,k+1,n,n+1,k+1);}
        });
      }
      const geometry=new T.BufferGeometry();
      geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
      geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));geometry.setIndex(indices);
      const material=new T.MeshBasicMaterial({map:texture||null,color,side:T.DoubleSide,vertexColors:true});
      scene.add(new T.Mesh(geometry,material));if(texture)textures.add(texture);
    }
    const wall=surface('wall'),asphalt=surface('road'),arch=surface('arch');
    const hazard=painted(128,64,(g,w,h)=>{g.fillStyle='#e8ae39';g.fillRect(0,0,w,h);g.fillStyle='#252c30';for(let x=-64;x<150;x+=64){g.beginPath();g.moveTo(x,0);g.lineTo(x+30,0);g.lineTo(x+62,h);g.lineTo(x+32,h);g.fill();}},true);
    const arc=Array.from({length:33},(_,i)=>{const angle=PI*i/32;return [5.7*Math.cos(angle),2.85+4.5*Math.sin(angle),i/32];});
    // Extend the lining through the thickness of the stone portal.
    loft(arc,-.32,length+.32,9,arch,0xffffff,true);
    loft([[-4.5,0,0],[4.5,0,1]],-roadMargin,length+roadMargin,10,asphalt,0xffffff,true);
    for(const side of [-1,1]){
      const wallProfile=[[5.7*side,.25,0],[5.7*side,2.85,1]];
      let from=-.32;
      if(side<0)for(const door of layout.records.filter(r=>r.type==='door')){
        loft(wallProfile,from,door.m-1.3,8,wall,0xffffff,true);
        from=door.m+1.3;
      }
      loft(wallProfile,from,length+.32,8,wall,0xffffff,true);
      loft([[4.5*side,.25,0],[5.7*side,.25,1]],-32,length+32,8,null,0x778184,true);
      loft([[4.5*side,0,0],[4.5*side,.255,1]],-32,length+32,1,hazard,0xffffff,true);
      loft([[4.15*side,.012,0],[4.27*side,.012,1]],-roadMargin,length+roadMargin,8,null,0xd4d9d6,true);
      loft([[4.63*side,5.43,0],[4.72*side,5.48,1]],0,length,8,null,0x59616a,true);
    }
    for(let m=-roadMargin+3;m<length+roadMargin-2;m+=9)box(m,.013,0,4,.018,.14,0xe1e0d9);
    const grey=0x69808a, steel=0x67777b;
    function panel(r,key,glyph,sub,bg,ink,m,y,z,w,h,angle){
      face(m,y,z,w,h,graphic(key,bg,ink,glyph,sub),angle,r);
    }
    function support(r,m,y,z,w,h,d){
      stamp(unit,mat(steel,true),m,y,z,w,h,d,0,0,0,null,r.group);
    }
    function mast(r,z,height,arm=0){
      support(r,r.m,height/2,z,.13,height,.13);
      support(r,r.m,.14,z,.45,.28,.45);
      if(arm)support(r,r.m,height-.08,z+arm/2,.12,.12,Math.abs(arm));
    }
    function instrumentTag(r,text,y,z){
      panel(r,'fixture-'+text,text,'','#193a47','#d7fff8',r.m-.35,y,z,.83,.28,-PI/2);
    }
    for(const r of layout.records){
      const {m,side:s,type}=r;let y=1.4,z=s*5.55;
      const toward=s>0?PI:0;
      switch(type){
        case 'lamp':
          if(r.bank==='boost'){
            y=6.14;z=s*3.71;
            box(m,y,z,2.15,.15,.6,0x404549,r,s*.4);
            for(const dz of [-.13,.13])stamp(unit,mat(0xffdc9c),m,y-.1,z+dz,2.02,.07,.18,s*.4,0,0,r);
          } else {
            y=5.37;z=s*4.66;
            box(m,y,z,1.15,.14,.48,r.status==='online'?0x2d3638:0xa7470e,r,s*.46);
            stamp(unit,mat(r.status==='online'?0xf4faff:0x261d1b),m,y-.085,z-s*.035,1.02,.055,.37,s*.46,0,0,r);
          }
          break;
        case 'fan':
          y=5.94;z=s*1.76;
          stamp(cylinder,mat(0x768690,true),m,y,z,.79,4.25,.79,0,0,PI/2,r);
          for(const dx of [-2.14,2.14]){
            stamp(cylinder,mat(0x151e24),m+dx,y,z,.75,.06,.75,0,0,PI/2,r);
            stamp(ring,mat(r.status==='online'?0xc4ccca:0xffa838,true),m+dx,y,z,.76,.76,.76,0,PI/2,0,r);
            const rotor=new T.InstancedMesh(unit,mat(0xa9b6b4,true),7);
            rotor.position.set(m+dx+Math.sign(dx)*.07,y,curve(m)+z);
            const blade=new T.Object3D();
            for(let n=0;n<7;n++){
              const a=n*2*PI/7;
              blade.position.set(0,Math.cos(a)*.37,Math.sin(a)*.37);
              blade.scale.set(.09,.58,.15);blade.rotation.x=a+.25;blade.updateMatrix();
              rotor.setMatrixAt(n,blade.matrix);
            }
            group('fan').add(rotor);rotors.push(rotor);
            stamp(cylinder,mat(0x7c9191,true),m+dx+Math.sign(dx)*.16,y,z,.19,.16,.19,0,0,PI/2,r);
          }
          for(const dx of [-1.2,1.2])stamp(ring,mat(0x34434a,true),m+dx,y,z,.8,.8,.8,0,PI/2,0,r);
          for(const dx of [-1.2,1.2])box(m+dx,6.75,z,.11,1.25,.12,steel,r);
          panel(r,'fan-name-'+r.code,r.code,'射流风机','#213f4e','#edf9f6',m-2.32,y-1.03,z,1.38,.48,-PI/2);
          break;
        case 'lane':
          y=5.52;z=s*1.92;box(m,y,z,.22,.86,.9,0x1c242a,r);support(r,m,6.43,z,.065,1.22,.065);
          if(r.status==='offline')break;
          panel(r,'lane','↓','','#0c171a','#52ff92',m-.13,y,z,.78,.77,-PI/2);
          panel(r,'lane-reverse','×','','#1e1518','#ff5354',m+.13,y,z,.78,.77,PI/2);break;
        case 'signal':
          y=5.6;z=s*3.7;mast(r,s*5.35,6.55,-s*1.65);
          box(m,y,z,.32,1.76,.61,0x17212a,r);
          for(const [i,color] of [0x40191c,0x493315,0x21ff78].entries()){
            const lensY=y+.54-i*.54;
            stamp(cylinder,mat(0x232f35,true),m-.22,lensY,z,.244,.21,.244,0,0,PI/2,r);
            stamp(cylinder,mat(color),m-.34,lensY,z,.183,.045,.183,0,0,PI/2,r);
          }
          break;
        case 'message':
          if(r.outdoor){
            y=6.1;z=0;
            for(const side of [-1,1])mast(r,side*6.0,6.8);
            support(r,m,6.71,0,.24,.21,12);
            box(m,y,0,.35,1.24,6.5,0x18232a,r);
            panel(r,'approach-message','前方隧道','开启车灯  保持车距','#171c1c','#ffc660',m-.19,y,0,6.28,1.08,-PI/2);
            break;
          }
          y=5.64;z=0;box(m,y,z,.24,.77,3.15,0x242a2c,r);
          panel(r,'message','保持车距','','#191a16','#ffc15d',m-.13,y,0,2.98,.62,-PI/2);
          for(const zz of [-1,1])box(m,6.45,zz,.07,1.1,.07,steel,r);break;
        case 'door':
          y=1.66;z=-5.61;
          for(const dx of [-1.28,1.28])box(m+dx,1.54,-7.1,.15,2.72,3.15,0x849795,r);
          box(m,.22,-7.1,2.68,.12,3.15,0x758380,r);box(m,2.86,-7.1,2.69,.18,3.15,0x899b9a,r);
          box(m,y,-8.62,2.57,2.8,.22,0x3e484b,r);
          for(const dx of [-.56,.56]){box(m+dx,1.54,-8.45,1.08,2.55,.13,0x458b79,r);box(m+dx,1.2,-8.36,.72,.075,.06,0xc2cdca,r);}
          panel(r,'exit','安全出口','人行横通道','#185844','#e1ffdf',m,3.27,-5.48,1.65,.68,0);break;
        case 'guide':
          y=1.28;z=s*5.58;
          panel(r,'guide'+r.toExit+'s'+s,(r.toExit*s>=0?'← ':'→ ')+Math.abs(r.toExit)+'m','疏散方向','#08654d','#efffe2',m,y,z,.95,.37,toward);break;
        case 'fire':
          box(m,1.28,z,1.37,1.73,.25,0x962f32,r);
          panel(r,'fire','消火栓','消防箱','#ac3031','#fff0d9',m,1.36,z-.14,1.19,1.06,PI);
          box(m+.43,.85,z-.17,.07,.21,.05,0xd2c6b2,r);break;
        case 'alarm':
          box(m+.88,1.67,z,.19,.24,.17,0xe74b3e,r);break;
        case 'phone':
          if(m<0||m>length){
            box(m,.57,z,.2,.65,.2,0x636e71,r);
            box(m,.29,z,.58,.08,.41,0x47575c,r);
          }
          box(m,1.52,z,.71,1.37,.46,0xf2a73a,r);
          panel(r,'phone','SOS','紧急电话','#e7a83d','#222c32',m,1.59,z-.245,.63,1.02,PI);break;
        case 'sensor':case 'vi':case 'co':case 'no2':case 'wind':{
          const label={sensor:'CO/VI',vi:'VI',co:'CO',no2:'NO₂',wind:'风速'}[type];
          y=2.18;z=s*5.24;box(m,y,z,.52,.42,.31,grey,r);
          support(r,m,y,z+s*.25,.14,.12,.53);
          if(type==='vi'||type==='sensor'){
            stamp(cylinder,mat(0x314958,true),m-.25,y,z,.14,.62,.14,0,0,PI/2,r);
            stamp(cylinder,mat(0x50c6c7),m-.57,y,z,.095,.035,.095,0,0,PI/2,r);
          }else if(type==='wind'){
            for(const dx of [-.23,.23])box(m+dx,y+.33,z,.045,.34,.045,0xa6c9d1,r);
            box(m,y+.5,z,.54,.06,.08,0x889fa6,r);
          }else{
            stamp(cylinder,mat(type==='co'?0xd2a95e:0x64aac2,true),m,y-.28,z,.105,.22,.105,0,0,0,r);
            for(const dy of [-.08,0,.08])box(m,y+dy,z-s*.163,.28,.024,.015,0x1c343c,r);
          }
          instrumentTag(r,label,y+.41,z-s*.21);
          break;
        }
        case 'luminance':{
          y=2.5; z=r.outdoor?s*5.75:s*5.32;
          if(r.outdoor)mast(r,z,2.28);
          else support(r,m,y-.18,z+s*.16,.18,.13,.48);
          const yaw=-Math.atan2(-z,r.outdoor?-m:75);
          const pitch=r.outdoor?.01:-.033;
          const dx=Math.cos(yaw),dz=-Math.sin(yaw);
          stamp(unit,mat(0xc3cec7,true),m,y,z,.56,.23,.23,0,yaw,pitch,r);
          stamp(unit,mat(0x526175,true),m+.10*dx,y+.145,z+.10*dz,.63,.05,.3,0,yaw,pitch,r);
          stamp(unit,mat(0x17313d),m+.292*dx,y,z+.292*dz,.022,.17,.17,0,yaw,pitch,r);
          instrumentTag(r,r.outdoor?'L20':'路面亮度',y-.34,z);
          break;
        }
        case 'smoke':
          y=2.67;z=-5.96;
          stamp(cylinder,mat(0xe1ded3,true),m,y,z,.22,.15,.22,0,0,0,r);
          for(const dy of [-.01,-.06])stamp(cylinder,mat(0x475860),m,y+dy,z,.226,.018,.226,0,0,0,r);
          stamp(cylinder,mat(0xbfcac4),m,y-.09,z,.16,.059,.16,0,0,0,r);
          box(m-.15,y-.09,z+.04,.045,.025,.06,0x67f2a6,r);
          break;
        case 'videoFire':
          y=4.88;z=s*4.79;
          support(r,m,y-.22,z+s*.25,.12,.16,.65);
          box(m,y,z,.54,.34,.36,0xad5044,r);
          box(m-.29,y,z,.05,.28,.31,0x253840,r);
          for(const offset of [-.072,.072])stamp(cylinder,mat(0x4397ac),m-.325,y,z+offset,.057,.025,.057,0,0,PI/2,r);
          instrumentTag(r,'烟火探测',y-.33,z-s*.08);
          break;
        case 'speaker':
          y=3.35;z=s*5.48;
          stamp(cylinder,mat(0xa6ada8,true),m,y,z,.22,.44,.22,0,0,PI/2,r);break;
        case 'camera':
          if(r.outdoor){
            y=6;z=s*5.0;mast(r,s*6.05,6.53,-s*1.05);
            stamp(cylinder,mat(0xe2e9e4,true),m,y+.19,z,.28,.46,.28,0,0,0,r);
            stamp(cylinder,mat(0x283d50,true),m,y-.08,z,.245,.23,.245,0,0,0,r);
            const dx=m<0?1:-1;
            stamp(cylinder,mat(0x407e93),m+dx*.24,y-.08,z,.09,.06,.09,0,0,PI/2,r);
            instrumentTag(r,'全景监控',y-.46,z);
          }else{
            y=3.85;z=s*5.03;
            box(m,y,z,.65,.26,.27,0xcbd8d6,r);box(m-.1,y+.16,z,.72,.045,.32,0x95a6ac,r);
            stamp(cylinder,mat(0x19343f),m-.34,y,z,.109,.09,.109,0,0,PI/2,r);
            support(r,m,y-.18,z+s*.24,.13,.12,.55);
          }
          break;
        case 'power':
          box(m,1.45,z,1.8,2.2,.41,0x839395,r);
          panel(r,'power','⚡','照明配电','#414f56','#ffdb68',m,1.65,z-.22,.49,.56,toward);break;
      }
      if(r.status!=='online'){
        const offline=r.status==='offline';
        const icon=graphic(offline?'offline':'fault',offline?'#98273c':'#995013','#fff7da',offline?'×':'!');
        const sprite=new T.Sprite(new T.SpriteMaterial({map:icon.map,transparent:true,depthWrite:false}));
        sprite.position.set(m-.4,type==='lamp'?y-.52:y+.44,curve(m)+z*.92);
        sprite.scale.set(.58,.46,1);sprite.userData.record=r;group(r.group).add(sprite);
        alertSprites.push(sprite);pickable.push(sprite);
      }
    }
    // Physical chainage plates and segment markers are separate from selectable assets.
    for(let m=0;m<=length;m+=100){
      face(m,2.21,-5.53,1.18,.40,graphic('stake'+m,'#194759','#f0f8ef',layout.station(m)),0);
    }
    for(const s of layout.segments){
      face(s.from+6,3.1,5.42,2.25,.58,graphic(s.name,'#194f56','#ecfff9',s.name,layout.station(s.from)),PI);
    }
    function localTexture(file,repeatX=1,repeatY=1){
      const map=new T.TextureLoader().load('assets/3d/'+file);
      map.encoding=T.sRGBEncoding;map.wrapS=map.wrapT=T.RepeatWrapping;map.repeat.set(repeatX,repeatY);
      map.anisotropy=4;textures.add(map);return map;
    }
    const stone=new T.MeshStandardMaterial({map:localTexture('network-portal-stone.png'),roughness:.95,side:T.DoubleSide});
    const sky=new T.Mesh(new T.SphereGeometry(445,32,16),new T.MeshBasicMaterial({
      map:localTexture('network-day-sky.png'),side:T.BackSide,fog:false,depthWrite:false
    }));
    sky.renderOrder=-2;scene.add(sky);
    // Use one continuous textured facade; its inner edge follows the actual bore profile.
    for(const m of [0,length]){
      const outer= m===0?-.18:.18;
      const profile=[[-13,0],[-5.7,0],[-5.7,2.85],
        ...arc.slice().reverse().slice(1).map(([z,y])=>[z,y]),[5.7,0],[13,0]];
      const verts=[],uv=[],idx=[];
      for(const [z,y] of profile){
        verts.push(m+outer*1.6,y,z+curve(m),m+outer*1.6,9.15,z+curve(m));
        uv.push(z/3,y/3,z/3,9.15/3);
      }
      for(let i=0;i<profile.length-1;i++){const j=i*2;idx.push(j,j+1,j+2,j+2,j+1,j+3);}
      const faceGeo=new T.BufferGeometry();faceGeo.setAttribute('position',new T.Float32BufferAttribute(verts,3));
      faceGeo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));faceGeo.setIndex(idx);faceGeo.computeVertexNormals();
      scene.add(new T.Mesh(faceGeo,stone));
      for(let i=0;i<32;i++){
        const a=PI*i/32,b=PI*(i+1)/32,mid=(a+b)/2;
        const z=5.84*Math.cos(mid),y=2.85+4.64*Math.sin(mid);
        const tilt=Math.atan2(-4.64*Math.cos(mid),-5.84*Math.sin(mid));
        const span=Math.hypot(5.84*(Math.cos(a)-Math.cos(b)),4.64*(Math.sin(a)-Math.sin(b)));
        box(m+outer*2,y,z,.16,.30,span+.013,i%2?0x282c2a:0xe5ad34,null,tilt);
      }
      face(m+outer*3,8.36,0,4.3,.92,graphic('portal','#344343','#f9d277',layout.t.name),m===0?-PI/2:PI/2);
    }
    const approaches=TunnelApproach.create(layout,curve,localTexture);
    scene.add(approaches.group);
    for(const end of [0,length]){
      const away=end===0?-1:1;
      box(end+away*.18,9.17,0,.78,.24,26.5,0xb5b7ad);
      for(const side of [-1,1]){
        box(end+away*32,.075,side*5.1,.1,.35,1.2,0x7f8887);
        const a=end+away*8,b=end+away*roadMargin;
        const rail=[[5.52,.51],[5.43,.59],[5.51,.67],[5.43,.75],[5.52,.83]];
        for(let j=0;j<rail.length-1;j++){
          const profile=rail.slice(j,j+2).map(([r,y],i)=>[side*r,y,i]);
          loft(profile,Math.min(a,b),Math.max(a,b),4,null,j%2?0x98a7ad:0x39494d,false);
        }
        for(let d=8;d<=roadMargin;d+=4){
          box(end+away*d,.39,side*5.59,.13,1,.16,0x89969b);
          if(d%12===0)box(end+away*d,.92,side*5.59,.15,.12,.16,0xffcd54);
        }
      }
      for(let d=12;d<roadMargin;d+=26){
        const m=end+away*d;
        box(m,3.2,6.4,.13,6.4,.13,0x6c7c80);
        box(m,6.38,5.45,.14,.14,2.1,0x6c7c80);
        box(m,6.27,4.5,.74,.14,.42,0xece8cd);
      }
    }
    for(const batch of batches.values()){
      const mesh=new T.InstancedMesh(batch.shape,batch.material,batch.entries.length);
      batch.entries.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix));mesh.frustumCulled=false;
      mesh.userData.records=batch.records;group(batch.key).add(mesh);
      if(batch.records.some(Boolean))pickable.push(mesh);
    }
    scene.add(new T.HemisphereLight(0xfff4e4,0x9bb0b6,1.15));
    const keyLight=new T.DirectionalLight(0xffe9c9,.85);keyLight.position.set(-50,60,20);scene.add(keyLight);
    // Use the existing fleet meshes. A fixed adjacent-lane stream leaves the driver's lane clear.
    const extent=length/2+roadMargin;
    const path={trafficExtent:extent,trafficMatrix(x,offset,dir,matrix){
      const m=x+length/2;matrix.makeRotationY(-Math.atan(slope(m)));matrix.setPosition(m,.025,curve(m)+offset);
    }};
    const capacity=Math.max(12,Math.round(length/44));
    const fleet=TwinTraffic.create(scene,path,capacity,{lanes:[-1.95],directionAt:()=>1});
    const trafficSeed=DB.rng('driver-'+layout.t.id);
    let initialPhase=true;
    fleet.randomize(()=>{if(initialPhase){initialPhase=false;return (playbackStart+18-length/2+2*extent)/(2*extent);}return trafficSeed();});
    const ray=new T.Raycaster(),pointer=new T.Vector2();
    function frame(dt=0){
      if(!active)return;
      if(playing){
        const next=Math.min(driveEnd,distance+dt*speed/3.6);
        const fault=twin.opts.onDriveFault?.(distance,next);
        if(fault){
          distance=Math.max(distance,fault.m-6);
          autoFault=true;
          inspecting=fault;playing=false;
          focusMarker.dataset.status=fault.status;
          focusLabel.textContent=DB.STATUS[fault.status].name+' · '+fault.name+' '+fault.code+' · '+fault.detail;
          twin.opts.onDriveFaultStop?.(fault);
        }else distance=next;
      }
      const night=twin.time==='night',bg=night?0x263446:0xc9dbe0;
      if(!scene.background){scene.background=new T.Color(bg);scene.fog=new T.Fog(bg,180,570);}
      const outside=T.MathUtils.smoothstep(Math.max(-distance,distance-length),0,32);
      scene.fog.near=180-150*outside;scene.fog.far=570-245*outside;
      scene.background.setHex(bg);scene.fog.color.setHex(distance>=0&&distance<length?0x77786f:bg);
      for(const [key,node] of groups)node.visible=key==='shell'||twin.equip[key]!==false;
      const count=Math.round(capacity*Math.min(1,twin.traffic/48));
      if(count!==trafficCount){fleet.setCount(count);trafficCount=count;}
      fleet.advance(dt);
      if(camera.aspect!==twin.camera.aspect){camera.aspect=twin.camera.aspect;camera.updateProjectionMatrix();}
      camera.position.set(distance,1.58,curve(distance)+1.9+(autoFault?Math.sign(inspecting?.side||0)*.65:0));
      approaches.update(distance);
      sky.visible=!night&&(distance<150||distance>length-160);
      if(sky.visible)sky.position.copy(camera.position);
      const lookAhead=autoFault?12:24;
      cameraAim.set(distance+lookAhead,1.62,curve(distance+lookAhead)+1.9);
      camera.fov=inspecting&&!autoFault?44:autoFault?60:64;
      if(camera.fov!==camera.userData.lastFov){camera.updateProjectionMatrix();camera.userData.lastFov=camera.fov;}
      if(inspecting&&!autoFault){
        const center=bounds.get(inspecting.code).getCenter(cameraAim);
        camera.position.z=curve(distance)+T.MathUtils.clamp(center.z-curve(inspecting.m),-2.75,2.75);
      }
      camera.lookAt(cameraAim);camera.updateMatrixWorld();
      for(const rotor of rotors)rotor.rotation.x+=dt*5;
      for(const sprite of alertSprites)sprite.visible=sprite.userData.record!==inspecting && Math.abs(sprite.position.x-distance)<65;
      updateFocusMarker();
      twin.renderer.render(scene,camera);
      if(distance>=driveEnd&&playing){playing=false;endNotified=true;}
      if(Math.abs(distance-lastHud)>.35 || playing!==lastPlaying){onFrame?.(distance,playing,endNotified);lastHud=distance;lastPlaying=playing;}
    }
    const corner=new T.Vector3();
    function updateFocusMarker(){
      focusMarker.hidden=!inspecting || twin.equip[inspecting.group]===false;
      if(focusMarker.hidden)return;
      const {min,max}=bounds.get(inspecting.code),w=twin.el.clientWidth,h=twin.el.clientHeight;
      let x0=w,x1=0,y0=h,y1=0;
      for(const x of [min.x,max.x])for(const y of [min.y,max.y])for(const z of [min.z,max.z]){
        corner.set(x,y,z).project(camera);
        const px=(corner.x+1)*w/2,py=(1-corner.y)*h/2;
        x0=Math.min(x0,px);x1=Math.max(x1,px);y0=Math.min(y0,py);y1=Math.max(y1,py);
      }
      const width=Math.max(32,x1-x0+16),height=Math.max(24,y1-y0+16);
      const geometry=[Math.round((x0+x1-width)/2),Math.round((y0+y1-height)/2),Math.round(width),Math.round(height)];
      const key=geometry.join(',');
      if(focusMarker.dataset.rect===key)return;
      focusMarker.dataset.rect=key;
      Object.assign(focusMarker.style,{left:geometry[0]+'px',top:geometry[1]+'px',width:geometry[2]+'px',height:geometry[3]+'px'});
    }
    let inspecting=null;
    function seek(m,rec=null){distance=T.MathUtils.clamp(m,driveStart,driveEnd);inspecting=rec;autoFault=false;endNotified=false;lastHud=-Infinity;}
    return {layout,get active(){return active;},get playing(){return playing;},get distance(){return distance;},get inspected(){return inspecting;},get speed(){return speed;},set speed(v){speed=v;},
      enter(play,callback){onFrame=callback;active=true;playing=play;if(endNotified)seek(playbackStart);frame();},
      play(on){if(on&&endNotified)seek(playbackStart);playing=on;if(on){inspecting=null;autoFault=false;}frame();},
      seek(m){seek(m);frame();},inspect(rec){
        if(!bounds.has(rec.code))return;
        playing=false;seek(rec.m-(rec.type==='fan'?9:5),rec);
        focusMarker.dataset.status=rec.status;
        focusLabel.textContent=DB.STATUS[rec.status].name+' · '+rec.name+' '+rec.code+' · '+rec.detail;
        frame();
      },
      leave(){active=false;playing=false;inspecting=null;focusMarker.hidden=true;seek(playbackStart);},
      pick(ev){const r=twin.renderer.domElement.getBoundingClientRect();pointer.set((ev.clientX-r.left)/r.width*2-1,1-(ev.clientY-r.top)/r.height*2);ray.setFromCamera(pointer,camera);ray.far=90;
        ray.camera=camera;
        const hit=ray.intersectObjects(pickable.filter(mesh=>mesh.visible&&mesh.parent.visible),false)
          .find(h=>h.object.userData.record||h.object.userData.records?.[h.instanceId]);
        return hit?{userData:hit.object.userData.record||hit.object.userData.records[hit.instanceId]}:null;},
      frame,randomize(){fleet.randomize(DB.rng('driver-'+Date.now()));},dispose(){
        const geometries=new Set(),mats=new Set();
        scene.traverse(o=>{
          if(o.geometry)geometries.add(o.geometry);
          if(o.material)for(const m of [o.material].flat())mats.add(m);
          if(o.isInstancedMesh)o.dispose?.();
        });
        focusMarker.remove();geometries.forEach(g=>g.dispose());
        mats.forEach(m=>{if(m.map)textures.add(m.map);m.dispose();});
        textures.forEach(tex=>tex.dispose());
      }
    };
  }
  window.TunnelInterior={create:makeInterior};
})();
