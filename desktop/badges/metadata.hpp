// Read and validate all directory data at VISE initialization. No file I/O
// or allocation in the actual model registration and discovery paths.
#pragma once
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <cwchar>
#include <string>
extern "C" IMAGE_DOS_HEADER __ImageBase;

namespace badges {
using U=uint32_t;
using K=uint64_t;
#ifdef WORKSHOP_COMBINED
constexpr U maxCars=33, maxRows=maxCars*3, section4=80, maxBytes=4096;
#else
constexpr U maxCars=32, maxRows=maxCars*3, section4=80, maxBytes=4096;
#endif
constexpr K reserved=0xffff56e7c92d3d03ULL;
struct Table {
    alignas(8) unsigned char data[maxBytes]{};
    U length{};
    K color{},normal{};
};
struct Row {
    char name[53]{};
    K key{};
    U cell{},count{};
    const Table* table{};
};
inline Table tables[maxCars]{};
inline Row rows[maxRows]{};
inline U count=0;
template<class T> T take(const unsigned char* p) {
    T result; std::memcpy(&result,p,sizeof result); return result;
}
inline U align(U n,U width){return (n+width-1)&~(width-1);}

// MurmurHash3 x64_128, lower 64 bits, as used by src/vise/01-contract.js.
// Names are already validated lowercase ASCII and at most 65 bytes long.
inline K rotate(K k,int n){return (k<<n)|(k>>(64-n));}
inline K finish(K k){
    k=(k^(k>>33))*0xff51afd7ed558ccdULL;
    k=(k^(k>>33))*0xc4ceb9fe1a85ec53ULL;
    return k^(k>>33);
}
inline K name64(const std::string& name){
    constexpr K a=0x87c37b91114253d5ULL,b=0x4cf5ad432745937fULL;
    K x=0,y=0;
    for(size_t at=0;at<name.size();at+=16){
        K words[2]{};
        const size_t left=name.size()-at;
        std::memcpy(words,name.data()+at,left<16?left:16);
        x^=rotate(words[0]*a,31)*b;
        if(left>=16)x=(rotate(x,27)+y)*5+0x52dce729U;
        y^=rotate(words[1]*b,33)*a;
        if(left>=16)y=(rotate(y,31)+x)*5+0x38495ab5U;
    }
    x^=name.size(); y^=name.size();
    return finish(x+y)+finish(x+2*y);
}

inline bool parse(Table& t,const std::string& id,Row* dest){
    auto b=t.data;
    const U length=t.length;
    const auto u=[&](U p){return take<U>(b+p);};
    const auto w=[&](U p){return take<uint16_t>(b+p);};
    const auto k=[&](U p){return take<K>(b+p);};
    const auto empty=[&](U a,U z){while(a<z)if(b[a++])return false;return true;};
    if(id.empty()||id.size()>48||id.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789_")!=std::string::npos)return false;
    if(length<384||length>maxBytes||length%16||std::memcmp(b,"9FPR",4)||u(4)!=length||u(8)!=length||
       u(12)||k(16)!=name64("vehicles_"+id+"_private")||w(24)!=0x7a00||w(26)!=2)return false;
    const U n=u(section4);
    if(n<2||n>256)return false;
    const U span=align(10+8*n,16),desc=section4+span,index=desc+96,values=index+24;
    U end=values+132,next=4096;
    if(end>length||u(28)!=span||u(32)!=4||u(36)!=3||u(40)!=0xd5c19f6b||u(44)!=0xf02||
       u(48)!=span||!empty(52,64)||u(64)!=4||u(68)||u(72)!=9||u(76)!=8+8*n||u(84)!=1||
       w(88+8*n)!=0x301||!empty(90+8*n,desc))return false;
    for(U i=1;i<n;++i)if(k(88+8*i)<=k(80+8*i))return false;
    t.color=k(88+8*(n-2)); t.normal=k(88+8*(n-1));
    if(t.color<=reserved||t.normal==~K(0))return false;
    constexpr K tags[]={0x73bcb72dce74f11fULL,0x97c27d974803ffecULL,0xba180afb232d1b4bULL,0xe0c12d7a5d4884c5ULL};
    constexpr U starts[]={0,24,48,108},widths[]={8,8,20,8};
    for(U i=0;i<4;++i){
        const U at=desc+24*i;
        if(k(at)!=tags[i]||u(at+8)!=3||u(at+12)!=starts[i]||u(at+16)!=widths[i]||u(at+20))return false;
    }
    bool used[256]{};
    const std::string names[3]={id,id+"_mid",id+"_hi"};
    for(U i=0;i<3;++i){
        for(U j=0;j<4;++j)if(w(index+8*i+2*j)!=i)return false;
        Row& row=dest[i];
        row.key=k(values+8*i);
        row.cell=values+24+8*i;
        row.count=w(row.cell+4);
        row.table=&t;
        if(!row.key||(i&&row.key<=dest[i-1].key)||row.count<2||row.count>n||
           u(row.cell)!=end-row.cell||w(row.cell+6)!=0x2000||end+row.count>length)return false;
        unsigned matches=0;
        for(const auto& name:names)if(name64(name)==row.key){
            std::memcpy(row.name,name.c_str(),name.size()+1); ++matches;
        }
        if(matches!=1)return false;
        for(U j=0;j<row.count;++j){
            U ord=b[end+j];
            if(ord>=n||(j&&ord<=b[end+j-1]))return false;
            used[ord]=true;
        }
        end+=row.count;
        if(U(b[end-2])!=n-2||U(b[end-1])!=n-1)return false;
        const U loc=values+48+20*i,cpu=u(loc),gpu=u(loc+4),at=align(end,8),pages=values+108+8*i;
        if(cpu<=6||gpu<=2||(cpu&65535)!=6||(gpu&65535)!=2||K(cpu)+gpu+8>(128u<<20)||
           u(loc+8)!=(cpu+gpu+8)/16||u(loc+12)!=next/16||u(loc+16)!=3||
           at+16>length||!empty(end,at)||u(pages)!=at-pages||u(pages+4)!=0x02080002)return false;
        for(U j=0;j<2;++j){
            const K size=u(loc+4*j)&~15u;
            if(k(at+8*j)!=((size>>4)|(size<<28)))return false;
        }
        end=at+16;
        next=align(next+cpu+gpu+8,4096);
    }
    for(U i=0;i<n;++i)if(!used[i])return false;
    return align(end,16)==length&&empty(end,length);
}

inline bool regularDirectory(const std::wstring& path){
    DWORD a=GetFileAttributesW(path.c_str());
    return a!=INVALID_FILE_ATTRIBUTES&&(a&FILE_ATTRIBUTE_DIRECTORY)&&!(a&FILE_ATTRIBUTE_REPARSE_POINT);
}
inline bool readFile(const std::wstring& path,unsigned char* buf,U capacity,U& length,bool headerOnly=false){
    HANDLE f=CreateFileW(path.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
    if(f==INVALID_HANDLE_VALUE)return false;
    BY_HANDLE_FILE_INFORMATION info{};
    DWORD got=0;
    bool ok=GetFileType(f)==FILE_TYPE_DISK&&GetFileInformationByHandle(f,&info)&&
        !(info.dwFileAttributes&(FILE_ATTRIBUTE_REPARSE_POINT|FILE_ATTRIBUTE_DIRECTORY))&&info.nNumberOfLinks==1&&
        !info.nFileSizeHigh&&info.nFileSizeLow>0&&
        (headerOnly?info.nFileSizeLow==16777728:info.nFileSizeLow<=capacity);
    if(ok){
        length=headerOnly?capacity:info.nFileSizeLow;
        ok=ReadFile(f,buf,length,&got,nullptr)&&got==length;
    }
    CloseHandle(f);
    return ok;
}
inline bool texture(const std::wstring& dir,K key,U dxgi){
    wchar_t file[32]{};
#ifdef WORKSHOP_COMBINED
    if(key==0xfffee626878db74cULL)std::wcscpy(file,L"\\790-roma-color.dgtex");
    else if(key==reserved)std::wcscpy(file,L"\\791-roma-normal.dgtex");
    else
#endif
    if(std::swprintf(file,32,L"\\%016llx.dgtex",static_cast<unsigned long long>(key))!=23)return false;
    unsigned char bytes[512]{};
    U length=0;
    if(!readFile(dir+file,bytes,sizeof bytes,length,true))return false;
    constexpr char path[]="data\\ttdb\\vehicles\\ttdb_vehicles.ttpf";
    const auto u=[&](U i){return take<U>(bytes+i);};
    if(std::memcmp(bytes,"DGTX",4)||u(4)!=2||u(8)!=2||u(12)!=65536||take<K>(bytes+16)!=key||
       u(24)!=0x01ffc7ff||u(28)!=(0x200001U|(dxgi<<3))||u(32)||u(36)||u(40)!=16777216||u(44)!=4||
       take<uint16_t>(bytes+176)!=sizeof(path)-1||std::memcmp(bytes+178,path,sizeof(path)-1))return false;
    for(U i=48;i<64;i+=4)if(u(i)!=4194304)return false;
    for(U i=64;i<176;++i)if(bytes[i])return false;
    for(U i=178+sizeof(path)-1;i<512;++i)if(bytes[i])return false;
    return true;
}
inline bool single(const std::wstring& directory,const wchar_t* raw){
    if(count>=maxRows)return false;
    const std::wstring file(raw);
    if(file.size()<9||file.size()>56||file.compare(file.size()-8,8,L".vibadge")!=0)return false;
    const std::wstring name=file.substr(0,file.size()-8);
    if(name.find_first_not_of(L"abcdefghijklmnopqrstuvwxyz0123456789_")!=std::wstring::npos)return false;
    Table& table=tables[count/3];
    if(!readFile(directory+L"\\"+file,table.data,maxBytes,table.length)||
       !parse(table,std::string(name.begin(),name.end()),rows+count)||
       !texture(directory,table.color,29)||!texture(directory,table.normal,28))return false;
    for(U j=0;j<count;++j){
        const Row& old=rows[j];
        if(old.table->color==table.color||old.table->normal==table.normal||
           old.table->normal==table.color||old.table->color==table.normal)return false;
        for(U i=0;i<3;++i)if(old.key==rows[count+i].key)return false;
    }
    count+=3;
    return true;
}
#ifdef WORKSHOP_COMBINED
#include "roma.hpp"
#endif
inline bool load(){
    count=0;
    wchar_t path[32768]{};
    DWORD n=GetModuleFileNameW(reinterpret_cast<HMODULE>(&__ImageBase),path,32768);
    if(!n||n>=32768)return false;
    std::wstring plugin(path,n);
    auto slash=plugin.rfind(L'\\');
    if(slash==std::wstring::npos)return false;
    plugin.resize(slash);
    slash=plugin.rfind(L'\\');
    if(slash==std::wstring::npos||_wcsicmp(plugin.c_str()+slash+1,L"plugins")||!regularDirectory(plugin))return false;
    const auto conflict=plugin+L"\\roma-deps.asi";
    if(GetModuleHandleW(L"roma-deps.asi")||GetFileAttributesW(conflict.c_str())!=INVALID_FILE_ATTRIBUTES)return false;
    if(GetLastError()!=ERROR_FILE_NOT_FOUND)return false;
    std::wstring directory=plugin.substr(0,slash);
#ifdef WORKSHOP_COMBINED
    auto old=plugin+L"\\workshop-badges.asi";
    if(GetModuleHandleW(L"workshop-badges.asi")||GetFileAttributesW(old.c_str())!=INVALID_FILE_ATTRIBUTES||
       GetLastError()!=ERROR_FILE_NOT_FOUND)return false;
    for(auto segment:{L"\\mods",L"\\textures"}){
        directory+=segment;
        if(!regularDirectory(directory))return false;
    }
    if(!roma(directory))return false;
    directory+=L"\\VI-Workshop";
    if(!regularDirectory(directory)){count=0;return false;}
#else
    for(auto segment:{L"\\mods",L"\\textures",L"\\VI-Workshop"}){
        directory+=segment;
        if(!regularDirectory(directory))return false;
    }
#endif
    WIN32_FIND_DATAW item{};
    auto h=FindFirstFileW((directory+L"\\*.vibadge").c_str(),&item);
#ifdef WORKSHOP_COMBINED
    if(h==INVALID_HANDLE_VALUE)count=0;
#endif
    if(h==INVALID_HANDLE_VALUE)return false;
    bool ok=true;
    do {
        if(!single(directory,item.cFileName)){ok=false;break;}
    } while(FindNextFileW(h,&item));
    if(GetLastError()!=ERROR_NO_MORE_FILES)ok=false;
    FindClose(h);
    if(!ok)count=0;
    return count>0;
}
} // namespace badges
