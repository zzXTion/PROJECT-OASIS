// GLB container and typed accessor I/O. All offsets below are relative to the
// start of a view, including when the input is a sliced Windows/Node buffer.
(() => {
  "use strict";
  const app = globalThis.VW ||= {};
  const api = app.model ||= {};
  const MAGIC = 0x46546c67, JSON_TYPE = 0x4e4f534a, BIN_TYPE = 0x004e4942;
  const align = n => Math.ceil(n / 4) * 4;
  function check(ok, message) {
    if (!ok) throw new Error(message);
  }
  function item(list, index, label) {
    check(Array.isArray(list) && Number.isInteger(index) && index >= 0 && list[index],
      label + "引用无效（" + index + "）。");
    return list[index];
  }
  function read(source) {
    const file = source instanceof ArrayBuffer ? new Uint8Array(source) :
      ArrayBuffer.isView(source) ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength) : null;
    check(file && file.length >= 20, "文件不完整，请选择二进制 GLB 模型。");
    const header = new DataView(file.buffer, file.byteOffset, file.length);
    const u32 = i => header.getUint32(i, true);
    check(u32(0) === MAGIC && u32(4) === 2, "仅支持二进制 GLB 2.0，请选择 .glb 文件。");
    check(u32(8) === file.length, "GLB 标注长度和实际文件不符。");
    const jsonSize = u32(12), end = 20 + jsonSize;
    check(u32(16) === JSON_TYPE && jsonSize % 4 === 0 && end + 8 <= file.length,
      "GLB 缺少有效的 JSON 或内嵌数据块。");
    let doc;
    try { doc = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(file.subarray(20, end))); }
    catch { throw new Error("GLB 的 JSON 数据无法读取，检查文件是否损坏。"); }
    check(doc?.asset?.version === "2.0", "模型没有有效的 glTF 2.0 版本信息。");
    const size = u32(end);
    check(u32(end + 4) === BIN_TYPE && size % 4 === 0 && end + 8 + size === file.length,
      "需要仅含 JSON 和单个 BIN 数据块的 GLB。");
    const buffer = doc.buffers?.[0];
    check(doc.buffers?.length === 1 && buffer && !("uri" in buffer) && Number.isInteger(buffer.byteLength)
      && buffer.byteLength > 0 && align(buffer.byteLength) === size, "请将所有网格数据嵌入同一个 GLB。");
    const binary = file.subarray(end + 8, end + 8 + buffer.byteLength);
    for (const view of doc.bufferViews || []) {
      const offset = view.byteOffset ?? 0;
      check(view.buffer === 0 && Number.isInteger(offset) && offset >= 0 && Number.isInteger(view.byteLength)
        && view.byteLength > 0 && offset + view.byteLength <= binary.byteLength,
        "GLB 数据区越界或不完整。");
    }
    return {doc, binary, file};
  }
  function write(doc, blocks, maxBytes = 0xffffffff) {
    const size = blocks.reduce((n, b) => n + align(b.byteLength), 0);
    const json = new TextEncoder().encode(JSON.stringify(doc));
    const end = 20 + align(json.length);
    check(end + 8 + size <= 0xffffffff, "模型超过 GLB 文件长度上限。");
    check(end + 8 + size <= maxBytes, "模型上限 210 MiB。");
    const out = new Uint8Array(end + 8 + size);
    const header = new DataView(out.buffer);
    for (const [i, value] of [MAGIC, 2, out.length, end - 20, JSON_TYPE].entries()) header.setUint32(i * 4, value, true);
    out.set(json, 20);
    out.fill(32, 20 + json.length, end);
    header.setUint32(end, size, true);
    header.setUint32(end + 4, BIN_TYPE, true);
    let offset = end + 8;
    for (const bytes of blocks) {
      out.set(bytes, offset);
      offset += align(bytes.byteLength);
    }
    return out.buffer;
  }
  const formats = {
    5120: ["getInt8", 1, 127], 5121: ["getUint8", 1, 255],
    5122: ["getInt16", 2, 32767], 5123: ["getUint16", 2, 65535],
    5125: ["getUint32", 4, 4294967295], 5126: ["getFloat32", 4, 1]
  };
  const widths = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4};
  const arrays = {5120:Int8Array,5121:Uint8Array,5122:Int16Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array};
  function accessorReader(doc, binary) {
    const data = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
    // Validate byte ranges before allocations, including sparse payloads.
    function input(ref, count, width, type, norm) {
      const view = item(doc.bufferViews, ref.bufferView, "缓冲区");
      const [get, bytes, max] = formats[type];
      const stride = view.byteStride ?? bytes * width, offset = ref.byteOffset ?? 0;
      check(Number.isInteger(stride) && stride >= bytes * width && stride <= 252 && stride % bytes === 0
        && Number.isInteger(offset) && offset >= 0 && (count - 1) * stride + offset + bytes * width <= view.byteLength,
        "顶点或索引数据范围不正确。");
      const start = (view.byteOffset || 0) + offset;
      return function copy(i, dest, targetIndex) {
        const base = start + i * stride;
        for (let j = 0; j < width; j++) {
          const x = data[get](base + j * bytes, true);
          check(Number.isFinite(x), "顶点数据包含非有限值。");
          dest[targetIndex * width + j] = norm ? Math.max(-1, x / max) : x;
        }
      };
    }
    return function accessor(index, type, indices = false, raw = false) {
      const a = item(doc.accessors, index, "网格数据");
      const width = widths[type], count = a.count;
      check(a.type === type && Number.isInteger(a.componentType) && formats[a.componentType]
        && Number.isInteger(count) && count > 0 && count * width <= 24_000_000, "不支持此顶点格式或数据量过大。");
      if (indices) check([5121,5123,5125].includes(a.componentType) && !a.normalized, "无效的三角面索引类型。");
      const normalized = !raw && a.normalized;
      const base = a.bufferView == null ? null : input(a, count, width, a.componentType, normalized);
      const ArrayType = indices ? Uint32Array : raw ? arrays[a.componentType] : Float32Array;
      const output = new ArrayType(count * width);
      if (base) for (let i = 0; i < count; i++) base(i, output, i);
      if (a.sparse) {
        const s = a.sparse;
        check(Number.isInteger(s.count) && s.count > 0 && s.count <= count &&
          [5121,5123,5125].includes(s.indices?.componentType) && s.values, "无效的稀疏顶点表。");
        const readIndex = input(s.indices, s.count, 1, s.indices.componentType, false);
        const readValue = input(s.values, s.count, width, a.componentType, normalized);
        const row = [0];
        let last = -1;
        for (let i = 0; i < s.count; i++) {
          readIndex(i, row, 0);
          check(row[0] > last && row[0] < count, "稀疏顶点表索引无效。");
          readValue(i, output, row[0]);
          last = row[0];
        }
      }
      return output;
    };
  }
  // One namespaced internal interface. The renderer and project store only
  // depend on the public functions attached by the remaining modules.
  api._io = {read, write, accessorReader, item, check, align, widths};
})();
