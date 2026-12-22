// Single-vehicle package preflight. Does not write to the host or invoke any file.
(() => {
  "use strict";
  const vise = globalThis.VW.vise;

  async function utf8(file) {
    if (file.size > 2 * 1024 * 1024) throw new Error("配置文件超过 2 MiB，未读取。");
    const data = await file.arrayBuffer();
    return new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(data);
  }

  function validateList(id, handling, text) {
    const expected = new Set(vise.resourceList(id, handling).trimEnd().split("\n"));
    const lines = text.replace(/\r?\n$/, "").split(/\r?\n/);
    for (const [index, row] of lines.entries()) {
      const key = row.match(/^([a-z0-9_]+\.z(?:ft|mt))[ \t]+([0-9a-f]+)$/);
      if (!key || !expected.delete(key[1] + "\t" + key[2]))
        throw new Error("第 " + (index + 1) + " 行存在多余资源、重复项或错误编号。此处仅核对单车的启动清单。");
    }
    if (expected.size) throw new Error("缺少 " + Array.from(expected, line=>line.split("\t")[0]).join("、") + "。");
  }

  function versionCheck(version, build) {
    const supported = version === "0.9.0" && build === "1.0.2.1";
    return {
      level:supported ? "pass" : (version && version!=="0.9.0") || (build && build!=="1.0.2.1") ? "error" : "info",
      title:"运行版本",
      detail:"VISE " + (version || "未识别") + " · 游戏 " + (build || "未识别") +
        (supported ? "。仍需核实启动器和插件支持。" : "。本版对照 VISE 0.9.0 与游戏 1.0.2.1，其他组合尚未验证。")
    };
  }

  async function inspect({route, id, donor, files = []}) {
    const checks = [], resources = [], entries = new Map();
    const add = (level,title,detail) => checks.push({level,title,detail});
    const finish = () => ({
      checks, resources, ok: !checks.some(check => check.level === "error")
    });
    const expected = vise.required(route,id);
    if (!expected.length) {
      add("error","项目身份无效","请选择替换或新增，填写 1–48 个小写英文字母、数字或下划线组成的内部名。");
      return finish();
    }
    const addon = route === "addon", handling = id + "_handlinginfo.zmt";
    if (addon && vise.reservedId(id))
      add("error","新增车型身份冲突","内部名占用原车、精度档或系统保留名称。请另选新名字，保留原车。");
    if (!addon && !vise.isStockId(id))
      add("error","未知的替换目标","未在 1.0.2.1 的 327 个原车槽位中找到该名称。请使用原车内部名。");
    const accepted = new Set(expected);
    const lamps = globalThis.VW.compiler?.lamps, lampId=addon?donor:id, lampFile = lampId&&lamps?.filename?.(lampId);
    if (addon) accepted.add(handling);
    const ignored = [], extra = [], repeated = [], unsafe = [];
    for (const file of Array.from(files)) {
      const name = file.name;
      if (typeof name !== "string" || /[\\/:\x00-\x1f]/.test(name) ||
          /\.(exe|dll|asi|com|scr|ps1|bat|cmd|lua|luau|vbs|js|lnk)$/i.test(name)) {
        unsafe.push(name); continue;
      }
      if (entries.has(name)) { repeated.push(name); continue; }
      entries.set(name,file);
      if (accepted.has(name) || name===lampFile || globalThis.VW.badges?.extra?.(name) || name === "vise-bundle.json" ||
          (addon && ["addons.tsv","resources.tsv"].includes(name))) continue;
      if (/\.z[a-z0-9]{2}$/i.test(name)) extra.push(name);
      else ignored.push(name);
    }
    const preview = names => names.slice(0,4).join("、") + (names.length > 4 ? " 等 " + names.length + " 项" : "");
    if (unsafe.length) add("error","包含程序或非标准路径","只选择本车的资源及检查清单，不要混入插件和脚本。未读取 " + preview(unsafe));
    if (repeated.length) add("error","重名文件","请只选一个版本，移除重复的 " + preview(repeated));
    if (extra.length) add("error","超出单车资源范围",preview(extra) +
      (addon ? "。VISE 标准启动清单只接受同车的规定资源。自定义扩展包请用对应适配器，不要改名冒充。"
             : "。请选择同一车型的三个模型文件，其他替换项需另行检查。"));
    if (ignored.length) add("warn","附加文件未检查",preview(ignored) + "。本次仅检查原生车辆文件和已支持的清单，GLB 源模型需另行编译。");
    const missing = expected.filter(name=>!entries.has(name));
    if (missing.length) add("error","缺少 " + missing.length + " 个必要文件",preview(missing) + "。可以先检查已选择的单档模型。");
    else add("pass","必要文件齐全",expected.join("、"));

    let skeletonKey = null, mismatched = false;
    for (const name of accepted) {
      if (!entries.has(name)) continue;
      try {
        const {skeletonKey:key,...result} = await vise.probeResource(entries.get(name));
        resources.push({...result,file:name});
        if (key) {
          if (skeletonKey !== null && skeletonKey !== key) mismatched = true;
          skeletonKey = key;
          if (result.conflicts) {
            add("error",name + " · 骨骼编号错位",
              result.count + " 根骨骼中有 " + result.conflicts + " 处错位。" +
              result.collisions.join("") + "请返回装配环节核对父级、绘制和车损引用。");
          } else {
            add("pass",name + " · 内部身份相符",
              result.count + " 根骨骼，" + result.levels + " 个绘制层，" + result.draws + " 组绘制。已核对文件头、内部名称和骨骼范围。");
          }
        } else if (result.bindingId) {
          add("pass",name + " · 独立操控绑定相符",
            "已核对 " + result.bindingId + " 的操控编号 " + result.bindingKey + " 和模板。五项数值需在完整操控表中另行检查。");
        } else add("pass",name + " · 资源封装","车辆定义保留 "+result.donor+" 的原车关联，车型编号相符。");
      } catch (error) {
        add("error",name + " · 资源检查失败", error instanceof RangeError ? "模型数据被截断，无法读取完整结构。" : error.message);
      }
    }
    if (mismatched) add("error","跨档骨架不一致","检查各精度档的骨骼名称、编号和父级，避免切换距离后活动件错位。");
    if(addon){
      const actual=resources.find(r=>r.donor)?.donor;
      if(donor&&actual&&donor!==actual)add('error','参考车不匹配','工程选择了 '+donor+'，车辆定义来自 '+actual+'。');
      if(actual&&actual!=='phoenix'&&entries.has(handling))
        add('error','独立操控绑定不适用','当前参考车沿用原车操控，请移除 Phoenix 独立绑定。');
      if(actual&&skeletonKey&&!mismatched)try{
        await vise.checkAddonRig(actual,skeletonKey);
        add('pass','底车关联已核对','模型通过 '+actual+' 的骨架与挂点组合校验。');
      }catch(e){add('error','新增模型和定义不匹配',e.message)}
    }
    if(globalThis.VW.badges?.validate)try{
      if(await globalThis.VW.badges.validate(id,[...entries.values()]))add("pass","车标资源已核对","彩色、法线图集与三档模型依赖一致。实际加载和显色需要试车。");
    }catch(e){add("error","车标资源检查失败",e.message)}
    if(lampFile&&entries.has(lampFile))try{
      const count=await lamps.inspect(entries.get(lampFile),lampId,entries,id);
      add("pass","游戏灯点与灯面一致",addon?'独立灯点已封装，安装时仅写入新增车型。':count+" 组灯点已核对。原车目录内其他记录未变，同目录灯光包无法同时启用。");
    }catch(e){add("error","灯点表与灯面检查失败",e.message)}

    const read = async (name, validate) => {
      if (!entries.has(name)) return;
      try { validate(await utf8(entries.get(name))); }
      catch (error) { add("error",name + " · 清单检查失败",error.message); }
    };
    if (addon) {
      await read("addons.tsv",text=>{
        const index = vise.readIndex(text);
        checks.push(...index.checks);
        if (!index.rows.some(row=>row.id===id)) add("error","菜单没有当前车型","请确认添加的是 " + id + "，并检查菜单索引中的车型编号。");
      });
      await read("resources.tsv",text=>{
        validateList(id,entries.has(handling),text);
        add("pass","启动清单与文件名相符","已逐项核对本车资源名及编号。");
      });
      const absent = ["addons.tsv","resources.tsv"].filter(name=>!entries.has(name));
      if (absent.length) add("warn","部分清单未核验","未提供 " + absent.join("、") + "。本次只检查已选文件。");
    }
    await read("vise-bundle.json",text=>{
      const bundle = JSON.parse(text);
      checks.push(versionCheck(bundle.version,bundle.target_build));
      if (bundle.platform !== "windows-x64") add("error","平台不匹配","此流程只验证 Windows x64 版。");
    });
    add("info","预检范围", (addon ? "还需在本机准备启动资源并排查原车冲突，重启后检查注册、生成和驾驶。"
      : "还需检查目标槽位冲突、独立贴图和原车恢复，在游戏内核实外观。") + "本次没有安装或改写文件。");
    return finish();
  }
  Object.assign(vise,{ inspect, versionCheck });
})();
