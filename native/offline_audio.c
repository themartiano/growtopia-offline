#include <stdio.h>

// The inspected 5.55 client imports these FMOD 2.02 C++ entry points. Their
// ordinary C ABI includes the System pointer as its first argument.
extern int fmod_init(void *, int, unsigned int, void *)
    __asm__("__ZN4FMOD6System4initEijPv");
extern int fmod_set_output(void *, int)
    __asm__("__ZN4FMOD6System9setOutputE15FMOD_OUTPUTTYPE");

// FMOD_OUTPUTTYPE_NOSOUND preserves the realtime mixer, streams and channels
// without opening a hardware output. This library is injected only on request.
enum { FMOD_OUTPUTTYPE_NOSOUND = 2 };

static int silent_set_output(void *system, int requested_output) {
  (void)requested_output;
  return fmod_set_output(system, FMOD_OUTPUTTYPE_NOSOUND);
}

static int silent_init(void *system, int channels, unsigned int flags,
                       void *driver_data) {
  int result = fmod_set_output(system, FMOD_OUTPUTTYPE_NOSOUND);
  if (result != 0) {
    fputs("[offline-audio] unable to select silent output; audio initialization rejected\n", stderr);
    return result;
  }
  result = fmod_init(system, channels, flags, driver_data);
  if (result == 0) fputs("[offline-audio] FMOD silent output initialized\n", stderr);
  return result;
}

// dyld leaves references from the replacement image pointing at the original
// functions. Other images use these replacements, avoiding recursive calls.
__attribute__((used, section("__DATA,__interpose")))
static const struct { const void *replacement; const void *original; } overrides[] = {
    { (const void *)silent_set_output, (const void *)fmod_set_output },
    { (const void *)silent_init, (const void *)fmod_init },
};
