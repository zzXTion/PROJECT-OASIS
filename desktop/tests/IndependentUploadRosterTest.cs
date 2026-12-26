using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;

namespace Workshop {
    // Compile with desktop/*.cs and /main:Workshop.IndependentUploadRosterTest.
    // Synthetic PSIN pools exercise the upload boundary without a saved profile.
    internal static class IndependentUploadRosterTest {
        const string Content="vehiclecontent.zmt",Handling="vehiclehandling.zmt";
        const string Coupe="vehicles_cars_coupe.zmt",Sport="vehicles_cars_sport.zmt";
        const string A="garage_oak",B="garage_wren",C="garage_silk";
        static readonly string[] None={},One={A},Both={A,B},All={A,B,C};
        static int tests;
        static void Big(byte[] b,int p,uint x){
            for(int i=3;i>=0;i--){b[p+i]=(byte)x;x>>=8;}
        }
        static void Word(byte[] b,int p,uint x){BitConverter.GetBytes(x).CopyTo(b,p);}
        static void Long(byte[] b,int p,ulong x){BitConverter.GetBytes(x).CopyTo(b,p);}
        static ulong Ref(int pool,int offset){return ((ulong)offset<<20)+(uint)pool;}
        static ulong Pair(int count){return (ulong)count*0x100000001UL;}
        static int Pad(int n){return (n+15)&~15;}
        static void RejectLight(Action run,string label){
            tests++;
            try{run();}catch(InvalidOperationException){return;}
            throw new Exception("Accepted "+label);
        }
        static byte[] Bank(params string[] names){
            var banks=new byte[544];var slots=new int[2];
            for(int i=0;i<16;i++)banks[i]=banks[272+i]=128;
            for(int i=0;i<names.Length;i++){
                uint key=GarageNames.Meta(names[i]);
                int bank=(int)((key>>7)&1),header=272*bank,slot=slots[bank]++,row=header+16+16*slot;
                banks[header+slot]=(byte)(key&127);
                Word(banks,row,key);Word(banks,row+8,(uint)(i+65536));
            }
            return banks;
        }
        static void LightBank(int tails,bool heads,bool sides,params string[] names){
            IndependentUpload.CheckSharedLightBank(Bank(names),0,names.Length,(uint)names.Length,tails,heads,sides);
        }
        static void TestDayLights(){
            const uint day=0xf7da74a0,action=0x83aab111,shared=0x4fcd970c,low=0xe181fe9b,both=0x434730c3;
            uint[] groups={shared,day},actions={action,low,both,0x070ce552,0x3838f077,0xe6e3b7e7,0x0b745b2d,0x9479d7a1},none={};
            IndependentUpload.CheckLightProfiles(groups,none,actions);
            IndependentUpload.CheckLightProfiles(new[]{day},none,new uint[]{action,0x070ce552,0x3838f077,0x0b745b2d,0x9479d7a1});
            IndependentUpload.CheckLightProfiles(new[]{day},none,new uint[]{action,low,0x070ce552,0x3838f077,0xe6e3b7e7,0x0b745b2d,0x9479d7a1});
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{day},none,new uint[]{action,low,0x070ce552,0x3838f077,0x0b745b2d,0x9479d7a1}),"daytime main without reset");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(groups,none,actions.Take(3).ToArray()),"truncated daytime switches");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{0xd5f3c569u,day},none,actions),"daytime shared switch on separate heads");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(groups,none,new[]{low,both}),"no daytime switch");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{shared},none,actions),"stray daytime switch");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(groups,none,new[]{low,action,both}),"misordered daytime switch");
            const uint front=0xae7de710,linkedLeft=0xad71238f,linkedRight=0xe2535aaa;
            uint[] joint={action,low,linkedLeft,linkedRight,0x070ce552,0x3838f077,0xe6e3b7e7,0x0b745b2d,0x9479d7a1};
            IndependentUpload.CheckLightProfiles(new[]{day,front},none,joint);
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{day,0x251c2940u},none,joint),"no front for linked DRL");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{front},none,joint.Skip(1).ToArray()),"linked turn with no DRL");
            joint[3]=0xe2a609c8u;
            IndependentUpload.CheckLightProfiles(new[]{day,front},none,joint);
            joint[2]=linkedRight;
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{day,front},none,joint),"wrong side for linked DRL");
            var names=new[]{"drlight_lf","indicator_lf","indicator_rf"};
            IndependentUpload.CheckSharedLightBank(Bank(names),0,3,3,0,false,false,1,null,-1,1);
            RejectLight(()=>IndependentUpload.CheckSharedLightBank(Bank(names),0,3,3,0,false,false,1,null,-1,2),"missing DRL for turn");
            RejectLight(()=>IndependentUpload.CheckSharedLightBank(Bank("drlight_lf","indicator_rf"),0,2,2,0,false,false,1,null,-1,1),"missing front turn");
            if(!IndependentUpload.DayFrame(-.5f,(float)Math.Sqrt(.75),0,0,0,1) ||
                !IndependentUpload.DayFrame(-.500042081f,.866001070f,.000102951f,-.000054040f,-.000150084f,1) ||
                !IndependentUpload.DayFrame(.499955922f,.866050839f,.000118048f,-.000055837f,-.000104073f,1) ||
                IndependentUpload.DayFrame(.500042081f,.866001070f,.000102951f,-.000054040f,-.000150084f,1) ||
                IndependentUpload.DayFrame(.499955922f,.866050839f,.000118048f,0,0,1))
                throw new Exception("Daytime pose or axes");
            tests+=8;
            var a=Bank("drlight_lf","drlight_rf").Concat(new byte[32]).ToArray();
            var positions=new[]{new float[]{-.7f,1.6f,.1f},new float[]{.7f,1.6f,.1f}};
            for(int i=0;i<2;i++){
                Buffer.BlockCopy(positions[i],0,a,544+16*i,12);
                BitConverter.GetBytes(.5f).CopyTo(a,556+16*i);
            }
            Action verify=()=>IndependentUpload.CheckSharedLightBank(a,0,2,2,0,false,false,3,positions,544);
            verify();
            RejectLight(()=>IndependentUpload.CheckSharedLightBank(a,0,2,2,0,false,false,1),"daytime side mismatch");
            a[556+3]=0;
            RejectLight(verify,"unbound daytime address");
            BitConverter.GetBytes(.5f).CopyTo(a,556);
            positions[0][1]+=.1f;
            RejectLight(verify,"wrong daytime center");
            positions[0][1]=1.6f;
            a[272*(int)((GarageNames.Meta("drlight_lf")>>7)&1)+30]=4;
            RejectLight(verify,"single daytime point with strip flag");
            tests+=3;
        }
        static void TestDayTurns(){
            const uint separate=0xd5f3c569,shared=0x4fcd970c,day=0xf7da74a0,front=0xae7de710,rear=0x251c2940,side=0x57b2dfc6;
            const uint left=0x6e7d7998,right=0x35c1ea40;
            uint[] none={},groups={shared,day},actions={0x83aab111,0xe181fe9b,0x434730c3,left,right,
                0x070ce552,0x3838f077,0xe6e3b7e7,0x0b745b2d,0x9479d7a1};
            foreach(var options in new[]{none,new[]{side},new[]{rear},new[]{rear,side}}){
                IndependentUpload.CheckLightProfiles(groups.Concat(options).ToArray(),none,actions);
                IndependentUpload.CheckLightProfiles(new[]{separate,day}.Concat(options).ToArray(),none,
                    actions.Select(x=>x==0x434730c3u?0x128a4bdau:x).ToArray());
                tests+=2;
            }
            if(!IndependentUpload.CheckLightProfiles(new[]{shared,day,rear,side,0x2e0e0ec9u,0x2c8e4080u,0x9b80dbf4u,0x09e9d67cu},
                new uint[]{0xcd04e3e6,0xd597f29d},
                actions.Take(5).Concat(new uint[]{0xc1bdcf61,0x1aac4206}).Concat(actions.Skip(5)).ToArray()))
                throw new Exception("Daytime turns lost the shared brake");
            tests++;
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{shared,day,front},none,actions),"daytime and front signals");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{shared},none,actions.Skip(1).ToArray()),"day turns without DRL");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{day},none,actions.Where(x=>x!=0x434730c3u).ToArray()),
                "day turns without headlights");
            foreach(uint missing in new[]{left,right,0xe181fe9bu,0xe6e3b7e7u})
                RejectLight(()=>IndependentUpload.CheckLightProfiles(groups,none,actions.Where(x=>x!=missing).ToArray()),
                    "day turns missing required switch "+missing);
            foreach(uint[] pair in new[]{new[]{right,left},new[]{left,left},new[]{left,0xe2535aaau},new[]{0xad71238fu,right},
                new[]{left,0xe2a609c8u},new[]{0x5923cf00u,right},new[]{left,right,0xad71238fu,0xe2535aaau},
                new[]{left,right,0x5923cf00u,0xe2a609c8u}})
                RejectLight(()=>IndependentUpload.CheckLightProfiles(groups,none,
                    actions.Take(3).Concat(pair).Concat(actions.Skip(5)).ToArray()),"mixed or reordered day turns");
            var names=new[]{"headlight_l","headlight_r","drlight_lf","drlight_rf"};
            var full=names.Concat(new[]{"indicator_lm","indicator_rm","indicator_lr","indicator_rr"}).ToArray();
            Action<string[],bool,bool,int> verify=(keys,sides,back,mask)=>IndependentUpload.CheckSharedLightBank(
                Bank(keys),0,keys.Length,(uint)keys.Length,0,true,sides,mask,null,-1,0,true,back);
            verify(names,false,false,3);
            verify(full,true,true,3);
            verify(full.Where(k=>k!="indicator_lr").ToArray(),true,true,3);
            tests+=3;
            foreach(var key in new[]{"indicator_lf","indicator_rf"})
                RejectLight(()=>verify(full.Concat(new[]{key}).ToArray(),true,true,3),"additional day turn bank "+key);
            foreach(var key in new[]{"indicator_lm","indicator_rm"})
                RejectLight(()=>verify(full.Where(k=>k!=key).ToArray(),true,true,3),"missing mirror turn "+key);
            RejectLight(()=>verify(names.Take(3).ToArray(),false,false,1),"left-only daytime turn");
            RejectLight(()=>verify(names.Where(k=>k!="drlight_lf").ToArray(),false,false,2),"right-only daytime turn");
            RejectLight(()=>verify(full,false,true,3),"unregistered mirror turn");
            RejectLight(()=>verify(full,true,false,3),"unregistered rear turn");
            RejectLight(()=>verify(names,false,true,3),"missing rear turn bank");
        }
        static void TestDaytimeStrips(){
            int header=272*(int)((GarageNames.Meta("drlight_lf")>>7)&1);
            foreach(int count in new[]{2,100,302}){
                var incoming=Bank("drlight_lf").Concat(new byte[16*count]).ToArray();
                Word(incoming,header+24,(uint)count<<16);
                for(int i=0;i<count;i++){
                    BitConverter.GetBytes(-.65f).CopyTo(incoming,544+i*16);
                    BitConverter.GetBytes((i+.5f)/count).CopyTo(incoming,556+i*16);
                }
                var centers=new[]{new[]{-.65f,0f,0f},null};
                Action check=()=>IndependentUpload.CheckSharedLightBank(incoming,0,count,1,0,false,false,1,centers,544);
                foreach(uint flag in new uint[]{0,4}){
                    Word(incoming,header+28,flag<<16);
                    check();tests++;
                }
                BitConverter.GetBytes(1f).CopyTo(incoming,556);
                RejectLight(check,"invalid daytime strip address");
                BitConverter.GetBytes(.5f/count).CopyTo(incoming,556);
                foreach(uint flag in new uint[]{1,2,8,0x104}){
                    Word(incoming,header+28,flag<<16);
                    RejectLight(check,"unsupported incoming daytime control "+flag);
                }
            }
        }
        static void BrakeBank(int tails,params string[] names){
            LightBank(tails,false,false,names);
        }
        static void TestFrontLights(){
            const uint separate=0xd5f3c569,shared=0x4fcd970c,front=0xae7de710,rear=0x251c2940,side=0x57b2dfc6;
            const uint low=0xe181fe9b,high=0x128a4bda,both=0x434730c3,left=0x5923cf00,right=0xe2a609c8;
            uint[] none={},mix={0xcd04e3e6,0xd597f29d};
            uint[] groups={shared,front,rear,side,0x2e0e0ec9,0x2c8e4080,0x9b80dbf4,0xf7ba7320,0x09e9d67c};
            uint[] actions={low,both,left,right,0xc1bdcf61,0x1aac4206,0x070ce552,0x3838f077,0xe6e3b7e7,0x0b745b2d,0x9479d7a1};
            if(!IndependentUpload.CheckLightProfiles(groups,mix,actions))throw new Exception("Missing shared brake");
            IndependentUpload.CheckLightProfiles(new[]{separate},none,new[]{low,high});
            IndependentUpload.CheckLightProfiles(new[]{shared},none,new[]{low,both});
            IndependentUpload.CheckLightProfiles(new[]{front,side},none,new[]{left,right});
            IndependentUpload.CheckLightProfiles(new[]{separate,front,side},none,new[]{low,high,left,right});
            IndependentUpload.CheckHeadlightCache(groups,2);
            IndependentUpload.CheckHeadlightCache(new[]{front,side},0);
            for(int n=0;n<=2;n++)IndependentUpload.CheckHeadlightCache(new[]{separate},n);
            string[] turns={"indicator_lf","indicator_rf","indicator_lm","indicator_rm"};
            LightBank(2,true,true,turns.Concat(new[]{"headlight_l","headlight_r","taillight_l","taillight_r"}).ToArray());
            LightBank(0,true,false,"headlight_l","headlight_r","brakelight_l");
            LightBank(0,false,true,turns);
            tests+=13;
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{shared,separate},none,new[]{low,both}),"mixed head profiles");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{separate},none,new[]{low,both}),"shared switch on separate heads");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{shared},none,new[]{low,high}),"separate switch on shared heads");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{shared},none,new[]{low,both,high}),"both high switches");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{shared},none,new[]{both}),"no low switch");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{shared},none,new[]{both,low}),"wrong shared switch order");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{front,shared},none,actions),"wrong head slot");
            foreach(int n in new[]{0,1,3})
                RejectLight(()=>IndependentUpload.CheckHeadlightCache(groups,n),"shared head cache count "+n);
            RejectLight(()=>IndependentUpload.CheckHeadlightCache(new[]{front},2),"cache without head profile");
            foreach(string suffix in new[]{"l","r"}){
                RejectLight(()=>LightBank(0,true,false,"headlight_"+suffix),"incomplete low beam pair");
                RejectLight(()=>LightBank(0,true,false,"headlight_l","headlight_r","headlight_hi_"+suffix),
                    "independent high station on shared pair");
            }
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{side},none,new[]{left,right}),"sides without front turns");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{front,side,rear},none,new[]{left,right}),"wrong side slot");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{front,side},none,new[]{left}),"no right switch");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{front,side},none,new[]{right}),"no left switch");
            foreach(var key in turns)RejectLight(()=>LightBank(0,false,true,turns.Where(k=>k!=key).ToArray()),"absent "+key);
            RejectLight(()=>LightBank(1,true,true,turns.Concat(new[]{"headlight_l","headlight_r","brakelight_l"}).ToArray()),
                "shared brake omitted from combined bank");
        }
        static void TestSharedBrake(){
            const uint shared=0x2c8e4080,brake=0x75a1f609,tail=0x2e0e0ec9,combined=0x09e9d67c;
            uint[] groups={0xd5f3c569,0xae7de710,0x251c2940,tail,shared,0x9b80dbf4,0xf7ba7320,combined};
            uint[] mix={0xcd04e3e6,0xd597f29d},actions={0xe181fe9b,0xc1bdcf61};
            if(!IndependentUpload.CheckLightProfiles(groups,mix,actions) ||
                IndependentUpload.CheckLightProfiles(new[]{tail,brake,combined},mix,actions) ||
                IndependentUpload.CheckLightProfiles(new[]{tail,combined},mix,actions) ||
                IndependentUpload.CheckLightProfiles(new[]{brake},new uint[0],actions))
                throw new Exception("Wrong brake profile selected");
            BrakeBank(1,"taillight_l");
            BrakeBank(1,"taillight_r","headlight_l","indicator_rr");
            BrakeBank(2,"taillight_l","taillight_r","reversinglight_l");
            tests+=7;
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{tail,shared,brake,combined},mix,actions),"two brake profiles");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{shared},new uint[0],actions),"shared without tail");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{tail,shared},mix,actions),"missing combined");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(new[]{shared,tail,combined},mix,actions),"wrong shared slot");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(groups,new uint[0],actions),"missing mix");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(groups,mix,new[]{actions[0]}),"missing brake switch");
            RejectLight(()=>IndependentUpload.CheckLightProfiles(groups,mix,new[]{actions[1]}),"missing tail switch");
            RejectLight(()=>BrakeBank(1,"taillight_l","brakelight_r"),"right brake with shared left");
            RejectLight(()=>BrakeBank(2,"taillight_l","brakelight_l","taillight_r"),"left brake with shared pair");
            RejectLight(()=>BrakeBank(1,"headlight_l"),"no tail station");
            RejectLight(()=>BrakeBank(2,"taillight_r"),"tail cache count mismatch");
            RejectLight(()=>BrakeBank(1,"taillight_l","taillight_l"),"duplicate tail control");
        }
        static byte[] Table(uint[] tags,params byte[][] pools){
            int p=Pad(8+16*tags.Length),end=p+pools.Sum(pool=>Pad(pool.Length));
            var b=new byte[end+60];
            Encoding.ASCII.GetBytes("PSIN").CopyTo(b,0);Big(b,4,(uint)end);
            for(int i=0;i<tags.Length;i++){
                int q=8+16*i;
                Word(b,q,tags[i]);Word(b,q+4,(uint)pools[i].Length);Long(b,q+8,0xaaaaaaaaaaaaaaaaUL);
                pools[i].CopyTo(b,p);p+=Pad(pools[i].Length);
            }
            foreach(string name in new[]{"LSCH","LENM","LSNS","LGID","LRSC","CHKS"}){
                Encoding.ASCII.GetBytes(name).CopyTo(b,p);Big(b,p+4,name=="CHKS"?20u:8u);p+=8;
            }
            Encoding.ASCII.GetBytes("zppp").CopyTo(b,p+8);
            Big(b,p,(uint)b.Length);Big(b,p+4,GarageCatalog.Checksum(b));
            return b;
        }
        static byte[] Startup(string[] ids,string extra="compat"){
            var keys=new List<string>{"base","lights",extra};
            foreach(var id in ids){
                var names=GarageRegistration.Bundles(id);
                keys.AddRange(new[]{names[0],names[1],GarageStartupNames.Resolve(id+"/handlinginfo"),names[2]});
            }
            var root=new byte[144];var rows=new byte[keys.Count*16];
            Long(root,128,Pair(keys.Count));Long(root,136,Ref(2,0));
            for(int i=0;i<keys.Count;i++){
                Encoding.ASCII.GetBytes(keys[i]).CopyTo(rows,16*i);
                rows[16*i+15]=(byte)(128+keys[i].Length);
            }
            return Table(new uint[]{0x3021e8c0,0x44},root,rows);
        }
        const int stock=1097;
        static byte[] Physics(string[] ids,bool broken=false,Action<byte[],byte[]> edit=null){
            int n=stock+ids.Length;
            var root=new byte[16];var refs=new byte[n*8];var rows=new byte[n*72];
            Long(root,0,Ref(2,0));Word(root,8,(uint)n*65537u);
            for(int i=stock;i<n;i++){
                Long(refs,i*8,Ref(3,broken?0:i*72));
                Word(rows,i*72+8,GarageNames.Meta(ids[i-stock]));Word(rows,i*72+12,GarageNames.Meta("car"));
            }
            if(edit!=null)edit(rows,refs);
            return Table(new uint[]{0xc182020b,7,0x90779a14},root,refs,rows);
        }
        static byte[] Inherited(string[] ids,uint parent,Action<byte[],byte[]> edit=null){
            return Physics(ids,edit:(rows,refs)=>{
                // Include both ends of the stock directory. All remaining
                // added vehicles use the existing manual profile.
                Word(rows,8,GarageNames.Meta("thrax"));
                Word(rows,(stock-1)*72+8,GarageNames.Meta("neon"));
                Long(refs,0,Ref(3,0));
                Long(refs,(stock-1)*8,Ref(3,(stock-1)*72));
                Word(rows,stock*72+12,parent);
                if(edit!=null)edit(rows,refs);
            });
        }
        static void TestStockHandling(){
            uint ice=GarageNames.Meta("thrax"),ev=GarageNames.Meta("neon"),unknown=GarageNames.Meta("qa_invalid_root");
            Run(true,"stock and manual profiles",Both,One,f=>{
                f[Handling]=Inherited(Both,ice);
                f["active/"+Handling]=Inherited(One,ice);
            });
            Run(true,"two cars sharing one stock profile",Both,Both,
                f=>f[Handling]=Inherited(Both,ev,(rows,refs)=>Word(rows,(stock+1)*72+12,ev)));
            Run(true,"stock child moves to first active row",Both,new[]{B},f=>{
                f[Handling]=Inherited(Both,ice,(rows,refs)=>Word(rows,(stock+1)*72+12,ev));
                f["active/"+Handling]=Inherited(new[]{B},ev);
            });
            Run(false,"null stock parent",One,One,f=>f[Handling]=Inherited(One,0));
            Run(false,"stock parent outside approved list",One,One,
                f=>f[Handling]=Inherited(One,unknown,(rows,refs)=>Word(rows,8,unknown)));
            Run(false,"missing stock parent",One,One,
                f=>f[Handling]=Inherited(One,ice,(rows,refs)=>Word(rows,8,0)));
            Run(false,"duplicate stock parent",One,One,
                f=>f[Handling]=Inherited(One,ev,(rows,refs)=>Word(rows,8,ev)));
            Run(false,"dangling stock directory pointer",One,One,
                f=>f[Handling]=Inherited(One,ice,(rows,refs)=>Long(refs,0,Ref(3,72))));
            Run(false,"independent ID conflicts with stock",One,One,
                f=>f[Handling]=Inherited(One,ice,(rows,refs)=>Word(rows,80,GarageNames.Meta(A))));
            Run(false,"inherit from self",One,One,f=>f[Handling]=Inherited(One,GarageNames.Meta(A)));
            Run(false,"inherit from another garage car",Both,Both,f=>f[Handling]=Inherited(Both,GarageNames.Meta(B)));
            foreach(int position in new[]{16,20,24,32,40,48,56,64,71})
                Run(false,"nonempty stock child at "+position,One,One,
                    f=>f[Handling]=Inherited(One,ice,(rows,refs)=>rows[stock*72+position]=1));
            Run(false,"different active stock profile",Both,One,f=>{
                f[Handling]=Inherited(Both,ice);
                f["active/"+Handling]=Inherited(One,ev);
            });
            Run(false,"manual profile replaced in active table",Both,One,
                f=>f["active/"+Handling]=Inherited(One,ice));
        }
        static byte[] Class(string[] ids,string orphan=null,bool broken=false,string day=null,int flag=4,int count=2,float shift=0){
            var members=new[]{"compat_demo"}.Concat(ids).ToArray();
            int n=members.Length;
            var root=new byte[56];var refs=new byte[n*16];var heads=new byte[n*56];
            var variants=new byte[n*176];var models=new byte[n*24];var lods=new byte[n*24+(orphan==null?0:8)];
            Long(root,40,Pair(2*n));Long(root,48,Ref(2,0));
            for(int i=0;i<n;i++){
                string id=members[i];ulong key=GarageNames.Model(id);
                Long(refs,i*16,Ref(3,i*56));Long(refs,i*16+8,Ref(4,i*176));
                Long(heads,i*56+8,key);Word(heads,i*56+52,GarageNames.Meta("vg"+GarageNames.Meta(id).ToString("x8")));
                Long(variants,i*176+8,key);Long(variants,i*176+24,Ref(5,i*24));
                Long(models,i*24+16,Ref(6,i*24));
                Long(lods,i*24,GarageNames.Model(id+"_hi"));Long(lods,i*24+8,GarageNames.Model(id+"_mid"));
                Long(lods,i*24+16,broken?0:key);
            }
            if(orphan!=null)Long(lods,n*24,GarageNames.Model(orphan+"_hi"));
            if(day!=null){
                int slot=Array.IndexOf(members,day),variant=slot*176;
                var banks=Bank("drlight_lf","drlight_rf");var coords=new byte[32*count];
                for(int i=0;i<2;i++){
                    int header=272*(int)((GarageNames.Meta(i==0?"drlight_lf":"drlight_rf")>>7)&1);
                    Word(banks,header+24,(uint)((count<<16)+count*i));
                    Word(banks,header+28,(uint)(flag<<16));
                    for(int j=0;j<count;j++){
                        int pos=(i*count+j)*16;
                        BitConverter.GetBytes((i==0?-.65f:.65f)+shift).CopyTo(coords,pos);
                        BitConverter.GetBytes((j+.5f)/count).CopyTo(coords,pos+12);
                    }
                }
                Long(variants,variant+112,Pair(2*count));Long(variants,variant+120,Ref(7,0));
                Word(variants,variant+160,2);Word(variants,variant+164,2);Long(variants,variant+168,Ref(8,0));
                return Table(new uint[]{0x70a06c31,7,0x06b510a2,0x35113883,0xa73568b2,0x4f,0x34,0x101},
                    root,refs,heads,variants,models,lods,coords,banks);
            }
            return Table(new uint[]{0x70a06c31,7,0x06b510a2,0x35113883,0xa73568b2,0x4f},
                root,refs,heads,variants,models,lods);
        }
        static void TestRetainedDayLights(){
            var onlyB=new[]{B};
            byte[] old=Class(Both,day:B),plain=Class(Both,day:B,flag:0);
            foreach(int flag in new[]{0,4}){
                var full=flag==0?plain:old;
                Run(true,"retained projected daytime "+flag,Both,onlyB,f=>{
                    f[Coupe]=full;f["active/"+Coupe]=Class(onlyB,day:B,flag:flag);
                },priorClass:full);
                Run(false,"changed active daytime "+flag,Both,onlyB,f=>{
                    f[Coupe]=full;f["active/"+Coupe]=Class(onlyB,day:B,flag:4-flag);
                },priorClass:full);
            }
            Run(true,"deleted daytime car",One,One,priorClass:old);
            Run(true,"disabled daytime car",Both,One,f=>f[Coupe]=old,priorClass:old);
            Run(false,"replaced retained flags",Both,Both,f=>f[Coupe]=plain,priorClass:old);
            Run(false,"altered retained points",Both,Both,f=>f[Coupe]=Class(Both,day:B,shift:.01f),priorClass:old);
            Run(false,"dropped retained daytime",Both,Both,priorClass:old);
            Run(false,"new unregistered daytime",Both,Both,f=>f[Coupe]=old,priorClass:Class(Both));
            var single=Class(Both,day:B,count:1);var unknown=Class(Both,day:B,flag:8);
            Run(false,"single point with interpolated flag",Both,Both,f=>f[Coupe]=single,priorClass:single);
            Run(false,"unsupported retained flag",Both,Both,f=>f[Coupe]=unknown,priorClass:unknown);
        }
        static Dictionary<string,byte[]> Tables(string[] ids,string[] active){
            var files=new Dictionary<string,byte[]>();
            Action<string,string[]> add=(prefix,cars)=>{
                files.Add(prefix+Content,Startup(cars));files.Add(prefix+Handling,Physics(cars));
                if(cars.Any(s=>s!=C))files.Add(prefix+Coupe,Class(cars.Where(s=>s!=C).ToArray()));
                if(cars.Contains(C))files.Add(prefix+Sport,Class(new[]{C}));
            };
            if(ids.Length>0)add("",ids);
            if(active.Length>0 && active.Length<ids.Length)add("active/",active);
            return files;
        }
        static void Run(bool pass,string label,string[] all,string[] active,
            Action<Dictionary<string,byte[]>> edit=null,string incoming=null,bool badDigest=false,bool corruptEmpty=false,
            byte[] priorClass=null){
            var files=Tables(all,active);
            if(edit!=null)edit(files);
            string path=Path.Combine(Path.GetTempPath(),"oasis-roster-"+Guid.NewGuid().ToString("N")+".zip");
            try{
                using(var output=new FileStream(path,FileMode.CreateNew,FileAccess.ReadWrite))
                using(var archive=new ZipArchive(output,ZipArchiveMode.Create,false,GarageFile.Utf8))
                    foreach(var pair in files)using(var s=archive.CreateEntry(pair.Key).Open())
                        s.Write(pair.Value,0,pair.Value.Length);
                if(corruptEmpty)using(var s=File.OpenWrite(path)){s.Position=8;s.WriteByte(1);}
                var digest=badDigest?new string('0',64):GarageFile.HashFile(path);
                tests++;
                try{
                    var snapshot=priorClass==null?null:new Dictionary<string,byte[]>{{"class/"+Coupe,priorClass}};
                    var result=IndependentUpload.ReadRoster(path,digest,incoming,all,active,All,snapshot);
                    if(result.Count!=files.Count || files.Any(f=>!result[f.Key].SequenceEqual(f.Value)))
                        throw new Exception("Changed payload in "+label);
                }catch(InvalidOperationException e){
                    if(!pass)return;
                    throw new Exception("Rejected "+label,e);
                }
                if(!pass)throw new Exception("Accepted "+label);
            }finally{if(File.Exists(path))File.Delete(path);}
        }
        // Optional pairs of ZIP path and comma-separated roster (incoming
        // ID last). Verify legacy results byte for byte, including badge keys.
        static void Transport(string path,string roster){
            var current=roster.Split(',');
            string id=current.Last();
            var sha=GarageFile.HashFile(path);
            var before=IndependentUpload.Read(path,sha,id);
            var after=IndependentUpload.ReadRoster(path,sha,id,current,current,new[]{"removed_fixture"});
            if(before.Count!=after.Count || before.Any(p=>!after[p.Key].SequenceEqual(p.Value)))
                throw new Exception("Legacy transport result changed");
            Console.WriteLine("Verified legacy and roster reads for {0} ({1} entries)",id,after.Count);
        }
        static int Main(string[] args){
            TestDayLights();
            TestDayTurns();
            TestDaytimeStrips();
            TestRetainedDayLights();
            TestSharedBrake();
            TestFrontLights();
            TestStockHandling();
            for(int i=0;i<args.Length;i+=2)Transport(args[i],args[i+1]);
            Run(true,"shared category and separate sport",All,All);
            Run(true,"two active sharing a class",All,Both);
            Run(true,"one active",All,One);
            Run(true,"remove one while another disabled",Both,One);
            Run(true,"none active",Both,None);
            Run(true,"delete last vehicle",None,None);
            Run(false,"wrong empty digest",None,None,badDigest:true);
            Run(false,"invalid empty directory",None,None,corruptEmpty:true);
            Run(false,"nonempty last removal",None,None,f=>f.Add(Content,Startup(One)));
            Run(false,"active outside group",Both,new[]{C});
            Run(false,"duplicate active",All,new[]{A,A});
            Run(false,"unknown incoming",Both,One,incoming:C);
            Run(false,"missing private resources",Both,One,incoming:A);
            Run(false,"private file in management",Both,One,f=>f.Add("addon/"+A+".zft",new byte[1]));
            Run(false,"path escape",Both,One,f=>f.Add("active/../"+Handling,Physics(Both)));
            Run(false,"directory shortcut",Both,One,f=>f.Add("active/",new byte[1]));
            Run(false,"oversized active content",Both,One,f=>f["active/"+Content]=new byte[128*1024+1]);
            Run(false,"active table when all inactive",Both,None,f=>f.Add("active/"+Handling,Physics(Both)));
            Run(false,"missing active class",Both,One,f=>f.Remove("active/"+Coupe));
            Run(false,"missing active handling",Both,One,f=>f.Remove("active/"+Handling));
            Run(false,"single disabled alias",Both,One,f=>f["active/"+Content]=Startup(One,GarageRegistration.Alias(B)));
            Run(false,"previous alias",Both,One,f=>f[Content]=Startup(All));
            Run(false,"deleted handling",Both,One,f=>f[Handling]=Physics(new[]{A,C}));
            Run(false,"disabled handling",Both,One,f=>f["active/"+Handling]=Physics(Both));
            Run(false,"duplicate handling",Both,One,f=>f[Handling]=Physics(new[]{A,A}));
            Run(false,"broken handling link",Both,One,f=>f[Handling]=Physics(Both,true));
            Run(false,"deleted class row",Both,One,f=>f[Coupe]=Class(All));
            Run(false,"disabled class row",Both,One,f=>f["active/"+Coupe]=Class(Both));
            Run(false,"orphan disabled LOD",Both,One,f=>f["active/"+Coupe]=Class(One,B));
            Run(false,"wrong LOD",Both,One,f=>f[Coupe]=Class(Both,broken:true));
            Run(false,"duplicate across classes",All,One,f=>f[Sport]=Class(new[]{C,B}));
            Run(false,"missing class member",Both,One,f=>f[Coupe]=Class(One));
            Run(false,"unrelated category",Both,One,f=>f[Sport]=Class(None));
            Run(false,"different class while active",Both,One,f=>{
                f["active/"+Sport]=f["active/"+Coupe];f.Remove("active/"+Coupe);
            });
            Console.WriteLine("IndependentUploadRosterTest passed {0} cases",tests);
            return 0;
        }
    }
}
