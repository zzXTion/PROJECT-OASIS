using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using JsonMap=System.Collections.Generic.Dictionary<string,object>;

namespace Workshop {
    internal static partial class Profile {
        static partial class Originals {
            static string[] Pick(string key) {
                Require(key=="both" || Keys.Contains(key),"车型选择无效。");
                return key=="both"?Keys:new[]{key};
            }
            static void Transfer(string from,string to,string asset) {
                Require(Local(from)!="" && Local(to)!="" && !File.Exists(to) && !Directory.Exists(to),
                    "目标已被其他文件占用，未替换。");
                CheckFile(from,asset,true);
                Directory.CreateDirectory(Path.GetDirectoryName(to));
                Require(Local(from)!="" && Local(to)!="" && !TrialBusy(),Vice.Close);
                File.Move(from,to);
                CheckFile(to,asset,true);
            }
            static string Staged(Report d,string tx,string asset) {
                return Join(d.pair.runner,@"WorkshopVehicles\p-"+tx.Substring(0,12)+@"\"+asset);
            }
            // For an interrupted transfer the last committed local record is authoritative.
            // Never use a path from a journal. Reconstruct each endpoint from the approved ID.
            static void Recover(Report d) {
                var journal=Join(d.pair.runner,Pending);
                var task=ReadMap(journal);
                string tx=Get(task,"transaction"),mode=Get(task,"mode");
                Guid guid;
                Require(Guid.TryParseExact(tx,"N",out guid) && (mode=="enable"||mode=="disable"),"无法识别中断记录。");
                var state=State(d);
                bool committed=Get(state,"transaction")==tx;
                foreach(var key in Pick(Get(task,"key"))){
                    bool live=Active(state,key);
                    Require(live==((mode=="enable")==committed),"状态记录不匹配，请先核对车库。");
                    foreach(var asset in Assets(key).Reverse()) {
                        var target=TargetFile(d,asset);
                        var spare=Get(state,key)==""?Staged(d,tx,asset):Park(d,asset);
                        var wanted=live?target:spare;
                        var other=live?spare:target;
                        if(File.Exists(wanted)) {
                            CheckFile(wanted,asset,true);
                            Require(!File.Exists(other),"发现同名资源，请先核对车库。");
                        } else Transfer(other,wanted,asset);
                    }
                }
                Require(IsFile(journal),"找不到中断记录。");
                File.Delete(journal);
            }

            internal static object Change(string home,Report d,string key,string mode) {
                Require(!TrialBusy(),Vice.Close);
                ValidateRoot(home,d);
                string journal=Join(d.pair.runner,Pending);
                if(mode=="recover"){
                    Recover(d);
                    return new {message="已恢复原配置车辆上一次完整提交的状态。"};
                }
                NoPending(d);
                Require(mode=="enable" || mode=="disable","无效的车辆操作。");
                var keys=Pick(key);
                var state=State(d);
                var origin=OriginalRunner(home,d);
                bool enable=mode=="enable";
                foreach(string k in keys) {
                    Require(Active(state,k)!=enable,"状态有变化，请重新检测。");
                    ValidateSet(d,origin,state,k,true);
                    if(enable){CheckConflicts(d,k);Dependencies(d,k,true);}
                }
                if(enable && keys.Contains("roma")){
                    Require(!Has(d.pair.runner,@"plugins\workshop-badges.asi")||KnownBadgePlugin(d.pair.runner,Join(d.pair.runner,@"plugins\workshop-badges.asi")),
                        "当前贴图组件版本不匹配，请先核对车库。");
                    CheckJointOriginal(d,Path.GetDirectoryName(Get(state,"roma")==""?Join(origin,Content):Park(d,Content)));
                    TexturePools.Preflight(d);
                }
                var tx=Guid.NewGuid().ToString("N");
                // Copy and verify the entire input before publishing any stream entry.
                foreach(string k in keys.Where(x=>Get(state,x)==""))
                    foreach(string asset in Assets(k)) {
                        string staged=Staged(d,tx,asset);
                        CopyChecked(Join(origin,asset),staged);
                        CheckFile(staged,asset,true);
                    }
                // Upgrade the inactive copy first. Transfer and crash recovery can move
                // either approved version without ever publishing a partial Lua file.
                if(enable && keys.Contains("roma")) {
                    bool imported=Get(state,"roma")=="";
                    UpgradeFinish(home,d,state,imported?Staged(d,tx,Finish):Park(d,Finish));
                }
                Require(!TrialBusy() && d.pair.Equal(Saved(home)) && CurrentPaths(home,d),Vice.Close);
                ValidateRoot(home,Confirmed(home));
                Atomic(journal,Json.Serialize(new {transaction=tx,key,mode}));
                try {
                    foreach(string k in keys) {
                        if(enable)CheckConflicts(d,k);
                        var assets=Assets(k).AsEnumerable();
                        foreach(string asset in enable?assets:assets.Reverse()) {
                            var target=TargetFile(d,asset);
                            var local=Get(state,k)==""?Staged(d,tx,asset):Park(d,asset);
                            Transfer(enable?local:target,enable?target:local,asset);
                        }
                        state[k]=enable?"enabled":"paused";
                        state[k+"Applied"]=DateTime.UtcNow.Ticks.ToString();
                        ValidateSet(d,origin,state,k,true);
                        if(enable){CheckConflicts(d,k);Dependencies(d,k,true);}
                    }
                    Require(!TrialBusy() && d.pair.Equal(Saved(home)) && CurrentPaths(home,d),"试车状态变化，请退出后恢复。");
                    state["transaction"]=tx;
                    Atomic(Join(d.pair.runner,Record),Json.Serialize(state));
                    File.Delete(journal);
                } catch {
                    if(!TrialBusy() && Has(d.pair.runner,Pending))Recover(d);
                    throw;
                }
                return new {message=String.Join("、",keys.Select(Name))+(enable?" 已启用。进入游戏后请在运行日志查看实际加载结果。":" 已停用。其他车辆与存档保持不变。")};
            }
        }
    }
}
