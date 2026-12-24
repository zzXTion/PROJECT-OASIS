using System;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;
using System.Linq;

namespace Workshop {
    // Matching 1.0.2.1 names from src/features/00-catalog.js, no native files embedded.
    internal static class GarageNames {
        private static readonly HashSet<string> Stock = new HashSet<string>(
            "216cstreamer airbus airgator airmule airtug akane aleutian allander alvinov1 ambulance ambulance2 animus apc aphid arcturus asterope2 astron avarus azure baletrailer baller2 baller8 bandito banshee benson bfinjection4 biff bison bison1800 bison3800 bison4 bison900 blade500 blast blazer4 blista2 bmx bobcatxl bogan bombora boxville brigade buccaneer buffalo buffalo6 bulldozer burrito bus2 bus2_dmg bus2_frag buzzard caddy caddy2 calder caracara4x4 carbonizzare carbonrs cargobob cavalcade3 chavosxs cheetah2 chino clarion cliffhanger coach coastguard comet7 cometretro contender coquette coquette2 coquette4 crake crane crawler cretacean cruiser crusher cypher declasse500 devanity deviant dibnah digger dinghy dodo dominator dominator7 dominator9 dominatorbuggy dominatorclassic dorado double drafter dubsta dump duster duster2 dzy200 dzy80 eboost elegy emerus emperor enduro erode esskey fcr feroci firetruk2 flatdeck forklift fortune fr36 freight freightcar freightgrain freighttrailer furia furrowtc2350 futo ganado gauntlet4 gauntlet5 golfcarthotrod graintrailer granger granger3600lx gresleyxt greta grouse growler guardiantx2 hauler hellion hemming hermes hustler impaler5 impaler6 infernus2 inflatableflamingo inflatabletowring intruder iota italirsx jet jet2 journey jubilee jugular kamacho kayak landstalker2 lasso lazer lectro lombike lowline lurepredator mallard mambagt mammatus manana manchez marquis marshall maverick mb210 meritlx mesa metromule metrotrain2 minivan mobilityscooter montagne montagnepu montagnexl moocher muckspreader mule neon nepa nightblade2 nimbe nimbus outlaw packer paragon parkland patriot3 penumbra penumbraff phantom3 phoenix picador pmp700 polmav pontoon primo pulsebike quadtrailer ragno raiden rancher rebel reblagts reclaimer reclaimerclassic rentalbus rhino rhode riata riataclassic ridgway riot ripley rubble ruiner rumpo sanchez sandking_4dr sandkingxt schafter3 schafters schutzen scorcher seacab seaenchantress seashark seasparrow sedna sentinelclassic2 sfb1000 shamal shasa shifter shuttle skivvy slamvan sovereign107 speeder700gt speedo sprayer spreader spritz squalo stallion stanier stanier55 stanierg2 stockade sugoi sultan sungrazer supervolito swamp swift taco tailgater2 tankercar tao telehandler tempesta thrax tiptruck torlan toros towtruck tractor2 traileradvert trailerbaggage1 trailerbaggage2 trailerboats1 trailerboats2 trailerboats3 trailerboats4 trailerboats5 trailerbox trailercar trailerfood trailerfuel trailergenerator trailergooseneck trailerjetfuel trailerlivestock trailermotorbike trailers trailersmall trailersmoker trailertip traileruld1 traileruld2 trailerwyman train traincar2 transgressor tribike trotter tulip tulip2 valkyrie vamos vectre verus vigero3 vitello vivanite volatus voyager vstr walton wastelander wheelchair willard windsor2 woodland wymankitcar xls yakuruna yosemite yosemite1500 youga2 yougaxl zion2 zombieb zorrusso".Split(' '));
        internal static bool StockVehicle(string id) {return Stock.Contains(id);}
        internal static IEnumerable<string> StockVehicleIds {get{return Stock.OrderBy(s=>s,StringComparer.Ordinal);}}
        internal static void Require(bool ok,string reason) {
            if (!ok) throw new InvalidOperationException(reason);
        }
        internal static string Valid(string id) {
            Require(!String.IsNullOrEmpty(id) && Regex.IsMatch(id,@"\A[a-z0-9_]{1,48}\z") &&
                !Regex.IsMatch(id,@"^(?:con|prn|aux|nul|com\d|lpt\d)$"),"车型代号不合法。");
            return id;
        }
        internal static void CheckTarget(string id,bool addon) {
            Valid(id);
            if (!addon) Require(Stock.Contains(id),"替换目标不在当前版本的 327 辆原车目录里。");
            else {
                var names = new HashSet<ulong>(new [] {id,id+"_mid",id+"_hi"}.Select(Model));
                Require(!Stock.Any(n=>Meta(n)==Meta(id) || new [] {n,n+"_mid",n+"_hi"}.Any(x=>names.Contains(Model(x)))),
                    "新车代号与原车或已有模型的精度档冲突。");
            }
        }
        // VISE v0.9.0 menu and resource identifiers, same contract as src/vise/01-contract.js.
        internal static uint Meta(string s) {
            unchecked {
                uint x=0;
                foreach(char c in s) { x=(x+c)*1025u; x^=x>>6; }
                x*=9; return (x^(x>>11))*32769u;
            }
        }
        static ulong Rotate(ulong n,int bits){return (n<<bits)|(n>>(64-bits));}
        static ulong Mix(ulong n) {
            unchecked {
                n=(n^(n>>33))*0xff51afd7ed558ccdUL;
                n=(n^(n>>33))*0xc4ceb9fe1a85ec53UL;
                return n^(n>>33);
            }
        }
        internal static ulong Model(string name) {
            unchecked {
                var raw=Encoding.ASCII.GetBytes(name);
                int n=raw.Length;
                Array.Resize(ref raw,n+16);
                const ulong a=0x87c37b91114253d5UL,b=0x4cf5ad432745937fUL;
                ulong x=0,y=0;
                for (int i=0;i<n;i+=16) {
                    x^=Rotate(BitConverter.ToUInt64(raw,i)*a,31)*b;
                    if(i+16<=n) x=(Rotate(x,27)+y)*5+0x52dce729;
                    y^=Rotate(BitConverter.ToUInt64(raw,i+8)*b,33)*a;
                    if(i+16<=n) y=(Rotate(y,31)+x)*5+0x38495ab5;
                }
                x^=(ulong)n; y^=(ulong)n;
                return Mix(x+y)+Mix(x+2*y);
            }
        }
        internal static string ResourceRow(string file) {
            string stem=file.Substring(0,file.Length-4);
            return file+"\t"+(file.EndsWith(".zft",StringComparison.Ordinal)?Model(stem).ToString("x16"):Meta(stem).ToString("x8"));
        }
    }

    // In addition to the browser-side reader, check every package again before installation.
    internal sealed partial class GarageResource {
        readonly byte[] bytes;
        readonly int limit;
        GarageResource(byte[] raw,bool body) {
            bytes=raw;
            Need(bytes.Length>=128 && BitConverter.ToUInt32(bytes,0)==0x38435352);
            uint version=BitConverter.ToUInt32(bytes,4),cpu=BitConverter.ToUInt32(bytes,8),gpu=BitConverter.ToUInt32(bytes,12);
            Need(version==(body?0x1f62:0x1f03) && ((cpu&15)*16+(gpu&15))==(version&255));
            cpu&=~15u;gpu&=~15u;
            Need(cpu>=112 && cpu<=32*1024*1024 && (body?gpu>0:gpu==0) && 16L+cpu+gpu==raw.Length);
            limit=(int)cpu;
        }
        static void Need(bool ok){GarageNames.Require(ok,"车辆资源结构或内部身份不符合当前游戏版本，请重新编译。");}
        int At(int i,int len){Need(i>=0 && len>=0 && i<=limit-len);return i+16;}
        int U16(int i){return BitConverter.ToUInt16(bytes,At(i,2));}
        uint U32(int i){return BitConverter.ToUInt32(bytes,At(i,4));}
        int Ptr(int i,int len) {
            uint p=U32(i);
            Need(p>=0x50000000 && U32(i+4)==0);
            return At((int)(p-0x50000000),len)-16;
        }
        string Name(int i) {
            int start=At(i,1);
            while(bytes[At(i,1)]!=0) {Need(i+16-start<128 && bytes[i+16]>=32 && bytes[i+16]<127);i++;}
            return Encoding.ASCII.GetString(bytes,start,i+16-start);
        }
        // Advisory for already exported files, including packages without a
        // project. Check both rest grids and the bindings used on impact.
        // Unknown older layouts keep their existing import behaviour.
        internal static bool StaleDamageCopy(byte[] raw) {
            var r=new GarageResource(raw,true);
            try {
                int full=r.Ptr(160,112),compact=r.Ptr(232,32);
                int points=r.U16(full+72),cells=r.U16(full+104),size=r.U16(compact+24);
                if(points==0||cells==0||size!=2+points+cells)return false;
                int block=r.Ptr(compact+16,size*16);
                if(r.U32(block+8)!=points||r.U32(block+12)!=cells||
                   r.U32(block+16)!=2||r.U32(block+20)!=points+2)return false;
                int vertices=r.Ptr(full+64,points*12),corners=r.Ptr(full+96,cells*32);
                int packed=block+32,index=packed+16*points;
                for(int i=0;i<points;i++)
                    for(int j=0;j<3;j++)
                        if(r.U32(vertices+i*12+j*4)!=r.U32(packed+i*16+j*4))return true;
                for(int i=0;i<cells;i++)
                    for(int j=0;j<4;j++)
                        if(r.U32(corners+i*32+j*4)!=r.U32(index+i*16+j*4))return true;
                return r.StaleFrontBindings(full,vertices,points,corners,cells);
            } catch(InvalidOperationException) {return false;}
        }
        // A translated grid can match its compact copy exactly and still
        // spring back when the game rebuilds it from its parent's cells.
        // Follow only the front seats and front-door hinge supports.
        static bool FrontSupport(string name) {
            switch(name) {
                case "door_droop_dside_f": case "door_droop_pside_f":
                case "seat_base_lf_mover": case "seat_base_rf_mover":
                case "seat_base_lf": case "seat_base_rf":
                case "seat_back_lf": case "seat_back_rf":
                case "seat_recline_lf_mover": case "seat_recline_rf_mover":
                    return true;
                default: return false;
            }
        }
        bool StaleFrontBindings(int root,int vertices,int points,int corners,int cells) {
            int skeleton=Ptr(Ptr(24,112)+24,112),n=U16(skeleton+108);
            int count=U16(root+56),rows=U16(root+120);
            if(n==0||n>8192||n!=U16(root+40)||count<2||count>points||
               count>U16(root+58)||rows==0||rows>U16(root+122))return false;
            int bones=Ptr(skeleton+40,n*80),groups=Ptr(root+48,count*22),links=Ptr(root+112,rows*8);
            int chassis=U16(groups+4);
            if(chassis==0||rows+chassis!=points||U16(groups+6)!=0||U16(groups+12)!=0||
               U16(groups+14)!=65535||Name(Ptr(bones+48,1))!="chassis")return false;
            var ready=new bool[count];
            var xyz=new double[points*3];
            ready[0]=true;
            for(int k=0;k<chassis*3;k++)xyz[k]=BitConverter.ToSingle(bytes,At(vertices+k*4,4));
            // Groups are stored in parent-first order. Propagate the rebuilt
            // coordinates through each level, including paired seat grids.
            int end=chassis;
            for(int id=1;id<count;id++) {
                int g=groups+22*id,first=U16(g+6),parent=U16(g+14),owner=U16(g+12);
                Need(first==end&&U16(g+4)>0);
                end=first+U16(g+4);
                Need(end<=points);
                if(parent>=id||!ready[parent]||owner>=n||!FrontSupport(Name(Ptr(bones+80*owner+48,1))))continue;
                int p=groups+22*parent,start=U16(p+6),cell=U16(p+10);
                int last=start+U16(p+4),limitCell=cell+U16(p+8);
                Need(limitCell<=cells);
                for(int i=first;i<end;i++) {
                    int row=links+8*(i-chassis),index=U16(row);
                    Need(index>=cell&&index<limitCell);
                    double x=U16(row+2)/65535.0,y=U16(row+4)/65535.0,z=U16(row+6)/65535.0;
                    for(int j=0;j<8;j++) {
                        int src=U16(corners+32*index+2*j);
                        Need(src>=start&&src<last);
                        double weight=((j&4)==0?1-x:x)*((j&2)==0?1-y:y)*((j&1)==0?1-z:z);
                        for(int k=0;k<3;k++)xyz[3*i+k]+=weight*xyz[3*src+k];
                    }
                    for(int k=0;k<3;k++) {
                        double saved=BitConverter.ToSingle(bytes,At(vertices+12*i+4*k,4)),rebuilt=xyz[3*i+k];
                        Need(Math.Abs(saved)<100&&Math.Abs(rebuilt)<100);
                        // Same 0.12 mm allowance as compiler/08-seat-damage.js.
                        if(Math.Abs(rebuilt-saved)>.00012)return true;
                    }
                }
                ready[id]=true;
            }
            return false;
        }
        string Model(string stem) {
            int frag=Ptr(168,1), draw=Ptr(24,176);
            Need(frag==Ptr(Ptr(16,32)+24,1) && Name(frag)==stem && Name(Ptr(draw+168,1))==stem+".#ft");
            int skeleton=Ptr(draw+24,112),n=U16(skeleton+108);
            Need(n>0 && n<=8192);
            int bones=Ptr(skeleton+40,n*80), parents=Ptr(skeleton+64,n*2);
            Ptr(skeleton+48,n*64); Ptr(skeleton+56,n*64);
            var tree=new StringBuilder();
            var sizes=new int[n];
            for(int i=n-1;i>=0;i--){
                int p=bones+i*80, parent=U16(p+70),end=U16(p+78);
                Need(U16(parents+2*i)==parent && (i==0?parent==65535:parent<i));
                Need(U16(p+72)==i && U16(p+76)==i && end<=n && ++sizes[i]==end-i);
                if(i>0) {Need(end<=U16(bones+parent*80+78));sizes[parent]+=sizes[i];}
                tree.Append(Name(Ptr(p+48,1))).Append('\t').Append(parent).Append('\n');
            }
            int draws=0;
            for(int i=draw+80;i<draw+112;i+=8){
                if(U32(i)==0 && U32(i+4)==0) continue;
                int layer=Ptr(i,16), count=U16(layer+8);
                Need(count>0 && count<=1024 && count<=U16(layer+10));
                int table=Ptr(layer,8*count);
                for(int j=0;j<count;j++) {
                    int p=Ptr(table+j*8,64),groups=U16(p+16);
                    Need(groups>0 && groups<=U16(p+18) && groups==U16(p+54));
                    Ptr(p+8,8*groups); Ptr(p+32,2*groups);
                    draws+=groups;
                }
            }
            Need(draws>0);
            return tree.ToString();
        }
        void Metadata(string id,bool handling) {
            Need(U32(16)==0x50524430);
            if(handling) {
                uint key=GarageNames.Meta(id);
                int slot=14976+((key&128)!=0?528:0),original=14976+528;
                Need(limit==17840 && bytes[At(slot,1)]==(key&127) && U32(slot+16)==key);
                byte[] data=bytes.Skip(16).ToArray();
                byte[] copy=data.Skip(slot+16).Take(32).ToArray();
                data[slot]=128; Array.Clear(data,slot+16,32);
                Need(data[original]==128 && !data.Skip(original+16).Take(32).Any(c=>c!=0));
                data[original]=(byte)(0x831a21d5u&127);
                copy.CopyTo(data,original+16);
                BitConverter.GetBytes(0x831a21d5u).CopyTo(data,original+16);
                Need(GarageFile.Hash(data)=="b557fd1a32d332aa91acda45444fd41a4e16cbb54eba9a70c1bfd16eebdd0daa");
                return;
            }
            int count=U16(76);
            Need(count>0 && count<=4095);
            int dir=Ptr(56,count*16),matches=0;
            for(int i=dir;i<dir+16*count;i+=16){
                int size=(int)U32(i+4), at=Ptr(i+8,size);
                if(U32(i)!=0xf14244fd) continue;
                Need(size==192 && BitConverter.ToUInt64(bytes,At(at+8,8))==GarageNames.Model(id));
                matches++;
            }
            Need(matches==1);
        }
        internal static string Verify(string file,string id,byte[] raw){
            bool body=file.EndsWith(".zft",StringComparison.Ordinal);
            var reader=new GarageResource(raw,body);
            if(body)return reader.Model(file.Substring(0,file.Length-4));
            reader.Metadata(id,file.EndsWith("_handlinginfo.zmt",StringComparison.Ordinal));
            return null;
        }
    }
}
