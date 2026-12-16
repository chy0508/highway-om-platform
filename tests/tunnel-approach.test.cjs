const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../vendor/three.min.js');
const {create} = require('../js/tunnel-layout');

const context = {window:{THREE}};
vm.runInNewContext(fs.readFileSync(require.resolve('../js/data'), 'utf8'), context);
context.DB = context.window.DB;
vm.runInNewContext(fs.readFileSync(require.resolve('../js/tunnel-approach'), 'utf8'), context);

for (const tunnel of context.DB.TUNNELS) test(tunnel.name+' 洞口绿化避让车道、路肩和隧道净空', () => {
  const layout = create(tunnel, context.DB.devices);
  const curve = m => 14*(1-Math.cos(2*Math.PI*m/layout.length));
  const scene = context.window.TunnelApproach.create(layout, curve, () => null);
  const matrix = new THREE.Matrix4(), point = new THREE.Vector3();
  // Inspect transformed leaf and branch tips, not just the trunk positions.
  for (const distance of [layout.playbackStart, layout.length+20]) {
    scene.update(distance);
    let plants = 0, clearance = Infinity;
    scene.group.traverseVisible(mesh => {
      if (!mesh.isInstancedMesh) return;
      plants += mesh.count;
      const positions = mesh.geometry.attributes.position;
      for (let i=0; i<mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        for (let j=0; j<positions.count; j++) {
          point.fromBufferAttribute(positions,j).applyMatrix4(matrix);
          if (point.y < 7.35) clearance = Math.min(clearance, Math.abs(point.z-curve(point.x)));
        }
      }
    });
    assert.ok(plants > 0);
    assert.ok(clearance >= 6.4, '枝叶侵入道路或路侧设备范围');
  }
  scene.update(layout.length/2);
  scene.group.traverseVisible(mesh => assert.ok(!mesh.isMesh, '洞内不应绘制洞外植被及地形'));
});
