// Offline adapter for the VISE v0.9.0 vehicle-addons.md package contract.
// Lookup keys are binary resource identifiers. They are not file checksums.
(() => {
  "use strict";
  const vise = ((globalThis.VW ||= {}).vise ||= {});
  const validId = id => typeof id === "string" && /^[a-z0-9_]{1,48}$/.test(id);
  const validRoute = route => route === "replace" || route === "addon";
  const bytes = new TextEncoder();
  const uint64 = n => BigInt.asUintN(64, n);
  const rotate = (n, bits) => uint64((n << bits) | (n >> (64n - bits)));
  function mix(n) {
    n = uint64(n);
    for (const k of [0xff51afd7ed558ccdn, 0xc4ceb9fe1a85ec53n])
      n = uint64((n ^ (n >> 33n)) * k);
    return n ^ (n >> 33n);
  }

  // Resource names are case insensitive but geometry identifiers use exact bytes.
  function hashId(name) {
    if (typeof name !== "string" || !/^[A-Za-z0-9_]{1,80}$/.test(name))
      throw new Error("请填写英文、数字和下划线组成的资源名。");
    return hashBytes(bytes.encode(name.toLowerCase()));
  }
  // MurmurHash3 x64_128, lower 64 bits, seed 0.
  function hashBytes(data) {
    if (!(data instanceof Uint8Array)) throw new TypeError("资源编号需要 Uint8Array。");
    const view = new DataView(data.buffer,data.byteOffset,data.byteLength);
    const a = 0x87c37b91114253d5n, b = 0x4cf5ad432745937fn;
    let x = 0n, y = 0n;
    let i = 0;
    for (; i + 16 <= data.length; i += 16) {
      x ^= uint64(rotate(uint64(view.getBigUint64(i, true) * a), 31n) * b);
      x = uint64((rotate(x, 27n) + y) * 5n + 0x52dce729n);
      y ^= uint64(rotate(uint64(view.getBigUint64(i + 8, true) * b), 33n) * a);
      y = uint64((rotate(y, 31n) + x) * 5n + 0x38495ab5n);
    }
    if (i < data.length) {
      const tail = new DataView(new ArrayBuffer(16));
      new Uint8Array(tail.buffer).set(data.subarray(i));
      x ^= uint64(rotate(uint64(tail.getBigUint64(0, true) * a), 31n) * b);
      y ^= uint64(rotate(uint64(tail.getBigUint64(8, true) * b), 33n) * a);
    }
    x ^= BigInt(data.length);
    y ^= BigInt(data.length);
    return uint64(mix(x + y) + mix(x + 2n * y)).toString(16).padStart(16, "0");
  }
  function metaKey(name) {
    let h = 0;
    for (const c of name) {
      h = Math.imul(h + c.charCodeAt(0), 1025);
      h ^= h >>> 6;
    }
    h = Math.imul(h, 9);
    return (Math.imul(h ^ (h >>> 11), 32769) >>> 0).toString(16).padStart(8, "0");
  }

  function required(route, id) {
    if (!validId(id) || !validRoute(route)) return [];
    const files = ["", "_mid", "_hi"].map(suffix => id + suffix + ".zft");
    if (route === "addon") files.push(id + "_vehicleinfostr.zmt");
    return files;
  }
  function resourceList(id, includeHandling = false) {
    const names = required("addon", id);
    if (!names.length) throw new Error("请输入有效的车型内部名。");
    if (includeHandling) names.push(id + "_handlinginfo.zmt");
    return names.map(file => {
      const stem = file.slice(0, -4);
      const key = file.endsWith(".zft") ? hashId(stem) : metaKey(stem);
      if (/^0+$/.test(key)) throw new Error("资源编号被保留，请更改车型内部名。");
      return file + "\t" + key + "\n";
    }).join("");
  }
  function indexLine(id, displayName) {
    if (!validId(id)) throw new Error("内部名限 1–48 个小写英文字母、数字或下划线。");
    if (typeof displayName !== "string" || !displayName.trim() ||
        /[\x00-\x1f\x7f]/.test(displayName) || bytes.encode(displayName).length > 400)
      throw new Error("请输入不超过 400 个 UTF-8 字节的显示名，不含制表符、换行或控制字符。");
    return id + "\t" + hashId(id) + "\t" + displayName;
  }
  function readIndex(text) {
    const byId = new Map(), bad = [];
    let duplicate = 0, overflow = 0;
    const checks = [];
    const lines = String(text ?? "").split("\n");
    for (const [i, line] of lines.entries()) {
      const row = line.replace(/\r+$/, "");
      if (!row) continue;
      const [id, hash, name] = row.split("\t");
      try {
        if (indexLine(id, name) !== row) throw new Error();
      } catch {
        bad.push(i + 1);
        continue;
      }
      if (byId.has(id)) duplicate++;
      else if (byId.size === 256) { overflow++; continue; }
      byId.set(id, { id, hash, name });
    }
    if (bad.length) checks.push({ level:"error", title:"菜单索引格式或编号错误",
      detail:"请检查第 " + bad.slice(0, 8).join("、") + " 行等共 " + bad.length + " 行的内部名、16 位小写编号和显示名。" });
    if (duplicate) checks.push({ level:"warn", title:"菜单中有重复车型",
      detail:duplicate + " 行覆盖了同名车型。导出前确认要保留的版本。" });
    if (overflow) checks.push({ level:"error", title:"超出菜单容量",
      detail:"VISE 只保留 256 个不同内部名，另有 " + overflow + " 行被忽略。" });
    const rows = Array.from(byId.values());
    if (rows.length) checks.push({level:"pass",title:"可识别的菜单车型", detail:rows.length + " 辆。仅说明索引可读取，仍需在重启后验证注册。"});
    else if (!bad.length) checks.push({level:"info",title:"菜单索引为空",detail:"没有新增车型条目。"});
    return {rows,checks,ok:checks.every(c=>c.level!=="error")};
  }

  Object.assign(vise, { validId, validRoute, hashId, hashBytes, metaKey, required, indexLine, readIndex, resourceList });
})();
