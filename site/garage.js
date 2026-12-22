// Workshop local origin is the centre of the display turntable. Front faces +Z.
window.createOasisGarage = function createOasisGarage(T, logoTexture) {
  const garage = new T.Group();
  garage.name = "Oasis · vehicle workshop";

  // Static geometry, baked arcade lighting. A single indexed draw for all the
  // masonry, fittings and furnishings, with another for soft light spill.
  const solids = { pos: [], cols: [], indices: [] };
  const light = { pos: [], cols: [], indices: [] };
  const palette = new Map();
  function rgb(hex) {
    if (!palette.has(hex)) palette.set(hex, new T.Color(hex).toArray());
    return palette.get(hex);
  }
  function quad(a, b, c, d, hex, value = 1, alpha) {
    const batch = alpha ? light : solids, offset = batch.pos.length / 3;
    batch.pos.push(...a, ...b, ...c, ...d);
    batch.indices.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3);
    const [r, g, bl] = rgb(hex);
    for (let i = 0; i < 4; ++i) {
      batch.cols.push(r * value, g * value, bl * value);
      if (alpha) batch.cols.push(alpha[i]);
    }
  }
  function plane(x, y, z, w, h, color, value) {
    const l = x - w / 2, r = x + w / 2, u = y + h / 2, v = y - h / 2;
    quad([l,v,z], [r,v,z], [r,u,z], [l,u,z], color, value);
  }
  function box(x, y, z, w, h, d, color, value = 1) {
    const l = x - w / 2, r = x + w / 2, u = y + h / 2, v = y - h / 2;
    const near = z + d / 2, far = z - d / 2;
    const a = [l,v,near], b = [r,v,near], c = [r,u,near], e = [l,u,near];
    const f = [l,v,far], g = [r,v,far], i = [r,u,far], j = [l,u,far];
    quad(a,b,c,e, color, value);
    quad(g,f,j,i, color, value * .50);
    quad(f,a,e,j, color, value * .69);
    quad(b,g,i,c, color, value * .44);
    quad(e,c,i,j, color, value * 1.31);
    quad(f,g,b,a, color, value * .26);
  }
  function glow(x, y, z, rx, ry, color, strength) {
    const center = [x, y, z];
    function edge(i) {
      const a = i * Math.PI / 8;
      return [x + rx * Math.cos(a), y + ry * Math.sin(a), z];
    }
    for (let i = 0; i < 16; i += 2) {
      quad(center, edge(i), edge(i + 1), edge(i + 2), color, 1, [strength, 0, 0, 0]);
    }
  }
  let seed = 47;
  function glint() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return .90 + seed / 4294967296 * .18;
  }
  const amber = 0xff7917, yellow = 0xffdc66, ivory = 0xfff2bc;
  const graphite = 0x222046, shadow = 0x15132e;
  const moon = 0xaba8f8;

  // Deep hangar with inset wall panels, storage drawers and ceiling lights.
  box(0, 3.12, -4.38, 12.3, 6.24, .24, graphite);
  box(0, 5.44, -1.55, 12.4, 1.38, 5.66, 0x30265c);
  for (let row = 0; row < 9; row++) {
    for (let col = 0; col < 20; col++) {
      const x = (col - 9.5) * .56, y = (row + .5) * .55;
      const f = Math.exp(-.10 * x * x - .26 * (y - 1.8) ** 2);
      plane(x, y, -4.252, .548, .54, 0x5950ae, (.25 + .65 * f) * glint());
    }
  }
  for (const s of [-1, 1]) {
    box(s * 5.69, 2.59, -1.52, 1.16, 5.18, 5.74, 0x383479);
    for (let j = 0; j < 4; j++) {
      const z = -3.84 + j * 1.40;
      box(s * 5.05, 2.27, z, .28, 4.54, .25, graphite);
      box(s * 4.89, 2.30, z, .07, 1.77, .09, amber);
      box(s * 4.84, 2.30, z, .04, 1.67, .05, ivory);
    }
    for (let j = 0; j < 3; j++) {
      const z = .22 - j * 1.48;
      const x = s * 1.02;
      box(x, 4.55, z, 1.95, .35, .79, shadow);
      box(x, 4.36, z, 1.76, .07, .52, 0xbcbcff);
      box(x, 4.31, z, 1.64, .038, .41, 0xfffbff);
      glow(x, 4.27, z + .25, 1.90, .53, 0xa499ff, .31);
      box(s * 3.51, 3.96, z, 1.17, .61, .40, graphite);
      box(s * 3.51, 3.63, z, .98, .06, .29, 0xffad7b);
      plane(s * 3.51, 3.63, z + .16, .93, .035, ivory);
      glow(s * 3.51, 3.63, z + .18, 1.12, .31, amber, .45);
    }
    // Wheeled cabinets, with a steel top and recessed drawer pulls.
    const x = s * 3.57;
    for (const dx of [-.59, .59]) box(x + dx, .09, -3.52, .19, .18, .33, shadow);
    box(x, .64, -3.62, 1.57, .98, .78, s < 0 ? 0x6562a4 : 0xfd812c);
    box(x, 1.18, -3.62, 1.68, .10, .86, 0x8986c1);
    for (let j = 0; j < 4; j++) {
      plane(x, .32 + j * .225, -3.221, 1.41, .20, graphite);
      box(x, .38 + j * .225, -3.204, 1.16, .035, .052, 0xd39a8d);
    }
  }
  box(3.55, 2.18, -4.12, 2.14, 1.60, .22, 0x242252);
  box(3.55, 2.97, -3.95, 2.17, .13, .33, 0x544981);
  for (let i = 0; i < 5; i++) {
    const x = 2.76 + i * .39;
    box(x, 2.17, -3.96, .072, .81 - i * .06, .072, 0xb2b1e8);
    box(x, 2.53, -3.96, .23, .09, .072, 0xbfbeef);
    for (const dx of [-.081,.081]) box(x + dx, 2.64, -3.96, .066, .15, .072, 0xb2b1e8);
  }
  for (let i = 0; i < 4; i++) {
    box(-3.87 + .24 * i, 1.43, -3.64, .16, .40, .16, i % 2 ? moon : 0xffa832);
  }

  // Layered outer walls. A dark tile substrate backs the sculptural fins.
  for (const s of [-1,1]) {
    box(s * 6.21, 2.97, -1.42, .80, 5.94, 5.91, 0x544b90);
    for (let k = 0; k < 4; k++) {
      const z = -3.83 + k * 1.57;
      box(s * 6.63, 2.42, z, .32, 4.62, 1.50, 0x847fd5);
      box(s * 6.84, 2.34, z, .15, 3.42, 1.18, graphite);
      for (let j = 0; j < 6; j++) box(s * 6.94, 1.24 + j * .42, z, .13, .26, 1.28, 0x554e96);
    }
    for (const y of [.32, 4.84, 5.38, 6.14]) {
      const band = y === 5.38;
      box(s * 6.32, y, -1.40, 1.32, band ? .49 : .28, 6.28, band ? moon : graphite);
      if (!band) box(s * 6.34, y, -1.39, 1.31, .083, 6.33, 0xff8726);
    }
    box(s * 6.46, .46, 1.29, 1.07, .92, 1.05, 0x8d86cf);
    box(s * 5.00, 1.27, 1.36, .23, 1.05, .23, shadow);
    plane(s * 5.00, 1.27, 1.49, .083, .86, yellow);
    glow(s * 5.00, 1.27, 1.51, .32, 1.03, amber, .56);
  }
  box(0, 6.45, -1.59, 11.86, .92, 5.79, 0x7770bf);
  box(0, 7.15, -1.51, 10.54, .64, 5.85, moon);
  box(0, 7.54, -1.51, 9.71, .18, 5.42, 0x4d477c);
  for (let k = 0; k < 29; k++) {
    const y = (k + .5) * .25, half = k < 25 ? 6.29 : 5.29;
    const cut = Math.sqrt(Math.max(0, 4.81 * 4.81 - (k * .25) ** 2));
    for (const s of [-1,1]) {
      const width = half - cut;
      box(s * (half + cut) * .5, y, 1.00, width, .251, .62, 0x221a3f);
      for (let x = half - .124; x > cut; x -= .25) {
        const edge = Math.hypot(x, y) < 5.25;
        plane(s * x, y, 1.318, .238, .238, edge ? 0x43305d : 0x322953, glint());
      }
    }
  }

  // The arch has a recessed barrel, a segmented radiant strip and a ceramic lip.
  const steps = 56;
  for (let i = 0; i < steps; i++) {
    const at = (r, t, z) => [r * Math.cos(t), r * Math.sin(t), z];
    const a = i * Math.PI / steps, b = (i + 1) * Math.PI / steps;
    const band = (r1, z1, r2, z2, color, gap = 0, alpha) => {
      quad(at(r1,a+gap,z1),at(r2,a+gap,z2),at(r2,b-gap,z2),at(r1,b-gap,z1),color,1,alpha);
    };
    band(4.43, -.16, 4.43, 1.73, 0x332347);
    band(4.43, 1.73, 5.05, 1.73, 0x893636);
    band(5.05, 1.73, 5.05, 1.18, 0x6f5489);
    band(4.425, .70, 4.425, 1.06, 0x663755, .0011);
    band(4.421, 1.20, 4.421, 1.71, amber, .0011);
    band(4.409, 1.36, 4.409, 1.58, yellow, .0011);
    band(4.43, 1.735, 4.79, 1.735, amber, .0013);
    band(4.48, 1.743, 4.67, 1.743, yellow, .0013);
    band(4.55, 1.748, 4.64, 1.748, ivory, .0013);
    band(4.82, 1.74, 5.05, 1.74, 0xd697a8, .0009);
    band(4.59, 1.79, 5.25, 1.79, 0xff6512, 0, [.56,0,0,.56]);
    band(4.59, 1.79, 3.89, 1.79, 0xff6411, 0, [.40,0,0,.40]);
  }

  // Render the four sweeping ceramic shapes as scanlines of individual tiles.
  // The separate stepped extrusion gives the blades depth from a side view.
  function blade(points, side, illuminated) {
    const profile = new T.CatmullRomCurve3(points.map(([x,y]) => new T.Vector3(x,y,0)), true);
    const outline = profile.getPoints(96);
    const step = .235;
    for (let line = 0; line < 70; line++) {
      const h = step / 2, y = (line + .5) * h;
      const xs = [];
      for (let i = 1; i < outline.length; i++) {
        const a = outline[i-1], b = outline[i];
        if ((a.y > y) !== (b.y > y)) xs.push(a.x + (b.x-a.x) * (y-a.y)/(b.y-a.y));
      }
      if (!xs.length) continue;
      xs.sort((u,v) => u - v);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const lo = Math.round(xs[i]/h) * h, hi = Math.round(xs[i+1]/h) * h;
        if (hi <= lo) continue;
        const color = line % 2 ? 0xbbb0da : 0x9f91bb;
        box(side * (lo+hi)/2, y, 1.42, hi-lo, h, 1.04, color);
        for (let x = lo; x < hi - .001;) {
          const end = Math.min(hi, (Math.floor((x + .001)/step)+1) * step);
          const bright = y > 5 || x < 5.35;
          const shade = side < 0 && bright ? 0xffecf0 : bright ? 0xe2dbff : 0xcac5ff;
          const hash = Math.abs(Math.sin(Math.ceil(x/step) * 37 + Math.floor(line/2) * 17));
          const tone = (.89 + .12 * hash) * (.75 + Math.min(y/5,1) * .23);
          plane(side*(x+end)/2, y, 1.95, end-x-.01, h-.005, shade, tone);
          if (line % 2) plane(side*(x+end)/2, y+h*.41, 1.954, end-x-.007, .013, 0xfff4ff, tone);
          x = end;
        }
        if (illuminated) {
          box(side * (lo-.074), y, 1.76, .16, h, .32, amber);
          plane(side * (lo-.074), y, 1.949, .093, h, yellow);
          glow(side * (lo-.05), y, 1.96, .48, h*2.1, amber, .23);
        } else {
          box(side * (lo-.04), y, 1.66, .09, h, .48, 0xfcb9a4);
        }
      }
    }
  }
  blade([[6.02,.36],[6.98,2.26],[6.73,4.34],[5.63,5.32],[4.59,5.59],
         [4.53,4.25],[5.58,3.24],[6.05,2.05]], -1, true);
  blade([[4.01,4.62],[5.99,4.52],[6.93,3.19],[6.60,1.45],[4.98,.06],
         [5.35,1.17],[5.45,2.76],[4.82,3.94]], 1, false);
  blade([[5.76,5.66],[5.57,7.09],[4.65,7.88],[3.25,8.06],[3.28,7.51],
         [3.84,7.06],[5.12,6.66]], -1, true);
  blade([[2.36,7.08],[3.34,7.88],[5.05,8.10],[5.12,6.74],[4.77,5.61],
         [3.88,5.12],[4.13,6.14],[3.60,6.91]], 1, false);

  // Recessed workshop nameplate, glyphs kept separate from the 3D model.
  for (let row = 0; row < 9; row++) {
    const y = 5.02 + .25 * row, w = 8.62 - Math.max(0,row-5) * .41;
    box(0, y, 1.50, w, .25, .40, row === 8 ? 0xd0ccff : 0x201933);
    if (row > 0 && row < 8) {
      for (let j = .125 - 4; j < 4; j += .25)
        if (Math.abs(j) < w/2 - .10) plane(j, y, 1.712, .24, .24, 0x272142, glint());
    }
  }
  for (const [x, w] of [[0,3.80],[-2.91,1.52],[2.91,1.52]]) {
    box(x, 5.12, 1.74, w, .106, .09, amber);
    plane(x, 5.12, 1.79, w-.02, .048, ivory);
    glow(x, 5.12, 1.80, w*.68, .29, amber, .54);
  }
  function panel(texture, x, width, height) {
    const face = new T.Mesh(new T.PlaneGeometry(width, height),
      new T.MeshBasicMaterial({map: texture, transparent: true, toneMapped: false, depthWrite: false}));
    face.position.set(x, 6.035, 1.815);
    garage.add(face);
  }
  panel(logoTexture, -2.53, 1.22, 1.19);
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ctx.shadowColor = '#fff1d8';
  const lettering = new T.CanvasTexture(canvas);
  lettering.colorSpace = T.SRGBColorSpace;
  panel(lettering, .84, 5.15, 1.34);

  // Single-line, condensed pixel caps keep the door sign legible at the end
  // of the bridge. Each number encodes a five-pixel row, high bit on the left.
  const caps = {
    V: [17,17,17,17,17,10,4], E: [31,16,16,30,16,16,31],
    H: [17,17,17,31,17,17,17], I: [14,4,4,4,4,4,14],
    C: [15,16,16,16,16,16,15], L: [16,16,16,16,16,16,31],
    W: [17,17,17,21,21,21,10], O: [14,17,17,17,17,17,14],
    R: [30,17,17,30,20,18,17], K: [17,18,20,24,20,18,17],
    S: [15,16,16,14,1,1,30], P: [30,17,17,30,16,16,16]
  };
  function englishSign() {
    const text = 'VEHICLE WORKSHOP';
    const width = (text.length - 1) * 6 - 1 + 3;
    let x = (canvas.width - width * 11) / 2;
    ctx.beginPath();
    for (const ch of text) {
      if (ch === ' ') { x += 33; continue; }
      caps[ch].forEach((row, y) => {
        for (let col = 0; col < 5; col++) {
          if (row & (16 >> col)) ctx.rect(x + col * 11, 64 + y * 18, 12, 18);
        }
      });
      x += 66;
    }
    ctx.fill();
  }

  // Reuse the same canvas, material and GPU texture across language changes.
  let currentLanguage;
  garage.userData.setLanguage = language => {
    if (language === currentLanguage) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (language === 'en') {
      ctx.shadowBlur = 8;
      englishSign();
    } else {
      ctx.shadowBlur = 13;
      ctx.font = '900 188px "Microsoft YaHei", "PingFang SC", sans-serif';
      for (const [i, ch] of Array.from('车辆工坊').entries()) ctx.fillText(ch, 151 + 241*i, 133);
    }
    currentLanguage = language;
    lettering.needsUpdate = true;
  };
  garage.userData.setLanguage('zh');

  for (const data of [solids, light]) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(data.pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(data.cols, data === solids ? 3 : 4));
    g.setIndex(data.indices);
    const isGlow = data === light;
    const m = new T.MeshBasicMaterial({
      toneMapped: false, vertexColors: true, side: T.DoubleSide, transparent: isGlow,
      depthWrite: !isGlow, blending: isGlow ? T.AdditiveBlending : T.NormalBlending
    });
    m.forceSinglePass = true;
    const mesh = new T.Mesh(g, m);
    mesh.name = isGlow ? 'Warm arch light' : 'Garage masonry';
    garage.add(mesh);
  }
  return garage;
};
