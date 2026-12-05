import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { REFERENCE_APP } from "./fixtures.mjs";

const EXECUTABLE =
  `${REFERENCE_APP}/Contents/MacOS/Growtopia`;
const EXPECTED_SHA256 =
  "f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4";
const EXPECTED_ARM64_SHA256 =
  "8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21";
const EXPECTED_ARM64_UUID = "12342B56-EB5B-3405-9465-5B66124B56C1";
const CPU_TYPE_ARM64 = 0x0100_000c;
const INVENTORY_PATCH_OFFSET = 0x00a6_27f0;
const INVENTORY_PATCH_CONTEXT = Buffer.from(
  "6822a99b086540b90803983720008052493e84527f02096b",
  "hex",
);
const INVENTORY_PATCH_REPLACEMENT = Buffer.from(
  "0000805218000014",
  "hex",
);
const CAMERA_RETURN_REPLACEMENT = Buffer.from("c0035fd6", "hex");
const CAMERA_PATCH_SITES = Object.freeze([
  Object.freeze({
    name: "OnPinchMod camera callback",
    offset: 0x007f_48a8,
    context: Buffer.from(
      "ff4301d1e923026df44f03a9fd7b04a9fd030191f40301aaf30300aae00301aa088c44b86800003500e4002f6ec50d94885a40bd",
      "hex",
    ),
    originalInstruction: Buffer.from("ff4301d1", "hex"),
  }),
  Object.freeze({
    name: "mouse-wheel camera callback",
    offset: 0x0081_64bc,
    context: Buffer.from(
      "f44fbea9fd7b01a9fd430091f30301aae00301aa43ff05941fc00071a10000547f16eb9701008052",
      "hex",
    ),
    originalInstruction: Buffer.from("f44fbea9", "hex"),
  }),
]);
const FTUE_TASK_COMPLETED_OFFSET = 0x0046_21d4;
const FTUE_TASK_COMPLETED_CONTEXT = Buffer.from(
  "3f0400710b030054f44fbea9fd7b01a9fd430091f30301aaf40300aa14000094" +
    "a0010034880a40f9280100b4693e00120a3540795f01096b68000054c2000054",
  "hex",
);
const FTUE_TASK_COMPLETED_REPLACEMENT = Buffer.from(
  "20008052c0035fd6",
  "hex",
);
const FTUE_PAUSE_COMPLETION_CALL_OFFSET = 0x0092_ea80;
const FTUE_WARNING_STRING_OFFSET = 0x0135_d9be;
const FTUE_WARNING_STRING = Buffer.from(
  "You must complete the tutorial first!\0",
);
const PAUSE_STORE_LABEL_OFFSET = 0x0135_db18;
const PAUSE_STORE_LABEL = Buffer.from("Store\0");
const PAUSE_ITEMS_LABEL_REPLACEMENT = Buffer.from("Items\0");
const PAUSE_SECURE_ACCOUNT_BRANCH_OFFSET = 0x0093_0b40;
const PAUSE_SECURE_ACCOUNT_CONTEXT_OFFSET = 0x0093_0b24;
const PAUSE_SECURE_ACCOUNT_CONTEXT = Buffer.from(
  "b6340036c71dfb9708704a391f05007161110054c31dfb9708744a3908110037" +
    "f9ace69708204cb91f8d00718b100054",
  "hex",
);
const PAUSE_SECURE_ACCOUNT_REPLACEMENT = Buffer.from("88000014", "hex");
const PAUSE_STORE_LABEL_CONTEXT_OFFSET = 0x0135_daf8;
const PAUSE_STORE_LABEL_CONTEXT = Buffer.from(
  "726c64004765742047726f774944202860234974277320667265652160602900" +
    "53746f72650068656c70636f756e7465723100536563757265204d7920416363" +
    "6f756e7400776f72",
  "hex",
);
const ON_ZOOM_CAMERA_NAME_OFFSET = 0x0135_9560;
const ON_ZOOM_CAMERA_NAME_REFERENCE_OFFSET = 0x007e_e418;
const ON_ZOOM_CAMERA_NAME_REFERENCE = Buffer.from("415b00f021801591", "hex");
const ON_ZOOM_CAMERA_HANDLER_OFFSET = 0x007f_4600;
const ON_ZOOM_CAMERA_HANDLER_REFERENCE_OFFSET = 0x007e_e440;
const ON_ZOOM_CAMERA_HANDLER_REFERENCE = Buffer.from("280000d008011891", "hex");
const ON_ZOOM_CAMERA_HANDLER_CONTEXT = Buffer.from(
  "ff4304d1eb2b0c6de9230d6df6570ea9f44f0fa9fd7b10a9fd030491f40301aa",
  "hex",
);
const ON_ZOOM_CAMERA_SCALE_CALL_OFFSET = 0x007f_481c;
const ON_ZOOM_CAMERA_SCALE_TARGET = 0x0054_2014;
const ITEM_FLAGS_LOAD_CONTEXT_OFFSET = 0x00a5_b3e0;
const ITEM_FLAGS_LOAD_CONTEXT = Buffer.from(
  "880240b908110011880200b9e8ca687868c60079880240b9",
  "hex",
);
const ITEM_FLAGS_LOAD_OFFSET = 0x00a5_b3f0 - 4;
const PLACEMENT_TYPE_ROUTING_OFFSET = 0x00aa_af88;
const PLACEMENT_TYPE_ROUTING_CONTEXT = Buffer.from(
  "c80640b91f710071290080522821c81a8918a2520801090a0499407ac0030054",
  "hex",
);
const PLACEMENT_FACING_BLOCK_OFFSET = 0x00aa_afa8;
const PLACEMENT_FACING_BLOCK_CONTEXT = Buffer.from(
  "c8c640798802003668324039a8002037e00315aa01048052248aff970e000014e00315aa010480522b8aff970a000014",
  "hex",
);
const CLEAR_TILE_FLAG_HELPER_OFFSET = 0x00a8_d850;
const CLEAR_TILE_FLAG_HELPER_CONTEXT = Buffer.from(
  "08a440790801210a08a40079",
  "hex",
);
const SET_TILE_FLAG_HELPER_OFFSET = 0x00a8_d87c;
const SET_TILE_FLAG_HELPER_CONTEXT = Buffer.from(
  "08a440790801012a08a40079",
  "hex",
);
const WORLD_OBJECT_STREAM_CONTEXT_OFFSET = 0x00aa_ac98;
const WORLD_OBJECT_STREAM_CONTEXT = Buffer.from(
  "95000034a8c35cb808310011a8c31cb860820191e59a0094f70300aa80040034" +
    "60620291a2d300d1e10314aa03008052e40315aaf28200940001003768fec539",
  "hex",
);
const DROPPED_OBJECT_RECORD_CODEC_OFFSET = 0x00ac_9b0c;
const DROPPED_OBJECT_RECORD_CODEC_CONTEXT = Buffer.from(
  "f44fbea9fd7b01a9fd430091f30300aa480080b9410100b4a301003469124079" +
    "29682878480040b908090011480000b9690240f929c828f80c00001408410011" +
    "480000b963050036360000142868687868120079480040b908090011480000b9" +
    "28c868f8680200f9480040b908210011480000b9692a009128c0288b7f000071" +
    "2a11889a0811899a4901403909010039480040b908050011480000b9692e0091" +
    "28c0288b2a11889a0811899a4901403909010039480040b908050011480000b9" +
    "e3000034690e40b929c828b8480040b908110011480000b91200001428c868b8" +
    "680e00b9480040b908110011480000b9",
  "hex",
);
const DROPPED_OBJECT_LOADER_LIMIT_OFFSET = 0x00ac_b8b4;
const DROPPED_OBJECT_LOADER_LIMIT_CONTEXT = Buffer.from(
  "1a4840b9287c92528800a0725f03086be3000054",
  "hex",
);
const ITEM_CHANGE_OBJECT_HANDLER_OFFSET = 0x00ac_baec;
const ITEM_CHANGE_OBJECT_HANDLER_CONTEXT = Buffer.from(
  "ff0301d1f65701a9f44f02a9fd7b03a9fdc30091f30301aaf40300aa155d0090" +
    "bf0e02f9280440b91f0d0031800100541f05003161050054611640b9601240bd" +
    "0300381e6406403962620091e00314aaa4feff97a00e02f91c000014680a40b9",
  "hex",
);
const PICKUP_REQUEST_CONSTRUCTION_OFFSET = 0x0080_3550;
const PICKUP_REQUEST_CONSTRUCTION_CONTEXT = Buffer.from(
  "00e4006fe093813cff1f00f9e093823ce093803c68018052e8230039880e40b9" +
    "e81f00b968d640f90005412d0800381ee007042d2900381e0801090b08110011" +
    "e83700b96562eb9708dc44f9043940f9e12300918000805202078052030080d2" +
    "250080520ad00994",
  "hex",
);
const WORLD_TRAILING_STATE_OFFSET = 0x00aa_ad00;
const WORLD_TRAILING_STATE_CONTEXT = Buffer.from(
  "a9c39cb88a6a69786a1203792a0900118bca6a786b1603792b1100118bca6b78" +
    "6b1a03792b1900118bca6b78aac31cb86b1e0379292100118aca69b86a9201b9" +
    "0b00001468fec5394800f836d60240f9f60300f9404700f000e82e91e99dfb97" +
    "25000014a9c35cb82921001129110011a9c31cb8d5010034a9c39cb81f6d0071" +
    "e3000054740000b4886a69b8688601b928110011a8c31cb805000014e90300f9",
  "hex",
);
const CREATIVE_BROWSER_COMPACT_BUTTON_OFFSET = 0x0135_c5f6;
const CREATIVE_BROWSER_COMPACT_BUTTON = Buffer.from(
  "add_label_with_icon_button\0",
);

function arm64Slice(universal) {
  assert.equal(universal.readUInt32BE(0), 0xcafe_babe, "expected FAT_MAGIC");
  const architectureCount = universal.readUInt32BE(4);
  for (let index = 0; index < architectureCount; index += 1) {
    const entry = 8 + index * 20;
    if (universal.readUInt32BE(entry) !== CPU_TYPE_ARM64) continue;
    const offset = universal.readUInt32BE(entry + 8);
    const size = universal.readUInt32BE(entry + 12);
    const slice = universal.subarray(offset, offset + size);
    assert.equal(slice.readUInt32LE(0), 0xfeed_facf, "expected MH_MAGIC_64");
    return slice;
  }
  assert.fail("arm64 slice is missing");
}

function machoUuid(slice) {
  const commandCount = slice.readUInt32LE(16);
  let offset = 32;
  for (let index = 0; index < commandCount; index += 1) {
    const command = slice.readUInt32LE(offset);
    const commandSize = slice.readUInt32LE(offset + 4);
    assert.ok(commandSize >= 8 && offset + commandSize <= slice.length);
    if (command === 0x1b) {
      const hex = slice.subarray(offset + 8, offset + 24).toString("hex").toUpperCase();
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
    offset += commandSize;
  }
  assert.fail("LC_UUID is missing");
}

function countOccurrences(haystack, needle) {
  let count = 0;
  for (
    let offset = haystack.indexOf(needle);
    offset !== -1;
    offset = haystack.indexOf(needle, offset + 1)
  ) {
    count += 1;
  }
  return count;
}

function branchTarget(instructionAddress, instruction) {
  let displacement = instruction & 0x03ff_ffff;
  if ((displacement & 0x0200_0000) !== 0) displacement -= 0x0400_0000;
  return instructionAddress + displacement * 4;
}

test("pinned client character input hooks remain byte-exact", {skip: !existsSync(EXECUTABLE)}, () => {
  const arm64 = arm64Slice(readFileSync(EXECUTABLE));
  assert.equal(createHash("sha256").update(arm64).digest("hex"), EXPECTED_ARM64_SHA256);
  for (const [offset, expected] of [
    [0x002d_bed8, "f44fbea9fd7b01a9fd430091"], // input singleton getter
    [0x0069_43fc, "ffc300d1f44f01a9fd7b02a9"], // MyOpenGLView.keyDown:
    [0x0069_4714, "f657bda9f44f01a9fd7b02a9"], // character dispatcher
  ]) {
    const bytes = Buffer.from(expected, "hex");
    assert.deepEqual(arm64.subarray(offset, offset + bytes.length), bytes, `input hook ${offset.toString(16)}`);
  }
});

test("pinned client Looming Shadows timing and Cowl branch remain byte-exact", {skip: !existsSync(EXECUTABLE)}, () => {
  const arm64=arm64Slice(readFileSync(EXECUTABLE));
  assert.equal(createHash("sha256").update(arm64).digest("hex"),EXPECTED_ARM64_SHA256);
  for(const [offset,hex] of [
    [0x9b7b38,"c88e82521f00086ba1020054"], // item 5238, conditional branch
    [0x9b7c04,"1f6c1771cc0d0054"], // reject remaining >1499
    [0x9b7c14,"1fa40f714b0d0054"], // reject remaining <1001
    [0x9b7c1c,"685a4579498e82521f01096b410900544b000014"], // hair 5234 bypasses deadly path
    [0x9b7db8,"01778152615d0394"], // set 3000 timer
    [0xa8f360,"0800130b88a200b9"], // deadline = current clock + duration
    [0xa92760,"6002004b0200001400008052"], // remaining time, saturating at zero
  ]) {
    const bytes=Buffer.from(hex,"hex");
    assert.deepEqual(arm64.subarray(offset,offset+bytes.length),bytes,offset.toString(16));
  }
  assert.equal(branchTarget(0x9b7d8c,arm64.readUInt32LE(0x9b7d8c)),0x9af280);
});

test(
  "the exact app still contains every fail-closed native patch site",
  { skip: !existsSync(EXECUTABLE) },
  () => {
    const executable = readFileSync(EXECUTABLE);
    assert.equal(
      createHash("sha256").update(executable).digest("hex"),
      EXPECTED_SHA256,
    );
    const arm64 = arm64Slice(executable);
    assert.equal(
      createHash("sha256").update(arm64).digest("hex"),
      EXPECTED_ARM64_SHA256,
    );
    assert.equal(machoUuid(arm64), EXPECTED_ARM64_UUID);

    // The creative browser deliberately uses the client's compact icon-label
    // row DSL so long item names remain readable without oversized sprites.
    assert.deepEqual(
      arm64.subarray(
        CREATIVE_BROWSER_COMPACT_BUTTON_OFFSET,
        CREATIVE_BROWSER_COMPACT_BUTTON_OFFSET +
          CREATIVE_BROWSER_COMPACT_BUTTON.length,
      ),
      CREATIVE_BROWSER_COMPACT_BUTTON,
    );
    assert.equal(countOccurrences(arm64, CREATIVE_BROWSER_COMPACT_BUTTON), 1);

    // The v27 map parser conditionally skips 12 reserved bytes, then invokes
    // the native object-list loader. Pin both the call target and the codecs
    // that establish u16 item, two f32 coordinates, two u8 fields, and u32 UID.
    for (const [offset, context] of [
      [WORLD_OBJECT_STREAM_CONTEXT_OFFSET, WORLD_OBJECT_STREAM_CONTEXT],
      [DROPPED_OBJECT_RECORD_CODEC_OFFSET, DROPPED_OBJECT_RECORD_CODEC_CONTEXT],
      [DROPPED_OBJECT_LOADER_LIMIT_OFFSET, DROPPED_OBJECT_LOADER_LIMIT_CONTEXT],
      [ITEM_CHANGE_OBJECT_HANDLER_OFFSET, ITEM_CHANGE_OBJECT_HANDLER_CONTEXT],
      [PICKUP_REQUEST_CONSTRUCTION_OFFSET, PICKUP_REQUEST_CONSTRUCTION_CONTEXT],
      [WORLD_TRAILING_STATE_OFFSET, WORLD_TRAILING_STATE_CONTEXT],
    ]) {
      assert.deepEqual(
        arm64.subarray(offset, offset + context.length),
        context,
      );
      assert.equal(countOccurrences(arm64, context), 1);
    }
    assert.equal(
      arm64.readUInt32LE(WORLD_OBJECT_STREAM_CONTEXT_OFFSET + 8),
      0x1100_3108,
      "v27 reserved-byte branch advances the stream offset by 12",
    );
    const objectLoaderCall = arm64.readUInt32LE(0x00aa_accc);
    assert.equal(objectLoaderCall >>> 26, 0b100101);
    assert.equal(branchTarget(0x00aa_accc, objectLoaderCall), 0x00ac_b894);
    assert.equal(
      arm64.readUInt32LE(PICKUP_REQUEST_CONSTRUCTION_OFFSET + 0x14),
      0x5280_0168,
      "pickup request writes Tank subtype 11",
    );
    assert.equal(
      arm64.readUInt32LE(PICKUP_REQUEST_CONSTRUCTION_OFFSET + 0x38),
      0x0b09_0108,
      "pickup token sums truncated x and y before adding four",
    );

    // v5.55 loads the serialized primary item flags as a u16 and stores them
    // at runtime ItemInfo+0x62. The common placement tail tests its bit 0,
    // reads Tank state bit 4, then clears/sets shared tile flag 0x20. Pin the
    // background type-routing prelude as well: those types and every other
    // successful foreground path converge on this same facing block.
    assert.deepEqual(
      arm64.subarray(
        ITEM_FLAGS_LOAD_CONTEXT_OFFSET,
        ITEM_FLAGS_LOAD_CONTEXT_OFFSET + ITEM_FLAGS_LOAD_CONTEXT.length,
      ),
      ITEM_FLAGS_LOAD_CONTEXT,
    );
    assert.equal(
      arm64.readUInt32LE(ITEM_FLAGS_LOAD_OFFSET),
      0x7868_cae8,
      "expected ldrh of the serialized ItemInfo primary flags",
    );
    assert.equal(
      arm64.readUInt32LE(ITEM_FLAGS_LOAD_OFFSET + 4),
      0x7900_c668,
      "expected strh to runtime ItemInfo+0x62",
    );
    assert.deepEqual(
      arm64.subarray(
        PLACEMENT_TYPE_ROUTING_OFFSET,
        PLACEMENT_TYPE_ROUTING_OFFSET + PLACEMENT_TYPE_ROUTING_CONTEXT.length,
      ),
      PLACEMENT_TYPE_ROUTING_CONTEXT,
    );
    assert.deepEqual(
      arm64.subarray(
        PLACEMENT_FACING_BLOCK_OFFSET,
        PLACEMENT_FACING_BLOCK_OFFSET + PLACEMENT_FACING_BLOCK_CONTEXT.length,
      ),
      PLACEMENT_FACING_BLOCK_CONTEXT,
    );
    assert.deepEqual(
      arm64.subarray(
        CLEAR_TILE_FLAG_HELPER_OFFSET,
        CLEAR_TILE_FLAG_HELPER_OFFSET + CLEAR_TILE_FLAG_HELPER_CONTEXT.length,
      ),
      CLEAR_TILE_FLAG_HELPER_CONTEXT,
    );
    assert.deepEqual(
      arm64.subarray(
        SET_TILE_FLAG_HELPER_OFFSET,
        SET_TILE_FLAG_HELPER_OFFSET + SET_TILE_FLAG_HELPER_CONTEXT.length,
      ),
      SET_TILE_FLAG_HELPER_CONTEXT,
    );
    for (const context of [
      ITEM_FLAGS_LOAD_CONTEXT,
      PLACEMENT_TYPE_ROUTING_CONTEXT,
      PLACEMENT_FACING_BLOCK_CONTEXT,
      CLEAR_TILE_FLAG_HELPER_CONTEXT,
      SET_TILE_FLAG_HELPER_CONTEXT,
    ]) {
      assert.equal(countOccurrences(arm64, context), 1);
    }
    const clearFacingCall = arm64.readUInt32LE(
      PLACEMENT_FACING_BLOCK_OFFSET + 0x18,
    );
    const setFacingCall = arm64.readUInt32LE(
      PLACEMENT_FACING_BLOCK_OFFSET + 0x28,
    );
    assert.equal(clearFacingCall >>> 26, 0b100101, "expected clear helper bl");
    assert.equal(setFacingCall >>> 26, 0b100101, "expected set helper bl");
    assert.equal(
      branchTarget(PLACEMENT_FACING_BLOCK_OFFSET + 0x18, clearFacingCall),
      CLEAR_TILE_FLAG_HELPER_OFFSET,
    );
    assert.equal(
      branchTarget(PLACEMENT_FACING_BLOCK_OFFSET + 0x28, setFacingCall),
      SET_TILE_FLAG_HELPER_OFFSET,
    );

    assert.deepEqual(
      arm64.subarray(
        INVENTORY_PATCH_OFFSET - 8,
        INVENTORY_PATCH_OFFSET - 8 + INVENTORY_PATCH_CONTEXT.length,
      ),
      INVENTORY_PATCH_CONTEXT,
    );

    assert.equal(
      countOccurrences(arm64, INVENTORY_PATCH_CONTEXT),
      1,
      "inventory patch context must be unique",
    );

    // The replacement is `mov w0,#0; b epilogue`. Decode its branch target so
    // a transcription error cannot silently jump into the middle of a block.
    const branch = INVENTORY_PATCH_REPLACEMENT.readUInt32LE(4);
    assert.equal(branch >>> 26, 0b000101);
    assert.equal(branchTarget(INVENTORY_PATCH_OFFSET + 4, branch), 0x00a6_2854);

    // The local server intentionally has no online FTUE task graph. Pin the
    // exact task-completion query used for pause item ID 6 and the true-return
    // replacement that exposes the ordinary world-exit flow.
    assert.deepEqual(
      arm64.subarray(
        FTUE_TASK_COMPLETED_OFFSET,
        FTUE_TASK_COMPLETED_OFFSET + FTUE_TASK_COMPLETED_CONTEXT.length,
      ),
      FTUE_TASK_COMPLETED_CONTEXT,
    );
    assert.equal(countOccurrences(arm64, FTUE_TASK_COMPLETED_CONTEXT), 1);
    assert.equal(FTUE_TASK_COMPLETED_REPLACEMENT.readUInt32LE(0), 0x5280_0020);
    assert.equal(FTUE_TASK_COMPLETED_REPLACEMENT.readUInt32LE(4), 0xd65f_03c0);
    const ftuePauseCall = arm64.readUInt32LE(
      FTUE_PAUSE_COMPLETION_CALL_OFFSET,
    );
    assert.equal(ftuePauseCall >>> 26, 0b100101, "expected FTUE predicate bl");
    assert.equal(
      branchTarget(FTUE_PAUSE_COMPLETION_CALL_OFFSET, ftuePauseCall),
      FTUE_TASK_COMPLETED_OFFSET,
    );
    assert.deepEqual(
      arm64.subarray(
        FTUE_WARNING_STRING_OFFSET,
        FTUE_WARNING_STRING_OFFSET + FTUE_WARNING_STRING.length,
      ),
      FTUE_WARNING_STRING,
    );
    assert.equal(countOccurrences(arm64, FTUE_WARNING_STRING), 1);
    assert.deepEqual(
      arm64.subarray(
        PAUSE_STORE_LABEL_OFFSET,
        PAUSE_STORE_LABEL_OFFSET + PAUSE_STORE_LABEL.length,
      ),
      PAUSE_STORE_LABEL,
    );
    assert.deepEqual(
      arm64.subarray(
        PAUSE_STORE_LABEL_CONTEXT_OFFSET,
        PAUSE_STORE_LABEL_CONTEXT_OFFSET + PAUSE_STORE_LABEL_CONTEXT.length,
      ),
      PAUSE_STORE_LABEL_CONTEXT,
    );
    assert.equal(countOccurrences(arm64, PAUSE_STORE_LABEL_CONTEXT), 1);
    assert.equal(
      PAUSE_STORE_LABEL_CONTEXT.indexOf(PAUSE_STORE_LABEL),
      PAUSE_STORE_LABEL_OFFSET - PAUSE_STORE_LABEL_CONTEXT_OFFSET,
      "the Store literal must remain at the pinned pause-menu offset",
    );
    assert.equal(
      PAUSE_STORE_LABEL.length,
      PAUSE_ITEMS_LABEL_REPLACEMENT.length,
      "the pause relabel must not move native cstrings",
    );
    assert.deepEqual(
      arm64.subarray(
        PAUSE_SECURE_ACCOUNT_CONTEXT_OFFSET,
        PAUSE_SECURE_ACCOUNT_CONTEXT_OFFSET +
          PAUSE_SECURE_ACCOUNT_CONTEXT.length,
      ),
      PAUSE_SECURE_ACCOUNT_CONTEXT,
    );
    assert.equal(countOccurrences(arm64, PAUSE_SECURE_ACCOUNT_CONTEXT), 1);
    assert.deepEqual(
      PAUSE_SECURE_ACCOUNT_CONTEXT.subarray(0x1c, 0x20),
      Buffer.from("08110037", "hex"),
      "expected the conditional Secure My Account branch",
    );
    assert.equal(
      PAUSE_SECURE_ACCOUNT_REPLACEMENT.readUInt32LE(0) >>> 26,
      0b000101,
      "replacement must encode an unconditional arm64 branch",
    );
    assert.equal(
      branchTarget(
        PAUSE_SECURE_ACCOUNT_BRANCH_OFFSET,
        PAUSE_SECURE_ACCOUNT_REPLACEMENT.readUInt32LE(0),
      ),
      0x0093_0d60,
      "replacement must rejoin the native Back-button construction path",
    );

    assert.equal(
      CAMERA_RETURN_REPLACEMENT.readUInt32LE(0),
      0xd65f_03c0,
      "camera replacement must encode arm64 ret",
    );
    for (const site of CAMERA_PATCH_SITES) {
      assert.deepEqual(
        arm64.subarray(site.offset, site.offset + site.context.length),
        site.context,
        `${site.name} context changed`,
      );
      assert.deepEqual(site.context.subarray(0, 4), site.originalInstruction);
      assert.notDeepEqual(site.originalInstruction, CAMERA_RETURN_REPLACEMENT);
      assert.equal(
        countOccurrences(arm64, site.context),
        1,
        `${site.name} context must be unique`,
      );

      const patchedEntry = Buffer.from(site.originalInstruction);
      CAMERA_RETURN_REPLACEMENT.copy(patchedEntry);
      assert.deepEqual(patchedEntry, CAMERA_RETURN_REPLACEMENT);
    }

    // The server command uses a separate registered variant callback. Pin its
    // name, registration instructions, distinct entry, and direct camera-scale
    // call so gesture suppression cannot silently disable OnZoomCamera.
    assert.deepEqual(
      arm64.subarray(
        ON_ZOOM_CAMERA_NAME_OFFSET,
        ON_ZOOM_CAMERA_NAME_OFFSET + "OnZoomCamera\0".length,
      ),
      Buffer.from("OnZoomCamera\0"),
    );
    assert.deepEqual(
      arm64.subarray(
        ON_ZOOM_CAMERA_NAME_REFERENCE_OFFSET,
        ON_ZOOM_CAMERA_NAME_REFERENCE_OFFSET +
          ON_ZOOM_CAMERA_NAME_REFERENCE.length,
      ),
      ON_ZOOM_CAMERA_NAME_REFERENCE,
    );
    assert.deepEqual(
      arm64.subarray(
        ON_ZOOM_CAMERA_HANDLER_REFERENCE_OFFSET,
        ON_ZOOM_CAMERA_HANDLER_REFERENCE_OFFSET +
          ON_ZOOM_CAMERA_HANDLER_REFERENCE.length,
      ),
      ON_ZOOM_CAMERA_HANDLER_REFERENCE,
    );
    assert.deepEqual(
      arm64.subarray(
        ON_ZOOM_CAMERA_HANDLER_OFFSET,
        ON_ZOOM_CAMERA_HANDLER_OFFSET + ON_ZOOM_CAMERA_HANDLER_CONTEXT.length,
      ),
      ON_ZOOM_CAMERA_HANDLER_CONTEXT,
    );
    assert.equal(countOccurrences(arm64, ON_ZOOM_CAMERA_HANDLER_CONTEXT), 1);
    assert.notDeepEqual(
      ON_ZOOM_CAMERA_HANDLER_CONTEXT.subarray(0, 4),
      CAMERA_RETURN_REPLACEMENT,
    );
    assert.ok(
      CAMERA_PATCH_SITES.every(
        (site) => site.offset !== ON_ZOOM_CAMERA_HANDLER_OFFSET,
      ),
    );

    const scaleCall = arm64.readUInt32LE(ON_ZOOM_CAMERA_SCALE_CALL_OFFSET);
    assert.equal(scaleCall >>> 26, 0b100101, "expected arm64 bl");
    assert.equal(
      branchTarget(ON_ZOOM_CAMERA_SCALE_CALL_OFFSET, scaleCall),
      ON_ZOOM_CAMERA_SCALE_TARGET,
    );
  },
);
