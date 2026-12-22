using System;
using System.Collections.Generic;
using System.Linq;

namespace Workshop {
    // Both the legacy XYZ ranges and the append-only layout come from the
    // known stock catalog. No offset from an imported file is trusted.
    internal static partial class GarageLamps {
        sealed class Entry {
            internal readonly string Name,Hash,Stock;
            internal readonly int Size;
            internal readonly int[] Spans;
            internal Entry(string name,int size,string hash,string stock,params int[] spans){
                Name=name;Size=size;Hash=hash;Stock=stock;Spans=spans;
            }
        }
        internal static string FileName(string id){
            Entry e;
            return Cars.TryGetValue(id,out e)?e.Name:null;
        }
        static void Need(bool ok){
            GarageNames.Require(ok,"车辆灯点表与参考车不符，或包含其他车型的改动。请使用 1.0.2.1 原始资源重新制作。");
        }
        // Match the reviewed exterior-only list in native/08-lamps.js.
        static readonly string[] Extras="auxlight_fs auxlight_fs1 auxlight_fs2 auxlight_ls brakelight_m1 brakelight_m2 brakelight_m3 brakelight_m4 brakelight_m5 brakelight_m6 drlight_lr drlight_mf drlight_mf1 drlight_mf2 drlight_mf3 drlight_mr drlight_mr1 drlight_rr foglight_lf foglight_lr foglight_m foglight_m1 foglight_mr foglight_rf foglight_rr headlight_m headlight_m1 indicator_lf1 indicator_lf2 indicator_lr1 indicator_rf1 indicator_rf2 indicator_rr1 indicator_side_lf indicator_side_rf marker_bs marker_bs1 marker_bs2 marker_bs3 marker_bs4 marker_fs marker_fs1 marker_fs2 marker_fs3 marker_fs4 marker_ls marker_ls1 marker_ls2 marker_ls3 marker_roof marker_roof1 marker_roof2 marker_roof3 marker_roof4 marker_rs marker_rs1 marker_rs2 marker_rs3 platelight_ls platelight_rs reversinglight_m reversinglight_m1 taillight_m taillight_m1 taillight_m2 taillight_m3".Split(' ');
        static uint Checksum(byte[] b){
            unchecked {
                uint h=0x3fac7125;
                for(int i=0;i<b.Length;i++){
                    int c=i>=b.Length-12&&i<b.Length-4?0:(sbyte)b[i];
                    h=(h+(uint)c)*1025;h^=h>>6;
                }
                h*=9;return (h^(h>>11))*32769;
            }
        }
        static void PutBE(byte[] b,int offset,uint value){
            for(int i=0;i<4;i++)b[offset+i]=(byte)(value>>(24-8*i));
        }
        static void Restore(byte[] old,byte[] b,int pos,byte[] expected,byte[] original){
            for(int i=0;i<expected.Length;i++){
                Need(b[pos+i]==expected[i]);old[pos+i]=original[i];
            }
        }
        static void VerifyPrivate(Entry e,byte[] b){
            var spec=e.Spans;
            int visual=spec[0],end=spec[1],pi=spec[2],ps=spec[3],ss=spec[4],
                po=spec[5],so=spec[6],stock=spec[7],m=spec[8]*272,split=end-ss;
            int n=b.Length-e.Size-m,slots=end+n;
            Need(n>0&&n<=16384*16&&n%16==0);
            // Removing the two private arrays and restoring the original
            // row must reproduce the pristine catalog byte for byte.
            var old=new byte[e.Size];
            Buffer.BlockCopy(b,0,old,0,split);
            Buffer.BlockCopy(b,split+n,old,split,ss);
            Buffer.BlockCopy(b,slots+m,old,end,e.Size-end);
            for(int i=0;i<4;i++){
                Need(b[4+i]==(byte)((end+n+m)>>(24-8*i)));
                Need(b[b.Length-12+i]==(byte)(b.Length>>(24-8*i)));
            }
            PutBE(old,4,(uint)end);PutBE(old,e.Size-12,(uint)e.Size);
            Restore(old,b,12+16*(pi-1),BitConverter.GetBytes(ps+n),BitConverter.GetBytes(ps));
            Restore(old,b,12+16*pi,BitConverter.GetBytes(ss+m),BitConverter.GetBytes(ss));
            for(int p=visual+112;p<=visual+116;p+=4)
                Restore(old,b,p,BitConverter.GetBytes(n/16),BitConverter.GetBytes(stock));
            Restore(old,b,visual+120,BitConverter.GetBytes(((long)ps<<20)+pi),BitConverter.GetBytes(((long)po<<20)+pi));
            Restore(old,b,visual+168,BitConverter.GetBytes(((long)ss<<20)+pi+1),BitConverter.GetBytes(((long)so<<20)+pi+1));
            int original=0;
            for(int i=0;i<m;i+=16)if(i%272!=0&&BitConverter.ToUInt32(old,split+so+i)!=0)original++;
            Buffer.BlockCopy(BitConverter.GetBytes(original),0,old,visual+164,4);
            PutBE(old,e.Size-8,Checksum(old));
            Need(GarageFile.Hash(old)==e.Stock);

            // Compare each surviving control with the authenticated source.
            // Removal is all-or-nothing for unassigned exterior lamps. Never
            // allow a new key, bank transfer, altered flags or a hidden slot.
            int entries=BitConverter.ToInt32(b,visual+164);
            bool clean=entries!=original;
            var editable=new HashSet<uint>(Names.Select(GarageNames.Meta));
            var exterior=new HashSet<uint>(Extras.Select(GarageNames.Meta));
            var offsets=new Dictionary<int,int>();
            for(int bank=0;bank<m;bank+=272){
                int a=split+so+bank,d=slots+bank,t=0;
                for(int j=0;j<16;j++){
                    int p=a+16+16*j,q=d+16+16*t;
                    uint key=BitConverter.ToUInt32(old,p);
                    if(key==0)continue;
                    if(key!=BitConverter.ToUInt32(b,q)){
                        Need(clean&&(editable.Contains(key)||exterior.Contains(key)));
                        continue;
                    }
                    Need(b[d+t]==old[a+j]&&(!clean||!exterior.Contains(key)));
                    for(int k=0;k<16;k++)if(k<8||k>=12)Need(old[p+k]==b[q+k]);
                    offsets.Add(p,q);
                    t++;
                }
                for(;t<16;t++){
                    Need(b[d+t]==128);
                    for(int k=0;k<16;k++)Need(b[d+16+16*t+k]==0);
                }
            }
            Need(entries==offsets.Count);
            int cursor=0,edits=0;
            foreach(int p in offsets.Keys.OrderBy(x=>BitConverter.ToUInt16(old,x+8))){
                int q=offsets[p];
                int address=split-ps+po+16*BitConverter.ToUInt16(old,p+8);
                int count=BitConverter.ToUInt16(b,q+10),start=split+16*cursor;
                Need(BitConverter.ToUInt16(b,q+8)==cursor&&count>0&&cursor+count<=n/16);
                bool changed=count!=BitConverter.ToUInt16(old,p+10);
                for(int j=0;!changed&&j<16*count;j++)changed=old[address+j]!=b[start+j];
                bool lamp=editable.Contains(BitConverter.ToUInt32(old,p));
                Need(!clean||!lamp||changed);
                if(changed){
                    Need(count<=2048&&lamp);
                    for(int j=0;j<count;j++){
                        for(int k=0;k<3;k++)Need(Math.Abs(BitConverter.ToSingle(b,start+16*j+4*k))<=4);
                        Need(BitConverter.ToSingle(b,start+16*j+12)==(float)((j+.5)/count));
                    }
                    edits++;
                }
                cursor+=count;
            }
            Need(cursor==n/16&&edits>0);
        }
        internal static void Verify(string id,string file,byte[] b){
            Entry e;
            Need(Cars.TryGetValue(id,out e)&&file==e.Name&&b.Length>=e.Size&&b.Length<=e.Size+16384*16+16*272);
            uint check=Checksum(b);
            for(int i=0;i<4;i++)Need(b[b.Length-8+i]==(byte)(check>>(24-8*i)));
            if(b.Length>e.Size){VerifyPrivate(e,b);return;}
            var masked=(byte[])b.Clone();
            Array.Clear(masked,b.Length-8,4);
            for(int i=9;i<e.Spans.Length;i+=2){
                for(int p=e.Spans[i];p<e.Spans[i+1];p+=16){
                    for(int k=0;k<3;k++)Need(Math.Abs(BitConverter.ToSingle(b,p+4*k))<=8);
                    Array.Clear(masked,p,12);
                }
            }
            Need(GarageFile.Hash(masked)==e.Hash);
        }
    }
}
