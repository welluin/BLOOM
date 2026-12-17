import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ids = ['garden','meadow','grove'];
const maps = ids.map(id=>JSON.parse(fs.readFileSync(path.join(root,'maps',id+'.json'),'utf8')));
const key=(c,r)=>`${c},${r}`; const dirs=[[1,0],[-1,0],[0,1],[0,-1]];
const fail=(msg)=>{throw Error(msg)};
const inside=(m,c,r)=>Number.isInteger(c)&&Number.isInteger(r)&&c>=0&&r>=0&&c<m.grid.cols&&r<m.grid.rows;
const symbol=(m,c,r)=>m.terrain[r]?.[c];
const asset=(file)=>{assert.ok(file.startsWith('assets/environment/'),'Invalid asset path '+file);assert.ok(fs.existsSync(path.join(root,file)),'Missing asset '+file)};
function graph(m,placedAll=false){
 const blocks=new Set(m.objects.flatMap(o=>o.collisionCells.map(p=>key(p.c,p.r))));
 if(placedAll)for(const d of m.decorZones)blocks.add(key(d.c,d.r));
 const walk=(c,r)=>inside(m,c,r)&&m.legend[symbol(m,c,r)].walkable&&!blocks.has(key(c,r));
 function bfs(spawn){const done=new Set(),q=[spawn];for(let idx=0;idx<q.length;idx++){const {c,r}=q[idx];if(!walk(c,r)||done.has(key(c,r)))continue;done.add(key(c,r));for(const [dc,dr] of dirs)q.push({c:c+dc,r:r+dr})}return done}
 return {walk,bfs};
}
let checks=0;
for(const m of maps){
 assert.equal(m.schemaVersion,1);assert.equal(m.terrain.length,m.grid.rows);
 for(const row of m.terrain){assert.equal(row.length,m.grid.cols,`Row width ${m.id}`);for(const t of row)assert.ok(m.legend[t],`Unknown tile ${t}`)}
 for(const l of Object.values(m.legend))asset(l.assetPath);
 const objIds=new Set(),anchors=new Set(),footprints=new Set();
 for(const o of m.objects){assert.ok(!objIds.has(o.id),'Duplicate object id '+o.id);objIds.add(o.id);asset(o.assetPath);assert.ok(inside(m,o.cell.c,o.cell.r),'Bad anchor '+o.id);
  const a=key(o.cell.c,o.cell.r);assert.ok(!anchors.has(a),'Overlapping anchor '+o.id);anchors.add(a);
  for(const p of o.collisionCells){assert.ok(inside(m,p.c,p.r)&&m.legend[symbol(m,p.c,p.r)].walkable,'Invalid footprint '+o.id);const k=key(p.c,p.r);assert.ok(!footprints.has(k),'Overlapping footprint '+o.id);footprints.add(k);}
 }
 const plots=new Set();for(const p of m.plots){assert.equal(symbol(m,p.cell.c,p.cell.r),'b');assert.ok(!plots.has(key(p.cell.c,p.cell.r)));plots.add(key(p.cell.c,p.cell.r));assert.equal(p.initial.seedId,null);assert.equal(p.initial.prepared,false);}
 for(const d of m.decorZones){assert.ok(['.','*'].includes(symbol(m,d.c,d.r)),'Decoration on path');assert.ok(!footprints.has(key(d.c,d.r)),'Decoration collides');}
 const base=graph(m),full=graph(m,true),reachable=full.bfs(m.spawn);
 assert.ok(full.walk(m.spawn.c,m.spawn.r),'Spawn blocked '+m.id);
 const checkApproach=(p,label,cell)=>{const a=p.approach;assert.ok(a&&reachable.has(key(a.c,a.r)),'Unreachable with all decor: '+label);assert.equal(Math.abs(a.c-cell.c)+Math.abs(a.r-cell.r),1,'Approach not adjacent '+label);checks++};
 for(const o of m.objects)if(o.action)checkApproach(o,o.id,o.cell);
 for(const p of m.plots)checkApproach(p,p.id,p.cell);
 for(const t of m.transitions){
  const o=m.objects.find(x=>x.id===t.objectId);assert.ok(o&&o.kind==='portal'&&o.action==='travel','Missing portal '+t.id);
  const target=maps.find(x=>x.id===t.targetLocation);assert.ok(target,'Unknown target');assert.equal(t.requiresLevel,target.requiredLevel);
  const g=graph(target,true);assert.ok(g.walk(t.targetSpawn.c,t.targetSpawn.r),'Invalid arrival: '+t.id);assert.ok(g.bfs(target.spawn).has(key(t.targetSpawn.c,t.targetSpawn.r)),'Disconnected arrival '+t.id);
  assert.ok(target.transitions.some(other=>other.targetLocation===m.id),'Missing return '+t.id);checks++;
 }
 const reach=base.bfs(m.spawn).size;
 console.log(`${m.id}: ${m.grid.cols*m.grid.rows} cells, ${m.objects.length} objects, ${m.plots.length} plots, ${m.transitions.length} gates, ${reach}/${reachable.size} connected floor cells without/with all decoration.`);
}
assert.equal(maps.find(m=>m.id==='garden').objects.filter(o=>o.resource?.restorationFirstClear).length,9);
assert.equal(maps.reduce((n,m)=>n+m.plots.length,0),27);
for(const [r,row] of maps[0].terrain.entries())for(const [c,t] of row.split('').entries())if(t==='=')assert.ok(graph(maps[0],true).walk(c,r));
// Cross the rendered bridge end-to-end, not just to a reachable tile on one bank.
const garden=maps[0], pond=garden.visualLayout.pond, walk=graph(garden,true).walk;
const span=[pond.bridgeLandings[0],...pond.bridgeCells,pond.bridgeLandings[1]];
for(const [i,p] of span.entries()){
 assert.ok(walk(p.c,p.r),'Blocked bridge or landing');
 if(i===0||i===span.length-1)assert.ok(!['=','w','~'].includes(symbol(garden,p.c,p.r)),'Bridge ends in water');
 else assert.equal(symbol(garden,p.c,p.r),'=','Deck not applied to gameplay grid');
 if(i)assert.equal(Math.abs(p.c-span[i-1].c)+Math.abs(p.r-span[i-1].r),1,'Gap in bridge span');
}
console.log('PASS: southwest–northeast deck has two reachable dry landings and no gap.');
console.log('PASS:',checks,'interaction, plot and transition reachability checks; asset paths exist; no overlapping static collision cells.');
