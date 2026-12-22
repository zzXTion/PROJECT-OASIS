(() => {
  "use strict";
  const api = globalThis.VW.model;
  const {check, item} = api._io;
  // Compact row-major affine transform [R|t]. GLB stores matrices column-major.
  const identity = [1,0,0,0, 0,1,0,0, 0,0,1,0];
  function vector(v, size) {
    check(Array.isArray(v) && v.length === size && v.every(Number.isFinite), "节点坐标或旋转无效。");
    return v;
  }
  function local(node) {
    if (node.matrix) {
      const a = vector(node.matrix, 16);
      check(a[3] === 0 && a[7] === 0 && a[11] === 0 && a[15] === 1, "节点矩阵必须是仿射变换。");
      return [a[0],a[4],a[8],a[12],a[1],a[5],a[9],a[13],a[2],a[6],a[10],a[14]];
    }
    const [tx,ty,tz] = vector(node.translation ?? [0,0,0], 3);
    const [sx,sy,sz] = vector(node.scale ?? [1,1,1], 3);
    const [x,y,z,w] = vector(node.rotation ?? [0,0,0,1], 4);
    check(Math.abs(Math.hypot(x,y,z,w)-1) < 0.001, "旋转四元数长度无效。");
    return [
      (1-2*(y*y+z*z))*sx, 2*(x*y-w*z)*sy, 2*(x*z+w*y)*sz, tx,
      2*(x*y+w*z)*sx, (1-2*(x*x+z*z))*sy, 2*(y*z-w*x)*sz, ty,
      2*(x*z-w*y)*sx, 2*(y*z+w*x)*sy, (1-2*(x*x+y*y))*sz, tz
    ];
  }
  function compose(a,b) {
    const out = [];
    for (let i = 0; i < 12; i += 4) {
      for (let j = 0; j < 4; j++) {
        out.push(a[i]*b[j] + a[i+1]*b[4+j] + a[i+2]*b[8+j] + (j === 3 ? a[i+3] : 0));
      }
    }
    return out;
  }
  function basis(m) {
    const [a,b,c,,d,e,f,,g,h,i] = m;
    const adj = [e*i-f*h,c*h-b*i,b*f-c*e, f*g-d*i,a*i-c*g,c*d-a*f, d*h-e*g,b*g-a*h,a*e-b*d];
    const det = a*adj[0]+b*adj[3]+c*adj[6];
    check(Number.isFinite(det) && det !== 0, "节点缩放为零或矩阵不可逆，请检查模型比例。");
    return {inverse: adj.map(n => n/det), flipped: det < 0};
  }
  function walk(doc, visit) {
    let roots;
    if (doc.scenes?.length) roots = item(doc.scenes, doc.scene ?? 0, "场景").nodes || [];
    else {
      const children = new Set(doc.nodes.flatMap(n => n.children || []));
      roots = doc.nodes.map((_,i) => i).filter(i => !children.has(i));
    }
    const seen = new Set();
    function walkNode(n, parent, path) {
      check(!seen.has(n) && path.length < 256, "场景中有重复节点、循环引用或层级过深。");
      seen.add(n);
      const node = item(doc.nodes, n, "节点");
      const transform = compose(parent, local(node));
      if (node.mesh != null) {
        check(node.skin == null && !node.extensions?.EXT_mesh_gpu_instancing, "暂不支持蒙皮或 GPU 实例化，请导入静态模型。");
        visit(n, node, transform, basis(transform), path);
      }
      const childPath = path.concat(String(node.name ?? ""));
      for (const child of node.children || []) walkNode(child, transform, childPath);
    }
    for (const root of roots) walkNode(root, identity, []);
  }
  function emptyBounds() { return [Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity]; }
  function extend(out, b) {
    for (let i = 0; i < 3; i++) {
      out[i] = Math.min(out[i], b[i]);
      out[i+3] = Math.max(out[i+3], b[i+3]);
    }
  }
  function transformPositions(pos, matrix = identity) {
    const box = emptyBounds();
    for (let j = 0; j < pos.length; j += 3) {
      const x = pos[j], y = pos[j+1], z = pos[j+2];
      for (let k = 0; k < 3; k++) {
        const a = 4*k;
        pos[j+k] = matrix[a]*x+matrix[a+1]*y+matrix[a+2]*z+matrix[a+3];
        const v = pos[j+k];
        check(Number.isFinite(v), "变换后的坐标超出有效范围。");
        if (v < box[k]) box[k] = v;
        if (v > box[k+3]) box[k+3] = v;
      }
    }
    return box;
  }
  function triangleList(mode, input, count, flipped) {
    check([4,5,6].includes(mode), "当前支持三角形、三角条带与扇面，不支持点云和线段。");
    const src = input ?? Uint32Array.from({length: count}, (_,i) => i);
    check(src.length >= 3 && (mode !== 4 || src.length % 3 === 0), "三角面数量不完整。");
    for (let i = 0; i < src.length; i++) check(src[i] < count, "三角面引用了不存在的顶点。");
    let dst = src;
    if (mode !== 4) {
      dst = new Uint32Array((src.length - 2) * 3);
      for (let i = 0; i < src.length - 2; i++) {
        const odd = mode === 5 && i % 2;
        dst[i*3] = src[mode === 6 ? 0 : odd ? i+1 : i];
        dst[i*3+1] = src[odd ? i : i+1];
        dst[i*3+2] = src[i+2];
      }
    }
    if (flipped) for (let i = 0; i < dst.length; i += 3) {
      const t = dst[i+1]; dst[i+1] = dst[i+2]; dst[i+2] = t;
    }
    return dst;
  }
  function normals(source, pos, idx, inverse) {
    const out = source || new Float32Array(pos.length);
    check(out.length === pos.length, "法线和位置的顶点数不一致。");
    if (!source) {
      for (let i = 0; i < idx.length; i += 3) {
        const a = 3*idx[i], b = 3*idx[i+1], c = 3*idx[i+2];
        const bx = pos[b]-pos[a], by = pos[b+1]-pos[a+1], bz = pos[b+2]-pos[a+2];
        const cx = pos[c]-pos[a], cy = pos[c+1]-pos[a+1], cz = pos[c+2]-pos[a+2];
        const x = by*cz-bz*cy, y = bz*cx-bx*cz, z = bx*cy-by*cx;
        for (let k = 0; k < 3; k++) {
          const j = idx[i+k]*3;
          out[j] += x; out[j+1] += y; out[j+2] += z;
        }
      }
    }
    for (let j = 0; j < out.length; j += 3) {
      const a = out[j], b = out[j+1], c = out[j+2];
      const x = source ? inverse[0]*a+inverse[3]*b+inverse[6]*c : a;
      const y = source ? inverse[1]*a+inverse[4]*b+inverse[7]*c : b;
      const z = source ? inverse[2]*a+inverse[5]*b+inverse[8]*c : c;
      const length = Math.sqrt(x*x+y*y+z*z) || 1;
      out[j] = x/length; out[j+1] = y/length; out[j+2] = z/length;
    }
    return out;
  }
  api._space = {walk, emptyBounds, extend, transformPositions, triangleList, normals};
})();
