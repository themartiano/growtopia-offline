// Run with the local server stopped. Default is a read-only plan; --apply
// publishes only unchanged imported replacement tiles and keeps exact backups.
import { readFileSync, readdirSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { decodeItemCatalog, buildItemLookup } from '../src/item-catalog.mjs';
import { convertPlannerWorld } from '../src/planner-world-import.mjs';
import { planPlannerRestoration } from '../src/planner-restoration.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';

export function restorePlannerTiles(originalIDs = [726, 1226, 3316, 542, 4712, 4344, 1240, 3258, 3818, 976, 1042, 912, 952, 3798, 1436, 1618, 1660]) {
  const root=resolve(fileURLToPath(new URL('../',import.meta.url))), apply=process.argv.includes('--apply');
  if(process.argv.slice(2).some(a=>a!=='--apply'))throw Error('Usage: node tools/restore-planner-tiles.mjs [--apply] (server must be stopped)');
  const directory=join(root,'data'), reports=join(directory,'planner-import-reports');
  const lookup=buildItemLookup(decodeItemCatalog(readFileSync(join(root,'runtime/items-v5.33-osx.dat'))).items);
  const presets=JSON.parse(readFileSync(join(root,'src/planner-presets.json')));
  const records=readdirSync(reports).filter(file=>file.endsWith('.json')).flatMap(file=>{
    const report=JSON.parse(readFileSync(join(reports,file)));
    return report.schema===1 ? report.results.filter(row=>row.status==='installed').map(row=>({...row,ownerUserID:report.ownerUserID})) : [];
  });
  const plans=[];
  for(const preset of presets) {
    const record=records.find(row=>row.name===preset.name&&row.source.sha256===preset.sha256);
    if(!record?.substitutions.some(row=>originalIDs.includes(row.originalID)))continue;
    const source=readFileSync(join(root,'runtime/planner-presets',preset.file));
    if(createHash('sha256').update(source).digest('hex')!==preset.sha256)throw Error(`Source checksum changed: ${preset.name}`);
    const imported=convertPlannerWorld(source.toString(),{name:preset.name,itemLookup:lookup,ownerUserID:record.ownerUserID}).world;
    const path=join(directory,'worlds',`${preset.name}.json`), before=readFileSync(path);
    const plan=planPlannerRestoration(JSON.parse(before),imported.toJSON(),record.substitutions,originalIDs);
    LocalWorld.fromJSON(plan.after,{itemLookup:lookup}).serialize();
    plans.push({...plan,path,before,name:preset.name});
  }
  const backup=join(directory,'planner-restoration-backups',`${Date.now()}-${randomUUID()}`);
  if(apply&&plans.some(p=>p.restored.length)) {
    mkdirSync(backup,{recursive:true,mode:0o700});
    for(const plan of plans.filter(p=>p.restored.length)) {
      if(!readFileSync(plan.path).equals(plan.before))throw Error(`World changed during planning: ${plan.name}`);
      writeFileSync(join(backup,`${plan.name}.json`),plan.before,{mode:0o600,flag:'wx'});
      const temporary=`${plan.path}.${randomUUID()}.restore`;
      writeFileSync(temporary,JSON.stringify(plan.after)+'\n',{mode:0o600,flag:'wx'});
      renameSync(temporary,plan.path);
    }
  }
  const report={applied:apply,backup:apply?backup:null,worlds:plans.map(({name,restored,skipped})=>({name,restored,skipped}))};
  if(apply&&plans.some(p=>p.restored.length))writeFileSync(join(backup,'report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
  console.log(JSON.stringify({...report,worlds:report.worlds.map(p=>({...p,restored:p.restored.length,skipped:p.skipped.length}))},null,2));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) restorePlannerTiles();
