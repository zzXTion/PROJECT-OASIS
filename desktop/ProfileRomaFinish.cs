using System;
using System.IO;
using System.Threading;
using JsonMap=System.Collections.Generic.Dictionary<string,object>;

namespace Workshop {
    internal static partial class Profile {
        // Local maintenance only. The caller cannot select a runner or supply script bytes.
        internal static bool UpdateRomaFinish(string home) {
            using(var mutex=new Mutex(false,@"Local\VI.VehicleWorkshop.Garage.v1")) {
                try {Require(mutex.WaitOne(3000),"其他工坊窗口正在工作，请稍后重试。");}
                catch(AbandonedMutexException) {}
                try {
                    lock(Sync) {
                        Require(!TrialBusy(),Vice.Close);
                        return Originals.PrepareActive(home,Confirmed(home),true);
                    }
                } finally {mutex.ReleaseMutex();}
            }
        }
        static partial class Originals {
            const string Finish=@"mods\scripts\RomaFinish\main.lua";
            const string FinishOriginal="75",FinishLatest="75.1";
            const string FinishDigest="CB2A6619EB1A09BC4B285C81AAF1AD8589937E681DA6D34D256B84B16DFDEA36";
            const string FinishBackups=@"WorkshopVehicles\backups";
            const int FinishLimit=1024*1024;

            static void NoPending(Report d) {
                string journal=Join(d.pair.runner,Pending);
                Require(Local(journal)!="" && !File.Exists(journal) && !Directory.Exists(journal),
                    "请先恢复上次中断的操作。");
            }
            static string FinishVersion(string path,bool originalOnly=false) {
                string digest=Vice.Digest(Vice.Read(path,FinishLimit,true));
                if(digest==Hashes[Finish])return FinishOriginal;
                Require(!originalOnly && digest==FinishDigest,"不认识这个 RomaFinish 脚本版本，已保留现有文件。");
                return FinishLatest;
            }
            static byte[] NewFinish() {
                using(var input=typeof(Profile).Assembly.GetManifestResourceStream("VI.RomaFinish.lua")) {
                    Require(input!=null && input.Length>0 && input.Length<=FinishLimit,"工坊缺少 Roma 后备箱更新。");
                    using(var reader=new BinaryReader(input)) {
                        byte[] bytes=reader.ReadBytes((int)input.Length);
                        Require(Vice.Digest(bytes)==FinishDigest,"工坊内置的 Roma 后备箱更新未通过核验。");
                        return bytes;
                    }
                }
            }
            static void CheckFinishTarget(string home,Report d,JsonMap state) {
                Require(!TrialBusy() && d.pair.Equal(Saved(home)) && CurrentPaths(home,d),Vice.Close);
                ValidateRoot(home,Confirmed(home));
                NoPending(d);
                var current=State(d);
                Require(Get(current,"transaction")==Get(state,"transaction") && Get(current,"roma")==Get(state,"roma"),
                    "Roma 车辆状态已改变，请刷新车库。");
            }
            // Both temporary files and backups live outside the executable scripts tree.
            // Each publication is atomic. A retry after a crash sees either the original
            // or the exact embedded update; a pre-existing backup is never overwritten.
            static bool UpgradeFinish(string home,Report d,JsonMap state,string script) {
                if(FinishVersion(script,Get(state,"roma")=="")==FinishLatest)return false;
                byte[] bytes=NewFinish();
                CheckFinishTarget(home,d,state);
                Folder(d.pair.runner,FinishBackups);
                var dir=Join(d.pair.runner,FinishBackups);
                var backup=Join(dir,"RomaFinish-75.lua");
                var stage=Join(dir,"RomaFinish-"+Guid.NewGuid().ToString("N")+".tmp");
                Require(Local(backup)!="" && Local(stage)!="" && !Directory.Exists(backup),
                    "Roma 原版备份位置被占用或含有链接。");
                bool created=false;
                try {
                    if(!File.Exists(backup)) {
                        CopyChecked(script,stage);
                        created=true;
                        FinishVersion(stage,true);
                        File.Move(stage,backup);
                        created=false;
                    }
                    Require(Vice.Digest(Vice.Read(backup,FinishLimit))==Hashes[Finish],
                        "Roma 原版备份核验失败，未覆盖已有文件。");
                    using(var output=new FileStream(stage,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                        created=true;
                        output.Write(bytes,0,bytes.Length);
                        output.Flush(true);
                    }
                    CheckFinishTarget(home,d,state);
                    Require(Vice.Digest(Vice.Read(stage,FinishLimit))==FinishDigest &&
                        Vice.Digest(Vice.Read(script,FinishLimit))==Hashes[Finish] && !TrialBusy(),
                        "Roma 脚本或运行状态发生变化，未更新。");
                    File.Replace(stage,script,null);
                    created=false;
                    Require(FinishVersion(script)==FinishLatest,"Roma 后备箱脚本更新后核验失败。");
                    return true;
                } finally {
                    if(created && IsFile(stage))File.Delete(stage);
                }
            }
        }
    }
}
