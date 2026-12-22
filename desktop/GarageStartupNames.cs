using System;
using System.Collections.Generic;

namespace Workshop {
    // VISE requires a flat file in addon/. The two secondary dictionaries are
    // also addressed as <model>/vehicleinfostr and <model>/hullinfo. Resolve
    // their numeric game resource IDs to short, valid PSIN bundle names.
    internal static class GarageStartupNames {
        const string Alphabet="0123456789abcdefghijklmnopqrstuvwxyz";
        const int Triples=36*36*36;
        static readonly Dictionary<uint,string> Cache=new Dictionary<uint,string>();
        static readonly Dictionary<uint,int> Prefix=new Dictionary<uint,int>(Triples);
        static uint Step(uint value,char c){
            unchecked{value=(value+c)*1025u;return value^(value>>6);}
        }
        static uint Prior(uint value,char c){
            unchecked{
                value^=value>>6;value^=value>>12;value^=value>>24;
                return value*(1u-1024u+1048576u-1073741824u)-c;
            }
        }
        static string Triple(int i){
            return new string(new[]{Alphabet[i/1296],Alphabet[i/36%36],Alphabet[i%36]});
        }
        static GarageStartupNames(){
            uint root=Step(Step(0,'v'),'s');
            for(int i=0;i<Triples;i++)
                Prefix[Step(Step(Step(root,Alphabet[i/1296]),Alphabet[i/36%36]),Alphabet[i%36])]=i;
        }
        internal static string Resolve(string path){
            uint target=GarageNames.Meta(path);
            lock(Cache){
                string name;
                if(Cache.TryGetValue(target,out name))return name;
                uint end;
                unchecked{
                    end=target*(1u-32768u+1073741824u);
                    end^=end>>11;end^=end>>22;
                    end*=0x38e38e39u;
                }
                foreach(char d in Alphabet){
                    uint last=Prior(end,d);
                    foreach(char c in Alphabet){
                        uint prev=Prior(last,c);
                        foreach(char b in Alphabet){
                            uint next=Prior(prev,b);
                            foreach(char a in Alphabet){
                                int i;
                                if(!Prefix.TryGetValue(Prior(next,a),out i))continue;
                                name="vs"+Triple(i)+a+b+c+d;
                                GarageNames.Require(GarageNames.Meta(name)==target,"部件启动名称与游戏资源编号不符。");
                                if(Cache.Count>=4096)Cache.Clear();
                                Cache.Add(target,name);
                                return name;
                            }
                        }
                    }
                }
                throw new InvalidOperationException("无法为 "+path+" 分配启动资源名，请更换车型代号。");
            }
        }
    }
}
