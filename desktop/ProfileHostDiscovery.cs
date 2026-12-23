using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using JsonMap = System.Collections.Generic.Dictionary<string, object>;

namespace Workshop {
    internal static partial class Profile {
        // VISE 0.9.0 scripts/vise-manage.py: the runner, launcher and raw game
        // may all be in different directories. Discovery never starts a program.
        internal static partial class HostDiscovery {
            internal sealed class Candidate {
                public string Root="", Host="", Game="", GameSource="", Evidence="layout", Brand="";
                public DateTime LastUsed;
                public bool FrontActive;
            }
            static readonly Dictionary<string,string> Fronts=new Dictionary<string,string>(Same) {
                {"vodka-launcher","VODKA"},{"AmericasLauncher","AmericasLauncher"},
                {"Ignition","Ignition"},{"LarpLauncher","LarpLauncher"},{"larp-launcher","LarpLauncher"},
                {"LARP Launcher","LarpLauncher"},
                {"XSEmu","XSEmu"},{"VILauncher","VILauncher"},{"ViceLauncher","ViceLauncher"},
                {"MiniXS Launcher","MiniXS Launcher"},{"MiniXS-Launcher","MiniXS Launcher"},
                {"MiniVI Launcher","MiniVI Launcher"},{"MiniVI-Launcher","MiniVI Launcher"},
                {"VIctory-Bogdy-Launcher","VictoryBogdy"}
            };
            static readonly Regex Known=new Regex(
                @"\A(?:(?:larp|cnf-larp|aura|scarlett|thanos|kittygasm|dilih|jaxe|sousa|vodka|gimzzy|gimmzy|minixs|minivi|darner|victory|oceandrive|revictory|nvictory|flint-vi|pengvin).*|bandaid|clancy|ctavi|darlinglucia|fatality|justcity|kestrel-next|kovak|leila|leonida|palmline|port|ravana|revive-runtime|sixmoon|vivid|xcl|whiskey|vice-tay|vesper|foxhound|ditto|xmem|xmem-win|vice)\z",
                RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
            static readonly Regex Excluded=new Regex(
                @"setup|install|crash|updat|launcher|helper|\A(?:unins|vc_redist|build-script-|game_|(?:gta6|gtavi|ignition|xsemu|revive|larpgpufixer|dxc|cargo|rustc)\z)",
                RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
            static bool RunnerName(string stem){return !Excluded.IsMatch(stem) && Known.IsMatch(stem);}
            internal static bool IsRuntime(string path) {
                return !String.IsNullOrEmpty(path)&&RunnerName(Path.GetFileNameWithoutExtension(path));
            }
            static string Family(string name) {
                string brand;
                return Fronts.TryGetValue(name,out brand)?brand:
                    Fronts.Values.FirstOrDefault(v=>Same.Equals(v,name))??"";
            }
            static bool InstallationName(string name) {
                return Family(name)!="" || RunnerName(name) || Same.Equals(name,"app.skuza.vodka") ||
                    Same.Equals(name,"VODKA Launcher") || GameFolder(name);
            }
            static bool GameFolder(string name) {
                return Same.Equals(name,"GTA6")||Same.Equals(name,"GTAVI")||Same.Equals(name,"GTA VI")||
                    Same.Equals(name,"Grand Theft Auto VI");
            }
            internal static bool Hint(string directory) {
                if(String.IsNullOrEmpty(directory)||Local(directory)==""||!Directory.Exists(directory))return false;
                if(Has(directory,"vise_core.dll")||InstallationName(Path.GetFileName(directory))||
                    Has(directory,@"bin\vise_core.dll")||Has(directory,@"engine\vise_core.dll"))return true;
                try {
                    return Directory.EnumerateFiles(directory,"*.exe").Take(64)
                        .Any(p=>Fronts.ContainsKey(Path.GetFileNameWithoutExtension(p)));
                } catch(SystemException){return false;}
            }

            // Only look up the image path for relevant names, never read process
            // memory, command lines, environment blocks or loaded DLLs.
            [DllImport("kernel32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
            static extern bool QueryFullProcessImageNameW(IntPtr process,uint flags,StringBuilder path,ref int count);
            [DllImport("kernel32.dll",ExactSpelling=true)]
            static extern IntPtr OpenProcess(uint access,bool inherit,int id);
            [DllImport("kernel32.dll",ExactSpelling=true)]
            static extern bool CloseHandle(IntPtr handle);
            static string Image(Process process) {
                var handle=OpenProcess(0x1000,false,process.Id); // PROCESS_QUERY_LIMITED_INFORMATION
                if(handle==IntPtr.Zero)return "";
                try {
                    int n=1024;
                    var buffer=new StringBuilder(n);
                    return QueryFullProcessImageNameW(handle,0,buffer,ref n)?buffer.ToString():"";
                } finally {CloseHandle(handle);}
            }
            static string[] ActiveImages() {
                var paths=new HashSet<string>(Same);
                foreach(var p in Process.GetProcesses())using(p)try {
                    string name=p.ProcessName;
                    if(Fronts.ContainsKey(name)||RunnerName(name)){
                        string file=Local(Image(p));
                        if(file!=""&&Same.Equals(Path.GetFileName(file),name+".exe"))paths.Add(file);
                    }
                } catch(SystemException){}
                return paths.ToArray();
            }
            static string[] Binaries(string root) {
                return Directory.EnumerateFiles(root,"*.exe").Take(128)
                    .Where(p=>Same.Equals(Path.GetExtension(p),".exe")&&!Excluded.IsMatch(Path.GetFileNameWithoutExtension(p))&&IsFile(p)).ToArray();
            }
            internal static string[] RunnerFilesAt(string root,string front) {
                try{
                    if(Local(root)=="")return new string[0];
                    var eligible=Binaries(root).Where(f=>!Same.Equals(f,front) &&
                        !Fronts.ContainsKey(Path.GetFileNameWithoutExtension(f)) &&
                        GarageLauncher.WindowsProgram(f)).OrderBy(f=>f,Same).ToArray();
                    var known=eligible.Where(IsRuntime).ToArray();
                    return known.Length>0?known:eligible;
                }catch(SystemException){return new string[0];}
            }
            // Busy also guards writes on access errors. Drive status and audio
            // need positive proof that a runner in this exact folder is active.
            internal static bool Running(string root,string hostPath) {
                root=Local(root);
                if(root==""||!Directory.Exists(root))return false;
                try {
                    var files=new HashSet<string>(RunnerFilesAt(root,hostPath),Same);
                    var names=new HashSet<string>(files.Select(Path.GetFileNameWithoutExtension),Same);
                    if(names.Count==0)return false;
                    bool found=false;
                    foreach(var process in Process.GetProcesses())using(process)try {
                        if(!found&&names.Contains(process.ProcessName)&&files.Contains(Image(process)))found=true;
                    } catch(SystemException){}
                    return found;
                } catch(SystemException){return false;}
            }
            internal static bool Busy(string root) {
                root=Local(root);
                if(root==""||!Directory.Exists(root))return false;
                try {
                    if(Directory.EnumerateFiles(root,"*.exe").Skip(128).Any())return true;
                    var names=new HashSet<string>(Binaries(root).Select(Path.GetFileNameWithoutExtension),Same);
                    if(names.Count==0)return false;
                    bool busy=false;
                    foreach(var p in Process.GetProcesses())using(p)try {
                        if(busy||!names.Contains(p.ProcessName))continue;
                        string path=Image(p);
                        // If Windows denies access we cannot rule out this host.
                        busy=path==""||Same.Equals(Path.GetDirectoryName(path),root);
                    } catch(InvalidOperationException){}
                    return busy;
                } catch(SystemException){return true;}
            }

            // core/src/log_writer.cpp truncates on boot. The header in
            // core/src/core_dll.cpp includes a version before the root.
            static DateTime LastSession(string root) {
                string path=Join(root,"vise.log");
                try {
                    if(!IsFile(path))return DateTime.MinValue;
                    string text;
                    using(var file=new BinaryReader(File.Open(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)))
                        text=Utf8.GetString(file.ReadBytes(1024*1024)).TrimStart('\uFEFF');
                    bool sameRoot=false,matched=false,vfs=false;
                    foreach(string line in text.Split('\n')){
                        string row=line.TrimEnd('\r');
                        if(row.StartsWith("[INFO] vise_core bootstrap started;",StringComparison.Ordinal)) {
                            int pos=row.IndexOf("; root=",StringComparison.Ordinal);
                            sameRoot=pos>=0&&Same.Equals(row.Substring(pos+7).Replace('/','\\').TrimEnd('\\'),root);
                            matched=vfs=false;
                        } else if(sameRoot) {
                            if(row.StartsWith("[INFO] matched target image: build='"+Supported+"' executable='"+Master+"'",StringComparison.OrdinalIgnoreCase))matched=true;
                            if(row=="[INFO] loaded plugin 'vise-vfs.asi'")vfs=true;
                        }
                    }
                    if(sameRoot&&matched&&vfs)return File.GetLastWriteTime(path);
                } catch(SystemException){}
                return DateTime.MinValue;
            }
            static JsonMap ConfigData(string parent,string file) {
                try {return ReadMap(Join(parent,file));}catch(SystemException){return null;}
            }
            static string FirstPath(JsonMap map,params string[] keys) {
                return keys.Select(k=>Local(Get(map,k))).FirstOrDefault(p=>p!="")??"";
            }
            static string GameAt(string path) {
                if(path==""||path==null)return "";
                if(Same.Equals(Path.GetFileName(path),Master))path=Path.GetDirectoryName(path);
                try {if(Has(path,Master)&&Version(path)==Supported)return Local(path);}catch(Exception){}
                return "";
            }
            static string ConfigGame(JsonMap map) {
                if(map==null)return "";
                return GameAt(FirstPath(Child(map,"paths")??map,"gameDir","gamePath","GameDir","GamePath","game_dir","game_path","GameDirectory","GameFolder","GameExe"));
            }
            static string Nearby(string root,string package,string launcher) {
                foreach(var dir in new[]{root,Path.GetDirectoryName(root),package,launcher}.Distinct(Same)) {
                    if(String.IsNullOrEmpty(dir)||dir.Length<=3)continue;
                    foreach(var path in new[]{Join(dir,"Game"),dir}){
                        var game=GameAt(path);
                        if(game!="")return game;
                    }
                }
                return "";
            }

            static string[] Subdirs(string path) {
                if(String.IsNullOrEmpty(path)||!Directory.Exists(path)||Local(path)=="")return new string[0];
                return Children(path).Take(64).ToArray();
            }
            static IEnumerable<string> Layouts(string package) {
                yield return package;
                foreach(string child in new[]{"bin","engine","runtime","nightly","stable","Runner"})yield return Join(package,child);
                foreach(string container in new[]{"","target",@"target\x86_64-pc-windows-msvc",@"runtime\target"})
                    foreach(string output in new[]{"release","diag","dist","fast"})yield return Join(Join(package,container),output);
                foreach(string versions in new[]{@"launcher\versions","versions",@"launcher\nightly"})
                    foreach(string child in Subdirs(Join(package,versions))){
                        yield return child;
                        yield return Join(child,"bin");
                    }
            }
            static IEnumerable<string> Packages(string root,string family,JsonMap map,HashSet<string> exact) {
                if(family=="AmericasLauncher"){
                    foreach(var path in AmericasPackages(root,map,exact).Distinct(Same))yield return path;
                    yield break;
                }
                yield return root;
                string container="",custom="";
                switch(family) {
                    case "XSEmu":container="runners";break;
                    case "VILauncher":container="target";custom=Join(FirstPath(map,"install_dir"),container);break;
                    case "ViceLauncher":container="ports";custom=FirstPath(map,"WorkspaceRoot","workspaceRoot");break;
                    case "MiniXS Launcher":case "MiniVI Launcher":container="builds";break;
                    case "Ignition":case "LarpLauncher":break;
                    default:yield break;
                }
                foreach(string p in Subdirs(Join(root,container)).Concat(Subdirs(custom))){
                    if(family=="ViceLauncher"){
                        yield return Join(p,"app");
                        yield return Join(p,"game");
                    }else yield return p;
                }
            }
            static IEnumerable<string> FrontsAt(string root,string forced) {
                foreach(var pair in Fronts.Where(p=>forced==""||p.Value==forced)) {
                    var path=Join(root,pair.Key+".exe");
                    if(!IsFile(path)||!GarageLauncher.WindowsProgram(path))continue;
                    yield return path;
                }
                if(forced!=""||Local(root)==""||(!Has(root,"vise_core.dll")&&!Has(root,@"bin\vise_core.dll")&&
                    !Has(root,@"engine\vise_core.dll")&&!Has(root,@"runtime\vise_core.dll")))yield break;
                string[] files;
                try{files=Directory.EnumerateFiles(root,"*.exe").Take(64).ToArray();}catch(SystemException){yield break;}
                foreach(var path in files){
                    var name=Path.GetFileNameWithoutExtension(path);
                    if(Fronts.ContainsKey(name)||!name.EndsWith("launcher",StringComparison.OrdinalIgnoreCase)||
                        Regex.IsMatch(name,@"setup|install|updat|unins|crash|helper|^game_",RegexOptions.IgnoreCase))continue;
                    if(IsFile(path)&&GarageLauncher.WindowsProgram(path))yield return path;
                }
            }
            static IEnumerable<string> AppInstalls(string app) {
                // Explicitly probe the known names even on systems where the
                // AppData directory has more entries than our scan limit.
                return Fronts.Keys.Concat(Fronts.Values).Select(name=>Join(app,name))
                    .Concat(Children(app).Where(p=>InstallationName(Path.GetFileName(p))))
                    .Where(Directory.Exists).Distinct(Same);
            }
            internal static IEnumerable<Candidate> Find(IEnumerable<string> extraRoots) {
                var apps=new[]{Environment.SpecialFolder.LocalApplicationData,Environment.SpecialFolder.ApplicationData}
                    .Select(f=>Environment.GetFolderPath(f));
                var common=new[]{Environment.SpecialFolder.ProgramFiles,Environment.SpecialFolder.ProgramFilesX86,
                    Environment.SpecialFolder.DesktopDirectory}.Select(f=>Environment.GetFolderPath(f))
                    .Concat(new[]{Join(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),"Downloads")})
                    .Where(p=>Local(p)!="").SelectMany(AppInstalls);
                return Find((extraRoots??new string[0]).Concat(common),apps,
                    Environment.GetEnvironmentVariable("XSEMU_RUNNERS_DIR"),ActiveImages(),true);
            }
            // Separate inputs allow offline fixture tests without enumerating a
            // player's installations, processes, saves or log contents.
            internal static IEnumerable<Candidate> Find(IEnumerable<string> extraRoots,IEnumerable<string> apps,string xsemu,IEnumerable<string> active,
                bool inspectRenamed=false) {
                var folders=apps.Select(Local).Where(p=>p!="").Distinct(Same).ToArray();
                var search=new Search(active,inspectRenamed,folders);
                foreach(string file in search.Images)search.FromFolder(Path.GetDirectoryName(file));
                foreach(string app in folders) {
                    var programs=AppInstalls(Join(app,"Programs")).ToArray();
                    foreach(string root in AppInstalls(app)){
                        search.Install(root);
                        string brand=Family(Path.GetFileName(root));
                        if(brand!=""&&brand!="VODKA"&&brand!="AmericasLauncher")
                            foreach(string program in programs.Where(p=>Family(Path.GetFileName(p))==brand))
                                foreach(string front in FrontsAt(program,brand))search.Visit(root,brand,front,"");
                    }
                    foreach(string root in programs)search.Install(root);
                    foreach(string vendor in new[]{"app.skuza.vodka","VODKA","larp","VODKA Launcher"}) {
                        var map=Child(ConfigData(Join(app,vendor),Config),"paths");
                        var runtime=Local(Get(map,"larpExe"));
                        if(Same.Equals(Path.GetFileName(runtime),GarageLauncher.Runtime)&&IsFile(runtime))
                            search.Install(Path.GetDirectoryName(runtime),"VODKA",ConfigGame(map));
                    }
                }
                foreach(string package in Subdirs(Local(xsemu)))search.Install(package,"XSEmu");
                foreach(string root in (extraRoots??new string[0]).Take(256))search.FromFolder(root);
                return Preferred(search);
            }
            static IEnumerable<Candidate> Preferred(Search search) {
                return search.Results.Values.GroupBy(c=>c.Root,Same)
                    .SelectMany(group=>group.Any(c=>c.Host!="")?group.Where(c=>c.Host!=""):group);
            }
            // A file picked in the native dialog is a new search anchor.
            // Never attach an unrelated app found elsewhere on the same drive.
            internal static Candidate[] ForSelection(string front,string vise,IEnumerable<string> apps) {
                var search=new Search(new string[0],false,apps.Select(Local).Where(p=>p!="").Distinct(Same).ToArray());
                if(front!="") {
                    var folder=Path.GetDirectoryName(front);
                    string family=Family(Path.GetFileNameWithoutExtension(front));
                    search.Visit(folder,family,front,"");
                }else if(vise!="")search.FromFolder(vise);
                return Preferred(search).Where(c=>(front==""||Same.Equals(c.Host,front)) &&
                    (vise==""||Same.Equals(c.Root,vise))).ToArray();
            }
            internal static Candidate[] Under(string root,bool includeRunner=false) {
                var search=new Search(new string[0],false,AppFolders().ToArray());
                search.Install(root);
                return Preferred(search).Where(c=>includeRunner ||
                    (c.Root.StartsWith(root+"\\",StringComparison.OrdinalIgnoreCase)&&Has(c.Root,"vise_core.dll"))).ToArray();
            }

            sealed class Search {
                internal readonly HashSet<string> Images;
                internal readonly Dictionary<string,Candidate> Results=new Dictionary<string,Candidate>(Same);
                readonly HashSet<string> visited=new HashSet<string>(Same);
                readonly bool inspectRenamed;
                readonly string[] appFolders;
                int probes;
                internal Search(IEnumerable<string> active,bool inspectRenamed,string[] folders){
                    Images=new HashSet<string>(active,Same);
                    this.inspectRenamed=inspectRenamed;
                    appFolders=folders;
                }
                internal void FromFolder(string folder) {
                    string root=Local(folder);
                    if(root=="")return;
                    Install(root);
                    if(!Has(root,"vise_core.dll")||Has(root,"workshop-profile.json"))return;
                    // A running or previously saved runner can be several
                    // levels below a closed portable launcher. Its own layout
                    // must resolve back to this root for the two to be linked.
                    string parent=Path.GetDirectoryName(root);
                    for(int n=0;n<6&&parent!=null&&parent.Length>3;n++,parent=Path.GetDirectoryName(parent)){
                        if(Family(Path.GetFileName(parent))==""&&!FrontsAt(parent,"").Any())continue;
                        Install(parent);
                        break;
                    }
                }
                internal void Install(string path,string forced="",string game="") {
                    string root=Local(path);
                    if(root==""||!Directory.Exists(root)||!visited.Add(root+"|"+forced+"|"+game)||Has(root,"workshop-profile.json"))return;
                    if(GameFolder(Path.GetFileName(root)))
                        foreach(string child in Subdirs(root).Where(p=>InstallationName(Path.GetFileName(p))&&!GameFolder(Path.GetFileName(p))))
                            Install(child);
                    string family=forced!=""?forced:Family(Path.GetFileName(root));
                    var fronts=FrontsAt(root,forced).ToArray();
                    foreach(string front in fronts)Visit(root,Family(Path.GetFileNameWithoutExtension(front)),front,game);
                    if(Directory.Exists(Join(root,"bin")))
                        foreach(string front in FrontsAt(Join(root,"bin"),"LarpLauncher"))
                            Visit(Join(root,"bin"),"LarpLauncher",front,game);
                    if(fronts.Length==0||(family!=""&&!fronts.Any(f=>Family(Path.GetFileNameWithoutExtension(f))==family)))
                        Visit(root,family,"",game);
                }
                internal void Visit(string root,string family,string front,string game) {
                    if(Local(root)==""||Has(root,"workshop-profile.json"))return;
                    if(family=="AmericasLauncher" && front!="") {
                        root=AmericasHome(root,appFolders);
                        if(root==""||Has(root,"workshop-profile.json"))return;
                    }
                    var map=family==""&&front==""?null:ConfigData(root,family=="VODKA"?Config:
                        family=="VILauncher"||family=="ViceLauncher"?"settings.json":"config.json");
                    if(family=="VODKA"){
                        if(front!=""){
                            string selected=ProfileConfig(root,appFolders);
                            if(selected==""){front="";map=null;}
                            else if(!Same.Equals(selected,Join(root,Config)))map=ConfigData(Path.GetDirectoryName(selected),Config);
                        }
                        var runtime=Get(Child(map,"paths"),"larpExe");
                        if(runtime!=""&&!Same.Equals(Local(runtime),Join(root,GarageLauncher.Runtime))){
                            // The selected front end can manage a core elsewhere.
                            // Only use its path to locate VISE, never to start it.
                            var file=Local(runtime);
                            var target=file==""?"":Path.GetDirectoryName(file);
                            if(front!="" && Same.Equals(Path.GetFileName(file),GarageLauncher.Runtime) &&
                                IsFile(file) && GarageLauncher.WindowsProgram(file) &&
                                Has(target,"vise_core.dll") && !Has(target,"workshop-profile.json")){
                                try{Probe(target,target,target,family,front,ConfigGame(map));}
                                catch(SystemException){}
                            }
                            front="";map=null;
                        }
                        if(!Has(root,GarageLauncher.Runtime))front="";
                    }
                    if(game==""&&family!="LarpLauncher")
                        game=family=="AmericasLauncher"?AmericasGame(map):ConfigGame(map);
                    var exact=new HashSet<string>(Same);
                    foreach(string package in Packages(root,family,map,exact)) {
                        if(!Directory.Exists(package)||Local(package)=="")continue;
                        foreach(string folder in exact.Contains(package)?new[]{package}:Layouts(package)) {
                            if(++probes>16384||Results.Count>=80)return;
                            if(Has(folder,"workshop-profile.json"))continue;
                            if(!Has(folder,"vise_core.dll")){
                                // Surface a known runner even before VISE is installed.
                                // ScanVise will report the missing components and disable saving.
                                if(front==""||family=="VODKA"||!Directory.Exists(folder)||Local(folder)=="")continue;
                                try{if(!Binaries(folder).Any(p=>IsRuntime(p)&&GarageLauncher.WindowsProgram(p)))continue;}
                                catch(SystemException){continue;}
                            }
                            try {Probe(folder,package,root,family,front,game);}
                            catch(SystemException){} // A stale or locked installation does not hide others.
                        }
                    }
                }
                void Probe(string folder,string package,string launcher,string family,string front,string game) {
                    // Only unmanaged VISE installs may participate in quick
                    // import. Do not open session logs from locked trial copies.
                    if(Directory.EnumerateFiles(folder,"native*.json").Any()||
                        Has(folder,"workshop-originals-v1.json")||Has(folder,"workshop-originals-pending.json")||
                        Has(folder,@"WorkshopVehicles\joint.json"))return;
                    var files=Binaries(folder);
                    if(files.Length==0)return;
                    bool running=files.Any(Images.Contains);
                    DateTime used=LastSession(folder);
                    bool known=files.Any(IsRuntime);
                    // A bare unpacked bundle is not an installed runtime. A
                    // renamed runner is plausible only in a marked layout.
                    if(!running&&!known&&used==DateTime.MinValue&&
                        !(files.Length==1&&!Has(folder,Master)&&(Has(folder,"xinput1_4.dll")||
                          (Same.Equals(Path.GetFileName(folder),"bin")&&new[]{"config.toml","larp.toml","victory.toml",".larp-root"}
                            .Any(n=>Has(folder,n)||Has(package,n)))||
                          (family=="AmericasLauncher"&&folder.IndexOf(@"\target\",StringComparison.OrdinalIgnoreCase)>=0))))return;
                    if(inspectRenamed&&!running&&!known&&files.Length==1)
                        running=Active(Path.GetFileNameWithoutExtension(files[0]),files[0]);
                    if(family=="VODKA"&&!Same.Equals(folder,launcher))front="";
                    string key=folder+"|"+front;
                    Candidate item;
                    if(!Results.TryGetValue(key,out item)){
                        item=new Candidate{Root=folder,Host=front,FrontActive=Images.Contains(front),LastUsed=used,
                            Evidence=running?"running":used!=DateTime.MinValue?"log":"layout"};
                        Results.Add(key,item);
                    }
                    if(game=="" && (family=="LarpLauncher" || (family=="" && files.Any(IsLarp))))
                        game=LarpGame(folder,package,launcher);
                    if(game=="" && family=="LarpLauncher")game=ConfigGame(ConfigData(launcher,"config.json"));
                    if(game=="")game=ConfigGame(ConfigData(folder,"settings.json"));
                    if(game=="")game=ConfigGame(ConfigData(folder,"config.json"));
                    // Null means an explicit path conflicts or went stale. Do not
                    // silently replace it with another library's game or saves.
                    if(game==null){
                        item.Game="";item.GameSource="conflict";
                    }else if(game!=""||item.Game==""){
                        item.Game=game!=""?game:Nearby(folder,package,launcher);
                        item.GameSource=game!=""?"configured":item.Game==""?"":"nearby";
                    }
                    if(family!="")item.Brand=family;
                }
            }
        }
    }
}
