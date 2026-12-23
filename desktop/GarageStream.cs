using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;

namespace Workshop {
    // Layer 1 [vfs] enabled is independent of Layer 2 enable_stream_overrides.
    internal sealed class GarageStream {
        internal static Func<string,string> OriginalPath=p=>p;
        // The installer may opt in only for an explicitly saved VISE folder.
        // A missing VODKA component must never silently switch a profile.
        internal static Func<string,bool> IsDirect=p=>false;
        internal static Func<string,bool> HostBusy=p=>false;
        internal static Func<string,string,bool> IsRomaTable=(root,file)=>false;
        readonly string runner;
        internal string Root="";
        internal string ModsRoot="", PluginRoot="", BundleVersion="", AddonIssue="";
        internal bool HasMenu, HasTextures;
        internal readonly bool Direct;
        internal string Problem="";
        internal int MaxFiles=65536;
        internal bool StreamReady {get{return Problem.Length==0;}}
        internal bool Ready {get{return StreamReady && !Fixed;}}
        internal string Message {get{return Fixed?"原配置有固定校验清单。请使用独立试车配置安装车辆。":
            !StreamReady?Problem:Direct?"VISE 流式目录已核对，加载结果需在游戏中确认。":"VISE 0.9.0 流式覆盖配置已核对。";}}
        internal bool Fixed;

        internal static bool Running(string root="") {
            foreach(string name in new []{"vodka","larp","vesper","victory","game_scarlett_master"}) {
                var list=Process.GetProcessesByName(name);
                foreach(var process in list)process.Dispose();
                if(list.Length!=0)return true;
            }
            return root!="" && IsDirect(root) && HostBusy(root);
        }
        // VISE 0.9.0 core_config.cpp and vfs_config.hpp both accept keys
        // before the first section. Only VFS has quoted paths and comments
        // that respect quotes. Refuse ambiguous write targets rather than
        // silently falling back to a different directory.
        static string NoComment(string row,bool vfs){
            char quote='\0';
            for(int i=0;i<row.Length;i++){
                char c=row[i];
                if(quote!='\0'){
                    if(c==quote)quote='\0';
                } else if(vfs&&(c=='"'||c=='\''))quote=c;
                else if(c=='#'||c==';')return row.Substring(0,i);
            }
            return row;
        }
        static Dictionary<string,string> Ini(string path,string section) {
            var result=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
            GarageFile.Safe(path);
            GarageNames.Require(!Directory.Exists(path),"VISE 配置路径异常。");
            if(!File.Exists(path))return result;
            bool current=true,vfs=section=="vfs";
            string error="检查 VISE 配置 "+Path.GetFileName(path);
            char[] space=(vfs?" \t\r\v\f":" \t\r").ToCharArray();
            // File.ReadAllText auto-detects UTF-16 even if UTF-8 is requested.
            // The runtime accepts only a UTF-8 BOM. Do not decode a different
            // set of paths than the runner will see.
            string text;
            using(var input=new BinaryReader(File.OpenRead(path))){
                long size=input.BaseStream.Length;
                GarageNames.Require(size<=(vfs?1024:256)*1024,error);
                byte[] bytes=input.ReadBytes((int)size);
                GarageNames.Require(bytes.Length==size,error);
                text=GarageFile.Utf8.GetString(bytes);
            }
            if(text.Length>0&&text[0]=='\uFEFF')text=text.Substring(1);
            GarageNames.Require(text.IndexOf('\0')<0,error);
            foreach(string row in text.Split('\n')){
                string line=NoComment(row,vfs).Trim(space);
                if(line.StartsWith("[",StringComparison.Ordinal)) {
                    GarageNames.Require(line.IndexOf(']')==line.Length-1,error);
                    string key=line.Substring(1,line.Length-2).Trim(space).ToLowerInvariant();
                    current=key==section;
                    GarageNames.Require(vfs||current||key=="luau"||key=="dev_bridge",error);
                    continue;
                }
                if(!current || line=="")continue;
                int sep=line.IndexOf('=');
                if(sep<1)continue;
                string name=line.Substring(0,sep).Trim(space).ToLowerInvariant();
                if(result.ContainsKey(name))throw new InvalidOperationException("配置项重复，请先核对 "+name+"。");
                string value=line.Substring(sep+1).Trim(space);
                if(vfs&&(name=="mods_dir"||name=="stream_dir")){
                    if(value.Length>0&&(value[0]=='"'||value[0]=='\'')){
                        GarageNames.Require(value.Length>=2&&value[value.Length-1]==value[0],error);
                        value=value.Substring(1,value.Length-2).Trim(space);
                    }
                    GarageNames.Require(value.Length>0&&!value.Split('/','\\').Contains(".."),error);
                }
                if(!vfs&&name=="plugins_dir"){
                    GarageNames.Require(value.Length>0&&!Path.IsPathRooted(value)&&!value.Any(Char.IsControl)&&
                        value.IndexOfAny(new[]{':','"'})<0&&!value.Split('/','\\').Contains(".."),error);
                }
                if(vfs&&name=="max_files")GarageNames.Require(Regex.IsMatch(value,@"\A[0-9]+\z"),error);
                result.Add(name,value);
            }
            return result;
        }
        static string Setting(Dictionary<string,string> ini,string key,string fallback) {
            string value;
            return ini.TryGetValue(key,out value)?value:fallback;
        }
        internal string UnderRunner(string folder) {
            GarageNames.Require(folder.Length>0 && !folder.Any(Char.IsControl) && folder.IndexOfAny(new char[]{'%', '*','?',';','#'})<0,
                "VISE 配置目录不明确。");
            string path=Path.GetFullPath(Path.Combine(runner,folder.Replace('/','\\'))).TrimEnd('\\');
            GarageNames.Require(path.StartsWith(runner+"\\",StringComparison.OrdinalIgnoreCase) &&
                !Regex.IsMatch(path.Substring(runner.Length+1),@"^(data|saves|cache|game|logs|plugins|vi-txn-[^\\]+)(\\|$)", RegexOptions.IgnoreCase),
                "工坊仅管理当前启动器下的独立 MOD 目录。");
            GarageFile.Safe(path);
            return path;
        }
        static bool Present(string path) {
            GarageFile.Safe(path);
            return File.Exists(path) && new FileInfo(path).Length>0;
        }
        internal GarageStream(string path):this(path,IsDirect(path)) {}
        internal GarageStream(string path,bool direct) {
            runner=path;
            Direct=direct;
            try {
                GarageFile.Safe(path);
                Fixed=Directory.EnumerateFiles(path,"native*.json").Any();
                var plugins=Setting(Ini(Path.Combine(path,"vise.ini"),"vise"),"plugins_dir","plugins");
                var plugin=Path.GetFullPath(Path.Combine(path,plugins)).TrimEnd('\\');
                GarageNames.Require(plugin.StartsWith(path+"\\",StringComparison.OrdinalIgnoreCase),"VISE 插件目录在启动器外。");
                GarageFile.Safe(plugin);
                PluginRoot=plugin;
                var rootIni=Path.Combine(path,"vise-vfs.ini");
                var pluginIni=Path.Combine(plugin,"vise-vfs.ini");
                GarageFile.Safe(rootIni);
                GarageFile.Safe(pluginIni);
                GarageNames.Require(!Directory.Exists(rootIni)&&!Directory.Exists(pluginIni),"VISE 配置路径异常。");
                GarageNames.Require(!File.Exists(rootIni) || !File.Exists(pluginIni),"存在两份 VISE 流式配置，无法确定实际加载目录。");
                var ini=Ini(File.Exists(rootIni)?rootIni:pluginIni,"vfs");
                Root=UnderRunner(Setting(ini,"stream_dir","mods/stream"));
                if(direct) {
                    string relative=Root.Substring(path.Length+1);
                    GarageNames.Require(!Regex.IsMatch(relative,@"^(WorkshopVehicles|WorkshopSession|profiles|scripts|mods\\(VIWorkshop|textures))($|\\)",RegexOptions.IgnoreCase) &&
                        !File.Exists(Root) && !String.Equals(Root,plugin,StringComparison.OrdinalIgnoreCase) &&
                        !Root.StartsWith(plugin+"\\",StringComparison.OrdinalIgnoreCase) && !plugin.StartsWith(Root+"\\",StringComparison.OrdinalIgnoreCase),
                        "VISE 流式目录与其他组件冲突。");
                    HasMenu=Present(Path.Combine(plugin,"vise-menu.asi"));
                    HasTextures=Present(Path.Combine(plugin,"vise-textures.asi"));
                    if(!new[]{"true","1","yes","on"}.Contains(Setting(ini,"enabled","true"),StringComparer.OrdinalIgnoreCase))
                        AddonIssue="VISE 已关闭文件覆盖，独立车需要 [vfs] enabled=true。";
                    else {
                        try { ModsRoot=UnderRunner(Setting(ini,"mods_dir","mods")); }
                        catch { AddonIssue="无法确认 VISE 的 mods_dir，请核对文件覆盖设置。"; }
                    }
                } else ModsRoot=Path.Combine(path,@"mods\rpf");
                int limit;
                GarageNames.Require(Int32.TryParse(Setting(ini,"max_files","65536"),out limit) && limit>=16 && limit<=524288,
                    "VISE 流式文件数限制无效。");
                MaxFiles=limit;
                if(!new[]{"true","1","yes","on"}.Contains(Setting(ini,"enable_stream_overrides","true"),StringComparer.OrdinalIgnoreCase)){
                    Problem=direct?"请在 vise-vfs.ini 中开启 enable_stream_overrides。":"VISE 流式覆盖已关闭，请先在启动器启用。";return;
                }
                var manifest=Path.Combine(path,"vise-bundle.json");
                GarageFile.Safe(manifest);
                var files=new List<string>{Path.Combine(path,"vise_core.dll"),Path.Combine(plugin,"vise-vfs.asi")};
                if(!direct)files.AddRange(new[]{manifest,Path.Combine(path,"xinput1_4.dll")});
                foreach(string file in files) {
                    if(!Present(file)) {
                        Problem=direct?"VISE 缺少必要文件。 "+Path.GetFileName(file):
                            "启动器缺少已启用的 "+Path.GetFileName(file)+"，请检查 VISE 安装。";return;
                    }
                }
                // A host may load VISE itself, with no proxy or bundle manifest.
                // A present manifest, even an invalid one, is authoritative.
                if(direct && !File.Exists(manifest) && !Directory.Exists(manifest))return;
                var bundle=GarageFile.Json.Deserialize<Dictionary<string,object>>(
                    GarageFile.Read(manifest,128*1024));
                BundleVersion=GarageFile.Get(bundle,"version");
                if(BundleVersion!="0.9.0" || GarageFile.Get(bundle,"target_build")!="1.0.2.1")
                    Problem="此版本仅核对过 VISE 0.9.0 和游戏 1.0.2.1。";
            } catch(Exception e) { Problem="无法确认流式安装配置。"+e.Message; }
        }
        internal string Destination(string id){return Path.Combine(Root,"VIWorkshop_"+GarageNames.Valid(id));}
        internal string AddonFolder {get{return Path.Combine(Root,"vi-workshop-addons");}}
        internal static Dictionary<string,string> Snapshot(string folder,bool addon) {
            var result=new Dictionary<string,string>();
            GarageFile.Safe(folder);
            foreach(string file in Directory.EnumerateFileSystemEntries(folder)) {
                GarageFile.Safe(file);
                if(Directory.Exists(file)) {
                    GarageNames.Require(addon && (Path.GetFileName(file)=="addon" || Path.GetFileName(file)=="VehicleForge"),
                        "检测到额外目录，保留当前文件。");
                    foreach(string item in Directory.EnumerateFileSystemEntries(file)) {
                        GarageNames.Require(File.Exists(item),"检测到额外目录，保留当前文件。");
                        result.Add(Path.GetFileName(file)+"/"+Path.GetFileName(item),GarageFile.HashFile(item));
                    }
                } else result.Add(Path.GetFileName(file),GarageFile.HashFile(addon?OriginalPath(file):file));
            }
            return result;
        }
        internal static bool Matches(string folder,GarageVersion version) {
            GarageFile.Safe(folder);
            if(!Directory.Exists(folder))return false;
            try {
                var files=Snapshot(folder,version==null?false:version.IsSet);
                return files.Count==version.Files.Count && files.All(f=>version.Files.ContainsKey(f.Key) && version.Files[f.Key]==f.Value);
            } catch(InvalidOperationException){return false;}
        }
        internal string Conflict(string id,GarageVersion next,GarageVersion old) {
            if(Root=="")return Problem;
            string target=next.IsSet?AddonFolder:Destination(id);
            GarageFile.Safe(target);
            if(old!=null) {
                if(!Matches(target,old))return "工坊安装的车辆已在外部更改，请先备份并核对，未覆盖任何文件。";
            } else if(Directory.Exists(target) || File.Exists(target))return "安装位置已被占用，请先检查 "+target;
            if(!Directory.Exists(Root))return "";
            int count=next.Files.Count;
            var expected=new HashSet<string>(next.Files.Keys.Select(Path.GetFileName),StringComparer.OrdinalIgnoreCase);
            foreach(string n in next.Files.Keys.Select(Path.GetFileName)) {
                if(n.EndsWith(".zft",StringComparison.Ordinal))
                    expected.Add(GarageNames.Model(Path.GetFileNameWithoutExtension(n)).ToString("x16")+".zft");
                if(n.EndsWith(".zmt",StringComparison.Ordinal))
                    expected.Add(GarageNames.Meta(Path.GetFileNameWithoutExtension(n)).ToString("x8")+".zmt");
            }
            var pending=new Stack<string>();pending.Push(Root);
            int scanned=0;
            while(pending.Count>0){
                var dir=pending.Pop();
                foreach(var entry in Directory.EnumerateFileSystemEntries(dir)) {
                    if(++scanned>524288) return "流式目录过大，无法安全核查冲突。";
                    var attr=File.GetAttributes(entry);
                    if((attr&FileAttributes.ReparsePoint)!=0)return "流式目录中存在链接，无法确认冲突。";
                    if(String.Equals(entry,target,StringComparison.OrdinalIgnoreCase) && old!=null)continue;
                    if((attr&FileAttributes.Directory)!=0){pending.Push(entry);continue;}
                    string name=Path.GetFileName(entry);
                    if(next.IsSet&&expected.Contains(name)&&IsRomaTable(runner,entry))continue;
                    if(expected.Contains(name) || expected.Contains(Regex.Replace(name,@"^0[xX]","")))return "已有 MOD 占用同一资源，无法同时加载。\n"+entry;
                    if(++count>MaxFiles)return "流式资源数量可能超过 VISE 限制。";
                }
            }
            return "";
        }
    }
}
