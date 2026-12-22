using System;
using System.Text.RegularExpressions;

namespace Workshop {
    internal static partial class Profile {
        static partial class VehicleSession {
            // ViceHook restarts its log on each play. Require the same profile,
            // same boot, and the marker from the exact script family.
            const string FinishLine=@"^\[\d\d:\d\d:\d\d\.\d\d\d\] ViceMenu: Lua RomaFinish: N15boot751 ";
            static readonly Regex FinishStart=new Regex(FinishLine+@"native ready\r?$");
            static readonly Regex FinishStop=new Regex(FinishLine+@"observation stopped\r?$");
            static readonly Regex FinishSample=new Regex(FinishLine+
                @"model=(roma|carbonizzare) state=(closed|raised|full|broken|unknown) prompt=[0-9A-F]{8} focus=(?:car|other|none) target=(?:car|other|none) ratio=(?:\d\.\d{3}|\?) gap_mm=\d{1,5} full=(?:true|false|\?) broken=(?:true|false|\?)\r?$");
            internal static object ObserveBoot(Report d,DateTime appliedUtc){
                var start=Started(d);
                if(start==DateTime.MinValue||start<appliedUtc)return null;
                string mods=Join(d.pair.runner,"mods");
                var hook=Current(Join(mods,"ViceHook.log"),start,Vice,mods,true);
                if(hook==null)return null;
                int at=Array.FindLastIndex(hook,line=>FinishStart.IsMatch(line));
                if(at<0)return null;
                string roma="",stock="";
                bool stopped=false;
                for(int i=at+1;i<hook.Length;i++){
                    if(FinishStop.IsMatch(hook[i])){stopped=true;break;}
                    var sample=FinishSample.Match(hook[i]);
                    if(!sample.Success)continue;
                    if(sample.Groups[1].Value=="roma")roma=sample.Groups[2].Value;
                    else stock=sample.Groups[2].Value;
                }
                return new {roma,stock,stopped};
            }
        }
        static object BootEvidence(Report d,DateTime appliedUtc){
            try{return VehicleSession.ObserveBoot(d,appliedUtc);}
            catch(Exception){return null;}
        }
    }
}
