#pragma once
#include <cstddef>
#include <cstdint>

namespace vehicle_profile {
// Windows x64 stock only. All offsets are relative to the loaded image.
// No search, relocation guesses or acceptance of another executable.
inline constexpr char game_hash[]="fc5f704c0ebf4fcb02e186360482f7c9ed4de7c253c847c74e1e0748970d6ed5";
inline constexpr std::uint32_t image_size=0x7fd0000, stamp=0x6b0e8c6f, entry=0x51bdbfc;
inline constexpr std::uintptr_t object_count=0x76df9b4, object_chunks=0x76df9a0;
// Both "Load failed" and "Failed to spawn" converge on this single call.
// A normal removal, even during a spawn, must not be suppressed.
inline constexpr std::uintptr_t failed_return=0x269477d, callback_return=0x268ce3a;
struct Witness {std::uintptr_t rva;const unsigned char* bytes;std::size_t size;};
inline constexpr unsigned char b0[]={64,85,87,72,141,172,36,168,254,255,255,72,129,236,88,2,0,0,72,139,5,79,133,238,4,72,51,196,72,137,133,16};
inline constexpr unsigned char b1[]={72,139,196,85,87,72,141,104,161,72,129,236,184,0,0,0,15,16,66,32,72,137,112,24,72,141,77,31,72,139,242,76};
inline constexpr unsigned char b2[]={76,139,220,85,83,65,84,73,141,171,216,252,255,255,72,129,236,16,4,0,0,72,139,5,172,80,238,4,72,51,196,72};
inline constexpr unsigned char b3[]={72,137,92,36,24,72,137,84,36,16,85,86,87,65,84,65,85,65,86,65,87,72,141,108,36,217,72,129,236,160,0,0};
inline constexpr unsigned char b4[]={64,86,65,86,72,131,236,40,72,141,177,144,3,0,0,72,137,108,36,72,255,70,20,64,50,237,139,70,8,76,139,241};
inline constexpr unsigned char b5[]={72,137,92,36,8,72,137,116,36,24,87,72,131,236,32,73,139,240,72,139,194,72,139,249,72,133,210,15,132,164,0,0};
inline constexpr unsigned char b6[]={72,137,92,36,8,72,137,108,36,16,72,137,116,36,24,72,137,124,36,32,65,86,72,131,236,48,72,139,233,73,139,240};
inline constexpr unsigned char b7[]={76,139,220,85,73,141,107,161,72,129,236,240,0,0,0,72,139,5,226,215,239,4,72,51,196,72,137,69,23,73,137,91};
inline constexpr unsigned char b8[]={64,85,65,85,65,87,72,131,236,64,76,139,234,72,139,233,232,43,132,254,255,73,141,77,56,232,82,123,124,0,132,192};
inline constexpr unsigned char b9[]={72,137,92,36,16,72,137,116,36,24,87,72,131,236,48,198,66,108,1,72,139,90,8,72,133,219,116,42,139,67,8,133};
inline constexpr unsigned char b10[]={68,139,65,4,69,133,192,116,78,139,1,133,192,120,72,59,5,95,117,136,4,125,64,153,15,183,210,3,194,139,200,15,183,192,43,194,193,249,16,72,152,72,99,201,72,141,20,64,72,139,5,41,117,136,4,72,139,12,200,72,141,4,209,72,133,192,116,19,68,57,64,16,117,13,247,64,8,0,0,0,48,117,4,72,139,0,195,51,192,195};
inline constexpr unsigned char b11[]={64,83,72,131,236,32,72,139,217,72,133,210,116,26,139,82,12,137,17,72,141,13,70,156,136,4,232,1,186,253,255,137};
inline constexpr unsigned char b12[]={72,139,129,216,0,0,0,72,137,2,72,139,194,195,204,204,72,137,92,36,32,86,72,131,236,32,72,139,89,16,72,139};
inline constexpr Witness witnesses[]={
    {0x2690380,b0,sizeof(b0)}, // manager
    {0x2678030,b1,sizeof(b1)}, // begin_load
    {0x2693820,b2,sizeof(b2)}, // spawn
    {0x26b3000,b3,sizeof(b3)}, // load
    {0x26a8150,b4,sizeof(b4)}, // destroy
    {0x269c490,b5,sizeof(b5)}, // callback
    {0x2691540,b6,sizeof(b6)}, // remove
    {0x267b0f0,b7,sizeof(b7)}, // save
    {0x2692cb0,b8,sizeof(b8)}, // cleanup
    {0x2691050,b9,sizeof(b9)}, // queue
    {0x2e58440,b10,sizeof(b10)}, // weak_get
    {0x2e55d30,b11,sizeof(b11)}, // weak_set
    {0x1beef80,b12,sizeof(b12)}, // entity_key
};

// PE unwind spans (and exact leaf functions). No base relocations in any span.
// The final five records bind the identity lookup and destruction dispatch chain.
struct Region {std::uintptr_t rva;std::uint32_t size;const char* sha256;};
inline constexpr Region regions[]={
    {0x2690380,0xbc4,"6ef65b6df2b3f02a3b66f092683f3b381bd6bf1cc2a45766f56504daee6e6fce"}, // manager
    {0x2678030,0x2ea,"f8be4b6c0dee29e3387a91beefbf9f41d060896e40b3925d9de363925eba19f0"}, // begin_load
    {0x2693820,0x1340,"945d13d1f5e69a241ef25bfca17eee33466443873b3587ba83d3642d9b6053f4"}, // spawn
    {0x26b3000,0x3ef,"9b61e4a362cc3fa4d119a0dca7721ea324bfdb785015598987ae6a9bbd8b98c6"}, // load
    {0x26a8150,0xb7,"5a7f090dfcd9f584633846535aa5ec1d1d0fdc9bd65855f314d19a614e74d1c5"}, // destroy
    {0x269c490,0xd7,"44fad7c56946dbe2b781d88068ae1c476e5d20e1e27379cc155753d8041e5b7a"}, // callback
    {0x2691540,0x1c3,"3b72df6e434dc0f7e7a38a02d3efcdb8981d7bfd7debe1442ea4cd3fac58f4d4"}, // remove
    {0x267b0f0,0x30a,"2e6b9fb53fc80486160aeb811f3b4c8333ff06cf4873a16038685a1f521dcf4b"}, // save
    {0x2692cb0,0x20a,"d9156d5493b63a4cda70939739fac4b3236479b8b86e200e4dafe411e5929306"}, // cleanup
    {0x2691050,0xf9,"d87577cc8c586ede5cc0bacf0e555567c07564732bd07a0540830435cf212408"}, // queue
    {0x2e58440,0x5a,"20e7bc1a1afed026ce327f9e2c366ef4ef2120113a20b7066f41a3be66098404"}, // weak_get
    {0x2e55d30,0x3b,"2a9959679ee0e8bea013ae874d71546479921247343219b330ddb8043a4fef6c"}, // weak_set
    {0x1beef80,0xe,"a943ec6aced3b2c70b2d28635c5e178f4174df6b51d8c4b069e01e742d840636"}, // entity_key
    {0x26ab5e0,0x8b,"5ba373d8d59681f67fbb2349f58bd8056c1796e047048c6131f6f5834e7e1199"}, // actor_identity
    {0x268cd90,0xc4,"f6373efd1c170595c36d19d8f87336568f65819a8615a1ee3d8c6b64c0278074"}, // notify_wrapper
    {0x29e3fe0,0x85,"f436f9f4a18b77c8fa1518110850f07f6207d1fecf7c11ce9182972ffeeb2e9e"}, // notify_thunk
    {0x1a9a250,0xbd,"a126d76b0e6eba2036ff13d88627cdda855b8796afefd9194ce972b314a459c5"}, // lookup_map
    {0x2695290,0x4d9,"0c4ae591be2c1c2f124cffd4a16344974c692a0c982af02cb4e78663190638ac"}, // tick
};
inline constexpr auto manager=witnesses[0].rva;
inline constexpr auto begin_load=witnesses[1].rva;
inline constexpr auto spawn=witnesses[2].rva;
inline constexpr auto load=witnesses[3].rva;
inline constexpr auto destroy=witnesses[4].rva;
inline constexpr auto callback=witnesses[5].rva;
inline constexpr auto remove=witnesses[6].rva;
inline constexpr auto save=witnesses[7].rva;
inline constexpr auto cleanup=witnesses[8].rva;
inline constexpr auto queue=witnesses[9].rva;
inline constexpr auto weak_get=witnesses[10].rva;
inline constexpr auto weak_set=witnesses[11].rva;
inline constexpr auto entity_key=witnesses[12].rva;
static_assert([] {
    for(std::size_t i=0;i<13;++i)if(witnesses[i].rva!=regions[i].rva)return false;
    return true;
}());
} // namespace vehicle_profile
