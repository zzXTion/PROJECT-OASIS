using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Windows.Forms;
using JsonMap = System.Collections.Generic.Dictionary<string,object>;

namespace Workshop {
    internal static partial class Profile {
        const string HostMeta="oasis-host.json";
        const string HostBusy="请先关闭使用这套环境的游戏和启动器。";
        const string ChangedHost="运行程序、配置或存档已改变，请重新检查。";
        static bool HostCopy(string root) {
            try {
                if(Local(root)==""||!Same.Equals(Path.GetFileName(root),"bin"))return false;
                string folder=Path.GetDirectoryName(root);
                Guid id;
                return Same.Equals(Path.GetExtension(folder),".vi") &&
                    Guid.TryParseExact(Path.GetFileNameWithoutExtension(folder),"N",out id) &&
                    Same.Equals(Path.GetFileName(Path.GetDirectoryName(folder)),"drives") &&
                    Same.Equals(Get(ReadMap(Join(folder,HostMeta)),"root"),root);
            } catch(SystemException){return false;}
        }
        static bool OwnCopy(string home,string root) {
            return HostCopy(root)&&Same.Equals(Path.GetDirectoryName(Path.GetDirectoryName(root)),Join(home,"drives"));
        }
        static IEnumerable<HostDiscovery.Candidate> HostCopies(string home) {
            foreach(string folder in Children(Join(home,"drives"))){
                string root=Join(folder,"bin");
                if(!OwnCopy(home,root)||!Has(root,"vise_core.dll"))continue;
                JsonMap meta;
                try{meta=ReadMap(Join(folder,HostMeta));}catch(SystemException){continue;}
                var front=Local(Get(meta,"front"));
                if(front!=""&&!Same.Equals(Path.GetDirectoryName(front),folder) && !Same.Equals(Path.GetDirectoryName(front),root))front="";
                if(HostStamp(front)=="")front="";
                yield return new HostDiscovery.Candidate{Root=root,Host=front,Game=Local(Get(meta,"game")),GameSource="saved"};
            }
        }
        sealed class HostOffer {
            internal string id,token,home,frontHash,configStamp,save,data,cache;
            internal string[] programs,hashes;
            internal bool warm;
        }
        static HostOffer pendingHost;
        static string HostSettingsStamp(Report d) {
            var root=d.pair.runner;
            var folder=d.HostPath==""?root:Path.GetDirectoryName(d.HostPath);
            var files=new List<string>{Join(root,"vise.ini"),Join(root,"vise-vfs.ini"),Join(root,@"plugins\vise-vfs.ini"),
                Join(root,"config.json"),Join(root,"settings.json"),Join(folder,"config.json"),Join(folder,"settings.json"),
                Join(folder,"game-dir.txt"),Join(folder,"portable.txt"),Join(root,"vodka-portable.txt")};
            if(Same.Equals(Path.GetFileName(root),"bin"))files.Add(Join(Path.GetDirectoryName(root),"game-dir.txt"));
            if(Same.Equals(Path.GetFileName(d.HostPath),Launcher))files.Add(ConfigPath(folder));
            if(Same.Equals(d.HostName,"AmericasLauncher"))files.Add(HostDiscovery.AmericasConfigFile(folder));
            return String.Join("\n",files.Distinct(Same).Select(p=>
                !IsFile(p)?"":p+"|"+(new FileInfo(p).Length<=1048576?GarageFile.HashFile(p):"oversize")));
        }
        static void RequireSource(Report d,string id) {
            Require(d!=null&&d.directVise&&d.id==id&&!d.requiresSelection&&!d.locked &&
                Local(d.pair.runner)!=""&&Directory.Exists(d.pair.runner),ReviewVise);
            Require(!HostActive(d.HostPath)&&!HostDiscovery.Busy(d.pair.runner)&&!TrialGameRunning(),HostBusy);
        }
        static string DataFolder(string root,string kind) {
            string baseDir=Same.Equals(Path.GetFileName(root),"bin")?Path.GetDirectoryName(root):root;
            foreach(var folder in new[]{baseDir,root}.Distinct(Same)){
                string dir=Local(Join(folder,kind));
                if(Directory.Exists(dir))return dir;
            }
            return "";
        }
        static object HostTrial(string home,string id,string pick="") {
            var d=Draft;
            RequireSource(d,id);
            string root=d.pair.runner;
            var programs=HostDiscovery.RunnerFilesAt(root,d.HostPath);
            Require(programs.Length!=0,"请选择包含运行程序的 VISE 目录。");
            var source=new Report{data=DataFolder(root,"data"),cache=DataFolder(root,"cache")};
            if(Has(root,Launcher)&&Has(root,GarageLauncher.Runtime)&&!HostCopy(root)){
                var profile=Scan(d.pair.game,root);
                if(profile.matched&&profile.launcherCompatible){source.data=profile.data;source.cache=profile.cache;}
            }
            if(pick!=""){
                Require(pendingHost!=null&&pendingHost.id==id&&pendingHost.home==home&&(pick=="data"||pick=="cache"),ReviewVise);
                source.data=pendingHost.data;source.cache=pendingHost.cache;
                using(var dialog=new FolderBrowserDialog()){
                    dialog.ShowNewFolderButton=false;
                    dialog.Description=pick=="data"?LocalText("选择包含 7952987A 的数据目录","Select the data folder containing 7952987A"):
                        LocalText("选择预热缓存目录","Select the shader cache folder");
                    dialog.SelectedPath=pick=="data"?source.data:source.cache;
                    if(dialog.ShowDialog()!=DialogResult.OK)return null;
                    var dir=Local(dialog.SelectedPath);
                    Require(dir!=""&&Directory.Exists(dir),ReviewVise);
                    if(pick=="data")source.data=dir;else source.cache=dir;
                }
            }
            var save=source.data==""?DateTime.MinValue:LatestSave(source.data);
            bool warm=HasWarm(source);
            var t=new HostOffer{id=id,home=home,token=Guid.NewGuid().ToString("N"),
                data=source.data,cache=source.cache,save=save==DateTime.MinValue?"":SaveInventory(source.data),warm=warm,
                programs=programs,hashes=programs.Select(GarageFile.HashFile).ToArray(),
                configStamp=HostSettingsStamp(d),frontHash=d.hostStamp==""?"":GarageFile.HashFile(d.HostPath)};
            pendingHost=t;
            return new{t.token,t.programs,t.data,t.cache,sourceSave=Stamp(save),hasWarm=warm,
                hasD3D=Has(root,@"D3D12\D3D12Core.dll"),hasMenu=HostMenuReady(root)};
        }
        static object PickHostSource(string home,JsonMap args) {
            Require(pendingHost!=null&&pendingHost.token==Get(args,"token"),ReviewVise);
            return HostTrial(home,Get(args,"id"),Get(args,"kind"));
        }
        static void CheckOffer(Report d,HostOffer t,int index,bool saves) {
            RequireSource(d,t.id);
            Require(t.configStamp==HostSettingsStamp(d)&&GarageFile.HashFile(t.programs[index])==t.hashes[index] &&
                (t.frontHash==""|| (d.hostStamp==HostStamp(d.HostPath)&&GarageFile.HashFile(d.HostPath)==t.frontHash)) &&
                (!saves||SaveInventory(t.data)==t.save),ChangedHost);
            if(t.frontHash!="")PinHost(d,RecheckDirect(d,d.pair.game,d.pair.menuRoot));
        }
        // Only portable layouts whose copied front end resolves to the new
        // runtime are linked. All other front ends stay on their original paths.
        static string CopyFront(Report d,HostOffer t,string stage,string final,string runtime) {
            if(t.frontHash=="")return "";
            string src=d.pair.runner,name=Path.GetFileName(d.HostPath),folder=Path.GetDirectoryName(d.HostPath);
            string bin=Join(stage,"bin"),target=Join(final,"bin");
            if(Same.Equals(name,Launcher)&&Same.Equals(runtime,GarageLauncher.Runtime)){
                CopyChecked(d.HostPath,Join(bin,name));
                var map=HostDiscovery.ReadLocalConfig(ConfigPath(src));
                var launch=Prefs.Launch(Child(map,"launch")??new JsonMap());
                launch["disableNativeMods"]=false;
                var cfg=new JsonMap{{"launch",launch},{"activeProfile","Profile 1"},{"profiles",new JsonMap()},
                    {"paths",new{gameDir=d.pair.game,larpExe=Join(target,runtime),modsDir=Join(target,"mods"),
                        dataDir=Join(final,"data"),cacheDir=Join(final,"cache"),shaderReplace=Join(target,"shader-replace"),bindings=""}}};
                if(map!=null)Prefs.Appearance(map,cfg);
                Atomic(Join(bin,Config),Json.Serialize(cfg));
                Atomic(Join(bin,"vodka-portable.txt"),"");
                return Join(target,name);
            }
            if(Same.Equals(name,"AmericasLauncher.exe")){
                var origin=HostDiscovery.AmericasConfig(folder);
                var links=Child(origin,"LinkedRunners");
                var id=links==null?"":links.Keys.FirstOrDefault(k=>Same.Equals(Local(Get(links,k)),Join(src,runtime)));
                if(String.IsNullOrEmpty(id))return "";
                CopyChecked(d.HostPath,Join(stage,name));
                Atomic(Join(stage,"portable.txt"),"");
                Folder(stage,@"LauncherData\AmericasLauncher");
                var selected=new JsonMap{{id,Join(target,runtime)}};
                Atomic(Join(stage,@"LauncherData\AmericasLauncher\config.json"),Json.Serialize(new{
                    GameFolder=d.pair.game,GameExe=Join(d.pair.game,Master),SelectedRunnerId=id,LinkedRunners=selected}));
                return Join(final,name);
            }
            if((Same.Equals(folder,src)||Same.Equals(Join(folder,"bin"),src)) && HostDiscovery.LarpFront(name)){
                CopyChecked(d.HostPath,Join(stage,name));
                if(d.compatible)Atomic(Join(stage,"game-dir.txt"),d.pair.game+"\r\n");
                return Join(final,name);
            }
            return "";
        }
        static object ApplyHostTrial(string home,JsonMap args) {
            var t=pendingHost;pendingHost=null;
            int index;
            Require(t!=null&&t.home==home&&t.token==Get(args,"token")&&Get(args,"id")==t.id,ReviewVise);
            Require(Int32.TryParse(Get(args,"program"),out index)&&index>=0&&index<t.programs.Length,ReviewVise);
            var d=Draft;
            bool saves=Get(args,"save")=="inherit",warm=Get(args,"warm")=="inherit",
                menu=Get(args,"menu")=="yes",d3d=Get(args,"d3d")=="yes";
            Require((saves?t.save!="":Get(args,"save")=="fresh")&&(!warm||t.warm),ReviewVise);
            CheckOffer(d,t,index,saves);
            var source=d.pair.runner;
            string id=Guid.NewGuid().ToString("N"),parent=Join(home,"drives"),
                stage=Join(parent,id+".tmp"),final=Join(parent,id+".vi"),bin=Join(stage,"bin"),target=Join(final,"bin");
            string runtime=Path.GetFileName(t.programs[index]);
            var plan=new Dictionary<string,string>(Same){{Join("bin",runtime),t.programs[index]}};
            foreach(var name in GraphicsRuntime.Concat(RunnerLicenses).Concat(HostComponentFiles(source,d3d)).Distinct(Same))
                if(Has(source,name))plan[Join("bin",name)]=Join(source,name);
            if(saves)AddSaves(t.data,plan);
            Require(plan.Values.All(IsFile)&&new DriveInfo(home.Substring(0,3)).AvailableFreeSpace>
                plan.Values.Sum(f=>new FileInfo(f).Length)+(512L<<20),"磁盘空间不足或运行文件已改变。");
            Require(!Directory.Exists(stage)&&!Directory.Exists(final)&&Local(stage)!=""&&Local(final)!="",ReviewVise);
            Folder(home,"drives");Folder(stage,"bin");Folder(stage,"data");Folder(stage,"cache");
            foreach(var item in plan)CopyChecked(item.Value,Join(stage,item.Key));
            if(warm)CopyWarm(new Report{cache=t.cache},Join(stage,"cache"));
            var picture=Prefs.ForSlot(Join(stage,"data"),t.data,null);
            if(picture!=null)picture.Publish();
            string front=CopyFront(d,t,stage,final,runtime);
            using(HostComponentStage(home,stage,bin)){HostComponents(bin,d3d,menu);}
            CheckOffer(d,t,index,saves);
            Require(!saves||SaveInventory(Join(stage,"data"))==t.save,ChangedHost);
            Require(GarageFile.HashFile(Join(bin,runtime))==t.hashes[index]&&
                (front==""||GarageFile.HashFile(Join(stage,front.Substring(final.Length+1)))==t.frontHash),ChangedHost);
            Atomic(Join(stage,HostMeta),Json.Serialize(new{root=target,source,game=d.pair.game,front,runtime,menu,originalData=t.data}));
            Require(Local(stage)==stage&&Local(final)==final&&!Directory.Exists(final),ChangedHost);
            Directory.Move(stage,final);
            var copy=WithHost(ScanVise(d.pair.game,target),front,"");
            Require(OwnCopy(home,target)&&copy.ready,ReviewVise);
            if(front!="")PinHost(copy,copy);
            // Creation and activation are separate. The player can inspect the
            // new paths and menu target before changing their saved profile.
            copy.quick=true;
            Remember(copy);
            return Describe(home,copy);
        }
        static object MergeHostSettings(string home,string id) {
            var d=Draft;
            RequireSource(d,id);
            Require(OwnCopy(home,d.pair.runner)&&CurrentPaths(home,d),ReviewVise);
            string folder=Path.GetDirectoryName(d.pair.runner),dest=Join(folder,"data");
            var source=Local(Get(ReadMap(Join(folder,HostMeta)),"originalData"));
            Require(source!=""&&Local(dest)!=""&&Has(source,Prefs.Ini),"没有找到可补齐的游戏设置。");
            var edit=Prefs.ForSlot(dest,source,null);
            if(edit==null)return new{changed=false};
            if(edit.Before!=null)CopyChecked(edit.PathName,Join(folder,@"settings-backups\"+Guid.NewGuid().ToString("N")+".ini"));
            try{edit.Publish();}catch{edit.Undo();throw;}
            return new{changed=true};
        }
    }
}
