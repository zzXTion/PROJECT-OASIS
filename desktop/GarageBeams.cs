using System;
using System.Collections.Generic;
using System.Linq;

namespace Workshop {
    // Nothing is read from an editable project or untrusted metadata. Public
    // viCARs and local builds are driven by the same three compiled skeletons.
    internal static partial class GarageBeams {
        sealed class Reference {
            internal readonly string Original;
            internal readonly uint Preset,SharedPreset;
            internal readonly int Copies,SharedCopies;
            internal Reference(string digest,uint preset,int copies,uint sharedPreset,int sharedCopies){
                Original=digest;Preset=preset;Copies=copies;SharedPreset=sharedPreset;SharedCopies=sharedCopies;
            }
        }
        static void Check(bool ok) {
            GarageNames.Require(ok,"前灯出光点、方向或三档骨架不一致，请重新制作。");
        }
        internal static bool Supports(string id){return Profiles.ContainsKey(id);}
        internal sealed class Reader {
            string digest;
            float[][] beams;
            int count;
            internal void Observe(byte[] fragment) {
                string actual;
                var current=GarageResource.ReadBeams(fragment,out actual);
                Check(digest==null||digest==actual);
                digest=actual;beams=current;count++;
            }
            internal void Apply(string donor,byte[] privateCar) {
                Check(count==3&&Supports(donor)&&Profiles[donor].Copies>0);
                var source=Profiles[donor];
                // Older packages (including those with only socket renames)
                // must not acquire new optics from an unmodified rig.
                if(digest==source.Original)return;
                GarageResource.UpdateBeams(privateCar,beams,source.Preset,source.Copies,null);
            }
            internal void ApplyShared(string id,byte[] table) {
                Check(count==3&&Supports(id));
                var source=Profiles[id];
                GarageResource.UpdateBeams(table,beams,source.SharedPreset,source.SharedCopies,GarageNames.Model(id));
            }
        }
    }

    internal sealed partial class GarageResource {
        // 4 x 3 affine matrices; the fourth lane carries unrelated metadata.
        double[] BeamMatrix(int at){
            var output=new double[12];
            for(int i=0;i<12;i++)output[i]=BitConverter.ToSingle(bytes,At(at+i/3*16+i%3*4,4));
            return output;
        }
        static double[] Product(double[] a,double[] b){
            var result=new double[12];
            for(int r=0;r<4;r++)for(int c=0;c<3;c++){
                double v=r==3?b[9+c]:0;
                for(int j=0;j<3;j++)v+=a[r*3+j]*b[3*j+c];
                result[3*r+c]=v;
            }
            return result;
        }
        internal static float[][] ReadBeams(byte[] fragment,out string digest) {
            var reader=new GarageResource(fragment,true);
            return reader.BeamPair(out digest);
        }
        float[][] BeamPair(out string digest){
            int sk=Ptr(Ptr(24,112)+24,112),n=U16(sk+108);
            Need(n>4&&n<=8192);
            int bones=Ptr(sk+40,80*n),inverse=Ptr(sk+48,n*64),pose=Ptr(sk+56,n*64);
            var values=new float[2][];
            byte[] original=new byte[96];
            for(int i=0;i<n;i++){
                string name=Name(Ptr(bones+80*i+48,1));
                if(name!="headlight_l"&&name!="headlight_r")continue;
                int side=name=="headlight_l"?0:1;
                Need(values[side]==null);
                int current=i;
                var world=BeamMatrix(pose+64*i);
                while(current!=0){
                    int parent=U16(bones+80*current+70);
                    Need(parent<current);
                    world=Product(world,BeamMatrix(pose+64*parent));
                    current=parent;
                }
                var check=Product(world,BeamMatrix(inverse+64*i));
                for(int j=0;j<12;j++)Need(Math.Abs(check[j]-(j%4==0?1:0))<.00003);
                for(int j=0;j<4;j++)Buffer.BlockCopy(bytes,At(inverse+64*i+16*j,12),original,side*48+12*j,12);
                // Store the car-frame origin, forward and up axes.
                values[side]=world.Skip(9).Concat(world.Skip(3).Take(6)).Select(x=>(float)x).ToArray();
            }
            Need(values[0]!=null&&values[1]!=null);
            digest=GarageFile.Hash(original);
            return values;
        }
        internal static void UpdateBeams(byte[] car,float[][] beams,uint preset,int copies,ulong? owner) {
            var reader=new GarageResource(car,false);
            reader.Project(beams,preset,copies,owner);
        }
        // Every projector has exactly one vehicle spec. Verify the complete
        // ownership partition before addressing any row of the shared copy.
        HashSet<int> Owned(ulong owner,int spec,int specs,int key,int table,int rows){
            var seen=new bool[rows];
            var result=new HashSet<int>();
            for(int i=0;i<specs;i++){
                int slot=spec+i*208,n=checked((int)U32(slot+192));
                if(n==0)continue;
                Need(n<=rows&&n==U32(slot+196));
                ulong reference=BitConverter.ToUInt64(bytes,At(slot+200,8));
                int start=checked((int)(reference>>20));
                Need((int)(reference&0xfffff)==key&&start%64==0&&start/64<=rows-n);
                bool keep=BitConverter.ToUInt64(bytes,At(slot+24,8))==owner;
                for(int j=start/64;j<start/64+n;j++){
                    Need(!seen[j]);seen[j]=true;
                    if(keep)result.Add(table+64*j);
                }
            }
            Need(result.Count>0&&seen.All(x=>x));
            return result;
        }
        void Project(float[][] beams,uint preset,int copies,ulong? owner){
            Need(U32(16)==0x50524430);
            int count=U16(76),dir=Ptr(56,count*16),rows=0,table=0,key=0,spec=0,specs=0;
            for(int i=0;i<count;i++){
                int at=dir+i*16;
                if(owner.HasValue&&U32(at)==0x78814510){
                    int size=checked((int)U32(at+4));
                    Need(spec==0&&size>0&&size%208==0);
                    spec=Ptr(at+8,size);specs=size/208;
                }
                if(U32(at)!=0x689f5ca3)continue;
                int len=checked((int)U32(at+4));
                Need(rows==0&&len>0&&len%64==0);
                table=Ptr(at+8,len);rows=len/64;key=i+1;
            }
            var owned=owner.HasValue?Owned(owner.Value,spec,specs,key,table,rows):null;
            var changed=new []{new List<int>(),new List<int>()};
            for(int i=0;i<rows;i++){
                int row=table+i*64;
                if(owned!=null&&!owned.Contains(row))continue;
                // Some vehicles have eight front projectors with the same
                // type, but only the primary pair uses this exact preset.
                if(BitConverter.ToUInt64(bytes,At(row+48,8))!=0x2c9f9d6292f4c1acUL||U32(row+56)!=preset)continue;
                float x=BitConverter.ToSingle(bytes,At(row,4));
                Need(x!=0);
                for(int k=0;k<3;k++)Need(BitConverter.ToSingle(bytes,At(row+16*k,4))==
                    BitConverter.ToSingle(bytes,At(row+16*k+12,4)));
                changed[x<0?0:1].Add(row);
            }
            for(int side=0;side<2;side++){
                var v=beams[side];
                Need(changed[side].Count==copies);
                Need(Math.Abs(v[0])<=4.0001&&Math.Abs(v[2])<=4.0001&&v[0]*(side==0?-1:1)>0&&v[1]>0&&v[1]<=8.0001);
                Need(v[4]>.88&&v[8]>.93);
                for(int axis=3;axis<=6;axis+=3)Need(Math.Abs(v.Skip(axis).Take(3).Sum(x=>x*x)-1)<.0001);
                Need(Math.Abs(v[3]*v[6]+v[4]*v[7]+v[5]*v[8])<.0001);
            }
            for(int side=0;side<2;side++)foreach(int row in changed[side]){
                for(int k=0;k<3;k++)for(int lane=0;lane<4;lane++){
                    float f=beams[side][3*k+lane%3];
                    int offset=At(row+16*k+lane*4,4);
                    BitConverter.GetBytes(f).CopyTo(bytes,offset);
                    Need(BitConverter.ToSingle(bytes,offset)==f);
                }
            }
        }
    }
}
