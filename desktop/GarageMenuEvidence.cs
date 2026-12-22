using System;
using System.IO;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Workshop {
    // ViceHook records local time of day only. Anchor the last header to the
    // latest launcher boot in this runner before interpreting any menu rows.
    internal static class GarageMenuEvidence {
        static readonly CultureInfo Invariant=CultureInfo.InvariantCulture;
        static readonly Regex Boot=new Regex(@"(?m)^\[stderr\][ \t]+(\S+)[ \t]+INFO vodka: vodka build version=");
        static readonly Regex Session=new Regex(@"^\[[^\]]+\] ViceHook [0-9]");
        static readonly Regex Catalog=new Regex(@"\AVIWorkshop: catalog id=([a-z0-9_]{1,48}) valid=([01]) vehicle=([01]) key=([0-9A-F]{16})\z");
        static readonly Regex Spawn=new Regex(@"\AVIWorkshop: spawn id=([a-z0-9_]{1,48}) verified=([01]) key=([0-9A-F]{16})(?: reason=([a-z-]{1,24}))?\z");

        static string Read(string path,bool tail){
            const int max=4*1024*1024;
            using(var file=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)){
                long length=file.Length;
                if(!tail&&length>max)return "";
                int n=(int)Math.Min(length,max);
                file.Position=length-n;
                using(var reader=new BinaryReader(file)){
                    var bytes=reader.ReadBytes(n);
                    if(bytes.Length!=n||file.Length!=length)return "";
                    return Encoding.UTF8.GetString(bytes).TrimStart('\uFEFF');
                }
            }
        }
        static bool Time(string line,out TimeSpan value){
            value=TimeSpan.Zero;
            return line.Length>=15&&line[0]=='['&&line[13]==']'&&line[14]==' '&&
                TimeSpan.TryParseExact(line.Substring(1,12),@"hh\:mm\:ss\.fff",Invariant,out value);
        }
        static string Result(Match row){
            string reason=row.Groups[4].Value;
            if(row.Groups[2].Value=="1")
                return reason==""||reason=="ok"?"F4 · 已生成并核对车型":"";
            switch(reason){
                case "unavailable":return "F4 · 载具目录尚未就绪";
                case "unregistered":case "legacy-registration":return "F4 · 车型未注册，已取消生成";
                case "refused":return "F4 · 游戏拒绝生成";
                case "identity":return "F4 · 未能确认生成的车型";
                case "":return "F4 · 生成未通过核验";
                default:return "";
            }
        }
        internal static string Describe(string runner,string id,string updated){
            try{
                DateTime changed;
                if(String.IsNullOrWhiteSpace(runner)||!Path.IsPathRooted(runner)||
                   !DateTime.TryParseExact(updated,"yyyy-MM-dd HH:mm:ss",Invariant,DateTimeStyles.AssumeLocal,out changed))return "";
                string key=GarageNames.Model(GarageNames.Valid(id)).ToString("X16",Invariant);
                runner=Path.GetFullPath(runner).TrimEnd('\\');
                string mods=Path.Combine(runner,"mods"),path=Path.Combine(mods,"ViceHook.log");
                string launcher=Path.Combine(runner,@"logs\launcher.log");
                GarageFile.Safe(path);GarageFile.Safe(launcher);
                if(!File.Exists(path)||!File.Exists(launcher))return "";
                var boots=Boot.Matches(Read(launcher,true));
                DateTime start;
                if(boots.Count==0||!DateTime.TryParse(boots[boots.Count-1].Groups[1].Value,Invariant,
                    DateTimeStyles.AssumeUniversal|DateTimeStyles.AdjustToUniversal,out start))return "";
                // GarageCar.Updated has second precision. Ambiguous same-second
                // boots cannot prove that the current version was present.
                var threshold=changed.AddSeconds(1).ToUniversalTime();
                var last=File.GetLastWriteTimeUtc(path);
                if(start<threshold||last<start||start>DateTime.UtcNow)return "";
                string[] lines=Read(path,false).Split('\n');
                int first=Array.FindLastIndex(lines,s=>Session.IsMatch(s));
                TimeSpan clock;
                if(first<0||!Time(lines[first],out clock))return "";
                var header=lines[first].Substring(15).TrimEnd('\r').Replace('/','\\').TrimEnd('\\');
                if(!String.Equals(header,"ViceHook 0.9.1 (release 55c9e14) in "+mods,StringComparison.OrdinalIgnoreCase))return "";
                TimeSpan gap=clock-start.ToLocalTime().TimeOfDay;
                if(gap.TotalHours>12)gap-=TimeSpan.FromDays(1);
                if(gap.TotalHours<-12)gap+=TimeSpan.FromDays(1);
                DateTime seen=start+gap;
                if(Math.Abs(gap.TotalSeconds)>10||seen<threshold||seen>last.AddSeconds(1))return "";

                string status="";
                bool unloaded=false;
                for(int i=first+1;i<lines.Length;i++){
                    string line=lines[i].TrimEnd('\r');
                    if(!Time(line,out clock))continue;
                    string message=line.Substring(15);
                    if(message=="plugin ViceMenu.asi unloaded"||message=="plugin ViceMenu.asi loaded"){
                        unloaded=message.EndsWith(" unloaded",StringComparison.Ordinal);
                        status="";
                        continue;
                    }
                    if(unloaded||!message.StartsWith("VIWorkshop: ",StringComparison.Ordinal))continue;
                    if(message.StartsWith("VIWorkshop: index ",StringComparison.Ordinal)){status="";continue;}
                    var catalog=Catalog.Match(message);
                    var row=catalog.Success?catalog:Spawn.Match(message);
                    if(!row.Success||row.Groups[1].Value!=id)continue;
                    // A stale, out-of-order, or differently keyed row must not
                    // leave an earlier positive result on this vehicle's card.
                    var elapsed=clock-seen.ToLocalTime().TimeOfDay;
                    if(elapsed.TotalHours<-12)elapsed+=TimeSpan.FromDays(1);
                    seen+=elapsed;
                    if(elapsed<TimeSpan.Zero||seen>last.AddSeconds(1)||row.Groups[catalog.Success?4:3].Value!=key)return "";
                    if(!catalog.Success)status=Result(row);
                    else if(row.Groups[2].Value=="0")status=row.Groups[3].Value=="0"?"F4 · 游戏尚未识别车型":"";
                    else status=row.Groups[3].Value=="1"?"F4 · 游戏已识别车型":"F4 · 该编号未识别为载具";
                }
                return status;
            }catch(Exception){return "";}
        }
    }
}
