// Compiled into the desktop assembly only by menu-upgrade-115.test.cjs.
// A launcher with version metadata is needed for the standard profile scan.
// The stub is never executed, nor are the game markers or any plugins.
#if MENU_LAUNCHER
[assembly: System.Reflection.AssemblyTitle("VODKA")]
[assembly: System.Reflection.AssemblyInformationalVersion("0.7.7")]
class MenuTestLauncher { static void Main(){} }
#else
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;

namespace Workshop {
    internal static partial class Profile {
        internal static partial class Independent {
            internal static class MenuUpgrade115 {
                static readonly string[] Indexes={Menu,Session};
                static string home,root;
                static string Live(string relative){return Place(root,relative);}
                static void Pass(bool ok,string note){
                    if(!ok)throw new Exception(note);
                    Console.WriteLine("PASS "+note);
                }
                static void Put(string file,string text){
                    GarageFile.Make(Path.GetDirectoryName(file));
                    GarageFile.Save(file,text);
                }
                static string Row(Car c){return c.Id+"\t"+c.Key+"\t"+c.DisplayName+"\n";}
                static Car Vehicle(string id,string name,bool paused=false){
                    return new Car{Id=id,Key=GarageNames.Model(id).ToString("x16"),DisplayName=name,Disabled=paused};
                }
                // Use the same registration lookup as Joint.CheckMenu. Only the
                // index is needed in the regular garage's file map.
                static void RegisterBase(string basis){
                    string key=GarageFile.Hash(Utf8.GetBytes(root.ToLowerInvariant())).Substring(0,20);
                    string file="VehicleForge/addons.tsv";
                    Put(Live(Legacy+file),basis);
                    var version=new GarageVersion{IsSet=true,Files=new Dictionary<string,string>{{file,Hash(Live(Legacy+file))}}};
                    var book=new GarageBook{Stream=Live("mods/stream"),Registration=version};
                    Put(Path.Combine(home,"Garage",key,"vehicles.json"),GarageFile.Json.Serialize(book));
                }
                // Use real manifests, hashes and enable/disable transactions.
                // Opaque model and table fixtures are never loaded by a game.
                static void Tables(Writer writer,Car[] cars,string basis){
                    var body=Utf8.GetBytes(String.Join(",",cars.Select(c=>c.Id)));
                    writer.Put(Handling,body);
                    foreach(string leaf in new[]{"vehiclecontent","vehiclehandling","vehicles_cars_coupe"})
                        writer.Put(Stream+leaf+".zmt",body);
                    foreach(string index in Indexes)
                        writer.Put(index,Utf8.GetBytes(basis+String.Concat(cars.Select(Row))),Utf8.GetBytes(basis));
                }
                static Group InstallFixture(Car[] cars,string basis){
                    var writer=new Writer{Dir=Store(root)};
                    foreach(var car in cars)foreach(var path in Private(car))writer.Put(path,Utf8.GetBytes(path));
                    Tables(writer,cars,basis);
                    var active=cars.Where(c=>!c.Disabled).ToArray();
                    Entry[] selected=null;
                    if(active.Length!=cars.Length){
                        var subset=new Writer{Dir=writer.Dir,Filtered=true};
                        foreach(var car in active)foreach(var path in Private(car))
                            subset.Files.Add(writer.Files.Single(f=>f.Path==path));
                        if(active.Length>0)Tables(subset,active,basis);
                        selected=subset.Files.ToArray();
                    }
                    writer.Finish(cars,selected);
                    var g=Load(root);
                    Set(root,g,true);
                    return g;
                }
                static void Start(string name,string basis){
                    root=Place(home,@"drives\"+name+".vi");
                    Put(Live("workshop-profile.json"),"{}");
                    if(basis!="")RegisterBase(basis);
                    Require(!GarageStream.IsDirect(root)&&MenuContents(home,root)==basis,"invalid regular fixture");
                    Sync();
                    Verify(basis,basis,"ordinary garage "+name);
                }
                static void Sync(){
                    Require(Same.Equals(SessionMenu(home,root),Live("WorkshopSession")),"session directory changed");
                }
                static void Verify(string basis,string expected,string note){
                    Pass(VerifiedMenus(root,basis)==expected&&Indexes.All(i=>File.ReadAllBytes(Live(i)).SequenceEqual(Utf8.GetBytes(expected))),note);
                }
                static void ResetIndexes(string basis){
                    foreach(string path in Indexes)Put(Live(path),basis);
                }
                static Dictionary<string,string> Inventory(){
                    return Directory.GetFiles(root,"*",SearchOption.AllDirectories).ToDictionary(p=>p,Hash);
                }
                static void Blocked(string note,bool locked=false,Action attempt=null){
                    var before=Inventory();
                    bool rejected=false;
                    try{if(attempt==null)Sync();else attempt();}
                    catch(InvalidOperationException){if(locked)throw;rejected=true;}
                    catch(IOException){if(!locked)throw;rejected=true;}
                    var after=Inventory();
                    Pass(rejected&&before.Count==after.Count&&before.All(p=>after.ContainsKey(p.Key)&&after[p.Key]==p.Value),note);
                }
                static void PrepareRunner(){
                    string dir=Path.GetDirectoryName(home),game=Place(dir,"game");
                    const string zipHash="267DC614118ADE7307A99246EAEE01C975920D6EBA5134F08EB2EFDDFF7BCE6D";
                    string zipPath=Place(dir,"vise.zip"),old=Place(dir,"prior.asi");
                    Require(Setup.Valid(zipPath,zipHash)&&Setup.Valid(old,Setup.PriorWorkshopMenu),"wrong menu fixtures");
                    Put(Place(game,Master),"inert");
                    Put(Place(game,"appxmanifest.xml"),"<Package><Identity Version=\"1.0.2.1\"/></Package>");
                    foreach(var pair in new Dictionary<string,long>{{"levels",76155065056L},{"packs",4798213264L},{"data",481544304L}}){
                        string path=Place(game,pair.Key+".rpf");
                        Require((File.GetAttributes(path)&FileAttributes.SparseFile)!=0,"sparse test files required");
                        using(var stream=File.OpenWrite(path))stream.SetLength(pair.Value);
                    }
                    Folder(root,"plugins");
                    using(var zip=ZipFile.OpenRead(zipPath)){
                        foreach(var name in new[]{"plugins/vise-vfs.asi","vise_core.dll","xinput1_4.dll","vise-bundle.json"})
                            zip.GetEntry("VISE-Runner-Bundle-0.9.0-windows-x64/"+name).ExtractToFile(Live(name));
                    }
                    Put(Live("vise.ini"),"[vise]");
                    Put(Live("vodka-portable.txt"),"");
                    foreach(string file in new[]{GarageLauncher.Name,GarageLauncher.Runtime})
                        File.Copy(Place(dir,"stub.exe"),Live(file));
                    Put(Live(Config),Json.Serialize(new{
                        paths=new{gameDir=game,larpExe=Live(GarageLauncher.Runtime),modsDir=Live("mods"),dataDir=Live("data"),cacheDir=Live("cache")},
                        launch=new{disableNativeMods=false}
                    }));
                    Folder(root,"data");Folder(root,"cache");
                    var d=Scan(game,root);
                    Require(d.ready&&d.isolated&&!d.directVise,d.warning);
                    Confirm(home,d);
                }
                static void ActualInstall(string expected){
                    PrepareRunner();
                    Setup.Install(home);
                    Verify("",expected,"Setup.Install fresh F4 with independent vehicles");
                    string old=Place(Path.GetDirectoryName(home),"prior.asi");
                    string menu=Live("mods/"+Vice.Menu),ini=Live("mods/"+Vice.SettingsFile),hook=Live("mods/"+Vice.Hook);
                    File.Copy(old,menu,true);
                    Put(ini,"[keys]\r\nopen=F8\r\n");
                    string settings=Hash(ini),hookHash=Hash(hook);
                    Put(Live(Session),"third-party index\n");
                    Blocked("conflicting index blocks upgrade before plugin replacement",false,()=>Setup.Install(home));
                    ResetIndexes("");
                    Setup.Install(home);
                    string backup=Directory.GetFiles(Live("WorkshopMenuBackup"),"*.bak").Single();
                    Pass(Setup.Valid(menu,Setup.MenuHash)&&Hash(backup)==Hash(old)&&Hash(ini)==settings&&Hash(hook)==hookHash,
                        "Setup.Install upgrades a pinned old plugin with exact backup and unchanged user settings");
                    Verify("",expected,"Setup.Install repairs and preserves both merged indexes");
                    File.Copy(old,menu,true);
                    using(File.OpenRead(Live(Menu)))using(File.OpenRead(Live(Session)))Setup.Install(home);
                    Verify("",expected,"upgrade leaves healthy locked indexes intact");
                    ResetIndexes("");
                    var plan=Plan(home,"vi_menu_new","New vehicle");
                    Require(plan.Active&&plan.Previous.Length==2,"plan forgot existing vehicles");
                    Verify("",expected,"adding a car recovers old empty indexes before planning");
                    ResetIndexes("");
                    Handle(home,"garage.independentDisable");
                    Verify("","","disable recovers before rolling back");
                    Handle(home,"garage.independentEnable");
                    Verify("",expected,"enable restores the same exact rows");
                }
                internal static void Run(string folder){
                    home=folder;
                    Joint.Bind(home);
                    var first=Vehicle("vi_menu_alpha","Alpha 甲");
                    var second=Vehicle("vi_menu_beta","Beta 乙");
                    string both=Row(first)+Row(second);
                    Start("independent","");
                    var g=InstallFixture(new[]{first,second},"");
                    // Installation preflight and post-install SessionMenu must
                    // leave already-correct indexes completely untouched.
                    using(File.OpenRead(Live(Menu)))using(File.OpenRead(Live(Session))){
                        Require(EnsureSessionMenus(root,MenuContents(home,root)),"preflight missed active group");
                        Sync();
                        Verify("",both,"healthy independent indexes stay intact");
                    }
                    ResetIndexes("");
                    Sync();
                    Verify("",both,"restore two empty indexes from the active generation");
                    bool full=File.Exists(Place(Path.GetDirectoryName(home),"stub.exe"));
                    if(full)ActualInstall(both);
                    Set(root,g,false);
                    Sync();
                    Verify("","","globally paused garage stays paused");
                    Set(root,g,true);
                    Verify("",both,"re-enable after repair");

                    string basis=Row(Vehicle("vi_regular","Existing"));
                    Start("mixed",basis);
                    if(full){
                        PrepareRunner();
                        Setup.Install(home);
                        Verify(basis,basis,"ordinary registration survives F4 installation without an independent group");
                    }
                    second.Disabled=true;
                    g=InstallFixture(new[]{first,second},basis);
                    string expected=basis+Row(first);
                    ResetIndexes(basis);
                    if(full){
                        File.Copy(Place(Path.GetDirectoryName(home),"prior.asi"),Live("mods/"+Vice.Menu),true);
                        Setup.Install(home);
                    }else Sync();
                    Verify(basis,expected,"restore nonempty base with selected vehicles only");
                    ResetIndexes(basis);
                    Around(root,false,()=>Joint.Change(root,()=>{
                        Require(!Enabled(root)&&VerifiedMenus(root,basis)==basis,"expected temporary regular registration");
                        return null;
                    }));
                    Verify(basis,expected,"regular garage write reattaches the selected vehicles after recovery");
                    ResetIndexes(basis);
                    Around(root,true,()=>{
                        Sync();
                        BeforeGameStart(root); // Invoke only the registration callback, never the launcher.
                        return null;
                    });
                    Verify(basis,expected,"pre-launch registration callback restores the selected rows");
                    foreach(string single in Indexes){
                        Put(Live(single),basis);
                        Sync();
                        Verify(basis,expected,"restore only "+single);
                    }
                    ResetIndexes(basis);
                    Put(Live(Session),"external edit\n");
                    Blocked("foreign second index preserves both files");
                    ResetIndexes(basis);
                    foreach(string journal in new[]{Live(SwitchJournal),Place(Store(root),"pending")}){
                        Put(journal,Token(Store(root)));
                        Blocked("pending transaction defers index repair "+Path.GetFileName(journal));
                        File.Delete(journal);
                    }
                    RegisterBase(basis+Row(Vehicle("vi_new_base","Changed")));
                    Blocked("new regular registration blocks stale independent rows");
                    RegisterBase(basis);
                    var altered=Live(Private(first).First());
                    byte[] saved=File.ReadAllBytes(altered);
                    Put(altered,"changed");
                    Blocked("damaged live model prevents recovery");
                    File.WriteAllBytes(altered,saved);
                    var payload=Source(Store(root),g.Files.Single(f=>f.Path==Menu),true);
                    Put(payload,"changed");
                    Blocked("damaged filtered source prevents recovery");
                    Put(payload,expected);
                    using(File.OpenRead(Live(Session)))Blocked("second replacement failure rolls back the first",true);
                    Sync();
                    Verify(basis,expected,"retry succeeds after the second index unlocks");
                    Set(root,g,false);
                    Verify(basis,basis,"ordinary rows survive independent disable");
                    Start("paused",basis);
                    InstallFixture(new[]{second},basis);
                    Sync();
                    Verify(basis,basis,"no selected cars leaves regular registration alone");
                }
            }
        }
        public static int Main(){
            // Match Program.Main on deep checkouts and long temporary paths.
            AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling",false);
            AppContext.SetSwitch("Switch.System.IO.BlockLongPaths",false);
            try{
                var folder=Path.GetDirectoryName(typeof(Profile).Assembly.Location);
                string home=Path.Combine(folder,"fixture");
                Require(Path.GetFileName(folder).StartsWith("om15-")&&!Directory.Exists(home)&&Local(home)!="","expected fresh test folder");
                Independent.MenuUpgrade115.Run(home);
                return 0;
            }catch(Exception e){Console.Error.WriteLine(e);return 1;}
        }
    }
}
#endif
