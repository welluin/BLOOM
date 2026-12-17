import type { Cell, GameState, LocationId } from "./contracts";
import { MAPS } from "./data";

const same = (a: Cell, b: Cell) => a.c === b.c && a.r === b.r;
const nodes = new Map(Object.values(MAPS).flatMap(m =>
  m.objects.filter(o => o.resource).map(o => [o.id, { loc: m.id, cell: o.cell }] as const)
));
const key = (c: Cell) => c.c + "," + c.r;
const reservations = Object.fromEntries(Object.values(MAPS).map(m => {
  const cells: Cell[] = [m.spawn, ...m.plots.map(p => p.cell)];
  for (const o of m.objects) {
    if (!o.resource) cells.push(o.cell, ...o.collisionCells);
    if (o.action === "travel" && o.approach) cells.push(o.approach);
  }
  for (const other of Object.values(MAPS))
    for (const gate of other.transitions)
      if (gate.targetLocation === m.id) cells.push(gate.targetSpawn);
  return [m.id, new Set(cells.map(key))];
})) as Record<LocationId, Set<string>>;

export function resourceAvailable(s: GameState, id: string): boolean {
  const time = s.resources[id];
  if (time && (time < 0 || time > s.now)) return false;
  const n = nodes.get(id);
  // A harvested patch stays dormant as long as a decoration occupies its ground.
  return !n || !s.decor.some(d => d.location === n.loc && same(d, n.cell));
}

export function bareDecorGround(loc: LocationId, cell: Cell) {
  const m = MAPS[loc];
  if (!Number.isInteger(cell.c) || !Number.isInteger(cell.r)) return false;
  const tile = m.terrain[cell.r]?.[cell.c];
  return !!m.legend[tile]?.walkable && tile !== "=" && !reservations[loc].has(key(cell));
}

// Keep a connected route from the gardener to home/arrival and at least one
// usable side of each interaction. This permits paths and courtyards, unlike
// reserving a fixed "approach" for every object. Unreachable legacy targets
// do not stop the player from repairing a pre-existing layout.
function criticalAccess(s: GameState, added: Cell | null): boolean[] {
  const m = MAPS[s.player.location], w=m.grid.cols, h=m.grid.rows;
  const pos=(p:Cell) => p.r*w+p.c;
  const pass=new Uint8Array(w*h), seen=new Uint8Array(w*h);
  for (let r=0; r<h; r++) for(let c=0; c<w; c++)
    pass[r*w+c]=Number(m.legend[m.terrain[r][c]].walkable);
  for (const o of m.objects) if (!o.resource || resourceAvailable(s,o.id))
    for (const p of o.collisionCells) pass[pos(p)]=0;
  for (const d of s.decor) if (d.location===m.id) pass[pos(d)]=0;
  if (added) pass[pos(added)]=0;
  const q=[pos(s.player)]; seen[q[0]]=1;
  for (let i=0;i<q.length;i++) {
    const n=q[i], c=n%w, r=Math.floor(n/w);
    for(const to of [c===0?-1:n-1,c===w-1?-1:n+1,r===0?-1:n-w,r===h-1?-1:n+w])
      if(pass[to] && !seen[to]) {seen[to]=1; q.push(to);}
  }
  const adjacent=(p:Cell) => [p,{c:p.c+1,r:p.r},{c:p.c-1,r:p.r},{c:p.c,r:p.r+1},{c:p.c,r:p.r-1}].some(n=>
    n.c>=0 && n.c<w && n.r>=0 && n.r<h && !!seen[pos(n)]);
  return [q.length>1, !!seen[pos(m.spawn)],
    ...Object.values(MAPS).flatMap(other => other.transitions.filter(t=>t.targetLocation===m.id).map(t=>!!seen[pos(t.targetSpawn)])),
    ...m.plots.map(p=>adjacent(p.cell)),
    ...m.objects.filter(o=>o.action && (!o.resource || (o.resource.restorationFirstClear && resourceAvailable(s, o.id)))).map(o=>adjacent(o.cell)),
  ];
}

/** Ground-level occupancy; distance is only enforced when the player actually builds. */
export function canPlaceDecor(s: GameState, cell: Cell): boolean {
  const loc = s.player.location;
  if (!bareDecorGround(loc, cell) || same(s.player, cell)
    || s.decor.some(d => d.location === loc && same(d, cell))
    || MAPS[loc].objects.some(o => o.resource && same(o.cell, cell) && resourceAvailable(s,o.id))) return false;
  const after = criticalAccess(s,cell);
  if (after.every(Boolean)) return true;
  return criticalAccess(s,null).every((reachable,i) => !reachable || after[i]);

}
