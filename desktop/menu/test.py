"""Exercise a new or existing menu inside a local, offline dummy SDK host."""
from pathlib import Path
import subprocess

HERE = Path(__file__).resolve().parent

HOST = r'''
static std::string toast;
VH_API void showNotification(const char* utf8){toast=utf8;}
constexpr uint64_t stock=0x3b0670bea7102573ull, custom=0xf0bdf46c422c6980ull, second=0xda0cb3b93c781dc5ull;
static uint64_t want=custom,lastCustom=0;
static int mode=6,creates=0,seats=0;
VH_API BOOL spawnVehicle(uint64_t key,Vector3,float,Vehicle* out) {
    ok(key==want,"full requested model key");
    ++creates;
    if(key!=stock)lastCustom=key;
    *out=key==stock?Entity{45,2}:Entity{44,2};
    return mode!=3;
}
'''
CASES = r'''
        case 0xF848F103C6D37271ull:case 0xD21824F5CAB09D98ull:{
            ok(args==1,"one 64-bit cell");
            const uint64_t key=cells[0];
            if(key==stock){ret[0]=1;break;}
            if(key==want){
                if(id==0xD21824F5CAB09D98ull)ok(mode!=1,"vehicle lookup on invalid key");
                ret[0]=mode!=1 && (mode!=2||id!=0xD21824F5CAB09D98ull);
            }else ret[0]=1;
            break;
        }
        case 0x6DEF2C9A2589560Cull:
            if(cells[0]==44){
                ok(mode!=5,"model queried on dead entity");
                ret[0]=mode==4?lastCustom^(1ull<<32):lastCustom;
            }else ret[0]=cells[0]==45?stock:model;
            break;
        case 0x61E3F9C208A4F29Dull:
            ok(mode==6&&cells[0]==2&&cells[2]==(want==stock?45:44)&&uint32_t(cells[4])==0xffffffffu,
               "no entry before identity proof");
            ++seats;break;
'''
TESTS = r'''
    const int route=cycle;
    const bool english=cycle>=20 ? PRIMARYLANGID(GetUserDefaultUILanguage())!=LANG_CHINESE : cycle>=10;
    cycle%=10;
    auto logged=[](std::string s){return logbook.find(s)!=std::string::npos;};
    auto shows=[](std::string s){return screen.find(s)!=std::string::npos;};
    auto search=[](const std::string& q){for(char c:q)key(c=='_'?VK_OEM_MINUS:c);};
    ok(logged("VIWorkshop: roster menu ready"),"version");
    ok(logged(english?"1794606036, English;":"1794606036, zh-CN;"),"selected display language");
    ok(!creates && !seats && !edits,"no automatic writes");
    if(cycle==0) {
        key(VK_F4);for(int i=0;i<9;i++)key(VK_DOWN);key(VK_RETURN);
        for(int i=0;i<6;i++)key(VK_DOWN);
        ok(shows("Language")&&shows("Automatic"),"automatic language page");
        key(VK_RIGHT);frame();
        ok(shows("Language")&&shows("English"),"explicit English");
        key(VK_RIGHT);frame();
        ok(shows("语言")&&shows("中文 (简体)"),"explicit Chinese");
        key(VK_RIGHT);frame();
        ok(shows("Language")&&shows("Automatic"),"return to automatic");
    } else if(cycle==8) {
        trackers[17]=0xbcd8a25fu;
        key(VK_F4);key(VK_DOWN);key(VK_DOWN);key(VK_RETURN);
        ok(shows(english?"Anti-theft tracker":"防盗追踪器")&&shows(english?"[PgUp]  ON":"[PgUp]  开")&&!edits,
           "tracker visible without edits");
        for(int i=0;i<4;i++)key(VK_DOWN);
        key(VK_RETURN);settle();
        ok(!trackers[17]&&edits==1,"tracker off");
        key(VK_F4);key(VK_PRIOR,true);ok(edits==1,"ignore key repeat");
        key(VK_PRIOR);settle();
        ok(trackers[17]==0xbcd8a25fu&&edits==2,"tracker hotkey restores original");
    } else {
        driving=false;
        key(VK_F4);for(int i=0;i<3;i++)key(VK_DOWN);key(VK_RETURN);
        if(cycle==1||cycle==4||cycle==5||cycle==6){
            for(int i=0;i<5;i++)key(VK_DOWN);
            key(VK_RETURN);
            if(cycle==4||cycle==5){
                ok(!shows("新增载具")&&!shows("Add-on vehicles"),"empty or unreadable index has no add-ons");
                ok(logged(cycle==4?"index loaded=0":"index unreadable"),"failure classification");
            }else{
                ok(shows(english?"Add-on vehicles":"新增载具")&&!shows(english?"新增载具":"Add-on vehicles"),"group");
                key(VK_RETURN);
                if(cycle==1){
                    ok(logged("index loaded=2 rejected=9 duplicate=1"),"row validation");
                    ok(shows("赛道 Custom [custom]") && shows("跑车 Racer [qa_demo]"),"UTF-8, CRLF and multiple cars");
                    ok(!shows("unlisted")&&!shows("spoof")&&!shows("duplicate"),"only validated module-local entries");
                    ok(logged("catalog id=custom valid=1 vehicle=1 key=F0BDF46C422C6980") &&
                       logged("catalog id=qa_demo valid=1 vehicle=1 key=DA0CB3B93C781DC5"),"initial observation");
                    key(VK_DOWN);want=second;key(VK_RETURN);frame();
                    ok(creates==1 && seats==1 && logged("spawn id=qa_demo verified=1 key=DA0CB3B93C781DC5 reason=ok"),
                       "activation via group");
                    ok(toast==(english?"Spawned 跑车 Racer":"已生成 跑车 Racer"),"localized successful spawn with custom name");
                }else{
                    ok(logged("index loaded=256 rejected=1 duplicate=0"),"capacity limit");
                    ok(shows("Workshop0")&&!shows("unlisted"),"first item still live after vector growth");
                }
            }
        }else{
            key(VK_RETURN);
            if(cycle==2){
                search("CUSTOM");
                ok(shows("赛道 Custom [custom]"),"ID search");
                for(mode=0;mode<=6;++mode){
                    logbook.clear();key(VK_RETURN);frame();
                    ok(creates==(mode<3?0:mode-2),"only one spawn when valid and a vehicle");
                    ok(seats==(mode==6?1:0),"bad return values prevent seating");
                    ok(logged("VIWorkshop: spawn id=custom verified="+std::to_string(int(mode==6))+
                              " key=F0BDF46C422C6980"),"spawn result");
                    ok(logged("Spawned custom")==bool(mode==6),"never announce an unverified spawn");
                    if(mode==1)ok(logged("catalog id=custom valid=0 vehicle=0"),"invalid");
                    if(mode==1)ok(toast==(english?"Vehicle not registered. Spawn cancelled.":"尚未注册为可用载具，已取消生成"),
                                  "localized registration failure");
                    if(mode==4)ok(toast==(english?"Requested vehicle not found. Auto-entry cancelled.":"未生成对应车型，已取消自动上车"),
                                  "localized model mismatch");
                    if(mode==2)ok(logged("catalog id=custom valid=1 vehicle=0"),"wrong type");
                    if(mode==4||mode==5)ok(logged("reason=identity"),"model mismatch or no entity");
                }
                mode=6;want=second;
                for(int i=0;i<6;i++)key(VK_BACK);
                search("RACER");
                ok(shows("跑车 Racer [qa_demo]"),"display-name search");
                key(VK_RETURN);frame();ok(creates==5&&seats==2,"second independent model");
            }else if(cycle==7){
                search(std::string(48,'A'));
                ok(shows("LongId"),"valid maximum-length name");
                want=0x8de0317995070c6aull;
                key(VK_RETURN);frame();
                ok(creates==1&&seats==1&&logged("verified=1 key=8DE0317995070C6A"),"long ID is never truncated");
            }else{
                if(cycle==3){
                    ok(logged("index missing"),"no external fallback for absent index");
                    search("SPOOF");key(VK_RETURN);frame();
                    ok(!creates&&!seats&&!shows("spoof [other]")&&!logged("catalog id="),
                       "unlisted cars never accepted");
                    for(int i=0;i<5;i++)key(VK_BACK);
                    search("AMBULANCE");want=stock;
                    key(VK_RETURN);frame();
                    ok(creates==1&&seats==1&&logged("Spawned ambulance"),"stock available without index");
                }else{
                    search("SAMPLE");
                    ok(shows("自定义 Sample [sample]"),"preserve user text under either language");
                    want=0xb4d2d9c39b6f1bb0ull;key(VK_RETURN);frame();
                    ok(toast==(english?"Spawned 自定义 Sample":"已生成 自定义 Sample"),"no alias or forced translation");
                    ok(creates==1&&seats==1&&logged("index loaded=2")&&
                       logged("spawn id=sample verified=1 key=B4D2D9C39B6F1BB0"),"arbitrary third entry");
                }
            }
        }
    }
    stop();printf("PASS route %d\n",route);return 0;
}
'''
DRIVER = r'''
#include <windows.h>
#include <cstdlib>
extern "C" __declspec(dllimport) int run_test(int);
int main(int argc,char** argv) {
    SetEnvironmentVariableA("VI_WORKSHOP_LANGUAGE",argc>2?argv[2]:nullptr);
    HMODULE m=LoadLibraryW(L".\\mods\\ViceMenu.asi");
    if(!m)return 8;
    if(run_test(std::atoi(argv[1])))return 9;
    return !FreeLibrary(m);
}
'''


def mock(out, pinned, tracker):
    src = pinned(tracker / "mock_host.cpp",
        "18cb6d84eabc8ad90bdb6b86b470a97d169c51c404f2c33bf0f416d6c9b44dc9").decode()
    src = src[:src.index('    ok(logbook.find("Native14 tracker')] + TESTS
    src = src.replace("VH_API BOOL nativeExists(uint64_t h){",
                      HOST + "\nVH_API BOOL nativeExists(uint64_t h){if(mode==0)return FALSE;")
    src = src.replace("case 0x6DEF2C9A2589560Cull:ret[0]=model;break;", CASES)
    src = src.replace("ret[0]=cells[0]!=0;break;", "ret[0]=cells[0]!=0 && !(cells[0]==44&&mode==5);break;")
    for line in (out / "sdk/inc/main.h").read_text("utf8").splitlines():
        if line.startswith("VH_API ") and line.split("(", 1)[0] + "(" not in src:
            src += "\n" + line[:-1] + (" {}" if line.startswith("VH_API void ") else " {return {};}")
    return src


def exercise(out, run, link, pinned, tracker):
    # No loader from a live installation is used. Run this host in a fresh
    # directory so no user settings, scripts, game files or logs can be opened.
    root = out / "fixture"
    mods = root / "mods"
    folder = mods / "VIWorkshop"
    folder.mkdir(parents=True)
    (mods / "ViceMenu.asi").write_bytes((out / "ViceMenu.asi").read_bytes())
    (root / "mock.cpp").write_text(mock(out, pinned, tracker), "utf8")
    (root / "fixture.cpp").write_text(DRIVER, "utf8")
    run(root, "g++", "-shared", "-I../sdk/inc", "-std=c++17", "-DNOMINMAX", "mock.cpp",
        "-o", "ViceHook.dll", "-Wl,--out-implib,libmock.a", *link)
    run(root, "g++", "fixture.cpp", "libmock.a", "-o", "fixture.exe", *link)
    # The manifest below the working directory is a decoy.
    (root / "VIWorkshop").mkdir()
    (root / "VIWorkshop/addons.tsv").write_bytes(b"other\t1ab71258265f4403\tspoof\n")
    custom = "custom\tf0bdf46c422c6980\t赛道 Custom\r\n".encode()
    second = "qa_demo\tDA0CB3B93C781DC5\t跑车 Racer".encode()
    roster = b"\xef\xbb\xbf" + custom + b"".join([
        b"custom\tf0bdf46c422c6980\tduplicate\n",
        b"bad id\t0000000000000001\tbad\n",
        b"mismatch\tf0bdf46c422c6980\twrong\n",
        b"ambulance\t3b0670bea7102573\tstock\n",
        b"dzy\tbda59cade99a8dd5\tstock2\n",
        b"other\t1ab71258265f4403\tbad\xff\n",
        b"other\t1ab71258265f4403\tbad\tname\n",
        b"other\t1ab71258265f4403\tbad\x00\n",
        b"other\t1ab71258265f4403\t   \n",
        b"a"*49+b"\tc4b12ae144cadcc8\ttoo-long\n",
    ]) + second
    contract = HERE.parents[1] / "src/vise/01-contract.js"
    js = "require(process.argv[1]);for(let i=0;i<257;i++)console.log(VW.vise.indexLine('workshop'+i,'Workshop'+i))"
    many = subprocess.check_output(["node", "-e", js, str(contract)], cwd=root, timeout=10,
                                   creationflags=subprocess.CREATE_NO_WINDOW)
    index = folder / "addons.tsv"
    cases = [roster, roster, None, b"", b"x"*131073, many,
             b"a"*48+b"\t8de0317995070c6a\tLongId\n", None,
             "sample\tb4d2d9c39b6f1bb0\t自定义 Sample\n".encode()+custom]

    def case(route, data, language, choice, marked=False):
        if data is None:
            index.unlink(missing_ok=True)
        else:
            index.write_bytes(data)
        ini = mods / "ViceMenu.ini"
        marker = "workshopLanguage=1\r\n" if marked else ""
        ini.write_bytes((f"[menu]\r\nlanguage={choice}\r\n{marker}checkUpdates=0\r\n[keys]\r\nopen=F4\r\n").encode())
        args = [str(route), language] if language else [str(route)]
        result = run(root, str(root / "fixture.exe"), *args, timeout=20)
        if "PASS route " + str(route) not in result:
            raise ValueError("Unexpected fixture result " + result)
        expected = "auto" if not marked and choice == "zh-CN" else choice
        text = ini.read_text()
        if f"language={expected}\n" not in text or "workshopLanguage=1" not in text:
            raise ValueError("Unexpected saved language choice")
        print(result.strip(), "env", language or "system", "saved", expected, flush=True)

    for route, data in enumerate(cases, 1):
        case(route, data, "zh-CN", "auto")
        case(route+10, data, "en", "zh-CN")
    case(21, roster, None, "auto")
    case(21, roster, "invalid", "auto")
    case(1, roster, "en", "zh-CN", marked=True)
    case(11, roster, "zh-CN", "en", marked=True)
    case(10, roster, "en", "auto")
