using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace Workshop {
    // 1.0.2.1 PSIN vehiclecontent. The only appended records are startup bundles,
    // not duplicate vehicle identities. The launcher owns the separate definitions.
    internal static class GarageCatalog {
        const long SourceLength = 4798213264L, SourceOffset = 199991296L;
        const int CompressedLength = 11164, RawLength = 30904, Row = 16;
        const string CompressedHash = "a72b9b65e6772f0ad900e9af1b8c142356e96b679816f2feadb0f34cd66e9050";
        const string RawHash = "5b62a70aaacac4c3200302cd9ffcf9c4620c8aa9e3e6507900b6e7d2c358c994";
        static readonly string[] BaseBundles = {"common_vehicle","lights_and_vehicleinfo"};
        static readonly uint[] Tags = {0,0xbd74776b,0x8d0b1c3c,0x44,0x10,0x3021e8c0,0x4a};
        static void Check(bool state) {
            GarageNames.Require(state,"原生车辆目录的布局或回读结果不符，已中止。");
        }
        static byte[] ReadStock(string game) {
            GarageNames.Require(!String.IsNullOrWhiteSpace(game),"新增车辆需要先在设置中确认游戏目录。");
            string path = Path.Combine(game,"packs.rpf");
            GarageFile.Safe(path);
            const string issue = "需要原始 1.0.2.1 版 packs.rpf 中的车辆目录。";
            byte[] z;
            using (var file = File.OpenRead(path))
            using (var reader = new BinaryReader(file)) {
                GarageNames.Require(file.Length == SourceLength,issue);
                file.Position = SourceOffset;
                z = reader.ReadBytes(CompressedLength);
            }
            GarageNames.Require(z.Length == CompressedLength && GarageFile.Hash(z) == CompressedHash,issue);
            // .NET Framework's DeflateStream expects the raw payload, without the
            // two-byte zlib header and four-byte trailer. Both were checked above.
            var raw = new byte[RawLength];
            using (var payload = new MemoryStream(z,2,z.Length-6,false))
            using (var unzip = new DeflateStream(payload,CompressionMode.Decompress)) {
                for (int n = 0; n < raw.Length;) {
                    int used = unzip.Read(raw,n,raw.Length-n);
                    GarageNames.Require(used > 0,issue);
                    n += used;
                }
                GarageNames.Require(unzip.ReadByte() == -1 && GarageFile.Hash(raw) == RawHash,issue);
            }
            return raw;
        }
        static uint ReadBE(byte[] b,int p) {
            return ((uint)b[p]<<24) | ((uint)b[p+1]<<16) | ((uint)b[p+2]<<8) | b[p+3];
        }
        static void WriteBE(byte[] b,int p,uint x) {
            for (int i=3;i>=0;--i) { b[p+i]=(byte)(x & 255); x>>=8; }
        }
        internal static uint Checksum(byte[] b) {
            // PSIN CHKS uses signed bytes, with both size and checksum cells cleared.
            unchecked {
                uint x=0x3fac7125;
                for (int i=0;i<b.Length;i++) {
                    int value=i>=b.Length-12 && i<b.Length-4 ? 0 : (sbyte)b[i];
                    x=(x+(uint)value)*1025u; x^=x>>6;
                }
                x*=9; return (x^(x>>11))*32769u;
            }
        }
        static void Seal(byte[] b) {
            WriteBE(b,b.Length-12,(uint)b.Length);
            WriteBE(b,b.Length-8,Checksum(b));
        }

        sealed class Table {
            readonly byte[] data;
            readonly int[] start=new int[7], size=new int[7];
            internal readonly int End, BundleRef, Insert;
            internal readonly string[] Models;
            internal int NameBytes { get { return size[3]; } }
            int Int(int pos) { return BitConverter.ToInt32(data,pos); }
            int Resolve(int pos,int block,int count) {
                Check(Int(pos)==count && Int(pos+4)==count);
                ulong ptr=BitConverter.ToUInt64(data,pos+8);
                int stride=block==3?Row:block==6?4:1;
                int offset=checked((int)(ptr>>20));
                Check((ptr&0xfffff)==(ulong)block && offset%stride==0 && offset<=size[block]-count*stride);
                return start[block]+offset;
            }
            string[] Strings(int pos,int count) {
                var result=new string[count];
                int p=Resolve(pos,3,count);
                for (int i=0;i<count;i++,p+=Row) {
                    int begin=p, length=data[p+15]&127;
                    if ((data[p+15]&128)!=0) {
                        Check(length>=1 && length<=14);
                        for (int j=length;j<15;j++) Check(data[p+j]==0);
                    } else {
                        ulong ptr=BitConverter.ToUInt64(data,p);
                        int offset=checked((int)(ptr>>20));
                        length=BitConverter.ToUInt16(data,p+8);
                        Check(length>0 && BitConverter.ToUInt16(data,p+10)==length+1 && Int(p+12)==1);
                        Check((ptr&0xfffff)==4 && offset<size[4]-length);
                        begin=start[4]+offset;
                        Check(data[begin+length]==0);
                    }
                    for (int j=0;j<length;j++) Check(data[begin+j]>0 && data[begin+j]<128);
                    result[i]=Encoding.ASCII.GetString(data,begin,length);
                }
                return result;
            }
            internal Table(byte[] bytes,string[] bundles) {
                data=bytes;
                int p=0;
                foreach (string section in new [] {"PSIN","LSCH","LENM","LSNS","LGID","LRSC","CHKS"}) {
                    Check(p<=data.Length-8 && Encoding.ASCII.GetString(data,p,4)==section);
                    int length=checked((int)ReadBE(data,p+4));
                    Check(length>=8 && length<=data.Length-p && (section!="CHKS" || length==20));
                    p+=length;
                }
                Check(p==data.Length && Encoding.ASCII.GetString(data,p-4,4)=="zppp");
                Check(ReadBE(data,p-12)==data.Length && ReadBE(data,p-8)==Checksum(data));
                End=(int)ReadBE(data,4);
                p=112;
                for (int i=1;i<=6;i++) {
                    int entry=8+Row*(i-1);
                    Check(BitConverter.ToUInt32(data,entry)==Tags[i]);
                    start[i]=p;
                    size[i]=Int(entry+4);
                    Check(size[i]>0 && size[i]<=End-p);
                    p=(p+size[i]+15)&~15;
                }
                Check(p==End && size[1]==24 && size[2]==48 && size[5]==144);
                Check(BitConverter.ToUInt32(data,start[1])==GarageNames.Meta("priority_1"));
                int root=start[5];
                Resolve(root+48,3,376);
                Check(Resolve(root+80,2,1)==start[2] && Resolve(root+96,1,1)==start[1]);
                Resolve(root+112,3,59);
                Models=Strings(root+64,327);
                Check(Models.SequenceEqual(Strings(start[2]+32,327).Select(s=>s.ToLowerInvariant())));
                Check(Models.Distinct().Count()==327 && Models.Contains("carbonizzare") && Models.Contains("thrax"));
                int first=Resolve(start[1]+8,6,329);
                var priority=new HashSet<uint>();
                for (int i=0;i<329;i++) priority.Add(BitConverter.ToUInt32(data,first+4*i));
                Check(priority.Count==327 && priority.SetEquals(Models.Select(GarageNames.Meta)));
                BundleRef=root+128;
                Insert=start[3]+size[3];
                Check(Resolve(BundleRef,3,bundles.Length)+bundles.Length*Row==Insert);
                Check(Strings(BundleRef,bundles.Length).SequenceEqual(bundles));
                int schemaRefs=0;
                for (int i=End;i<=data.Length-12;i++)
                    if (BitConverter.ToUInt32(data,i)==0xbda5f9f5 && Int(i+4)==128 && Int(i+8)==0x000d005c) schemaRefs++;
                Check(schemaRefs==1);
            }
        }

        // Rebuild both the installed prefix and the final list from the same
        // stock directory. Never allow a compiled car to replace other aliases.
        internal static byte[] Append(string game,byte[] prefix,IEnumerable<string> additions) {
            var names=new List<string>();
            if(prefix!=null){
                var stock=ReadStock(game);
                int n=prefix.Length-stock.Length;
                Check(n>=0 && n%Row==0 && n<=775*Row);
                int first=new Table(stock,BaseBundles).Insert;
                for(int i=0;i<n;i+=Row){
                    int count=prefix[first+i+15]-128;
                    Check(count>0&&count<=14);
                    names.Add(Encoding.ASCII.GetString(prefix,first+i,count));
                }
                Check(Build(game,names.ToArray()).SequenceEqual(prefix));
            }
            return Build(game,names.Concat(additions).ToArray());
        }
        internal static byte[] Build(string game,string[] aliases) {
            GarageNames.Require(aliases!=null && aliases.Length<=3*256+4+3,"新增启动资源数量超出此版支持范围。");
            aliases=(string[])aliases.Clone();
            foreach (string name in aliases) {
                GarageNames.Require(name!=null && Regex.IsMatch(name,@"\A[a-z0-9]{1,14}\z"),"启动资源名只支持 1 至 14 位小写英文字母和数字。");
                GarageNames.Valid(name);
            }
            byte[] stock=ReadStock(game);
            var before=new Table(stock,BaseBundles);
            if (aliases.Length==0) return stock;
            var reserved=before.Models.Concat(BaseBundles).Concat(new[]{"vehiclecontent"}).ToArray();
            var ids=new HashSet<uint>(reserved.Select(GarageNames.Meta));
            var keys=new HashSet<ulong>(reserved.Select(GarageNames.Model));
            foreach (string name in aliases)
                GarageNames.Require(ids.Add(GarageNames.Meta(name)) && keys.Add(GarageNames.Model(name)),
                    "启动资源名已被原车或其他新增车辆占用。");

            int delta=aliases.Length*Row;
            int count=BaseBundles.Length+aliases.Length;
            var result=new byte[stock.Length+delta];
            Buffer.BlockCopy(stock,0,result,0,before.Insert);
            Buffer.BlockCopy(stock,before.Insert,result,before.Insert+delta,stock.Length-before.Insert);
            int cursor=before.Insert;
            foreach (string name in aliases) {
                Encoding.ASCII.GetBytes(name).CopyTo(result,cursor);
                result[cursor+15]=(byte)(128+name.Length);
                cursor+=Row;
            }
            WriteBE(result,4,(uint)(before.End+delta));
            BitConverter.GetBytes(before.NameBytes+delta).CopyTo(result,44);
            int nextRef=before.BundleRef+delta;
            BitConverter.GetBytes(count).CopyTo(result,nextRef);
            BitConverter.GetBytes(count).CopyTo(result,nextRef+4);
            Seal(result);

            var after=new Table(result,BaseBundles.Concat(aliases).ToArray());
            Check(after.BundleRef==nextRef && after.Insert==cursor);
            // Undo just the insertion and the three updated fields. Exact equality
            // covers every original reference, duplicate, padding byte and schema.
            var restored=new byte[stock.Length];
            Buffer.BlockCopy(result,0,restored,0,before.Insert);
            Buffer.BlockCopy(result,cursor,restored,before.Insert,stock.Length-before.Insert);
            Buffer.BlockCopy(stock,4,restored,4,4);
            Buffer.BlockCopy(stock,44,restored,44,4);
            Buffer.BlockCopy(stock,before.BundleRef,restored,before.BundleRef,8);
            Seal(restored);
            Check(stock.SequenceEqual(restored));
            return result;
        }
    }
}
