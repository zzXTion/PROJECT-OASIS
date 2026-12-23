using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Workshop {
    internal static partial class Profile {
        // Historical Native08 archive window.
        // Do not infer an unmodified game from its version or levels.rpf length.
        sealed class DivoArchive {
            internal long Size;
            internal DateTime Modified;
            internal bool Matches;
        }
        static readonly Dictionary<string,DivoArchive> DivoArchives =
            new Dictionary<string,DivoArchive>(StringComparer.OrdinalIgnoreCase);
        static bool HasDivo08(Report d) {
            const long offset=72551864029L;
            const int count=16777216;
            const string expected="facd1b6afbdd1c9669a6ac3357cae500d22c2b3346ea55378f250c90bbb066a7";
            try {
                string path=Local(Join(d.pair.game,"levels.rpf"));
                if(path=="")return false;
                var f=new FileInfo(path);
                if(!f.Exists || f.Length<offset+count)return false;
                lock(DivoArchives) {
                    DivoArchive known;
                    if(DivoArchives.TryGetValue(path,out known) && known.Modified==f.LastWriteTimeUtc && known.Size==f.Length)
                        return known.Matches;
                    var result=new DivoArchive{Size=f.Length,Modified=f.LastWriteTimeUtc};
                    using(var input=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read))
                    using(var sha=SHA256.Create()) {
                        input.Position=offset;
                        byte[] buf=new byte[256*1024];
                        for(int left=count;left>0;) {
                            int read=input.Read(buf,0,Math.Min(buf.Length,left));
                            if(read==0)return false;
                            sha.TransformBlock(buf,0,read,null,0);
                            left-=read;
                        }
                        sha.TransformFinalBlock(new byte[0],0,0);
                        result.Matches=Same.Equals(BitConverter.ToString(sha.Hash).Replace("-",""),expected);
                        f.Refresh();
                        if(!f.Exists || f.Length!=result.Size || f.LastWriteTimeUtc!=result.Modified)return false;
                    }
                    if(DivoArchives.Count>=16)DivoArchives.Clear();
                    DivoArchives[path]=result;
                    return result.Matches;
                }
            } catch(Exception){return false;}
        }

        // VODKA appends launches, VISE and ViceHook usually truncate. Never combine
        // evidence from different launches, game data roots or pre-install sessions.
        static partial class VehicleSession {
            static readonly Regex Boot=new Regex(@"(?m)^\[stderr\]\s+([0-9T:.\-]+Z)\s+INFO vodka: vodka build version=");
            static readonly Regex Title=new Regex(@"(?m)^\[stdout\] title[ \t]+7952987A, storage (.+?)[\\/]7952987A[\\/]storage ");
            static readonly Regex Vise=new Regex(@"^\[INFO\] vise_core bootstrap started;.*?; root=(.+)$");
            static readonly Regex Vice=new Regex(@"^\[(\d\d:\d\d:\d\d\.\d\d\d)\] ViceHook [^ ]+ .*? in (.+)$");
            static readonly Regex Catalog=new Regex(@"\bN15: catalog\b.*?\broma=(0|1)\s+vehicle=(0|1)\b");
            static readonly Regex Event=new Regex(@"^\[INFO\] \[vise-vfs\] \[stream:(bound|intercepted_at_mount|registered_addon)\] (.+?\.(?:zft|zmt)) \(");
            static readonly string[] Tiers={".zft","_mid.zft","_hi.zft"};
            static FileStream Open(string path) {
                return new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete);
            }
            internal static DateTime Started(Report d) {
                string file=Join(d.pair.runner,@"logs\launcher.log");
                if(!IsFile(file))return DateTime.MinValue;
                using(var input=Open(file)) {
                    // Sliding reverse search, bounded memory even after long drives.
                    var bytes=new byte[128*1024];
                    string suffix="";
                    for(long end=input.Length;end>0;) {
                        long begin=Math.Max(0,end-bytes.Length);
                        input.Position=begin;
                        int n=input.Read(bytes,0,(int)(end-begin));
                        if(n!=end-begin)return DateTime.MinValue;
                        string text=Encoding.UTF8.GetString(bytes,0,n)+suffix;
                        var matches=Boot.Matches(text);
                        if(matches.Count>0) {
                            Match boot=matches[matches.Count-1],title=Title.Match(text,boot.Index);
                            DateTime when;
                            if(!title.Success || !Same.Equals(title.Groups[1].Value.Replace('/','\\'),d.data) ||
                               !DateTime.TryParse(boot.Groups[1].Value,CultureInfo.InvariantCulture,
                                   DateTimeStyles.AssumeUniversal|DateTimeStyles.AdjustToUniversal,out when))return DateTime.MinValue;
                            if(Session!=null && Same.Equals(Session.runner,d.pair.runner) && when<Session.began)
                                return DateTime.MinValue;
                            return when;
                        }
                        suffix=text.Substring(0,Math.Min(text.Length,16384));end=begin;
                    }
                }
                return DateTime.MinValue;
            }
            static string[] Current(string path,DateTime since,Regex header,string root,bool timed) {
                if(!IsFile(path) || File.GetLastWriteTimeUtc(path)<since)return null;
                string[] lines;
                using(var input=Open(path)) {
                    if(input.Length>4194304)return null;
                    using(var reader=new StreamReader(input,Encoding.UTF8,true))
                        lines=reader.ReadToEnd().Split('\n');
                }
                for(int i=lines.Length-1;i>=0;i--) {
                    Match start=header.Match(lines[i].TrimEnd('\r'));
                    if(!start.Success)continue;
                    if(!Same.Equals(start.Groups[timed?2:1].Value.Replace('/','\\').TrimEnd('\\'),root))return null;
                    if(timed) {
                        TimeSpan hook;
                        if(!TimeSpan.TryParseExact(start.Groups[1].Value,@"hh\:mm\:ss\.fff",CultureInfo.InvariantCulture,out hook))return null;
                        double gap=Math.Abs((hook-since.ToLocalTime().TimeOfDay).TotalSeconds);
                        if(Math.Min(gap,86400-gap)>10)return null;
                    }
                    var result=new string[lines.Length-i-1];
                    Array.Copy(lines,i+1,result,0,result.Length);
                    return result;
                }
                return null;
            }
            // Plugin 0.1.0 reports half-open byte ranges. A swapped vehicle pool
            // and its cumulative read count cannot identify either Roma atlas.
            sealed class Atlas {
                const int Bytes=16777216;
                internal readonly string Key,Addition;
                internal bool Added;
                readonly List<KeyValuePair<int,int>> spans=new List<KeyValuePair<int,int>>();
                internal Atlas(string key,int slot,string file) {
                    Key=key;
                    Addition="adding "+key+" (texture "+slot.ToString(CultureInfo.InvariantCulture)+") from "+file+": 16777216 bytes at address ";
                }
                internal void Read(Match match) {
                    if(!Added || !Same.Equals(Key,match.Groups[1].Value))return;
                    int lo,hi;
                    if(Int32.TryParse(match.Groups[2].Value,out lo) && Int32.TryParse(match.Groups[3].Value,out hi)
                       && lo>=0 && lo<hi && hi<=Bytes)spans.Add(new KeyValuePair<int,int>(lo,hi));
                }
                internal bool HasReads {get{return spans.Count>0;}}
                internal bool Complete() {
                    spans.Sort((a,b)=>a.Key.CompareTo(b.Key));
                    int end=0;
                    foreach(var span in spans){
                        if(span.Key>end)return false;
                        end=Math.Max(end,span.Value);
                    }
                    return end==Bytes;
                }
            }
            static readonly Regex AtlasRead=new Regex(@"^read ([a-fA-F0-9]{16}): bytes ([0-9]{1,8})-([0-9]{1,8}) of its data$");
            internal static object Textures(Report d,DateTime appliedUtc,int poolRows) {
                DateTime start=Started(d);
                if(start==DateTime.MinValue || start<appliedUtc)return null;
                string root=d.pair.runner;
                var lines=Current(Join(root,"vise.log"),start,Vise,root,false);
                if(lines==null)return null;
                const string tag="] [vise-textures] ",plugin="[INFO"+tag+"vise-textures ";
                const string pool=TexturePools.Vehicles;
                int i=Array.FindLastIndex(lines,s=>s.StartsWith(plugin,StringComparison.Ordinal));
                if(i<0)return null;
                // The filenames are fixed. The first added texture follows the base pool.
                var color=new Atlas("FFFEE626878DB74C",poolRows,"790-roma-color.dgtex");
                var normal=new Atlas("FFFF56E7C92D3D03",poolRows+1,"791-roma-normal.dgtex");
                bool game=false,folder=false,vehiclePool=false,mounted=false,finished=false;
                for(++i;i<lines.Length;i++){
                    var line=lines[i];
                    int offset=line.IndexOf(tag,StringComparison.Ordinal);
                    if(offset<0 || offset>10 || !line.StartsWith("[",StringComparison.Ordinal))continue;
                    string text=line.Substring(offset+tag.Length).Trim().Replace('/','\\');
                    if(text.IndexOf("standby (nothing hooked)",StringComparison.OrdinalIgnoreCase)>=0){
                        bool missing=text.StartsWith("game folder was not found",StringComparison.OrdinalIgnoreCase);
                        return new {status="车标贴图未加载",message=missing?
                            "贴图插件找不到游戏目录。退出游戏和启动器后，从车库重新打开启动器以检查车辆贴图库。":
                            "贴图插件处于待机状态，请检查 VISE 日志。",tone="red"};
                    }
                    if(text.StartsWith("game folder: ",StringComparison.Ordinal)){
                        string path=text.Substring("game folder: ".Length).TrimEnd('\\');
                        if(!Same.Equals(path,d.pair.game) && !Same.Equals(path,root))
                            return new {status="游戏目录不匹配",message="贴图插件使用了其他游戏目录，请核对车库配置。",tone="red"};
                        game=true;
                    } else if(text.StartsWith("textures folder: ",StringComparison.Ordinal)){
                        string expected="textures folder: "+Join(root,@"mods\textures")+" (";
                        if(!text.StartsWith(expected,StringComparison.OrdinalIgnoreCase))
                            return new {status="车标贴图目录不匹配",message="贴图插件读取的目录与当前试车配置不同。",tone="red"};
                        folder=true;
                    } else if(text.EndsWith(".ttpf:",StringComparison.OrdinalIgnoreCase)){
                        vehiclePool=Same.Equals(text,pool+":");
                    } else if(vehiclePool && text.StartsWith("adding ",StringComparison.Ordinal)){
                        if(text.StartsWith(color.Addition,StringComparison.OrdinalIgnoreCase))color.Added=true;
                        if(text.StartsWith(normal.Addition,StringComparison.OrdinalIgnoreCase))normal.Added=true;
                    } else if(text.StartsWith("applying ",StringComparison.Ordinal)){
                        finished=true;
                    } else if(Same.Equals(text,"swapped the chunk table of "+pool)){
                        mounted=true;
                    } else if(mounted && text.StartsWith("read ",StringComparison.Ordinal)){
                        Match match=AtlasRead.Match(text);
                        if(match.Success){color.Read(match);normal.Read(match);}
                    }
                }
                if((finished||mounted) && (!color.Added||!normal.Added))
                    return new {status="车标贴图不完整",message="车辆贴图库缺少"+(!color.Added&&!normal.Added?"彩色和法线贴图":!color.Added?"彩色贴图":"法线贴图")+"，请检查 Roma 资源。",tone="red"};
                if(!game||!folder||!mounted)
                    return new {status="等待贴图挂载",message="尚未确认当前目录的车辆贴图库已挂载。",tone="amber"};
                if(!color.HasReads&&!normal.HasReads)
                    return new {status="已挂载，等待读取",message="请在游戏中生成 Roma，靠近车头和两侧车标。",tone="amber"};
                if(color.Complete()&&normal.Complete())
                    return new {status="已读入两张贴图",message="彩色和法线贴图均已读全。请在游戏中确认车标的显示效果。",tone="green"};
                return new {status="车标贴图读取记录不完整",message="本次日志尚未记录两张贴图的全部数据，请靠近 Roma 后再次查看。",tone="amber"};
            }
            internal static string Evidence(Report d,string key,DateTime appliedUtc) {
                if(key!="divo" && key!="roma")return "";
                DateTime start=Started(d);
                if(start==DateTime.MinValue || start<appliedUtc)return "";
                string root=d.pair.runner, stream=Join(root,d.locked?"DivoStream":@"mods\stream");
                var lines=Current(Join(root,"vise.log"),start,Vise,root,false);
                if(lines==null)return "";
                var intercept=new HashSet<string>(Same);
                var registered=new HashSet<string>(Same);
                var bound=new HashSet<string>(Same);
                foreach(var line in lines) {
                    var match=Event.Match(line);
                    if(!match.Success)continue;
                    var kind=match.Groups[1].Value;
                    var set=kind=="intercepted_at_mount"?intercept:kind=="registered_addon"?registered:bound;
                    set.Add(match.Groups[2].Value.Replace('/','\\'));
                }
                if(key=="divo") {
                    int count=0;
                    foreach(string suffix in Tiers)if(intercept.Contains(Join(stream,"thrax"+suffix)))count++;
                    if(count==3)return "本次已挂载 Divo 三档模型";
                    return count==0?"":"本次只挂载了 "+count+"/3 档 Divo 模型";
                }
                string mods=Join(root,"mods");
                var hook=Current(Join(mods,"ViceHook.log"),start,Vice,mods,true);
                int seen=0;
                if(hook!=null)foreach(string line in hook) {
                    if(line.IndexOf("N15: roma not registered",StringComparison.OrdinalIgnoreCase)>=0)seen=-1;
                    var match=Catalog.Match(line);
                    if(match.Success)seen=match.Groups[1].Value=="1" && match.Groups[2].Value=="1"?1:-1;
                }
                if(seen<0)return "本次游戏未注册 Roma";
                Func<string,bool> mountedTable=name=>intercept.Contains(Join(stream,name))||
                    intercept.Contains(Join(stream,@"vi-workshop-addons\"+name));
                bool mounted=false, complete=mountedTable("vehiclecontent.zmt")&&mountedTable("vehicles_cars_sport.zmt");
                foreach(string suffix in Tiers) {
                    string file=Join(stream,@"addon\roma"+suffix);
                    mounted|=bound.Contains(file)||registered.Contains(file);
                    complete&=registered.Contains(file);
                }
                foreach(string name in new[]{"n15rhuphv98c","n15rli87mx2b","n15roma","n15rsrztgtaa"})
                    complete&=registered.Contains(Join(stream,@"addon\"+name+".zmt"));
                if(seen==1 && complete)return "本次游戏已确认 Roma 为可用车型";
                if(seen==1)return "游戏识别到 Roma，挂载记录不完整";
                return mounted?"Roma 资源已挂载，尚无游戏注册确认":"";
            }
        }
        static object TextureEvidence(Report d,DateTime appliedUtc,int poolRows) {
            try{return VehicleSession.Textures(d,appliedUtc,poolRows);}
            catch(Exception){return null;}
        }
        static string VehicleEvidence(Report d,string key,DateTime appliedUtc) {
            try{return VehicleSession.Evidence(d,key,appliedUtc);}
            catch(Exception){return "";}
        }
    }
}
