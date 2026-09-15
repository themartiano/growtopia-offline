import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const serverSource = readFileSync(
  new URL("../src/server.mjs", import.meta.url),
  "utf8",
);

test("Transmutabooth wrench path opens the guarded custom dialog", () => {
  assert.match(
    serverSource,
    /LOCAL_INTERACTIVE_DIALOG_NAMES = new Set\([\s\S]*?TRANSMUTABOOTH_DIALOG_NAME/u,
  );
  const tileStart = serverSource.indexOf("function handleTileChange(");
  const dialogStart = serverSource.indexOf(
    "function handleTransmutaboothDialog(",
    tileStart,
  );
  const tileSource = serverSource.slice(tileStart, dialogStart);
  assert.match(
    tileSource,
    /if \(item\?\.id === 32\)[\s\S]*?isTransmutaboothTile\(tile\)[\s\S]*?buildTransmutaboothDialog\(/u,
  );
  assert.doesNotMatch(tileSource, /transmutation controls are not implemented/u);

  const interactiveStart = serverSource.indexOf(
    "function handleInteractiveDialog(",
    dialogStart,
  );
  const interactiveEnd = serverSource.indexOf(
    "\nfunction cleanDialogButton(",
    interactiveStart,
  );
  const interactiveSource = serverSource.slice(interactiveStart, interactiveEnd);
  assert.ok(
    interactiveSource.indexOf("context.dialogName !== fields.dialog_name") <
      interactiveSource.indexOf(
        "fields.dialog_name === TRANSMUTABOOTH_DIALOG_NAME",
      ),
    "world/tile/dialog context is revalidated before the player-only handler",
  );
});

test("permanent sidecar is loaded into each local session", () => {
  const connectStart = serverSource.indexOf("function bindSessionIdentity(");
  const disconnectStart = serverSource.indexOf(
    "function sendInitialSession(",
    connectStart,
  );
  const source = serverSource.slice(connectStart, disconnectStart);
  assert.match(
    source,
    /const transmutationLinks = store\.loadTransmutationLinks\(\)/u,
  );
  assert.match(source, /Object\.assign\([\s\S]*?transmutationLinks,/u);
});

test("native link event precedes clothing refresh on entry and edits", () => {
  const syncStart = serverSource.indexOf("function sendTransmutationLinks(");
  const syncEnd = serverSource.indexOf("\nfunction saveSessionPlayer(", syncStart);
  const syncSource = serverSource.slice(syncStart, syncEnd);
  assert.match(syncSource, /Variant\.from\(\s*TRANSMUTATION_LINK_EVENT,/u);
  assert.match(
    syncSource,
    /permanentTransmutationEventStrings\(session\.transmutationLinks/u,
  );

  const enterStart = serverSource.indexOf("function enterWorld(");
  const enterEnd = serverSource.indexOf("\nfunction sendTileUpdate(", enterStart);
  const enterSource = serverSource.slice(enterStart, enterEnd);
  assert.ok(
    enterSource.indexOf("sendTransmutationLinks(session)") <
      enterSource.indexOf("sendPlayerAppearance(session)"),
  );

  const editStart = serverSource.indexOf("function handleTransmutaboothDialog(");
  const editEnd = serverSource.indexOf("\nfunction handleInteractiveDialog(", editStart);
  const editSource = serverSource.slice(editStart, editEnd);
  const save = editSource.indexOf("session.store.saveTransmutationLinks(");
  const event = editSource.indexOf("sendTransmutationLinks(session)", save);
  const inventory = editSource.indexOf("sendInventory(session.peer, session)", event);
  const appearance = editSource.indexOf("sendPlayerAppearance(session)", inventory);
  assert.ok(save >= 0 && event > save && inventory > event && appearance > inventory);
  assert.doesNotMatch(
    editSource.slice(save, event),
    /savePlayerState|saveWorldAndPlayerState/u,
  );
});
