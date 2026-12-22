using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace Workshop {
    internal static partial class Profile {
        internal static partial class Independent {
            // Keep the cache namespace stable across new receipts and group
            // toggles without exposing the path to the page.
            static string PreviewScope(string root){
                if(String.IsNullOrEmpty(root))return null;
                var canonical=Path.GetFullPath(root).TrimEnd('\\').ToUpperInvariant();
                return GarageFile.Hash(Utf8.GetBytes(canonical));
            }
            static Entry PreviewEntry(Group group,string id,bool high=false){
                Require(group!=null&&group.Cars.Any(c=>c.Id==id),Stale);
                string path=Stream+"addon/"+id+(high?"_hi.zft":"_mid.zft");
                return group.All.Single(f=>f.Path==path);
            }
            // The mid digest is also the existing editor-copy identity. Keep
            // it stable and give the detailed display mesh its own digest.
            static void PreviewKeys(Group group,string id,Dictionary<string,object> reply){
                var mid=PreviewEntry(group,id).After;
                var car=group.Cars.Single(c=>c.Id==id);
                var high=PreviewEntry(group,id,true).After;
                var paint=group.All.Single(f=>f.Path==Stream+"addon/"+Startup(car)[0]+".zmt");
                var art=group.All.SingleOrDefault(f=>f.Path==Textures+id+".vibadge");
                reply["previewKey"]=mid;
                reply["detailKey"]=high;
                reply["renderKey"]=GarageFile.Hash(Utf8.GetBytes(high+paint.After+(art==null?"":art.After)));
            }
            // Keep the original list and install contracts, including any
            // additional fields the installer returns. A failed cache lookup
            // after a successful commit must never turn it into a failed write.
            internal static object WithPreviewKeys(string root,object result,string installedId=null){
                try{
                    var json=GarageFile.Json;
                    var reply=(Dictionary<string,object>)json.DeserializeObject(json.Serialize(result));
                    var group=Load(root);
                    reply["scope"]=PreviewScope(root);
                    if(installedId!=null){
                        Require(Get(reply,"id")==installedId,Stale);
                        PreviewKeys(group,installedId,reply);
                    }else{
                        foreach(Dictionary<string,object> car in (object[])reply["cars"])
                            PreviewKeys(group,Get(car,"id"),car);
                    }
                    return reply;
                }catch(IOException){return result;}
                catch(InvalidOperationException){return result;}
                catch(UnauthorizedAccessException){return result;}
                catch(ArgumentException){return result;}
            }
            // Only the current receipt can nominate a model. The private
            // payload remains available when the group is switched off.
            internal static byte[] PreviewMaterial(string root,string id,string key,bool paint){
                Require(!String.IsNullOrEmpty(root)&&Digest(key),Stale);
                var g=Load(root);
                Require(PreviewEntry(g,id).After==key,Stale);
                var files=g.All.ToDictionary(f=>f.Path);
                var car=g.Cars.Single(c=>c.Id==id);
                if(paint){
                    var file=files[Stream+"addon/"+Startup(car)[0]+".zmt"];
                    var info=Small(Source(Store(root),file,true),1024*1024);
                    Require(GarageFile.Hash(info)==file.After,Changed);
                    return info;
                }
                foreach(var f in AssetsFor(Store(root),files,car)){
                    if(!f.Path.EndsWith(".dgtex",StringComparison.Ordinal))continue;
                    var rgb=Small(Source(Store(root),f,true),16777728);
                    Require(rgb.Length==16777728&&GarageFile.Hash(rgb)==f.After,Changed);
                    if(BitConverter.ToUInt32(rgb,28)==0x2000e9u)return rgb;
                }
                return null;
            }
            internal static byte[] PreviewBytes(string root,string id,string key,string detailKey=null){
                Require(!String.IsNullOrEmpty(root)&&Digest(key),Stale);
                var g=Load(root);
                var entry=PreviewEntry(g,id);
                Require(entry.After==key,Stale);
                if(!String.IsNullOrEmpty(detailKey)){
                    entry=PreviewEntry(g,id,true);
                    Require(Digest(detailKey)&&entry.After==detailKey,Stale);
                }
                var data=Small(Source(Store(root),entry,true),192*1024*1024);
                Require(GarageFile.Hash(data)==entry.After,Changed);
                GarageResource.Verify(Path.GetFileName(entry.Path),id,data);
                return data;
            }
        }
    }
}
