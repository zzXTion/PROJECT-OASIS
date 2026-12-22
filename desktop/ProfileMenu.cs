using System;
using System.IO;
using System.Diagnostics;
namespace Workshop {
    internal static partial class Profile {
        // VISE 0.9.0 uses the launching process's local app data for its spawner.
        // The user's global VehicleForge directory is never read, reset or overwritten.
        internal static Func<string,string,bool> CheckMenu=(root,path)=>IsFile(path);
        internal static string MenuContents(string home,string runner) {
            Require(Same.Equals(Path.GetDirectoryName(runner),Join(home,"drives")) &&
                Local(runner)!="" && Has(runner,"workshop-profile.json"),"需要工坊独立试车配置。");
            const string leaf=@"mods\stream\vi-workshop-addons\VehicleForge\addons.tsv";
            var src=Join(runner,leaf);
            Require(Local(src)!="","车库索引路径异常。");
            string contents="";
            if(CheckMenu(runner,src)){
                Require(new FileInfo(src).Length<=192*1024,"菜单索引异常。");
                contents=File.ReadAllText(src,Utf8);
            }
            if(Get(ReadMap(Join(runner,"workshop-originals-v1.json")),"roma")=="enabled"){
                Require(!("\n"+contents).Contains("\nroma\t"),"独立车型代号与 Roma 75 重复。");
                contents="roma\tb9d9c1064519ac32\tFerrari Roma\n"+contents;
            }
            Require(Utf8.GetByteCount(contents)<=192*1024,"菜单条目过多。");
            return contents;
        }
        internal static string SessionMenu(string home,string runner) {
            string contents=MenuContents(home,runner);
            // F4 reads a per-profile directory next to the menu, independent
            // of the launcher's working directory or inherited environment.
            Folder(runner,@"mods\VIWorkshop");
            string local=Join(runner,@"mods\VIWorkshop\addons.tsv");
            Require(Local(local)!=""&&!Directory.Exists(local),"F4 菜单目录不可用。");
            Atomic(local,contents);
            Require(File.ReadAllText(local,Utf8)==contents,"F4 菜单索引回读失败。");
            string dest=Join(runner,"WorkshopSession");
            Folder(runner,@"WorkshopSession\VehicleForge");
            string index=Join(dest,@"VehicleForge\addons.tsv");
            Require(Local(index)!="","车库菜单路径已改变。");
            Atomic(index,contents);
            Require(File.ReadAllText(index,Utf8)==contents,"菜单索引回读失败。");
            return dest;
        }
        static void MenuEnvironment(ProcessStartInfo start,string home,Report d) {
            if(!d.isolated)return;
            start.EnvironmentVariables["VI_WORKSHOP_LANGUAGE"]=UiLanguage;
            start.EnvironmentVariables["LOCALAPPDATA"]=SessionMenu(home,d.pair.runner);
        }
    }
}
