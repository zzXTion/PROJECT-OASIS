// Reader for loose, uncompressed RSC8 vehicle fragments, layout 0x1f62.
// A mesh is located through the drawable's LOD lists, not a byte-pattern scan.
// CPU and GPU channel descriptors must agree before we expose a writable UV.
(() => {
  'use strict';
  const workshop = globalThis.VW ||= {};
  const native = workshop.native ||= {};
  const CPU = 0x50000000, GPU = 0x60000000;
  const PAINT_FAMILY = new Set([0x4aa38282, 0x476ac73a]);
  const CPU_CHANNELS = {0:0, 2:4, 11:9, 6:16, 8:20, 1:24, 12:25, 13:26, 3:28, 4:29, 14:30, 15:31, 17:33};
  function check(test, why) {
    if (!test) throw new Error('ZFT · ' + why);
  }
  function layout(buffer) {
    check(buffer instanceof ArrayBuffer && buffer.byteLength >= 32, '请选择完整的原生模型文件。');
    check(buffer.byteLength <= 128 * 1024 * 1024, '单份文件超过 128 MiB。');
    const source = new DataView(buffer);
    check(source.getUint32(0, true) === 0x38435352 && source.getUint32(4, true) === 0x1f62,
          '只支持未压缩的 RSC8 车辆模型（版本 0x1F62）。');
    const cflag = source.getUint32(8, true), gflag = source.getUint32(12, true);
    const cpuSize = cflag & ~15, gpuSize = gflag & ~15;
    check((cflag & 15) === 6 && (gflag & 15) === 2 && cpuSize >= 128 && gpuSize >= 128 &&
          16 + cpuSize + gpuSize === buffer.byteLength, '模型版本、数据长度或分段不匹配。');
    const cpu = new DataView(buffer, 16, cpuSize);
    const gpu = new DataView(buffer, 16 + cpuSize, gpuSize);
    const c16 = at => cpu.getUint16(at, true);
    const c32 = at => cpu.getUint32(at, true);
    const g32 = at => gpu.getUint32(at, true);
    function ptr(at, length, isGPU = false) {
      const off = c32(at) - (isGPU ? GPU : CPU);
      check(c32(at + 4) === 0 && off >= 0 && off % (isGPU ? 16 : 8) === 0 &&
            length > 0 && off + length <= (isGPU ? gpuSize : cpuSize),
            '模型引用超出范围或对齐错误，未读取该版本。');
      return off;
    }
    function count(at, max, label) {
      const value = c16(at);
      check(value > 0 && value <= max && c16(at + 2) === value, label + '数量异常。');
      return value;
    }
    const regions = [];
    function storage(addr, minSize) {
      const size = 4 * c32(addr - 16);
      check(size >= minSize, '网格缓冲过短。');
      const off = ptr(addr, size, true);
      regions.push([off, off + size]);
      return {off, size};
    }
    function vertices(mesh) {
      const vb = ptr(mesh + 8, 80);
      const {off, size} = storage(vb + 24, 128);
      const mirror = ptr(vb + 64, 320);
      const n = c32(mirror + 312) >>> 10;
      const float3=g32(off)===0x3063;
      check(n >= 3 && n <= 65536 && (g32(off) === 0x4042 || float3), '不支持此顶点布局。');
      const fields = {};
      const spans = [];
      for (let ch = 0; ch < 23; ch++) {
        const word = g32(off + ch * 4);
        if (!word) continue;
        const slot = CPU_CHANNELS[ch];
        check(slot !== undefined, '发现未经验证的顶点通道 ' + ch + '。');
        const start = 2 * (word >>> 8);
        const width = cpu.getUint8(mirror + 208 + slot);
        check(start >= (float3?96:128) && c32(mirror + 4 * slot) === start &&
              [1,2,4,8,12,16].includes(width) && start + n * width <= size,
              'CPU 与 GPU 顶点通道记录不一致。');
        fields[ch] = {offset: off + start, width, format: word & 255};
        spans.push([start, start + n * width]);
      }
      spans.sort((a,b) => a[0] - b[0]);
      // Untextured float3 auxiliary draws. Only the two observed declarations
      // are accepted. They are not suitable as material or UV donors.
      if(float3) {
        const match=(ch,width,format,type)=>fields[ch]?.width===width &&
          fields[ch].format===format && cpu.getUint8(mirror+260+CPU_CHANNELS[ch])===type;
        check(match(0,12,99,6) && match(17,8,66,16) && (!fields[8]||match(8,1,0,62)) &&
          Object.keys(fields).length===(fields[8]?3:2) &&
          (c32(mirror+312)&1023)===(fields[8]?85:81),'浮点顶点声明与原生布局不符。');
      }
      check(fields[0].width === (float3?12:8) && spans.every(([start],i) => !i || start >= spans[i-1][1]),
            '顶点通道重叠或位置格式不支持。');
      return {off, n, fields};
    }
    function triangles(mesh) {
      const meta = ptr(mesh + 64, 16);
      const ib = ptr(meta, 32);
      const {off, size} = storage(ib + 24, 12);
      const clusters = g32(off) & 131071;
      const faces = g32(off + 4), refs = g32(off + 8);
      // +12 carries face bit 16 and +15 carries reference bit 16. Both
      // must match the independent GPU counters on large meshes, too.
      const packed = c32(meta+12);
      if(g32(off)&0x40000000)
        check(12+18*clusters+4*faces+2*refs<=size,'网格分块关节表超出索引缓冲。');
      const cpuFaces = c16(meta+10) | ((packed&1)<<16);
      const cpuRefs = (packed>>>8)&0x1ffff;
      check(clusters > 0 && clusters <= 2048 && clusters <= faces && faces <= clusters * 128 &&
            refs > 0 && refs <= clusters * 128 && 12 + 16*clusters + 4*faces + 2*refs <= size &&
            c16(meta+8) === clusters && cpuFaces === faces && cpuRefs === refs,
            '索引缓冲与绘制记录不匹配。');
      return {off, clusters, faces, refs};
    }
    const root = ptr(24, 112);
    const shaderGroup = ptr(root + 16, 32);
    const shaderCount = count(shaderGroup + 24, 2048, '着色器');
    const shaders = ptr(shaderGroup + 16, shaderCount * 8);
    const draws = [], levels = [];
    let totalVertices = 0, totalFaces = 0;
    for (let slot = 0; slot < 4; slot++) {
      const address = root + 80 + slot * 8;
      if (!c32(address) && !c32(address + 4)) continue;
      const lod = ptr(address, 16);
      const groups = count(lod + 8, 128, '模型组');
      const groupTable = ptr(lod, 8 * groups);
      const level = [];
      for (let i = 0; i < groups; i++) {
        const group = ptr(groupTable + 8 * i, 64);
        const n = count(group + 16, 1024, '绘制组');
        const meshes = ptr(group + 8, n * 8);
        const ids = ptr(group + 32, n * 2);
        for (let j = 0; j < n; j++) {
          const index = draws.length;
          const mesh = ptr(meshes + 8 * j, 80);
          const shader = c16(ids + 2 * j);
          check(shader < shaderCount, '着色器编号不存在。');
          const effect = c32(ptr(shaders + 8*shader, 8));
          const vb = vertices(mesh), ib = triangles(mesh);
          totalVertices += vb.n;
          totalFaces += ib.faces;
          check(index < 2048 && totalVertices <= 1800000 && totalFaces <= 2400000,
                '网格数量超过内置预览预算。');
          const channels = [];
          for (const channel of [3, 14]) {
            const field = vb.fields[channel];
            if (!field || (channel === 14 && !PAINT_FAMILY.has(effect))) continue;
            if ((field.format === 40 && field.width === 4) ||
                (field.format === 66 && field.width === 8)) channels.push(channel);
          }
          const draw = {index, shader, effect, channels, vb, ib, level:levels.length};
          draws.push(draw);
          level.push(draw);
        }
      }
      levels.push(level);
    }
    check(draws.length, '未找到有效绘制组。');
    regions.sort((a,b) => a[0] - b[0]);
    check(regions.every(([start],i) => !i || start >= regions[i-1][1]), '多个绘制组引用重叠的缓冲区。');
    return {buffer, gpu, draws, levels};
  }

  function indices(gpu, draw) {
    const {off, clusters, faces, refs} = draw.ib;
    const head = off + 12, tris = head + 16 * clusters, vertices = tris + faces * 4;
    const result = new Uint16Array(faces * 3);
    let n = 0;
    for (let i = 0; i < clusters; i++) {
      const a = gpu.getUint32(head+16*i,true), b = gpu.getUint32(head+16*i+4,true);
      const vcount = (a & 127)+1, tcount = ((a >>> 7) & 127)+1;
      const firstV = (b & 65535) + ((a & 16384) << 2);
      const firstT = (b >>> 16) + ((a & 32768) << 1);
      check(firstV + vcount <= refs && firstT + tcount <= faces, '局部网格索引超出范围。');
      for (let j = firstT; j < firstT + tcount; j++) {
        const word = gpu.getUint32(tris + 4*j, true);
        check((word >>> 21) === i, '三角面归属错误。');
        for (let k = 0; k < 3; k++) {
          const local = (word >>> (7*k)) & 127;
          check(local < vcount, '三角面局部索引无效。');
          const id = gpu.getUint16(vertices + 2*(firstV+local), true);
          check(id < draw.vb.n, '全局顶点索引无效。');
          result[n+k] = id;
        }
        // Native buffers may contain intentional degenerate padding.
        if (result[n] !== result[n+1] && result[n+1] !== result[n+2] && result[n+2] !== result[n]) n += 3;
      }
    }
    return result.subarray(0,n);
  }

  function readUV(gpu, draw, channel) {
    check(draw && draw.channels.includes(channel), '此绘制组未开放所选纹理坐标。');
    return decodeUV(gpu,draw,channel);
  }
  // Read-only proof of the normal atlas. Do not expose channel 4 as a UV
  // editing target: it is independent of a manual color-channel correction.
  function readBadgeNormals(gpu,draw){
    const f=draw.vb.fields[4];
    check(f&&(f.format===40&&f.width===4||f.format===66&&f.width===8),'车标法线坐标格式无效。');
    return decodeUV(gpu,draw,4);
  }
  function decodeUV(gpu,draw,channel){
    const {offset,width} = draw.vb.fields[channel];
    const result = new Float32Array(2 * draw.vb.n);
    for (let i = 0; i < result.length; i++) {
      const at = offset + i * width/2;
      const value = width === 4 ? gpu.getInt16(at,true)/8192 : gpu.getFloat32(at,true);
      check(Number.isFinite(value), '纹理坐标无效。');
      result[i] = value;
    }
    return result;
  }
  native.fragment = Object.freeze({layout, indices, readUV, readBadgeNormals, check});
})();
