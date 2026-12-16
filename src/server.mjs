import { createKickAllController } from './kick-all.mjs';
import { WorldBanStore, mayManageWorldBans, mayBanWorldPlayer } from './world-bans.mjs';
import { SECURITY_CAMERA_IDS, cameraSettingsSnapshot } from './security-camera-extra.mjs';
import { buildCameraDialog, applyCameraSettings, mayReadCamera, recordCameraEvent, CAMERA_PAGE_SIZE } from './security-camera.mjs';
import { OBELISK_ID, activateObelisk, expireObelisks, obeliskAnimationPacket } from './sungates.mjs';
import { PORTRAIT_IDS } from './portrait-extra.mjs';
import { buildPortraitDialog, buildPortraitExpressionDialog, portraitSnapshot } from './portraits.mjs';
import { STEAM_SOURCE_IDS, createSteamRuntime, activateSteamSource, advanceSteam } from './steam-system.mjs';
import { HEART_MONITOR_ID } from './heart-monitor-extra.mjs';
import { HOWLER_ID } from './howler-extra.mjs';
import { buildHowlerDialog, applyHowlerSettings, howlerSnapshot, createHowlerRuntime, advanceHowlers, howlerSnapshotPacket } from './howlers.mjs';
import { createAdventureState, isAdventureItem, GORILLA_ID, collectAdventureItem, feedAdventureGorilla, projectAdventureTile, invalidateAdventureTile, expireAdventureGorillas, breakAdventureGoblet } from './adventure-items.mjs';
import { isSupportedTreasure } from './treasure-rewards.mjs';
import { stageSilkwormCare, buildSilkwormDialog, silkwormSnapshot } from './silkworm-care.mjs';
import { buildInitialWorldMenu } from "./planner-world-menu.mjs";
import { canRecycle, recycleRewardPolicy, rollRecycleGems } from "./recycling.mjs";
import { canReachTile } from "./interaction-reach.mjs";
import { serverStatistics } from "./server-statistics.mjs";
import { buildPlayerStatus } from "./player-status.mjs";
import { LocalProfileSharingStore } from "./profile-sharing.mjs";
import { createProfileSharingMenu } from "./profile-sharing-menu.mjs";
import { LocalPlayerActivity } from "./player-activity.mjs";
import { createMyWorldsMenu } from "./my-worlds-menu.mjs";
import { createPresetWorldsMenu } from "./preset-worlds-menu.mjs";
import { LocalHomeWorldStore, createHomeCommands, createHomeSelection } from "./home-world.mjs";
import { LocalWorldHistoryStore } from "./world-history-store.mjs";
import { buildPersonalWorldMenu } from "./personal-worlds.mjs";
import { hiddenDiscoveryWorlds } from "./world-discovery.mjs";
import { lockAccessSnapshot, planLockInvitation, stageLockInvitationAcceptance, stageOwnerLockAccessRemoval } from "./lock-invitations.mjs";
import { phoneBoothHasContents, phoneBoothPermission, phoneBoothMessage, phoneBoothSnapshot } from "./phone-booth-inventory.mjs";
import { displayShelfHasContents, displayShelfMessage, displayShelfSnapshot } from "./display-shelf-inventory.mjs";
import { requestVendingUpgrade, vendingUpgradeMessage } from "./vending-upgrade.mjs";
import { quoteVendingPurchase, vendingOfferSnapshot, vendingPurchaseMessage } from "./vending-purchases.mjs";
import { vendingMessage, vendingSnapshot, vendingStanding } from "./vending-inventory.mjs";
import { buildPasswordDoorDialog, passwordDoorSnapshot, validatePasswordDoorReply } from "./password-doors.mjs";
import { governingLock, ownsLock, tileBuildPermission, tileEditPermission } from "./lock-permissions.mjs";
import { planMannequinTransfer, mannequinTransferMessage } from "./mannequin-inventory.mjs";
import { stageWorldUnaccess } from "./lock-access.mjs";
import { mayClaimPresetWorld, PRESET_IMPORT_OWNER_USER_ID, presetLockSnapshot, presetWorldLock, stagePresetWorldClaim } from "./preset-worlds.mjs";
import { stageOwnedWaterBucket } from "./owned-water-bucket.mjs";
import { stageBunnyEggBreak } from "./bunny-egg-rewards.mjs";
import { stageOwnedTileFinish } from "./owned-tile-finishes.mjs";
import { stageOwnedGrowSpray, validWorldGrowSprayConfirmation, WORLD_GROW_SPRAY_DIALOG } from "./grow-sprays.mjs";
import { stageOwnedPlacement } from "./owned-placement.mjs";
import { planNativeEmote } from "./emotes.mjs";
import { planBasePlayerXPAward } from "./player-xp.mjs";
import { baseFarmingXP } from "./farming-xp.mjs";
import { overlappingAvatarTiles } from "./hazards.mjs";
import { EXPERIENCE_POTION_ID, stageExperiencePotion } from "./experience-potion.mjs";
import { isOrdinaryFood, stageOrdinaryFood } from "./ordinary-food.mjs";
import { planPlayerPull, resolvePullTarget } from "./player-pull.mjs";
import { CUDDLY_BUNNY_ITEM_ID, guardianBlocksConsumable, isGuardianPineapple, stageCuddlyBunny } from "./player-consumables.mjs";
import { stageMagicEggPlacement, stageMagicEggSplice } from "./magic-egg.mjs";
import { BUNNY_EGG_ID, MAGIC_EGG_ID } from "./magic-egg-extra.mjs";
import { isSmithingConsumable, stageSmithing } from "./smithing.mjs";
import { stageWearableActivation } from "./wearable-activation.mjs";
import { bindStorageQuantitySubmission, selectStorageDialogItem, storageDialogSnapshot } from "./storage-ui.mjs";
import { stageInteractiveDialogReturn } from "./interactive-transactions.mjs";
import { GAME_GENERATOR_ID } from './game-generator-extra.mjs';
import { GAME_TILE_IDS } from './game-tile-extra.mjs';
import { GAME_DIALOG_NAMES, applyGameGeneratorDialog, applyGameTileDialog, buildGameGeneratorDialog, buildGameTileDialog, gameObjectSnapshot, gameTeamName } from './game-generator-ui.mjs';
import { advanceGameWorld, enterGameGoal, punchGameBlock, startGameWorld, stopGameWorld, takeGameFlag } from './game-world.mjs';
import process from "node:process";
import { createHash, randomInt, randomUUID } from "node:crypto";
import { networkInterfaces } from "node:os";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { deflateSync } from "node:zlib";
import { Client, TextPacket, TankPacket, Variant } from "./native-transport.mjs";
import { ConnectedPeer } from "./connected-peer.mjs";
import {
  buildItemLookup,
  decodeItemCatalog,
  findItem,
} from "./item-catalog.mjs";
import {
  LocalSandboxStore,
  LocalWorld,
  normalizeWorldName,
} from "./local-sandbox.mjs";
import {
  buildDroppedObjectCollectedPacket,
  buildDroppedObjectDeletePacket,
  buildDroppedObjectModifyPacket,
  buildDroppedObjectSpawnPacket,
  creativeDroppedObjectPosition,
  isExactDroppedObjectPickupPacket,
  stageCreativeDroppedObject,
  stageDroppedObjectPickup,
} from "./dropped-objects.mjs";
import { LocalIdentityRegistry, normalizeLocalIdentityName } from "./local-identities.mjs";
import { GrowIDAccounts } from "./growid-accounts.mjs";
import { createGrowIDRoutes } from "./growid-routes.mjs";
import { textFields } from "./protocol-text.mjs";
import { setMaxClientItemID } from "./item-limits.mjs";
import { parseServerOptions } from "./server-options.mjs";
import { loadItemDatabase } from "./item-database.mjs";
import { creditGems, encodeGemBalanceVariant } from "./gems.mjs";
import { planWorldPresence } from "./world-presence.mjs";
import { planWorldChat, planRoleplayChat, encodeChatVariant } from "./world-chat.mjs";
import { LocalFriendshipStore } from "./friendship-store.mjs";
import { createFriendMenus } from "./friend-menus.mjs";
import { friendshipSettings } from "./friendships.mjs";
import { createFriendNotifications } from "./friend-notifications.mjs";
import { createFriendRequests } from "./friend-requests.mjs";
import { createPlayerTrading, resolveTradeCommandPartner } from "./player-trading.mjs";
import { planTradeFeedback } from "./trade-feedback.mjs";
import { planPrivateMessage, redactPrivateMessageLog } from "./private-messages.mjs";
import { buildOtherPlayerDialog, buildWornClothesDialog, resolvePlayerInspection } from "./player-inspection.mjs";
import { TEA_BASKET_ITEM_ID } from "./tree-harvest-modifiers.mjs";
import { inventoryConversionSpec, stageInventoryConversion } from "./inventory-conversions.mjs";
import { inventoryDropPlacementMessage, inventoryDropPosition } from "./inventory-drop-placement.mjs";
import { isTileFinishItem } from "./tile-finishes.mjs";
import { isDoorMoverItem, stageOwnedDoorMove } from "./door-mover.mjs";
import { isWaterBucketItem, TILE_FLAG_ON_FIRE } from "./tile-water.mjs";
import { COMBUSTION_SMOKE_EFFECT_ID } from "./combustible-box.mjs";
import { isChemicalCombinerItem } from './chemical-combiner-items.mjs';
import { VIP_ENTRANCE_ID, vipEntranceSnapshot } from './vip-entrance-extra.mjs';
import { buildVIPEntranceDialog, applyVIPEntranceSettings, vipEntranceMessage } from './vip-entrance.mjs';
import { stageChemicalCombination, chemicalCombinationMessage } from './chemical-combining.mjs';
import { stageFireExtinguish } from "./firefighting.mjs";
import { isTargetedTileConsumable, stageTargetedTileConsumable } from "./targeted-consumables.mjs";
import { encodePhoneBoothSmokePacket, encodeParticleEffectPacket, LOVE_POTION_PARTICLE_EFFECT_ID, MAGIC_EGG_GROWTH_PARTICLE_EFFECT_ID } from "./particle-effects.mjs";
import { displayBlockMessage, planDisplayBlockTransfer } from "./display-block-inventory.mjs";
import { encodeItemDepositEffect, encodeItemRecoveryEffect } from "./item-recovery-effect.mjs";
import { FIRE_IGNITION_EFFECT_ID, FIRE_EXTINGUISH_EFFECT_ID, HIGHLY_COMBUSTIBLE_BOX_ITEM_ID } from "./tile-fire.mjs";
import { applyGivingTreeAction, isGivingTreeItem } from "./giving-tree-extra.mjs";
import {
  LOCAL_EVENT_DEFINITIONS,
  localEventSnapshot,
  localEventStatusLines,
  nextLocalEventBoundary,
  parseLocalEventCommand,
  stageLocalEventCommand,
} from "./local-events.mjs";
import {
  buildAudioGearDialog,
  buildBulletinDialog,
  buildDisplayBlockDialog,
  buildDisplayShelfDialog,
  buildDoorDialog,
  buildPaintingEaselDialog,
  buildSignDialog,
  buildStorageDialog,
  buildMannequinDialog,
  buildPathMarkerDialog,
  buildPhoneBoothDialog,
  buildPhoneBoothSwapDialog,
  buildWorldLockDialog,
  buildVendingDialog,
  buildXenoniteDialog,
  doorActivationFailureMessage,
  findDoorArrival,
  isDisplayBlockTile,
  isAudioGearTile,
  isDisplayShelfTile,
  isBulletinTile,
  isDoorTile,
  isPaintingEaselTile,
  isSignTile,
  isStorageTile,
  isMannequinTile,
  isPathMarkerTile,
  isPhoneBoothTile,
  isTransmutaboothTile,
  isWorldLockTile,
  isVendingTile,
  isXenoniteTile,
  resolveDoorActivation,
} from "./interactive-tiles.mjs";
import { isWorldPositionOnTile } from "./phone-booth-extra.mjs";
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
} from "./creative-controls.mjs";
import {
  AREA_LOCK_CAPACITY,
  buildDiamondLockConversionDialog,
  stageLockCurrency,
  isAreaLockItemID,
  LOCK_CURRENCY_ACTION,
  lockConversionMessage,
  worldLockTile,
} from "./lock-behavior.mjs";
import {
  applyBasicTileAction,
  applyTimedTilePunch,
  applyLocalBreakHit,
  localPunchBlockDamage,
  localBlockDurability,
  clearLocalBreakProgressAt,
  creditCreativeStack,
  creativeStackAmount,
  isClassicChestItem,
  isClientInventorySafeItem,
  isPermanentBedrockBoundaryTile,
  isTargetedGrowSprayItem,
  isWorldGrowSprayItem,
  makeInventoryData,
  MAX_INVENTORY_ENTRIES,
  normalizeCreativeInventory,
  normalModeProtectedForegroundReason,
  parseCreativeItemRequest,
  removeCreativeStack,
  sanitizeBasicWorld,
  toggleClassicChest,
} from "./sandbox-protocol.mjs";
import {
  isWeatherMachineItem,
  parseWeatherArgument,
  setWorldWeather,
  toggleWeatherMachine,
  weatherListLines,
  weatherName,
} from "./weather.mjs";
import {
  CLOTHING_ITEM_TYPE,
  clothingSlotForItem,
  clothingVariantGroups,
  createClothingSlots,
  decodeXenonitePolicy,
  FIRE_HOSE_POWER,
  resolveWearableEffects,
  serializeCharacterStatePacket,
  unequipAllWearables,
} from "./wearable-effects.mjs";
import {
  applyWardrobePreset,
  isWardrobePresetKey,
  saveCurrentWardrobePreset,
  wardrobePresetUpdateArguments,
} from "./wardrobe-presets.mjs";
import {
  animationPreferenceStateVariants,
  encodeAnimationPreferenceVariant,
  parseAnimationPreferenceAction,
  stageAnimationPreference,
} from "./animation-preferences.mjs";
import {
  TEMPORARY_POWER,
  stageTemporaryConsumable,
  formatTemporaryEffectDuration,
  nextTemporaryEffectExpiry,
  pruneTemporaryEffects,
  temporaryEffectForItem,
} from "./temporary-effects.mjs";
import {
  applyRectangleEdit,
  parseClearArguments,
  parseFillArguments,
  repairCanonicalMainDoor,
  restoreWorldEditSnapshot,
} from "./world-edit.mjs";
import {
  isCheckpointItem,
  isRandomBlockItem,
  resolveCheckpointRespawn,
} from "./mechanical-tiles.mjs";
import { buildMechanicalDialog, isPunchToggleItem, mechanicalDialogName, mechanicalSnapshot,
  MECHANICAL_DIALOG_NAMES, planMechanicalPunch } from "./mechanical-interactions.mjs";
import { planCheckpointActivation, removesSavedCheckpoint } from "./checkpoint-interactions.mjs";
import { planGuardianPunch } from "./guardian-interactions.mjs";
import { planRandomBlockPunch } from "./random-block-interactions.mjs";
import { planWeatherMachinePunch } from "./weather-punches.mjs";
import {
  buildWorldValidationMessage,
  parseWorldTravelArgument,
} from "./world-navigation.mjs";
import {
  DEATH_SPIKES_ITEM_ID,
  findDeadlyHazard,
  tryStartDeathCooldown,
} from "./hazards.mjs";
import { stageIcyHeartPickup } from "./icy-heart-pickup.mjs";
import { advanceLoomingShadows } from "./looming-shadows.mjs";
import { createPatchedClientTicketGate } from "./capability-ticket.mjs";
import {
  LOCAL_CONTACT_MAX_HEALTH,
  applyLocalContactDamage,
} from "./contact-damage.mjs";
import { providerRewardSpec } from "./provider-rewards.mjs";
import { buildSeedSpliceRecipeLookup } from "./seed-splice-recipes.mjs";
import { stageOwnedSeedSplice } from "./seed-splicing.mjs";
import { RING_OF_NATURE_GROWTH_PERCENT } from "./seed-growth-modifiers.mjs";
import { decideTreeWillSpawnSeed } from "./loot-drops.mjs";
import {
  applyOrdinarySeedPlacement,
  stageMatureTreeHarvest,
  stageOrdinaryFistBreak,
  autoPickupPunchNeedsSpace,
  stageProviderHarvest,
} from "./loot-transactions.mjs";
import { storageTileHasProtectedContents } from "./storage-extra.mjs";
import { buildPlayerInfoDialog } from "./player-info.mjs";
import {
  applyPlayerTitlesDialog,
  buildPlayerTitlesDialog,
  effectiveTitlePreferences,
  titledCountryState,
  titledPlayerName,
} from "./player-titles.mjs";
import {
  buildLocalInventoryDropDialog,
  buildLocalInventoryTrashDialog,
  buildLocalInventoryTrashConfirmationDialog,
  buildLocalItemInfoDialog,
  isUntradeableInventoryItem,
  parseInventoryActionItemID,
  parseLocalInventoryAmount,
  stageLocalInventoryDrop,
  stageLocalInventoryTrash,
} from "./inventory-actions.mjs";
import {
  buildFavoriteItemsDialog,
  normalizeFavoriteItemIDs,
  toggleFavoriteItem,
} from "./inventory-favorites.mjs";
import {
  applyLocalProfileDialog,
  buildLocalProfileDialog,
  createLocalProfile,
  parseSetSkinAction,
  normalizeLocalDisplayName,
} from "./player-profile.mjs";
import {
  buildOfflineFeatureNotice,
  buildSandboxHelpDialog,
  buildSandboxPlayerDialog,
  parseWrenchNetID,
} from "./sandbox-dashboard.mjs";
import {
  buildTransmutaboothDialog,
  clearPermanentTransmutations,
  isTransmutableClothingItem,
  parseTransmutationRemoveButton,
  permanentTransmutationEventStrings,
  removePermanentTransmutation,
  setPermanentTransmutation,
  TRANSMUTABOOTH_DIALOG_NAME,
  TRANSMUTATION_LINK_EVENT,
} from "./transmutation.mjs";
import {
  applySpotlightDialogReturn,
  buildSpotlightDialog,
  isSpotlightTile,
  layerSpotlightCharacterState,
  SPOTLIGHT_DIALOG_NAME,
} from "./spotlight-extra.mjs";

const LOCAL_AVATAR_COUNTRY = "pt";
const serverOptions = parseServerOptions(process.argv.slice(2));
const HOST = serverOptions.host;
const LAN_MODE = serverOptions.lan;
const PORT = serverOptions.port;
const LOGIN_PORT = serverOptions.loginPort;
const PROBE_ONLY = serverOptions.probe;
const PATCH_READY_PATH = "/offline/patch-ready";
const PATCH_TICKET_TTL_MS = 30_000;
const itemDatabase = loadItemDatabase(serverOptions.itemsDirectory, {
  preferred: process.env.GROWTOPIA_OFFLINE_ITEMS || null,
});
const itemData = itemDatabase.data;

function protonFileHash(data) {
  let hash = 0x55555555;
  for (const byte of data) {
    hash = (((hash >>> 27) | (hash << 5)) + byte) >>> 0;
  }
  return hash;
}

const itemDataHash = protonFileHash(itemData);
const compressedItemData = deflateSync(itemData);
const itemCatalog = decodeItemCatalog(itemData);
const itemLookup = buildItemLookup(itemCatalog.items);
setMaxClientItemID(Math.max(...itemCatalog.items.map(item => item.id)));
const seedSpliceRecipeLookup = buildSeedSpliceRecipeLookup(itemLookup);
const safeCreativeItems = itemCatalog.items.filter(isClientInventorySafeItem);
const transmutableClothingItems = itemCatalog.items.filter(
  isTransmutableClothingItem,
);
const sandboxStore = new LocalSandboxStore(serverOptions.dataDirectory, { itemLookup });
const worldBans = new WorldBanStore(serverOptions.dataDirectory);
const localIdentities = new LocalIdentityRegistry(serverOptions.dataDirectory);
const growIDAccounts = new GrowIDAccounts(serverOptions.dataDirectory, localIdentities);
const growIDRoutes = createGrowIDRoutes({
  accounts: growIDAccounts,
  log: (message) => console.log(`[offline-lab] ${message}`),
});
let localEvents = sandboxStore.loadLocalEvents();
let localEventTimer = null;
let announcedEvents = new Set(localEventSnapshot(localEvents).filter((event) => event.active).map((event) => event.id));
const patchTicketGate = createPatchedClientTicketGate({
  probeMode: PROBE_ONLY,
  ticketTtlMs: PATCH_TICKET_TTL_MS,
  reusableProof: LAN_MODE,
});
const patchTokenURL = serverOptions.patchTokenPath;
const DEFAULT_INVENTORY = [
  [18, 1], // Fist
  [32, 1], // Wrench
  [2, 200], // Dirt
  [10, 200], // Rock
  [14, 200], // Cave Background
  [16, 200], // Grass
  [22, 200], // Daisy
];

// Randomness stays at this live-process boundary. All loot policy and
// transaction helpers require an explicit sample and have deterministic tests.
function nextLootEntropy() {
  return Math.random();
}

function decideLocalTreeSeedDrop(item) {
  return decideTreeWillSpawnSeed(item, itemLookup, {
    sample: nextLootEntropy(),
  });
}

const LOCAL_INTERACTIVE_DIALOG_NAMES = new Set([
  ...GAME_DIALOG_NAMES,
  'vip_edit',
  'camera_edit',
  ...MECHANICAL_DIALOG_NAMES,
  "silkworm_edit",
  "howler_edit",
  "portrait_edit",
  "portrait_expression",
  "door_edit",
  "password_reply",
  "lock_edit",
  "lock_view",
  "xenonite_edit",
  "sign_edit",
  "displayblock_edit",
  "painting_easel_edit",
  "bulletin_edit",
  "mannequin_edit",
  "mannequin_put",
  "vending_edit",
  "vending_buy",
  "vending_purchase",
  "vending_upgrade",
  "display_shelf_edit",
  "storage_edit",
  "storage_quantity",
  "audio_gear_edit",
  "path_marker_edit",
  "phone_booth_edit",
  "phone_booth_swap",
  TRANSMUTABOOTH_DIALOG_NAME,
  SPOTLIGHT_DIALOG_NAME,
]);
const LOCAL_CREATIVE_DIALOG_NAMES = new Set([
  "private_message",
  "popup",
  "worn_clothes",
  "creative_item_browser",
  "sandbox_controls",
  "sandbox_profile",
  "sandbox_titles",
  "sandbox_player_info",
  "lock_currency",
  "world_reset",
  "local_inventory_info",
  "local_inventory_drop",
  "local_inventory_trash",
  "local_inventory_trash_confirm",
  "local_inventory_favorites",
  "sandbox_player_dashboard",
  "acceptaccess",
  "sandbox_help",
  "offline_feature_notice",
]);

// LAN hosting: the invite is the key to the game. A remote address may use
// the login pages and connect only after presenting the invite (a valid launch
// proof) from that address. This Mac's own client always connects over
// loopback.
// Remote address -> the host address it reached (where its handoff points).
const invitedAddresses = new Map();
function plainAddress(address) {
  return String(address ?? "").replace(/^::ffff:/u, "");
}
function isLoopback(address) {
  const plain = plainAddress(address);
  return plain === "127.0.0.1" || plain === "::1";
}
function addressAdmitted(address) {
  return !LAN_MODE || isLoopback(address) || invitedAddresses.has(plainAddress(address));
}

const loginServer = createServer((request, response) => {
  let requestURL;
  try { requestURL = new URL(request.url ?? "/", `http://${HOST}:${LOGIN_PORT}`); }
  catch {
    response.writeHead(400, { "content-type": "text/plain; charset=utf-8", connection: "close" });
    response.end("bad request\n");
    return;
  }
  const path = requestURL.pathname;
  let bodySize = 0;
  let tooLarge = false;
  const chunks = [];

  request.on("data", (chunk) => {
    bodySize += chunk.length;
    if (bodySize > 64 * 1024) tooLarge = true;
    else chunks.push(chunk);
  });

  request.on("end", async () => {
    console.log(`[offline-lab] login ${request.method} ${path} bytes=${bodySize}`);
    if (tooLarge) {
      response.writeHead(413, { "content-type": "text/plain; charset=utf-8" });
      response.end("request too large\n");
      return;
    }
    if (path === PATCH_READY_PATH) {
      if (request.method !== "POST") {
        response.writeHead(405, {
          allow: "POST",
          "cache-control": "no-store",
          connection: "close",
        });
        response.end();
        return;
      }
      const header = request.headers["x-growtopia-patch-token"];
      const presentedToken = Array.isArray(header) ? header[0] : header;
      const remote = plainAddress(request.socket.remoteAddress);
      if (LAN_MODE && !isLoopback(remote)) {
        // A friend's invite admits their address. It never issues a launch
        // ticket, so it can't pick a profile or skip the password.
        const valid = patchTicketGate.verifyProof(presentedToken);
        if (valid) invitedAddresses.set(remote, plainAddress(request.socket.localAddress));
        else console.warn("[offline-lab] rejected invite from", remote);
        response.writeHead(valid ? 204 : 403, { "cache-control": "no-store", connection: "close" });
        response.end();
        return;
      }
      const result = patchTicketGate.issueTicket(presentedToken, {
        profileName: request.headers["x-growtopia-local-profile"] ?? null,
      });
      if (!result.accepted) {
        console.warn(`[offline-lab] rejected patch-ready proof: ${result.reason}`);
        response.writeHead(403, {
          "cache-control": "no-store",
          connection: "close",
        });
        response.end();
        return;
      }
      console.log("[offline-lab] exact-client patch proof accepted");
      response.writeHead(204, {
        "cache-control": "no-store",
        connection: "close",
      });
      response.end();
      return;
    }
    if (!addressAdmitted(request.socket.remoteAddress)) {
      response.writeHead(403, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", connection: "close" });
      response.end("Ask the host for an invite.\n");
      return;
    }
    // First-run age confirmation: the client asks which territory it is in
    // (response headers) and for the regional privacy rules. No regional
    // rules apply offline; the player simply confirms an age.
    if (path === "/agegate/profile") {
      response.writeHead(200, {
        "cache-control": "no-store",
        connection: "close",
        "content-type": "application/json",
        "ubisoft-zone": "US",
        "use-1stparty-agegate": "0",
      });
      response.end("{}");
      return;
    }
    if (path === "/agegate/privacy-v2") {
      const body = JSON.stringify({ Territories: [], Regulations: [] });
      response.writeHead(200, {
        "cache-control": "no-store",
        connection: "close",
        "content-type": "application/json",
        "content-length": Buffer.byteLength(body),
      });
      response.end(body);
      return;
    }
    try {
      const handled = await growIDRoutes.handle({
        method: request.method,
        path,
        url: requestURL,
        body: Buffer.concat(chunks).toString("utf8"),
        headers: request.headers,
        local: ["127.0.0.1", "::1"].includes(plainAddress(request.socket.remoteAddress)),
      }, response);
      if (handled) return;
    } catch (error) {
      console.error("[offline-lab] login request failed", error);
      if (!response.headersSent) response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      response.end("login failed\n");
      return;
    }
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("offline login route not found\n");
  });
});

const server = new Client({
  enet: {
    ip: HOST,
    port: PORT,
    maxPeers: 32,
    channelLimit: 2,
    useNewServerPacket: true,
  },
});

const sessions = new Map();
const presetWorldsMenu = createPresetWorldsMenu({
  names: () => sandboxStore.listWorldNames(), hiddenNames: () => hiddenDiscoveryWorlds(sandboxStore),
  send: (player, ...values) => player.peer.send(Variant.from(...values)),
  warp: (player, name) => enterWorld(player.peer, name),
  back: player => showSandboxPlayerDashboard(player, String(player.avatarNetID)),
});
const friendshipStore = new LocalFriendshipStore(serverOptions.dataDirectory);
const myWorldsMenu = createMyWorldsMenu({worlds: () => sandboxStore.listWorldNames().map(name => sandboxStore.loadWorld(name)),
  send: (player, ...values) => player.peer.send(Variant.from(...values)), warp: (player, name) => enterWorld(player.peer, name),
  home: player => homeCommands(player, "home"), back: player => showSandboxPlayerDashboard(player, String(player.avatarNetID)),
});
const profileSharingMenu = createProfileSharingMenu({send: (player, ...values) => player.peer.send(Variant.from(...values)), back: player => showSandboxPlayerDashboard(player, String(player.avatarNetID))});
const homeSelection = createHomeSelection({send: (player, ...values) => player.peer.send(Variant.from(...values)), warp: (player, name) => enterWorld(player.peer, name)});
const homeCommands = createHomeCommands({send: sendConsole, setFeedback: (player, text) => player.peer.send(Variant.from("OnTalkBubble", player.avatarNetID, text, 0, 0)), warp: (player, name) => enterWorld(player.peer, name)});
const friendNotifications = createFriendNotifications({ store: friendshipStore,
  players: () => sessions.values(), connected: player => player.peer.native?.connected === true,
  send: (player, ...values) => player.peer.send(TankPacket.from({ type: 1, netID: -1, state: 8, data: () => encodeChatVariant(values) })),
  sound: (player, file) => player.peer.send(TextPacket.from(3, `action|play_sfx\nfile|${file}\ndelayMS|0`)),
});
const friendMenus = createFriendMenus({ store: friendshipStore,
  warp: (session, worldName) => enterWorld(session.peer, worldName),
  options: userID => friendshipStore.options(userID), saveOptions: (userID, value) => friendshipStore.changeOptions(userID, value),
  sendMessage: (session, userID, message) => {
    const target = [...sessions.values()].find(player => player.loggedIn && player.userID === userID);
    if (target) handlePrivateMessageCommand(session, "msg", `${target.identityName} ${message}`);
    else sendConsole(session, "That friend is not online right now.");
  },
  identities: () => localIdentities.load().identities, players: () => sessions.values(),
  send: (session, ...values) => session.peer.send(TankPacket.from({ type: 1, netID: -1, state: 8, data: () => encodeChatVariant(values) })),
  fatal: error => { console.error("[offline-lab] friend menu persistence failed", error); process.exit(1); },
});
const friendRequests = createFriendRequests({ store: friendshipStore,
  send: (session, ...values) => session.peer.send(TankPacket.from({ type: 1, netID: -1, state: 8, data: () => encodeChatVariant(values) })),
  sound: (session, file) => session.peer.send(TextPacket.from(3, `action|play_sfx\nfile|${file}\ndelayMS|0`)),
  nameFor: session => playerTitlePresentation(session).name,
  fatal: error => { console.error("[offline-lab] friendship persistence failed; restart before admitting players", error); process.exit(1); },
});
const playerTrading = createPlayerTrading({ itemLookup,
  canRequest: (player, target) => !friendshipSettings(friendshipStore.load(), target.userID, player.userID)?.blockTrade,
  send: (session, ...values) => session.peer.send(TankPacket.from({ type: 1, netID: -1, state: 8, data: () => encodeChatVariant(values) })),
  console: sendConsole, inventory: session => sendInventory(session.peer, session), appearance: sendPlayerAppearance,
  completed: trade => {
    const feedback = planTradeFeedback(trade.players, trade.offers);
    for (const transfer of feedback.transfers) sendPacketToWorld(trade.worldName, transfer.packet);
    for (const sound of feedback.sounds) trade.players[sound.recipient].peer.send(
      Variant.from({ netID: sound.avatarNetID, delay: sound.delayMs }, "OnPlayPositioned", sound.file));
  },
  fatal: error => {
    console.error("[offline-lab] trade persistence failed; restart to recover before admitting players", error);
    // No disconnect-time save may overwrite either durable after-image.
    process.exit(1);
  },
});
const howlerWorlds = new Map();
const steamWorlds = new Map();
const obeliskWorlds = new Map();
const activeGameWorlds = new Map();
const publishedHeartMonitors = new Map();
const heartMonitorNames = new Map();
if (!PROBE_ONLY) setInterval(refreshHeartMonitors, 1000).unref();

function heartMonitorPresence(worlds = []) {
  const presence = new Map([...sessions.values()].filter(player => player.loggedIn)
    .map(player => [player.userID, { online: true, displayName: player.displayName }]));
  for (const [userID, player] of presence) heartMonitorNames.set(userID, player.displayName);
  for (const world of worlds) for (const tile of world?.tiles ?? []) {
    const userID = tile.extra?.ownerUserID;
    if (tile.fg !== HEART_MONITOR_ID || !userID || presence.has(userID)) continue;
    if (!heartMonitorNames.has(userID)) heartMonitorNames.set(userID, localPlayerDisplayName(userID));
    presence.set(userID, { online: false, displayName: heartMonitorNames.get(userID) });
  }
  return presence;
}

function refreshHeartMonitors() {
  const occupied = new Map();
  for (const player of sessions.values()) if (player.inWorld && player.world) occupied.set(player.worldName, player.world);
  const presence = heartMonitorPresence(occupied.values());
  for (const name of publishedHeartMonitors.keys()) if (!occupied.has(name)) publishedHeartMonitors.delete(name);
  for (const [name, world] of occupied) {
    const previous = publishedHeartMonitors.get(name) ?? new Map(), current = new Map();
    for (let i = 0; i < world.tiles.length; i++) {
      if (world.tiles[i].fg !== HEART_MONITOR_ID) continue;
      const x = i % world.width, y = Math.floor(i / world.width);
      const data = world.serializeTile(x, y, { heartMonitorPresence: presence });
      current.set(i, data);
      if (!previous.get(i)?.equals(data)) sendPacketToWorld(name, TankPacket.from({ type: 5, state: 8, xPunch: x, yPunch: y, data: () => data }));
    }
    publishedHeartMonitors.set(name, current);
  }
}

if (!PROBE_ONLY) setInterval(() => {
  advanceOccupiedHowlers();
  advanceOccupiedSteam();
  advanceOccupiedObelisks();
  advanceActiveGameWorlds();
  for (const session of sessions.values()) {
    checkLoomingShadows(session);
    checkAdventureTimers(session);
  }
}, 25).unref();

// Match saved-plus-session playtime while bounding loss on abrupt shutdown.
if (!PROBE_ONLY) setInterval(() => {
  for (const player of sessions.values()) if (player.loggedIn) player.activity.checkpoint();
}, 60000).unref();

function advanceOccupiedObelisks() {
  const occupied = new Map();
  for (const player of sessions.values()) if (player.inWorld && player.world) occupied.set(player.worldName, player.world);
  for (const [name, timers] of obeliskWorlds) {
    const world = occupied.get(name);
    if (!world) { obeliskWorlds.delete(name); continue; }
    for (const index of expireObelisks(world, timers)) {
      const x = index % world.width, y = Math.floor(index / world.width);
      // Native full tile reads reset the animation clock. This also ends the
      // replayed effect of a player who joined partway through the countdown.
      sendPacketToWorld(name, TankPacket.from({ type: 5, state: 8, xPunch: x, yPunch: y,
        data: () => world.serializeTile(x, y) }));
    }
  }
}

function advanceOccupiedSteam() {
  const occupied = new Map();
  for (const player of sessions.values()) if (player.inWorld && player.world) occupied.set(player.worldName, player);
  for (const name of steamWorlds.keys()) if (!occupied.has(name)) steamWorlds.delete(name);
  for (const [name, session] of occupied) {
    const runtime = steamWorlds.get(name);
    if (!runtime) continue;
    const result = advanceSteam(session.world, runtime);
    if (result.changes.length) {
      const after = cloneWorldAfterImage(session.world);
      for (const {index,flags} of result.changes) after.tiles[index].flags = flags;
      session.world = session.store.saveWorld(after);
    }
    // Source/travel feedback is client-owned. Only durable device state changes
    // are sent here, after saving, through the native steam handler.
    for (const packet of result.packets) sendPacketToWorld(name, packet);
    for (const door of result.closedDoors) for (const player of sessions.values()) {
      if (!player.inWorld || player.worldName !== name || !overlappingAvatarTiles(player.world, player.x, player.y).some(tile => tile.x === door.x && tile.y === door.y)) continue;
      const cooldown = tryStartDeathCooldown(player.deathCooldownUntil, { nowMs: Date.now() });
      if (cooldown.accepted) { player.deathCooldownUntil = cooldown.cooldownUntil; respawnSession(player, { cause: 'Steam Door' }); }
    }
  }
}

function gamePlayersInWorld(world) {
  return [...sessions.values()].filter(player => player.inWorld && player.worldName === world.name).map(player => {
    const staging = overlappingAvatarTiles(world, player.x, player.y)
      .map(({ x, y }) => world.tileAt(x, y))
      .find(tile => tile?.fg === 1616);
    return { userID: player.userID, staged: Boolean(staging), ...(staging ? { team: staging.extra?.team ?? 4 } : {}) };
  });
}

function publishGameTransition(actor, result, { forceSave = false } = {}) {
  if (!result?.accepted || !result.state || !result.world) return result;
  const name = result.state.worldName;
  const current = actor?.world ?? sandboxStore.loadWorld(name);
  const changedIndices = result.state.originals
    .map(original => original.index)
    .filter(index => JSON.stringify(current.tiles[index]) !== JSON.stringify(result.world.tiles[index]));
  const finishing = result.state.match.status === 'finished';
  let published = result;
  if (forceSave || finishing || changedIndices.length) {
    published = (actor?.store ?? sandboxStore).saveGameTransition(result);
    if (actor) actor.world = published.world;
  } else {
    published = { ...result, world: current };
  }
  if (finishing) activeGameWorlds.delete(name);
  else activeGameWorlds.set(name, published.state);
  const observer = actor ?? [...sessions.values()].find(player => player.inWorld && player.worldName === name);
  if (observer) for (const index of changedIndices) sendTileUpdate(observer, index % published.world.width, Math.floor(index / published.world.width));
  if (finishing) {
    const winners = published.state.match.outcome?.winners ?? [];
    const label = winners.length ? winners.map(id => published.state.match.rules.teams ? gameTeamName(id) : localPlayerDisplayName(id)).join(', ') : 'No winner';
    sendPacketToWorld(name, Variant.from('OnConsoleMessage', `\`2Game over: ${safeVariantText(label, 120)}.\`\``));
    for (const player of sessions.values()) if (player.inWorld && player.worldName === name) playFeedbackSound(player, 'race_end.wav');
  }
  return published;
}

function advanceActiveGameWorlds() {
  const nowMs = Date.now();
  for (const [name, state] of activeGameWorlds) {
    if (state.match.deadlineMs === null || nowMs < state.match.deadlineMs) continue;
    const actor = [...sessions.values()].find(player => player.inWorld && player.worldName === name);
    const world = actor?.world ?? sandboxStore.loadWorld(name);
    const advanced = advanceGameWorld(world, state, nowMs);
    if (!advanced.accepted) {
      console.error(`[offline-lab] game deadline failed in ${name}: ${advanced.reason}`);
      continue;
    }
    if (advanced.changed) publishGameTransition(actor, advanced);
  }
}

function updateGameMovement(session, nowMs) {
  let state = activeGameWorlds.get(session.worldName);
  if (!state?.match || state.match.status !== 'running') return;
  let world = session.world, result = null, changed = false;
  const overlaps = overlappingAvatarTiles(world, session.x, session.y);
  const overlapIndices = new Set(overlaps.map(({ x, y }) => x + y * world.width));
  for (const flag of state.flags) {
    const at = flag.x + flag.y * world.width;
    if (!overlapIndices.has(at) || !['home', 'dropped'].includes(flag.status)) continue;
    result = takeGameFlag(world, state, session.userID, flag.sourceIndex, flag.x, flag.y, nowMs);
    if (result.accepted) { changed ||= result.changed; world = result.world; state = result.state; }
  }
  const goal = overlaps.find(({ x, y }) => [1658, 5998].includes(world.tiles[x + y * world.width]?.fg));
  const position = goal ?? overlaps[0];
  if (position) {
    const scored = enterGameGoal(world, state, session.userID, position.x, position.y, nowMs);
    if (scored.accepted) { changed ||= scored.changed; result = scored; }
  }
  if (result?.accepted && changed) publishGameTransition(session, { ...result, changed: true });
}

function advanceOccupiedHowlers() {
  const occupied = new Map();
  for (const player of sessions.values()) if (player.inWorld && player.world) {
    if (!occupied.has(player.worldName)) occupied.set(player.worldName, []);
    occupied.get(player.worldName).push(player);
  }
  for (const name of howlerWorlds.keys()) if (!occupied.has(name)) howlerWorlds.delete(name);
  const nowMs = Date.now();
  for (const [name, players] of occupied) {
    if (!howlerWorlds.has(name)) howlerWorlds.set(name, createHowlerRuntime());
    const result = advanceHowlers(players[0].world, howlerWorlds.get(name), nowMs, players);
    for (const packet of result.packets) sendPacketToWorld(name, packet);
    for (const player of result.hitPlayers) {
      const cooldown = tryStartDeathCooldown(player.deathCooldownUntil, { nowMs });
      if (cooldown.accepted) { player.deathCooldownUntil = cooldown.cooldownUntil; respawnSession(player, { cause: 'Howler blast' }); }
    }
  }
}

function sendAdventureTile(session, x, y) {
  const data = session.world?.serializeTile(x, y, { heartMonitorPresence: heartMonitorPresence([session.world]) });
  if (data) session.peer.send(TankPacket.from({ type: 5, state: 8, xPunch: x, yPunch: y,
    data: () => projectAdventureTile(data, session.adventure, session.world, x, y) }));
}

function checkAdventureTimers(session) {
  if (!session.inWorld || !session.world) return;
  const nowMs = Date.now(), expired = expireAdventureGorillas(session.adventure, nowMs);
  for (const tile of expired) sendAdventureTile(session, tile.x, tile.y);
  if (!expired.length) return;
  const hazard = findDeadlyHazard(session.world, session.x, session.y, itemLookup, { adventure: session.adventure, nowMs }).hazard;
  if (hazard?.itemID !== GORILLA_ID) return;
  const cooldown = tryStartDeathCooldown(session.deathCooldownUntil, { nowMs });
  if (cooldown.accepted) {
    session.deathCooldownUntil = cooldown.cooldownUntil;
    respawnSession(session, { cause: hazard.itemName });
  }
}

function checkLoomingShadows(session) {
  if (!session.inWorld || !session.world) return false;
  const nowMs=Date.now();
  const result=advanceLoomingShadows(session.world,session.loomingShadowTimers,session.x,session.y,session.clothing,session.inventory,nowMs);
  session.loomingShadowTimers=result.timers;
  if (!result.hazard) return false;
  const cooldown=tryStartDeathCooldown(session.deathCooldownUntil,{nowMs});
  if (cooldown.accepted) {
    session.deathCooldownUntil=cooldown.cooldownUntil;
    respawnSession(session,{cause:result.hazard.itemName});
  }
  return true;
}

function packetName(type) {
  return ["unknown", "hello", "generic-text", "action", "game", "error", "track", "client-log-request", "client-log-response"][type] ?? `type-${type}`;
}

function redact(text) {
  return redactPrivateMessageLog(text)
    .replace(/(^|\n)(\|?)(tankIDPass|ltoken|token|UUIDToken|refreshToken|user|wk|zf|hash2?|klv)\|[^\n]*/gi, "$1$2$3|[redacted]")
    .replace(/(^|\n)(tankIDName)\|[^\n]*/gi, "$1$2|offline-player");
}

function safeVariantText(value, maximumCharacters = 512) {
  // growtopia.js 2.2.0 writes JavaScript string length while encoding UTF-8.
  // Keep dynamic Variant strings ASCII so its length prefix always matches the
  // bytes consumed by the official client.
  return String(value ?? "")
    .replace(/[^\x20-\x7e]/g, "?")
    .slice(0, maximumCharacters);
}

function animationPreferencePacket(payload) {
  return TankPacket.from({
    type: 1,
    netID: -1,
    state: 0x8,
    data: () => payload,
  });
}

function animationPreferenceStatePackets(preferences) {
  return animationPreferenceStateVariants(preferences).map(
    animationPreferencePacket,
  );
}

function localPlayerDisplayName(userID) {
  if (userID === PRESET_IMPORT_OWNER_USER_ID) return "Unclaimed preset";
  const active = [...sessions.values()].find(candidate => candidate.loggedIn && candidate.userID === userID);
  if (active) return active.displayName;
  const identity = localIdentities.load().identities.find(candidate => candidate.userID === userID);
  return identity ? sandboxStore.forPlayer(userID).loadPlayerState().profile.displayName : `Local player ${userID}`;
}

function publishAvatarPosition(session) {
  sendPacketToWorld(session.worldName, TankPacket.from({ type: 0, netID: session.avatarNetID,
    xPos: session.x, yPos: session.y, state: session.movementState ?? 0 }), session);
}

function bindSessionIdentity(session, requestedName) {
  if (!normalizeLocalIdentityName(requestedName)) {
    sendConsole(session, "Choose a local profile name with 1–32 letters, digits, underscores or hyphens.");
    return false;
  }
  const result = localIdentities.resolve(requestedName);
  if (!result.accepted) {
    sendConsole(session, "This local profile could not be selected.");
    return false;
  }
  const identity = result.identity;
  if ([...sessions.values()].some(other => other !== session && other.loggedIn && other.userID === identity.userID)) {
    sendConsole(session, "`4Already playing.`` This GrowID is connected from another game. Close it there first.");
    return false;
  }
  const occupied = new Set([...sessions.values()].filter(other => other.loggedIn).map(other => other.avatarNetID));
  let avatarNetID = 1;
  while (occupied.has(avatarNetID)) avatarNetID++;
  const store = sandboxStore.forPlayer(identity.userID);
  const activity = new LocalPlayerActivity(store.playerDirectory());
  const worldHistory = new LocalWorldHistoryStore(store.playerDirectory());
  worldHistory.load();
  const homeWorld = new LocalHomeWorldStore(store.playerDirectory());
  homeWorld.load();
  const profileSharing = new LocalProfileSharingStore(store.playerDirectory());
  profileSharing.load();
  const loadedPlayer = store.loadPlayerState(DEFAULT_INVENTORY);
  const inventory = normalizeCreativeInventory(loadedPlayer.inventory, itemLookup);
  inventory.set(18, 1);
  inventory.set(32, 1);
  if (inventory.size > MAX_INVENTORY_ENTRIES) throw new Error("Saved inventory has no room for mandatory tools");
  const clothing = createClothingSlots(loadedPlayer.clothing);
  const controls = createCreativeControls(loadedPlayer.controls);
  // A new player shows their own name. The first local profile keeps the
  // historical default unless it belongs to a GrowID.
  const namedByIdentity = identity.userID !== 1 || growIDAccounts.find(identity.name) !== null;
  const profile = createLocalProfile(namedByIdentity && !existsSync(store.playerPath("player.json"))
    ? { ...loadedPlayer.profile, displayName: normalizeLocalDisplayName(identity.name) ?? `LocalPlayer${identity.userID}` }
    : loadedPlayer.profile);
  for (const [slot, itemID] of Object.entries(clothing)) {
    const item = itemLookup.byID.get(itemID);
    if (!inventory.has(itemID) || clothingSlotForItem(item) !== slot) {
      clothing[slot] = 0;
    }
  }
  const favoriteItemIDs = new Set(
    store.loadFavoriteItemIDs().filter((itemID) =>
      inventory.has(itemID) &&
      isClientInventorySafeItem(itemLookup.byID.get(itemID))
    ),
  );
  const transmutationLinks = store.loadTransmutationLinks();
  const wardrobePresets = store.loadWardrobePresets();
  const animationPreferences = store.loadAnimationPreferences();
  const titles = store.loadTitlePreferences();
  store.saveFavoriteItemIDs(favoriteItemIDs);
  // Persist schema migration plus inventory/clothing repairs immediately;
  // otherwise a malformed or schema-1 player file would be re-repaired on
  // every restart until the next /item or equip action.
  store.savePlayerState(
    inventory,
    clothing,
    controls,
    loadedPlayer.respawn,
    profile,
    loadedPlayer.gems,
  );
  Object.assign(session, {
    store,
    worldHistory,
    homeWorld,
    profileSharing,
    activity,
    userID: identity.userID,
    accountCreatedAt: identity.createdAt,
    identityName: identity.name,
    connectionID: randomUUID(),
    avatarNetID,
    loggedIn: false,
    inWorld: false,
    movementState: 0,
    displayName: profile.displayName,
    countryCode: LOCAL_AVATAR_COUNTRY,
    profile,
    inventory,
    favoriteItemIDs,
    gems: loadedPlayer.gems,
    clothing,
    transmutationLinks,
    wardrobePresets,
    animationPreferences,
    titles,
    controls,
    respawn: loadedPlayer.respawn,
    itemBrowser: { query: "", page: 0 },
    temporaryEffects: store.loadTemporaryEffects(),
    temporaryEffectTimer: null,
    deathCooldownUntil: 0,
    contactHealth: null,
    lastLockActivation: null,
    lastLockConversion: null,
    lastInventoryConversion: null,
    lastZoomReassertAt: 0,
    spotlightTileIndex: null,
    worldUndo: null,
    interactiveDialogContext: null,
    inventoryActionContext: null,
    characterProfile: null,
    world: null,
    worldName: null,
  });
  return true;
}

// GrowID logins arrive with the refresh token from the login web view. Like
// the real login server, answer with OnSendToServer: the client saves its
// token for later auto-login (checktoken) and reconnects with a one-time
// handoff (UUIDToken) that completes the login.
const HANDOFF_TTL_MS = 30_000;
const LOGIN_DEADLINE_MS = 30_000;
const pendingHandoffs = new Map();

function handoffAddress(session) {
  const remote = plainAddress(session.peer.native?.ip ?? "127.0.0.1");
  if (!LAN_MODE || remote === "127.0.0.1") return "127.0.0.1";
  // The address this machine used to reach us with its invite is the one its
  // sandbox allows.
  const reached = invitedAddresses.get(remote);
  if (reached && /^\d+\.\d+\.\d+\.\d+$/u.test(reached)) return reached;
  const peerOctets = remote.split(".").map(Number);
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      const address = entry.address.split(".").map(Number);
      const mask = entry.netmask.split(".").map(Number);
      if (address.every((octet, index) => (octet & mask[index]) === (peerOctets[index] & mask[index]))) return entry.address;
    }
  }
  // Otherwise (a VPN, or a routed network) use the address the launcher put
  // in the invite, which the joining client is restricted to.
  const interfaces = networkInterfaces();
  return [...(interfaces.en0 ?? []), ...(interfaces.en1 ?? [])].find(entry => entry.family === "IPv4" && !entry.internal)?.address ?? null;
}

// Returns { name, handoff } for an acceptable login packet, or null after
// telling the player why not.
function authenticateLogin(session, fields) {
  // A launch proof alone logs in without a password (tools and tests use it).
  // Only this Mac may do that: over LAN, the invite would otherwise let any
  // friend log in as any player.
  if (session.connectedAt !== undefined && Date.now() - session.connectedAt > LOGIN_DEADLINE_MS) return null;
  const trustedLaunch = session.launchProven && isLoopback(session.peer.native?.ip);
  if (trustedLaunch && session.launchIdentityName) return { name: session.launchIdentityName, handoff: false };
  if (fields.UUIDToken !== undefined) {
    const entry = pendingHandoffs.get(fields.UUIDToken);
    pendingHandoffs.delete(fields.UUIDToken);
    if (entry && entry.expiresAt > Date.now() && growIDAccounts.find(entry.name)?.hash === entry.hash) return { name: entry.name, handoff: false };
    sendConsole(session, "`4That login took too long.`` Please log in again.");
    return null;
  }
  if (fields.ltoken !== undefined) {
    const name = growIDAccounts.resolveToken(fields.ltoken.trim(), { touch: true });
    if (name !== null) return { name, handoff: true };
    session.peer.send(Variant.from("OnConsoleMessage", "`4Your login has expired.`` Please log in again."));
    session.peer.send(Variant.from("SetHasGrowID", 0, "", ""));
    return null;
  }
  if (trustedLaunch && fields.tankIDName !== undefined) return { name: fields.tankIDName, handoff: false };
  sendConsole(session, "`4Please log in with your GrowID.``");
  return null;
}

function sendLoginHandoff(session, name) {
  const address = handoffAddress(session);
  const identity = localIdentities.resolve(name);
  if (address === null || !identity.accepted) return false;
  for (const [uuid, entry] of pendingHandoffs) if (entry.expiresAt <= Date.now()) pendingHandoffs.delete(uuid);
  const uuid = randomUUID().replaceAll("-", "").toUpperCase();
  // Bound to the current password: a reset before the reconnect cancels it.
  const hash = growIDAccounts.find(identity.identity.name)?.hash;
  if (!hash) return false;
  pendingHandoffs.set(uuid, { name: identity.identity.name, hash, expiresAt: Date.now() + HANDOFF_TTL_MS });
  session.peer.send(Variant.from(
    "OnSendToServer", PORT, randomInt(1, 0x7fffffff), identity.identity.userID,
    `${address}|0|${uuid}`, 1, identity.identity.name,
  ));
  return true;
}

function sendInitialSession(peer, login, identityName) {
  const protocol = login.protocol || "225";
  const session = sessions.get(peer.data.netID);
  if (!bindSessionIdentity(session, identityName)) {
    setTimeout(() => { if (sessions.get(peer.data.netID) === session) peer.disconnect("later"); }, 250);
    return;
  }
  const displayName = session.profile.displayName;
  session.displayName = displayName;
  session.activity.start();
  session.loggedIn = true;

  // v5.33 is the newest pinned Mac-specific public database we found. It is a
  // provisional compatibility bridge for v5.55, not an exact asset claim.
  peer.send(
    Variant.from(
      "OnSuperMainStartAcceptLogonHrdxs47254722215a",
      itemDataHash,
      "",
      "growtopia/",
      "",
      `proto=${protocol}|active_holiday=0|server_tick=0|usingStoreNavigation=1|enableInventoryTab=1|bigBackpack=1|`,
      0,
    ),
    Variant.from("SetHasGrowID", 1, session.identityName, ""),
    Variant.from(
      "OnConsoleMessage",
      "`2Welcome to Growtopia Offline!`` Open `wPause -> Items`` (or tap your `wGems``) for any item and Admin/Sandbox Controls, or `wWrench yourself`` for the full dashboard.",
    ),
    ...animationPreferenceStatePackets(session.animationPreferences),
    gemBalancePacket(session.gems, session.controls),
  );
}

function showWorldMenu(peer) {
  const session = sessions.get(peer.data.netID);
  const history = session?.loggedIn ? session.worldHistory.load() : null;
  const personal = history ? buildPersonalWorldMenu(sandboxStore.listWorldNames().map(name => sandboxStore.loadWorld(name)), session.userID, history) : "";
  peer.send(
    Variant.from(
      "OnRequestWorldSelectMenu",
      buildInitialWorldMenu(sandboxStore.listWorldNames(), { history, hiddenNames: hiddenDiscoveryWorlds(sandboxStore) }) + personal,
    ),
    Variant.from(
      "OnConsoleMessage",
      "Choose a saved local world or type any A-Z/0-9 name; new worlds are created and saved locally.",
    ),
  );
}

function recordCameraPresence(session, world, event) {
  if (!world?.tiles.some(tile => SECURITY_CAMERA_IDS.has(tile.fg))) return;
  const after = cloneWorldAfterImage(world);
  if (recordCameraEvent(after, event, session)) session.store.saveWorld(after);
}

function removeAvatarFromWorld(session, { disconnected = false } = {}) {
  presetWorldsMenu.cancel(session);
  kickAll.cancel(session);
  myWorldsMenu.cancel(session);
  profileSharingMenu.cancel(session);
  friendMenus.cancel(session);
  friendRequests.cancel(session);
  playerTrading.cancel(session, "A player left. Trade canceled.", { disconnected });
  session.worldResetContext = null;
  for (const candidate of sessions.values()) {
    if (candidate === session || candidate.playerInspectionContext?.connectionID === session.connectionID) {
      candidate.playerInspectionContext = null;
    }
    if (candidate === session || candidate.lockInvitation?.ownerConnectionID === session.connectionID) {
      candidate.lockInvitation = null;
      candidate.lockInvitationConfirmation = null;
    }
  }
  if (session.inWorld) {
    if (session.cameraWorldName === session.worldName) {
      recordCameraPresence(session, session.world, 'exit');
      session.cameraWorldName = null;
    }
    sendPacketToWorld(session.worldName, Variant.from("OnRemove", `netID|${session.avatarNetID}\n`), session);
  }
}

function leaveWorld(session) {
  session.adventure = createAdventureState();
  removeAvatarFromWorld(session);
  session.loomingShadowTimers=new Map();
  session.spotlightTileIndex = null;
  session.inWorld = false;
  session.world = null;
  session.worldName = null;
  session.worldUndo = null;
  session.contactHealth = null;
  session.interactiveDialogContext = null;
  session.inventoryActionContext = null;
  showWorldMenu(session.peer);
}

function dialogCoordinate(value) {
  if (typeof value !== "string" || !/^\d{1,3}\|*$/u.test(value)) return null;
  return Number.parseInt(value, 10);
}

function sendLocalInteractiveDialog(session, dialog, x, y, storageSelection = null) {
  const match = /(?:^|\n)end_dialog\|([a-z_]+)\|/u.exec(dialog);
  if (!match || !session.worldName) return false;
  session.interactiveDialogContext = {
    worldName: session.worldName,
    dialogName: match[1],
    x,
    y,
    ...(GAME_DIALOG_NAMES.has(match[1]) ? { gameSnapshot: gameObjectSnapshot(session.world?.tileAt(x, y)) } : {}),
    ...(match[1] === 'camera_edit' ? {cameraSnapshot: cameraSettingsSnapshot(session.world?.tileAt(x,y)), cameraPage: 0} : {}),
    ...(match[1] === 'vip_edit' ? {vipSnapshot: vipEntranceSnapshot(session.world?.tileAt(x,y)),
      vipSubjects: new Map([...sessions.values()].filter(p=>p.inWorld&&p.worldName===session.worldName).map(p=>[p.avatarNetID,p.connectionID]))} : {}),
    ...(['portrait_edit','portrait_expression'].includes(match[1]) ? { portraitSnapshot: portraitSnapshot(session.world?.tileAt(x,y)),
      portraitSubjects: new Map([...sessions.values()].filter(p => p.inWorld && p.worldName === session.worldName).map(p => [p.avatarNetID, p.connectionID])) } : {}),
    ...(match[1] === 'howler_edit' ? { howlerSnapshot: howlerSnapshot(session.world?.tileAt(x,y)) } : {}),
    ...(match[1] === 'silkworm_edit' ? { silkwormSnapshot: silkwormSnapshot(session.world?.tileAt(x,y)) } : {}),
    ...(MECHANICAL_DIALOG_NAMES.has(match[1]) ? { mechanicalSnapshot: mechanicalSnapshot(session.world?.tileAt(x, y)) } : {}),
    ...(["vending_buy", "vending_purchase"].includes(match[1]) ? { offerSnapshot: vendingOfferSnapshot(session.world?.tileAt(x, y)) } : {}),
    ...(["phone_booth_edit", "phone_booth_swap"].includes(match[1]) ? { boothSnapshot: phoneBoothSnapshot(session.world?.tileAt(x, y)) } : {}),
    ...(match[1] === "display_shelf_edit" ? { shelfSnapshot: displayShelfSnapshot(session.world?.tileAt(x, y)) } : {}),
    ...(["vending_edit", "vending_upgrade"].includes(match[1]) ? { vendingSnapshot: vendingSnapshot(session.world?.tileAt(x, y)) } : {}),
    ...(match[1] === "password_reply" ? { passwordSnapshot: passwordDoorSnapshot(session.world?.tileAt(x, y)) } : {}),
    ...(["door_edit", "sign_edit", "path_marker_edit"].includes(match[1]) ? {
      textTileSnapshot: JSON.stringify({ fg: session.world?.tileAt(x, y)?.fg, extra: session.world?.tileAt(x, y)?.extra }),
    } : {}),
    ...(["lock_edit", "lock_view"].includes(match[1]) ? {
      lockSnapshot: lockAccessSnapshot(session.world?.tileAt(x, y)),
      presetLockSnapshot: presetLockSnapshot(session.world?.tileAt(x, y)),
      lockRevision: publishedTileRevision(session.world, x, y),
    } : {}),
    ...(match[1] === "displayblock_edit" ? { displaySnapshot: JSON.stringify(session.world?.tileAt(x, y)?.extra) } : {}),
    ...(["mannequin_edit", "mannequin_put"].includes(match[1]) ? {
      mannequinSnapshot: JSON.stringify(session.world?.tileAt(x, y)?.extra),
    } : {}),
    ...(["storage_edit", "storage_quantity"].includes(match[1]) ? {
      storageSnapshot: storageDialogSnapshot(session.world?.tileAt(x, y)), storageSelection,
    } : {}),
  };
  session.peer.send(Variant.from("OnDialogRequest", dialog));
  return true;
}

function reconcileFavoriteItems(session) {
  const previous = normalizeFavoriteItemIDs(session.favoriteItemIDs);
  const itemIDs = previous.filter((itemID) => {
    const item = itemLookup.byID.get(itemID);
    return session.inventory.has(itemID) && isClientInventorySafeItem(item);
  });
  const removedItemIDs = previous.filter((itemID) => !itemIDs.includes(itemID));
  if (removedItemIDs.length > 0) {
    session.favoriteItemIDs = new Set(itemIDs);
    session.store.saveFavoriteItemIDs(itemIDs);
  }
  return { itemIDs, removedItemIDs };
}

function favoriteUpdateVariants(itemIDs, favorite) {
  return itemIDs.map((itemID) =>
    Variant.from("OnFavItemUpdated", itemID, favorite ? 1 : 0)
  );
}

function sendInventory(peer, session) {
  playerTrading.inventoryChanged(session);
  const equippedItemIDs = Object.values(session.clothing).filter((id) => id > 0);
  const data = makeInventoryData(
    session.inventory,
    itemLookup,
    MAX_INVENTORY_ENTRIES,
    equippedItemIDs,
  );
  const favorites = reconcileFavoriteItems(session);
  peer.send(
    TankPacket.from({ type: 9, state: 0x8, data: () => data }),
    ...favoriteUpdateVariants(favorites.removedItemIDs, false),
    ...favoriteUpdateVariants(favorites.itemIDs, true),
  );
}

function gemBalancePacket(gems, controls) {
  return TankPacket.from({ type: 1, netID: -1, state: 8, data: () => encodeGemBalanceVariant(gems, { recycle: canRecycle(controls) }) });
}

function sendTransmutationLinks(session) {
  session.peer.send(
    Variant.from(
      TRANSMUTATION_LINK_EVENT,
      ...permanentTransmutationEventStrings(session.transmutationLinks, {
        itemLookup,
      }),
    ),
  );
}

function saveSessionPlayer(session) {
  session.store.savePlayerState(
    session.inventory,
    session.clothing,
    session.controls,
    session.respawn,
    session.profile,
  );
}

function saveSessionAndWorld(session, world = session.world) {
  session.store.saveWorldAndPlayerState(world, {
    inventory: session.inventory,
    clothing: session.clothing,
    controls: session.controls,
    respawn: session.respawn,
    profile: session.profile,
  });
}

function sendConsole(session, message) {
  session.peer.send(Variant.from("OnConsoleMessage", message));
}

function refreshLocalEvents() {
  if (localEventTimer) clearTimeout(localEventTimer);
  const nowMs = Date.now();
  const snapshot = localEventSnapshot(localEvents, nowMs);
  const active = new Set(snapshot.filter((event) => event.active).map((event) => event.id));
  for (const event of snapshot) {
    if (active.has(event.id) === announcedEvents.has(event.id)) continue;
    for (const session of sessions.values()) {
      if (!session.inWorld) continue;
      sendConsole(session, `\`2Offline ${event.name} ${event.active ? "has started" : "has ended"}. Use /events for details.\`\``);
    }
  }
  announcedEvents = active;
  const boundary = nextLocalEventBoundary(localEvents, nowMs);
  // Recheck wall time at least once per minute, including after sleep/clock edits.
  if (boundary !== null || active.size > 0) {
    localEventTimer = setTimeout(refreshLocalEvents, Math.max(1, Math.min(60_000, (boundary ?? nowMs + 60_000) - nowMs)));
    localEventTimer.unref();
  } else localEventTimer = null;
}

function handleLocalEventCommand(session, argument) {
  const command = parseLocalEventCommand(argument);
  if (!command.accepted) {
    sendConsole(session, "`6Usage: /event <carnival|winterfest|lunarnewyear> <status|items|start [hours]|stop|schedule YYYY-MM-DDTHH:MM:SSZ [hours]>. Auto is available for carnival and winterfest only.``");
    return;
  }
  if (command.action === "items") {
    showCreativeItemBrowser(session, { query: LOCAL_EVENT_DEFINITIONS[command.id].query, page: 0 });
    return;
  }
  if (command.action !== "status") {
    const staged = stageLocalEventCommand(localEvents, command);
    // Publish to sessions only after the flushed atomic replacement succeeds.
    localEvents = sandboxStore.saveLocalEvents(staged);
    refreshLocalEvents();
  }
  for (const line of localEventStatusLines(localEvents)) sendConsole(session, `\`w${line}\`\``);
  if (command.action === "auto") {
    sendConsole(session, "`6Offline calendar: Carnival starts the second Friday each month for 72 hours; WinterFest starts December 15 for 14 days. Lunar New Year uses explicit start/schedule only. All dates use UTC.``");
  }
  sendConsole(session, "`6Event timing and item browsing are available. Event minigames, NPCs and reward pools are still being implemented.``");
}

function playFeedbackSound(session, sound) {
  if (!session.controls?.feedbackSounds) return;
  session.peer.send(
    Variant.from({ netID: session.avatarNetID }, "OnPlayPositioned", `audio/${sound}`),
  );
}

function scheduleTemporaryEffectExpiry(session) {
  if (session.temporaryEffectTimer) {
    clearTimeout(session.temporaryEffectTimer);
    session.temporaryEffectTimer = null;
  }
  const nextExpiry = nextTemporaryEffectExpiry(session.temporaryEffects);
  if (nextExpiry === null) return;
  const delay = Math.max(10, Math.min(0x7fffffff, nextExpiry - Date.now() + 5));
  session.temporaryEffectTimer = setTimeout(() => {
    session.temporaryEffectTimer = null;
    if (sessions.get(session.netID) !== session) return;
    const pruned = pruneTemporaryEffects(session.temporaryEffects);
    session.temporaryEffects = pruned.effects;
    if (pruned.changed && session.inWorld) sendPlayerAppearance(session);
    else scheduleTemporaryEffectExpiry(session);
  }, delay);
  session.temporaryEffectTimer.unref?.();
}

function sendCameraZoom(session, duration = 400) {
  session.lastZoomReassertAt = Date.now();
  session.peer.send(
    Variant.from("OnZoomCamera", [session.controls.cameraZoom], duration),
  );
}

function sendWorldWeather(session) {
  if (!session.world) return;
  sendPacketToWorld(session.worldName, Variant.from("OnSetCurrentWeather", session.world.weatherID));
}

function isLocallyOwnedWorld(world, playerUserID) {
  return ownsLock(worldLockTile(world)?.tile, playerUserID);
}

function activeSpotlightTileIndex(session) {
  const index = session.spotlightTileIndex;
  if (
    !session.inWorld ||
    !session.world ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= session.world.tiles.length ||
    !isSpotlightTile(session.world.tiles[index])
  ) {
    session.spotlightTileIndex = null;
    return null;
  }
  return index;
}

function clearSessionSpotlight(session, { publish = true } = {}) {
  const changed = Number.isInteger(session.spotlightTileIndex);
  session.spotlightTileIndex = null;
  if (changed && publish && session.inWorld && session.world) {
    sendPlayerAppearance(session);
  }
  return changed;
}

function clearSessionSpotlightAt(session, x, y, options = {}) {
  if (!session.world) return false;
  const index = x + y * session.world.width;
  return index === session.spotlightTileIndex
    ? clearSessionSpotlight(session, options)
    : false;
}

function clearSessionSpotlightForTileIndices(session, indices, options = {}) {
  if (!Number.isInteger(session.spotlightTileIndex)) return false;
  for (const index of indices ?? []) {
    if (index === session.spotlightTileIndex) {
      return clearSessionSpotlight(session, options);
    }
  }
  return false;
}

function resolveSessionCharacterProfile(session) {
  const prunedTemporary = pruneTemporaryEffects(session.temporaryEffects);
  session.temporaryEffects = prunedTemporary.effects;
  const xenonite = session.world?.tiles.find(isXenoniteTile)?.extra ?? {};
  const resolvedProfile = resolveWearableEffects({
    equipped: session.clothing,
    temporaryPowers: [...session.temporaryEffects.keys()],
    xenonite,
    ownsWorld: isLocallyOwnedWorld(session.world, session.userID),
    base: {
      ...characterBaseFromControls(session.controls),
      skinColor: session.profile.skinColor,
    },
  });
  return layerSpotlightCharacterState(
    resolvedProfile,
    activeSpotlightTileIndex(session) !== null,
  );
}

function sendPlayerAppearance(session) {
  refreshPlayerTitles(session);
  const profile = resolveSessionCharacterProfile(session);
  session.characterProfile = profile;
  for (const packet of avatarAppearancePackets(session)) sendPacketToWorld(session.worldName, packet);
  scheduleTemporaryEffectExpiry(session);
}

function canSessionReachTile(session, x, y, options = {}) {
  // Resolve from current durable clothing and world policy at admission time.
  // This keeps the server boundary aligned with the range byte most recently
  // derived for the client even if an ownership/equipment transition occurred
  // between movement and the target packet.
  session.characterProfile = resolveSessionCharacterProfile(session);
  return canReachTile(session, x, y, options);
}

function sessionAdminMode(session) {
  return session.controls?.adminMode === true;
}

function sessionInstantBreak(session) {
  return session.controls?.instantBreak === true || sessionAdminMode(session);
}

function grantCreativeStack(session, item, requestedAmount = 200) {
  const amount = creativeStackAmount(item, requestedAmount);
  if (amount === null) {
    return { accepted: false, reason: "client-rejected", item };
  }
  if (
    !session.inventory.has(item.id) &&
    session.inventory.size >= MAX_INVENTORY_ENTRIES
  ) {
    return { accepted: false, reason: "inventory-full", item };
  }
  session.inventory.set(item.id, amount);
  saveSessionPlayer(session);
  sendInventory(session.peer, session);
  sendConsole(
    session,
    `\`2Creative inventory: ${amount} ${safeVariantText(item.name, 96)} (ID ${item.id}).\`\``,
  );
  return { accepted: true, item, amount };
}

function showCreativeItemBrowser(
  session,
  {
    query = session.itemBrowser?.query ?? "",
    page = 0,
    status = null,
  } = {},
) {
  const results = alphabeticalFuzzyItems(query, safeCreativeItems);
  const pageSize = 10;
  const maximumPage = Math.max(0, Math.ceil(results.length / pageSize) - 1);
  session.itemBrowser = {
    query: safeVariantText(query, 40),
    page: Math.max(0, Math.min(maximumPage, Math.trunc(page) || 0)),
  };
  session.peer.send(
    Variant.from(
      "OnDialogRequest",
      buildCreativeItemBrowserDialog(results, {
        ...session.itemBrowser,
        pageSize,
        inventory: session.inventory,
        status,
      }),
    ),
  );
}

function placeAuditedWorldItem(session, argumentsText) {
  if (!session.world) {
    sendConsole(session, "`6Join a local world before placing by ID.``");
    return;
  }
  const match = /^\s*(\d{1,5})\s+(\d{1,3})\s+(\d{1,3})\s*$/.exec(
    argumentsText,
  );
  if (!match) {
    sendConsole(session, "`6Usage: /place <item ID> <tile X> <tile Y>``");
    return;
  }
  const itemID = Number.parseInt(match[1], 10);
  const x = Number.parseInt(match[2], 10);
  const y = Number.parseInt(match[3], 10);
  const item = itemLookup.byID.get(itemID);
  const tile = session.world.tileAt(x, y);
  if (!item || !tile) {
    sendConsole(session, "`6That item ID or tile coordinate does not exist.``");
    return;
  }
  const hadLocalOwnership = isLocallyOwnedWorld(session.world, session.userID);
  const previousWeatherID = session.world.weatherID;
  const result = item?.type === 19
    ? applyOrdinarySeedPlacement(tile, item, {
        world: session.world,
        itemLookup,
        sample: nextLootEntropy(),
        equippedHandItem: itemLookup.byID.get(session.clothing.hand),
      })
    : applyBasicTileAction(tile, item, { playerUserID: session.userID,
        world: session.world,
        allowProtectedEdits: sessionAdminMode(session),
        placementCountry: session.countryCode,
        playerDisplayName: session.displayName,
      });
  if (!result.supported) {
    sendTileUpdate(session, x, y);
    const explanation = result.reason === "internal-data-bedrock"
      ? "That Data Bedrock record is an internal paired state carrier; placing it alone would desynchronize the exact client."
      : result.reason === "untrade-a-box-lock-protected"
        ? "Remove every Untrade-a-Box before removing the World Lock."
        : result.reason === "storage-not-empty"
          ? "Withdraw every stored item before replacing this box."
          : `${safeVariantText(item.name, 96)} cannot yet be serialized safely in local world data (${result.reason}).`;
    sendConsole(
      session,
      `\`6${explanation}\`\``,
    );
    return;
  }
  if (result.changed) {
    session.store.saveWorld(session.world);
    if (session.spotlightTileIndex === x + y * session.world.width) {
      // Any authoritative record update makes the exact client's
      // discriminator-22 read path clear its runtime-only target.
      clearSessionSpotlightAt(session, x, y);
    }
    sendTileUpdate(session, x, y);
    sendTileUpdates(session, result.affectedTileIndices);
    if (session.world.weatherID !== previousWeatherID) sendWorldWeather(session);
    if (
      hadLocalOwnership !== isLocallyOwnedWorld(session.world, session.userID)
    ) {
      sendPlayerAppearance(session);
    }
    playFeedbackSound(
      session,
      result.reason === "world-lock" || result.reason === "area-lock"
        ? "use_lock.wav"
        : "tile_created.wav",
    );
    if (result.reason === "area-lock") {
      sendAreaLockVisualization(session, x, y, item.id, result.lockedTileIndices);
    }
  }
  const growthNote = result.growthModifierItemID
    ? ` ${safeVariantText(itemLookup.byID.get(result.growthModifierItemID)?.name ?? "Equipped item", 96)} shortened this seed's grow time by ${RING_OF_NATURE_GROWTH_PERCENT}%.`
    : "";
  sendConsole(
    session,
    `\`2Direct local placement: ${safeVariantText(item.name, 96)} (ID ${item.id}) at ${x},${y}.${growthNote}\`\``,
  );
}

function editWorldRectangle(session, command, argumentsText) {
  if (!session.world) {
    sendConsole(session, "`6Join a local world before using mass-edit commands.``");
    return;
  }
  const rectangle = command === "fill"
    ? parseFillArguments(session.world, argumentsText)
    : parseClearArguments(session.world, argumentsText);
  if (!rectangle.accepted) {
    const usage = command === "fill"
      ? "/fill <item ID> <x1> <y1> <x2> <y2>"
      : "/clear <x1> <y1> <x2> <y2>";
    sendConsole(
      session,
      `\`6Usage: ${usage} (maximum 200 tiles; ${rectangle.reason}).\`\``,
    );
    return;
  }
  const item = command === "fill"
    ? itemLookup.byID.get(rectangle.itemID)
    : null;
  if (command === "fill" && !item) {
    sendConsole(session, "`6That item ID does not exist in the pinned catalogue.``");
    return;
  }
  const previousWeatherID = session.world.weatherID;
  const hadLocalOwnership = isLocallyOwnedWorld(session.world, session.userID);
  const result = applyRectangleEdit(session.world, rectangle, item, { playerUserID: session.userID,
    allowProtectedEdits: sessionAdminMode(session),
    clear: command === "clear",
    fistItem: itemLookup.byID.get(18),
    equippedHandItem: itemLookup.byID.get(session.clothing.hand),
    seedWillSpawnSeedFor: ({ item: seedItem }) => {
      const decision = decideLocalTreeSeedDrop(seedItem);
      return decision.accepted ? decision.willSpawnSeed : null;
    },
    placementCountry: session.countryCode,
    playerDisplayName: session.displayName,
  });
  if (result.changedTileIndices.length > 0) {
    session.worldUndo = result.snapshot;
    session.store.saveWorld(session.world);
    if (result.changedTileIndices.includes(session.spotlightTileIndex)) {
      clearSessionSpotlight(session);
    }
    sendTileUpdates(session, result.changedTileIndices);
    if (session.world.weatherID !== previousWeatherID) sendWorldWeather(session);
    if (
      hadLocalOwnership !== isLocallyOwnedWorld(session.world, session.userID)
    ) {
      sendPlayerAppearance(session);
    }
    playFeedbackSound(
      session,
      command === "clear" ? "tile_removed.wav" : "tile_created.wav",
    );
  }
  const failures = [...result.unsupportedReasons]
    .map(([reason, count]) => `${count} ${reason}`)
    .join(", ");
  const growthNote = result.seedGrowthModifiedTileCount > 0
    ? ` ${safeVariantText(itemLookup.byID.get(session.clothing.hand)?.name ?? "Equipped item", 96)} shortened growth for ${result.seedGrowthModifiedTileCount} planted seed${result.seedGrowthModifiedTileCount === 1 ? "" : "s"} by ${RING_OF_NATURE_GROWTH_PERCENT}%.`
    : "";
  sendConsole(
    session,
    `\`2${command === "clear" ? "Cleared" : "Filled"} ${result.changedTileIndices.length} changed tiles${failures ? `; skipped ${failures}` : ""}. Use /undo once to restore.${growthNote}\`\``,
  );
}

function undoWorldEdit(session) {
  if (!session.world || !session.worldUndo) {
    sendConsole(session, "`6There is no local world edit to undo in this session.``");
    return;
  }
  const previousWeatherID = session.world.weatherID;
  const hadLocalOwnership = isLocallyOwnedWorld(session.world, session.userID);
  const result = restoreWorldEditSnapshot(session.world, session.worldUndo);
  if (!result.accepted) {
    session.worldUndo = null;
    const explanation = result.reason === "guardian-pineapple-exists"
      ? "That undo would install a second Guardian Pineapple. The world was left unchanged."
      : ["storage-not-empty", "stored-inventory-changed"].includes(result.reason)
      ? "That undo would change stored items. The world and backpack were left unchanged."
      : result.reason === "growth-state-changed"
        ? "A tree or provider changed after that edit. Undo would restore or remove its growth state, so the world was left unchanged."
      : result.reason === "untrade-a-box-lock-protected"
        ? "Remove every Untrade-a-Box before removing the World Lock."
        : "The saved undo belongs to a different local world.";
    sendConsole(session, `\`6${explanation}\`\``);
    return;
  }
  session.worldUndo = null;
  session.store.saveWorld(session.world);
  if (result.changedTileIndices.includes(session.spotlightTileIndex)) {
    // Undo reconstructs persisted tile records; Spotlight target NetIDs are
    // deliberately absent from that representation.
    clearSessionSpotlight(session);
  }
  sendTileUpdates(session, result.changedTileIndices);
  if (session.world.weatherID !== previousWeatherID) sendWorldWeather(session);
  if (
    hadLocalOwnership !== isLocallyOwnedWorld(session.world, session.userID)
  ) {
    sendPlayerAppearance(session);
  }
  playFeedbackSound(session, "tile_created.wav");
  sendConsole(
    session,
    `\`2Restored ${result.changedTileIndices.length} tiles from the one-level undo snapshot.\`\``,
  );
}

function repairMainDoor(session) {
  if (!session.world) {
    sendConsole(session, "`6Join a local world before repairing its Main Door.``");
    return;
  }
  const previousWeatherID = session.world.weatherID;
  const hadLocalOwnership = isLocallyOwnedWorld(session.world, session.userID);
  const result = repairCanonicalMainDoor(
    session.world,
    itemLookup.byID.get(6),
    itemLookup.byID.get(8),
  );
  if (!result.accepted) {
    sendConsole(session, "`4The pinned item catalogue cannot safely repair this entrance.``");
    return;
  }
  if (result.changedTileIndices.length === 0) {
    sendConsole(
      session,
      `\`2The canonical Main Door at ${result.x},${result.y} and its Bedrock footing are already intact.\`\``,
    );
    return;
  }

  session.worldUndo = result.snapshot;
  session.store.saveWorld(session.world);
  if (result.changedTileIndices.includes(session.spotlightTileIndex)) {
    clearSessionSpotlight(session);
  }
  sendTileUpdates(session, result.changedTileIndices);
  if (session.world.weatherID !== previousWeatherID) sendWorldWeather(session);
  if (
    hadLocalOwnership !== isLocallyOwnedWorld(session.world, session.userID)
  ) {
    sendPlayerAppearance(session);
  }
  playFeedbackSound(session, "tile_created.wav");
  sendConsole(
    session,
    `\`2Repaired the Main Door at ${result.x},${result.y} and Bedrock footing at ${result.x},${result.y + 1}. Other build tiles were preserved; use /undo once to restore the replaced entrance tiles.\`\``,
  );
}

function respawnSession(session, { cause = null, announce = true, ignoreCheckpoint = false } = {}) {
  if (!session.inWorld || !session.world) {
    return { accepted: false, reason: "not-in-world" };
  }
  const goblet = breakAdventureGoblet(session.adventure);
  if (goblet) session.peer.send(goblet);
  const respawnFallback = findDoorArrival(session.world);
  const resolved = resolveCheckpointRespawn(
    session.world,
    ignoreCheckpoint ? null : session.respawn,
    itemLookup,
    { fallback: respawnFallback },
  );
  if (!resolved.accepted) return resolved;
  if (resolved.clearSavedRespawn) {
    session.respawn = null;
    saveSessionPlayer(session);
  }
  const destinationX = resolved.x * 32;
  const destinationY = resolved.y * 32;
  session.x = destinationX;
  session.y = destinationY;
  publishAvatarPosition(session);
  session.contactHealth = null;
  session.interactiveDialogContext = null;
  session.peer.send(
    ...(cause ? [Variant.from({ netID: session.avatarNetID }, "OnKilled")] : []),
    Variant.from("OnZoomCamera", [session.controls.cameraZoom], 600),
    Variant.from({ netID: session.avatarNetID }, "OnSetFreezeState", 0),
    Variant.from({ netID: session.avatarNetID }, "OnSetPos", [destinationX, destinationY]),
  );
  if (cause) sendPacketToWorld(session.worldName, Variant.from({ netID: session.avatarNetID }, "OnKilled"), session);
  if (announce) {
    const destination = resolved.usesCheckpoint
      ? `the local checkpoint ${resolved.x},${resolved.y}`
      : respawnFallback.source === "main-door"
        ? `the Main Door ${resolved.x},${resolved.y}`
        : `the default local spawn ${resolved.x},${resolved.y}`;
    sendConsole(
      session,
      cause
        ? `\`4${safeVariantText(cause, 96)} triggered a local respawn at ${destination}.\`\``
        : `\`2Respawned at ${destination}.\`\``,
    );
  }
  return {
    accepted: true,
    ...resolved,
    destinationX,
    destinationY,
    reason: cause ? "hazard-respawn" : "manual-respawn",
  };
}

function cloneWorldAfterImage(world) {
  return LocalWorld.fromJSON(
    JSON.parse(JSON.stringify(world.toJSON())),
    { itemLookup },
  );
}

function adoptDroppedObjectState(world, staged) {
  world.lastDroppedObjectUID = staged.lastDroppedObjectUID;
  world.droppedObjects = staged.droppedObjects;
}

// Damage belongs to the tile, not the avatar. It is transient and heals lazily
// according to the catalogue's restoreTime; travel never changes its clock.
const worldBreakProgress = new Map();
const publishedWorldTiles = new Map();
const publishedTileRevisions = new Map();
const tileRevisionKey = (world, x, y) => `${world.name}:${x}:${y}`;
const publishedTileRevision = (world, x, y) => publishedTileRevisions.get(tileRevisionKey(world, x, y)) ?? 0;

function rememberPublishedTile(world, x, y) {
  const states = publishedWorldTiles.get(world.name);
  const index = x + y * world.width;
  const tile = world.tileAt(x, y);
  const previous = states?.get(index);
  if (previous) {
    const beforeTile = JSON.parse(previous);
    if (beforeTile.fg !== tile?.fg || beforeTile.bg !== tile?.bg) {
      clearLocalBreakProgressAt(worldBreakProgress, world.name, x, y);
      obeliskWorlds.get(world.name)?.delete(index);
    }
  }
  const current = JSON.stringify(tile);
  if (states && states.get(index) !== current) {
    publishedTileRevisions.set(tileRevisionKey(world, x, y), publishedTileRevision(world, x, y) + 1);
  }
  if (states) states.set(index, current);
}

function sendPacketToWorld(worldName, packet, exclude = null) {
  if (packet?.data?.type === 8) {
    const world = sandboxStore.worlds.get(worldName);
    if (world) rememberPublishedTile(world, packet.data.xPunch, packet.data.yPunch);
  }
  for (const candidate of sessions.values()) {
    if (candidate !== exclude && candidate.inWorld && candidate.worldName === worldName) {
      candidate.peer.send(packet);
    }
  }
}

function spawnCreativeDroppedObject(session, argumentsText) {
  if (!session.inWorld || !session.world) {
    sendConsole(session, "`6Join a local world before dropping an item.``");
    return;
  }
  if (!argumentsText.trim()) {
    sendConsole(
      session,
      "`6Usage: /drop <exact item name or ID> [amount]`` (example: `w/drop Dirt 20``)",
    );
    return;
  }
  const parsed = parseCreativeItemRequest(argumentsText, itemLookup);
  if (parsed.error === "not-found") {
    const suggestions = fuzzyItemSuggestions(argumentsText, safeCreativeItems, 5);
    const hint = suggestions.length > 0
      ? ` Try: ${suggestions.map((item) => item.name).join(", ")}.`
      : "";
    sendConsole(
      session,
      `\`4No unique local item matched "${safeVariantText(argumentsText, 96)}".${safeVariantText(hint, 220)} Use /items to search.\`\``,
    );
    return;
  }
  if (parsed.error === "client-rejected") {
    sendConsole(
      session,
      `\`4${safeVariantText(parsed.item.name, 96)} (ID ${parsed.item.id}) cannot be represented as a safe local drop.\`\``,
    );
    return;
  }
  const position = creativeDroppedObjectPosition(
    session.world,
    session.x,
    session.y,
  );
  const staged = stageCreativeDroppedObject(
    session.world,
    parsed.item,
    parsed.amount,
    position ?? {},
  );
  if (!staged.accepted) {
    const reason = staged.reason === "object-limit"
      ? "This world has reached the local dropped-object limit."
      : staged.reason === "uid-exhausted"
        ? "This world's local dropped-object ID space is exhausted."
        : "That item or amount cannot be represented as a safe local drop.";
    sendConsole(session, `\`4${safeVariantText(reason, 180)}\`\``);
    return;
  }

  const afterWorld = cloneWorldAfterImage(session.world);
  adoptDroppedObjectState(afterWorld, staged);
  recordCameraEvent(afterWorld, 'drop', session, {itemID: parsed.item.id, count: staged.object.count});
  // Publish the durable world after-image before the official client is told
  // to instantiate the object. A failed save therefore cannot create a ghost.
  session.store.saveWorld(afterWorld);
  adoptDroppedObjectState(session.world, staged);
  sendPacketToWorld(
    session.worldName,
    buildDroppedObjectSpawnPacket(staged.object),
  );
  sendConsole(
    session,
    `\`2Dropped ${staged.object.count} ${safeVariantText(parsed.item.name, 96)} as local object ${staged.object.uid}; creative inventory was unchanged.\`\``,
  );
}

function handleDroppedObjectPickup(session, request) {
  const world = session.world;
  if (!session.inWorld || !world) return;
  const staged = stageDroppedObjectPickup(
    world,
    session.inventory,
    request,
    { playerUserID: session.userID,
      itemLookup,
      requireWorldGeometry: true,
      adventure: session.adventure,
      creditStack: creditCreativeStack,
      gems: session.gems,
      sessionX: session.x,
      sessionY: session.y,
    },
  );
  if (!staged.accepted) {
    if (staged.reason === "fish-already-held") {
      session.peer.send(Variant.from({ netID: session.avatarNetID }, "OnTalkBubble", session.avatarNetID, "`1(Item maxed)", 0, 1));
      sendConsole(session, "`6You already hold this fish species. Drop or trash that fish before collecting another; both weights are unchanged.``");
      return;
    }
    if (staged.reason === "inventory-full" || staged.reason === "stack-full") {
      sendConsole(
        session,
        staged.reason === "inventory-full"
          ? `\`4Creative inventory is full (${MAX_INVENTORY_ENTRIES} distinct items); the object stayed in the world.\`\``
          : "`6That item is already at its backpack limit; the object stayed in the world.``",
      );
    }
    return;
  }

  const afterWorld = cloneWorldAfterImage(world);
  adoptDroppedObjectState(afterWorld, staged);
  recordCameraEvent(afterWorld, 'pickup', session, {itemID: staged.object.itemID, count: staged.collected});
  // Journal both after-images, then world, then player. Roll-forward recovery
  // makes every crash point conserve the stack between world and backpack.
  session.store.saveWorldAndPlayerState(afterWorld, {
    inventory: staged.inventory,
    clothing: session.clothing,
    controls: session.controls,
    respawn: session.respawn,
    profile: session.profile,
    gems: staged.gems ?? session.gems,
  });
  adoptDroppedObjectState(world, staged);
  session.inventory = staged.inventory;
  if (staged.gems !== undefined) session.gems = staged.gems;
  sendPacketToWorld(
    session.worldName,
    buildDroppedObjectCollectedPacket(staged.object.uid, session.avatarNetID),
  );
  if (staged.remainderObject) sendPacketToWorld(session.worldName, buildDroppedObjectSpawnPacket(staged.remainderObject));
  // The native collector handler locally credits the old object's contents
  // (v5.55 0x1007f9854 / 0x1007fa4b8). Reconcile afterward, never beforehand.
  if (staged.gems !== undefined) {
    session.peer.send(gemBalancePacket(session.gems, session.controls));
    // v5.55 credits the collector and creates the flight effect, but its HUD
    // callback does not play the bundled gem cue. Emit once after committing.
    playFeedbackSound(session, "gem_pickup.wav");
  } else sendInventory(session.peer, session);
  if (staged.gems === undefined) {
    const item = itemLookup.byID.get(staged.object.itemID);
    const description = item.type === 64
      ? `1 ${safeVariantText(item.name, 96)} (${staged.collected} lb)`
      : `${staged.collected} ${safeVariantText(item.name, 96)}`;
    sendConsole(session, `\`oCollected \`w${description}\`o.${item.rarity !== 999 ? ` Rarity: \`w${item.rarity}\`o.` : ""}`);
  }
}

function protectedInventoryItemIDs() {
  return new Set([
    18,
    32,
  ]);
}

function handleFavoriteItemAction(session, rawItemID) {
  if (!session.inWorld || !session.world) return;
  const itemID = parseInventoryActionItemID(rawItemID);
  const item = itemID === null ? null : itemLookup.byID.get(itemID);
  if (
    !isClientInventorySafeItem(item) ||
    !session.inventory.has(itemID)
  ) {
    sendConsole(session, "`6That item is not available in the local backpack.``");
    return;
  }
  const result = toggleFavoriteItem(session.favoriteItemIDs, itemID, {
    availableItemIDs: new Set(session.inventory.keys()),
  });
  if (!result.accepted) {
    sendConsole(
      session,
      result.reason === "favorite-limit"
        ? "`6You can favorite at most 20 local backpack items. Unfavorite one first.``"
        : "`6That local favorite action was ignored.``",
    );
    return;
  }
  session.favoriteItemIDs = new Set(result.itemIDs);
  session.store.saveFavoriteItemIDs(result.itemIDs);
  session.peer.send(
    Variant.from("OnFavItemUpdated", itemID, result.favorite ? 1 : 0),
  );
  sendConsole(
    session,
    result.favorite
      ? `\`2Favorited ${safeVariantText(item.name, 96)} locally.\`\``
      : `\`2Removed ${safeVariantText(item.name, 96)} from local favorites.\`\``,
  );
}

function showFavoriteItems(session) {
  if (!session.inWorld || !session.world) return;
  const favorites = reconcileFavoriteItems(session);
  session.peer.send(
    Variant.from(
      "OnDialogRequest",
      buildFavoriteItemsDialog(
        favorites.itemIDs,
        (itemID) => itemLookup.byID.get(itemID)?.name ?? `item ${itemID}`,
      ),
    ),
  );
}

function pullPlayer(session, target) {
  if (session.peer.native?.connected !== true || target.peer.native?.connected !== true) return;
  const plan = planPlayerPull(session.world, session, target);
  if (!plan.accepted) {
    sendConsole(session, plan.reason === "self" ? "Ouch!" : plan.reason === "lock-owner-protected"
      ? "You cannot pull the owner of that lock."
      : "Can't pull, that player is not standing in an area you control!");
    return;
  }
  playerTrading.cancel(target, "A player was pulled. Trade canceled.");
  target.interactiveDialogContext = null;
  target.x = plan.x; target.y = plan.y;
  for (const candidate of sessions.values()) {
    if (candidate === target || candidate.playerInspectionContext?.connectionID === target.connectionID) candidate.playerInspectionContext = null;
  }
  target.peer.send(Variant.from({netID:target.avatarNetID}, "OnSetPos", [target.x,target.y]),
    Variant.from("OnTextOverlay", `You were pulled by ${session.displayName}`));
  publishAvatarPosition(target);
  for (const recipient of sessions.values()) {
    if (recipient !== session && recipient.inWorld && recipient.worldName === session.worldName) {
      sendConsole(recipient, `${session.displayName} pulls ${target.displayName}!`);
      if (recipient.controls.feedbackSounds) recipient.peer.send(TextPacket.from(3, "action|play_sfx\nfile|audio/teleport.wav\ndelayMS|0"));
    }
  }
}

function banPlayer(session, target) {
  if (session.peer.native?.connected !== true || target.peer.native?.connected !== true) return;
  if (!mayBanWorldPlayer(session.world, session, target)) {
    sendConsole(session, "World Lock access is required, and the world owner cannot be banned."); return;
  }
  worldBans.ban(session.worldName, target.userID, session.userID);
  sendConsole(target, "You have been banned from this world for one hour.");
  leaveWorld(target);
  sendConsole(session, `${target.displayName} is banned from this world for one hour.`);
}

function kickPlayer(session, target) {
  if (session.peer.native?.connected !== true || target.peer.native?.connected !== true) return;
  const plan = planPlayerPull(session.world, session, target);
  if (!plan.accepted) {
    sendConsole(session, plan.reason === "lock-owner-protected" ? "You cannot kick the owner of that lock."
      : "Can't kick, that player is not standing in an area you control!");
    return;
  }
  kickPlayerToDoor(session, target);
}

function kickPlayerToDoor(session, target) {
  if (target.peer.native?.connected !== true) return;
  playerTrading.cancel(target, "A player was kicked. Trade canceled.");
  for (const candidate of sessions.values()) {
    if (candidate === target || candidate.playerInspectionContext?.connectionID === target.connectionID) candidate.playerInspectionContext = null;
  }
  respawnSession(target, { cause: "Kick", announce: false, ignoreCheckpoint: true });
  target.peer.send(Variant.from("OnTextOverlay", `You were kicked by ${session.displayName}`));
}

const kickAll = createKickAllController({
  players: () => sessions.values(),
  kick: kickPlayerToDoor,
  announce: (actor, worldName) => {
    for (const player of sessions.values()) if (player.inWorld && player.worldName === worldName)
      sendConsole(player, `${actor.displayName} will kick visitors to the Main Door in 5 seconds.`);
  },
});

function showSandboxPlayerDashboard(session, rawNetID) {
  if (!session.inWorld || !session.world) return;
  session.playerInspectionContext = null;
  const targetNetID = parseWrenchNetID(rawNetID);
  if (targetNetID !== session.avatarNetID) {
    const target = [...sessions.values()].find(candidate => candidate.inWorld &&
      candidate.worldName === session.worldName && candidate.avatarNetID === targetNetID);
    if (!target) { sendConsole(session, "Hmm, that person left."); return; }
    session.playerInspectionContext = { worldName: session.worldName,
      avatarNetID: target.avatarNetID, connectionID: target.connectionID, dialogName: "popup" };
    session.playerInspectionContext.sharedHome = target.profileSharing.load().showHome ? target.homeWorld.load().world : null;
    session.peer.send(Variant.from("OnDialogRequest", buildOtherPlayerDialog(target,
      { formattedName: playerTitlePresentation(target).name, canPull: planPlayerPull(session.world,session,target).accepted, canKick: planPlayerPull(session.world,session,target).accepted, canBan: mayBanWorldPlayer(session.world,session,target) })));
    return;
  }
  const favorites = reconcileFavoriteItems(session);
  session.peer.send(
    Variant.from(
      "OnDialogRequest",
      buildSandboxPlayerDialog({
        displayName: session.displayName,
        level: session.profile.level,
        worldName: session.worldName,
        x: session.x,
        y: session.y,
        favoriteCount: favorites.itemIDs.length,
        pendingLockName: pendingLockAcceptance(session)?.accepted
          ? itemLookup.byID.get(session.lockInvitation.itemID)?.name : null,
      }),
    ),
  );
}

function handlePlayerInspection(session, fields) {
  const context = session.playerInspectionContext;
  const target = resolvePlayerInspection(session, sessions.values(), context);
  if (!target || context.dialogName !== fields.dialog_name || parseWrenchNetID(fields.netID) !== target.avatarNetID) {
    session.playerInspectionContext = null;
    sendConsole(session, "That player menu expired. Wrench the player again.");
    return;
  }
  const button = cleanDialogButton(fields.buttonClicked);
  if (fields.dialog_name === "private_message") {
    if (fields.message_token !== context.messageToken) return;
    session.playerInspectionContext = null;
    if (button === "Send" && fields.message?.trim()) handlePrivateMessageCommand(session, "msg", `${target.identityName} ${fields.message}`);
  } else if (fields.dialog_name === "popup" && button === "sendpm") {
    context.dialogName = "private_message"; context.messageToken = randomUUID();
    session.peer.send(Variant.from("OnDialogRequest", ["set_default_color|`o",
      `add_label_with_icon|big|Message ${target.identityName}|left|18|`,
      `embed_data|netID|${target.avatarNetID}`, `embed_data|message_token|${context.messageToken}`,
      "add_text_input|message|Message||256|", "end_dialog|private_message|Cancel|Send|"].join("\n")));
  } else if (fields.dialog_name === "popup" && button === "visit_home_world") {
    session.playerInspectionContext = null;
    const home = target.homeWorld.load().world;
    if (context.sharedHome && context.sharedHome === home && target.profileSharing.load().showHome) enterWorld(session.peer, home);
  } else if (fields.dialog_name === "popup" && button === "friend_add") {
    session.playerInspectionContext = null;
    const result = friendRequests.request(session, target);
    if (result.reason === "invalid-friend-target") sendConsole(session, "That friend request is no longer available.");
  } else if (fields.dialog_name === "popup" && button === "Pull") {
    session.playerInspectionContext = null;
    pullPlayer(session, target);
  } else if (fields.dialog_name === "popup" && button === "Ban") {
    session.playerInspectionContext = null;
    banPlayer(session, target);
  } else if (fields.dialog_name === "popup" && button === "Kick") {
    session.playerInspectionContext = null;
    kickPlayer(session, target);
  } else if (fields.dialog_name === "popup" && button === "trade") {
    session.playerInspectionContext = null;
    playerTrading.request(session, target);
  } else if (fields.dialog_name === "popup" && button === "show_clothes") {
    context.dialogName = "worn_clothes";
    session.peer.send(Variant.from("OnDialogRequest", buildWornClothesDialog(target, itemLookup,
      { formattedName: playerTitlePresentation(target).name })));
  } else if (fields.dialog_name === "worn_clothes" && button === "back") {
    context.dialogName = "popup";
    session.playerInspectionContext.sharedHome = target.profileSharing.load().showHome ? target.homeWorld.load().world : null;
    session.peer.send(Variant.from("OnDialogRequest", buildOtherPlayerDialog(target,
      { formattedName: playerTitlePresentation(target).name, canPull: planPlayerPull(session.world,session,target).accepted, canKick: planPlayerPull(session.world,session,target).accepted, canBan: mayBanWorldPlayer(session.world,session,target) })));
  } else {
    session.playerInspectionContext = null;
  }
}

function showSandboxHelp(session) {
  if (!session.inWorld || !session.world) return;
  session.peer.send(
    Variant.from("OnDialogRequest", buildSandboxHelpDialog()),
  );
}

function handleSandboxPlayerDashboard(session, fields) {
  const button = cleanDialogButton(fields.buttonClicked);
  if (button === "acceptlock") {
    const result = pendingLockAcceptance(session);
    if (!result?.accepted) { sendConsole(session, "That lock invitation expired."); return; }
    session.lockInvitationConfirmation = session.lockInvitation;
    session.peer.send(Variant.from("OnDialogRequest", [
      "set_default_color|`o", "add_label_with_icon|big|Accept Lock Access|left|242|",
      `add_textbox|Accept access from ${safeVariantText(localPlayerDisplayName(session.lockInvitation.ownerUserID), 24)}?|left|`,
      "end_dialog|acceptaccess|No|Yes|",
    ].join("\n")));
  } else if (button === "dashboard_items") {
    showCreativeItemBrowser(session, session.itemBrowser);
  } else if (button === "dashboard_controls") {
    session.peer.send(
      Variant.from(
        "OnDialogRequest",
        buildCreativeControlsDialog(session.controls, session.world.weatherID),
      ),
    );
  } else if (button === "dashboard_profile") {
    session.peer.send(
      Variant.from("OnDialogRequest", buildLocalProfileDialog(session.profile)),
    );
  } else if (button === "dashboard_titles") {
    showPlayerTitles(session);
  } else if (button === "open_personlize_profile") {
    profileSharingMenu.show(session);
  } else if (button === "my_worlds") {
    myWorldsMenu.show(session);
  } else if (button === "preset_worlds") {
    presetWorldsMenu.show(session);
  } else if (button === "dashboard_info") {
    showPlayerInfo(session);
  } else if (button === "dashboard_favorites") {
    showFavoriteItems(session);
  } else if (button === "dashboard_help") {
    showSandboxHelp(session);
  } else if (button === "dashboard_repair_door") {
    repairMainDoor(session);
  } else if (button === "dashboard_respawn") {
    respawnSession(session);
  } else if (button === "dashboard_exit_world") {
    leaveWorld(session);
  }
}

function handleSandboxHelp(session, fields) {
  const button = cleanDialogButton(fields.buttonClicked);
  if (button === "help_items") {
    showCreativeItemBrowser(session, session.itemBrowser);
  } else if (button === "help_controls") {
    session.peer.send(
      Variant.from(
        "OnDialogRequest",
        buildCreativeControlsDialog(session.controls, session.world.weatherID),
      ),
    );
  } else if (button === "help_profile") {
    session.peer.send(
      Variant.from("OnDialogRequest", buildLocalProfileDialog(session.profile)),
    );
  } else if (button === "help_dashboard") {
    showSandboxPlayerDashboard(session, String(session.avatarNetID));
  }
}

function showOfflineFeatureNotice(session, feature) {
  if (!session.inWorld || !session.world) return;
  const notices = {
    dailyrewardmenu: [
      "Daily Rewards",
      "Daily rewards depend on the online event and economy services, so this local sandbox does not simulate them. Creative Items can provide any supported item directly.",
    ],
    UbiclubMenu: [
      "Ubisoft Connect",
      "Ubisoft Connect is intentionally disabled because this experiment is local-only.",
    ],
    eventmenu: [
      "Live Events",
      "Live online events are outside this sandbox; ordinary building and item behavior remain local.",
    ],
    AccountSecurity: [
      "Account Security",
      "No online account is used by this sandbox, so there is no remote account to secure.",
    ],
  };
  const [title, message] = notices[feature] ?? [
    "Online Feature",
    "This feature is intentionally unavailable in the offline sandbox.",
  ];
  session.peer.send(
    Variant.from("OnDialogRequest", buildOfflineFeatureNotice(title, message)),
  );
}

function handleOfflineFeatureNotice(session, fields) {
  const button = cleanDialogButton(fields.buttonClicked);
  if (button === "offline_notice_items") {
    showCreativeItemBrowser(session, session.itemBrowser);
  } else if (button === "offline_notice_dashboard") {
    showSandboxPlayerDashboard(session, String(session.avatarNetID));
  }
}

function handleInventoryItemAction(session, action, rawItemID) {
  if (!session.inWorld || !session.world) return;
  session.inventoryActionContext = null;
  const itemID = parseInventoryActionItemID(rawItemID);
  const item = itemID === null ? null : itemLookup.byID.get(itemID);
  const count = itemID === null ? null : session.inventory.get(itemID);
  if (!isClientInventorySafeItem(item) || !Number.isInteger(count) || count < 1) {
    sendConsole(session, "`6That inventory action referred to an unavailable local item.``");
    return;
  }

  if (action === "info") {
    const dialog = buildLocalItemInfoDialog(item, count);
    if (dialog) session.peer.send(Variant.from("OnDialogRequest", dialog));
    return;
  }

  if (
    (action === "drop" || action === "trash") &&
    protectedInventoryItemIDs().has(itemID)
  ) {
    sendConsole(
      session,
      "`6Fist and Wrench cannot be removed.``",
    );
    return;
  }
  if (action === "drop" && isUntradeableInventoryItem(item)) {
    sendConsole(session, "`6Untradeable items cannot be dropped.``");
    return;
  }
  if (action === "drop" && !checkInventoryDropPosition(session).accepted) return;
  const equipped = Object.values(session.clothing).includes(itemID);
  const dialog = action === "drop"
    ? buildLocalInventoryDropDialog(item, count, { equipped })
    : action === "trash"
      ? buildLocalInventoryTrashDialog(item, count, { equipped, recycle: canRecycle(session.controls), recycleReward: recycleRewardPolicy(item, itemLookup) })
      : null;
  if (!dialog) return;
  session.inventoryActionContext = {
    action,
    itemID,
    accountTier: session.controls.accountTier,
    worldName: session.worldName,
  };
  session.peer.send(Variant.from("OnDialogRequest", dialog));
}

function checkInventoryDropPosition(session) {
  const result = inventoryDropPosition(session.world, session.x, session.y, {
    tankState: session.movementState,
    itemLookup,
  });
  if (!result.accepted) {
    const message = inventoryDropPlacementMessage(result.reason);
    session.peer.send(Variant.from({ netID: session.avatarNetID }, "OnTalkBubble", session.avatarNetID, message, 0, 1));
    sendConsole(session, `\`6${message}\`\``);
    playFeedbackSound(session, "cant_place_tile.wav");
  }
  return result;
}

function handleLocalInventoryDialog(session, fields) {
  if (fields.dialog_name === "local_inventory_info") return;
  const context = session.inventoryActionContext;
  session.inventoryActionContext = null;
  const finalConfirmation = fields.dialog_name === "local_inventory_trash_confirm";
  const expectedAction = fields.dialog_name === "local_inventory_drop"
    ? "drop"
    : fields.dialog_name === "local_inventory_trash" || finalConfirmation
      ? "trash"
      : null;
  if (
    !context ||
    expectedAction === null ||
    context.action !== expectedAction ||
    (expectedAction === "trash" && context.accountTier !== session.controls.accountTier) ||
    finalConfirmation !== (context.phase === "confirm-untradeable") ||
    context.worldName !== session.worldName
  ) {
    sendConsole(session, "`6That local inventory action expired.``");
    return;
  }
  const expectedButton = expectedAction === "drop"
    ? "inventory_drop_confirm"
    : finalConfirmation ? "inventory_trash_final_confirm" : "inventory_trash_confirm";
  if (cleanDialogButton(fields.buttonClicked) !== expectedButton) return;

  const item = itemLookup.byID.get(context.itemID);
  const current = session.inventory.get(context.itemID);
  const amount = parseLocalInventoryAmount(
    finalConfirmation ? String(context.amount) : fields.count ?? fields.inventory_amount,
    current,
  );
  if (!isClientInventorySafeItem(item) || amount === null) {
    sendConsole(session, "`6That amount no longer matches the local backpack stack.``");
    return;
  }

  if (expectedAction === "drop") {
    const placement = checkInventoryDropPosition(session);
    if (!placement.accepted) return;
    const staged = stageLocalInventoryDrop(
      session.world,
      session.inventory,
      item,
      amount,
      placement.position,
      { protectedItemIDs: protectedInventoryItemIDs(), clothing: session.clothing },
    );
    if (!staged.accepted) {
      const message = staged.reason === "object-limit"
        ? "This world has reached the local dropped-object limit."
        : staged.reason === "uid-exhausted"
          ? "This world's local dropped-object ID space is exhausted."
          : staged.reason === "protected-item"
            ? "Fist and Wrench cannot be dropped."
            : staged.reason === "whole-fish-required"
              ? "A fish must be dropped at its full weight."
              : "That inventory stack could not be dropped safely.";
      sendConsole(session, `\`6${safeVariantText(message, 180)}\`\``);
      return;
    }

    const afterWorld = cloneWorldAfterImage(session.world);
    adoptDroppedObjectState(afterWorld, staged);
    recordCameraEvent(afterWorld, 'drop', session, {itemID: item.id, count: staged.removed});
    // Native Drop is a conserved transfer, unlike the creative `/drop`
    // command. Journal both after-images before either client-visible update.
    session.store.saveWorldAndPlayerState(afterWorld, {
      inventory: staged.inventory,
      clothing: staged.clothing,
      controls: session.controls,
      respawn: session.respawn,
      profile: session.profile,
    });
    adoptDroppedObjectState(session.world, staged);
    session.inventory = staged.inventory;
    session.clothing = staged.clothing;
    sendInventory(session.peer, session);
    if (staged.clothingChanged) {
      sendPlayerAppearance(session);
      playFeedbackSound(session, "change_clothes.wav");
    }
    for (const object of staged.removedObjects) sendPacketToWorld(session.worldName, buildDroppedObjectDeletePacket(object.uid));
    for (const object of staged.modifiedObjects) sendPacketToWorld(session.worldName, buildDroppedObjectModifyPacket(object));
    if (staged.object) sendPacketToWorld(session.worldName, buildDroppedObjectSpawnPacket(staged.object));
    sendConsole(
      session,
      `\`2Dropped ${staged.removed} ${safeVariantText(item.name, 96)}; ${staged.remaining} remain in the local backpack.\`\``,
    );
    return;
  }

  const staged = stageLocalInventoryTrash(
    session.inventory,
    context.itemID,
    amount,
    { protectedItemIDs: protectedInventoryItemIDs(), item, clothing: session.clothing },
  );
  if (!staged.accepted) {
    sendConsole(session, staged.reason === "whole-fish-required"
      ? "`6A fish must be trashed at its full weight.``"
      : "`6That item could not be removed safely.``");
    return;
  }
  if (isUntradeableInventoryItem(item) && !finalConfirmation) {
    session.inventoryActionContext = { ...context, phase: "confirm-untradeable", amount };
    session.peer.send(Variant.from("OnDialogRequest", buildLocalInventoryTrashConfirmationDialog(item, amount)));
    return;
  }
  const reward = canRecycle(session.controls) ? rollRecycleGems(item, amount, itemLookup, nextLootEntropy) : 0;
  if (reward === null) {
    sendConsole(session, "`6Could not calculate this recycling reward. Your items and gems are unchanged.``");
    return;
  }
  const credit = reward ? creditGems(session.gems, reward) : { accepted: true, balance: session.gems };
  if (!credit.accepted) {
    sendConsole(session, "`6Your gem balance is full. No items were removed.``");
    return;
  }
  // Inventory debit, equipment removal and payout share one atomic player save.
  try {
    session.store.savePlayerState(
      staged.inventory,
      staged.clothing,
      session.controls,
      session.respawn,
      session.profile,
      credit.balance,
    );
  } catch (error) {
    console.error("[offline-lab] inventory removal save failed", error);
    sendConsole(session, "`6Could not save this removal. Your items and gems are unchanged.``");
    return;
  }
  session.gems = credit.balance;
  session.peer.send(gemBalancePacket(session.gems, session.controls));
  session.inventory = staged.inventory;
  session.clothing = staged.clothing;
  sendInventory(session.peer, session);
  if (staged.clothingChanged) sendPlayerAppearance(session);
  playFeedbackSound(session, "trash.wav");
  if (reward > 0) playFeedbackSound(session, "gem_pickup.wav");
  sendConsole(
    session,
    `\`2Removed ${staged.removed} ${safeVariantText(item.name, 96)}; ${staged.remaining} remain in the local backpack.${canRecycle(session.controls) ? ` Recycled for ${reward} gems${recycleRewardPolicy(item, itemLookup).kind === "fixed" ? "" : " (offline estimate)"}.` : ""}\`\``,
  );
}

function handlePrivateMessageCommand(session, command, argumentsText) {
  const result = planPrivateMessage(session, [...sessions.values()], command, argumentsText,
    { formattedName: playerTitlePresentation(session).name });
  if (!result.accepted || result.presenceOnly) { sendConsole(session, result.response); return; }
  const social = friendshipStore.load();
  if (friendshipSettings(social, session.userID, result.recipient.userID)?.mute) {
    sendConsole(session, "You cannot send messages to a muted friend. Unmute them in Friends first."); return;
  }
  const packet = values => TankPacket.from({ type: 1, netID: -1, state: 8, data: () => encodeChatVariant(values) });
  if (friendshipSettings(social, result.recipient.userID, session.userID)?.mute) {
    session.peer.send(packet(result.sent)); return;
  }
  result.recipient.peer.send(packet(result.received));
  result.recipient.lastPrivateMessageUserID = session.userID;
  session.peer.send(packet(result.sent));
  if (result.sound) result.recipient.peer.send(TextPacket.from(3, `action|play_sfx\nfile|${result.sound}\ndelayMS|0`));
}

function handleChatInput(session, text) {
  const trimmed = text.trim();
  const commandMatch = /^\/([a-z][a-z0-9]*)(?:\s+(.*))?$/i.exec(trimmed);
  if (!commandMatch) {
    if (trimmed.startsWith("/")) {
      sendConsole(session, "Unknown command. Use /help for local commands.");
      return;
    }
    const chat = planWorldChat({ text: trimmed, displayName: session.displayName,
      formattedName: playerTitlePresentation(session).name,
      avatarNetID: session.avatarNetID, inWorld: session.inWorld && Boolean(session.world) });
    if (chat.accepted) {
      for (const payload of [chat.bubble, chat.console]) {
        sendPacketToWorld(session.worldName, TankPacket.from({ type: 1, netID: -1,
          state: 8, data: () => payload }));
      }
    }
    return;
  }

  const command = commandMatch[1].toLocaleLowerCase("en-US");
  const argumentsText = commandMatch[2] ?? "";

  if (command === "me") {
    if (!argumentsText) { sendConsole(session, "Type /me looks around suspiciously, or another action, for role playing."); return; }
    const chat = planRoleplayChat({text: argumentsText, displayName: session.displayName,
      formattedName: playerTitlePresentation(session).name, avatarNetID: session.avatarNetID,
      inWorld: session.inWorld && Boolean(session.world)});
    if (chat.accepted) for (const payload of [chat.console, chat.bubble]) {
      sendPacketToWorld(session.worldName, TankPacket.from({type: 1, netID: -1, state: 8, data: () => payload}));
    }
    return;
  }

  if (command === "trade") {
    const result = resolveTradeCommandPartner(session, sessions.values(), argumentsText);
    if (result.partner) playerTrading.request(session, result.partner);
    else sendConsole(session, result.reason);
    return;
  }

  if (command === "kickall") {
    const result = kickAll(session);
    if (!result.accepted) sendConsole(session, result.reason === 'cooldown'
      ? `Kickall is recharging. Try again in ${Math.ceil(result.remainingMs / 1000)} seconds.`
      : "World Lock access is required to kick everyone.");
    return;
  }

  if (command === "ban") {
    if (argumentsText.trim().toLowerCase() === session.identityName?.toLowerCase()) {
      sendConsole(session, "You cannot ban yourself."); return;
    }
    const result = resolvePullTarget(session, sessions.values(), argumentsText, "ban");
    if (!result.target) { sendConsole(session, result.reason); return; }
    banPlayer(session, result.target);
    return;
  }
  if (command === "uba" || command === "uban") {
    if (!mayManageWorldBans(session.world, session)) { sendConsole(session, "World Lock access is required to unban players."); return; }
    const count = worldBans.clear(session.worldName);
    sendConsole(session, `Removed ${count} world ban(s).`);
    return;
  }

  if (command === "pull" || command === "kick") {
    const result = resolvePullTarget(session, sessions.values(), argumentsText, command);
    if (result.target) (command === "kick" ? kickPlayer : pullPlayer)(session, result.target);
    else sendConsole(session, result.reason);
    return;
  }

  if (command === "stats") {
    const stats = serverStatistics(sessions.values(), {uptimeSeconds: process.uptime()});
    session.peer.send(TankPacket.from({type: 1, netID: -1, state: 8, data: () => encodeChatVariant(["OnConsoleMessage", stats])}));
    return;
  }

  if (command === "status") {
    const status = buildPlayerStatus(session, sessions.values(), {formattedName: playerTitlePresentation(session).name, history: session.worldHistory.load(), progression: session.store.loadPlayerState().progression});
    if (status) session.peer.send(TankPacket.from({type: 1, netID: -1, state: 8, data: () => encodeChatVariant(["OnConsoleMessage", status])}));
    return;
  }

  if (command === "who") {
    const presence = planWorldPresence(session, sessions.values(), { nameFor: player => playerTitlePresentation(player).name });
    if (!presence.accepted) sendConsole(session, "Enter a world before using /who.");
    for (const values of presence.packets) session.peer.send(TankPacket.from({ type: 1, netID: -1, state: 8,
      data: () => encodeChatVariant(values) }));
    return;
  }

  if (command === "msg" || command === "r") {
    handlePrivateMessageCommand(session, command, argumentsText);
    return;
  }

  const emote = planNativeEmote(command, { inWorld: session.inWorld && Boolean(session.world), lastActionMs: session.lastEmoteActionMs });
  if (emote.handled) {
    if (emote.accepted) {
      session.lastEmoteActionMs = emote.lastActionMs;
      const social = friendshipStore.load();
      for (const recipient of sessions.values()) {
        if (recipient.inWorld && recipient.worldName === session.worldName &&
          !friendshipSettings(social, recipient.userID, session.userID)?.mute) {
          recipient.peer.send(emote.bubble
            ? Variant.from("OnTalkBubble", session.avatarNetID, emote.bubble)
            : Variant.from({ netID: session.avatarNetID }, "OnAction", emote.action));
        }
      }
    }
    return;
  }

  if (command === "unaccess") {
    if (!session.inWorld || !session.world) {
      sendConsole(session, "Enter a world to remove your lock access.");
      return;
    }
    const result = stageWorldUnaccess(session.world, { playerUserID: session.userID });
    if (result.changed) session.world = session.store.saveWorld(result.world);
    session.interactiveDialogContext = null;
    sendTileUpdates(session, result.affectedTileIndices);
    refreshPlayerTitles(session);
    sendConsole(session, `Removed your access from ${result.affectedTileIndices.length} lock(s) in this world. Locks you own are unchanged.`);
    return;
  }

  if (command === "events") {
    for (const line of localEventStatusLines(localEvents)) sendConsole(session, `\`w${line}\`\``);
    sendConsole(session, "`6Use /event <carnival|winterfest|lunarnewyear> start, stop, schedule, or items. Auto is available for carnival and winterfest only.``");
    return;
  }

  if (command === "event") {
    handleLocalEventCommand(session, argumentsText);
    return;
  }

  if (command === "drop") {
    spawnCreativeDroppedObject(session, argumentsText);
    return;
  }

  if (command === "items") {
    showCreativeItemBrowser(session, { query: argumentsText, page: 0 });
    return;
  }

  if (command === "take" || command === "removeitem") {
    const item = findItem(argumentsText, itemLookup);
    if (!item) {
      sendConsole(session, "`6Usage: /take <exact item name or ID>``");
      return;
    }
    const result = removeCreativeStack(session.inventory, item.id, {
      protectedItemIDs: new Set([
        18,
        32,
        ...Object.values(session.clothing).filter((itemID) => itemID > 0),
      ]),
    });
    if (!result.accepted) {
      sendConsole(
        session,
        "`6Fist, Wrench, and currently equipped wearables cannot be removed.``",
      );
      return;
    }
    if (result.changed) {
      saveSessionPlayer(session);
      sendInventory(session.peer, session);
      sendConsole(
        session,
        `\`2Removed ${safeVariantText(item.name, 96)} from the creative backpack.\`\``,
      );
    } else {
      sendConsole(session, "`6That item is not currently in the backpack.``");
    }
    return;
  }

  if (homeCommands(session, command)) return;

  if (command === "world") {
    const parsed = parseWorldTravelArgument(argumentsText);
    if (!parsed.accepted) {
      sendConsole(session, "`6Usage: /world <1-24 letters or numbers>``");
      return;
    }
    enterWorld(session.peer, parsed.name);
    return;
  }

  if (command === "worlds" || command === "exit") {
    leaveWorld(session);
    return;
  }

  if (command === "respawn") {
    const respawned = respawnSession(session);
    if (!respawned.accepted) {
      sendConsole(session, "`6Join a local world before respawning.``");
    }
    return;
  }

  if (command === "place") {
    placeAuditedWorldItem(session, argumentsText);
    return;
  }

  if (command === "fill" || command === "clear") {
    editWorldRectangle(session, command, argumentsText);
    return;
  }

  if (command === "undo") {
    undoWorldEdit(session);
    return;
  }

  if (command === "repairdoor") {
    repairMainDoor(session);
    return;
  }

  if (command === "profile") {
    if (!session.world) {
      sendConsole(session, "`6Join a local world before opening your profile.``");
      return;
    }
    session.peer.send(
      Variant.from("OnDialogRequest", buildLocalProfileDialog(session.profile)),
    );
    return;
  }

  if (command === "account") {
    const names = ["regular", "supporter", "super-supporter"];
    const argument = argumentsText.trim().toLowerCase();
    if (!argument) {
      sendConsole(session, `Account: ${names[session.controls.accountTier]}. /account <regular|supporter|super-supporter>. Supporters recycle; the removal dialog shows each item's refund or estimated reward.`);
      return;
    }
    const tier = names.indexOf(argument);
    if (tier < 0) { sendConsole(session, "Usage: /account <regular|supporter|super-supporter>"); return; }
    const controls = { ...session.controls, accountTier: tier };
    try {
      session.store.savePlayerState(session.inventory, session.clothing, controls, session.respawn, session.profile, session.gems);
    } catch (error) {
      console.error("[offline-lab] account setting save failed", error);
      sendConsole(session, "Could not save the account setting. No changes applied.");
      return;
    }
    session.controls = controls;
    session.inventoryActionContext = null;
    session.peer.send(gemBalancePacket(session.gems, session.controls));
    sendConsole(session, `Account saved: ${names[tier]}. Inventory uses ${tier ? "Recycle (fixed refunds or estimated rarity rewards)" : "Trash (no gems)"}.`);
    return;
  }

  if (command === "controls") {
    if (!session.world) {
      sendConsole(session, "`6Join a local world before opening controls.``");
      return;
    }
    session.peer.send(
      Variant.from(
        "OnDialogRequest",
        buildCreativeControlsDialog(session.controls, session.world.weatherID),
      ),
    );
    return;
  }

  if (command === "zoom") {
    const parsed = parseZoomArgument(argumentsText, session.controls.cameraZoom);
    if (!parsed.accepted) {
      sendConsole(session, "`6Usage: /zoom <100-10000|reset>``");
      return;
    }
    session.controls.cameraZoom = parsed.value;
    saveSessionPlayer(session);
    sendCameraZoom(session);
    sendConsole(session, `\`2Camera zoom set to ${parsed.value}.\`\``);
    return;
  }

  if (command === "weather") {
    if (!session.world) {
      sendConsole(session, "`6Join a local world before changing weather.``");
      return;
    }
    if (argumentsText.trim().toLocaleLowerCase("en-US") === "list") {
      for (const line of weatherListLines()) {
        sendConsole(session, `\`w${safeVariantText(line, 240)}\`\``);
      }
      return;
    }
    const parsed = parseWeatherArgument(argumentsText);
    if (!parsed.accepted) {
      sendConsole(session, "`6Usage: /weather <name|0-255|reset|list>``");
      return;
    }
    const weather = setWorldWeather(session.world, parsed.weatherID);
    session.store.saveWorld(session.world);
    sendTileUpdates(session, weather.changedTileIndices);
    sendWorldWeather(session);
    sendConsole(
      session,
      `\`2Weather set to ${safeVariantText(weatherName(parsed.weatherID), 64)} (${parsed.weatherID}).\`\``,
    );
    return;
  }

  if (command === "resetworld") {
    if (!session.world) {
      sendConsole(session, "`6Join a local world before resetting it.``");
      return;
    }
    session.worldResetContext = { worldName: session.world.name };
    session.peer.send(
      Variant.from(
        "OnDialogRequest",
        [
          "set_default_color|`o",
          "add_label_with_icon|big|`wReset Local World``|left|8|",
          `embed_data|reset_world|${session.world.name}`,
          `add_textbox|This will replace every tile in \`w${session.world.name}\`\` with fresh half-air/half-underground terrain.|left|`,
          "add_smalltext|A recoverable .pre-reset.json copy is written beside the world save first.|",
          "add_button|confirm_reset_world|`4Reset this world now``|noflags|0|0|",
          "end_dialog|world_reset|Cancel||",
        ].join("\n"),
      ),
    );
    return;
  }

  if (command === "help" || command === "sandbox") {
    sendConsole(
      session,
      "`wLocal commands: /stats, /status, /me, /who, /msg, /r, /trade, /pull, /kick, /kickall, /ban, /uba, /item, /drop, /take, /items, /world, /worlds, /home, /sethome, /respawn, /place, /fill, /clear, /undo, /repairdoor, /profile, /account, /controls, /zoom, /weather, /resetworld.``",
    );
    showSandboxHelp(session);
    return;
  }

  if (command !== "item" && command !== "give") {
    sendConsole(session, `\`6Unknown local command /${safeVariantText(command, 24)}. Try /help.\`\``);
    return;
  }

  if (!argumentsText) {
    session.peer.send(
      Variant.from(
        "OnConsoleMessage",
        "`6Usage: /item <exact name or ID> [amount]`` (example: `w/item Dirt 200``)",
      ),
    );
    return;
  }

  const parsed = parseCreativeItemRequest(argumentsText, itemLookup);
  if (parsed.error === "not-found") {
    const suggestions = fuzzyItemSuggestions(argumentsText, safeCreativeItems, 5);
    const hint = suggestions.length > 0
      ? ` Try: ${suggestions.map((item) => item.name).join(", ")}.`
      : "";
    session.peer.send(
      Variant.from(
        "OnConsoleMessage",
        `\`4No unique local item matched "${safeVariantText(argumentsText, 96)}".${safeVariantText(hint, 220)} Use /items to search.\`\``,
      ),
    );
    return;
  }
  if (parsed.error === "client-rejected") {
    session.peer.send(
      Variant.from(
        "OnConsoleMessage",
        `\`4${safeVariantText(parsed.item.name, 96)} (ID ${parsed.item.id}) is not supported in the offline backpack.\`\``,
      ),
    );
    return;
  }
  const granted = grantCreativeStack(session, parsed.item, parsed.amount);
  if (!granted.accepted && granted.reason === "inventory-full") {
    sendConsole(
      session,
      `\`4Creative inventory is full (${MAX_INVENTORY_ENTRIES} distinct items).\`\``,
    );
  }
}

function avatarSpawnPacket(session) {
  const presentation = playerTitlePresentation(session);
  return Variant.from({ delay: -1 }, "OnSpawn",
    `spawn|avatar\nnetID|${session.avatarNetID}\nuserID|${session.userID}\ncolrect|0|0|20|30\nposXY|${session.x}|${session.y}\nname|${presentation.name}\ncountry|${presentation.country}\nlevel|${session.profile.level}\ninvis|0\nmstate|0\nsmstate|0\nonlineID|`);
}

function avatarAppearancePackets(session) {
  const [first, second, third] = clothingVariantGroups(session.clothing);
  return [Variant.from({ netID: session.avatarNetID }, "OnSetClothing", first, second, third,
    session.characterProfile.skinColor, [0, 0, 0]),
    serializeCharacterStatePacket(session.characterProfile, { netID: session.avatarNetID })];
}

function enterWorld(peer, requestedName, { arrival = null } = {}) {
  const session = sessions.get(peer.data.netID);
  if (session) session.loomingShadowTimers=new Map();
  // Spotlight target NetIDs are runtime-only in the exact client. Never carry
  // one across a world load, even when re-entering the same saved world.
  session.spotlightTileIndex = null;
  const name = normalizeWorldName(requestedName);
  if (!name) {
    peer.send(
      Variant.from(
        "OnConsoleMessage",
        "`4Local world names must be 1-24 letters or numbers.``",
      ),
    );
    showWorldMenu(peer);
    return false;
  }
  if (worldBans.active(name, session.userID)) {
    peer.send(Variant.from("OnFailedToEnterWorld"), Variant.from("OnConsoleMessage", "You are temporarily banned from this world."));
    leaveWorld(session);
    return false;
  }
  removeAvatarFromWorld(session);
  const world = session.store.loadWorld(name);
  const repairedTiles = sanitizeBasicWorld(world, itemLookup);
  const doorArrival = findDoorArrival(world);
  const resolvedRespawn = resolveCheckpointRespawn(
    world,
    session.respawn,
    itemLookup,
    { fallback: doorArrival },
  );
  if (resolvedRespawn.clearSavedRespawn) {
    session.respawn = null;
  }
  if (repairedTiles > 0 && resolvedRespawn.clearSavedRespawn) {
    saveSessionAndWorld(session, world);
  } else if (repairedTiles > 0) {
    session.store.saveWorld(world);
  } else if (resolvedRespawn.clearSavedRespawn) {
    saveSessionPlayer(session);
  }
  if (repairedTiles > 0) {
    console.warn(
      `[offline-lab] repaired ${repairedTiles} unsupported local tile(s) in ${world.name}`,
    );
  }
  const savedRespawn = resolvedRespawn.usesCheckpoint
    ? { worldName: world.name, x: resolvedRespawn.x, y: resolvedRespawn.y }
    : null;
  const spawnTile = arrival ?? resolvedRespawn;
  const spawnX = Math.max(0, Math.min(world.width - 1, spawnTile.x)) * 32;
  const spawnY = Math.max(0, Math.min(world.height - 1, spawnTile.y)) * 32;
  recordCameraPresence(session, world, 'enter');
  session.cameraWorldName = world.name;
  const map = world.serialize({ heartMonitorPresence: heartMonitorPresence([world]) });
  if (!publishedWorldTiles.has(world.name)) publishedWorldTiles.set(world.name, new Map(world.tiles.map((tile, index) => [index, JSON.stringify(tile)])));
  const favorites = reconcileFavoriteItems(session);
  const titleState = playerTitlePresentation(session, { world });
  session.lastTitlePresentation = titleState;
  // Save the validated arrival before publishing its world and inventory packets.
  session.worldHistory.visit(world.name);
  peer.send(
    TankPacket.from({ type: 4, state: 8, data: () => map }),
    Variant.from("OnSetCurrentWeather", world.weatherID),
    Variant.from(
      { delay: -1 },
      "OnSpawn",
      `spawn|avatar\nnetID|${session.avatarNetID}\nuserID|${session.userID}\ncolrect|0|0|20|30\nposXY|${spawnX}|${spawnY}\nname|${titleState.name}\ncountry|${titleState.country}\nlevel|${session.profile.level}\ninvis|0\nmstate|0\nsmstate|0\nonlineID|\ntype|local`,
    ),
    TankPacket.from({
      type: 9,
      state: 0x8,
      data: () =>
        makeInventoryData(
          session.inventory,
          itemLookup,
          MAX_INVENTORY_ENTRIES,
          Object.values(session.clothing).filter((id) => id > 0),
        ),
    }),
    ...favoriteUpdateVariants(favorites.removedItemIDs, false),
    ...favoriteUpdateVariants(favorites.itemIDs, true),
    ...(savedRespawn
      ? [
          Variant.from(
            { netID: session.avatarNetID, delay: 0 },
            "SetRespawnPos",
            savedRespawn.x + savedRespawn.y * world.width,
          ),
        ]
      : []),
    Variant.from(
      "OnConsoleMessage",
      `\`2Welcome to ${world.name}. Use \`w/items\`\` to browse, \`w/item <name|ID> [amount]\`\` for the backpack, or \`w/drop <name|ID> [amount]\`\` for a persistent world object.\`\``,
    ),
    ...(doorArrival.source === "fallback"
      ? [
          Variant.from(
            "OnConsoleMessage",
            "`6This older local world has no Main Door. Use `w/repairdoor`` to add the canonical entrance safely; `/undo` can restore the two cells.``",
          ),
        ]
      : []),
  );
  session.adventure = createAdventureState();
  session.inWorld = true;
  friendNotifications.enter(session);
  session.worldUndo = null;
  session.contactHealth = null;
  session.interactiveDialogContext = null;
  session.inventoryActionContext = null;
  session.world = world;
  session.worldName = world.name;
  session.x = spawnX;
  session.y = spawnY;
  session.peer.send(howlerSnapshotPacket(howlerWorlds.get(world.name)?.blasts.values() ?? []));
  for (const [index, until] of obeliskWorlds.get(world.name) ?? []) {
    if (until > Date.now() && world.tiles[index]?.fg === OBELISK_ID) session.peer.send(obeliskAnimationPacket(index % world.width, Math.floor(index / world.width)));
  }
  for (const other of sessions.values()) {
    if (other === session || !other.inWorld || other.worldName !== world.name) continue;
    other.peer.send(avatarSpawnPacket(session));
    session.peer.send(avatarSpawnPacket(other), ...avatarAppearancePackets(other));
  }
  sendTransmutationLinks(session);
  sendPlayerAppearance(session);
  sendCameraZoom(session, 700);
  for (const event of localEventSnapshot(localEvents).filter((event) => event.active)) {
    sendConsole(session, `\`2Offline ${event.name} is active until ${new Date(event.endMs).toISOString()}. Use /events.\`\``);
  }
  return true;
}

function clearCheckpointSelections(worldName, tile = null) {
  const connectedUserIDs = new Set();
  for (const player of sessions.values()) {
    if (player.loggedIn) connectedUserIDs.add(player.userID);
    if (!player.loggedIn || player.respawn?.worldName !== worldName ||
        (tile && (player.respawn.x !== tile.x || player.respawn.y !== tile.y))) continue;
    // Publish the world first, then discard other connected players' stale
    // selections. Re-entry already reconciles a removed checkpoint after a crash.
    player.store.savePlayerState(player.inventory, player.clothing, player.controls,
      null, player.profile, player.gems);
    player.respawn = null;
    if (player.inWorld && player.worldName === worldName) {
      player.peer.send(Variant.from({ netID: player.avatarNetID }, "SetRespawnPos", -1));
    }
  }
  // Disconnected profiles also must not regain an old selection if another
  // checkpoint is later placed at the same coordinates.
  for (const userID of new Set([1, ...localIdentities.load().identities.map(identity => identity.userID)])) {
    if (connectedUserIDs.has(userID)) continue;
    const store = sandboxStore.forPlayer(userID);
    const saved = store.loadPlayerState();
    if (saved.respawn?.worldName !== worldName || (tile && (saved.respawn.x !== tile.x || saved.respawn.y !== tile.y))) continue;
    store.savePlayerState(saved.inventory, saved.clothing, saved.controls, null, saved.profile, saved.gems);
  }
}

function sendTileUpdate(session, x, y) {
  const world = session.world;
  const data = world?.serializeTile(x, y, { heartMonitorPresence: heartMonitorPresence([world]) });
  if (!data) return;
  const states = publishedWorldTiles.get(world.name);
  const previous = states?.get(x + y * world.width);
  const current = JSON.stringify(world.tileAt(x, y));
  const changed = previous !== current;
  const previousTile = previous ? JSON.parse(previous) : null;
  const xenoniteChanged = changed && (isXenoniteTile(world.tileAt(x, y)) ||
    isXenoniteTile(previousTile));
  const checkpointRemoved = changed && previousTile?.fg !== world.tileAt(x, y)?.fg &&
    isCheckpointItem(itemLookup.byID.get(previousTile?.fg));
  rememberPublishedTile(world, x, y);
  for (const observer of sessions.values()) {
    if (!observer.inWorld || observer.worldName !== world.name || (!changed && observer !== session)) continue;
    clearSessionSpotlightAt(observer, x, y);
    const invalidated = invalidateAdventureTile(observer.adventure, world, x, y);
    observer.peer.send(...invalidated, TankPacket.from({ type: 5, state: 8, xPunch: x, yPunch: y,
      data: () => projectAdventureTile(data, observer.adventure, world, x, y) }));
    if (world.tileAt(x, y)?.fg === OBELISK_ID && (obeliskWorlds.get(world.name)?.get(x + y * world.width) ?? 0) > Date.now()) {
      observer.peer.send(obeliskAnimationPacket(x, y));
    }
    if (changed) refreshPlayerTitles(observer);
  }
  if (checkpointRemoved) clearCheckpointSelections(world.name, { x, y });
  // Recompute every affected avatar after publishing the durable tile change.
  // This shared path also covers placement, destruction, creative edits and undo.
  if (xenoniteChanged) {
    for (const observer of sessions.values()) {
      if (observer.inWorld && observer.worldName === world.name) sendPlayerAppearance(observer);
    }
  }
}

function sendTileUpdates(session, indices = []) {
  if (!session.world) return;
  const uniqueIndices = new Set(indices);
  // Each exact-client discriminator-22 read clears its runtime target, even
  // when only this tile's background or area-lock parent framing changed.
  clearSessionSpotlightForTileIndices(session, uniqueIndices);
  for (const index of uniqueIndices) {
    if (!Number.isInteger(index) || index < 0 || index >= session.world.tiles.length) {
      continue;
    }
    sendTileUpdate(
      session,
      index % session.world.width,
      Math.floor(index / session.world.width),
    );
  }
}

function sendAreaLockVisualization(session, x, y, itemID, lockedTileIndices) {
  const capacity = AREA_LOCK_CAPACITY.get(itemID);
  if (!capacity || !Array.isArray(lockedTileIndices)) return;
  const indices = lockedTileIndices.filter(
    (index) => Number.isInteger(index) && index >= 0 && index <= 0xffff,
  );
  const data = Buffer.alloc(indices.length * 2);
  for (let cursor = 0; cursor < indices.length; cursor += 1) {
    data.writeUInt16LE(indices[cursor], cursor * 2);
  }
  session.peer.send(
    TankPacket.from({
      type: 15,
      state: 0x8,
      netID: session.avatarNetID,
      targetNetID: capacity,
      info: itemID,
      xPunch: x,
      yPunch: y,
      data: () => data,
    }),
  );
}

function activateLocalCheckpoint(session, x, y) {
  const world = session.world;
  const tile = world?.tileAt(x, y);
  const item = itemLookup.byID.get(tile?.fg);
  if (!world || !tile || !isCheckpointItem(item)) return false;
  const activation = planCheckpointActivation(world, x, y, { playerX: session.x, playerY: session.y, itemLookup });
  if (!activation.accepted) {
    sendTileUpdate(session, x, y);
    sendConsole(session, activation.reason === "checkpoint-too-far" ? "That checkpoint is too far away." : "That checkpoint could not be activated.");
    return true;
  }
  const committed = session.store.saveWorldAndPlayerState(activation.world, {
    inventory: session.inventory, clothing: session.clothing, controls: session.controls,
    respawn: activation.respawn, profile: session.profile, gems: session.gems,
  });
  session.world = committed.world;
  session.respawn = activation.respawn;
  sendTileUpdates(session, activation.changedTileIndices);
  session.peer.send(
    Variant.from(
      { netID: session.avatarNetID, delay: 0 },
      "SetRespawnPos",
      activation.activeIndex,
    ),
  );
  sendConsole(
    session,
    `\`2Local checkpoint set at ${x},${y} in ${world.name}.\`\``,
  );
  return true;
}

function publishPlayerXPAward(session, xp) {
  session.profile = xp.profile;
  if (!xp.levels.length) return;
  sendPlayerAppearance(session);
  for (const [index, level] of xp.levels.entries()) {
    const delayMs = index * 500;
    const message = `${playerTitlePresentation(session).name} is now level ${level}!`;
    for (const values of [["OnTalkBubble",session.avatarNetID,message],["OnConsoleMessage",message]]) {
      sendPacketToWorld(session.worldName,TankPacket.from({type:1,netID:-1,state:8,info:delayMs,data:()=>encodeChatVariant(values)}));
    }
    sendPacketToWorld(session.worldName,encodeParticleEffectPacket(46,session.x+16,session.y+16,delayMs));
  }
}

function consumeSimpleFood(session, item, x, y) {
  const world = session.world;
  const candidates = [session, ...sessions.values()].filter(candidate =>
    candidate.inWorld && candidate.worldName === session.worldName &&
    candidate.peer.native?.connected === true);
  const target = candidates.find(candidate => overlappingAvatarTiles(world, candidate.x, candidate.y)
    .some(tile => tile.x === x && tile.y === y));
  const result = item.id === CUDDLY_BUNNY_ITEM_ID
    ? stageCuddlyBunny(world, session.inventory, x, y, target?.x, target?.y, { itemLookup })
    : stageOrdinaryFood(world, session.inventory, item, x, y, target?.x, target?.y);
  if (result.accepted) {
    const xp = planBasePlayerXPAward(session.profile, session.store.loadPlayerState().progression, 1);
    session.store.saveWorldAndPlayerState(world, {
      inventory: result.inventory, clothing: session.clothing, controls: session.controls,
      respawn: session.respawn, profile: xp.profile, progression: xp.progression, gems: session.gems,
    });
    session.inventory = result.inventory;
    sendInventory(session.peer, session);
    publishPlayerXPAward(session, xp);
    sendPacketToWorld(world.name, Variant.from({ netID: target.avatarNetID }, "OnTalkBubble", target.avatarNetID, result.message, 0, 1));
    if (result.action) sendPacketToWorld(world.name, Variant.from({ netID: target.avatarNetID }, "OnAction", result.action));
    sendPacketToWorld(world.name, encodeItemRecoveryEffect(item.id,
      session.x + 10, session.y + 16, target.avatarNetID));
    for (const recipient of sessions.values()) {
      if (recipient.inWorld && recipient.worldName === world.name && recipient.controls.feedbackSounds !== false) {
        recipient.peer.send(Variant.from({ netID: target.avatarNetID }, "OnPlayPositioned", "audio/eat.wav"));
      }
    }
  } else {
    sendConsole(session, result.reason === "person-required" ? "Must be used on a person."
      : result.reason === "consumables-blocked" ? "Can't use consumables here!"
        : `You need ${item.id === CUDDLY_BUNNY_ITEM_ID ? "a Cuddly Bunny" : item.name} in your backpack.`);
  }
  sendTileUpdate(session, x, y);
}

function consumeExperiencePotion(session) {
  const item = itemLookup.byID.get(EXPERIENCE_POTION_ID);
  if (guardianBlocksConsumable(session.world, item)) {
    sendConsole(session, "Can't use consumables here!");
    return;
  }
  const activated = stageExperiencePotion(session.inventory, item, session.profile, session.store.loadPlayerState().progression);
  if (!activated.accepted) return;
  session.store.saveWorldAndPlayerState(session.world, {
    inventory: activated.inventory, clothing: session.clothing,
    controls: session.controls, respawn: session.respawn,
    profile: activated.xp.profile, progression: activated.xp.progression,
    gems: session.gems,
  });
  session.inventory = activated.inventory;
  sendInventory(session.peer, session);
  session.peer.send(Variant.from("OnTalkBubble", session.avatarNetID, "`5GULP! You got smarter!``", 0, 1));
  publishPlayerXPAward(session, activated.xp);
}

function extinguishFireForSession(session, x, y, { waterBucket = false } = {}) {
  const savedPlayer = session.store.loadPlayerState();
  const firesExtinguished = savedPlayer.firesExtinguished;
  const options = { itemLookup, firesExtinguished, positionSamples: [Math.random(), Math.random()] };
  const result = waterBucket
    ? stageOwnedWaterBucket(session.world, session.inventory, itemLookup.byID.get(822), x, y, { ...options, playerUserID: session.userID })
    : stageFireExtinguish(session.world, session.inventory, firesExtinguished, x, y, options);
  if (!result.accepted) {
    sendTileUpdate(session, x, y);
    sendConsole(session, result.reason === "item-not-owned"
      ? "You need a Water Bucket in your backpack."
      : "This fire could not be extinguished safely.");
    return;
  }
  const xp = planBasePlayerXPAward(session.profile, savedPlayer.progression, 1);
  const committed = session.store.saveWorldAndPlayerState(result.world, {
    inventory: result.inventory,
    clothing: session.clothing,
    controls: session.controls,
    respawn: session.respawn,
    profile: xp.profile,
    progression: xp.progression,
    firesExtinguished: result.firesExtinguished,
  });
  session.world = committed.world;
  session.inventory = result.inventory;
  publishPlayerXPAward(session, xp);
  if (waterBucket || result.reward?.accepted) sendInventory(session.peer, session);
  if (result.rewardDrop) sendPacketToWorld(session.world.name, buildDroppedObjectSpawnPacket(result.rewardDrop));
  sendTileUpdate(session, x, y);
  sendPacketToWorld(session.world.name, encodeParticleEffectPacket(FIRE_EXTINGUISH_EFFECT_ID, x * 32, y * 32));
  sendConsole(session, "Fire extinguished.");
  if (result.milestone) sendConsole(session, result.reward.accepted
    ? "You rescued a Highly Combustible Box! You earn one for every 100 fires extinguished."
    : "Your backpack is full; the Highly Combustible Box reward was dropped beside the extinguished fire.");
}

function handleGrowSprayUse(session, item, x, y, { confirmed = false } = {}) {
  const result = stageOwnedGrowSpray(session.world, session.inventory, item, x, y, { playerUserID: session.userID, itemLookup });
  if (!result.changed) {
    sendTileUpdate(session, x, y);
    const messages = {
      "item-not-owned": "You need that spray in your backpack.",
      "world-spray-owner-required": "Only the World Lock owner can use this world spray.",
      "world-spray-area-access-required": "A growing tree is protected by another area lock.",
      "consumables-blocked": "Can't use consumables here!",
      "tree-already-mature": "That tree is already ready to harvest.",
      "grow-spray-saturated": "This tree cannot be advanced any further.",
      "world-grow-spray-saturated": "The growing trees cannot be advanced any further.",
      "world-grow-spray-no-growing-trees": "This world has no growing trees to spray.",
    };
    sendConsole(session, messages[result.reason] ?? "Use this spray on a growing planted tree.");
    return;
  }
  if (result.worldWide && !confirmed) {
    session.interactiveDialogContext = {
      dialogName: WORLD_GROW_SPRAY_DIALOG, worldName: session.worldName,
      sprayItemID: item.id, x, y, openedAt: Date.now(),
    };
    const days = result.advanceMs / 86_400_000;
    session.peer.send(Variant.from("OnDialogRequest", [
      "set_default_color|`o",
      `add_label_with_icon|big|${safeVariantText(item.name, 96)}|left|${item.id}|`,
      `add_textbox|Use one spray to advance all growing trees in ${safeVariantText(session.worldName, 24)} by up to ${days} days? ${result.changedTileIndices.length} trees are currently growing.|left|`,
      "add_button|use_spray|Use Spray|noflags|0|0|",
      `end_dialog|${WORLD_GROW_SPRAY_DIALOG}|Cancel||`,
    ].join("\n")));
    return;
  }
  const committed = session.store.saveWorldAndPlayerState(result.world, {
    inventory: result.inventory, clothing: session.clothing, controls: session.controls,
    respawn: session.respawn, profile: session.profile, gems: session.gems,
  });
  session.world = committed.world;
  session.inventory = result.inventory;
  sendInventory(session.peer, session);
  if (result.worldWide) sendTileUpdates(session, result.changedTileIndices);
  else sendTileUpdate(session, x, y);
  playFeedbackSound(session, "spray.wav");
  sendConsole(session, result.worldWide
    ? `One ${safeVariantText(item.name, 96)} advanced ${result.changedTileIndices.length} growing trees.`
    : result.remainingSeconds > 0
      ? `One ${safeVariantText(item.name, 96)} was used; ${result.remainingSeconds}s remain.`
      : `One ${safeVariantText(item.name, 96)} made this tree ready to harvest.`);
}

function handleWorldGrowSprayConfirmation(session, fields) {
  const context = session.interactiveDialogContext;
  session.interactiveDialogContext = null;
  if (cleanDialogButton(fields.buttonClicked) !== "use_spray") return;
  if (!validWorldGrowSprayConfirmation(context, session.worldName)) {
    sendConsole(session, "That spray confirmation expired. Use the item again.");
    return;
  }
  handleGrowSprayUse(session, itemLookup.byID.get(context.sprayItemID), context.x, context.y, { confirmed: true });
}

function handleTileChange(session, tank) {
  let world = session.world;
  if (!world) return;
  session.interactiveDialogContext = null;
  const x = tank.xPunch;
  const y = tank.yPunch;
  let tile = world.tileAt(x, y);
  const item = itemLookup.byID.get(tank.info);
  if (!tile) return;
  if (!canSessionReachTile(session, x, y, { punch: item?.id === 18 })) {
    sendTileUpdate(session, x, y);
    sendConsole(session, "That tile is out of reach.");
    return;
  }
  if (item?.id === 18 && !sessionAdminMode(session)) {
    const protectedReason = normalModeProtectedForegroundReason(world, tile);
    if (protectedReason) {
      sendTileUpdate(session, x, y);
      playFeedbackSound(session, "punch_locked.wav");
      sendConsole(session, protectedReason === "main-door-protected"
        ? "The Main Door cannot be broken in normal mode."
        : "That block cannot be broken in normal mode.");
      return;
    }
  }
  if (item?.id === 18 && isAdventureItem(itemLookup.byID.get(tile.fg))) {
    const collected = collectAdventureItem(session.adventure, world, x, y, itemLookup);
    if (collected.accepted) session.peer.send(collected.packet);
    // Visitors can collect the quest item, but only builders damage its source.
    if (!tileBuildPermission(world, tile, { playerUserID: session.userID, operation: 'break', itemLookup, adminMode: sessionAdminMode(session) }).accepted) {
      if (collected.reason === 'adventure-full') sendConsole(session, 'Your adventure inventory is full.');
      if (!collected.accepted) playFeedbackSound(session, "punch_locked.wav");
      return;
    }
  }
  if (tile.fg === HOWLER_ID && item?.id === 32) {
    sendLocalInteractiveDialog(session, buildHowlerDialog(world,x,y,session.userID),x,y);return;
  }
  if (tile.fg === 3316) {
    if (item?.id === 32) {
      sendLocalInteractiveDialog(session, buildSilkwormDialog(world, x, y, {playerUserID:session.userID}), x, y);
      return;
    }
    const care=stageSilkwormCare(world, session.inventory, item, x, y, {itemLookup,playerUserID:session.userID});
    if(care.handled) {
      if(care.accepted) {
        const xp=planBasePlayerXPAward(session.profile,session.store.loadPlayerState().progression,care.xp);
        const committed=session.store.saveWorldAndPlayerState(care.world, {
          inventory:care.inventory,clothing:session.clothing,controls:session.controls,
          respawn:session.respawn,profile:xp.profile,progression:xp.progression,gems:session.gems,
        });
        session.world=committed.world;session.inventory=care.inventory;
        sendInventory(session.peer,session);publishPlayerXPAward(session,xp);
      }
      sendTileUpdate(session,x,y);
      sendConsole(session,care.reward&&care.accepted?`Collected ${care.reward.count} ${itemLookup.byID.get(care.reward.itemID).name}.`:{
        'silkworm-fed':'Your Silkworm has eaten.', 'silkworm-watered':'Your Silkworm has had a drink.',
        'silkworm-cured':'Your Silkworm is healthy again.', 'silkworm-revived':'Your Silkworm is alive again.',
        'silkworm-access-required':'You need lock access to care for this pet.',
        'silkworm-backpack-full':'Make room in your backpack first.',
        'silkworm-dead':'Use a Silkworm Soul to revive this pet.',
        'silkworm-food-full':'Your Silkworm is full.', 'silkworm-water-full':'Your Silkworm has enough water.',
        'silkworm-effect-pending':'This pet effect is not implemented yet; your item was kept.',
        'not-silkworm-food':'Your Silkworm cannot eat that.',
      }[care.reason]??`Silkworm: ${care.reason}.`);
      return;
    }
  }
  if (item?.id === EXPERIENCE_POTION_ID) {
    if (overlappingAvatarTiles(world, session.x, session.y).some(target => target.x === x && target.y === y)) {
      consumeExperiencePotion(session);
    } else {
      sendConsole(session, "Experience Potion can only be used on yourself.");
    }
    sendTileUpdate(session, x, y);
    return;
  }
  const previousWeatherID = world.weatherID;
  const hadLocalOwnership = isLocallyOwnedWorld(world, session.userID);
  const tileItem = itemLookup.byID.get(tile.fg);
  const activeGame = activeGameWorlds.get(world.name);
  if (item?.id === 18 && activeGame?.match?.status === 'running' && (GAME_TILE_IDS.has(tile.fg) || tile.fg === GAME_GENERATOR_ID)) {
    if (tile.fg !== 1618) {
      sendTileUpdate(session, x, y);
      return;
    }
    if (!tileBuildPermission(world, tile, { playerUserID: session.userID, operation: "break", itemLookup, adminMode: sessionAdminMode(session) }).accepted) {
      sendTileUpdate(session, x, y);
      playFeedbackSound(session, "punch_locked.wav");
      return;
    }
    const beforeScore = activeGame.match.players.find(player => player.userID === session.userID)?.score;
    const result = punchGameBlock(world, activeGame, session.userID, x, y, Date.now());
    if (!result.accepted) {
      sendTileUpdate(session, x, y);
      if (!['game-block-team-protected', 'game-block-indestructible'].includes(result.reason)) sendConsole(session, `Game Block ignored (${result.reason}).`);
      return;
    }
    const hit = result.effects.find(effect => effect?.type === 'game-block-hit');
    if (hit) {
      const damage = Math.max(1, Math.ceil(localBlockDurability(tileItem) / hit.requiredHits));
      sendPacketToWorld(world.name, TankPacket.from({ type: 8, netID: session.avatarNetID, info: damage, xPunch: x, yPunch: y }));
    }
    const published = publishGameTransition(session, result);
    const afterScore = published.state.match.players.find(player => player.userID === session.userID)?.score;
    if (afterScore !== beforeScore) sendConsole(session, `Game score: ${afterScore}.`);
    return;
  }
  let providerBreaks = false;
  let growingTree = false;
  let providerDamage = 0;
  let chestBreaks = false;
  let mechanicalBreaks = false;
  let randomBreaks = false;
  let guardianBreaks = false;
  let weatherBreaks = false;

  if (item?.id === 32 && SECURITY_CAMERA_IDS.has(tile.fg)) {
    sendLocalInteractiveDialog(session,buildCameraDialog(world,x,y,{playerUserID:session.userID,itemLookup}),x,y);
    return;
  }

  if (item?.id === 32 && tile.fg === VIP_ENTRANCE_ID) {
    sendLocalInteractiveDialog(session,buildVIPEntranceDialog(world,x,y,{playerUserID:session.userID,nameForUser:localPlayerDisplayName}),x,y);
    return;
  }

  if (isDisplayBlockTile(tile) && item && ![18, 32].includes(item.id)) {
    const result = stageInteractiveDialogReturn(world, {
      dialog_name: "displayblock_put", tilex: String(x), tiley: String(y), put: String(item.id),
    }, { playerUserID: session.userID, itemLookup, inventory: session.inventory, playerClothing: session.clothing,
      maximumInventoryEntries: MAX_INVENTORY_ENTRIES });
    if (result.changed) {
      const committed = session.store.saveWorldAndPlayerState(result.world, {
        inventory: result.inventory, clothing: result.playerClothing, controls: session.controls,
        respawn: session.respawn, profile: session.profile, gems: session.gems,
      });
      session.world = committed.world;
      session.inventory = result.inventory;
      session.clothing = result.playerClothing;
      sendInventory(session.peer, session);
      if (result.clothingChanged) sendPlayerAppearance(session);
      playFeedbackSound(session, "blorb.wav");
      sendPacketToWorld(world.name, encodeItemDepositEffect(result.transferredItemID, x * 32 + 16, y * 32 + 16, session.avatarNetID));
    }
    sendTileUpdate(session, x, y);
    sendConsole(session, displayBlockMessage(result.reason));
    return;
  }
  if (isDisplayBlockTile(tile) && item?.id === 18 && tile.extra?.displayedItemID) {
    const result = planDisplayBlockTransfer(world, tile, session.inventory, { playerUserID: session.userID, itemLookup });
    if (!result.accepted) {
      sendTileUpdate(session, x, y);
      if (result.reason === "display-owner-required") playFeedbackSound(session, "punch_locked.wav");
      sendConsole(session, displayBlockMessage(result.reason));
      return;
    }
  }

  if (guardianBlocksConsumable(world, item)) {
    sendTileUpdate(session, x, y);
    sendConsole(session, "Can't use consumables here!");
    return;
  }

  if (item?.id === 18 && session.characterProfile?.powers.includes(FIRE_HOSE_POWER) && (tile.flags & TILE_FLAG_ON_FIRE)) {
    extinguishFireForSession(session, x, y);
    return;
  }

  if (item?.id === 18 && localPunchBlockDamage(session.characterProfile, tileItem) > 0 &&
      autoPickupPunchNeedsSpace(tileItem, worldBreakProgress.get(`${world.name}:${x},${y}:${tile.fg},${tile.bg}`), session.inventory) &&
      tileBuildPermission(world, tile, { playerUserID: session.userID, operation: "break", itemLookup, adminMode: sessionAdminMode(session) }).accepted) {
    sendTileUpdate(session, x, y);
    sendConsole(session, "I better not break that, I have no room to pick it up!");
    return;
  }

  if (item?.id === 18 && isGuardianPineapple(tileItem)) {
    const key = `${world.name}:${x},${y}:${tile.fg},${tile.bg}`;
    const hit = planGuardianPunch(world, tile, tileItem, worldBreakProgress.get(key),
      session.characterProfile, { playerUserID: session.userID, instantBreak: sessionInstantBreak(session), adminMode: sessionAdminMode(session), itemLookup });
    if (!hit.accepted) {
      sendTileUpdate(session, x, y);
      playFeedbackSound(session, "punch_locked.wav");
      sendConsole(session, "You do not have permission to use this Guardian Pineapple.");
      return;
    }
    guardianBreaks = hit.breaks;
    if (!guardianBreaks) {
      if (hit.toggles) {
        const afterWorld = cloneWorldAfterImage(world);
        afterWorld.tileAt(x, y).flags = hit.flags;
        session.world = session.store.saveWorld(afterWorld);
      }
      if (hit.progress) worldBreakProgress.set(key, hit.progress);
      // The native client applies the same healthy-hit toggle exception.
      // Avoid resetting its accumulated damage with a full tile replacement.
      if (hit.damage > 0) sendPacketToWorld(world.name, TankPacket.from({
        type: 8, netID: session.avatarNetID, info: hit.damage, xPunch: x, yPunch: y,
      }));
      else sendTileUpdate(session, x, y);
      return;
    }
  }

  if (item?.id === CUDDLY_BUNNY_ITEM_ID || isOrdinaryFood(item)) {
    consumeSimpleFood(session, item, x, y);
    return;
  }

  if (item?.id === MAGIC_EGG_ID && (tile.fg === 0 || tile.fg === BUNNY_EGG_ID)) {
    const result = stageMagicEggPlacement(world, session.inventory, x, y, { itemLookup, playerUserID: session.userID });
    if (result.accepted) {
      const committed = session.store.saveWorldAndPlayerState(result.world, {
        inventory: result.inventory, clothing: session.clothing, controls: session.controls,
        respawn: session.respawn, profile: session.profile,
      });
      session.world = committed.world;
      session.inventory = result.inventory;
      sendInventory(session.peer, session);
    }
    sendTileUpdate(session, x, y);
    if (result.accepted) sendPacketToWorld(world.name, encodeParticleEffectPacket(MAGIC_EGG_GROWTH_PARTICLE_EFFECT_ID, x * 32 + 16, y * 32 + 16));
    sendConsole(session, result.accepted ? `Bunny Egg: ${(result.eggCount / 10).toFixed(1)}% grown.`
      : result.reason === "egg-full" ? "That egg can't get any bigger!"
        : result.reason === "egg-not-owned" ? "You need a Magic Egg in your backpack."
          : result.reason === "egg-needs-support" ? "Can't plant here! The egg needs a solid supporting tile."
            : "The egg could not be changed.");
    return;
  }
  if (tile.fg === BUNNY_EGG_ID && item?.id === 32) {
    sendTileUpdate(session, x, y);
    sendConsole(session, `Bunny Egg: ${(tile.extra.eggCount / 10).toFixed(1)}% grown. Punch to hatch; unresolved reward ranges preserve the egg.`);
    return;
  }

  if (isSmithingConsumable(item)) {
    const nowMs = Date.now();
    const result = stageSmithing(world, session.inventory, session.clothing, item, x, y, {
      itemLookup, nowMs, playerUserID: session.userID,
      lunarNewYearActive: localEventSnapshot(localEvents, nowMs).some(event => event.id === "lunarnewyear" && event.active),
    });
    if (result.accepted) {
      const committed = session.store.saveWorldAndPlayerState(result.world, {
        inventory: result.inventory, clothing: session.clothing, controls: session.controls,
        respawn: session.respawn, profile: session.profile,
      });
      session.world = committed.world;
      session.inventory = result.inventory;
      sendInventory(session.peer, session);
      if (result.forgeX !== x || result.forgeY !== y) sendTileUpdate(session, result.forgeX, result.forgeY);
    }
    sendTileUpdate(session, x, y);
    const messages = {
      "forge-heated": `Forge temperature: ${result.temperature} degrees. One Nuclear Fuel used.`,
      "item-smithed": `Forged ${itemLookup.byID.get(result.recipe?.targetID)?.name}. One Crystal Smithing Tools used; forge cooled.`,
      "fuel-needs-forge": "Use Nuclear Fuel on a Forge.",
      "ingredient-needs-anvil": "Use this smithing ingredient on an Anvil.",
      "lunar-new-year-required": "Lucky Golden Crest can only be forged during Lunar New Year. Use /event lunarnewyear start to enable the local season.",
      "insufficient-ingredients": "You need 100 of this ingredient for this smithing recipe.",
      "additional-ingredient-required": `This recipe also needs ${result.missingAmount} ${itemLookup.byID.get(result.missingItemID)?.name} in your backpack.`,
      "smithing-outfit-required": "Wear the Ring Of Smithing and Blacksmith's Apron first.",
      "smithing-tools-required": "You need Crystal Smithing Tools in your backpack.",
      "hot-adjacent-forge-required": "The Anvil needs an adjacent Forge heated to at least 1,000 degrees.",
      "result-stack-full": "The complete smithing result does not fit in your backpack.",
      "backpack-full": "The complete smithing result does not fit in your backpack.",
    };
    sendConsole(session, messages[result.reason] ?? "This smithing action could not be completed; items were left unchanged.");
    return;
  }

  if (isTargetedTileConsumable(item)) {
    const result = stageTargetedTileConsumable(world, session.inventory, item, x, y, { itemLookup, playerUserID: session.userID, positionSamples: tile.fg === HIGHLY_COMBUSTIBLE_BOX_ITEM_ID ? world.droppedObjects.flatMap(() => [Math.random(), Math.random()]) : null });
    if (result.accepted) {
      const committed = session.store.saveWorldAndPlayerState(result.world, {
        inventory: result.inventory,
        clothing: session.clothing,
        controls: session.controls,
        respawn: session.respawn,
        profile: session.profile,
      });
      session.world = committed.world;
      session.inventory = result.inventory;
      sendInventory(session.peer, session);
    }
    sendTileUpdate(session, x, y);
    if (result.accepted && result.reason === "rock-transformed") {
      // Gurotopia's pinned Love Potion handler selects legacy effect 44 at
      // the tile origin. Publish once, only after the transaction is durable.
      sendPacketToWorld(world.name, encodeParticleEffectPacket(LOVE_POTION_PARTICLE_EFFECT_ID, x * 32, y * 32));
    } else if (result.accepted && result.reason === "fire-started") {
      for (const object of result.combustion?.changedObjects ?? []) sendPacketToWorld(world.name, buildDroppedObjectModifyPacket(object));
      for (const object of result.combustion?.spawnedObjects ?? []) sendPacketToWorld(world.name, buildDroppedObjectSpawnPacket(object));
      if (result.combustion?.changedObjects.length) sendPacketToWorld(world.name, encodeParticleEffectPacket(COMBUSTION_SMOKE_EFFECT_ID, x * 32 + 16, y * 32 + 16));
      sendPacketToWorld(world.name, encodeParticleEffectPacket(FIRE_IGNITION_EFFECT_ID, x * 32, y * 32));
    }
    sendConsole(session, result.reason === "fire-started" ? "Fire started. One Pocket Lighter was used."
      : result.reason === "fire-needs-block" ? "There is nothing here to burn."
        : result.reason === "fire-target-protected" ? "This tile cannot catch fire."
        : result.reason === "fire-below-spawn" ? "You cannot start a fire beneath a checkpoint or team flag."
        : result.reason === "fire-target-wet" ? "Water prevents this tile from catching fire."
          : result.reason === "already-burning" ? "This tile is already on fire."
            : result.reason === "world-fire-limit" ? "This world already has 150 fires."
              : result.reason === "combustible-contents-unsupported" ? "These box contents cannot be combusted yet; the box was left unchanged."
      : result.reason === "rock-transformed"
      ? "Rock transformed into Heartstone. One Love Potion was used."
      : result.reason === "tile-turned" ? "Object turned around. The Enchanted Spatula shattered."
        : result.reason === "love-potion-needs-rock" ? "Use Love Potion on a Rock."
          : result.reason === "target-not-flippable" ? "This tile has no object that can face the other way."
            : result.reason === "consumable-not-owned" ? "You need this item in your backpack."
              : "This target could not be changed safely.");
    return;
  }

  if (isDoorMoverItem(item)) {
    const result = stageOwnedDoorMove(world, session.inventory, item, x, y, { playerUserID: session.userID, itemLookup });
    if (result.accepted) {
      const committed = session.store.saveWorldAndPlayerState(result.world, {
        inventory: result.inventory, clothing: session.clothing, controls: session.controls,
        respawn: session.respawn, profile: session.profile, gems: session.gems,
      });
      session.world = committed.world;
      session.inventory = result.inventory;
      sendInventory(session.peer, session);
      // Reload only after the full four-cell change is durable. Every local
      // peer receives the same map and relocated entry point.
      for (const candidate of sessions.values()) {
        if (candidate.inWorld && candidate.worldName === world.name) {
          enterWorld(candidate.peer, world.name, { arrival: result.arrival });
        }
      }
      sendConsole(session, "White Door moved. One Door Mover was used.");
    } else {
      sendTileUpdate(session, x, y);
      sendConsole(session, result.reason === "item-not-owned"
        ? "You need a Door Mover in your backpack."
        : result.reason === "world-lock-required"
        ? "Place your World Lock here before using a Door Mover."
        : result.reason === "door-needs-two-empty-cells" || result.reason === "door-position-out-of-bounds"
          ? "Door Mover needs two empty foreground spaces vertically."
          : "Door Mover needs one White Door with its bedrock footing; this entrance was left unchanged.");
    }
    return;
  }

  if (isWaterBucketItem(item)) {
    if (tile.flags & TILE_FLAG_ON_FIRE) {
      extinguishFireForSession(session, x, y, { waterBucket: true });
      return;
    }
    const result = stageOwnedWaterBucket(world, session.inventory, item, x, y, { playerUserID: session.userID, itemLookup });
    if (result.accepted) {
      const committed = session.store.saveWorldAndPlayerState(result.world, {
        inventory: result.inventory, clothing: session.clothing, controls: session.controls,
        respawn: session.respawn, profile: session.profile, gems: session.gems,
      });
      session.world = committed.world;
      session.inventory = result.inventory;
      sendInventory(session.peer, session);
    }
    sendTileUpdate(session, x, y);
    // Existing private-client checks cover bucket/transition splash routing.
    sendConsole(session, result.reason === "water-added"
      ? "Water added. One Water Bucket was used."
      : result.reason === "water-removed"
        ? result.recoveredAmount ? "Water removed. One Water Bucket was recovered." : "Water removed. No Water Bucket was recovered."
        : result.reason === "item-not-owned" ? "You need a Water Bucket in your backpack."
          : result.reason === "water-access-required" ? "You do not have access to change water here."
            : "Water cannot be changed on that tile.");
    return;
  }

  if (isTileFinishItem(item)) {
    const result = stageOwnedTileFinish(world, session.inventory, item, x, y, { playerUserID: session.userID,
      itemLookup, equippedHandItem: itemLookup.byID.get(session.clothing.hand),
    });
    if (result.changed) {
      const committed = session.store.saveWorldAndPlayerState(result.world, {
        inventory: result.inventory, clothing: session.clothing, controls: session.controls,
        respawn: session.respawn, profile: session.profile, gems: session.gems,
      });
      session.world = committed.world;
      session.inventory = result.inventory;
      sendInventory(session.peer, session);
    }
    sendTileUpdate(session, x, y);
    const message = result.reason === "item-not-owned"
      ? "You need this item in your backpack."
      : result.reason === "finish-access-required"
        ? "You do not have access to change this tile's finish."
      : result.reason === "paintbrush-required"
        ? "Equip a Paintbrush before applying paint or varnish."
        : result.reason === "finish-needs-block" || result.reason === "glue-needs-foreground"
          ? "This item cannot be used on that target."
          : result.reason === "block-glued" ? "Glue applied. One Block Glue was used."
            : result.reason === "block-unglued" ? "Glue removed. No Block Glue was consumed."
              : !result.changed ? "This tile already has that finish."
                : result.reason === "paint-removed" ? "Paint removed. One bucket of varnish was used."
                  : result.reason === "block-painted" ? "Paint applied. One paint bucket was used."
                    : "This tile could not be changed.";
    sendConsole(session, message);
    return;
  }

  if (isGivingTreeItem(tileItem)) {
    const nowMs = Date.now();
    const stagedWorld = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup });
    const result = applyGivingTreeAction(stagedWorld.tileAt(x, y), item, {
      nowMs,
      winterfestActive: localEventSnapshot(localEvents, nowMs).some((event) => event.id === "winterfest" && event.active),
    });
    if (result.handled) {
      if (result.changed && !tileBuildPermission(world, tile, { playerUserID: session.userID, operation: "place", item, itemLookup, adminMode: sessionAdminMode(session) }).accepted) {
        sendTileUpdate(session, x, y);
        sendConsole(session, "You do not have permission to change this tree.");
        return;
      }
      if (result.changed) session.world = session.store.saveWorld(stagedWorld);
      sendTileUpdate(session, x, y);
      const message = result.reason === "giving-tree-out-of-season"
        ? "Giving Trees are seasonal. Use /event winterfest start to enable the local season."
        : result.reason === "giving-tree-decorated"
          ? `Giving Tree is ${result.decorations}% decorated; creative decorations are retained.`
          : result.reason === "giving-tree-fully-decorated"
            ? "This Giving Tree is already 100% decorated."
            : result.reason === "giving-tree-charging"
              ? `Giving Tree: ${result.decorations}% decorated; ${result.remainingSeconds}s until charged.`
              : result.reason === "giving-tree-reward-unsupported"
                ? "This Giving Tree is charged. Gift rewards are not implemented yet; its charge and decorations are preserved."
                : "Giving Tree state or clock is invalid; it was left unchanged.";
      sendConsole(session, `\`6${message}\`\``);
      return;
    }
  }

  if (
    (isTargetedGrowSprayItem(item) || isWorldGrowSprayItem(item)) &&
    !isDisplayBlockTile(tile)
  ) {
    handleGrowSprayUse(session, item, x, y);
    return;
  }

  // A seed placed onto a planted seed is a server-authoritative splice. This
  // must run before generic placement: invalid/mature/third-seed attempts are
  // handled failures and may never overwrite the target tree.
  const spliceOptions = {
    itemLookup,
    playerUserID: session.userID,
    recipeLookup: seedSpliceRecipeLookup,
    equippedHandItem: itemLookup.byID.get(session.clothing.hand),
  };
  const ownedEggSplice = item?.id === MAGIC_EGG_ID && itemLookup.byID.get(tile.fg)?.type === 19;
  const splice = ownedEggSplice
    ? stageMagicEggSplice(world, session.inventory, x, y, spliceOptions)
    : stageOwnedSeedSplice(world, session.inventory, item, x, y, { ...spliceOptions, playerUserID: session.userID });
  if (splice.handled) {
    if (splice.changed) {
      const committed = session.store.saveWorldAndPlayerState(splice.world, {
        inventory: splice.inventory, clothing: session.clothing, controls: session.controls,
        respawn: session.respawn, profile: session.profile,
      });
      session.world = committed.world;
      session.inventory = splice.inventory;
      sendInventory(session.peer, session);
    }
    // Always resend the authoritative tile, including rejected client-side
    // placement predictions. A successful save is complete before this type-5
    // update is emitted.
    sendTileUpdate(session, x, y);
    if (splice.changed) {
      playFeedbackSound(session, "success.wav");
      const growthNote = splice.growthModifierItemID
        ? ` ${safeVariantText(itemLookup.byID.get(splice.growthModifierItemID)?.name ?? "Equipped item", 96)} shortened the result's grow time by ${RING_OF_NATURE_GROWTH_PERCENT}%.`
        : "";
      sendConsole(
        session,
        `\`2${safeVariantText(splice.targetSeedName, 80)} and ${safeVariantText(splice.heldSeedName, 80)} were spliced into ${safeVariantText(splice.resultSeedName, 80)}; ${ownedEggSplice ? "one Magic Egg was consumed" : "one seed was consumed"}.${growthNote}\`\``,
      );
    } else {
      const explanation = splice.reason === "egg-not-owned"
        ? "You need a Magic Egg in your backpack."
        : splice.reason === "item-not-owned"
          ? "You need that seed in your backpack before splicing it."
        : splice.reason === "egg-needs-support"
          ? "Can't plant here! The egg needs a solid supporting tile."
        : splice.reason === "seed-needs-support"
          ? "Can't plant here! The seed needs a supporting tile below it."
        : splice.reason === "splice-third-seed"
        ? "It would be too dangerous to try to mix three seeds."
        : splice.reason === "splice-tree-mature"
          ? "This tree is already too big to splice another seed with."
          : splice.reason === "splice-invalid-seed-state"
            ? "That planted seed is not in a safe local splice state."
            : `${safeVariantText(splice.targetSeedName, 80)} and ${safeVariantText(splice.heldSeedName, 80)} cannot be spliced.`;
      sendConsole(session, `\`6${explanation}\`\``);
    }
    console.log(
      `[offline-lab] ${world.name} splice ${x},${y} action=${splice.reason}`,
    );
    return;
  }

  if (item?.id === 18 && isPhoneBoothTile(tile) && phoneBoothPermission(world, tile, session.userID) &&
      (phoneBoothHasContents(tile) || isWorldPositionOnTile(session.x, session.y, x, y))) {
    sendTileUpdate(session, x, y);
    sendConsole(session, phoneBoothMessage("phone-booth-owner-required"));
    return;
  }
  if (
    item?.id === 18 &&
    isPhoneBoothTile(tile) &&
    isWorldPositionOnTile(session.x, session.y, x, y)
  ) {
    const dialog = buildPhoneBoothSwapDialog(
      tile,
      x,
      y,
      tileItem?.name ?? "Phone Booth",
      (itemID) => itemLookup.byID.get(itemID)?.name ?? `item ${itemID}`,
    );
    if (dialog) {
      sendLocalInteractiveDialog(session, dialog, x, y);
      console.log(
        `[offline-lab] ${world.name} opened Phone Booth swap at ${x},${y}`,
      );
      return;
    }
  }

  if (isMannequinTile(tile) && item?.type === CLOTHING_ITEM_TYPE) {
    const result = planMannequinTransfer(world, tile, session.inventory, { playerUserID: session.userID, itemLookup, putItemID: item.id, playerClothing: session.clothing });
    if (!result.accepted || !result.changed) {
      sendConsole(session, mannequinTransferMessage(result.reason));
      sendTileUpdate(session, x, y);
      return;
    }
    sendLocalInteractiveDialog(session, ["set_default_color|`o",
      `add_label_with_icon|big|${safeVariantText(item.name, 96)}|left|${item.id}|`,
      `add_textbox|Put one ${safeVariantText(item.name, 96)} on this mannequin? Any replaced item will return to your backpack.|left|`,
      `embed_data|tilex|${x}`, `embed_data|tiley|${y}`, `embed_data|put|${item.id}`,
      "end_dialog|mannequin_put|No|Yes|"].join("\n"), x, y);
    session.interactiveDialogContext.mannequinPutItemID = item.id;
    return;
  }

  if (item?.id === 18 && isMannequinTile(tile) && tile.extra?.clothing?.some(id => id > 0)) {
    sendLocalInteractiveDialog(session, buildMannequinDialog(tile, x, y, tileItem.name, { playerUserID: session.userID,
      world, itemLookup, itemNameForID: id => itemLookup.byID.get(id)?.name ?? `item ${id}`,
    }), x, y);
    return;
  }

  if (item?.id === 18 && isRandomBlockItem(tileItem)) {
    const key = `${world.name}:${x},${y}:${tile.fg},${tile.bg}`;
    const hit = planRandomBlockPunch(world, tile, tileItem, worldBreakProgress.get(key),
      session.characterProfile, { playerUserID: session.userID, instantBreak: sessionInstantBreak(session), adminMode: sessionAdminMode(session), itemLookup });
    if (!hit.accepted) {
      sendTileUpdate(session, x, y);
      playFeedbackSound(session, "punch_locked.wav");
      sendConsole(session, "You do not have permission to roll this block.");
      return;
    }
    randomBreaks = hit.breaks;
    if (!randomBreaks) {
      const afterWorld = cloneWorldAfterImage(world);
      afterWorld.tileAt(x, y).extra = hit.extra;
      session.world = session.store.saveWorld(afterWorld);
      if (hit.progress) worldBreakProgress.set(key, hit.progress);
      // Byte 7 carries the symbol; offset 24 independently carries damage.
      // Tile replacements would reset cracks and bypass the native roll.
      sendPacketToWorld(world.name, TankPacket.from({
        type: 8, netID: session.avatarNetID, info: hit.damage, punchRange: hit.symbol, xPunch: x, yPunch: y,
      }));
      return;
    }
  }

  if (item?.id === 18 && tile.fg === OBELISK_ID) {
    const canBreak = tileBuildPermission(world, tile, { playerUserID: session.userID, operation: 'break', itemLookup, adminMode: sessionAdminMode(session) }).accepted;
    const key = `${world.name}:${x},${y}:${tile.fg},${tile.bg}`;
    const damage = canBreak ? localPunchBlockDamage(session.characterProfile, tileItem) : 0;
    const hit = canBreak ? applyLocalBreakHit(worldBreakProgress.get(key), tileItem, session.characterProfile) : { breaks: false };
    mechanicalBreaks = damage > 0 && (sessionInstantBreak(session) || hit.breaks);
    if (!mechanicalBreaks) {
      if (!obeliskWorlds.has(world.name)) obeliskWorlds.set(world.name, new Map());
      activateObelisk(world, obeliskWorlds.get(world.name), x, y);
      if (hit.progress) worldBreakProgress.set(key, hit.progress);
      sendPacketToWorld(world.name, TankPacket.from({ type: 8, netID: session.avatarNetID, info: damage, xPunch: x, yPunch: y }));
      return;
    }
  }

  if (item?.id === 18 && isPunchToggleItem(tileItem)) {
    const key = `${world.name}:${x},${y}:${tile.fg},${tile.bg}`;
    const hit = planMechanicalPunch(world, tile, tileItem, worldBreakProgress.get(key),
      session.characterProfile, { playerUserID: session.userID, instantBreak: sessionInstantBreak(session), adminMode: sessionAdminMode(session), itemLookup });
    if (!hit.accepted) {
      sendTileUpdate(session, x, y);
      playFeedbackSound(session, "punch_locked.wav");
      sendConsole(session, "You do not have permission to use this switch.");
      return;
    }
    mechanicalBreaks = hit.breaks;
    if (!mechanicalBreaks) {
      const afterWorld = cloneWorldAfterImage(world);
      const combination = isChemicalCombinerItem(tileItem)
        ? stageChemicalCombination(world, x, y, {itemLookup, activeEvents: localEventSnapshot(localEvents).filter(event => event.active).map(event => event.id)}) : null;
      if (combination?.accepted) {
        afterWorld.droppedObjects = combination.droppedObjects;
        afterWorld.lastDroppedObjectUID = combination.lastDroppedObjectUID;
      }
      afterWorld.tileAt(x, y).flags = hit.flags;
      session.world = session.store.saveWorld(afterWorld);
      if (hit.progress) worldBreakProgress.set(key, hit.progress);
      // Type 8 lets the original client toggle its own audio/animation and
      // accumulate cracks. Replacing the tile on each damaging hit resets them.
      if (hit.damage > 0 || isChemicalCombinerItem(tileItem)) sendPacketToWorld(world.name, TankPacket.from({
        type: 8, netID: session.avatarNetID, info: hit.damage, xPunch: x, yPunch: y,
      }));
      else sendTileUpdate(session, x, y);
      if (combination?.accepted) {
        for (const object of combination.removedObjects) sendPacketToWorld(world.name, buildDroppedObjectDeletePacket(object.uid));
        sendPacketToWorld(world.name, buildDroppedObjectSpawnPacket(combination.object));
        sendPacketToWorld(world.name, Variant.from({netID: session.avatarNetID}, 'OnTalkBubble', session.avatarNetID, 'SCIENCE!', 0, 0));
      } else if (combination) {
        const message = chemicalCombinationMessage(combination.reason);
        if (message) sendConsole(session, message);
      }
      return;
    }
  }

  if (item?.id === 32 && mechanicalDialogName(tileItem)) {
    sendLocalInteractiveDialog(session, buildMechanicalDialog(world, tile, tileItem, x, y, { playerUserID: session.userID }), x, y);
    return;
  }

  if (item?.id === 18 && isWeatherMachineItem(tileItem)) {
    const key = `${world.name}:${x},${y}:${tile.fg},${tile.bg}`;
    const hit = planWeatherMachinePunch(world, tile, tileItem, worldBreakProgress.get(key),
      session.characterProfile, { playerUserID: session.userID, instantBreak: sessionInstantBreak(session), adminMode: sessionAdminMode(session), itemLookup });
    if (!hit.accepted) {
      sendTileUpdate(session, x, y);
      playFeedbackSound(session, "punch_locked.wav");
      sendConsole(session, "You do not have permission to use this weather machine.");
      return;
    }
    weatherBreaks = hit.breaks;
    if (!weatherBreaks) {
      if (hit.activate) {
        const afterWorld = cloneWorldAfterImage(world);
        const result = toggleWeatherMachine(afterWorld, x, y);
        session.world = session.store.saveWorld(afterWorld);
        // Publish changed source flags before applying this hit, so the tile
        // replacement cannot erase the current hit's native damage feedback.
        sendTileUpdates(session, result.changedTileIndices);
        sendWorldWeather(session);
        sendConsole(session, result.reason === "weather-enabled"
          ? `\`2Weather changed to ${safeVariantText(weatherName(result.weatherID), 64)}.\`\``
          : "`2Weather reset to clear.``");
      }
      if (hit.progress) worldBreakProgress.set(key, hit.progress);
      if (hit.damage > 0) sendPacketToWorld(world.name, TankPacket.from({
        type: 8, netID: session.avatarNetID, info: hit.damage, xPunch: x, yPunch: y,
      }));
      else if (!hit.activate) sendTileUpdate(session, x, y);
      return;
    }
  }

  if (item?.id === 18 && storageTileHasProtectedContents(tile)) {
    sendTileUpdate(session, x, y);
    sendConsole(
      session,
      "`6This local storage box still contains items. Withdraw everything before breaking it.``",
    );
    return;
  }

  if (item?.id === 18) {
    if (tileItem?.type === 19 && tile.extra?.kind === "seed") {
      const harvest = stageMatureTreeHarvest(
        world,
        x,
        y,
        itemLookup,
        { playerUserID: session.userID,
          adminMode: sessionAdminMode(session),
          // A normal tree has at most fruit plus one seed object. Coordinates
          // are server-authoritative, so supply independent explicit samples
          // for their community-compatible in-tile scatter.
          positionSamples: [
            nextLootEntropy(),
            nextLootEntropy(),
            nextLootEntropy(),
            nextLootEntropy(),
          ],
          equippedHandItem: itemLookup.byID.get(session.clothing.hand),
          equippedFeetItem: itemLookup.byID.get(session.clothing.shoes),
          equippedBackItem: itemLookup.byID.get(session.clothing.back),
          inventory: session.inventory,
          clothing: session.clothing,
          dreamcatcherSample: nextLootEntropy(),
          harvesterSample: nextLootEntropy(),
          gemSample: nextLootEntropy(),
          gemPositionSample: nextLootEntropy,
        },
      );
      // Ready trees harvest before damage. Growing trees instead reach the
      // shared permission/durability/removal path, retaining predicted cracks.
      growingTree = harvest.reason === "seed-growing";
      if (harvest.handled && !growingTree) {
        if (harvest.changed) {
          const collectedToInventory =
            harvest.collectionModifierItemID === TEA_BASKET_ITEM_ID;
          const playerStateChanged = harvest.inventory instanceof Map;
          const xp = planBasePlayerXPAward(session.profile, session.store.loadPlayerState().progression,
            baseFarmingXP(tileItem, 'harvest'));
          if (playerStateChanged || xp.changed) {
            // Save the removed tree, XP and any inventory rewards together
            // through the durable world/player after-image journal. Publish
            // neither authoritative in-memory state nor a client packet until
            // both files are committed (or recoverable by roll-forward).
            const committed = session.store.saveWorldAndPlayerState(
              harvest.afterWorld,
              {
                inventory: harvest.inventory ?? session.inventory,
                clothing: harvest.clothing ?? session.clothing,
                controls: session.controls,
                respawn: session.respawn,
                profile: xp.profile,
                progression: xp.progression,
              },
            );
            session.world = committed.world;
            session.inventory = harvest.inventory ?? session.inventory;
            session.clothing = harvest.clothing ?? session.clothing;
          } else {
            // The removed tree and every reward object reach durable storage
            // as one world after-image before either client packet family.
            session.world = session.store.saveWorld(harvest.afterWorld);
          }
          sendTileUpdate(session, x, y);
          publishPlayerXPAward(session, xp);
          if (playerStateChanged) {
            sendInventory(session.peer, session);
            sendPlayerAppearance(session);
          }
          if (collectedToInventory) {
            playFeedbackSound(session, "object_collect.wav");
          }
          for (const object of harvest.removedObjects) sendPacketToWorld(session.worldName, buildDroppedObjectDeletePacket(object.uid));
          for (const object of harvest.modifiedObjects) sendPacketToWorld(session.worldName, buildDroppedObjectModifyPacket(object));
          for (const object of harvest.objects) {
            sendPacketToWorld(
              session.worldName,
              buildDroppedObjectSpawnPacket(object),
            );
          }
          // The type-5 tile update executes the client's native destruction
          // path, including the catalogue-specific sound. An extra generic
          // OnPlayPositioned cue here would play over that exact feedback.
          const fruit = harvest.rewards.find(
            (reward) => reward.source === "tree-fruit",
          );
          const seed = harvest.rewards.find(
            (reward) => reward.source === "tree-seed",
          );
          const itemRewardSummary = [
            fruit
              ? `${fruit.amount} ${safeVariantText(itemLookup.byID.get(fruit.itemID)?.name ?? "fruit", 80)}`
              : null,
            seed
              ? `${seed.amount} ${safeVariantText(itemLookup.byID.get(seed.itemID)?.name ?? "seed", 80)}`
              : null,
          ].filter(Boolean).join(" and ");
          const rewardSummary = [itemRewardSummary, harvest.gemAmount > 0 ? `${harvest.gemAmount} Gems` : null].filter(Boolean).join(" and ");
          const modifierSummary = Number.isInteger(harvest.modifierItemID)
            ? harvest.modifierKind === "extra-fruit-chance"
              ? ` with ${safeVariantText(itemLookup.byID.get(harvest.modifierItemID)?.name ?? "equipped tool", 80)} (+${harvest.fruitBonus} fruit from its 2% roll)`
              : harvest.modifierKind === "harvester-fruit-multiplier"
                ? ` with ${safeVariantText(itemLookup.byID.get(harvest.modifierItemID)?.name ?? "Harvester", 80)} (2x fruit; ${harvest.fuelConsumed} Fuel Pack consumed)`
                : ` with ${safeVariantText(itemLookup.byID.get(harvest.modifierItemID)?.name ?? "equipped tool", 80)} (2x fruit; creative tool retained)`
            : "";
          const dreamcatcherSummary =
            Number.isInteger(harvest.dreamcatcherModifierItemID) &&
              harvest.modifierKind !== "extra-fruit-chance"
              ? ` and ${safeVariantText(itemLookup.byID.get(harvest.dreamcatcherModifierItemID)?.name ?? "Dreamcatcher Staff", 80)} (+${harvest.fruitBonus} fruit)`
              : "";
          const destinationSummary = collectedToInventory
            ? `; ${safeVariantText(itemLookup.byID.get(harvest.collectionModifierItemID)?.name ?? "Tea Basket", 80)} put ${itemRewardSummary || "no fruit or seeds"} directly into the local backpack (creative Basket retained)${harvest.gemAmount > 0 ? `; dropped ${harvest.gemAmount} Gems into the local world` : ""}`
            : `; dropped ${rewardSummary} into the local world`;
          sendConsole(
            session,
            rewardSummary
              ? `\`2Mature tree harvested${modifierSummary}${dreamcatcherSummary}${destinationSummary}.\`\``
              : "`2Mature tree harvested; this persisted tree had no item reward.``",
          );
        } else {
          sendTileUpdate(session, x, y);
          if (["tile-access-required", "builder-admin-limited", "builder-build-only"].includes(harvest.reason)) playFeedbackSound(session, "punch_locked.wav");
          sendConsole(
            session,
            ["tile-access-required", "builder-admin-limited", "builder-build-only"].includes(harvest.reason)
              ? "You do not have permission to harvest this tree."
              : harvest.reason === "tree-inventory-stage-rejected"
              ? `\`6Tea Basket left the tree intact because the complete fruit/seed harvest does not fit in the local backpack (${safeVariantText(harvest.stageReason ?? "inventory-rejected", 64)}).\`\``
              : `\`6Tree left intact because its complete local reward could not be staged safely (${safeVariantText(harvest.stageReason ?? harvest.lootReason ?? harvest.reason, 64)}).\`\``,
          );
        }
        console.log(
          `[offline-lab] ${world.name} tree ${x},${y} action=${harvest.reason}`,
        );
        return;
      }
    }

    const providerTile = tileItem?.type === 38 && tile.extra?.kind === "provider";
    if (providerTile) {
      const permission = tileBuildPermission(world, tile, { playerUserID: session.userID, operation: "break", itemLookup, adminMode: sessionAdminMode(session) });
      if (!permission.accepted) {
        sendTileUpdate(session, x, y);
        playFeedbackSound(session, "punch_locked.wav");
        sendConsole(session, "You do not have permission to punch this provider.");
        return;
      }
      // Providers take the same damage as other blocks. Only a surviving
      // provider can produce a reward; the final hit removes it instead.
      if (!session.characterProfile?.powers.includes(FIRE_HOSE_POWER)) {
        const key = `${world.name}:${x},${y}:${tile.fg},${tile.bg}`;
        const hit = sessionInstantBreak(session) ? { breaks: true }
          : applyLocalBreakHit(worldBreakProgress.get(key), tileItem, session.characterProfile);
        providerBreaks = hit.breaks;
        providerDamage = localPunchBlockDamage(session.characterProfile, tileItem);
        if (!hit.breaks && hit.progress) worldBreakProgress.set(key, hit.progress);
      }
    }

    if (!providerBreaks && providerRewardSpec(tileItem?.id)) {
      const provider = stageProviderHarvest(world, x, y, itemLookup, { playerUserID: session.userID,
        adminMode: sessionAdminMode(session),
        inventory: session.inventory,
        rewardSample: nextLootEntropy(),
        equippedHandItem: itemLookup.byID.get(session.clothing.hand),
        positionSamples: [nextLootEntropy(), nextLootEntropy()],
      });
      if (provider.changed) {
        const xp = planBasePlayerXPAward(session.profile, session.store.loadPlayerState().progression, 1);
        const committed = session.store.saveWorldAndPlayerState(provider.afterWorld, {
          inventory: provider.inventory,
          clothing: session.clothing,
          controls: session.controls,
          respawn: session.respawn,
          profile: xp.profile,
          progression: xp.progression,
        });
        session.world = committed.world;
        session.inventory = provider.inventory;
        publishPlayerXPAward(session, xp);
        for (const object of provider.removedObjects) sendPacketToWorld(session.worldName, buildDroppedObjectDeletePacket(object.uid));
        for (const object of provider.modifiedObjects) sendPacketToWorld(session.worldName, buildDroppedObjectModifyPacket(object));
        for (const object of provider.objects) sendPacketToWorld(session.worldName, buildDroppedObjectSpawnPacket(object));
      }
      // Keep accumulated cracks on a charging provider. A real
      // harvest resets the visible timer through a full tile update.
      if (provider.reason !== "provider-charging") sendTileUpdate(session, x, y);
      if (providerDamage > 0) sendPacketToWorld(world.name, TankPacket.from({ type: 8,
        netID: session.avatarNetID, info: providerDamage, xPunch: x, yPunch: y,
      }));
      const providerModifier = provider.modifierItemID
        ? ` with ${safeVariantText(itemLookup.byID.get(provider.modifierItemID)?.name ?? "equipped item", 96)}`
        : "";
      const providerMessage = provider.reason === "provider-charging"
        ? `\`6This provider needs ${provider.remainingSeconds}s more local charge time.\`\``
        : provider.reason === "provider-collected"
          ? `\`2Dropped ${provider.rewardAmount} ${safeVariantText(itemLookup.byID.get(provider.rewardItemID)?.name ?? "item", 96)}${providerModifier}; the provider timer was reset.\`\``
          : `\`6Provider left charged: its reward could not be placed in the world (${safeVariantText(provider.rewardReason ?? provider.reason, 48)}).\`\``;
      sendConsole(session, providerMessage);
      console.log(
        `[offline-lab] ${world.name} provider ${x},${y} action=${provider.reason}`,
      );
      return;
    }

    const timed = providerBreaks || growingTree ? { handled: false } : applyTimedTilePunch(tile, tileItem);
    if (timed.handled) {
      if (timed.changed) {
        session.store.saveWorld(world);
      }
      if (!providerTile || timed.changed) sendTileUpdate(session, x, y);
      if (providerDamage > 0) sendPacketToWorld(world.name, TankPacket.from({ type: 8,
        netID: session.avatarNetID, info: providerDamage, xPunch: x, yPunch: y,
      }));
      const message = timed.reason === "seed-growing"
        ? `\`6This tree needs ${timed.remainingSeconds}s more local growth time.\`\``
        : timed.reason === "provider-charging"
          ? `\`6This provider needs ${timed.remainingSeconds}s more local charge time.\`\``
          : "`6This provider's reward is not implemented yet. Its charge has been preserved.``";
      session.peer.send(Variant.from("OnConsoleMessage", message));
      console.log(
        `[offline-lab] ${world.name} timed tile ${x},${y} action=${timed.reason}`,
      );
      return;
    }
  }

  if (item?.id === 18 && isClassicChestItem(tileItem)) {
    const permission = tileBuildPermission(world, tile, { playerUserID: session.userID, operation: "break", itemLookup, adminMode: sessionAdminMode(session) });
    if (!permission.accepted) {
      sendTileUpdate(session, x, y);
      playFeedbackSound(session, "punch_locked.wav");
      sendConsole(session, "You do not have permission to punch this chest.");
      return;
    }
    const key = `${world.name}:${x},${y}:${tile.fg},${tile.bg}`;
    const hit = applyLocalBreakHit(
      worldBreakProgress.get(key), tileItem, session.characterProfile,
    );
    chestBreaks = hit.breaks || sessionInstantBreak(session) &&
      !session.characterProfile?.powers.includes(FIRE_HOSE_POWER);
    if (!chestBreaks) {
      // Toggle only surviving punches. Save the changed state before adopting
      // either the tile or damage; a failed write cannot change live access.
      const afterWorld = cloneWorldAfterImage(world);
      toggleClassicChest(afterWorld.tileAt(x, y), tileItem);
      session.world = session.store.saveWorld(afterWorld);
      if (hit.progress) worldBreakProgress.set(key, hit.progress);
      const damage = localPunchBlockDamage(session.characterProfile, tileItem);
      if (damage > 0) {
        // Native type 8 performs the chest toggle and crack/sound feedback.
        // A full tile replacement here would reset the accumulated cracks.
        sendPacketToWorld(world.name, TankPacket.from({
          type: 8, netID: session.avatarNetID, info: damage, xPunch: x, yPunch: y,
        }));
      } else sendTileUpdate(session, x, y);
      return;
    }
  }

  if (item?.id === 18 && session.characterProfile?.powers.includes(FIRE_HOSE_POWER)) {
    // Interactive punch actions above still work. The hose cannot perform
    // foreground/background damage, including through creative instant break.
    sendTileUpdate(session, x, y);
    return;
  }

  if (item?.id === 18 && displayShelfHasContents(tile)) {
    sendTileUpdate(session, x, y);
    sendConsole(session, displayShelfMessage("display-shelf-not-empty"));
    return;
  }
  if (item?.id === 18 && isVendingTile(tile)) {
    const lock = governingLock(world, tile);
    const reason = lock && !ownsLock(lock, session.userID) ? "vending-owner-required"
      : tile.extra?.stock || tile.extra?.worldLockCount ? "vending-not-empty" : null;
    if (reason) {
      sendTileUpdate(session, x, y);
      sendConsole(session, vendingMessage(reason));
      return;
    }
  }

  if (item?.id === 18 && (tile.fg !== 0 || tile.bg !== 0)) {
    const permission = tileBuildPermission(world, tile, { playerUserID: session.userID, operation: "break", itemLookup, adminMode: sessionAdminMode(session) });
    if (!permission.accepted) {
      sendTileUpdate(session, x, y);
      playFeedbackSound(session, "punch_locked.wav");
      sendConsole(session, "You do not have permission to break this tile.");
      return;
    }
  }

  if (
    item?.id === 18 &&
    !providerBreaks &&
    !chestBreaks &&
    !mechanicalBreaks &&
    !randomBreaks &&
    !guardianBreaks &&
    !weatherBreaks &&
    !sessionInstantBreak(session) &&
    !isPermanentBedrockBoundaryTile(world, tile) &&
    (tile.fg !== 0 || tile.bg !== 0)
  ) {
    const breakItem = tile.fg !== 0
      ? tileItem
      : itemLookup.byID.get(tile.bg);
    const key = `${world.name}:${x},${y}:${tile.fg},${tile.bg}`;
    const hit = applyLocalBreakHit(
      worldBreakProgress.get(key),
      breakItem,
      session.characterProfile,
    );
    if (!hit.breaks) {
      worldBreakProgress.set(key, hit.progress);
      // The actor also needs the authoritative damage/crack/material-sound
      // event; omitting it leaves local punches without visible damage.
      sendPacketToWorld(world.name, TankPacket.from({ type: 8, netID: session.avatarNetID,
        info: localPunchBlockDamage(session.characterProfile, breakItem), xPunch: x, yPunch: y,
      }));
      return;
    }
  }

  if (tile.fg === BUNNY_EGG_ID && item?.id === 18) {
    const result=stageBunnyEggBreak(world,x,y,{itemLookup,positionSamples:[Math.random(),Math.random()],rewardSample:Math.random()});
    if(result.accepted) {
      session.world=session.store.saveWorld(result.world);
      sendTileUpdate(session,x,y);
      for(const object of result.removedObjects)sendPacketToWorld(world.name,buildDroppedObjectDeletePacket(object.uid));
      for(const object of result.modifiedObjects)sendPacketToWorld(world.name,buildDroppedObjectModifyPacket(object));
      for(const object of result.objects)sendPacketToWorld(world.name,buildDroppedObjectSpawnPacket(object));
      sendPacketToWorld(world.name,encodeParticleEffectPacket(MAGIC_EGG_GROWTH_PARTICLE_EFFECT_ID,x*32+16,y*32+16));
      sendConsole(session,`Bunny Egg hatched: ${result.reward.amount} ${itemLookup.byID.get(result.reward.itemID).name}.`);
    } else {
      sendTileUpdate(session,x,y);
      sendConsole(session,result.reason==="egg-reward-unverified"
        ? "This Bunny Egg's reward is not implemented yet; the egg and its size are preserved."
        : "The Bunny Egg's complete reward could not be saved; the egg and its size are preserved.");
    }
    return;
  }

  if (item?.id === 32) {
    const itemName = itemLookup.byID.get(tile.fg)?.name;
    let dialog = null;
    if (tile.fg === GAME_GENERATOR_ID) dialog = buildGameGeneratorDialog(world, x, y, {
      playerUserID: session.userID, state: activeGameWorlds.get(world.name),
    });
    else if (GAME_TILE_IDS.has(tile.fg)) dialog = buildGameTileDialog(world, x, y, { playerUserID: session.userID });
    else if (isDoorTile(tile)) dialog = buildDoorDialog(tile, x, y, itemName, { playerUserID: session.userID, world });
    else if (isSignTile(tile)) dialog = buildSignDialog(tile, x, y, itemName, { playerUserID: session.userID, world });
    else if (isPathMarkerTile(tile)) {
      dialog = buildPathMarkerDialog(tile, x, y, itemName, { playerUserID: session.userID, world });
    }
    else if (isPhoneBoothTile(tile)) {
      dialog = buildPhoneBoothDialog(
        tile,
        x,
        y,
        itemName,
        (itemID) => itemLookup.byID.get(itemID)?.name ?? `item ${itemID}`,
        { playerUserID: session.userID, world },
      );
    }
    else if (isTransmutaboothTile(tile)) {
      dialog = buildTransmutaboothDialog(
        session.transmutationLinks,
        x,
        y,
        {
          itemLookup,
          itemNameForID: (itemID) =>
            itemLookup.byID.get(itemID)?.name ?? `item ${itemID}`,
        },
      );
    }
    else if (isBulletinTile(tile)) {
      dialog = buildBulletinDialog(tile, x, y, itemName);
    } else if (isMannequinTile(tile)) {
      dialog = buildMannequinDialog(tile, x, y, itemName, { playerUserID: session.userID,
        world,
        itemLookup,
        itemNameForID: (itemID) =>
          itemLookup.byID.get(itemID)?.name ?? `item ${itemID}`,
      });
    } else if (isVendingTile(tile)) {
      if (!vendingStanding(x, y, session.x, session.y)) {
        sendConsole(session, vendingMessage("vending-too-far"));
        return;
      }
      dialog = buildVendingDialog(
        tile,
        x,
        y,
        itemName,
        itemLookup.byID.get(tile.extra?.itemID)?.name ?? "nothing",
        { playerUserID: session.userID, world, inventory: session.inventory },
      );
    } else if (isDisplayShelfTile(tile)) {
      dialog = buildDisplayShelfDialog(
        tile,
        x,
        y,
        itemName,
        (tile.extra?.itemIDs ?? []).map(
          (itemID) => itemLookup.byID.get(itemID)?.name ?? "nothing",
        ),
        { playerUserID: session.userID, world },
      );
    } else if (isStorageTile(tile)) {
      if (!isLocallyOwnedWorld(session.world, session.userID)) {
        sendConsole(session, "Only the World Lock owner can use this storage.");
        return;
      }
      dialog = buildStorageDialog(
        tile,
        x,
        y,
        itemName,
        (itemID) => itemLookup.byID.get(itemID)?.name ?? "unknown item",
      );
    } else if (isAudioGearTile(tile)) {
      dialog = buildAudioGearDialog(tile, x, y, itemName);
    } else if (isWorldLockTile(tile)) {
      const presetLock = presetWorldLock(world);
      dialog = buildWorldLockDialog(tile, x, y, itemName, { playerUserID: session.userID,
        world,
        ownerName: localPlayerDisplayName(tile.extra?.ownerUserID),
        accessName: localPlayerDisplayName,
        allowPresetClaim: Boolean(mayClaimPresetWorld(world) && presetLock?.x === x && presetLock.y === y),
      });
    } else if (isXenoniteTile(tile)) {
      dialog = buildXenoniteDialog(tile, x, y, itemName, { world, playerUserID: session.userID });
    } else if (isDisplayBlockTile(tile)) {
      dialog = buildDisplayBlockDialog(
        tile,
        x,
        y,
        itemLookup.byID.get(tile.extra?.displayedItemID)?.name ?? "nothing",
        { playerUserID: session.userID, world },
      );
    } else if (PORTRAIT_IDS.has(tile.fg)) {
      dialog = buildPortraitDialog(world, x, y, session.userID);
    } else if (isPaintingEaselTile(tile)) {
      const paintingItemID = tile.extra?.displayedItemID ?? 0;
      dialog = buildPaintingEaselDialog(
        tile,
        x,
        y,
        paintingItemID === 0
          ? "nothing"
          : itemLookup.byID.get(paintingItemID)?.name ?? "unknown item",
        { itemLookup },
      );
    } else if (isSpotlightTile(tile)) {
      dialog = buildSpotlightDialog(tile, x, y, {
        active:
          activeSpotlightTileIndex(session) === x + y * world.width,
        playerName: session.displayName,
      });
    }
    if (dialog) {
      sendLocalInteractiveDialog(session, dialog, x, y);
      console.log(`[offline-lab] ${world.name} opened item ${tile.fg} dialog at ${x},${y}`);
      return;
    }
  }

  if (item?.id === 18) {
    const treasure = isSupportedTreasure(itemLookup.byID.get(tile.fg));
    const luckyActive = session.characterProfile?.temporaryPowers?.includes(TEMPORARY_POWER.LUCKY) === true &&
      (session.temporaryEffects.get(TEMPORARY_POWER.LUCKY)?.expiresAt ?? 0) > Date.now();
    const stagedBreak = stageOrdinaryFistBreak(
      world,
      x,
      y,
      item,
      itemLookup,
      { playerUserID: session.userID,
        adminMode: sessionAdminMode(session),
        inventory: session.inventory,
        sample: nextLootEntropy(),
        positionSamples: [nextLootEntropy(), nextLootEntropy(), ...(luckyActive || treasure ? [nextLootEntropy(), nextLootEntropy()] : [])],
        gemBonusSample: nextLootEntropy(),
        gemAmountSample: nextLootEntropy(),
        gemPositionSample: nextLootEntropy,
        gemDoubleChanceActive: session.characterProfile?.temporaryPowers?.includes(TEMPORARY_POWER.DOUBLE_BLOCK_GEMS) === true &&
          (session.temporaryEffects.get(TEMPORARY_POWER.DOUBLE_BLOCK_GEMS)?.expiresAt ?? 0) > Date.now(),
        gemDoubleSample: nextLootEntropy(),
        luckyActive,
        ...(treasure ? { treasureScarfSample: nextLootEntropy() } : {}),
        ...(luckyActive ? { luckySample: nextLootEntropy(), luckySeedSample: nextLootEntropy() } : {}),
      },
    );
    if (!stagedBreak.changed) {
      sendTileUpdate(session, x, y);
      if (!stagedBreak.accepted) {
        const explanation = ["tile-access-required", "lock-owner-required", "builder-admin-limited", "builder-build-only"].includes(stagedBreak.reason)
          ? "You do not have permission to break this tile."
          : ["vending-not-empty", "vending-owner-required"].includes(stagedBreak.reason)
          ? vendingMessage(stagedBreak.reason)
          : stagedBreak.reason.startsWith("phone-booth-")
          ? phoneBoothMessage(stagedBreak.reason)
          : stagedBreak.reason === "storage-not-empty"
          ? "This local storage box still contains items."
          : stagedBreak.reason === "break-inventory-full"
            ? "I better not break that, I have no room to pick it up!"
          : stagedBreak.reason === "untrade-a-box-lock-protected"
            ? "Remove every Untrade-a-Box before removing the World Lock."
          : stagedBreak.reason === "break-object-stage-rejected"
            ? `The block stayed intact because its complete reward could not be staged safely (${safeVariantText(stagedBreak.stageReason, 64)}).`
            : `The block stayed intact because local loot admission failed (${safeVariantText(stagedBreak.lootReason ?? stagedBreak.reason, 64)}).`;
        sendConsole(session, `\`6${explanation}\`\``);
      }
      console.log(
        `[offline-lab] ${world.name} tile ${x},${y} action=${stagedBreak.reason}`,
      );
      return;
    }

    // Checkpoint removal must clear its saved respawn in the same durable
    // transaction, even when its ordinary reward goes onto the ground.
    const clearRespawn = removesSavedCheckpoint(world, x, y, session.respawn, itemLookup);
    const xp = planBasePlayerXPAward(session.profile, session.store.loadPlayerState().progression,
      baseFarmingXP(itemLookup.byID.get(stagedBreak.removedItemID), 'break'));
    if (stagedBreak.inventory || clearRespawn || xp.changed) {
      const inventory = stagedBreak.inventory ?? session.inventory;
      const committed = session.store.saveWorldAndPlayerState(stagedBreak.afterWorld, {
        inventory, clothing: session.clothing, controls: session.controls,
        respawn: clearRespawn ? null : session.respawn, profile: xp.profile,
        progression: xp.progression, gems: session.gems,
      });
      session.world = committed.world;
      session.inventory = inventory;
      if (clearRespawn) session.respawn = null;
      if (stagedBreak.inventory) {
        sendInventory(session.peer, session);
        if (stagedBreak.recoveredItemIDs) {
          sendConsole(session, phoneBoothMessage("phone-booth-returned"));
        } else sendPacketToWorld(world.name, encodeItemRecoveryEffect(stagedBreak.recoveredItemID ?? stagedBreak.removedItemID, x * 32 + 16, y * 32 + 16, session.avatarNetID));
      }
    } else {
      session.world = session.store.saveWorld(stagedBreak.afterWorld);
    }
    clearSessionSpotlightAt(session, x, y);
    // Type 3 runs native destruction particles/material audio against the OLD
    // tile. Type 5 only replaces serialized state; sending it alone is silent.
    // Publish only after persistence, and before the authoritative replacement.
    sendPacketToWorld(world.name, TankPacket.from({
      type: 3, state: 0, netID: session.avatarNetID, info: 18, xPunch: x, yPunch: y,
    }));
    sendTileUpdate(session, x, y);
    sendTileUpdates(session, stagedBreak.action.affectedTileIndices);
    publishPlayerXPAward(session, xp);
    if (clearRespawn) {
      // The native client uses -1 for no checkpoint. A Main Door index
      // would instead mark that tile ON and run its checkpoint audio path.
      session.peer.send(Variant.from({ netID: session.avatarNetID }, "SetRespawnPos", -1));
    }
    if (session.world.weatherID !== previousWeatherID) sendWorldWeather(session);
    for (const object of stagedBreak.removedObjects) sendPacketToWorld(session.worldName, buildDroppedObjectDeletePacket(object.uid));
    for (const object of stagedBreak.modifiedObjects) sendPacketToWorld(session.worldName, buildDroppedObjectModifyPacket(object));
    for (const object of stagedBreak.objects) {
      sendPacketToWorld(
        session.worldName,
        buildDroppedObjectSpawnPacket(object),
      );
    }
    const currentTile = session.world.tileAt(x, y);
    if (
      hadLocalOwnership !== isLocallyOwnedWorld(session.world, session.userID)
    ) {
      sendPlayerAppearance(session);
    }
    console.log(
      `[offline-lab] ${world.name} tile ${x},${y} action=${stagedBreak.reason} loot=${stagedBreak.lootReason} -> fg=${currentTile?.fg ?? 0} bg=${currentTile?.bg ?? 0}`,
    );
    return;
  }

  const ownedPlacement = item && ![18,32].includes(item.id);
  const result = ownedPlacement
    ? stageOwnedPlacement(world, session.inventory, item, x, y, { playerUserID: session.userID, itemLookup,
      adminMode: sessionAdminMode(session),
      applyPlacement: (stagedTile, stagedWorld) => item.type === 19
      ? applyOrdinarySeedPlacement(stagedTile, item, {
        world: stagedWorld,
        itemLookup,
        sample: nextLootEntropy(),
        tankState: tank.state,
        equippedHandItem: itemLookup.byID.get(session.clothing.hand),
      })
      : applyBasicTileAction(stagedTile, item, { playerUserID: session.userID,
        world: stagedWorld,
        allowProtectedEdits: sessionAdminMode(session),
        tankState: tank.state,
        placementCountry: session.countryCode,
        playerDisplayName: session.displayName,
      }),
    })
    : applyBasicTileAction(tile, item, { playerUserID: session.userID, playerDisplayName: session.displayName, world, tankState: tank.state,
      allowProtectedEdits: sessionAdminMode(session) });
  if (result.changed) {
    if (ownedPlacement) {
      const committed = session.store.saveWorldAndPlayerState(result.world, {
        inventory: result.inventory, clothing: session.clothing, controls: session.controls,
        respawn: session.respawn, profile: session.profile, gems: session.gems,
      });
      session.world = world = committed.world;
      tile = world.tileAt(x,y);
      session.inventory = result.inventory;
      sendInventory(session.peer, session);
    } else session.store.saveWorld(world);
    if (session.spotlightTileIndex === x + y * world.width) {
      clearSessionSpotlightAt(session, x, y);
    }
  }
  sendTileUpdate(session, x, y);
  sendTileUpdates(session, result.affectedTileIndices);
  if (result.reason === "placement-needs-empty-foreground") playFeedbackSound(session, "cant_place_tile.wav");
  if (world.weatherID !== previousWeatherID) sendWorldWeather(session);
  if (result.changed && item?.id !== 18 && item?.id !== 32) {
    playFeedbackSound(
      session,
      result.reason === "world-lock" || result.reason === "area-lock"
        ? "use_lock.wav"
        : "tile_created.wav",
    );
  }
  if (result.reason === "area-lock" && result.changed) {
    sendAreaLockVisualization(session, x, y, tile.fg, result.lockedTileIndices);
    sendConsole(
      session,
      `\`2Area Locked by ${safeVariantText(session.displayName, 24)} (${result.lockedTileIndices?.length ?? 0} tiles).\`\``,
    );
  } else if (result.reason === "world-lock" && result.changed) {
    sendConsole(
      session,
      `\`2[${world.name} has been World Locked by ${safeVariantText(session.displayName, 24)}]\`\``,
    );
  } else if (result.changed && result.growthModifierItemID) {
    sendConsole(
      session,
      `\`2${safeVariantText(itemLookup.byID.get(result.growthModifierItemID)?.name ?? "Equipped item", 96)} shortened this planted seed's grow time by ${RING_OF_NATURE_GROWTH_PERCENT}%.\`\``,
    );
  }
  if (
    result.changed &&
    (
      hadLocalOwnership !== isLocallyOwnedWorld(world, session.userID)
    )
  ) {
    sendPlayerAppearance(session);
  }
  if (!result.supported && item) {
    const explanation =
      result.reason === "item-not-owned"
        ? (item.type === 3 ? "You need that lock in your backpack before placing it." : "You need that item in your backpack before placing it.")
        : result.reason === 'camera-world-full' ? 'You can place up to eight security cameras in a world.'
        : result.reason.startsWith('vip-') ? vipEntranceMessage(result.reason)
        : ["tile-access-required", "lock-owner-required", "other-lock-owner", "builder-admin-limited", "builder-break-only"].includes(result.reason)
          ? "You do not have permission to build here."
        : result.reason === "seed-needs-support"
          ? "Can't plant here! The seed needs a supporting tile below it."
        : result.reason === "placement-needs-empty-foreground"
          ? "Break the existing foreground block before placing another one here."
        : result.reason === "heart-monitor-world-full"
          ? "Due to wiring concerns, only 32 Heart Monitors can be placed in a world."
        : result.reason === "guardian-pineapple-exists"
        ? "This world already has a Guardian Pineapple somewhere on it, installing two would be dangerous!"
        : result.reason === "world-lock-exists"
        ? "This local world already has a World Lock."
        : result.reason === "untrade-a-box-lock-protected"
          ? "Remove every Untrade-a-Box before removing the World Lock."
        : result.reason === "xenonite-exists"
          ? "This local world already has a Xenonite Crystal."
          : result.reason === "bedrock-permanent"
            ? "The generated final Bedrock row is permanent in this local world."
            : result.reason === "internal-data-bedrock"
              ? "That Data Bedrock record is an internal paired state carrier; placing it alone would desynchronize the exact client."
              : result.reason === "lock-needs-blank"
                ? "Locks must be placed in an empty foreground tile."
                : result.reason === "lock-area-owned"
                  ? "That tile is already protected by another area lock."
              : result.reason === "lock-index-zero"
                    ? "Place this area lock anywhere except the top-left tile."
                    : result.reason === "storage-not-empty"
                      ? "Withdraw every locally stored item before breaking this box."
                      : result.reason === "invalid-seed-drop-decision"
                        ? "The local seed-drop decision failed closed; the seed was not planted."
                    : `${safeVariantText(item.name, 96)} needs item-specific local behavior and was not placed.`;
    session.peer.send(
      Variant.from(
        "OnConsoleMessage",
        `\`6${explanation}\`\``,
      ),
    );
  }
  console.log(
    `[offline-lab] ${world.name} tile ${x},${y} action=${result.reason} -> fg=${tile.fg} bg=${tile.bg}`,
  );
}

function transmutationItemInput(value) {
  const query = String(value ?? "").replace(/\|+$/u, "").trim();
  const item = query === "" ? null : findItem(query, itemLookup);
  if (item) return { item, query, suggestions: [] };
  return {
    item: null,
    query,
    suggestions: fuzzyItemSuggestions(query, transmutableClothingItems, 3),
  };
}

function transmutationResolutionMessage(label, resolution) {
  const suggestions = resolution.suggestions
    .map((item) => `${item.name} (ID ${item.id})`)
    .join(", ");
  return resolution.query === ""
    ? `Enter the ${label} item's exact name or ID.`
    : `No unique ${label} item matched "${resolution.query}".${
        suggestions ? ` Try ${suggestions}.` : ""
      }`;
}

function transmutationFailureMessage(reason, functional, appearance) {
  if (reason === "same-item") {
    return "Choose two different items.";
  }
  if (reason === "not-clothing") {
    return "Both selections must be wearable clothing items.";
  }
  if (reason === "slot-mismatch") {
    return `${functional?.name ?? "The functional item"} and ${appearance?.name ?? "the appearance item"} use different clothing slots.`;
  }
  if (reason === "not-transmutable") {
    return "The exact client marks at least one selected item as non-transmutable.";
  }
  if (reason === "item-not-in-backpack") {
    return "Both selected items must have a positive stack in the local backpack.";
  }
  if (reason === "client-unsafe") {
    return "At least one selected item cannot be represented safely by this client.";
  }
  if (reason === "transmutation-limit") {
    return "The permanent local transmutation limit has been reached; remove one first.";
  }
  return `The permanent local transmutation was ignored (${reason}).`;
}

function showTransmutaboothDialog(session, x, y, status = null) {
  const tile = session.world?.tileAt(x, y);
  if (!isTransmutaboothTile(tile)) return false;
  return sendLocalInteractiveDialog(
    session,
    buildTransmutaboothDialog(session.transmutationLinks, x, y, {
      itemLookup,
      itemNameForID: (itemID) =>
        itemLookup.byID.get(itemID)?.name ?? `item ${itemID}`,
      status,
    }),
    x,
    y,
  );
}

function handleTransmutaboothDialog(session, fields, context) {
  const tile = session.world?.tileAt(context.x, context.y);
  if (!isTransmutaboothTile(tile)) {
    sendTileUpdate(session, context.x, context.y);
    sendConsole(session, "`6That Transmutabooth is no longer there.``");
    return;
  }

  const button = cleanDialogButton(fields.buttonClicked);
  if (button === "") return;

  const removeSourceID = parseTransmutationRemoveButton(button);
  let result;
  let functional = null;
  let appearance = null;
  if (button === "transmutation_clear") {
    result = clearPermanentTransmutations(session.transmutationLinks, {
      itemLookup,
    });
  } else if (removeSourceID !== null) {
    functional = itemLookup.byID.get(removeSourceID) ?? null;
    appearance = itemLookup.byID.get(
      session.transmutationLinks.get(removeSourceID),
    ) ?? null;
    result = removePermanentTransmutation(
      session.transmutationLinks,
      removeSourceID,
      { itemLookup },
    );
  } else if (button === "transmutation_apply") {
    const functionalResolution = transmutationItemInput(
      fields.transmutation_source,
    );
    if (!functionalResolution.item) {
      const message = transmutationResolutionMessage(
        "functional",
        functionalResolution,
      );
      sendConsole(session, `\`6${safeVariantText(message, 220)}\`\``);
      showTransmutaboothDialog(session, context.x, context.y, {
        kind: "error",
        text: message,
      });
      return;
    }
    const appearanceResolution = transmutationItemInput(
      fields.transmutation_appearance,
    );
    if (!appearanceResolution.item) {
      const message = transmutationResolutionMessage(
        "appearance",
        appearanceResolution,
      );
      sendConsole(session, `\`6${safeVariantText(message, 220)}\`\``);
      showTransmutaboothDialog(session, context.x, context.y, {
        kind: "error",
        text: message,
      });
      return;
    }
    functional = functionalResolution.item;
    appearance = appearanceResolution.item;
    result = setPermanentTransmutation(
      session.transmutationLinks,
      functional.id,
      appearance.id,
      {
        inventory: session.inventory,
        itemLookup,
        isInventorySafeItem: isClientInventorySafeItem,
      },
    );
  } else {
    return;
  }

  if (!result.accepted) {
    const message = transmutationFailureMessage(
      result.reason,
      functional,
      appearance,
    );
    sendConsole(session, `\`6${safeVariantText(message, 220)}\`\``);
    showTransmutaboothDialog(session, context.x, context.y, {
      kind: "error",
      text: message,
    });
    return;
  }

  if (result.changed) {
    // Publish durable account-local state before acknowledging it to the
    // client. Creative inventory is deliberately neither consumed nor saved.
    session.transmutationLinks = session.store.saveTransmutationLinks(
      result.links,
    );
    sendTransmutationLinks(session);
    sendInventory(session.peer, session);
    sendPlayerAppearance(session);
    playFeedbackSound(session, "change_clothes.wav");
  }

  const message = result.reason === "transmutations-cleared"
    ? "Cleared every permanent local transmutation."
    : result.reason === "transmutations-already-empty"
      ? "There are no permanent local transmutations to clear."
      : result.reason === "transmutation-removed"
        ? `Removed ${functional?.name ?? "that item's"} permanent local transmutation.`
        : result.reason === "transmutation-not-found"
          ? "That permanent local transmutation was already absent."
          : result.reason === "transmutation-unchanged"
            ? `${functional?.name ?? "That item"} already looks like ${appearance?.name ?? "the selected item"}.`
            : `${functional?.name ?? "The functional item"} now looks like ${appearance?.name ?? "the selected appearance"} while keeping its local powers.`;
  sendConsole(session, `\`2${safeVariantText(message, 220)}\`\``);
  showTransmutaboothDialog(session, context.x, context.y, {
    kind: "success",
    text: message,
  });
}

function handleSpotlightDialog(session, fields, context) {
  const world = session.world;
  const tile = world?.tileAt(context.x, context.y);
  const tileIndex = world ? context.x + context.y * world.width : -1;
  const previousActiveIndex = activeSpotlightTileIndex(session);
  const active = previousActiveIndex === tileIndex;
  const result = applySpotlightDialogReturn(tile, fields, {
    active,
    localNetID: session.avatarNetID,
  });
  if (!result.accepted) {
    // A rejected return is non-mutating. Do not refresh discriminator 22:
    // its exact-client read path would clear a valid runtime target while the
    // authoritative session still has the Spotlight bit enabled.
    sendConsole(
      session,
      `\`6The Spotlight choice was ignored (${safeVariantText(result.reason, 64)}).\`\``,
    );
    return;
  }
  if (result.reason === "spotlight-cancelled") return;

  if (result.active) {
    if (
      Number.isInteger(previousActiveIndex) &&
      previousActiveIndex !== tileIndex
    ) {
      // The target is runtime-only inside each exact-client TileExtra. Re-send
      // the old record so discriminator 22's read path clears that tile before
      // the native dialog's new local selection becomes authoritative.
      session.spotlightTileIndex = null;
      sendTileUpdate(
        session,
        previousActiveIndex % world.width,
        Math.floor(previousActiveIndex / world.width),
      );
    }
    session.spotlightTileIndex = tileIndex;
  } else if (active) {
    session.spotlightTileIndex = null;
    // Off has no target field to serialize. The unchanged authoritative tile
    // record is the proven client-side clear mechanism for discriminator 22.
    sendTileUpdate(session, context.x, context.y);
  }
  if (result.changed) {
    sendPlayerAppearance(session);
    playFeedbackSound(session, "switch.wav");
  }
  sendConsole(
    session,
    result.active
      ? `\`2The local Spotlight now shines on ${safeVariantText(session.displayName, 24)}.\`\``
      : "`2The local Spotlight is off.``",
  );
}

function pendingLockAcceptance(session) {
  const invitation = session.lockInvitation;
  if (!invitation || !session.world) return null;
  const owner = [...sessions.values()].find(candidate => candidate.connectionID === invitation.ownerConnectionID);
  return stageLockInvitationAcceptance(session.world, invitation, owner, session, {
    confirmed: true, revision: publishedTileRevision(session.world, invitation.x, invitation.y), itemLookup,
  });
}

function handleLockAcceptance(session, fields) {
  const confirmed = session.lockInvitationConfirmation;
  session.lockInvitationConfirmation = null;
  if (!confirmed || confirmed !== session.lockInvitation) return;
  if (cleanDialogButton(fields.buttonClicked) !== "Yes") { session.lockInvitation = null; return; }
  const result = pendingLockAcceptance(session);
  if (!result?.accepted) { session.lockInvitation = null; sendConsole(session, "That lock invitation expired."); return; }
  // Publish access and feedback only after the durable world write succeeds.
  try { session.world = session.store.saveWorld(result.world); }
  catch (error) {
    console.error("[offline-lab] lock acceptance save failed", error);
    sendConsole(session, "Lock access could not be saved. Wrench yourself to try again."); return;
  }
  session.lockInvitation = null;
  sendTileUpdate(session, result.x, result.y);
  for (const observer of sessions.values()) {
    if (observer.inWorld && observer.worldName === session.worldName) sendPlayerAppearance(observer);
  }
  playFeedbackSound(session, "secret.wav");
  sendPacketToWorld(session.worldName, Variant.from("OnConsoleMessage",
    `${safeVariantText(session.displayName, 24)} was given access to a ${safeVariantText(itemLookup.byID.get(confirmed.itemID)?.name, 96)}.`));
}

function handleLockOwnerDialog(session, fields, context) {
  if (["Cancel", "Close"].includes(cleanDialogButton(fields.buttonClicked))) return;
  const world = session.world, tile = world.tileAt(context.x, context.y);
  if (context.lockSnapshot !== lockAccessSnapshot(tile) ||
      context.lockRevision !== publishedTileRevision(world, context.x, context.y)) {
    sendConsole(session, "That lock changed. Open its editor again."); return;
  }
  const removedIDs = [];
  for (const [key, value] of Object.entries(fields)) {
    if (!/^checkbox_\d+$/.test(key)) continue;
    const id = Number(key.slice(9));
    if (!tile.extra.accessIDs.includes(id) || !/^[01]\|*$/.test(value)) {
      sendConsole(session, "Invalid lock access selection."); return;
    }
    if (Number.parseInt(value, 10) === 0) removedIDs.push(id);
  }
  const removal = stageOwnerLockAccessRemoval(world, context.x, context.y, session.userID, removedIDs, {
    snapshot: context.lockSnapshot, itemLookup,
  });
  if (!removal.accepted) { sendConsole(session, "Only the owner can change lock access."); return; }
  const result = stageInteractiveDialogReturn(removal.world ?? world, fields, { playerUserID: session.userID, itemLookup });
  if (!result.accepted) { sendConsole(session, `The lock edit was ignored (${result.reason}).`); return; }
  if (result.changed || removal.changed) {
    try { session.world = session.store.saveWorld(result.world); }
    catch (error) {
      console.error("[offline-lab] lock edit save failed", error);
      sendConsole(session, "Lock changes could not be saved. Open the editor to try again."); return;
    }
  }
  sendTileUpdate(session, result.x, result.y);
  sendTileUpdates(session, result.affectedTileIndices);
  if (result.lockedTileIndices) sendAreaLockVisualization(session, result.x, result.y, tile.fg, result.lockedTileIndices);
  for (const userID of removal.removedUserIDs ?? []) {
    const target = [...sessions.values()].find(candidate => candidate.loggedIn && candidate.userID === userID);
    if (target) {
      const message = `${safeVariantText(session.displayName, 24)} removed your lock access in ${world.name}.`;
      target.peer.send(Variant.from("OnTalkBubble", target.avatarNetID, message, 0, 0));
      sendConsole(target, message);
      playFeedbackSound(target, "dialog_cancel.wav");
    }
    sendPacketToWorld(world.name, Variant.from("OnConsoleMessage", `${safeVariantText(localPlayerDisplayName(userID), 24)} was removed from a lock.`));
  }
  if (fields.playerNetID === undefined || fields.playerNetID === "-1") return;
  const targetID = parseWrenchNetID(fields.playerNetID);
  const target = [...sessions.values()].find(candidate => candidate.avatarNetID === targetID && candidate.inWorld && candidate.worldName === world.name);
  const plan = planLockInvitation(session.world, context.x, context.y, session, target, {
    revision: publishedTileRevision(session.world, context.x, context.y),
  });
  if (!plan.accepted) { sendConsole(session, `Access invitation unavailable (${plan.reason}).`); return; }
  target.lockInvitation = plan.invitation;
  target.lockInvitationConfirmation = null;
  const message = `${safeVariantText(session.displayName, 24)} offered you lock access. Wrench yourself to accept it.`;
  target.peer.send(Variant.from("OnTalkBubble", target.avatarNetID, message, 0, 0));
  sendConsole(target, message);
  playFeedbackSound(target, "secret.wav");
  sendConsole(session, "Lock access invitation sent.");
}

function handlePresetWorldClaim(session, context) {
  if (!canSessionReachTile(session, context.x, context.y)) {
    sendConsole(session, "That preset lock is out of reach.");
    return;
  }
  if (context.lockRevision !== publishedTileRevision(session.world, context.x, context.y)) {
    sendConsole(session, "That lock changed. Open it again.");
    return;
  }
  const result = stagePresetWorldClaim(
    session.world,
    context.x,
    context.y,
    session.userID,
    { snapshot: context.presetLockSnapshot },
  );
  if (!result.accepted) {
    sendConsole(session, `This preset could not be claimed (${result.reason}).`);
    return;
  }
  try {
    session.world = session.store.saveWorld(result.world);
  } catch (error) {
    console.error("[offline-lab] preset ownership save failed", error);
    sendConsole(session, "Preset ownership could not be saved. Wrench the lock to try again.");
    return;
  }
  sendTileUpdate(session, result.x, result.y);
  for (const observer of sessions.values()) {
    if (observer.inWorld && observer.worldName === session.worldName) sendPlayerAppearance(observer);
  }
  playFeedbackSound(session, "secret.wav");
  sendPacketToWorld(session.worldName, Variant.from(
    "OnConsoleMessage",
    `${safeVariantText(session.displayName, 24)} took local ownership of ${safeVariantText(session.worldName, 24)}.`,
  ));
}

function handleGameDialog(session, fields, context) {
  const tile = session.world.tileAt(context.x, context.y);
  if (!canSessionReachTile(session, context.x, context.y) || context.gameSnapshot !== gameObjectSnapshot(tile)) {
    sendConsole(session, 'That game object changed or is out of reach. Open it again.');
    return;
  }
  const button = cleanDialogButton(fields.buttonClicked);
  if (fields.dialog_name === 'game_tile_edit') {
    if (['Cancel', 'Close'].includes(button)) return;
    const afterWorld = cloneWorldAfterImage(session.world);
    const result = applyGameTileDialog(afterWorld, context.x, context.y, fields, { playerUserID: session.userID });
    if (!result.accepted) { sendConsole(session, `Game team unchanged (${result.reason}).`); return; }
    if (result.changed) session.world = session.store.saveWorld(afterWorld);
    sendTileUpdate(session, context.x, context.y);
    sendConsole(session, `Game object assigned to ${gameTeamName(result.team)}.`);
    return;
  }
  const active = activeGameWorlds.get(session.worldName);
  if (active?.match?.status === 'running') {
    if (button !== 'Stop Game') return;
    if (!isLocallyOwnedWorld(session.world, session.userID)) { sendConsole(session, 'Only the World Lock owner can stop this game.'); return; }
    const stopped = stopGameWorld(session.world, active);
    if (!stopped.accepted) { sendConsole(session, `The game could not stop (${stopped.reason}).`); return; }
    publishGameTransition(session, stopped);
    sendConsole(session, 'Game stopped. Game Blocks and flags were restored.');
    return;
  }
  if (['Cancel', 'Close'].includes(button)) return;
  const afterWorld = cloneWorldAfterImage(session.world);
  const applied = applyGameGeneratorDialog(afterWorld, context.x, context.y, fields, { playerUserID: session.userID });
  if (!applied.accepted) { sendConsole(session, `Game rules unchanged (${applied.reason}).`); return; }
  if (applied.changed) session.world = session.store.saveWorld(afterWorld);
  sendTileUpdate(session, context.x, context.y);
  if (applied.action !== 'start') { sendConsole(session, 'Game rules saved.'); return; }
  const lock = worldLockTile(session.world)?.tile;
  const ownerUserID = lock?.extra?.ownerUserID;
  const started = startGameWorld(session.world, applied.generator.rules, gamePlayersInWorld(session.world), ownerUserID, Date.now());
  if (!started.accepted) { sendConsole(session, `The game could not start (${started.reason}).`); return; }
  const published = publishGameTransition(session, started, { forceSave: true });
  sendPacketToWorld(session.worldName, Variant.from('OnConsoleMessage', `\`2${safeVariantText(applied.generator.name, 80)} has started!\`\``));
  for (const participant of published.state.match.players) {
    const player = [...sessions.values()].find(candidate => candidate.inWorld && candidate.worldName === session.worldName && candidate.userID === participant.userID);
    if (!player) continue;
    const team = gameTeamName(participant.team);
    player.peer.send(Variant.from({ netID: player.avatarNetID }, 'OnTalkBubble', player.avatarNetID, `You are on ${team}!`, 0, 0));
    playFeedbackSound(player, 'race_start.wav');
  }
  for (const userID of published.excludedUserIDs ?? []) {
    const player = [...sessions.values()].find(candidate => candidate.inWorld && candidate.worldName === session.worldName && candidate.userID === userID);
    if (player) sendConsole(player, 'You were not selected for this game.');
  }
}

function handleInteractiveDialog(session, fields) {
  const context = session.interactiveDialogContext;
  session.interactiveDialogContext = null;
  if (
    !context ||
    context.worldName !== session.worldName ||
    context.dialogName !== fields.dialog_name ||
    context.x !== dialogCoordinate(fields.tilex) ||
    context.y !== dialogCoordinate(fields.tiley)
  ) {
    sendConsole(session, "`6That local editor expired after a world or tile change.``");
    return;
  }
  if (GAME_DIALOG_NAMES.has(fields.dialog_name)) {
    handleGameDialog(session, fields, context);
    return;
  }
  let portraitSubject = null;
  if (fields.dialog_name === 'camera_edit') {
    const button = cleanDialogButton(fields.buttonClicked);
    if (['Cancel','Close'].includes(button)) return;
    const tile = session.world.tileAt(context.x,context.y);
    if (!canSessionReachTile(session,context.x,context.y) || !mayReadCamera(session.world,tile,session.userID) ||
        context.cameraSnapshot !== cameraSettingsSnapshot(tile)) {
      sendConsole(session,'That camera changed, is out of reach, or needs lock access. Open it again.'); return;
    }
    let page = context.cameraPage;
    if (['camera_refresh','camera_newer','camera_older'].includes(button)) {
      page = button === 'camera_refresh' ? 0 : Math.max(0,page + (button === 'camera_older' ? 1 : -1));
    } else {
      const afterWorld = cloneWorldAfterImage(session.world);
      const result = applyCameraSettings(afterWorld,context.x,context.y,fields,{playerUserID:session.userID});
      if (!result.accepted) { sendConsole(session,'Invalid camera settings. Open the camera again.'); return; }
      if (result.changed) session.world = session.store.saveWorld(afterWorld);
      sendConsole(session,'Camera settings saved.');
    }
    page = Math.min(page, Math.max(0, Math.ceil(session.world.tileAt(context.x,context.y).extra.entries.length / CAMERA_PAGE_SIZE) - 1));
    sendLocalInteractiveDialog(session,buildCameraDialog(session.world,context.x,context.y,{playerUserID:session.userID,itemLookup,page}),context.x,context.y);
    if (session.interactiveDialogContext) session.interactiveDialogContext.cameraPage = page;
    return;
  }
  if (fields.dialog_name === 'vip_edit') {
    if (['Cancel','Close'].includes(cleanDialogButton(fields.buttonClicked))) return;
    if (!canSessionReachTile(session,context.x,context.y) || context.vipSnapshot !== vipEntranceSnapshot(session.world.tileAt(context.x,context.y))) {
      sendConsole(session,'That VIP Entrance changed or is out of reach. Open it again.');return;
    }
    const targetNetID=parseWrenchNetID(fields.playerNetID);
    const target=targetNetID ? [...sessions.values()].find(p=>p.inWorld&&p.worldName===session.worldName&&p.avatarNetID===targetNetID&&context.vipSubjects?.get(targetNetID)===p.connectionID) : null;
    const accountName=String(fields.vip_name??'').replace(/\|+$/,'').trim().toLowerCase();
    const identity=cleanDialogButton(fields.buttonClicked)==='vip_add' ? localIdentities.load().identities.find(p=>p.key===accountName) : null;
    const afterWorld=cloneWorldAfterImage(session.world);
    const result=applyVIPEntranceSettings(afterWorld,context.x,context.y,fields,{playerUserID:session.userID,targetUserID:target?.userID??identity?.userID??null});
    if(result.changed)session.world=session.store.saveWorld(afterWorld);
    sendConsole(session,vipEntranceMessage(result.reason));
    if(result.accepted){sendTileUpdate(session,context.x,context.y);sendLocalInteractiveDialog(session,buildVIPEntranceDialog(session.world,context.x,context.y,{playerUserID:session.userID,nameForUser:localPlayerDisplayName}),context.x,context.y);}
    return;
  }
  if (['portrait_edit','portrait_expression'].includes(fields.dialog_name)) {
    const button = cleanDialogButton(fields.buttonClicked);
    if (['Cancel','Close'].includes(button)) return;
    if (!canSessionReachTile(session,context.x,context.y) || context.portraitSnapshot !== portraitSnapshot(session.world.tileAt(context.x,context.y))) {
      sendConsole(session,'That portrait changed or is out of reach. Open it again.');return;
    }
    if (fields.dialog_name === 'portrait_edit' && button === 'expressions') {
      const tile = session.world.tileAt(context.x,context.y);
      if (tile.extra?.expression && tileEditPermission(session.world,tile,{playerUserID:session.userID}).accepted) {
        sendLocalInteractiveDialog(session,buildPortraitExpressionDialog(session.world,context.x,context.y,fields.portrait_title),context.x,context.y);
      }
      return;
    }
    const netID = button === 'paint_self' ? session.avatarNetID : parseWrenchNetID(fields.playerNetID);
    portraitSubject = [...sessions.values()].find(p => p.inWorld && p.worldName === session.worldName && p.avatarNetID === netID && context.portraitSubjects?.get(netID) === p.connectionID);
  }
  if (fields.dialog_name === "xenonite_edit" && cleanDialogButton(fields.buttonClicked) !== "Update") return;
  if (["phone_booth_edit", "phone_booth_swap"].includes(fields.dialog_name)) {
    if (!["phone_booth_clear", "phone_booth_confirm_swap"].includes(cleanDialogButton(fields.buttonClicked))) return;
    if (context.boothSnapshot !== phoneBoothSnapshot(session.world.tileAt(context.x, context.y))) {
      sendConsole(session, "That Phone Booth changed. Open it again."); return;
    }
  }
  if (fields.dialog_name === "display_shelf_edit") {
    if (["Cancel", "Close", "Okay", "OK"].includes(cleanDialogButton(fields.buttonClicked))) return;
    if (context.shelfSnapshot !== displayShelfSnapshot(session.world.tileAt(context.x, context.y))) {
      sendConsole(session, "That shelf changed. Open it again.");
      return;
    }
  }
  if (fields.dialog_name === "vending_edit" && cleanDialogButton(fields.buttonClicked) === "upgradedigital") {
    const upgrade = requestVendingUpgrade(session.world, fields, context, { playerUserID: session.userID, playerGems: session.gems, playerX: session.x, playerY: session.y });
    if (!upgrade.accepted) { sendConsole(session, vendingUpgradeMessage(upgrade.reason) ?? vendingMessage(upgrade.reason)); return; }
    sendLocalInteractiveDialog(session, upgrade.dialog, context.x, context.y);
    return;
  }
  if (fields.dialog_name === "vending_upgrade" && ["Cancel", "Close"].includes(cleanDialogButton(fields.buttonClicked))) return;
  if (fields.dialog_name === "vending_buy") {
    const quoted = quoteVendingPurchase(session.world, fields, context, {
      inventory: session.inventory, itemLookup, maximumInventoryEntries: MAX_INVENTORY_ENTRIES,
      playerX: session.x, playerY: session.y,
    });
    if (quoted.cancelled) return;
    if (!quoted.accepted) { sendConsole(session, vendingPurchaseMessage(quoted.reason)); return; }
    sendLocalInteractiveDialog(session, quoted.dialog, context.x, context.y);
    session.interactiveDialogContext.vendingQuote = quoted.quote;
    return;
  }
  if (fields.dialog_name === "vending_purchase" && ["Cancel", "Close"].includes(cleanDialogButton(fields.buttonClicked))) return;
  if (fields.dialog_name === "vending_edit") {
    if (["Cancel", "Close"].includes(cleanDialogButton(fields.buttonClicked))) return;
    if (context.vendingSnapshot !== vendingSnapshot(session.world.tileAt(context.x, context.y))) {
      sendConsole(session, "That vending machine changed. Open it again.");
      return;
    }
  }
  if (fields.dialog_name === "password_reply") {
    const reply = validatePasswordDoorReply(session.world, fields, context, { playerX: session.x, playerY: session.y });
    if (reply.cancelled) return;
    const result = reply.accepted ? resolveDoorActivation(session.world, reply.x, reply.y,
      name => session.store.loadWorld(name), { playerUserID: session.userID, password: reply.password }) : { kind: "ignored", reason: reply.reason };
    if (["teleport", "exit"].includes(result.kind)) session.peer.send(Variant.from({ netID: session.avatarNetID }, "OnTalkBubble", session.avatarNetID, "The door opens!", 0, 0));
    applyDoorActivationResult(session, result);
    return;
  }
  if (fields.dialog_name === 'howler_edit') {
    if (!['','OK'].includes(cleanDialogButton(fields.buttonClicked))) return;
    if (!canSessionReachTile(session,context.x,context.y) || context.howlerSnapshot !== howlerSnapshot(session.world.tileAt(context.x,context.y))) {
      sendConsole(session,'That Howler changed or is out of reach. Open its editor again.');return;
    }
    const afterWorld=cloneWorldAfterImage(session.world);
    const result=applyHowlerSettings(afterWorld,context.x,context.y,fields,session.userID);
    if (!result.accepted) { sendConsole(session,result.reason);return; }
    if (result.changed) session.world=session.store.saveWorld(afterWorld);
    sendTileUpdate(session,context.x,context.y);
    sendConsole(session,'Howler settings saved.');return;
  }
  if (fields.dialog_name === 'silkworm_edit') {
    if (!['','OK'].includes(cleanDialogButton(fields.buttonClicked))) return;
    if(context.silkwormSnapshot!==silkwormSnapshot(session.world.tileAt(context.x,context.y))) {
      sendConsole(session,'That pet changed. Open its editor again.');return;
    }
  }
  if (MECHANICAL_DIALOG_NAMES.has(fields.dialog_name)) {
    if (!["", "OK"].includes(cleanDialogButton(fields.buttonClicked))) return;
    if (context.mechanicalSnapshot !== mechanicalSnapshot(session.world.tileAt(context.x, context.y))) {
      sendConsole(session, "That object changed. Open its editor again.");
      return;
    }
  }
  if (["door_edit", "sign_edit", "path_marker_edit"].includes(fields.dialog_name)) {
    if (["Cancel", "Close"].includes(cleanDialogButton(fields.buttonClicked))) return;
    const tile = session.world.tileAt(context.x, context.y);
    if (context.textTileSnapshot !== JSON.stringify({ fg: tile?.fg, extra: tile?.extra })) {
      sendConsole(session, "That tile changed. Open its editor again.");
      return;
    }
  }
  if (fields.dialog_name === "displayblock_edit") {
    if (fields.buttonClicked !== "Pick it up") return;
    if (context.displaySnapshot !== JSON.stringify(session.world.tileAt(context.x, context.y)?.extra)) {
      sendConsole(session, "That displayed item changed. Open the block again.");
      return;
    }
  }
  if (fields.dialog_name === TRANSMUTABOOTH_DIALOG_NAME) {
    handleTransmutaboothDialog(session, fields, context);
    return;
  }
  if (fields.dialog_name === "lock_view" && cleanDialogButton(fields.buttonClicked) === "claim_preset_world") {
    handlePresetWorldClaim(session, context);
    return;
  }
  if (fields.dialog_name === "lock_view" && fields.buttonClicked !== "lock_remove_access") return;
  if (fields.dialog_name === "lock_edit") return handleLockOwnerDialog(session, fields, context);
  if (["mannequin_edit", "mannequin_put"].includes(fields.dialog_name)) {
    if (["Cancel", "Close", "No"].includes(fields.buttonClicked)) return;
    if (context.mannequinSnapshot !== JSON.stringify(session.world.tileAt(context.x, context.y)?.extra) ||
        (fields.dialog_name === "mannequin_put" && (!/^\d{1,5}\|*$/.test(fields.put ?? "") || context.mannequinPutItemID !== Number.parseInt(fields.put, 10)))) {
      sendConsole(session, "That mannequin selection expired. Open it again.");
      return;
    }
    if (fields.dialog_name === "mannequin_put") fields = { ...fields, put: String(context.mannequinPutItemID) };
  }
  if (fields.dialog_name === SPOTLIGHT_DIALOG_NAME) {
    handleSpotlightDialog(session, fields, context);
    return;
  }
  if (["storage_edit", "storage_quantity"].includes(fields.dialog_name)) {
    if (context.storageSelection) {
      const bound = bindStorageQuantitySubmission(session.world.tileAt(context.x, context.y), fields, context.storageSelection);
      if (bound.cancelled) return;
      if (!bound.accepted) {
        sendConsole(session, `\`6The storage selection expired (${bound.reason}). Open the box again.\`\``);
        return;
      }
      fields = bound.fields;
    } else if (Object.hasOwn(fields, "storage_pick") || /^storage_stack_/.test(fields.buttonClicked ?? "")) {
      const selected = selectStorageDialogItem(session.world, fields, context.storageSnapshot, { playerUserID: session.userID,
        inventory: session.inventory, playerClothing: session.clothing,
        itemLookup, isInventorySafeItem: isClientInventorySafeItem,
        maximumInventoryEntries: MAX_INVENTORY_ENTRIES,
      });
      if (!selected.accepted) {
        sendConsole(session, `\`6That storage selection was ignored (${selected.reason}).\`\``);
        return;
      }
      sendLocalInteractiveDialog(session, selected.dialog, context.x, context.y, selected.selection);
      return;
    }
  }
  const result = stageInteractiveDialogReturn(session.world, fields, { playerUserID: session.userID,
    playerDisplayName: session.displayName,
    inventory: session.inventory,
    itemLookup,
    isInventorySafeItem: isClientInventorySafeItem,
    maximumInventoryEntries: MAX_INVENTORY_ENTRIES,
    playerClothing: session.clothing,
    playerX: session.x,
    playerY: session.y,
    requireStanding: ["phone_booth_swap", "vending_edit"].includes(fields.dialog_name),
    portraitSubject,
    vendingQuote: context.vendingQuote,
    vendingUpgradeContext: context,
    playerGems: session.gems,
    protectedItemIDs: new Set([18, 32]),
  });
  if (!result.accepted) {
    if (["phone_booth_edit", "phone_booth_swap"].includes(fields.dialog_name)) {
      sendConsole(session, phoneBoothMessage(result.reason)); return;
    }
    if (fields.dialog_name === "display_shelf_edit") {
      sendConsole(session, displayShelfMessage(result.reason));
      return;
    }
    if (fields.dialog_name === "vending_upgrade") {
      sendConsole(session, vendingUpgradeMessage(result.reason) ?? vendingMessage(result.reason));
      return;
    }
    if (fields.dialog_name === "vending_purchase") {
      sendConsole(session, vendingPurchaseMessage(result.reason));
      return;
    }
    if (fields.dialog_name === "vending_edit") {
      sendConsole(session, vendingMessage(result.reason));
      return;
    }
    if (Number.isInteger(result.x) && Number.isInteger(result.y)) {
      sendTileUpdate(session, result.x, result.y);
    }
    if (result.reason === "tile-edit-access-required") {
      sendConsole(session, "You need lock access to edit this tile.");
      return;
    }
    if (['portrait_edit','portrait_expression'].includes(fields.dialog_name)) {
      sendConsole(session,result.reason === 'not-enough-portrait-paint' ? 'Not enough paint. Painting costs 2 of every color; erasing costs 4 Varnish.' : `Portrait unchanged: ${result.reason}.`);return;
    }
    if (fields.dialog_name === "displayblock_edit") {
      sendConsole(session, displayBlockMessage(result.reason));
      return;
    }
    if (["mannequin_edit", "mannequin_put"].includes(fields.dialog_name)) {
      sendConsole(session, mannequinTransferMessage(result.reason));
      return;
    }
    session.peer.send(
      Variant.from(
        "OnConsoleMessage",
        `\`6The local edit was ignored (${result.reason}).\`\``,
      ),
    );
    return;
  }
  if (fields.dialog_name === 'vending_purchase' && result.changed) recordCameraEvent(result.world, 'purchase', session, {itemID:result.itemID,count:result.quantity,cost:result.cost});
  const inventoryOrClothingChanged = result.inventoryChanged || result.clothingChanged;
  const playerChanged = inventoryOrClothingChanged || result.gemsChanged;
  const gems = result.gemsChanged ? result.gems : session.gems;
  if (result.changed && playerChanged) {
    const committed = session.store.saveWorldAndPlayerState(result.world, {
      inventory: result.inventory,
      clothing: result.playerClothing,
      controls: session.controls,
      respawn: session.respawn,
      profile: session.profile,
      gems,
    });
    session.world = committed.world;
  } else {
    if (result.changed) session.world = session.store.saveWorld(result.world);
    if (playerChanged) session.store.savePlayerState(
      result.inventory, result.playerClothing, session.controls, session.respawn, session.profile, gems,
    );
  }
  if (inventoryOrClothingChanged) {
    session.inventory = result.inventory;
    session.clothing = result.playerClothing;
  }
  if (inventoryOrClothingChanged) {
    sendInventory(session.peer, session);
  }
  if (result.gemsChanged) {
    session.gems = gems;
    session.peer.send(gemBalancePacket(gems, session.controls));
  }
  sendTileUpdate(session, result.x, result.y);
  sendTileUpdates(session, result.affectedTileIndices);
  if (result.reason === "lock-access-removed") {
    refreshPlayerTitles(session);
    sendConsole(session, "Removed your access from this lock.");
  }
  if (['portrait_edit','portrait_expression'].includes(fields.dialog_name)) sendConsole(session,
    result.reason === 'portrait-painted' ? 'Portrait painted. Two buckets of each color were used.' : result.reason === 'portrait-erased' ? 'Portrait erased. Four buckets of Varnish were used.' : 'Portrait updated.');
  if (fields.dialog_name === "xenonite_edit" && result.changed) {
    sendPacketToWorld(session.worldName, Variant.from("OnConsoleMessage", "The Xenonite Crystal has shifted..."));
  }
  if (
    fields.dialog_name === "lock_edit" &&
    Array.isArray(result.lockedTileIndices)
  ) {
    const tile = session.world.tileAt(result.x, result.y);
    sendAreaLockVisualization(
      session,
      result.x,
      result.y,
      tile?.fg,
      result.lockedTileIndices,
    );
  }
  if (fields.dialog_name === "vending_edit") {
    sendConsole(session, vendingMessage(result.reason));
    if (result.changed && result.reason === "vending-price-updated") {
      const extra = session.world.tileAt(result.x, result.y).extra;
      const price = extra.price === 0 ? "Sales disabled." : extra.price < 0 ? `${-extra.price} items per World Lock.` : `${extra.price} World Locks per item.`;
      sendPacketToWorld(session.worldName, Variant.from({ netID: session.avatarNetID }, "OnTalkBubble", session.avatarNetID,
        `${safeVariantText(itemLookup.byID.get(extra.itemID)?.name ?? "Item", 96)}: ${price}`, 0, 0));
      playFeedbackSound(session, "terraform.wav");
      sendPacketToWorld(session.worldName, encodeParticleEffectPacket(44, result.x * 32 + 16, result.y * 32 + 16));
    }
    if (result.reason === "vending-deposited") {
      const tile = session.world.tileAt(result.x, result.y);
      sendLocalInteractiveDialog(session, buildVendingDialog(tile, result.x, result.y,
        itemLookup.byID.get(tile.fg)?.name, itemLookup.byID.get(tile.extra.itemID)?.name,
        { playerUserID: session.userID, world: session.world, inventory: session.inventory }), result.x, result.y);
    }
  }
  if (["phone_booth_edit", "phone_booth_swap"].includes(fields.dialog_name)) sendConsole(session, phoneBoothMessage(result.reason));
  if (fields.dialog_name === "display_shelf_edit") sendConsole(session, displayShelfMessage(result.reason));
  if (fields.dialog_name === "vending_upgrade" && result.changed) {
    sendConsole(session, vendingUpgradeMessage(result.reason));
    sendPacketToWorld(session.worldName, encodeParticleEffectPacket(44, result.x * 32 + 16, result.y * 32 + 16));
  }
  if (fields.dialog_name === "vending_purchase" && result.changed) {
    sendConsole(session, `Bought ${result.quantity} ${safeVariantText(itemLookup.byID.get(result.itemID)?.name ?? "items", 96)} for ${result.cost} World Locks.`);
    playFeedbackSound(session, "cash_register.wav");
    sendPacketToWorld(session.worldName, encodeItemRecoveryEffect(result.itemID, result.x * 32 + 16, result.y * 32 + 16, session.avatarNetID));
  }
  if (["mannequin_edit", "mannequin_put"].includes(fields.dialog_name) && result.inventoryChanged) {
    playFeedbackSound(session, "change_clothes.wav");
    sendConsole(session, fields.dialog_name === "mannequin_put" ? "Clothing put on the mannequin. Any replaced item was returned to your backpack." : "Clothing returned to your backpack.");
  }
  if (fields.dialog_name === "displayblock_edit" && result.inventoryChanged) {
    sendPacketToWorld(session.worldName, encodeItemRecoveryEffect(result.transferredItemID, result.x * 32 + 16, result.y * 32 + 16, session.avatarNetID));
    sendConsole(session, displayBlockMessage(result.reason));
  }
  if (result.clothingChanged) {
    sendPlayerAppearance(session);
    if (fields.dialog_name === "phone_booth_swap") {
      playFeedbackSound(session, "change_clothes.wav");
      sendPacketToWorld(session.worldName, encodePhoneBoothSmokePacket(session.x + 16, session.y + 16));
    } else if (fields.dialog_name === "storage_edit") {
      sendConsole(session, "`2The deposited item's last copy was unequipped.``");
    }
  }
  if (
    fields.dialog_name === "storage_edit" &&
    result.reason !== "storage-closed"
  ) {
    const tile = session.world.tileAt(result.x, result.y);
    if (isStorageTile(tile)) {
      sendLocalInteractiveDialog(
        session,
        buildStorageDialog(
          tile,
          result.x,
          result.y,
          itemLookup.byID.get(tile.fg)?.name ?? "Storage Box",
          (itemID) => itemLookup.byID.get(itemID)?.name ?? "unknown item",
        ),
        result.x,
        result.y,
      );
    }
  }
  console.log(
    `[offline-lab] ${session.worldName} dialog=${fields.dialog_name} tile=${result.x},${result.y} changed=${result.changed}`,
  );
}

function cleanDialogButton(value) {
  return typeof value === "string" ? value.replace(/\|+$/, "") : "";
}

function handleCreativeItemBrowserDialog(session, fields) {
  const button = cleanDialogButton(fields.buttonClicked);
  if (button === "open_sandbox_controls") {
    session.peer.send(
      Variant.from(
        "OnDialogRequest",
        buildCreativeControlsDialog(session.controls, session.world.weatherID),
      ),
    );
    return;
  }
  const selectedItemID = parseSearchableItemButton(button);
  if (selectedItemID !== null) {
    const item = itemLookup.byID.get(selectedItemID);
    let status;
    if (!isClientInventorySafeItem(item)) {
      sendConsole(session, "`6That record is not supported in the offline backpack.``");
      status = {
        kind: "error",
        text: "That item is not supported in the offline backpack.",
      };
    } else {
      const granted = grantCreativeStack(session, item);
      if (granted.accepted) {
        status = {
          kind: "success",
          text: `Backpack stack set to ${granted.amount}: ${item.name} (ID ${item.id}).`,
        };
      } else {
        const explanation = granted.reason === "inventory-full"
          ? `Creative inventory is full (${MAX_INVENTORY_ENTRIES} distinct items).`
          : "That item could not be added safely.";
        sendConsole(session, `\`4${safeVariantText(explanation, 160)}\`\``);
        status = { kind: "error", text: explanation };
      }
    }
    showCreativeItemBrowser(session, {
      ...session.itemBrowser,
      status,
    });
    return;
  }

  const query = safeVariantText(
    String(fields.creative_item_query ?? session.itemBrowser?.query ?? "")
      .replace(/\|+$/, ""),
    40,
  );
  if (button === "items_search") {
    showCreativeItemBrowser(session, { query, page: 0 });
  } else if (button === "items_go_page") {
    const results = alphabeticalFuzzyItems(query, safeCreativeItems);
    const totalPages = Math.max(1, Math.ceil(results.length / 10));
    const page = parseCreativeItemPage(fields.creative_item_page, totalPages);
    showCreativeItemBrowser(session, {
      query,
      page: page ?? session.itemBrowser?.page ?? 0,
      ...(page === null
        ? {
            status: {
              kind: "error",
              text: `Enter a page from 1 to ${totalPages}.`,
            },
          }
        : {}),
    });
  } else if (button === "items_previous") {
    showCreativeItemBrowser(session, {
      query: session.itemBrowser?.query ?? query,
      page: (session.itemBrowser?.page ?? 0) - 1,
    });
  } else if (button === "items_first") {
    showCreativeItemBrowser(session, {
      query: session.itemBrowser?.query ?? query,
      page: 0,
    });
  } else if (button === "items_next") {
    showCreativeItemBrowser(session, {
      query: session.itemBrowser?.query ?? query,
      page: (session.itemBrowser?.page ?? 0) + 1,
    });
  } else if (button === "items_last") {
    const activeQuery = session.itemBrowser?.query ?? query;
    const totalPages = Math.max(1, Math.ceil(alphabeticalFuzzyItems(activeQuery, safeCreativeItems).length / 10));
    showCreativeItemBrowser(session, {
      query: activeQuery,
      page: totalPages - 1,
    });
  }
}

function handleSandboxControlsDialog(session, fields) {
  const buttonClicked = cleanDialogButton(fields.buttonClicked);
  if (buttonClicked === "Cancel" || !buttonClicked) return;
  if (buttonClicked === "open_creative_items") {
    showCreativeItemBrowser(session, session.itemBrowser);
    return;
  }
  if (buttonClicked === "repair_main_door") {
    repairMainDoor(session);
    return;
  }
  if (buttonClicked === "open_sandbox_profile") {
    session.peer.send(
      Variant.from("OnDialogRequest", buildLocalProfileDialog(session.profile)),
    );
    return;
  }
  if (buttonClicked === "open_sandbox_help") {
    showSandboxHelp(session);
    return;
  }
  const result = applyCreativeControlsDialog(session.controls, {
    ...fields,
    buttonClicked,
  });
  if (!result.accepted) {
    sendConsole(session, "`6Those controls were invalid; no values changed.``");
    session.peer.send(
      Variant.from(
        "OnDialogRequest",
        buildCreativeControlsDialog(session.controls, session.world.weatherID),
      ),
    );
    return;
  }

  session.controls = result.controls;
  const weather = setWorldWeather(session.world, result.weatherID);
  saveSessionAndWorld(session);
  session.peer.send(gemBalancePacket(session.gems, session.controls));
  sendTileUpdates(session, weather.changedTileIndices);
  sendWorldWeather(session);
  sendPlayerAppearance(session);
  sendCameraZoom(session);
  sendConsole(
    session,
    "`2Sandbox controls saved and applied.``",
  );
}

function persistLocalProfile(session, profile) {
  session.store.savePlayerState(
    session.inventory,
    session.clothing,
    session.controls,
    session.respawn,
    profile,
    undefined,
    undefined,
    // A creative level override has no known earned XP balance. Name/skin
    // changes preserve it; changing the level explicitly clears that balance.
    profile.level === session.profile.level ? undefined : null,
  );
  const nameChanged = session.displayName !== profile.displayName;
  session.profile = profile;
  session.displayName = profile.displayName;
  return { nameChanged };
}

function acknowledgeLocalProfile(session, { nameChanged = false } = {}) {
  if (nameChanged) {
    session.peer.send(Variant.from("SetHasGrowID", 1, session.identityName, ""));
  }
  if (session.inWorld) sendPlayerAppearance(session);
}

function playerTitlePresentation(session, { world = session.world } = {}) {
  const titles = effectiveTitlePreferences(session.titles, session.temporaryEffects);
  return {
    name: titledPlayerName(session.profile, titles, { world, playerUserID: session.userID }),
    country: titledCountryState(session.countryCode, titles),
  };
}

function refreshPlayerTitles(session, { force = false } = {}) {
  if (!session.inWorld) return;
  const state = playerTitlePresentation(session);
  if (!force && state.name === session.lastTitlePresentation?.name && state.country === session.lastTitlePresentation?.country) return;
  sendPacketToWorld(session.worldName, Variant.from({ netID: session.avatarNetID }, "OnNameChanged", state.name));
  sendPacketToWorld(session.worldName, Variant.from({ netID: session.avatarNetID }, "OnCountryState", state.country));
  session.lastTitlePresentation = state;
}

function showPlayerTitles(session) {
  const active = pruneTemporaryEffects(session.temporaryEffects).effects;
  session.peer.send(Variant.from("OnDialogRequest", buildPlayerTitlesDialog(session.titles, {
    suppressed: active.has(TEMPORARY_POWER.DOCTOR_REPULSION),
  })));
}

function showPlayerInfo(session) {
  const savedPlayer = session.store.loadPlayerState();
  session.peer.send(Variant.from("OnDialogRequest", buildPlayerInfoDialog({
    activity: session.activity.snapshot(),
    accountCreatedAt: session.accountCreatedAt,
    profile: session.profile,
    inventory: session.inventory,
    clothing: session.clothing,
    titles: session.titles,
    temporaryEffects: session.temporaryEffects,
    effectiveTemporaryPowers: session.characterProfile?.temporaryPowers,
    gems: session.gems,
    firesExtinguished: savedPlayer.firesExtinguished,
    progression: savedPlayer.progression,
    worldName: session.worldName,
    itemLookup,
  })));
}

function handlePlayerInfoDialog(session, fields) {
  const button = cleanDialogButton(fields.buttonClicked);
  if (button === "info_refresh") showPlayerInfo(session);
  else if (button === "info_profile") session.peer.send(Variant.from("OnDialogRequest", buildLocalProfileDialog(session.profile)));
  else if (button === "info_titles") showPlayerTitles(session);
  else if (button === "info_dashboard") showSandboxPlayerDashboard(session, String(session.avatarNetID));
}

function handlePlayerTitlesDialog(session, fields) {
  const buttonClicked = cleanDialogButton(fields.buttonClicked);
  if (buttonClicked === "Cancel" || !buttonClicked) return;
  if (buttonClicked === "titles_profile") {
    session.peer.send(Variant.from("OnDialogRequest", buildLocalProfileDialog(session.profile)));
    return;
  }
  const result = applyPlayerTitlesDialog(session.titles, { ...fields, buttonClicked });
  if (!result.accepted) {
    sendConsole(session, "`6Invalid title selection; nothing changed.``");
    showPlayerTitles(session);
    return;
  }
  // Publish only after the complete selection is durably saved. Name decoration
  // must precede country state: the client derives the legendary icon from it.
  session.titles = session.store.saveTitlePreferences(result.titles);
  refreshPlayerTitles(session, { force: true });
  sendConsole(session, "`2Titles saved and applied.``");
  showPlayerTitles(session);
}

function handleSandboxProfileDialog(session, fields) {
  const buttonClicked = cleanDialogButton(fields.buttonClicked);
  if (buttonClicked === "Cancel" || !buttonClicked) return;
  if (buttonClicked === "profile_titles") {
    showPlayerTitles(session);
    return;
  }
  if (buttonClicked === "profile_info") {
    showPlayerInfo(session);
    return;
  }
  if (buttonClicked === "profile_back_controls") {
    session.peer.send(
      Variant.from(
        "OnDialogRequest",
        buildCreativeControlsDialog(session.controls, session.world.weatherID),
      ),
    );
    return;
  }
  const result = applyLocalProfileDialog(session.profile, {
    ...fields,
    buttonClicked,
  });
  if (!result.accepted) {
    sendConsole(
      session,
      "`6Profile not saved. Use a 2-24 character safe name, level 1-125, and a u32 RGBA color.``",
    );
    session.peer.send(
      Variant.from(
        "OnDialogRequest",
        buildLocalProfileDialog(session.profile, {
          kind: "error",
          text: "Nothing changed: one or more profile values were invalid.",
        }),
      ),
    );
    return;
  }

  // Publish the durable local save before any client-visible acknowledgement.
  const acknowledgement = persistLocalProfile(session, result.profile);
  acknowledgeLocalProfile(session, acknowledgement);
  sendConsole(
    session,
    "`2Local profile saved. Name and skin are applied now; level is included on each world entry.``",
  );
  session.peer.send(
    Variant.from(
      "OnDialogRequest",
      buildLocalProfileDialog(session.profile, {
        kind: "success",
        text: "Saved locally. Level is refreshed when entering a world.",
      }),
    ),
  );
}

function handleNativeSetSkin(session, fields) {
  const parsed = parseSetSkinAction(fields);
  if (!parsed.accepted) {
    sendConsole(session, "`6Ignored an invalid local skin-color value.``");
    return;
  }
  const profile = { ...session.profile, skinColor: parsed.color };
  const acknowledgement = persistLocalProfile(session, profile);
  acknowledgeLocalProfile(session, acknowledgement);
  sendConsole(session, "`2Skin color saved to the local sandbox profile.``");
}

function handleLockCurrencyDialog(session, fields) {
  const button = cleanDialogButton(fields.buttonClicked);
  const action = button === "compress_diamond_locks"
    ? LOCK_CURRENCY_ACTION.COMPRESS_DIAMOND_LOCKS
    : button === "shatter_diamond_lock"
      ? LOCK_CURRENCY_ACTION.SHATTER_DIAMOND_LOCK
      : null;
  if (!action) return;

  const now = Date.now();
  if (
    session.lastLockConversion?.action === action &&
    now - session.lastLockConversion.at < 750
  ) {
    return;
  }
  session.lastLockConversion = { action, at: now };
  const result = stageLockCurrency(session.inventory, action, {
    maximumEntries: MAX_INVENTORY_ENTRIES,
  });
  const message = lockConversionMessage(result);
  if (result.changed) {
    session.store.savePlayerState(result.inventory, session.clothing, session.controls, session.respawn, session.profile, session.gems);
    session.inventory = result.inventory;
    sendInventory(session.peer, session);
    playFeedbackSound(session, "use_lock.wav");
  }
  if (message) sendConsole(session, `\`2${safeVariantText(message, 160)}\`\``);
}

function handleWorldResetDialog(session, fields) {
  const context = session.worldResetContext;
  session.worldResetContext = null;
  if (cleanDialogButton(fields.buttonClicked) !== "confirm_reset_world") return;
  const name = session.world?.name;
  if (!name || !session.inWorld || context?.worldName !== name || fields.reset_world !== name) {
    sendConsole(session, "That reset confirmation expired. Open /resetworld again.");
    return;
  }
  const occupants = [...sessions.values()].filter(candidate => candidate.inWorld && candidate.worldName === name);
  const clearsRespawn = session.respawn?.worldName === name;
  session.store.resetWorld(name, {
    playerState: clearsRespawn
      ? {
          inventory: session.inventory,
          clothing: session.clothing,
          controls: session.controls,
          respawn: null,
          profile: session.profile,
          gems: session.gems,
        }
      : null,
  });
  if (clearsRespawn) session.respawn = null;
  clearCheckpointSelections(name);
  for (const key of worldBreakProgress.keys()) {
    if (key.startsWith(`${name}:`)) worldBreakProgress.delete(key);
  }
  publishedWorldTiles.delete(name);
  howlerWorlds.delete(name);
  steamWorlds.delete(name);
  obeliskWorlds.delete(name);
  for (const candidate of occupants) removeAvatarFromWorld(candidate);
  for (const candidate of occupants) candidate.inWorld = false;
  for (const candidate of occupants) enterWorld(candidate.peer, name);
  sendConsole(
    session,
    `\`2${name} was regenerated. The previous save is beside it as ${name}.json.pre-reset.json.\`\``,
  );
}

function handleCreativeDialog(session, fields) {
  if (["popup", "worn_clothes", "private_message"].includes(fields.dialog_name)) {
    handlePlayerInspection(session, fields);
    return;
  }
  if (fields.dialog_name === "local_inventory_favorites") {
    return;
  }
  if (fields.dialog_name === "acceptaccess") {
    handleLockAcceptance(session, fields);
  } else if (fields.dialog_name === "sandbox_player_dashboard") {
    handleSandboxPlayerDashboard(session, fields);
  } else if (fields.dialog_name === "sandbox_help") {
    handleSandboxHelp(session, fields);
  } else if (fields.dialog_name === "offline_feature_notice") {
    handleOfflineFeatureNotice(session, fields);
  } else if (
    fields.dialog_name === "local_inventory_info" ||
    fields.dialog_name === "local_inventory_drop" ||
    fields.dialog_name === "local_inventory_trash" ||
    fields.dialog_name === "local_inventory_trash_confirm"
  ) {
    handleLocalInventoryDialog(session, fields);
  } else if (fields.dialog_name === "creative_item_browser") {
    handleCreativeItemBrowserDialog(session, fields);
  } else if (fields.dialog_name === "sandbox_controls") {
    handleSandboxControlsDialog(session, fields);
  } else if (fields.dialog_name === "sandbox_profile") {
    handleSandboxProfileDialog(session, fields);
  } else if (fields.dialog_name === "sandbox_titles") {
    handlePlayerTitlesDialog(session, fields);
  } else if (fields.dialog_name === "sandbox_player_info") {
    handlePlayerInfoDialog(session, fields);
  } else if (fields.dialog_name === "lock_currency") {
    handleLockCurrencyDialog(session, fields);
  } else if (fields.dialog_name === "world_reset") {
    handleWorldResetDialog(session, fields);
  }
}

function handleDoorActivation(session, tank) {
  session.interactiveDialogContext = null;
  const x = tank.xPunch, y = tank.yPunch;
  if (STEAM_SOURCE_IDS.has(session.world.tileAt(x, y)?.fg)) {
    if (!steamWorlds.has(session.worldName)) steamWorlds.set(session.worldName, createSteamRuntime());
    const result = activateSteamSource(session.world, steamWorlds.get(session.worldName), x, y, session);
    if (result.accepted) sendPacketToWorld(session.worldName, result.packet);
    return;
  }
  if (session.world.tileAt(x, y)?.fg === GORILLA_ID) {
    if (!canSessionReachTile(session, x, y, { punch: true })) return;
    const fed = feedAdventureGorilla(session.adventure, session.world, x, y);
    if (fed.accepted) { session.peer.send(fed.packet); sendAdventureTile(session, x, y); }
    return;
  }
  if (activateLocalCheckpoint(session, tank.xPunch, tank.yPunch)) return;
  const result = resolveDoorActivation(
    session.world,
    tank.xPunch,
    tank.yPunch,
    (name) => session.store.loadWorld(name),
    { playerUserID: session.userID, obeliskTimers: obeliskWorlds.get(session.worldName), player: session },
  );
  applyDoorActivationResult(session, result);
}

function applyDoorActivationResult(session, result) {
  if (result.kind === "password") {
    session.peer.send(
      Variant.from({ netID: session.avatarNetID }, "OnSetFreezeState", 0),
      Variant.from({ netID: session.avatarNetID }, "OnSetPos", [session.x, session.y]),
      Variant.from("OnZoomCamera", [session.controls.cameraZoom], 600),
    );
    sendLocalInteractiveDialog(session, buildPasswordDoorDialog(session.world.tileAt(result.x, result.y), result.x, result.y), result.x, result.y);
    return;
  }
  if (result.kind === "ignored") {
    // Entering a Door freezes the local avatar until the server answers. Even
    // a rejected/stale activation therefore needs an authoritative release;
    // otherwise an unconfigured Door looks like a client hang.
    const currentX = Number.isFinite(session.x) ? session.x : 0;
    const currentY = Number.isFinite(session.y) ? session.y : 0;
    session.peer.send(
      Variant.from({ netID: session.avatarNetID }, "OnSetFreezeState", 0),
      Variant.from({ netID: session.avatarNetID }, "OnSetPos", [currentX, currentY]),
    );
    if (result.reason === "door-locked" || result.reason === "wrong-password" || result.reason.startsWith("password-")) {
      session.peer.send(
        Variant.from({ netID: session.avatarNetID }, "OnTalkBubble", session.avatarNetID, doorActivationFailureMessage(result.reason), 0, 0),
        Variant.from("OnZoomCamera", [session.controls.cameraZoom], 600),
      );
    }
    sendConsole(
      session,
      `\`6${safeVariantText(doorActivationFailureMessage(result.reason), 180)}\`\``,
    );
    console.log(`[offline-lab] door activation ignored: ${result.reason}`);
    return;
  }
  if (result.kind === "exit") {
    leaveWorld(session);
    return;
  }

  const destinationX = result.x * 32;
  const destinationY = result.y * 32;
  if (!result.sameWorld) {
    const entered = enterWorld(session.peer, result.worldName, {
      arrival: { x: result.x, y: result.y },
    });
    if (!entered) {
      session.peer.send(
        Variant.from({ netID: session.avatarNetID }, "OnSetFreezeState", 0),
        Variant.from("OnZoomCamera", [session.controls.cameraZoom], 600),
      );
      return;
    }
    session.peer.send(
      Variant.from({ netID: session.avatarNetID }, "OnPlayPositioned", "audio/door_open.wav"),
    );
    return;
  }

  session.x = destinationX;
  session.y = destinationY;
  publishAvatarPosition(session);
  session.peer.send(
    Variant.from("OnZoomCamera", [session.controls.cameraZoom], 600),
    Variant.from({ netID: session.avatarNetID }, "OnSetFreezeState", 0),
    Variant.from({ netID: session.avatarNetID }, "OnSetPos", [destinationX, destinationY]),
    Variant.from({ netID: session.avatarNetID }, "OnPlayPositioned", "audio/door_open.wav"),
  );
}

function handleItemActivation(session, tank) {
  if (playerTrading.activate(session, tank.info)) return;
  session.interactiveDialogContext = null;
  const item = itemLookup.byID.get(tank.info);
  if (!item || !session.inventory.has(item.id)) return;
  if (guardianBlocksConsumable(session.world, item)) {
    sendConsole(session, "Can't use consumables here!");
    return;
  }

  if (isWorldGrowSprayItem(item) && session.inWorld && session.world) {
    const x = Math.max(0, Math.min(session.world.width - 1, Math.floor(session.x / 32)));
    const y = Math.max(0, Math.min(session.world.height - 1, Math.floor(session.y / 32)));
    handleGrowSprayUse(session, item, x, y);
    return;
  }

  if (item.id === CUDDLY_BUNNY_ITEM_ID || isOrdinaryFood(item)) {
    consumeSimpleFood(session, item, Math.floor(session.x / 32), Math.floor(session.y / 32));
    return;
  }

  if (item.id === EXPERIENCE_POTION_ID) {
    consumeExperiencePotion(session);
    return;
  }

  if (inventoryConversionSpec(item)) {
    const now = Date.now();
    if (session.lastInventoryConversion?.itemID === item.id && now - session.lastInventoryConversion.at < 500) return;
    const converted = stageInventoryConversion(session.inventory, item, itemLookup, {
      maximumEntries: MAX_INVENTORY_ENTRIES,
      clothing: session.clothing,
    });
    if (converted.changed) {
      const clothing = converted.clothing ?? session.clothing;
      session.store.savePlayerState(converted.inventory, clothing, session.controls, session.respawn, session.profile, session.gems);
      session.inventory = converted.inventory;
      session.clothing = clothing;
      session.lastInventoryConversion = { itemID: item.id, at: now };
      sendInventory(session.peer, session);
      if (converted.equip) sendPlayerAppearance(session);
    }
    const message = converted.changed
      ? `Converted ${converted.sourceAmount} ${item.name} into ${converted.targetAmount} ${itemLookup.byID.get(converted.targetID).name}.`
      : converted.reason === "insufficient-source"
        ? `You need ${converted.sourceAmount} ${item.name} for this conversion.`
        : converted.reason === "missing-required-clothing"
          ? "Wear the Hazmat Helmet, Hazmat Suit, Hazmat Pants, and Hazmat Boots to combine radioactive bits."
        : converted.reason === "missing-required-items"
          ? `Keep all twelve required items in your backpack to craft Demented Cowl. Missing: ${itemLookup.byID.get(converted.missingItemID)?.name}.`
        : converted.reason === "target-stack-full" || converted.reason === "inventory-full"
          ? "The complete conversion does not fit in your backpack. Your items were left unchanged."
          : "This conversion could not be validated. Your items were left unchanged.";
    sendConsole(session, safeVariantText(message, 240));
    return;
  }

  if (item.id === 242 || item.id === 1796 || item.id === 7188) {
    const now = Date.now();
    if (
      session.lastLockActivation?.itemID === item.id &&
      now - session.lastLockActivation.at < 500
    ) {
      return;
    }
    session.lastLockActivation = { itemID: item.id, at: now };
    if (item.id === 1796) {
      session.peer.send(
        Variant.from(
          "OnDialogRequest",
          buildDiamondLockConversionDialog(session.inventory.get(1796)),
        ),
      );
      return;
    }
    const action = item.id === 242
      ? LOCK_CURRENCY_ACTION.COMPRESS_WORLD_LOCKS
      : LOCK_CURRENCY_ACTION.SHATTER_BLUE_GEM_LOCK;
    const converted = stageLockCurrency(session.inventory, action, {
      maximumEntries: MAX_INVENTORY_ENTRIES,
    });
    const message = lockConversionMessage(converted);
    if (converted.changed) {
      session.store.savePlayerState(converted.inventory, session.clothing, session.controls, session.respawn, session.profile, session.gems);
      session.inventory = converted.inventory;
      sendInventory(session.peer, session);
      playFeedbackSound(session, "use_lock.wav");
    }
    if (message) {
      sendConsole(session, `\`2${safeVariantText(message, 160)}\`\``);
    }
    return;
  }

  const temporaryDefinition = temporaryEffectForItem(item);
  if (temporaryDefinition) {
    const xenonite = session.world?.tiles.find(isXenoniteTile)?.extra ?? {};
    const xenonitePolicy = decodeXenonitePolicy(xenonite);
    const blockedByPowerMode =
      (temporaryDefinition.power === "highJump" &&
        xenonitePolicy.highJump === "block") ||
      (temporaryDefinition.power === "speedy" &&
        xenonitePolicy.speedy === "block") ||
      (temporaryDefinition.power === TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY &&
        xenonitePolicy.heatResistance === "block");
    if (xenonitePolicy.blockTemporaryPowerups || blockedByPowerMode) {
      sendConsole(
        session,
        blockedByPowerMode
          ? "`6This world's Xenonite Crystal blocks that power.``"
          : "`6This world's Xenonite Crystal blocks temporary powerups.``",
      );
      return;
    }
    const activated = stageTemporaryConsumable(session.inventory, session.temporaryEffects, item);
    if (!activated.accepted) return;
    const xp = planBasePlayerXPAward(session.profile, session.store.loadPlayerState().progression, 1);
    session.store.saveWorldAndPlayerState(session.world, {
      inventory: activated.inventory,
      clothing: session.clothing,
      controls: session.controls,
      respawn: session.respawn,
      profile: xp.profile,
      progression: xp.progression,
      gems: session.gems,
      temporaryEffects: activated.effects,
    });
    session.inventory = activated.inventory;
    session.temporaryEffects = activated.effects;
    sendInventory(session.peer, session);
    publishPlayerXPAward(session, xp);
    if (!xp.levels.length) sendPlayerAppearance(session);
    playFeedbackSound(session, "eat.wav");
    sendConsole(
      session,
      `\`2${safeVariantText(item.name, 96)} activated ${activated.power === TEMPORARY_POWER.DOUBLE_BLOCK_GEMS ? "a 10% chance of double block gems" : activated.power === TEMPORARY_POWER.LUCKY ? "Lucky!" : safeVariantText(activated.power, 32)} for ${formatTemporaryEffectDuration(activated.durationMs)}. ${activated.remaining} remain.\`\``,
    );
    console.log(
      `[offline-lab] consumable item=${item.id} power=${activated.power} expiresAt=${activated.expiresAt}`,
    );
    return;
  }

  const result = stageWearableActivation(session.inventory, session.clothing, item, itemLookup);
  if (!result.accepted) {
    if (result.reason === "target-stack-full") sendConsole(session, "The transformed stack does not fit in your backpack. The item remains equipped.");
    return;
  }

  session.store.savePlayerState(result.inventory, result.clothing, session.controls, session.respawn, session.profile, session.gems);
  session.inventory = result.inventory;
  session.clothing = result.clothing;
  sendInventory(session.peer, session);
  sendPlayerAppearance(session);
  playFeedbackSound(session, "change_clothes.wav");
  session.peer.send(
    Variant.from(
      "OnConsoleMessage",
      result.equipped
        ? `\`2Equipped ${safeVariantText(item.name, 96)}.\`\``
        : result.transformed
          ? `\`2Unequipped ${safeVariantText(item.name, 96)} and transformed ${result.amount} into ${safeVariantText(itemLookup.byID.get(result.targetID).name, 96)}.\`\``
          : `\`2Unequipped ${safeVariantText(item.name, 96)}.\`\``,
    ),
  );
  console.log(
    `[offline-lab] wearable item=${item.id} slot=${result.slot} equipped=${result.equipped} powers=${session.characterProfile.powers.join(",") || "cosmetic"}`,
  );
}

function handleWardrobeUnequipAll(session) {
  if (!session.inWorld || !session.world) return;
  const result = unequipAllWearables(session.clothing);
  if (!result.changed) {
    sendConsole(session, "`6No local wearables are currently equipped.``");
    return;
  }
  session.clothing = result.clothing;
  saveSessionPlayer(session);
  sendInventory(session.peer, session);
  sendPlayerAppearance(session);
  playFeedbackSound(session, "change_clothes.wav");
  sendConsole(
    session,
    `\`2Unequipped all ${result.unequippedItemIDs.length} local wearable${result.unequippedItemIDs.length === 1 ? "" : "s"}.\`\``,
  );
}

function sendWardrobePresetUpdate(session) {
  session.peer.send(
    Variant.from(...wardrobePresetUpdateArguments(session.wardrobePresets)),
  );
}

function handleAnimationPreferenceAction(session, fields) {
  const selection = parseAnimationPreferenceAction(fields);
  if (!selection) return;
  const staged = stageAnimationPreference(
    session.animationPreferences,
    selection.key,
    selection.value,
  );
  // The native OnChange* callback applies the effect immediately, so commit
  // the durable local choice before publishing it to the client.
  session.animationPreferences = session.store.saveAnimationPreferences(staged);
  session.peer.send(
    animationPreferencePacket(
      encodeAnimationPreferenceVariant(selection.event, selection.value),
    ),
  );
}

function handleWardrobePresetAction(session, action, presetKey) {
  if (!session.inWorld || !session.world || !isWardrobePresetKey(presetKey)) {
    return;
  }
  const label = presetKey === "one" ? "Outfit 1" : "Outfit 2";

  if (action === "wardrobe_save_ui") {
    const staged = saveCurrentWardrobePreset(
      session.wardrobePresets,
      presetKey,
      session.clothing,
    );
    session.wardrobePresets = session.store.saveWardrobePresets(staged);
    // Keep the still-open native Save Outfit preview in sync with the
    // authoritative local copy. This is the same exact update event used when
    // the Wardrobe first asks for its two presets.
    sendWardrobePresetUpdate(session);
    sendConsole(session, `\`2Saved ${label} locally.\`\``);
    return;
  }

  if (action !== "wardrobe_load_ui") return;
  const result = applyWardrobePreset(
    session.clothing,
    session.wardrobePresets[presetKey],
    { inventory: session.inventory, itemLookup },
  );
  if (!result.accepted) return;

  if (result.changed) {
    // Commit the complete player after-image before changing the live session
    // or publishing equipped flags/appearance to the native client.
    session.store.savePlayerState(
      session.inventory,
      result.clothing,
      session.controls,
      session.respawn,
      session.profile,
    );
    session.clothing = result.clothing;
    sendInventory(session.peer, session);
    sendPlayerAppearance(session);
    playFeedbackSound(session, "change_clothes.wav");
  }

  const ignored = result.ignoredSlots.length;
  const artifactDeferred = result.deferredArtifactID > 0;
  const warning = ignored > 0 || artifactDeferred
    ? ` \`6${ignored > 0 ? `${ignored} missing or invalid item${ignored === 1 ? " was" : "s were"} left unchanged.` : ""}${ignored > 0 && artifactDeferred ? " " : ""}${artifactDeferred ? "The saved artifact is deferred." : ""}\`\``
    : "";
  sendConsole(session, `\`2Loaded ${label} locally.\`\`${warning}`);
}

let enetReady = false;
let loginReady = false;
let startupAnnounced = false;
let persistenceReady = false;

function announceReady() {
  if (!enetReady || !loginReady || startupAnnounced) return;
  worldBans.load();
  const recovery = sandboxStore.recoverPendingTransaction();
  const gameRecovery = PROBE_ONLY ? { recoveredWorldNames: [] } : sandboxStore.recoverInterruptedGames();
  const checkpointRecovery = PROBE_ONLY ? { recoveredUserIDs: [] }
    : sandboxStore.recoverCheckpointSelections([1, ...localIdentities.load().identities.map(identity => identity.userID)]);
  if (!PROBE_ONLY) { friendshipStore.load(); friendshipStore.loadOptions(); }
  persistenceReady = true;
  startupAnnounced = true;
  // Publish only after ENet owns its loopback port. A second failed server
  // start must never overwrite the active process's launch capability.
  writeFileSync(patchTokenURL, `${patchTicketGate.startupToken}\n`, { mode: 0o600 });
  chmodSync(patchTokenURL, 0o600);
  console.log(`[offline-lab] ENet listening on ${HOST}:${server.host.port} (${PROBE_ONLY ? "probe" : LAN_MODE ? "LAN" : "prototype"} mode)`);
  console.log(`[offline-lab] login shim listening on http://${HOST}:${loginServer.address().port}`);
  if (recovery.recovered) {
    console.log(
      `[offline-lab] recovered local transaction ${recovery.transactionID} for ${recovery.worldName}`,
    );
  }
  if (gameRecovery.recoveredWorldNames.length) console.log(`[offline-lab] recovered ${gameRecovery.recoveredWorldNames.length} interrupted game(s)`);
  if (checkpointRecovery.recoveredUserIDs.length) {
    console.log(`[offline-lab] recovered ${checkpointRecovery.recoveredUserIDs.length} stale checkpoint selection(s)`);
  }
  console.log(
    `[offline-lab] item database ${itemDatabase.entry.version} schema=${itemData.readUInt16LE(0)} items=${itemData.readUInt32LE(2)} hash=${itemDataHash} compressed=${compressedItemData.length}`,
  );
  console.log(`[offline-lab] launch client with the ${LAN_MODE ? "LAN-capable" : "loopback-only"} launcher`);
}

// Pumps ENet without blocking Node: drain every queued event (bounded, so
// HTTP and timers still run), then poll again shortly while idle.
function listenENet() {
  server.host.setEmitter(server.emit.bind(server));
  const pump = () => {
    let dispatched = 0;
    try {
      while (dispatched < 256 && server.host.service()) dispatched++;
    } catch (error) {
      // Fail stop, as before: a handler that throws (for example a failed
      // save) must not leave players on state that differs from the disk.
      // Startup recovery replays the journals on the next launch.
      console.error("[offline-lab] packet handling failed", error);
      process.exit(1);
    }
    if (dispatched > 0) setImmediate(pump);
    else setTimeout(pump, 1);
  };
  pump();
  server.emit("ready");
}

server.on("ready", () => {
  enetReady = true;
  announceReady();
});

server.on("error", (error) => {
  console.error("[offline-lab] ENet error", error);
  process.exitCode = 1;
});

server.on("connect", (netID) => {
  const peer = new ConnectedPeer(server, netID);
  if (!persistenceReady) {
    console.warn(
      `[offline-lab] rejected peer ${netID} before local persistence recovery`,
    );
    peer.disconnect("now");
    return;
  }
  // GrowID logins authenticate with their refresh token. A fresh launch proof
  // additionally admits the passwordless profile login used by tools and tests.
  if (!addressAdmitted(peer.native.ip)) {
    console.warn(`[offline-lab] rejected uninvited peer ${netID} from ${peer.native.ip}:${peer.native.port}`);
    peer.disconnect("now");
    return;
  }
  // Only this Mac's own client can hold a launch ticket.
  const admission = isLoopback(peer.native.ip) || PROBE_ONLY
    ? patchTicketGate.consumeNextEnetConnection()
    : { accepted: false };
  if (admission.accepted && !PROBE_ONLY && !LAN_MODE) {
    // Every additional local client must prove possession of a fresh private
    // launch capability. Consumed proofs remain unusable after rotation.
    patchTicketGate.renewStartupToken();
    writeFileSync(patchTokenURL, `${patchTicketGate.startupToken}\n`, { mode: 0o600 });
    chmodSync(patchTokenURL, 0o600);
  }
  const session = {
    netID, peer, loggedIn: false, inWorld: false,
    launchProven: admission.accepted === true,
    launchIdentityName: admission.localProfileName ?? null,
    connectedAt: PROBE_ONLY ? undefined : Date.now(),
  };
  sessions.set(netID, session);
  // A connection that never logs in must not hold one of the player slots.
  if (!PROBE_ONLY) {
    session.loginDeadline = setTimeout(() => {
      if (sessions.get(netID) === session && !session.loggedIn) peer.disconnect("later");
    }, LOGIN_DEADLINE_MS);
    session.loginDeadline.unref();
  }
  console.log(`[offline-lab] peer ${netID} connected from ${peer.native.ip}:${peer.native.port}`);
  peer.send(TextPacket.from(1));
});

server.on("disconnect", (netID) => {
  console.log(`[offline-lab] peer ${netID} disconnected`);
  const session = sessions.get(netID);
  if (session?.loginDeadline) clearTimeout(session.loginDeadline);
  if (session?.loggedIn) session.activity.close();
  friendNotifications.disconnect(session);
  if (session?.temporaryEffectTimer) clearTimeout(session.temporaryEffectTimer);
  if (session) { removeAvatarFromWorld(session, { disconnected: true }); session.spotlightTileIndex = null; }
  sessions.delete(netID);
});

server.on("raw", (netID, channelID, data) => {
  const session = sessions.get(netID);
  if (!session || data.length < 4) return;
  const type = data.readUInt32LE(0);
  if (!PROBE_ONLY && !session.loggedIn && type !== 2) return;
  console.log(`[offline-lab] <- peer=${netID} channel=${channelID} ${packetName(type)} bytes=${data.length}`);

  if (type === 2 || type === 3) {
    const text = data.subarray(4).toString("utf8").replace(/\0+$/, "");
    console.log(redact(text));
    if (PROBE_ONLY) return;

    const fields = textFields(text);
    if (!session.loggedIn) {
      if (type === 2 && (fields.ltoken !== undefined || fields.tankIDName !== undefined || fields.UUIDToken !== undefined)) {
        const login = authenticateLogin(session, fields);
        if (login === null) {
          setTimeout(() => { if (sessions.get(netID) === session) session.peer.disconnect("later"); }, 250);
          return;
        }
        if (login.handoff && sendLoginHandoff(session, login.name)) return;
        try { sendInitialSession(session.peer, fields, login.name); }
        catch (error) {
          console.error("[offline-lab] local profile load failed", error);
          sendConsole(session, "The local profile could not be loaded. Its saved state needs attention.");
        }
      }
      return;
    }
    if (profileSharingMenu.handle(session, fields)) return;
    if (myWorldsMenu.handle(session, fields)) return;
    if (presetWorldsMenu.handle(session, fields)) return;
    if (friendMenus.handle(session, fields)) return;
    if (playerTrading.handle(session, fields)) return;
    if (type === 2 && fields.action === "setSkin") {
      handleNativeSetSkin(session, fields);
      return;
    }
    if (
      type === 2 &&
      (fields.action === "setDeath" || fields.action === "setRespawn")
    ) {
      handleAnimationPreferenceAction(session, fields);
      return;
    }
    if (fields.action === "refresh_item_data") {
      session.peer.send(
        TankPacket.from({
          type: 16,
          state: 0x8,
          info: itemData.length,
          data: () => compressedItemData,
        }),
      );
      console.log(
        `[offline-lab] -> peer=${netID} provisional item database bytes=${itemData.length}`,
      );
      return;
    }
    if (fields.action === "enter_game") {
      friendNotifications.enter(session);
      showWorldMenu(session.peer);
      return;
    }
    if (type === 2 && fields.action === "on_use_door_tutorial") {
      if (session.inWorld) leaveWorld(session);
      return;
    }
    if (
      fields.action === "respawn" ||
      fields.action === "respawn_spike"
    ) {
      if (session.inWorld) respawnSession(session);
      return;
    }
    if (fields.action === "quit_to_exit" || fields.action === "quit") {
      if (session.inWorld) leaveWorld(session);
      return;
    }
    if (
      fields.action === "store" &&
      (fields.location === "pausemenu" ||
        fields.location === "gem" ||
        fields.location === "bottommenu")
    ) {
      if (session.inWorld) showCreativeItemBrowser(session, { page: 0 });
      return;
    }
    if (fields.action === "itemfavourite") {
      handleFavoriteItemAction(session, fields.itemID);
      return;
    }
    if (fields.action === "inventoryfavuitrigger") {
      showFavoriteItems(session);
      return;
    }
    if (fields.action === "wrench") {
      presetWorldsMenu.cancel(session);
      myWorldsMenu.cancel(session);
      profileSharingMenu.cancel(session);
      friendMenus.cancel(session);
      showSandboxPlayerDashboard(session, fields.netid ?? fields.netID);
      return;
    }
    if (fields.action === "wardrobe_preset_load") {
      if (session.inWorld) sendWardrobePresetUpdate(session);
      return;
    }
    if (
      fields.action === "wardrobe_save_ui" ||
      fields.action === "wardrobe_load_ui"
    ) {
      handleWardrobePresetAction(session, fields.action, fields.preset);
      return;
    }
    if (fields.action === "wardrobe_unequip_all") {
      handleWardrobeUnequipAll(session);
      return;
    }
    if (fields.action === "dailyrewardmenu") {
      showOfflineFeatureNotice(session, fields.action);
      return;
    }
    if (
      fields.location === "pausemenu" &&
      (fields.action === "UbiclubMenu" ||
        fields.action === "eventmenu" ||
        fields.action === "AccountSecurity")
    ) {
      showOfflineFeatureNotice(session, fields.action);
      return;
    }
    if (
      fields.action === "drop" ||
      fields.action === "info" ||
      fields.action === "trash"
    ) {
      handleInventoryItemAction(session, fields.action, fields.itemID);
      return;
    }
    if (fields.action === "input") {
      handleChatInput(session, fields.text || "");
      return;
    }
    if (fields.action === "dialog_return" && session.inWorld) {
      if (fields.dialog_name === WORLD_GROW_SPRAY_DIALOG) {
        handleWorldGrowSprayConfirmation(session, fields);
      } else if (LOCAL_INTERACTIVE_DIALOG_NAMES.has(fields.dialog_name)) {
        handleInteractiveDialog(session, fields);
      } else if (LOCAL_CREATIVE_DIALOG_NAMES.has(fields.dialog_name)) {
        handleCreativeDialog(session, fields);
      } else {
        console.log(
          `[offline-lab] ignored unrelated dialog return ${safeVariantText(fields.dialog_name, 64)}`,
        );
      }
      return;
    }
    if (fields.action === "join_request") {
      enterWorld(session.peer, fields.name || "");
      return;
    }
    if (fields.action === "validate_world") {
      const validation = buildWorldValidationMessage(fields.name);
      session.peer.send(
        TextPacket.from(3, "world_validate", validation.body),
      );
      return;
    }
    if (fields.action === "world_button") {
      enterWorld(session.peer, fields.name || "");
      return;
    }
    if (fields.action === "gohomeworld") {
      homeSelection(session);
    }
    return;
  }

  if (type === 4 && data.length >= 60) {
    const tank = TankPacket.fromBuffer(data);
    console.log(
      `[offline-lab] game packet subtype=${tank.data.type} netID=${tank.data.netID} info=${tank.data.info} x=${tank.data.xPos} y=${tank.data.yPos} tile=${tank.data.xPunch},${tank.data.yPunch}`,
    );
    if (!PROBE_ONLY && tank.data.type === 0 && session.inWorld) {
      if (!Number.isFinite(tank.data.xPos) || !Number.isFinite(tank.data.yPos)) {
        return;
      }
      session.x = tank.data.xPos;
      session.y = tank.data.yPos;
      session.movementState = tank.data.state;
      const now = Date.now();
      const hazard = findDeadlyHazard(
        session.world,
        session.x,
        session.y,
        itemLookup,
        { adventure: session.adventure, nowMs: now },
      );
      const spikeJuiceImmune = session.characterProfile?.temporaryPowers?.includes(
        TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY,
      ) === true;
      if (
        hazard.hazard &&
        !(spikeJuiceImmune && hazard.hazard.itemID === DEATH_SPIKES_ITEM_ID)
      ) {
        const cooldown = tryStartDeathCooldown(session.deathCooldownUntil, {
          nowMs: now,
        });
        if (cooldown.accepted) {
          session.deathCooldownUntil = cooldown.cooldownUntil;
          respawnSession(session, { cause: hazard.hazard.itemName });
        }
        return;
      }
      const contact = applyLocalContactDamage(
        session.contactHealth,
        tank.data.state,
        session.characterProfile ?? {},
        { nowMs: now, heatImmune: spikeJuiceImmune },
      );
      if (contact.accepted) {
        session.contactHealth = contact.health;
        const contactName = ['heat', 'pain', 'acid'].filter(kind=>contact.contact[kind]).join(' and ');
        if (contact.died) {
          respawnSession(session, { cause: `${contactName} damage` });
          return;
        }
        sendConsole(
          session,
          `\`6Local ${contactName} contact: ${contact.currentHealth}/${LOCAL_CONTACT_MAX_HEALTH} health${contact.recovered ? " (recovered before this hit)" : ""}.\`\``,
        );
      }
      if (checkLoomingShadows(session)) return;
      const movement = Buffer.from(data.subarray(0, 60));
      movement.writeInt32LE(session.avatarNetID, 8);
      sendPacketToWorld(session.worldName, movement, session);
      updateGameMovement(session, now);
      const heartPickup = stageIcyHeartPickup(session.world, session.inventory, session.x, session.y, {
        itemLookup, maximumEntries: MAX_INVENTORY_ENTRIES,
      });
      if (heartPickup.accepted) {
        session.store.savePlayerState(heartPickup.inventory, session.clothing, session.controls, session.respawn, session.profile, session.gems);
        session.inventory = heartPickup.inventory;
        sendInventory(session.peer, session);
        sendConsole(session, "`2Collected 1 Icy Heart Of Winter.``");
      }
      if (
        session.controls.lockCameraZoom &&
        now - session.lastZoomReassertAt >= 3_000
      ) {
        session.lastZoomReassertAt = now;
        sendCameraZoom(session, 150);
      }
    }
    if (!PROBE_ONLY && tank.data.type === 3 && session.inWorld) {
      handleTileChange(session, tank.data);
      return;
    }
    if (!PROBE_ONLY && tank.data.type === 11 && session.inWorld) {
      if (!isExactDroppedObjectPickupPacket(data)) return;
      handleDroppedObjectPickup(session, tank.data);
      return;
    }
    if (!PROBE_ONLY && tank.data.type === 10 && session.inWorld) {
      handleItemActivation(session, tank.data);
      return;
    }
    if (!PROBE_ONLY && tank.data.type === 7 && session.inWorld) {
      handleDoorActivation(session, tank.data);
    }
  }
});

function shutdown(signal) {
  console.log(`[offline-lab] ${signal}; shutting down`);
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

loginServer.on("error", (error) => {
  console.error("[offline-lab] login shim error", error);
  process.exitCode = 1;
});

loginServer.on("listening", () => {
  loginReady = true;
  announceReady();
});

loginServer.listen(LOGIN_PORT, HOST);
listenENet();
if (!PROBE_ONLY) refreshLocalEvents();
