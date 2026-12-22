using System;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Globalization;
using System.Collections.Generic;

namespace Workshop {
    // Read-only, scoped to one installation and the most recent launcher boot.
    // A texture read can cover part of a page or overlap previous data.
    internal static class GarageBadgeEvidence {
        const string Pending="待试车";
        const string Badge="[INFO] [vw-badges] ",Texture="[INFO] [vise-textures] ";
        const int Bytes=16777216;
        static readonly StringComparer Same=StringComparer.OrdinalIgnoreCase;
        static readonly Regex Boot=new Regex(@"(?m)^\[stderr\][ \t]+([0-9T:.\-]+Z)[ \t]+INFO vodka: vodka build version=");
        static readonly Regex Header=new Regex(@"^\[INFO\] vise_core bootstrap started;.*?; root=(.+)$");
        static readonly Regex Mount=new Regex(@"^adding ([0-9a-fA-F]{16}) \(texture [0-9]+\) from (?:VI-Workshop\\)?([0-9a-fA-F]{16})\.dgtex: 16777216 bytes at address ");
        static readonly Regex Read=new Regex(@"^read ([0-9a-fA-F]{16}): bytes ([0-9]{1,8})-([0-9]{1,8}) of its data$");
        static readonly Regex DirectoryLine=new Regex(@"^stage=directory model=([a-z0-9_]+) diffuse=([0-9A-Fa-f]{16}) normal=([0-9A-Fa-f]{16})$");
        static readonly Regex Expand=new Regex(@"^stage=(expanded|mismatch) model=([a-z0-9_]+) .+ expanded=([0-9]+) mismatches=([0-9]+)$");
        sealed class Atlas {
            internal readonly string Key;
            internal Atlas(string key){Key=key;}
            internal bool Added,Invalid;
            readonly List<KeyValuePair<int,int>> ranges=new List<KeyValuePair<int,int>>();
            internal void Add(Match m) {
                if(!Added||!Same.Equals(Key,m.Groups[1].Value))return;
                int lo=Int32.Parse(m.Groups[2].Value,CultureInfo.InvariantCulture);
                int hi=Int32.Parse(m.Groups[3].Value,CultureInfo.InvariantCulture);
                if(lo>=hi||hi>Bytes||ranges.Count>=4096){Invalid=true;return;}
                ranges.Add(new KeyValuePair<int,int>(lo,hi));
            }
            internal string State() {
                if(Invalid)return "区间异常";
                if(!Added||ranges.Count==0)return "读取未确认";
                ranges.Sort((a,b)=>a.Key.CompareTo(b.Key));
                int end=0;
                foreach(var span in ranges){
                    if(span.Key>end)return "部分读取";
                    end=Math.Max(end,span.Value);
                }
                return end==Bytes?"已读全":"部分读取";
            }
        }
        static bool Safe(string root,string relative){
            string path=root;
            foreach(string part in relative.Split('\\')){
                path=Path.Combine(path,part);
                if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)return false;
            }
            return File.Exists(path);
        }
        static string Text(string path,bool tail){
            const int max=4194304;
            using(var f=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)){
                if(!tail&&f.Length>max)return "";
                int n=(int)Math.Min(f.Length,max);
                f.Position=f.Length-n;
                var bytes=new byte[n];
                for(int i=0;i<n;){
                    int read=f.Read(bytes,i,n-i);
                    if(read==0)return "";
                    i+=read;
                }
                return Encoding.UTF8.GetString(bytes).TrimStart('\uFEFF');
            }
        }
        internal static string Describe(string runner,string id,Dictionary<string,string> art){
            try{
                if(String.IsNullOrWhiteSpace(runner)||!Regex.IsMatch(id??"",@"\A[a-z0-9_]{1,48}\z")||
                   art==null||art.Count!=3||!art.ContainsKey(id+".vibadge"))return Pending;
                var names=new List<string>();
                foreach(var name in art.Keys)if(Regex.IsMatch(name,@"\A[0-9a-f]{16}\.dgtex\z"))names.Add(name.Substring(0,16));
                if(names.Count!=2)return Pending;
                names.Sort(StringComparer.Ordinal);
                runner=Path.GetFullPath(runner).TrimEnd('\\');
                string directory=@"mods\textures\VI-Workshop\"+id+".vibadge";
                if(!Safe(runner,directory)||!Safe(runner,@"logs\launcher.log")||!Safe(runner,"vise.log"))return Pending;
                var boots=Boot.Matches(Text(Path.Combine(runner,@"logs\launcher.log"),true));
                DateTime started;
                if(boots.Count==0||!DateTime.TryParse(boots[boots.Count-1].Groups[1].Value,CultureInfo.InvariantCulture,
                    DateTimeStyles.AssumeUniversal|DateTimeStyles.AdjustToUniversal,out started))return Pending;
                string path=Path.Combine(runner,"vise.log");
                var file=new FileInfo(Path.Combine(runner,directory));
                if(started<file.CreationTimeUtc||started<file.LastWriteTimeUtc||File.GetLastWriteTimeUtc(path)<started)return Pending;
                string[] lines=Text(path,false).Split('\n');
                int first=Array.FindLastIndex(lines,s=>s.StartsWith("[INFO] vise_core bootstrap started;",StringComparison.Ordinal));
                if(first<0||!Same.Equals(Header.Match(lines[first].TrimEnd('\r')).Groups[1].Value.Replace('/','\\').TrimEnd('\\'),runner))return Pending;
                var models=new HashSet<string>(new[]{id,id+"_mid",id+"_hi"},StringComparer.Ordinal);
                var expanded=new HashSet<string>(StringComparer.Ordinal);
                var color=new Atlas(names[0]);var normal=new Atlas(names[1]);
                bool ready=false,matched=false,error=false;
                for(int i=first+1;i<lines.Length;i++){
                    string line=lines[i].TrimEnd('\r');
                    if(line.StartsWith(Badge,StringComparison.Ordinal)){
                        string text=line.Substring(Badge.Length);
                        if(text.StartsWith("stage=disabled",StringComparison.Ordinal))return "本次车标依赖组件未启用";
                        if(text.StartsWith("stage=ready ",StringComparison.Ordinal)){
                            if(ready)return Pending;
                            ready=true;continue;
                        }
                        Match m=DirectoryLine.Match(text);
                        if(ready&&m.Success&&models.Contains(m.Groups[1].Value)){
                            if(!Same.Equals(color.Key,m.Groups[2].Value)||!Same.Equals(normal.Key,m.Groups[3].Value))return Pending;
                            matched=true;
                        }
                        m=Expand.Match(text);
                        if(matched&&m.Success&&models.Contains(m.Groups[2].Value)){
                            if(m.Groups[1].Value=="mismatch"||m.Groups[4].Value!="0")error=true;
                            else if(m.Groups[3].Value!="0")expanded.Add(m.Groups[2].Value);
                        }
                    }else if(line.StartsWith(Texture,StringComparison.Ordinal)){
                        string text=line.Substring(Texture.Length).Trim().Replace('/','\\');
                        Match m=Mount.Match(text);
                        if(m.Success&&Same.Equals(m.Groups[1].Value,m.Groups[2].Value)){
                            if(Same.Equals(m.Groups[1].Value,color.Key))color.Added=true;
                            if(Same.Equals(m.Groups[1].Value,normal.Key))normal.Added=true;
                        }
                        m=Read.Match(text);
                        if(m.Success){color.Add(m);normal.Add(m);}
                    }
                }
                if(!matched)return Pending;
                return "最近试车 · "+(error?"依赖不匹配":"依赖已展开 "+expanded.Count+"/3 档")+
                    " · 彩色"+color.State()+" · 法线"+normal.State()+" · 外观待确认";
            }catch(Exception){return Pending;}
        }
    }
}
