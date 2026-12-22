using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;
using JsonMap = System.Collections.Generic.Dictionary<string,object>;

namespace Workshop {
    internal static partial class Profile {
        // VODKA's F10 options are siblings of saves, not part of a save slot.
        // Preserve them independently from imported progress and shader caches.
        static class Prefs {
            internal const string Ini=@"7952987A\settings.ini";
            const string Changed="启动器或游戏设置刚刚发生变化，请关闭游戏和启动器后重新检测。";
            const string Busy="请关闭游戏与 VODKA 启动器，再重新检测设置。";
            static readonly Encoding Strict = new UTF8Encoding(false,true);
            static readonly string[] LaunchKeys=("allowTearing asyncCompute autoMinimize cardBudget console disableNativeMods dlssPreset dlssInt8 " +
                "dsHaptics dsInput dsLightbar dsTriggerStrength dsTriggers dstorageCacheGb gameLanguage gpuCrashDiagnostics " +
                "hidePipelineBanner keptMipsMb lazyPipelines mipBias perfOverlay prepareMode rainFix resolution rt skipIntro " +
                "streamBudget subrenderWorkers ultimateEdition ultrawide useMfgUnlocker viceCityPack vsync weatherFix").Split(' ');
            static readonly HashSet<string> Options=new HashSet<string>((
                "resolution frame_rate upscaler upscaler_mode ray_reconstruction frame_generation frame_generator frame_warp " +
                "reflex first_person first_person_fov texture_detail draw_scale crowd_density traffic_density " +
                "motion_blur depth_of_field vignette aim_vignette dark_edges hdr hdr_peak_brightness hdr_black_level " +
                "hdr_brightness hdr_paper_white panel_scale sharpness sharpening film_grain chromatic_aberration " +
                "fov vsync ultrawide dlss_preset dlss_int8 render_scale anisotropic_filtering shadow_quality " +
                "texture_quality ray_tracing brightness contrast gamma camera_shake camera_distance " +
                "mouse_sensitivity controller_sensitivity invert_y invert_x haptics vibration deadzone " +
                "master_volume music_volume sfx_volume dialogue_volume subtitles language").Split(' '),Same);
            static bool Scalar(string value) {
                return value!=null && value.Length<=64 && Regex.IsMatch(value,
                    @"\A(?:[a-zA-Z0-9][a-zA-Z0-9_ -]*|[+-]?[0-9]+(?:\.[0-9]+)?%?|[0-9]+:[0-9]+)\z");
            }
            internal static JsonMap Launch(JsonMap source) {
                var clean=new JsonMap();
                foreach(string key in LaunchKeys) {
                    object value;
                    if(!source.TryGetValue(key,out value))continue;
                    if(key=="useMfgUnlocker" && !(value is bool))continue;
                    if(value==null || value is bool || value is int || value is decimal || value is double ||
                        Scalar(value as string))clean[key]=value;
                }
                return clean;
            }
            internal static object Inventory(Report d) {
                int picture;
                MergeIni("",Decode(Read(Join(d.data,Ini))),out picture);
                var source=ReadMap(ConfigPath(d.pair.runner));
                var launch=Child(source,"launch");
                Require(launch!=null,"启动器配置不完整。");
                return new {picture,launcher=Launch(launch).Count(p=>p.Value!=null),bindings=Controls(d,source)!=""};
            }
            internal static void Appearance(JsonMap source,JsonMap dest) {
                string lang=Get(source,"language");
                if(!dest.ContainsKey("language") && Regex.IsMatch(lang,@"\A[a-zA-Z]{2,12}(?:-[a-zA-Z0-9]{2,8}){0,2}\z"))
                    dest["language"]=lang;
                object remember;
                if(!dest.ContainsKey("rememberWindowState") && source.TryGetValue("rememberWindowState",out remember) && remember is bool)
                    dest["rememberWindowState"]=remember;
                if(dest.ContainsKey("theme"))return;
                var theme=Child(source,"theme");
                string preset=Get(theme,"preset");
                if(!Regex.IsMatch(preset,@"\A[a-zA-Z0-9_-]{1,48}\z"))return;
                var palette=Child(theme,"colors");
                var colors=new JsonMap();
                if(palette!=null)foreach(var entry in palette.Take(128)) {
                    string color=entry.Value as string;
                    if(Regex.IsMatch(entry.Key,@"\A[a-zA-Z][a-zA-Z0-9_-]{0,47}\z") && color!=null &&
                        Regex.IsMatch(color,@"\A#(?:[a-fA-F0-9]{3,4}|[a-fA-F0-9]{6}|[a-fA-F0-9]{8})\z"))
                        colors.Add(entry.Key,color);
                }
                dest["theme"]=new JsonMap{{"preset",preset},{"colors",colors}};
            }

            [StructLayout(LayoutKind.Sequential)]
            struct FileIdentity {
                public uint Attr,CreatedLow,CreatedHigh,ReadLow,ReadHigh,WriteLow,WriteHigh,Volume,SizeHigh,SizeLow,Links,IndexHigh,IndexLow;
            }
            [DllImport("kernel32.dll",SetLastError=true)]
            static extern bool GetFileInformationByHandle(SafeFileHandle file,out FileIdentity info);

            static byte[] Read(string path) {
                Require(Local(path)!="" && !Directory.Exists(path),"设置目录包含链接或格式异常。");
                if(!File.Exists(path))return null;
                using(var f=File.OpenRead(path))
                using(var input=new BinaryReader(f)) {
                    FileIdentity info;
                    Require(GetFileInformationByHandle(f.SafeFileHandle,out info) && info.Links==1 &&
                        (info.Attr&(uint)FileAttributes.ReparsePoint)==0 && f.Length<=1048576,
                        "设置文件包含链接或过大，未进行同步。");
                    int size=(int)f.Length;
                    var bytes=input.ReadBytes(size);
                    Require(bytes.Length==size,Changed);
                    return bytes;
                }
            }
            static bool Equal(byte[] x,byte[] y) {return x==null ? y==null : y!=null && x.SequenceEqual(y);}
            static string Decode(byte[] data) {
                string s=data==null?"":Strict.GetString(data);
                Require(s.IndexOf('\0')<0,"设置文件不是有效的文本。");
                return s;
            }
            internal static string Controls(Report d,JsonMap source) {
                string selected=Get(Child(source,"paths"),"bindings");
                string original=Join(d.pair.game,"bindings.ini"),local=Join(d.pair.runner,"bindings.ini");
                if(selected=="")selected=original;
                if((!Same.Equals(selected,original) && !Same.Equals(selected,local)) || !IsFile(selected))return "";
                foreach(string line in Decode(Read(selected)).Split('\n')) {
                    string s=line.TrimStart('\ufeff').Trim();
                    if(s=="" || s[0]=='#' || s[0]==';')continue;
                    string item=s.Split(';','#')[0].Trim();
                    Require(Regex.IsMatch(item,@"\A(?:\[[a-zA-Z0-9_ -]{1,40}\]|[a-zA-Z0-9_ -]{1,80}=[ \t]*(?:[+-]?[0-9]+(?:\.[0-9]+)?|[a-zA-Z0-9_, \t-]{0,200}))\z"),
                        "bindings.ini 含有无法确认的键位格式，未复制。");
                }
                return selected;
            }

            // Keep every existing line, including user comments and unknown options.
            // Only ordinary display/input values can travel between configurations.
            sealed class Item {
                internal string Section,Key,Value;
                internal string Id { get{return Section+"/"+Key;} }
            }
            static string Section(string line) {
                string s=line.TrimStart('\ufeff').Trim();
                if(!s.StartsWith("["))return null;
                int end=s.IndexOf(']');
                return end>1?s.Substring(1,end-1).Trim():"?";
            }
            static IEnumerable<Item> Parse(string text) {
                string group="";
                foreach(string line in text.Split('\n')) {
                    string name=Section(line);
                    if(name!=null){group=name;continue;}
                    int eq=line.IndexOf('=');
                    if(eq<=0)continue;
                    string key=line.Substring(0,eq).TrimStart('\ufeff').Trim();
                    string value=line.Substring(eq+1).Split(';','#')[0].Trim();
                    yield return new Item{Section=group,Key=key,Value=value};
                }
            }
            static string MergeIni(string current,string source,out int added) {
                var present=new HashSet<string>(Parse(current).Select(o=>o.Id),Same);
                var imports=new List<Item>();
                foreach(var item in Parse(source)) {
                    if(!Options.Contains(item.Key) || !Scalar(item.Value) ||
                        !Regex.IsMatch(item.Section,@"\A(?:picture|graphics|display|video|input|controls|audio|interface|gameplay|camera)?\z",
                            RegexOptions.IgnoreCase|RegexOptions.CultureInvariant) || present.Contains(item.Id))continue;
                    var duplicate=imports.FirstOrDefault(o=>Same.Equals(item.Id,o.Id));
                    if(duplicate==null)imports.Add(item);
                    else duplicate.Value=item.Value;
                }
                added=imports.Count;
                if(added==0)return current;
                string newline=current.Contains("\r\n") || (current=="" && source.Contains("\r\n"))?"\r\n":"\n";
                string prefix=current.StartsWith("\ufeff",StringComparison.Ordinal)?"\ufeff":"";
                string body=current.Substring(prefix.Length);
                foreach(var group in imports.GroupBy(o=>o.Section,Same)) {
                    int cursor=0,insert=-1;
                    bool active=group.Key=="";
                    foreach(var line in body.Split('\n')) {
                        var section=Section(line);
                        if(section!=null) {
                            if(active) {insert=cursor;break;}
                            active=Same.Equals(section,group.Key);
                        }
                        cursor+=line.Length+1;
                    }
                    string header=active?"":"["+group.Key+"]"+newline;
                    if(insert<0)insert=body.Length;
                    if(insert>0 && body[insert-1]!='\n')header=newline+header;
                    body=body.Insert(insert,header+String.Concat(group.Select(o=>o.Key+" = "+o.Value+newline)));
                }
                return prefix+body;
            }

            internal sealed class Edit {
                internal string PathName;
                internal byte[] Before,After;
                internal bool Written;
                internal void Publish() {
                    Require(After.Length<=1048576 && !TrialBusy() && Equal(Read(PathName),Before),Changed);
                    if(Before==null) {
                        if(Same.Equals(Path.GetFileName(PathName),"settings.ini"))
                            Folder(Path.GetDirectoryName(Path.GetDirectoryName(PathName)),"7952987A");
                        WriteNew(PathName,After);
                    } else Atomic(PathName,Decode(After));
                    Written=true;
                    Require(Equal(Read(PathName),After),"设置文件回读失败。");
                }
                internal void Undo() {
                    if(!Written || !Equal(Read(PathName),After))return;
                    if(Before==null)File.Delete(PathName);
                    else Atomic(PathName,Decode(Before));
                }
            }
            static void WriteNew(string file,byte[] bytes) {
                Require(Local(file)!="","设置备份目录异常。");
                string temp=Join(Path.GetDirectoryName(file),Guid.NewGuid().ToString("N")+".tmp");
                bool created=false;
                try {
                    using(var output=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                        created=true;
                        output.Write(bytes,0,bytes.Length);
                        output.Flush(true);
                    }
                    Require(Equal(Read(temp),bytes) && Local(file)!="","设置备份回读失败。");
                    File.Move(temp,file);
                    created=false;
                } finally {
                    if(created && IsFile(temp))File.Delete(temp);
                }
            }
            static Edit IniEdit(string dest,string source,out int count) {
                string path=Join(dest,Ini);
                byte[] existing=Read(path);
                string merged=MergeIni(Decode(existing),source,out count);
                return count==0?null:new Edit{PathName=path,Before=existing,After=Utf8.GetBytes(merged)};
            }
            static int DifferentOptions(string dest,string source) {
                int accepted;
                var original=Parse(MergeIni("",source,out accepted)).ToDictionary(row=>row.Id,row=>row.Value,Same);
                return Parse(Decode(Read(Join(dest,Ini)))).Where(row=>original.ContainsKey(row.Id) &&
                    !Same.Equals(row.Value,original[row.Id])).Select(row=>row.Id).Distinct(Same).Count();
            }
            internal static Edit ForSlot(string dest,string current,string fallback,bool previous=false) {
                if(previous && Read(Join(dest,Ini))!=null)return null;
                string settings=String.IsNullOrEmpty(current)?"":Decode(Read(Join(current,Ini)));
                if(!Parse(settings).Any() && !String.IsNullOrEmpty(fallback))settings=Decode(Read(Join(fallback,Ini)));
                int n;
                return IniEdit(dest,settings,out n);
            }

            internal sealed class Plan {
                internal readonly List<Edit> Edits=new List<Edit>();
                internal readonly int Count;
                internal readonly string Info;
                internal readonly string Root;
                internal Plan(string home, Report trial) {
                    Require(trial!=null && trial.ready && trial.isolated && trial.portable && !trial.locked &&
                        trial.pair.Equal(Saved(home)) && CurrentPaths(home,trial) &&
                        Same.Equals(Path.GetDirectoryName(trial.pair.runner),Join(home,"drives")) &&
                        SlotPath(trial.pair.runner,trial.data,"data"),"请先确认工坊独立试车配置。");
                    Root=trial.pair.runner;
                    var source=PreferenceSource(home,trial);
                    Require(source!=null,"没有找到匹配的原启动器，现有设置已保留。");
                    Require((source.ready || ImportSource(source)) && source.launcherVersion==trial.launcherVersion,
                        "原启动器版本或路径已改变，请先检查。");
                    int iniCount;
                    string picture=Decode(Read(Join(source.data,Ini)));
                    var ini=IniEdit(trial.data,picture,out iniCount);
                    int different=DifferentOptions(trial.data,picture);
                    if(ini!=null)Edits.Add(ini);
                    string path=Join(Root,Config);
                    byte[] before=Read(path);
                    var cfg=Json.Deserialize<JsonMap>(Decode(before).TrimStart('\ufeff'));
                    var origin=Json.Deserialize<JsonMap>(Decode(Read(ConfigPath(source.pair.runner))).TrimStart('\ufeff'));
                    var existing=Child(cfg,"launch");
                    Require(existing!=null && Child(origin,"launch")!=null,"启动器配置不完整。");
                    int fields=cfg.Count;
                    bool hadTheme=cfg.ContainsKey("theme");
                    Appearance(origin,cfg);
                    int changed=cfg.Count-fields;
                    bool theme=!hadTheme && cfg.ContainsKey("theme");
                    var preferences=Launch(Child(origin,"launch"));
                    var paths=Child(cfg,"paths");
                    var controls=Join(Root,"bindings.ini");
                    bool keys=false;
                    if(paths!=null && Get(paths,"bindings")=="" && !File.Exists(controls)) {
                        var file=Controls(source,origin);
                        if(file!="") {
                            Edits.Add(new Edit{PathName=controls,Before=null,After=Read(file)});
                            paths["bindings"]=controls;
                            keys=true;
                            changed++;
                        }
                    }
                    foreach(var entry in preferences) {
                        if(entry.Value!=null && existing.ContainsKey(entry.Key) && !Object.Equals(existing[entry.Key],entry.Value))different++;
                        if(entry.Value==null || existing.ContainsKey(entry.Key))continue;
                        if(entry.Key=="useMfgUnlocker" && Get(existing,"mfgUnlocker")!="")continue;
                        existing[entry.Key]=entry.Value;
                        changed++;
                    }
                    if(changed>0)Edits.Add(new Edit{PathName=path,Before=before,After=Utf8.GetBytes(Json.Serialize(cfg))});
                    foreach(var edit in Edits) {
                        Require(edit.After.Length<=1048576,"合并后的设置过大，请检查配置。");
                        Require(edit.Before==null || (File.GetAttributes(edit.PathName)&FileAttributes.ReadOnly)==0,
                            "试车设置是只读文件，保留现有配置。");
                    }
                    Count=changed+iniCount;
                    Info=Count>0 ? "可补齐 "+iniCount+" 项游戏设置与 "+changed+" 项启动器设置"+(theme?"（含主题）":"")+(keys?"（含键位）":"")+"。将保留试车中已有的值。"
                        : "没有缺少的设置，已保留当前试车选项。";
                    if(different>0)Info+=" 有 "+different+" 项现有设置与原配置不同，继续使用试车中的值。";
                    object a,b;
                    if(existing.TryGetValue("useMfgUnlocker",out a) && preferences.TryGetValue("useMfgUnlocker",out b) &&
                        Object.Equals(a,false) && Object.Equals(b,true))Info+=" 当前 MFG 开关仍保持关闭。";
                }
            }

            internal static object Summary(string home,Report d) {
                try {
                    if(TrialBusy())return new {canMerge=false,missing=0,message=Busy};
                    var plan=new Plan(home,d);
                    return new {canMerge=plan.Count>0,missing=plan.Count,message=plan.Info};
                } catch(Exception e){return new {canMerge=false,missing=0,message=e.Message};}
            }
            internal static object Apply(string home) {
                Require(!TrialBusy(),Busy);
                var trial=Confirmed(home);
                var plan=new Plan(home,trial);
                Require(plan.Count>0,"没有缺少的设置，无需补齐。");
                string sub=@"preference-backups\"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+"-"+Guid.NewGuid().ToString("N").Substring(0,8);
                Folder(plan.Root,sub);
                var dest=Join(plan.Root,sub);
                foreach(var edit in plan.Edits) {
                    string name=Path.GetFileName(edit.PathName);
                    WriteNew(Join(dest,name+(edit.Before==null?".absent":"")),edit.Before??new byte[0]);
                }
                try {
                    Require(!TrialBusy() && Unchanged(trial,Confirmed(home)) && CurrentPaths(home,trial),Changed);
                    foreach(var edit in plan.Edits)edit.Publish();
                    var actual=Confirmed(home);
                    Require(!TrialBusy() && Unchanged(trial,actual) && actual.ready && actual.isolated && CurrentPaths(home,actual),Changed);
                    return new {message="已补齐 "+plan.Count+" 项设置。旧设置已备份至 "+dest};
                } catch {
                    foreach(var edit in plan.Edits.AsEnumerable().Reverse())edit.Undo();
                    throw;
                }
            }
        }
        static object Preferences(string home,Report d) { return Prefs.Summary(home,d); }
        static object MergePreferences(string home) { return Prefs.Apply(home); }
    }
}
