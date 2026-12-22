// Turn a selection of source triangles into a self-contained GLB primitive.
// Keep secondary UVs, normalized colours, tangents and other raw attributes
// even if the preview only needs the primary UV channel.
(() => {
  "use strict";
  const V = globalThis.VW, M = V.model;
  const {check, align, widths} = M._io;

  function append(doc, blocks, values, spec, target) {
    const width = widths[spec.type], count = values.length / width;
    const size = width * values.BYTES_PER_ELEMENT, stride = align(size);
    const byteOffset = align(doc.buffers[0].byteLength);
    const view = {buffer:0, byteOffset, byteLength:count*stride, target};
    let bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
    if (size !== stride) {
      view.byteStride = stride;
      const padded = new Uint8Array(view.byteLength);
      for (let i = 0; i < count; i++) padded.set(bytes.subarray(i*size, (i+1)*size), i*stride);
      bytes = padded;
    }
    const accessor = {bufferView:doc.bufferViews.push(view)-1, count, type:spec.type, componentType:spec.componentType};
    if (spec.normalized) accessor.normalized = true;
    if (spec.name) accessor.name = spec.name;
    if (spec.extras != null) accessor.extras = spec.extras;
    if (spec.min || spec.max) {
      const min = Array(width).fill(Infinity), max = Array(width).fill(-Infinity);
      for (let i = 0; i < values.length; i++) {
        const a = i % width, n = values[i];
        min[a] = Math.min(min[a], n);
        max[a] = Math.max(max[a], n);
      }
      check(min.every(Number.isFinite) && max.every(Number.isFinite), "导出坐标超出有效范围。");
      accessor.min = min;
      accessor.max = max;
    }
    blocks.push(bytes);
    doc.buffers[0].byteLength = byteOffset + bytes.byteLength;
    return doc.accessors.push(accessor)-1;
  }

  function movePositions(local, part, edit) {
    const inv = part._inverse, [dx,dy,dz] = edit.offset || [0,0,0], p = part.positions;
    const rotated = edit.tilt?.degrees ? V.members.rotate(p.slice(), edit.tilt) : p;
    for (let j = 0; j < local.length; j += 3) {
      const x = (rotated[j]-p[j])+dx, y = (rotated[j+1]-p[j+1])+dy, z = (rotated[j+2]-p[j+2])+dz;
      for (let i = 0; i < 3; i++) local[j+i] += inv[3*i]*x + inv[3*i+1]*y + inv[3*i+2]*z;
    }
  }

  // A non-uniform node scale must act differently on vectors and normals.
  function tiltDirections(local, part, tilt, normal) {
    const m = part._world, inv = part._inverse, width = normal ? 3 : 4;
    const world = normal ? part.normals.slice() : new Float32Array(part.positions.length);
    if (!normal) for (let j = 0, k = 0; j < world.length; j += 3, k += 4) {
      for (let i = 0; i < 3; i++) world[j+i] = m[4*i]*local[k] + m[4*i+1]*local[k+1] + m[4*i+2]*local[k+2];
    }
    V.members.rotate(world, tilt, true);
    for (let j = 0, k = 0; j < world.length; j += 3, k += width) {
      const x = world[j], y = world[j+1], z = world[j+2];
      for (let i = 0; i < 3; i++) {
        local[k+i] = normal ? m[i]*x + m[i+4]*y + m[i+8]*z : inv[3*i]*x + inv[3*i+1]*y + inv[3*i+2]*z;
      }
      const len = Math.hypot(local[k], local[k+1], local[k+2]) || 1;
      for (let i = 0; i < 3; i++) local[k+i] /= len;
    }
  }

  M._writeGeometry = (prim, part, edit, doc, blocks, read, cache) => {
    const vertices = part._sourceVertices;
    if (!vertices && !edit.tilt?.degrees && !edit.offset?.some(Boolean)) return;
    const attrs = {...prim.attributes};
    const sourceCount = doc.accessors[attrs.POSITION].count;
    for (const [name,id] of Object.entries(attrs)) {
      const position = name === "POSITION";
      const turn = edit.tilt?.degrees && (name === "NORMAL" || name === "TANGENT");
      if (!position && !turn && !vertices) continue;
      const spec = doc.accessors[id], width = widths[spec?.type];
      check(width && spec.count === sourceCount, "无法保留顶点数据 " + name + "，请检查分件。");
      if (!cache.has(id)) cache.set(id, read(id, spec.type, false, true));
      const data = cache.get(id);
      const local = new data.constructor(part.vertices * width);
      if (!vertices) local.set(data);
      else for (let i = 0; i < vertices.length; i++) {
        for (let j = 0; j < width; j++) local[i*width+j] = data[vertices[i]*width+j];
      }
      for (const [i,mix] of part._mix || []) {
        for (let j=0;j<width;j++) {
          const value=mix.reduce((sum,[v,w])=>sum+w*data[v*width+j],0);
          local[i*width+j]=spec.componentType===5126?value:Math.round(value);
        }
        if (name==="NORMAL"||name==="TANGENT") {
          const k=i*width,n=Math.hypot(local[k],local[k+1],local[k+2])||1;
          for(let j=0;j<3;j++) local[k+j]/=n;
          if(name==="TANGENT")local[k+3]=local[k+3]<0?-1:1;
        }
      }
      if (position) movePositions(local, part, edit);
      if (turn) {
        check(spec.componentType === 5126 && width === (name === "NORMAL" ? 3 : 4), "请使用浮点法线与切线。");
        tiltDirections(local, part, edit.tilt, name === "NORMAL");
      }
      attrs[name] = append(doc, blocks, local, position ? {...spec,min:true} : spec, 34962);
    }
    prim.attributes = attrs;
    if (vertices) {
      const indices = part.indices.slice();
      // The editor uses world space winding. Reapplying the node transform
      // on import must only reverse the local triangles once.
      if (part._flipped) for (let i = 0; i < indices.length; i += 3) {
        const b = indices[i+1]; indices[i+1] = indices[i+2]; indices[i+2] = b;
      }
      prim.mode = 4;
      prim.indices = append(doc, blocks, indices, {componentType:5125, type:"SCALAR"}, 34963);
    }
    if (prim.extensions?.KHR_draco_mesh_compression) {
      prim.extensions = {...prim.extensions};
      delete prim.extensions.KHR_draco_mesh_compression;
    }
  };
})();
