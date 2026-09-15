import { MAX_INVENTORY_ENTRIES } from "./inventory-codec.mjs";
import { playerXPText } from "./player-xp.mjs";
import { validateWorldHistory } from "./personal-worlds.mjs";
import { pruneTemporaryEffects } from "./temporary-effects.mjs";
import { EFFECT_LABELS, remainingEffectTime } from "./player-info.mjs";
const clean=value=>String(value??"").replace(/[\u0000-\u001f\u007f|]/gu," ");
const label=value=>clean(value).replace(/([a-z])([A-Z])/g,"$1 $2").replace(/^./,c=>c.toUpperCase());
export function buildPlayerStatus(player,candidates,{formattedName=player.displayName,history={schema:1,recent:[]},nowMs=Date.now(),progression=null}={}) {
  if(!player.loggedIn)return null;
  const recent=validateWorldHistory(history).recent.toReversed();
  const inWorld=player.inWorld&&Boolean(player.worldName);
  const count=inWorld?[...candidates].filter(p=>p.loggedIn&&p.inWorld&&p.worldName===player.worldName).length:0;
  const position=inWorld&&Number.isFinite(player.x)&&Number.isFinite(player.y)?` (${Math.trunc(player.x/32)}, ${Math.trunc(player.y/32)})`:"";
  const effects=[...pruneTemporaryEffects(player.temporaryEffects??new Map(),{nowMs}).effects.values()].sort((a,b)=>a.expiresAt-b.expiresAt||a.itemID-b.itemID);
  const effective=player.characterProfile?.temporaryPowers;
  const timed=new Set([...(player.temporaryEffects??new Map()).values()].map(effect=>effect.power));
  const otherPowers=[...new Set(player.characterProfile?.powers??[])].filter(power=>!timed.has(power)).sort();
  return [
    `${clean(formattedName)}\`\`'s Status:`,
    playerXPText(progression),
    `Current world: ${inWorld?clean(player.worldName):"World selector"}${position} (${count} people)`,
    `Backpack slots: ${MAX_INVENTORY_ENTRIES} (${player.inventory instanceof Map?player.inventory.size:0} item types held)`,
    `Last visited: ${recent.length?recent.join(", "):"None"}`,
    ...(effects.length?["Tracked timed effects:",...effects.map(effect=>`${EFFECT_LABELS[effect.power]??label(effect.power)} (${remainingEffectTime(effect.expiresAt,nowMs)} left)${effect.power!=="doctorRepulsion"&&Array.isArray(effective)&&!effective.includes(effect.power)?" (blocked in this world)":""}`)]:[]),
    ...(otherPowers.length?[`Equipment/world powers: ${otherPowers.map(label).join(", ")}`]:[]),
  ].join("\n");
}
