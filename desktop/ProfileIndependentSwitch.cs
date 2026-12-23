using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace Workshop {
    internal static partial class Profile {
        internal static partial class Independent {
            const string SwitchJournal=@"WorkshopVehicles\independent-switch.json";
            sealed class SwitchRecord {
                public string Nonce{get;set;}
                public string Previous{get;set;}
                public string Next{get;set;}
                public bool WasActive{get;set;}
            }
            static string NextDir(string root,string nonce){return Place(root,Location+"-next-"+nonce);}
            static string BackupDir(string root,string nonce){return Place(root,Location+"-previous-"+nonce);}
            // Retain one verified predecessor. Only remove untouched files
            // listed in a complete receipt. Foreign files or links stay put.
            static void Retire(string root,string folder,string digest){
                try{
                    var parent=Path.GetFullPath(Place(root,"WorkshopVehicles"));
                    if(!Same.Equals(Path.GetDirectoryName(Path.GetFullPath(folder)),parent)||
                        !Regex.IsMatch(Path.GetFileName(folder),@"\Aindependent-v1-(next|previous)-[0-9a-f]{32}\z")||
                        !Directory.Exists(folder)||Token(folder)!=digest||File.Exists(Place(root,SwitchJournal))||
                        File.Exists(Place(folder,"pending"))||File.Exists(Place(folder,"enabled")))return;
                    var g=Read(folder,digest);
                    Sources(folder,g);
                    var files=new Dictionary<string,string>(Same);
                    foreach(var f in Stored(g)){
                        if(f.After!=null)files.Add(Source(folder,f,true),f.After);
                        if(f.Before!=null)files.Add(Source(folder,f,false),f.Before);
                    }
                    files.Add(Place(folder,"group.json"),digest);
                    files.Add(Place(folder,"receipt"),GarageFile.Hash(Utf8.GetBytes(digest)));
                    var dirs=new List<string>{folder};
                    for(int i=0;i<dirs.Count;i++){
                        GarageFile.Safe(dirs[i]);
                        foreach(var path in Directory.EnumerateFileSystemEntries(dirs[i])){
                            GarageFile.Safe(path);
                            if(Directory.Exists(path))dirs.Add(path);
                            else if(!files.ContainsKey(path))return;
                        }
                    }
                    if(dirs.Any(d=>!files.Keys.Any(f=>f.StartsWith(d+"\\",StringComparison.OrdinalIgnoreCase))))return;
                    foreach(var item in files){
                        if(Hash(item.Key)!=item.Value)return;
                        File.Delete(item.Key);
                    }
                    dirs.Reverse();
                    foreach(var d in dirs){GarageFile.Safe(d);Directory.Delete(d,false);}
                }catch(IOException){}catch(InvalidOperationException){}catch(UnauthorizedAccessException){}
            }
            static void Remember(string root,SwitchRecord rec){
                if(rec.Previous==null)return;
                try{
                    string file=Place(root,@"WorkshopVehicles\independent-previous.txt");
                    string prior=File.Exists(file)?GarageFile.Read(file,128):"";
                    if(prior!=""&&!Regex.IsMatch(prior,@"\A[0-9a-f]{32} [0-9a-f]{64}\z"))return;
                    GarageFile.Save(file,rec.Nonce+" "+rec.Previous);
                    if(prior!=""&&!prior.StartsWith(rec.Nonce,StringComparison.Ordinal))
                        Retire(root,BackupDir(root,prior.Substring(0,32)),prior.Substring(33));
                }catch(IOException){}catch(InvalidOperationException){}catch(UnauthorizedAccessException){}
            }
            static void MoveGroup(string root,string from,string to,string digest){
                string parent=Path.GetFullPath(Place(root,"WorkshopVehicles"));
                GarageFile.Safe(from);GarageFile.Safe(to);
                Require(Same.Equals(Path.GetDirectoryName(Path.GetFullPath(from)),parent)&&
                    Same.Equals(Path.GetDirectoryName(Path.GetFullPath(to)),parent)&&
                    !Directory.Exists(to)&&!File.Exists(to)&&Token(from)==digest&&
                    !File.Exists(Place(from,"pending"))&&!File.Exists(Place(from,"enabled")),Changed);
                Require(!GarageBusy(root),Vice.Close);
                Directory.Move(from,to);
            }
            // Nested journals serve different purposes. 'pending' protects
            // file publication inside one generation. This journal protects
            // the switch between two groups, including the rename window.
            static void RecoverSwitch(string root){
                string journal=Place(root,SwitchJournal);
                if(!File.Exists(journal))return;
                Require(!GarageBusy(root),Vice.Close);
                var rec=GarageFile.Json.Deserialize<SwitchRecord>(GarageFile.Read(journal,1024));
                Require(rec!=null&&Regex.IsMatch(rec.Nonce??"",@"\A[0-9a-f]{32}\z")&&
                    Digest(rec.Next)&&(rec.Previous==null?!rec.WasActive:Digest(rec.Previous))&&rec.Previous!=rec.Next,Changed);
                string dir=Store(root),prior=BackupDir(root,rec.Nonce),next=NextDir(root,rec.Nonce);
                if(Directory.Exists(dir)){
                    var current=Load(root);
                    Recover(root,current);
                    string marker=Token(dir);
                    Require(marker==rec.Previous||marker==rec.Next,Changed);
                    if(marker==rec.Next){
                        if(Enabled(root)){
                            CheckInventory(root,current,true);
                            File.Delete(journal);
                            Remember(root,rec);return;
                        }
                        MoveGroup(root,dir,next,rec.Next);
                    }
                }
                if(rec.Previous!=null){
                    if(!Directory.Exists(dir))MoveGroup(root,prior,dir,rec.Previous);
                    Require(Token(dir)==rec.Previous&&!Directory.Exists(prior),Changed);
                    if(rec.WasActive)Set(root,Load(root),true);
                    else Require(!Enabled(root),Changed);
                }
                File.Delete(journal);
            }
            static void Switch(InstallPlan p,string nonce,string digest){
                var root=p.Root;
                var dir=Store(root);
                var next=NextDir(root,nonce);
                var journal=Place(root,SwitchJournal);
                Require(!File.Exists(journal)&&!GarageBusy(root),Vice.Close);
                Require((p.Receipt==null?!Directory.Exists(dir):Token(dir)==p.Receipt&&p.Active==Enabled(root))&&
                    Token(next)==digest,Stale);
                if(digest==p.Receipt){
                    Set(root,p.Old,true);
                    Retire(root,next,digest);
                    return;
                }
                var rec=new SwitchRecord{Nonce=nonce,Previous=p.Receipt,Next=digest,WasActive=p.Active};
                GarageFile.Save(journal,GarageFile.Json.Serialize(rec));
                try{
                    if(p.Active)Set(root,p.Old,false);
                    var g=Read(next,digest);
                    CheckInventory(root,g,false);Conflicts(root,g);
                    if(p.Old!=null)MoveGroup(root,dir,BackupDir(root,nonce),p.Receipt);
                    MoveGroup(root,next,dir,digest);
                    Set(root,g,true);
                    File.Delete(journal);
                    Remember(root,rec);
                }catch{
                    if(!GarageBusy(root)&&File.Exists(journal))RecoverSwitch(root);
                    throw;
                }
            }
        }
    }
}
