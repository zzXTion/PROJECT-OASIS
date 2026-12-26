// Parse exactly one supplied log, resetting evidence at each new process.
(() => {
  "use strict";
  const vise = globalThis.VW.vise;
  const start = /vise_core bootstrap started|^\[[\d:.]+\] ViceHook \d+\.\d+[.\d]* .+\) in /i;
  function latest(text) {
    let sessions = 0, rows = [];
    for (const line of text.split(/\r?\n/)) {
      if (start.test(line)) { sessions++; rows = []; }
      rows.push(line);
    }
    return {sessions,rows};
  }

  // Do not add repeated requests for the same bytes together.
  function coverage(ranges) {
    let end = 0;
    for (const [lo,hi] of ranges.sort((a,b)=>a[0]-b[0])) {
      if (lo > end) break;
      end = Math.max(end, hi);
    }
    return end;
  }

  // The badge directory names one of the three model tiers, in key order.
  // Texture mounts can precede that declaration in the same session.
  function textureDirectory(rows, models) {
    let pair, ready = false, first = Infinity;
    for (const [i,row] of rows.entries()) {
      if (row.length > 8192) continue;
      if (/\[vw-badges\] stage=disabled\b/i.test(row)) return;
      if (/\[vw-badges\] stage=ready\b/i.test(row)) {
        if (ready || pair) return;
        ready=true;
        continue;
      }
      const entry = row.match(/\[vw-badges\] stage=directory model=([a-z0-9_]+) diffuse=([a-f0-9]{16}) normal=([a-f0-9]{16})(?:\s|$)/i);
      if (!entry || !models.has(entry[1].toLowerCase())) continue;
      const keys = entry.slice(2).map(k=>k.toLowerCase());
      if (keys[0] === keys[1] || pair && pair.some((k,i)=>k!==keys[i])) return;
      pair = keys;
      if (ready && first===Infinity) first=i;
    }
    if (pair) return {first, textures:new Map(pair.map(k=>[k,{ranges:[],size:0}]))};
  }

  function logs({route,id,text}) {
    const checks = [];
    const add = (level,title,detail) => checks.push({level,title,detail});
    if (!vise.validId(id) || !vise.validRoute(route) || typeof text !== "string" ||
        !text.trim() || text.length > 12 * 1024 * 1024) {
      add("error","无法分析日志","请确认车型和路线，并选择一个会话的文本日志，最长 12 Mi 个字符。");
      return {checks,ok:false};
    }
    const {sessions,rows} = latest(text);
    if (!sessions) add("warn","没有会话起点","当前片段仅供参考。请使用同一局的完整 vise.log 或 ViceHook.log，不要拼接多个文件。");
    if (sessions > 1) add("info","仅分析最后一次启动","识别到 " + sessions + " 次启动，前面的记录不计入本次结果。");
    const targets = vise.required(route,id).slice(0,3);
    const mounted = new Set(), bound = new Set(), skipped = new Set();
    const isAddon = route === "addon";
    const identity = new RegExp("(?:^|[^a-z0-9_])" + id + "(?![a-z0-9_])", "i");
    const registry = new RegExp("(?:^|[^a-z0-9_])" + id + " registered(?: as vehicle)?(?:[ ,.]|$)","i");
    const absent = new RegExp("(?:^|[^a-z0-9_])" + id + " missing from native registry","i");
    const spawn = new RegExp("Spawned(?: & entered)? (?:[a-z0-9_'-]+ )*" + id + "(?:[.! ]|$)","i");
    let version, build, registration, generated = 0, entered = 0, repairs = 0;
    let textureFailure = false;
    const models = new Set(targets.map(file=>file.slice(0,-4)));
    const {first,textures} = textureDirectory(rows,models)||{}, expanded = new Set();
    for (const [i,row] of rows.entries()) {
      if (row.length > 8192) continue;
      const ver = row.match(/vise_core bootstrap started; version=([\d.]+)/i);
      const game = row.match(/(?:matched target image: build='|Xbox Series )([\d.]+)/i);
      if (ver) version = ver[1];
      if (game) build = game[1];
      const stream = row.match(/\[stream:([a-z_]+)\]\s+(?:.+[\\/])?([a-z0-9_]+\.zft)(?=\s|$)/i);
      if (stream && targets.includes(stream[2].toLowerCase())) {
        const [,event,file] = stream;
        if (event === "bound") bound.add(file.toLowerCase());
        if (event === (isAddon ? "registered_addon" : "intercepted_at_mount")) mounted.add(file.toLowerCase());
        if (/failed|skipped|rejected/.test(event)) skipped.add(file.toLowerCase());
      }
      if (identity.test(row)) {
        if (absent.test(row)) registration = false;
        else if (registry.test(row)) registration = true;
        if (spawn.test(row)) {
          generated++;
          if (/spawned & entered/i.test(row)) entered++;
        }
      }
      if (/ViceMenu: Vehicle repaired/.test(row)) repairs++;
      const dep = row.match(/\[vw-badges\] stage=(expanded|mismatch) model=([a-z0-9_]+) .*?\bexpanded=(\d+) mismatches=(\d+)(?:\s|$)/i);
      if (dep && models.has(dep[2].toLowerCase())) {
        if (dep[1].toLowerCase()==="mismatch" || +dep[4]) textureFailure = true;
        else if (i>first && +dep[3]) expanded.add(dep[2].toLowerCase());
      }
      if (!textures) continue;
      const read = row.match(/\[vise-textures\]\s+read ([A-F0-9]{16}): bytes (\d+)-(\d+) of its data/i);
      const info = row.match(/\[vise-textures\]\s+adding ([A-F0-9]{16}) \(texture \d+\) from (?:VI-Workshop[\\/])?([A-F0-9]{16})\.dgtex: (\d+) bytes/i);
      if (info) {
        const item = textures.get(info[1].toLowerCase());
        if (item) {
          item.ranges.length=0;
          // A badge atlas is one 2048² RGBA8 image, without the DGTX header.
          item.size=info[1].toLowerCase()===info[2].toLowerCase() && +info[3]===2048*2048*4 ? +info[3] : 0;
        }
      }
      if (read) {
        const item = textures.get(read[1].toLowerCase());
        if (item && +read[2] < +read[3] && +read[3] <= item.size)
          item.ranges.push([+read[2],+read[3]]);
      }
    }
    if (version || build) checks.push(vise.versionCheck(version,build));
    if (skipped.size) add("error","流式模型未被接受","请检查 " + [...skipped].join("、") + " 的版本和文件冲突。");
    const found = mounted.size > 0 || bound.size > 0;
    if (found) {
      const missing = targets.filter(file=>!mounted.has(file));
      add(missing.length ? "warn" : "pass", isAddon ? "新增模型资源登记" : "替换模型挂载",
        mounted.size + "/3 档有记录。" + (missing.length ? "缺少 " + missing.join("、") + " 的完成记录。" : "") +
        (isAddon ? "资源登记不代表车型已注册。" : "请在游戏内核实各档外观。"));
    } else add("info","未见该车的模型挂载记录","如需核对三档文件，请选择本局的 vise.log。缺少记录不能证明挂载失败。");
    if (isAddon) {
      if (registration === false) add("error","未通过车型注册","检查整批启动清单、车型冲突和启动器版本。修改后重启，刷新菜单无法重新注册。");
      else if (registration) add("pass","车型注册有明确记录","仍需生成车辆并驾驶。");
      else add("info","没有车型注册结论","请在新增车辆菜单选择检查注册，不能只看车型列表。");
    }
    if (generated) add("pass","车型生成记录",id + " 共 " + generated + " 次，其中 " + entered + " 次明确记录直接入座。请另测步行上下车和驾驶。");
    else add("info","未见明确的车型生成记录","请核对车型内部名和游戏内实际结果。");
    if (repairs) add("info","维修记录","本局有 " + repairs + " 次菜单维修，车辆归属和零件显示情况需人工确认。");
    if (textureFailure) add("error","贴图依赖不符","检查各档材质和贴图目录，再单独生成该车。");
    if (textures) {
      const complete = [...textures.values()].filter(t=>t.size && coverage(t.ranges) === t.size).length;
      add(complete === 2 && expanded.size === 3 && !textureFailure ? "pass" : "warn","独立贴图",
        complete + "/2 张有完整读取记录，" + expanded.size + "/3 档有依赖展开记录。缓存可能减少读取。请目测图案、颜色和位置。");
    }
    return {checks,ok:!checks.some(c=>c.level==="error"),sessions,version,build,
      mounted:[...mounted],registration,generated,entered,repairs};
  }
  vise.logs = logs;
})();
