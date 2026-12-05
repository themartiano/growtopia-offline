import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { REFERENCE_APP } from "./fixtures.mjs";

const frameworks = `${REFERENCE_APP}/Contents/Frameworks`;
const fmod = join(frameworks, "libfmod.dylib");
const source = new URL("../native/offline_audio.c", import.meta.url).pathname;

test("opt-in silent output keeps the real FMOD mixer alive and prevents output changes without changing normal launches", {
  skip: process.platform !== "darwin" || process.arch !== "arm64" || !existsSync(fmod),
}, () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-silent-audio-"));
  const run = (command, args, options = {}) => {
    const result = spawnSync(command, args, { encoding: "utf8", timeout: 30_000, ...options });
    assert.equal(result.status, 0, `${result.error ?? ""}\n${result.stdout}\n${result.stderr}`);
    return result;
  };
  try {
    const library = join(directory, "silent.dylib");
    const probe = join(directory, "probe.c");
    const executable = join(directory, "probe");
    writeFileSync(probe, `
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
extern int FMOD_System_Create(void **, unsigned int);
extern int FMOD_System_GetOutput(void *, int *);
extern int FMOD_System_Update(void *);
extern int FMOD_System_Release(void *);
extern int init(void *, int, unsigned int, void *) __asm__("__ZN4FMOD6System4initEijPv");
extern int output(void *, int) __asm__("__ZN4FMOD6System9setOutputE15FMOD_OUTPUTTYPE");
int main(int argc, char **argv) {
  assert(argc == 2);
  int silent = atoi(argv[1]);
  void *system = NULL;
  assert(FMOD_System_Create(&system, 0x00020200) == 0);
  int selected = -1;
  assert(output(system, 3) == 0);
  assert(FMOD_System_GetOutput(system, &selected) == 0);
  assert(selected == (silent ? 2 : 3));
  // The baseline also uses NOSOUND before init, so this test never opens a
  // hardware output. The injected path must force it even without that call.
  if (!silent) assert(output(system, 2) == 0);
  assert(init(system, 32, 0, NULL) == 0);
  assert(FMOD_System_GetOutput(system, &selected) == 0 && selected == 2);
  assert(FMOD_System_Update(system) == 0);
  if (silent) {
    assert(output(system, 0) == 0);
    assert(FMOD_System_GetOutput(system, &selected) == 0 && selected == 2);
    assert(FMOD_System_Update(system) == 0);
  }
  assert(FMOD_System_Release(system) == 0);
  puts(silent ? "silent mixer passed" : "normal selection passed");
}
`);
    run("/usr/bin/xcrun", ["clang", "-arch", "arm64", "-dynamiclib", "-Wall", "-Wextra", "-Werror", "-Wl,-undefined,dynamic_lookup", source, "-o", library]);
    run("/usr/bin/xcrun", ["clang", "-arch", "arm64", "-Wall", "-Wextra", "-Werror", probe, fmod, `-Wl,-rpath,${frameworks}`, "-o", executable]);
    const cleanEnv = { ...process.env };
    delete cleanEnv.DYLD_INSERT_LIBRARIES;
    assert.match(run(executable, ["0"], { env: cleanEnv }).stdout, /normal selection passed/u);
    const muted = run(executable, ["1"], { env: { ...cleanEnv, DYLD_INSERT_LIBRARIES: library } });
    assert.match(muted.stdout, /silent mixer passed/u);
    assert.match(muted.stderr, /FMOD silent output initialized/u);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
