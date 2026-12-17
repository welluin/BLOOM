import { HOTBAR_SIZE } from "./contracts";
import { bareDecorGround } from "./placement";
import { CROP, ITEMS, MAPS, TOOLS, RECIPES, MEADOW_STONES, FINAL_STONES, nextXP } from "./data";
import type { GameState, LocationId } from "./contracts";
export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}
export const PRIMARY = "bloom.save.v1",
  BACKUP = "bloom.save.backup.v1",
  PREFS = "bloom.settings.v1";
const obj = (x: unknown): x is Record<string, any> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const num = (v: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const known = (v: unknown, o: object) =>
  typeof v === "string" && Object.hasOwn(o, v);
const arr = (v: unknown, max: number, fn: (x: any) => boolean): boolean =>
  Array.isArray(v) && v.length <= max && v.every(fn);
const ids = (x: unknown, set: Set<string>) =>
  arr(x, set.size, (i) => set.has(i)) &&
  Array.isArray(x) &&
  new Set(x).size === x.length;
const maps = Object.values(MAPS),
  plotIds = new Set(maps.flatMap((m) => m.plots.map((p) => p.id))),
  resourceIds = new Set(
    maps.flatMap((m) => m.objects.filter((o) => o.resource).map((o) => o.id)),
  ),
  clearIds = new Set(
    MAPS.garden.objects
      .filter((o) => o.resource?.restorationFirstClear)
      .map((o) => o.id),
  ),
  crops = new Set(Object.keys(CROP)),
  questIds = new Set([
    "inheritance",
    "first",
    "harvest",
    "variety",
    "meadow",
    "decor",
    "grove",
    "botanist",
  ]);
export const validSettings = (x: unknown): x is GameState["settings"] =>
  obj(x) &&
  num(x.music, 0, 100) &&
  num(x.sound, 0, 100) &&
  typeof x.reducedMotion === "boolean";
type StoredState = Omit<GameState,"stats"> & {
  stats: Omit<GameState["stats"],"stoneMined"> & {stoneMined?: number};
};
export function validState(v: unknown): v is StoredState {
  if (!obj(v) || v.version !== 1 || !obj(v.player)) return false;
  const p = v.player,
    m = known(p.location, MAPS) ? MAPS[p.location as LocationId] : null;
  if (
    !m ||
    !num(p.c, 0, m.grid.cols - 1) ||
    !num(p.r, 0, m.grid.rows - 1) ||
    !m.legend[m.terrain[p.r]?.[p.c]]?.walkable ||
    !num(p.energy, 0, 100) ||
    !num(p.coins) ||
    !num(p.level, 1, 100000) ||
    !num(p.xp, 0, nextXP(p.level) - 1) ||
    !["north", "south", "east", "west", "up", "down", "left", "right"].includes(
      p.facing,
    )
  )
    return false;
  if (
    !Array.isArray(v.inventory) ||
    v.inventory.length !== 60 ||
    !v.inventory.every(
      (i) =>
        i === null ||
        (obj(i) &&
          known(i.id, ITEMS) &&
          num(i.qty, 1, ITEMS[i.id].kind === "tool" ? 1 : 99)),
    )
  )
    return false;
  if (
    !Array.isArray(v.hotbar) ||
    ![7, HOTBAR_SIZE].includes(v.hotbar.length) ||
    !v.hotbar.every((i) => i === null || known(i, ITEMS)) ||
    !num(v.selected, 0, v.hotbar.length - 1)
  )
    return false;
  if (
    !obj(v.plots) ||
    Object.keys(v.plots).length !== plotIds.size ||
    !Object.entries(v.plots).every(
      ([id, i]) =>
        plotIds.has(id) &&
        obj(i) &&
        typeof i.prepared === "boolean" &&
        (i.crop === null || known(i.crop, CROP)) &&
        num(i.plantedAt) &&
        num(i.wateredAt) &&
        (!i.crop
          ? i.plantedAt === 0 && i.wateredAt === 0
          : i.prepared &&
            i.plantedAt > 0 &&
            (!i.wateredAt || i.wateredAt >= i.plantedAt)),
    )
  )
    return false;
  if (
    !obj(v.resources) ||
    !Object.entries(v.resources).every(
      ([k, n]) => resourceIds.has(k) && (n === -1 || num(n)),
    ) ||
    !ids(v.cleared, clearIds) ||
    !ids(v.collected, crops) ||
    !ids(v.unlocked, new Set(["garden", "meadow", "grove"])) ||
    !v.unlocked.includes("garden") ||
    !v.unlocked.includes(p.location)
  )
    return false;
  if (
    !arr(
      v.decor,
      maps.reduce((sum, m) => sum + m.grid.cols * m.grid.rows, 0),
      (d) =>
        obj(d) &&
        known(d.location, MAPS) &&
        known(d.id, ITEMS) &&
        ITEMS[d.id].kind === "decor" &&
        (d.rotation === undefined || d.rotation === 0 || d.rotation === 1) &&
        (bareDecorGround(d.location as LocationId, { c: d.c, r: d.r }) ||
          MAPS[d.location as LocationId].decorZones.some(a => a.c === d.c && a.r === d.r)),
    ) ||
    new Set(v.decor.map((d: any) => [d.location, d.c, d.r].join(":"))).size !==
      v.decor.length
  )
    return false;
  const t = v.stats,
    o = v.order;
  if (
    !obj(t) ||
    !["prepared", "harvested", "crafted", "orders"].every((k) => num(t[k])) ||
    !["gathered", "trades", "stoneMined"].every((k) => t[k] === undefined || num(t[k])) ||
    !obj(t.grown) ||
    !Object.entries(t.grown).every(([id, n]) => crops.has(id) && num(n)) ||
    !ids(
      t.placed,
      new Set(Object.keys(ITEMS).filter((k) => ITEMS[k].kind === "decor")),
    )
  )
    return false;
  if (
    !ids(v.claimed, questIds) ||
    !num(v.skillPoints) ||
    !obj(v.skills) ||
    !["gardener", "trader", "crafter"].every((id) => num(v.skills[id], 0, 3)) ||
    !obj(o) ||
    !["idle", "active", "failed", "delivered"].includes(o.status) ||
    !known(o.item, ITEMS) ||
    !num(o.qty, 1, 99) ||
    !num(o.coins) ||
    !num(o.xp) ||
    !num(o.deadline)
  )
    return false;
  if (
    !["chest", "won", "freeplay"].every((k) => typeof v[k] === "boolean") ||
    !["updatedAt", "now", "lastWell", "energyAt", "startedAt"].every((k) =>
      num(v[k]),
    ) ||
    !validSettings(v.settings)
  )
    return false;
  if (
    v.chest &&
    !TOOLS.every(
      (id) => v.inventory.filter((i: any) => i?.id === id).length === 1,
    )
  )
    return false;
  return true;
}
// v1.0–1.2 kept last-harvest timestamps, first clears, total gather actions,
// and crafted objects, not a per-material log. This is a one-time migration;
// never infer progress on later loads once the independent counter exists.
function legacyStoneCredit(s: StoredState): number {
  const visited = new Set([...Object.keys(s.resources).filter(id => s.resources[id] !== 0), ...s.cleared]);
  const nodes = maps.flatMap(m => m.objects).filter(o => o.resource?.itemId === "stone" && visited.has(o.id));
  const distinctYield = nodes.reduce((sum,o) => sum + o.resource!.quantity, 0);
  // Units still in the bag and units irreversibly converted into distinct
  // physical decorations are independent. Node yields overlap these, so max, not sum.
  const costs = new Map(RECIPES.map(r => [r.id, r.ingredients.stone ?? 0]));
  const material = s.inventory.reduce((sum,i) => sum + (i ? i.qty *
    (i.id === "stone" ? 1 : (costs.get(i.id) ?? 0)) : 0), 0)
    + s.decor.reduce((sum,d) => sum + (costs.get(d.id) ?? 0), 0);
  const oldMilestone = s.won || s.cleared.length >= 9 ? FINAL_STONES :
    (s.claimed.includes("meadow") || s.cleared.length >= 6 ? MEADOW_STONES : 0);
  // The number of earlier harvests of the same respawning rock was overwritten.
  // For a late-game miner with substantial recorded gathering, grant the old
  // save the stone milestone, not an invented lifetime total of hundreds.
  const veteranMiner = s.player.level >= 8 && (s.stats.gathered ?? 0) >= 9 &&
    nodes.some(o => o.resource!.respawnSeconds > 0);
  return Math.max(distinctYield, material, oldMilestone, veteranMiner ? FINAL_STONES : 0);
}
function parse(raw: string | null): GameState | null {
  if (!raw || raw.length > 500000) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!validState(value)) return null;
    // 1.0/1.1 stored seven independent bindings. Place the actual stacks in
    // those cells via swaps: works even with all sixty cells occupied.
    if (value.hotbar.length === 7) {
      const handled = new Set<string>();
      value.hotbar.forEach((id, i) => {
        if (!id || handled.has(id)) return;
        handled.add(id);
        const j = value.inventory[i]?.id === id ? i : value.inventory.findIndex(slot => slot?.id === id);
        if (j >= 0 && j !== i)
          [value.inventory[i], value.inventory[j]] = [value.inventory[j], value.inventory[i]];
      });
    }
    value.hotbar = value.inventory.slice(0, HOTBAR_SIZE).map(slot => slot?.id ?? null);
    value.decor.forEach(d => { d.rotation ??= 0; });
    return { ...value, stats: { ...value.stats, stoneMined: value.stats.stoneMined ?? legacyStoneCredit(value) } };
  } catch {
    return null;
  }
}
export function readSave(store: StorageLike | null): {
  state: GameState | null;
  problem: string;
} {
  if (!store) return { state: null, problem: "" };
  try {
    const raw = store.getItem(PRIMARY);
    const s = parse(raw);
    if (s) return { state: s, problem: "" };
    const backupRaw = store.getItem(BACKUP),
      backup = parse(backupRaw);
    if (backup)
      return {
        state: backup,
        problem:
          "Последнее сохранение повреждено. Доступна предыдущая рабочая копия.",
      };
    return {
      state: null,
      problem:
        raw || backupRaw
          ? "Сохранение не удалось прочитать. Начни новую игру только если готов заменить его."
          : "",
    };
  } catch {
    return { state: null, problem: "Локальное хранилище недоступно." };
  }
}
export function saveTo(store: StorageLike | null, s: GameState): boolean {
  if (!store) return false;
  try {
    const before = store.getItem(PRIMARY),
      body = JSON.stringify(s);
    if (before && before !== body && parse(before))
      store.setItem(BACKUP, before);
    store.setItem(PRIMARY, body);
    return true;
  } catch {
    return false;
  }
}
export function saveSettings(
  store: StorageLike | null,
  x: GameState["settings"],
) {
  try {
    store?.setItem(PREFS, JSON.stringify(x));
  } catch {
    /* virtual/private mode: still apply for this tab */
  }
}
export function readSettings(store: StorageLike | null) {
  try {
    const x = JSON.parse(store?.getItem(PREFS) || "null");
    return validSettings(x) ? x : null;
  } catch {
    return null;
  }
}
