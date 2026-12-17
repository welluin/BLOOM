import type {Cell,GameState} from '../game/contracts';
import type {WorldMap} from '../game/data';
export const WIDTH=1200, HEIGHT=838;
export const project=(p:Cell)=>({x:600+(p.c-p.r)*24,y:180+(p.c+p.r)*12});
export const unproject=(x:number,y:number):Cell=>({c:Math.round(((x-600)/24+(y-180)/12)/2),r:Math.round(((y-180)/12-(x-600)/24)/2)});
export const key=(p:Cell)=>p.c+','+p.r;
export const distance=(a:Cell,b:Cell)=>Math.abs(a.c-b.c)+Math.abs(a.r-b.r);
export const directions:Cell[]=[{c:1,r:0},{c:0,r:1},{c:-1,r:0},{c:0,r:-1}];
export const adjacent=(p:Cell)=>directions.map(n=>({c:p.c+n.c,r:p.r+n.r}));
import {resourceAvailable as available} from '../game/placement';
export {available};
export function walkable(map:WorldMap,s:GameState){
 const blocked=new Set(map.objects.filter(o=>o.kind!=='resource'||available(s,o.id)).flatMap(o=>o.collisionCells.map(key)));
 for(const d of s.decor)if(d.location===map.id)blocked.add(key(d));
 return (p:Cell)=>p.c>=0&&p.r>=0&&p.c<map.grid.cols&&p.r<map.grid.rows&&map.legend[map.terrain[p.r][p.c]].walkable&&!blocked.has(key(p));
}
/** Shortest four-connected path, preserving the preferred approach only on equal distances. */
export function route(start:Cell,goals:Cell[],allowed:(p:Cell)=>boolean):Cell[]|null {
 const end=new Set(goals.filter(allowed).map(key));if(end.has(key(start)))return [];
 const q:Cell[]=[start],came=new Map<string,Cell|null>([[key(start),null]]);
 for(let i=0;i<q.length;i++){const p=q[i];for(const n of adjacent(p)){
  const k=key(n);if(came.has(k)||!allowed(n))continue;came.set(k,p);
  if(end.has(k)){const path:Cell[]=[];let curr:Cell|null=n;while(curr&&key(curr)!==key(start)){path.push(curr);curr=came.get(key(curr))??null}return path.reverse()}q.push(n);
 }}return null;
}
