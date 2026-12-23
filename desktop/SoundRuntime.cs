using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;

namespace Workshop {
    internal static partial class Profile {
        static partial class Originals {
            static partial void CheckSoundScript(string folder,ref bool known) {
                known=SoundFiles.Known(folder)||Observer.Known(folder);
            }
        }

        // Only a fixed assembly resource can run in ViceMenu. A vehicle package
        // contributes audio data and a numeric key, never a file name or script.
        internal static class SoundFiles {
            const string Mod="VishvaEngine";
            const string Location=@"mods\scripts\"+Mod;
            static readonly byte[] Program=ReadScript();
            static byte[] ReadScript() {
                using(var src=typeof(Profile).Assembly.GetManifestResourceStream("VI.Sound.lua"))
                using(var bytes=new MemoryStream()){
                    src.CopyTo(bytes);return bytes.ToArray();
                }
            }
            static bool Valid(string index) {
                return index.Length<=65536 && Regex.IsMatch(index,@"\AVW1 [0-9a-f]{32}\n(?:[0-9a-f]{16}\n)+\z");
            }
            internal static bool Known(string folder) {
                if(Path.GetFileName(folder)!=Mod || Local(folder)=="" || !Directory.Exists(folder))return false;
                try {
                    return Directory.EnumerateFileSystemEntries(folder).Count()==2 &&
                        Has(folder,"main.lua") && Has(folder,"models.txt") &&
                        Vice.Read(Join(folder,"main.lua"),Program.Length,true).SequenceEqual(Program) &&
                        Valid(Utf8.GetString(Vice.Read(Join(folder,"models.txt"),65536,true)));
                }catch(InvalidOperationException){return false;}
            }
            internal static void Publish(string root,string token,IEnumerable<ulong> keys) {
                var dest=Join(root,Location);
                var models=String.Concat(keys.OrderBy(k=>k).Select(k=>k.ToString("x16")+"\n"));
                var index="VW1 "+token+"\n"+models;
                bool remove=models.Length==0;
                if(remove && !Directory.Exists(dest))return;
                string changed=LocalText("自定义声浪脚本目录已变更，保留现有文件。",
                    "The custom sound folder has changed. Existing files have been kept.");
                Require(Local(dest)!="" && !File.Exists(dest),changed);
                bool exists=Directory.Exists(dest);
                Require(!exists || Known(dest),changed);
                if(remove) {
                    File.Delete(Join(dest,"main.lua"));
                    File.Delete(Join(dest,"models.txt"));
                    Directory.Delete(dest,false);
                    return;
                }
                Require(Valid(index),changed);
                Folder(root,@"mods\scripts");
                string relative=@"WorkshopSession\sound-"+Guid.NewGuid().ToString("N");
                Folder(root,relative);
                var stage=Join(root,relative);
                var file=Join(stage,"models.txt");
                File.WriteAllText(file,index,Utf8);
                if(exists) {
                    Require(Known(dest),changed);
                    File.Replace(file,Join(dest,"models.txt"),null);
                    Directory.Delete(stage,false);
                }else {
                    File.WriteAllBytes(Join(stage,"main.lua"),Program);
                    Require(Local(stage)==stage && Local(dest)==dest && !Directory.Exists(dest),changed);
                    Directory.Move(stage,dest);
                }
                Require(Known(dest) && File.ReadAllText(Join(dest,"models.txt"),Utf8)==index,changed);
            }
        }

        // Consume only full lines from this launch. The per-launch token
        // excludes previous drives even if the log rolls over or is truncated.
        internal sealed class SoundTail {
            readonly string file;
            readonly byte[] buf=new byte[8192];
            long offset;
            string pending="";
            internal SoundTail(string file) {
                this.file=file;
                if(IsFile(file))offset=new FileInfo(file).Length;
            }
            internal void Poll(SoundSignal signal,long now) {
                if(!IsFile(file))return;
                try {
                    using(var f=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)){
                        if(!Vice.SingleFile(f))return;
                        long length=f.Length;
                        if(length==offset)return;
                        if(length<offset || length-offset>buf.Length){
                            offset=Math.Max(0,length-buf.Length);pending="";
                        }
                        f.Position=offset;
                        int n=f.Read(buf,0,(int)(length-offset));offset+=n;
                        string[] lines=(pending+Utf8.GetString(buf,0,n)).Split('\n');
                        for(int i=0;i<lines.Length-1;i++)signal.Read(lines[i].TrimEnd('\r'),now);
                        pending=lines.Last().Length>256?"":lines.Last();
                    }
                } catch(IOException){} catch(UnauthorizedAccessException){}
            }
        }

        sealed class SoundSession {
            internal readonly string Root;
            readonly string host;
            readonly SoundSignal signal;
            readonly SoundTail tail;
            readonly Thread worker;
            volatile bool cancel,failed,playing;
            internal SoundSession(string root,SoundSignal signal,string hostPath="") {
                Root=root;this.signal=signal;
                host=hostPath;
                tail=new SoundTail(Join(root,@"mods\ViceHook.log"));
                worker=new Thread(Run){IsBackground=true,Name="Vishva engine sound"};
            }
            internal void Start(){worker.Start();}
            internal void Stop(){cancel=true;if(worker.IsAlive)worker.Join(700);}
            internal string Status() {
                if(failed)return LocalText("自定义声浪播放失败，请检查音频输出。","Custom engine sound failed. Check your audio output.");
                if(signal.Fault)return LocalText("自定义声浪未读到驾驶状态。","Custom engine sound could not read driving data.");
                if(signal.RoadOnly)return LocalText("未读到发动机状态，仅在行驶时叠加声浪。","Engine state unavailable. Sound plays only in motion.");
                if(playing)return LocalText("正在叠加自定义声浪。","Custom engine sound is playing.");
                if(signal.Ready)return LocalText("声浪已就绪，驾驶对应车辆时播放。","Sound ready. Drive the selected vehicle to hear it.");
                return LocalText("等待游戏载入声浪脚本，请保持工坊运行。","Waiting for the sound script. Keep the workshop running.");
            }
            void Run() {
                SoundOutput device=null;
                var mixer=new SoundMixer();
                var frame=new short[SoundMixer.Frames];
                var timer=Stopwatch.StartNew();
                long nextCheck=0,lastPlayed=0;
                bool running=false,seen=false;
                try {
                    while(!cancel) {
                        long now=timer.ElapsedMilliseconds;
                        if(now>=nextCheck) {
                            running=host!=""?HostDiscovery.Running(Root,host):Active("vodka",Join(Root,"vodka.exe"));
                            seen|=running;
                            if(!running && (seen || (now>30000&&!HostActive(host!=""?host:Join(Root,Launcher)))))break;
                            nextCheck=now+500;
                        }
                        if(!running){Thread.Sleep(100);continue;}
                        tail.Poll(signal,now);
                        var clip=signal.Active(now);
                        if(clip!=null || mixer.Playing) {
                            if(device==null)device=new SoundOutput();
                            mixer.Render(frame,clip,signal.Speed,signal.Throttle);
                            device.Play(frame);
                            playing=mixer.Playing;lastPlayed=now;
                        }else{
                            if(device!=null && now-lastPlayed>500){device.Dispose();device=null;}
                            Thread.Sleep(35);
                        }
                    }
                }catch(Exception){failed=true;}
                finally{
                    playing=false;
                    if(device!=null)device.Dispose();
                }
            }
        }

        static SoundSession sound;
        internal static void StopSound(){
            var old=Interlocked.Exchange(ref sound,null);
            if(old!=null)old.Stop();
        }
        static partial void PrepareSound(string home,Report d,ref Action start) {
            StopSound();
            string root=d.pair.runner;
            var clips=GarageSound.Clips(root,home).ToDictionary(k=>k.Key,k=>new SoundClip(k.Value.Item1,k.Value.Item2));
            if(clips.Count>0)
                Require(SessionMenuReady(home,d),
                    LocalText("使用自定义声浪前，请先安装或升级工坊菜单。",
                        "Install or update the F4 menu before using custom engine sounds."));
            string token=Guid.NewGuid().ToString("N");
            SoundFiles.Publish(root,token,clips.Keys);
            if(clips.Count==0)return;
            var prepared=new SoundSession(root,new SoundSignal(token,clips),d.directVise?d.HostPath:"");
            start=()=>{sound=prepared;prepared.Start();};
        }
        static partial void SoundStatus(string root,ref string message) {
            var current=sound;
            if(current!=null && Same.Equals(root,current.Root))message+=" "+current.Status();
        }
    }
}
