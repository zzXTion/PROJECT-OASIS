(() => {
  "use strict";
  const api = globalThis.VW.model;
  const {check, item} = api._io;
  api.roles = Object.freeze(["车身","车门","前盖","后盖","玻璃","后视镜","车灯","车标","车轮","车牌","内饰","底盘","其他"]);
  api.paintRoles=Object.freeze(["车身","车门","前盖","后盖","后视镜"]);
  api.isPaintable=(part,edit={})=>api.paintRoles.includes(edit.role||part.role) && !!(edit.paintable??part.paintable);
  const paintPattern = /carpaint|car_paint|bodypaint|body_paint|bodycolou?r|(?:^|_|[0-9])paint(?:_|$)|车漆|喷漆/i;
  // Material labels complement the visible part name. A lamp lens, a wing
  // mirror insert and a steering wheel should not become windows or tyres.
  const rules = [
    ["车标", /badge|emblem|logotype|logo|(?:^|_)shield(?:_|$)|车标|徽章|盾标/],
    ["车灯", /lightemissive|headlamp|taillamp|headlight|taillight|indicator|sidemarker|lightbulb|chmsl|ledlight|platelight|turn[ _-]?(?:signal|light)|blinker|(?:high|low|main)[ _-]?beam|(?:brake|stop|reverse|reversing|backup|day|fog)[ _-]?light|(?:^|[ _-])drl(?:$|[ _-])|lamp|lights?_|_light|前灯|尾灯|转向灯|车灯|刹车灯|大灯|灯罩|日行灯|倒车灯|远光|近光|(?:lens|glass)[lrc][ht]l/],
    ["后视镜", /mirror|后视镜|反光镜/],
    ["车牌", /platebracket|licen[cs]eplate|numberplate|plate(us|eu|uk|jpn)|车牌|牌照/],
    ["内饰", /steering|seat|interior|cockpit|cabin|dashboard|gauge|console|shifter|doorcard|方向盘|仪表|座椅|内饰|座舱|中控/],
    ["底盘", /chassis|suspension|controlarm|undercarriage|axle|底盘|悬挂|悬架/],
    ["车轮", /wheel|t[iy]re|(?:^|\W|_)rim(?:[lr][fr]|s|_|\W|$)|caliper|rotor|轮毂|轮胎|车轮|卡钳|刹车盘/],
    ["玻璃", /glass|gls_|window|windscreen|windshield|玻璃|车窗|风挡/],
    ["前盖", /hood|bonnet|引擎盖|机盖|前盖/],
    ["后盖", /trunk(?!bay)|bootlid|tailgate|decklid|后盖|尾盖|后备箱/],
    ["车身", /doorjamb|doorsill|门槛|门框/],
    ["车门", /door|车门|门板|门把/],
    ["车身", /body|bumper|roof|fender|spoiler|wing|grille|splitter|skirt|exterior|carpaint|车身|保险杠|车顶|翼子板|尾翼/]
  ];
  function suggest(name, material, parents, saved) {
    if (api.roles.includes(saved)) return {role: saved, reason: "来自先前保存的分件标注"};
    // Lamp lenses can be labelled as transparent glass, including fog and
    // daytime covers. An optical lens is never a roll-down side window.
    if(/^(?:lens|glass)[ _.-]?(?:[lrc][fhtd]l|fog|drl|headlight|taillight)|^(?:灯罩|灯具透镜)/i.test(name))
      return {role:"车灯",reason:"灯具透镜或灯罩"};
    const labels = [name, material, parents].map(s => s.toLowerCase().replace(/[ .-]/g,""));
    const sources = ["部件名称","材质名称","上级节点"];
    // The material is more specific when a logo or light shares a body mesh.
    for (const [role, regex] of rules.slice(0,2)) {
      if (regex.test(labels[1])) return {role, reason: "材质名称匹配" + role};
    }
    for (let i = 0; i < labels.length; i++) {
      const rule = rules.find(([,regex]) => regex.test(labels[i]));
      if (rule) return {role: rule[0], reason: sources[i] + "匹配" + rule[0]};
    }
    return {role: "其他", reason: "名称和材质没有明确指向，请点选确认"};
  }
  function colorHex(rgb) {
    return "#" + rgb.slice(0,3).map(x => {
      const s = x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1/2.4) - 0.055;
      return Math.round(Math.max(0,Math.min(1,s)) * 255).toString(16).padStart(2,"0");
    }).join("");
  }
  function linearColor(hex) {
    return [1,3,5].map(i => {
      const s = parseInt(hex.slice(i, i+2), 16) / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
  }
  function transformUV(uv, t) {
    const [x,y] = t.offset ?? [0,0], [sx,sy] = t.scale ?? [1,1];
    const sin = Math.sin(t.rotation ?? 0), cos = Math.cos(t.rotation ?? 0);
    check([x,y,sx,sy,sin,cos].every(Number.isFinite), "贴图变换参数无效。");
    for (let i = 0; i < uv.length; i += 2) {
      const a = uv[i]*sx, b = uv[i+1]*sy;
      uv[i] = x+a*cos-b*sin;
      uv[i+1] = y+a*sin+b*cos;
    }
  }
  function details(doc, prim, name, parents, read, vertexCount, warnings) {
    const mat = prim.material == null ? {} : item(doc.materials, prim.material, "材质");
    const material = mat.name || (prim.material == null ? "默认材质" : "材质 " + (prim.material+1));
    const pbr = mat.pbrMetallicRoughness || {};
    const factor = pbr.baseColorFactor ?? [1,1,1,1];
    check(Array.isArray(factor) && factor.length === 4 && factor.every(Number.isFinite), "材质底色无效。");
    // A relief badge may use a plain alpha mask for its base color. The
    // artwork lives in its normal and roughness maps, each with its own UV.
    const textures = {}, coordinates = new Map();
    function coords(ref) {
      const t = ref?.extensions?.KHR_texture_transform;
      const channel = t?.texCoord ?? ref?.texCoord ?? 0;
      const accessor = prim.attributes["TEXCOORD_" + channel];
      if (accessor == null) return null;
      const key = JSON.stringify([accessor,t?.offset,t?.scale,t?.rotation]);
      if (!coordinates.has(key)) {
        const value = read(accessor,"VEC2");
        check(value.length === vertexCount*2, "纹理坐标数与位置顶点数不一致。");
        if (t) transformUV(value,t);
        coordinates.set(key,value);
      }
      return coordinates.get(key);
    }
    function map(slot, ref, label) {
      if (!ref) return;
      const tex = item(doc.textures, ref.index, label);
      const imageIndex = tex.source ?? tex.extensions?.EXT_texture_webp?.source ?? null;
      if (imageIndex == null) {
        warnings.add("部分材质没有可供预览的"+label+"，已保留原始贴图设置。");
        return;
      }
      item(doc.images, imageIndex, "图片");
      const sampler = tex.sampler == null ? {} : item(doc.samplers,tex.sampler,"贴图采样器");
      const uv = coords(ref), scale = slot==="normal" ? ref.scale ?? 1 : 1;
      check(Number.isFinite(scale),"法线强度无效。");
      if (!uv) warnings.add("部分"+label+"缺少指定的 UV，预览中已跳过该贴图。");
      textures[slot] = {imageIndex, uv, wrapS:sampler.wrapS??10497, wrapT:sampler.wrapT??10497, scale};
    }
    map("base",pbr.baseColorTexture,"主色贴图");
    map("emission",mat.emissiveTexture,"发光贴图");
    map("normal",mat.normalTexture,"法线贴图");
    map("mr",pbr.metallicRoughnessTexture,"金属与粗糙度贴图");
    const uv = coords(pbr.baseColorTexture), imageIndex = textures.base?.imageIndex ?? null;
    const info = suggest(name, String(material), parents, prim.extras?.vwRole);
    return {
      ...info, material: String(material), materialIndex: prim.material ?? null,
      paintable: typeof prim.extras?.vwPaintable==="boolean" ? prim.extras.vwPaintable : paintPattern.test(material) || paintPattern.test(prim.extras?.parent || ""),
      color: colorHex(factor), alpha: factor[3], alphaMode: mat.alphaMode ?? "OPAQUE",
      alphaCutoff: mat.alphaCutoff ?? 0.5, doubleSided: !!mat.doubleSided,
      metalness: pbr.metallicFactor ?? 1, roughness: pbr.roughnessFactor ?? 1,
      uv, imageIndex, textures
    };
  }
  api._materials = {details, linearColor};
})();
