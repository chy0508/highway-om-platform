/* 机房剖切模型、机柜 U 位与动环视图，复用孪生场景的相机和渲染器。 */
(function () {
  'use strict';

  const T = window.THREE;
  const D = window.DB;
  const roomWidth = 48, roomDepth = 28;
  const rackWidth = 1.64, rackDepth = 1.46, rackHeight = 2.68;
  const unitHeight = .054, rackUnits = 42, railBottom = .20;
  const rowPositions = [-9.1, -5, -.9, 3.2, 7.3];
  const columnPositions = [-19.1, -17.36, -15.62, -7.55, -5.81, -4.07];
  const coldAisles = [-7.05, 1.15, 9.5];
  const hotAisles = [-11.1, -2.95, 5.25];
  const statusColor = { online: 0x2bb6a1, warn: 0xf1aa41, offline: 0xdd574d, empty: 0x658398 };
  const alarmRank = { critical: 4, major: 3, minor: 2, info: 1 };
  const openDoorAngle = -1.83;
  const seatedPosition = .014;
  const trayTravel = 1.13;
  const slotY = slot => railBottom + (slot.start - 1 + slot.units / 2) * unitHeight;

  function material(color, options = {}) {
    return new T.MeshStandardMaterial({ color: new T.Color(color).convertSRGBToLinear(), roughness: .76, ...options });
  }
  function ink(color, options = {}) {
    return new T.MeshBasicMaterial({ color: new T.Color(color).convertSRGBToLinear(), toneMapped: false, ...options });
  }
  function group(parent, name) {
    const node = new T.Group();
    node.name = name;
    parent.add(node);
    return node;
  }
  function canvasTexture(width, height, draw) {
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width, height });
    draw(canvas.getContext('2d'), width, height);
    const map = new T.CanvasTexture(canvas);
    map.encoding = T.sRGBEncoding;
    map.anisotropy = 4;
    return map;
  }
  function floorPlaque(parent, text, x, z, width, color = '#345668') {
    const map = canvasTexture(384, 96, (ctx, w, h) => {
      ctx.fillStyle = '#e3e9eb';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 8, h);
      ctx.font = '600 43px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, w / 2 + 6, h / 2, w - 30);
    });
    const mesh = new T.Mesh(new T.PlaneGeometry(width, width / 4), ink(0xffffff, { map }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, .017, z);
    parent.add(mesh);
  }

  function rackPlan(roomDevices, roomId) {
    const racks = rowPositions.flatMap((z, row) => columnPositions.map((x, col) => ({
      id: String.fromCharCode(65 + row) + '-' + String(col + 1).padStart(2, '0'),
      x, z, row, yaw: row % 2 ? Math.PI : 0, slots: [], status: 'empty'
    })));
    const assets = roomDevices.filter(d => ['应用服务器', '存储阵列'].includes(d.type));
    const order = [0, 9, 12, 21, 24, 3, 6, 15, 18, 27, ...racks.keys()];
    const rackOrder = [...new Set(order)].map(index => racks[index]);
    const inService = Math.min(racks.length, Math.max(1, Math.ceil(assets.length * .67)));
    const slots = new Map();
    assets.forEach((device, i) => {
      const rack = rackOrder[i % inService];
      const units = device.type === '存储阵列' ? 4 : 2;
      const start = rack.slots.length ? Math.max(24, rack.slots.at(-1).start + rack.slots.at(-1).units + 2) : 12;
      if (start + units - 1 > rackUnits) return;
      const slot = { device, start, units, rack };
      rack.slots.push(slot);
      slots.set(device.code, slot);
      rack.status = rack.slots.some(item => item.device.status === 'offline') ? 'offline'
        : rack.slots.some(item => item.device.status === 'warn') ? 'warn' : 'online';
    });
    for (const rack of racks) {
      if (!rack.slots.length) continue;
      const existing = new Map(rack.slots.map(slot => [slot.start, slot]));
      for (let start = 1; start <= rackUnits;) {
        const installed = existing.get(start);
        if (installed) {
          start += installed.units;
          continue;
        }
        const units = start === rackUnits || existing.has(start + 1) ? 1 : 2;
        const code = roomId + '-' + rack.id + '-U' + String(start).padStart(2, '0');
        const device = {
          code, name: '应用服务器', type: '应用服务器',
          model: units + 'U 机架式', status: 'online', alarms: []
        };
        const slot = { device, start, units, rack, layoutOnly: true };
        rack.slots.push(slot);
        slots.set(code, slot);
        start += units;
      }
      rack.slots.sort((a, b) => a.start - b.start);
    }
    return { racks, slots };
  }

  function alarmForDevice(device) {
    const active = device.alarms.filter(alarm => alarm.status === 'active')
      .sort((a, b) => (alarmRank[b.level] || 0) - (alarmRank[a.level] || 0));
    if (!active.length && device.status === 'online') return null;
    const offline = device.status === 'offline';
    const level = active[0]?.level;
    const score = Math.max(offline ? 3 : 2, alarmRank[level] || 0);
    return { device, level, score, title: active[0]?.type || (offline ? '设备离线' : '设备异常'),
      color: score >= 3 ? 0xff5249 : 0xf3ae48 };
  }

  function overviewPose(aspect, level = 'overview') {
    const plan = {
      overview: { x: -2.6, y: -1.55, z: .1, r: 54, theta: .53, phi: .87 },
      top: { x: 0, y: .1, z: 0, r: 40, theta: 0, phi: .19 },
      side: { x: 0, y: 1.2, z: 0, r: 52, theta: .11, phi: 1.18 },
      close: { x: -10, y: 1.5, z: -6.95, r: 9.4, theta: -1.18, phi: 1.45 }
    };
    const pose = plan[level];
    if (!pose) return null;
    if (level !== 'close') pose.r = Math.max(pose.r, 27 / (.43 * Math.max(.38, aspect)));
    return pose;
  }

  function create(twin, room) {
    const roomDevices = D.devices.filter(device => device.place === room.name);
    const { racks, slots } = rackPlan(roomDevices, room.id);
    const alarmRecords = new Map(roomDevices.map(alarmForDevice).filter(Boolean).map(record => [record.device.code, record]));
    const world = group(twin.scene, room.name + ' · 剖切模型');
    const detail = group(twin.scene, '机柜与服务器近景');
    const model = {
      room, world, detail, racks, slots, byRack: new Map(racks.map(rack => [rack.id, rack])),
      equipment: new Map(), cameras: new Map(), detailCache: new Map(), overlay: 'layout',
      view: { level: 'room' }, heatRequested: false, activeDetail: null,
      rackMotion: new Map(), alarmPaints: new Map(), selectedAlert: null,
      reducedMotion: Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
    };
    const boxGeo = new T.BoxGeometry(1, 1, 1);
    const shell = material(0xc9d1d4), white = material(0xdce1e2), base = material(0x22343f);
    const windowPane = material(0x637a85, { metalness: .15 });
    const rackMetal = material(0x29363e, { metalness: .24, roughness: .56 });
    const frameMetal = material(0xaab9c1, { metalness: .19, roughness: .68 });
    const rackTopMark = ink(0x68cbeb);
    const rail = material(0x71828b, { metalness: .42, roughness: .55 });
    const chassis = material(0x9baab0, { metalness: .32, roughness: .63 });
    const dark = material(0x121d24, { roughness: .88 });
    const glass = material(0x649699, { transparent: true, opacity: .31, depthWrite: false, roughness: .2 });
    const gold = ink(0xe89425), blue = ink(0x62c4f6);
    const indicators = Object.fromEntries(Object.entries(statusColor).map(([key, color]) => [key, ink(color)]));
    const panelMap = canvasTexture(256, 512, (ctx, w, h) => {
      ctx.fillStyle = '#2c3942';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#111b21';
      ctx.fillRect(23, 21, 179, 427);
      for (let y = 26; y < 440; y += 10) {
        ctx.fillStyle = y % 30 === 6 ? '#63717a' : '#46565e';
        ctx.fillRect(27, y, 170, 1.7);
        ctx.fillStyle = '#172328';
        for (let x = 28; x < 197; x += 7) ctx.fillRect(x, y + 3, 4, 3);
      }
      ctx.strokeStyle = '#657983';
      ctx.strokeRect(12.5, 11.5, 214, 453);
      ctx.fillStyle = '#9ca8aa';
      ctx.fillRect(20, 449, 38, 6);
    });
    const meshDoor = material(0xffffff, { map: panelMap, metalness: .1 });
    const lidMap = canvasTexture(512, 512, (context, w, h) => {
      context.fillStyle = '#9eaaae';
      context.fillRect(0, 0, w, h);
      const tone = D.rng('服务器钣金');
      for (let y = 3; y < h - 3; y += 3) {
        context.fillStyle = tone() > .46 ? 'rgba(255,255,255,.12)' : 'rgba(38,52,60,.10)';
        context.fillRect(16, y, w - 32, 1);
      }
      context.strokeStyle = '#657982';
      context.lineWidth = 2;
      context.strokeRect(17, 13, w - 34, h - 26);
      context.fillStyle = '#7f9096';
      context.fillRect(41, 45, w - 82, 148);
      for (let y = 56; y < 184; y += 12) {
        for (let x = 50; x < w - 63; x += 26) {
          context.fillStyle = '#3c4d57';
          context.fillRect(x, y, 16, 4);
          context.fillStyle = '#bdc9ca';
          context.fillRect(x, y + 4, 16, 1);
        }
      }
      context.fillStyle = '#d4dcdd';
      context.fillRect(54, 319, 111, 56);
      context.fillStyle = '#657b86';
      for (let y = 327; y < 367; y += 6) context.fillRect(62, y, 83, 2);
      for (const x of [28, 484]) for (const y of [27, 251, 483]) {
        context.beginPath();
        context.fillStyle = '#4e616b';
        context.arc(x, y, 5, 0, Math.PI * 2);
        context.fill();
        context.fillStyle = '#c7d1d4';
        context.fillRect(x - 3, y, 6, 1);
      }
    });
    const lid = material(0xf2f4f3, { map: lidMap, roughness: .59, metalness: .17 });
    const lidGeometry = new T.PlaneGeometry(1.35, 1.49);
    const numberMap = canvasTexture(64, 1024, (context, w, h) => {
      context.fillStyle = '#63727b';
      context.fillRect(0, 0, w, h);
      context.fillStyle = '#151d23';
      context.font = 'bold 19px Consolas, monospace';
      for (let i = 1; i <= rackUnits; i++) {
        const y = h - (i - .5) / rackUnits * h;
        context.fillRect(6, y - 4, 11, 8);
        if (i === 1 || i === rackUnits || i % 5 === 0) context.fillText(String(i).padStart(2, '0'), 27, y + 6);
      }
    });
    const railNumbers = ink(0xffffff, { map: numberMap });
    const railNumberGeometry = new T.PlaneGeometry(.105, rackUnits * unitHeight);

    function box(parent, mat, width, height, depth, x, y, z, cast = true) {
      const mesh = new T.Mesh(boxGeo, mat);
      mesh.scale.set(width, height, depth);
      mesh.position.set(x, y, z);
      mesh.castShadow = cast;
      mesh.receiveShadow = Boolean(mat.isMeshStandardMaterial);
      parent.add(mesh);
      return mesh;
    }
    function pick(mesh, data) {
      mesh.userData = data;
      twin.pickables.push(mesh);
      return mesh;
    }
    function markAlarm(parent, alarm, width, height, depth, y) {
      if (!alarm) return;
      if (!model.alarmPaints.has(alarm.color)) {
        const tint = new T.Color(alarm.color).convertSRGBToLinear();
        model.alarmPaints.set(alarm.color, {
          outline: new T.LineBasicMaterial({ color: tint, transparent: true, depthWrite: false, opacity: .85, toneMapped: false }),
          bar: ink(alarm.color, { transparent: true, depthWrite: false, opacity: .82 })
        });
      }
      const { outline, bar } = model.alarmPaints.get(alarm.color);
      const bounds = new T.BoxGeometry(width + .06, height + .045, depth + .08);
      const edges = new T.LineSegments(new T.EdgesGeometry(bounds), outline);
      bounds.dispose();
      edges.name = '告警轮廓';
      edges.position.y = y;
      edges.renderOrder = 4;
      parent.add(edges);
      const accent = box(parent, bar, width * .72, Math.min(.065, height * .24), .028,
        0, y + height * .45, depth / 2 + .046, false);
      accent.renderOrder = 4;
    }
    function glazedWall(x, z, length, yaw) {
      const wall = group(world, '外墙与观察窗');
      wall.position.set(x, 0, z);
      wall.rotation.y = yaw;
      box(wall, shell, length, 1.26, .30, 0, .63, 0);
      box(wall, white, length, .68, .30, 0, 3.13, 0);
      const sections = Math.round(length / 5.8);
      const bay = length / sections;
      for (let i = 0; i < sections; i++) {
        const cx = -length / 2 + (i + .5) * bay;
        box(wall, shell, bay, .22, .30, cx, 1.37, 0);
        box(wall, base, bay - .84, 1.25, .18, cx, 2.125, 0);
        box(wall, windowPane, bay - .97, 1.10, .186, cx, 2.125, 0, false);
        box(wall, shell, .74, 1.45, .31, cx - bay / 2 + .38, 2.12, 0);
      }
      box(wall, shell, .38, 1.45, .31, length / 2 - .18, 2.12, 0);
      box(wall, rail, length, .065, .35, 0, 3.49, 0);
    }

    const tiles = canvasTexture(256, 256, (ctx, w, h) => {
      const random = D.rng('机房防静电地板');
      ctx.fillStyle = '#a2afb4';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ced8d9';
      ctx.fillRect(2, 2, w - 4, h - 4);
      for (let i = 0; i < 700; i++) {
        ctx.fillStyle = i % 2 ? 'rgba(78,97,104,.08)' : 'rgba(255,255,255,.22)';
        ctx.fillRect(random() * w, random() * h, 1 + random() * 2, 1 + random() * 2);
      }
    });
    tiles.wrapS = tiles.wrapT = T.RepeatWrapping;
    tiles.repeat.set(roomWidth / 1.2, roomDepth / 1.2);
    const pad = new T.Mesh(new T.PlaneGeometry(roomWidth, roomDepth), material(0xffffff, { map: tiles, roughness: .83 }));
    pad.rotation.x = -Math.PI / 2;
    pad.receiveShadow = true;
    world.add(pad);
    box(world, shell, roomWidth, .5, roomDepth, 0, -.26, 0);
    box(world, base, 48.36, .36, 28.36, 0, -.62, 0);
    box(world, rail, 48.36, .055, 28.36, 0, -.48, 0, false);
    glazedWall(0, -13.9, 48, 0);
    glazedWall(-23.88, 0, 27.8, Math.PI / 2);
    box(world, shell, 47.8, .63, .26, 0, .315, 13.87);
    box(world, rail, 47.8, .058, .30, 0, .65, 13.87);
    box(world, shell, .26, .63, 27.7, 23.87, .315, 0);
    box(world, rail, .30, .058, 27.7, 23.87, .65, 0);
    model.cameraEnvelope = group(world, '监控视角顶棚');
    model.cameraEnvelope.visible = false;
    box(model.cameraEnvelope, shell, 48, .18, 28, 0, 3.63, 0, false);
    box(model.cameraEnvelope, shell, 47.8, 2.89, .26, 0, 2.075, 13.87, false);
    box(model.cameraEnvelope, shell, .26, 2.89, 27.7, 23.87, 2.075, 0, false);
    const ceilingLight = ink(0xe1eef1);
    for (const z of [-10.5, -4, 2.8, 9.8]) {
      box(model.cameraEnvelope, ceilingLight, 24, .039, .24, -8.1, 3.51, z, false);
    }

    const partition = group(world, '防火隔墙与通行门');
    for (const [z, length] of [[-7.9, 11.6], [8.2, 11.1]]) {
      box(partition, shell, .24, 1.14, length, 7.8, .57, z);
      box(partition, glass, .13, 1.28, length, 7.8, 1.78, z, false);
      box(partition, rail, .24, .08, length, 7.8, 2.43, z);
      for (const edge of [-1, 0, 1]) box(partition, rail, .26, 2.45, .09, 7.8, 1.23, z + edge * length / 2);
    }
    for (const z of [-1.9, 2.62]) box(partition, shell, .28, 2.58, .21, 7.8, 1.29, z);
    box(partition, shell, .27, .30, 4.71, 7.8, 2.51, .36);
    box(partition, base, .20, .032, 4.40, 7.8, .017, .36, false);
    box(partition, shell, 12.7, 1.07, .23, 17.47, .54, -2.2);
    box(partition, glass, 12.7, 1.37, .115, 17.47, 1.74, -2.2, false);
    for (const x of [11.15, 15.4, 19.55, 23.72]) box(partition, rail, .085, 2.47, .26, x, 1.24, -2.2);
    box(partition, rail, 12.7, .067, .23, 17.47, 2.45, -2.2);
    model.labels = group(world, '分区标识');
    floorPlaque(model.labels, '设备机房', -10.7, 11.9, 6.2);
    floorPlaque(model.labels, '动力配电区', 17.4, -3.6, 5.5, '#846132');
    floorPlaque(model.labels, '运维值守区', 16.8, 11.4, 5.6);

    const screenMap = canvasTexture(256, 128, (ctx, w, h) => {
      ctx.fillStyle = '#102833';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#196177';
      ctx.fillRect(14, 13, w - 28, 9);
      ctx.fillStyle = '#4c8191';
      for (let i = 0; i < 6; i++) ctx.fillRect(16, 35 + i * 13, 48 - i * 2, 3);
      ctx.strokeStyle = '#59d7da';
      ctx.lineWidth = 3;
      ctx.beginPath();
      [87, 79, 87, 55, 68, 42, 49, 29].forEach((y, i) => {
        if (i === 0) ctx.moveTo(84, y + 17); else ctx.lineTo(84 + i * 21, y + 17);
      });
      ctx.stroke();
    });
    const screenMaterial = ink(0xffffff, { map: screenMap });
    for (const z of [2.6, 7.1]) {
      const desk = group(world, '运维工位');
      box(desk, white, 6.4, .17, 1.82, 16.8, .93, z);
      for (const x of [14.0, 19.58]) box(desk, rackMetal, .31, .86, 1.62, x, .46, z);
      for (const x of [14.65, 16.8, 18.95]) {
        box(desk, dark, 1.36, .80, .10, x, 1.52, z - .47);
        const screen = new T.Mesh(new T.PlaneGeometry(1.26, .69), screenMaterial);
        screen.position.set(x, 1.52, z - .415);
        desk.add(screen);
        box(desk, rackMetal, .15, .19, .14, x, 1.06, z - .47);
        box(desk, dark, .66, .033, .24, x, 1.038, z + .32);
        box(desk, rackMetal, .68, .15, .62, x, .57, z + 1.26);
        box(desk, rackMetal, .68, .53, .14, x, .83, z + 1.55);
        box(desk, rail, .14, .50, .14, x, .28, z + 1.24);
        box(desk, dark, .83, .08, .11, x, .09, z + 1.24);
        box(desk, dark, .11, .07, .79, x, .09, z + 1.24);
      }
    }

    const rackRows = group(world, '机柜列');
    const grateMap = canvasTexture(128, 96, (context, w, h) => {
      context.fillStyle = '#94a8ae';
      context.fillRect(0, 0, w, h);
      context.fillStyle = '#3a5966';
      for (let y = 10; y < h - 9; y += 9) context.fillRect(8, y, w - 16, 3);
    });
    const grating = material(0xffffff, { map: grateMap, roughness: .88 });
    for (const [i, z] of coldAisles.entries()) {
      for (let x = -20.4; x < .6; x += 1.35) {
        box(rackRows, grating, 1.19, .016, .84, x, .008, z, false);
      }
      floorPlaque(model.labels, '冷通道 ' + (i + 1), 3.7, z, 4.1);
    }
    hotAisles.forEach((z, i) => floorPlaque(model.labels, '热通道 ' + (i + 1), 3.7, z, 4.1, '#8a5b44'));
    const cabinets = group(rackRows, '设备机柜');
    twin.equipGroups.racks = cabinets;
    for (const rack of racks) {
      const stand = group(cabinets, '机柜 ' + rack.id);
      stand.position.set(rack.x, 0, rack.z);
      stand.rotation.y = rack.yaw;
      const occupancy = rack.slots.length ? rack.slots.length + ' 台设备' : '空柜';
      const target = { kind: 'room-rack', code: rack.id, name: '机柜 ' + rack.id + ' · ' + occupancy };
      if (!rack.slots.length) {
        const frame = group(stand, '空柜框架');
        const beam = .13;
        const postX = (rackWidth - beam) / 2;
        const postZ = (rackDepth - beam) / 2;
        const top = rackHeight - beam / 2;
        box(frame, frameMetal, rackWidth, .11, rackDepth, 0, .055, 0);
        for (const side of [-1, 1]) {
          const x = side * postX;
          const z = side * postZ;
          box(frame, frameMetal, beam, rackHeight, beam, x, rackHeight / 2, postZ);
          box(frame, frameMetal, beam, rackHeight, beam, x, rackHeight / 2, -postZ);
          box(frame, frameMetal, beam, beam, rackDepth, x, top, 0);
          box(frame, frameMetal, rackWidth - 2 * beam, beam, beam, 0, top, z);
        }
        frame.children.forEach(part => pick(part, target));
        continue;
      }
      pick(box(stand, rackMetal, rackWidth, rackHeight, rackDepth, 0, rackHeight / 2, 0),
        target);
      box(stand, base, rackWidth - .08, .11, rackDepth + .02, 0, .06, 0);
      box(stand, rail, rackWidth + .022, .04, rackDepth, 0, rackHeight, 0);
      const topMark = box(stand, rackTopMark, rackWidth - .32, .023, .27,
        0, rackHeight + .032, .42, false);
      topMark.name = '有设备顶标';
      pick(topMark, target);
      for (const side of [-1, 1]) {
        box(stand, meshDoor, rackWidth - .09, 2.49, .024, 0, 1.34, side * (rackDepth / 2 + .014), false);
        box(stand, rail, .047, .38, .06, side * .64, 1.46, side * (rackDepth / 2 + .035), false);
      }
      box(stand, indicators[rack.status], .23, .052, .037, -.52, 2.52, rackDepth / 2 + .029, false);
      box(stand, indicators[rack.status], rackWidth, .029, .047, 0, .18, rackDepth / 2 + .03, false);
      const alarm = rack.slots.map(slot => alarmRecords.get(slot.device.code)).filter(Boolean)
        .sort((a, b) => b.score - a.score)[0];
      markAlarm(stand, alarm, rackWidth, rackHeight, rackDepth, rackHeight / 2);
    }
    const containment = group(world, '冷通道围护');
    for (const z of [-8.29, -5.81]) box(containment, rail, 5.03, .067, .081, -17.36, 2.74, z, false);
    box(containment, glass, 5.03, .030, 2.47, -17.36, 2.77, -7.05, false);
    for (const x of [-19.85, -14.87]) {
      for (const z of [-8.27, -5.83]) box(containment, rail, .077, 2.73, .078, x, 1.365, z);
      box(containment, glass, .033, 2.60, 2.41, x, 1.37, -7.05, false);
    }

    const power = group(world, '供配电设备');
    const fans = group(world, '精密空调');
    const monitor = group(world, '动环与视频监控');
    const light = group(world, '照明');
    Object.assign(twin.equipGroups, { power, fan: fans, cam: monitor, light });
    const byType = type => roomDevices.filter(device => device.type === type);
    function equipment(parent, name, device, suffix, x, z, width, height, color) {
      const code = device?.code || room.id + '-' + suffix;
      const cab = group(parent, name);
      cab.position.set(x, 0, z);
      const body = pick(box(cab, color, width, height, 1.34, 0, height / 2, 0),
        { kind: 'device', code, name: device?.name || name });
      box(cab, base, width - .19, height * .41, .037, 0, height * .37, .685, false);
      for (let y = .36; y < height * .51; y += .145) box(cab, rail, width - .34, .025, .038, 0, y, .711, false);
      box(cab, dark, width * .48, .30, .037, 0, height * .78, .69, false);
      box(cab, indicators[device?.status || 'online'], width * .31, .049, .041, 0, height * .8, .713, false);
      model.equipment.set(code, cab);
      markAlarm(cab, alarmRecords.get(code), width, height, 1.42, height / 2);
      return { code, body, cab };
    }
    const ups = equipment(power, 'UPS 主机', byType('UPS主机')[0], 'UPS', 13.6, -9.5, 2.26, 2.51, white);
    equipment(power, '蓄电池柜', byType('UPS蓄电池组')[0], 'BAT', 17.05, -9.5, 2.44, 2.39, rackMetal);
    const distribution = equipment(power, '机房配电柜', byType('配电柜')[0], 'PDB', 20.8, -9.5, 2.13, 2.49, white);
    equipment(power, '核心交换机', byType('核心交换机')[0], 'SW', 5.18, -10.25, 1.85, 2.53, rackMetal);
    equipment(monitor, '动环监控主机', byType('动环监控主机')[0], 'ENV', 11.58, 4.8, 1.49, 2.36, white);
    const airUnits = byType('精密空调');
    equipment(fans, '精密空调', airUnits[0], 'AC1', -21.45, -11.46, 2.0, 2.68, white);
    equipment(fans, '精密空调', airUnits[1], 'AC2', -21.45, 10.9, 2.0, 2.68, white);
    model.powerDevices = [ups.code, distribution.code];
    model.alerts = new Map([...alarmRecords].filter(([code]) => slots.has(code) || model.equipment.has(code)));

    const lightMaterial = ink(0xdceef6);
    twin.roomStrips = [];
    for (const z of [-11.2, -2.92, 5.22, 11.86]) {
      for (const x of [-20.9, 5.2]) {
        box(light, rail, .98, .09, .31, x, 3.27, z, false);
        const fixture = box(light, lightMaterial, .81, .053, .21, x, 3.20, z, false);
        twin.roomStrips.push(fixture);
        const code = room.id + '-LT-' + twin.roomStrips.length;
        fixture.name = '顶棚照明 ' + twin.roomStrips.length;
        pick(fixture, {kind:'schematic', code, name:fixture.name});
        model.equipment.set(code, fixture);
      }
    }
    const smokeShape = new T.CylinderGeometry(.16, .19, .082, 16);
    for (const [index, x] of [-13.8, -2.15, 17.6].entries()) {
      const head = new T.Mesh(smokeShape, white);
      head.position.set(x, 3.34, -12.8);
      monitor.add(head);
      const code = room.id + '-SM-' + (index + 1);
      head.name = '感烟探测器';
      pick(head, {kind:'schematic', code, name:head.name});
      model.equipment.set(code, head);
    }
    box(monitor, blue, 29.4, .016, .055, -7.1, .025, 12.73, false);

    model.powerLayer = group(power, 'UPS 出线与机柜列供电');
    model.powerLayer.visible = false;
    function cable(points) {
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]];
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const wire = box(model.powerLayer, gold, length + .03, .04, .155,
          (a[0] + b[0]) / 2, .041, (a[1] + b[1]) / 2, false);
        wire.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
      }
    }
    cable([[13.6, -8.8], [13.6, -6.8], [20.8, -6.8], [20.8, -8.8]]);
    cable([[20.8, -6.8], [9.45, -6.8], [9.45, .25], [5.88, .25]]);
    cable([[5.88, -10.25], [5.88, 8.15]]);
    rowPositions.forEach((z, row) => {
      const branch = z + (row % 2 ? .96 : -.96);
      cable([[5.88, branch], [columnPositions[0], branch]]);
      for (const x of columnPositions) cable([[x, branch], [x, z + (row % 2 ? .76 : -.76)]]);
      box(model.powerLayer, gold, .24, .07, .24, 5.88, .065, branch, false);
    });

    const heatMap = canvasTexture(512, 256, () => {});
    const heat = new T.Mesh(new T.PlaneGeometry(29.1, 25.15),
      ink(0xffffff, { map: heatMap, transparent: true, opacity: .75, depthWrite: false }));
    heat.position.set(-8.62, .027, -.22);
    heat.rotation.x = -Math.PI / 2;
    heat.visible = false;
    heat.renderOrder = 2;
    world.add(heat);
    twin.heatPlane = heat;
    model.heatMap = heatMap;
    model.climateLayer = group(monitor, '温湿度测点');
    model.climateLayer.visible = false;
    for (const [i, z, channel] of [[1, -7.05, '冷通道'], [2, 1.15, '冷通道'], [3, 5.25, '热通道']]) {
      const x = i === 2 ? -10.3 : 1.45;
      box(model.climateLayer, rail, .067, 1.24, .067, x, .62, z, false);
      pick(box(model.climateLayer, white, .35, .29, .18, x, 1.27, z),
        { kind: 'room-sensor', code: 'TH-0' + i, name: channel + '温湿度测点', channel });
      box(model.climateLayer, blue, .225, .069, .018, x, 1.30, z + .098, false);
    }
    const air = new Float32Array(180 * 3);
    const directions = [];
    const random = D.rng('airflow-' + room.id);
    for (let i = 0; i < 180; i++) {
      const z = i % 2 ? coldAisles[Math.floor(i / 2) % 3] : hotAisles[Math.floor(i / 2) % 3];
      air.set([-20.9 + random() * 24.8, .24 + random() * 1.68, z + (random() - .5) * .73], i * 3);
      directions.push(i % 2 ? 1 : -1);
    }
    const airGeo = new T.BufferGeometry();
    airGeo.setAttribute('position', new T.BufferAttribute(air, 3));
    twin.airflow = new T.Points(airGeo, new T.PointsMaterial({ color: 0x39a6d7, size: .11, transparent: true, opacity: .66 }));
    twin.airflow.visible = false;
    twin.airflowDir = directions;
    world.add(twin.airflow);

    model.monitorLayer = group(monitor, '监控机位标记');
    model.monitorLayer.visible = false;
    const lensGeo = new T.SphereGeometry(.139, 12, 8);
    const cameraPositions = [
      ['入口监控', [8.36, 3.08, 11.88], [-3.75, .90, 2.45]],
      ['机柜区监控', [-22.14, 3.14, -11.88], [-9.35, 1.26, -.5]],
      ['供配电区监控', [22.27, 3.15, -3.5], [16.1, 1.2, -9.12]]
    ];
    cameraPositions.forEach(([name, location, target], i) => {
      const code = 'CCTV-0' + (i + 1);
      const camera = { code, name, location, target };
      model.cameras.set(code, camera);
      const node = group(monitor, name);
      node.position.set(...location);
      node.lookAt(new T.Vector3(...target));
      box(node, shell, .09, .25, .11, 0, .20, -.12, false);
      pick(box(node, white, .39, .29, .43, 0, 0, 0),
        { kind: 'room-camera', code, name });
      const lens = new T.Mesh(lensGeo, dark);
      lens.scale.z = .47;
      lens.position.z = .234;
      node.add(lens);
      const dot = new T.Mesh(new T.RingGeometry(.18, .244, 20), blue);
      dot.position.copy(node.position).y += .34;
      dot.quaternion.copy(node.quaternion);
      model.monitorLayer.add(dot);
    });

    function server(parent, slot, y, recessed) {
      const unit = group(parent, slot.device.code);
      unit.position.set(0, y, recessed ? seatedPosition : 0);
      const h = slot.units * unitHeight - .013;
      const depth = recessed ? 1.29 : 1.52;
      const front = depth / 2;
      const payload = { kind: 'room-server', code: slot.device.code, name: slot.device.name, rack: slot.rack.id };
      pick(box(unit, chassis, 1.38, h, depth, 0, 0, 0), payload);
      box(unit, rackMetal, 1.51, h * .86, .044, 0, 0, front, false);
      const top = new T.Mesh(lidGeometry, lid);
      top.rotation.x = -Math.PI / 2;
      top.position.y = h / 2 + .0025;
      top.scale.y = (depth - .02) / 1.49;
      top.receiveShadow = true;
      unit.add(top);
      for (const side of [-1, 1]) {
        box(unit, dark, .10, h * .59, .082, .71 * side, 0, front + .037, false);
        box(unit, rail, .045, h * .51, .029, .714 * side, 0, front + .087, false);
        box(unit, dark, .054, h * .55, depth - .12, .683 * side, 0, 0, false);
      }
      for (let x = -.53; x < .53; x += .178) {
        box(unit, dark, .154, h * .66, .047, x, 0, front + .027, false);
        box(unit, rail, .12, h * .17, .026, x, -h * .199, front + .06, false);
      }
      box(unit, dark, .08, h * .51, .047, .60, -.012, front + .027, false);
      for (const x of [-.46, -.17, .12, .44]) {
        box(unit, dark, .21, h * .60, .03, x, 0, -front - .016, false);
        for (const dx of [-.046, .046]) box(unit, rail, .058, h * .39, .016, x + dx, 0, -front - .037, false);
      }
      box(unit, indicators[slot.device.status] || indicators.online, .034, h * .20, .02, .61, .007, front + .042, false);
      markAlarm(unit, alarmRecords.get(slot.device.code), 1.51, h, depth + .10, 0);
      return unit;
    }

    const guidePaint = new T.LineBasicMaterial({
      color: new T.Color(0x87c4d2).convertSRGBToLinear(), transparent: true,
      opacity: .76, depthWrite: false, toneMapped: false
    });
    function explodedCallout(scene, unit, slot) {
      const { device, start, units } = slot;
      const map = canvasTexture(512, 128, (context, width, height) => {
        context.fillStyle = '#102732';
        context.fillRect(0, 0, width, height);
        context.lineWidth = 3;
        context.strokeStyle = '#55788a';
        context.strokeRect(1.5, 1.5, width - 3, height - 3);
        context.fillStyle = '#' + (statusColor[device.status] || statusColor.online).toString(16).padStart(6, '0');
        context.fillRect(0, 0, 8, height);
        context.fillStyle = '#e7f2f5';
        context.font = 'bold 42px Consolas, monospace';
        context.fillText(device.code, 24, 52, width - 48);
        context.fillStyle = '#a9c8d1';
        context.font = '30px "Microsoft YaHei", sans-serif';
        context.fillText('U' + start + '–U' + (start + units - 1) + ' · ' + device.type, 24, 103, width - 48);
      });
      const plaque = new T.Sprite(new T.SpriteMaterial({ map, depthWrite: false, toneMapped: false }));
      plaque.name = '设备与U位标识';
      plaque.position.set(1.03, .04, .54);
      plaque.scale.set(1.32, .33, 1);
      plaque.center.set(.02, .50);
      plaque.visible = false;
      plaque.renderOrder = 6;
      unit.add(plaque);
      pick(plaque, { kind: 'room-server', code: device.code, name: device.name, rack: slot.rack.id });

      const geometry = new T.BufferGeometry();
      geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(9), 3));
      const guide = new T.Line(geometry, guidePaint);
      guide.name = '原U位引线';
      guide.frustumCulled = false;
      guide.visible = false;
      guide.renderOrder = 4;
      scene.add(guide);
      return { guide, plaque };
    }

    model.buildRack = function (rack) {
      const scene = group(detail, '打开机柜 ' + rack.id);
      scene.position.set(rack.x, 0, rack.z);
      scene.rotation.y = rack.yaw;
      const finish = rack.slots.length ? rackMetal : frameMetal;
      box(scene, base, 3.8, .18, 3.35, 0, -.12, .24);
      box(scene, rail, 3.81, .02, 3.36, 0, -.023, .24);
      box(scene, finish, rackWidth, .15, rackDepth, 0, .075, 0);
      box(scene, finish, rackWidth, .092, rackDepth, 0, rackHeight - .046, 0);
      box(scene, base, rackWidth - .09, 2.42, .066, 0, 1.34, -.71);
      for (const side of [-1, 1]) {
        box(scene, finish, .095, 2.49, 1.39, side * .777, 1.32, -.007);
        box(scene, rail, .077, 2.42, .142, side * .708, 1.35, .60);
        const numbers = new T.Mesh(railNumberGeometry, railNumbers);
        numbers.position.set(side * .706, railBottom + rackUnits * unitHeight / 2, .675);
        scene.add(numbers);
      }
      for (const u of [3, 7, 35, 39]) {
        if (rack.slots.some(slot => u + 2 >= slot.start && u < slot.start + slot.units)) continue;
        box(scene, rackMetal, 1.33, unitHeight * 2.6, .049,
          0, railBottom + (u + .5) * unitHeight, .605, false);
      }
      const door = group(scene, '机柜前门');
      door.position.set(-rackWidth / 2, 0, rackDepth / 2);
      pick(box(door, meshDoor, rackWidth, 2.52, .066, rackWidth / 2, 1.32, 0),
        { kind: 'room-door', code: rack.id, name: '开关机柜门' });
      box(door, rail, .068, .42, .10, rackWidth - .18, 1.30, .061);
      const count = rack.slots.length;
      const spreadRange = Math.min(1.14, Math.max(0, count - 1) * .57);
      const lowerSpread = Math.min(spreadRange / 2, ((rack.slots[0]?.start ?? 1) - 1) * unitHeight);
      const trays = new Map(rack.slots.map((slot, index) => {
        const y = slotY(slot);
        const unit = server(scene, slot, y, true);
        for (const side of [-1, 1]) {
          box(scene, dark, .056, .025, 1.34, side * .762, y - .018, -.005, false);
          box(unit, rail, .036, .023, 1.26, side * .734, -.018, -.078, false);
        }
        const order = count > 1 ? index / (count - 1) : .5;
        const offsetY = order * spreadRange - lowerSpread;
        const offsetZ = .30 + (1 - order) * .31;
        const callout = slot.layoutOnly ? {} : explodedCallout(scene, unit, slot);
        return [slot.device.code, { unit, y, offsetY, offsetZ, extension: 0, spread: 0, ...callout }];
      }));
      model.rackMotion.set(scene, { door, openness: 0, trays });
      return scene;
    };
    model.buildServer = function (slot) {
      const scene = group(detail, '服务器 ' + slot.device.code);
      scene.position.set(slot.rack.x, 0, slot.rack.z);
      scene.rotation.y = slot.rack.yaw;
      box(scene, base, 1.78, .079, 1.85, 0, -.055, 0);
      box(scene, rackMetal, 1.62, .028, 1.68, 0, .002, 0);
      server(scene, slot, .04 + slot.units * unitHeight / 2, false);
      return scene;
    };

    twin.renderer.shadowMap.enabled = true;
    twin.renderer.toneMapping = T.ACESFilmicToneMapping;
    twin.renderer.toneMappingExposure = .93;
    twin.renderer.shadowMap.type = T.PCFSoftShadowMap;
    twin.renderer.shadowMap.autoUpdate = false;
    twin.renderer.shadowMap.needsUpdate = true;
    twin.sun.position.set(-15, 33, 19);
    twin.sun.castShadow = true;
    twin.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(twin.sun.shadow.camera, { left: -32, right: 32, top: 25, bottom: -26, near: 1, far: 88 });
    twin.sun.shadow.camera.updateProjectionMatrix();
    twin.sun.shadow.normalBias = .025;
    twin.sun.shadow.bias = -.00021;
    return model;
  }

  function updateClimate(twin) {
    const map = twin.roomModel?.heatMap;
    if (!map || !twin.heatPlane.visible) return;
    const canvas = map.image;
    const context = canvas.getContext('2d');
    const { width, height } = canvas;
    const { coldAisle, hotAisle } = twin.roomSim;
    context.clearRect(0, 0, width, height);
    const band = (z, color, alpha, spread) => {
      const center = (z + 12.795) * height / 25.15;
      const gradient = context.createLinearGradient(0, center - spread, 0, center + spread);
      gradient.addColorStop(0, 'rgba(' + color + ',0)');
      gradient.addColorStop(.5, 'rgba(' + color + ',' + alpha + ')');
      gradient.addColorStop(1, 'rgba(' + color + ',0)');
      context.fillStyle = gradient;
      context.fillRect(10, center - spread, width - 20, spread * 2);
    };
    const coldWeight = T.MathUtils.clamp((26 - coldAisle) / 10, .22, .74);
    const hotWeight = T.MathUtils.clamp((hotAisle - 23) / 16, .18, .80);
    coldAisles.forEach(z => band(z, '13,158,232', coldWeight, 20));
    hotAisles.forEach(z => band(z, hotAisle > 34 ? '245,88,38' : '244,163,51', hotWeight, 22));
    map.needsUpdate = true;
  }
  function applyLayers(twin) {
    const model = twin.roomModel;
    if (!model) return;
    model.powerLayer.visible = model.overlay === 'power';
    model.monitorLayer.visible = model.overlay === 'monitor' && model.view.level !== 'camera';
    model.climateLayer.visible = model.overlay === 'climate';
    twin.heatPlane.visible = model.heatRequested || model.overlay === 'climate';
    updateClimate(twin);
  }
  function setLayer(twin, overlay) {
    if (!twin.roomModel || !['layout', 'power', 'climate', 'monitor'].includes(overlay)) return false;
    twin.roomModel.overlay = overlay;
    applyLayers(twin);
    return true;
  }

  function move(twin, pose, immediate) {
    twin.stopTour?.();
    twin.autoRotate = false;
    twin.lastInteract = performance.now();
    twin.targetGoal.set(pose.x, pose.y, pose.z);
    const difference = pose.theta - twin.sph.theta;
    Object.assign(twin.goal, { r: pose.r, phi: pose.phi,
      theta: twin.sph.theta + Math.atan2(Math.sin(difference), Math.cos(difference)) });
    if (immediate) {
      twin.target.copy(twin.targetGoal);
      Object.assign(twin.sph, twin.goal);
    }
  }

  function cabinetPose(rack, aspect, expanded) {
    const fit = Math.max(.39, Math.min(1.65, aspect));
    const narrow = T.MathUtils.smoothstep(.86 - aspect, 0, .36);
    const across = expanded ? .24 : -.39;
    const forward = expanded ? .67 : 0;
    const sin = Math.sin(rack.yaw), cos = Math.cos(rack.yaw);
    return {
      x: rack.x + across * cos + forward * sin,
      y: (expanded ? 1.44 : 1.32) - .78 * narrow,
      z: rack.z - across * sin + forward * cos,
      r: expanded ? Math.max(6.4, (4.22 + 1.34 * narrow) / fit) : Math.max(4.6, (3.42 + .58 * narrow) / fit),
      theta: rack.yaw + (expanded ? .44 : .33),
      phi: expanded ? 1.19 : 1.24
    };
  }

  function select(twin, level, code, immediate = true, standalone = false) {
    const model = twin.roomModel;
    if (!model || twin.fallbackEl) return false;
    let next = { level }, near, pose;
    if (level === 'rack' || level === 'server') {
      const server = level === 'server' ? model.slots.get(code) : null;
      const rack = level === 'rack' ? model.byRack.get(code) : server?.rack;
      if (!rack) return false;
      const isolated = Boolean(server && standalone);
      next = { level, rack, server, standalone: isolated, doorOpen: !isolated,
        expanded: level === 'rack' && rack.slots.length > 0, extracted: Boolean(server) && !isolated };
      const cacheKey = isolated ? 'server|' + code : 'rack|' + rack.id;
      if (!model.detailCache.has(cacheKey)) {
        model.detailCache.set(cacheKey, isolated ? model.buildServer(server) : model.buildRack(rack));
      }
      near = model.detailCache.get(cacheKey);
      const fit = Math.max(.39, Math.min(1.65, twin.camera.aspect));
      const narrow = T.MathUtils.smoothstep(.86 - twin.camera.aspect, 0, .36);
      if (isolated) {
        pose = { x: rack.x, y: .14 - .76 * narrow, z: rack.z,
          r: Math.max(2.83, (2.68 + .52 * narrow) / fit), theta: rack.yaw + .53, phi: 1.12 };
      } else if (server) {
        pose = { x: rack.x + .88 * Math.sin(rack.yaw), y: T.MathUtils.lerp(1.32, slotY(server), .22) - .65 * narrow,
          z: rack.z + .88 * Math.cos(rack.yaw), r: Math.max(5.05, (3.7 + .56 * narrow) / fit),
          theta: rack.yaw + .48, phi: 1.19 };
      } else {
        pose = cabinetPose(rack, twin.camera.aspect, next.expanded);
      }
    } else if (level === 'camera') {
      const camera = model.cameras.get(code);
      if (!camera) return false;
      next.camera = camera;
      const [x, y, z] = camera.target;
      const offset = new T.Vector3(...camera.location).sub(new T.Vector3(x, y, z));
      const r = offset.length();
      pose = { x, y, z, r, theta: Math.atan2(offset.x, offset.z), phi: Math.acos(offset.y / r) };
    } else if (level === 'room') {
      pose = overviewPose(twin.camera.aspect);
    } else return false;
    const sameCabinet = Boolean(near && near === model.activeDetail && model.rackMotion.has(near));
    if (!sameCabinet) {
      if (model.activeDetail) model.activeDetail.visible = false;
      const motion = model.rackMotion.get(near);
      if (motion) {
        motion.openness = 0;
        motion.door.rotation.y = 0;
        for (const tray of motion.trays.values()) {
          tray.extension = 0;
          tray.spread = 0;
          tray.unit.position.set(0, tray.y, seatedPosition);
          tray.unit.visible = false;
          if (tray.guide) {
            tray.guide.visible = false;
            tray.plaque.visible = false;
          }
        }
      }
    }
    model.activeDetail = near;
    if (near) near.visible = true;
    model.world.visible = !near;
    model.cameraEnvelope.visible = level === 'camera';
    model.view = next;
    twin.rMin = near ? 1.05 : 5.5;
    move(twin, pose, immediate && !sameCabinet);
    applyLayers(twin);
    twin.renderer.shadowMap.needsUpdate = true;
    twin.hideTip();
    twin.opts.onRoomView?.(next);
    return true;
  }

  function setDoor(twin, open) {
    const model = twin.roomModel;
    if (!model?.rackMotion.has(model.activeDetail)) return false;
    model.view.doorOpen = Boolean(open);
    if (!open) {
      model.view.extracted = false;
      model.view.expanded = false;
    }
    twin.opts.onRoomView?.(model.view);
    return true;
  }

  function setTray(twin, extend) {
    const view = twin.roomModel?.view;
    if (view?.level !== 'server' || view.standalone) return false;
    view.extracted = Boolean(extend);
    if (extend) view.doorOpen = true;
    twin.opts.onRoomView?.(view);
    return true;
  }

  function setExpanded(twin, expanded) {
    const view = twin.roomModel?.view;
    if (view?.level !== 'rack' || !view.rack.slots.length) return false;
    view.expanded = Boolean(expanded);
    if (view.expanded) view.doorOpen = true;
    move(twin, cabinetPose(view.rack, twin.camera.aspect, view.expanded), false);
    twin.opts.onRoomView?.(view);
    return true;
  }

  function positionTray(tray, extension, spread) {
    const outward = T.MathUtils.smoothstep(extension, 0, 1);
    const separated = T.MathUtils.smoothstep(spread, 0, 1);
    const y = tray.y + tray.offsetY * separated;
    const z = seatedPosition + trayTravel * outward + tray.offsetZ * separated;
    tray.unit.position.set(0, y, z);
    if (!tray.guide) return;
    const points = tray.guide.geometry.attributes.position;
    points.setXYZ(0, .75, tray.y, .69);
    points.setXYZ(1, .93, tray.y + (y - tray.y) * .35, .71 + z * .64);
    points.setXYZ(2, 1.03, y + .04, z + .54);
    points.needsUpdate = true;
  }

  function updateDetails(twin, dt) {
    const model = twin.roomModel;
    if (!model) return;
    const pulse = model.reducedMotion ? .85 : .37 + .58 * (.5 + .5 * Math.sin(performance.now() / 160));
    for (const paint of model.alarmPaints.values()) {
      paint.outline.opacity = pulse;
      paint.bar.opacity = pulse * .95;
    }
    const motion = model.rackMotion.get(model.activeDetail);
    if (!motion) return;
    const speed = model.reducedMotion ? 1 : dt;
    const { view } = model;
    const doorClear = view.doorOpen && motion.openness > .81;
    const expanding = view.expanded && doorClear;
    const extendCode = view.extracted && doorClear ? view.server?.device.code : null;
    let trayMoving = false;
    let anyTrayOut = false;
    for (const [code, tray] of motion.trays) {
      const spread = T.MathUtils.clamp(tray.spread + (expanding && tray.extension > .84 ? 1 : -1) * speed * 1.72, 0, 1);
      const advance = expanding || code === extendCode || spread > 0;
      const extension = T.MathUtils.clamp(tray.extension + (advance ? 1 : -1) * speed * 1.26, 0, 1);
      if (extension !== tray.extension || spread !== tray.spread) {
        tray.extension = extension;
        tray.spread = spread;
        positionTray(tray, extension, spread);
        trayMoving = true;
      }
      if (tray.guide) {
        tray.guide.visible = spread > .14;
        tray.plaque.visible = tray.guide.visible && twin.labelsOn;
      }
      anyTrayOut ||= extension > 0;
    }
    const openness = T.MathUtils.clamp(motion.openness + (view.doorOpen || anyTrayOut ? 1 : -1) * speed * 1.65, 0, 1);
    const doorMoving = openness !== motion.openness;
    if (doorMoving) {
      motion.openness = openness;
      motion.door.rotation.y = openDoorAngle * T.MathUtils.smoothstep(openness, 0, 1);
      for (const tray of motion.trays.values()) tray.unit.visible = openness > .26;
    }
    if (doorMoving || trayMoving) twin.renderer.shadowMap.needsUpdate = true;
  }

  function focus(twin, code) {
    const model = twin.roomModel;
    if (!model) return false;
    if (model.slots.has(code)) return select(twin, 'server', code);
    const node = model.equipment.get(code);
    if (!node) return false;
    if (model.view.level !== 'room') select(twin, 'room');
    const { x, z } = node.position;
    move(twin, { x, y: node.position.y || 1.31, z, r: 8.1, theta: .30, phi: 1.23 }, false);
    return true;
  }

  function locateAlarm(twin, code) {
    const model = twin.roomModel;
    if (!model?.alerts.has(code)) return false;
    model.selectedAlert = code;
    return focus(twin, code);
  }

  window.TwinRoom = { create, overviewPose, setLayer, select, focus, applyLayers, updateClimate,
    setDoor, setTray, setExpanded, updateDetails, locateAlarm };
})();
