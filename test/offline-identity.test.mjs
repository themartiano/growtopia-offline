import test from "node:test";
import assert from "node:assert/strict";
import { OFFLINE_REFRESH_TOKEN, isLocalLoginRequest } from "../src/offline-identity.mjs";
import { textFields } from "../src/protocol-text.mjs";

test("the captured token-only client login uses a proven local profile", () => {
  const fields = textFields(`protocol|225\nltoken|${OFFLINE_REFRESH_TOKEN}\nplatformID|2\nadc|1\n`);
  assert.equal(isLocalLoginRequest(fields, "BuilderTwo"), true);
  for (const profile of [null, undefined, "", "bad/name"]) {
    assert.equal(isLocalLoginRequest(fields, profile), false);
  }
});

test("token login requires the local synthetic token, even with a name field", () => {
  for (const token of ["", "online-token", `${OFFLINE_REFRESH_TOKEN}x`]) {
    assert.equal(isLocalLoginRequest({ ltoken: token }, "BuilderTwo"), false);
    assert.equal(isLocalLoginRequest({ ltoken: token, tankIDName: "BuilderTwo" }, "BuilderTwo"), false);
  }
  assert.equal(isLocalLoginRequest({ action: "enter_game" }, "BuilderTwo"), false);
  assert.equal(isLocalLoginRequest({ protocol: "225" }, "BuilderTwo"), false);
  assert.equal(isLocalLoginRequest({ tankIDName: "BuilderTwo" }, null), true);
});
