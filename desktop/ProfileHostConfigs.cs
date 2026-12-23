using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using JsonMap = System.Collections.Generic.Dictionary<string, object>;

namespace Workshop {
    internal static partial class Profile {
        internal static partial class HostDiscovery {
            internal static bool LarpFront(string name){return Family(Path.GetFileNameWithoutExtension(name))=="LarpLauncher";}
            internal static JsonMap ReadLocalConfig(string file){
                try{return ReadMap(file);}catch(SystemException){return null;}
            }
            internal static JsonMap AmericasConfig(string root){
                return ReadLocalConfig(AmericasConfigFile(root));
            }
            internal static string AmericasConfigFile(string root){return Join(AmericasHome(root,AppFolders().ToArray()),"config.json");}
            // Only read path hints. Never treat a runner, marker, command or
            // executable path in a settings file as a launcher to start.
            static string[] HintLines(string root,string name) {
                try {
                    var file=Join(root,name);
                    if(IsFile(file) && new FileInfo(file).Length<=32768)
                        return File.ReadAllLines(file,Utf8);
                } catch(SystemException){}
                return new string[0];
            }
            static bool IsLarp(string file) {
                var name=Path.GetFileNameWithoutExtension(file);
                return name.StartsWith("larp",StringComparison.OrdinalIgnoreCase) ||
                    name.StartsWith("cnf-larp",StringComparison.OrdinalIgnoreCase);
            }
            static string LarpGame(string folder,string package,string launcher) {
                // The launcher can sit beside bin or inside it. A nested
                // package's own selection takes precedence over the common one.
                var home=Same.Equals(Path.GetFileName(folder),"bin")?Path.GetDirectoryName(folder):folder;
                foreach(var root in new[]{home,package,launcher}.Distinct(Same)) {
                    if(Local(root)=="")continue;
                    var line=HintLines(root,"game-dir.txt").FirstOrDefault();
                    if(line==null)continue;
                    if(String.IsNullOrWhiteSpace(line))continue;
                    var game=GameAt(Local(line.Trim().Trim('"')));
                    return game==""?null:game;
                }
                return "";
            }

            static string AmericasHome(string root,string[] apps) {
                if(Has(root,"portable.txt"))return Local(Join(root,@"LauncherData\AmericasLauncher"));
                var normal=apps.Select(a=>Local(Join(a,"AmericasLauncher")))
                    .FirstOrDefault(p=>Has(p,"config.json")||Directory.Exists(Join(p,"sources"))||Directory.Exists(Join(p,"releases")));
                return normal??root;
            }
            static string AmericasGame(JsonMap map) {
                var folder=Local(Get(map,"GameFolder"));
                var exe=Local(Get(map,"GameExe"));
                if(Get(map,"GameFolder")==""&&Get(map,"GameExe")=="")return ConfigGame(map);
                if((Get(map,"GameFolder")!=""&&folder=="") || (Get(map,"GameExe")!="" && exe=="") ||
                    (exe!="" && (!Same.Equals(Path.GetFileName(exe),Master) ||
                        (folder!=""&&!Same.Equals(folder,Path.GetDirectoryName(exe))))))return null;
                var game=GameAt(folder!=""?folder:exe);
                return game==""?null:game;
            }
            static string RuntimeRoot(string file) {
                file=Local(file);
                if(file==""||!Same.Equals(Path.GetExtension(file),".exe")||!IsFile(file)||
                    Excluded.IsMatch(Path.GetFileNameWithoutExtension(file))||!GarageLauncher.WindowsProgram(file))return "";
                return Path.GetDirectoryName(file);
            }
            static string MarkedRuntime(string root,string relative) {
                try {
                    if(String.IsNullOrWhiteSpace(relative)||Path.IsPathRooted(relative))return "";
                    var path=Local(Join(root,relative));
                    if(path.StartsWith(root+"\\",StringComparison.OrdinalIgnoreCase))return RuntimeRoot(path);
                } catch(SystemException){}
                return "";
            }
            static IEnumerable<string> AmericasPackages(string root,JsonMap map,HashSet<string> exact) {
                // A configured link supersedes a downloaded release with the
                // same id. An inactive release must not shadow a source build.
                var claimed=new HashSet<string>(Same);
                var linked=Child(map,"LinkedRunners");
                if(linked!=null)foreach(var pair in linked.Take(80)) {
                    if(!claimed.Add(pair.Key))continue;
                    var dir=RuntimeRoot(pair.Value as string);
                    if(dir!=""){exact.Add(dir);yield return dir;}
                }
                foreach(string key in new[]{"CnfFolder","CnfCommunityFolder","CnfAmdFolder","CnfGimzzyFolder",
                        "DarnerFolder","ReVIctoryFolder","MiniXsFolder","FoxHoundFolder","VodkaInstallDir"}){
                    var dir=Local(Get(map,key));
                    if(dir!="" && Directory.Exists(dir))yield return dir;
                }
                foreach(string name in new[]{"CNF-Larp","CNF-Larp-Community","CNF-Larp-AMD"}){
                    var key=name=="CNF-Larp"?"CnfFolder":name=="CNF-Larp-Community"?"CnfCommunityFolder":"CnfAmdFolder";
                    var dir=Join(Path.GetDirectoryName(root),name);
                    if(Get(map,key)=="" && Same.Equals(Path.GetFileName(root),"AmericasLauncher") && Directory.Exists(dir))yield return dir;
                }
                var custom=FirstPath(map,"CustomRunnersDir","customRunnersDir");
                var builds=Get(map,"CustomRunnersDir")==""&&Get(map,"customRunnersDir")==""?root:custom;
                foreach(var release in Subdirs(Join(builds,"releases"))){
                    string id=Path.GetFileName(release),exe="",active="";
                    if(claimed.Contains(id))continue;
                    foreach(var line in HintLines(release,".al-release.txt")){
                        int i=line.IndexOf('=');
                        if(i<=0)continue;
                        var key=line.Substring(0,i).Trim();
                        if(Same.Equals(key,"active"))active=line.Substring(i+1).Trim();
                        if(Same.Equals(key,"exe"))exe=line.Substring(i+1).Trim();
                    }
                    var dir=active=="0"?"":MarkedRuntime(release,exe);
                    if(dir!=""&&claimed.Add(id)){exact.Add(dir);yield return dir;}
                }
                foreach(var source in Subdirs(Join(builds,"sources"))){
                    if(claimed.Contains(Path.GetFileName(source)))continue;
                    var marker=HintLines(source,".al-exe.txt").FirstOrDefault();
                    var dir=marker==null?"":MarkedRuntime(source,marker.Trim());
                    if(dir!=""){exact.Add(dir);yield return dir;}
                    else yield return source;
                }
                yield return root;
            }
        }
    }
}
