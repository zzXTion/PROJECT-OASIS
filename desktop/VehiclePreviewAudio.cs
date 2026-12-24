using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Text;
using System.Threading.Tasks;

namespace Workshop {
    internal static partial class Profile {
        internal static class VehiclePreviewAudio {
            // Only the explicitly requested optional codec is downloaded. Game data
            // is read locally, checked against the exact build and kept in memory.
            const string Package="https://files.pythonhosted.org/packages/2c/c6/fa760e12a2483469e2bf5058c5faff664acf66cadb4df2ad6205b016a73d/imageio_ffmpeg-0.6.0-py3-none-win_amd64.whl";
            const string PackageSha="02fa47c83703c37df6bfe4896aab339013f62bf02c5ebf2dce6da56af04ffc0a";
            const string ExeSha="2ce797a0f88d7f067180338fb227f7b1928ea727bd9a4d7a1d022f7c52af71a3";
            const int ExeBytes=87638016,PackageBytes=31246824;
            static readonly object Gate=new object();
            static string Cache(string home){return Path.Combine(home,"PreviewAudio","ffmpeg-7.1");}
            static string BadCodec {get{return LocalText("预听解码器校验失败，已停止。","Preview decoder verification failed.");}}
            static string BadBank {get{return LocalText("无法核对游戏中的车辆音效，请检查 1.0.2.1 的 audio.rpf。","Could not verify vehicle sounds in audio.rpf for game version 1.0.2.1.");}}
            static string Failure {get{return LocalText("无法解码本地车辆音效。","Could not decode this local vehicle sound.");}}
            static FileStream OpenDecoder(string home){
                foreach(var dir in new[]{Cache(home),AppDomain.CurrentDomain.BaseDirectory}){
                    string file=Path.Combine(dir,"ffmpeg.exe");
                    if(!File.Exists(file))continue;
                    GarageFile.Safe(file);
                    var f=File.OpenRead(file);
                    try{
                        if(f.Length==ExeBytes && Vice.SingleFile(f) && GarageFile.Hash(f)==ExeSha)return f;
                    }catch{f.Dispose();throw;}
                    f.Dispose();
                }
                return null;
            }
            static void Extract(ZipArchive archive,string name,string file,int size){
                var item=archive.GetEntry(name);
                Require(item!=null && item.Length>0 && item.Length<=size,BadCodec);
                using(var src=item.Open())
                using(var dest=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                    src.CopyTo(dest);
                    Require(dest.Length==item.Length,BadCodec);
                }
            }
            internal static void Install(string home,byte[] package){
                Require(package.Length==PackageBytes && GarageFile.Hash(package)==PackageSha,BadCodec);
                var dir=Cache(home);
                GarageFile.Safe(dir);
                Require(!Directory.Exists(dir)&&!File.Exists(dir),BadCodec);
                string stage=dir+"-"+Guid.NewGuid().ToString("N");
                GarageFile.Make(stage);
                string exe=Path.Combine(stage,"ffmpeg.exe"),license=Path.Combine(stage,"imageio-LICENSE.txt"),info=Path.Combine(stage,"FFmpeg-NOTICE.txt");
                try{
                    using(var zip=new ZipArchive(new MemoryStream(package,false),ZipArchiveMode.Read)){
                        Extract(zip,"imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe",exe,ExeBytes);
                        Extract(zip,"imageio_ffmpeg-0.6.0.dist-info/LICENSE",license,8192);
                    }
                    Require(GarageFile.HashFile(exe)==ExeSha,BadCodec);
                    GarageFile.Save(info,"FFmpeg 7.1 Essentials, Gyan.dev. Copyright (c) 2000-2024 the FFmpeg developers.\r\nGNU GPL v3 or later. No warranty. https://www.gnu.org/licenses/gpl-3.0.txt\r\nhttps://www.gyan.dev/ffmpeg/builds/\r\nhttps://ffmpeg.org/releases/ffmpeg-7.1.tar.xz\r\nDownloaded from PyPI imageio-ffmpeg 0.6.0 (Windows x64).\r\n"+Package);
                    GarageFile.Safe(dir);GarageFile.Safe(stage);
                    Directory.Move(stage,dir);
                }finally{
                    if(Directory.Exists(stage)){
                        foreach(string f in new[]{exe,license,info}){GarageFile.Safe(f);if(File.Exists(f))File.Delete(f);}
                        GarageFile.Safe(stage);Directory.Delete(stage,false);
                    }
                }
            }
            internal static object Prepare(string home,bool confirm){
                Require(confirm,LocalText("请先确认下载预听解码器。","Confirm the preview decoder download first."));
                lock(Gate){
                    using(var current=OpenDecoder(home))if(current!=null)return new{ready=true};
                    if((int)ServicePointManager.SecurityProtocol!=0 && (ServicePointManager.SecurityProtocol&SecurityProtocolType.Tls12)==0)
                        ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
                    var req=WebRequest.CreateHttp(Package);
                    req.AllowAutoRedirect=false;req.UseDefaultCredentials=false;
                    req.Timeout=45000;req.ReadWriteTimeout=45000;
                    using(var res=(HttpWebResponse)req.GetResponse()){
                        Require(res.StatusCode==HttpStatusCode.OK && (res.ContentLength<0||res.ContentLength==PackageBytes),BadCodec);
                        using(var input=new BinaryReader(res.GetResponseStream()))Install(home,input.ReadBytes(PackageBytes+1));
                    }
                    using(var verified=OpenDecoder(home))Require(verified!=null,BadCodec);
                    return new{ready=true};
                }
            }

            sealed class Bank {
                internal readonly long Offset;
                internal readonly int Size;
                internal readonly string Sha;
                internal readonly int[] Waves;
                internal readonly bool Electric;
                internal Bank(long offset,int size,string digest,int run,int idle,int start,bool electric){
                    Offset=offset;Size=size;Sha=digest;Waves=new[]{run,idle,start};Electric=electric;
                }
            }
            // Public metadata only. Entries are limited to unambiguous native
            // engine banks matched to the REL wave IDs for this build. No music,
            // streamed tables or user-provided addresses are accepted.
            static readonly Dictionary<string,Bank> Banks=new Dictionary<string,Bank>(StringComparer.Ordinal);
            static void Add(string names,long offset,int length,string digest,int run,int idle,int start,bool electric=false){
                var bank=new Bank(offset,length,digest,run,idle,start,electric);
                foreach(string id in names.Split(' '))Banks.Add(id,bank);
            }
            static VehiclePreviewAudio(){
                Add("akane blista2 greta",28416172032L,583680,"f27b704dc05d326004cf001936dce94c684d244c1f90c9f95b520f8f7b8c63d2",0x1fdbd29e,0x2ec8985,0x45291e0);
                Add("bobcatxl chino emperor hermes impaler6",28417642496L,624640,"694ab7f9f5daee5828f3401d148a79093524ab46e2b7704a3772095a9c59d446",0x18b19f45,0x193ee93,0x45291e0);
                Add("coquette2 phoenix",28419362816L,755712,"1401d709d6d60d8cc9576ef74ff7a49484663e1cd221c9db3a0b46068f98dd63",0x6a2e398,0x4b5b4e6,0x0);
                Add("intruder vectre vigero3",28421505024L,733184,"c5ec59bf5cd9a1b617bbf09791d529887a779bbd818e8d76c5cce9b5bc5299bc",0xff97674,0xbf58357,0x45291e0);
                Add("deviant hustler ruiner swamp vamos",28423127040L,667648,"eed55d8eb0c8ce8dd3a420f5c6741b8886b2b96c2cf3a67af5a19d895478b89c",0xa3f702e,0x4b5b4e6,0x45291e0);
                Add("grouse",28424781824L,677888,"c03a0b434ec7ebf14bc80fbea4e62cce5b09f127962c26186e2f1f1c0f54b68f",0x1447be36,0x2ec8985,0x45291e0);
                Add("asterope2 bogan chavosxs lowline meritlx minivan tailgater2 vivanite willard",28426641408L,638976,"a0578576109549af40e250e055f6bd50f8200b475b77429cd73e986cd4496801",0x1361921d,0x2ec8985,0x45291e0);
                Add("journey",28428656640L,378880,"87c85101702a1c97536e674b1a318fd9f7a271c2ff1723ee74c0ff92a581f739",0xfff16e4,0x1999bb0c,0x0);
                Add("sultan",28429037568L,450560,"b3e1f70695de35e4fda7921fd20754531313592f9222fa8eb2fb157b619d7ef0",0x1f7402aa,0x139d2ae6,0x0);
                Add("penumbraff",28430344192L,727040,"748f84445d3863c05fd9c67a37cbd79c6290ffd1c118b4f1d4c800ba6a9ee1c8",0xff97674,0x139d2ae6,0x0);
                Add("futo sugoi",28432502784L,489472,"1cab05ec335a71590b3427c812f03568ac2146745ad68df881b060a30d852d72",0xe0d848,0xae5cff7,0x45291e0);
                Add("cypher elegy default_car",28435582976L,522240,"5c88a3baf708e98b776e3598fdca35c1c84e29b53becfd30d5f2e80eb9421528",0x1a84c7eb,0x2ec8985,0x45291e0);
                Add("zion2",28437032960L,487424,"24b8d90e6efcfbeb97a5bd691c0164e5ac828ea54d04bb14782c237d08b3208f",0x88c2058,0xbf58357,0x45291e0);
                Add("bison4 bison900 reclaimer walton",28438421504L,432128,"44887a5392216f27ef8136daff3171ab1a01a557841f4d6ac871904bdeadaf42",0x1361921d,0xbf58357,0x45291e0);
                Add("astron comet7 growler",28439724032L,468992,"7b132e315d97e67c3c2aa58763133644d243db1c0decbb47757aa3f8598fdbdc",0xd963188,0xbf58357,0x45291e0);
                Add("carbonizzare",28441272320L,530432,"7cc4b37df919b1c5874ace4fb96522e71ef1ebdb684ee1c87b6e36ed5ef61f60",0x16562213,0x1999bb0c,0x0);
                Add("emerus infernus2",28443340800L,579584,"5dfc60178ac9232d4dd236bec623fe31e912f73c65c56d45b55bfbba3e9cb51c",0x8321c7c,0x1999bb0c,0x0);
                Add("fr36 penumbra",28445429760L,704512,"37b2451889cd1659682bc2d9d044719956d3e0a71efa05c80d023023a399da59",0x72ac35,0x2ec8985,0x45291e0);
                Add("vstr",28446941184L,684032,"bc23f8378dabe01a687b5b98971d8442ea121535ec947c6b647db5769b59171f",0x7e23b23,0x2ec8985,0x45291e0);
                Add("coquette",28448387072L,626688,"e839217d001dab5152691a7b3932e6d3e9c7a927d38d11e0f33f2c01e22b7359",0x1361921d,0xbf58357,0x0);
                Add("banshee",28450955264L,548864,"5bd6bfa6d6b664e98279c166fc7d01156ae12997acb5711166e9d44d2f907911",0x45cd25d,0x2ec8985,0x0);
                Add("dubsta",28452728832L,532480,"ed05992de45233481ab3dec0211d14d6bb2e3d100eb7ff30e6a7acd28e2b4404",0x1a84c7eb,0x2ec8985,0x45291e0);
                Add("jugular",28456087552L,446464,"2902e65c69c20bd15fb9ff2c653d589d0133609621f197ebace410337ba22a19",0x1f7402aa,0x179ddcaa,0x0);
                Add("jubilee schafter3 windsor2",28457353216L,708608,"ea7cb9d81fa9fde42bb931e40b020f383cc08eeced765a86b19454d2641ff234",0x3dc16f7,0x2ec8985,0x45291e0);
                Add("double fcr",28458926080L,557056,"31c807db6877f2b2fe14d0fc64c161b60246108e77ab56cbcd5ccdb70a967e07",0x156c8161,0x193ee93,0x45291e0);
                Add("alvinov1",28460920832L,583680,"77a73a2c5f29565c2034d9ea962faf787c35d8ba54c2a9f65b04011f124e077a",0xc4aeb77,0x2ec8985,0x45291e0);
                Add("carbonrs lectro sfb1000",28463087616L,409600,"5a167278af26c3b0a16c15049e7e82064d38cdc82d2c4d2b842148df70a57dfc",0x6cf241f,0x1e1e27a8,0x45291e0);
                Add("aphid esskey zombieb",28464541696L,382976,"1fa5dba8aa06dc43e23b845f2fb6347614b08a486a1242c5afb46b4542952494",0x1a84c7eb,0x193ee93,0x0);
                Add("avarus sovereign107",28466118656L,475136,"309c51081a7e74c3d7af8c4deb10769397cd4b7351631002d2fe451973ad1c18",0x1237b3ae,0x2183f1,0x0);
                Add("nightblade2",28467281920L,704512,"a8c1d7a806e214baf1912153785c86bf85aef53ac0f327ecbc258a93881c1072",0xc4aeb77,0xbf58357,0x0);
                Add("sanchez",28469104640L,524288,"fc7aa936d5066eada71221836fdfa0569e87b6dbed9aa248551d3f3d934558bf",0x12cfb886,0x139d2ae6,0x0);
                Add("nimbe",28470603776L,589824,"2ff36a99041ec765ce72176a9d450ba1ac0444fa50947b0d939f5a5b71223c4d",0x1237b3ae,0x2ec8985,0x45291e0);
                Add("ragno",28472102912L,350208,"01a7ff93380929801f451d1d725a33fb7d045627c7a20914f94938943545eacc",0xff97674,0xbf58357,0x45291e0);
                Add("boxville coach firetruk2 hauler taco tiptruck",28473335808L,479232,"c3475a305d3bf77ae2b4319df14bc7ef8f756507d8bc6acc55bb4467ed0f41cf",0xc4aeb77,0x2ec8985,0x45291e0);
                Add("shifter shuttle spritz",28473978880L,456704,"0a3d7915cc055144af4b920b0120534c7be8efc68741655c412cf46d87e282ff",0xff97674,0x2ec8985,0x45291e0);
                Add("biff packer rubble",28474585088L,858112,"566732152050e3047cd3f3f906467a340b2a4c2678771d35ec19e97c8f62c66a",0xe0d848,0x2ec8985,0x45291e0);
                Add("lasso",28475445248L,452608,"3f63fd4fddb617bd94f632fc252d1c7c93f6bc2dbd92df96a58ef715b5ba2341",0xcb05dd3,0x193ee93,0x0);
                Add("airbus bulldozer bus2 bus2_dmg bus2_frag crane phantom3",28476649472L,813056,"a7395754809be075dbe0fc1eb2eae16d559be50ac2f180ea8297bfd26909a00c",0x7e23b23,0xbf58357,0x45291e0);
                Add("bombora dinghy skivvy",28477464576L,499712,"c0850f43c6255c357b7ee5edee8438a9eafb899ccdd94f8577e327e5428b8f07",0xfff16e4,0x1999bb0c,0x0);
                Add("airgator buccaneer devanity manana marshall reclaimerclassic stallion stanier55 transgressor wastelander wymankitcar",28478283776L,724992,"bf55f68021fcea1516473a9876481f85b19cf63773fd4f213d0e804c3d4f81e2",0x6e6c3b,0x4b5b4e6,0x45291e0);
                Add("bandito dominatorclassic mambagt riataclassic sungrazer youga2",28480024576L,757760,"164adc9c186d6c846f732818ae0d7d7b7b4523d5badee784b8f68a7887028009",0x7e23b23,0x2183f1,0x45291e0);
                Add("bfinjection4 dominatorbuggy",28482170880L,602112,"737da483ac0503abf141c2c09e4a9f1ff38b1f0dd60f545426922dd3f36564d7",0x6e6c3b,0xbf58357,0x45291e0);
                Add("ambulance burrito moocher parkland rancher rentalbus rumpo",28483653632L,569344,"5be2286d9c7fc8f85c36aeb7c25cdcc291f9b4379dc9db769884a671fb90b432",0x1f3fec66,0x2ec8985,0x45291e0);
                Add("cavalcade3 crawler dorado ganado granger granger3600lx kamacho montagnexl rebel woodland",28485046272L,614400,"e17d2b1669e4a0dcf4655b3f7afd4329216417bccbbe8e1638d67f4f394be44c",0xc4aeb77,0x2183f1,0x45291e0);
                Add("declasse500 slamvan",28486647808L,595968,"c31d109fc48d7d4af6e9d71e0aa54cdbfa9eef983394346cded16677fdd9a694",0xefac954,0x2ec8985,0x45291e0);
                Add("gauntlet5 picador tulip tulip2 yosemite",28488110080L,673792,"759b18e32cd50535dac78bc50644c322f70cbf5cc52076e978a29a0d40290f52",0x12cfb886,0xbf58357,0x45291e0);
                Add("squalo tao",28489994240L,587776,"c7bc05c9b3f37faddd2fcd6cb0ee811099f38acaf6205d73e9a4eb50a95f3553",0x1237b3ae,0xbf58357,0x45291e0);
                Add("cretacean flatdeck pontoon",28490702848L,724992,"df9ee189a2de1ac9ea63ffba44c35c547849dbcc7cfa270ff3b1f4e072686ab5",0x12cfb886,0x2ec8985,0x45291e0);
                Add("calder dibnah fortune seaenchantress shasa torlan yakuruna",28492300288L,831488,"d9883d71c529a880b0a694af17742ae8c00c0fc2adc9f32337c3d8ec4875d7b6",0x587b667,0x4b5b4e6,0x45291e0);
                Add("coastguard lurepredator nepa rhode seacab",28493377536L,569344,"49767c9fd18136e1e1bb6b2b7d5ed81871085bd2358217dfb13c5b340754ae65",0x7e23b23,0xbf58357,0x45291e0);
                Add("coquette4 furia italirsx",28495101952L,741376,"c8049c4df476aa2ae984fbf12cdb8dc81a3c298d612e6f4e9bb63ba2fd5702a7",0x6d1e42a,0x0,0x45291e0);
                Add("cheetah2",28496912384L,704512,"635db8da9c3f5f743130e043ad2bbd84cca8fed95bb65e3683c76d2f8fc296b2",0xefac954,0x2ec8985,0x45291e0);
                Add("arcturus impaler5 montagnepu primo stanier stanierg2 yosemite1500",28498538496L,944128,"99badff2c3f7c3996dd3e6636a6780658849f972a0becce1338ba192e41660de",0x1fdbd29e,0x2ec8985,0x45291e0);
                Add("furrowtc2350 telehandler tractor2",28500467712L,448512,"fbcc73451d3ddb9928ac456692c791a92ca394fd46bdf545541a498c92aba391",0x6e6c3b,0xbf58357,0x45291e0);
                Add("rhino",28500918272L,724992,"912196277aa94d906827c71c2c3d48bbf88972468a9a458be0ce33251c076cc2",0x12cfb886,0x2183f1,0x45291e0);
                Add("bison1800 bison3800 brigade caracara4x4 hellion",28501647360L,569344,"651a23ae8c67ce2cdacc161a3724f9b12fd49d202b91461b07496fdce673cca5",0xefac954,0x193ee93,0x45291e0);
                Add("azure seashark",28502220800L,460800,"1ab2015809d570b5b57bc63d2ff01d06a70d2733ccf13e3850fab96e186453c9",0xa920083,0xbf58357,0x0);
                Add("buffalo6 contender dominator gauntlet4 pmp700",28502855680L,686080,"eb8174060e29c9bc7d2e03ca54b0d7c5dea50fb8adf30436301c2736a13be21a",0x1a84c7eb,0x2ec8985,0x45291e0);
                Add("buffalo dominator7 dominator9 reblagts",28504522752L,825344,"a0ea8061ae2d4471a39bf50292d4264fad9d4e21e6472486896f69e35adc378b",0x7e23b23,0x2ec8985,0x45291e0);
                Add("blade500 clarion speeder700gt",28506345472L,1196032,"5311f5e689b9fa7ab67eb4bf24315c942495daefe91511503415f529d632b128",0xaed7027,0xbf58357,0x45291e0);
                Add("speedo trotter yougaxl",28508708864L,815104,"fe6d64e2e8c9815fe79036927983b75f21aca2f59b350d6e961d6c0a78bd869a",0x12cfb886,0x2ec8985,0x45291e0);
                Add("sentinelclassic2",28509528064L,927744,"f6683b4136b81b65725c5c97fe7452ff5c47aa9ef39cce15a76208d3efd45b9f",0xefac954,0xbf58357,0x45291e0);
                Add("blast manchez verus",28511170560L,737280,"e30ae3c6cc908360b1b35a087fd071a42feabb1a54e30fefb0a7e9f0723aaa4b",0xa920083,0x193ee93,0x45291e0);
                Add("outlaw sedna",28512768000L,606208,"ddccc52696b5ab58638b91ab8cb7d5ec0346d76a3763653fc613761d66d8315e",0x1237b3ae,0xbf58357,0x45291e0);
                Add("thrax vitello",28515258368L,745472,"082c077755edfd87ff55f208908d4de0dc7859ddbca4e6df27853366178c1afa",0x7e23b23,0x2ec8985,0x45291e0);
                Add("cometretro",28516855808L,718848,"e70a596e8357e1ea6b5eb79deb1261165488cb7ca8e22dc005e89a0a97821ded",0xefac954,0x2ec8985,0x45291e0);
                Add("airtug ambulance2 apc benson digger dump forklift ridgway riot ripley stockade",28518285312L,854016,"f04343047a48f7ae2ce8319792cc47411c29cc05b7b3a0202e7480288e674734",0x12cfb886,0x2183f1,0x45291e0);
                Add("iota mb210 mule patriot3",28519141376L,1001472,"b2595b4845bacb839a9bb7c439664b7c258961c39a8154991c9512847365b38e",0xa920083,0x2ec8985,0x45291e0);
                Add("blazer4 enduro",28520144896L,817152,"a9b70876789e9f8d30bc4f8555179032e64b7133afe734b4d4140441ab7786a7",0x7e23b23,0x193ee93,0x45291e0);
                Add("guardiantx2 sandking_4dr sandkingxt towtruck",28521889792L,706560,"dd3ced8ead0905c8aaf03d2d4647dfd49dec08115ecec4ad77df7eb79011b0d6",0x1f3869c7,0xbf58357,0x45291e0);
                Add("cliffhanger",28523003904L,593920,"0cf092fb248ca1f222914d6c4b73ac1e8d805daa8530b28b6bab336c3244da6c",0xc4aeb77,0xbf58357,0x0);
                Add("neon raiden caddy caddy2 golfcarthotrod mobilityscooter",28525756416L,241664,"6fc17e03361f65f3bd41a8ddce16d3fbfa04db81d8cc9d00c7fb72daa85dafb7",0x6bc9926,0x0,0x0,true);
                Add("schutzen",28526391296L,864256,"d1253706b5731d3fb1a7edfe33ad4d4b1e864f27684d263ad30422b15d264bbd",0x1b4dc17a,0x1e5c7f1,0x45291e0);
            }

            // ADAT mono format 0x76 and data 0x55. Wrap only the verified
            // XMA2 packets in the WAVEFORMATEX expected by the decoder.
            static byte[] Xma(byte[] bank,int id){
                int count=BitConverter.ToInt32(bank,8),end=BitConverter.ToInt32(bank,12);
                Require(BitConverter.ToUInt32(bank,0)==0x54414441 && BitConverter.ToUInt32(bank,4)==0xff210001 &&
                    count>0 && count<=64 && end<bank.Length,BadBank);
                int rows=20+6*count,pos=rows+4*count,format=-1,offset=-1,length=0;
                for(int i=0;i<count;i++){
                    uint row=BitConverter.ToUInt32(bank,rows+4*i);
                    for(int j=0;j<(row>>29);j++){
                        Require(pos<=end-8,BadBank);
                        ulong c=BitConverter.ToUInt64(bank,pos);pos+=8;
                        if((row&0x1fffffff)!=id)continue;
                        int p=(int)(c&0xfffffff),n=(int)((c>>28)&0xfffffff);
                        Require(p>=end && p<=bank.Length-n,BadBank);
                        if((c>>56)==0x76 && n==32)format=p;
                        if((c>>56)==0x55){offset=p;length=n;}
                    }
                }
                Require(pos==end && format>0 && offset>0 && length>0 && length<=262144 && length%2048==0 &&
                    BitConverter.ToUInt16(bank,format+8)==32000 && bank[format+28]==5 && bank[format+29]==1,BadBank);
                int samples=BitConverter.ToInt32(bank,format);
                Require(samples>0&&samples<=1152000,BadBank);
                var b=new byte[length+80];
                using(var w=new BinaryWriter(new MemoryStream(b,true))){
                    w.Write(0x46464952);w.Write(b.Length-8);w.Write(0x45564157);w.Write(0x20746d66);w.Write(52);
                    w.Write((short)0x166);w.Write((short)1);w.Write(32000);w.Write(8192);w.Write((short)2);
                    w.Write((short)16);w.Write((short)34);w.Write((short)1);w.Write(4);w.Write(samples);w.Write(2048);
                    w.Write(0);w.Write(samples);w.Write(0);w.Write(0);w.Write((byte)0);w.Write((byte)4);w.Write((ushort)(length/2048));
                    w.Write(0x61746164);w.Write(length);w.Write(bank,offset,length);
                }
                return b;
            }
            static byte[] Decode(string decoder,byte[] wave){
                const int cap=36*32000*2;
                var info=new ProcessStartInfo(decoder,
                    "-hide_banner -loglevel error -nostdin -protocol_whitelist pipe -f wav -i pipe:0 -vn -sn -dn -ac 1 -ar 32000 -f s16le pipe:1"){
                    UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden,
                    RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,
                    WorkingDirectory=Environment.SystemDirectory
                };
                info.EnvironmentVariables.Clear();
                info.EnvironmentVariables["SystemRoot"]=Environment.GetEnvironmentVariable("SystemRoot");
                info.EnvironmentVariables["PATH"]=Environment.SystemDirectory;
                byte[] pcm;
                using(var process=Process.Start(info)){
                    try{
                        process.BeginErrorReadLine();
                        var stdout=Task.Run(()=>new BinaryReader(process.StandardOutput.BaseStream).ReadBytes(cap+1));
                        var stdin=Task.Run(()=>{
                            using(var s=process.StandardInput.BaseStream)s.Write(wave,0,wave.Length);
                        });
                        Require(process.WaitForExit(10000)&&Task.WaitAll(new Task[]{stdin,stdout},2000)&&process.ExitCode==0,Failure);
                        pcm=stdout.Result;
                    }finally{
                        if(!process.HasExited)process.Kill();
                    }
                }
                Require(pcm.Length>512 && pcm.Length<=cap && pcm.Length%2==0,Failure);
                byte[] wav=new byte[44+pcm.Length];
                using(var w=new BinaryWriter(new MemoryStream(wav,true))){
                    w.Write(0x46464952);w.Write(wav.Length-8);w.Write(0x45564157);w.Write(0x20746d66);w.Write(16);
                    w.Write((short)1);w.Write((short)1);w.Write(32000);w.Write(64000);w.Write((short)2);w.Write((short)16);
                    w.Write(0x61746164);w.Write(pcm.Length);w.Write(pcm);
                }
                return wav;
            }
            internal static object Preview(string home,string id){
                var data=Resource(home,"data");
                Require(!String.IsNullOrEmpty(data),LocalText("请先在设置中保存匹配的游戏目录。","Save a matching game folder in Settings first."));
                return Read(home,Path.GetDirectoryName(data),id);
            }
            internal static object Read(string home,string game,string id){
                Bank bank;
                Require(Banks.TryGetValue(id,out bank),LocalText(
                    "暂时无法确认这款车的独立音效片段，仍可在游戏里使用所选声浪。",
                    "No verified preview clip for this vehicle. Its selected audio can still be used in game."));
                lock(Gate){
                    string file=Path.Combine(game,"audio.rpf");GarageFile.Safe(file);Require(File.Exists(file),BadBank);
                    byte[] bytes;
                    using(var fs=File.OpenRead(file)){
                        Require(Vice.ReadOnlyGameAsset(fs)&&fs.Length==28543454672L,BadBank);
                        fs.Position=bank.Offset;
                        using(var input=new BinaryReader(fs))bytes=input.ReadBytes(bank.Size);
                    }
                    Require(bytes.Length==bank.Size&&GarageFile.Hash(bytes)==bank.Sha,BadBank);
                    using(var decoder=OpenDecoder(home)){
                        Require(decoder!=null,"PREVIEW_DECODER_REQUIRED "+LocalText(
                            "预听本地音效需要可选的 FFmpeg 解码器。","Local sound previews require the optional FFmpeg decoder."));
                        var clips=new List<object>();
                        var labels=new[]{"run","idle","start"};
                        for(int i=0;i<bank.Waves.Length;i++){
                            if(bank.Waves[i]==0)continue;
                            byte[] w=Decode(decoder.Name,Xma(bytes,bank.Waves[i]));
                            clips.Add(new{role=labels[i],wav=Convert.ToBase64String(w),seconds=(w.Length-44)/64000.0});
                        }
                        return new{id,kind=bank.Electric?"electric":"engine",clips};
                    }
                }
            }
        }
    }
}
