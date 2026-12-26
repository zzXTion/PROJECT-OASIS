using System;
using System.Globalization;
using System.Runtime.InteropServices;

namespace Workshop {
    internal static partial class Profile {
        [DllImport("kernel32.dll")]
        static extern ushort GetUserDefaultUILanguage();

        internal static string LanguageFor(string tag) {
            return String.Equals((tag??"").Split('-', '_')[0],"zh",StringComparison.OrdinalIgnoreCase) ? "zh-CN" : "en";
        }
        static string WindowsLanguage() {
#if TEST_BUILD
            string test=Environment.GetEnvironmentVariable("VW_TEST_UI_LANGUAGE");
            if(!String.IsNullOrEmpty(test))return LanguageFor(test);
#endif
            // Display language, independent of the regional format and keyboard layout.
            try { return LanguageFor(CultureInfo.GetCultureInfo(GetUserDefaultUILanguage()).Name); }
            catch (CultureNotFoundException) { return LanguageFor(CultureInfo.CurrentUICulture.Name); }
        }
        internal static readonly string UiLanguage=WindowsLanguage();
        internal static string LocalText(string zh,string en) { return UiLanguage=="zh-CN"?zh:en; }
        internal const string AppTitle = "PROJECT OASIS";
    }
}
