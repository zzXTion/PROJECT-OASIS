using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using JsonMap=System.Collections.Generic.Dictionary<string,object>;

namespace Workshop {
    internal static partial class Profile {
        // Reference assets are never merged into a user package. Keep their ownership
        // separate from replace/add-on jobs; both use the same exclusive bridge lock.
        internal static byte[] OriginalPreview(string home,string id,string kind){
            return Originals.Preview(home,Confirmed(home),id,kind);
        }
        static partial class Originals {
            // Resolve only known profile assets. Preview may run while driving,
            // so no switch, repair, provisioning or path from the page.
            internal static byte[] Preview(string home,Report d,string key,string kind){
                Require(d!=null&&d.isolated&&d.matched&&Keys.Contains(key)&&
                    (kind=="model"||kind=="atlas"&&key=="roma"),"未知的原配置车型。");
                string asset=kind=="atlas"?@"mods\textures\790-roma-color.dgtex":
                    key=="roma"?@"DivoStream\addon\roma_mid.zft":@"DivoStream\thrax_mid.zft";
                var state=State(d);
                var path=Active(state,key)?TargetFile(d,asset):Get(state,key)=="paused"?Park(d,asset):Join(OriginalRunner(home,d),asset);
                GarageFile.Safe(path);
                var bytes=Vice.Read(path,32*1024*1024,true);
                Require(Vice.Digest(bytes)==Hashes[asset],"预览模型与车辆不匹配");
                return bytes;
            }
            const string Record="workshop-originals-v1.json";
            const string Pending="workshop-originals-pending.json";
            static string Name(string key){return key=="divo"?"Divo 14 · 替换 Thrax":"Roma 75 · 独立车型";}
            static bool Active(JsonMap state,string key){return Get(state,key)=="enabled";}
            static string Park(Report d,string asset) {
                return Join(d.pair.runner,@"WorkshopVehicles\75\"+asset);
            }
            static JsonMap State(Report d) {
                var path=Join(d.pair.runner,Record);
                Require(Local(path)!="" && !Directory.Exists(path),"来源记录异常。");
                if(!File.Exists(path))return new JsonMap();
                var state=ReadMap(path);
                Require(state!=null && Keys.All(k=>!state.ContainsKey(k)||Active(state,k)||Get(state,k)=="paused"),"原配置车辆状态损坏。");
                return state;
            }
            static void ValidateRoot(string home,Report d) {
                Vice.Target(home,d);
                Require(Local(Join(d.pair.runner,Stream))!="" && Directory.Exists(Join(d.pair.runner,Stream)) &&
                    !Has(d.pair.runner,@"plugins\vise-vfs.ini"),"独立配置的流式目录或配置文件不匹配。");
                var options=new Dictionary<string,string>(Same);
                var ini=Join(d.pair.runner,"vise-vfs.ini");
                var section="";
                foreach(string line in Utf8.GetString(Vice.Read(ini,131072,true)).TrimStart('\ufeff').Split('\n')){
                    string text=line.Trim();
                    if(text.StartsWith("[")){section=text;continue;}
                    if(!Same.Equals(section,"[vfs]")||text.StartsWith(";")||text.StartsWith("#"))continue;
                    int equal=text.IndexOf('=');
                    if(equal>0)options.Add(text.Substring(0,equal).Trim(),text.Substring(equal+1).Trim());
                }
                string path,mode;
                Require(options.TryGetValue("stream_dir",out path)&&Same.Equals(path.Replace('/','\\'),Stream) &&
                    options.TryGetValue("enable_stream_overrides",out mode)&&Same.Equals(mode,"true"),
                    "需要启用当前工坊配置的 mods/stream 流式加载。");
            }
            static void Source(string origin) {
                Require(origin!="" && Vice.Digest(Vice.Read(Join(origin,"native75.json"),1048576))==Vice.Receipt,
                    "原 75 号清单不存在或版本不符。");
            }
            static void Dependencies(Report d,string key,bool fresh){
                foreach(var file in Engine)
                    if(key=="roma" || file!=@"plugins\vise-textures.asi")CheckFile(Join(d.pair.runner,file),file,fresh);
                if(key=="roma")
                    Require(Vice.Inventory(d,Join(d.pair.runner,"mods"))=="installed",
                        "请先恢复 ViceMenu 并开启原生模组，再启用 Roma。");
            }
            static string ValidateSet(Report d,string origin,JsonMap state,string key,bool fresh) {
                bool active=Active(state,key),paused=Get(state,key)=="paused";
                string finish="";
                if(!active&&!paused)Source(origin);
                foreach(var asset in Assets(key)) {
                    var target=TargetFile(d,asset);
                    var parked=Park(d,asset);
                    Require(Local(target)!="" && Local(parked)!="" && !Directory.Exists(target) && !Directory.Exists(parked),
                        "车辆安装目录被占用或包含链接。");
                    Require(active||!File.Exists(target),"已有同名资源，未覆盖："+Path.GetFileName(asset));
                    Require(paused||!File.Exists(parked),"停用目录存在未登记的文件。");
                    var path=active?target:paused?parked:Join(origin,asset);
                    if(asset==Finish)finish=FinishVersion(path,!active&&!paused);
                    else CheckFile(path,asset,fresh);
                }
                return finish;
            }
            static object Item(Report d,string origin,JsonMap state,string key,bool blocked){
                bool active=Active(state,key),verified=false;
                object texture=null,boot=null;
                string finishVersion="",finishLatest=key=="roma"?FinishLatest:"";
                string status="",message="";
                try{
                    finishVersion=ValidateSet(d,origin,state,key,false);
                    verified=true;
                    Dependencies(d,key,false);
                    CheckConflicts(d,key);
                    if(active) {
                        long ticks;
                        Require(Int64.TryParse(Get(state,key+"Applied"),out ticks) && ticks>0,"缺少车辆启用时间。");
                        // A previous play session cannot verify a newer script.
                        if(finishVersion==FinishLatest)
                            ticks=Math.Max(ticks,File.GetLastWriteTimeUtc(TargetFile(d,Finish)).Ticks);
                        var appliedUtc=new DateTime(ticks,DateTimeKind.Utc);
                        var evidence=VehicleEvidence(d,key,appliedUtc);
                        status=evidence==""?"已启用 · 待试车":evidence;
                        if(key=="roma") {
                            texture=TexturePools.Status(d,appliedUtc);
                            boot=BootEvidence(d,appliedUtc);
                        }
                        message=key=="divo"?"在 ViceMenu 中选择 Thrax。":"使用 75 号车辆定义、模型及贴图，在 ViceMenu 中选择 Roma。";
                    } else {
                        status=Get(state,key)=="paused"?"已停用":"未继承";
                        message=key=="divo"?(HasDivo08(d)?"当前底包是 Divo 08。启用后由 14 版三档模型覆盖。":"启用后用 14 版三档模型替换 Thrax。"):
                            "启用后会合并已核验的工坊车辆目录，Roma 会出现在新版 F4 的「新增载具」。";
                    }
                    return new {key,name=Name(key),active,canEnable=!blocked&&!active,canDisable=!blocked&&active,status,message,texture,boot,
                        finishVersion,finishLatest,finishNeedsUpdate=finishVersion==FinishOriginal};
                } catch(Exception e) {
                    return new {key,name=Name(key),active,canEnable=false,canDisable=!blocked&&active&&verified,status="请检查",message=e.Message,
                        finishVersion,finishLatest,finishNeedsUpdate=finishVersion==FinishOriginal};
                }
            }
            internal static object Describe(string home,Report d) {
                if(d==null||!d.isolated)return null;
                try{
                    var origin=OriginalRunner(home,d);
                    if(!Has(origin,"native75.json")&&!Has(d.pair.runner,Record)&&!Has(d.pair.runner,Pending))return null;
                    ValidateRoot(home,d);
                    var state=State(d);
                    bool busy=TrialBusy(),interrupted=Has(d.pair.runner,Pending);
                    bool blocked=busy||interrupted;
                    var warning=interrupted?"上次车辆切换中断，请在关闭游戏和启动器后恢复。":"";
                    return new {source="Roma 75",blocked,warning,recover=interrupted&&!busy,
                        items=Keys.Select(k=>Item(d,origin,state,k,blocked)).ToArray()};
                } catch(Exception e){return new {source="Roma 75",blocked=true,warning=e.Message,items=new object[0]};}
            }
            internal static void CheckLaunch(string home,Report d) {
                if(!d.isolated)return;
                Require(!Has(d.pair.runner,Pending),"上次原车切换未完成，请先在车库恢复。");
                if(!Has(d.pair.runner,Record))return;
                PrepareActive(home,d,false);
            }
            internal static bool PrepareActive(string home,Report d,bool updateOnly) {
                ValidateRoot(home,d);
                NoPending(d);
                var state=State(d);
                bool roma=Active(state,"roma");
                Require(!updateOnly || roma,"请先启用已继承的 Roma。");
                foreach(var key in Keys.Where(k=>Active(state,k))){
                    ValidateSet(d,"",state,key,true);
                    CheckConflicts(d,key);
                    Dependencies(d,key,true);
                }
                if(!roma)return false;
                if(updateOnly)TexturePools.Preflight(d);
                else TexturePools.Prepare(home,d);
                return UpgradeFinish(home,d,state,TargetFile(d,Finish));
            }
        }
    }
}
