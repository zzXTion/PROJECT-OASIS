using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;

namespace Workshop {
    internal static partial class Profile {
        // VISE v0.9.0, plugins/vise-textures/src/runtime.cpp find_game_root:
        // exe_dir/data/ttdb wins over the sibling game. VODKA's dataDir is a
        // save slot, not the texture root. Never write to the shared sibling.
        static class TexturePools {
            // The two pinned Roma 75 DGTX files both add to the same 790-row pool.
            // Never take a destination or a file size from an imported archive.
            internal const string Vehicles=@"data\ttdb\vehicles\ttdb_vehicles.ttpf";
            const long Bytes=206642944;
            const string Expected="15CB86CC5A5A25FEF21AD3C65B04B7688205758E5AFAF813C099AEF040544FE0";
            const string Occupied="独立配置中的车辆贴图库与 Roma 75 不匹配。工坊已保留现有文件，请检查冲突或停用 Roma。";
            const string SourceError="游戏目录中的车辆贴图库缺失或版本不符。请核对 75 号游戏目录，或先停用 Roma。";
            const string Unsafe="车辆贴图目录含有链接或同名文件，未写入。请检查试车配置。";
            const string PoolError="未找到匹配的车辆贴图库。请核对 VISE 目录、同级 game 目录或已保存的游戏目录。";
            static readonly Dictionary<string,string> Verified=new Dictionary<string,string>(Same);
            static bool Exists(string root) {
                Require(Local(root)!="",Unsafe);
                string path=root;
                foreach(string part in Vehicles.Split('\\')) {
                    path=Join(path,part);
                    FileAttributes attrs;
                    try { attrs=File.GetAttributes(path); }
                    catch(FileNotFoundException){return false;}
                    catch(DirectoryNotFoundException){return false;}
                    Require((attrs&FileAttributes.ReparsePoint)==0 &&
                        ((attrs&FileAttributes.Directory)!=0)==(part!=Path.GetFileName(Vehicles)),Unsafe);
                }
                return true;
            }
            static void Verify(string path,string reason,bool fresh) {
                Require(IsFile(path),reason);
                using(var input=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read,131072,FileOptions.SequentialScan)){
                    Require(Vice.SingleFile(input) && input.Length==Bytes,reason);
                    string stamp=File.GetCreationTimeUtc(path).Ticks+"|"+File.GetLastWriteTimeUtc(path).Ticks;
                    string seen;
                    if(!fresh && Verified.TryGetValue(path,out seen) && seen==stamp)return;
                    Verified.Remove(path);
                    using(var sha=new SHA256Cng())
                        Require(BitConverter.ToString(sha.ComputeHash(input)).Replace("-","")==Expected,reason);
                    if(Verified.Count>=24)Verified.Clear();
                    Verified[path]=stamp;
                }
            }
            static bool Inspect(Report d,bool fresh) {
                if(d!=null&&d.directVise){
                    Require(d.ready&&!d.locked,Unsafe);
                    string root=d.pair.runner;
                    var sibling=Join(Path.GetDirectoryName(root),"game");
                    // vise-textures resolves the first *directory*, so a
                    // partial ttdb tree shadows a complete sibling game.
                    foreach(var origin in new[]{root,sibling}){
                        string path=Join(origin,@"data\ttdb");
                        GarageFile.Safe(path);
                        if(!Directory.Exists(path))continue;
                        Require(Exists(origin),PoolError);
                        Verify(Join(origin,Vehicles),PoolError,fresh);
                        return true;
                    }
                    // Only prepare a missing pool in a separate host. Never
                    // repair the game itself or change a sibling data tree.
                    Require(d.compatible&&!Same.Equals(root,d.pair.game)&&!Has(root,Master)&&Exists(d.pair.game),PoolError);
                    Verify(Join(d.pair.game,Vehicles),PoolError,fresh);
                    Require(new DriveInfo(Path.GetPathRoot(root)).AvailableFreeSpace>Bytes,
                        "VISE 目录需要约 197 MiB 可用空间来准备车辆贴图库。");
                    return false;
                }
                Require(d!=null && d.ready && d.isolated && !d.locked &&
                    !Same.Equals(d.pair.runner,d.pair.game),Unsafe);
                Require(Exists(d.pair.game),SourceError);
                Verify(Join(d.pair.game,Vehicles),SourceError,fresh);
                if(Exists(d.pair.runner)) {
                    Verify(Join(d.pair.runner,Vehicles),Occupied,fresh);
                    return true;
                }
                Require(new DriveInfo(Path.GetPathRoot(d.pair.runner)).AvailableFreeSpace > Bytes,
                    "独立试车目录空间不足。请腾出至少 197 MiB 再打开启动器，或先停用 Roma。");
                return false;
            }
            internal static void Preflight(Report d) { Inspect(d,true); }
            internal static object Status(Report d,DateTime appliedUtc) {
                try {
                    bool ready=Inspect(d,false);
                    if(ready) {
                        var prepared=File.GetCreationTimeUtc(Join(d.pair.runner,Vehicles));
                        if(prepared>appliedUtc)appliedUtc=prepared;
                    }
                    var evidence=TextureEvidence(d,appliedUtc);
                    if(evidence!=null)return evidence;
                    if(!ready)return new {status="启动时将准备贴图目录",tone="amber",
                        message="下次从车库打开启动器时，会在独立配置中复制约 197 MiB 车辆贴图库。"};
                    return new {status="贴图库已核对，待试车",tone="",
                        message="进游戏后生成 Roma，工坊会检查彩色和法线贴图的实际读取记录。"};
                } catch(Exception e) {
                    return new {status="车标贴图需要检查",tone="red",message=e.Message};
                }
            }
            static void CheckTarget(string home,Report d) {
                Require(!TrialBusy(),Vice.Close);
                var current=Confirmed(home);
                if(d.directVise){
                    Require(current!=null&&d.pair.Equal(current.pair)&&d.directLayout==current.directLayout&&
                        current.ready&&CurrentPaths(home,current)&&Same.Equals(d.pair.runner,Runner(home)),Unsafe);
                    return;
                }
                Vice.Target(home,current);
                Require(d.pair.Equal(current.pair) && CurrentPaths(home,d) &&
                    SlotPath(d.pair.runner,d.data,"data") && SlotPath(d.pair.runner,d.cache,"cache"),Unsafe);
            }
            internal static void Prepare(string home,Report d) {
                CheckTarget(home,d);
                if(Inspect(d,true))return;
                string root=d.pair.runner,source=Join(d.pair.game,Vehicles),dest=Join(root,Vehicles);
                // Stage outside the lookup tree so an interrupted copy can't shadow a good game root.
                string stage=Join(root,".vehicle-pool-"+Guid.NewGuid().ToString("N")+".tmp");
                bool created=false;
                try {
                    using(var src=new FileStream(source,FileMode.Open,FileAccess.Read,FileShare.Read))
                    using(var output=new FileStream(stage,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                        created=true;
                        Require(src.Length==Bytes && Vice.SingleFile(src),SourceError);
                        src.CopyTo(output,131072);
                        output.Flush(true);
                    }
                    Verify(stage,SourceError,true);
                    CheckTarget(home,d);
                    if(d.directVise)Require(!Directory.Exists(Join(root,@"data\ttdb"))&&!Has(root,Master),PoolError);
                    Require(!Exists(root),Occupied);
                    Folder(root,Path.GetDirectoryName(Vehicles));
                    Require(!Exists(root) && Local(stage)!="" && !TrialBusy(),Vice.Close);
                    File.Move(stage,dest);
                    created=false;
                    Require(Exists(root),Unsafe);
                    Verify(dest,Occupied,true);
                } catch(IOException e) {
                    throw new InvalidOperationException("无法准备独立车辆贴图库，请检查剩余空间和目录占用。"+e.Message,e);
                } finally {
                    Verified.Remove(stage);
                    if(created && IsFile(stage))File.Delete(stage);
                }
            }
        }
    }
}
