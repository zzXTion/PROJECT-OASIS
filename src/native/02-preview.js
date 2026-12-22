// Static geometry view of one ZFT level. Colors distinguish material groups.
// Badge textures can be attached to the view separately after validating a
// package. The geometric GLB and the original ZFT remain untouched.
(() => {
  'use strict';
  const native = globalThis.VW.native;
  const {layout, indices, check, readUV} = native.fragment;
  const permutations = [[2,1,0], [1,2,0], [0,1,2]];

  function geometry(gpu, vb, turns) {
    const {off, n, fields} = vb;
    const float3 = fields[0].format===99;
    const order = float3 ? permutations[2] : permutations[gpu.getUint32(off + 108, true)];
    check(order, '未知的顶点方向。');
    const low = float3 ? [0,0,0] : [0,1,2].map(i => gpu.getFloat32(off + 96 + 4*i, true));
    const step = float3 ? [1,1,1] : [0,1,2].map(i => gpu.getFloat32(off + 112 + 4*i, true));
    const positions = new Float32Array(3*n);
    const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
    const normals = fields[2]?.format === 33 && fields[2].width === 4 ? new Float32Array(3*n) : null;
    for (let i = 0; i < n; i++) {
      const at = fields[0].offset + fields[0].width*i;
      const a = gpu.getUint32(at,true), b = gpu.getUint32(at+4,true);
      const q = float3 ? [gpu.getFloat32(at,true),gpu.getFloat32(at+4,true),gpu.getFloat32(at+8,true)] :
        [a >>> 8, (a & 255) + ((b & 65535) << 8), b >>> 16];
      // Only standalone previews request a wheel mount transform.
      const joint=fields[8],turn=turns&&joint?.width===2&&turns[gpu.getUint16(joint.offset+i*2,true)];
      // Native x,y,z → glTF x,z,-y. Keep right handed winding.
      for (let j=0; j < 3; j++) {
        const k = order[j === 0 ? 0 : 3-j];
        const value=low[k]+step[k]*q[k];
        const axis=j===0?0:3-j;
        const x=Math.fround((turn&&axis!==2?2*turn[axis]-value:value)*(j===2?-1:1));
        check(Number.isFinite(x) && Math.abs(x) < 10000, '顶点坐标超出车辆范围。');
        positions[3*i+j] = x;
        min[j] = Math.min(min[j],x);
        max[j] = Math.max(max[j],x);
      }
      if (normals) {
        const word = gpu.getUint32(fields[2].offset + i*4,true);
        let x = (word & 1023) / 511.5 - 1, y = ((word >>> 10) & 1023) / 511.5 - 1;
        const z = 1 - Math.abs(x) - Math.abs(y);
        x -= (x < 0 ? -1 : 1) * Math.max(-z,0);
        y -= (y < 0 ? -1 : 1) * Math.max(-z,0);
        const norm = 1/Math.hypot(x,y,z);
        if(turn){x=-x;y=-y;}
        normals[i*3] = x*norm;
        normals[i*3+1] = z*norm;
        normals[i*3+2] = -y*norm;
      }
    }
    return {positions, normals, min, max};
  }

  // Stale-source guard for round trips. This marker is never a substitute for
  // comparing every decoded position and every face index against the target.
  function sourceId(buffer) {
    const data = new Uint8Array(buffer);
    let sum = 2166136261;
    for (let i=0; i<data.length; i++) sum = Math.imul(sum ^ data[i],16777619);
    return data.length + '-' + (sum >>> 0).toString(16).padStart(8,'0');
  }

  function builder(buffer, level, template = null) {
    const doc = {
      asset:{version:'2.0',generator:'PROJECT OASIS / ZFT static preview'},
      extras:{vwFragment:{v:1,source:sourceId(buffer),level,template}},
      scene:0, scenes:[{name:'ZFT · 静态几何',nodes:[]}],
      accessors:[], bufferViews:[], meshes:[], nodes:[], materials:[]
    };
    const chunks = [];
    let bytes = 0;
    function append(data, type, extra = {}) {
      const index = doc.accessors.length;
      const vector = type !== 'SCALAR';
      const width = type === 'VEC3' ? 3 : type === 'VEC2' ? 2 : 1;
      const componentType = vector ? 5126 : data.BYTES_PER_ELEMENT === 2 ? 5123 : 5125;
      doc.bufferViews.push({buffer:0, byteOffset:bytes, byteLength:data.byteLength, target:vector ? 34962 : 34963});
      doc.accessors.push({bufferView:index, type, componentType, count:data.length/width, ...extra});
      chunks.push([bytes,new Uint8Array(data.buffer,data.byteOffset,data.byteLength)]);
      bytes += (data.byteLength + 3) & ~3;
      return index;
    }
    function add(gpu, draw, faces, name, partIndex, turns) {
      const {positions, normals, min, max} = geometry(gpu,draw.vb,turns);
      const attributes = {POSITION:append(positions,'VEC3',{min,max})};
      if (normals) attributes.NORMAL = append(normals,'VEC3');
      if (template) {
        attributes.TEXCOORD_0 = append(readUV(gpu, draw, template.channel),'VEC2');
      } else {
        if (draw.channels.includes(3)) attributes.TEXCOORD_0 = append(readUV(gpu,draw,3),'VEC2');
        if (draw.channels.includes(14)) attributes._VW_UV14 = append(readUV(gpu,draw,14),'VEC2');
      }
      const color = [
        [.55,.62,.67,1], [.12,.16,.20,1], [.25,.34,.42,1], [.46,.49,.52,1], [.20,.25,.28,1]
      ][draw.shader % 5];
      doc.materials.push({name:'材质 ' + draw.shader, doubleSided:true,
        pbrMetallicRoughness:{baseColorFactor:color, metallicFactor:.22, roughnessFactor:.6}});
      const indexData = faces.includes(65535) ? new Uint32Array(faces) : faces;
      const primitive = {attributes, indices:append(indexData,'SCALAR'), material:partIndex, mode:4};
      doc.meshes.push({name, primitives:[primitive]});
      doc.nodes.push({name, mesh:partIndex, extras:{nativeDraw:draw.index, nativeLevel:draw.level}});
      doc.scenes[0].nodes.push(partIndex);
    }
    function finish() {
      doc.buffers = [{byteLength:bytes}];
      const json = new TextEncoder().encode(JSON.stringify(doc));
      const size = (json.length+3) & ~3;
      const buffer = new ArrayBuffer(28 + size + bytes);
      const header = new DataView(buffer), out = new Uint8Array(buffer);
      [0x46546c67,2,buffer.byteLength,size,0x4e4f534a].forEach((v,i) => header.setUint32(4*i,v,true));
      out.set(json,20);
      out.fill(32,20+json.length,20+size);
      header.setUint32(20+size,bytes,true);
      header.setUint32(24+size,0x004e4942,true);
      for (const [off,data] of chunks) out.set(data,28+size+off);
      return buffer;
    }
    return {add,finish};
  }

  native.preview = function preview(buffer, {level=0,turns}={}) {
    const {gpu,levels} = layout(buffer);
    check(Number.isInteger(level) && levels[level], '该文件没有所选的精度层级。');
    const output = builder(buffer,level);
    const draws = [];
    let vertices = 0, triangles = 0, skipped = 0;
    for (const draw of levels[level]) {
      const faces = indices(gpu,draw);
      if (!faces.length) { skipped++; continue; }
      const {index, shader, channels} = draw;
      const name = '绘制 ' + index + ' · 材质 ' + shader;
      const partIndex = draws.length;
      output.add(gpu, draw, faces, name, partIndex,turns);
      draws.push({index,partIndex,name,channels,vertices:draw.vb.n,triangles:faces.length/3,shader});
      vertices += draw.vb.n;
      triangles += faces.length / 3;
    }
    check(draws.length, '当前精度层没有可见三角面。');
    const warnings = ['仅预览静态车身几何，各材质以示意色区分。原生贴图、独立轮组、骨骼与车损不在预览中。'];
    if (skipped) warnings.push('已略过 ' + skipped + ' 个空绘制组。');
    return {glb:output.finish(), draws, vertices, triangles, skipped, levels:levels.length, warnings};
  };
  native.uvTemplate = function uvTemplate(buffer, {draw,channel}) {
    const parsed = layout(buffer);
    const selected = parsed.draws[draw];
    check(Number.isInteger(draw) && selected?.channels?.includes(channel), '绘制组或 UV 通道不可用。');
    const faces = indices(parsed.gpu,selected);
    check(faces.length,'空绘制组不能导出纹理模板。');
    const output = builder(buffer,selected.level,{draw,channel});
    output.add(parsed.gpu,selected,faces,'绘制 ' + draw + ' · UV ' + channel,0);
    return output.finish();
  };
  native._preview = Object.freeze({geometry,sourceId});
})();
