using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

namespace Workshop {
    // Independent desktop check. Never trust texture keys or offsets declared
    // by a package: reconstruct its native directory from the three ZFT files.
    internal static class GarageBadgeCheck {
        const ulong Reserved=0xffff56e7c92d3d03UL, Empty=0x5d7a3a87cc19967dUL;
        static void Need(bool ok) {
            GarageNames.Require(ok,"车标图集、模型材质或依赖目录不匹配，请重新制作车辆。");
        }
        static uint U(byte[] b,int p) {return BitConverter.ToUInt32(b,p);}
        static ulong Q(byte[] b,int p) {return BitConverter.ToUInt64(b,p);}
        static int W(byte[] b,int p) {return BitConverter.ToUInt16(b,p);}
        static int Align(int n,int unit) {return (n+unit-1)&-unit;}
        static void Zero(byte[] b,int p,int end) {
            Need(p<=end && end<=b.Length);
            while(p<end)Need(b[p++]==0);
        }

        static ulong Texture(byte[] b,bool color) {
            Need(b!=null && b.Length==16777728 && U(b,0)==0x58544744 && U(b,4)==2 && U(b,8)==2 &&
                U(b,12)==65536 && U(b,24)==0x01ffc7ff && U(b,28)==(color?0x2000e9u:0x2000e1u) &&
                Q(b,32)==0 && U(b,40)==16777216 && U(b,44)==4);
            ulong key=Q(b,16);
            Need(key>Reserved && key<ulong.MaxValue);
            for(int i=48;i<64;i+=4)Need(U(b,i)==4194304);
            Zero(b,64,176);
            byte[] pool=Encoding.ASCII.GetBytes(@"data\ttdb\vehicles\ttdb_vehicles.ttpf");
            Need(W(b,176)==pool.Length);
            for(int i=0;i<pool.Length;i++)Need(b[178+i]==pool[i]);
            Zero(b,178+pool.Length,512);
            return key;
        }

        sealed class ModelRow {
            internal readonly ulong Name;
            internal readonly uint Cpu,Gpu;
            internal readonly SortedSet<ulong> Keys=new SortedSet<ulong>();
            readonly byte[] data;
            readonly int limit;
            // Pointers are virtual, returned offsets include the 16-byte header.
            int Ptr(int field,int n) {
                ulong p=Q(data,field);
                Need(p>=0x50000000UL && p<=0x50000000UL+(ulong)limit && (p&7)==0);
                int offset=16+(int)(p-0x50000000UL);
                Need(n>=0 && offset<=limit-n);
                return offset;
            }
            string Digest(int at,int length) {
                Need(at>=16 && at<=limit-length);
                using(var sha=System.Security.Cryptography.SHA256.Create())
                    return Convert.ToBase64String(sha.ComputeHash(data,at,length));
            }
            // Hash the key declaration and 80 screen constants as emitted by
            // interior-display.ruleFor, for the three supported source ranges.
            void InteriorMaterial(int sh,int info,int slots,bool display) {
                int width=display?424:576,d=Ptr(sh+8,width);
                Need(U(data,sh+4)==0x6d657461 && U(data,sh+24)==0 && W(data,sh+56)==0 &&
                    W(data,sh+58)==width && U(data,sh+60)==0xff01 && slots==d+(display?328:360) && Ptr(d,8)==d+8);
                if(!display) {
                    Need(Digest(info,792)=="fASDwoaD6ToGyQ231kQAB7ozkbQuUc4ao5RqTOx8ak0=");
                    return;
                }
                Need(Digest(info,520)=="yyiiQjkRLMpJthV9mhbO7+e8uvJIzyBkc4MwEU24HGU=");
                string h=Digest(d+8,320);
                Need(h=="Goj1EmkJhJzN0KBoJG0ehUzyvuxd4EANiP874HH27bg=" ||
                    h=="yIDkiUjRTQpflzYkAdUcerBZOX241yd34dmhee1Bopw=" ||
                    h=="+hbgHTrTvFzUhyzShFk5tkFNWHMyxolIXE/ZFMYmYVk=");
                ulong[] keys={0,0x2a56e284d28087e1UL,0,0x78d93e08a015f5b5UL,
                    0xad54f974b44dd962UL,0xc9490fac736ffb5aUL,0xc9490fac736ffb5aUL};
                uint[] tokens={0,1453411452,0,3583923691,2309893592,99488268,99488268};
                for(int i=1;i<7;i++) {
                    int at=slots+8*i;
                    if(i==2){Need(Q(data,at)==0);continue;}
                    int name=Ptr(Ptr(at,56)+48,16);
                    int tag=16+(int)(Q(data,name)-0x50000005UL);
                    Need(Q(data,name+8)==keys[i] && U(data,tag+8)==tokens[i]);
                }
            }
            internal ModelRow(string stem,byte[] b,ulong color,ulong normal,Dictionary<ulong,uint> names) {
                Name=GarageNames.Model(stem);
                Need(b!=null && b.Length>=144 && b.Length<=128*1024*1024 &&
                    U(b,0)==0x38435352 && U(b,4)==0x1f62);
                data=b;Cpu=U(b,8);Gpu=U(b,12);
                Need(Cpu>6 && Gpu>2 && (Cpu&65535)==6 && (Gpu&65535)==2 && (ulong)Cpu+Gpu+8==(ulong)b.Length);
                limit=16+(int)(Cpu&~15u);
                int root=Ptr(16+24,112),group=Ptr(root+16,32),count=W(b,group+24);
                Need(count>0 && count<=2048 && count==W(b,group+26));
                int table=Ptr(group+16,8*count);
                var labels=new HashSet<int>();
                var interior=new HashSet<int>();
                for(int i=0;i<count;i++) {
                    int sh=Ptr(table+i*8,64),info=Ptr(sh+32,8),n=b[info+1];
                    if(n==0)continue;
                    int slots=Ptr(sh+16,n*8),mask=0,control=0;
                    bool controlBase=false;
                    for(int j=0;j<n;j++) {
                        int field=slots+j*8;
                        if(Q(b,field)==0)continue;
                        int obj=Ptr(field,56),name=Ptr(obj+48,16);
                        ulong link=Q(b,name);
                        Need(link>=0x50000005UL && link<=0x50000000UL+(ulong)limit && (link&15)==5);
                        int token=16+(int)(link-0x50000005UL);
                        Need(token<=limit-16 && Q(b,token)==6 && U(b,token+12)==0);
                        ulong key=Q(b,name+8);
                        if(key!=Empty)Keys.Add(key);
                        Need(Keys.Count<=256);
                        // Reference texture identities and their 32-bit names must agree.
                        if((j==0 || j==8) && key==0xe2a94fec5fcbceb5UL && U(b,token+8)==0xece40a20u)control|=j==0?1:2;
                        if(j==0 && key==0x791610a0630895ebUL && U(b,token+8)==0xf557773du){control|=1;controlBase=true;}
                        if(key==color || key==normal) {
                            uint t=U(b,token+8);
                            Need(t!=0 && (!names.ContainsKey(key) || names[key]==t));
                            names[key]=t;
                            if(U(b,sh)==0x5a693bbe) {
                                Need(n==8 && b[info+4]==64 && W(b,sh+58)==424);
                                Need((key==color && j==0) || (key==normal && j==7));
                                mask|=j==0?16:32;
                                continue;
                            }
                            Need(n==23 && b[info+4]==98);
                            Need(U(b,sh)==0x4aa38282 || U(b,sh)==0x476ac73a);
                            if(key==color){Need(j==0 || j==8); mask|=(j==0?1:2);}
                            else {Need(j==13 || j==21); mask|=(j==13?4:8);}
                        } else Need(key<=Reserved);
                    }
                    // Only a complete screen pair or the two stock colour references
                    // plus both private relief slots may precede the atlas block.
                    if(mask==48 || (mask==12 && control==3 && controlBase)){
                        InteriorMaterial(sh,info,slots,mask==48);interior.Add(i);continue;
                    }
                    Need(mask==0 || mask==15 || (mask==13 && control==2) || (mask==14 && control==1));
                    if(mask!=0)labels.Add(i);
                }
                Need(Keys.Count>=2 && Keys.Max==normal && Keys.Reverse().Skip(1).First()==color);
                // One exterior and at most three independent cabin passes per level.
                int levels=0,total=0;
                for(int i=0;i<4;i++)if(Q(b,root+80+8*i)!=0)total++;
                Need(total>0 && labels.Count%total==0 && labels.Count>=total && labels.Count<=4*total);
                int stride=labels.Count/total;
                Need(interior.Count%total==0 && interior.Count<=32*total);
                int extra=interior.Count/total;
                var grouped=interior.OrderBy(x=>x).ToList();
                var consumed=new HashSet<int>();
                for(int i=0;i<4;i++) {
                    int field=root+80+8*i;
                    if(Q(b,field)==0)continue;
                    int lod=Ptr(field,16);
                    Need(W(b,lod+8)==1 && W(b,lod+10)==1);
                    int model=Ptr(Ptr(lod,8),64),draws=W(b,model+16);
                    Need(draws>0 && draws<=1024);
                    int ids=Ptr(model+32,draws*2),expected=count-labels.Count+levels*stride;
                    int found=0;
                    for(int j=0;j<draws;j++) {
                        int shader=W(b,ids+2*j);
                        if(interior.Contains(shader)) {
                            Need(grouped.IndexOf(shader)/extra==levels);
                            consumed.Add(shader);
                        }
                        if(shader>=expected && shader<expected+stride && labels.Contains(shader))
                            found|=1<<(shader-expected);
                        else Need(shader<count-labels.Count && !labels.Contains(shader));
                    }
                    Need(found==(1<<stride)-1); levels++;
                }
                Need(levels==total && consumed.SetEquals(interior));
            }
        }
        static void Catalog(string id,ModelRow[] rows,byte[] b) {
            Need(b!=null && b.Length>=384 && b.Length<=4096 && b.Length%16==0 &&
                U(b,0)==0x52504639 && U(b,4)==b.Length && U(b,8)==b.Length && U(b,12)==0 &&
                Q(b,16)==GarageNames.Model("vehicles_"+id+"_private") && W(b,24)==0x7a00 && W(b,26)==2);
            var keys=rows.SelectMany(r=>r.Keys).Distinct().OrderBy(x=>x).ToArray();
            int n=keys.Length,span=Align(10+8*n,16),desc=80+span,index=desc+96,values=index+24;
            int end=values+132,next=4096;
            Need(n>=2 && n<=256 && b.Length>=end && U(b,28)==span && U(b,32)==4 &&
                U(b,36)==3 && U(b,40)==0xd5c19f6b && U(b,44)==0x0f02 && U(b,48)==span &&
                U(b,64)==4 && U(b,68)==0 && U(b,72)==9 && U(b,76)==8+8*n && U(b,80)==n &&
                U(b,84)==1 && W(b,88+8*n)==0x0301);
            Zero(b,52,64);Zero(b,90+8*n,desc);
            for(int i=0;i<n;i++)Need(Q(b,88+i*8)==keys[i]);
            ulong[] tags={0x73bcb72dce74f11fUL,0x97c27d974803ffecUL,0xba180afb232d1b4bUL,0xe0c12d7a5d4884c5UL};
            int[] columns={0,24,48,108},sizes={8,8,20,8};
            for(int i=0;i<4;i++) {
                int p=desc+24*i;
                Need(Q(b,p)==tags[i] && U(b,p+8)==3 && U(b,p+12)==columns[i] && U(b,p+16)==sizes[i] && U(b,p+20)==0);
            }
            for(int i=0;i<3;i++) {
                var row=rows[i];
                for(int j=0;j<4;j++)Need(W(b,index+8*i+2*j)==i);
                int cell=values+24+8*i,loc=values+48+20*i,pages=values+108+8*i;
                Need(Q(b,values+8*i)==row.Name && row.Name!=0 && (i==0 || row.Name>rows[i-1].Name) &&
                    U(b,cell)==end-cell && W(b,cell+4)==row.Keys.Count && W(b,cell+6)==0x2000 &&
                    end+row.Keys.Count<=b.Length);
                foreach(ulong k in row.Keys)Need(b[end++]==Array.BinarySearch(keys,k));
                int at=Align(end,8),size=(int)(row.Cpu+row.Gpu+8);
                Zero(b,end,at);
                Need(at+16<=b.Length && U(b,loc)==row.Cpu && U(b,loc+4)==row.Gpu && U(b,loc+8)==size/16 &&
                    U(b,loc+12)==next/16 && U(b,loc+16)==3 && U(b,pages)==at-pages && U(b,pages+4)==0x02080002);
                foreach(uint flags in new[]{row.Cpu,row.Gpu}) {
                    ulong length=flags&~15u;
                    Need(Q(b,at)==((length>>4)|(length<<28)));at+=8;
                }
                end=at;next=Align(next+size,4096);
            }
            Need(Align(end,16)==b.Length);Zero(b,end,b.Length);
        }

        internal static string[] Verify(string id,Dictionary<string,byte[]> models,byte[] color,byte[] normal,byte[] catalog) {
            GarageNames.Valid(id);
            Need(models!=null && models.Count==3);
            ulong rgb=Texture(color,true),bump=Texture(normal,false);
            Need(rgb<bump);
            var rows=new List<ModelRow>();
            var names=new Dictionary<ulong,uint>();
            foreach(string stem in new[]{id,id+"_mid",id+"_hi"}) {
                string name=stem+".zft";
                Need(models.Keys.Contains(name,StringComparer.Ordinal) && models[name]!=null);
                GarageResource.Verify(name,id,models[name]);
                rows.Add(new ModelRow(stem,models[name],rgb,bump,names));
            }
            Need(names.Count==2 && names[rgb]!=names[bump]);
            Catalog(id,rows.OrderBy(r=>r.Name).ToArray(),catalog);
            return new[]{rgb.ToString("x16"),bump.ToString("x16")};
        }
    }
}
