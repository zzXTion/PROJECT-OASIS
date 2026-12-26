"""Build the F4 menu against the local, reviewed ViceHook 0.9.1 sources.

Run from PROJECT OASIS with python -I -B -X utf8 desktop/menu/build.py.
Use OASIS_VICEHOOK_SDK for a local archive outside the review directory.
This does not access any game folder, run an installer or download sources.
"""
import hashlib
import json
import os
import re
import runpy
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
WORKSHOP = HERE.parents[1]
PRIVATE = WORKSHOP.parent / "vi-private"
TRACKER = PRIVATE / "vodka_room/tracker14"
VENDOR = TRACKER / "vendor"


def sdk_path():
    override = os.environ.get("OASIS_VICEHOOK_SDK")
    if override:
        return Path(override).resolve()
    matches = list(PRIVATE.glob("*/staging/vh-review/ViceHook-0.9.1-windows-x64.zip"))
    if len(matches) != 1:
        raise ValueError("Set OASIS_VICEHOOK_SDK to the reviewed local ViceHook SDK ZIP")
    return matches[0]


TARGET = HERE.parent / "vendor/ViceMenu.asi"
PREVIOUS = "B3EF234E4B024E6AE2AEAADB1112C099C4C126DA7BF40C2C82DDD3CEBE91237D"
LINK = ["-static", "-static-libstdc++", "-static-libgcc",
        "-Wl,--no-insert-timestamp,--dynamicbase,--nxcompat,--high-entropy-va,--gc-sections", "-s"]
FLAGS = ["-std=c++17", "-O2", "-DNDEBUG", "-DNOMINMAX", "-DWIN32_LEAN_AND_MEAN",
         "-D_WIN32_WINNT=0x0A00", "-D_CRT_SECURE_NO_WARNINGS", "-finput-charset=UTF-8",
         "-fexec-charset=UTF-8", "-Wa,-mbig-obj", "-fno-ident", "-fno-strict-aliasing",
         "-ffunction-sections", "-fdata-sections", "-Ilua", "-Imenu"]
LUA = ("lapi lcode lctype ldebug ldo ldump lfunc lgc llex lmem lobject lopcodes "
       "lparser lstate lstring ltable ltm lundump lvm lzio lauxlib lbaselib "
       "lcorolib ldblib liolib lmathlib loadlib loslib lstrlib ltablib lutf8lib linit").split()


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def pinned(path, expected):
    data = path.read_bytes()
    require(sha(data) == expected.lower(), "Changed or incompatible input: " + str(path))
    return data


def once(source, old, new):
    require(source.count(old) == 1, "Missing or ambiguous insertion point: " + old)
    return source.replace(old, new)


def adapt(src):
    # A 0.8.2 workshop profile was seeded with fixed Chinese even if Windows
    # used English. Migrate that default once. Explicit choices made in the
    # bilingual build survive restarts, including switching back to automatic.
    src = once(src, "void pickLanguage() {", '''bool automaticChinese() {
    wchar_t language[16]{};
    DWORD n=GetEnvironmentVariableW(L"VI_WORKSHOP_LANGUAGE",language,16);
    if(n>0 && n<16){
        if(_wcsicmp(language,L"zh-CN")==0)return true;
        if(_wcsicmp(language,L"en")==0)return false;
    }
    return PRIMARYLANGID(GetUserDefaultUILanguage())==LANG_CHINESE;
}
void pickLanguage() {''')
    src = once(src, "PRIMARYLANGID(GetUserDefaultUILanguage()) == LANG_CHINESE", "automaticChinese()")
    src = once(src, '    ini.set("menu", "language", kLangIni[g_langChoice]);',
               '''    ini.set("menu", "language", kLangIni[g_langChoice]);
    ini.set("menu", "workshopLanguage", "1");''')
    src = once(src, '        if (found >= 0) g_langChoice = found;',
               '''        if(found==2 && !ini.get("menu","workshopLanguage"))found=0;
        if (found >= 0) g_langChoice = found;''')
    src = once(src, '    if (strcmp(en, "Anti-theft tracker")==0)',
               '    if (strcmp(en, "Add-on vehicles")==0) return "新增载具";\n    if (strcmp(en, "Anti-theft tracker")==0)')
    anchor = "Entity spawnModel(int kind, const SpawnModel& m) {"
    src = once(src, anchor, '#include "workshop.h"\n' + anchor + '''
    auto item=kind==SPAWN_VEHICLE?workshop::find(m.key):nullptr;
    if(kind==SPAWN_VEHICLE && !workshop::before(item,m.key))return Entity{};''')
    src = once(src, '    if (!ok) {', '''    if (!ok) {
        if(item)workshop::result(*item,false,"refused");''')
    seat = '    if (kind == SPAWN_VEHICLE && S.enterSpawned)'
    src = once(src, seat, '    if(kind==SPAWN_VEHICLE && !workshop::after(item,m.key,e))return Entity{};\n' + seat)
    src = once(src, 'i.label = i.id = m->name;', 'i.id = m->name; i.label = workshop::label(*m);')
    src = once(src, '    notifyf("Spawned %s", m.name);',
               '''    notifyText(trf("Spawned %s",workshop::name(m).c_str()),std::string("Spawned ")+m.name);''')
    src = once(src, '        notifyf("The game refused %s (ViceHook.log says why)", m.name);',
               '''        notifyText(trf("The game refused %s (ViceHook.log says why)",workshop::name(m).c_str()),
                   std::string("The game refused ")+m.name+" (ViceHook.log says why)");''')
    src = once(src, 'm ? m->name : vm::hex64(c.key).c_str()',
               'm ? workshop::name(*m).c_str() : vm::hex64(c.key).c_str()')
    src = once(src, 'notifyf("Saved %s with %d looks set here", m->name, looks);',
               'notifyf("Saved %s with %d looks set here", workshop::name(*m).c_str(), looks);')
    src = once(src, 'vm::matchesQuery(m.name, g_query) &&',
               '(vm::matchesQuery(m.name, g_query) || workshop::matches(m, g_query)) &&')
    src = once(src, 'g_query.size() < 40', 'g_query.size() < 48')
    src = once(src, 'constexpr int kMaxResults = 200;', 'constexpr int kMaxResults = 257;')
    src = once(src, '        Page group{s.groups[g].title, {}};',
               '        if(!s.groups[g].count)continue;\n        Page group{tr(s.groups[g].title), {}};')
    src = once(src, 'void scriptMain() {', '''void scriptMain() {
    workshop::load(g_module);''')
    src = once(src, 'Native14 tracker 1.0: vehicle menu ready', 'VIWorkshop: roster menu ready')
    return once(src, '        cartracker::tick();', '        workshop::observe();\n        cartracker::tick();')


def run(out, *args, timeout=120):
    result = subprocess.run(args, cwd=out, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            creationflags=subprocess.CREATE_NO_WINDOW, timeout=timeout)
    text = result.stdout.decode("utf8", "replace")
    require(result.returncode == 0, str(args[0]) + " failed\n" + text[:3200])
    return text


def prepare(out):
    require(run(out, "g++", "-dumpmachine").strip() == "x86_64-w64-mingw32", "Expected MinGW x64")
    menu = out / "menu"
    sdk = out / "sdk/inc"
    lua = out / "lua"
    for path in (menu, sdk, lua):
        path.mkdir(parents=True)
    SDK = sdk_path()
    pinned(SDK, "0b6c9c6c129ca954ed0a4e02f0c4e2cb16fc832214a157d0a21dc8a090c149a6")
    with zipfile.ZipFile(SDK) as archive:
        for file in ("main.h", "nativecaller.h", "natives.h", "types.h"):
            (sdk / file).write_bytes(archive.read("SDK/inc/" + file))
        for file in ("LICENSE", "NOTICE.md"):
            require((HERE / file).read_bytes().replace(b"\r\n", b"\n") == archive.read(file).replace(b"\r\n", b"\n"),
                    "Missing or modified ViceHook notice " + file)
        (out / "ViceHook.lib").write_bytes(archive.read("SDK/lib/ViceHook.lib"))
    lua_source = VENDOR / "lua-5.4.7.tar.gz"
    pinned(lua_source, "9fbf5e28ef86c69858f6d3d34eccc32e911c1a28b4120ff3e84aaa70cfbf1e30")
    with tarfile.open(lua_source) as files:
        for member in files:
            if member.isfile() and re.fullmatch(r"lua-5\.4\.7/src/[a-z0-9_]+\.[ch]", member.name):
                (lua / Path(member.name).name).write_bytes(files.extractfile(member).read())
    manifest = pinned(VENDOR / "blobs.json", "ef1267a4b55ef416b07a1f05879c920201bde030d7418c9363348eae6f0a6582")
    for name, expected in json.loads(manifest).items():
        if name == "menu/menu.cpp":
            continue
        data = (VENDOR / "vice" / name).read_bytes()
        blob = b"blob " + str(len(data)).encode() + b"\0" + data
        require(hashlib.sha1(blob).hexdigest() == expected, "Source mismatch: " + name)
        (out / name).write_bytes(data)
    (menu / "tracker.h").write_bytes(pinned(TRACKER / "tracker.h",
        "9e082e8b0e37744f63f128923520ced97cc0a21b4ab4977e916a799567571c1a"))
    # Start with the reviewed stock shelf and tracker-only menu. Add a
    # single empty user group populated at run time solely from addons.tsv.
    source = pinned(TRACKER / "build/menu.cpp", "e219251692e5a3ec71db3bba81889da0793942c489f8d38c112a9e1c85104a38")
    shelf = (menu / "spawnlist.h").read_text("utf8")
    shelf = once(shelf, "inline const SpawnGroup kG45[] = {",
                 'inline SpawnGroup kG45[] = {{"Add-on vehicles", nullptr, 0}, ')
    shelf = once(shelf, '{"Vehicles", kG45, 45}', '{"Vehicles", kG45, int(std::size(kG45))}')
    catalog = (WORKSHOP / "src/features/00-catalog.js").read_text("utf8")
    values = re.findall(r'"[a-z0-9_]+":"([a-f0-9]{16})"', catalog)
    require(len(set(values)) == len(values) == 327, "Expected the reviewed 327 stock IDs")
    (menu / "stock-keys.inc").write_text("".join("0x" + key + "ull,\n" for key in values), "ascii")
    (menu / "spawnlist.h").write_text(shelf, "utf8")
    (menu / "menu.cpp").write_text(adapt(source.decode().replace("\r\n", "\n")), "utf8")
    (menu / "workshop.h").write_bytes((HERE / "workshop.h").read_bytes())


def compile_menu(out):
    def compile_unit(name):
        obj = Path(name).stem + ".o"
        run(out, "g++", *FLAGS, "-x", "c++", "-c", name, "-o", obj)
        return obj
    sources = ["menu/menu.cpp", "menu/luahost.cpp", *("lua/" + name + ".c" for name in LUA)]
    with ThreadPoolExecutor(4) as pool:
        objects = list(pool.map(compile_unit, sources))
    run(out, "g++", "-shared", *objects, "ViceHook.lib", "-lwinhttp", "-luser32",
        "-Wl,--exclude-all-symbols", *LINK, "-o", "ViceMenu.asi")
    imports = re.findall(r"DLL Name: (\S+)", run(out, "objdump", "-p", "ViceMenu.asi"))
    require("vicehook.dll" in [name.lower() for name in imports], "Host SDK import missing")
    print("Dependencies:", ", ".join(imports), flush=True)
    return out / "ViceMenu.asi"


def main():
    require(sys.argv[1:] in ([], ["--test"], ["--check"], ["--upgrade"]),
            "Usage: build.py [--test | --check | --upgrade]")
    with tempfile.TemporaryDirectory(prefix="oasis-menu-") as work:
        out = Path(work)
        prepare(out)
        if "--test" in sys.argv:
            binary = out / "ViceMenu.asi"
            binary.write_bytes(TARGET.read_bytes())
        else:
            binary = compile_menu(out)
        # Do not import any modules from the invoking directory.
        scope = runpy.run_path(str(HERE / "test.py"))
        scope["exercise"](out, run, LINK, pinned, TRACKER)
        raw = binary.read_bytes()
        if "--upgrade" in sys.argv:
            # Only replace the pinned previous build, never a local variant.
            require(not TARGET.is_symlink(), "Refusing to replace a linked menu")
            pinned(TARGET, PREVIOUS)
            os.replace(binary, TARGET)
            require(TARGET.read_bytes() == raw, "Menu readback failed")
        elif TARGET.exists():
            require(TARGET.read_bytes() == raw, "Existing menu differs. No file was replaced.")
        elif not sys.argv[1:]:
            TARGET.parent.mkdir(exist_ok=True)
            # Exclusive creation can never truncate an older or linked ASI.
            with TARGET.open("xb") as stream:
                stream.write(raw)
        print("ViceMenu.asi", len(raw), "SHA256", sha(raw).upper())


if __name__ == "__main__":
    main()
