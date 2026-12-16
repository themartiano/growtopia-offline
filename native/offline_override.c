// Process-private patches that point the stock macOS Growtopia client at the
// local offline server. Nothing on disk is modified: every change is a
// copy-on-write edit of this process's memory.
//
// Patch sites are located by instruction signatures rather than fixed
// addresses, so ordinary client updates keep working as long as the patched
// code keeps its shape. Core offline-redirect sites must match uniquely;
// otherwise the client exits with status 78 before it can connect anywhere.
// Quality-of-life patches degrade gracefully with a warning when a newer
// client changes their code.
//
// Verified against Growtopia 5.62 (arm64). The signatures were originally
// derived from 5.55.

#include <mach-o/dyld.h>
#include <mach-o/getsect.h>
#include <mach-o/loader.h>
#include <mach/mach.h>
#include <mach/mach_vm.h>
#include <arpa/inet.h>
#include <objc/runtime.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>

#define LOG(...) fprintf(stderr, "[offline-override] " __VA_ARGS__)

extern void offline_disable_app_nap(void);
extern void offline_install_window_fallback(void);
extern int install_offline_paste(void *(*get_input)(void), uint32_t field,
                                 void (*dispatch)(void *, unsigned int));

// ---------------------------------------------------------------------------
// Image layout

static uintptr_t g_base;
static const uint32_t *g_text;
static size_t g_text_words;
static const char *g_cstring;
static size_t g_cstring_size;

static int locate_image(void) {
  for (uint32_t i = 0; i < _dyld_image_count(); ++i) {
    const struct mach_header *header = _dyld_get_image_header(i);
    if (header != NULL && header->filetype == MH_EXECUTE) {
      g_base = (uintptr_t)header;
      break;
    }
  }
  if (g_base == 0) return 0;
  const struct mach_header_64 *mh = (const struct mach_header_64 *)g_base;
  unsigned long size = 0;
  g_text = (const uint32_t *)getsectiondata(mh, "__TEXT", "__text", &size);
  g_text_words = size / 4;
  g_cstring = (const char *)getsectiondata(mh, "__TEXT", "__cstring", &size);
  g_cstring_size = size;
  return g_text != NULL && g_cstring != NULL;
}

static uintptr_t offset_of(const void *pointer) {
  return pointer == NULL ? 0 : (uintptr_t)pointer - g_base;
}

// ---------------------------------------------------------------------------
// Instruction signatures

typedef struct {
  uint32_t value;
  uint32_t mask;
} Word;

// Mask the PC-relative immediates (they move whenever code is relinked) and,
// for loose signatures, the unsigned load/store offsets (struct layouts drift
// between client versions).
static uint32_t auto_mask(uint32_t w, int loose) {
  if ((w & 0x7c000000) == 0x14000000) return 0xfc000000;  // b / bl
  if ((w & 0x1f000000) == 0x10000000) return 0x9f00001f;  // adr / adrp
  if ((w & 0xff000010) == 0x54000000) return 0xff00001f;  // b.cond
  if ((w & 0x7e000000) == 0x34000000) return 0xff00001f;  // cbz / cbnz
  if ((w & 0x7e000000) == 0x36000000) return 0xfff8001f;  // tbz / tbnz
  if ((w & 0x3b000000) == 0x18000000) return 0xff00001f;  // ldr literal
  if (loose && (w & 0x3b000000) == 0x39000000) return 0xffc003ff;
  return 0xffffffff;
}

static void words_from_bytes(const unsigned char *bytes, size_t length,
                             int loose, Word *out) {
  for (size_t i = 0; i < length / 4; ++i) {
    uint32_t w;
    memcpy(&w, bytes + i * 4, 4);
    out[i].value = w;
    out[i].mask = auto_mask(w, loose);
  }
}

// Returns the unique match, or NULL when there are zero or several.
static const uint32_t *find_unique(const Word *sig, size_t count,
                                   const uint32_t *from, size_t words,
                                   const char *label) {
  const uint32_t *found = NULL;
  int matches = 0;
  for (size_t i = 0; i + count <= words; ++i) {
    size_t k = 0;
    while (k < count && (from[i + k] & sig[k].mask) == (sig[k].value & sig[k].mask)) ++k;
    if (k == count) {
      if (++matches == 1) found = from + i;
    }
  }
  if (matches != 1) {
    LOG("signature '%s' matched %d sites\n", label, matches);
    return NULL;
  }
  return found;
}

static int64_t sign_extend(uint64_t value, int bits) {
  const uint64_t m = 1ULL << (bits - 1);
  return (int64_t)((value ^ m) - m);
}

static uintptr_t branch_target(const uint32_t *insn) {  // b / bl
  return (uintptr_t)insn + (uintptr_t)(sign_extend(*insn & 0x3ffffff, 26) * 4);
}
static uintptr_t cond_target(const uint32_t *insn) {  // b.cond / cbz
  return (uintptr_t)insn + (uintptr_t)(sign_extend((*insn >> 5) & 0x7ffff, 19) * 4);
}
static uintptr_t test_target(const uint32_t *insn) {  // tbz / tbnz
  return (uintptr_t)insn + (uintptr_t)(sign_extend((*insn >> 5) & 0x3fff, 14) * 4);
}
static uint32_t encode_b(const void *from, uintptr_t to) {
  const int64_t delta = ((int64_t)to - (int64_t)(uintptr_t)from) / 4;
  return 0x14000000u | ((uint32_t)delta & 0x3ffffffu);
}

// Resolve an adrp/add pair that materializes an address into `reg`, scanning
// forward from `start` for at most `limit` instructions.
static int references_address(const uint32_t *start, size_t limit,
                              uintptr_t address) {
  uintptr_t page[32] = {0};
  for (size_t i = 0; i < limit; ++i) {
    const uint32_t w = start[i];
    if ((w & 0x9f000000) == 0x90000000) {
      const uint64_t imm = ((uint64_t)((w >> 5) & 0x7ffff) << 2) | ((w >> 29) & 3);
      page[w & 31] = (((uintptr_t)(start + i)) & ~(uintptr_t)0xfff) +
                     (uintptr_t)(sign_extend(imm, 21) << 12);
    } else if ((w & 0xffc00000) == 0x91000000) {
      const uint32_t rn = (w >> 5) & 31;
      if (page[rn] != 0 && page[rn] + ((w >> 10) & 0xfff) == address) return 1;
    }
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Memory writes

static int write_bytes(void *target, const void *bytes, size_t length,
                       vm_prot_t restore) {
  const vm_size_t page_size = (vm_size_t)getpagesize();
  const mach_vm_address_t first = (uintptr_t)target & ~(page_size - 1);
  const mach_vm_address_t last =
      ((uintptr_t)target + length - 1) & ~(page_size - 1);
  const mach_vm_size_t span = last - first + page_size;
  if (mach_vm_protect(mach_task_self(), first, span, 0,
                      VM_PROT_READ | VM_PROT_WRITE | VM_PROT_COPY) != KERN_SUCCESS) {
    return 0;
  }
  memcpy(target, bytes, length);
  if (restore & VM_PROT_EXECUTE) {
    __builtin___clear_cache((char *)target, (char *)target + length);
  }
  const int ok = memcmp(target, bytes, length) == 0;
  return mach_vm_protect(mach_task_self(), first, span, 0, restore) ==
             KERN_SUCCESS && ok;
}

static int write_code(const uint32_t *target, const uint32_t *words,
                      size_t count) {
  return write_bytes((void *)target, words, count * 4,
                     VM_PROT_READ | VM_PROT_EXECUTE);
}

// ---------------------------------------------------------------------------
// Signatures (instruction bytes as they appear in the client)

// Media update gate: `ldp x8, x9, [xN, #pending]; cmp x8, x9; b.eq done;
// bl GetApp; ldrb w8, [x0, #flag]`. The branch is taken only when no CDN
// downloads are pending. Following it unconditionally accepts the genuine
// resources already installed in the app bundle.
static const Word kMediaGate[] = {
    {0xa9402408, 0xffc07c1f},  // ldp x8, x9, [xN, #imm]
    {0xeb09011f, 0xffffffff},  // cmp x8, x9
    {0x54000000, 0xff00001f},  // b.eq
    {0x94000000, 0xfc000000},  // bl GetApp
    {0x39400008, 0xffc003ff},  // ldrb w8, [x0, #imm]
};

// Inventory legality predicate (seed/flags2 deny list).
static const unsigned char kInventoryLegality[] = {
    0x68, 0x22, 0xa9, 0x9b, 0x08, 0x65, 0x40, 0xb9,
    0x08, 0x03, 0x98, 0x37, 0x20, 0x00, 0x80, 0x52,
    0x49, 0x3e, 0x84, 0x52, 0x7f, 0x02, 0x09, 0x6b};

static const unsigned char kPinchCamera[] = {
    0xff, 0x43, 0x01, 0xd1, 0xe9, 0x23, 0x02, 0x6d, 0xf4, 0x4f, 0x03,
    0xa9, 0xfd, 0x7b, 0x04, 0xa9, 0xfd, 0x03, 0x01, 0x91, 0xf4, 0x03,
    0x01, 0xaa, 0xf3, 0x03, 0x00, 0xaa, 0xe0, 0x03, 0x01, 0xaa, 0x08,
    0x8c, 0x44, 0xb8, 0x68, 0x00, 0x00, 0x35, 0x00, 0xe4, 0x00, 0x2f,
    0x6e, 0xc5, 0x0d, 0x94, 0x88, 0x5a, 0x40, 0xbd};

static const unsigned char kWheelCamera[] = {
    0xf4, 0x4f, 0xbe, 0xa9, 0xfd, 0x7b, 0x01, 0xa9, 0xfd, 0x43,
    0x00, 0x91, 0xf3, 0x03, 0x01, 0xaa, 0xe0, 0x03, 0x01, 0xaa,
    0x43, 0xff, 0x05, 0x94, 0x1f, 0xc0, 0x00, 0x71, 0xa1, 0x00,
    0x00, 0x54, 0x7f, 0x16, 0xeb, 0x97, 0x01, 0x00, 0x80, 0x52};

static const unsigned char kFtueTaskCompleted[] = {
    0x3f, 0x04, 0x00, 0x71, 0x0b, 0x03, 0x00, 0x54,
    0xf4, 0x4f, 0xbe, 0xa9, 0xfd, 0x7b, 0x01, 0xa9,
    0xfd, 0x43, 0x00, 0x91, 0xf3, 0x03, 0x01, 0xaa,
    0xf4, 0x03, 0x00, 0xaa, 0x14, 0x00, 0x00, 0x94,
    0xa0, 0x01, 0x00, 0x34, 0x88, 0x0a, 0x40, 0xf9,
    0x28, 0x01, 0x00, 0xb4, 0x69, 0x3e, 0x00, 0x12,
    0x0a, 0x35, 0x40, 0x79, 0x5f, 0x01, 0x09, 0x6b,
    0x68, 0x00, 0x00, 0x54, 0xc2, 0x00, 0x00, 0x54};

// Pause menu: `tbz w22, #0; bl; ldrb [x0,#a]; cmp w8,#1; b.ne; bl;
// ldrb [x0,#b]; tbnz w8, #0, back; bl GetApp; ldr w8, [x0,#level];
// cmp w8, #0x23; b.lt back` guards "Secure My Account".
static const unsigned char kPauseSecureAccount[] = {
    0xb6, 0x34, 0x00, 0x36, 0xc7, 0x1d, 0xfb, 0x97,
    0x08, 0x70, 0x4a, 0x39, 0x1f, 0x05, 0x00, 0x71,
    0x61, 0x11, 0x00, 0x54, 0xc3, 0x1d, 0xfb, 0x97,
    0x08, 0x74, 0x4a, 0x39, 0x08, 0x11, 0x00, 0x37,
    0xf9, 0xac, 0xe6, 0x97, 0x08, 0x20, 0x4c, 0xb9,
    0x1f, 0x8d, 0x00, 0x71, 0x8b, 0x10, 0x00, 0x54};

// App server-override string: `bl GetApp; ldrsb w8, [x0, #f+23];
// tbnz w8, #31; add x8, x0, #f`.
static const Word kServerOverride[] = {
    {0x94000000, 0xfc000000},
    {0x39c00008, 0xffc003ff},
    {0x37f80008, 0xfff8001f},
    {0x91000008, 0xffc003ff},
};

// -[MyOpenGLView keyDown:] character dispatch:
// `cmp w8, #0xfd; b.hi; bl GetBaseApp; ldr x0, [x0, #f]; mov x1, xN; bl D`.
static const Word kKeyDownDispatch[] = {
    {0x7103f51f, 0xffffffff},
    {0x54000008, 0xff00001f},
    {0x94000000, 0xfc000000},
    {0xf9400000, 0xffc003ff},
    {0xaa0003e1, 0xffe0ffff},
    {0x94000000, 0xfc000000},
};

// HTTP requests: `curl_easy_setopt(h, CURLOPT_PROTOCOLS, CURLPROTO_HTTPS)`.
// `mov w1, #43; bl setopt; mov w8, #2; str x8, [sp]; mov x0, x19;
// mov w1, #181; bl setopt`. Allowing plain HTTP lets the client reach the
// loopback login and configuration service.
static const Word kCurlProtocols[] = {
    {0x52800561, 0xffffffff},  // mov w1, #0x2b (CURLOPT_FAILONERROR)
    {0x94000000, 0xfc000000},
    {0x52800048, 0xffffffff},  // mov w8, #2 (CURLPROTO_HTTPS)
    {0xf90003e8, 0xffffffff},  // str x8, [sp]
    {0xaa1303e0, 0xffe0ffff},  // mov x0, xN
    {0x528016a1, 0xffffffff},  // mov w1, #0xb5 (CURLOPT_PROTOCOLS)
    {0x94000000, 0xfc000000},
};

// ---------------------------------------------------------------------------
// Located sites

typedef struct {
  const uint32_t *media_gate;
  const uint32_t *inventory;
  uintptr_t inventory_epilogue;
  const uint32_t *pinch;
  const uint32_t *wheel;
  const uint32_t *ftue;
  const uint32_t *curl_protocols;
  const uint32_t *pause_branch;
  uintptr_t pause_back;
  char *https_literal;
  char *server_data;
  size_t server_data_capacity;
  char *store_label;
  void *(*get_app)(void);
  uint32_t server_override_field;
  void *(*get_input)(void);
  uint32_t input_field;
  void (*dispatch)(void *, unsigned int);
} Sites;

static Sites g_sites;

static const uint32_t *find_bytes(const unsigned char *bytes, size_t length,
                                  int loose, const char *label) {
  Word sig[32];
  if (length / 4 > sizeof(sig) / sizeof(sig[0])) return NULL;
  words_from_bytes(bytes, length, loose, sig);
  return find_unique(sig, length / 4, g_text, g_text_words, label);
}

// A standalone C string literal (preceded and followed by NUL).
static char *find_literal(const char *text, const char *label) {
  const size_t length = strlen(text);
  char *found = NULL;
  int matches = 0;
  for (size_t i = 1; i + length < g_cstring_size; ++i) {
    if (g_cstring[i - 1] == '\0' && g_cstring[i + length] == '\0' &&
        memcmp(g_cstring + i, text, length) == 0) {
      if (++matches == 1) found = (char *)g_cstring + i;
    }
  }
  if (matches != 1) {
    LOG("literal '%s' matched %d times\n", label, matches);
    return NULL;
  }
  return found;
}

static char *find_server_data(size_t *capacity) {
  char *found = NULL;
  int matches = 0;
  for (size_t i = 1; i + 9 < g_cstring_size; ++i) {
    if (g_cstring[i - 1] != '\0' || memcmp(g_cstring + i, "loginurl|", 9) != 0) continue;
    const char *candidate = g_cstring + i;
    const size_t length = strnlen(candidate, g_cstring_size - i);
    if (memmem(candidate, length, "\nkey|", 5) && memmem(candidate, length, "\nport|", 6)) {
      if (++matches == 1) {
        found = (char *)candidate;
        *capacity = length;
      }
    }
  }
  if (matches != 1) {
    LOG("embedded server data matched %d times\n", matches);
    return NULL;
  }
  return found;
}

static int locate_sites(void) {
  Sites *s = &g_sites;

  // Required core sites: local media gate, GetApp, HTTP/HTTPS protocol
  // override, embedded server_data, and the App server-override string field.
  // If any of these fail to match uniquely, exit safely with 78.
  const uint32_t *gate = find_unique(kMediaGate, 5, g_text, g_text_words, "media gate");
  if (gate == NULL) return 0;
  s->media_gate = gate + 2;
  s->get_app = (void *(*)(void))branch_target(gate + 3);

  const uint32_t *curl = find_unique(kCurlProtocols, 7, g_text, g_text_words, "curl protocols");
  if (curl == NULL) return 0;
  s->curl_protocols = curl + 2;

  s->https_literal = find_literal("https", "https");
  s->server_data = find_server_data(&s->server_data_capacity);
  if (s->https_literal == NULL || s->server_data == NULL) return 0;

  // The App member that, when non-empty, makes the client use its embedded
  // bootstrap data (with this host) instead of the online server_data.php.
  int matches = 0;
  for (size_t i = 0; i + 4 <= g_text_words; ++i) {
    size_t k = 0;
    while (k < 4 && (g_text[i + k] & kServerOverride[k].mask) == kServerOverride[k].value) ++k;
    if (k != 4) continue;
    if (branch_target(g_text + i) != (uintptr_t)s->get_app) continue;
    const uint32_t flag = (g_text[i + 1] >> 10) & 0xfff;
    const uint32_t field = (g_text[i + 3] >> 10) & 0xfff;
    if (flag != field + 23) continue;
    if (!references_address(g_text + i, 48, (uintptr_t)s->server_data)) continue;
    s->server_override_field = field;
    ++matches;
  }
  if (matches != 1) {
    LOG("server override field matched %d sites\n", matches);
    return 0;
  }

  // Optional quality-of-life sites: if a newer client changes any of these,
  // log and skip them so offline play still works.
  const uint32_t *inventory = find_bytes(kInventoryLegality, sizeof(kInventoryLegality), 1, "inventory legality");
  if (inventory != NULL && ((inventory[2] & 0xfff8001f) == 0x37980008)) {
    s->inventory = inventory + 2;  // tbnz w8, #19, deny
    s->inventory_epilogue = test_target(s->inventory) + 4;  // past `mov w0, #1`
  } else {
    LOG("optional patch 'inventory legality' unavailable on this client build\n");
  }

  s->pinch = find_bytes(kPinchCamera, sizeof(kPinchCamera), 0, "pinch camera");
  if (s->pinch == NULL) LOG("optional patch 'pinch camera' unavailable on this client build\n");
  s->wheel = find_bytes(kWheelCamera, sizeof(kWheelCamera), 0, "wheel camera");
  if (s->wheel == NULL) LOG("optional patch 'wheel camera' unavailable on this client build\n");
  s->ftue = find_bytes(kFtueTaskCompleted, sizeof(kFtueTaskCompleted), 0, "tutorial tasks");
  if (s->ftue == NULL) LOG("optional patch 'tutorial tasks' unavailable on this client build\n");

  const uint32_t *pause = find_bytes(kPauseSecureAccount, sizeof(kPauseSecureAccount), 1, "pause account");
  if (pause != NULL) {
    s->pause_branch = pause + 7;
    s->pause_back = test_target(s->pause_branch);
  } else {
    LOG("optional patch 'pause account' unavailable on this client build\n");
  }

  s->store_label = find_literal("Store", "Store");
  if (s->store_label == NULL) LOG("optional patch 'store label' unavailable on this client build\n");

  Class view = objc_getClass("MyOpenGLView");
  Method key_down = view == Nil ? NULL : class_getInstanceMethod(view, sel_registerName("keyDown:"));
  if (key_down != NULL) {
    const uint32_t *imp = (const uint32_t *)(uintptr_t)method_getImplementation(key_down);
    const uint32_t *dispatch = find_unique(kKeyDownDispatch, 6, imp, 128, "key dispatch");
    if (dispatch != NULL) {
      s->get_input = (void *(*)(void))branch_target(dispatch + 2);
      s->input_field = ((dispatch[3] >> 10) & 0xfff) * 8;
      s->dispatch = (void (*)(void *, unsigned int))branch_target(dispatch + 5);
    } else {
      LOG("optional patch 'paste dispatch' unavailable on this client build\n");
    }
  } else {
    LOG("optional patch 'paste dispatch' unavailable on this client build\n");
  }
  return 1;
}

static void report_sites(void) {
  const Sites *s = &g_sites;
  LOG("media gate %#lx, inventory %#lx, pinch %#lx, wheel %#lx, ftue %#lx, "
      "pause %#lx, curl %#lx\n",
      offset_of(s->media_gate), offset_of(s->inventory), offset_of(s->pinch),
      offset_of(s->wheel), offset_of(s->ftue), offset_of(s->pause_branch),
      offset_of(s->curl_protocols));
  LOG("GetApp %#lx field %#x, input %#lx field %#x dispatch %#lx\n",
      offset_of((void *)s->get_app), s->server_override_field,
      offset_of((void *)s->get_input), s->input_field,
      offset_of((void *)s->dispatch));
  LOG("https %#lx, server data %#lx (%zu bytes), Store %#lx\n",
      offset_of(s->https_literal), offset_of(s->server_data),
      s->server_data_capacity, offset_of(s->store_label));
}

// ---------------------------------------------------------------------------
// Patches

static const char *offline_server_host(void) {
  const char *host = getenv("GROWTOPIA_OFFLINE_SERVER");
  if (host == NULL || host[0] == '\0') return "127.0.0.1";
  struct in_addr address;
  if (strlen(host) > 15 || inet_pton(AF_INET, host, &address) != 1 ||
      address.s_addr == htonl(INADDR_ANY) ||
      IN_MULTICAST(ntohl(address.s_addr))) {
    LOG("invalid offline server IPv4 address\n");
    return NULL;
  }
  return host;
}

// First-run screens (the age confirmation) fetch small configuration files
// from online services. Point those literals at the offline server instead.
// A missing literal just means a newer client no longer uses it.
static int redirect_online_url(const char *url, const char *host,
                               const char *path) {
  const size_t length = strlen(url);
  char *literal = NULL;
  for (size_t i = 1; i + length < g_cstring_size; ++i) {
    if (g_cstring[i - 1] == '\0' && memcmp(g_cstring + i, url, length + 1) == 0) {
      literal = (char *)g_cstring + i;
      break;
    }
  }
  if (literal == NULL) return 1;
  char replacement[256];
  memset(replacement, 0, sizeof(replacement));
  const int written = snprintf(replacement, sizeof(replacement),
                               "http://%s:17000%s", host, path);
  if (written <= 0 || (size_t)written > length) {
    LOG("redirect for %s does not fit\n", path);
    return 0;
  }
  if (!write_bytes(literal, replacement, length, VM_PROT_READ)) {
    LOG("redirect write failed for %s\n", path);
    return 0;
  }
  if (getenv("GROWTOPIA_OFFLINE_DEBUG") != NULL) LOG("debug: redirected %s\n", literal);
  return 1;
}

static int install_patches(const char *host) {
  const Sites *s = &g_sites;

  // Required core patches.
  // Media gate: b.eq -> b (same displacement).
  const uint32_t gate = encode_b(s->media_gate, cond_target(s->media_gate));
  if (!write_code(s->media_gate, &gate, 1)) { LOG("media gate write failed\n"); return 0; }
  const uint32_t protocols = 0x52800068;  // mov w8, #3 (HTTP | HTTPS)
  if (!write_code(s->curl_protocols, &protocols, 1)) { LOG("curl write failed\n"); return 0; }

  // Optional quality-of-life patches: warn and continue on failure.
  if (s->inventory != NULL) {
    // Inventory predicate: `mov w0, #0; b epilogue` for every valid record.
    const uint32_t legal[] = {0x52800000, encode_b(s->inventory + 1, s->inventory_epilogue)};
    if (!write_code(s->inventory, legal, 2)) LOG("optional inventory write failed\n");
  }
  const uint32_t ret = 0xd65f03c0;  // Camera gesture callbacks return immediately.
  if (s->pinch != NULL && !write_code(s->pinch, &ret, 1)) LOG("optional pinch write failed\n");
  if (s->wheel != NULL && !write_code(s->wheel, &ret, 1)) LOG("optional wheel write failed\n");
  if (s->ftue != NULL) {
    // Tutorial task query: `mov w0, #1; ret`.
    const uint32_t done[] = {0x52800020, 0xd65f03c0};
    if (!write_code(s->ftue, done, 2)) LOG("optional tutorial write failed\n");
  }
  if (s->pause_branch != NULL) {
    // Pause menu: skip "Secure My Account" and rejoin the Back button path.
    const uint32_t pause = encode_b(s->pause_branch, s->pause_back);
    if (!write_code(s->pause_branch, &pause, 1)) LOG("optional pause write failed\n");
  }

  // Relabel the pause menu's dead Store button to "Items" so players can open
  // the creative item browser directly from the UI (overridable via env var).
  if (s->store_label != NULL) {
    const char *env_label = getenv("GROWTOPIA_OFFLINE_STORE_LABEL");
    const char *label = (env_label != NULL && strlen(env_label) == 5) ? env_label : "Items";
    if (!write_bytes(s->store_label, label, 5, VM_PROT_READ)) {
      LOG("optional store label write failed\n");
    }
  }

  // Bootstrap data: the login web service lives on the offline server.
  char data[512];
  const int length = snprintf(
      data, sizeof(data),
      "loginurl|%s:17000\n"
      "key|3031323334353637383930313233343530313233343536373839303132333435\n"
      "iv|30313233343536373839303132333435\n"
      "hkey|41414242434344444545464641414242\n"
      "server|127.0.0.1\n"
      "port|16999\n"
      "type|1\n",
      host);
  if (length <= 0 || (size_t)length > s->server_data_capacity) {
    LOG("offline bootstrap data is too large\n");
    return 0;
  }
  char replacement[512];
  memset(replacement, 0, sizeof(replacement));
  memcpy(replacement, data, (size_t)length);
  if (!write_bytes(s->server_data, replacement, s->server_data_capacity,
                   VM_PROT_READ)) {
    LOG("bootstrap write failed\n");
    return 0;
  }
  // The login web view and token checks use this scheme literal. Plain HTTP
  // keeps the loopback login service simple.
  if (!write_bytes(s->https_literal, "http\0", 5, VM_PROT_READ)) {
    LOG("login scheme write failed\n");
    return 0;
  }
  if (!redirect_online_url("https://gamecfg-mob.ubi.com/profile/?epoch=1", host,
                           "/agegate/profile") ||
      !redirect_online_url("https://keyvalue-0-prod.houston-services.ubi.com/"
                           "public/get?product=com.ubisoft&key=privacy-v2",
                           host, "/agegate/privacy-v2")) {
    return 0;
  }
  if (s->get_input != NULL && s->dispatch != NULL) {
    if (!install_offline_paste(s->get_input, s->input_field, s->dispatch)) {
      LOG("optional paste hook failed\n");
    }
  }
  return 1;
}

// ---------------------------------------------------------------------------
// Launch proof: tell the local server this client was patched successfully.

static int is_lower_hex_token(const char *token) {
  if (token == NULL || strlen(token) != 64) return 0;
  for (size_t i = 0; i < 64; ++i) {
    const char c = token[i];
    if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) return 0;
  }
  return 1;
}

static int send_all(int fd, const char *bytes, size_t length) {
  size_t sent = 0;
  while (sent < length) {
    const ssize_t n = send(fd, bytes + sent, length - sent, 0);
    if (n <= 0) return 0;
    sent += (size_t)n;
  }
  return 1;
}

static int signal_patch_ready(const char *host) {
  const char *token = getenv("GROWTOPIA_OFFLINE_PATCH_TOKEN");
  if (!is_lower_hex_token(token)) {
    LOG("missing or malformed patch capability\n");
    return 0;
  }
  const int fd = socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0) return 0;
  const int enabled = 1;
  const struct timeval timeout = {.tv_sec = 2, .tv_usec = 0};
  (void)setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &enabled, sizeof(enabled));
  (void)setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &timeout, sizeof(timeout));
  (void)setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof(timeout));
  struct sockaddr_in address;
  memset(&address, 0, sizeof(address));
  address.sin_len = sizeof(address);
  address.sin_family = AF_INET;
  address.sin_port = htons(17000);
  if (inet_pton(AF_INET, host, &address.sin_addr) != 1 ||
      connect(fd, (const struct sockaddr *)&address, sizeof(address)) != 0) {
    close(fd);
    LOG("offline server is unavailable\n");
    return 0;
  }
  char request[320];
  const int length = snprintf(request, sizeof(request),
                              "POST /offline/patch-ready HTTP/1.1\r\n"
                              "Host: %s:17000\r\n"
                              "X-Growtopia-Patch-Token: %s\r\n"
                              "Content-Length: 0\r\n"
                              "Connection: close\r\n\r\n",
                              host, token);
  if (length <= 0 || (size_t)length >= sizeof(request) ||
      !send_all(fd, request, (size_t)length)) {
    close(fd);
    return 0;
  }
  char response[64];
  size_t received = 0;
  while (received < 12) {
    const ssize_t n = recv(fd, response + received, sizeof(response) - received, 0);
    if (n <= 0) break;
    received += (size_t)n;
  }
  close(fd);
  if (received < 12 || memcmp(response, "HTTP/1.1 204", 12) != 0) {
    LOG("patch-ready proof was rejected\n");
    return 0;
  }
  LOG("patch capability accepted locally\n");
  return 1;
}

// ---------------------------------------------------------------------------

static void *apply_server_override(void *unused) {
  (void)unused;
  const char *host = offline_server_host();
  const size_t host_length = strlen(host);
  const int debug = getenv("GROWTOPIA_OFFLINE_DEBUG") != NULL;
  unsigned long tick = 0;
  // The App singleton is allocated after library constructors run.
  for (;;) {
    unsigned char *app = g_sites.get_app();
    if (debug && tick++ % 2000 == 0) {
      LOG("debug: app=%p override-length=%d\n", (void *)app,
          app ? app[g_sites.server_override_field + 23] : -1);
    }
    if (app != NULL) {
      // libc++ short string: characters from byte 0, length in byte 23.
      unsigned char *value = app + g_sites.server_override_field;
      if (__atomic_load_n(value + 23, __ATOMIC_ACQUIRE) == 0) {
        memcpy(value, host, host_length);
        __atomic_store_n(value + 23, (unsigned char)host_length, __ATOMIC_RELEASE);
        LOG("offline server %s enabled\n", host);
      }
    }
    usleep(1000);
  }
  return NULL;
}

__attribute__((constructor)) static void start_override(void) {
  if (!locate_image() || !locate_sites()) {
    LOG("this Growtopia build is not supported; exiting safely\n");
    _exit(78);
  }
  if (getenv("GROWTOPIA_OFFLINE_CHECK") != NULL) {
    report_sites();
    LOG("compatible client\n");
    _exit(0);
  }
  const char *host = offline_server_host();
  if (host == NULL || !install_patches(host) || !signal_patch_ready(host)) {
    LOG("required patch failed; exiting safely\n");
    _exit(78);
  }
  LOG("local installed media accepted; tutorial tasks complete; "
      "gesture zoom disabled\n");
  offline_disable_app_nap();
  offline_install_window_fallback();
  pthread_t thread;
  if (pthread_create(&thread, NULL, apply_server_override, NULL) != 0) {
    LOG("could not create override thread\n");
    _exit(78);
  }
  pthread_detach(thread);
}
