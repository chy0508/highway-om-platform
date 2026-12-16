/* Entrance and exit planting at driver scale. Foliage and ground use the existing
   Poly Haven (CC0) cutout leaves and scrub textures. */
(function(){
  'use strict';
  const T=window.THREE, PI=Math.PI;

  // Build just three reusable meshes. Each has tapered forks and overlapping
  // cutout sprays attached to its branch tips, viewable from all directions.
  function plantGeometry(kind){
    const rng=DB.rng('portal-canopy-'+kind),bush=kind===2;
    const pos=[],uv=[],colors=[],indices=[],tips=[];
    const point=(angle,r,y)=>new T.Vector3(Math.cos(angle)*r,y,Math.sin(angle)*r);
    function limb(a,b,base,tip){
      const along=b.clone().sub(a).normalize();
      const right=along.clone().cross(new T.Vector3(1,0,0)).normalize();
      const front=along.clone().cross(right);
      const start=pos.length/3;
      for(let j=0;j<5;j++){
        const angle=2*PI*j/5;
        const radial=right.clone().multiplyScalar(Math.cos(angle)).addScaledVector(front,Math.sin(angle));
        for(const v of [a.clone().addScaledVector(radial,base),b.clone().addScaledVector(radial,tip)]){
          pos.push(v.x,v.y,v.z);uv.push(0,0);colors.push(.14,.105,.079);
        }
        const s=start+j*2,n=start+(j+1)%5*2;
        indices.push(s,n,s+1,n,n+1,s+1);
      }
    }
    const lean=kind===1 ? .25 : -.12;
    const root=new T.Vector3(0,-.34,0),joint=new T.Vector3(lean*.43,.77,.06),top=new T.Vector3(lean,2.35,-.07);
    if(!bush){limb(root,joint,.088,.056);limb(joint,top,.058,.018);}
    const branches=bush?6:9;
    for(let i=0;i<branches;i++){
      const a=i*2.4+rng()*.6,t=i/branches;
      const base=bush?root:joint.clone().lerp(top,t-.17);
      const span=(bush ? .72 : kind===1 ? .96 : 1.2)*(.82+rng()*.31)*(1-.38*t);
      const tip=base.clone().add(point(a,span,bush ? .51+.44*rng() : .56+.25*rng()));
      const fork=base.clone().lerp(tip,.56).add(point(a-.9,.11,.04));
      const twig=fork.clone().add(point(a+1.15,.4,.23));
      if(!bush){
        limb(base,fork,.034,.022);
        limb(fork,tip,.022,.009);
        limb(fork,twig,.015,.007);
      }
      tips.push(tip,twig);
    }
    const barkCount=indices.length;
    for(const tip of tips){
      const radius=.44+rng()*.28;
      for(let j=0;j<7;j++){
        const a=2.4*j+rng(),pitch=rng()*2.45-1.22;
        const center=tip.clone().add(point(a,.27, .48*rng()-.21));
        const right=point(a+PI/2,radius,0),up=point(a,radius*Math.sin(pitch),radius*Math.cos(pitch));
        const start=pos.length/3;
        const sun=.32+.46*(bush?tip.y:tip.y/2.8)+.22*Math.cos(a-PI)+rng()*.2;
        for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
          const p=center.clone().addScaledVector(right,u*2-1).addScaledVector(up,v*2-1);
          pos.push(p.x,p.y,p.z);uv.push(u,v);
          const light=sun*(.46+.64*v);
          colors.push(.25*light,.36*light,.23*light);
        }
        indices.push(start,start+1,start+2,start,start+2,start+3);
      }
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geo.setIndex(indices);geo.computeVertexNormals();
    if(barkCount)geo.addGroup(0,barkCount,0);
    geo.addGroup(barkCount,indices.length-barkCount,1);
    return geo;
  }

  // Batch by station, so passing a stand removes all its branches in one step.
  function forest(spots,plants){
    const tiles=new Map(),pose=new T.Object3D(),color=new T.Color();
    for(const spot of spots){
      const key=Math.floor(spot.x/64);
      if(!tiles.has(key))tiles.set(key,[[],[],[]]);
      tiles.get(key)[spot.kind].push(spot);
    }
    const stands=[];
    for(const [key,bins] of tiles){
      const group=new T.Group();
      bins.forEach((items,kind)=>{
        if(!items.length)return;
        const mesh=new T.InstancedMesh(plants.shapes[kind],plants.materials,items.length);
        items.forEach(({x,z,h,size,hue,yaw},index)=>{
          pose.position.set(x,h,z);pose.rotation.y=yaw;
          pose.scale.set(size,size*(.81+.38*hue),size*(.94+.09*Math.sin(yaw)));
          pose.updateMatrix();mesh.setMatrixAt(index,pose.matrix);
          color.setRGB(.46+.38*hue,.52+.38*hue,.52+.26*Math.cos(yaw));
          mesh.setColorAt(index,color);
        });
        mesh.frustumCulled=false;group.add(mesh);
      });
      stands.push({group,from:key*64,to:(key+1)*64});
    }
    return stands;
  }
  // Local coordinates: u runs away from the portal, z is relative to the road centre.
  // The verge and the roof meet at the wings. Never span the opening with a terrain face.
  function woodedApproach(end,away,margin,curve,soil,plants,rng){
    const group=new T.Group(), {smoothstep:smooth,lerp}=T.MathUtils;
    const half=126,step=2,cols=2*half/step+1;
    const phase=rng()*2*PI,limit=step*Math.ceil((margin+135)/step);
    function ground(u,z,roof=u<0){
      const r=Math.abs(z), bend=Math.sin(.054*u+.074*z+phase);
      const land=-.08 + smooth(r,6.6,23)*(3.9+1.6*bend+1.3*Math.cos(.12*u-.13*z))
        + smooth(r,12,54)*(12+5*bend+2.7*Math.sin(.091*z-.027*u))
        + smooth(r,38,110)*(19+8*Math.sin(u*.031+z*.03)+5*Math.cos(.085*z+.047*u));
      const crest=Math.max(8.96,land);
      if(roof)return crest+smooth(-u,0,54)*(19+6*bend+3*Math.cos(z*.13-u*.14))
        + smooth(-u,33,92)*(10+6*Math.cos(.046*z+phase));
      return lerp(land,crest,smooth(r,6.7,12.8)*(1-smooth(u,0,24)));
    }
    // Sample the same height field for trunks and low, spreading shrubs. A seeded
    // distribution keeps the tree line fixed on replay and distinct at each mouth.
    const spots=[],shade=new Map();
    function plant(u,z,shrub=false){
      const x=end+away*u,kind=shrub ? 2 : rng()<.53 ? 0 : 1;
      // The widest crown reaches 2.2 local units. Leave the shoulder and poles clear.
      const scale=shrub ? .58+rng()*.86 : 1.32+rng()*1.48;
      const size=u<0 ? scale : Math.min(scale,(Math.abs(z)-6.65)/2.2);
      const h=ground(u,z)-size*.08;
      spots.push({x,z:curve(x)+z,h,kind,size,hue:rng(),yaw:rng()*2*PI});
      // Bake soft shade at each root into the ground instead of a live shadow pass.
      const radius=2.15*size;
      for(let i=Math.ceil((u-radius)/step);i<=(u+radius)/step;i++){
        for(let j=Math.ceil((z-radius)/step);j<=(z+radius)/step;j++){
          const key=i*cols+j,light=.21+.79*smooth(Math.hypot(i*step-u,j*step-z),0,radius);
          shade.set(key,Math.min(shade.get(key)??1,light));
        }
      }
    }
    for(let i=0;i<208;i++)plant(-4-rng()*42,rng()*110-55);
    for(let i=0;i<48;i++)plant(-1.8-rng()*4,rng()*43-21,true);
    for(const side of [-1,1]){
      for(let i=0;i<64;i++){
        const u=3+rng()*(margin+46),r=11+rng()**1.45*43;
        for(let n=0;n<4;n++)plant(Math.max(1,u+12*rng()-6),side*(r+6*rng()-2));
      }
      for(let i=0;i<82;i++){
        const u=2+rng()*margin,r=7.8+rng()*6;
        for(let n=0;n<3;n++)plant(u+rng()*4,side*(r+2.6*rng()),true);
      }
      for(let i=0;i<42;i++)plant(1+rng()*26,side*(7.6+rng()*12),true);
    }
    const pos=[],uv=[],colors=[],idx=[];
    for(const [from,to,roof] of [[-96,0,true],[0,limit,false]]){
      for(let u=from;u<=to;u+=step){
        const x=end+away*u;
        for(let z=-half;z<=half;z+=step){
          const y=ground(u,z,roof),k=pos.length/3;
          pos.push(x,y,curve(x)+z);
          uv.push((u+.27*y)/11,(z+.33*y)/11);
          const verge=!roof && Math.abs(z)<=6 ? .57 : 1;
          const light=verge*(shade.get(u/step*cols+z/step)??1)*(.86+.14*Math.sin(.23*z+.11*u)*Math.cos(.26*u));
          colors.push(.64*light,.81*light,.86*light);
          if(u<to && z<half){
            const next=k+cols;
            if(away<0)idx.push(k,next,k+1,next,next+1,k+1);
            else idx.push(k,k+1,next,next,k+1,next+1);
          }
        }
      }
    }
    const terrain=new T.BufferGeometry();
    terrain.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    terrain.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    terrain.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    terrain.setIndex(idx);terrain.computeVertexNormals();
    const stands=forest(spots,plants);
    group.add(new T.Mesh(terrain,soil),...stands.map(s=>s.group));
    return {group,stands};
  }

  function create({length,roadMargin,t},curve,texture){
    const group=new T.Group();
    const soil=new T.MeshStandardMaterial({map:texture('network-ground-scrub.png'),vertexColors:true,roughness:1});
    const plants={
      shapes:[0,1,2].map(plantGeometry),
      materials:[
        new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}),
        new T.MeshBasicMaterial({map:texture('network-leaf-cluster.png'),vertexColors:true,side:T.DoubleSide,alphaTest:.38})
      ]
    };
    const areas=[0,length].map(end=>woodedApproach(end,end===0?-1:1,roadMargin,curve,soil,plants,DB.rng('approach-'+t.id+'-'+end)));
    group.add(...areas.map(area=>area.group));
    function update(distance){
      areas[0].group.visible=distance<12;
      areas[1].group.visible=distance>length-160;
      for(const area of areas)if(area.group.visible){
        for(const stand of area.stands)stand.group.visible=stand.to>distance-10 && stand.from<distance+390;
      }
    }
    return {group,update};
  }
  window.TunnelApproach={create};
})();
