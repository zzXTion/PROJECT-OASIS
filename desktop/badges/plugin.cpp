// Vehicle Workshop. Based on the project’s Roma 65 adapter. VISE 0.9.0 plug-in, local 1.0.2.1 build only.
// The model bytes, file handles, texture requests, priority and lifetime stay
// in the game. These two synchronous lookups use validated model-specific directories.
// No file/stream operation (including the normal GetCollection path) sees a View.
#include "sdk/vise.h"
#include "metadata.hpp"
#include <atomic>
#include <cstdio>
#include <cstring>
#include <cstdint>
#include <cstdarg>

namespace {
using U = uint32_t;
using K = uint64_t;
constexpr K column=0x97C27D974803FFECull;
constexpr U rawVT=0x631cdd0, requestSite=0x528f337;
const unsigned& nrows=badges::count;
static_assert(sizeof(void*)==8);
using A=std::atomic<U>;
struct State {
    A handle{~0u}, stream{~0u}, registered{}, counted{}, queries{}, cells{}, sections{}, expanded{}, mismatches{};
};
struct View { const uintptr_t* methods; unsigned index; bool registration; };
struct List { U capacity, count; const K* data; };
struct Stats { U bound, counted, queries, cells, sections, expanded, errors; };
State states[badges::maxRows];
View registration[badges::maxRows], lookup[badges::maxRows];
uintptr_t methods[128]{}, base{};
std::atomic<bool> enabled{false};
const vise_host_api_v1* api{};
void *origReg{}, *origCollection{}, *origExpand{};
using Register=void(*)(U,U,void*);
using Collection=void*(*)(void*,U);
using Expand=void(*)(void*,U,List*);

template<class T> T read(const void* p) {
    T value;
    std::memcpy(&value,p,sizeof value);
    return value;
}
vise_str_view_t sv(const char* s) { return {s,std::strlen(s)}; }
void note(const char* fmt,...) {
    char msg[448];
    va_list vl;
    va_start(vl,fmt);
    std::vsnprintf(msg,sizeof msg,fmt,vl);
    va_end(vl);
    api->log(api->ctx,VISE_LOG_INFO,sv(msg));
}
const unsigned char* cell(unsigned i) { return badges::rows[i].table->data+badges::rows[i].cell; }
K expected(unsigned i,U j) {
    auto p=cell(i);
    auto ordinal=p[read<U>(p)+j];
    return read<K>(badges::rows[i].table->data+badges::section4+8+8u*ordinal);
}
// Only the archive-version, section and per-entry column queries occur in
// the two validated consumers. Both the table and the views have static lifetime.
U version(const View*) { return 9; }
const void* section(const View* v,uint16_t id) {
    if (id!=4) return nullptr;
    states[v->index].sections.fetch_add(1,std::memory_order_relaxed);
    return badges::rows[v->index].table->data+badges::section4;
}
const void* group(const View* v,K tag,U handle) {
    State& s=states[v->index];
    if (tag!=column || s.handle.load()!=handle) return nullptr;
    (v->registration?s.counted:s.cells).fetch_add(1,std::memory_order_relaxed);
    return cell(v->index);
}
bool raw(void* obj,U h) {
    return h<0xffff && obj && read<uintptr_t>(obj)==base+rawVT;
}
bool match(void* obj,U h,K& key) {
    if (!raw(obj,h)) return false;
    auto vt=reinterpret_cast<const unsigned char*>(base+rawVT);
    auto type=read<U(*)(void*,U)>(vt+0x2c0);
    auto hash=read<K(*)(void*,U)>(vt+0x2b8);
    if (type(obj,h)!=3u) return false;
    key=hash(obj,h);
    return true;
}
struct Sample { A h{~0u}; std::atomic<K> key{}; };
Sample samples[8];
A examined{};
void onRegister(U stream,U h,void* original) {
    void* source=original;
    K key{};
    if (enabled.load(std::memory_order_acquire) && (stream&0xfffffff)!=0xfffffff && match(original,h,key)) {
        U pos=examined.fetch_add(1);
        if(pos<8) { samples[pos].key=key; samples[pos].h=h; }
        for(unsigned i=0;i<nrows;++i) if (badges::rows[i].key==key) {
            State& s=states[i];
            s.stream=stream;
            s.handle=h;
            s.registered.fetch_add(1);
            source=&registration[i];
            break;
        }
    }
    reinterpret_cast<Register>(origReg)(stream,h,source);
}
void* metadataFor(void* obj,U h) {
    if (!enabled.load(std::memory_order_acquire) || !raw(obj,h)) return obj;
    for(unsigned i=0;i<nrows;++i) {
        State& s=states[i];
        if (s.handle.load()!=h || !s.counted.load()) continue;
        K key{};
        if (match(obj,h,key) && key==badges::rows[i].key) {
            s.queries.fetch_add(1);
            return &lookup[i];
        }
    }
    return obj;
}
__attribute__((noinline)) void* onCollection(void* registry,U h) {
    auto caller=reinterpret_cast<uintptr_t>(__builtin_return_address(0));
    void* obj=reinterpret_cast<Collection>(origCollection)(registry,h);
    if (caller!=base+requestSite) return obj;
    return metadataFor(obj,h);
}
void onExpand(void* obj,U h,List* list) {
    reinterpret_cast<Expand>(origExpand)(obj,h,list);
    for(unsigned i=0;i<nrows;++i) if (obj==&lookup[i]) {
        State& s=states[i];
        bool correct=list && list->data && list->count==badges::rows[i].count &&
                     list->capacity==list->count && s.handle.load()==h;
        for(U j=0;correct && j<list->count;++j) correct=list->data[j]==expected(i,j);
        (correct?s.expanded:s.mismatches).fetch_add(1);
        break;
    }
}

// Never write files, allocate memory or call the logger on the streaming path.
void VISE_CALL tick(void*,double) {
    static Stats last[badges::maxRows]{};
    static U shown=0;
    for(;shown<8 && samples[shown].h.load()!=~0u;++shown)
        note("[vw-badges] stage=zft raw=%u model_key=%016llX", samples[shown].h.load(),
             static_cast<unsigned long long>(samples[shown].key.load()));
    for(unsigned i=0;i<nrows;++i) {
        auto& s=states[i];
        Stats now{s.registered.load(),s.counted.load(),s.queries.load(),s.cells.load(),
                  s.sections.load(),s.expanded.load(),s.mismatches.load()};
        if (!std::memcmp(&now,&last[i],sizeof now)) continue;
        last[i]=now;
        note("[vw-badges] stage=%s model=%s raw=%u stream=%u keys=%u registered=%u counted=%u "
             "queries=%u cells=%u section4=%u expanded=%u mismatches=%u",
             now.errors?"mismatch":now.expanded?"expanded":now.queries?"query":"register",
             badges::rows[i].name,s.handle.load(),s.stream.load(),badges::rows[i].count,
             now.bound,now.counted,now.queries,now.cells,now.sections,now.expanded,now.errors);
    }
}
bool compatible(const vise_target_image_info_v1& m) {
    if (!m.base_address || m.image_size!=184995840u || m.coff_timestamp!=0x6af783d4u ||
        !m.build.data || m.build.len!=7 || std::memcmp(m.build.data,"1.0.2.1",7)) return false;
    // Version check on the entire metadata consumers as well as the slots
    // used to recognize loose ZFTs. Never attempt a different build/layout.
    constexpr struct {U start,length,signature;} regions[]={
        {0x258e3f1,0xd,0x3bf4e8ca},{0x518c3e0,0xda,0x4c3e43e2},
        {0x518c4c0,0x33,0x0bf1cc8f},{0x528f32c,0xd6,0xb4b4745c},
        {0x4657a0,0x111,0x4c15bb10},{0x4efc9f0,0x38,0xbda2db1e}
    };
    const auto image=reinterpret_cast<const unsigned char*>(m.base_address);
    for(auto r:regions) {
        U sum=2166136261u;
        for(U j=0;j<r.length;++j) sum=(sum^image[r.start+j])*16777619u;
        if(sum!=r.signature) return false;
    }
    if(read<uintptr_t>(image+rawVT+0x2b8)!=m.base_address+0x1fbf160 ||
       read<uintptr_t>(image+rawVT+0x2c0)!=m.base_address+0x2a89930) return false;
    return true;
}
vise_status_t install(U target,void* cb,void** orig) {
    uint8_t identity[16];
    std::memcpy(identity,reinterpret_cast<const void*>(base+target),sizeof identity);
    vise_hook_desc_v1 d{};
    d.size=sizeof d;
    d.target_rva=target;
    d.detour=cb;
    d.original=orig;
    d.expected=identity;
    d.expected_len=sizeof identity;
    vise_handle_t id{};
    vise_status_t status=api->register_hook(api->ctx,&d,&id);
    return status==VISE_OK && !*orig ? VISE_ERR_INTERNAL : status;
}
} // namespace

VISE_PLUGIN_ENTRY(const vise_host_api_v1 *host,vise_plugin_info_v1 *info) {
    if (!vise_host_compatible(host) || !info)
        return VISE_ERR_ABI_MISMATCH;
#ifdef WORKSHOP_COMBINED
    *info={sizeof(*info),VISE_ABI_MAJOR,VISE_ABI_MINOR,sv("workshop-combined"),sv("1.0.0"),sv("VI Vehicle Workshop")};
#else
    *info={sizeof(*info),VISE_ABI_MAJOR,VISE_ABI_MINOR,sv("workshop-badges"),sv("1.0.0"),sv("VI Vehicle Workshop")};
#endif
    if (!host->target_image || !host->register_tick || !host->register_hook || !host->log)
        return VISE_ERR_NOT_SUPPORTED;
    api=host;
    vise_target_image_info_v1 image{};
    image.size=sizeof image;
    if (host->target_image(host->ctx,&image)!=VISE_OK || !compatible(image) || !badges::load()) {
        note("[vw-badges] stage=disabled reason=unsupported_image_or_directory");
        return VISE_ERR_NOT_SUPPORTED;
    }
    base=image.base_address;
    methods[0x1d8/8]=reinterpret_cast<uintptr_t>(&version);
    methods[0x3e8/8]=reinterpret_cast<uintptr_t>(&section);
    methods[0x3f8/8]=reinterpret_cast<uintptr_t>(&group);
    for(unsigned i=0;i<nrows;++i) {
        registration[i]={methods,i,true};
        lookup[i]={methods,i,false};
    }
    vise_handle_t handle{};
    auto st=api->register_tick(api->ctx,&tick,nullptr,&handle);
    if(st!=VISE_OK) return st;
    // Inert unless the full path was accepted by the host. The registration
    // callback is installed last so a partial installation cannot mark models.
    auto ex=install(0x4657a0,reinterpret_cast<void*>(&onExpand),&origExpand);
    auto co=ex==VISE_OK?install(0x4efc9f0,reinterpret_cast<void*>(&onCollection),&origCollection):VISE_ERR_UNAVAILABLE;
    auto reg=co==VISE_OK?install(0x518c3e0,reinterpret_cast<void*>(&onRegister),&origReg):VISE_ERR_UNAVAILABLE;
    if (reg!=VISE_OK) {
        note("[vw-badges] stage=disabled expansion=%d collection=%d registration=%d",int(ex),int(co),int(reg));
        return VISE_OK; // Host retains the inert callbacks through shutdown.
    }
    enabled.store(true,std::memory_order_release);
    note("[vw-badges] stage=ready version=1.0.0 rows=%u",nrows);
    for(unsigned i=0;i<nrows;i+=3){
        const auto& r=badges::rows[i];
        note("[vw-badges] stage=directory model=%s diffuse=%016llX normal=%016llX",r.name,
            static_cast<unsigned long long>(r.table->color),static_cast<unsigned long long>(r.table->normal));
    }
    return VISE_OK;
}

VISE_PLUGIN_SHUTDOWN(const vise_host_api_v1*) {
    enabled.store(false,std::memory_order_release);
    tick(nullptr,0);
}
