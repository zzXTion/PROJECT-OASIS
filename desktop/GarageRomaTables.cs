using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace Workshop {
    // Only build the two shared tables. The caller owns the isolated directory,
    // registration of loose definitions, transactions and restoration on removal.
    internal static class GarageRomaTables {
        const string Content="vehiclecontent.zmt",Sport="vehicles_cars_sport.zmt";
        static readonly string[] Bundles={"n15rsrztgtaa","n15rhuphv98c","n15rli87mx2b","n15roma"};
        static byte[] Read(string folder,string name,int length) {
            GarageNames.Require(!String.IsNullOrWhiteSpace(folder),"缺少 Roma 75 原始目录。");
            string path=GarageStream.OriginalPath(Path.Combine(folder,name));
            GarageFile.Safe(path);
            using(var stream=File.OpenRead(path))
            using(var reader=new BinaryReader(stream)){
                GarageNames.Require(stream.Length==length,"Roma 75 原始表长度有变化，无法合并 "+name+"。");
                return reader.ReadBytes(length);
            }
        }
        internal static Dictionary<string,byte[]> Build(string game,GarageCar[] cars,string romaFolder,bool legacy=false,bool previousTables=false) {
            var result=new Dictionary<string,byte[]>(StringComparer.OrdinalIgnoreCase);
            GarageNames.Require(cars!=null && cars.All(c=>c!=null),"车库记录缺失。");
            var active=cars.Where(c=>c.Enabled && c.Route=="addon").OrderBy(c=>c.Id,StringComparer.Ordinal).ToArray();
            if(active.Length==0)return result;
            GarageNames.Require(active.Length+Bundles.Length<=256,"启用 Roma 75 时最多可同时启用 252 辆新增车。");

            var names=new HashSet<uint>(Bundles.Select(GarageNames.Meta)){GarageNames.Meta("roma")};
            var models=new HashSet<ulong>(Bundles.Select(GarageNames.Model));
            foreach(string suffix in new[]{"","_mid","_hi"})models.Add(GarageNames.Model("roma"+suffix));
            foreach(var car in active){
                GarageNames.CheckTarget(car.Id,true);
                GarageNames.Require(car.Current!=null && names.Add(GarageNames.Meta(car.Id)) &&
                    new[]{"","_mid","_hi"}.All(s=>models.Add(GarageNames.Model(car.Id+s))),
                    "新增车的代号或模型与 Roma 75 或其他车辆冲突。");
            }
            // Reconstruct the known four startup bundles in their original
            // order and require exact equality before appending any aliases.
            GarageNames.Require(Read(romaFolder,Content,30968).SequenceEqual(GarageCatalog.Build(game,Bundles)),
                "Roma 75 原始车辆目录与核验版本不一致，无法合并。");
            // A failed or deferred upgrade may still need to reassemble a
            // previously installed pair. Never advertise files it lacks.
            var aliases=legacy?active.Select(c=>"vw"+GarageNames.Meta(c.Id).ToString("x8")):
                (previousTables?GarageTransport.Ordered(active).Select(GarageTransport.Alias):Enumerable.Empty<string>())
                    .Concat(GarageRegistration.Startup(active));
            result[Content]=GarageCatalog.Build(game,Bundles.Concat(aliases).ToArray());
            var sport=active.Where(c=>GarageComponents.Catalog(c.Current.Donor)==Sport).ToArray();
            if(sport.Length>0){
                result[Sport]=GarageComponents.Build(game,Sport,sport.Select(c=>c.Id).ToArray(),
                    sport.Select(c=>c.Current.Donor).ToArray(),Read(romaFolder,Sport,345808),
                    sport.Select(c=>c.Current.CheckedLights()).ToArray());
            }
            return result;
        }
    }
}
