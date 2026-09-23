#include <mach-o/dyld.h>
#include <mach-o/loader.h>
#include <mach/mach.h>
#include <mach/mach_vm.h>
#include <arpa/inet.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>

// Growtopia 5.55 arm64 addresses, verified against the executable whose
// SHA-256 is checked by tools/launch-original-client.sh.
// Offset from the main Mach-O header (preferred address 0x100000000).
static const uintptr_t kGetAppSingletonOffset = 0x002dbf28ULL;
static const uintptr_t kServerOverrideOffset = 0xa40;
static const uintptr_t kLoginSchemeLiteralOffset = 0x0134b05bULL;
static const uintptr_t kEmbeddedServerDataOffset = 0x0134b17eULL;
static const uintptr_t kLoginSchemeOffset = 0x015af0d8ULL;
static const uintptr_t kMediaUpdateBranchOffset = 0x00413044ULL;
static const uintptr_t kInventoryLegalityOffset = 0x00a627f0ULL;
static const uintptr_t kPinchCameraCallbackOffset = 0x007f48a8ULL;
static const uintptr_t kWheelCameraCallbackOffset = 0x008164bcULL;
static const uintptr_t kFtueTaskCompletedOffset = 0x004621d4ULL;
static const uintptr_t kPauseSecureAccountBranchOffset = 0x00930b40ULL;
static const uintptr_t kPauseStoreLabelOffset = 0x0135db18ULL;
static const size_t kEmbeddedServerDataCapacity = 210;

static const unsigned char kMediaUpdateExpectedContext[] = {
    0x68, 0x26, 0x55, 0xa9, 0x1f, 0x01, 0x09, 0xeb, 0xc0, 0x02,
    0x00, 0x54, 0xb8, 0x23, 0xfb, 0x97, 0x08, 0xf4, 0x6f, 0x39};
static const unsigned char kInventoryLegalityExpectedContext[] = {
    0x68, 0x22, 0xa9, 0x9b, 0x08, 0x65, 0x40, 0xb9,
    0x08, 0x03, 0x98, 0x37, 0x20, 0x00, 0x80, 0x52,
    0x49, 0x3e, 0x84, 0x52, 0x7f, 0x02, 0x09, 0x6b};
static const unsigned char kPinchCameraExpectedContext[] = {
    0xff, 0x43, 0x01, 0xd1, 0xe9, 0x23, 0x02, 0x6d, 0xf4, 0x4f, 0x03,
    0xa9, 0xfd, 0x7b, 0x04, 0xa9, 0xfd, 0x03, 0x01, 0x91, 0xf4, 0x03,
    0x01, 0xaa, 0xf3, 0x03, 0x00, 0xaa, 0xe0, 0x03, 0x01, 0xaa, 0x08,
    0x8c, 0x44, 0xb8, 0x68, 0x00, 0x00, 0x35, 0x00, 0xe4, 0x00, 0x2f,
    0x6e, 0xc5, 0x0d, 0x94, 0x88, 0x5a, 0x40, 0xbd};
static const unsigned char kWheelCameraExpectedContext[] = {
    0xf4, 0x4f, 0xbe, 0xa9, 0xfd, 0x7b, 0x01, 0xa9, 0xfd, 0x43,
    0x00, 0x91, 0xf3, 0x03, 0x01, 0xaa, 0xe0, 0x03, 0x01, 0xaa,
    0x43, 0xff, 0x05, 0x94, 0x1f, 0xc0, 0x00, 0x71, 0xa1, 0x00,
    0x00, 0x54, 0x7f, 0x16, 0xeb, 0x97, 0x01, 0x00, 0x80, 0x52};
static const unsigned char kFtueTaskCompletedExpectedContext[] = {
    0x3f, 0x04, 0x00, 0x71, 0x0b, 0x03, 0x00, 0x54,
    0xf4, 0x4f, 0xbe, 0xa9, 0xfd, 0x7b, 0x01, 0xa9,
    0xfd, 0x43, 0x00, 0x91, 0xf3, 0x03, 0x01, 0xaa,
    0xf4, 0x03, 0x00, 0xaa, 0x14, 0x00, 0x00, 0x94,
    0xa0, 0x01, 0x00, 0x34, 0x88, 0x0a, 0x40, 0xf9,
    0x28, 0x01, 0x00, 0xb4, 0x69, 0x3e, 0x00, 0x12,
    0x0a, 0x35, 0x40, 0x79, 0x5f, 0x01, 0x09, 0x6b,
    0x68, 0x00, 0x00, 0x54, 0xc2, 0x00, 0x00, 0x54};
static const unsigned char kPauseSecureAccountExpectedContext[] = {
    0xb6, 0x34, 0x00, 0x36, 0xc7, 0x1d, 0xfb, 0x97,
    0x08, 0x70, 0x4a, 0x39, 0x1f, 0x05, 0x00, 0x71,
    0x61, 0x11, 0x00, 0x54, 0xc3, 0x1d, 0xfb, 0x97,
    0x08, 0x74, 0x4a, 0x39, 0x08, 0x11, 0x00, 0x37,
    0xf9, 0xac, 0xe6, 0x97, 0x08, 0x20, 0x4c, 0xb9,
    0x1f, 0x8d, 0x00, 0x71, 0x8b, 0x10, 0x00, 0x54};

static const char *offline_server_host(void) {
  const char *host = getenv("GROWTOPIA_OFFLINE_SERVER");
  if (host == NULL || host[0] == '\0') return "127.0.0.1";
  struct in_addr address;
  if (strlen(host) > 15 || inet_pton(AF_INET, host, &address) != 1 ||
      address.s_addr == htonl(INADDR_ANY) ||
      IN_MULTICAST(ntohl(address.s_addr))) {
    fputs("[offline-override] invalid offline server IPv4 address\n", stderr);
    return NULL;
  }
  return host;
}

static int build_local_server_data(char *output, size_t capacity,
                                   const char *host) {
  // The controller override below supplies the ENet host. Keep the bootstrap
  // fallback loopback-sized so even a 15-character login host fits in the
  // original 210-byte allocation; never overwrite adjacent client literals.
  const int length = snprintf(
      output, capacity,
      "loginurl|%s:17000\n"
      "key|3031323334353637383930313233343530313233343536373839303132333435\n"
      "iv|30313233343536373839303132333435\n"
      "hkey|41414242434344444545464641414242\n"
      "server|127.0.0.1\n"
      "port|16999\n"
      "type|1\n",
      host);
  return length > 0 && (size_t)length < capacity &&
         (size_t)length <= kEmbeddedServerDataCapacity;
}

typedef void *(*AppSingletonGetter)(void);
extern int install_offline_paste(uintptr_t image_base);

static int preflight_exact_build(uintptr_t image_base) {
  const unsigned char *media_target =
      (const unsigned char *)(image_base + kMediaUpdateBranchOffset);
  const unsigned char *inventory_target =
      (const unsigned char *)(image_base + kInventoryLegalityOffset);
  const unsigned char *pinch_camera_target =
      (const unsigned char *)(image_base + kPinchCameraCallbackOffset);
  const unsigned char *wheel_camera_target =
      (const unsigned char *)(image_base + kWheelCameraCallbackOffset);
  const unsigned char *ftue_task_completed_target =
      (const unsigned char *)(image_base + kFtueTaskCompletedOffset);
  const unsigned char *pause_secure_account_branch =
      (const unsigned char *)(image_base + kPauseSecureAccountBranchOffset);
  const unsigned char *pause_store_label =
      (const unsigned char *)(image_base + kPauseStoreLabelOffset);
  const unsigned char *scheme_literal =
      (const unsigned char *)(image_base + kLoginSchemeLiteralOffset);
  if (memcmp(media_target - 8, kMediaUpdateExpectedContext,
             sizeof(kMediaUpdateExpectedContext)) != 0 ||
      memcmp(inventory_target - 8, kInventoryLegalityExpectedContext,
             sizeof(kInventoryLegalityExpectedContext)) != 0 ||
      memcmp(pinch_camera_target, kPinchCameraExpectedContext,
             sizeof(kPinchCameraExpectedContext)) != 0 ||
      memcmp(wheel_camera_target, kWheelCameraExpectedContext,
             sizeof(kWheelCameraExpectedContext)) != 0 ||
      memcmp(ftue_task_completed_target, kFtueTaskCompletedExpectedContext,
             sizeof(kFtueTaskCompletedExpectedContext)) != 0 ||
      memcmp(pause_secure_account_branch - 0x1c,
             kPauseSecureAccountExpectedContext,
             sizeof(kPauseSecureAccountExpectedContext)) != 0 ||
      memcmp(pause_store_label, "Store", 6) != 0 ||
      memcmp(scheme_literal, "https", 5) != 0) {
    fputs("[offline-override] exact-build preflight failed\n", stderr);
    return 0;
  }
  return 1;
}

static int install_media_update_bypass(uintptr_t image_base) {
  // Growtopia normally compares the pending media vector's begin/end pointers
  // here and follows this branch only when no CDN downloads are required. The
  // pinned v5.33 item catalogue disagrees with 109 hashes from the installed
  // v5.55 Resources, even though those genuine local resources are sufficient
  // for the offline lab. Follow the client's own empty-list completion path so
  // it initializes base data and sends action|enter_game without networking.
  static const unsigned char replacement[] = {0x16, 0x00, 0x00, 0x14};
  unsigned char *target =
      (unsigned char *)(image_base + kMediaUpdateBranchOffset);
  if (memcmp(target - 8, kMediaUpdateExpectedContext,
             sizeof(kMediaUpdateExpectedContext)) != 0) {
    fputs("[offline-override] unexpected media-gate instruction\n", stderr);
    return 0;
  }

  const vm_size_t page_size = (vm_size_t)getpagesize();
  const mach_vm_address_t page =
      (mach_vm_address_t)((uintptr_t)target & ~(page_size - 1));
  kern_return_t result = mach_vm_protect(
      mach_task_self(), page, page_size, 0,
      VM_PROT_READ | VM_PROT_WRITE | VM_PROT_COPY);
  if (result != KERN_SUCCESS) {
    fprintf(stderr,
            "[offline-override] could not make media gate writable: %d\n",
            result);
    return 0;
  }

  memcpy(target, replacement, sizeof(replacement));
  __builtin___clear_cache((char *)target,
                          (char *)target + sizeof(replacement));

  if (memcmp(target, replacement, sizeof(replacement)) != 0) {
    fputs("[offline-override] media-gate write verification failed\n", stderr);
    (void)mach_vm_protect(mach_task_self(), page, page_size, 0,
                          VM_PROT_READ | VM_PROT_EXECUTE);
    return 0;
  }

  result = mach_vm_protect(mach_task_self(), page, page_size, 0,
                           VM_PROT_READ | VM_PROT_EXECUTE);
  if (result != KERN_SUCCESS) {
    fprintf(stderr,
            "[offline-override] could not restore media-gate protection: %d\n",
            result);
    return 0;
  }
  fputs("[offline-override] local installed media accepted\n", stderr);
  return 1;
}

static int install_inventory_legality_bypass(uintptr_t image_base) {
  // Preserve the predicate's null/range validation, then return "not illegal"
  // for every real catalogue record. This removes the compiled seed/flags2
  // deny list at all five call sites without weakening invalid-ID bounds.
  // mov w0, #0; b 0x100a62854 (the original predicate epilogue)
  static const unsigned char replacement[] = {
      0x00, 0x00, 0x80, 0x52, 0x18, 0x00, 0x00, 0x14};
  unsigned char *target =
      (unsigned char *)(image_base + kInventoryLegalityOffset);
  if (memcmp(target - 8, kInventoryLegalityExpectedContext,
             sizeof(kInventoryLegalityExpectedContext)) != 0) {
    fputs("[offline-override] unexpected inventory predicate instructions\n",
          stderr);
    return 0;
  }

  const vm_size_t page_size = (vm_size_t)getpagesize();
  const mach_vm_address_t page =
      (mach_vm_address_t)((uintptr_t)target & ~(page_size - 1));
  kern_return_t result = mach_vm_protect(
      mach_task_self(), page, page_size, 0,
      VM_PROT_READ | VM_PROT_WRITE | VM_PROT_COPY);
  if (result != KERN_SUCCESS) {
    fprintf(stderr,
            "[offline-override] could not make inventory predicate writable: %d\n",
            result);
    return 0;
  }
  memcpy(target, replacement, sizeof(replacement));
  __builtin___clear_cache((char *)target,
                          (char *)target + sizeof(replacement));
  if (memcmp(target, replacement, sizeof(replacement)) != 0) {
    fputs("[offline-override] inventory write verification failed\n", stderr);
    (void)mach_vm_protect(mach_task_self(), page, page_size, 0,
                          VM_PROT_READ | VM_PROT_EXECUTE);
    return 0;
  }
  result = mach_vm_protect(mach_task_self(), page, page_size, 0,
                           VM_PROT_READ | VM_PROT_EXECUTE);
  if (result != KERN_SUCCESS) {
    fprintf(stderr,
            "[offline-override] could not restore inventory predicate protection: %d\n",
            result);
    return 0;
  }
  fputs("[offline-override] valid catalogue inventory unlocked locally\n",
        stderr);
  return 1;
}

static int install_return_patch(uintptr_t image_base, uintptr_t offset,
                                const unsigned char *expected_context,
                                size_t expected_context_size,
                                const char *label) {
  // ret -- both callbacks have void return types and have not adjusted the
  // stack at their entry instruction, so returning immediately is balanced.
  static const unsigned char replacement[] = {0xc0, 0x03, 0x5f, 0xd6};
  unsigned char *target = (unsigned char *)(image_base + offset);
  if (memcmp(target, expected_context, expected_context_size) != 0) {
    fprintf(stderr, "[offline-override] unexpected %s instructions\n", label);
    return 0;
  }

  const vm_size_t page_size = (vm_size_t)getpagesize();
  const mach_vm_address_t page =
      (mach_vm_address_t)((uintptr_t)target & ~(page_size - 1));
  kern_return_t result = mach_vm_protect(
      mach_task_self(), page, page_size, 0,
      VM_PROT_READ | VM_PROT_WRITE | VM_PROT_COPY);
  if (result != KERN_SUCCESS) {
    fprintf(stderr, "[offline-override] could not make %s writable: %d\n",
            label, result);
    return 0;
  }

  memcpy(target, replacement, sizeof(replacement));
  __builtin___clear_cache((char *)target,
                          (char *)target + sizeof(replacement));
  if (memcmp(target, replacement, sizeof(replacement)) != 0) {
    fprintf(stderr, "[offline-override] %s write verification failed\n",
            label);
    (void)mach_vm_protect(mach_task_self(), page, page_size, 0,
                          VM_PROT_READ | VM_PROT_EXECUTE);
    return 0;
  }

  result = mach_vm_protect(mach_task_self(), page, page_size, 0,
                           VM_PROT_READ | VM_PROT_EXECUTE);
  if (result != KERN_SUCCESS) {
    fprintf(stderr,
            "[offline-override] could not restore %s protection: %d\n",
            label, result);
    return 0;
  }
  return 1;
}

static int install_camera_input_suppression(uintptr_t image_base) {
  // Keep AppKit's wheel event and the engine's general input fanout intact so
  // inventory/dialog scrolling still works. Disable only the camera callbacks
  // registered for OnPinchMod and GUI mouse-wheel input. OnZoomCamera is a
  // distinct variant handler and continues to power the local /zoom command.
  if (!install_return_patch(
          image_base, kPinchCameraCallbackOffset,
          kPinchCameraExpectedContext, sizeof(kPinchCameraExpectedContext),
          "pinch-camera callback") ||
      !install_return_patch(
          image_base, kWheelCameraCallbackOffset,
          kWheelCameraExpectedContext, sizeof(kWheelCameraExpectedContext),
          "wheel-camera callback")) {
    return 0;
  }
  fputs("[offline-override] local gesture camera zoom disabled\n", stderr);
  return 1;
}

static int install_ftue_completion_bypass(uintptr_t image_base) {
  // The offline server intentionally has no online FTUE task graph. Mark the
  // exact client-side task-completion query true so Quit, Store/Items and the
  // other ordinary pause controls are not hidden behind task IDs that can
  // never arrive locally.
  static const unsigned char replacement[] = {
      0x20, 0x00, 0x80, 0x52,  // mov w0, #1
      0xc0, 0x03, 0x5f, 0xd6}; // ret
  unsigned char *target =
      (unsigned char *)(image_base + kFtueTaskCompletedOffset);
  if (memcmp(target, kFtueTaskCompletedExpectedContext,
             sizeof(kFtueTaskCompletedExpectedContext)) != 0) {
    fputs("[offline-override] unexpected FTUE completion instructions\n",
          stderr);
    return 0;
  }

  const vm_size_t page_size = (vm_size_t)getpagesize();
  const mach_vm_address_t page =
      (mach_vm_address_t)((uintptr_t)target & ~(page_size - 1));
  kern_return_t result = mach_vm_protect(
      mach_task_self(), page, page_size, 0,
      VM_PROT_READ | VM_PROT_WRITE | VM_PROT_COPY);
  if (result != KERN_SUCCESS) {
    fprintf(stderr,
            "[offline-override] could not make FTUE completion writable: %d\n",
            result);
    return 0;
  }
  memcpy(target, replacement, sizeof(replacement));
  __builtin___clear_cache((char *)target,
                          (char *)target + sizeof(replacement));
  if (memcmp(target, replacement, sizeof(replacement)) != 0) {
    fputs("[offline-override] FTUE-completion write verification failed\n",
          stderr);
    (void)mach_vm_protect(mach_task_self(), page, page_size, 0,
                          VM_PROT_READ | VM_PROT_EXECUTE);
    return 0;
  }
  result = mach_vm_protect(mach_task_self(), page, page_size, 0,
                           VM_PROT_READ | VM_PROT_EXECUTE);
  if (result != KERN_SUCCESS) {
    fprintf(stderr,
            "[offline-override] could not restore FTUE protection: %d\n",
            result);
    return 0;
  }
  fputs("[offline-override] local tutorial tasks marked complete\n", stderr);
  return 1;
}

static int install_pause_items_label(uintptr_t image_base) {
  // The native pause menu's Store button is otherwise dead offline. Keep its
  // proven action/placement, but relabel the same five-byte literal to Items;
  // the local server routes action|store from pausemenu to the item browser.
  static const unsigned char expected[] = {'S', 't', 'o', 'r', 'e', '\0'};
  static const unsigned char replacement[] = {'I', 't', 'e', 'm', 's'};
  unsigned char *target =
      (unsigned char *)(image_base + kPauseStoreLabelOffset);
  if (memcmp(target, expected, sizeof(expected)) != 0) {
    fputs("[offline-override] unexpected pause Store label\n", stderr);
    return 0;
  }
  const vm_size_t page_size = (vm_size_t)getpagesize();
  const mach_vm_address_t page =
      (mach_vm_address_t)((uintptr_t)target & ~(page_size - 1));
  kern_return_t result = mach_vm_protect(
      mach_task_self(), page, page_size, 0,
      VM_PROT_READ | VM_PROT_WRITE | VM_PROT_COPY);
  if (result != KERN_SUCCESS) {
    fprintf(stderr,
            "[offline-override] could not make pause label writable: %d\n",
            result);
    return 0;
  }
  memcpy(target, replacement, sizeof(replacement));
  if (memcmp(target, "Items", 6) != 0) {
    fputs("[offline-override] pause-label write verification failed\n",
          stderr);
    (void)mach_vm_protect(mach_task_self(), page, page_size, 0, VM_PROT_READ);
    return 0;
  }
  result = mach_vm_protect(mach_task_self(), page, page_size, 0, VM_PROT_READ);
  if (result != KERN_SUCCESS) {
    fprintf(stderr,
            "[offline-override] could not restore pause-label protection: %d\n",
            result);
    return 0;
  }
  fputs("[offline-override] pause Store relabeled Items\n", stderr);
  return 1;
}

static int install_pause_account_button_suppression(uintptr_t image_base) {
  // An offline identity has no remotely secured account. At this exact menu
  // branch the stock client conditionally builds "Secure My Account" and then
  // rejoins the ordinary Back-button path at 0x100930d60. Follow that existing
  // target unconditionally; Respawn, Options, Items, Exit World, and Back are
  // left untouched.
  static const unsigned char expected[] = {0x08, 0x11, 0x00, 0x37};
  static const unsigned char replacement[] = {0x88, 0x00, 0x00, 0x14};
  unsigned char *target =
      (unsigned char *)(image_base + kPauseSecureAccountBranchOffset);
  if (memcmp(target - 0x1c, kPauseSecureAccountExpectedContext,
             sizeof(kPauseSecureAccountExpectedContext)) != 0 ||
      memcmp(target, expected, sizeof(expected)) != 0) {
    fputs("[offline-override] unexpected pause account-button branch\n",
          stderr);
    return 0;
  }

  const vm_size_t page_size = (vm_size_t)getpagesize();
  const mach_vm_address_t page =
      (mach_vm_address_t)((uintptr_t)target & ~(page_size - 1));
  kern_return_t result = mach_vm_protect(
      mach_task_self(), page, page_size, 0,
      VM_PROT_READ | VM_PROT_WRITE | VM_PROT_COPY);
  if (result != KERN_SUCCESS) {
    fprintf(stderr,
            "[offline-override] could not make pause account branch writable: %d\n",
            result);
    return 0;
  }
  memcpy(target, replacement, sizeof(replacement));
  __builtin___clear_cache((char *)target,
                          (char *)target + sizeof(replacement));
  if (memcmp(target, replacement, sizeof(replacement)) != 0) {
    fputs("[offline-override] pause account-branch write verification failed\n",
          stderr);
    (void)mach_vm_protect(mach_task_self(), page, page_size, 0,
                          VM_PROT_READ | VM_PROT_EXECUTE);
    return 0;
  }
  result = mach_vm_protect(mach_task_self(), page, page_size, 0,
                           VM_PROT_READ | VM_PROT_EXECUTE);
  if (result != KERN_SUCCESS) {
    fprintf(stderr,
            "[offline-override] could not restore pause account-branch protection: %d\n",
            result);
    return 0;
  }
  fputs("[offline-override] online account pause action hidden\n", stderr);
  return 1;
}

static int is_lower_hex_token(const char *token) {
  if (token == NULL || strlen(token) != 64) return 0;
  for (size_t index = 0; index < 64; ++index) {
    const char byte = token[index];
    if (!((byte >= '0' && byte <= '9') || (byte >= 'a' && byte <= 'f'))) {
      return 0;
    }
  }
  return 1;
}

static int send_all(int socket_fd, const char *bytes, size_t length) {
  size_t sent = 0;
  while (sent < length) {
    const ssize_t amount = send(socket_fd, bytes + sent, length - sent, 0);
    if (amount <= 0) return 0;
    sent += (size_t)amount;
  }
  return 1;
}

static int signal_patch_ready(void) {
  const char *token = getenv("GROWTOPIA_OFFLINE_PATCH_TOKEN");
  const char *host = offline_server_host();
  if (host == NULL) return 0;
  if (!is_lower_hex_token(token)) {
    fputs("[offline-override] missing or malformed patch capability\n", stderr);
    return 0;
  }

  const int socket_fd = socket(AF_INET, SOCK_STREAM, 0);
  if (socket_fd < 0) {
    fputs("[offline-override] could not create patch-ready socket\n", stderr);
    return 0;
  }
  const int enabled = 1;
  const struct timeval timeout = {.tv_sec = 2, .tv_usec = 0};
  (void)setsockopt(socket_fd, SOL_SOCKET, SO_NOSIGPIPE, &enabled,
                   sizeof(enabled));
  (void)setsockopt(socket_fd, SOL_SOCKET, SO_SNDTIMEO, &timeout,
                   sizeof(timeout));
  (void)setsockopt(socket_fd, SOL_SOCKET, SO_RCVTIMEO, &timeout,
                   sizeof(timeout));

  struct sockaddr_in address;
  memset(&address, 0, sizeof(address));
  address.sin_len = sizeof(address);
  address.sin_family = AF_INET;
  address.sin_port = htons(17000);
  if (inet_pton(AF_INET, host, &address.sin_addr) != 1 ||
      connect(socket_fd, (const struct sockaddr *)&address, sizeof(address)) !=
          0) {
    close(socket_fd);
    fputs("[offline-override] patch-ready server is unavailable\n", stderr);
    return 0;
  }

  const char *profile_name = getenv("GROWTOPIA_OFFLINE_PROFILE");
  char profile_header[96] = "";
  if (profile_name != NULL) {
    const size_t length = strlen(profile_name);
    if (length == 0 || length > 32) {
      close(socket_fd);
      fputs("[offline-override] invalid local profile name\n", stderr);
      return 0;
    }
    for (size_t i = 0; i < length; ++i) {
      const unsigned char c = (unsigned char)profile_name[i];
      if (!((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
            (c >= '0' && c <= '9') || c == '_' || c == '-')) {
        close(socket_fd);
        fputs("[offline-override] invalid local profile name\n", stderr);
        return 0;
      }
    }
    (void)snprintf(profile_header, sizeof(profile_header),
                   "X-Growtopia-Local-Profile: %s\r\n", profile_name);
  }
  char request[416];
  const int request_length = snprintf(
      request, sizeof(request),
      "POST /offline/patch-ready HTTP/1.1\r\n"
      "Host: %s:17000\r\n"
      "X-Growtopia-Patch-Token: %s\r\n"
      "%s"
      "Content-Length: 0\r\n"
      "Connection: close\r\n\r\n",
      host, token, profile_header);
  if (request_length <= 0 || (size_t)request_length >= sizeof(request) ||
      !send_all(socket_fd, request, (size_t)request_length)) {
    close(socket_fd);
    fputs("[offline-override] could not send patch-ready proof\n", stderr);
    return 0;
  }

  char response[64];
  size_t response_length = 0;
  while (response_length < 12) {
    const ssize_t amount = recv(socket_fd, response + response_length,
                                sizeof(response) - response_length, 0);
    if (amount <= 0) break;
    response_length += (size_t)amount;
  }
  close(socket_fd);
  if (response_length < 12 || memcmp(response, "HTTP/1.1 204", 12) != 0) {
    fputs("[offline-override] patch-ready proof was rejected\n", stderr);
    return 0;
  }
  fputs("[offline-override] patch capability accepted locally\n", stderr);
  return 1;
}

static int install_local_server_data(uintptr_t image_base) {
  const char *host = offline_server_host();
  char server_data[211];
  if (host == NULL ||
      !build_local_server_data(server_data, sizeof(server_data), host)) {
    fputs("[offline-override] offline bootstrap data is too large\n", stderr);
    return 0;
  }
  const size_t server_data_length = strlen(server_data);
  unsigned char *target =
      (unsigned char *)(image_base + kEmbeddedServerDataOffset);
  unsigned char *scheme_literal =
      (unsigned char *)(image_base + kLoginSchemeLiteralOffset);
  if (memcmp(scheme_literal, "https", 5) != 0) {
    fputs("[offline-override] unexpected login scheme literal\n", stderr);
    return 0;
  }
  const vm_size_t page_size = (vm_size_t)getpagesize();
  const mach_vm_address_t page =
      (mach_vm_address_t)((uintptr_t)target & ~(page_size - 1));

  kern_return_t result = mach_vm_protect(
      mach_task_self(), page, page_size, 0,
      VM_PROT_READ | VM_PROT_WRITE | VM_PROT_COPY);
  if (result != KERN_SUCCESS) {
    fprintf(stderr,
            "[offline-override] could not make bootstrap data writable: %d\n",
            result);
    return 0;
  }

  memset(target, 0, kEmbeddedServerDataCapacity + 1);
  memcpy(target, server_data, server_data_length);

  // The token URL builder lazily copies this exact literal before our monitor
  // thread can observe its destination string. Change the process-private
  // initializer itself so the very first loopback request is plain HTTP.
  memcpy(scheme_literal, "http", 4);
  scheme_literal[4] = '\0';

  if (memcmp(target, server_data, server_data_length) != 0 ||
      memcmp(scheme_literal, "http\0", 5) != 0) {
    fputs("[offline-override] bootstrap write verification failed\n", stderr);
    (void)mach_vm_protect(mach_task_self(), page, page_size, 0,
                          VM_PROT_READ | VM_PROT_EXECUTE);
    return 0;
  }

  result = mach_vm_protect(mach_task_self(), page, page_size, 0,
                           VM_PROT_READ | VM_PROT_EXECUTE);
  if (result != KERN_SUCCESS) {
    fprintf(stderr,
            "[offline-override] could not restore bootstrap protection: %d\n",
            result);
    return 0;
  }
  return 1;
}

static void *install_override(void *unused) {
  (void)unused;

  uintptr_t image_base = 0;
  const uint32_t image_count = _dyld_image_count();
  for (uint32_t index = 0; index < image_count; ++index) {
    const struct mach_header *header = _dyld_get_image_header(index);
    if (header != NULL && header->filetype == MH_EXECUTE) {
      image_base = (uintptr_t)header;
      break;
    }
  }

  if (image_base == 0) {
    fputs("[offline-override] could not locate the main executable\n", stderr);
    return NULL;
  }

  if (!preflight_exact_build(image_base) ||
      !install_media_update_bypass(image_base) ||
      !install_inventory_legality_bypass(image_base) ||
      !install_camera_input_suppression(image_base) ||
      !install_ftue_completion_bypass(image_base) ||
      !install_pause_items_label(image_base) ||
      !install_pause_account_button_suppression(image_base) ||
      !install_offline_paste(image_base) ||
      !signal_patch_ready() || !install_local_server_data(image_base)) {
    fputs("[offline-override] required exact-build patch failed; exiting safely\n",
          stderr);
    _exit(78);
  }

  AppSingletonGetter get_app_singleton =
      (AppSingletonGetter)(image_base + kGetAppSingletonOffset);
  unsigned char *login_scheme =
      (unsigned char *)(image_base + kLoginSchemeOffset);
  fputs("[offline-override] waiting for the online controller\n", stderr);

  // The singleton is allocated after injected-library constructors run. Wait
  // for the app to publish it, without delaying the main/UI thread.
  int announced = 0;
  for (;;) {
    void *singleton = get_app_singleton();
    if (singleton != NULL) {
      unsigned char *value =
          (unsigned char *)singleton + kServerOverrideOffset;

      // This build uses libc++'s 24-byte alternate-layout short string:
      // characters begin at byte 0 and the short length is byte 23. The same
      // member later replaces the parsed host, so it must contain the actual
      // hostname rather than a boolean sentinel.
      if (__atomic_load_n(value + 23, __ATOMIC_ACQUIRE) == 0) {
        const char *host = offline_server_host();
        if (host == NULL) _exit(78);
        const size_t host_length = strlen(host);
        memcpy(value, host, host_length);
        __atomic_store_n(value + 23, (unsigned char)host_length,
                         __ATOMIC_RELEASE);
        if (!announced) {
          fprintf(stderr, "[offline-override] Growtopia 5.55 offline server %s enabled\n", host);
          announced = 1;
        }
      }
    }

    if (__atomic_load_n(login_scheme + 23, __ATOMIC_ACQUIRE) == 5 &&
        memcmp(login_scheme, "https", 5) == 0) {
      memcpy(login_scheme, "http", 4);
      login_scheme[4] = '\0';
      __atomic_store_n(login_scheme + 23, 4, __ATOMIC_RELEASE);
      fputs("[offline-override] local login transport enabled\n", stderr);
    }
    usleep(1000);
  }
}

__attribute__((constructor)) static void start_override_thread(void) {
  pthread_t thread;
  if (pthread_create(&thread, NULL, install_override, NULL) == 0) {
    pthread_detach(thread);
  } else {
    fputs("[offline-override] could not create initializer thread\n", stderr);
  }
}
