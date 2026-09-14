import assert from "node:assert/strict";
import test from "node:test";
import { textFields } from "../src/protocol-text.mjs";

test("parses ordinary and delimiter-prefixed client action fields", () => {
  assert.deepEqual(
    textFields("action|input\n|text|/item World Lock 20\n"),
    { action: "input", text: "/item World Lock 20" },
  );
});

test("preserves delimiters inside field values", () => {
  assert.deepEqual(textFields("action|dialog_return\ntext|A|B|C"), {
    action: "dialog_return",
    text: "A|B|C",
  });
});
