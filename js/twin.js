/* ============================================================
 * 数字孪生场景引擎 · Three.js r128
 * 三级场景：macro(GIS宏观路网) → road(重点路段孪生) / tunnel(隧道孪生)
 * 单 RAF 循环 · 阻尼轨道控制 · 像素比封顶 · 材质/几何复用
 * ============================================================ */
(function () {
  'use strict';
  const D = window.DB;
  const instances = [];
  const overviewX = km => (km - (D.ROAD.start + D.ROAD.end) / 2) * 10;
  // Allocate more of the overview to enclosed sections while keeping the route endpoints fixed.
  // All models, labels and device locations use the same chainage mapping.
  const stations = [
    { km: D.ROAD.start, x: overviewX(D.ROAD.start) },
    ...D.TUNNELS.flatMap(({ start, end }) => {
      const middle = overviewX((start + end) / 2);
      const halfLength = (end - start) * 13;
      return [{ km: start, x: middle - halfLength }, { km: end, x: middle + halfLength }];
    }),
    { km: D.ROAD.end, x: overviewX(D.ROAD.end) }
  ];
  function KM2X(km) {
    if (km <= D.ROAD.start || km >= D.ROAD.end) return overviewX(km);
    const index = stations.findIndex(station => station.km >= km);
    const before = stations[index - 1], after = stations[index];
    return THREE.MathUtils.lerp(before.x, after.x, (km - before.km) / (after.km - before.km));
  }
  const centerZ = x => 16 * Math.sin(x * 0.011) + 6 * Math.sin(x * 0.027 + 1.3);
  const routeCorridor = TwinCorridor.create(centerZ, D.TUNNELS.map(t => ({
    start: KM2X(t.start), end: KM2X(t.end)
  })));

  function macroOverviewRadius(aspect) {
    // Reserve room for both endpoints at the default oblique camera angle.
    return Math.max(330, 305 * Math.cos(.5) / (Math.tan(25 * Math.PI / 180) * aspect * .92) + 130);
  }

  /* 重点路段（可下钻的道路孪生场景） */
  const ROAD_SCENES = [
    { id: 'RS-HUB', name: '青龙枢纽互通', km: 8.0, desc: '互通立交 · 情报板/摄像机密集区' },
    {
      id: 'RS-QL', name: '青岭隧道外路段', km: 17.2, desc: '隧道衔接段 · 洞口情报板/车速反馈',
      cameraFault: { code: 'CAM-104', status: 'offline', reason: '视频流中断', handling: '待处置' }
    },
    { id: 'RS-NL', name: '南岭隧道外路段', km: 30.6, desc: '长下坡衔接段 · 气象检测/摄像机' }
  ];
  const FEATURE_NODES = [
    { id: 'bridge', type: '桥梁', name: '青岭跨河桥', km: 22.74, offset: 23, color: '#80cff3', icon: 'road' },
    { id: 'tunnel', type: '隧道', name: '青岭隧道', km: 18.7, offset: -28, color: '#68e2cb', icon: 'cube' },
    { id: 'hub', type: '枢纽', name: '青龙枢纽互通', km: 8, offset: -28, color: '#ffd29b', icon: 'map' }
  ];

  function labelTexture(text, color, sub, three = window.THREE, background = 'rgba(8,26,51,0.82)') {
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    const fs = 30;
    ctx.font = `600 ${fs}px "Microsoft YaHei", sans-serif`;
    const w = Math.ceil(ctx.measureText(text).width) + 36;
    c.width = w; c.height = sub ? 84 : 56;
    const g = c.getContext('2d');
    g.fillStyle = background;
    g.beginPath(); g.roundRect ? g.roundRect(0, 0, c.width, c.height, 10) : g.rect(0, 0, c.width, c.height); g.fill();
    g.strokeStyle = color; g.lineWidth = 2; g.stroke();
    g.font = `600 ${fs}px "Microsoft YaHei", sans-serif`;
    g.fillStyle = '#eaf2fc'; g.textBaseline = 'middle';
    g.fillText(text, 18, sub ? 26 : c.height / 2);
    if (sub) { g.font = '20px "Microsoft YaHei"'; g.fillStyle = color; g.fillText(sub, 18, 60); }
    const t = new three.CanvasTexture(c);
    t.minFilter = three.LinearFilter;
    return { tex: t, aspect: c.width / c.height };
  }
  function markerTexture(color, ring) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    g.beginPath(); g.arc(32, 32, 22, 0, Math.PI * 2);
    g.fillStyle = 'rgba(8,26,51,.85)'; g.fill();
    g.lineWidth = 4; g.strokeStyle = color; g.stroke();
    g.beginPath(); g.arc(32, 32, 10, 0, Math.PI * 2); g.fillStyle = color; g.fill();
    if (ring) { g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.lineWidth = 2; g.strokeStyle = ring; g.stroke(); }
    const t = new THREE.CanvasTexture(c); t.minFilter = THREE.LinearFilter;
    return t;
  }
  function warningPinTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 96;
    const ctx = canvas.getContext('2d');
    ctx.beginPath();
    ctx.arc(48, 48, 41, 0, Math.PI * 2);
    ctx.fillStyle = '#c51e31';
    ctx.fill();
    ctx.strokeStyle = '#551321';
    ctx.lineWidth = 10;
    ctx.stroke();
    ctx.strokeStyle = '#fff4f3';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 66px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', 48, 49);
    const texture = new THREE.CanvasTexture(canvas);
    texture.encoding = THREE.sRGBEncoding;
    texture.minFilter = THREE.LinearFilter;
    return texture;
  }
  /* 共享几何/材质缓存（复用，避免重复创建） */
  const GEO = {};
  function geo(key, make) { if (!GEO[key]) GEO[key] = make(); return GEO[key]; }

  const SECTION_BACKDROP = 0x0a1424;
  function sectionDraftingSurface(three, scene, size, depth, elevation) {
    // 底板采用洞内网格的色调，避免设施照明改变外部背景。
    const ground = new three.Mesh(new three.PlaneGeometry(size, depth),
      new three.MeshBasicMaterial({ color: new three.Color(0x364c69).convertSRGBToLinear() }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = elevation;
    const grid = new three.GridHelper(size, size / 10, 0x14335c, 0x0e2544);
    grid.position.y = elevation + .1;
    grid.material.transparent = true;
    grid.material.opacity = .4;
    scene.add(ground, grid);
    return [ground, grid];
  }

  class Twin {
    constructor(el, opts) {
      this.el = el; this.opts = opts || {};
      this.mode = this.opts.mode === 'road' ? 'road' : this.opts.mode === 'tunnel' ? 'tunnel' : this.opts.mode === 'room' ? 'room' : (this.opts.mode === 'bim' ? 'tunnel' : 'macro');
      this.sceneKey = this.opts.sceneKey || (this.mode === 'tunnel' ? 'QL' : this.mode === 'room' ? 'MR-01' : 'RS-QL');
      if(this.mode==='tunnel')this.boreLayout=TunnelLayout.create(D.TUNNELS.find(t=>t.id===this.sceneKey)||D.TUNNELS[0],D.devices,D.events);
      this.time = this.opts.time || (this.mode === 'macro' ? 'day' : 'night');
      this.dead = false;
      this.layers = { monitor: true, comm: true, toll: true, power: true, tunnel: true, room: true, events: true, tasks: true };
      this.equip = { cam: true, vms: true, fan: true, light: true, power: true };
      this.labelsOn = true;
      this.traffic = this.mode === 'macro' ? 26 : 30;
      this.fogAmt = 0.5;
      this.pickables = []; this.pulses = []; this.spinners = [];
      this.labelSprites = []; this.equipGroups = {}; this.nightMats = []; this.dayLights = []; this.nightLights = [];
      this.clock = new THREE.Clock();
      this.lastInteract = 0;
      this.autoRotate = this.opts.autoRotate !== false;
      try { this.init(); } catch (e) { console.error('Twin init failed', e); this.fallback(); }
      instances.push(this);
      Twin.active = this;
    }
    init() {
      if (!window.THREE) throw new Error('THREE missing');
      const W = this.el.clientWidth || 800, H = this.el.clientHeight || 480;
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
      this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
      this.renderer.setSize(W, H);
      this.renderer.outputEncoding = THREE.sRGBEncoding;
      this.renderer.domElement.className = 'twin-canvas';
      this.el.appendChild(this.renderer.domElement);
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(50, W / H, 0.5, 2600);
      const M = this.mode;
      const roomPose = M === 'room' ? TwinRoom.overviewPose(this.camera.aspect) : null;
      this.target = new THREE.Vector3(roomPose?.x ?? 0, roomPose?.y ?? (M === 'macro' ? 4 : 0), roomPose?.z ?? 0);
      this.targetGoal = this.target.clone();
      const preset = roomPose || (M === 'macro' ? { r: macroOverviewRadius(this.camera.aspect), theta: 0.5, phi: 0.94 } : M === 'road' ? { r: 120, theta: 0.35, phi: 1.12 } : { r: 120, theta: 0.85, phi: 1.05 });
      this.sph = Object.assign({}, preset); this.goal = Object.assign({}, preset);
      this.rMin = M === 'macro' ? 40 : M === 'room' ? 6 : 14; this.rMax = M === 'macro' ? Math.max(720, preset.r * 1.2) : M === 'room' ? 140 : 300;
      this.buildLights();
      if (M === 'macro') this.buildMacro(); else if (M === 'road') this.buildRoad(); else if (M === 'room') this.buildRoom(); else this.buildTunnel();
      if (this.opts.terrain && this.detailDraftingSurface) this.setDetailTerrain(true);
      this.applyTime();
      this.applyFog();
      this.bindControls();
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(this.el);
      this.loop();
      if (this.opts.focus) setTimeout(() => { if (!this.dead && !this.drive?.active) this.focus(this.opts.focus); }, 400);
    }
    buildLights() {
      const S = this.scene;
      this.hemi = new THREE.HemisphereLight(0xbfd9ff, 0x6b5a42, 0.9); S.add(this.hemi);
      this.sun = new THREE.DirectionalLight(0xfff0d0, 1.25); this.sun.position.set(220, 320, 140); S.add(this.sun);
      this.rim = new THREE.DirectionalLight(0x7fb0ff, 0.35); this.rim.position.set(-200, 120, -180); S.add(this.rim);
      this.amb = new THREE.AmbientLight(0x22364f, 0.5); S.add(this.amb);
    }
    applyTime() {
      const day = this.time === 'day';
      const M = this.mode;
      if (M === 'macro') {
        const terrain = this.routeLandscape?.visible;
        this.scene.background = new THREE.Color(day ? (terrain ? 0xbacbd9 : 0xc5cfda) : 0x060f22);
        if (this.routeSky) this.routeSky.visible = day && terrain;
        this.hemi.intensity = day ? (terrain ? .86 : .7) : .25;
        this.hemi.color.set(day ? 0xbfd9ff : 0x2a4a7c);
        this.hemi.groundColor.set(day ? 0x8a7a5a : 0x0a1424);
        this.sun.intensity = day ? (terrain ? 1.34 : .95) : .18;
        this.sun.color.set(day ? 0xfff0d0 : 0x8fb4ff);
        this.rim.intensity = day ? 0.35 : 0.5;
        this.amb.intensity = day ? 0.5 : 0.4;
      } else if (M === 'road') {
        this.scene.background = new THREE.Color(day && this.detailLandscape?.visible ? 0xb2c9da : SECTION_BACKDROP);
        this.hemi.intensity = day ? 0.9 : 0.22;
        this.hemi.color.set(day ? 0xbfd9ff : 0x24406e);
        this.hemi.groundColor.set(day ? 0x6b6b60 : 0x060d18);
        this.sun.intensity = day ? 1.2 : 0.12;
        this.sun.color.set(day ? 0xfff0d0 : 0x6f9fff);
        this.rim.intensity = day ? 0.3 : 0.55;
        this.amb.intensity = day ? 0.5 : 0.42;
      } else if (M === 'room') {
        this.scene.background = new THREE.Color(SECTION_BACKDROP);
        this.hemi.intensity = 0.55; this.hemi.color.set(0x9fb8d8); this.hemi.groundColor.set(0x333a42);
        this.sun.intensity = 0.12; this.rim.intensity = 0.25; this.rim.color.set(0x7fb0ff);
        this.amb.intensity = 0.55;
        if (this.roomLightLevel != null) this.applyRoomLight();
      } else {
        const outdoor = day && this.detailLandscape?.visible;
        this.scene.background = new THREE.Color(outdoor ? 0xb2c9da : SECTION_BACKDROP);
        this.hemi.intensity = outdoor ? 0.69 : 0.4;
        this.sun.intensity = outdoor ? 0.8 : 0.25;
        this.amb.intensity = 0.55;
      }
      // 夜间发光元素
      this.nightMats.forEach(m => { m.emissiveIntensity = day ? m.userData.dayI : m.userData.nightI; });
      if (this.windowMesh) this.windowMesh.visible = !day;
      if (this.starPoints) this.starPoints.visible = !day || (M !== 'macro' && !this.detailLandscape?.visible);
      if (this.streetLights) this.streetLights.forEach(l => { l.intensity = day ? 0 : l.userData.ni; });
    }
    applyFog() {
      const M = this.mode;
      const base = this.detailLandscape?.visible ? (M === 'road' ? [224, 580] : [175, 530]) :
        M === 'macro' ? [420, 1100] : M === 'road' ? [120, 420] : M === 'room' ? [98, 260] : [90, 320];
      const f = 1.6 - this.fogAmt * 1.2; // 0→1.6(清) 1→0.4(浓)
      const col = this.scene.background;
      this.scene.fog = new THREE.Fog(col.getHex(), base[0] * f, base[1] * f);
    }
    addLabel(text, color, sub, x, y, z, scale, background) {
      const THREE = this.three || window.THREE;
      const lb = labelTexture(text, color, sub, THREE, background);
      const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: lb.tex, transparent: true, depthTest: false }));
      spr.scale.set(lb.aspect * scale, scale, 1);
      spr.position.set(x, y, z);
      this.scene.add(spr); this.labelSprites.push(spr);
      return spr;
    }
    addPulse(x, y, z, color, base) {
      const ring = new THREE.Mesh(geo('pulse', () => new THREE.RingGeometry(1, 1.5, 32)), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(x, y, z);
      this.scene.add(ring); this.pulses.push({ mesh: ring, t: Math.random() * 2, base: base || 4 });
      return ring;
    }
    regEquip(key, obj) {
      if (!this.equipGroups[key]) { this.equipGroups[key] = new THREE.Group(); this.scene.add(this.equipGroups[key]); }
      this.equipGroups[key].add(obj);
      return obj;
    }
    nightMat(mat, dayI, nightI) { mat.userData = { dayI, nightI }; this.nightMats.push(mat); return mat; }

    /* ================= 宏观 GIS 路网 ================= */
    buildMacro() {
      const S = this.scene;
      const r = D.rng('macro-env');
      const anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      this.routeLandscape = routeCorridor.landscape(anisotropy);
      this.routeSky = routeCorridor.daylightSky();
      S.add(this.routeLandscape, this.routeSky);
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.shadowMap.autoUpdate = false;
      this.sun.position.set(135, 345, -205);
      const shadow = this.sun.shadow;
      shadow.mapSize.set(2048, 2048);
      Object.assign(shadow.camera, { left: -354, right: 354, top: 238, bottom: -238, near: 35, far: 860 });
      shadow.camera.updateProjectionMatrix();
      shadow.normalBias = .095;
      shadow.bias = -.00018;
      this.routeLandscape.children[0].castShadow = true;
      this.routeGrid = new THREE.GridHelper(920, 92, 0x71869a, 0x99adbb);
      this.routeGrid.material.transparent = true;
      this.routeGrid.material.opacity = .42;
      this.routeGrid.position.y = -.5;
      S.add(this.routeGrid);
      this.routeGroundAnchors = [];
      this.routeHighlights = [];
      const groundAnchor = (object, rise) => {
        this.routeGroundAnchors.push({ object, base: object.position.y, rise });
      };
      // 星空（夜）
      const starGeo = new THREE.BufferGeometry(); const sp = [];
      const rs = D.rng('stars');
      for (let i = 0; i < 400; i++) { const a = rs() * Math.PI * 2, e = rs() * Math.PI * 0.45, rad = 900 + rs() * 300; sp.push(rad * Math.cos(a) * Math.cos(e), 140 + rad * Math.sin(e) * 0.5, rad * Math.sin(a) * Math.cos(e)); }
      starGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
      this.starPoints = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0x9fc4e8, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.7 }));
      S.add(this.starPoints);
      // 城区高层（实例化）+ 窗光
      const hiGeo = geo('hi', () => new THREE.BoxGeometry(10, 1, 10));
      const hiMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x8f9194).convertSRGBToLinear(), roughness: 0.8 });
      const hiCount = 18;
      const hi = new THREE.InstancedMesh(hiGeo, hiMat, hiCount);
      const winGeo = geo('win', () => new THREE.BoxGeometry(10.3, 1, 10.3));
      const winMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.85 });
      const win = new THREE.InstancedMesh(winGeo, winMat, hiCount);
      const m4 = new THREE.Matrix4(); const q = new THREE.Quaternion(); const sc = new THREE.Vector3(); const pv = new THREE.Vector3();
      for (let i = 0; i < hiCount; i++) {
        const x = -246 + r() * 88, z = centerZ(x) - 30 - r() * 7;
        if (routeCorridor.height(x,z) < -.6) { i--; continue; }
        const h = 8 + r() * 15, base = routeCorridor.height(x,z) - 1.5;
        pv.set(x, base + h / 2, z); sc.set(.65, h, .65); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 0.4);
        m4.compose(pv, q, sc); hi.setMatrixAt(i, m4);
        pv.set(x, base + h * .55, z); sc.set(.65, h * .5, .65); m4.compose(pv, q, sc); win.setMatrixAt(i, m4);
      }
      this.routeLandscape.add(hi, win); this.windowMesh = win;
      // 民居（白墙蓝顶，实例化两层）
      const houseGeo = geo('house', () => new THREE.BoxGeometry(7, 5, 7));
      const houseMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0xa49d8e).convertSRGBToLinear(), roughness: 0.85 });
      const roofGeo = geo('roof', () => new THREE.ConeGeometry(5.4, 3, 4));
      const roofMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x556675).convertSRGBToLinear(), roughness: 0.7, flatShading: true });
      const hn = 36;
      const houses = new THREE.InstancedMesh(houseGeo, houseMat, hn);
      const roofs = new THREE.InstancedMesh(roofGeo, roofMat, hn);
      for (let i = 0; i < hn; i++) {
        const side = r() > 0.5 ? 1 : -1;
        const x = -280 + r() * 560, z = centerZ(x) + side * (26 + r() * 14);
        const base = routeCorridor.height(x,z);
        if (base < -.6) { i--; continue; }
        pv.set(x, base + 2.1, z); sc.set(1, 1, 1); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * Math.PI);
        m4.compose(pv, q, sc); houses.setMatrixAt(i, m4);
        pv.set(x, base + 6, z); m4.compose(pv, q, sc); roofs.setMatrixAt(i, m4);
      }
      this.routeLandscape.add(houses, roofs);
      [hi, houses, roofs].forEach(mesh => { mesh.castShadow = true; mesh.receiveShadow = true; });
      this.routeLandscape.add(routeCorridor.forest(D.rng('macro-forest'), anisotropy, () => {
        if (!this.dead && this.routeLandscape.visible) this.renderer.shadowMap.needsUpdate = true;
      }));
      const engineering = routeCorridor.engineering(anisotropy);
      engineering.forEach(group => group.traverse(mesh => {
        if (mesh.isMesh && !mesh.material.isMeshBasicMaterial) mesh.receiveShadow = true;
      }));
      S.add(...engineering);
      // 隧道山体 + 洞口 + 标签 + 下钻热区
      const stone = routeCorridor.portalStone(anisotropy);
      D.TUNNELS.forEach(t => {
        const cx = KM2X((t.start + t.end) / 2), cz = centerZ(cx);
        const len = KM2X(t.end) - KM2X(t.start);
        S.add(routeCorridor.portal(KM2X(t.start), false, t.name, stone), routeCorridor.portal(KM2X(t.end), true, t.name, stone));
        const spr = this.addLabel(t.name, t.hero ? '#4fd8f0' : '#cfe0f5', D.kmText(t.start) + '—' + D.kmText(t.end) + ' · 点击进入隧道孪生', cx, 52, cz, 10);
        spr.userData = { kind: 'tunnel', code: t.id, name: t.name };
        this.pickables.push(spr);
        const pick = new THREE.Mesh(new THREE.BoxGeometry(len, 34, 26), new THREE.MeshBasicMaterial({ visible: false }));
        pick.position.set(cx, 14, cz);
        pick.userData = { kind: 'tunnel', code: t.id, name: t.name };
        S.add(pick); this.pickables.push(pick);
        if (t.hero) this.routeHighlights.push(this.addPulse(cx, 8.2, cz, 0x4fd8f0, 7));
      });
      // 重点路段热区
      ROAD_SCENES.forEach(rs => {
        const x = KM2X(rs.km), z = centerZ(x);
        const spr = this.addLabel(rs.name, '#ffd24a', rs.desc + ' · 点击进入路段孪生', x, 26, z + 16, 8);
        spr.userData = { kind: 'roadsec', code: rs.id, name: rs.name };
        this.pickables.push(spr);
        const pick = new THREE.Mesh(new THREE.BoxGeometry(24, 16, 14), new THREE.MeshBasicMaterial({ visible: false }));
        pick.position.set(x, 8, z); pick.userData = { kind: 'roadsec', code: rs.id, name: rs.name };
        S.add(pick); this.pickables.push(pick);
        this.routeHighlights.push(this.addPulse(x, 8.2, z, 0xffd24a, 5));
      });
      // Detailed node markers are independent of the overview models and drilldown areas.
      FEATURE_NODES.forEach(node => {
        const x = KM2X(node.km), z = centerZ(x) + node.offset;
        const y = Math.max(28, routeCorridor.height(x, z) + 10);
        const marker = this.addLabel(node.type + '近景', node.color, node.name + ' · ' + D.kmText(node.km), x, y, z, 8);
        marker.userData = { kind: 'feature-node', code: node.id, name: node.name };
        this.pickables.push(marker);
      });
      // 收费站
      D.TOLLS.forEach(ts => {
        const x = KM2X(ts.km), z = centerZ(x) + 16;
        const rise = Math.max(0, routeCorridor.height(x, z));
        const grp = new THREE.Group();
        groundAnchor(grp, rise);
        const apron = new THREE.Mesh(new THREE.BoxGeometry(12, .3, 24), new THREE.MeshStandardMaterial({ color: 0x4a4d50, roughness: .9 }));
        apron.position.set(x, .25, z);
        const canopy = new THREE.Mesh(new THREE.BoxGeometry(7, .68, 22), new THREE.MeshStandardMaterial({ color: 0x58748a, roughness: 0.6 }));
        canopy.position.set(x, 6.1, z); grp.add(apron, canopy);
        [-9, -3, 3, 9].forEach(dz => {
          const p = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 6, 6), new THREE.MeshStandardMaterial({ color: 0x9aa0a6 }));
          p.position.set(x, 3.1, z + dz); grp.add(p);
        });
        S.add(grp);
        const spr = this.addLabel(ts.name, '#b79df7', null, x, 16, z, 6);
        groundAnchor(spr, rise);
        spr.userData = { kind: 'toll', code: ts.id, name: ts.name }; this.pickables.push(spr);
        const pick = new THREE.Mesh(new THREE.BoxGeometry(10, 12, 24), new THREE.MeshBasicMaterial({ visible: false }));
        pick.position.set(x, 5, z); pick.userData = { kind: 'toll', code: ts.id, name: ts.name };
        groundAnchor(pick, rise);
        S.add(pick); this.pickables.push(pick);
      });
      // 机房
      const utilityRoom = routeCorridor.utilityRoom();
      D.ROOMS.forEach(rm => {
        const x = KM2X(rm.km), z = centerZ(x) - 20;
        const rise = Math.max(0, routeCorridor.height(x, z));
        const b = utilityRoom.clone();
        b.position.set(x, 0, z); S.add(b);
        groundAnchor(b, rise);
        const spr = this.addLabel(rm.name, '#cfe0f5', '点击进入机房孪生', x, 12, z, 5.5);
        groundAnchor(spr, rise);
        spr.userData = { kind: 'room', code: rm.id, name: rm.name }; this.pickables.push(spr);
        const pick = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial({ visible: false }));
        pick.position.set(x, 4, z); pick.userData = { kind: 'room', code: rm.id, name: rm.name };
        groundAnchor(pick, rise);
        S.add(pick); this.pickables.push(pick);
        if (rm.id === 'MR-01') {
          const pulse = this.addPulse(x, .2, z, 0x19e3ff, 5);
          groundAnchor(pulse, rise);
          this.routeHighlights.push(pulse);
        }
      });
      // 桩号
      for (const km of [0, 10, 20, 30, 40, 50, D.ROAD.end]) {
        const x = KM2X(km), z = centerZ(x);
        const label = this.addLabel(D.kmText(km), '#5a7ba6', null, x, 1.5, z + 24, 4);
        groundAnchor(label, Math.max(0, routeCorridor.height(x, z + 24) + .5));
      }
      // 设备点位（专业图层）
      this.markerGroups = {};
      const texCache = {};
      const sample = D.devices.filter((d, i) => D.HERO[d.code] || i % 7 === 0);
      Object.keys(D.CATS).forEach(c => { this.markerGroups[c] = new THREE.Group(); S.add(this.markerGroups[c]); });
      this.deviceMarkers = new Map();
      this.addDeviceMarker = d => {
        const key = d.cat + '|' + d.status;
        if (!texCache[key]) {
          const col = d.status === 'offline' ? '#94a3b8' : d.status === 'warn' ? '#f59e0b' : D.CATS[d.cat].color;
          texCache[key] = markerTexture(col, d.status !== 'online' ? '#ef4444' : null);
        }
        const x = KM2X(d.km);
        const spr = new THREE.Sprite(new THREE.SpriteMaterial({
          map: texCache[key], transparent: true, depthWrite: false, sizeAttenuation: false
        }));
        const sz = D.HERO[d.code] ? .017 : .013;
        spr.scale.set(sz, sz, 1);
        spr.position.set(...routeCorridor.lateralPoint(x, d.direction === '南向' ? 6 : -6, 10.4));
        spr.userData = { kind: 'device', code: d.code, name: d.name };
        this.markerGroups[d.cat].add(spr); this.pickables.push(spr);
        this.deviceMarkers.set(d.code, spr);
        return spr;
      };
      sample.forEach(this.addDeviceMarker);
      // 事件光柱
      this.eventGroup = new THREE.Group(); S.add(this.eventGroup);
      D.events.filter(D.isOpenMajor).forEach((e, i) => {
        const x = KM2X(e.km), z = centerZ(x) + (i ? 9 : -9);
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.6, 42, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
        beam.position.set(x, 29, z);
        const pulse = this.addPulse(x, 8.2, z, 0xef4444, 8);
        this.eventGroup.add(beam, pulse);
        this.routeHighlights.push(beam, pulse);
        const spr = this.addLabel('⚠ ' + e.name, '#ff9d9d', e.id + ' · 影响' + e.affected.length + '台', x, 52, z, 7);
        spr.userData = { kind: 'event', code: e.id, name: e.name };
        this.eventGroup.add(spr); this.pickables.push(spr);
        const pick = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 44, 8), new THREE.MeshBasicMaterial({ visible: false }));
        pick.position.set(x, 28, z); pick.userData = { kind: 'event', code: e.id, name: e.name };
        this.eventGroup.add(pick); this.pickables.push(pick);
      });
      // 任务点
      this.taskGroup = new THREE.Group(); S.add(this.taskGroup);
      D.tasks.forEach(t => {
        const x = KM2X(t.km);
        const spr = new THREE.Sprite(new THREE.SpriteMaterial({
          map: markerTexture('#8b5cf6'), transparent: true, depthWrite: false, sizeAttenuation: false
        }));
        spr.scale.set(.013, .013, 1);
        spr.position.set(...routeCorridor.lateralPoint(x, -8, 10.4));
        spr.userData = { kind: 'task', code: t.id, name: t.type };
        this.taskGroup.add(spr); this.pickables.push(spr);
      });
      // 高架车流
      this.routeTraffic = TwinTraffic.create(S, routeCorridor, 24);
      this.routeTraffic.randomize(D.rng('macro-cars'));
      this.routeTraffic.setCount(this.traffic);
      this.setRouteTerrain(this.opts.terrain !== false);
    }

    /* ================= 重点路段孪生（开放高速） ================= */
    buildRoad() {
      const S = this.scene;
      const L = 260, HALF = L / 2;
      const rs = ROAD_SCENES.find(x => x.id === this.sceneKey) || ROAD_SCENES[1];
      this.detailDraftingSurface = sectionDraftingSurface(THREE, S, 600, 300, -6);
      const m4 = new THREE.Matrix4();
      // 高架桥面 + 桥墩
      const deck = new THREE.Mesh(new THREE.BoxGeometry(L, 1.2, 24), new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.95 }));
      deck.position.y = -0.6; S.add(deck);
      const pierGeo = geo('rpier', () => new THREE.BoxGeometry(2.6, 6, 2.6));
      const piers = new THREE.InstancedMesh(pierGeo, new THREE.MeshStandardMaterial({ color: 0x6f747c, roughness: 0.9 }), 14);
      for (let i = 0; i < 14; i++) {
        piers.setMatrixAt(i, m4.makeTranslation(-HALF + 8 + i * 19, -3.6, 0));
      }
      S.add(piers);
      // 混凝土护栏（浅灰，两侧）
      [-12, 12].forEach(z => {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(L, 1.1, 0.7), new THREE.MeshStandardMaterial({ color: 0xb9bcc2, roughness: 0.8 }));
        bar.position.set(0, 0.55, z); S.add(bar);
      });
      // 车道虚线（实例化）
      const dashGeo = geo('rdash', () => new THREE.BoxGeometry(3, 0.06, 0.22));
      const dashMat = new THREE.MeshBasicMaterial({ color: 0xe8eef5, transparent: true, opacity: 0.85 });
      const dashCount = 4 * 40;
      const dashes = new THREE.InstancedMesh(dashGeo, dashMat, dashCount);
      let di = 0;
      [-4.2, -7.8, 4.2, 7.8].forEach(z => {
        for (let i = 0; i < 40; i++) { m4.makeTranslation(-HALF + 3 + i * 6.5, 0.03, z); dashes.setMatrixAt(di++, m4); }
      });
      S.add(dashes);
      // 边缘实线
      [-11, -0.6, 0.6, 11].forEach(z => {
        const line = new THREE.Mesh(new THREE.BoxGeometry(L, 0.06, 0.18), new THREE.MeshBasicMaterial({ color: Math.abs(z) > 5 ? 0xf5f7fa : 0xffd24a, transparent: true, opacity: 0.8 }));
        line.position.set(0, 0.03, z); S.add(line);
      });
      const roadModels = TwinRoadModels.build(S, L, rs, D.rng('road-median-' + rs.id));
      this.roadMedianPlants = roadModels.plants;
      this.streetLights = roadModels.lights;
      this.nightMat(roadModels.lampLens, .035, 1.4);
      this.regEquip('vms', roadModels.vms);
      this.regEquip('light', roadModels.lamps);
      this.regEquip('cam', roadModels.cameras);

      this.roadFocus = new Map();
      for (const { model, code, name, facing } of roadModels.devices) {
        this.roadFocus.set(code, { position: model.position, facing });
        const fault = rs.cameraFault?.code === code ? rs.cameraFault : null;
        const selection = { kind: 'device', code, name };
        if (fault) {
          selection.status = fault.status;
          selection.name += ' · ' + D.STATUS[fault.status].name;
        }
        model.traverse(object => {
          if (!object.isMesh) return;
          object.userData = selection;
          this.pickables.push(object);
        });
        if (fault) {
          const { x, y, z } = model.position;
          const pinHeight = 1.05, cardHeight = 5.1;
          const overlaySelection = { ...selection, hideTip: true };
          const alert = this.addLabel(code + ' · 摄像机离线', '#fff0ef', fault.reason + ' · ' + fault.handling,
            x, y + cardHeight, z, .052, '#a71928');
          alert.userData = overlaySelection;
          alert.material.map.encoding = THREE.sRGBEncoding;
          alert.material.sizeAttenuation = false;
          alert.material.depthWrite = false;
          alert.material.fog = false;
          alert.renderOrder = 3;
          const pin = new THREE.Sprite(new THREE.SpriteMaterial({
            map: warningPinTexture(), sizeAttenuation: false, depthTest: false, depthWrite: false,
            fog: false, transparent: true
          }));
          pin.position.set(x, y + pinHeight, z);
          pin.scale.set(.032, .032, 1);
          pin.userData = overlaySelection;
          pin.renderOrder = 4;
          const leader = new THREE.Mesh(
            new THREE.CylinderGeometry(.065, .065, cardHeight - pinHeight, 8),
            new THREE.MeshBasicMaterial({ color: new THREE.Color('#e42b3d').convertSRGBToLinear(),
              depthTest: false, depthWrite: false, fog: false, transparent: true })
          );
          leader.position.set(x, y + (cardHeight + pinHeight) / 2, z);
          leader.renderOrder = 2;
          roadModels.cameras.add(alert, pin, leader);
          this.labelSprites.push(pin, leader);
          this.pickables.push(alert, pin);
        }
      }
      roadModels.vms.add(this.addLabel('情报板 VMS-01/02', '#39ff8e', '', -40, 10, 0, 1.85));
      if (!rs.cameraFault) roadModels.cameras.add(this.addLabel('摄像机 CAM-101~104', '#7fb0ff', '', 20, 9.1, 0, 1.85));

      const met = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(.18, .24, 8, 8),
        new THREE.MeshStandardMaterial({ color: 0x8f959c, roughness: .6 }));
      pole.position.set(100, 4, -12);
      met.add(pole);
      const detector = new THREE.Mesh(new THREE.BoxGeometry(1, 1.4, 1),
        new THREE.MeshStandardMaterial({ color: 0xe8e6df }));
      detector.position.set(100, 8, -12);
      detector.userData = { kind: 'device', code: 'MET-01', name: '气象检测器 MET-01' };
      met.add(detector);
      this.pickables.push(detector);
      this.roadFocus.set('MET-01', { position: detector.position, facing: 1 });
      this.regEquip('power', met);

      this.routeTraffic = TwinTraffic.create(S, TwinTraffic.straightPath(HALF, .012), 40, {
        lanes: [2.4, -2.4, 6, -6, 9.6, -9.6], scale: 1.22
      });
      this.routeTraffic.randomize(D.rng('road-cars-' + rs.id));
      this.routeTraffic.setCount(this.traffic);

      // 场景标签
      this.addLabel(rs.name, '#4fd8f0', D.kmText(rs.km) + ' · ' + rs.desc, 0, 9, -15, 3.4);
    }

    /* ================= 隧道孪生（洞内机电） ================= */
    buildTunnel() {
      const THREE = this.three || window.THREE;
      const geometry = this.three ? this.sharedGeometry : geo;
      const S = this.scene;
      const L = 180;
      const t = D.TUNNELS.find(x => x.id === this.sceneKey) || D.TUNNELS[0];
      const approachLength = this.boreLayout ? L*this.boreLayout.roadMargin/t.length : 0;
      const chainageX = km => L*((km-t.start)/(t.end-t.start)-.5);
      const qingling = t.id === 'QL';
      const lightingEvent = D.events.find(e => e.id === 'EV-1123-02');
      const zoneFault = qingling && lightingEvent && D.isOpenMajor(lightingEvent);
      this.tunnelFocus = new Map();
      this.draftingSurface = sectionDraftingSurface(THREE, S, 400, 220, -5.6);
      this.detailDraftingSurface = this.draftingSurface;
      // 混凝土衬砌壳体（上半圆筒）
      const shell = new THREE.Mesh(new THREE.CylinderGeometry(10, 10, L, 32, 1, true, 0, Math.PI), new THREE.MeshStandardMaterial({ color: 0x8f9298, roughness: 0.9, side: THREE.BackSide }));
      shell.rotation.z = Math.PI / 2; shell.position.y = -1.5; S.add(shell);
      // 衬砌环肋
      for (let i = 0; i <= 12; i++) {
        const rib = new THREE.Mesh(new THREE.TorusGeometry(10, 0.3, 6, 28, Math.PI), new THREE.MeshStandardMaterial({ color: 0x6f747c, roughness: 0.8 }));
        rib.rotation.y = Math.PI / 2; rib.position.set(-L / 2 + i * 15, -1.5, 0); S.add(rib);
      }
      // 洞口端墙 + 光
      [-L / 2, L / 2].forEach(x => {
        const portal = new THREE.Mesh(new THREE.TorusGeometry(10, 1.2, 8, 28, Math.PI), new THREE.MeshStandardMaterial({ color: 0xb9bcc2, roughness: 0.8 }));
        portal.rotation.y = Math.PI / 2; portal.position.set(x, -1.5, 0); S.add(portal);
        const glow = new THREE.PointLight(0xbfd9ff, 0.8, 40); glow.position.set(x, 2, 0); S.add(glow);
      });
      // 路面
      const deckThickness = .6;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(L, deckThickness, 13), new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.95 }));
      deck.position.y = -4.6; S.add(deck);
      [-7.4, 7.4].forEach(z => {
        const walk = new THREE.Mesh(new THREE.BoxGeometry(L, 1.1, 1.8), new THREE.MeshStandardMaterial({ color: 0x9aa0a6 }));
        walk.position.set(0, -4.1, z); S.add(walk);
        const edge = new THREE.Mesh(new THREE.BoxGeometry(L, 0.12, 0.15), new THREE.MeshBasicMaterial({ color: 0x00b8d9 }));
        edge.position.set(0, -3.5, z + (z > 0 ? -0.9 : 0.9)); S.add(edge);
      });
      const dashGeo = geometry('tdash', () => new THREE.BoxGeometry(3, 0.06, 0.22));
      const dashes = new THREE.InstancedMesh(dashGeo, new THREE.MeshBasicMaterial({ color: 0xe8eef5, transparent: true, opacity: 0.8 }), 30);
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < 30; i++) { m4.makeTranslation(-L / 2 + 3 + i * 6, -4.25, 0); dashes.setMatrixAt(i, m4); }
      S.add(dashes);
      [-5.8, 5.8].forEach(z => {
        const line = new THREE.Mesh(new THREE.BoxGeometry(L, 0.06, 0.2), new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.7 }));
        line.position.set(0, -4.25, z); S.add(line);
      });
      // 照明分区
      this.zoneMeshes = {};
      const zones = ['Z-01', 'Z-02', 'Z-03', 'Z-04', 'Z-05', 'Z-06'];
      const zoneNames = ['入口段', '过渡段', '中间段', '中间段', '中间段', '出口段'];
      const limits=[0,90,240,t.length*.59,t.length*.77,t.length-60,t.length];
      const lightGrp = new THREE.Group(); S.add(lightGrp); this.equipGroups.light = lightGrp;
      zones.forEach((z, i) => {
        const x0 = L*((limits[i]+limits[i+1])/(2*t.length)-.5);
        const width = L*(limits[i+1]-limits[i])/t.length*.92;
        const bad = zoneFault && z === 'Z-03';
        const zoneSelection = { kind: qingling ? 'zone' : 'schematic', code: z, name: z + ' 照明分区（' + zoneNames[i] + '）' };
        this.tunnelFocus.set(z, x0);
        const stripMat = new THREE.MeshStandardMaterial({ color: bad ? 0x3a2a2a : 0xfff2d8, emissive: bad ? 0x220000 : 0xffd28a, emissiveIntensity: bad ? 0.15 : (i < 2 ? 1.5 : i === 2 ? 1.1 : 0.9) });
        const grp = new THREE.Group();
        [-6.2, 6.2].forEach(zz => {
          const strip = new THREE.Mesh(new THREE.BoxGeometry(width, 0.35, 0.7), stripMat);
          strip.position.set(x0, 4.6, zz); strip.rotation.x = zz > 0 ? -0.35 : 0.35;
          strip.userData = zoneSelection;
          grp.add(strip); this.pickables.push(strip);
        });
        if (!bad) {
          const glow = new THREE.Mesh(new THREE.PlaneGeometry(width, 11), new THREE.MeshBasicMaterial({ color: 0xffd28a, transparent: true, opacity: i < 2 ? 0.14 : 0.08, depthWrite: false }));
          glow.rotation.x = -Math.PI / 2; glow.position.set(x0, -4.2, 0); grp.add(glow);
          const pl = new THREE.PointLight(0xffd9a0, i < 2 ? 0.9 : 0.55, 34); pl.position.set(x0, 3, 0); grp.add(pl);
        } else {
          for (let k = 0; k < 6; k++) {
            const mk = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
            mk.position.set(x0 - 11 + k * 4.4, 4.6, k % 2 ? 6.2 : -6.2); grp.add(mk);
            this.pulses.push({ mesh: mk, t: k * 0.3, base: 1, blink: true });
          }
          const pl = new THREE.PointLight(0xff3030, 0.5, 26); pl.position.set(x0, 2, 0); grp.add(pl);
        }
        lightGrp.add(grp); this.zoneMeshes[z] = grp;
        const spr = this.addLabel(z + ' ' + zoneNames[i], bad ? '#ff9d9d' : '#ffd28a', bad ? '⚠ 18盏灯具异常' : qingling ? '照明正常' : '照明分区', x0, 12.5, 0, 5.4);
        lightGrp.add(spr); spr.userData = zoneSelection; this.pickables.push(spr);
      });
      // 射流风机
      const fanGrp = new THREE.Group(); S.add(fanGrp); this.equipGroups.fan = fanGrp;
      const fanRecords = this.boreLayout?.records.filter(r => r.type === 'fan');
      const labelledBanks = new Set();
      for (let i = 0; i < (fanRecords?.length ?? 4); i++) {
        const record = fanRecords?.[i];
        const fanCode = record?.code || 'JF-0' + (i + 1);
        const x = record ? L*(record.m/t.length-.5) : -60 + i * 40;
        const grp = new THREE.Group();
        const body = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 6, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0x3a6a9c, roughness: 0.5, side: THREE.DoubleSide }));
        body.rotation.z = Math.PI / 2; grp.add(body);
        const ringColor = record && record.status !== 'online' ? D.STATUS[record.status].color : 0x4fd8f0;
        const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.18, 8, 20), new THREE.MeshBasicMaterial({ color: ringColor }));
        ring1.rotation.y = Math.PI / 2; ring1.position.x = 3; grp.add(ring1);
        const ring2 = ring1.clone(); ring2.position.x = -3; grp.add(ring2);
        const blades = new THREE.Group();
        for (let b = 0; b < 4; b++) {
          const bladeGeometry = geometry('blade', () => { const g = new THREE.BoxGeometry(0.25, 2.9, 0.7); g.translate(0, 1.45, 0); return g; });
          const bl = new THREE.Mesh(bladeGeometry, new THREE.MeshStandardMaterial({ color: 0x9fc4e8, roughness: 0.4 }));
          const pivot = new THREE.Group(); pivot.add(bl); pivot.rotation.x = b * Math.PI / 2; blades.add(pivot);
        }
        grp.add(blades);
        this.spinners.push({ obj: blades, speed: 5 + i * 0.4 });
        grp.position.set(x, 6.2, record ? record.side*2.6 : i % 2 ? 2.6 : -2.6);
        grp.userData = record || (qingling ? { kind: 'fan', code: fanCode, name: '射流风机 ' + fanCode } : { kind: 'schematic', code: t.id + '-' + fanCode, name: '射流风机 ' + (i + 1) });
        this.tunnelFocus.set(grp.userData.code,x);
        fanGrp.add(grp);
        grp.traverse(o => { if (o.isMesh) { o.userData = grp.userData; this.pickables.push(o); } });
        if(record && labelledBanks.has(record.bankName))continue;
        if(record)labelledBanks.add(record.bankName);
        const fanLabel = this.addLabel(record?.bankName || (qingling ? fanCode : '射流风机'), '#4fd8f0', record ? '射流风机' : '设备模型', x, 10.2, grp.position.z, 3.6);
        fanGrp.add(fanLabel); fanLabel.userData = grp.userData; this.pickables.push(fanLabel);
      }
      // 按当前隧道的台账状态绘制摄像机，恢复后取消故障标记。
      const camGrp = new THREE.Group(); S.add(camGrp); this.equipGroups.cam = camGrp;
      const cameras = this.boreLayout ? this.boreLayout.records.filter(r => r.type==='camera' && !r.outdoor)
        : D.devices.filter(d => d.tunnel === t.name && d.type.includes('摄像机')).slice(0, 4);
      cameras.forEach((device, i) => {
        const x = this.boreLayout ? L*(device.m/t.length-.5) : chainageX(device.km);
        const cam = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 0.9), new THREE.MeshStandardMaterial({ color: 0x55606e }));
        cam.add(body);
        const lensColor = device.status === 'offline' ? 0xef4444 : device.status === 'warn' ? 0xf59e0b : 0x16a34a;
        const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 0.5, 10), new THREE.MeshBasicMaterial({ color: lensColor }));
        lens.rotation.z = Math.PI / 2; lens.position.x = 1; cam.add(lens);
        cam.position.set(x, 3.4, (device.side || -1)*7.6);
        cam.userData = this.boreLayout ? device : { kind: 'device', code: device.code, name: device.name + ' ' + device.code + '（' + D.STATUS[device.status].name + '）' };
        this.tunnelFocus.set(device.code, x);
        camGrp.add(cam);
        cam.traverse(o => { if (o.isMesh) { o.userData = cam.userData; this.pickables.push(o); } });
        if (device.status !== 'online') this.pulses.push({ mesh: lens, t: i * 0.4, base: 1, blink: true });
      });
      // 配电/控制/检测硐室
      const powGrp = new THREE.Group(); S.add(powGrp); this.equipGroups.power = powGrp;
      const cabs = [
        { code: 'CAB-03', name: '外场机柜 CAB-03', x: -46 },
        { code: 'SW-12', name: '接入交换机 SW-12', x: -42 },
        { code: 'PDB-02', name: '照明配电柜 PDB-02', x: -8 },
        { code: 'LC-01', name: '照明控制器 LC-01', x: -4 },
        { code: 'COVI-01', name: 'CO/VI检测器', x: 20 }
      ];
      cabs.forEach(c => {
        if(qingling && D.byCode[c.code])c.x=chainageX(D.byCode[c.code].km);
        const box = new THREE.Mesh(new THREE.BoxGeometry(2.2, 3.4, 1.4), new THREE.MeshStandardMaterial({ color: 0x24466f, roughness: 0.6 }));
        box.position.set(c.x, -2.2, 8.6);
        const device = qingling && D.byCode[c.code];
        const name = c.name.replace(' ' + c.code, '');
        box.userData = device ? { kind: 'device', code: c.code, name: c.name } : {kind:'schematic', code:t.id + '-' + c.code, name};
        if (device) this.tunnelFocus.set(c.code, c.x);
        const equipmentLayer = this.boreLayout?.byCode.get(c.code)?.group || 'power';
        this.regEquip(equipmentLayer,box); this.pickables.push(box);
        const color = device ? D.STATUS[device.status].color : '#4fd8f0';
        const led = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.25, 1.45), new THREE.MeshBasicMaterial({ color }));
        led.position.set(c.x, -0.8, 8.6); this.regEquip(equipmentLayer,led);
        const cabinetLabel = this.addLabel(device ? c.code : name, color, null, c.x, 1.4, 8.6, 3.2);
        this.regEquip(equipmentLayer,cabinetLabel); cabinetLabel.userData = box.userData; this.pickables.push(cabinetLabel);
      });
      if(this.boreLayout){
        const batches=new Map(), transform=new THREE.Object3D();
        this.portalFixtures=[];
        for(const sign of [-1,1]){
          const approach=new THREE.Mesh(new THREE.BoxGeometry(approachLength,deckThickness,13),deck.material);
          approach.position.set(sign*(L+approachLength)/2,deck.position.y,0);
          this.scene.add(approach);this.detailDraftingSurface.push(approach);
        }
        for(const r of this.boreLayout.records){
          if(this.tunnelFocus.has(r.code))continue;
          if(r.outdoor){
            const unit=geometry('portal-fixture-unit',()=>new THREE.BoxGeometry(1,1,1));
            const fixture=new THREE.Group(),x=L*(r.m/t.length-.5),z=r.side*7.2;
            const part=(y,offset,w,h,d,color)=>{
              const mesh=new THREE.Mesh(unit,new THREE.MeshStandardMaterial({color}));
              mesh.scale.set(w,h,d);mesh.position.set(0,y,offset);mesh.userData=r;
              fixture.add(mesh);this.pickables.push(mesh);return mesh;
            };
            if(r.type==='message'){
              for(const side of [-1,1])part(3.5,side*7.1,.25,7,.25,0x78909c);
              part(6.8,0,.38,.24,14.5,0x78909c);part(6.1,0,.42,1.25,8,0x283340);
              part(6.1,0,.45,.2,6,0xffba42);
            }else{
              const height=r.type==='luminance'?2.5:6;
              part(height/2,0,.18,height,.18,0x88929b);
              part(height,-r.side*.52,.19,.2,1.18,0x88929b);
              if(r.type==='signal'){
                part(height-.6,-r.side, .4,1.8,.67,0x222934);
                for(const [i,color] of [0x672c32,0x895b29,0x21ff82].entries()){
                  part(height-i*.53,-r.side,.13,.32,.36,color).position.x=-.22;
                }
              }else{
                part(height-.2,-r.side,.72,.42,.42,0xc3d5dd);
                part(height-.43,-r.side,.41,.22,.36,r.status==='online'?0x26586a:D.STATUS[r.status].color);
              }
            }
            fixture.position.set(x,-4.3,z);
            this.portalFixtures.push({fixture,x,z});this.regEquip(r.group,fixture);this.tunnelFocus.set(r.code,x);
            continue;
          }
          if(!batches.has(r.group))batches.set(r.group,[]);
          batches.get(r.group).push(r);
        }
        for(const [group,records] of batches){
          const mesh=new THREE.InstancedMesh(geometry('bore-symbol',()=>new THREE.BoxGeometry(1,1,1)),new THREE.MeshBasicMaterial(),records.length);
          records.forEach((r,index)=>{
          const x=L*(r.m/t.length-.5);
          const high=['fan','lane','lamp','message','videoFire'].includes(r.type);
          const color=r.status==='offline'?'#e44b69':r.status==='warn'?'#ffb14d':({fire:'#be514a',escape:'#62a898',sos:'#c79848',light:'#f4dfb4',signals:'#67d3a4',env:'#57b7c7'}[r.group]||'#6a959e');
          transform.scale.set(r.type==='lamp'?.2:.42,r.type==='door'?2.3:.58,.42);
          transform.position.set(x,high?4.7:-1.9,r.side*(r.type==='lane'?2.9:7.6));transform.updateMatrix();
          mesh.setMatrixAt(index,transform.matrix);mesh.setColorAt(index,new THREE.Color(color));
          this.tunnelFocus.set(r.code,x);
          });
          mesh.userData.boreRecords=records;mesh.frustumCulled=false;this.regEquip(group,mesh);this.pickables.push(mesh);
        }
      }
      this.tunnelTitle = this.addLabel(t.name + ' · 隧道数字孪生（洞内机电）', '#4fd8f0', D.kmText(t.start) + '—' + D.kmText(t.end) + ' · 长' + t.length + 'm · 三维模型', 0, 20, 0, 7.5);
      // Assets without a dedicated model use their recorded chainage within this bore.
      if (!this.three) {
        const pinMaterials = new Map();
        for (const device of D.devices) {
          if (D.tunnelOf(device.km)?.id !== t.id || this.tunnelFocus.has(device.code)) continue;
          let key = 'asset-' + device.cat;
          if (device.type.includes('摄像机')) key = 'cam';
          else if (device.type.includes('风机')) key = 'fan';
          else if (/灯具|照明回路/.test(device.type)) key = 'light';
          else if (device.cat === 'power') key = 'power';
          if (!pinMaterials.has(device.status)) {
            pinMaterials.set(device.status, new THREE.SpriteMaterial({
              map:markerTexture(D.STATUS[device.status].color), transparent:true, depthWrite:false
            }));
          }
          const pin = new THREE.Sprite(pinMaterials.get(device.status));
          const x = L * ((device.km - t.start) / (t.end - t.start) - .5);
          pin.position.set(x, 1.2, device.direction === '南向' ? 6.8 : -6.8);
          pin.scale.set(.85, .85, 1);
          pin.userData = {kind:'device', code:device.code, name:device.name};
          this.regEquip(key, pin);
          this.pickables.push(pin);
          this.tunnelFocus.set(device.code, x);
        }
      }
      // 现有模型为单洞双车道，两条车道的车流都朝出口行驶。
      const roadY = deck.position.y + deckThickness / 2;
      this.tunnelInteriorPath = TwinTraffic.straightPath(L / 2 + approachLength, roadY + .012);
      this.routeTraffic = TwinTraffic.create(S, this.tunnelInteriorPath, 10, {
        lanes: [-2.9, 2.9], scale: 1.22, directionAt: () => 1
      });
      this.routeTraffic.randomize(D.rng('tunnel-cars-' + t.id));
      this.routeTraffic.setCount(Math.round(this.traffic / 3));
    }

    /* ================= 内场机房孪生 ================= */
    buildRoom() {
      const room = D.ROOMS.find(item => item.id === this.sceneKey) || D.ROOMS[0];
      this.roomSim = {
        temp: 24.6, humidity: 47, upsLoad: 62, batteryHealth: 91, pue: 1.62,
        coldAisle: 18.4, hotAisle: 32.1, filterDP: 118, cpu: 78,
        setpoint: 24, load: .6, light: .6
      };
      this.simHist = { temp: [], ups: [] };
      this._teleAcc = 0;
      this.roomLightLevel = .6;
      sectionDraftingSurface(THREE, this.scene, 200, 200, -1.2);
      this.roomModel = TwinRoom.create(this, room);
      this.applyRoomLight();
    }
    applyRoomLight() {
      const level = this.roomLightLevel;
      this.roomStrips?.[0]?.material.color.set(0xdceefa).convertSRGBToLinear().multiplyScalar(.33 + level * .67);
      this.hemi.intensity = .63 + level * .59;
      this.amb.intensity = .30 + level * .48;
      this.sun.intensity = .72 + level * .88;
      this.sun.color.set(0xfff6e8);
      this.rim.intensity = .26;
    }
    setRoomParam(key, val) {
      if (!this.roomModel) return;
      if (key === 'setpoint') this.roomSim.setpoint = val;
      else if (key === 'load') this.roomSim.load = val / 100;
      else if (key === 'light') {
        this.roomLightLevel = this.roomSim.light = val / 100;
        this.applyRoomLight();
      } else if (key === 'airflow') {
        this.airflow.visible = !!val;
      } else if (key === 'heat') {
        this.roomModel.heatRequested = !!val;
        if (!val && this.roomModel.overlay === 'climate') this.setRoomLayer('layout');
        else TwinRoom.applyLayers(this);
      }
    }
    setRoomLayer(layer) { return TwinRoom.setLayer(this, layer); }
    setRoomView(level, code, immediate, standalone) { return TwinRoom.select(this, level, code, immediate, standalone); }
    setRoomDoor(open) { return TwinRoom.setDoor(this, open); }
    setRoomTray(extend) { return TwinRoom.setTray(this, extend); }
    setRoomExpanded(expanded) { return TwinRoom.setExpanded(this, expanded); }
    locateRoomAlarm(code) { return TwinRoom.locateAlarm(this, code); }
    updateRoomSim(dt) {
      const s = this.roomSim;
      if (!s) return;
      const target = s.setpoint + s.load * 6;
      s.temp += (target - s.temp) * Math.min(1, dt * 0.12);
      s.temp += Math.sin(performance.now() * 0.0004) * 0.002;
      s.humidity += (47 - s.humidity) * dt * 0.05 + Math.sin(performance.now() * 0.0003) * 0.004;
      s.upsLoad += ((s.load * 100 + 8) - s.upsLoad) * dt * 0.2;
      s.coldAisle += ((s.setpoint - 5.5) - s.coldAisle) * dt * 0.15;
      s.hotAisle += ((s.temp + 8 + s.load * 4) - s.hotAisle) * dt * 0.15;
      s.pue = 1.45 + s.load * 0.3 + (s.temp - 24) * 0.01;
      s.filterDP += dt * 0.02;
      this._teleAcc += dt;
      if (this._teleAcc >= 1) {
        this._teleAcc = 0;
        this.simHist.temp.push(s.temp); if (this.simHist.temp.length > 60) this.simHist.temp.shift();
        this.simHist.ups.push(s.upsLoad); if (this.simHist.ups.length > 60) this.simHist.ups.shift();
        TwinRoom.updateClimate(this);
        this.opts.onTelemetry?.(s, this.simHist);
      }
      if (this.airflow?.visible && this.roomModel.world.visible) {
        const pos = this.airflow.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          let x = pos.getX(i) + this.airflowDir[i] * dt * 3;
          if (x > 4.1) x = -21; else if (x < -21) x = 4.1;
          pos.setX(i, x);
        }
        pos.needsUpdate = true;
      }
    }

    /* ================= 控制 ================= */
    bindControls() {
      const cv = this.renderer.domElement;
      this.ray = new THREE.Raycaster();
      this.pointer = new THREE.Vector2();
      let dragging = false, moved = 0, lx = 0, ly = 0, btn = 0;
      const down = ev => { dragging = true; moved = 0; lx = ev.clientX; ly = ev.clientY; btn = ev.button; this.lastInteract = performance.now(); cv.setPointerCapture && cv.setPointerCapture(ev.pointerId); };
      const move = ev => {
        if (dragging) {
          const dx = ev.clientX - lx, dy = ev.clientY - ly;
          moved += Math.abs(dx) + Math.abs(dy);
          lx = ev.clientX; ly = ev.clientY;
          this.lastInteract = performance.now();
          if (btn === 2 || ev.shiftKey) {
            const s = this.sph.r * 0.0016;
            const sin = Math.sin(this.sph.theta), cos = Math.cos(this.sph.theta);
            this.targetGoal.x -= (dx * cos) * s; this.targetGoal.z += (dx * sin) * s;
            this.targetGoal.x += (dy * sin) * s; this.targetGoal.z += (dy * cos) * s;
          } else {
            this.goal.theta -= dx * 0.005;
            this.goal.phi = Math.max(0.18, Math.min(1.48, this.goal.phi - dy * 0.004));
          }
        } else this.hover(ev);
      };
      const up = ev => { if (dragging && moved < 6) this.pick(ev); dragging = false; };
      const wheel = ev => {
        ev.preventDefault();
        this.lastInteract = performance.now();
        this.goal.r = Math.max(this.rMin, Math.min(this.rMax, this.goal.r * Math.pow(1.12, Math.sign(ev.deltaY))));
      };
      cv.addEventListener('pointerdown', down);
      cv.addEventListener('pointermove', move);
      cv.addEventListener('pointerup', up);
      cv.addEventListener('pointerleave', () => { dragging = false; this.hideTip(); });
      cv.addEventListener('wheel', wheel, { passive: false });
      cv.addEventListener('contextmenu', ev => ev.preventDefault());
      this._listeners = () => {
        cv.removeEventListener('pointerdown', down); cv.removeEventListener('pointermove', move);
        cv.removeEventListener('pointerup', up); cv.removeEventListener('wheel', wheel);
      };
    }
    castAt(ev) {
      if(this.drive?.active)return this.drive.pick(ev);
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      this.ray.setFromCamera(this.pointer, this.camera);
      const hits = this.ray.intersectObjects(this.pickables.filter(p => this.visibleChain(p)), false);
      if(hits[0]?.object.userData.boreRecords)return {userData:hits[0].object.userData.boreRecords[hits[0].instanceId]};
      return hits[0] ? hits[0].object : null;
    }
    visibleChain(o) { let p = o; while (p) { if (!p.visible) return false; p = p.parent; } return true; }
    hover(ev) {
      const hit = this.castAt(ev);
      const tip = this.el.querySelector('.twin-tip');
      if (hit && hit.userData && hit.userData.name) {
        this.renderer.domElement.style.cursor = 'pointer';
        if (tip && !hit.userData.hideTip) {
          tip.style.display = 'block';
          tip.textContent = hit.userData.name + (hit.userData.kind === 'tunnel' || hit.userData.kind === 'roadsec' ? '（点击下钻）' : '');
          const rect = this.el.getBoundingClientRect();
          tip.style.left = (ev.clientX - rect.left + 14) + 'px';
          tip.style.top = (ev.clientY - rect.top + 10) + 'px';
        } else this.hideTip();
      } else { this.renderer.domElement.style.cursor = 'grab'; this.hideTip(); }
    }
    hideTip() { const t = this.el.querySelector('.twin-tip'); if (t) t.style.display = 'none'; }
    pick(ev) {
      const hit = this.castAt(ev);
      if (hit && hit.userData && this.opts.onSelect) this.opts.onSelect(hit.userData);
    }
    /* ---- 实时控制 API ---- */
    setTime(t) { this.time = t; if (!this.fallbackEl) { this.applyTime(); this.applyFog(); } }
    setTraffic(n) {
      this.traffic = n;
      this.routeTraffic?.setCount(this.mode === 'tunnel' ? Math.round(n / 3) : n);
    }
    setFog(v) { this.fogAmt = v; if (!this.fallbackEl) this.applyFog(); }
    setLabels(on) {
      this.labelsOn = on;
      this.labelSprites.forEach(s => { s.visible = on; });
      this.routeHighlights?.forEach(object => { object.visible = on; });
      if (this.roomModel) this.roomModel.labels.visible = on;
    }
    setEquip(key, on) {
      this.equip[key] = on;
      if (this.equipGroups[key]) this.equipGroups[key].visible = on;
      if (this.roomModel && this.renderer) this.renderer.shadowMap.needsUpdate = true;
    }
    setQuality(q) { if (this.fallbackEl) return; const cap = q === 'low' ? 1 : q === 'high' ? 2 : 1.5; this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cap)); this.resize(); }
    setRouteTerrain(on) {
      if (!this.routeLandscape || !this.routeGrid) return;
      this.routeLandscape.visible = on;
      this.routeGrid.visible = !on;
      // Landscape and structure shadows are static. Only redraw when their visibility changes.
      this.sun.castShadow = on;
      this.renderer.shadowMap.enabled = on;
      this.renderer.shadowMap.needsUpdate = on;
      for (const { object, base, rise } of this.routeGroundAnchors) object.position.y = base + (on ? rise : 0);
      if (this.scene.background) { this.applyTime(); this.applyFog(); }
      this.applyStatusFilter();
    }
    setDetailTerrain(on) {
      if (!this.detailDraftingSurface || this.fallbackEl) return;
      const wasOn = this.detailLandscape?.visible === true;
      if (on && !this.detailLandscape) {
        const anisotropy = this.renderer.capabilities.getMaxAnisotropy();
        this.detailLandscape = window.TwinCorridor.createSectionLandscape(this.mode, this.sceneKey, anisotropy);
        this.scene.add(this.detailLandscape);
      }
      if (this.detailLandscape) this.detailLandscape.visible = on;
      if (this.tunnelInteriorPath && on !== wasOn) {
        this.routeTraffic.setPath(on ? this.detailLandscape.trafficPath : this.tunnelInteriorPath);
        for(const {fixture,x,z} of this.portalFixtures || []){
          if(on){
            const matrix=new THREE.Matrix4();
            this.detailLandscape.trafficPath.trafficMatrix(x,z,1,matrix);
            matrix.decompose(fixture.position,fixture.quaternion,fixture.scale);
          }else{
            fixture.position.set(x,-4.3,z);fixture.rotation.set(0,0,0);
          }
        }
      }
      this.detailDraftingSurface.forEach(surface => { surface.visible = !on; });
      if (this.tunnelTitle) {
        this.tunnelTitle.position.y = on ? this.detailLandscape.userData.titleHeight : 20;
        this.labelSprites.forEach(label => { label.material.depthTest = on; });
        if (on !== wasOn && this.tourState === 'idle') {
          const { x, y, z } = this.targetGoal;
          const exterior = this.tunnelExteriorView();
          const overview = Math.abs(x) < 1 && Math.abs(y) < 1 && Math.abs(z) < 1 && this.goal.r >= 100 && this.goal.phi > .65;
          const exteriorOverview = x === exterior.x && y === exterior.y && z === exterior.z && this.goal.phi === exterior.phi;
          if ((on && overview) || (!on && exteriorOverview)) {
            this.resetView();
            if (!this.scene.background) {
              this.target.copy(this.targetGoal);
              Object.assign(this.sph, this.goal);
            }
          }
        }
      }
      if (this.scene.background) { this.applyTime(); this.applyFog(); }
    }
    setLayer(key, on) {
      this.layers[key] = on;
      this.fallbackEl?.querySelectorAll('[data-map-layer="' + key + '"]').forEach(node => { node.style.display = on ? '' : 'none'; });
      if (key === 'events' && this.eventGroup) this.eventGroup.visible = on;
      else if (key === 'tasks' && this.taskGroup) this.taskGroup.visible = on;
      else if (this.markerGroups && this.markerGroups[key]) this.markerGroups[key].visible = on;
      this.applyStatusFilter();
    }
    setStatusFilter(st) { this.statusFilterChoice = st; this.locatedMarker = null; this.applyStatusFilter(); }
    applyStatusFilter() {
      if (!this.markerGroups) return;
      const f = this.statusFilterChoice || (this.routeLandscape.visible ? 'attention' : 'all');
      this.statusFilter = f;
      Object.values(this.markerGroups).forEach(g => g.children.forEach(spr => {
        const status = D.byCode[spr.userData.code]?.status;
        spr.visible = spr === this.locatedMarker || f === 'all' || (f === 'attention' ? status === 'warn' || status === 'offline' : status === f);
      }));
    }
    setView(v) {
      if (this.fallbackEl) { this.fallbackMap?.resetView(); return; }
      const M = this.mode;
      if (M === 'room') {
        if (v === 'orbit') return this.resetView();
        const pose = TwinRoom.overviewPose(this.camera.aspect, v === 'inside' ? 'close' : v);
        if (!pose) return;
        if (this.roomModel.view.level !== 'room') this.setRoomView('room');
        this.targetGoal.set(pose.x, pose.y, pose.z);
        Object.assign(this.goal, { r: pose.r, phi: pose.phi, theta: pose.theta });
        this.lastInteract = performance.now();
        return;
      }
      if (v === 'top') { this.goal.phi = 0.22; this.goal.r = M === 'macro' ? 420 : 170; }
      else if (v === 'inside') {
        this.targetGoal.set(M === 'tunnel' ? -55 : -60, M === 'tunnel' ? -1 : 1, 0);
        this.goal.r = M === 'tunnel' ? 22 : 30; this.goal.phi = 1.32; this.goal.theta = Math.PI / 2 - 0.12;
      }
      else if (v === 'side') { this.goal.phi = 1.35; this.goal.theta = 0.1; this.goal.r = M === 'macro' ? 200 : 90; }
      else { this.resetView(); return; }
      this.lastInteract = performance.now();
    }
    focusPortal(id, immediate = false) {
      if (this.fallbackEl || !this.routeLandscape?.visible) return false;
      const current = this.targetGoal.x;
      let mouth;
      for (const tunnel of D.TUNNELS) {
        if (id && tunnel.id !== id) continue;
        for (const [chainage, direction] of [[tunnel.start, 1], [tunnel.end, -1]]) {
          const x = KM2X(chainage);
          const tollOnApproach = D.TOLLS.some(toll => {
            const approach = direction * (x - KM2X(toll.km));
            return approach > 0 && approach < 46;
          });
          const score = Math.abs(current - x) + (tollOnApproach ? 85 : 0);
          if (!mouth || score < mouth.score) mouth = { x, direction, score };
        }
      }
      if (!mouth) return false;
      const { x, direction } = mouth;
      const yaw = -Math.PI / 2 - routeCorridor.heading(x) + (direction < 0 ? Math.PI : 0);
      const angle = yaw - this.sph.theta;
      this.stopTour?.();
      this.autoRotate = false;
      this.targetGoal.set(x, 16, centerZ(x));
      Object.assign(this.goal, { r: 41, phi: 1.36, theta: this.sph.theta + Math.atan2(Math.sin(angle), Math.cos(angle)) });
      if (immediate) {
        this.target.copy(this.targetGoal);
        Object.assign(this.sph, this.goal);
      }
      this.lastInteract = performance.now();
      return true;
    }
    focus(code) {
      if (this.fallbackEl) return;
      const dev = D.byCode[code];
      if (dev && this.mode === 'macro') {
        this.locatedMarker = this.deviceMarkers.get(code) || this.addDeviceMarker(dev);
        this.applyStatusFilter();
        this.targetGoal.copy(this.locatedMarker.position); this.goal.r = 42; this.goal.phi = 0.9;
        this.lastInteract = performance.now();
      } else if (this.mode === 'tunnel') {
        const x = this.tunnelFocus?.get(code);
        if (x != null) { this.targetGoal.set(x, 0, 0); this.goal.r = 45; this.lastInteract = performance.now(); }
      } else if (this.mode === 'room') {
        TwinRoom.focus(this, code);
      } else if (this.mode === 'road') {
        const device = this.roadFocus?.get(code);
        if (device) {
          this.targetGoal.copy(device.position);
          Object.assign(this.goal, { r: 30, theta: device.facing * 1.33, phi: 1.22 });
          this.lastInteract = performance.now();
        }
      }
    }
    focusObject(node) {
      node.getWorldPosition(this.targetGoal);
      if (this.mode === 'tunnel') {
        const {x, y, z} = this.targetGoal;
        // Keep the camera inside the bore, looking from the carriageway towards the asset.
        const dx = x > 0 ? -12 : 12, dy = .4 - y, dz = -z;
        const r = Math.hypot(dx, dy, dz);
        Object.assign(this.goal, {r, theta:Math.atan2(dx, dz), phi:Math.acos(dy / r)});
      } else {
        Object.assign(this.goal, {r:65, phi:.95});
      }
      this.lastInteract = performance.now();
    }
    focusFallback(code) {
      const node = this.fallbackEl?.querySelector('[data-location="' + CSS.escape(code) + '"]');
      if (!node) return;
      this.fallbackEl.querySelector('[data-located]')?.removeAttribute('data-located');
      node.setAttribute('data-located','');
      const svg = node.ownerSVGElement;
      if (!svg) { node.scrollIntoView({block:'nearest'}); return; }
      const point = node.tagName === 'g' ? node.querySelector('circle') : node;
      const width = this.fallbackEl.clientWidth / 3, height = this.fallbackEl.clientHeight / 3;
      svg.setAttribute('viewBox', [point.cx.baseVal.value - width/2, point.cy.baseVal.value - height/2, width, height].join(' '));
    }
    focusEvent(id) {
      if (this.fallbackEl) return;
      const e = D.events.find(x => x.id === id);
      if (e && this.mode === 'macro') {
        const x = KM2X(e.km);
        this.targetGoal.set(x, 10, centerZ(x)); this.goal.r = 85; this.goal.phi = 0.85;
        this.lastInteract = performance.now();
      }
    }
    resetView() {
      if (this.fallbackEl) { this.fallbackMap?.resetView(); return; }
      const M = this.mode;
      if (M === 'room') return this.setRoomView('room');
      const outsideTunnel = M === 'tunnel' && this.detailLandscape?.visible;
      const p = outsideTunnel ? this.tunnelExteriorView() :
        M === 'macro' ? { r: macroOverviewRadius(this.camera.aspect), theta: 0.5, phi: 0.94 } : M === 'road' ? { r: 120, theta: 0.35, phi: 1.12 } : { r: 120, theta: 0.85, phi: 1.05 };
      this.targetGoal.set(outsideTunnel ? p.x : 0, outsideTunnel ? p.y : M === 'macro' ? 4 : 0, 0);
      Object.assign(this.goal, { r: p.r, theta: p.theta, phi: p.phi });
      this.lastInteract = performance.now();
    }
    tunnelExteriorView() {
      const aspect = Math.max(.5, this.camera.aspect);
      return { x: 40, y: 13, z: 0, r: THREE.MathUtils.clamp(298 / aspect, 213, 290), theta: 1.19, phi: 1.18 };
    }
    topView() { this.setView('top'); }
    insideView() { this.setView('inside'); }
    randomize() {
      this.drive?.randomize();
      const r = D.rng('rnd' + Date.now());
      this.routeTraffic?.randomize(r);
      this.lastInteract = performance.now();
    }
    screenshot() {
      if(this.drive?.active)this.drive.frame(0);else this.renderer.render(this.scene, this.camera);
      return this.renderer.domElement.toDataURL('image/png');
    }
    resize() {
      if (this.dead || !this.renderer) return;
      const W = this.el.clientWidth, H = this.el.clientHeight;
      if (!W || !H) return;
      this.renderer.setSize(W, H);
      this.camera.aspect = W / H;
      this.camera.updateProjectionMatrix();
    }
    loop() {
      if (this.dead) return;
      this.raf = requestAnimationFrame(() => this.loop());
      const elapsed = this.clock.getDelta();
      if(this.drive?.active){this.drive.frame(document.hidden?0:Math.min(elapsed,.25));return;}
      const dt = Math.min(elapsed, 0.05);
      const k = 1 - Math.pow(0.0015, Math.min(elapsed, .25));
      this.sph.r += (this.goal.r - this.sph.r) * k;
      this.sph.theta += (this.goal.theta - this.sph.theta) * k;
      this.sph.phi += (this.goal.phi - this.sph.phi) * k;
      this.target.lerp(this.targetGoal, k);
      if (this.autoRotate && performance.now() - this.lastInteract > 5000) this.goal.theta += dt * 0.03;
      const { r, theta, phi } = this.sph;
      this.camera.position.set(
        this.target.x + r * Math.sin(phi) * Math.sin(theta),
        this.target.y + r * Math.cos(phi),
        this.target.z + r * Math.sin(phi) * Math.cos(theta)
      );
      this.camera.lookAt(this.target);
      if (this.routeSky?.visible) this.routeSky.position.copy(this.camera.position);
      this.pulses.forEach(p => {
        p.t += dt;
        if (p.blink) { p.mesh.material.opacity = 0.4 + Math.abs(Math.sin(p.t * 3)) * 0.6; p.mesh.material.transparent = true; return; }
        const c = (p.t % 2) / 2;
        const s = p.base * (0.4 + c * 1.4);
        p.mesh.scale.set(s, s, 1);
        p.mesh.material.opacity = 0.75 * (1 - c);
      });
      this.spinners.forEach(s => { s.obj.rotation.x += dt * s.speed; });
      this.routeTraffic?.advance(dt);
      if (this.mode === 'room') {
        this.updateRoomSim(dt);
        TwinRoom.updateDetails(this, Math.min(elapsed, .12));
      }
      this.renderer.render(this.scene, this.camera);
    }
    destroy() {
      if (this.dead) return;
      this.dead = true;
      this.drive?.dispose();
      cancelAnimationFrame(this.raf);
      this.ro && this.ro.disconnect();
      this._listeners && this._listeners();
      if (this.scene) this.scene.traverse(o => {
        if (o.geometry && !Object.values(GEO).includes(o.geometry)) o.geometry.dispose();
        if (o.material) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          ms.forEach(m => { if (m.map) m.map.dispose(); m.normalMap?.dispose(); m.dispose(); });
        }
      });
      this.sun?.shadow.map?.dispose();
      if (this.renderer) { this.renderer.dispose(); this.renderer.domElement.remove(); }
      this.fallbackMap?.destroy();
      this.fallbackEl?.remove();
      const i = instances.indexOf(this);
      if (i >= 0) instances.splice(i, 1);
    }
    fallback() {
      if (this.renderer && this.renderer.domElement) this.renderer.domElement.remove();
      this.fallbackEl = document.createElement('div');
      this.fallbackEl.style.cssText = 'position:absolute;inset:0';
      this.el.appendChild(this.fallbackEl);
      if (this.mode !== 'macro') {
        const tunnel = this.mode === 'tunnel' && D.TUNNELS.find(t => t.id === this.sceneKey);
        const room = this.mode === 'room' && D.ROOMS.find(r => r.id === this.sceneKey);
        const road = ROAD_SCENES.find(s => s.id === this.sceneKey);
        const section = road && D.sectionOf(road.km);
        const devices = D.devices.filter(d => tunnel ? D.tunnelOf(d.km)?.id === tunnel.id : room ? d.place === room.name : section && D.sectionOf(d.km).id === section.id);
        this.fallbackEl.className = 'asset-model-fallback';
        this.fallbackEl.innerHTML = `<h3>${(tunnel || room || section)?.name || '当前场景'} · 设备档案</h3><p>当前浏览器无法显示三维模型，可按设备编码查看档案。</p>
          ${devices.map(d => `<button type="button" data-map-layer="${d.cat}" data-location="${d.code}" data-asset="${d.code}">${d.code} · ${d.name} · ${d.kmText}</button>`).join('')}`;
        if(this.boreLayout){
          const list=document.createDocumentFragment();
          for(const r of this.boreLayout.records){
            const existing=this.fallbackEl.querySelector('[data-asset="'+CSS.escape(r.code)+'"]');
            const b=existing || document.createElement('button');
            b.type='button'; b.dataset.mapLayer=r.group; b.dataset.location=b.dataset.asset=r.code;
            b.textContent=r.code+' · '+r.name+' · '+r.detail;
            if(!existing)list.appendChild(b);
          }
          this.fallbackEl.appendChild(list);
        }
        this.fallbackEl.onclick = e => { const b = e.target.closest('[data-asset]'); if (b) this.opts.onSelect?.(this.boreLayout?.byCode.get(b.dataset.asset) || {kind:'device', code:b.dataset.asset}); };
        return;
      }
      const note = document.createElement('div');
      note.style.cssText = 'position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:8;background:rgba(8,26,51,.9);border:1px solid #f59e0b;color:#ffd28a;font-size:11px;padding:4px 10px;border-radius:6px';
      note.textContent = '当前环境不支持 WebGL，已切换二维视图';
      this.fallbackEl.appendChild(note);
      Twin.map2D(this.fallbackEl, {...this.opts, inventory:true});
    }
  }

  /* ---------- 2D 路段示意图（驾驶舱 / 降级） ---------- */
  Twin.map2D = function (el, opts) {
    opts = opts || {};
    const W = Math.max(el.clientWidth || 800, 360), H = opts.height || el.clientHeight || 260;
    const padX = 30, padY = 46;
    const X = km => padX + km / 58 * (W - padX * 2);
    const Y = km => H / 2 + Math.sin(km * 0.32) * (H * 0.16);
    let svg = `<svg width="100%" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block">`;
    svg += `<defs><linearGradient id="rdg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2f7bff"/><stop offset="1" stop-color="#00b8d9"/></linearGradient></defs>`;
    let d = '';
    for (let km = 0; km <= 58; km += 0.5) d += (km === 0 ? 'M' : 'L') + X(km).toFixed(1) + ',' + Y(km).toFixed(1);
    svg += `<path d="${d}" fill="none" stroke="#1c3a63" stroke-width="14" stroke-linecap="round"/>`;
    svg += `<path d="${d}" fill="none" stroke="url(#rdg)" stroke-width="3" stroke-dasharray="8,5"/>`;
    D.TUNNELS.forEach(t => {
      const x1 = X(t.start), x2 = X(t.end), y = Y((t.start + t.end) / 2);
      svg += `<rect x="${x1}" y="${y - 11}" width="${x2 - x1}" height="22" rx="10" fill="${t.hero ? 'rgba(0,184,217,.25)' : 'rgba(47,123,255,.18)'}" stroke="${t.hero ? '#4fd8f0' : '#2f7bff'}" stroke-width="1.2"/>`;
      svg += `<text x="${(x1 + x2) / 2}" y="${y - 18}" text-anchor="middle" font-size="11" fill="${t.hero ? '#7ee7fa' : '#8fb4dd'}">${t.name}</text>`;
    });
    D.TOLLS.forEach(t => {
      const x = X(t.km), y = Y(t.km);
      svg += `<rect x="${x - 4}" y="${y - 16}" width="8" height="8" fill="#8b5cf6" rx="2"/><text x="${x}" y="${y + 26}" text-anchor="middle" font-size="10" fill="#b79df7">${t.name}</text>`;
    });
    D.ROOMS.forEach(r => {
      const x = X(r.km), y = Y(r.km);
      svg += `<rect x="${x - 3.5}" y="${y + 8}" width="7" height="7" fill="#64748b" rx="1"/><text x="${x}" y="${y + 30}" text-anchor="middle" font-size="9" fill="#7e95b8">${r.name.replace('机房', '')}</text>`;
    });
    for (let km = 0; km <= 58; km += 10) svg += `<text x="${X(km)}" y="${H - 8}" text-anchor="middle" font-size="9" fill="#5a7ba6">${D.kmText(km)}</text>`;
    const sample = opts.inventory ? D.devices : D.devices.filter((d, i) => D.HERO[d.code] || i % 16 === 0);
    sample.forEach(d => {
      const x = X(d.km), y = Y(d.km) + (d.direction === '南向' ? 6 : -6);
      const col = d.status === 'offline' ? '#94a3b8' : d.status === 'warn' ? '#f59e0b' : D.CATS[d.cat].color;
      svg += `<circle class="m2d-pt" data-code="${d.code}" data-map-layer="${d.cat}" data-location="${d.code}" cx="${x}" cy="${y}" r="${D.HERO[d.code] ? 4 : 2.4}" fill="${col}" stroke="#060f22" stroke-width="1" style="cursor:pointer"/>`;
    });
    D.events.filter(D.isOpenMajor).forEach((e, i) => {
      const x = X(e.km), y = Y(e.km);
      svg += `<g class="m2d-ev" data-id="${e.id}" data-map-layer="events" data-location="${e.id}" style="cursor:pointer">
        <circle cx="${x}" cy="${y}" r="12" fill="none" stroke="#ef4444" stroke-width="1.5" opacity=".8"><animate attributeName="r" values="7;16" dur="1.6s" repeatCount="indefinite"/><animate attributeName="opacity" values=".9;0" dur="1.6s" repeatCount="indefinite"/></circle>
        <circle cx="${x}" cy="${y}" r="5.5" fill="#ef4444"/>
        <text x="${x}" y="${y - 24 - i * 14}" text-anchor="middle" font-size="10" fill="#ff9d9d">⚠ ${e.name}</text></g>`;
    });
    if (opts.inventory) for (const t of D.tasks) {
      svg += `<circle data-map-layer="tasks" data-location="${t.id}" cx="${X(t.km)}" cy="${Y(t.km)-8}" r="4" fill="#ac86fd"/>`;
    }
    svg += '</svg>';
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:relative;width:100%;height:' + H + 'px;background:#0a1c38;border-radius:7px;overflow:hidden';
    wrap.innerHTML = svg;
    el.appendChild(wrap);
    wrap.querySelectorAll('.m2d-pt').forEach(c => c.addEventListener('click', () => opts.onSelect && opts.onSelect({ kind: 'device', code: c.dataset.code })));
    wrap.querySelectorAll('.m2d-ev').forEach(c => c.addEventListener('click', () => opts.onSelect && opts.onSelect({ kind: 'event', code: c.dataset.id })));
    return wrap;
  };

  /* ---------- 在线地图 · 路段态势（驾驶舱） ----------
   * 底图为真实互联网瓦片（高德路网），路线与节点为模拟数据映射。
   * 瓦片不可用时自动降级为二维示意地图。 */
  const GEO_ROUTE = [
    [120.055, 30.245], [119.950, 30.262], [119.830, 30.252], [119.720, 30.235], [119.570, 30.212],
    [119.420, 30.180], [119.280, 30.132], [119.150, 30.100], [119.000, 30.062], [118.880, 30.020]
  ];
  Twin.geoMap = function (el, opts) {
    opts = opts || {};
    const H = opts.height || 320;
    const startKm = Math.max(D.ROAD.start, opts.scope?.start);
    const endKm = Math.min(D.ROAD.end, opts.scope?.end);
    const scoped = startKm < endKm && Number.isFinite(startKm) && Number.isFinite(endKm);
    const inScope = km => !scoped || (km >= startKm && km <= endKm);
    const cockpit = opts.fill && !scoped;
    const nodeIcons = { tunnel: 'tunnel', toll: 'toll', room: 'db', warning: 'warn', critical: 'bell' };
    const cockpitLegend = Object.entries({ tunnel: '隧道', toll: '收费站', room: '机房', warning: '异常', critical: '严重' })
      .map(([key, label]) => `<span class="li marker-${key}">${window.UI.icon(nodeIcons[key], 13)}${label}</span>`).join('');
    const wrap = document.createElement('div');
    wrap.className = scoped ? 'geo-map gm-scoped' : 'geo-map';
    wrap.style.height = opts.fill ? '100%' : H + 'px';
    wrap.innerHTML =
      '<div class="gm-tiles"></div><svg class="gm-svg"></svg><div class="gm-nodes"></div>' +
      '<div class="gm-ctl"><button data-z="1" title="放大">+</button><button data-z="-1" title="缩小">−</button>' + '<button data-z="0" title="复位视图">⌂</button>' + '</div>' +
      (cockpit ? '<div class="gm-legend"><span class="li"><i class="ln"></i>管辖路段</span>' + cockpitLegend + '</div>' : scoped
        ? '<div class="gm-legend"><span class="li"><i class="ln"></i>当前区间</span><span class="li"><i style="background:#35e0ff"></i>隧道</span><span class="li"><i style="background:#f2b84b"></i>设备</span><span class="li"><i style="background:#ef4444"></i>事件</span></div>'
        : '<div class="gm-legend"><span class="li"><i class="ln"></i>管辖路段</span><span class="li"><i style="background:#35e0ff"></i>隧道</span><span class="li"><i style="background:#a78bfa"></i>收费站</span><span class="li"><i style="background:#8fa6c4"></i>机房</span><span class="li"><i style="background:#ef4444"></i>严重事件</span></div>') +
      '<div class="gm-attr">在线地图 © 高德 · 路线/节点为模型映射</div>' +
      '<div class="gm-load">正在加载在线地图…</div>';
    el.appendChild(wrap);
    const tilesBox = wrap.querySelector('.gm-tiles');
    const svg = wrap.querySelector('.gm-svg');
    const nodesBox = wrap.querySelector('.gm-nodes');
    const loadNote = wrap.querySelector('.gm-load');
    const HOME = { z: 10, lng: 119.46, lat: 30.145 };
    let tileSize = 256;
    function fitZoom() {
      if (scoped) {
        // Double the farthest offset so an off-centre focus still includes both ends.
        const centerPoint = px(HOME.lng, HOME.lat, 256);
        let dx = 0, dy = 0;
        for (const [lng, lat] of route) {
          const [x, y] = px(lng, lat, 256);
          dx = Math.max(dx, Math.abs(x - centerPoint[0]));
          dy = Math.max(dy, Math.abs(y - centerPoint[1]));
        }
        const width = Math.max(64, wrap.clientWidth - Math.min(160, wrap.clientWidth * 0.3));
        const height = Math.max(40, (wrap.clientHeight || H) - 100);
        const level = Math.min(18, Math.log2(Math.min(width / (2 * dx || 1e-9), height / (2 * dy || 1e-9))));
        const nearest = Math.max(8, Math.round(level));
        tileSize = 256 * Math.pow(2, level - nearest);
        return nearest;
      }
      if (!opts.fill) return HOME.z;
      const rail = el.closest('.drive')?.querySelector('.drive-left');
      const sides = innerWidth > 900 && rail?.getBoundingClientRect().width || 0;
      const width = Math.max(120, wrap.clientWidth - 2 * sides - (sides ? 112 : 52));
      const longitudeSpan = Math.abs(GEO_ROUTE[0][0] - GEO_ROUTE[GEO_ROUTE.length - 1][0]);
      const height = wrap.clientHeight;
      const drive = el.closest('.drive');
      const history = drive?.querySelector('.drive-history');
      const bottom = history?.offsetParent && innerWidth > 900 ? height - history.offsetTop : 44;
      const inset = Math.max(drive?.querySelector('.drive-head')?.offsetHeight || 0, bottom);
      const usableHeight = Math.max(60, height - 2 * (inset + 16));
      const latitudes = GEO_ROUTE.map(point => point[1]);
      const latitudeSpan = (Math.max(...latitudes) - Math.min(...latitudes)) / Math.cos(HOME.lat * Math.PI / 180);
      const level = Math.min(12, Math.log2(360 / 256 * Math.min(width / longitudeSpan, usableHeight / latitudeSpan)));
      const nearest = Math.max(8, Math.round(level));
      tileSize = 256 * Math.pow(2, level - nearest);
      return nearest;
    }
    let homeView = true;
    let failed = false, loaded = 0, errs = 0;
    const cache = new Map();
    const world = () => tileSize * Math.pow(2, z);
    function px(lng, lat, w = world()) {
      const s = Math.sin(lat * Math.PI / 180);
      return [(lng + 180) / 360 * w, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * w];
    }
    function unpx(x, y) {
      const w = world(), n = Math.PI - 2 * Math.PI * y / w;
      return [x / w * 360 - 180, 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)))];
    }
    // 路线密集点 + 里程累计（用于把演示 K0—K58 映射到真实路线）
    const dense = [];
    for (let i = 0; i < GEO_ROUTE.length - 1; i++) {
      const a = GEO_ROUTE[i], b = GEO_ROUTE[i + 1];
      for (let t = 0; t < 14; t++) dense.push([a[0] + (b[0] - a[0]) * t / 14, a[1] + (b[1] - a[1]) * t / 14]);
    }
    dense.push(GEO_ROUTE[GEO_ROUTE.length - 1]);
    const cum = [0];
    for (let i = 1; i < dense.length; i++) {
      const dx = (dense[i][0] - dense[i - 1][0]) * Math.cos(dense[i][1] * Math.PI / 180), dy = dense[i][1] - dense[i - 1][1];
      cum.push(cum[i - 1] + Math.sqrt(dx * dx + dy * dy));
    }
    const totalLen = cum[cum.length - 1];
    function kmLL(km) {
      const target = Math.max(0, Math.min(1, km / 58)) * totalLen;
      let i = 1; while (i < cum.length - 1 && cum[i] < target) i++;
      const f = (target - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
      return [dense[i - 1][0] + (dense[i][0] - dense[i - 1][0]) * f, dense[i - 1][1] + (dense[i][1] - dense[i - 1][1]) * f];
    }
    const route = scoped ? [kmLL(startKm), ...dense.filter((point, index) => {
      const km = cum[index] / totalLen * D.ROAD.end;
      return km > startKm && km < endKm;
    }), kmLL(endKm)] : dense;
    if (scoped) {
      const focusKm = Number.isFinite(opts.focusKm) ? Math.min(endKm, Math.max(startKm, opts.focusKm)) : (startKm + endKm) / 2;
      [HOME.lng, HOME.lat] = kmLL(focusKm);
    }
    let z = fitZoom(), center = { lng: HOME.lng, lat: HOME.lat };
    const kmLabels = scoped ? [startKm, (startKm + endKm) / 2, endKm] : [0, 10, 20, 30, 40, 50, 58];
    function view() {
      const w = Math.max(wrap.clientWidth, 200), h = wrap.clientHeight || H;
      const c = px(center.lng, center.lat);
      return { w, h, tl: [c[0] - w / 2, c[1] - h / 2] };
    }
    function fail() {
      if (failed) return;
      if (opts.fill || scoped) {
        wrap.classList.add('gm-offline');
        wrap.querySelector('.gm-attr').textContent = '路段示意 · 在线底图暂不可用';
        loadNote.style.display = 'none';
        return;
      }
      failed = true;
      clearTimeout(failTimer);
      wrap.innerHTML = '';
      const note = document.createElement('div');
      note.className = 'gm-fallback';
      note.textContent = '互联网底图暂不可用，已切换为路段示意地图';
      wrap.appendChild(note);
      Twin.map2D(wrap, { height: H - 26, onSelect: opts.onSelect });
    }
    const failTimer = setTimeout(() => { if (!loaded) fail(); }, 8000);
    function renderTiles(v) {
      const n = Math.pow(2, z);
      const x0 = Math.floor(v.tl[0] / tileSize), x1 = Math.floor((v.tl[0] + v.w) / tileSize);
      const y0 = Math.max(0, Math.floor(v.tl[1] / tileSize)), y1 = Math.min(n - 1, Math.floor((v.tl[1] + v.h) / tileSize));
      const need = new Set();
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const wx = ((x % n) + n) % n, key = z + '/' + wx + '/' + y;
        need.add(key);
        let img = cache.get(key);
        if (!img) {
          img = document.createElement('img');
          img.alt = '';
          img.draggable = false;
          img.src = 'https://webrd0' + ((wx + y) % 4 + 1) + '.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x=' + wx + '&y=' + y + '&z=' + z;
          img.addEventListener('load', () => { loaded++; loadNote.style.display = 'none'; if (wrap.classList.contains('gm-offline')) { wrap.classList.remove('gm-offline'); wrap.querySelector('.gm-attr').textContent = '在线地图 © 高德 · 路线/节点为模型映射'; } });
          img.addEventListener('error', () => { img.style.visibility = 'hidden'; errs++; if (!loaded && errs >= 8) fail(); });
          cache.set(key, img);
          tilesBox.appendChild(img);
        }
        img.style.width = img.style.height = (tileSize + (opts.fill ? 0.5 : 0)) + 'px';
        img.style.left = (x * tileSize - v.tl[0]) + 'px';
        img.style.top = (y * tileSize - v.tl[1]) + 'px';
      }
      cache.forEach((img, key) => { if (!need.has(key)) { img.remove(); cache.delete(key); } });
    }
    function renderOverlay(v) {
      svg.setAttribute('width', v.w); svg.setAttribute('height', v.h);
      svg.setAttribute('viewBox', '0 0 ' + v.w + ' ' + v.h);
      let d = '';
      route.forEach((ll, i) => {
        const p = px(ll[0], ll[1]);
        d += (i ? 'L' : 'M') + (p[0] - v.tl[0]).toFixed(1) + ',' + (p[1] - v.tl[1]).toFixed(1);
      });
      svg.innerHTML =
        '<path d="' + d + '" fill="none" stroke="#22d3ee" stroke-opacity=".22" stroke-width="12" stroke-linecap="round"/>' +
        '<path d="' + d + '" fill="none" stroke="#0b3a55" stroke-width="6.5" stroke-linecap="round"/>' +
        '<path class="gm-flow" d="' + d + '" fill="none" stroke="#35e0ff" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="10 7"/>';
      const nodes = Array.isArray(opts.nodes) ? opts.nodes : [
        ...D.events.filter(e => cockpit ? !e.status.includes('已恢复') : D.isOpenMajor(e)).map(e => ({
          kind:'event', code:e.id, km:e.km, label:e.name, cls:D.isOpenMajor(e) ? 'critical' : 'warning'
        })),
        ...D.TOLLS.map(t => ({kind:'toll', code:t.id, km:t.km, label:t.name})),
        ...D.TUNNELS.map(t => ({kind:'tunnel', code:t.id, km:(t.start+t.end)/2, label:t.name, cls:t.hero ? 'hero' : ''})),
        ...D.ROOMS.map(r => ({kind:'room', code:r.id, km:r.km, label:r.name.replace('机房', '')}))
      ];
      let evIdx = 0;
      const placed = [];
      const leaders = [];
      const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      nodesBox.innerHTML = nodes.filter(n => n && Number.isFinite(n.km) && inScope(n.km)).map(n => {
        const ll = kmLL(n.km), p = px(ll[0], ll[1]);
        const x = p[0] - v.tl[0], y = p[1] - v.tl[1];
        if (x < -80 || x > v.w + 80 || y < -40 || y > v.h + 40) return '';
        let oy = n.kind === 'tunnel' ? 16 : n.kind === 'toll' ? -14 : n.kind === 'event' ? -16 - (evIdx++ % 2) * 17 : 0;
        const compact = n.kind === 'room' || (cockpit && n.cls === 'warning');
        const w = compact ? 24 : n.label.length * 12 + 26, h = cockpit ? 23 : 18;
        const dir = (n.kind === 'toll' || n.kind === 'event') ? -1 : 1;
        for (let t = 0; t < (scoped ? Math.max(4, nodes.length) : 4); t++) {
          const rect = { x: x - w / 2, y: y + oy - h / 2, w, h };
          if (!placed.some(q => hit(rect, q))) { placed.push(rect); break; }
          oy += dir * 20;
        }
        if ((scoped || cockpit) && Math.abs(oy) > 12) {
          const lineEnd = y + oy - Math.sign(oy) * h / 2;
          leaders.push('<line x1="' + x + '" y1="' + y + '" x2="' + x + '" y2="' + lineEnd + '" stroke="#8cabad" stroke-opacity=".65"/>');
        }
        const esc = window.UI.esc;
        const marker = n.kind === 'event' ? n.cls : n.kind;
        const symbol = cockpit && nodeIcons[marker] ? window.UI.icon(nodeIcons[marker], 13) : '<i></i>';
        return '<button aria-label="' + esc(n.label) + '" class="gm-n ' + esc(n.kind) + ' ' + esc(n.cls || '') + '" style="left:' + x.toFixed(1) + 'px;top:' + (y + oy).toFixed(1) + 'px" data-kind="' + esc(n.kind) + '" data-code="' + esc(n.code) + '" title="' + esc(n.label) + '">' + symbol + '<span>' + esc(n.label) + '</span></button>';
      }).join('') + kmLabels.map(km => {
        const ll = kmLL(km), p = px(ll[0], ll[1]);
        const x = p[0] - v.tl[0], y = p[1] - v.tl[1];
        if (x < 0 || x > v.w || y < 0 || y > v.h) return '';
        let top = y + 14;
        if (opts.fill) {
          const label = {x:x-26, y:top, w:52, h:12};
          while (placed.some(item => hit(item, label))) label.y += 13;
          top = label.y;
          placed.push(label);
        }
        return '<span class="gm-km" style="left:' + x.toFixed(1) + 'px;top:' + top.toFixed(1) + 'px">' + D.kmText(km) + '</span>';
      }).join('');
      if (leaders.length) svg.insertAdjacentHTML('beforeend', leaders.join(''));
      nodesBox.querySelectorAll('.gm-n').forEach(b => b.addEventListener('click', ev => {
        ev.stopPropagation();
        opts.onSelect && opts.onSelect({ kind: b.dataset.kind, code: b.dataset.code });
      }));
    }
    function render() {
      if (failed) return;
      const v = view();
      renderTiles(v);
      renderOverlay(v);
      if (loaded) loadNote.style.display = 'none';
    }
    let frame = 0;
    function requestMapFrame() {
      if (!frame) frame=requestAnimationFrame(()=>{
        frame=0;
        render();
      });
    }
    let drag = null;
    function onDown(ev) {
      if (!ev.isPrimary || ev.button!==0 || ev.target.closest('.gm-ctl')) return;
      drag={id:ev.pointerId,x:ev.clientX,y:ev.clientY,origin:px(center.lng,center.lat),moving:false};
      (ev.target.closest('.gm-n') || wrap).setPointerCapture(ev.pointerId);
    }
    function onMove(ev) {
      if (!drag || drag.id!==ev.pointerId) return;
      const dx=ev.clientX-drag.x, dy=ev.clientY-drag.y;
      if (!drag.moving) {
        if (Math.hypot(dx,dy)<5) return;
        drag.moving=true;
        wrap.setPointerCapture(ev.pointerId);
        wrap.classList.add('grabbing');
      }
      homeView=false;
      const [lng,lat]=unpx(drag.origin[0]-dx,drag.origin[1]-dy);
      center={lng,lat:Math.max(-80,Math.min(80,lat))};
      requestMapFrame();
    }
    function onUp(ev) {
      if (drag?.id!==ev.pointerId) return;
      drag=null;
      wrap.classList.remove('grabbing');
    }
    function zoomAt(delta, mx, my) {
      const level=Math.log2(world()/256);
      const next=Math.max(8,Math.min(scoped ? 18 : 14,level+delta));
      if (Math.abs(next-level)<0.00001) return;
      const v=view();
      const anchor=unpx(v.tl[0]+mx,v.tl[1]+my);
      homeView=false;
      z=Math.round(next);
      tileSize=256*Math.pow(2,next-z);
      const point=px(anchor[0],anchor[1]);
      const [lng,lat]=unpx(point[0]+v.w/2-mx,point[1]+v.h/2-my);
      center={lng,lat:Math.max(-80,Math.min(80,lat))};
      requestMapFrame();
    }
    function onWheel(ev) {
      ev.preventDefault();
      if (drag || !ev.deltaY) return;
      const unit=ev.deltaMode===1?16:ev.deltaMode===2?wrap.clientHeight:1;
      const delta=Math.max(-1,Math.min(1,-ev.deltaY*unit/280));
      const rect=wrap.getBoundingClientRect();
      zoomAt(delta,ev.clientX-rect.left,ev.clientY-rect.top);
    }
    wrap.addEventListener('pointerdown', onDown);
    wrap.addEventListener('pointermove', onMove);
    wrap.addEventListener('pointerup', onUp);
    wrap.addEventListener('pointercancel', onUp);
    wrap.addEventListener('wheel', onWheel, { passive: false });
    wrap.querySelectorAll('.gm-ctl button').forEach(b => b.addEventListener('click', () => {
      const dz = +b.dataset.z;
      if (dz === 0) resetView();
      else zoomAt(dz, wrap.clientWidth / 2, wrap.clientHeight / 2);
    }));
    function resetView() {
      drag = null; wrap.classList.remove('grabbing');
      homeView = true;
      tileSize = 256;
      z = fitZoom();
      center = { lng: HOME.lng, lat: HOME.lat };
      render();
    }
    const ro = new ResizeObserver(() => { if (homeView) z = fitZoom(); render(); });
    ro.observe(wrap);
    render();
    const inst = {
      resetView,
      destroy() {
        failed = true;
        clearTimeout(failTimer);
        cancelAnimationFrame(frame);
        ro.disconnect();
        cache.forEach(img => img.remove()); cache.clear();
        wrap.remove();
        const i = instances.indexOf(inst);
        if (i >= 0) instances.splice(i, 1);
      }
    };
    instances.push(inst);
    return inst;
  };

  Twin.destroyAll = function () { instances.slice().forEach(i => i.destroy()); };
  Twin.instances = instances;
  Twin.Twin = Twin;
  // Reuse the inspection model in the bridge scene without creating another camera or renderer.
  Twin.createTunnelDetail = function (three, sceneKey) {
    const cache = new Map();
    const detail = Object.assign(Object.create(Twin.prototype), {
      three, sceneKey, scene: new three.Group(), traffic: 26,
      equipGroups: {}, pickables: [], spinners: [], pulses: [], labelSprites: [],
      sharedGeometry(key, make) {
        if (!cache.has(key)) cache.set(key, make());
        return cache.get(key);
      }
    });
    detail.buildTunnel();
    return detail;
  };
  Twin.ROAD_SCENES = ROAD_SCENES;
  Twin.FEATURE_NODES = FEATURE_NODES;
  window.Twin = Twin;
})();
