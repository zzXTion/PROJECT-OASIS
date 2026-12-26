using System.IO;
using System.Text.RegularExpressions;

namespace Workshop {
    internal static partial class Profile {
        // Shared by the warm-cache reader, which checks the current runner,
        // data directory and cache directory before showing reuse counters.
        static partial class VehicleSession {
            static readonly Regex Boot=new Regex(@"(?m)^\[stderr\]\s+([0-9T:.\-]+Z)\s+INFO vodka: vodka build version=");
            static readonly Regex Title=new Regex(@"(?m)^\[stdout\] title[ \t]+7952987A, storage (.+?)[\\/]7952987A[\\/]storage ");
            static FileStream Open(string path) {
                return new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete);
            }
        }
    }
}
