using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;

namespace Workshop {
    internal static partial class Profile {
        // Only the supplemental VISE and Direct3D components come from
        // packages. A local runner and explicit trial choices are required.
        static void FreshPackage(string home,string key,Action<ZipArchive> extract) {
            string path=Setup.PackagePath(home,key);
            using(var file=File.OpenRead(path)){
                // Check the cache again with replacement and writes excluded
                // for the entire lifetime of this archive.
                Require(Same.Equals(path,Setup.PackagePath(home,key)),"下载文件已变更，请重试。");
                using(var zip=new ZipArchive(file,ZipArchiveMode.Read))extract(zip);
            }
        }

        static void FreshEntry(ZipArchive zip,string source,string stage,string relative,List<string> created) {
            var entry=zip.GetEntry(source);
            Require(entry!=null && entry.Length>0 && entry.Length<=64L*1024*1024,"缺少试车组件或长度异常。请检查 "+relative);
            string output=Join(stage,relative);
            Require(Local(output)!="" && Directory.Exists(Path.GetDirectoryName(output)),"试车目录已改变。");
            using(var dst=new FileStream(output,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None)){
                created.Add(relative);
                using(var src=entry.Open())src.CopyTo(dst);
                dst.Flush(true);dst.Position=0;
                using(var src=entry.Open())
                using(var hash=SHA256.Create())
                    Require(dst.Length==entry.Length && hash.ComputeHash(src).SequenceEqual(hash.ComputeHash(dst)),
                        "试车组件回读失败，请检查磁盘空间。");
            }
        }

        static Report FreshTrial(string home,Report d,Trial import,string save="fresh",bool inheritWarm=false){
            home=Local(home);
            Require(home!="" && d!=null && d.compatible,"请先选择已安装的完整 1.0.2.1 游戏目录。");
            var current=Scan(d.pair.game,d.pair.runner);
            Require(Setup.CanPrepare(current),"请选择与游戏目录匹配的启动配置。");
            Require(import!=null && import.packages && import.target==null && Unchanged(import.source,current) &&
                Unchanged(d,current) && Same.Equals(import.config,ConfigPath(current.pair.runner)) &&
                (save=="fresh" || (save=="inherit" && import.hasSave) || (save=="garage" && import.garage!=null))
                && (!inheritWarm || import.hasWarm),"试车配置已变更，请重新检测。");
            var progress=save=="garage"?import.garage:save=="inherit"?import.source:null;
            d=current;
            Require(!TrialBusy(),"请先退出游戏并关闭启动器，再创建独立试车环境。");
            var runner=Plan(d,inheritSave:false,runnerOnly:true);
            if(!import.needD3D){
                Require(Setup.LocalD3D(d.pair.runner),"试车配置已变更，请重新检测。");
                foreach(string name in new[]{@"D3D12\D3D12Core.dll",@"D3D12\LICENSE.txt",@"D3D12\LICENSE-CODE.txt"})
                    if(Has(d.pair.runner,name))runner.Add(name,Join(d.pair.runner,name));
            }
            long bytes=runner.Values.Sum(path=>new FileInfo(path).Length);
            Require(bytes>0 && bytes<(2L<<30) && new DriveInfo(home.Substring(0,3)).AvailableFreeSpace>bytes+(512L<<20),
                "运行时文件异常或磁盘空间不足，请预留至少 1 GB 空间。");
            string drives=Join(home,"drives"),id=Guid.NewGuid().ToString("N").Substring(0,10);
            string stage=Join(drives,id+".tmp"),target=Join(drives,id+".vi");
            // The menu's atomic index write uses a GUID-suffixed temporary
            // file. Reject unsupported long paths before publishing a runner.
            string menuTemp=Join(target,@"WorkshopSession\VehicleForge\addons.tsv.")+Guid.NewGuid().ToString("N")+".tmp";
            Require(Local(menuTemp)!="","试车目录过长或包含链接，无法安全写入 F4 菜单。");
            Require(!Directory.Exists(stage) && !Directory.Exists(target),"试车环境目录已存在，请重新操作。");
            Folder(home,"drives");
            var dirs=new[]{"cache","data","logs","shader-replace",@"shader-replace\nvidia-od","mods",
                @"mods\stream",@"mods\rpf","licenses","plugins","profiles","D3D12"};
            var created=new List<string>();
            Folder(drives,id+".tmp");
            try{
                foreach(string dir in dirs)Folder(stage,dir);
                foreach(var file in runner){
                    created.Add(file.Key);
                    CopyChecked(file.Value,Join(stage,file.Key));
                }
                if(import.needD3D)FreshPackage(home,"d3d",zip=>{
                    FreshEntry(zip,"build/native/bin/x64/D3D12Core.dll",stage,@"D3D12\D3D12Core.dll",created);
                    foreach(string name in new[]{"LICENSE.txt","LICENSE-CODE.txt"})
                        FreshEntry(zip,name,stage,@"D3D12\"+name,created);
                });
                Require(Setup.LocalD3D(stage),"试车组件回读失败，请检查磁盘空间。");
                FreshPackage(home,"vise",zip=>{
                    const string root="VISE-Runner-Bundle-0.9.0-windows-x64/";
                    // ViceHook and the F4 menu are owned by Setup.Install.
                    foreach(string name in new[]{"vise_core.dll","xinput1_4.dll","vise-bundle.json",
                        "plugins/vise-vfs.asi","plugins/vise-textures.asi",
                        "profiles/1.0.2.1.json","profiles/natives.1.0.2.1.json",
                        "licenses/VISE.txt","licenses/vicehook.txt","licenses/Luau.txt"})
                        FreshEntry(zip,root+name,stage,name.Replace('/','\\'),created);
                });
                created.AddRange(new[]{Config,"vodka-portable.txt","vise.ini","vise-vfs.ini","workshop-profile.json","bindings.ini",Join("data",Prefs.Ini)});
                current=Scan(d.pair.game,d.pair.runner);
                Require(!TrialBusy() && Setup.CanPrepare(current) && Unchanged(d,current) &&
                    Same.Equals(import.config,ConfigPath(d.pair.runner)),"试车配置已变更，请重新检测。");
                if(progress!=null)CopyProgress(progress,Join(stage,"data"));
                PrepareConfig(d,stage,target,progress,inheritWarm,import:true);
                if(inheritWarm)CopyWarm(d,Join(stage,"cache"));
                current=Scan(d.pair.game,d.pair.runner);
                Require(Setup.CanPrepare(current) && Unchanged(d,current) &&
                    Same.Equals(import.config,ConfigPath(d.pair.runner)) &&
                    ProgressMatches(progress,save=="garage"?import.garageFiles:import.sourceFiles,Join(stage,"data")),
                    "存档或配置刚刚发生变化，请重新检测并确认。");
                Require(Required.All(name=>Has(stage,name)) && Has(stage,@"plugins\vise-textures.asi") &&
                    Local(target)!="" && !TrialBusy(),"试车环境或运行状态已变更，请关闭游戏和启动器后重新检测。");
                Directory.Move(stage,target);
                var result=Scan(d.pair.game,target);
                Require(result.ready && result.isolated && result.portable && !result.locked &&
                    SameBuild(result,d) && result.save==(progress==null?DateTime.MinValue:progress.save) &&
                    (d.canBootstrap?InitialTrial(result,d):Unchanged(d,PreferenceSource(home,result))) &&
                    Same.Equals(result.data,Join(target,"data")) && Same.Equals(result.cache,Join(target,"cache")),
                    "新试车环境回读未通过，保留原有启动配置。");
                return result;
            } catch {
                // Clean up known staged files only. Never traverse links, and
                // never remove a published folder or an unrelated file.
                if(Local(stage)!="" && Directory.Exists(stage)){
                    foreach(string name in created){
                        string path=Join(stage,name);
                        try{if(IsFile(path))File.Delete(path);}catch{}
                    }
                    foreach(string dir in dirs.Reverse().Select(name=>Join(stage,name)).Concat(new[]{stage})){
                        try{if(Local(dir)!="")Directory.Delete(dir);}catch{}
                    }
                }
                throw;
            }
        }
    }
}
