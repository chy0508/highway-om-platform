(function () {
  'use strict';
  const THREE = window.THREE;
  const linear = color => new THREE.Color(color).convertSRGBToLinear();
  const material = (color, roughness, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color: linear(color), roughness, metalness, side: THREE.DoubleSide });

  function panels(faces) {
    const positions = [];
    for (const [a, b, c, d] of faces) positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    return geometry;
  }

  function bodyGeometry() {
    const sections = [
      [-1.64, .48, .25, .45], [-1.49, .66, .20, .57], [-.97, .71, .21, .64], [-.63, .72, .21, .63],
      [.54, .73, .21, .62], [.94, .70, .2, .55], [1.43, .65, .22, .49], [1.62, .48, .26, .40]
    ].map(([x, width, sill, hood]) => [
      [x, sill, -width * .82], [x, sill + .055, -width], [x, hood - .09, -width],
      [x, hood, -width * .82], [x, hood, width * .82], [x, hood - .09, width],
      [x, sill + .055, width], [x, sill, width * .82]
    ]);
    const faces = [];
    sections.slice(1).forEach((next, index) => {
      const previous = sections[index];
      for (let i = 1; i < previous.length; i++) {
        faces.push([previous[i - 1], previous[i], next[i], next[i - 1]]);
      }
    });
    for (const end of [sections[0], sections[sections.length - 1]]) {
      faces.push([end[0], end[1], end[2], end[3]], [end[0], end[3], end[4], end[7]], [end[4], end[5], end[6], end[7]]);
    }
    const roof = [[-.49, 1.126, -.44], [.26, 1.126, -.43], [.26, 1.126, .43], [-.49, 1.126, .44]];
    const frame = [[-.96, .63, -.577], [.67, .612, -.565], [.67, .612, .565], [-.96, .63, .577]];
    faces.push(roof);
    for (let i = 0; i < roof.length; i++) {
      const next = (i + 1) % roof.length;
      faces.push([frame[i], frame[next], roof[next], roof[i]]);
    }
    return panels(faces);
  }

  function glassGeometry() {
    const faces = [
      [[.64, .657, -.532], [.64, .657, .532], [.291, 1.104, .402], [.291, 1.104, -.402]],
      [[-.92, .685, -.539], [-.92, .685, .539], [-.519, 1.104, .41], [-.519, 1.104, -.41]]
    ];
    for (const side of [-1, 1]) {
      faces.push(
        [[-.884, .682, side * .572], [-.179, .677, side * .57], [-.199, 1.098, side * .454], [-.467, 1.098, side * .458]],
        [[-.112, .677, side * .569], [.575, .674, side * .56], [.251, 1.098, side * .448], [-.121, 1.098, side * .455]]
      );
    }
    return panels(faces);
  }

  function passengerCar(part) {
    const body = part('车身', bodyGeometry(), material(0xffffff, .32, .24));
    part('车窗', glassGeometry(), material(0x334657, .23, .28));
    const tire = material(0x25292b, .93), hub = material(0x8d9598, .45, .62);
    for (const x of [-.99, .96]) {
      for (const side of [-1, 1]) {
        const wheel = new THREE.CylinderGeometry(.252, .252, .183, 12).rotateX(Math.PI / 2);
        part('车轮', wheel.translate(x, .254, side * .656), tire);
        const rim = new THREE.CylinderGeometry(.143, .148, .023, 10).rotateX(Math.PI / 2);
        part('轮毂', rim.translate(x, .254, side * .754), hub);
      }
    }
    const head = material(0xe8e4cf, .29), tail = material(0xb62f30, .41);
    head.emissive.set(0xffead0).multiplyScalar(.27);
    tail.emissive.set(0xdb313c).multiplyScalar(.16);
    for (const side of [-1, 1]) {
      part('车灯', new THREE.BoxGeometry(.068, .075, .24).translate(1.516, .395, .451 * side), head);
      part('尾灯', new THREE.BoxGeometry(.073, .084, .256).translate(-1.523, .49, .47 * side), tail);
    }
    part('进气格栅', new THREE.BoxGeometry(.038, .106, .48).translate(1.626, .319, 0), tire);
    return body;
  }

  function cargoTruck(part, { length, width, height, deck, gap, axles, cargoColor }) {
    const nose = length / 2, rear = -nose;
    const cabBack = nose - 1.57, cabSide = width * .46;
    const cargoFront = cabBack - gap;
    const cargoLength = cargoFront - rear;
    const steel = material(0x929c9f, .59, .4);
    const trim = material(0x252d30, .79);
    const cargo = material(cargoColor, .68, .12);
    const box = (name, appearance, dx, dy, dz, x, y, z) =>
      part(name, new THREE.BoxGeometry(dx, dy, dz).translate(x, y, z), appearance);

    const cab = new THREE.Shape();
    cab.moveTo(cabBack, .62);
    cab.lineTo(nose - .13, .62);
    cab.lineTo(nose, .95);
    cab.lineTo(nose, 1.72);
    cab.lineTo(nose - .30, 2.44);
    cab.lineTo(nose - .52, 2.5);
    cab.lineTo(cabBack + .1, 2.5);
    cab.lineTo(cabBack, 2.32);
    cab.closePath();
    const cabGeometry = new THREE.ExtrudeGeometry(cab, { depth: cabSide * 2, bevelEnabled: false });
    const body = part('车身', cabGeometry.translate(0, 0, -cabSide), material(0xffffff, .42, .22));
    const windows = [
      [[nose - .046, 1.86, -cabSide * .86], [nose - .046, 1.86, cabSide * .86],
        [nose - .235, 2.31, cabSide * .86], [nose - .235, 2.31, -cabSide * .86]]
    ];
    for (const side of [-1, 1]) {
      const z = side * (cabSide + .008);
      windows.push([[cabBack + .23, 1.8, z], [nose - .13, 1.8, z],
        [nose - .39, 2.31, z], [cabBack + .23, 2.31, z]]);
    }
    part('车窗', panels(windows), material(0x253947, .24, .25));

    box('底盘', trim, length - .14, .24, width * .72, 0, .62, 0);
    box('货厢', cargo, cargoLength, height - deck, width, rear + cargoLength / 2, (height + deck) / 2, 0);
    box('前保险杠', trim, .16, .18, width * .95, nose - .02, .75, 0);
    box('进气格栅', trim, .044, .34, width * .57, nose, 1.19, 0);
    box('后防护梁', steel, .15, .13, width * .94, rear + .08, .47, 0);
    box('后门中缝', trim, .018, height - deck - .12, .025, rear - .007, (height + deck) / 2, 0);
    const head = material(0xf4edd6, .29), tail = material(0xbd3130, .4);
    head.emissive.set(0xffead0).multiplyScalar(.27);
    tail.emissive.set(0xdb313c).multiplyScalar(.16);
    for (const side of [-1, 1]) {
      box('后视镜', trim, .13, .27, .16, nose - .23, 1.94, (cabSide + .13) * side);
      box('货厢护边', steel, cargoLength, .072, .05, rear + cargoLength / 2, deck + .047, width * .5 * side);
      box('后门锁杆', steel, .045, height - deck - .25, .038, rear - .023, (height + deck) / 2, width * .19 * side);
      box('车灯', head, .06, .13, .23, nose - .01, .93, width * .35 * side);
      box('尾灯', tail, .06, .12, .22, rear, .68, width * .37 * side);
      for (const x of axles) {
        const wheel = new THREE.CylinderGeometry(.39, .39, .24, 14).rotateX(Math.PI / 2);
        part('车轮', wheel.translate(x, .39, side * (width / 2 - .13)), trim);
        const rim = new THREE.CylinderGeometry(.215, .215, .032, 12).rotateX(Math.PI / 2);
        part('轮毂', rim.translate(x, .39, side * (width / 2 + .003)), steel);
      }
    }
    return body;
  }

  function createFleet(scene, name, capacity, buildParts) {
    const group = new THREE.Group();
    group.name = name;
    scene.add(group);
    function part(partName, geometry, appearance) {
      const mesh = new THREE.InstancedMesh(geometry, appearance, capacity);
      mesh.name = partName;
      mesh.frustumCulled = false;
      group.add(mesh);
      return mesh;
    }
    const body = buildParts(part);
    body.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (const mesh of group.children) mesh.instanceMatrix = body.instanceMatrix;
    return { body, meshes: group.children };
  }

  function straightPath(trafficExtent, roadY) {
    return {
      trafficExtent,
      trafficMatrix(x, offset, direction, matrix) {
        matrix.makeRotationY(direction > 0 ? 0 : Math.PI);
        matrix.setPosition(x, roadY, offset);
      }
    };
  }

  function create(scene, road, capacity, {
    lanes = [1.83, -1.83, 4.81, -4.81], scale = 1, directionAt = Math.sign
  } = {}) {
    const directions = lanes.map(offset => directionAt(offset));
    const outerLane = new Map();
    lanes.forEach((offset, lane) => {
      const direction = directions[lane];
      outerLane.set(direction, Math.max(outerLane.get(direction) ?? -Infinity, offset * direction));
    });
    const totals = [0, 0, 0];
    const cars = Array.from({ length: capacity }, (_, i) => {
      const lane = i % lanes.length;
      const row = Math.floor(i / lanes.length);
      const offset = lanes[lane], direction = directions[lane];
      const freight = offset * direction === outerLane.get(direction) && row % 2 === 0;
      const type = freight ? 1 + (row / 2 + (direction < 0 ? 1 : 0)) % 2 : 0;
      return { lane, offset, direction, type, slot: totals[type]++, x: 0,
        speed: (Math.abs(offset) < 3 ? 17.5 : 14.8) * direction };
    });
    const fleets = [
      createFleet(scene, '路网小客车', totals[0], passengerCar),
      createFleet(scene, '路网厢式货车', totals[1], part => cargoTruck(part, {
        length: 5.55, width: 1.76, height: 2.77, deck: .83, gap: .1, axles: [1.76, -1.2], cargoColor: 0xd4d5cc
      })),
      createFleet(scene, '路网重卡', totals[2], part => cargoTruck(part, {
        length: 8.6, width: 1.96, height: 3.14, deck: 1.03, gap: .37, axles: [3.32, .91, -2.42, -3.26], cargoColor: 0x879ca5
      }))
    ];
    const carColors = [0xd8dad5, 0x456379, 0x863d36, 0x6e787e, 0xc7b79f, 0x394740, 0xabb8be, 0x34404e];
    const truckColors = [0xddd9cc, 0x456379, 0xbd6942, 0xb7b8b1, 0x6a7e79];
    const palettes = [carColors, truckColors, truckColors].map(colors => colors.map(linear));
    cars.forEach(({ type, slot }, i) => {
      const palette = palettes[type];
      fleets[type].body.setColorAt(slot, palette[(i + Math.floor(i / 4)) % palette.length]);
    });
    const matrix = new THREE.Matrix4(), size = new THREE.Vector3(scale, scale, scale);
    const wrap = x => THREE.MathUtils.euclideanModulo(x + road.trafficExtent, road.trafficExtent * 2) - road.trafficExtent;
    let count = 0;
    function advance(dt) {
      for (let i = 0; i < count; i++) {
        const car = cars[i];
        car.x = wrap(car.x + car.speed * dt);
        road.trafficMatrix(car.x, car.offset, car.direction, matrix);
        fleets[car.type].body.setMatrixAt(car.slot, matrix.scale(size));
      }
      for (const { body } of fleets) body.instanceMatrix.needsUpdate = true;
    }
    function setCount(value) {
      count = Math.max(0, Math.min(Math.floor(value), capacity));
      const visible = [0, 0, 0];
      for (let i = 0; i < count; i++) visible[cars[i].type]++;
      fleets.forEach(({ meshes }, type) => {
        for (const mesh of meshes) mesh.count = visible[type];
      });
      advance(0);
    }
    function randomize(rng) {
      const length = road.trafficExtent * 2;
      const spacing = length / Math.ceil(capacity / lanes.length);
      const phase = lanes.map(() => rng() * length);
      cars.forEach((car, i) => { car.x = wrap(phase[car.lane] + (Math.floor(i / lanes.length) + rng() * .33) * spacing); });
      advance(0);
    }

    function setPath(nextRoad) {
      if (nextRoad === road) return;
      const ratio = nextRoad.trafficExtent / road.trafficExtent;
      for (const car of cars) car.x *= ratio;
      road = nextRoad;
      advance(0);
    }

    return { advance, setCount, randomize, setPath };
  }

  window.TwinTraffic = { create, straightPath };
})();
