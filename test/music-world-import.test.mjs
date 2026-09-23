import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { parseMusicFile, convertMusicWorld } from "../src/music-world-import.mjs";
import { buildInitialWorldMenu } from "../src/planner-world-menu.mjs";
import { sanitizeBasicWorld } from "../src/sandbox-protocol.mjs";
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const text = (columns, bpm = 100) => `%cernmusicsim;\nbpm=${bpm}\n${columns.join("\n")}\n`;
function binary() {
  const header = Buffer.from([71,77,83,70,1,15,120,0,2,0,14,0]);
  const cells = Buffer.alloc(28); cells[0] = 1; cells[1] = 15; cells[26] = 12; cells[27] = 13;
  const rack = Buffer.from([1,13,4,7,23,0,0,0,0,0,75]);
  return Buffer.concat([header,cells.subarray(0,2),rack,cells.subarray(2),Buffer.from("META\0FSMG")]);
}

test("legacy note tokens preserve pitch, accidentals, instrument case and all four staff bands", () => {
  const columns = Array(400).fill(",,,,,,,,,,,,,");
  columns[0] = "PB-,Pc-,fD-,FC-,sE#,lgb"; columns[99] = "Pc-"; columns[100] = "PB-"; columns[399] = "Pc-";
  const { world, report } = convertMusicWorld(text(columns), { name: "MyMusic", itemLookup, ownerUserID: 7 });
  assert.equal(world.tileAt(0,0).bg,420); assert.equal(world.tileAt(0,13).bg,420);
  assert.equal(world.tileAt(0,5).bg,5726);
  assert.equal(world.tileAt(0,6).bg,5370);
  assert.equal(world.tileAt(0,4).bg,6032);
  assert.equal(world.tileAt(0,9).bg,7222);
  assert.equal(world.tileAt(99,13).bg,420); assert.equal(world.tileAt(0,14).bg,420); assert.equal(world.tileAt(99,55).bg,420);
  assert.equal(world.tileAt(4,56).extra.ownerUserID,7); assert.deepEqual(world.tileAt(4,56).extra.accessIDs,[-100]);
  assert.equal(world.tileAt(2,56).fg,6); assert.equal(world.tileAt(2,57).fg,8);
  assert.equal(report.blocks,9); assert.equal(sanitizeBasicWorld(world,itemLookup),0);
});

test("GMSF preserves natural-note rows, five-note rack format, volume and repeats", () => {
  const song = parseMusicFile(binary());
  assert.equal(song.bpm,120);
  assert.deepEqual(song.cells, [
    {row:0,column:0,itemID:420},
    {row:0,column:1,itemID:4632,extra:{notes:"Pc-Bb-VB-",volumeRaw:75}},
    {row:13,column:0,itemID:4640},{row:13,column:1,itemID:4642},
  ]);
  const {world} = convertMusicWorld(binary(),{name:"RACKSONG",itemLookup});
  assert.equal(world.tileAt(0,0).bg,420); assert.equal(world.tileAt(1,0).fg,4632);
  assert.equal(world.serializeTile(1,0).subarray(8).toString("hex"),"38090050632d42622d56422d4b000000");
  assert.equal(world.tileAt(0,13).bg,4640); assert.equal(world.tileAt(1,13).bg,4642);
});

test("invalid files, oversized songs, unsupported rack notes and collisions fail explicitly", () => {
  for (const source of ["", "not music", text(["Pc-"],19),text(["Pc-"],201),text(["QQ-"]),text(["Pc-,Bc-"]),text(Array(401).fill("Pc-")),text([""]),binary().subarray(0,20)]) assert.throws(()=>parseMusicFile(source));
  for (const [offset,value] of [[4,2],[10,15],[12,255],[14,14],[15,14],[24,101]]) {
    const data=binary();data[offset]=value;assert.throws(()=>parseMusicFile(data),String(offset));
  }
  assert.throws(()=>parseMusicFile(Buffer.concat([binary(),Buffer.from("extra")])));
  assert.throws(()=>convertMusicWorld(text(["Pc-"]),{name:"../BAD",itemLookup}));
  assert.throws(()=>convertMusicWorld(text(["Pc-"]),{name:"OK",itemLookup,ownerUserID:0}));
});

test("music presets are suggested on first visit and respect hidden worlds", () => {
  const names=["MUSICFROGPARKOUR","MUSICSEASHANTY2","CUSTOM"];
  const menu=buildInitialWorldMenu(names,{history:{recent:[]},hiddenNames:["MUSICSEASHANTY2"]});
  assert.match(menu,/Music Worlds/);assert.match(menu,/MUSICFROGPARKOUR/);assert.doesNotMatch(menu,/MUSICSEASHANTY2|CUSTOM/);
  assert.match(buildInitialWorldMenu(names,{history:{recent:["CUSTOM"]}}),/CUSTOM/);
});

for (const preset of JSON.parse(readFileSync(new URL("../src/music-presets.json",import.meta.url)))) {
  const path=new URL(`../runtime/music-presets/${preset.file}`,import.meta.url);
  test(`pinned ${preset.name} imports without substitutions`,{skip:!existsSync(path)},()=>{
    const bytes=readFileSync(path);assert.equal(createHash("sha256").update(bytes).digest("hex"),preset.sha256);
    const {world,report}=convertMusicWorld(bytes,{name:preset.name,itemLookup});
    assert.ok(report.blocks>100);assert.equal(world.width,100);assert.equal(world.height,60);
    assert.equal(sanitizeBasicWorld(world,itemLookup),0);
  });
}
