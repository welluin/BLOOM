import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MAPS} from '../game/data';
import {createState,walkable as permits} from '../game/state';
import {adjacent,distance,key,route,project,unproject,walkable} from './navigation';
for(const m of Object.values(MAPS))test(m.id+': projected hits and routes match real engine boundaries',()=>{
 const s=createState(123456); s.player.location=m.id; for(const mode of [0,1,2]){
  if(mode===1){for(const o of m.objects)if(o.resource)s.resources[o.id]=-1}
  if(mode===2){s.decor=m.decorZones.map(c=>({...c,location:m.id,id:'fence'}))}
  const can=walkable(m,s);
  for(let r=-1;r<m.grid.rows+1;r++)for(let c=-1;c<m.grid.cols+1;c++){const a={c,r},q=project(a);assert.deepEqual(unproject(q.x,q.y),a);assert.equal(can(a),permits(s,c,r))}
  for(const t of [...m.plots,...m.objects.filter(o=>o.action)]){if(!t.approach)continue;const path=route(m.spawn,[t.approach],can);assert.ok(path,t.id);let prev=m.spawn;for(const p of path){assert.ok(can(p));assert.equal(distance(p,prev),1);prev=p}assert.equal(key(prev),key(t.approach))}
 }
});
test('bridge path crosses two dry banks on the deck; water around it is not walkable',()=>{
 const m=MAPS.garden,can=walkable(m,createState(0)),{bridgeLandings,bridgeCells}=m.visualLayout.pond;assert.deepEqual(route(bridgeLandings[0],[bridgeLandings[1]],can),[...bridgeCells,bridgeLandings[1]]);
 assert.ok(bridgeCells.some((p:{c:number;r:number})=>adjacent(p).some(n=>!can(n))));for(const p of [{c:9,r:17},{c:11,r:17}])assert.equal(can(p),false);assert.equal(route(m.spawn,[{c:-1,r:0}],can),null);
});
test('all small forage is passable when visible and depleted, with enough renewable material before level two',()=>{
 const s=createState(123456);
 for(const m of Object.values(MAPS)){
  s.player.location=m.id;const small=m.objects.filter(o=>['fallen_branches','stone_resource','weeds'].includes(o.asset));assert(small.length>5);
  for(const time of [0,999999]){for(const o of small)s.resources[o.id]=time;const can=walkable(m,s);for(const o of small){assert(can(o.cell),o.id);assert(permits(s,o.cell.c,o.cell.r),o.id)}}
 }
 for(const [id,yieldAtStart] of [['wood',40],['stone',32]] as const){
  const n=MAPS.garden.objects.filter(o=>o.resource?.itemId===id);assert(n.length>=8);assert(n.filter(o=>o.resource!.respawnSeconds>0).length>=5);assert(n.reduce((a,o)=>a+o.resource!.quantity,0)>=yieldAtStart);
 }
});
