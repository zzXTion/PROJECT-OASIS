'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../native3/workshop.cjs').model;

// Non-indexed triangles, no node/material names, role metadata or external files.
// Tags live in the oracle only. The parser sees one node with anonymous primitives.
function fixture({uv = 'seams', front = '+Z', scale = 1, lining, slope = 0} = {}) {
  const batches = Array.from({length: lining ? 5 : 4}, () => ({xyz: [], uv: [], tags: []}));
  const [paint, trim, panes, pulls, liners] = batches;
  if (lining) liners.normals = [];
  const z = [-2.36, -2.12, -1.94, -1.75, -1.56, -1.38, -1.2, -1.02, -.87, -.72, -.67,
    -.53, -.39, -.25, -.12, -.03, .04, .10, .24, .39, .54, .69, .84, .99, 1.13, 1.21, 1.4, 1.85, 2.36];
  const lower = [.08, .21, .34, .47, .60, .73, .86, .99, 1.09, 1.16];
  const upper = [1.16, 1.20, 1.28, 1.37, 1.46, 1.54, 1.58];
  function point(side, y, z, offset = 0) {
    const width = .955 - .07 * (y - .72) ** 2 - .18 * Math.max(0, y - 1.12);
    return [side * (width + offset), y, z];
  }
  function quad(batch, tag, side, points, chart = 0) {
    for (const index of side > 0 ? [0,1,2, 0,2,3] : [0,2,1, 0,3,2]) {
      const [x,y,v] = points[index];
      const z = v === .04 && y < 1.16 ? v + slope * (y - 1.16) : v;
      if (batch === liners) {
        const n = tag === 'lining' ? [-Math.sign(x), .3 * y, 2 * z] : [0,1,0];
        const components = front === '+Z' ? n : [n[2], n[1], -n[0]];
        batch.normals.push(...components.map(a => a / Math.hypot(...n)));
      }
      const xyz = front === '+Z' ? [x,y,z] : [z + 3, y - 1, -x + 2];
      batch.xyz.push(...xyz.map(v => scale * v));
      const u = .3 + z * .1 + (uv === 'continuous' ? 0 : chart * .15);
      if (batch === liners) batch.uv.push(u + .08 * z * y, .5 * y + .12 * Math.abs(x));
      else batch.uv.push(u, y * .5);
    }
    batch.tags.push(tag, tag);
  }
  function grid(ys, zs, emit) {
    for (let i = 1; i < ys.length; i++) for (let j = 1; j < zs.length; j++)
      emit(ys[i-1], ys[i], zs[j-1], zs[j]);
  }
  for (const side of [1, -1]) {
    const key = rear => 'door_' + (side > 0 ? 'l' : 'r') + (rear ? 'r' : 'f');
    function sheet(batch, tag, a, b, lo, hi, chart, offset = 0) {
      const p = (h, z) => point(side, h, z, offset);
      quad(batch, tag, side, [p(a,lo), p(b,lo), p(b,hi), p(a,hi)], chart);
    }
    grid(lower, z, (a,b,lo,hi) => {
      const skin = a >= .34 && lo >= -1.02 && hi <= 1.21;
      // A short, symmetric colour stripe is not enough evidence of a door.
      const split = skin && (uv !== 'stripe' || a >= .86 && b <= 1.09);
      sheet(paint, skin ? key(lo < .04) + '/skin' : 'body', a,b,lo,hi,
        split ? (lo < .04 ? 1 : 2) : 0);
    });
    grid(upper, z.filter(v => v >= -1.02 && v <= 1.21), (a,b,lo,hi) => {
      const rear = lo < .04, auxiliary = hi <= -.72;
      const open = a >= 1.20 && b <= 1.54 &&
        (auxiliary || lo >= -.67 && hi <= -.03 || lo >= .10 && hi <= 1.13);
      const role = !open ? '/frame' : auxiliary ? '/aux' : '/window';
      sheet(open ? panes : trim, key(rear) + role, a,b,lo,hi, rear ? 1 : 2);
    });
    if (lining) {
      // One continuous panel per side. Two separate UV
      // charts bridge its upper edge to the bottom rims of the main windows.
      const xs = lining === 'inboard' ? .49 : .79;
      // The sparse variant puts a single vertex exactly on the divider.
      const inner = (h, v) => [side * xs, h, lining === 'sparse' && h === .40 && v === -.03 ? .04 : v];
      // In the wide variant, 36% of the panel lies in just two spanning
      // triangles. Only the remaining ledges touch their respective windows.
      const [back, nose] = lining === 'short' ? [-.67,.99] : [-1.02,1.13];
      const span = z.filter(v => v >= back && v <= nose && (lining !== 'wide' || Math.abs(v) >= .39));
      const rows = lining === 'sparse' || lining === 'wide' ? [.40, 1.20] : [.40, .67, .94, 1.20];
      grid(rows, span.filter(v => v !== .04), (a,b,lo,hi) => {
        quad(liners, 'lining', -side, [inner(a,lo),inner(b,lo),inner(b,hi),inner(a,hi)]);
      });
      for (let j = 1; j < span.length; j++) {
        const lo = span[j-1], hi = span[j];
        if (lo < -.67 || lo < .10 && hi > -.03) continue;
        const rim = v => point(side, 1.20, v, lining === 'gap' && v < 0 && v !== -.03 ? -.006 : 0);
        quad(lining === 'separate' ? trim : liners, lining === 'separate' ? key(lo < .04) + '/reveal' : 'reveal', side, [inner(1.20,lo),inner(1.20,hi),rim(hi),rim(lo)], 1);
      }
    }
    // The luggage pane touches the fixed door pane at one corner, never an edge.
    grid(upper.slice(1,-1), z.filter(v => v >= -2.12 && v <= -1.02), (a,b,lo,hi) => {
      const p = (h, v) => point(side, h, v === -1.02 && h > 1.20 ? -1.06 : v);
      quad(panes, 'cargo', side, [p(a,lo), p(b,lo), p(b,hi), p(a,hi)]);
    });
    for (const [rear, start] of [[true, -.83], [false, .19]])
      sheet(pulls, key(rear) + '/pull', .96, 1, start, start + .16, 0, .011);
  }
  // A continuous floor joins the two sides via shared XYZ edges.
  for (let i = 1; i < z.length; i++) {
    const floor = (s,j) => point(s, lower[0], z[j]);
    quad(paint, 'body', 1, [floor(-1,i-1),floor(1,i-1),floor(1,i),floor(-1,i)]);
  }
  quad(paint, 'body', 1, [[-.82,1.64,-2.1],[-.82,1.64,1.22],[.82,1.64,1.22],[.82,1.64,-2.1]]);

  const doc = {asset:{version:'2.0'}, scenes:[{nodes:[0]}], nodes:[{mesh:0}],
    meshes:[{primitives:[]}], materials:[{}, {}, {alphaMode:'BLEND',
      pbrMetallicRoughness:{baseColorFactor:[1,1,1,.35]}}, {}],
    buffers:[{byteLength:0}], bufferViews:[], accessors:[]};
  if (lining) doc.materials.push({});
  const blocks = [];
  function accessor(values, width) {
    const data = new Uint8Array(Float32Array.from(values).buffer);
    const view = {buffer:0, byteOffset:doc.buffers[0].byteLength, byteLength:data.byteLength};
    doc.buffers[0].byteLength += data.byteLength;
    blocks.push(data);
    const acc = {bufferView:doc.bufferViews.push(view)-1, componentType:5126,
      count:values.length / width, type:'VEC' + width};
    if (width === 3) {
      const axis = k => values.filter((_,i) => i % width === k);
      acc.min = [0,1,2].map(k => Math.min(...axis(k)));
      acc.max = [0,1,2].map(k => Math.max(...axis(k)));
    }
    return doc.accessors.push(acc)-1;
  }
  for (const [material, batch] of batches.entries()) {
    const attributes = {POSITION:accessor(batch.xyz, 3)};
    if (uv !== 'missing') attributes.TEXCOORD_0 = accessor(batch.uv, 2);
    if (batch.normals) attributes.NORMAL = accessor(batch.normals, 3);
    doc.meshes[0].primitives.push({attributes,material});
  }
  const bytes = M._io.write(doc, blocks);
  return {model:M.parse(bytes), batches, bytes};
}

// The source is triangle soup. Recover original face numbers via the actual
// restored vertex map rather than assuming any g1/g2 child ID or ordering.
function audit({model, batches}, spec, result) {
  const {grouping, bindings} = result;
  const restored = M.restoreGroups(model, [], JSON.parse(JSON.stringify(grouping)));
  const owners = new Map(grouping.groups.flatMap(g => g.ids.map(id => [id,g.key])));
  const seen = batches.slice(0,4).map(b => new Uint8Array(b.tags.length)), errors = new Map();
  for (const part of restored.parts) {
    const k = part.primitiveIndex, key = owners.get(part.id);
    assert.ok(key, 'unassigned part ' + part.id);
    if (k === 4) continue; // Inserted vertices are checked separately against clipped polygons.
    const source = v => part._sourceVertices ? part._sourceVertices[v] : v;
    for (let t = 0; t < part.indices.length; t += 3) {
      const first = source(part.indices[t]), face = first / 3;
      assert.ok(Number.isInteger(face) && face >= 0 && face < seen[k].length);
      assert.equal(source(part.indices[t+1]), first+1);
      assert.equal(source(part.indices[t+2]), first+2);
      assert.equal(seen[k][face]++, 0, 'duplicate source face');
      const tag = batches[k].tags[face], [expected, kind] = tag.split('/');
      const driver = spec.rightHandDrive ? 'r' : 'l';
      const joint = expected[5] === driver ? 'door_dside_' : 'door_pside_';
      const moving = kind && key === expected && bindings[part.id] === joint + expected[6];
      const fixed = !kind && !key.startsWith('door_') && bindings[part.id] === 'chassis';
      const correctPane = !['aux','window'].includes(kind) || !!part.auxiliaryDoor === (kind === 'aux');
      if (!(fixed || moving && correctPane)) {
        const issue = tag + ' -> ' + key + (part.auxiliaryDoor ? '/aux' : '') + ' ' + bindings[part.id];
        errors.set(issue, (errors.get(issue) || 0) + 1);
      }
    }
  }
  assert.ok(seen.every(batch => batch.every(n => n === 1)), 'source faces lost');
  assert.deepEqual(Object.fromEntries(errors), {}, 'incorrect original face assignments');
}

for (const spec of [
  {front:'+Z', cabin:'sedan', rightHandDrive:false, scale:1},
  {front:'+X', cabin:'suv', rightHandDrive:true, scale:1.7}
]) test('welded anonymous four-door shell, ' + spec.front + ' ' + spec.cabin, () => {
  const f = fixture(spec);
  assert.ok(f.model.parts.every(p => p.role === '其他' && p.uv));
  const result = M.groupModel(f.model, spec);
  const keys = result.grouping.groups.map(g => g.key).filter(k => k.startsWith('door_')).sort();
  assert.deepEqual(keys, ['door_lf', 'door_lr', 'door_rf', 'door_rr']);
  audit(f, spec, result);
});

test('explicit assignment on the shell takes precedence over inferred seams',()=>{
  const {model}=fixture(),bindings={[model.parts[0].id]:'chassis'};
  const result=M.groupModel(model,{front:'+Z',cabin:'suv',bindings});
  assert.equal(result.grouping.sideSeams,undefined);
  assert.equal(result.bindings[model.parts[0].id],'chassis');
});
test('cargo glass cannot displace a smaller verified rear pane',()=>{
  const {classify}=require('../native3/glass-panes.cjs');
  function pane(id,link,y0,y1){
    const positions=Float32Array.of(-.84,y0,.1,-.84,y0,.56,-.84,y1,.56,-.84,y1,.1);
    return {id,link,name:'',role:'玻璃',positions,normals:positions.map((x,j)=>j%3===0?-1:0),
      indices:Uint32Array.of(0,1,2,2,3,0),bounds:[-.84,y0,.1,-.84,y1,.56]};
  }
  const large=pane('cargo','chassis',-2.12,-.8),small=pane('main','door_dside_r',-.61,-.09);
  const fixed={...pane('quarter','door_dside_r',-.8,-.61),auxiliaryDoor:true};
  const q=classify([large,fixed,small],[2.1,4.9,1.6],'sedan',[],true);
  assert.equal(q.panes.get('window_lr')[0].id,'main');
  assert.equal(q.parts.find(p=>p.id==='cargo').link,'chassis');
  assert.equal(q.parts.find(p=>p.id==='quarter').link,'door_dside_r');
});
for (const uv of ['missing','continuous','stripe']) test('welded shell without credible door seams: ' + uv, () => {
  const {model} = fixture({uv});
  assert.ok(model.parts.every(p => !!p.uv === (uv !== 'missing')));
  const {grouping, bindings} = M.groupModel(model, {front:'+Z', cabin:'sedan'});
  assert.deepEqual(grouping.groups.filter(g => g.key.startsWith('door_')), []);
  assert.ok(Object.values(bindings).every(link => link === 'chassis'));
});

// Reference polygons are computed from the original geometry, independent of
// generated labels and triangulation. A static strip or an over-wide moving
// panel fails even if the total triangle area of the vehicle is unchanged.
const readVertex = (p, i) => ({
  pos: Array.from(p.positions.subarray(3*i, 3*i+3)),
  uv: Array.from(p.uv.subarray(2*i, 2*i+2)),
  n: Array.from(p.normals.subarray(3*i, 3*i+3))
});
const close = (a,b) => a.every((x,i) => Math.abs(x - b[i]) < 3e-6);
function area(a,b,c) {
  const [x,y,z] = b.pos.map((v,i) => v - a.pos[i]);
  const [u,v,w] = c.pos.map((v,i) => v - a.pos[i]);
  return Math.hypot(y*w-z*v, z*u-x*w, x*v-y*u) / 2;
}
function referenceLining(part, {front, scale = 1, slope = 0}) {
  const expected = [], crosses = [];
  function local([x,y,z]) {
    return front === '+Z' ? [x/scale,y/scale,z/scale] : [2-z/scale,y/scale+1,x/scale-3];
  }
  for (let f = 0; f < part.triangles; f++) {
    const tri = [0,1,2].map(k => readVertex(part, part.indices[3*f+k]));
    const side = local(tri[0].pos)[0] > 0 ? 'l' : 'r';
    const d = tri.map(p => {
      const [,y,z] = local(p.pos), delta = z - (.04 + slope * Math.min(0, y - 1.16));
      return Math.abs(delta) < 1e-6 ? 0 : delta;
    });
    if (Math.min(...d) < 0 && Math.max(...d) > 0) crosses.push(f);
    for (const sign of [1,-1]) {
      const points = [], key = 'door_' + side + (sign > 0 ? 'f' : 'r');
      for (let j = 0; j < 3; j++) {
        const k = (j+1)%3;
        if (sign*d[j] >= 0) points.push(tri[j]);
        if (d[j]*d[k] >= 0) continue;
        const t = d[j]/(d[j]-d[k]);
        const mix = field => tri[j][field].map((v,i) => v*(1-t) + tri[k][field][i]*t);
        const n = mix('n'), magnitude = Math.hypot(...n);
        points.push({pos:mix('pos'), uv:mix('uv'), n:n.map(x => x/magnitude)});
      }
      if (points.length < 3) continue;
      const size = area(...points) + (points.length === 4 ? area(points[0],points[2],points[3]) : 0);
      expected.push({key, f, points, size, actual:0});
    }
  }
  return {expected, crosses};
}
function checkLining(f, spec) {
  const {model, bytes} = f, source = model.parts[4];
  const {expected, crosses} = referenceLining(source, spec);
  assert.equal(crosses.length, {sparse:2, wide:4, attached:12, short:12, separate:12}[spec.lining]);
  const result = M.groupModel(model, spec), saved = JSON.stringify(result.grouping);
  const {bindings, grouping} = result;
  const owners = new Map(grouping.groups.flatMap(g => g.ids.map(id => [id,g.key])));
  const lining = m => m.parts.filter(p => p.primitiveIndex === source.primitiveIndex);
  const fixed = lining(result.model).filter(p => bindings[p.id] === 'chassis');
  assert.equal(fixed.reduce((sum,p) => sum + p.triangles, 0), 0, 'stationary triangles across door opening');
  audit(f, spec, result);
  const cuts = grouping.cuts.find(c => c.id === source.id)?.liners || [];
  assert.deepEqual(cuts.map(c => c[0]).sort((a,b) => a-b), crosses);
  for (const part of lining(result.model)) {
    const key = owners.get(part.id);
    assert.match(key, /^door_[lr][fr]$/);
    const driver = spec.rightHandDrive ? 'r' : 'l';
    assert.equal(bindings[part.id], (key[5] === driver ? 'door_dside_' : 'door_pside_') + key[6]);
    for (let j = 0; j < part.indices.length; j += 3) {
      const tri = [0,1,2].map(k => readVertex(part, part.indices[j+k]));
      const row = expected.find(r => r.key === key && tri.every(v => r.points.some(p => close(v.pos,p.pos))));
      assert.ok(row, 'triangle crosses divider or is on the wrong door: ' + key);
      const size = area(...tri);
      assert.ok(size > 1e-9, 'degenerate triangle at divider');
      row.actual += size;
      for (const v of tri) {
        const p = row.points.find(p => close(v.pos,p.pos));
        assert.ok(close(v.uv, p.uv), 'interpolated UV on face ' + row.f);
        assert.ok(close(v.n, p.n), 'interpolated unit normal on face ' + row.f);
      }
    }
  }
  for (const r of expected)
    assert.ok(Math.abs(r.actual - r.size) < 2e-6, 'missing or duplicated area: ' + r.key + ' face ' + r.f);
  // Simulate opening a saved project twice against a fresh source, without
  // rerunning detection or relying on a previously mutated model.
  const fresh = M.parse(bytes), record = JSON.parse(saved);
  for (let i = 0; i < 2; i++) {
    const replay = M.restoreGroups(fresh, [], record);
    assert.deepEqual(lining(replay), lining(result.model));
    assert.equal(replay.triangles, replay.parts.reduce((sum,p) => sum + p.indices.length/3, 0));
    const maps = m => lining(m).map(p => [p._sourceVertices, p._mix]);
    assert.deepEqual(maps(replay), maps(result.model));
    assert.equal(JSON.stringify(record), saved);
  }
  assert.deepEqual(fresh.parts[4], source);
}

for (const spec of [
  {lining:'attached', front:'+Z', cabin:'sedan'},
  {lining:'attached', front:'+X', cabin:'suv', scale:1.7, slope:.06, rightHandDrive:true},
  {lining:'wide', front:'+Z', cabin:'sedan'},
  {lining:'separate', front:'+Z', cabin:'sedan'},
  {lining:'sparse', front:'+Z', cabin:'suv'},
  // 1.66 m long. Legacy pairing assigned both boards and both rear main
  // windows to just the front doors and left every exterior skin behind.
  {lining:'short', front:'+Z', cabin:'sedan'}
]) test('continuous inner panel follows both doors: ' + spec.lining + ' ' + spec.front,
  () => checkLining(fixture(spec), spec));

for (const lining of ['gap','inboard']) test('reject unproven inner panel: ' + lining, () => {
  const spec = {front:'+Z', cabin:'sedan', lining}, f = fixture(spec);
  const result = M.groupModel(f.model, spec);
  audit(f, spec, result);
  const p = f.model.parts[4], fixed = result.model.parts.filter(q => q.primitiveIndex === p.primitiveIndex);
  assert.ok(fixed.every(q => result.bindings[q.id] === 'chassis'));
  assert.equal(fixed.reduce((n,q) => n + q.triangles, 0), p.triangles);
  assert.ok(!result.grouping.cuts.some(c => c.id === p.id && c.liners?.length));
});
