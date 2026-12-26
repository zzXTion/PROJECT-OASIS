// Connected components of a material primitive. A vertex may be duplicated at
// UV/normal seams. Equal positions give connectivity only, never shared edits.
(() => {
  "use strict";
  const M = globalThis.VW.model;
  const {check} = M._io;
  const maxParts = 30000, cache = new WeakMap();

  function topology(part) {
    const {vertices, positions, indices} = part;
    const parent = new Uint32Array(vertices);
    function find(i) {
      while (i !== parent[i]) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    }
    // Fixed-size hash buckets keep memory proportional to the vertex count
    // even when all positions are distinct. Verify equality on collisions.
    const slots = new Uint32Array(vertices), next = new Uint32Array(vertices);
    const bits = new Uint32Array(positions.buffer, positions.byteOffset, positions.length);
    const word = i => positions[i] === 0 ? 0 : bits[i];
    for (let i = 0; i < vertices; i++) {
      const j = 3*i;
      const hash = Math.imul(word(j), 73856093) ^ Math.imul(word(j+1), 19349663) ^ Math.imul(word(j+2), 83492791);
      const key = ((hash ^ (hash >>> 16)) >>> 0) % vertices;
      parent[i] = i;
      for (let ref = slots[key]; ref; ref = next[ref-1]) {
        const k = 3*(ref-1);
        if (positions[j] === positions[k] && positions[j+1] === positions[k+1] && positions[j+2] === positions[k+2]) {
          parent[i] = ref-1;
          break;
        }
      }
      if (parent[i] === i) {
        next[i] = slots[key];
        slots[key] = i+1;
      }
    }
    for (let i = 0; i < indices.length; i += 3) {
      const a = find(indices[i]);
      parent[find(indices[i+1])] = a;
      parent[find(indices[i+2])] = a;
    }
    // Assign IDs by the first source triangle, independent of vertex order,
    // orientation, part labels, and the order the user splits other parts.
    const groups = new Map(), used = new Uint8Array(vertices);
    for (let i = 0; i < indices.length; i++) {
      const v = indices[i], root = find(v);
      if (!groups.has(root)) {
        if (groups.size >= maxParts) return null;
        groups.set(root, {count:0, size:0});
      }
      const g = groups.get(root);
      g.count++;
      if (!used[v]) {used[v] = 1; g.size++;}
    }
    if (groups.size === 1) return [];
    for (const g of groups.values()) {
      g.vertices = new Uint32Array(g.size);
      g.indices = new Uint32Array(g.count);
      g.size = g.count = 0;
    }
    const remap = new Uint32Array(vertices);
    for (let v = 0; v < vertices; v++) if (used[v]) {
      const g = groups.get(find(v));
      remap[v] = g.size;
      g.vertices[g.size++] = v;
    }
    for (const v of indices) {
      const g = groups.get(find(v));
      g.indices[g.count++] = remap[v];
    }
    return [...groups.values()];
  }

  function island(part, group, index, id=part.id+'i'+index) {
    const {vertices, indices} = group;
    function compact(data, width) {
      if (!data) return null;
      const out = new Float32Array(vertices.length * width);
      for (let i = 0; i < vertices.length; i++) {
        for (let j = 0; j < width; j++) out[width*i+j] = data[width*vertices[i]+j];
      }
      return out;
    }
    const positions = compact(part.positions, 3);
    const uvs = new Map();
    function subset(uv) {
      if (!uvs.has(uv)) uvs.set(uv,compact(uv,2));
      return uvs.get(uv);
    }
    const textures = Object.fromEntries(Object.entries(part.textures||{}).map(([k,t])=>[k,{...t,uv:subset(t.uv)}]));
    const child = {...part, id, sourceId:part.sourceId||part.id, textures,
      bounds:M._space.transformPositions(positions), vertices:vertices.length, triangles:indices.length/3,
      positions, normals:compact(part.normals, 3), cabinVertexColor:compact(part.cabinVertexColor,4),
      uv:subset(part.uv), indices};
    Object.defineProperties(child, {
      _inverse:{value:part._inverse}, _flipped:{value:part._flipped}, _world:{value:part._world},
      _sourceVertices:{value:part._sourceVertices?vertices.map(v=>part._sourceVertices[v]):vertices}
    });
    if(part._mix?.size){
      const mix=new Map();
      for(let j=0;j<vertices.length;j++){
        const weights=part._mix.get(vertices[j]);
        if(weights)mix.set(j,weights);
      }
      if(mix.size)Object.defineProperty(child,'_mix',{value:mix});
    }
    return child;
  }
  function pieces(part) {
    if (!cache.has(part)) {
      const groups = topology(part);
      cache.set(part, groups && groups.map((g,i) => island(part, g, i)));
    }
    return cache.get(part);
  }
  function islandCandidates(model, front = "+Z") {
    const original = model._original || model;
    const axis = front.endsWith("Z") ? 0 : 2;
    const mid = (original.bounds[axis] + original.bounds[axis+3]) / 2;
    const ids = [];
    let count = original.parts.length;
    for (const p of original.parts) {
      if (p.role !== "车灯" && !(/seat|座椅/i.test(p.name) && !/belt|安全带/i.test(p.name))) continue;
      if (p.bounds[axis] >= mid || p.bounds[axis+3] <= mid) continue;
      const islands = pieces(p);
      // The centre plane only tests which side whole islands occupy. Nothing
      // clips a crossing face, even if the part name implies a left/right pair.
      if (islands && islands.length <= 256 && count + islands.length - 1 <= maxParts &&
          islands.some(x => x.bounds[axis+3] <= mid) && islands.some(x => x.bounds[axis] >= mid)) {
        ids.push(p.id);
        count += islands.length - 1;
      }
    }
    return ids;
  }
  function splitParts(model, ids = []) {
    const original = model._original || model;
    check(Array.isArray(ids), "分件拆分记录无效。");
    if (!ids.length) return original;
    const wanted = new Set(ids), parts = [];
    let count = original.parts.length, vertices = 0;
    for (const p of original.parts) {
      const islands = wanted.delete(p.id) ? pieces(p) : [];
      check(islands && (count += Math.max(0, islands.length-1)) <= maxParts, "拆分后超过 3 万个分件，请减少拆分。");
      if (islands.length) parts.push(...islands);
      else parts.push(p);
    }
    check(!wanted.size, "拆分记录与源模型不匹配，请重新选择源模型。");
    if (count === original.parts.length) return original;
    for (const p of parts) vertices += p.vertices;
    const result = {...original, parts, vertices};
    Object.defineProperties(result, {_original:{value:original}, _source:{value:original._source}});
    return result;
  }
  // A single pass over whole faces keeps every original UV and normal,
  // including duplicated vertices at a crease. Zero selects the remainder.
  function partitionFaces(part,labels,count) {
    const chunks=Array.from({length:count},()=>({vertices:[],indices:[],map:new Map()}));
    for(let i=0;i<part.indices.length;i++){
      const g=chunks[labels[Math.floor(i/3)]],v=part.indices[i];
      if(!g.map.has(v)){g.map.set(v,g.vertices.length);g.vertices.push(v)}
      g.indices.push(g.map.get(v));
    }
    return chunks.map(({vertices,indices},i)=>island(part,{
      vertices:Uint32Array.from(vertices),indices:Uint32Array.from(indices)
    },0,i?part.id+'g'+i:part.id));
  }
  Object.assign(M, {splitParts, islandCandidates, pieces,partitionFaces});
})();
