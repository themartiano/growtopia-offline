import { execFileSync } from "node:child_process";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalIdentityRegistry } from "../src/local-identities.mjs";
import { parseLaunchProfileOptions, listLaunchProfiles, selectLaunchProfile, PROFILE_PICKER_SCRIPT } from "../src/launch-profile.mjs";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "growtopia-launch-profile-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { root, options: parseLaunchProfileOptions([], { projectRoot: root }) };
}
test("profile options use the server's data roots and reject ambiguous or injected names", t => {
  const { root } = fixture(t);
  assert.deepEqual(parseLaunchProfileOptions(["--state-dir", "isolated", "--profile", " Builder_Two "], { projectRoot: root, cwd: root }), {
    dataDirectory: join(root, "isolated", "data"), profileName: "Builder_Two", list: false, managedList: false,
  });
  for (const args of [["--profile"], ["--profile", "x|y"], ["--profile", "$(id)"], ["--profile", "a\nb"], ["--profile", "a".repeat(33)], ["--profile", "A", "--profile", "B"], ["--unknown"]]) {
    assert.throws(() => parseLaunchProfileOptions(args, { projectRoot: root }));
  }
});
test("listing and cancelling a first launch never create profiles or modify player saves", async t => {
  const { root, options } = fixture(t);
  assert.deepEqual(listLaunchProfiles(options.dataDirectory), ["OfflineScientist"]);
  assert.equal(await selectLaunchProfile(options, async () => ""), null);
  assert.equal(await selectLaunchProfile(options, async () => { throw { stderr: "User canceled. (-128)" }; }), null);
  assert.equal(existsSync(join(root, "data")), false);
});
test("existing and new selections use literal arguments and preserve stable profile casing", async t => {
  const { options } = fixture(t);
  const registry = new LocalIdentityRegistry(options.dataDirectory);
  registry.resolve("Alice"); registry.resolve("Builder_Two");
  const before = readFileSync(registry.path);
  assert.equal(await selectLaunchProfile({ ...options, profileName: "builder_two" }, () => { throw new Error("GUI must not open"); }), "Builder_Two");
  assert.equal(await selectLaunchProfile(options, async (script, args) => {
    assert.equal(script, PROFILE_PICKER_SCRIPT);
    assert.deepEqual(args, ["Create New Profile…", "Alice", "Builder_Two", "Create New Profile…"]);
    assert.equal(script.includes("Builder_Two"), false);
    return "NewPlayer\n";
  }), "NewPlayer");
  assert.deepEqual(readFileSync(registry.path), before, "only server login allocates a selected new profile");
  await assert.rejects(selectLaunchProfile(options, async () => "x|action"));
  await assert.rejects(selectLaunchProfile(options, async () => { throw new Error("UI unavailable"); }), /UI unavailable/);
});


test("the shipped native profile picker compiles without opening any UI", { skip: process.platform !== "darwin" }, t => {
  const { root } = fixture(t);
  const source = join(root, "picker.applescript"); writeFileSync(source, PROFILE_PICKER_SCRIPT);
  execFileSync("/usr/bin/osacompile", ["-o", join(root, "picker.scpt"), source]);
  assert.equal(existsSync(join(root, "picker.scpt")), true);
});
