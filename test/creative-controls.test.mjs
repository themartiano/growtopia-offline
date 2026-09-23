import assert from "node:assert/strict";
import test from "node:test";
import {
  alphabeticalFuzzyItems,
  applyCreativeControlsDialog,
  buildCreativeControlsDialog,
  buildCreativeItemBrowserDialog,
  characterBaseFromControls,
  createCreativeControls,
  fuzzyItemSuggestions,
  parseCreativeItemPage,
  parseSearchableItemButton,
  parseZoomArgument,
} from "../src/creative-controls.mjs";

const ITEMS = [
  { id: 242, name: "World Lock" },
  { id: 156, name: "Fairy Wings" },
  { id: 145, name: "Fairy Dress" },
  { id: 3, name: "Dirt Seed" },
  { id: 2, name: "Dirt" },
  { id: 100, name: "apple" },
  { id: 99, name: "Apple" },
];

test("creative item browser sorts names alphabetically with an ID tie-break", () => {
  assert.deepEqual(
    alphabeticalFuzzyItems("", ITEMS).map(({ id }) => id),
    [99, 100, 2, 3, 145, 156, 242],
  );
});

test("creative item browser fuzzy search accepts omissions and ranks exact matches", () => {
  assert.deepEqual(
    alphabeticalFuzzyItems("fary wngs", ITEMS).map(({ id }) => id),
    [156],
  );
  assert.deepEqual(
    alphabeticalFuzzyItems("world lok", ITEMS).map(({ id }) => id),
    [242],
  );
  assert.deepEqual(
    fuzzyItemSuggestions("dirt", ITEMS, 2).map(({ id }) => id),
    [2, 3],
  );
  assert.deepEqual(fuzzyItemSuggestions("zz", ITEMS), []);
  assert.deepEqual(fuzzyItemSuggestions("", ITEMS), []);
  assert.deepEqual(alphabeticalFuzzyItems("242", ITEMS).map(({ id }) => id), [242]);
  assert.deepEqual(alphabeticalFuzzyItems("999", ITEMS), []);
});

test("creative item button parser accepts manual, native, and numeric formats", () => {
  assert.equal(parseSearchableItemButton("creative_item_156"), 156);
  assert.equal(parseSearchableItemButton("creative_item_156|||"), 156);
  assert.equal(
    parseSearchableItemButton("searchableItemListButton_242_7_-1|"),
    242,
  );
  assert.equal(parseSearchableItemButton("32||||"), 32);
  assert.equal(parseSearchableItemButton("65535"), 65_535);

  for (const invalid of [
    null,
    "",
    "creative_item_-1",
    "creative_item_156_junk",
    "searchableItemListButton_242_10000_-1",
    "65536",
    "100000",
  ]) {
    assert.equal(parseSearchableItemButton(invalid), null, String(invalid));
  }
});

test("creative item page parser accepts only visible one-based pages", () => {
  assert.equal(parseCreativeItemPage("1", 1_580), 0);
  assert.equal(parseCreativeItemPage("1580|||", 1_580), 1_579);
  for (const value of ["", "0", "1581", "1.5", "page 4", null]) {
    assert.equal(parseCreativeItemPage(value, 1_580), null, String(value));
  }
  assert.equal(parseCreativeItemPage("1", 0), null);
  assert.equal(parseCreativeItemPage("1", 10_000), null);
});

test("creative item dialog sanitizes text and clamps pagination to the last page", () => {
  const items = Array.from({ length: 30 }, (_, index) => ({
    id: 1000 + index,
    name: index === 24 ? "Pipe|Name\nLine" : `Item ${index + 1}`,
  }));
  const query = `world|lock\n${"x".repeat(60)}`;
  const dialog = buildCreativeItemBrowserDialog(items, {
    query,
    page: 99,
    pageSize: 24,
  });
  const itemButtons = dialog
    .split("\n")
    .filter((line) => line.startsWith("add_label_with_icon_button|small|"));

  assert.match(dialog, /Page 2 of 2`` \(Items 25-30 of 30\)/);
  assert.equal(itemButtons.length, 6);
  assert.doesNotMatch(dialog, /\|creative_item_1023\|/);
  assert.match(
    dialog,
    /add_label_with_icon_button\|small\|`wPipe Name\?Line``\|left\|1024\|creative_item_1024\|/,
  );
  assert.match(
    dialog,
    /add_label_with_icon_button\|small\|`wItem 30``\|left\|1029\|creative_item_1029\|/,
  );
  assert.match(dialog, /add_smalltext\|ID 1024 - Click to add 200\|left\|/);
  assert.match(dialog, /add_button\|items_previous\|/);
  assert.match(dialog, /add_button\|items_first\|/);
  assert.doesNotMatch(dialog, /add_button\|items_next\|/);
  assert.doesNotMatch(dialog, /add_button\|items_last\|/);
  assert.match(dialog, /add_text_input\|creative_item_page\|Jump to page \(1-2\)\|2\|1\|/);
  assert.match(dialog, /add_button\|items_go_page\|/);
  assert.ok(
    dialog.includes(
      `add_text_input|creative_item_query|Name or item ID|world lock?${"x".repeat(29)}|40|`,
    ),
  );
});

test("creative item dialog renders an explicit empty result", () => {
  const dialog = buildCreativeItemBrowserDialog([], {
    query: "no result",
    page: 4,
  });
  assert.match(dialog, /0 matching items, ranked by fuzzy relevance/);
  assert.match(dialog, /Page 1 of 1`` \(No items\)/);
  assert.match(dialog, /No safe item matches this search/);
  assert.doesNotMatch(dialog, /add_label_with_icon_button\|small\|/);
});

test("creative item dialog shows backpack counts and an in-dialog click result", () => {
  const dialog = buildCreativeItemBrowserDialog(
    [
      { id: 2, name: "Dirt", maxAmount: 200 },
      { id: 18, name: "Fist", maxAmount: 0 },
    ],
    {
      inventory: new Map([[2, 137]]),
      status: {
        kind: "success",
        text: "Backpack stack set to 200: Dirt|now\nvisible",
      },
    },
  );
  assert.match(
    dialog,
    /add_textbox\|`2Backpack stack set to 200: Dirt now\?visible``\|left\|/,
  );
  assert.match(dialog, /add_smalltext\|ID 2 - Backpack: 137\|left\|/);
  assert.match(dialog, /add_smalltext\|ID 18 - Click to add 1\|left\|/);
  assert.ok(
    dialog.indexOf("add_button|items_search|") <
      dialog.indexOf("add_label_with_icon_button|small|"),
  );
  assert.match(dialog, /add_button\|open_sandbox_controls\|/u);
});

test("first page shows the total and offers forward navigation", () => {
  const dialog = buildCreativeItemBrowserDialog(
    Array.from({ length: 25 }, (_, index) => ({ id: index + 1, name: `Item ${index + 1}` })),
    { pageSize: 10 },
  );
  assert.match(dialog, /Page 1 of 3`` \(Items 1-10 of 25\)/);
  assert.match(dialog, /add_button\|items_next\|/);
  assert.match(dialog, /add_button\|items_last\|/);
  assert.doesNotMatch(dialog, /add_button\|items_first\|/);
  assert.doesNotMatch(dialog, /add_button\|items_previous\|/);
});

test("creative controls clamp persisted values and feed character physics", () => {
  assert.equal(createCreativeControls().instantBreak, false);
  const controls = createCreativeControls({
    cameraZoom: 50,
    lockCameraZoom: false,
    speed: 9_999,
    acceleration: 1,
    gravity: "750",
    punchPower: -5,
    buildRange: 999,
    punchRange: 1,
    instantBreak: false,
    adminMode: false,
    feedbackSounds: false,
    developerState: false,
  });
  assert.deepEqual(controls, {
    accountTier: 0,
    cameraZoom: 100,
    lockCameraZoom: false,
    speed: 3_000,
    acceleration: 25,
    gravity: 750,
    punchPower: 0,
    buildRange: 255,
    punchRange: 128,
    instantBreak: false,
    adminMode: false,
    feedbackSounds: false,
    developerState: false,
  });
  assert.equal(characterBaseFromControls(controls).speed, 3_000);
  assert.equal(characterBaseFromControls(controls).punchRange, 128);
});

test("creative controls dialog validates every field and audited weather IDs", () => {
  const fields = {
    buttonClicked: "Apply",
    control_zoom: "4500|",
    control_lock_zoom: "1",
    control_speed: "1400",
    control_acceleration: "300",
    control_gravity: "900",
    control_punch_power: "250",
    control_build_range: "200",
    control_punch_range: "210",
    control_instant_break: "1",
    control_admin_mode: "1",
    control_feedback_sounds: "0",
    control_developer_state: "1",
    control_weather: "11",
  };
  const applied = applyCreativeControlsDialog({}, fields);
  for (const buttonClicked of ["Cancel", "", undefined, "open_sandbox_profile", "unknown"]) {
    assert.deepEqual(applyCreativeControlsDialog({}, { ...fields, buttonClicked }), {
      accepted: false, changed: false, reason: "not-submitted",
    });
  }
  assert.equal(applied.accepted, true);
  assert.equal(applied.controls.cameraZoom, 4_500);
  assert.equal(applied.controls.lockCameraZoom, true);
  assert.equal(applied.controls.feedbackSounds, false);
  assert.equal(applied.controls.adminMode, true);
  assert.equal(characterBaseFromControls(applied.controls).buildRange, 255);
  assert.equal(characterBaseFromControls(applied.controls).punchRange, 255);
  assert.equal(applied.weatherID, 11);
  assert.equal(
    applyCreativeControlsDialog({}, { ...fields, control_weather: "255" })
      .accepted,
    false,
  );
  const dialog = buildCreativeControlsDialog(applied.controls, 11);
  assert.match(dialog, /control_lock_zoom/);
  assert.match(dialog, /Sandbox instant break \(bypass normal durability\)/);
  assert.match(dialog, /Admin mode \(maximum reach, instant breaking, unrestricted world editing\)/);
  assert.match(dialog, /open_creative_items/);
  assert.match(dialog, /open_sandbox_profile/);
  assert.match(dialog, /open_sandbox_help/);
  assert.match(dialog, /repair_main_door/);
});

test("zoom command accepts bounded values and reset aliases", () => {
  assert.deepEqual(parseZoomArgument("2500", 10_000), {
    accepted: true,
    changed: true,
    value: 2_500,
  });
  assert.equal(parseZoomArgument("99").accepted, false);
  assert.equal(parseZoomArgument("reset", 2_500).value, 10_000);
});
