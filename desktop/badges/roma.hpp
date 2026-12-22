// Included by metadata.hpp only in the combined build. Model references from
// the three pinned Roma 75 ZFTs. Each bit selects a local dictionary ordinal.
inline bool roma(const std::wstring& directory){
    constexpr K keys[]={
        0x15eb1198eb860ca4ULL,0x1918f352de57c135ULL,0x1d753fe1ff19bc1dULL,0x27b05e7f04248ab2ULL,
        0x2a56e284d28087e1ULL,0x2b2e7c8e8399cf04ULL,0x3efcdaa9ed559fe6ULL,0x4116631c15a651c8ULL,
        0x47f09698e6584251ULL,0x4ce71255af7ad576ULL,0x50fe368383bc5c42ULL,0x55c7132e8c9e65a8ULL,
        0x55e315ce9fcde317ULL,0x59e37243cf3994bcULL,0x5f1219707a13b732ULL,0x70fdc96dc6b44b63ULL,
        0x73f50e2d7b408bd7ULL,0x758e5f199a59e7bfULL,0x778a07d9d029c2b5ULL,0x78d93e08a015f5b5ULL,
        0x791610a0630895ebULL,0x8868fb8c6781d1c6ULL,0x8c2357fdd6632efaULL,0x8ce7e8a7bef07ce3ULL,
        0x92fbafc6bdfa6058ULL,0x94e676147e5fe739ULL,0x9516591515734bbeULL,0x9c3ecfb37a95577bULL,
        0x9fdffaaf9a5ea9a3ULL,0xa0de372babf1b538ULL,0xa30a0bf9b5171daeULL,0xa3f01a6695bbaf51ULL,
        0xa800afccf01aa36bULL,0xaa11d7a0b5c2973eULL,0xad54f974b44dd962ULL,0xb6682318e7cf2ec1ULL,
        0xb6e43b1906d0fcdcULL,0xb779c132fe254f7dULL,0xc4a2362855ad5c89ULL,0xc519947bda597c29ULL,
        0xc526ca4dfeace569ULL,0xc9490fac736ffb5aULL,0xceb5681549890f3eULL,0xd6de066bfe7f29bdULL,
        0xdeab88dce6db453eULL,0xdfd1daf8b106d06aULL,0xe2a94fec5fcbceb5ULL,0xeec71c7e36e5f055ULL,
        0xf271821605be5faeULL,0xf34f358b5d18aea3ULL,0xf42beb6f610978afULL,0xf79b07a417da9879ULL,
        0xfbc2b8d31c2f4684ULL,0xfcf01033b7e3fab1ULL,0xfffee626878db74cULL,0xffff56e7c92d3d03ULL
    };
    constexpr struct {const char* name; K key,mask; U size;} tiers[]={
        {"roma_mid",0x69b8982ee1e072bfULL,0xffffeff7ffffffULL,54},
        {"roma",    0xb9d9c1064519ac32ULL,0xd483e4dc543158ULL,25},
        {"roma_hi", 0xde20cb08796cd28dULL,0xfffffff7ffffffULL,55}
    };
    static_assert(sizeof(keys)==56*sizeof(K));
    for(U i=1;i<56;++i)if(keys[i-1]>=keys[i])return false;
    Table& t=tables[0];
    t.color=keys[54];t.normal=keys[55];
    if(!texture(directory,t.color,29)||!texture(directory,t.normal,28))return false;

    // The two consumers only access the section-4 count, stride and dictionary,
    // and the three relative-offset group cells. No archive or model payload.
    const auto put=[&](U at,U value){std::memcpy(t.data+at,&value,sizeof value);};
    put(section4,56);put(section4+4,1);
    std::memcpy(t.data+section4+8,keys,sizeof keys);
    put(section4+8+sizeof keys,0x0301);
    U end=796;
    K used=0;
    for(U i=0;i<3;++i){
        auto& r=rows[i];
        const auto& def=tiers[i];
        if(name64(def.name)!=def.key||def.mask>>56||(def.mask>>54)!=3)return false;
        std::strcpy(r.name,def.name);
        r.table=&t;r.key=def.key;r.cell=688+8*i;r.count=def.size;
        put(r.cell,end-r.cell);put(r.cell+4,0x20000000u|r.count);
        U start=end;
        for(U j=0;j<56;++j)if(def.mask&(K(1)<<j))t.data[end++]=static_cast<unsigned char>(j);
        if(end-start!=r.count)return false;
        used|=def.mask;
        end=align(end,8)+16;
    }
    t.length=align(end,16);
    if(t.length!=992||used!=(K(1)<<56)-1)return false;
    count=3;
    return true;
}
