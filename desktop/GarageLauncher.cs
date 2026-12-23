using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using Map = System.Collections.Generic.Dictionary<string,object>;

namespace Workshop {
    // Shared by profile discovery and standalone garage operations. This is a
    // layout check, not proof that a particular build loaded a mod in game.
    internal sealed class GarageLauncher {
        internal const string Name="vodka-launcher.exe", Runtime="vodka.exe";
        internal const string Missing="请选择同时包含 vodka-launcher.exe 和 vodka.exe 的本机目录。";
        internal const string Settings="请在 VODKA 中保存游戏路径和启动设置，关闭启动器后重新检测。";
        internal string Version="", RuntimeVersion="", Issue=Missing;
        internal bool Found;
        const uint Binary64=6;
        [DllImport("kernel32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
        static extern bool GetBinaryTypeW(string path,out uint type);
        internal static bool WindowsProgram(string path) {
            uint type;
            return GetBinaryTypeW(path,out type) && (type==0 || type==Binary64);
        }
        static readonly Regex Release=new Regex(
            @"\A[vV]?(?<core>(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,4}))(?:\.0)?(?<pre>-[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?(?:\+[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?\z");
        static string Build(string value) {
            if(value==null || value.Length>80)return "";
            var m=Release.Match(value);
            return m.Success ? m.Groups["core"].Value+m.Groups["pre"].Value : "";
        }
        static Map Section(Map cfg,string key) {
            object v;
            return cfg!=null && cfg.TryGetValue(key,out v)?v as Map:null;
        }
        static bool LocalPath(string path) {
            if(path.Length<=3 || path[1]!=':' || (path[2]!='\\' && path[2]!='/') || path.IndexOf(':',2)>=0)return false;
            GarageFile.Safe(path);
            return new DriveInfo(path.Substring(0,3)).DriveType==DriveType.Fixed;
        }
        static bool PointsTo(string path,string expected) {
            return path!="" && String.Equals(Path.GetFullPath(path).TrimEnd('\\'),expected,StringComparison.OrdinalIgnoreCase);
        }
        internal static GarageLauncher Inspect(string root,Map config,bool isolated) {
            var result=new GarageLauncher();
            if(String.IsNullOrEmpty(root))return result;
            try { result.Issue=result.Check(root,config,isolated); }
            catch(Exception) { result.Issue="无法核对启动器文件或本机路径，请检查权限和目录链接。"; }
            return result;
        }
        string Check(string root,Map config,bool isolated) {
            string launcher=Path.Combine(root,Name),runner=Path.Combine(root,Runtime);
            GarageFile.Safe(launcher);
            GarageFile.Safe(runner);
            if(!File.Exists(launcher) || !File.Exists(runner))return Missing;
            var info=FileVersionInfo.GetVersionInfo(launcher);
            if(!String.Equals(info.FileDescription,"VODKA",StringComparison.OrdinalIgnoreCase))
                return "无法识别此目录中的 VODKA 启动器。";
            Found=true;
            string release=Build(info.ProductVersion);
            if(release=="" || release=="0.0.0")return "无法识别 VODKA 版本，请核对启动器文件。";
            Version=info.ProductVersion;
            uint type;
            if(!GetBinaryTypeW(runner,out type) || type!=Binary64)
                return "请检查 vodka.exe 是否为完整的 Windows 64 位运行程序。";
            // Some runtimes do not have a Windows version resource. Never infer
            // that two executables match when their declared releases differ.
            RuntimeVersion=FileVersionInfo.GetVersionInfo(runner).ProductVersion??"";
            if(RuntimeVersion!="" && Build(RuntimeVersion)!=release)
                return "启动器与运行程序版本不一致，请选择同一版本的两个文件所在目录。";
            var paths=Section(config,"paths");
            var launch=Section(config,"launch");
            if(paths==null || launch==null || GarageFile.Get(paths,"gameDir")=="")return Settings;
            object value;
            foreach(string key in new[]{"gameDir","larpExe","dataDir","cacheDir","modsDir"}) {
                if(!paths.TryGetValue(key,out value))continue;
                if(!(value is string) || ((string)value!="" && !LocalPath((string)value)))
                    return "请在启动器中检查本机路径。"+" paths."+key;
            }
            bool hasSwitch=launch.TryGetValue("disableNativeMods",out value);
            if(hasSwitch && !(value is bool))return "无法识别原生模组开关，请在启动器中重新保存设置。";
            string exe=GarageFile.Get(paths,"larpExe"),mods=GarageFile.Get(paths,"modsDir");
            if((isolated || exe!="") && !PointsTo(exe,runner))return "运行程序路径不匹配，请核对启动器中的 vodka.exe。";
            if(isolated) {
                string portable=Path.Combine(root,"vodka-portable.txt");
                GarageFile.Safe(portable);
                if(!File.Exists(portable) || !PointsTo(mods,Path.Combine(root,"mods")))
                    return "独立车库的便携标记或模组目录已改变。";
            }
            // The 0.7–0.9 layout allows implicit defaults. For other series
            // require explicit evidence of each setting used for a new profile.
            if(!Regex.IsMatch(release,@"\A0\.[789]\.") && (exe=="" || mods=="" || !hasSwitch))
                return "此版本需要明确的运行程序、模组目录和原生模组开关。请在启动器中保存设置后重新检测。";
            return "";
        }
    }
}
