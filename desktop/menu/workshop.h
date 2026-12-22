// Included in the reviewed ViceMenu translation unit after the legacy Roma
// adapter. A menu item retains a SpawnModel pointer, so read and publish the
// roster exactly once, on script startup, before building any menu pages.
namespace workshop {
struct Entry {
    std::string id, name;
    uint64_t key;
    unsigned probes=0;
    ULONGLONG next=0;
    bool ready=false;
};
std::vector<Entry> entries;
std::vector<SpawnModel> models;
std::map<uint64_t,size_t> lookup;
bool legacy=true;

Entry* find(uint64_t key) {
    auto it=lookup.find(key);
    return it==lookup.end() ? nullptr : &entries[it->second];
}
std::string name(const SpawnModel& model) {
    auto row=find(model.key);
    // Only the bundled label belongs to the menu. Never translate a user's
    // own display name or substitute it for the ID sent to the game.
    if(n15::isRoma(model.key)&&(!row||row->name=="Ferrari Roma"||row->name=="Roma"||row->name=="roma"))
        return g_zh?"法拉利 Roma":"Ferrari Roma";
    return row?row->name:model.name;
}
std::string label(const SpawnModel& model) {
    auto row=find(model.key);
    auto display=name(model);
    return !row || display==row->id || n15::isRoma(model.key) ? display : display+" ["+row->id+"]";
}
bool matches(const SpawnModel& model,const std::string& query) {
    auto row=find(model.key);
    return row && vm::matchesQuery((row->id+" "+row->name).c_str(),query);
}

// Same unsigned, seed-zero resource ID convention as src/vise/01-contract.js.
// IDs are restricted to lower-case ASCII. Read bytes without unaligned loads.
uint64_t modelKey(const std::string& id) {
    auto rot=[](uint64_t x,int n){return (x<<n)|(x>>(64-n));};
    auto mix=[](uint64_t x){
        x=(x^(x>>33))*0xff51afd7ed558ccdull;
        x=(x^(x>>33))*0xc4ceb9fe1a85ec53ull;
        return x^(x>>33);
    };
    auto word=[&](size_t pos){
        uint64_t value=0;
        for(size_t j=0;j<8 && pos+j<id.size();++j) value|=uint64_t(uint8_t(id[pos+j]))<<(8*j);
        return value;
    };
    constexpr uint64_t a=0x87c37b91114253d5ull,b=0x4cf5ad432745937full;
    uint64_t x=0,y=0;
    for(size_t i=0;i<id.size();i+=16) {
        x^=rot(word(i)*a,31)*b;
        if(i+16<=id.size()) x=(rot(x,27)+y)*5+0x52dce729u;
        y^=rot(word(i+8)*b,33)*a;
        if(i+16<=id.size()) y=(rot(y,31)+x)*5+0x38495ab5u;
    }
    x^=id.size(); y^=id.size();
    return mix(x+y)+mix(x+2*y);
}
bool parse(const std::string& line,Entry& out) {
    const size_t tab=line.find('\t');
    if(tab==0 || tab>48 || line.size()<=tab+18 || line[tab+17]!='\t' ||
       line.size()>tab+18+400) return false;
    out.id=line.substr(0,tab);
    for(char c:out.id) if(!((c>='a'&&c<='z')||(c>='0'&&c<='9')||c=='_'))return false;
    uint64_t supplied=0;
    for(size_t i=tab+1;i<tab+17;++i){
        const char c=line[i];
        int v=c>='0'&&c<='9'?c-'0':c>='a'&&c<='f'?c-'a'+10:c>='A'&&c<='F'?c-'A'+10:-1;
        if(v<0)return false;
        supplied=(supplied<<4)|uint64_t(v);
    }
    if(!supplied||modelKey(out.id)!=supplied)return false;
    out.key=supplied;
    out.name=line.substr(tab+18);
    wchar_t name[400];
    const int n=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,out.name.data(),int(out.name.size()),name,400);
    bool visible=false;
    for(int i=0;i<n;++i){
        const wchar_t c=name[i];
        if(c<32 || (c>=127&&c<=159) || (c>=0x2028&&c<=0x202e) || (c>=0x2066&&c<=0x2069))return false;
        if(c!=0xfeff && c!=0x200b && !iswspace(c) && c!=0x3000 && c!=0xa0)visible=true;
    }
    return visible;
}

bool read(HMODULE self,std::string& text,bool& absent) {
    // ViceHook reports the original mods path for the loaded module. No
    // fallback to the game's working directory or a user-global catalogue.
    std::vector<wchar_t> module(32768);
    const DWORD n=GetModuleFileNameW(self,module.data(),DWORD(std::size(module)));
    if(!n || n>=std::size(module))return false;
    const std::wstring path(module.data(),n);
    const size_t sep=path.find_last_of(L"\\/");
    if(sep==std::wstring::npos)return false;
    const auto dir=path.substr(0,sep)+L"\\VIWorkshop";
    const DWORD attrs=GetFileAttributesW(dir.c_str());
    if(attrs==INVALID_FILE_ATTRIBUTES){
        const DWORD error=GetLastError();
        absent=error==ERROR_FILE_NOT_FOUND||error==ERROR_PATH_NOT_FOUND;
        return false;
    }
    if(!(attrs&FILE_ATTRIBUTE_DIRECTORY) || (attrs&FILE_ATTRIBUTE_REPARSE_POINT))return false;
    HANDLE h=CreateFileW((dir+L"\\addons.tsv").c_str(),GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_DELETE,
                         nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
    if(h==INVALID_HANDLE_VALUE){
        const DWORD error=GetLastError();
        absent=error==ERROR_FILE_NOT_FOUND||error==ERROR_PATH_NOT_FOUND;
        return false;
    }
    BY_HANDLE_FILE_INFORMATION file{};
    const bool ok=GetFileType(h)==FILE_TYPE_DISK && GetFileInformationByHandle(h,&file) &&
        !(file.dwFileAttributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT)) &&
        !file.nFileSizeHigh && file.nFileSizeLow<=128*1024;
    DWORD got=0;
    if(ok)text.resize(file.nFileSizeLow);
    const bool complete=ok && ReadFile(h,text.data(),file.nFileSizeLow,&got,nullptr) && got==file.nFileSizeLow;
    CloseHandle(h);
    return complete;
}
void load(HMODULE self) {
    static bool loaded=false;
    if(loaded)return;
    loaded=true;
    std::string text;
    bool absent=false;
    if(!read(self,text,absent)){
        if(!absent){
            kG45[0].count=0;
            legacy=false;
        }
        logLine(absent?"VIWorkshop: index missing":"VIWorkshop: index unreadable");
        return;
    }
    legacy=false;
    // Gallery and menu stock lists differ. Reserve the union of both.
    // Also reserve ped and prop keys so favourites can never change kind.
    const uint64_t stock[]={
#include "stock-keys.inc"
    };
    std::set<uint64_t> reserved(std::begin(stock),std::end(stock));
    auto reserve=[&](const SpawnShelf& s) {
        for(int i=0;i<s.count;i++)
            for(int j=0;j<s.groups[i].count;j++)reserved.insert(s.groups[i].models[j].key);
    };
    reserve(kVehicles);
    reserved.erase(n15Roma[0].key);
    reserve(kPeds);
    for(const auto& shelf:kProps)reserve(shelf);
    unsigned bad=0,duplicates=0;
    for(size_t pos=text.compare(0,3,"\xef\xbb\xbf")==0?3:0;pos<text.size();){
        size_t end=text.find('\n',pos);
        if(end==std::string::npos)end=text.size();
        auto line=text.substr(pos,end-pos);
        pos=end+1;
        if(!line.empty()&&line.back()=='\r')line.pop_back();
        if(line.empty())continue;
        Entry row{};
        if(!parse(line,row)||reserved.count(row.key)||(n15::isRoma(row.key)&&row.id!="roma")){++bad;continue;}
        if(find(row.key)){++duplicates;continue;}
        if(entries.size()==256){++bad;continue;}
        lookup.emplace(row.key,entries.size());
        entries.push_back(std::move(row));
    }
    for(const auto& e:entries)models.push_back({e.id.c_str(),e.key});
    kG45[0].models=models.data();
    kG45[0].count=int(models.size());
    char line[144];
    snprintf(line,sizeof(line),"VIWorkshop: index loaded=%u rejected=%u duplicate=%u",unsigned(entries.size()),bad,duplicates);
    logLine(line);
}

bool catalog(Entry& row) {
    const bool valid=vh::invoke<BOOL>(n15::valid,row.key);
    const bool vehicle=valid && vh::invoke<BOOL>(n15::vehicle,row.key);
    char s[192];
    snprintf(s,sizeof(s),"VIWorkshop: catalog id=%s valid=%d vehicle=%d key=%016llX",
             row.id.c_str(),int(valid),int(vehicle),(unsigned long long)row.key);
    logLine(s);
    row.ready=vehicle;
    return vehicle;
}
void observe() {
    static ULONGLONG next=0;
    static size_t cursor=0;
    static bool done=false;
    if(done||entries.empty())return;
    const auto now=GetTickCount64();
    if(now<next)return;
    next=now+100;
    if(!n15::canCheck() || !me().valid() || !n15::stockReady(n15::reference)){next=now+1500;return;}
    // Bound native calls per frame. Never spawn, seat, edit or stream on a timer.
    unsigned calls=0;
    bool pending=false;
    for(size_t i=0;i<entries.size();++i) {
        auto& row=entries[cursor];
        cursor=(cursor+1)%entries.size();
        if(row.ready || row.probes>=20)continue;
        pending=true;
        if(row.next>now)continue;
        row.next=now+1500;
        ++row.probes;
        catalog(row);
        if(++calls==8)return;
    }
    done=!pending;
}
bool result(const Entry& row,bool ok,const char* reason) {
    char s[208];
    snprintf(s,sizeof(s),"VIWorkshop: spawn id=%s verified=%d key=%016llX reason=%s",
             row.id.c_str(),int(ok),(unsigned long long)row.key,reason);
    logLine(s);
    return ok;
}
bool before(Entry& row) {
    if(!n15::canCheck()||!me().valid()||!n15::stockReady(n15::reference)){
        notifyText(g_zh?"载具目录尚未就绪，请读档后再试":"Vehicle catalog not ready. Load a save and try again.","Vehicle catalog not ready");
        return result(row,false,"unavailable");
    }
    if(catalog(row))return true;
    notifyText(g_zh?"尚未注册为可用载具，已取消生成":"Vehicle not registered. Spawn cancelled.","Vehicle is not registered");
    return result(row,false,"unregistered");
}
bool after(const Entry& row,Entity entity) {
    if(n15::owns(entity,row.key))return result(row,true,"ok");
    notifyText(g_zh?"未生成对应车型，已取消自动上车":"Requested vehicle not found. Auto-entry cancelled.","Requested vehicle not found");
    return result(row,false,"identity");
}
} // namespace workshop
