import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const serverSource = readFileSync(
  new URL("../src/server.mjs", import.meta.url),
  "utf8",
);

test("world entry imports the exact Door-arrival resolver it executes", () => {
  const importEnd = serverSource.indexOf(
    '} from "./interactive-tiles.mjs";',
  );
  assert.ok(importEnd > 0, "interactive-tiles import is present");
  const importStart = serverSource.lastIndexOf("import {", importEnd);
  const importedNames = serverSource.slice(importStart, importEnd);
  assert.match(importedNames, /(?:^|\s)findDoorArrival,(?:\s|$)/u);

  const enterStart = serverSource.indexOf("function enterWorld(");
  const enterEnd = serverSource.indexOf("\nfunction sendTileUpdate(", enterStart);
  assert.ok(enterStart > importEnd && enterEnd > enterStart);
  assert.match(
    serverSource.slice(enterStart, enterEnd),
    /const doorArrival = findDoorArrival\(world\);[\s\S]*?fallback:\s*doorArrival/u,
  );
});

test("world entry points legacy saves without a Main Door to the safe repair command", () => {
  const start = serverSource.indexOf("function enterWorld(");
  const end = serverSource.indexOf("\nfunction sendTileUpdate(", start);
  const source = serverSource.slice(start, end);
  assert.match(source, /const doorArrival = findDoorArrival\(world\)/u);
  assert.match(source, /doorArrival\.source === "fallback"/u);
  assert.match(source, /Use `w\/repairdoor``/u);
  assert.match(source, /`\/undo` can restore the two cells/u);
});

test("Ring of Range follows durable local World Lock ownership transitions", () => {
  assert.match(
    serverSource,
    /function isLocallyOwnedWorld\(world, playerUserID\) \{\s*return ownsLock\(worldLockTile\(world\)\?\.tile, playerUserID\);/u,
  );

  const appearanceStart = serverSource.indexOf("function resolveSessionCharacterProfile(");
  const appearanceEnd = serverSource.indexOf(
    "function grantCreativeStack(",
    appearanceStart,
  );
  assert.match(
    serverSource.slice(appearanceStart, appearanceEnd),
    /ownsWorld: isLocallyOwnedWorld\(session\.world, session\.userID\)/u,
  );

  const ownershipRefreshes = serverSource.match(
    /hadLocalOwnership !== isLocallyOwnedWorld\((?:session\.world|world), session\.userID\)/gu,
  ) ?? [];
  assert.ok(
    ownershipRefreshes.length >= 5,
    "place, break, rectangle edit, undo, and direct placement refresh range",
  );
});

test("dropped-object server paths persist before native spawn or deletion", () => {
  const dropImportEnd = serverSource.indexOf(
    '} from "./dropped-objects.mjs";',
  );
  assert.ok(dropImportEnd > 0, "dropped-object helpers are imported");
  const dropImportStart = serverSource.lastIndexOf("import {", dropImportEnd);
  const importedNames = serverSource.slice(dropImportStart, dropImportEnd);
  for (const name of [
    "buildDroppedObjectDeletePacket",
    "buildDroppedObjectSpawnPacket",
    "isExactDroppedObjectPickupPacket",
    "stageCreativeDroppedObject",
    "stageDroppedObjectPickup",
  ]) {
    assert.match(importedNames, new RegExp(`(?:^|\\s)${name},?(?:\\s|$)`, "u"));
  }

  const spawnStart = serverSource.indexOf(
    "function spawnCreativeDroppedObject(",
  );
  const pickupStart = serverSource.indexOf(
    "function handleDroppedObjectPickup(",
    spawnStart,
  );
  const chatStart = serverSource.indexOf("function handleChatInput(", pickupStart);
  assert.ok(spawnStart > dropImportEnd && pickupStart > spawnStart && chatStart > pickupStart);
  const spawnSource = serverSource.slice(spawnStart, pickupStart);
  assert.ok(
    spawnSource.indexOf("session.store.saveWorld(afterWorld)") <
      spawnSource.indexOf("buildDroppedObjectSpawnPacket(staged.object)"),
    "creative object save precedes its subtype-14 spawn",
  );
  const pickupSource = serverSource.slice(pickupStart, chatStart);
  assert.match(pickupSource, /session\.inventory,\s*request,/u);
  assert.match(pickupSource, /creditStack:\s*creditCreativeStack/u);
  assert.ok(
    pickupSource.indexOf("session.store.saveWorldAndPlayerState(afterWorld") <
      pickupSource.indexOf("buildDroppedObjectCollectedPacket(staged.object.uid, session.avatarNetID)"),
    "world/player journal commit precedes subtype-14 deletion",
  );
  assert.ok(
    pickupSource.indexOf("session.inventory = staged.inventory") >
      pickupSource.indexOf("session.store.saveWorldAndPlayerState(afterWorld"),
    "the authoritative inventory adopts the clone only after commit",
  );
});

test("chat and raw packet routing expose /drop and subtype-11 pickup only in-world", () => {
  const chatStart = serverSource.indexOf("function handleChatInput(");
  const enterStart = serverSource.indexOf("function enterWorld(", chatStart);
  const chatSource = serverSource.slice(chatStart, enterStart);
  assert.match(
    chatSource,
    /if \(command === "drop"\) \{\s*spawnCreativeDroppedObject\(session, argumentsText\);\s*return;/u,
  );
  assert.match(chatSource, /Local commands:[^\n]*\/drop/u);

  const rawStart = serverSource.indexOf('server.on("raw"');
  const shutdownStart = serverSource.indexOf("function shutdown(", rawStart);
  const rawSource = serverSource.slice(rawStart, shutdownStart);
  assert.match(
    rawSource,
    /tank\.data\.type === 11 && session\.inWorld\) \{\s*if \(!isExactDroppedObjectPickupPacket\(data\)\) return;\s*handleDroppedObjectPickup\(session, tank\.data\);\s*return;/u,
  );
});

test("/repairdoor persists an explicit sparse-undoable entrance repair", () => {
  const importEnd = serverSource.indexOf('} from "./world-edit.mjs";');
  assert.ok(importEnd > 0);
  const importStart = serverSource.lastIndexOf("import {", importEnd);
  assert.match(
    serverSource.slice(importStart, importEnd),
    /(?:^|\s)repairCanonicalMainDoor,?(?:\s|$)/u,
  );

  const repairStart = serverSource.indexOf("function repairMainDoor(");
  const respawnStart = serverSource.indexOf("function respawnSession(", repairStart);
  assert.ok(repairStart > 0 && respawnStart > repairStart);
  const repairSource = serverSource.slice(repairStart, respawnStart);
  assert.ok(
    repairSource.indexOf("session.worldUndo = result.snapshot") <
      repairSource.indexOf("session.store.saveWorld(session.world)"),
  );
  assert.ok(
    repairSource.indexOf("session.store.saveWorld(session.world)") <
      repairSource.indexOf("sendTileUpdates(session, result.changedTileIndices)"),
  );

  const chatStart = serverSource.indexOf("function handleChatInput(");
  const enterStart = serverSource.indexOf("function enterWorld(", chatStart);
  const chatSource = serverSource.slice(chatStart, enterStart);
  assert.match(
    chatSource,
    /if \(command === "repairdoor"\) \{\s*repairMainDoor\(session\);\s*return;/u,
  );
  assert.match(chatSource, /Local commands:[^\n]*\/repairdoor/u);
});

test("live loot paths save complete world after-images before native object packets", () => {
  const lootImportEnd = serverSource.indexOf(
    '} from "./loot-transactions.mjs";',
  );
  assert.ok(lootImportEnd > 0, "loot transaction helpers are imported");
  const lootImportStart = serverSource.lastIndexOf("import {", lootImportEnd);
  const importedNames = serverSource.slice(lootImportStart, lootImportEnd);
  for (const name of [
    "applyOrdinarySeedPlacement",
    "stageMatureTreeHarvest",
    "stageOrdinaryFistBreak",
  ]) {
    assert.match(importedNames, new RegExp(`(?:^|\\s)${name},?(?:\\s|$)`, "u"));
  }

  const tileStart = serverSource.indexOf("function handleTileChange(");
  const dialogStart = serverSource.indexOf(
    "function handleInteractiveDialog(",
    tileStart,
  );
  const tileSource = serverSource.slice(tileStart, dialogStart);
  const durability = tileSource.indexOf("applyLocalBreakHit(");
  const stagedBreak = tileSource.indexOf("stageOrdinaryFistBreak(");
  assert.ok(durability >= 0 && stagedBreak > durability);
  assert.match(
    tileSource,
    /applyOrdinarySeedPlacement\([\s\S]*?sample:\s*nextLootEntropy\(\)/u,
  );

  const harvestCall = tileSource.indexOf("stageMatureTreeHarvest(");
  assert.match(
    tileSource.slice(harvestCall),
    /stageMatureTreeHarvest\([\s\S]*?equippedHandItem: itemLookup\.byID\.get\(session\.clothing\.hand\)[\s\S]*?dreamcatcherSample: nextLootEntropy\(\)[\s\S]*?harvesterSample: nextLootEntropy\(\)/u,
    "Dreamcatcher Staff receives one explicit server-side harvest roll",
  );
  const harvestSave = tileSource.indexOf(
    "session.world = session.store.saveWorld(harvest.afterWorld)",
    harvestCall,
  );
  const harvestSpawn = tileSource.indexOf(
    "buildDroppedObjectSpawnPacket(object)",
    harvestCall,
  );
  assert.ok(harvestCall >= 0 && harvestSave > harvestCall && harvestSpawn > harvestSave);
  const harvestFeedbackEnd = tileSource.indexOf("const fruit =", harvestSpawn);
  assert.doesNotMatch(
    tileSource.slice(harvestSave, harvestFeedbackEnd),
    /tileBreakSoundForItem|tile_removed\.wav/u,
    "the native type-5 tree removal must remain the only destruction cue",
  );
  assert.match(
    tileSource.slice(harvestSave, harvestFeedbackEnd),
    /if \(playerStateChanged\) \{\s*sendInventory\(session\.peer, session\);\s*sendPlayerAppearance\(session\);\s*\}\s*if \(collectedToInventory\) \{\s*playFeedbackSound\(session, "object_collect\.wav"\);\s*\}/u,
    "only Tea Basket's direct-inventory branch adds the native pickup cue",
  );

  const breakSave = tileSource.indexOf(
    "session.world = session.store.saveWorld(stagedBreak.afterWorld)",
    stagedBreak,
  );
  const breakSpawn = tileSource.indexOf(
    "buildDroppedObjectSpawnPacket(object)",
    breakSave,
  );
  assert.ok(breakSave > stagedBreak && breakSpawn > breakSave);
  assert.match(tileSource, /storageTileHasProtectedContents\(tile\)/u);
  const breakFeedbackEnd = tileSource.indexOf("const currentTile =", breakSpawn);
  assert.doesNotMatch(
    tileSource.slice(breakSave, breakFeedbackEnd),
    /playFeedbackSound|tileBreakSoundForItem/u,
    "the native type-5 block removal must be the only destruction cue",
  );
  assert.doesNotMatch(tileSource, /"tile_removed\.wav"/u);
});

test("Ring of Nature is wired into every local planting and splicing path", () => {
  const directStart = serverSource.indexOf("function placeAuditedWorldItem(");
  const directEnd = serverSource.indexOf("function editWorldRectangle(", directStart);
  const directSource = serverSource.slice(directStart, directEnd);
  assert.match(
    directSource,
    /applyOrdinarySeedPlacement\([\s\S]*?equippedHandItem: itemLookup\.byID\.get\(session\.clothing\.hand\)/u,
  );
  assert.match(directSource, /result\.growthModifierItemID/u);

  const editStart = directEnd;
  const editEnd = serverSource.indexOf("function undoWorldEdit(", editStart);
  const editSource = serverSource.slice(editStart, editEnd);
  assert.match(
    editSource,
    /applyRectangleEdit\([\s\S]*?equippedHandItem: itemLookup\.byID\.get\(session\.clothing\.hand\)/u,
  );
  assert.match(editSource, /result\.seedGrowthModifiedTileCount/u);

  const tileStart = serverSource.indexOf("function handleTileChange(");
  const tileEnd = serverSource.indexOf("function handleInteractiveDialog(", tileStart);
  const tileSource = serverSource.slice(tileStart, tileEnd);
  assert.match(
    tileSource,
    /const spliceOptions = \{[\s\S]*?equippedHandItem: itemLookup\.byID\.get\(session\.clothing\.hand\)[\s\S]*?stageOwnedSeedSplice\(world, session\.inventory, item, x, y, \{ \.\.\.spliceOptions, playerUserID: session\.userID \}\)/u,
  );
  const ordinaryStart = tileSource.indexOf("const ownedPlacement =");
  assert.match(
    tileSource.slice(ordinaryStart),
    /applyOrdinarySeedPlacement\([\s\S]*?equippedHandItem: itemLookup\.byID\.get\(session\.clothing\.hand\)/u,
  );
  assert.match(tileSource, /splice\.growthModifierItemID/u);
  assert.match(tileSource, /result\.growthModifierItemID/u);
});

test("Sheep provider rewards inspect only the equipped hand-slot item", () => {
  const start = serverSource.indexOf("if (!providerBreaks && providerRewardSpec(tileItem?.id))");
  const end = serverSource.indexOf("const timed = applyTimedTilePunch", start);
  const source = serverSource.slice(start, end);
  assert.match(
    source,
    /stageProviderHarvest\(world, x, y, itemLookup, \{[\s\S]*?equippedHandItem: itemLookup\.byID\.get\(session\.clothing\.hand\),/u,
  );
  assert.doesNotMatch(source, /Object\.values\(session\.clothing\)/u);
  assert.match(source, /provider\.modifierItemID/u);
  assert.match(source, /itemLookup\.byID\.get\(provider\.modifierItemID\)/u);
  assert.ok(
    source.indexOf("saveWorldAndPlayerState(provider.afterWorld") >= 0 &&
    source.indexOf("saveWorldAndPlayerState(provider.afterWorld") <
      source.indexOf("session.inventory = provider.inventory"),
  );
});

test("Hand Scythe tree harvest inspects only the equipped hand-slot item", () => {
  const start = serverSource.indexOf("const harvest = stageMatureTreeHarvest(");
  const end = serverSource.indexOf("if (!providerBreaks && providerRewardSpec(tileItem?.id))", start);
  const source = serverSource.slice(start, end);
  assert.match(
    source,
    /stageMatureTreeHarvest\([\s\S]*?equippedHandItem: itemLookup\.byID\.get\(session\.clothing\.hand\)/u,
  );
  assert.doesNotMatch(source, /Object\.values\(session\.clothing\)/u);
  assert.match(source, /harvest\.modifierItemID/u);
  assert.match(source, /creative tool retained/u);
});

test("Tea Basket tree harvest uses only the back slot and journals both after-images before packets", () => {
  const start = serverSource.indexOf("const harvest = stageMatureTreeHarvest(");
  const end = serverSource.indexOf("if (!providerBreaks && providerRewardSpec(tileItem?.id))", start);
  const source = serverSource.slice(start, end);
  assert.match(
    source,
    /stageMatureTreeHarvest\([\s\S]*?equippedBackItem: itemLookup\.byID\.get\(session\.clothing\.back\),[\s\S]*?inventory: session\.inventory/u,
  );
  assert.doesNotMatch(source, /Object\.values\(session\.clothing\)/u);

  const journalCommit = source.indexOf(
    "const committed = session.store.saveWorldAndPlayerState(",
  );
  const worldAdoption = source.indexOf("session.world = committed.world", journalCommit);
  const inventoryAdoption = source.indexOf(
    "session.inventory = harvest.inventory",
    journalCommit,
  );
  const tilePacket = source.indexOf("sendTileUpdate(session, x, y)", journalCommit);
  const inventoryPacket = source.indexOf(
    "sendInventory(session.peer, session)",
    journalCommit,
  );
  assert.ok(journalCommit >= 0);
  assert.ok(worldAdoption > journalCommit);
  assert.ok(inventoryAdoption > journalCommit);
  assert.ok(tilePacket > worldAdoption && tilePacket > inventoryAdoption);
  assert.ok(inventoryPacket > tilePacket);
  assert.match(source, /harvest\.collectionModifierItemID/u);
  assert.match(source, /creative Basket retained/u);
});

test("creative browser click status reports the resulting stack, not a fake added delta", () => {
  const handlerStart = serverSource.indexOf(
    "function handleCreativeItemBrowserDialog(",
  );
  const handlerEnd = serverSource.indexOf(
    "\nfunction handleInteractiveDialog(",
    handlerStart,
  );
  const handlerSource = serverSource.slice(handlerStart, handlerEnd);
  assert.match(
    handlerSource,
    /text: `Backpack stack set to \$\{granted\.amount\}: \$\{item\.name\} \(ID \$\{item\.id\}\)\.`/u,
  );
  assert.doesNotMatch(handlerSource, /text: `Added \$\{granted\.amount\}/u);
});

test("creative browser page jump reuses the current fuzzy result set", () => {
  const handlerStart = serverSource.indexOf(
    "function handleCreativeItemBrowserDialog(",
  );
  const handlerEnd = serverSource.indexOf(
    "\nfunction handleSandboxControlsDialog(",
    handlerStart,
  );
  const source = serverSource.slice(handlerStart, handlerEnd);
  assert.match(source, /button === "items_go_page"/u);
  assert.match(source, /alphabeticalFuzzyItems\(query, safeCreativeItems\)/u);
  assert.match(source, /parseCreativeItemPage\(fields\.creative_item_page, totalPages\)/u);
  assert.match(source, /Enter a page from 1 to \$\{totalPages\}\./u);
  assert.match(source, /button === "items_first"/u);
  assert.match(source, /button === "items_last"/u);
});

test("Items and sandbox Controls provide local pause-menu navigation", () => {
  const browserStart = serverSource.indexOf(
    "function handleCreativeItemBrowserDialog(",
  );
  const controlsStart = serverSource.indexOf(
    "function handleSandboxControlsDialog(",
    browserStart,
  );
  const profileStart = serverSource.indexOf(
    "function persistLocalProfile(",
    controlsStart,
  );
  const browser = serverSource.slice(browserStart, controlsStart);
  const controls = serverSource.slice(controlsStart, profileStart);
  assert.match(browser, /button === "open_sandbox_controls"/u);
  assert.match(browser, /buildCreativeControlsDialog/u);
  assert.match(controls, /buttonClicked === "open_creative_items"/u);
  assert.match(controls, /showCreativeItemBrowser\(session, session\.itemBrowser\)/u);
  assert.match(controls, /buttonClicked === "repair_main_door"/u);
  assert.match(controls, /repairMainDoor\(session\)/u);
  assert.match(controls, /buttonClicked === "open_sandbox_help"/u);
  assert.match(controls, /showSandboxHelp\(session\)/u);
});

test("sandbox Help is reachable by command, Controls, and self-Wrench", () => {
  assert.match(serverSource, /command === "help" \|\| command === "sandbox"/u);
  assert.match(serverSource, /showSandboxHelp\(session\)/u);
  assert.match(serverSource, /button === "dashboard_help"/u);
  assert.match(serverSource, /fields\.dialog_name === "sandbox_help"/u);
  for (const button of [
    "help_items",
    "help_controls",
    "help_profile",
    "help_dashboard",
  ]) {
    assert.match(serverSource, new RegExp(`button === "${button}"`, "u"));
  }
});

test("partial durability hits preserve the client's native crack prediction", () => {
  const tileStart = serverSource.indexOf("function handleTileChange(");
  const dialogStart = serverSource.indexOf(
    "function handleInteractiveDialog(",
    tileStart,
  );
  const tileSource = serverSource.slice(tileStart, dialogStart);
  const partial = /if \(!hit\.breaks\) \{([\s\S]*?)\n\s*return;\s*\}/u.exec(tileSource);
  assert.ok(partial, "partial durability branch exists");
  assert.match(partial[1], /worldBreakProgress\.set\(key, hit\.progress\)/u);
  assert.doesNotMatch(partial[1], /sendTileUpdate/u);
});

test("legacy Door tutorial generic-text exits an active local world", () => {
  const rawStart = serverSource.indexOf('server.on("raw"');
  const gameStart = serverSource.indexOf(
    "if (type === 4 && data.length >= 60)",
    rawStart,
  );
  const textSource = serverSource.slice(rawStart, gameStart);
  assert.match(
    textSource,
    /if \(type === 2 && fields\.action === "on_use_door_tutorial"\) \{\s*if \(session\.inWorld\) leaveWorld\(session\);\s*return;\s*\}/u,
  );
});

test("native pause Respawn and Exit World actions stay inside the local sandbox", () => {
  const rawStart = serverSource.indexOf('server.on("raw"');
  const gameStart = serverSource.indexOf(
    "if (type === 4 && data.length >= 60)",
    rawStart,
  );
  const textSource = serverSource.slice(rawStart, gameStart);
  assert.match(
    textSource,
    /fields\.action === "respawn"[\s\S]*?fields\.action === "respawn_spike"[\s\S]*?if \(session\.inWorld\) respawnSession\(session\);[\s\S]*?return;/u,
  );
  assert.match(
    textSource,
    /fields\.action === "quit_to_exit" \|\| fields\.action === "quit"[\s\S]*?if \(session\.inWorld\) leaveWorld\(session\);[\s\S]*?return;/u,
  );
});

test("rejected Door activations unfreeze and explain the failure", () => {
  const start = serverSource.indexOf("function handleDoorActivation(");
  const end = serverSource.indexOf("\nfunction handleItemActivation(", start);
  const source = serverSource.slice(start, end);
  const ignored = /if \(result\.kind === "ignored"\) \{([\s\S]*?)\n\s*return;\s*\}/u.exec(source);
  assert.ok(ignored, "ignored Door branch exists");
  assert.match(ignored[1], /"OnSetFreezeState", 0/u);
  assert.match(ignored[1], /"OnSetPos", \[currentX, currentY\]/u);
  assert.match(ignored[1], /doorActivationFailureMessage\(result\.reason\)/u);
});

test("native inventory Drop, Info, and Trash actions route to guarded local dialogs", () => {
  const rawStart = serverSource.indexOf('server.on("raw"');
  const gameStart = serverSource.indexOf(
    "if (type === 4 && data.length >= 60)",
    rawStart,
  );
  const textSource = serverSource.slice(rawStart, gameStart);
  assert.match(
    textSource,
    /fields\.action === "drop"[\s\S]*?fields\.action === "info"[\s\S]*?fields\.action === "trash"[\s\S]*?handleInventoryItemAction\(session, fields\.action, fields\.itemID\);/u,
  );

  const actionStart = serverSource.indexOf("function handleInventoryItemAction(");
  const chatStart = serverSource.indexOf("function handleChatInput(", actionStart);
  const actionSource = serverSource.slice(actionStart, chatStart);
  assert.match(actionSource, /parseInventoryActionItemID\(rawItemID\)/u);
  assert.match(actionSource, /buildLocalItemInfoDialog\(item, count\)/u);
  assert.match(actionSource, /buildLocalInventoryDropDialog\(item, count, \{ equipped \}\)/u);
  assert.match(actionSource, /buildLocalInventoryTrashDialog\(item, count, \{ equipped, recycle: canRecycle\(session.controls\)/u);
  assert.match(
    actionSource,
    /stageLocalInventoryDrop\([\s\S]*?session\.world,[\s\S]*?session\.inventory,[\s\S]*?item,[\s\S]*?amount,/u,
  );
  assert.doesNotMatch(
    actionSource,
    /spawnCreativeDroppedObject\(session,/u,
    "native Drop must consume its selected stack; only /drop is a creative copy",
  );
  assert.ok(
    actionSource.indexOf("session.store.saveWorldAndPlayerState(afterWorld") <
      actionSource.indexOf("session.inventory = staged.inventory"),
    "native Drop commits both after-images before adopting the inventory",
  );
  assert.ok(
    actionSource.indexOf("session.store.saveWorldAndPlayerState(afterWorld") <
      actionSource.indexOf("buildDroppedObjectSpawnPacket(staged.object)"),
    "native Drop commits both after-images before notifying clients",
  );
  assert.ok(
    actionSource.lastIndexOf("session.store.savePlayerState(") <
      actionSource.lastIndexOf("session.inventory = staged.inventory"),
    "Trash persistence must precede authoritative inventory adoption",
  );
});

test("native inventory favorites persist and refresh the stock favorite UI", () => {
  const rawStart = serverSource.indexOf('server.on("raw"');
  const gameStart = serverSource.indexOf(
    "if (type === 4 && data.length >= 60)",
    rawStart,
  );
  const textSource = serverSource.slice(rawStart, gameStart);
  assert.match(
    textSource,
    /fields\.action === "itemfavourite"[\s\S]*?handleFavoriteItemAction\(session, fields\.itemID\);/u,
  );
  assert.match(
    textSource,
    /fields\.action === "inventoryfavuitrigger"[\s\S]*?showFavoriteItems\(session\);/u,
  );

  const favoriteStart = serverSource.indexOf("function handleFavoriteItemAction(");
  const inventoryStart = serverSource.indexOf(
    "function handleInventoryItemAction(",
    favoriteStart,
  );
  const favoriteSource = serverSource.slice(favoriteStart, inventoryStart);
  assert.match(favoriteSource, /session\.store\.saveFavoriteItemIDs/u);
  assert.match(favoriteSource, /"OnFavItemUpdated"/u);
  assert.match(favoriteSource, /buildFavoriteItemsDialog/u);

  const connectStart = serverSource.indexOf("function bindSessionIdentity(");
  const disconnectStart = serverSource.indexOf(
    "function sendInitialSession(",
    connectStart,
  );
  const connectSource = serverSource.slice(connectStart, disconnectStart);
  assert.match(
    connectSource,
    /store\.savePlayerState\(\s*inventory,\s*clothing,\s*controls,\s*loadedPlayer\.respawn,\s*profile,\s*loadedPlayer\.gems,\s*\);/u,
  );
  assert.match(
    connectSource,
    /Object\.assign\(session, \{[\s\S]*?inventory,\s*favoriteItemIDs,\s*gems: loadedPlayer\.gems,\s*clothing,/u,
  );
});

test("self-Wrench opens a local-only player dashboard with working actions", () => {
  const rawStart = serverSource.indexOf('server.on("raw"');
  const gameStart = serverSource.indexOf(
    "if (type === 4 && data.length >= 60)",
    rawStart,
  );
  const textSource = serverSource.slice(rawStart, gameStart);
  assert.match(
    textSource,
    /fields\.action === "wrench"[\s\S]*?showSandboxPlayerDashboard\(session, fields\.netid \?\? fields\.netID\);/u,
  );

  const dashboardStart = serverSource.indexOf(
    "function handleSandboxPlayerDashboard(",
  );
  const inventoryStart = serverSource.indexOf(
    "function handleInventoryItemAction(",
    dashboardStart,
  );
  const dashboardSource = serverSource.slice(dashboardStart, inventoryStart);
  for (const action of [
    "showCreativeItemBrowser",
    "buildCreativeControlsDialog",
    "buildLocalProfileDialog",
    "showFavoriteItems",
    "repairMainDoor",
    "respawnSession",
    "leaveWorld",
  ]) {
    assert.match(dashboardSource, new RegExp(`${action}\\(`, "u"));
  }
});

test("native wardrobe unequip-all persists and republishes local appearance", () => {
  const rawStart = serverSource.indexOf('server.on("raw"');
  const gameStart = serverSource.indexOf(
    "if (type === 4 && data.length >= 60)",
    rawStart,
  );
  const textSource = serverSource.slice(rawStart, gameStart);
  assert.match(
    textSource,
    /fields\.action === "wardrobe_unequip_all"[\s\S]*?handleWardrobeUnequipAll\(session\);/u,
  );
  const start = serverSource.indexOf("function handleWardrobeUnequipAll(");
  const end = serverSource.indexOf("\nfunction ", start + 10);
  const source = serverSource.slice(start, end);
  assert.match(source, /unequipAllWearables\(session\.clothing\)/u);
  assert.ok(
    source.indexOf("saveSessionPlayer(session)") <
      source.indexOf("sendInventory(session.peer, session)"),
  );
  assert.match(source, /sendPlayerAppearance\(session\)/u);
});

test("native wardrobe preset actions use the exact update event and durable load order", () => {
  const rawStart = serverSource.indexOf('server.on("raw"');
  const gameStart = serverSource.indexOf(
    "if (type === 4 && data.length >= 60)",
    rawStart,
  );
  const textSource = serverSource.slice(rawStart, gameStart);
  assert.match(
    textSource,
    /fields\.action === "wardrobe_preset_load"[\s\S]*?sendWardrobePresetUpdate\(session\);/u,
  );
  assert.match(textSource, /fields\.action === "wardrobe_save_ui"/u);
  assert.match(textSource, /fields\.action === "wardrobe_load_ui"/u);
  assert.match(
    textSource,
    /handleWardrobePresetAction\(session, fields\.action, fields\.preset\);/u,
  );

  const updateStart = serverSource.indexOf("function sendWardrobePresetUpdate(");
  const lifecycleStart = serverSource.indexOf("\nlet enetReady", updateStart);
  const source = serverSource.slice(updateStart, lifecycleStart);
  assert.match(
    source,
    /Variant\.from\(\.\.\.wardrobePresetUpdateArguments\(session\.wardrobePresets\)\)/u,
  );
  assert.match(source, /saveCurrentWardrobePreset\(/u);
  assert.match(source, /session\.store\.saveWardrobePresets\(staged\)/u);
  const saveBranch = /if \(action === "wardrobe_save_ui"\) \{([\s\S]*?)\n  \}/u.exec(source);
  assert.ok(saveBranch, "native Wardrobe Save branch exists");
  assert.ok(
    saveBranch[1].indexOf("session.store.saveWardrobePresets(staged)") <
      saveBranch[1].indexOf("sendWardrobePresetUpdate(session)"),
    "preset Save persists before refreshing the native preview",
  );
  assert.ok(
    source.indexOf("session.store.savePlayerState(") <
      source.indexOf("session.clothing = result.clothing"),
    "preset load persists before publishing the staged clothing",
  );
  assert.ok(
    source.indexOf("session.clothing = result.clothing") <
      source.indexOf("sendInventory(session.peer, session)"),
  );
  assert.match(source, /sendPlayerAppearance\(session\)/u);
});

test("native death and respawn choices persist before exact client apply packets", () => {
  const rawStart = serverSource.indexOf('server.on("raw"');
  const gameStart = serverSource.indexOf(
    "if (type === 4 && data.length >= 60)",
    rawStart,
  );
  const textSource = serverSource.slice(rawStart, gameStart);
  assert.match(textSource, /fields\.action === "setDeath"/u);
  assert.match(textSource, /fields\.action === "setRespawn"/u);
  assert.match(
    textSource,
    /handleAnimationPreferenceAction\(session, fields\);/u,
  );

  const handlerStart = serverSource.indexOf(
    "function handleAnimationPreferenceAction(",
  );
  const handlerEnd = serverSource.indexOf("\nfunction ", handlerStart + 10);
  const handlerSource = serverSource.slice(handlerStart, handlerEnd);
  assert.ok(
    handlerSource.indexOf("session.store.saveAnimationPreferences(staged)") <
      handlerSource.indexOf("session.peer.send("),
    "animation selection is durable before native apply",
  );
  assert.match(handlerSource, /encodeAnimationPreferenceVariant\(/u);

  const initialStart = serverSource.indexOf("function sendInitialSession(");
  const initialEnd = serverSource.indexOf("\nfunction ", initialStart + 10);
  assert.match(
    serverSource.slice(initialStart, initialEnd),
    /animationPreferenceStatePackets\(session\.animationPreferences\)/u,
  );
  assert.match(serverSource, /store\.loadAnimationPreferences\(\)/u);
});

test("online-only visible controls return a local explanation instead of hanging", () => {
  const rawStart = serverSource.indexOf('server.on("raw"');
  const gameStart = serverSource.indexOf(
    "if (type === 4 && data.length >= 60)",
    rawStart,
  );
  const textSource = serverSource.slice(rawStart, gameStart);
  assert.match(
    textSource,
    /fields\.action === "dailyrewardmenu"[\s\S]*?showOfflineFeatureNotice\(session, fields\.action\);/u,
  );
  for (const action of ["UbiclubMenu", "eventmenu", "AccountSecurity"]) {
    assert.match(textSource, new RegExp(`fields\\.action === "${action}"`, "u"));
  }
  assert.match(textSource, /fields\.location === "pausemenu"/u);
  assert.match(textSource, /showOfflineFeatureNotice\(session, fields\.action\)/u);
});

test("every visible native Store entry point opens Too Many Items locally", () => {
  const rawStart = serverSource.indexOf('server.on("raw"');
  const gameStart = serverSource.indexOf(
    "if (type === 4 && data.length >= 60)",
    rawStart,
  );
  const textSource = serverSource.slice(rawStart, gameStart);
  assert.match(
    textSource,
    /fields\.action === "store"[\s\S]*?fields\.location === "pausemenu"[\s\S]*?fields\.location === "gem"[\s\S]*?fields\.location === "bottommenu"[\s\S]*?if \(session\.inWorld\) showCreativeItemBrowser\(session, \{ page: 0 \}\);[\s\S]*?return;/u,
  );
});

test("saved-world floater clicks enter the selected local world", () => {
  const rawStart = serverSource.indexOf('server.on("raw"');
  const gameStart = serverSource.indexOf(
    "if (type === 4 && data.length >= 60)",
    rawStart,
  );
  const textSource = serverSource.slice(rawStart, gameStart);
  assert.match(
    textSource,
    /fields\.action === "validate_world"[\s\S]*?buildWorldValidationMessage\(fields\.name\)[\s\S]*?TextPacket\.from\(3, "world_validate", validation\.body\)/u,
  );
  assert.match(
    textSource,
    /fields\.action === "world_button"[\s\S]*?enterWorld\(session\.peer, fields\.name \|\| ""\);/u,
  );
});

test("local profile routing persists before acknowledging native skin or dialog edits", () => {
  const rawStart = serverSource.indexOf('server.on("raw"');
  const gameStart = serverSource.indexOf(
    "if (type === 4 && data.length >= 60)",
    rawStart,
  );
  const textSource = serverSource.slice(rawStart, gameStart);
  assert.match(
    textSource,
    /type === 2 && fields\.action === "setSkin"\) \{\s*handleNativeSetSkin\(session, fields\);\s*return;/u,
  );

  const persistStart = serverSource.indexOf("function persistLocalProfile(");
  const lockStart = serverSource.indexOf(
    "function handleLockCurrencyDialog(",
    persistStart,
  );
  const profileSource = serverSource.slice(persistStart, lockStart);
  assert.ok(
    profileSource.indexOf("session.store.savePlayerState(") <
      profileSource.indexOf("session.profile = profile"),
    "profile after-image must be durable before authoritative session adoption",
  );
  assert.match(
    profileSource,
    /persistLocalProfile\(session, profile\);\s*acknowledgeLocalProfile\(session, acknowledgement\)/u,
  );
  assert.match(profileSource, /buildLocalProfileDialog/u);
});

test("persisted profile values feed login identity, OnSpawn level, and base skin", () => {
  const initialStart = serverSource.indexOf("function sendInitialSession(");
  const worldMenuStart = serverSource.indexOf("function showWorldMenu(", initialStart);
  assert.match(
    serverSource.slice(initialStart, worldMenuStart),
    /const displayName = session\.profile\.displayName/u,
  );

  const appearanceStart = serverSource.indexOf("function resolveSessionCharacterProfile(");
  const grantStart = serverSource.indexOf("function grantCreativeStack(", appearanceStart);
  assert.match(
    serverSource.slice(appearanceStart, grantStart),
    /skinColor: session\.profile\.skinColor/u,
  );

  const enterStart = serverSource.indexOf("function enterWorld(");
  const tileStart = serverSource.indexOf("function sendTileUpdate(", enterStart);
  assert.match(
    serverSource.slice(enterStart, tileStart),
    /level\|\$\{session\.profile\.level\}/u,
  );
});

test("native Spotlight wrench returns are routed through the guarded local handler", () => {
  const dialogNamesStart = serverSource.indexOf(
    "const LOCAL_INTERACTIVE_DIALOG_NAMES",
  );
  const creativeNamesStart = serverSource.indexOf(
    "const LOCAL_CREATIVE_DIALOG_NAMES",
    dialogNamesStart,
  );
  assert.match(
    serverSource.slice(dialogNamesStart, creativeNamesStart),
    /SPOTLIGHT_DIALOG_NAME/u,
  );

  const tileStart = serverSource.indexOf("function handleTileChange(");
  const spotlightHandlerStart = serverSource.indexOf(
    "function handleSpotlightDialog(",
    tileStart,
  );
  const interactiveStart = serverSource.indexOf(
    "function handleInteractiveDialog(",
    spotlightHandlerStart,
  );
  const tileSource = serverSource.slice(tileStart, spotlightHandlerStart);
  assert.match(
    tileSource,
    /isSpotlightTile\(tile\)[\s\S]*?buildSpotlightDialog\(tile, x, y, \{[\s\S]*?activeSpotlightTileIndex\(session\) === x \+ y \* world\.width/u,
  );

  const handlerSource = serverSource.slice(
    spotlightHandlerStart,
    serverSource.indexOf("function pendingLockAcceptance(", spotlightHandlerStart),
  );
  assert.match(
    handlerSource,
    /applySpotlightDialogReturn\(tile, fields, \{\s*active,\s*localNetID: session\.avatarNetID,/u,
  );
  assert.match(handlerSource, /session\.spotlightTileIndex = tileIndex/u);
  assert.match(handlerSource, /session\.spotlightTileIndex = null/u);
  const rejectedBranch = /if \(!result\.accepted\) \{([\s\S]*?)\n\s*return;\s*\}/u.exec(
    handlerSource,
  );
  assert.ok(rejectedBranch, "rejected Spotlight branch exists");
  assert.doesNotMatch(
    rejectedBranch[1],
    /sendTileUpdate/u,
    "a rejected no-op must not clear the exact client's active runtime target",
  );
  assert.doesNotMatch(
    handlerSource,
    /session\.store\.(?:saveWorld|savePlayerState)/u,
    "a Spotlight target must never enter a persistent after-image",
  );

  const interactiveEnd = serverSource.indexOf(
    "const result = stageInteractiveDialogReturn(",
    interactiveStart,
  );
  const guardedDispatch = serverSource.slice(interactiveStart, interactiveEnd);
  assert.match(
    guardedDispatch,
    /context\.worldName !== session\.worldName[\s\S]*?context\.dialogName !== fields\.dialog_name[\s\S]*?context\.x !== dialogCoordinate\(fields\.tilex\)[\s\S]*?context\.y !== dialogCoordinate\(fields\.tiley\)/u,
  );
  assert.match(
    guardedDispatch,
    /fields\.dialog_name === SPOTLIGHT_DIALOG_NAME\) \{\s*handleSpotlightDialog\(session, fields, context\);\s*return;/u,
  );
});

test("Spotlight is one-active, session-ephemeral, and layered onto resolved powers", () => {
  const appearanceStart = serverSource.indexOf("function resolveSessionCharacterProfile(");
  const grantStart = serverSource.indexOf(
    "function grantCreativeStack(",
    appearanceStart,
  );
  const appearanceSource = serverSource.slice(appearanceStart, grantStart);
  assert.match(
    appearanceSource,
    /const resolvedProfile = resolveWearableEffects\([\s\S]*?return layerSpotlightCharacterState\(\s*resolvedProfile,\s*activeSpotlightTileIndex\(session\) !== null,\s*\)/u,
  );

  const handlerStart = serverSource.indexOf("function handleSpotlightDialog(");
  const handlerEnd = serverSource.indexOf(
    "function handleInteractiveDialog(",
    handlerStart,
  );
  const handlerSource = serverSource.slice(handlerStart, handlerEnd);
  assert.match(handlerSource, /const previousActiveIndex = activeSpotlightTileIndex\(session\)/u);
  assert.match(
    handlerSource,
    /previousActiveIndex !== tileIndex[\s\S]*?sendTileUpdate\(\s*session,\s*previousActiveIndex % world\.width,\s*Math\.floor\(previousActiveIndex \/ world\.width\),\s*\)[\s\S]*?session\.spotlightTileIndex = tileIndex/u,
    "switching targets must clear the old exact-client TileExtra first",
  );
  assert.match(
    handlerSource,
    /session\.spotlightTileIndex = null;[\s\S]*?sendTileUpdate\(session, context\.x, context\.y\)/u,
    "Off must refresh discriminator 22 so the client clears its runtime target",
  );

  const leaveStart = serverSource.indexOf("function leaveWorld(");
  const leaveEnd = serverSource.indexOf("\nfunction dialogCoordinate(", leaveStart);
  assert.match(
    serverSource.slice(leaveStart, leaveEnd),
    /session\.spotlightTileIndex = null/u,
  );
  const enterStart = serverSource.indexOf("function enterWorld(");
  const enterEnd = serverSource.indexOf("\nfunction sendTileUpdate(", enterStart);
  const enterSource = serverSource.slice(enterStart, enterEnd);
  assert.ok(
    enterSource.indexOf("session.spotlightTileIndex = null") <
      enterSource.indexOf("session.store.loadWorld(name)"),
    "world entry clears the target before loading even the same world",
  );
  const connectStart = serverSource.indexOf('server.on("connect"');
  const disconnectStart = serverSource.indexOf(
    'server.on("disconnect"',
    connectStart,
  );
  assert.match(
    serverSource.slice(serverSource.indexOf("function bindSessionIdentity("), serverSource.indexOf("function sendInitialSession(")),
    /spotlightTileIndex: null/u,
  );
  const rawStart = serverSource.indexOf('server.on("raw"', disconnectStart);
  assert.match(
    serverSource.slice(disconnectStart, rawStart),
    /session\.spotlightTileIndex = null[\s\S]*?sessions\.delete\(netID\)/u,
  );
});

test("every authoritative update of the active Spotlight coordinate clears its target", () => {
  const singleUpdateStart = serverSource.indexOf("function sendTileUpdate(");
  const batchUpdateStart = serverSource.indexOf(
    "function sendTileUpdates(",
    singleUpdateStart,
  );
  const singleUpdateSource = serverSource.slice(
    singleUpdateStart,
    batchUpdateStart,
  );
  assert.ok(
    singleUpdateSource.indexOf("clearSessionSpotlightAt(observer, x, y)") <
      singleUpdateSource.indexOf("observer.peer.send("),
    "even unchanged single-tile resyncs clear the matching runtime target",
  );

  const updatesStart = serverSource.indexOf("function sendTileUpdates(");
  const updatesEnd = serverSource.indexOf(
    "\nfunction sendAreaLockVisualization(",
    updatesStart,
  );
  const updatesSource = serverSource.slice(updatesStart, updatesEnd);
  assert.match(
    updatesSource,
    /const uniqueIndices = new Set\(indices\);[\s\S]*?clearSessionSpotlightForTileIndices\(session, uniqueIndices\);[\s\S]*?for \(const index of uniqueIndices\)/u,
    "affected-index batches must clear an active Spotlight before refreshing its record",
  );

  const placeStart = serverSource.indexOf("function placeAuditedWorldItem(");
  const rectangleStart = serverSource.indexOf(
    "function editWorldRectangle(",
    placeStart,
  );
  const directSource = serverSource.slice(placeStart, rectangleStart);
  assert.ok(
    directSource.indexOf("session.store.saveWorld(session.world)") <
      directSource.indexOf("clearSessionSpotlightAt(session, x, y)"),
    "direct placement persists before clearing the transient target",
  );
  assert.match(
    directSource,
    /session\.spotlightTileIndex === x \+ y \* session\.world\.width/u,
  );

  const undoStart = serverSource.indexOf("function undoWorldEdit(", rectangleStart);
  const rectangleSource = serverSource.slice(rectangleStart, undoStart);
  assert.match(
    rectangleSource,
    /result\.changedTileIndices\.includes\(session\.spotlightTileIndex\)[\s\S]*?clearSessionSpotlight\(session\)/u,
  );

  const tileStart = serverSource.indexOf("function handleTileChange(");
  const dialogStart = serverSource.indexOf(
    "function handleSpotlightDialog(",
    tileStart,
  );
  const tileSource = serverSource.slice(tileStart, dialogStart);
  assert.match(
    tileSource,
    /session\.world = session\.store\.saveWorld\(stagedBreak\.afterWorld\);[\s\S]*?clearSessionSpotlightAt\(session, x, y\)/u,
  );
  const ordinaryPlacement = tileSource.lastIndexOf(
    "const ownedPlacement =",
  );
  const ordinarySource = tileSource.slice(ordinaryPlacement);
  assert.match(
    ordinarySource,
    /session\.store\.saveWorld\(world\);[\s\S]*?session\.spotlightTileIndex === x \+ y \* world\.width[\s\S]*?clearSessionSpotlightAt\(session, x, y\)/u,
    "foreground or background record changes clear the exact-client runtime target",
  );
});
