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
        internal static Func<string,string,bool> IsRomaTable=(root,file)=>false;
        readonly string runner;
        internal string Root="";
        internal string Problem="";
        int MaxFiles=65536;
        internal bool StreamReady {get{return Problem.Length==0;}}
        internal bool Ready {get{return StreamReady && !Fixed;}}
        internal string Message {get{return Fixed?"原配置有固定校验清单。请使用独立试车配置安装车辆。":
            StreamReady?"VISE 0.9.0 流式覆盖配置已核对。":Problem;}}
        internal bool Fixed;

        internal static bool Running() {
            foreach(string name in new []{"vodka","larp","vesper","victory","game_scarlett_master"}) {
                var list=Process.GetProcessesByName(name);
                foreach(var process in list)process.Dispose();
                if(list.Length!=0)return true;
            }
            return false;
        }
        static Dictionary<string,string> Ini(string path,string section) {
            var result=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
            if(!File.Exists(path))return result;
            bool current=false;
            foreach(string row in GarageFile.Read(path,128*1024).Split('\n')){
                var line=row.Trim();
                if(line.StartsWith("[",StringComparison.Ordinal)) {
                    current=String.Equals(line,"["+section+"]",StringComparison.OrdinalIgnoreCase);continue;
                }
                if(!current || line=="" || line.StartsWith("#") || line.StartsWith(";"))continue;
                int sep=line.IndexOf('=');
                if(sep<1)continue;
                var name=line.Substring(0,sep).Trim();
                if(result.ContainsKey(name))throw new InvalidOperationException("配置项重复，请先核对 "+name+"。");
                string value=line.Substring(sep+1).Trim().Trim('"');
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
        internal GarageStream(string path) {
            runner=path;
            try {
                Fixed=Directory.EnumerateFiles(path,"native*.json").Any();
                var plugins=Setting(Ini(Path.Combine(path,"vise.ini"),"vise"),"plugins_dir","plugins");
                var plugin=Path.GetFullPath(Path.Combine(path,plugins));
                GarageNames.Require(plugin.StartsWith(path+"\\",StringComparison.OrdinalIgnoreCase),"VISE 插件目录在启动器外。");
                GarageFile.Safe(plugin);
                var rootIni=Path.Combine(path,"vise-vfs.ini");
                var pluginIni=Path.Combine(plugin,"vise-vfs.ini");
                GarageNames.Require(!File.Exists(rootIni) || !File.Exists(pluginIni),"存在两份 VISE 流式配置，无法确定实际加载目录。");
                var ini=Ini(File.Exists(rootIni)?rootIni:pluginIni,"vfs");
                Root=UnderRunner(Setting(ini,"stream_dir","mods/stream"));
                int limit;
                GarageNames.Require(Int32.TryParse(Setting(ini,"max_files","65536"),out limit) && limit>=16 && limit<=524288,
                    "VISE 流式文件数限制无效。");
                MaxFiles=limit;
                if(!new[]{"true","1","yes","on"}.Contains(Setting(ini,"enable_stream_overrides","true"),StringComparer.OrdinalIgnoreCase)){
                    Problem="VISE 流式覆盖已关闭，请先在启动器启用。";return;
                }
                foreach(string file in new[]{Path.Combine(path,"vise-bundle.json"),Path.Combine(path,"vise_core.dll"),
                    Path.Combine(path,"xinput1_4.dll"),Path.Combine(plugin,"vise-vfs.asi")}) {
                    GarageFile.Safe(file);
                    if(!File.Exists(file) || new FileInfo(file).Length==0) {
                        Problem="启动器缺少已启用的 "+Path.GetFileName(file)+"，请检查 VISE 安装。";return;
                    }
                }
                var bundle=GarageFile.Json.Deserialize<Dictionary<string,object>>(
                    GarageFile.Read(Path.Combine(path,"vise-bundle.json"),128*1024));
                if(GarageFile.Get(bundle,"version")!="0.9.0" || GarageFile.Get(bundle,"target_build")!="1.0.2.1")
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
