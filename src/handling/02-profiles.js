// Versioned Phoenix profile adapter. Only private, template-equivalent rows can
// be changed. The game-wide factory data is reconstructed and verified first.
(() => {
  "use strict";
  const api = globalThis.VW.handling;
  const {view,bytes,requireThat,identifier,parse,encode,stockOf,baseCount,maxExtra} = api._catalog;
  const components = [
    // pool, record size, Phoenix donor byte offset within the verified pool
    [65,208,36816], [111,248,35712], [93,352,52096], [20,48,2880],
    [96,72,11088], [63,56,7392], [112,40,2800], [86,528,99792]
  ];
  const axle = [105,480,72480], profile = [79,72,385*72];
  const rows = [...components,axle,profile];
  // Limits are the tested range for this adapter, not limits on all vehicles.
  const fields = {
    fMass: [65,8,1660,1200,2100],
    fBrakeForce: [86,180,0.375,0.1875,0.75],
    fSteeringLock: [86,8,0.725,0.35,0.725],
    fEngineInertia: [93,24,0.165,0.165,1],
    fSuspensionRaise: [105,156,0.02,0,0.05]
  };
  const defaults = Object.freeze(Object.fromEntries(Object.entries(fields).map(([k,d])=>[k,d[2]])));
  function clean(values) {
    requireThat(values && typeof values==="object" && !Array.isArray(values), "操控参数格式错误。");
    const result = {};
    for (const [key,value] of Object.entries(values)) {
      requireThat(Object.hasOwn(fields,key), "未知的操控参数。");
      const [,,,min,max] = fields[key];
      requireThat(Number.isFinite(value) && value>=min && value<=max,
        key + " 必须在 " + min + " 到 " + max + " 之间。");
      result[key] = value;
    }
    return result;
  }
  const appendSpace = (src,n) => {
    const out = new Uint8Array(src.length+n);
    out.set(src);
    return out;
  };
  const address = (pool,offset) => BigInt(offset) * 1048576n + BigInt(pool);
  // Keep labels short without changing a single-precision value on the next save.
  function decimal(f,min,max) {
    if (Object.is(f,-0)) return -0;
    for (let precision=1;precision<=9;precision++) {
      const candidate = Number(f.toPrecision(precision));
      if (candidate>=min && candidate<=max && Math.fround(candidate)===f) return candidate;
    }
    return f;
  }
  function build(stock, cars) {
    const n = cars.length;
    requireThat(n > 0 && n <= maxExtra, "独立操控目录的数量超出当前支持范围。");
    const keySet = new Set();
    const original = view(stock.blocks[79]);
    for (let i=0;i<baseCount;i++) keySet.add(original.getUint32(i*72+8,true));
    const blocks = stock.blocks.slice();
    for (const [pool,size] of rows) blocks[pool] = appendSpace(blocks[pool],n*size);
    const count = baseCount + n, pointers = stock.blocks[7].length;
    const profilesAt = pointers + n*64;
    blocks[7] = appendSpace(stock.blocks[7],n*64+count*8);
    const refs = view(blocks[7]);
    blocks[7].set(stock.blocks[7].subarray(0,baseCount*8),profilesAt);
    blocks[62] = blocks[62].slice();
    const head = view(blocks[62]);
    head.setBigUint64(0,address(7,profilesAt),true);
    head.setUint16(8,count,true);
    head.setUint16(10,count,true);
    for (const [i,car] of cars.entries()) {
      requireThat(car.key && !keySet.has(car.key),"内部名与原车或其他独立操控记录冲突，请换一个名称。");
      keySet.add(car.key);
      const targets = {};
      for (const [pool,size,src] of rows) {
        const base = stock.blocks[pool];
        targets[pool] = base.length + i*size;
        blocks[pool].set(base.subarray(src,src+size),targets[pool]);
      }
      const target = view(blocks[79]);
      target.setUint32(targets[79]+8,car.key,true);
      target.setBigUint64(targets[79]+24,address(7,pointers+64*i),true);
      for (const [j,[pool]] of components.entries())
        refs.setBigUint64(pointers+i*64+j*8,address(pool,targets[pool]),true);
      refs.setBigUint64(profilesAt+(baseCount+i)*8,address(79,targets[79]),true);
      view(blocks[96]).setBigUint64(targets[96]+8,address(105,targets[105]),true);
      for (const [key,[pool,delta]] of Object.entries(fields)) {
        const v = view(blocks[pool]);
        v.setFloat32(targets[pool]+delta,car.values[key],true);
        if (pool===105) v.setFloat32(targets[pool]+delta+240,car.values[key],true);
      }
    }
    return encode({...stock,blocks});
  }

  function privateRows(catalog,stock) {
    const n = catalog.count - baseCount;
    requireThat(n > 0,"这是原厂操控表。请使用带有新增车型记录的 vehiclehandling.zmt。");
    for (const [pool,size] of rows)
      requireThat(catalog.blocks[pool].length===stock.blocks[pool].length+n*size,
        "独立操控条目长度异常或不属于当前模板。");
    const sizes = new Map(rows.map(([pool,size])=>[pool,size]));
    return Array.from({length:n},(_,i)=>{
      const key = view(catalog.blocks[79]).getUint32((baseCount+i)*72+8,true);
      const values = {};
      for (const [name,[pool,delta,,min,max]] of Object.entries(fields)) {
        const at = stock.blocks[pool].length + i*sizes.get(pool) + delta;
        const f = view(catalog.blocks[pool]).getFloat32(at,true);
        requireThat(Number.isFinite(f) && f>=Math.fround(min) && f<=Math.fround(max),
          "检测到超出此模板范围的 " + name + "。");
        values[name] = decimal(f,min,max);
      }
      return {key,values};
    });
  }
  async function verifiedCatalog(buffer) {
    const raw = bytes(buffer).slice();
    const catalog = parse(raw), stock = await stockOf(catalog);
    const cars = privateRows(catalog,stock);
    const proof = build(stock,cars);
    requireThat(proof.length===raw.length && proof.every((value,i)=>value===raw[i]),
      "目录包含不同的记录、共享引用或前后轴设置，当前 Phoenix 模板无法保证只改一辆车。");
    return {stock,cars,catalog};
  }
  async function verified(buffer,modelId) {
    const key = identifier(modelId);
    const result = await verifiedCatalog(buffer);
    const current = result.cars.find(row=>row.key===key);
    requireThat(current,"操控表没有该车型的独立记录，请核对内部名。");
    return {...result,current};
  }
  async function read(buffer,modelId) {
    const {cars,current} = await verified(buffer,modelId);
    return {values:current.values, modelId, profileCount:cars.length, source:"Phoenix"};
  }
  async function write(buffer,modelId,values) {
    const edits = clean(values);
    const {stock,cars,current} = await verified(buffer,modelId);
    Object.assign(current.values,edits);
    const result = build(stock,cars);
    await read(result,modelId);
    return result.buffer;
  }
  function checkPreserved(before,after) {
    const message = "追加后已有车辆的操控记录或引用发生变化，已停止输出。";
    requireThat(after.count===before.count+1,message);
    for (const [pool] of rows) {
      const next = after.blocks[pool];
      requireThat(before.blocks[pool].every((value,i)=>value===next[i]),message);
    }
    // Each new car inserts eight component pointers before the model list.
    // The existing list moves by 64 bytes, but its entries must remain identical.
    const refs = before.blocks[7], next = after.blocks[7];
    const list = refs.length-before.count*8;
    requireThat(refs.every((value,i)=>value===next[i<list ? i : i+64]),message);
  }
  async function append(buffer,modelId,values={}) {
    const key = identifier(modelId);
    const car = {key,values:{...defaults,...clean(values)}};
    const {stock,cars,catalog} = await verifiedCatalog(buffer);
    requireThat(!cars.some(row=>row.key===key),
      "当前车型编号已存在。修改该车请使用写回功能，新增其他车辆请更换内部名。");
    requireThat(cars.length<maxExtra,"操控表已含 256 辆新增车型，无法继续追加。");
    const result = build(stock,[...cars,car]);
    const checked = await verified(result,modelId);
    checkPreserved(catalog,checked.catalog);
    for (const [name,value] of Object.entries(car.values))
      requireThat(Object.is(Math.fround(value),Math.fround(checked.current.values[name])),
        "新增车型的操控参数回读不一致，已停止输出。");
    return result.buffer;
  }
  async function fromStock(raw,modelId,values) {
    const key = identifier(modelId);
    const car = {key,values:{...defaults,...clean(values)}};
    const bytes = build(parse(raw),[car]);
    await read(bytes,modelId);
    return bytes.buffer;
  }
  Object.assign(api,{defaults,read,write,append,_fromStock:fromStock});
})();
