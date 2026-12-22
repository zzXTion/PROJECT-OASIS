using System;
using System.Collections.Generic;
using System.Globalization;

namespace Workshop {
    // Same single-clip format and pitch/gain curve as the editor. The editor
    // has already joined the loop ends. No codec or user code is loaded here.
    internal sealed class SoundClip {
        internal readonly short[] Samples;
        internal readonly double Gain;
        internal SoundClip(byte[] wave,int volume) {
            GarageSound.VerifyFormat(wave);
            if(volume<1 || volume>100)throw new InvalidOperationException(GarageSound.Error);
            Samples=new short[(wave.Length-44)/2];
            Buffer.BlockCopy(wave,44,Samples,0,wave.Length-44);
            Gain=volume/100.0;
        }
    }

    internal sealed class SoundSignal {
        readonly string prefix;
        readonly IDictionary<ulong,SoundClip> clips;
        long when;
        SoundClip selected;
        internal volatile bool Ready,RoadOnly,Fault;
        internal double Speed,Throttle;
        internal SoundSignal(string token,IDictionary<ulong,SoundClip> clips) {
            prefix="] ViceMenu: Lua VishvaEngine: VW1 "+token+" ";
            this.clips=clips;
        }
        internal void Read(string line,long now) {
            if(line.Length<14 || line[0]!='[' || line.IndexOf(prefix,13,StringComparison.Ordinal)!=13)return;
            string body=line.Substring(13+prefix.Length);
            selected=null;
            if(body=="ready"){Ready=true;RoadOnly=Fault=false;return;}
            if(body=="road"){RoadOnly=true;return;}
            Fault=body=="error";
            var fields=body.Split(' ');
            ulong id;
            int speed,gas;
            if(fields.Length!=3 || fields[0].Length!=16 ||
                !UInt64.TryParse(fields[0],NumberStyles.AllowHexSpecifier,CultureInfo.InvariantCulture,out id) ||
                !Int32.TryParse(fields[1],NumberStyles.None,CultureInfo.InvariantCulture,out speed) || speed>40000 ||
                !Int32.TryParse(fields[2],NumberStyles.None,CultureInfo.InvariantCulture,out gas) || gas>100 ||
                !clips.TryGetValue(id,out selected))return;
            Speed=speed*.01;
            Throttle=gas*.01;
            when=now;
            Ready=true;
        }
        internal SoundClip Active(long now) {
            // A pause, script reload, vanished car or stopped game must not
            // leave a free-running engine loop.
            if(now-when>350 || now<when)selected=null;
            return selected;
        }
    }

    internal sealed class SoundMixer {
        internal const int Frames=960; // 20 ms mono at 48 kHz
        static readonly double[] GearEnd={15.2,24.5,33,43,54,66,80,95};
        SoundClip live;
        int gear,hold;
        double cursor,smooth,rpm,load,rate,amplitude;
        internal bool Playing { get {return live!=null;} }
        internal double Pitch { get {return rate;} }
        static double Clamp(double x) {return Math.Min(1,Math.Max(0,x));}

        // Roma's road-speed estimator with hysteresis. Never equate the
        // synthesized rotation speed with the game's actual tachometer.
        void Drive(double speed,double throttle) {
            if(Math.Abs(speed-smooth)>15) {
                gear=0;
                while(gear+1<GearEnd.Length && speed>GearEnd[gear]*.83)gear++;
                smooth=speed;
                hold=25;
            }
            double delta=speed-smooth;
            smooth+=.18*delta;
            double demand=Math.Max(throttle,Clamp(delta*1.65));
            load+=(demand-load)*.22;
            if(hold>0)hold--;
            else if(gear+1<GearEnd.Length && speed>GearEnd[gear]*(.73+.23*load)){
                gear++;hold=24;
            }else if(gear>0 && speed<GearEnd[gear-1]*.54){
                gear--;hold=15;
            }
            double target=Math.Max(950+load*1650,7500*speed/GearEnd[gear]+load*250);
            rpm+=.2*(Math.Min(7500,target)-rpm);
        }
        internal void Render(short[] output,SoundClip clip,double speed,double throttle) {
            if(live==null) {
                if(clip==null){Array.Clear(output,0,output.Length);return;}
                live=clip;cursor=0;rpm=950;smooth=-20;load=0;rate=.65;amplitude=0;
            }
            bool stop=live!=clip;
            if(!stop)Drive(speed,throttle);
            double t=Clamp((rpm-950)/6550);
            double target=.65+1.15*t;
            double gain=stop?0:(.26+.54*t+.20*load)*live.Gain;
            var wave=live.Samples;
            for(int i=0;i<output.Length;i++) {
                double f=(i+1.0)/output.Length;
                int a=(int)cursor;
                int b=(a+1==wave.Length)?0:a+1;
                double value=wave[a]+(wave[b]-wave[a])*(cursor-a);
                output[i]=(short)Math.Round(value*(amplitude+(gain-amplitude)*f));
                cursor+=.5*(rate+(target-rate)*f);
                if(cursor>=wave.Length)cursor-=wave.Length;
            }
            amplitude=gain;rate=target;
            if(stop)live=null;
        }
    }
}
