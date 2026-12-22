// OASIS explorer. Model units are one helmet voxel; +Z is the back.
window.createOasisRobot = function createOasisRobot(THREE, logoTexture) {
  'use strict';
  const group = new THREE.Group();
  group.name = 'OASIS explorer';
  const model = new THREE.Group();
  model.scale.setScalar(1.69 / 42);
  group.add(model);

  const white = 0xfff8f2, pearl = 0xeeeafb, lavender = 0xb8b9da, shade = 0x8486ac;
  const ink = 0x181735, joint = 0x31304c, gunmetal = 0x464563, rubber = 0x100e26;
  const orange = 0xff6509, bright = 0xff9026, rust = 0xd23f0b;
  const surface = new THREE.MeshPhongMaterial({
    vertexColors: true, shininess: 28, specular: 0x292640, emissive: 0x07061a
  });
  const lights = new THREE.MeshBasicMaterial({vertexColors: true, toneMapped: false});
  const palette = new Map();

  // Build each rigid part in one draw, with flat normals for the voxel edges.
  function part(parent, name, x, y, z, draw, material = surface) {
    const pos = [], normals = [], colors = [], indices = [];
    function block(hex, cx, cy, cz, w, h, d, faces = 63, intensity = 1) {
      if (!palette.has(hex)) palette.set(hex, new THREE.Color(hex));
      const color = palette.get(hex), center = [cx, cy, cz], half = [w/2, h/2, d/2];
      for (let f = 0; f < 6; ++f) {
        if (!(faces & (1 << f))) continue;
        const a = f >> 1, b = (a + 1) % 3, c = (a + 2) % 3;
        const sign = f & 1 ? -1 : 1, start = pos.length / 3;
        const normal = [0, 0, 0], p = [...center];
        normal[a] = sign;
        p[a] += sign * half[a];
        for (let i = 0; i < 4; i++) {
          p[b] = center[b] + ((i === 1 || i === 2) ? 1 : -1) * half[b] * sign;
          p[c] = center[c] + (i < 2 ? -1 : 1) * half[c];
          pos.push(...p);
          normals.push(...normal);
          colors.push(color.r * intensity, color.g * intensity, color.b * intensity);
        }
        indices.push(start, start+1, start+2, start, start+2, start+3);
      }
    }
    draw(block);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.name = name;
    mesh.castShadow = material === surface;
    parent.add(mesh);
    return mesh;
  }

  const hips = part(model, 'Belt', 0, 14.1, 0, b => {
    b(joint, 0, .55, 0, 8.5, 3, 5);
    b(ink, 0, 1.25, 0, 9.3, 1.3, 5.8);
    b(orange, 0, 1.25, -3, 2, 1.2, .4);
  });
  const body = part(hips, 'Flight jacket', 0, 1.5, 0, b => {
    b(lavender, 0, .75, 0, 9.4, 1.5, 5.9);
    b(pearl, 0, 4.7, 0, 10.2, 7.5, 6.1);
    b(white, 0, 6.6, 0, 10.4, 5.6, 6.2);
    b(white, 0, 9.4, 0, 8.6, 1.2, 5.6);
    b(ink, 0, 4.7, -3.15, .45, 8.4, .35);
    b(orange, 2.6, 6.3, -3.18, 2.1, 1.5, .35);
    for (const s of [-1, 1]) {
      b(shade, s*5.05, 2.35, 0, 1, 4.2, 4.4);
      b(white, s*5.05, 2.8, 0, 1.15, 3.3, 4.8);
      b(lavender, s*2.8, 2.3, -3.1, 3.5, 2, .5);
      b(orange, s*4.85, .7, 2.38, .95, 1.35, 1.25);
    }
    b(ink, 0, 11.7, 0, 6.2, 3.6, 5);
    b(rust, 0, 10, 0, 9.3, 1.4, 7);
    b(orange, 0, 11.02, 0, 10.1, 1.75, 7.8);
    b(bright, .3, 11.88, .1, 9.4, .72, 7.1);
    b(orange, -3, 10.95, 3.75, 3.4, 2.5, 2);
  });
  body.scale.set(1.075, 1, 1.1);
  if (logoTexture) {
    const badge = new THREE.Mesh(new THREE.PlaneGeometry(6.1, 6.1),
      new THREE.MeshBasicMaterial({map: logoTexture, transparent: true, depthWrite: false, toneMapped: false}));
    badge.position.set(0, 5.18, 3.16);
    body.add(badge);
  }

  const head = part(body, 'Helmet', 0, 21.15, 0, b => {
    // Rounded shell with a contiguous racing stripe. Cull internal faces.
    function solid(x, y, z) {
      const u = Math.max(0, Math.abs(x) - 2), v = Math.max(0, Math.abs(z) - 1);
      return u*u + y*y + v*v <= 6.5**2;
    }
    const directions = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    for (let x = -8; x <= 8; x++) for (let y = -6; y <= 6; y++) for (let z = -7; z <= 7; z++) {
      if (!solid(x,y,z)) continue;
      let mask = 0;
      directions.forEach(([u,v,w],i) => { if (!solid(x+u,y+v,z+w)) mask |= 1 << i; });
      if (!mask) continue;
      const ax = Math.abs(x);
      let color = y < -4 ? lavender : y < 0 ? pearl : white;
      if (ax <= 1) color = y < -3 ? rust : y > 4 ? bright : orange;
      if (y === -6) color = joint;
      if (z <= -4 && ax <= 6 && y >= -3 && y <= 3 && ax+Math.abs(y) <= 8) {
        color = y === 3 ? gunmetal : y === 2 ? ink : rubber;
        if (x <= -3 && y === 2) color = shade;
      }
      const tint = 1 - ((x*31 + y*13 + z*7) & 7) * .011;
      b(color, x, y, z, 1, 1, 1, mask, tint);
    }
    for (const s of [-1, 1]) {
      b(lavender, s*8, -.25, 0, 1.2, 5.8, 6);
      b(ink, s*8.5, -.3, 0, 1.6, 4.6, 6.1);
      b(ink, s*8.55, -.3, 0, 1.6, 6.1, 4.5);
      b(orange, s*9.35, -.3, 0, .7, 3.4, 5.1);
      b(orange, s*9.4, -.3, 0, .7, 5.1, 3.4);
      b(joint, s*9.9, -.3, 0, .65, 3.8, 3.8);
      b(ink, s*10, -.3, 0, .64, 2.6, 3.9);
    }
  });
  head.scale.set(1.23,1.4,1.2);
  const eyes = part(head, 'Face lights', 0, -.12, -7.58, b => {
    for (const s of [-1,1]) {
      b(0xff7206, s*2.97, .1, 0, 2.08, 2.58, .28);
      b(0xffb620, s*2.97, .1, -.15, 1.5, 3.28, .11);
      b(0xffdb45, s*2.97, -.79, -.24, 1.34, .81, .08);
      b(0xffffee, s*2.97+.29, .94, -.26, .86, .89, .09);
    }
  }, lights);

  part(head, 'Pixel smile', 0, 0, -7.72, b => {
    for (const s of [-1,1]) {
      b(0xff7980, s*4.66, -1.72, .61, 1.87, .72, .72);
      b(0xffb6a1, s*4.87, -1.6, .2, .67, .45, .16);
      b(0xffb83a, s*.82, -1.03, 0, .55, .72, .16);
    }
    b(0xffb83a, 0, -1.5, 0, 1.24, .52, .16);
  }, lights);

  const arms = [], legs = [];
  for (const s of [-1,1]) {
    const arm = part(body, 'Sleeve', s*6, 8, 0, b => {
      b(joint, 0, -2.2, 0, 2.75, 6.6, 3.15);
      b(pearl, s*.25, -.6, 0, 3.7, 4, 4.55);
      b(white, s*.2, 1.35, 0, 3.1, 1.2, 3.55);
      b(orange, s*.27, -2.36, 0, 3.74, .72, 4.6);
      b(lavender, s*.18, -3, 0, 3.3, .63, 4);
    });
    const forearm = part(arm, 'Gauntlet', 0, -5, 0, b => {
      b(ink, 0, -.8, 0, 3.3, 3.6, 3.65);
      b(pearl, 0, -1.95, 0, 3.7, 2.2, 4.1);
      b(orange, s*.08, -3.3, 0, 3.6, .9, 4.25);
      b(rubber, 0, -4.45, 0, 3.25, 1.8, 3.2);
      b(ink, 0, -6.3, 0, 4.2, 3.44, 4.4);
      b(joint, 0, -6.22, 0, 4.82, 2.28, 4.72);
      b(gunmetal, 0, -6.32, -.23, 4.04, 2.42, 4.7);
      b(ink, 0, -7.62, .05, 3.3, 1.85, 3.4);
      b(gunmetal, -s*2.03, -5.54, -1.46, 1.92, 2.65, 2.62);
      b(orange, 0, -6.28, 2.34, 2.23, 1.24, .31);
    });
    arm.scale.set(1.03,.84,1.04);
    arms.push({s, arm, forearm});
    const leg = part(hips, 'Thigh', s*2.7, 0, 0, b => {
      b(ink, 0, -3, 0, 3.4, 7.3, 3.6);
      b(joint, 0, -2.25, 0, 4.1, 4.6, 4.7);
      b(lavender, s*1.55, -2, 0, 1.55, 3.65, 4.2);
      b(white, s*1.85, -1.8, -.25, 1.3, 3, 3.5);
      b(gunmetal, 0, -4.6, 0, 3.6, 1.1, 4);
    });
    const shin = part(leg, 'Shin', 0, -6, 0, b => {
      b(ink, 0, -2.4, 0, 3.3, 7, 3.55);
      b(gunmetal, 0, -.4, -1.5, 3.5, 2.7, 1.9);
      b(pearl, 0, -2.9, 0, 4.07, 3.8, 4.2);
      b(lavender, 0, -3.8, 0, 4.22, 1.8, 4.5);
      b(orange, 0, -2, 2, 2, 2.35, .65);
    });
    const foot = part(shin, 'Boot', 0, -6, 0, b => {
      b(rubber, 0, -1.96, -1.05, 4.45, 1.08, 6.8);
      b(ink, 0, -.85, -1.1, 4.6, 1.6, 7.1);
      b(joint, 0, -.25, -.55, 4.3, 2.28, 5.8);
      b(orange, 0, .6, 0, 4.45, 1.05, 4.9);
      b(white, 0, 1.32, 0, 4.3, .68, 4.65);
      b(shade, 0, -.55, -3.45, 4.35, .7, 2);
      b(gunmetal, 0, -1, 2.37, 3.35, 1.5, .55);
    });
    leg.scale.set(1.09,.75,1.09);
    foot.scale.set(1.05,1,1.08);
    legs.push({s, leg, shin, foot});
  }

  // One deformable mesh instead of a separate draw for every cloth segment.
  const scarf = part(body, 'Scarf', -3, 11.4, 4.4, b => {
    for (let i = 0; i < 12; i++) {
      b(i > 8 ? bright : orange, -i-0.5, .3, 0, 1, 1.95, .8);
      b(i > 8 ? orange : rust, -i-0.5, -.95, 0, 1, .65, .8);
    }
    b(bright, -12.6, .85, 0, 1.2, .85, .8);
    b(orange, -13, -.85, 0, 2, .85, .8);
  });
  const cloth = scarf.geometry.getAttribute('position');
  cloth.setUsage(THREE.DynamicDrawUsage);
  const rest = cloth.array.slice();
  scarf.frustumCulled = false;

  let previous = null, phase = 0;
  function update(t, speed, greeting=0) {
    const v = Math.min(1, Math.max(0, speed || 0));
    const dt = previous === null ? 0 : Math.min(0.1, Math.max(0, t - previous));
    previous = t;
    // A full stride covers about 1.46 world units at the 4.65 u/s run speed.
    const stride = Math.pow(v, .65);
    phase = (phase + dt * 20 * Math.pow(v, .35)) % (2*Math.PI);
    const swing = Math.cos(phase)*stride, bob = Math.cos(2*phase)*v;
    const idle = Math.sin(2.65*t)*(1-v);
    hips.position.y = (14.1 - .4*v + .76*bob + .16*idle)*.75;
    body.rotation.set(-.22*v + .026*bob, -.15*swing, .05*swing);
    head.rotation.set(.16*v + .029*idle + .144*greeting,
      .11*swing + .095*Math.sin(t*1.35)*(1-v)-.26*greeting,
      -.045*swing + (.123 + .041*idle)*greeting);
    head.position.y=21.15+.23*idle;
    const hello = greeting * Math.min(1, Math.max(0, .82 + Math.cos(t*1.48)*1.9));
    eyes.scale.y = Math.min(1, Math.abs((t+1.7)%4.9 - 2.45)*17 + .045);
    for (const {s, arm, forearm} of arms) {
      arm.rotation.set(-s*swing*1.05 - .24*v, 0, s*(.19 + .1*v + .025*idle));
      forearm.rotation.x = .19 + .91*v - .1*s*swing;
      forearm.rotation.z = 0;
      if(s>0){
        arm.rotation.z+=hello*1.21;
        arm.rotation.x+=hello*.33;
        forearm.rotation.z=hello*(1.02+.36*Math.sin(t*8.1));
      }
    }
    // Solve a two-link leg in the sagittal plane to keep stance feet grounded.
    for (const {s, leg, shin, foot} of legs) {
      const forward = s*swing*7;
      const lift = Math.max(0, -s*Math.sin(phase))*stride;
      const pitch = -.93*lift*(1-s*Math.cos(phase))*.6;
      const down = hips.position.y/.75 - 2.5 - 5.4*lift;
      const bend = Math.acos(Math.min(.999, Math.hypot(down, forward)/12));
      leg.rotation.x = Math.atan2(forward, down) + bend;
      shin.rotation.x = -2*bend;
      foot.rotation.x = pitch - leg.rotation.x - shin.rotation.x;
    }
    for (let i = 0; i < rest.length; i += 3) {
      const u = -rest[i]/14;
      const ripple = Math.sin(8*u - t*(4+5*v));
      cloth.setXYZ(i, rest[i]*(1-.39*v),
        rest[i+1] + u*(ripple*1.6 - 2.6 + 6*v),
        rest[i+2] + u*(4.4 + 8*v + Math.sin(t*4-5*u)));
    }
    cloth.needsUpdate = true;
  }
  update(0,0);
  return {group, update};
};
