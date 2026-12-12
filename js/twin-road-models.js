/* 路段孪生的道路附属设施，尺寸单位为米。 */
(() => {
  'use strict';

  function finish(color, roughness, metalness = 0) {
    return new THREE.MeshStandardMaterial({ color: new THREE.Color(color).convertSRGBToLinear(), roughness, metalness });
  }

  function part(group, geometry, material, x, y, z) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  }

  function box(group, material, x, y, z, width, height, depth) {
    return part(group, new THREE.BoxGeometry(width, height, depth), material, x, y, z);
  }

  function tube(group, material, start, end, radius) {
    const a = new THREE.Vector3(...start), b = new THREE.Vector3(...end);
    const delta = b.clone().sub(a), middle = a.addScaledVector(delta, .5);
    const mesh = part(group, new THREE.CylinderGeometry(radius, radius, delta.length(), 8), material, middle.x, middle.y, middle.z);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
    return mesh;
  }

  function makeMedian(scene, length, m, rng) {
    const median = new THREE.Group();
    median.name = '中央分隔带';
    scene.add(median);
    const bed = box(median, m.soil, 0, .118, 0, length, .23, .78);
    const rail = new THREE.Group();
    rail.name = '中分带护栏';
    median.add(rail);
    for (const side of [-1, 1]) {
      box(median, m.concrete, 0, .13, side * .466, length, .26, .135);
      // 波形板沿路线连续，两道凸面和中部凹槽组成断面。
      const section = new THREE.Shape();
      section.moveTo(.435, .42);
      section.lineTo(.522, .445);
      section.lineTo(.464, .55);
      section.lineTo(.522, .649);
      section.lineTo(.437, .684);
      section.lineTo(.421, .645);
      section.lineTo(.471, .632);
      section.lineTo(.417, .55);
      section.lineTo(.469, .465);
      section.lineTo(.42, .45);
      section.closePath();
      const profile = new THREE.ExtrudeGeometry(section, { depth: length - 1.2, bevelEnabled: false, steps: 1 })
        .rotateY(-Math.PI / 2).translate(length / 2 - .6, 0, 0);
      const beam = part(rail, profile, m.steel, 0, 0, 0);
      if (side < 0) beam.rotation.y = Math.PI;

      const count = Math.floor(length / 4);
      const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(.115, .6, .095), m.steel, count);
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < count; i++) posts.setMatrixAt(i, matrix.makeTranslation(-length / 2 + 2 + i * 4, .3, side * .352));
      rail.add(posts);
    }

    const count = Math.floor(length / 1.2);
    const shrubs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), m.shrub, count);
    const transform = new THREE.Object3D();
    const foliage = [0x466238, 0x546e41, 0x647a41, 0x405936].map(color => new THREE.Color(color).convertSRGBToLinear());
    for (let i = 0; i < count; i++) {
      transform.position.set(-length / 2 + .65 + i * 1.2, .48 + rng() * .08, (rng() - .5) * .1);
      transform.scale.set(.575 + rng() * .16, .27 + rng() * .13, .28 + rng() * .047);
      transform.rotation.y = (rng() - .5) * .12;
      transform.updateMatrix();
      shrubs.setMatrixAt(i, transform.matrix);
      shrubs.setColorAt(i, foliage[i % foliage.length]);
    }
    median.add(shrubs);
    return [bed, shrubs];
  }

  function makeLamp(m) {
    const lamp = new THREE.Group();
    lamp.name = '弧臂路灯';
    box(lamp, m.concrete, 0, .12, 0, .78, .24, .64);
    box(lamp, m.steel, 0, .26, 0, .53, .04, .48);
    part(lamp, new THREE.CylinderGeometry(.085, .18, 7.2, 12), m.steel, 0, 3.84, 0);
    box(lamp, m.fasteners, .131, .79, 0, .027, .34, .19);
    const curve = new THREE.CatmullRomCurve3([
      [0, 7.36, 0], [0, 7.87, -.18], [0, 8.09, -.66], [0, 8.13, -1.27], [0, 8.1, -1.92]
    ].map(point => new THREE.Vector3(...point)));
    part(lamp, new THREE.TubeGeometry(curve, 20, .077, 8, false), m.steel, 0, 0, 0);
    const housing = part(lamp, new THREE.SphereGeometry(1, 12, 8), m.fixture, 0, 8.072, -2.11);
    housing.scale.set(.245, .11, .48);
    const lens = part(lamp, new THREE.SphereGeometry(1, 12, 8), m.lampLens, 0, 8.009, -2.16);
    lens.scale.set(.177, .061, .333);
    return lamp;
  }

  function makeGantry(group, m, x, height) {
    for (const side of [-1, 1]) {
      const z = side * 12;
      box(group, m.concrete, x, .16, z, 1.18, .32, .9);
      box(group, m.fasteners, x, .34, z, .77, .055, .67);
      part(group, new THREE.CylinderGeometry(.215, .285, height, 10), m.steel, x, height / 2 + .32, z);
      tube(group, m.steel, [x, height - 1.06, z], [x, height + .13, side * 10.5], .073);
    }
    for (const y of [height + .19, height - .44]) {
      box(group, m.steel, x, y, 0, .23, .19, 24.62);
    }
    for (let i = 0; i < 16; i++) {
      const z = -12 + i * 1.5;
      const a = i % 2 ? height + .19 : height - .44;
      const b = i % 2 ? height - .44 : height + .19;
      tube(group, m.steel, [x, a, z], [x, b, z + 1.5], .047);
    }
  }

  function ledTexture(lines) {
    const mask = document.createElement('canvas');
    mask.width = 200; mask.height = 48;
    const text = mask.getContext('2d');
    text.font = '700 18px "Microsoft YaHei", sans-serif';
    text.textAlign = 'center';
    text.textBaseline = 'middle';
    text.fillStyle = '#fff';
    text.fillText(lines[0], 100, 13, 192);
    text.font = '700 15px "Microsoft YaHei", sans-serif';
    text.fillText(lines[1], 100, 36, 192);
    const pixels = text.getImageData(0, 0, mask.width, mask.height).data;
    const canvas = document.createElement('canvas');
    canvas.width = mask.width * 4; canvas.height = mask.height * 4;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#101619';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < mask.height; y++) {
      for (let x = 0; x < mask.width; x++) {
        const alpha = pixels[(y * mask.width + x) * 4 + 3];
        ctx.fillStyle = alpha > 72 ? (y < 24 ? '#ffd173' : '#83e792') : '#252b2b';
        ctx.fillRect(x * 4 + 1, y * 4 + 1, alpha > 170 ? 3 : 2, alpha > 170 ? 3 : 2);
      }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.encoding = THREE.sRGBEncoding;
    texture.anisotropy = 4;
    return texture;
  }

  function makeBoard(m, lines) {
    const board = new THREE.Group();
    const width = 10.12, height = 2.28;
    box(board, m.cabinet, 0, 0, 0, .38, height, width);
    const display = part(board, new THREE.PlaneGeometry(width - .28, height - .27),
      new THREE.MeshBasicMaterial({ map: ledTexture(lines), toneMapped: false }), .193, 0, 0);
    display.rotation.y = Math.PI / 2;
    display.name = 'LED显示面';
    box(board, m.cabinet, .145, height / 2 + .045, 0, .47, .1, width + .12);
    for (const z of [-3.28, 0, 3.28]) {
      box(board, m.fasteners, -.209, 0, z, .04, height - .27, 3.12);
      box(board, m.fasteners, -.249, 0, z + 1.31, .042, .18, .065);
      box(board, m.steel, -.098, 1.3, z, .16, .51, .13);
    }
    return board;
  }

  function makeCamera(m, offline = false) {
    const camera = new THREE.Group();
    box(camera, m.steel, 0, .53, 0, .33, .075, .25);
    tube(camera, m.fasteners, [0, .52, 0], [0, -.04, 0], .072);
    const housing = new THREE.Group();
    housing.rotation.z = -.2;
    camera.add(housing);
    const barrel = new THREE.CylinderGeometry(.205, .22, .73, 14).rotateZ(-Math.PI / 2);
    part(housing, barrel, m.fixture, .08, -.095, 0);
    const collar = new THREE.CylinderGeometry(.20, .208, .107, 16).rotateZ(-Math.PI / 2);
    part(housing, collar, m.cabinet, .468, -.095, 0);
    const glass = new THREE.CylinderGeometry(.137, .137, .024, 18).rotateZ(-Math.PI / 2);
    part(housing, glass, offline ? finish(0x101418, .65) : m.glass, .529, -.095, 0).name = '摄像机镜头';
    const hood = new THREE.CylinderGeometry(.269, .252, .82, 16, 1, true, Math.PI, Math.PI).rotateZ(-Math.PI / 2);
    part(housing, hood, m.hood, .199, -.068, 0);
    if (offline) {
      const indicator = new THREE.MeshBasicMaterial({ color: 0xff514c, toneMapped: false });
      part(camera, new THREE.SphereGeometry(.17, 12, 8), indicator, 0, .68, 0);
      const ring = new THREE.TorusGeometry(.34, .045, 8, 22).rotateY(Math.PI / 2);
      part(housing, ring, indicator, .571, -.095, 0);
    }
    return camera;
  }

  function build(scene, length, roadScene, rng) {
    const m = {
      steel: finish(0xa5afb1, .61, .26),
      fasteners: finish(0x66767d, .61, .28),
      concrete: finish(0x9b9c91, .96),
      soil: finish(0x545745, .99),
      shrub: finish(0xe0e5d7, .98),
      fixture: finish(0xc4cbd0, .54, .14),
      lampLens: finish(0xf3e8d8, .39),
      cabinet: finish(0x2b3339, .75, .12),
      glass: finish(0x244659, .2, .36),
      hood: finish(0xc4cbd0, .59, .14)
    };
    m.hood.side = THREE.DoubleSide;
    m.lampLens.emissive.set(0xffdca7);
    const plants = makeMedian(scene, length, m, rng);
    const lamps = new THREE.Group(), lights = [], devices = [];
    const prototype = makeLamp(m);
    scene.add(lamps);
    for (let i = 0; i < 8; i++) {
      const x = -length / 2 + 16 + 32 * i;
      for (const z of [-12, 12]) {
        const lamp = prototype.clone();
        lamp.position.set(x, 0, z);
        lamp.rotation.y = z < 0 ? Math.PI : 0;
        lamps.add(lamp);
        const code = 'LAMP-' + String(i * 2 + (z < 0 ? 1 : 2)).padStart(2, '0');
        devices.push({model:lamp, code, name:'路灯 ' + code, facing:-Math.sign(z)});
        if (i % 2 === 0) {
          const light = new THREE.PointLight(0xffe2b2, 0, 29);
          light.position.set(x, 7.95, z - Math.sign(z) * 2.16);
          light.userData.ni = .82;
          lights.push(light);
          lamps.add(light);
        }
      }
    }

    const vms = new THREE.Group(), cameras = new THREE.Group();
    const addDevice = (group, model, code, name, x, y, z, facing) => {
      model.position.set(x, y, z);
      model.rotation.y = facing < 0 ? Math.PI : 0;
      group.add(model);
      devices.push({ model, code, name, facing });
    };
    makeGantry(vms, m, -40, 8.36);
    const siteName = roadScene.name.replace(/外路段$/, '');
    addDevice(vms, makeBoard(m, ['前方隧道 减速慢行', '限速 80   开启大灯']), 'VMS-01', '情报板 VMS-01（门架式）', -40, 6.69, -5.8, 1);
    addDevice(vms, makeBoard(m, [siteName + ' · 注意车距', '货车请靠右侧车道']), 'VMS-02', '情报板 VMS-02（门架式）', -40, 6.69, 5.8, -1);

    makeGantry(cameras, m, 20, 7.37);
    const camera = makeCamera(m);
    [-8, -3, 3, 8].forEach((z, index) => {
      const code = 'CAM-10' + (index + 1);
      const model = code === roadScene.cameraFault?.code ? makeCamera(m, true) : camera.clone();
      addDevice(cameras, model, code, '门架摄像机 ' + code, 20, 6.56, z, -Math.sign(z));
    });
    [-90, 70].forEach((x, index) => {
      const code = 'CAM-20' + (index + 1);
      box(cameras, m.concrete, x, .17, 12, .75, .34, .54);
      part(cameras, new THREE.CylinderGeometry(.09, .151, 7.62, 10), m.steel, x, 4.1, 12);
      tube(cameras, m.steel, [x, 7.57, 12], [x, 7.57, 11], .065);
      addDevice(cameras, camera.clone(), code, '路侧摄像机 ' + code, x, 7.05, 11, -1);
    });
    return { plants, lights, lamps, lampLens: m.lampLens, vms, cameras, devices };
  }

  window.TwinRoadModels = { build };
})();
