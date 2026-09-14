import { createHash } from "node:crypto";

/**
 * Exact seed-splice recipe facts for the pinned v5.33 client catalogue.
 *
 * The payload is 951 little-endian u16 triples in ascending result-seed order:
 *   resultSeedID, ingredientSeedID1, ingredientSeedID2
 *
 * It is the stable intersection of schema-23+ catalogue recipes from
 * StileDevs/itemsdat-archive commit 5815d9af08d5457609df426afe38e763d730b304:
 *   v5.36  370332408d4ccc55ce523174d9db7b432fd9c7f425f5eba8450e8d7ece9eefde
 *   v5.46  e241d0e46fb9909e7a4db1fe031621a7fa93f722e4fad2b96e712f1c337dab62
 *   v5.47  29546e1de825adf5fb90eec6c4d67f691b3d393e67c38268051dad7482a30e63
 *
 * Only triples whose three IDs still have the same ID/name/type in the pinned
 * schema-22 Mac catalogue are included. Keeping the factual u16 table separate
 * avoids replacing the exact client's item database or requiring network I/O.
 */

export const SEED_SPLICE_RECIPE_COUNT = 951;
export const SEED_SPLICE_RECIPE_SHA256 =
  "b3c56a185b8a2d9d3877fa74adc4cfe8fc377e139a07a502225ee7e0d6caef9e";
export const SEED_SPLICE_RECIPE_SOURCE = Object.freeze({
  archiveCommit: "5815d9af08d5457609df426afe38e763d730b304",
  pinnedCatalogSha256:
    "399595bd7a8f14025497a2920e6e2d1125587b370c3bd9976c675e32c1ac546d",
  versions: Object.freeze({
    "5.36":
      "370332408d4ccc55ce523174d9db7b432fd9c7f425f5eba8450e8d7ece9eefde",
    "5.46":
      "e241d0e46fb9909e7a4db1fe031621a7fa93f722e4fad2b96e712f1c337dab62",
    "5.47":
      "29546e1de825adf5fb90eec6c4d67f691b3d393e67c38268051dad7482a30e63",
  }),
});
export const EXCLUDED_SEED_SPLICE_RESULT_IDS = Object.freeze([
  15_173, 15_875, 15_927, 16_071, 16_073, 16_103,
]);

const PACKED_RECIPE_BASE64 = [
  "DQADAA8AEQADAAsAFQAPAAsAFwARAAMAGQANABUAGwANAAMAHQAFABkAHwANADcAIwCnADkAJQARALEAJwClAL8AKQAPALkA",
  "KwALAKcALQARAKsALwDBAGcAMQCzAAsAMwAbAb8ANQARAA0ANwA5ADUAOQALAAUAOwA3ADUAPQAfAKMAPwC7AKcAQQBrAB8A",
  "QwCnAMMARQADALkARwCjAK8ASQDBAKcASwC1AMMATQANAKcATwB3AKUAUQCrAHMAUwC9ALEAVQDBALEAVwC3AB0AWQC3AL8A",
  "WwCvABEAXQC5AMkAXwCjAGkAYQCrAMUAYwA9AA8AZQADAAUAZwBlABEAaQALAA0AawAbALkAbQA1AKkAbwCvADUAcwA3AD8A",
  "dQALABEAdwB1AKcAeQC7AHMAewCrAMMAfQCrAMEAfwAFAKMAgQCvAHMAgwAFAKsAhQBBAK8AhwBBAGUAiQARAHMAiwA3AKsA",
  "jQC5ABEAjwDDABEAkQA5AKkAkwCvADcAlQA3ADsAlwCzAHMAmQAXAHMAmwC9AHMAnQDHAHMAnwBlAHMAoQAFALsAowAdAGkA",
  "pQB1AAsApwB1AA8AqQB1AMMAqwB1AAUArQB1AL0ArwB1ABcAsQB1ABEAswB1ADkAtQB1AMUAtwCrALUAuQB1AAMAuwC3AD0A",
  "vQC/ABcAvwARAAUAwQC9AL8AwwAPABEAxQDBAMMAxwA1ABcAyQCxALMA0QAPAHcA0wCnAKkA1QCzAMEA1wCnAK8A2QCvAKkA",
  "2wBnAGsA3QC1AEEA3wBnAGUA4QAfAA0A5wBrAKkA6QCpAMEA6wCrAKkA7QAFAKUA7wAFAKkA8QDdAHMA9wAtAUEA+QAFAKcA",
  "+wD5AK8A/QBtAB8A/wDdALsAAQEFAXMAAwGpAHMABQG7AK8ACQHbAKkACwGnAD0ADQEJAbcADwEbABEAEQHfABEAGQHbAMMA",
  "GwGpAK0AHQE3APkAHwH5AAUBIQHnADkAIwErAacAJQErAbcAJwErAbUAKQErAbkAKwG7APkALQHnAG8ALwEdARkBMQEbAR0B",
  "MwE1AR8BNQG3AK0ANwH3ADcAOQFBAcMAOwFBAf0APQEtAd8APwEFAQcBQQEfAacAQwH/AKcARQH/AKUARwE1AeEASQE5AMUA",
  "SwHBAKMATQFLAQMATwFHATUBUQELAKUAUwFJAasAVQEfAQUBVwHHAMMAWQErAT8AWwF/ALEAXQGBAL0AYQHFALcAYwFRARkA",
  "ZQGtABcAZwGzAGkBaQGtABkBcQEDABcAcwEDAGUAdQEDAMMAdwEDAGkAeQEDABUAewEDADkAfQEFAA8AfwFDAeEAjwFFAX0B",
  "kQGPAQkBkwGPAR0BlQGPAcMAlwGPAcUAmwFJAWcBnQF5AakAnwGdAbUAoQGfAaMAowGfAQsApQGdAbEApwGlAaMAqQGlAQsA",
  "qwGdAbkArQGxARkArwGtAR0BsQG1AHsBtQFNAXEBtwHnALEAuQFnATkAvQG5ATsAvwFpAVMBwQF5ARkBwwG9AZsBxQG7AD0A",
  "xwFHARcAyQFPAaUAywEfAN8AzQGxAd8AzwF/AacA0QF/Ab0A0wF/Ab8A1QF/AckA1wF/AX0B2QF/AaMA2wF/ARcA3QF/AQUA",
  "3wF/AaUA4QF/AUEA4wEZAK0A5QEZAFMB5wEZAH8A6QGtAcUA6wGtAYEA7QHlAakA7wHnAakA8QFJAa8B8wFjArUB9QFjAhcA",
  "9wFjAm8A+QFjAscA+wFjAhsB/QFjAmUC/wFjAqsAAQJjAq0AAwJjAq8ABQJjArEABwJjArMACQJjArUACwJjArcADQJjAsEA",
  "DwKxAbsAIQKtAEMBIwK1AEUBJQI5ALMAJwLLATUBKQJlAOMBKwLlAWcALQKlAEcBLwKrAEcBMQKtAEcBMwKvAEcBNQKxAEcB",
  "NwKzAEcBOQK1AEcBOwK3AEcBQQK3ASsBRQIPAA0ARwInAmkBUwIrAuMBVQIFAcsBVwI9AMcBWQI7AkUCWwLdAD8AXQIFAQkB",
  "XwJ5AR8AYQLfARUAZQLbADUAZwJjAvkAaQJjAr0BbQK3Aa0AbwK7AGUCcQIPAsMAcwIdAaUAiwItAm0AjQLbAK0AjwKrAHUA",
  "kQLlAbsAkwJlAosClwLhABUAmQIDAkkBmwJNAVEBnQKbAmkBnwKvAGUAowKlAEEApQLFAI8CpwIvAjkCqQJRAREAqwIrAX0B",
  "rQK3AaMArwKtAj0AsQItArkBswKfAlcCtwIDAHEBuQIVAAUA1QJfApkC1wJLAbcB2QJnASUC2wJzAjsC3wJvAj8A5QIlArcA",
  "5wJzAlMB8QIFAasB8wKxACUC9QL3AjMC9wLnAv0A+wKvArsABwPNASsCCQPXAl8CDQMdAK0ADwPFAKUCEQOxApsCEwMNA6cB",
  "FQOpAqMAFwM1AjcCGwOxAT0AHQOxAbkBHwOxAWUCIQMTAy0CIwPlAgcBMQOxArkCMwN/AFUBNwNrALMAOQO5AVUCOwMHAdcC",
  "PQMHAWkBQQNTA08DTwPBADcDVQNtAF8CVwO1AQUCWwNlAg0AXQM9AJ8CXwNtAuMBYQNxAqUCYwM5A7kAaQMtAdkCcQMRALsB",
  "dQN5AasAdwMNAHUDeQOrADUAewNxA4EAfQNfAjkCfwNdAxsAgQNfA70AkQM5Aw0DoQMJAxMDtQPNAZMCuQOPAf8BuwNPA0UC",
  "wwOPAnEBzQM9ALMB1wNlAE8B2wMZAOMD3QOpAn8A3wOrAjEC4QPlArcB4wOPAqUA5QNZA+EA5wNvAisC6wM3Ay8C7wO1AJEC",
  "/QPZAusD/wO7AeUBAQTDA+cDAwQbAQkCBQSxAa8CCQQtAQMCCwQHAnECDwS7AeUDEQQPBA0AEwQPBBUAFwQJARsAGQRLAR8B",
  "GwQpAp0BHQTXA7cATQSdAs0DTwRXAzUAUQTtA8EAUwRfAs0DVQRTBBcAVwRJAQkCWQRJAQcCXQQtAasAXwQbAUUCYQSpAIUE",
  "YwTDA0UCZQShAUEDZwQZAIUEaQS5A+UBawRVBDkAcwRvBG0EdQR5AQcDdwRXBFkEeQTJAaUAewRxAqUAgwRtAt0DhQSpAEcB",
  "hwSnAEcBiQSDBDcAjQRFAeUC6QQZAVsD6wRDAQ0DEwUPBOUDFQXJAbEDFwVjA3cDGQVnAHkDGwVtBHMEHQVRBBkFIQVPBMEA",
  "IwWNAhcEJQVrBK0AKwVpALEDLQVvBCsFLwUrBSsBMQVXA0sBMwVPBBMFNQUBAhsBNwWxAhsFOwWxAnEDPQW5AFkEPwW5AFcE",
  "QQW5ARcFQwVBBf0ARQVBBRUERwVFBUMFSQWRA40ETQULALkBTwWpAHkDUwVdA7sDWQW5ATcDWwWbAWcAXQUdBbkCXwU3A3ED",
  "YQUhAiMCZwX9AFMBawUvBS0FbQUvBV8CbwVVAvUCcQUvBbkAjQWxAl8CjwUlAvcAkwXbA6sAlQXbA68AlwUTBAkCmQV1A3ME",
  "mwUTA90DpwXbA4UEqQVBABEEqwXpBMkArQWPBQsCrwVpA3cAsQUdBQUBvQUdBTsDwQUJA6kFxQUtAWkBxwUtAWcByQU3AP8B",
  "2wVBA7cA3QVBA60A3wVNBbMA4QVBALkA7QUrATkA7wW9AbsA8QXHAYUE8wXlAh0F9QWHBK8A9wWHBJkC+QVvAgMG+wVVAgEG",
  "EwZjAv8BFQZjAgECFwZjAgMCGQZjAgUCGwZjAgcCHQZjAgkCHwZjAgsCNQYdAQcDNwZLBk0GOQbzBSsBOwbJBS8CPwaVBeUC",
  "QQY7BtsARQarBW0ERwapBS0CSQaJBIMESwYlAqsATQYlArUAUQZTBo0FUwb1AvcCVwZTBq0BYQahA5kFcwZvBhMGdQZvBhsG",
  "dwb5AC8CeQYRA1MGewZTBq8BiQY9AzsDkwY3As0DlQYXBJkFlwZNBE0BmQbJBZUGmwbJBU0Bnwa1AV8DoQa1Aa8Cowa1AQUB",
  "pQa1ATEFpwa1AR8Bqwa7AfEFrQafAvkFtQYtBd8AtwaxAR0BuQZ/AKUAuwYBAisFvQYJA6sBvwbHABkEwQajAV0DwwY/AKkB",
  "xQahAV8DyQapAm8C0Qa5AEcB1QZfBr8G2QYnApcF2wapBYcE3QatAKcA4wZJAQkD5wYtAU8D6QZvBh0G6wabAccA7QZTAf8B",
  "7wZnAE0B8QbvBsEG/wb7Bv0GBwcVBAEGCQcTBBcGCwdZBPkALwflAqcAMQfnAacAMwf/AdkGNQezAecBNwePAhsAOQcrATcA",
  "OwcTBu0GPQeVBv8APweVBt0GQQcLAh8GQwdrBKsARQe1AAkCRwevAR0BSQfRBkUCTwdHAb8AmwdBBRcFowexAc8D1QdjAwMG",
  "1wfZAt0F2QejAPkA2wcTBeUC3QelAKkC3werAKkC4QetAKkC4wevAKkC5QexAKkC5wezAKkC6Qe1AKkC6we3AKkC7Qe5AKkC",
  "9wfzB9sH+QfzBwsH+wfzB5MF/Qf1B/EG/wf1B+EBAQj1B/sFAwjzB8EFBQjzB2EGBwjzBxkGCQjzB+UHCwjzB+cHDQjzB08H",
  "DwjzB0UGEQj1BxUFEwj1B28GFQjzB0EGFwjzB3cGGwiTBjUBoQj7AnsBowjdBkcGswhNBaMAtQhNBd0GtwjDBt0FuQgtBbsD",
  "uwjZB7kB9QjnAqsABQnnArMAEQnnArEAHQnnAq8AtQn1B80BtwnzBysBuQnzB48FuwnzB9kHvQnzB+cGEQrpB+sHEwp5A+EH",
  "WQqVCj8GZQqVCusGcQqVCsEGfQqVCi8FiwrbBRMGjQoJBGUBlQrnB+UHnwqpABcG4woRAOUH5QoRAOcH5wpRBBkG6wr7CmsE",
  "7QrdB6UA+QpRASsF+wo3AO0K/woJApkFEwsDBk0GQwvbBd8HRQulBo8CTQvdB6cFTwtNCxUGUQvhA58GUwuDBJ8GVwuvAsMJ",
  "WQvvA60HYQufBk8Ebws1AYUEcQsrBTEFcwvdBfUKdQs7Ah0BdwvXArUAewsTBr8AgwuPBbsAhQsbAB0FiwspAjcAjwuFBL8A",
  "kQtbA6kAkwsvAqsClQvdA+sDmQudAjcDvQs5AL0B6QvlAa0A6wv7Cr0L7QuHBOMH8QutAOcB9QvjAa0A9wunBrMA+Qs3A1MB",
  "+wtrAKsGTQz1Bx0JTwz1B/UIUQz1BxEJUwz1BwUJVQy5Ce0KXQwTCyUGewxpBHcGhwztB90HrwyrBkEFuQytC/kKuwy9Cb0M",
  "vQyXCukKvwzjCr0MwQzlCr0MwwyXCucKxQzlAcMMxwznAd8D0QzjAYML0wy9Br0M1QzrCr0M1wyZCncD2QybCsUM2wybCsEM",
  "3wybCrsM4QybCscM4wybCtUMGw2bBUkGUw3TCUkKVQ29DF8CVw29DMkBdQ1jAoEAiw3ZB60Cjw3vBt8AkQ3jCu0Dlw3rB+MH",
  "qQ29DPcCqw29DHECrQ31CvcKvw39AHcGwQ2fAo8Nww3jARkAyw0xAr0A3Q2tAtcM4Q3dDZUF5w25A70M7w3lDe0N8Q2jAO0N",
  "8w2jAOUN9Q3vDS0F+w25Au0NAw4dBe8NBw4DDvMNCQ5tAr0Mgw7bBhMDhQ65CVUNiQ4BDlMEjQ6hBs0DqQ69DOMBqw69DOUB",
  "rQ69DOcBtw5lAr0MuQ7rA70Mxw6zARsF0w7BDScC1Q7jAfMH7w7fB/cO8Q7lB/cO8w7pB/cO9Q4rAfcO9w43AwEO+w4VBk8H",
  "/w6dCpsCOw/3AKcAPQ/TCWECWw9TA5kCXQ/xDfUNXw/DDckOIRDLCfsOJRCnBpENyRDpBAsHURGJDvkLUxFREbkOVRFREU8L",
  "VxFREU8MWRFREfcOWxFREakNXxGVBmcRYRGNAmcRdRERBGcRdxGFC2cRexHZAWcRgRGrBmcRhRHzB2cRiRE7D/8KkREXBGcR",
  "sxGVC/MHuxH1B2cRvRFdA/UHwxEtBfMHxRG9CfMHxxGjBvMHzxFjAlsP1xH5CvMN6RFXA6UC+xFRBMcB/xFjAq0LCxLtCvcL",
  "FxITA8MGGRITA7cOGxKdAa8AHRIbEqMAHxIbEgsAIRKdAa0BIxKdAa8BOxIDAjMCPRLHDvsOWxKhBncDXRIDDp8GXxLNA8cO",
  "YRIZBLkCYxJlAAcDZRKjBvUNZxJXAq8AaRKlBvENbxIRBBUFcRJFApsBcxKtAXESfRKTCx0SfxKTCx8SgxK1Ab0BhRKvAXES",
  "iRI9AIULnxLFAN8HrxJXA+UHsRJfEnMCuRJfElcCvRJfEk0EvxIdBeUHwRK/EscBTxPlB6sCURPpB6sCWxM1AQkBYxOrBUkB",
  "ZRNnACsBZxNnAB0BaROtAVkEbxM9AAUBcRM7AgUBcxObCskAdRObCq0LdxO9AMEAmRMTBIUE/xT9FAUKAxUFCncTBRUHCp8S",
  "UxVbFd8HVRVbFeUHVxVbFekHWRVbFSsBWxWrEwEOnRVPAzsS4xUlAjcDKRZBABkAMxZBAJkFOxYTAz8AQxaNBJkFYRajAF8W",
  "YxYLAF8WdxZvFnMWSxdjAh0GTRdjAhMGTxdjAh8GURdjAhUGUxdjAhcGVRdjAhsGVxdjAhkGWRdjAisCWxdjAqMAXxdjAtMJ",
  "ZxdjAuEBkRejAI8XkxcLAI8XrxcLB48NwxcTA4kOwRhFAukK+xj1GKED/RjzGIkEARnzGCsCdxn7GMkOjxnzGG8CkRn1GOED",
  "DRpNCxEAExodAecCgRpNAT8GhRrLCccAjRq5AF8DmxqZGqMAnRqZGgsANRwzHKMANxwzHAsAFR1NBbkBGx27A+EDHR0VHU0F",
  "zx2fAsUdGR51A/cLGx55A/cLHR53A/cLHx5nAPcLIR47APcLIx4XBPcLJR5FAvcLJx4bBfcLKR55AfcLKx4bAPcLLR5xAfcL",
  "hR6BHmcShx6BHoMeiR6BHs8daR/NA2MCex+bAmMCDyAXIGcBESAvILECEyBPEzEFFyAvINkCGSAtIO0HGyAtIHkDHSAtIAEZ",
  "JSA3AocEJyAzAocEKSA7AocEKyAxAocELSDRBocELyAtAocEOSAlIJEZOyAlIPUYySDXAoULNSEJA1sDtSILATEHwSL1B9MM",
  "4SJPBOMi5yLlIuMi+SJnEfsGEyNnEeMD7yO5AZsB8SO5ASUCWyRzJFEEXSRzJB0FcyTBAL8AjSTJHQsArSSlJJsCrySnJCsB",
  "sSSlJM8dCSVjAq8kCyVjAtkCDSVjAqkCDyVjAnUAMyelJP8BWScZAI0FWycbAI0FXSdFAo0FXycdAI0FcSe/AH0SgydnEfch",
  "ESkvAl8DEykvAnkBIykhKaMAJSkhKQsAhSlXA7sDjSmBHskAkym/AI8FzymvArEA6yljAhke7SljAh8e7yljAh0eGSqrBdkC",
  "HypnAK0FTypNKqMAUSpNKgsApSunAI8NpysrAaMAqSupAnMAqytRAasCaSyVC7sDOy0bAa8LPS0bAa0L4y0dHrEAAy67Ax8B",
  "IS69ALsDnzBRAa8C8TI1AXEDHTQrBeUHSzRjAi8ChzRLARsFmzQlArsDnTQXIDUBnTUxAN8DqzWtC8kF2zXzB/0hETdTAYME",
  "FTf3C6MAHzdRBMMDZTflA+UCZzdZBOUCFThjAl8SaTsbAasAFzxTATc6LTxjAjc64TxRAV8SAT0DDjc6Dz1rAGkBMz0dNhk2",
  "NT0hNhk2dT1hAzk6dz1XAjc6",
].join("");

const packedRecipes = Buffer.from(PACKED_RECIPE_BASE64, "base64");
if (packedRecipes.length !== SEED_SPLICE_RECIPE_COUNT * 6) {
  throw new Error(
    `Seed-splice recipe payload has ${packedRecipes.length} bytes; expected ${SEED_SPLICE_RECIPE_COUNT * 6}`,
  );
}
const actualDigest = createHash("sha256").update(packedRecipes).digest("hex");
if (actualDigest !== SEED_SPLICE_RECIPE_SHA256) {
  throw new Error(
    `Seed-splice recipe payload digest mismatch: ${actualDigest}`,
  );
}

const decodedRecipes = [];
for (let offset = 0; offset < packedRecipes.length; offset += 6) {
  decodedRecipes.push(
    Object.freeze({
      resultSeedID: packedRecipes.readUInt16LE(offset),
      ingredientSeedID1: packedRecipes.readUInt16LE(offset + 2),
      ingredientSeedID2: packedRecipes.readUInt16LE(offset + 4),
    }),
  );
}
export const SEED_SPLICE_RECIPES = Object.freeze(decodedRecipes);

export function seedSpliceRecipeKey(seedID1, seedID2) {
  if (
    !Number.isInteger(seedID1) ||
    !Number.isInteger(seedID2) ||
    seedID1 < 0 ||
    seedID2 < 0 ||
    seedID1 > 0xffff ||
    seedID2 > 0xffff
  ) {
    return null;
  }
  const low = Math.min(seedID1, seedID2);
  const high = Math.max(seedID1, seedID2);
  return low * 0x1_0000 + high;
}

export function buildSeedSpliceRecipeLookup(itemLookup) {
  if (!(itemLookup?.byID instanceof Map)) {
    throw new TypeError("itemLookup.byID must be a Map");
  }

  const lookup = new Map();
  for (const recipe of SEED_SPLICE_RECIPES) {
    const result = itemLookup.byID.get(recipe.resultSeedID);
    const first = itemLookup.byID.get(recipe.ingredientSeedID1);
    const second = itemLookup.byID.get(recipe.ingredientSeedID2);
    if (
      result?.type !== 19 ||
      first?.type !== 19 ||
      second?.type !== 19 ||
      result.id !== recipe.resultSeedID ||
      first.id !== recipe.ingredientSeedID1 ||
      second.id !== recipe.ingredientSeedID2
    ) {
      throw new Error(
        `Seed-splice recipe ${recipe.resultSeedID} is incompatible with the pinned item catalogue`,
      );
    }

    const key = seedSpliceRecipeKey(
      recipe.ingredientSeedID1,
      recipe.ingredientSeedID2,
    );
    if (key === null || lookup.has(key)) {
      throw new Error(
        `Seed-splice recipe ${recipe.resultSeedID} has a duplicate or invalid ingredient pair`,
      );
    }
    lookup.set(key, recipe.resultSeedID);
  }

  if (lookup.size !== SEED_SPLICE_RECIPE_COUNT) {
    throw new Error(
      `Seed-splice lookup has ${lookup.size} recipes; expected ${SEED_SPLICE_RECIPE_COUNT}`,
    );
  }
  return lookup;
}

