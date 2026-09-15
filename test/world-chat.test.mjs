import assert from "node:assert/strict";
import test from "node:test";
import { MAX_WORLD_CHAT_CHARACTERS, planWorldChat, planRoleplayChat } from "../src/world-chat.mjs";

function decode(payload) {
  const values = [];
  let offset = 1;
  for (let index = 0; index < payload[0]; index++) {
    assert.equal(payload[offset++], index);
    const type = payload[offset++];
    if (type === 9) { values.push(payload.readInt32LE(offset)); offset += 4; }
    else {
      assert.equal(type, 2);
      const length = payload.readUInt32LE(offset); offset += 4;
      values.push(payload.subarray(offset, offset + length).toString("utf8")); offset += length;
    }
  }
  assert.equal(offset, payload.length, "every encoded byte belongs to one field");
  return values;
}
const chat = (text, changes = {}) => planWorldChat({ text, displayName: "Alice", avatarNetID: 7, inWorld: true, ...changes });

test("world chat uses the speaking avatar and keeps Unicode intact in native string fields", () => {
  const result = chat("  Olá 世界 🌱  ");
  assert.equal(result.accepted, true);
  assert.deepEqual(decode(result.bubble), ["OnTalkBubble", 7, "CP:0_PL:0_OID:_player_chat=Olá 世界 🌱"]);
  assert.deepEqual(decode(result.console), ["OnConsoleMessage", "CP:0_PL:0_OID:_CT:[W]_ `6<`wAlice``>`` `$Olá 世界 🌱``"]);
});

test("world chat rejects lobby, empty, command and invalid actor inputs", () => {
  for (const text of ["", " \t\r\n ", "/item Dirt 200", "/", "/123"]) assert.equal(chat(text).accepted, false);
  for (const avatarNetID of [0, -1, NaN, 1.5, 0x80000000]) assert.equal(chat("hello", { avatarNetID }).accepted, false);
  assert.equal(chat("hello", { inWorld: false }).accepted, false);
});

test("chat removes control characters and bounds code points without cutting a Unicode sequence", () => {
  assert.equal(decode(chat("a\0b\nc\x7fd").bubble)[2], "CP:0_PL:0_OID:_player_chat=a b c d");
  const message = "🌱".repeat(MAX_WORLD_CHAT_CHARACTERS) + "discarded";
  assert.equal(decode(chat(message).bubble)[2], `CP:0_PL:0_OID:_player_chat=${"🌱".repeat(MAX_WORLD_CHAT_CHARACTERS)}`);
  assert.equal(decode(chat("lone \ud800").bubble)[2], "CP:0_PL:0_OID:_player_chat=lone �");
});

test("world chat preserves server-supplied title and lock name markup without decorating the message", () => {
  for (const formattedName of ["`2Alice``", "`^Alice``", "`4Dr. Alice of Legend``"]) {
    const result = chat("Olá 🌱", { formattedName });
    assert.equal(decode(result.console)[1], `CP:0_PL:0_OID:_CT:[W]_ \`6<${formattedName}>\`\` \`$Olá 🌱\`\``);
    assert.deepEqual(decode(result.bubble), ["OnTalkBubble", 7, "CP:0_PL:0_OID:_player_chat=Olá 🌱"]);
  }
});


test("roleplay chat encodes the current named action in both channels with the native bubble flag", () => {
  const action=planRoleplayChat({text:"looks around",displayName:"Alice",formattedName:"`2Dr. Alice``",avatarNetID:7,inWorld:true});
  assert.deepEqual(decode(action.console),["OnConsoleMessage","CP:0_PL:0_OID:__CT:[W]_ `6<```2Dr. Alice`` `#looks around```6>``"]);
  assert.deepEqual(decode(action.bubble),["OnTalkBubble",7,"player_chat= `6<```0`2Dr. Alice`` `#looks around```6>``",0]);
});
test("roleplay chat enforces the reference input boundary and never broadcasts lobby actions", () => {
  const input={text:"a".repeat(120),displayName:"A",avatarNetID:1,inWorld:true};
  assert.equal(planRoleplayChat(input).accepted,true);
  for(const text of ["", "   ", "a".repeat(121), "hello\nworld", "hello 🌱", "{"])assert.equal(planRoleplayChat({...input,text}).accepted,false);
  assert.equal(planRoleplayChat({...input,inWorld:false}).accepted,false);
  assert.equal(planRoleplayChat({...input,avatarNetID:0}).accepted,false);
});
