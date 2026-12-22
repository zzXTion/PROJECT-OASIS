using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;

namespace Workshop {
    // The viCAR's vehicleinfostr describes streaming parts only. Build the
    // actual CAR and hull from the user's matching 1.0.2.1 packs at install.
    internal static partial class GarageMainDefinition {
        internal static uint Layout(string game,string donor) {
            using(var f=File.OpenRead(Path.Combine(game,"packs.rpf"))){
                var bytes=Index[donor].Read(f);
                var car=new Identity(bytes);
                Need(String.Equals(car.Name,donor,StringComparison.OrdinalIgnoreCase));
                return BitConverter.ToUInt32(bytes,car.Address+256);
            }
        }
        const uint Base=0x50000000,Car=0xe59aa857,Strings=0x10;
        static void Need(bool ok){
            GarageNames.Require(ok,"独立车型主定义、部件或车壳回读失败，请核对游戏 1.0.2.1 的 packs.rpf。");
        }
        sealed class Source {
            internal readonly long Offset;
            internal readonly int[] Pages,Keys;
            internal readonly string Sha;
            internal Source(long offset,string sha,int[] pages,int[] keys){
                Offset=offset;Sha=sha;Pages=pages;Keys=keys;
            }
            internal byte[] Read(Stream file){
                Need(file.Length==4798213264L);
                var raw=new byte[Pages.Where((n,i)=>(i&1)==1).Sum()];
                long p=Offset;
                using(var reader=new BinaryReader(file,Encoding.UTF8,true)){
                    for(int i=0,at=0;i<Pages.Length;i+=2){
                        int packed=Pages[i],plain=Pages[i+1];
                        file.Position=p;
                        var data=reader.ReadBytes(packed);Need(data.Length==packed);
                        if(plain==packed)Buffer.BlockCopy(data,0,raw,at,plain);
                        else using(var payload=new MemoryStream(data,2,packed-6,false))
                        using(var zip=new DeflateStream(payload,CompressionMode.Decompress)){
                            for(int n=0;n<plain;){
                                int used=zip.Read(raw,at+n,plain-n);Need(used>0);n+=used;
                            }
                            Need(zip.ReadByte()==-1);
                        }
                        p+=(packed+15)&~15;at+=plain;
                    }
                }
                Need(GarageFile.Hash(raw)==Sha && BitConverter.ToUInt32(raw,16)==0x50524430);
                return raw;
            }
            internal void Owner(byte[] raw,ulong from,ulong to){
                Need(Keys.Length>0);
                foreach(int p in Keys){
                    Need(BitConverter.ToUInt64(raw,p)==from);
                    BitConverter.GetBytes(to).CopyTo(raw,p);
                }
            }
        }
        internal static byte[] StartupTemplate(Stream file,string donor){
            return HullIndex[donor].Read(file);
        }
        internal static byte[] Pack(byte[] data){
            Need((data.Length&15)==0);
            var result=new byte[data.Length+16];
            BitConverter.GetBytes(0x38435352).CopyTo(result,0);
            BitConverter.GetBytes(0x1f03).CopyTo(result,4);
            BitConverter.GetBytes(data.Length).CopyTo(result,8);
            BitConverter.GetBytes(3).CopyTo(result,12);
            data.CopyTo(result,16);
            return result;
        }
        static int Pointer(byte[] raw,int pos,int count){
            int p=checked((int)(BitConverter.ToUInt64(raw,pos)-Base));
            Need(p>=96&&count>0&&p<=raw.Length-count);return p;
        }
        sealed class Identity {
            internal readonly int Address,Table,Block,Size,NameAt;
            internal readonly string Name,Txd;
            internal Identity(byte[] raw){
                int n=BitConverter.ToUInt16(raw,76),dir=Pointer(raw,56,n*16);
                int hit=0;
                for(int i=0;i<n;i++){
                    int t=dir+16*i;
                    if(BitConverter.ToUInt32(raw,t)!=Car)continue;
                    Need(BitConverter.ToInt32(raw,t+4)==1152);
                    Address=Pointer(raw,t+8,1152);hit++;
                }
                Need(hit==1);
                ulong refName=BitConverter.ToUInt64(raw,Address+8);
                int block=(int)(refName&0xfffff);
                Need(block>=1&&block<=n);
                Table=dir+16*(block-1);Size=BitConverter.ToInt32(raw,Table+4);
                Need(BitConverter.ToUInt32(raw,Table)==Strings);
                Block=Pointer(raw,Table+8,Size);
                NameAt=Block+checked((int)(refName>>20));
                Name=Value(raw,NameAt);
                ulong txd=BitConverter.ToUInt64(raw,Address+40);
                Need((txd&0xfffff)==(ulong)block);
                Txd=Value(raw,Block+checked((int)(txd>>20)));
            }
            string Value(byte[] raw,int at){
                Need(at>=Block&&at<Block+Size);
                int end=Array.IndexOf(raw,(byte)0,at,Block+Size-at);
                Need(end>=at);return Encoding.ASCII.GetString(raw,at,end-at);
            }
            internal byte[] Rename(byte[] raw,string id){
                var bytes=Encoding.ASCII.GetBytes(id);
                int txdOffset=(int)(BitConverter.ToUInt64(raw,Address+40)>>20);
                if(bytes.Length<=Name.Length&&(Block+txdOffset<NameAt||Block+txdOffset>NameAt+Name.Length)){
                    Array.Clear(raw,NameAt,Name.Length+1);bytes.CopyTo(raw,NameAt);
                }else{
                    // The TXD may be empty, shared, or adjacent to the name.
                    // Move the whole string block; preserve every old offset.
                    int at=raw.Length,size=Size+bytes.Length+1;
                    int memory=Pointer(raw,8,16);
                    Need(raw[memory+9]==0 && raw[memory+8]>=1 && raw[memory+8]<=2);
                    int aligned=(size+15)&~15;
                    if(raw.Length%65536==0&&raw[memory+8]==1){
                        // A single full run has no second page slot. Its validated
                        // padding lies beyond all data and typed resource blocks.
                        at-=aligned;
                        for(int i=at;i<raw.Length;i++)Need(raw[i]==0);
                        int dir=Pointer(raw,56,16);
                        for(int i=0;i<BitConverter.ToUInt16(raw,76);i++){
                            int t=dir+i*16,n=BitConverter.ToInt32(raw,t+4);
                            Need(Pointer(raw,t+8,n)+n<=at);
                        }
                    }else Array.Resize(ref raw,at+aligned);
                    Buffer.BlockCopy(raw,Block,raw,at,Size);
                    bytes.CopyTo(raw,at+Size);
                    BitConverter.GetBytes(size).CopyTo(raw,Table+4);
                    BitConverter.GetBytes(Base+(ulong)at).CopyTo(raw,Table+8);
                    ulong prior=BitConverter.ToUInt64(raw,Address+8);
                    BitConverter.GetBytes(((ulong)Size<<20)|(prior&0xfffff)).CopyTo(raw,Address+8);
                    // Preserve the archived run count, including an empty second
                    // slot when the extended tail ends at the next page boundary.
                    Need(raw[memory+8]>=(raw.Length>=65536?1:0)+(raw.Length%65536==0?0:1));
                }
                return raw;
            }
        }
        internal static byte[][] Build(string game,string donor,string id,byte[] streamFile,HashSet<uint> occupied,
            bool sourceExhaust=false,string engineSound=null,uint? layout=null){
            GarageNames.CheckTarget(id,true);
            GarageNames.Require(Index.ContainsKey(donor)&&HullIndex.ContainsKey(donor),"此参考车缺少经核验的车型主定义或车壳。");
            string path=Path.Combine(game,"packs.rpf");GarageFile.Safe(path);
            var source=Index[donor];var shell=HullIndex[donor];
            byte[] main,hull;
            using(var f=File.OpenRead(path)){main=source.Read(f);hull=shell.Read(f);}
            // The .viCAR donor was already verified against the original stream
            // structure and all three rig tiers before this conversion.
            GarageResource.Verify(id+"_vehicleinfostr.zmt",id,streamFile);
            var stream=new byte[streamFile.Length-16];
            Buffer.BlockCopy(streamFile,16,stream,0,stream.Length);
            var original=new Identity(main);
            uint donorLayout=BitConverter.ToUInt32(main,original.Address+256);
            Need(String.Equals(original.Name,donor,StringComparison.OrdinalIgnoreCase));
            ulong from=GarageNames.Model(donor),to=GarageNames.Model(id);
            main=original.Rename(main,id);
            source.Owner(main,from,to);shell.Owner(hull,from,to);
            GarageMainLinks.Apply(main,stream,donor,id);
            if(sourceExhaust)GarageMainLinks.SuppressExhaust(main);
            // Only newly registered add-ons pass through this private copy.
            // Drop tracker hardware from every spawning variant, including
            // packages created before the workshop exposed vehicle options.
            GarageMainLinks.SuppressTrackers(main);
            GarageMainLinks.CheckUnique(main,stream,occupied);
            if(engineSound!=null)GarageEngineSound.Bind(main,original.Address,engineSound);
            // Layout IDs are looked up independently of the startup bundles.
            // The supplied ID is a cross-check, never a replacement slot.
            Need(!layout.HasValue||layout.Value==donorLayout);
            var check=new Identity(main);
            Need(donorLayout!=0&&BitConverter.ToUInt32(main,check.Address+256)==donorLayout);
            Need(check.Name==id&&check.Txd==original.Txd&&check.Address==original.Address);
            if(engineSound!=null)GarageEngineSound.ReadBack(main,check.Address,engineSound);
            Need(source.Keys.All(p=>BitConverter.ToUInt64(main,p)==to)&&shell.Keys.All(p=>BitConverter.ToUInt64(hull,p)==to));
            var parts=Pack(stream);
            GarageResource.Verify(id+"_vehicleinfostr.zmt",id,parts);
            return new[]{parts,Pack(hull),Pack(main)};
        }
    }
}
