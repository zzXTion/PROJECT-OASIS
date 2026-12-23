using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

namespace Workshop {
    // A package can supply at most one short clip. Never play an arbitrary
    // media container or deploy a package-supplied script in the launcher.
    internal static class GarageSound {
        internal const string Entry="bindings/engine.wav";
        internal const int MaxBytes=44+24000*2*12;
        internal const string Error="声浪录音与车包不匹配，请重新导出。";
        internal const string NeedsSession="自定义录音和运行观察需要已关联启动器并配有工坊 F4 菜单的独立车库。";
        internal static Func<string,bool> DirectReady=root=>false;
        static void Need(bool ok){GarageNames.Require(ok,Error);}
        internal static int Volume(Dictionary<string,object> doc,string key){
            object v;
            Need(doc.TryGetValue(key,out v)&&v is int&&(int)v>=1&&(int)v<=100);
            return (int)v;
        }
        internal static void Verify(byte[] bytes,string hash){
            VerifyFormat(bytes);
            Need(GarageFile.Hash(bytes)==hash);
        }
        internal static void VerifyFormat(byte[] bytes){
            Need(bytes!=null&&bytes.Length>=44+48000&&bytes.Length<=MaxBytes&&bytes.Length%2==0);
            // The writer emits canonical 44-byte RIFF PCM. Do not accept
            // metadata, extra chunks, truncated data, stereo or float formats.
            Need(Encoding.ASCII.GetString(bytes,0,4)=="RIFF"&&BitConverter.ToInt32(bytes,4)==bytes.Length-8&&
                Encoding.ASCII.GetString(bytes,8,8)=="WAVEfmt "&&BitConverter.ToInt32(bytes,16)==16&&
                BitConverter.ToUInt16(bytes,20)==1&&BitConverter.ToUInt16(bytes,22)==1&&
                BitConverter.ToInt32(bytes,24)==24000&&BitConverter.ToInt32(bytes,28)==48000&&
                BitConverter.ToUInt16(bytes,32)==2&&BitConverter.ToUInt16(bytes,34)==16&&
                Encoding.ASCII.GetString(bytes,36,4)=="data"&&BitConverter.ToInt32(bytes,40)==bytes.Length-44);
        }
        internal static void CheckProject(Dictionary<string,object> data,string stock,byte[] clip,int volume){
            object value;
            if(!data.TryGetValue("sound",out value)){Need(String.IsNullOrEmpty(stock)&&clip==null);return;}
            var sound=value as Dictionary<string,object>;
            Need(sound!=null);
            if(clip!=null){
                Need(sound.Count==4&&GarageFile.Get(sound,"kind")=="custom"&&Volume(sound,"volume")==volume&&
                    GarageFile.Get(sound,"pcm")==Convert.ToBase64String(clip,44,clip.Length-44));
            }else Need(sound.Count==2&&!String.IsNullOrEmpty(stock)&&GarageFile.Get(sound,"kind")=="stock"&&
                GarageFile.Get(sound,"id")==stock);
        }
        internal static Dictionary<ulong,Tuple<byte[],int>> Clips(string runner,string home){
            var store=new GarageStorage(runner,home);
            var clips=new Dictionary<ulong,Tuple<byte[],int>>();
            foreach(var car in store.Book.Cars.Where(c=>c.Enabled&&c.Current.SoundHash!=null)){
                var v=car.Current;
                var data=GaragePackage.ReadSound(store.Archive(v.Sha),v.SoundHash);
                clips.Add(GarageNames.Model(car.Id),Tuple.Create(data,v.SoundVolume));
            }
            return clips;
        }
    }
}
