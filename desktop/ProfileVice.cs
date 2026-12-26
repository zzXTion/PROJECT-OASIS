using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

namespace Workshop {
    internal static partial class Profile {
        // Retain the known menu digest so earlier workshop installs can be upgraded.
        // This code never starts a game or a plugin and accepts no web-supplied path.
        static class Vice {
            internal const string Hook="ViceHook.dll", Menu="ViceMenu.asi", SettingsFile="ViceMenu.ini";
            const string HookHash="C9AE4E5CED8BFEDEE8FC0D67368F4AFB9C897617D7A53EB7AA0C94E45FBCF7EA";
            internal const string MenuHash="94AB3BA353E2220B4F4A3587C82AFCA2C37A869B2983DC8BF71F306BC33FD8A6";
            internal const string ViseMenuHash="C4C90B64FF4AE8EC20396C7476678CD647B181FE3F8145CAAA5B0518EB4FFA78";
            // The two data-loading components of an existing workshop trial are allowed.
            static readonly string[] Baseline = {
                "F2D7E5485376B89066727081E691B1AAD7849F755DA88A6BC7C6F0902AF715EB",
                "AD3E7FB2C02D42BAD7E6E276DE21D1FD478D0C2A768B12511003EB8FCFFF02BA"
            };
            internal const string Close="请先退出游戏和启动器，再重新检测。";
            [StructLayout(LayoutKind.Sequential)]
            struct FileInfoNative {
                public uint Attr,CreatedLo,CreatedHi,ReadLo,ReadHi,WriteLo,WriteHi,Volume,SizeHi,SizeLo,Links,IdHi,IdLo;
            }
            [DllImport("kernel32.dll",SetLastError=true)]
            static extern bool GetFileInformationByHandle(SafeFileHandle handle,out FileInfoNative info);

            internal static string Digest(byte[] bytes) {
                using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-","");
            }
            internal static bool SingleFile(FileStream fs) {
                FileInfoNative info;
                return GetFileInformationByHandle(fs.SafeFileHandle,out info) && info.Links==1 &&
                    (info.Attr&(uint)FileAttributes.ReparsePoint)==0;
            }
            // An original game asset can be shared between local installations.
            // Only use on a read-only handle whose complete contents are pinned.
            internal static bool ReadOnlyGameAsset(FileStream fs) {
                FileInfoNative info;
                return fs.CanRead && !fs.CanWrite && GetFileInformationByHandle(fs.SafeFileHandle,out info) &&
                    info.Links>=1 && (info.Attr&(uint)(FileAttributes.Directory|FileAttributes.ReparsePoint))==0;
            }
            internal static byte[] Read(string path,int limit,bool active=false) {
                Require(IsFile(path),"菜单文件不存在或路径含有链接。");
                using(var fs = new FileStream(path,FileMode.Open,FileAccess.Read,active?FileShare.ReadWrite|FileShare.Delete:FileShare.Read)) {
                    Require(SingleFile(fs) && fs.Length>0 && fs.Length<=limit,
                        "菜单文件带有链接或大小异常。");
                    int n=(int)fs.Length;
                    using(var input=new BinaryReader(fs)) {
                        byte[] data=input.ReadBytes(n);
                        Require(data.Length==n,"读取菜单文件失败。");
                        return data;
                    }
                }
            }
            static byte[] Verified(string path,int size,string expected) {
                var bytes=Read(path,size);
                Require(bytes.Length==size && Digest(bytes)==expected,"菜单文件未通过版本核对，已保留现有文件。");
                return bytes;
            }
            static string ModDir(Report d) {
                string root=d.pair.runner, dir=Join(root,"mods");
                var config=ReadMap(Join(root,Config));
                Require(d.ready && d.portable &&
                    Same.Equals(Local(Get(Child(config,"paths"),"modsDir")),dir) &&
                    Local(dir)!="" && Directory.Exists(dir),"启动器版本或原生 MOD 目录不匹配。");
                return dir;
            }
            internal static bool NativeDisabled(Report d) {
                var launch=Child(ReadMap(Join(d.pair.runner,Config)),"launch");
                object disabled;
                Require(launch!=null,"启动器设置不完整。");
                return launch.TryGetValue("disableNativeMods",out disabled) && !Object.Equals(disabled,false);
            }
            static string Option(string text,string section,string key) {
                string current="",found="";
                foreach(string line in text.TrimStart('\ufeff').Split('\n')) {
                    string trimmed=line.Trim();
                    if(trimmed.StartsWith("[")&&trimmed.EndsWith("]"))current=trimmed.Trim('[',']');
                    int at=trimmed.IndexOf('=');
                    if(at>0 && Same.Equals(section,current) && Same.Equals(trimmed.Substring(0,at).Trim(),key))
                        found=trimmed.Substring(at+1).Trim();
                }
                return found;
            }
            internal static string Target(string home,Report d) {
                Require(d!=null && d.isolated && !d.locked && d.pair.Equal(Saved(home)) && CurrentPaths(home,d)
                    && Same.Equals(Path.GetDirectoryName(d.pair.runner),Join(home,"drives"))
                    && d.pair.runner.EndsWith(".vi",StringComparison.OrdinalIgnoreCase),
                    "请先保存并切换到工坊独立试车配置。");
                return ModDir(d);
            }
            static bool Code(string path) {
                return Same.Equals(Path.GetExtension(path),".asi") || Same.Equals(Path.GetExtension(path),".dll");
            }
            internal static string Inventory(Report d,string dir) {
                string ignored;
                return Inventory(d,dir,out ignored);
            }
            internal static string Inventory(Report d,string dir,out string menuKey) {
                menuKey="F4";
                string root=d.pair.runner;
                if(NativeDisabled(d))return "disabled";
                foreach(string path in Directory.EnumerateFileSystemEntries(dir)) {
                    string name=Path.GetFileName(path);
                    if(name.StartsWith("Vice",StringComparison.OrdinalIgnoreCase) && name.EndsWith(".disabled",StringComparison.OrdinalIgnoreCase))return "disabled";
                    if(Same.Equals(name,".disabled") && Directory.Exists(path)) {
                        Require(Local(path)!="","停用目录不可核对。");
                        if(Has(path,Hook)||Has(path,Menu))return "disabled";
                    }
                    if(Same.Equals(name,"scripts") && !Originals.KnownScripts(root))
                        throw new InvalidOperationException("独立目录已有脚本，未改动现有配置。");
                    if(Code(name) && !Same.Equals(name,Hook) && !Same.Equals(name,Menu))
                        throw new InvalidOperationException("独立目录已有其他原生模组，请先核对冲突。");
                }
                string plugins=Join(root,"plugins");
                Require(Local(plugins)!="" && Directory.Exists(plugins),"无法确认独立目录的现有插件。");
                foreach(string path in Directory.EnumerateFiles(plugins).Where(Code)) {
                    if(KnownBadgePlugin(root,path))continue;
                    long size=new FileInfo(path).Length;
                    if(Same.Equals(Path.GetFileName(path),"vise-menu.asi")&&size==5647872&&
                        Digest(Read(path,6*1024*1024,true))==ViseMenuHash)continue;
                    Require((size==361472 || size==568320) && Baseline.Contains(Digest(Read(path,1048576))),
                        "独立目录已有其他插件，不能同时恢复菜单。");
                }
                Require(!File.Exists(Join(root,Hook)) && !File.Exists(Join(root,Menu)) && !File.Exists(Join(dir,"ViceHook.ini")),
                    "发现其他菜单组件或自定义设置，已保留现有文件。");
                int found=0;
                foreach(string file in new[]{Hook,Menu,SettingsFile}) {
                    string path=Join(dir,file);
                    Require(Local(path)!="" && !Directory.Exists(path),"目标菜单路径不是普通文件。");
                    if(File.Exists(path))found++;
                }
                if(found==0) {
                    Require(((File.GetAttributes(dir)|File.GetAttributes(root))&FileAttributes.ReadOnly)==0,"独立 MOD 目录为只读。");
                    return "missing";
                }
                Require(found==3,"发现部分菜单文件，未覆盖，请检查独立目录。");
                Verified(Join(dir,Hook),1125376,HookHash);
                var menu=Digest(Read(Join(dir,Menu),8*1024*1024,true));
                Require(menu==MenuHash||menu==Setup.PriorWorkshopMenu||menu==Setup.PreviousMenuHash||menu==Setup.MenuHash,"当前为其他版本的 ViceMenu，已保留，不能直接升级。");
                var ini=Encoding.UTF8.GetString(Read(Join(dir,SettingsFile),65536,true));
                // Expose only a known key name from a verified installation.
                string key=Option(ini,"keys","open").ToUpperInvariant();
                if(Regex.IsMatch(key,@"\A(?:F(?:[1-9]|1[0-9]|2[0-4])|[A-Z0-9]|NUMPAD[0-9]|INSERT|DELETE|HOME|END|PAGEUP|PAGEDOWN|TAB|SPACE|BACKSPACE|PAUSE|SCROLLLOCK)\z"))
                    menuKey=key;
                return "installed";
            }
            // Match only the latest session header for this exact directory.
            // A tail timestamp alone does not establish that this game loaded the menu.
            internal static bool Ready(string text,string dir,DateTime started,DateTime last) {
                if(last<started)return false;
                bool header=false,plugin=false,ready=false;
                DateTime seen=started.AddMilliseconds(-1);
                foreach(string line in text.Split('\n')) {
                    bool begin=line.IndexOf("] ViceHook 0.",StringComparison.Ordinal)>=0;
                    if(begin){header=plugin=ready=false;seen=started.AddMilliseconds(-1);}
                    if(!begin && !header)continue;
                    if(line.Length<15 || line[0]!='[' || line[13]!=']')continue;
                    DateTime moment;
                    if(!DateTime.TryParseExact(line.Substring(1,12),"HH:mm:ss.fff",CultureInfo.InvariantCulture,DateTimeStyles.None,out moment))continue;
                    var at=started.Date+moment.TimeOfDay;
                    if(at<seen)at=at.AddDays(1);
                    if(at<seen || at>last.AddSeconds(1) || (begin && at>started.AddMinutes(5)))continue;
                    string value=line.Substring(14).Trim();
                    if(begin)header=Same.Equals(value,"ViceHook 0.9.1 (release 55c9e14) in "+dir);
                    else if(value=="plugin ViceMenu.asi loaded"){plugin=true;ready=false;}
                    else if(plugin && value.StartsWith("ViceMenu ready on game build ",StringComparison.Ordinal))ready=true;
                    else if(value.IndexOf("ViceMenu.asi unloaded",StringComparison.OrdinalIgnoreCase)>=0)plugin=ready=false;
                    seen=at;
                }
                return header && plugin && ready;
            }
            internal static bool Loaded(string dir) {
                try {
                    string file=Join(dir,"ViceHook.log");
                    if(!IsFile(file))return false;
                    foreach(var p in Process.GetProcessesByName("vodka")) using(p) {
                        if(p.HasExited || !Same.Equals(p.MainModule.FileName,Join(Path.GetDirectoryName(dir),"vodka.exe")))continue;
                        DateTime started=p.StartTime,last=File.GetLastWriteTime(file);
                        if(last<started)continue;
                        if(Ready(Encoding.UTF8.GetString(Read(file,2097152,true)),dir,started,last) && !p.HasExited)return true;
                    }
                } catch { }
                return false;
            }
            internal static void Publish(string dir,Dictionary<string,byte[]> files,Action verify,bool staging=false) {
                var created=new Dictionary<string,byte[]>(Same);
                try {
                    string token=Guid.NewGuid().ToString("N");
                    var pending=new Dictionary<string,string>();
                    foreach(string file in new[]{SettingsFile,Menu,Hook}) {
                        string temp=Join(dir,token+"-"+pending.Count+".tmp");
                        Require(Local(temp)!="","试车目录已发生变化。");
                        byte[] bytes=files[file];
                        using(var output=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                            created.Add(temp,bytes);output.Write(bytes,0,bytes.Length);output.Flush(true);
                        }
                        Require(Read(temp,bytes.Length).SequenceEqual(bytes),"菜单副本回读失败。");
                        pending.Add(file,temp);
                    }
                    verify();
                    foreach(string file in new[]{SettingsFile,Menu,Hook}) {
                        string path=Join(dir,file);
                        bool busy=staging?HostDiscovery.Busy(Path.GetDirectoryName(dir)):TrialBusy();
                        Require(!busy && Local(path)!="" && !File.Exists(path) && !Directory.Exists(path),
                            "试车目录已被占用，请先关闭游戏及启动器并检查目录。");
                        File.Move(pending[file],path);
                        created.Remove(pending[file]);created.Add(path,files[file]);
                        Require(Read(path,files[file].Length).SequenceEqual(files[file]),"菜单副本回读失败。");
                    }
                } catch {
                    // Remove only this operation's unchanged files; never replace pre-existing material.
                    foreach(var entry in created.Reverse())try {
                        if(IsFile(entry.Key) && Read(entry.Key,entry.Value.Length).SequenceEqual(entry.Value))File.Delete(entry.Key);
                    } catch {}
                    throw;
                }
            }
        }

        internal static bool DynamicMenu(string root){
            try{return Has(root,@"mods\ViceMenu.asi")&&Vice.Digest(Vice.Read(Join(root,@"mods\ViceMenu.asi"),8*1024*1024,true))==Setup.MenuHash;}
            catch{return false;}
        }
        static object ViceState(string home,Report d) {
            try {
                if(d==null || !d.isolated)
                    return new {status="missing",message="仅在已保存的独立试车配置中安装工坊菜单。",canRestore=false};
                string dir=Vice.Target(home,d);
                string status=Vice.Inventory(d,dir);
                if(status=="disabled")return new {status,message="原生模组或菜单已停用，请检查启动器设置。",canRestore=false};
                if(status=="installed") {
                    if(!DynamicMenu(d.pair.runner))return new {status="legacy",message="升级后可查看新增载具，菜单默认跟随系统语言。",canRestore=false,canInstall=!TrialBusy()};
                    bool loaded=Vice.Loaded(dir);
                    return new {status=loaded?"loaded":"installed",message=loaded?"本次试车已加载 ViceMenu。":"已安装 ViceMenu，本次试车尚未确认加载。",canRestore=false};
                }
                if(TrialBusy())return new {status,message=Vice.Close,canRestore=false};
                return new {status,message="可离线安装内置的中英文 ViceMenu 和 ViceHook 0.9.1。",canRestore=false,canInstall=true};
            } catch(Exception e) {return new {status="conflict",message=e.Message,canRestore=false};}
        }
    }
}
