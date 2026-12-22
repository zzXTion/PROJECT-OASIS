using System;
using System.Collections.Generic;
using System.Linq;

namespace Workshop {
    // Installation consumes a fresh, hash-verified archive member on each run.
    // Only the first six transport values (driver and passenger XYZ in mm)
    // belong to the occupant locators. The entry calibration is independent.
    internal static class GarageSeatBinding {
        internal static bool HasOffset(int[] transport) {
            return transport!=null&&transport.Take(6).Any(n=>n!=0);
        }
        internal static void Apply(byte[] zft,string tier,int[] transport) {
            if(transport==null)return;
            GarageTransport.Check(transport,true);
            if(!HasOffset(transport))return;
            GarageNames.Require(zft!=null&&(tier=="base"||tier=="mid"||tier=="hi"),GarageTransport.Error);
            GarageResource.BindOccupants(zft,tier=="base",transport);
        }
    }

    internal sealed partial class GarageResource {
        // Stage only CPU data. A malformed second locator, pose, or cage must
        // not leave the first occupant partially installed.
        GarageResource(GarageResource source) {
            limit=source.limit;
            bytes=new byte[16+limit];
            Buffer.BlockCopy(source.bytes,0,bytes,0,bytes.Length);
        }
        internal static void BindOccupants(byte[] zft,bool body,int[] offsets) {
            var copy=new GarageResource(new GarageResource(zft,true));
            var edit=new Occupants(copy,body);
            for(int i=0;i<2;i++)if(offsets.Skip(i*3).Take(3).Any(n=>n!=0))
                edit.Move(i==0?"seat_dside_f":"seat_pside_f",offsets,i*3);
            edit.Verify();
            Buffer.BlockCopy(copy.bytes,16,zft,16,copy.limit);
        }

        // Mirrors src/compiler/06-seat-anchors.js. Native matrices act on
        // row vectors and lane four may carry metadata, so update XYZ only.
        sealed class Occupants {
            readonly GarageResource r;
            readonly int n,bones,pose,inv,parents,parts,partCount;
            readonly int root,full,small,groups,points,cells,groupCount,pointCount,cellCount;
            readonly Dictionary<string,int> index=new Dictionary<string,int>();
            readonly Dictionary<int,double[]> moved=new Dictionary<int,double[]>();
            readonly List<int[]> regions=new List<int[]>();
            static void Check(bool ok){GarageNames.Require(ok,GarageTransport.Error);}
            int W(int p){return r.U16(p);}
            int Region(int ptr,int size,int align=8){
                int start=r.Ptr(ptr,size);
                Check(start>=240&&start%align==0&&size>0);
                foreach(var other in regions)Check(start>=other[1]||start+size<=other[0]);
                regions.Add(new[]{start,start+size});
                return start;
            }
            int Table(int ptr,int count,int width,int align){
                Check(count>0&&W(ptr+8)==count&&W(ptr+10)>=count);
                return Region(ptr,count*width,align);
            }
            internal Occupants(GarageResource reader,bool body){
                r=reader;
                int sk=Region(Region(24,112)+24,112);
                n=W(sk+108);Check(n>4&&n<=8192);
                bones=Region(sk+40,n*80);pose=Region(sk+56,n*64);
                inv=Region(sk+48,n*64);parents=Region(sk+64,n*2);
                partCount=W(52);Check(partCount>0&&partCount<=2048);
                parts=Region(32,8+112*partCount)+8;
                var size=new int[n];
                for(int i=n-1;i>=0;i--){
                    int p=bones+80*i,parent=W(p+70);
                    Check(W(p+72)==i&&W(p+76)==i&&W(p+78)==i+(++size[i])&&W(p+78)<=n);
                    Check(parent==W(parents+2*i)&&(i==0?parent==65535:parent<i));
                    if(i>0){Check(W(p+78)<=W(bones+80*parent+78));size[parent]+=size[i];}
                    var name=r.Name(r.Ptr(p+48,1));
                    Check(name.Length>0&&!index.ContainsKey(name));index.Add(name,i);
                }
                Check(index.ContainsKey("chassis")&&index["chassis"]==0);
                if(!body){
                    Check(r.U32(160)==0&&r.U32(164)==0&&r.U32(232)==0&&r.U32(236)==0);
                    return;
                }
                root=Region(160,112);
                int compact=Region(232,48);
                full=Table(root+32,n,48,4);small=Table(compact+32,n,8,2);
                groupCount=W(root+56);pointCount=W(root+72);cellCount=W(root+104);
                groups=Table(root+48,groupCount,22,2);
                points=Table(root+64,pointCount,12,4);cells=Table(root+96,cellCount,32,4);
            }
            double F(int p){return BitConverter.ToSingle(r.bytes,r.At(p,4));}
            double[] Vec(int p){return new[]{F(p),F(p+4),F(p+8)};}
            void Word(int p,int x){
                Check(x>=0&&x<=65535);BitConverter.GetBytes((ushort)x).CopyTo(r.bytes,r.At(p,2));
            }
            void Put(int p,double[] a){
                for(int j=0;j<3;j++){
                    Check(Math.Abs(a[j])<100);
                    BitConverter.GetBytes((float)a[j]).CopyTo(r.bytes,r.At(p+4*j,4));
                }
            }
            static bool Near(double[] a,double[] b,double eps=.00008){
                for(int i=0;i<3;i++)if(!(Math.Abs(a[i]-b[i])<eps))return false;
                return true;
            }
            static double[] Point(double[] v,double[] m,bool inverse=false){
                var result=new double[3];
                for(int i=0;i<3;i++){
                    double dot=v[0]*m[i]+v[1]*m[3+i]+v[2]*m[6+i];
                    result[i]=(float)(inverse?-dot:dot+m[9+i]);
                }
                return result;
            }
            void Rotation(int p,double[] matrix){
                double x=F(p),y=F(p+4),z=F(p+8),w=F(p+12);
                Check(Math.Abs(x*x+y*y+z*z+w*w-1)<.00004);
                var q=new[]{1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w),
                    2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w),
                    2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y)};
                for(int j=0;j<9;j++)Check(Math.Abs(q[j]-matrix[j])<.00004);
            }
            double[] World(int i){
                var chain=new Stack<int>();
                for(int k=i;k!=65535;k=W(parents+2*k))chain.Push(k);
                double[] result=null;
                foreach(int k in chain){
                    var local=r.BeamMatrix(pose+k*64);
                    Rotation(bones+k*80,local);
                    Check(Near(Vec(bones+k*80+16),local.Skip(9).ToArray(),.00002));
                    result=result==null?local:Product(local,result);
                    var unit=Product(result,r.BeamMatrix(inv+k*64));
                    for(int j=0;j<12;j++)Check(Math.Abs(unit[j]-(j%4==0?1:0))<.00002);
                }
                return result;
            }
            internal void Move(string name,int[] delta,int offset){
                int i;Check(index.TryGetValue(name,out i)&&i>0&&W(bones+80*i+78)==i+1);
                int parent=W(parents+2*i);
                string owner=r.Name(r.Ptr(bones+80*parent+48,1));
                Check(parent==0||owner=="seat_base_lf"||owner=="seat_base_rf"||
                    owner=="seat_base_lf_mover"||owner=="seat_base_rf_mover");
                for(int j=0;j<partCount;j++)Check(W(parts+112*j+8)!=i);
                var world=World(i);
                var target=world.Skip(9).ToArray();
                for(int j=0;j<3;j++)target[j]+=delta[offset+j]/1000.0;
                var local=Point(target,r.BeamMatrix(inv+parent*64));
                var position=Point(local,World(parent));
                Check(Near(position,target));
                if(root!=0)Anchor(i,world,position);
                Put(bones+i*80+16,local);Put(pose+i*64+48,local);
                Put(inv+i*64+48,Point(position,r.BeamMatrix(inv+i*64),true));
                moved.Add(i,target);
            }
            internal void Verify(){
                foreach(var item in moved){
                    var world=World(item.Key);
                    Check(Near(world.Skip(9).ToArray(),item.Value));
                    if(root!=0)Anchor(item.Key,world,null);
                }
            }

            // Reconstruct an anchor from the eight rest corners. Never move
            // cage vertices, share a different seat's region, or touch a hull.
            double[][] Corners(int id){
                Check(id>=0&&id<cellCount);
                var c=new double[8][];
                for(int i=0;i<8;i++){
                    int k=W(cells+32*id+2*i);Check(k<pointCount);
                    c[i]=Vec(points+12*k);
                    for(int j=0;j<3;j++)Check(Math.Abs(c[i][j])<100);
                }
                return c;
            }
            static double[] Evaluate(double[][] c,double[] t,double[][] jac=null){
                var p=new double[3];
                if(jac!=null)for(int j=0;j<3;j++)jac[j]=new double[3];
                for(int i=0;i<8;i++){
                    var a=new[]{(i&4)==0?1-t[0]:t[0],(i&2)==0?1-t[1]:t[1],(i&1)==0?1-t[2]:t[2]};
                    for(int j=0;j<3;j++){
                        double v=c[i][j];p[j]+=v*a[0]*a[1]*a[2];
                        if(jac!=null)for(int k=0;k<3;k++)
                            jac[k][j]+=v*((i&(4>>k))==0?-1:1)*a[(k+1)%3]*a[(k+2)%3];
                    }
                }
                return p;
            }
            static double Triple(double[] a,double[] b,double[] c){
                return a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]);
            }
            static double[] Difference(double[] a,double[] b){
                return new[]{a[0]-b[0],a[1]-b[1],a[2]-b[2]};
            }
            static double Length(double[] v){return Math.Sqrt(v[0]*v[0]+v[1]*v[1]+v[2]*v[2]);}
            static int[] Locate(double[][] c,double[] target,double[] seed){
                for(int j=0;j<3;j++)
                    if(target[j]<c.Min(p=>p[j])-.00005||target[j]>c.Max(p=>p[j])+.00005)return null;
                var jac=new double[3][];
                foreach(var start in new[]{seed,new[]{.5,.5,.5}}){
                    var t=(double[])start.Clone();
                    for(int k=0;k<20;k++){
                        var error=Difference(target,Evaluate(c,t,jac));
                        var det=Triple(jac[0],jac[1],jac[2]);
                        if(Length(error)<1e-7||Math.Abs(det)<1e-12)break;
                        for(int j=0;j<3;j++){
                            double step=Triple(error,jac[(j+1)%3],jac[(j+2)%3])/det;
                            t[j]=Math.Max(-.05,Math.Min(1.05,t[j]+step));
                        }
                    }
                    var uvw=t.Select(v=>(int)Math.Floor(65535*Math.Max(0,Math.Min(1,v))+.5)).ToArray();
                    var decoded=Evaluate(c,uvw.Select(v=>v/65535.0).ToArray());
                    if(Length(Difference(decoded,target))<=.00005)return uvw;
                }
                return null;
            }
            void Anchor(int i,double[] world,double[] target){
                int f=full+i*48,s=small+i*8,parent=W(parents+2*i);
                int flags=parent==0?1:3,group=W(f+4),id=W(f+8);
                Check(W(f+2)==parent&&W(s+6)==parent&&W(f+6)==65535&&W(s+4)==65535&&group==W(s));
                var old=world.Skip(9).ToArray();
                Check(Near(Vec(f+16),old));Rotation(f+32,world);
                if(target==null&&W(f)==(512|(flags&2))){
                    Check(group==65535&&W(s+2)==65535&&id==65535&&W(f+10)==0&&W(f+12)==0&&W(f+14)==0);
                    return;
                }
                Check(W(f)==flags&&group<groupCount);
                int g=groups+group*22,first=W(g+10),count=W(g+8);
                Check(first==W(s+2)&&count>0&&first+count<=cellCount&&id>=first&&id<first+count);
                var seed=new[]{W(f+10)/65535.0,W(f+12)/65535.0,W(f+14)/65535.0};
                var current=Corners(id);
                Check(Near(Evaluate(current,seed),old));
                if(target==null)return;
                var uvw=Locate(current,target,seed);
                for(int j=first;uvw==null&&j<first+count;j++){
                    if(j==id)continue;
                    uvw=Locate(Corners(j),target,seed);
                    if(uvw!=null)id=j;
                }
                if(uvw!=null){
                    Word(f+8,id);
                    for(int j=0;j<3;j++)Word(f+10+2*j,uvw[j]);
                }else{
                    // Beyond this seat's cage the leaf follows its parent
                    // rigidly. Full and compact references must agree.
                    Word(f,512|(flags&2));
                    for(int j=0;j<3;j++){
                        Word(f+4+2*j,65535);Word(f+10+2*j,0);Word(s+2*j,65535);
                    }
                }
                Put(f+16,target);
            }
        }
    }
}
