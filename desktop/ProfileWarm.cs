using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32.SafeHandles;

namespace Workshop {
    internal static partial class Profile {
        static partial class VehicleSession {
            // "Play finished" is a footer. Find the last start even if the
            // subsequent drive has pushed startup counters far out of the tail.
            static string LastWarmStart(FileStream file) {
                const int chunk=128*1024,overlap=64;
                var buffer=new byte[chunk+overlap];
                long length=file.Length;
                for(long end=length;end>0;){
                    long begin=Math.Max(0,end-chunk);
                    int n=(int)Math.Min(length-begin,buffer.Length);
                    file.Position=begin;
                    if(file.Read(buffer,0,n)!=n)return null;
                    // ASCII preserves byte positions for seeking. Decode the
                    // complete UTF-8 path only after locating the marker.
                    int bom=begin==0&&n>=3&&buffer[0]==239&&buffer[1]==187&&buffer[2]==191?3:0;
                    var markers=Regex.Matches(Encoding.ASCII.GetString(buffer,bom,n-bom),@"(?m)^\[launcher\] Play (?!finished\b)");
                    // The overlap only completes a split marker. Its end may
                    // truncate the word "finished", so never start in it.
                    var marker=markers.Cast<Match>().LastOrDefault(m=>m.Index+bom<end-begin);
                    if(marker!=null){
                        long start=begin+bom+marker.Index;
                        var bytes=new byte[(int)Math.Min(length-start,4*1024*1024)];
                        file.Position=start;
                        if(file.Read(bytes,0,bytes.Length)!=bytes.Length||file.Length!=length)return null;
                        return Encoding.UTF8.GetString(bytes);
                    }
                    end=begin;
                }
                return null;
            }
            // Cache files on disk alone do not prove a hit. Only show counters
            // from the last launch with matching executable, data and cache.
            internal static object WarmReuse(Report d) {
                try {
                    string path=Join(d.pair.runner,@"logs\launcher.log");
                    if(!IsFile(path))return null;
                    string text;
                    using(var file=Open(path))text=LastWarmStart(file);
                    if(text==null)return null;
                    const string play="[launcher] Play ";
                    if(!text.StartsWith(play+"• "+Join(d.pair.runner,"vodka.exe")+"\n",StringComparison.OrdinalIgnoreCase) &&
                        !text.StartsWith(play+"• "+Join(d.pair.runner,"vodka.exe")+"\r\n",StringComparison.OrdinalIgnoreCase))return null;
                    var boots=Boot.Matches(text);
                    if(boots.Count!=1)return null;
                    var title=Title.Match(text,boots[0].Index);
                    var cache=Regex.Match(text,@"(?m)^\[stderr\] [^\r\n]*?dstorage store: read dir=(.+?)[\\/]dstorage entries=");
                    if(!title.Success || !cache.Success || !Same.Equals(title.Groups[1].Value.Replace('/','\\'),d.data) ||
                        !Same.Equals(cache.Groups[1].Value.Replace('/','\\'),d.cache))return null;
                    var result=Regex.Match(text,@"(?m)^\[stderr\] [^\r\n]*?pipelines: startup cache reuse checkpoint=""startup"" shader_hits=([0-9]{1,9}) shader_misses=([0-9]{1,9}) [^\r\n]*?loaded_with_blob=([0-9]{1,9}) made_without=([0-9]{1,9})\b");
                    if(!result.Success || result.Index<title.Index || result.Index<cache.Index)return null;
                    return new {hits=int.Parse(result.Groups[1].Value),misses=int.Parse(result.Groups[2].Value),
                        loaded=int.Parse(result.Groups[3].Value),made=int.Parse(result.Groups[4].Value)};
                } catch {return null;}
            }
        }
        internal static IProgress<int> WarmProgress {get;set;}
        // 0.7.7 warm caches are ordinary data. Keep all loader images, DirectStorage,
        // interim writes and any unrecognised layouts out of the new profile.
        static class WarmCache {
            internal sealed class Entry {
                internal string Relative;
                internal long Size,Stamp;
                internal bool Created;
            }
            [StructLayout(LayoutKind.Sequential)]
            struct Info {
                public uint Attr,CreatedLow,CreatedHigh,ReadLow,ReadHigh,WrittenLow,WrittenHigh,
                    Volume,SizeHigh,SizeLow,Links,IndexHigh,IndexLow;
                public long LastWrite {get{return ((long)WrittenHigh<<32)|WrittenLow;}}
            }
            [DllImport("kernel32.dll",SetLastError=true)]
            static extern bool GetFileInformationByHandle(SafeFileHandle handle,out Info info);
            [DllImport("msvcrt.dll",CallingConvention=CallingConvention.Cdecl)]
            static extern int memcmp(byte[] a,byte[] b,UIntPtr n);
            static bool Hex(string name,int len) {
                if(name.Length!=len)return false;
                foreach(char c in name)if(!(c>='a'&&c<='f'||c>='0'&&c<='9'))return false;
                return true;
            }
            static bool Ordinary(FileSystemInfo info) {
                return (info.Attributes&(FileAttributes.ReparsePoint|FileAttributes.Temporary|FileAttributes.Offline))==0;
            }
            static bool IsWarm(string parent,string name) {
                if(parent=="pipelines")return name=="created-pipelines.bin" || name=="created-shaders.bin" ||
                    name=="drawn-pipelines.txt" || name=="quad-pipelines.txt";
                if(parent==@"pipelines\blobs")return name.Length==85 && name.StartsWith("warm-manifest-v2-",StringComparison.Ordinal)
                    && name.EndsWith(".bin",StringComparison.Ordinal) && Hex(name.Substring(17,64),64);
                return Hex(name,parent.StartsWith("shaders",StringComparison.Ordinal)?62:30);
            }
            static IEnumerable<Entry> Files(string root,string relative) {
                var dir=new DirectoryInfo(Join(root,relative));
                if(!dir.Exists || !Ordinary(dir))yield break;
                foreach(var file in dir.EnumerateFiles()) {
                    if(!Ordinary(file)||!IsWarm(relative,file.Name)||file.Length<12 || file.Length>(1L<<30))continue;
                    yield return new Entry{Relative=Join(relative,file.Name),Size=file.Length,Stamp=file.LastWriteTimeUtc.ToFileTimeUtc()};
                }
            }
            internal static IEnumerable<Entry> Scan(string root) {
                foreach(var f in Files(root,"pipelines"))yield return f;
                foreach(string basePath in new[]{@"pipelines\blobs","shaders"}) {
                    if(basePath==@"pipelines\blobs" && Local(Join(root,basePath))=="")continue;
                    var dir=new DirectoryInfo(Join(root,basePath));
                    if(!dir.Exists || !Ordinary(dir))continue;
                    if(basePath==@"pipelines\blobs")foreach(var f in Files(root,basePath))yield return f;
                    foreach(var shard in dir.EnumerateDirectories()) {
                        if(!Ordinary(shard)||!Hex(shard.Name,2))continue;
                        foreach(var f in Files(root,Join(basePath,shard.Name)))yield return f;
                    }
                }
            }
            static bool Header(Entry entry,byte[] data,int count) {
                if(count<12)return false;
                string name=Path.GetFileName(entry.Relative);
                var ascii=Encoding.ASCII;
                if(name.EndsWith(".txt",StringComparison.Ordinal))
                    return count>=33 && Hex(ascii.GetString(data,0,32),32) && (data[32]==10||data[32]==13);
                if(name=="created-pipelines.bin")return ascii.GetString(data,0,8)=="VICPSOS1";
                if(name=="created-shaders.bin")return ascii.GetString(data,0,8)=="VICPSHD1";
                if(name.StartsWith("warm-manifest-v2-",StringComparison.Ordinal))
                    return count>=40 && ascii.GetString(data,0,8)=="VICMAN02" &&
                        Same.Equals(BitConverter.ToString(data,8,32).Replace("-",""),name.Substring(17,64));
                if(name.Length==30)return count>=32 && ascii.GetString(data,0,8)=="VICBLOB1" &&
                    BitConverter.ToInt64(data,8)==entry.Size-32;
                return count>=16 && ascii.GetString(data,0,4)=="VSH5" && BitConverter.ToUInt32(data,8)<=entry.Size-12 &&
                    ascii.GetString(data,12,4)=="DXBC";
            }
            const string Changed="复制期间源缓存发生变化，请关闭游戏和启动器后重试。";
            static bool Check(FileStream f,Entry entry) {
                Info info;
                Require(GetFileInformationByHandle(f.SafeFileHandle,out info) && f.Length==entry.Size &&
                    info.LastWrite==entry.Stamp,Changed);
                return info.Links==1 && (info.Attr&(uint)FileAttributes.ReparsePoint)==0;
            }
            internal static bool Probe(string root) {
                var bytes=new byte[64];
                foreach(var entry in Scan(root).Take(32)) {
                    using(var input=File.OpenRead(Join(root,entry.Relative))) {
                        if(Check(input,entry)&&Header(entry,bytes,input.Read(bytes,0,bytes.Length)))return true;
                    }
                }
                return false;
            }
            static void ReadExactly(FileStream input,byte[] buffer,int count) {
                for(int cursor=0;cursor<count;) {
                    int n=input.Read(buffer,cursor,count-cursor);
                    Require(n>0,Changed);cursor+=n;
                }
            }
            sealed class Buffers {
                internal byte[] Input=new byte[256*1024], Output=new byte[256*1024];
            }
            static long CopyFile(string root,string target,Entry entry,Buffers work) {
                using(var src=new FileStream(Join(root,entry.Relative),FileMode.Open,FileAccess.Read,FileShare.Read,4096,FileOptions.SequentialScan)){
                    if(!Check(src,entry))return 0;
                    int count=(int)Math.Min(src.Length,work.Input.Length);
                    ReadExactly(src,work.Input,count);
                    if(!Header(entry,work.Input,count))return 0;
                    using(var dst=new FileStream(Join(target,entry.Relative),FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None)) {
                        entry.Created=true;
                        for(long offset=0;offset<entry.Size;offset+=count) {
                            if(offset!=0) {
                                count=(int)Math.Min(entry.Size-offset,work.Input.Length);
                                ReadExactly(src,work.Input,count);
                            }
                            dst.Write(work.Input,0,count);
                            dst.Position=offset;
                            ReadExactly(dst,work.Output,count);
                            Require(memcmp(work.Input,work.Output,(UIntPtr)(uint)count)==0,"新缓存回读不一致，请检查磁盘。");
                        }
                        Require(dst.Length==entry.Size && Check(src,entry),Changed);
                    }
                }
                return entry.Size;
            }
            internal static long Copy(string root,string target) {
                Require(root!="" && target!="" && Directory.Exists(root) && Directory.Exists(target) &&
                    !target.StartsWith(root+"\\",StringComparison.OrdinalIgnoreCase) &&
                    !root.StartsWith(target+"\\",StringComparison.OrdinalIgnoreCase) && !Same.Equals(root,target)
                    && !Directory.EnumerateFileSystemEntries(target).Any(),"请使用独立的空缓存目录。");
                var rows=Scan(root).Take(400001).ToDictionary(f=>f.Relative,Same);
                Require(rows.Count>0 && rows.Count<=400000,"没有支持的着色器缓存，或文件数超过限制。");
                long expected=rows.Values.Sum(x=>x.Size);
                var drive=new DriveInfo(target.Substring(0,3));
                Require(drive.AvailableFreeSpace>expected+(768L<<20)+4096L*rows.Count,"复制着色器缓存所需空间不足。可关闭缓存复用后继续。");
                foreach(string dir in rows.Keys.Select(Path.GetDirectoryName).Distinct(Same)){
                    string src=Join(root,dir),dst=Join(target,dir);
                    Require(Local(src)!="" && Local(dst)!="",Changed);
                    Directory.CreateDirectory(dst);
                }
                long copied=0;
                int finished=0;
                try {
                    Parallel.ForEach<Entry,Buffers>(rows.Values,new ParallelOptions{MaxDegreeOfParallelism=4},
                        ()=>new Buffers(),(entry,loop,buffers)=>{
                            Interlocked.Add(ref copied,CopyFile(root,target,entry,buffers));
                            int n=Interlocked.Increment(ref finished);
                            if(WarmProgress!=null && (n*100/rows.Count)!=(n-1)*100/rows.Count)
                                WarmProgress.Report(n*100/rows.Count);
                            return buffers;
                        },buffers=>{});
                    Require(copied>0,"当前缓存没有匹配的着色器或管线数据。");
                    int verified=0;
                    foreach(var item in Scan(root)) {
                        Entry old;
                        Require(rows.TryGetValue(item.Relative,out old) && old.Stamp==item.Stamp && old.Size==item.Size,Changed);
                        verified++;
                    }
                    Require(rows.Count==verified,Changed);
                    return copied;
                } catch(Exception ex){
                    // Only files created by this exact operation in its unpublished empty destination.
                    foreach(var item in rows.Values.Where(v=>v.Created)) {
                        string path=Join(target,item.Relative);
                        try { if(IsFile(path)) File.Delete(path); } catch(IOException){} catch(UnauthorizedAccessException){}
                    }
                    var aggregate=ex as AggregateException;
                    if(aggregate!=null)throw new InvalidOperationException("无法完成缓存复制。"+aggregate.Flatten().InnerExceptions[0].Message);
                    throw;
                }
            }
        }
        static bool HasWarm(Report source) {
            try {
                string root=Local(source.cache);
                return root!="" && Directory.Exists(root) && WarmCache.Probe(root);
            } catch{return false;}
        }
        static long CopyWarm(Report source,string targetCache) {
            return WarmCache.Copy(Local(source.cache),Local(targetCache));
        }
        static string WarmIdentity(Report source) {
            try {
                string path=Join(source.pair.runner,@"logs\launcher.log");
                if(!IsFile(path))return "";
                var filter=new Regex(@"shader cache: translation identity[^\r\n]{0,256}?\bsignature=([a-fA-F0-9]{32})(?=\s|$)",
                    RegexOptions.CultureInvariant|RegexOptions.RightToLeft);
                using(var file=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)){
                    byte[] buf=new byte[256*1024];
                    for(long end=file.Length;end>0;) {
                        long begin=Math.Max(0,end-buf.Length);
                        file.Position=begin;
                        int n=file.Read(buf,0,(int)(end-begin));
                        var match=filter.Match(Encoding.UTF8.GetString(buf,0,n));
                        if(match.Success)return match.Groups[1].Value.ToLowerInvariant();
                        if(begin==0)break;
                        end=begin+512;
                    }
                }
            } catch{}
            return "";
        }
    }
}
