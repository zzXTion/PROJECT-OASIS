using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;

namespace Workshop {
    // Component catalogs are native PSIN tables, not interchangeable templates.
    // Read the stock table for each donor class and keep the secondary records
    // after the pairs that register the new cars. Never patch a game archive.
    internal static partial class GarageComponents {
        internal const string FileName = "vehicles_cars_muscle.zmt";
        sealed class Source {
            internal readonly long Start;
            internal readonly int Size;
            internal readonly int[] Pages;
            internal readonly string Packed,Hash;
            internal Source(long start,int size,string packed,string hash,params int[] pages) {
                Start=start;Size=size;Packed=packed;Hash=hash;Pages=pages;
            }
        }
        // Logical block IDs. The actual on-disk indices vary because blocks 5
        // and 15 occur only in some catalogs. Block 15 precedes 11 on disk.
        static readonly uint[] Types = {0,0x06b510a2,1,0xa73568b2,0x35113883,0xccc5bbe5,0x5c,
            0x70a06c31,7,0x11,0x13,0x4f,0xfa7cf588,0x34,0x101,0x15};
        static readonly string[] Models={"_hi","_mid",""};
        internal static bool Supported(string file){return file!=null && Sources.ContainsKey(file);}
        internal static string Catalog(string donor) {
            Check(GarageRegistration.SupportsDonor(donor??"phoenix"));
            string name=GarageLamps.FileName(donor??"phoenix");
            Check(Supported(name));return name;
        }
        static void Check(bool ok) {
            if(!ok)throw new InvalidOperationException("车型组件表与参考车不符或回读失败，请检查 1.0.2.1 原始 levels.rpf。");
        }
        static int Align(int n){return (n+15)&~15;}
        static uint Word(byte[] b,int at){return BitConverter.ToUInt32(b,at);}
        static ulong Long(byte[] b,int at){return BitConverter.ToUInt64(b,at);}
        static void Put(byte[] b,int at,ulong value){Buffer.BlockCopy(BitConverter.GetBytes(value),0,b,at,8);}
        static int Big(byte[] b,int at){return b[at]<<24 | b[at+1]<<16 | b[at+2]<<8 | b[at+3];}
        static void PutBig(byte[] b,int at,int value) {
            for(int i=0;i<4;i++)b[at+i]=unchecked((byte)(value>>(24-8*i)));
        }
        static ulong Pair(int n){return (ulong)(uint)n*0x100000001UL;}
        static int Checksum(byte[] bytes) {
            unchecked {
                uint h=0x3fac7125;
                for(int i=0;i<bytes.Length;i++){
                    int c=(i>=bytes.Length-12 && i<bytes.Length-4)?0:(sbyte)bytes[i];
                    h=(h+(uint)c)*1025;
                    h^=h>>6;
                }
                h*=9;return (int)((h^(h>>11))*32769);
            }
        }
        static void Read(Stream s,byte[] b,int at,int count) {
            while(count>0){
                int n=s.Read(b,at,count);Check(n>0);
                at+=n;count-=n;
            }
        }
        static byte[] Stock(string game,Source src) {
            int length=0;
            foreach(int n in src.Pages)length=Align(length)+Math.Abs(n);
            var packed=new byte[length];
            string path=Path.Combine(game,"levels.rpf");GarageFile.Safe(path);
            using(var s=File.OpenRead(path)){
                Check(s.Length==76155065056L);
                s.Position=src.Start;
                Read(s,packed,0,length);
            }
            Check(GarageFile.Hash(packed)==src.Packed);
            var bytes=new byte[src.Size];int pos=0,at=0;
            foreach(int n in src.Pages){
                int size=Math.Min(65536,bytes.Length-at);
                if(n<0){
                    Check(-n==size);Buffer.BlockCopy(packed,pos,bytes,at,size);
                }else{
                    using(var raw=new MemoryStream(packed,pos+2,n-6,false))
                    using(var deflate=new DeflateStream(raw,CompressionMode.Decompress)){
                        Read(deflate,bytes,at,size);
                        Check(deflate.ReadByte()<0);
                    }
                }
                pos+=Align(Math.Abs(n));at+=size;
            }
            Check(at==bytes.Length && GarageFile.Hash(bytes)==src.Hash);
            return bytes;
        }

        sealed class Table {
            internal readonly byte[][] B=new byte[Types.Length][];
            readonly int[] index=new int[Types.Length];
            readonly int header;
            internal readonly int Cars,Records;
            internal Table(byte[] bytes) {
                int end=Big(bytes,4);
                Check(Word(bytes,0)==0x4e495350 && Word(bytes,end)==0x4843534c &&
                      Word(bytes,bytes.Length-20)==0x534b4843 && Big(bytes,bytes.Length-12)==bytes.Length &&
                      Big(bytes,bytes.Length-8)==Checksum(bytes));
                int count=0;
                while(count<Types.Length-1 && Long(bytes,16+16*count)==0xaaaaaaaaaaaaaaaaUL){
                    int k=Array.IndexOf(Types,Word(bytes,8+16*count));
                    Check(k>0 && index[k]==0);
                    index[k]=++count;
                }
                for(int k=1;k<15;k++)Check(k==5||index[k]>0);
                header=Align(8+16*count);int p=header;
                for(int i=1;i<=count;i++){
                    int k=Array.IndexOf(index,i),n=checked((int)Word(bytes,12+16*(i-1)));
                    Check(n>0 && n<=end-p);
                    B[k]=new byte[n];Buffer.BlockCopy(bytes,p,B[k],0,n);
                    p+=Align(n);
                }
                Check(p==end && B[1].Length%56==0 && B[8].Length%8==0);
                Cars=B[1].Length/56;Records=B[8].Length/8;
                Check(Records>=2*Cars && Long(B[7],40)==Pair(Records) && Long(B[7],48)==Address(8,0));
                var keys=new HashSet<ulong>();
                for(int i=0;i<B[11].Length;i+=8)Check(keys.Add(Long(B[11],i)));
            }
            internal ulong Address(int block,int offset){return ((ulong)offset<<20)|(uint)index[block];}
            internal int Ref(int k,int pos,int block,int size) {
                ulong a=Long(B[k],pos);int p=checked((int)(a>>20));
                Check(a==Address(block,p) && p<=B[block].Length-size);
                return p;
            }
            internal byte[] Encode(byte[] stock,byte[][] blocks) {
                int oldEnd=Big(stock,4),end=header;
                for(int k=1;k<blocks.Length;k++)if(blocks[k]!=null)end+=Align(blocks[k].Length);
                var result=new byte[end+stock.Length-oldEnd];
                Buffer.BlockCopy(stock,0,result,0,header);
                PutBig(result,4,end);
                int p=header;
                for(int i=1;p<end;i++){
                    int k=Array.IndexOf(index,i);var block=blocks[k];
                    Buffer.BlockCopy(BitConverter.GetBytes(block.Length),0,result,12+(i-1)*16,4);
                    Buffer.BlockCopy(block,0,result,p,block.Length);
                    p+=Align(block.Length);
                }
                Buffer.BlockCopy(stock,oldEnd,result,end,stock.Length-oldEnd);
                PutBig(result,result.Length-12,result.Length);
                PutBig(result,result.Length-8,Checksum(result));
                return result;
            }
        }
        // Resolve each donor's own lengths and references, including wheel
        // support records, per-LOD flags, light points and their slot banks.
        sealed class Row {
            internal readonly int[] At=new int[Types.Length];
            internal readonly int[] Size={0,56,4,24,176,0,48,0,0,3,8,24,0,0,0,0};
            internal Row(Table t,string donor){
                var b=t.B;ulong key=GarageNames.Model(donor);
                int slot=-1;
                for(int i=0;i<t.Cars;i++){
                    int head=t.Ref(8,16*i,1,56);
                    if(Long(b[1],head+8)!=key)continue;
                    Check(slot==-1);slot=i;
                }
                Check(slot>=0);
                int h=At[1]=t.Ref(8,16*slot,1,56),v=At[4]=t.Ref(8,16*slot+8,4,176);
                int supports=(int)Word(b[1],h+16),lights=(int)Word(b[4],v+112),banks=(int)Word(b[4],v+160);
                Check((supports==4||supports==6) && (banks==2||banks==4) && lights>0 && lights<=16384);
                Size[12]=28*supports;Size[13]=16*lights;Size[14]=272*banks;
                At[12]=t.Ref(1,h+24,12,Size[12]);At[10]=t.Ref(1,h+40,10,8);
                At[3]=t.Ref(4,v+24,3,24);At[9]=t.Ref(4,v+40,9,3);At[6]=t.Ref(4,v+56,6,48);
                At[13]=t.Ref(4,v+120,13,Size[13]);At[14]=t.Ref(4,v+168,14,Size[14]);
                At[11]=t.Ref(3,At[3]+16,11,24);At[2]=t.Ref(6,At[6]+8,2,4);
                Model(t,b,At,donor,slot,true);
            }
        }
        static void Model(Table t,byte[][] b,int[] at,string id,int slot,bool readback) {
            Action<int,int,ulong> field=(k,i,v)=>{
                if(readback)Check(Long(b[k],at[k]+i)==v);
                else Put(b[k],at[k]+i,v);
            };
            Action<int,int,int> refTo=(k,i,target)=>field(k,i,t.Address(target,at[target]));
            int root=slot*16;
            refTo(8,root,1);refTo(8,root+8,4);
            ulong key=GarageNames.Model(id);
            field(1,8,key);field(4,8,key);
            refTo(1,24,12);refTo(1,40,10);
            refTo(4,24,3);refTo(4,40,9);refTo(4,56,6);
            refTo(4,120,13);refTo(4,168,14);
            refTo(3,16,11);
            int flags=at[2];
            for(int j=0;j<Models.Length;j++){
                field(11,j*8,GarageNames.Model(id+Models[j]));
                int n=j==1?2:1;
                Check(b[9][at[9]+j]==n && Long(b[6],at[6]+j*16)==Pair(n));
                field(6,j*16+8,t.Address(2,flags));flags+=n;
            }
            Check(Long(b[1],at[1]+16)==Pair((int)Word(b[1],at[1]+16)) && Long(b[1],at[1]+32)==Pair(4) &&
                  Long(b[4],at[4]+16)==1 && Long(b[4],at[4]+32)==Pair(3) &&
                  Long(b[4],at[4]+48)==Pair(3) && Long(b[4],at[4]+112)==Pair((int)Word(b[4],at[4]+112)) &&
                  Long(b[3],at[3]+8)==Pair(3));
        }
        internal static byte[] Build(string game,string[] ids) {
            return Build(game,FileName,ids,ids==null||ids.Length>256?null:Enumerable.Repeat("phoenix",ids.Length).ToArray());
        }
        internal static byte[] Build(string game,string file,string[] ids,string[] donors) {
            return Build(game,file,ids,donors,null);
        }
        // New entries add one head and two references per car. Secondary
        // references move as a whole; every original record must survive.
        static void CheckPreserved(Table before,Table after,int extra) {
            Check(after.Cars==before.Cars+extra && after.Records==before.Records+2*extra);
            int secondary=16*before.Cars;
            for(int k=1;k<before.B.Length;k++){
                var a=before.B[k];var b=after.B[k];
                Check((a==null)==(b==null));
                if(a==null)continue;
                Check(b.Length>=a.Length);
                for(int i=0;i<a.Length;i++){
                    if(k==7 && i>=40 && i<48)continue;
                    int j=k==8 && i>=secondary?i+16*extra:i;
                    Check(a[i]==b[j]);
                }
            }
        }
        internal static byte[] Build(string game,string file,string[] ids,string[] donors,byte[] roma,byte[][] lights=null) {
            GarageNames.Require(ids!=null && ids.Length<=256 && donors!=null && donors.Length==ids.Length && Supported(file),
                "新增组件表最多支持 256 辆车，请选择支持的参考车。");
            var hashes=new HashSet<uint>();var models=new HashSet<ulong>();
            for(int i=0;i<ids.Length;i++){
                string id=ids[i];
                GarageNames.CheckTarget(id,true);Check(Catalog(donors[i])==file);
                GarageNames.Require(hashes.Add(GarageNames.Meta(id)),"新车的名称或车型编号重复。");
                foreach(string suffix in Models)
                    GarageNames.Require(models.Add(GarageNames.Model(id+suffix)),"新车模型与其他车型的精度档冲突。");
            }
            byte[] source=Stock(game,Sources[file]);
            var stock=new Table(source);
            if(roma!=null){
                Check(file=="vehicles_cars_sport.zmt" && roma.Length==345808 &&
                    GarageFile.Hash(roma)=="57716f273715b7a745fd27a6203e7d0c8e0ff5e0893085eb2e71808068002867");
                var joint=new Table(roma);
                CheckPreserved(stock,joint,1);
                new Row(joint,"roma");
                source=roma;stock=joint;
            }
            if(ids.Length==0)return source;
            var rows=donors.Select(d=>new Row(stock,d)).ToArray();
            // Copy only the two verified lamp arrays. The rest of every row
            // comes from the pristine catalog (or the checked Roma merge).
            Check(lights==null||lights.Length==ids.Length);
            var payload=new byte[ids.Length][][];
            var controls=new uint[ids.Length];
            for(int i=0;i<ids.Length;i++){
                if(lights==null||lights[i]==null)continue;
                GarageLamps.Verify(donors[i],file,lights[i]);
                var isolated=new Table(lights[i]);
                var lampRow=new Row(isolated,donors[i]);
                controls[i]=Word(isolated.B[4],lampRow.At[4]+164);
                Check(lampRow.Size[14]==rows[i].Size[14]);
                payload[i]=new byte[2][];
                for(int k=13;k<=14;k++){
                    int size=lampRow.Size[k];
                    rows[i].Size[k]=size;
                    payload[i][k-13]=new byte[size];
                    Buffer.BlockCopy(isolated.B[k],lampRow.At[k],payload[i][k-13],0,size);
                }
            }
            var dest=rows.Select(r=>new int[Types.Length]).ToArray();
            var result=new byte[Types.Length][];
            int firstSecondary=16*stock.Cars;
            for(int k=1;k<result.Length;k++){
                var b=stock.B[k];if(b==null)continue;
                int extra=k==8?16*ids.Length:rows.Sum(r=>r.Size[k]);
                result[k]=new byte[b.Length+extra];
                if(k==8){
                    Buffer.BlockCopy(b,0,result[k],0,firstSecondary);
                    Buffer.BlockCopy(b,firstSecondary,result[k],firstSecondary+extra,b.Length-firstSecondary);
                }else{
                    Buffer.BlockCopy(b,0,result[k],0,b.Length);
                    int p=b.Length;
                    for(int i=0;i<rows.Length;i++){
                        int size=rows[i].Size[k];if(size==0)continue;
                        dest[i][k]=p;
                        if((k==13||k==14)&&payload[i]!=null)
                            Buffer.BlockCopy(payload[i][k-13],0,result[k],p,size);
                        else Buffer.BlockCopy(b,rows[i].At[k],result[k],p,size);
                        p+=size;
                    }
                }
            }
            Put(result[7],40,Pair(stock.Records+ids.Length*2));
            for(int i=0;i<ids.Length;i++){
                Put(result[4],dest[i][4]+112,Pair(rows[i].Size[13]/16));
                if(payload[i]!=null)Buffer.BlockCopy(BitConverter.GetBytes(controls[i]),0,result[4],dest[i][4]+164,4);
                Model(stock,result,dest[i],ids[i],stock.Cars+i,false);
            }
            byte[] bytes=stock.Encode(source,result);
            var actual=new Table(bytes);
            CheckPreserved(stock,actual,ids.Length);
            for(int k=1;k<result.Length;k++){
                if(result[k]==null)continue;
                Check(actual.B[k].SequenceEqual(result[k]));
            }
            if(roma!=null)new Row(actual,"roma");
            for(int i=0;i<ids.Length;i++){
                var row=new Row(actual,ids[i]);
                Check(row.At.SequenceEqual(dest[i]) && row.Size.SequenceEqual(rows[i].Size));
                if(payload[i]!=null)Check(Word(actual.B[4],row.At[4]+164)==controls[i]);
                Model(actual,actual.B,dest[i],ids[i],stock.Cars+i,true);
                if(payload[i]!=null)for(int k=13;k<=14;k++)
                    Check(actual.B[k].Skip(row.At[k]).Take(row.Size[k]).SequenceEqual(payload[i][k-13]));
            }
            return bytes;
        }
    }
}
