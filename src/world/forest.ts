import type {WorldMap, MapObject} from '../game/data';
import {project} from './navigation';

// A world-space screen rectangle, not a tile radius: a willow rooted well
// outside the beds may still reach across them with its tall, wide crown.
const reserved = new WeakMap<WorldMap, {l:number;r:number;t:number;b:number}[]>();
function windowsFor(m:WorldMap){
 let areas=reserved.get(m);if(areas)return areas;
 areas=m.plots.map(p=>{const {x,y}=project(p.cell);return {l:x-34,r:x+34,t:y-34,b:y+18}});
 for(const o of m.objects)if(o.action && (!o.resource || o.kind==='portal')){const {x,y}=project(o.cell); const h=o.kind==='portal'?77:Math.min(82,Math.max(28,o.displaySize[1]*.5));const w=o.kind==='portal'?49:Math.min(54,Math.max(22,o.displaySize[0]*.27));areas.push({l:x-w,r:x+w,t:y-h,b:y+4});}
 reserved.set(m,areas);return areas;
}
export function canShowFlora(m:WorldMap,x:number,y:number,width:number,height:number){
 return !windowsFor(m).some(b=>x+width/2>b.l && x-width/2<b.r && y>b.t && y-height<b.b);
}
// Boot-trimmed topiary and a younger oak retain their original root and
// collision cell. Asset variants are hand sized and verified against plot masks.
export const plantedFrame=(obj: MapObject)=>({meadow_hedge:'bed_heath',grove_green2:'bed_oak',grove_hedge:'bed_hedge',meadow_tree4:'gate_oak',grove_sakura2:'gate_cherry',grove_willow2:'spring_willow'} as Record<string,string>)[obj.id]||obj.asset;
export function gardenTreeLine(m:WorldMap){
 let seed=35487;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
 const points:{id:string,x:number,y:number,tint:number,flip:boolean}[]=[];
 for(let side=0;side<4;side++){
  const n=side%2?m.grid.rows:m.grid.cols;
  for(let t=-1;t<n+.8;t+=1.38+rnd()*.3){
   const wobble=.38*Math.sin(t*.70+side)+rnd()*.28;
   const cell=side===0?{c:t,r:-2.2-wobble}:side===1?{c:m.grid.cols+2.55+wobble,r:t}:side===2?{c:t,r:m.grid.rows+2.45+wobble}:{c:-2.1-wobble,r:t};
   const p=project(cell), bank=t/n, species=side===2?['willow_tree','green_tree','willow_tree']:bank<.36?['apple_tree','apple_tree','green_tree']:['green_tree','willow_tree','green_tree'];
   points.push({...p,id:species[Math.floor(rnd()*3)],tint:rnd()<.22?0xaab99b:0xc5cbbc,flip:rnd()<.5});
  }
 }
 return points;
}
