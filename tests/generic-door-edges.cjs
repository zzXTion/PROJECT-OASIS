'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
const M = require('../native3/workshop.cjs').model;

// Reuse the anonymous in-memory GLB generator without registering another
// test suite or depending on generated asset paths.
const source = fs.readFileSync(require.resolve('./generic-doors.cjs'), 'utf8');
const fixture = vm.runInNewContext(source + '\nfixture;', {
  require: id => id === 'node:test' ? () => {} : require(id)
});

// Coordinate checks use the original metre frame with +Z forwards, +X left.
const sub = (a,b) => a.map((x,j) => x - b[j]);
const cross = ([x,y,z],[u,v,w]) => [y*w-z*v, z*u-x*w, x*v-y*u];
const extent = (points, axis) => {
  const a = points.map(p => p[axis]);
  return [Math.min(...a), Math.max(...a)];
};
function near(value, goal, eps = 2e-5) {
  assert.ok(Math.abs(value-goal) < eps, value + ' does not match ' + goal);
}
function plans(model, spec) {
  const before = JSON.stringify([model.parts,spec]);
  const result = M.doorEdgePlans(model, spec);
  assert.ok(Array.isArray(result));
  assert.deepEqual(M.doorEdgePlans(model, spec), result, 'unstable opening plan');
  assert.equal(JSON.stringify([model.parts,spec]) === before, true, 'detection changed source or bindings');
  const keys = new Set();
  for (const {id,link,edge} of result) {
    assert.match(link, /^door_[dp]side_[fr]$/);
    assert.equal(spec.bindings[id], link);
    assert.ok(['front','rear','bottom'].includes(edge), 'upper window slot must stay open');
    assert.ok(!keys.has(link + edge), 'duplicate plan on one edge');
    keys.add(link + edge);
  }
  return result;
}
function inspect(plan, toLocal) {
  const {positions,indices,edge} = plan;
  assert.ok(positions.length >= 12 && positions.length % 3 === 0);
  assert.ok(indices.length >= 6 && indices.length % 3 === 0);
  const points = Array.from({length:positions.length/3}, (_,i) =>
    toLocal([positions[3*i],positions[3*i+1],positions[3*i+2]]));
  assert.ok(points.every(p => p.every(Number.isFinite)));
  const axis = edge === 'bottom' ? 1 : 2, sign = edge === 'front' ? 1 : -1;
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a,b,c] = [0,1,2].map(k => {
      const v = indices[i+k];
      assert.ok(Number.isInteger(v) && v >= 0 && v < points.length);
      return points[v];
    });
    const projected = sign * cross(sub(b,a), sub(c,a))[axis] / 2;
    assert.ok(projected > 1e-10, 'degenerate or inward-facing ' + edge + ' triangle');
    area += projected;
  }
  return {points,area};
}

for (const setup of [
  {front:'+Z', scale:1, slope:0, cabin:'sedan', rightHandDrive:false},
  {front:'+X', scale:1.7, slope:.06, cabin:'suv', rightHandDrive:true}
]) test('split inner wall exposes both ends of each shared door seam ' + setup.front, () => {
  const input = fixture({...setup, lining:'attached'});
  const {model, grouping, bindings} = M.groupModel(input.model, setup);
  assert.equal(grouping.sideSeams, 1);
  assert.ok(grouping.cuts.some(c => c.liners?.length));
  const spec = {...setup, grouping, bindings};
  const found = plans(model, spec);
  const {front, scale, slope} = setup;
  const local = ([x,y,z]) => front === '+Z' ? [x,y,z] : [2-z/scale, y/scale+1, x/scale-3];
  // Paint and lining have anonymous roles. Only their actual material batches
  // and bindings are used by this oracle to identify the outer owner.
  const skins = model.parts.filter(p => p.primitiveIndex === 0 && /^door_/.test(bindings[p.id]));
  assert.equal(skins.length, 4);
  for (const plan of found) assert.ok(skins.some(p => p.id === plan.id), 'opening belongs to glass or trim');
  const centers = new Map();
  for (const skin of skins) {
    const link = bindings[skin.id], edge = link.endsWith('_f') ? 'rear' : 'front';
    const plan = found.find(p => p.link === link && p.edge === edge);
    assert.ok(plan, 'missing ' + link + ' ' + edge + ' opening');
    assert.equal(plan.id, skin.id);
    const {points,area} = inspect(plan,local);
    const side = Math.sign(local(skin.positions.slice(0,3))[0]);
    const lining = model.parts.find(p => p.primitiveIndex === 4 && bindings[p.id] === link);
    // Rebuild each vertical cut directly from the restored source. Every
    // segment must remain a boundary edge of the fill despite unequal sampling.
    function rail(p) {
      const vertices = new Map();
      for (const v of p.indices) {
        const q = local(p.positions.slice(3*v,3*v+3));
        if (Math.abs(q[2] - .04 - slope*Math.min(0,q[1]-1.16)) < .003) vertices.set(q.join(','), q);
      }
      const path = [...vertices.values()].sort((a,b) => a[1]-b[1]);
      assert.ok(path.length >= 2);
      const ids = path.map(q => points.findIndex(a => Math.hypot(...sub(a,q)) < 2e-6));
      assert.ok(ids.every(i => i >= 0), 'original boundary vertex displaced');
      for (let j = 1; j < ids.length; j++) {
        let count = 0;
        for (let t = 0; t < plan.indices.length; t += 3) {
          const face = Array.from(plan.indices.slice(t,t+3));
          if (face.includes(ids[j-1]) && face.includes(ids[j])) count++;
        }
        assert.equal(count, 1, 'a boundary segment must meet a single return triangle');
      }
      const h = path[0][1], span = path.at(-1)[1] - h;
      return {h,span,at(t) {
        const y = h + span*t, j = path.findIndex((q,k) => k && y <= q[1] + 1e-6);
        const a = path[j-1], b = path[j];
        return a.map((x,k) => x + (b[k]-x)*(y-a[1])/(b[1]-a[1]));
      }};
    }
    const outer = rail(skin), inner = rail(lining);
    const ends = new Set();
    for (const [x,y,z] of points) {
      assert.ok(x*side > .78 && x*side < .97 && y >= .339 && y <= 1.201);
      if (x*side < .8 || x*side > .92) continue;
      const t = (2*y-outer.h-inner.h)/(outer.span+inner.span);
      assert.ok(t >= -1e-6 && t <= 1+1e-6);
      const a = outer.at(t), b = inner.at(t);
      near(x, (a[0]+b[0])/2);
      const inset = (z-(a[2]+b[2])/2)*(edge === 'rear' ? 1 : -1);
      assert.ok(inset >= -1e-6 && inset <= .009*Math.max(outer.span,inner.span)+1e-6);
      if (t < 1e-6 || t > 1-1e-6) { near(inset,0); ends.add(Math.round(t)); }
      if (Math.abs(t-.5) < 1e-5) {
        assert.ok(inset > 1e-5, 'shared returns must not be coplanar');
        centers.set(side + edge,z);
      }
    }
    assert.equal(ends.size, 2, 'both ends must remain flush');
    assert.ok(area > .095 && area < .145, 'missing or overlapping shared strip');
  }
  for (const side of [-1,1]) assert.ok(centers.get(side+'rear') > centers.get(side+'front'));
  const replay = M.restoreGroups(M.parse(input.bytes), [], JSON.parse(JSON.stringify(grouping)));
  assert.deepEqual(M.doorEdgePlans(replay, spec), found);
});

for (const lining of [undefined,'gap','inboard']) test('an unpaired outer skin cannot be capped: ' + lining, () => {
  const setup = {front:'+Z', cabin:'sedan'};
  const {model, grouping, bindings} = M.groupModel(fixture({lining}).model, setup);
  assert.equal(plans(model, {...setup,grouping,bindings}).length, 0);
});

// A second independent fixture has one rectangular door, manually grouped.
// No seam metadata or name hints. Both panels and all retained end walls are
// ordinary GLB triangles, so closed edges must be detected geometrically.
const outside = .94, inside = .81, floor = .37, belt = 1.17, rear = .02, nose = 1.18;
function box({front = '+Z', side = 1, scale = 1, rightHandDrive = false,
              open = [], defect, flange, partial, coarse = false, separate = false} = {}) {
  const turn = ([x,y,z]) => ({'+Z':[x,y,z], '-Z':[-x,y,-z], '+X':[z,y,-x], '-X':[-z,y,x]})[front];
  const local = p => {
    const [x,y,z] = p.map((v,i) => v/scale - [.28,-.16,.43][i]);
    return ({'+Z':[x,y,z], '-Z':[-x,y,-z], '+X':[-z,y,x], '-X':[z,y,-x]})[front];
  };
  const body = [], outer = [], inner = [], lips = [], ends = separate ? [] : outer;
  function face(part, a,b,c,d, reverse = false) {
    for (const p of reverse ? [a,c,b,a,d,c] : [a,b,c,a,c,d])
      part.push(...turn(p).map((v,i) => (v+[.28,-.16,.43][i])*scale));
  }
  for (const y of [.06,1.66]) face(body,[-.99,y,-2.45],[-.99,y,2.45],[.99,y,2.45],[.99,y,-2.45]);
  const out = (h,v) => [side*outside,h,v];
  const inn = (h,v) => defect === 'shift' ? [side*inside,h+.48,v+.62] : [side*inside,h,v];
  const missing = edge => open.includes(edge) || defect === 'single';
  // A narrow folded lip shifts the real attachment line away from the
  // broad panel's silhouette. It must neither hide nor duplicate the gap.
  function end(edge,a,b,reverse,patch = false) {
    const p = (x,t) => edge === 'bottom' ? [side*x,floor,t] : [side*x,t,edge === 'front' ? nose : rear];
    const wall = (part,lo,hi) => face(part,p(lo,a),p(hi,a),p(hi,b),p(lo,b),reverse);
    if (patch) wall(lips,inside,outside);
    else if (!missing(edge)) wall(ends,inside,outside);
    else if (flange) {
      wall(flange === 'separate' ? lips : outer, outside-.018, outside);
      wall(flange === 'separate' ? lips : inner, inside, inside+.014);
    }
  }
  const rows = Array.from({length:6}, (_,i) => floor + (belt-floor)*i/5);
  const cols = Array.from({length:8}, (_,i) => rear + (nose-rear)*i/7);
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i-1], b = rows[i];
    for (let j = 1; j < cols.length; j++) {
      const lo = cols[j-1], hi = cols[j];
      face(outer,out(a,lo),out(b,lo),out(b,hi),out(a,hi),side < 0);
      if (defect !== 'single') face(inner,inn(a,lo),inn(b,lo),inn(b,hi),inn(a,hi),side > 0);
    }
    if (!coarse || i === 1) {
      end('front',a,coarse ? belt : b,side < 0);
      end('rear',a,coarse ? belt : b,side > 0);
    }
  }
  for (let j = 1; j < cols.length; j++) {
    const a = cols[j-1], b = cols[j];
    if (!coarse || j === 1) end('bottom',a,coarse ? nose : b,side < 0);
    if (!missing('top')) face(ends,inn(belt,a),out(belt,a),out(belt,b),inn(belt,b),side > 0);
  }
  if (partial) {
    // A separate strip closes just 12% of this opening. Its ends do not
    // coincide with any vertices on the otherwise continuous border.
    const [lo,hi] = partial === 'bottom' ? [rear,nose] : [floor,belt];
    end(partial,lo + .44*(hi-lo),lo + .56*(hi-lo),side < 0,true);
  }
  const doc = {asset:{version:'2.0'}, scenes:[{nodes:[0]}], nodes:[{mesh:0}], meshes:[{primitives:[]}],
    buffers:[{byteLength:0}], bufferViews:[], accessors:[], materials:[]};
  const blocks = [];
  function primitive(xyz, role, transparent = false) {
    if (!xyz.length) return;
    const data = new Uint8Array(Float32Array.from(xyz).buffer);
    const view = {buffer:0,byteOffset:doc.buffers[0].byteLength,byteLength:data.byteLength};
    doc.buffers[0].byteLength += data.byteLength;
    blocks.push(data);
    const xyzByAxis = [0,1,2].map(k => xyz.filter((_,i) => i%3 === k));
    const accessor = {bufferView:doc.bufferViews.push(view)-1,componentType:5126,type:'VEC3',count:xyz.length/3,
      min:xyzByAxis.map(a => Math.min(...a)),max:xyzByAxis.map(a => Math.max(...a))};
    const material = transparent ? {alphaMode:'BLEND',pbrMetallicRoughness:{baseColorFactor:[1,1,1,.32]}} : {};
    doc.meshes[0].primitives.push({attributes:{POSITION:doc.accessors.push(accessor)-1},
      extras:{vwRole:role},material:doc.materials.push(material)-1});
  }
  primitive(body, '车身');
  primitive(outer, '车身');
  primitive(inner, defect === 'glass' ? '玻璃' : '内饰', defect === 'transparent');
  if (separate) primitive(ends, '车身');
  primitive(lips, '车身');
  const original = M.parse(M._io.write(doc, blocks));
  const key = side > 0 ? 'door_lf' : 'door_rf';
  const link = (side > 0) !== rightHandDrive ? 'door_dside_f' : 'door_pside_f';
  const stationary = p => !p.primitiveIndex || (defect === 'fixed' && p.primitiveIndex === 2);
  const bindings = Object.fromEntries(original.parts.map(p => [p.id, stationary(p) ? 'chassis' : link]));
  const groups = ['body',key].map(name => ({key:name,ids:original.parts
    .filter(p => stationary(p) === (name === 'body')).map(p => p.id)}));
  const grouping = {version:1,front,cabin:'sedan',rightHandDrive,cuts:[],groups,islands:original.parts.length};
  const model = M.restoreGroups(original, [], grouping);
  return {model, spec:{front, rightHandDrive, cabin:'sedan', grouping, bindings},
    local, side, link, id:original.parts[1].id};
}
function checkBox(setup, edges) {
  const {model,spec,local,side,link,id} = box(setup);
  const found = plans(model,spec);
  assert.deepEqual(found.map(p => p.edge).sort(), [...edges].sort());
  for (const p of found) {
    assert.equal(p.id,id);
    assert.equal(p.link,link);
    const {points,area} = inspect(p,local);
    const axis = p.edge === 'bottom' ? 1 : 2;
    const level = {front:nose,rear,bottom:floor}[p.edge];
    for (const q of points) near(q[axis],level);
    const [x0,x1] = extent(points.map(([x]) => [side*x]),0);
    near(x0,setup.flange ? inside+.014 : inside);
    near(x1,setup.flange ? outside-.018 : outside);
    const [start,end] = extent(points,3-axis);
    near(start,axis === 1 ? rear : floor);
    near(end,axis === 1 ? nose : belt);
    near(area,(x1-x0)*(end-start));
  }
}
for (const setup of [
  {front:'+Z',side:1,scale:1}, {front:'-Z',side:-1,scale:.65},
  {front:'+X',side:-1,scale:1.7,rightHandDrive:true}, {front:'-X',side:1,scale:2.2,rightHandDrive:true}
]) for (const edge of ['front','rear','bottom']) test('single open ' + edge + ' edge ' + setup.front, () =>
  checkBox({...setup, open:[edge]}, [edge]));
for (const flange of ['integral','separate']) for (const edge of ['front','rear','bottom'])
  test('attach to the uncovered lip of a narrow ' + flange + ' flange: ' + edge, () =>
    checkBox({open:[edge],flange},[edge]));
const all = ['front','rear','bottom','top'];
test('two bare sheets leave three openings and an intentional window slot', () =>
  checkBox({open:all}, ['front','rear','bottom']));
test('an existing end wall can use a different material', () =>
  checkBox({open:['bottom','top'], separate:true}, ['bottom']));
// Each end cap now spans several shorter collinear edges of both skins.
test('a coarse end wall still closes a finely subdivided panel', () =>
  checkBox({open:['bottom','top'], separate:true, coarse:true}, ['bottom']));
test('a coarse lower wall does not hide an open front end', () =>
  checkBox({open:['front','top'], separate:true, coarse:true}, ['front']));
for (const partial of ['front','bottom'])
  test('short existing patch prevents a full overlapping return: ' + partial, () =>
    checkBox({open:['front','bottom','top'], partial}, [partial === 'front' ? 'bottom' : 'front']));
test('fully closed box needs no new faces', () => checkBox({}, []));
test('window slot alone is not a hole', () => checkBox({open:['top']}, []));
for (const defect of ['single','shift','glass','transparent','fixed'])
  test('do not infer an edge from ' + defect + ' geometry', () => checkBox({open:all,defect}, []));

function coloredLiners() {
  const setup = {front:'+Z', cabin:'sedan'};
  const input = fixture({lining:'attached'});
  const {model,grouping,bindings} = M.groupModel(input.model, setup);
  const found = M.doorEdgePlans(model,{...setup,grouping,bindings});
  const liners = model.parts.filter(p => p.primitiveIndex === 4);
  assert.equal(liners.length,4);
  assert.deepEqual(new Set(found.map(p => p.innerId)), new Set(liners.map(p => p.id)));
  for (const p of liners) p.color = '#7a4c2f';
  return {model,found,liners};
}
test('a common flat lining colour can be taken from several doors', () => {
  const {model,found,liners} = coloredLiners();
  assert.equal(M.doorEdgeLiningColor(model,found), '#7a4c2f');
  liners[0].color = '#a0b0c0';
  assert.equal(M.doorEdgeLiningColor(model,found), null);
});
test('a base colour texture on even one lining rules out flat colour inference', () => {
  const {model,found,liners} = coloredLiners();
  liners[0].imageIndex = 0;
  assert.equal(M.doorEdgeLiningColor(model,found), null);
  liners[0].imageIndex = null;
  liners[0].textures = {base:{imageIndex:0,uv:liners[0].uv}};
  assert.equal(M.doorEdgeLiningColor(model,found), null);
});
