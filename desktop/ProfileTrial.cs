using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using JsonMap = System.Collections.Generic.Dictionary<string,object>;

namespace Workshop {
    // A choice is applied once, while idle. Launch never re-imports progress or clears a cache.
    internal static partial class Profile {
        static bool TrialGameRunning() {
            return new [] {"vodka","larp","vesper","victory","game_scarlett_master"}.Any(n=>Active(n,null));
        }
        static bool TrialBusy() { return TrialGameRunning() || Active("vodka-launcher",null); }
        static bool GarageBusy(string root,bool checkHost=true) {
            return GarageStream.IsDirect(root) ? GarageStream.Running(checkHost?root:"") : TrialBusy();
        }

        // The Roma 75 launcher uses this single graphics option. A custom identity
        // alone is insufficient to assume the same option for other launchers.
        static bool RomaBindings(Report source,string identity) {
            return source!=null && source.launcherVersion=="0.7.7" && Has(source.pair.runner,"native75.json")
                && identity=="f4dd597908ba5cd0526b9bb7a14ed066";
        }

        // The launcher's paths may only point at the original workshop subdirectories
        // or a new workshop slot in the very same runner. No shared / external paths.
        static bool SlotPath(string runner,string path,string kind) {
            return runner!="" && path!="" && Local(path)!="" && Same.Equals(Path.GetDirectoryName(path),runner)
                && (Same.Equals(Path.GetFileName(path),kind) ||
                    (Regex.IsMatch(Path.GetFileName(path),"^"+kind+"-[a-f0-9]{12}$") && Directory.Exists(path)));
        }
        static string PreviousSlot(Report trial,JsonMap meta,string kind) {
            if(trial==null)return "";
            string root=trial.pair.runner;
            string leaf=Get(meta,"previous_"+kind);
            if(leaf=="" || leaf!=Path.GetFileName(leaf))return "";
            string path=Join(root,leaf);
            return SlotPath(root,path,kind) && Directory.Exists(path) &&
                !Same.Equals(path,kind=="data"?trial.data:trial.cache) ? path : "";
        }
        sealed class Trial {
            public string token=Guid.NewGuid().ToString("N"),id,previousData,previousCache,sourceFiles,targetFiles;
            public Report source,target,garage;
            public string garageFiles;
            public bool hasWarm,hasSave,packages,link,needD3D,garageSkipped;
            public string config;
        }
        static Trial Offered;

        // Only progress can cross builds. Keep the runner, preference and warm-cache
        // source bound to the selected installation, including on first setup.
        static bool GarageHasSaves(string path,string game) {
            try {
                var paths=Child(ReadMap(Join(path,Config)),"paths");
                if(!Same.Equals(Local(Get(paths,"gameDir")),game))return false;
                var data=DataPath(paths,path,"data");
                return SlotPath(path,data,"data") && Directory.Exists(Join(data,@"7952987A\saves"));
            } catch(SystemException) { return false; } // An unreadable sibling is not a candidate.
        }
        static void FindGarageProgress(string home,Report selected,Trial t) {
            var saved=Saved(home);
            var garages=Children(Join(home,"drives"))
                .Where(path=>path.EndsWith(".vi",StringComparison.OrdinalIgnoreCase) &&
                    (t.target==null || !Same.Equals(path,t.target.pair.runner)) && Has(path,"workshop-profile.json")
                    && GarageHasSaves(path,selected.pair.game))
                .Select(path=>Scan(selected.pair.game,path))
                .Where(g=>g.ready && g.isolated && !g.locked && g.save!=DateTime.MinValue &&
                    !Same.Equals(g.data,selected.data) && (t.target==null || !Same.Equals(g.data,t.target.data)))
                .OrderByDescending(g=>g.save).ThenByDescending(g=>g.pair.Equal(saved))
                .ThenBy(g=>g.pair.runner,Same);
            foreach(var candidate in garages) {
                try {
                    t.garageFiles=SaveInventory(candidate.data);
                    Require(t.garageFiles!="" && LatestSave(candidate.data)==candidate.save,"存档清单已改变，未切换目录，请重新检测。");
                    t.garage=candidate;
                    return;
                } catch(SystemException) {
                    // One uncopyable save must not hide a valid older source or trigger a silent fresh start.
                    t.garageSkipped=true;
                }
            }
        }

        // A player can have a perfectly usable VODKA profile without VISE or
        // a portable marker. It can supply local runtime files and player
        // data for isolation. OriginalRunner remains the stricter source for mods.
        static bool ImportSource(Report d) {
            return d!=null && !d.isolated && d.compatible && d.matched && d.launcherCompatible;
        }
        static bool SameBuild(Report a,Report b) {
            return a!=null && b!=null && (a.launcherCompatible||a.canBootstrap) && (b.launcherCompatible||b.canBootstrap) &&
                a.launcherVersion==b.launcherVersion && a.runtimeVersion==b.runtimeVersion;
        }
        static void RecordImport(JsonMap meta,Report source) {
            meta["importRunner"]=source.pair.runner;
            meta["importConfig"]=ConfigPath(source.pair.runner);
            meta["originalData"]=source.data;
            meta["originalCache"]=source.cache;
        }
        static bool Separate(Report trial,Report source) {
            var root=trial.pair.runner+"\\";
            return !Same.Equals(trial.pair.runner,source.pair.runner) &&
                new[]{source.pair.runner,source.data,source.cache,ConfigPath(source.pair.runner)}
                    .All(p=>!(p+"\\").StartsWith(root,StringComparison.OrdinalIgnoreCase));
        }
        static Report PreferenceSource(string home,Report d) {
            var meta=ReadMap(Join(d.pair.runner,"workshop-profile.json"));
            string path=Local(Get(meta,"importRunner"));
            if(path=="") {
                path=OriginalRunner(home,d);
                var original=path==""?null:Scan(d.pair.game,path);
                return SameBuild(d,original)?original:null;
            }
            var source=Scan(d.pair.game,path);
            return ImportSource(source) && SameBuild(d,source) && Separate(d,source) && Same.Equals(Get(meta,"importConfig"),ConfigPath(path)) &&
                Same.Equals(Get(meta,"originalData"),source.data) && Same.Equals(Get(meta,"originalCache"),source.cache) ? source : null;
        }
        static Trial DescribeTrial(string home, Report selected,Report link=null) {
            var d=Scan(selected.pair.game,selected.pair.runner);
            Require(!selected.requiresSelection && selected.initialConfig==d.initialConfig,"试车配置已变更，请重新检测。");
            var t=new Trial{id=selected.id,packages=Setup.CanPrepare(d)};
            Require((d.ready && d.portable) || t.packages,"请选择同一环境的启动器和 VISE。");
            if(d.isolated) {
                Require(!d.locked && Same.Equals(Path.GetDirectoryName(d.pair.runner),Join(home,"drives"))
                    && d.pair.runner.EndsWith(".vi",StringComparison.OrdinalIgnoreCase),"仅支持工坊创建的独立试车配置。");
                t.target=d;
                t.source=PreferenceSource(home,d);
                if(link!=null) {
                    var linked=ReadMap(Join(d.pair.runner,"workshop-profile.json"));
                    t.source=Scan(d.pair.game,link.pair.runner);
                    Require(linked!=null && Get(linked,"source")=="" && Get(linked,"importRunner")=="" &&
                        ImportSource(t.source) && Separate(d,t.source) && SameBuild(d,t.source) &&
                        d.pair.Equal(Saved(home)) && CurrentPaths(home,d),
                        "请选择版本和游戏目录都匹配的原启动配置。");
                    t.link=true;
                }
            } else {
                t.source=d;
                t.target=FindTrial(home,d);
                if(t.target!=null)Require(InitialTrial(t.target,d) || Unchanged(PreferenceSource(home,t.target),d),
                    "来源路径或版本已改变。请改选已有的独立车库，原存档和缓存会保留。");
            }
            t.needD3D=t.packages && t.target==null && !Setup.LocalD3D(d.pair.runner);
            t.config=t.source==null?"":ConfigPath(t.source.pair.runner);
            JsonMap meta=t.target==null?null:ReadMap(Join(t.target.pair.runner,"workshop-profile.json"));
            t.previousData=PreviousSlot(t.target,meta,"data");
            t.previousCache=PreviousSlot(t.target,meta,"cache");
            t.hasSave=t.source!=null && !t.source.canBootstrap && t.source.save!=DateTime.MinValue;
            t.hasWarm=t.source!=null && !t.source.canBootstrap && HasWarm(t.source);
            t.sourceFiles=t.hasSave?SaveInventory(t.source.data):"";
            t.targetFiles=t.target==null?"":SaveInventory(t.target.data);
            FindGarageProgress(home,d,t);
            return t;
        }
        static object TrialOptions(string home,Report selected,Report link=null) {
            Offered=null;
            var t=DescribeTrial(home,selected,link);
            string sourceIdentity=t.hasWarm?WarmIdentity(t.source):"";
            string activeIdentity=t.target==null?"":WarmIdentity(t.target);
            var meta=t.target==null?null:ReadMap(Join(t.target.pair.runner,"workshop-profile.json"));
            var stats=t.source==null||t.source.canBootstrap?null:Prefs.Inventory(t.source);
            Offered=t;
            return new {
                t.token, existing=t.target!=null, t.hasSave, t.hasWarm,
                packages=t.target==null && t.packages,t.needD3D,t.link,stats,
                canLink=t.target!=null && t.source==null && meta!=null && Get(meta,"source")=="" && Get(meta,"importRunner")=="",
                sourceConfig=t.config,sourceData=t.source==null?"":t.source.data,sourceCache=t.source==null?"":t.source.cache,
                trialCache=t.target==null?"":t.target.cache,reuse=t.target==null?null:VehicleSession.WarmReuse(t.target),
                source=t.source==null?"":t.source.Label,
                sourceSave=t.hasSave?Stamp(t.source.save):"",
                t.garageSkipped,garageSave=t.garage==null?"":Stamp(t.garage.save),
                garageVersion=t.garage==null?"":t.garage.launcherVersion,
                garageData=t.garage==null?"":t.garage.data,
                trialSave=t.target==null?"":Stamp(t.target.save),
                trialWarm=t.target!=null && HasWarm(t.target),
                previousSave=t.previousData!="", previousTime=Stamp(LatestSave(t.previousData)),
                previousWarm=t.previousCache!="",
                romaBindings=RomaBindings(t.source,sourceIdentity),
                mismatch=sourceIdentity!="" && activeIdentity!="" && !Same.Equals(sourceIdentity,activeIdentity)
            };
        }
        static bool Unchanged(Report before,Report after) {
            return before==null ? after==null : SameBuild(before,after) && before.initialConfig==after.initialConfig && before.pair.Equal(after.pair)
                && Same.Equals(before.data,after.data) && Same.Equals(before.cache,after.cache) && before.save==after.save;
        }
        static void ApplyTrial(string home,JsonMap args) {
            Require(!TrialBusy(),"请先退出游戏和启动器，再重新检测。");
            var old=Offered;
            Require(old!=null && Get(args,"token")==old.token && Draft.id==old.id,"试车配置已变更，请重新检测。");
            var t=DescribeTrial(home,Draft,old.link?old.source:null);
            Require(Unchanged(old.source,t.source) && Unchanged(old.target,t.target) && old.sourceFiles==t.sourceFiles && old.targetFiles==t.targetFiles &&
                t.packages==old.packages && t.needD3D==old.needD3D && t.link==old.link && Same.Equals(old.config,t.config) &&
                t.previousData==old.previousData && t.previousCache==old.previousCache,
                "存档或配置刚刚发生变化，请重新检测并确认。");
            string save=Get(args,"save"),warm=Get(args,"warm");
            Require(save=="fresh" || (save=="inherit" && t.hasSave) || (save=="garage" && t.garage!=null) || (save=="keep" && t.target!=null)
                || (save=="previous" && t.previousData!=""),"请选择可用的存档。");
            if(save=="garage")Require(Unchanged(old.garage,t.garage) && old.garageFiles==t.garageFiles,
                "存档或配置刚刚发生变化，请重新检测并确认。");
            Require(warm=="fresh" || (warm=="inherit" && t.hasWarm) || (warm=="keep" && t.target!=null)
                || (warm=="previous" && t.previousCache!=""),"请选择可用的预热方式。");
            if(t.target==null && t.packages) {
                var created=FreshTrial(home,t.source,t,save,warm=="inherit");
                Confirm(home,created);
                Setup.Install(home,created);
            }
            else if(t.target==null) {
                bool setupMenu=Get(args,"setupMenu")=="yes";
                var created=Isolate(home,t.source,save=="inherit",warm=="inherit",setupMenu,save=="garage"?t:null);
                Confirm(home,created);
                if(setupMenu)Setup.Install(home,created);
            }
            else if(!t.link && warm=="keep" && save=="keep") Confirm(home,t.target);
            else ChangeSlots(home,t,save,warm);
            Offered=null;
        }

        static string NewSlot(Report d,string kind) {
            string leaf=kind+"-"+Guid.NewGuid().ToString("N").Substring(0,12);
            string path=Join(d.pair.runner,leaf);
            Require(!Directory.Exists(path) && !File.Exists(path),"目录已存在，请重试。");
            Folder(d.pair.runner,leaf);
            return path;
        }
        static void CopyProgress(Report source,string dest) {
            var saves=new Dictionary<string,string>(Same);
            AddSaves(source.data,saves);
            Require(saves.Count>0 && saves.Values.Sum(f=>new FileInfo(f).Length)<(2L<<30),"存档为空或大小异常。");
            foreach(var item in saves) CopyChecked(item.Value,Join(dest,item.Key.Substring(5)));
            Require(LatestSave(dest)==source.save && LatestSave(source.data)==source.save,"来源存档已经更新，请重新检测。");
        }
        static bool ProgressMatches(Report source,string files,string dest) {
            if(source==null)return true;
            if(source.isolated) {
                var current=Scan(source.pair.game,source.pair.runner);
                if(!current.ready || !current.isolated || current.locked || !Unchanged(source,current))return false;
            }
            return files==SaveInventory(source.data) && files==SaveInventory(dest) &&
                LatestSave(source.data)==source.save && LatestSave(dest)==source.save;
        }

        // Prepare into new folders first. Existing saves, shader caches and installed mods
        // remain in place. Only change the launcher's selection after verifying both slots.
        static void ChangeSlots(string home,Trial t,string save,string warm) {
            var d=t.target;
            string root=d.pair.runner, config=Join(root,Config), record=Join(root,"workshop-profile.json");
            var cfg=ReadMap(config);
            var paths=Child(cfg,"paths");
            var launch=Child(cfg,"launch");
            var meta=ReadMap(record);
            Require(paths!=null && launch!=null && meta!=null,"试车配置不完整。");
            string beforeConfig=Json.Serialize(cfg),beforeMeta=Json.Serialize(meta);
            if(t.link) {
                Require(Get(meta,"source")=="" && Get(meta,"importRunner")=="" && ImportSource(t.source) &&
                    Separate(d,t.source),"来源配置的路径已变更。请改选已有的独立配置核对。");
                RecordImport(meta,t.source);
            }
            string data=d.data,cache=d.cache;
            var progress=save=="garage"?t.garage:save=="inherit"?t.source:null;
            if(save!="keep") {
                data=save=="previous"?t.previousData:NewSlot(d,"data");
                if(progress!=null)CopyProgress(progress,data);
                meta["previous_data"]=Path.GetFileName(d.data);
                meta["snapshot"]=Stamp(LatestSave(data));
                paths["dataDir"]=data;
            }
            if(warm!="keep") {
                cache=warm=="previous"?t.previousCache:NewSlot(d,"cache");
                if(warm=="inherit")CopyWarm(t.source,cache);
                string bindings=warm=="previous"?Get(meta,"previousBindings"):
                    warm=="inherit" && RomaBindings(t.source,WarmIdentity(t.source))?"roma75":"default";
                meta["previousBindings"]=Get(meta,"bindingsMode");
                meta["bindingsMode"]=bindings;
                if(warm=="fresh")launch["prepareMode"]="full";
                meta["previous_cache"]=Path.GetFileName(d.cache);
                meta["warm"]=warm;
                paths["cacheDir"]=cache;
            }
            Require(ProgressMatches(progress,save=="garage"?t.garageFiles:t.sourceFiles,data),
                "存档清单已改变，未切换目录，请重新检测。");
            Require(!TrialBusy() && Unchanged(d,Scan(d.pair.game,root)) && t.targetFiles==SaveInventory(d.data) && Json.Serialize(ReadMap(config))==beforeConfig &&
                Json.Serialize(ReadMap(record))==beforeMeta,"试车期间配置或进度已变更，未切换目录，请退出后重新检测。");
            Require(SlotPath(root,data,"data") && SlotPath(root,cache,"cache"),"试车目录已变更。");
            // Changing progress never resets the user's F10 choices. Historical
            // slots with their own preferences retain their existing values.
            var picture=save=="keep"?null:Prefs.ForSlot(data,d.data,t.source==null?null:t.source.data,save=="previous");
            bool wroteConfig=false,wroteMeta=false;
            try {
                if(picture!=null)picture.Publish();
                Atomic(record,Json.Serialize(meta));wroteMeta=true;
                if(warm!="keep" || save!="keep"){Atomic(config,Json.Serialize(cfg));wroteConfig=true;}
                var updated=Scan(d.pair.game,root);
                Require(updated.ready && updated.isolated && SameBuild(updated,d) && Same.Equals(updated.data,data) && Same.Equals(updated.cache,cache)
                    && !TrialBusy(),"无法确认试车配置，已保留旧目录。");
                Confirm(home,updated);
            } catch {
                if(wroteConfig)Atomic(config,beforeConfig);
                if(wroteMeta)Atomic(record,beforeMeta);
                if(picture!=null)picture.Undo();
                throw;
            }
        }
    }
}
