import assert from "node:assert/strict";
import test from "node:test";

import {
  buildOfflineFeatureNotice,
  buildSandboxHelpDialog,
  buildSandboxPlayerDialog,
  parseWrenchNetID,
} from "../src/sandbox-dashboard.mjs";

test("self-Wrench net IDs are parsed narrowly", () => {
  assert.equal(parseWrenchNetID("1"), 1);
  assert.equal(parseWrenchNetID("2147483647|||"), 2_147_483_647);
  for (const value of [null, "", "0", "-1", "1.5", "2147483648", "1junk"]) {
    assert.equal(parseWrenchNetID(value), null, String(value));
  }
});

test("the self-Wrench dashboard exposes only useful local sandbox actions", () => {
  const dialog = buildSandboxPlayerDialog({
    displayName: "Lab|Scientist\nunsafe",
    level: 999,
    worldName: "SCIENCE42",
    x: 95,
    y: 65,
    favoriteCount: 99,
  });
  assert.match(dialog, /Lab Scientist\?unsafe`` \(Level 125\)/u);
  assert.match(dialog, /SCIENCE42`` at tile 2,2/u);
  assert.match(dialog, /favorites: 20\/20/u);
  for (const button of [
    "dashboard_items",
    "dashboard_controls",
    "dashboard_profile",
    "dashboard_titles",
    "my_worlds",
    "preset_worlds",
    "dashboard_info",
    "dashboard_favorites",
    "dashboard_help",
    "dashboard_repair_door",
    "dashboard_respawn",
    "dashboard_exit_world",
  ]) {
    assert.match(dialog, new RegExp(`add_button\\|${button}\\|`, "u"));
  }
  assert.doesNotMatch(dialog, /friend|trade|report|account|store/iu);
  assert.match(dialog, /end_dialog\|sandbox_player_dashboard\|Close\|\|/u);
});

test("sandbox help keeps core local actions visible and links to their dialogs", () => {
  const dialog = buildSandboxHelpDialog();
  for (const command of [
    "/items [search]",
    "/item <name or ID> [amount]",
    "/world <name>",
    "/repairdoor",
    "/profile",
    "/controls",
    "/weather <name, ID, list, or reset>",
    "/help or /sandbox",
    "/resetworld",
  ]) {
    assert.ok(dialog.includes(command), command);
  }
  for (const button of [
    "help_items",
    "help_controls",
    "help_profile",
    "help_dashboard",
  ]) {
    assert.match(dialog, new RegExp(`add_button\\|${button}\\|`, "u"));
  }
  assert.match(dialog, /Online accounts, live online events/u);
  assert.match(dialog, /Wardrobe Save\/Load keeps two local outfit presets/u);
  assert.match(dialog, /Options has persistent local death and respawn animations/u);
  assert.match(dialog, /Wrench a Spotlight to target yourself/u);
  assert.match(dialog, /Transmutabooth/u);
  assert.match(dialog, /end_dialog\|sandbox_help\|Close\|\|/u);
});

test("online-only controls receive a visible local explanation and escape routes", () => {
  const dialog = buildOfflineFeatureNotice(
    "Daily|Rewards",
    "Online\neconomy is not part of this lab.",
  );
  assert.match(dialog, /`wDaily Rewards``/u);
  assert.match(dialog, /Online\?economy is not part of this lab/u);
  assert.match(dialog, /Nothing was sent to an online service/u);
  assert.match(dialog, /offline_notice_items/u);
  assert.match(dialog, /offline_notice_dashboard/u);
  assert.match(dialog, /end_dialog\|offline_feature_notice/u);
});
