using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace Workshop {
    internal static partial class Profile {
        static string Self { get { return Assembly.GetEntryAssembly().Location; } }
        const string Classes = @"Software\Classes\";
        const string Prog = "VI.VehicleWorkshop.viCAR";
        static string OpenCommand { get { return "\"" + Self + "\" \"%1\""; } }
        static string Default(string sub) {
            using (var key = Registry.CurrentUser.OpenSubKey(Classes+sub))
                return key == null ? "" : key.GetValue("") as string ?? "";
        }
        static bool Associated() {
            try {
                return Same.Equals(Default(".viCAR"),Prog) && Same.Equals(Default(Prog+@"\shell\open\command"),OpenCommand);
            } catch { return false; }
        }
        [DllImport("shell32.dll")]
        static extern void SHChangeNotify(uint change, uint flags, IntPtr first, IntPtr second);
        static object Associate() {
            Require(Default(".viCAR") == "" || Same.Equals(Default(".viCAR"),Prog),
                "此扩展名已有其他程序关联。请使用「打开方式」选择 PROJECT OASIS。");
            Require(Default(Prog+@"\shell\open\command") == "" || Same.Equals(Default(Prog+@"\shell\open\command"),OpenCommand),
                "请先在系统设置中清除旧版工坊的文件关联。");
            using (var key = Registry.CurrentUser.CreateSubKey(Classes+Prog)) {
                key.SetValue("", LocalText("VI 车辆包","VI Vehicle Package"));
                using (var cmd = key.CreateSubKey(@"shell\open\command")) cmd.SetValue("", OpenCommand);
                using (var icon = key.CreateSubKey("DefaultIcon")) icon.SetValue("", "\""+Self+"\",0");
            }
            using (var key = Registry.CurrentUser.CreateSubKey(Classes+".viCAR")) key.SetValue("",Prog);
            Require(Associated(),"无法确认 .viCAR 文件关联。");
            SHChangeNotify(0x08000000,0,IntPtr.Zero,IntPtr.Zero);
            return new { message = "已向当前 Windows 用户注册 .viCAR。若系统询问打开方式，请选择 PROJECT OASIS。" };
        }

        // WSH shortcut API only. No script files or shell command lines.
        static object Prop(object obj, string name, BindingFlags type, params object[] args) {
            return obj.GetType().InvokeMember(name,type,null,obj,args);
        }
        // Only a Workshop-owned isolated environment has a known separate origin.
        static string OriginalRunner(string home, Report active) {
            try {
                if (!active.isolated || !Same.Equals(Path.GetDirectoryName(active.pair.runner),Join(home,"drives"))) return "";
                var meta = ReadMap(Join(active.pair.runner,"workshop-profile.json"));
                string path = Local(Get(meta,"source"));
                if (path == "" || Same.Equals(path,active.pair.runner)) return "";
                Report source = Scan(active.pair.game,path);
                if (source.isolated || !source.launcherCompatible || !source.matched || !source.portable ||
                    Same.Equals(source.data,active.data) || !Same.Equals(source.data, Get(meta,"originalData")) ||
                    !Same.Equals(source.cache,Get(meta,"originalCache"))) return "";
                return source.pair.runner;
            } catch { return ""; }
        }
        static object CreateLinks(string home) {
            var d = Confirmed(home);
            Require(d != null && d.launcherCompatible && d.matched && d.compatible && CurrentPaths(home,d),"请先确认启动器目录。");
            Require(Shortcut(true,""), "无法创建车库快捷方式。请检查桌面是否已有同名入口。");
            string message = "「GTA6 - 我的车库」已就绪。";
            string origin = OriginalRunner(home,d);
            if (origin != "") message += Shortcut(true,origin)
                ? "「GTA6 - 原有配置」直接打开原 VODKA，不运行额外辅助程序。"
                : "无法创建「GTA6 - 原有配置」，桌面已有入口均已保留。";
            return new { message };
        }
        static bool Shortcut(bool create, string origin) {
            string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            string zh=origin==""?"GTA6 - 我的车库.lnk":"GTA6 - 原有配置.lnk";
            string en=origin==""?"GTA6 - My Garage.lnk":"GTA6 - Original Profile.lnk";
            string link=Join(desktop, LocalText(zh,en));
            if(!create && !File.Exists(link))link=Join(desktop, LocalText(en,zh));
            string target = origin == "" ? Self : Join(origin,Launcher);
            string args = origin == "" ? "--garage" : "";
            if ((!create && !File.Exists(link)) || !Directory.Exists(desktop) || Local(link) == "") return false;
            object shell = null, shortcut = null;
            string temp = null;
            try {
                var t = Type.GetTypeFromProgID("WScript.Shell",true);
                shell = Activator.CreateInstance(t);
                if (File.Exists(link)) {
                    shortcut = Prop(shell,"CreateShortcut",BindingFlags.InvokeMethod,link);
                    return Same.Equals((string)Prop(shortcut,"TargetPath",BindingFlags.GetProperty),target)
                        && (string)Prop(shortcut,"Arguments",BindingFlags.GetProperty) == args;
                }
                if (!create) return false;
                temp = Join(desktop,Guid.NewGuid().ToString("N") + ".lnk");
                shortcut = Prop(shell,"CreateShortcut",BindingFlags.InvokeMethod,temp);
                Prop(shortcut,"TargetPath",BindingFlags.SetProperty,target);
                Prop(shortcut,"WorkingDirectory",BindingFlags.SetProperty,Path.GetDirectoryName(target));
                Prop(shortcut,"Arguments",BindingFlags.SetProperty,args);
                Prop(shortcut,"Description",BindingFlags.SetProperty,origin == "" ? LocalText("打开 PROJECT OASIS 已确认的 VODKA 配置","Open the VODKA profile saved in PROJECT OASIS") : LocalText("使用原 VODKA 配置，无额外辅助程序","Open the original VODKA profile without Workshop helpers"));
                Prop(shortcut,"Save",BindingFlags.InvokeMethod);
                File.Move(temp,link);
                temp = null;
                return IsFile(link);
            } catch { return false; }
            finally {
                if (shortcut != null) Marshal.FinalReleaseComObject(shortcut);
                if (shell != null) Marshal.FinalReleaseComObject(shell);
                if (temp != null && IsFile(temp)) try { File.Delete(temp); } catch { }
            }
        }
    }
}
