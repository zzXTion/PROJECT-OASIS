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
            // Two known 1.0.2.1 bases. The extended index retains the stock
            // entries and adds 14 historical material keys. Never derive the
            // expected size or digest from a car bundle.
            internal const string Vehicles=@"data\ttdb\vehicles\ttdb_vehicles.ttpf";
            sealed class Pool {
                internal readonly long Bytes;
                internal readonly string Digest;
                internal readonly int Rows;
                internal Pool(long bytes,int rows,string digest) { Bytes=bytes; Rows=rows; Digest=digest; }
            }
            static readonly Pool Stock=new Pool(195418624,776,"02ADD8DC1C4F8F485EF8ABC5B4480B746E24FA4A546EB488EC37FF1B4D3C4E34");
            static readonly Pool Extended=new Pool(206642944,790,"15CB86CC5A5A25FEF21AD3C65B04B7688205758E5AFAF813C099AEF040544FE0");
            const string Occupied="当前配置中的车辆贴图库与所选游戏不匹配。已保留现有文件，请检查配置。";
            const string SourceError="游戏目录中的车辆贴图库缺失或校验失败。请检查所选游戏目录下的 ttdb_vehicles.ttpf。";
            const string Unsafe="车辆贴图目录含有链接或同名文件，未写入。请检查试车配置。";
            const string Missing="当前优先读取的目录缺少车辆贴图库。请检查文件路径。";
            const string Mismatch="车辆贴图库校验失败。仅支持已验证的原版和扩展版文件。";
            const string Space="车辆贴图库空间不足。请为原版预留 187 MiB，扩展版预留 198 MiB。";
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
            static Pool Verify(string path,bool fresh,bool gameAsset=false) {
                string reason=Mismatch+"\n"+path;
                Require(IsFile(path),reason);
                using(var input=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read,131072,FileOptions.SequentialScan)){
                    Require(gameAsset?Vice.ReadOnlyGameAsset(input):Vice.SingleFile(input),Unsafe);
                    var pool=input.Length==Stock.Bytes?Stock:input.Length==Extended.Bytes?Extended:null;
                    Require(pool!=null,reason);
                    string stamp=pool.Bytes+"|"+File.GetCreationTimeUtc(path).Ticks+"|"+File.GetLastWriteTimeUtc(path).Ticks;
                    string seen;
                    if(!fresh && Verified.TryGetValue(path,out seen) && seen==stamp)return pool;
                    Verified.Remove(path);
                    using(var sha=new SHA256Cng())
                        Require(BitConverter.ToString(sha.ComputeHash(input)).Replace("-","")==pool.Digest,reason);
                    if(Verified.Count>=24)Verified.Clear();
                    Verified[path]=stamp;
                    return pool;
                }
            }
            // Resolve the actual base even when no copy is needed. Its row
            // count also determines where vise-textures appends the Roma maps.
            static Pool Inspect(Report d,bool fresh,out bool ready) {
                ready=true;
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
                        var file=Join(origin,Vehicles);
                        Require(Exists(origin),Missing+"\n"+file);
                        return Verify(file,fresh,Same.Equals(origin,d.pair.game)||Same.Equals(origin,sibling));
                    }
                    // Only prepare a missing pool in a separate host. Never
                    // repair the game itself or change a sibling data tree.
                    Require(d.compatible&&!Same.Equals(root,d.pair.game)&&!Has(root,Master),SourceError);
                } else {
                    Require(d!=null && d.ready && d.isolated && !d.locked &&
                        !Same.Equals(d.pair.runner,d.pair.game),Unsafe);
                }
                string source=Join(d.pair.game,Vehicles);
                Require(Exists(d.pair.game),Missing+"\n"+source);
                var pool=Verify(source,fresh,true);
                if(!d.directVise && Exists(d.pair.runner)) {
                    Require(Verify(Join(d.pair.runner,Vehicles),fresh)==pool,Occupied);
                    return pool;
                }
                Require(new DriveInfo(Path.GetPathRoot(d.pair.runner)).AvailableFreeSpace>pool.Bytes,Space);
                ready=false;
                return pool;
            }
            internal static void Preflight(Report d) { bool ready; Inspect(d,true,out ready); }
            internal static object Status(Report d,DateTime appliedUtc) {
                try {
                    bool ready;
                    var pool=Inspect(d,false,out ready);
                    if(ready) {
                        var prepared=File.GetCreationTimeUtc(Join(d.pair.runner,Vehicles));
                        if(prepared>appliedUtc)appliedUtc=prepared;
                    }
                    var evidence=TextureEvidence(d,appliedUtc,pool.Rows);
                    if(evidence!=null)return evidence;
                    if(!ready)return new {status="启动时将准备贴图目录",tone="amber",
                        message=pool==Stock?"下次从车库打开启动器时，会在独立配置中复制约 186 MiB 车辆贴图库。":
                            "下次从车库打开启动器时，会在独立配置中复制约 197 MiB 车辆贴图库。"};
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
                bool ready;
                var pool=Inspect(d,true,out ready);
                if(ready)return;
                string root=d.pair.runner,source=Join(d.pair.game,Vehicles),dest=Join(root,Vehicles);
                // Stage outside the lookup tree so an interrupted copy can't shadow a good game root.
                string stage=Join(root,".vehicle-pool-"+Guid.NewGuid().ToString("N")+".tmp");
                bool created=false;
                try {
                    using(var src=new FileStream(source,FileMode.Open,FileAccess.Read,FileShare.Read))
                    using(var output=new FileStream(stage,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                        created=true;
                        Require(src.Length==pool.Bytes && Vice.ReadOnlyGameAsset(src),SourceError);
                        src.CopyTo(output,131072);
                        output.Flush(true);
                    }
                    Require(Verify(stage,true)==pool,SourceError);
                    CheckTarget(home,d);
                    if(d.directVise)Require(!Directory.Exists(Join(root,@"data\ttdb"))&&!Has(root,Master),Occupied);
                    Require(!Exists(root),Occupied);
                    Folder(root,Path.GetDirectoryName(Vehicles));
                    Require(!Exists(root) && Local(stage)!="" && !TrialBusy(),Vice.Close);
                    File.Move(stage,dest);
                    created=false;
                    Require(Exists(root),Unsafe);
                    Require(Verify(dest,true)==pool,Occupied);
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
