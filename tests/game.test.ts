import test from "node:test";
import assert from "node:assert/strict";
import {
  createGame,
  createState,
  dist,
  inventoryAfter,
  walkable,
} from "../src/game/state";
import { BACKUP, PRIMARY, readSave, validState } from "../src/game/storage";
import {
  CROP,
  CROPS,
  ITEMS,
  MAPS,
  RECIPES,
  TOOLS,
  count,
  quests,
  stageOf,
  winCriteria,
} from "../src/game/data";
import type { Action, Cell, GameState } from "../src/game/contracts";
import { existsSync } from "node:fs";
class Mem {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}
function harness(store = new Mem(), start = 1_800_000_000_000) {
  let now = start;
  const game = createGame({
    storage: store,
    now: () => now,
    random: () => 0.99,
    tick: false,
  });
  const state = () => game.getState(),
    map = () => MAPS[state().player.location],
    dispatch = (a: Action) => game.dispatch(a),
    act = (a: Action) => {
      const r = dispatch(a);
      assert.ok(r.ok, JSON.stringify(a) + ": " + r.message);
      return r;
    },
    advance = (ms: number) => {
      now += ms;
      game.tick();
    };
  function walk(dest: Cell) {
    const s = state(),
      from = { c: s.player.c, r: s.player.r };
    if (dist(from, dest) === 0) return;
    const key = (p: Cell) => p.c + "," + p.r,
      queue = [from],
      old = new Map<string, Cell | null>([[key(from), null]]);
    for (let i = 0; i < queue.length && !old.has(key(dest)); i++)
      for (const [dc, dr] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const p = { c: queue[i].c + dc, r: queue[i].r + dr },
          k = key(p);
        if (!old.has(k) && walkable(s, p.c, p.r)) {
          queue.push(p);
          old.set(k, queue[i]);
        }
      }
    assert.ok(old.has(key(dest)), "No route " + key(dest) + " on " + map().id);
    const path: Cell[] = [];
    for (let p: Cell | null = dest; p && dist(p, from); p = old.get(key(p))!)
      path.push(p);
    for (const p of path.reverse()) act({ type: "move", ...p });
  }
  function reach(id: string) {
    const o =
      map().objects.find((x) => x.id === id) ||
      map().plots.find((p) => p.id === id);
    assert.ok(o?.approach, "Map target " + id);
    walk(o.approach);
  }
  function use(id: string) {
    reach(id);
    act({ type: "interact", id });
  }
  const service = (a: string) =>
    use(map().objects.find((o) => o.action === a)!.id);
  const select = (index: number) => act({ type: "select", index });
  const equip = (id: string) => act({ type: "equip", index: 6, id });
  const close = () => act({ type: "close" });
  function crop(id: string, n: number) {
    const m = map();
    const batch = m.plots.slice(0, n);
    assert.equal(batch.length, n);
    for (const p of batch) {
      reach(p.id);
      if (!state().plots[p.id].prepared) {
        select(0);
        act({ type: "interact", id: p.id });
      }
      equip("seed_" + id);
      act({ type: "interact", id: p.id });
      select(1);
      act({ type: "interact", id: p.id });
    }
    advance(CROP[id].seconds * 1000);
    select(4);
    for (const p of batch) use(p.id);
  }
  function claim() {
    for (const q of quests(state()))
      if (q.ready && !q.claimed) act({ type: "claim", id: q.id });
  }
  function buy(id: string, n: number) {
    service("open_shop");
    act({ type: "buy", id, qty: n });
    close();
  }
  function sell(id: string, n = count(state(), id)) {
    if (n) {
      service("open_shop");
      act({ type: "sell", id, qty: n });
      close();
    }
  }
  function gather(id: string) {
    const o = map().objects.find((x) => x.id === id)!;
    select(TOOLS.indexOf(o.resource!.toolId));
    use(id);
  }
  function craft(id: string) {
    service("open_crafting");
    act({ type: "craft", id });
    close();
  }
  function decorate(id: string) {
    const s = state(),
      cell = map().decorZones.find(
        (c) =>
          !s.decor.some(
            (d) => d.location === s.player.location && dist(d, c) === 0,
          ),
      )!;
    const adj = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]
      .map(([c, r]) => ({ c: c + cell.c, r: r + cell.r }))
      .find(
        (c) =>
          walkable(s, c.c, c.r) &&
          !map().decorZones.some((d) => dist(c, d) === 0),
      )!;
    walk(adj);
    equip(id);
    act({ type: "place", ...cell });
  }
  return {
    game,
    state,
    store,
    now: () => now,
    act,
    dispatch,
    advance,
    map,
    reach,
    use,
    service,
    walk,
    select,
    equip,
    close,
    crop,
    claim,
    buy,
    sell,
    gather,
    craft,
    decorate,
  };
}
test("fresh start, reachability, chest idempotence; actions check gear, range, water, time, maturity and capacity", () => {
  const h = harness();
  h.act({ type: "newGame" });
  const s = h.state();
  assert.ok(validState(s));
  assert.equal(s.inventory.filter(Boolean).length, 0);
  assert.equal(s.collected.length, 0);
  assert.equal(s.player.coins, 0);
  assert.equal(Object.keys(s.plots).length, 27);
  assert(!h.dispatch({ type: "interact", id: "starter_chest" }).ok);
  assert(!h.dispatch({ type: "move", c: 0, r: 0 }).ok);
  h.use("starter_chest");
  assert.equal(count(s, "seed_daisy"), 5);
  assert(!h.dispatch({ type: "interact", id: "starter_chest" }).ok);
  assert.equal(count(s, "seed_daisy"), 5);
  const id = "garden_plot_01";
  h.reach(id);
  h.select(1);
  assert(!h.dispatch({ type: "interact", id }).ok);
  h.select(0);
  h.act({ type: "interact", id });
  h.select(5);
  h.act({ type: "interact", id });
  h.advance(50000);
  assert.equal(stageOf(s.plots[id], s.now), 0);
  h.select(1);
  h.act({ type: "interact", id });
  assert(!h.dispatch({ type: "interact", id }).ok);
  for (let i = 1; i <= 4; i++) {
    h.advance(5000);
    assert.equal(stageOf(s.plots[id], s.now), i);
  }
  h.select(4);
  h.act({ type: "interact", id });
  assert.equal(count(s, "daisy"), 1);
  assert(!h.dispatch({ type: "interact", id }).ok);
  assert.equal(s.player.xp, 10);
  assert.equal(s.plots[id].prepared, true);
});
test("atomic stacks, no gear discard, economy rejects insufficient funds or remote use, map remains locked", () => {
  const full = Array.from({ length: 60 }, () => ({ id: "stone", qty: 99 }));
  assert.equal(inventoryAfter(full, {}, { daisy: 1 }), null);
  assert.equal(inventoryAfter(full, { stone: 1 }, { daisy: 1 }), null);
  assert.equal(full[0].qty, 99);
  assert.equal(
    inventoryAfter(full, { stone: 99 }, { daisy: 1 })![0]?.id,
    "daisy",
  );
  const h = harness();
  h.act({ type: "newGame" });
  h.use("starter_chest");
  assert(!h.dispatch({ type: "discard", index: 0, qty: 1, confirm: true }).ok);
  assert(!h.dispatch({ type: "buy", id: "daisy" }).ok);
  h.service("open_shop");
  assert(!h.dispatch({ type: "buy", id: "daisy" }).ok);
  h.close();
  h.reach("gate_meadow");
  assert(!h.dispatch({ type: "interact", id: "gate_meadow" }).ok);
  assert.equal(h.state().player.location, "garden");
  const s = h.state();
  h.act({ type: "moveSlot", index: 5, qty: 59 });
  assert.equal(s.inventory[59]?.id, "seed_daisy");
  h.act({ type: "discard", index: 59, qty: 5, confirm: true });
  h.reach("starter_chest");
  h.act({ type: "emergencySeed" });
  assert.equal(count(s, "seed_daisy"), 1);
  assert(!h.dispatch({ type: "emergencySeed" }).ok);
});
test("save reload, offline ripening, guarded reset, backup recovery, storage refusal", () => {
  const h = harness();
  h.act({ type: "newGame" });
  h.use("starter_chest");
  const id = "garden_plot_01";
  h.use(id);
  h.select(5);
  h.act({ type: "interact", id });
  h.select(1);
  h.act({ type: "interact", id });
  h.act({ type: "settings", key: "music", value: 14 });
  assert.ok(validState(JSON.parse(h.store.getItem(PRIMARY)!)));
  const loaded = harness(h.store, h.now() + 60000);
  assert.equal(loaded.state().hasSave, true);
  assert.equal(loaded.state().settings.music, 14);
  assert(!loaded.dispatch({ type: "newGame" }).ok);
  loaded.act({ type: "continue" });
  assert.equal(stageOf(loaded.state().plots[id], loaded.state().now), 4);
  loaded.select(4);
  loaded.act({ type: "interact", id });
  assert.equal(count(loaded.state(), "daisy"), 1);
  assert.ok(h.store.getItem(BACKUP));
  h.store.setItem(PRIMARY, "bad");
  assert.ok(readSave(h.store).state);
  assert.match(readSave(h.store).problem, /копия/);
  h.store.setItem(BACKUP, "{}");
  const broken = harness(h.store);
  assert(!broken.state().hasSave);
  assert(!broken.dispatch({ type: "newGame" }).ok);
  broken.act({ type: "newGame", confirm: true });
  assert.equal(count(broken.state(), "hoe"), 0);
  const refused = createGame({
    storage: {
      getItem: () => null,
      setItem() {
        throw Error("quota");
      },
    },
    tick: false,
  });
  refused.dispatch({ type: "newGame" });
  assert(!refused.getState().hasSave);
  assert.match(refused.getState().saveProblem, /записать/);
  refused.destroy();
});
test("all catalog art exists, all sixteen species have distinct prices, growth, sales and journal entries", () => {
  assert.equal(CROPS.length, 16);
  assert.equal(new Set(CROPS.map((x) => x.id)).size, 16);
  for (const i of Object.values(ITEMS)) assert.ok(existsSync(i.icon), i.icon);
  for (const c of CROPS) {
    assert.equal(ITEMS[c.seed].kind, "seed");
    assert(c.sell > c.buy);
    assert.equal(
      stageOf(
        { crop: c.id, prepared: true, plantedAt: 100, wateredAt: 100 },
        100 + c.seconds * 1000,
      ),
      4,
    );
  }
  for (const r of RECIPES)
    for (const id of Object.keys(r.ingredients)) assert.ok(ITEMS[id]);
});
test("legitimate campaign: full first harvest → sales → tools, craft, all visits and 16 crops → loss/retry/delivery → finale/free play; no injected items/coins/XP", () => {
  const h = harness(),
    a = h.act;
  h.act({ type: "newGame" });
  h.use("starter_chest");
  h.crop("daisy", 5);
  h.claim();
  h.sell("daisy", 2);
  const s = h.state();
  for (const o of h
    .map()
    .objects.filter((o) => o.resource?.restorationFirstClear))
    h.gather(o.id);
  assert.equal(s.cleared.length, 9);
  h.buy("lavender", 2);
  h.crop("lavender", 2);
  h.craft("wildflower_bouquet");
  h.service("timed_order");
  a({ type: "orderStart" });
  h.advance(91000);
  assert.equal(s.result, "loss");
  assert.equal(count(s, "wildflower_bouquet"), 1);
  a({ type: "orderRetry" });
  h.service("timed_order");
  a({ type: "orderDeliver" });
  assert.equal(s.stats.orders, 1);
  assert(!h.dispatch({ type: "orderDeliver" }).ok);
  h.close();
  for (const [id, n] of [
    ["rose", 2],
    ["sunflower", 2],
  ] as const) {
    h.buy(id, n);
    h.crop(id, n);
    h.sell(id);
  }
  h.claim();
  h.use("gate_meadow");
  assert.equal(s.player.location, "meadow");
  h.buy("hydrangea", 3);
  h.crop("hydrangea", 3);
  h.sell("hydrangea");
  h.claim();
  const farmMat = (id: string, n: number) => {
    while (count(s, id) < n) {
      const nodes = h.map().objects.filter((o) => o.resource?.itemId === id);
      for (const o of nodes) {
        if (count(s, id) >= n) break;
        if (s.resources[o.id] > s.now) h.advance(s.resources[o.id] - s.now + 1);
        h.gather(o.id);
      }
    }
  };
  for (const id of ["fence", "birdhouse", "bench"]) {
    const r = RECIPES.find((x) => x.id === id)!;
    for (const [k, n] of Object.entries(r.ingredients)) farmMat(k, n);
    h.craft(id);
    h.decorate(id);
  }
  h.claim();
  h.buy("rose", 8);
  h.crop("rose", 8);
  farmMat("wood", 12);
  h.craft("flower_arch");
  h.decorate("flower_arch");
  assert(s.player.level >= 4);
  for (const id of [
    "lily",
    "tulip",
    "peony",
    "iris",
    "poppy",
    "forget_me_not",
    "cornflower",
    "chrysanthemum",
    "snowdrop",
  ]) {
    while (s.player.level < CROP[id].level) {
      h.buy("lily", 4);
      h.crop("lily", 4);
      h.sell("lily");
      h.claim();
    }
    h.buy(id, 3);
    h.crop(id, 3);
    h.sell(id);
    h.claim();
  }
  while (s.player.level < 8) {
    h.buy("lily", 5);
    h.crop("lily", 5);
    h.sell("lily");
    h.claim();
  }
  h.service("open_shop");
  assert(!h.dispatch({ type: "buy", id: "moonflower" }).ok);
  h.close();
  h.use("gate_grove");
  h.buy("moonflower", 1);
  h.crop("moonflower", 1);
  h.buy("golden_orchid", 1);
  h.crop("golden_orchid", 1);
  h.claim();
  assert.equal(s.collected.length, 16);
  assert.ok(s.claimed.includes("botanist"));
  assert.ok(winCriteria(s).every(Boolean));
  h.use("final_fountain");
  assert.equal(s.result, "win");
  assert(s.won);
  a({ type: "freeplay" });
  assert(s.freeplay);
  assert.equal(s.panel, null);
  assert.ok(validState(s));
  assert.equal(h.store.getItem(PRIMARY) !== null, true);
  a({ type: "menu" });
  a({ type: "continue" });
  assert(s.freeplay);
  assert(s.won);
});

const actualBelt = (s: GameState) => s.inventory.slice(0,10).map(i => i?.id ?? null);
const totals = (items: GameState["inventory"]) => {
  const t: Record<string,number>={}; for (const i of items) if (i) t[i.id]=(t[i.id]??0)+i.qty;
  return t;
};

test("1.2 physical belt: 10 cells, moving to/from 0, swaps with backpack, pickup, purchase and last seed", () => {
  const h=harness(); h.act({type:"newGame"}); h.use("starter_chest");
  const s=h.state(); h.gather("garden_branch1"); h.gather("garden_stone1");
  assert.deepEqual(s.hotbar,[...TOOLS,"seed_daisy","wood","stone",null,null]);
  h.act({type:"moveSlot",index:5,qty:59});
  assert.equal(s.hotbar[5],null);
  h.act({type:"moveSlot",index:59,qty:9}); h.select(9);
  assert.equal(s.hotbar[9],"seed_daisy");
  assert.deepEqual(s.inventory[9],{id:"seed_daisy",qty:5});
  assert(!h.dispatch({type:"select",index:10}).ok);
  h.act({type:"moveSlot",index:6,qty:59});
  h.act({type:"moveSlot",index:7,qty:59});
  assert.equal(s.hotbar[7],"wood"); assert.equal(s.inventory[59]?.id,"stone");
  h.act({type:"discard",index:9,qty:4,confirm:true});
  h.reach("garden_plot_01"); h.select(0); h.act({type:"interact",id:"garden_plot_01"});
  h.select(9); h.act({type:"interact",id:"garden_plot_01"});
  assert.equal(s.hotbar[9],null); assert.equal(count(s,"seed_daisy"),0);
  h.select(1); h.use("garden_plot_01"); h.advance(21000); h.select(4); h.use("garden_plot_01");
  assert.equal(s.hotbar[5],"daisy"); h.sell("daisy");
  h.buy("daisy",1); assert.equal(s.hotbar[5],"seed_daisy");
  assert.deepEqual(s.hotbar,actualBelt(s));
  const loaded=harness(h.store,h.now()); loaded.act({type:"continue"});
  assert.deepEqual(loaded.state().inventory,s.inventory);
  assert.deepEqual(loaded.state().hotbar,actualBelt(s));
});

test("gathering an item stowed below the belt puts only the new pickup into a free belt cell", () => {
  const h=harness();h.act({type:"newGame"});h.use("starter_chest");h.gather("garden_branch1");
  const s=h.state();const before=count(s,"wood");h.act({type:"moveSlot",index:6,qty:59});
  h.gather("garden_branch2");
  assert.equal(s.inventory[59]?.qty,before);
  assert.equal(s.hotbar[6],"wood");
  assert.equal(s.inventory[6]?.qty,count(s,"wood")-before);
});

test("old 7-slot saves with changed, depleted or duplicate shortcuts migrate by swapping physical stacks, even in a full bag", () => {
  const h=harness(); h.act({type:"newGame"}); h.use("starter_chest");
  const raw=JSON.parse(h.store.getItem(PRIMARY)!);
  for(let i=6;i<60;i++)raw.inventory[i]={id:"wood",qty:i};
  raw.inventory[59]={id:"seed_lavender",qty:41};
  raw.hotbar=["seed_lavender","watering_can","seed_rose","pickaxe","pruning_shears","hoe","hoe"];
  raw.selected=5;
  h.store.setItem(PRIMARY,JSON.stringify(raw));
  const loaded=harness(h.store); assert(loaded.state().hasSave);
  loaded.act({type:"continue"}); loaded.act({type:"save"});
  const s=loaded.state(); assert.deepEqual(totals(s.inventory),totals(raw.inventory));
  assert.equal(s.inventory.length,60); assert.equal(s.inventory.filter(Boolean).length,60);
  assert.equal(s.selected,5); assert.equal(s.hotbar[5],"hoe");
  assert.equal(s.hotbar[0],"seed_lavender"); assert.equal(s.hotbar.length,10);
  assert.deepEqual(s.hotbar,actualBelt(s));
  const savedAgain=readSave(h.store).state!; assert.deepEqual(savedAgain.inventory,s.inventory);
  assert.deepEqual(JSON.parse(h.store.getItem(BACKUP)!).hotbar,raw.hotbar);
});

test("when stacks repeat, the selected planting stack decrements, and drag merges only what fits", () => {
  const h=harness(); h.act({type:"newGame"}); h.use("starter_chest");
  const raw=JSON.parse(h.store.getItem(PRIMARY)!);
  raw.inventory[9]={id:"seed_daisy",qty:1};
  raw.inventory[21]={id:"stone",qty:7};raw.inventory[22]={id:"stone",qty:96};
  raw.hotbar=actualBelt(raw);
  h.store.setItem(PRIMARY,JSON.stringify(raw));
  const l=harness(h.store);l.act({type:"continue"}); const s=l.state();
  l.reach("garden_plot_01");l.select(0);l.act({type:"interact",id:"garden_plot_01"});
  l.select(9);l.act({type:"interact",id:"garden_plot_01"});
  assert.equal(s.inventory[5]?.qty,5); assert.equal(s.inventory[9],null);assert.equal(s.hotbar[9],null);
  l.act({type:"moveSlot",index:21,qty:22});
  assert.equal(s.inventory[21]?.qty,4);assert.equal(s.inventory[22]?.qty,99);
  assert(!l.dispatch({type:"moveSlot",index:21,qty:22}).ok);
  assert.equal(count(s,"stone"),103); assert.deepEqual(s.hotbar,actualBelt(s));
});

test("free placement: usable outside pads, durable, removable; cannot overwrite water, plots, occupied ground or arrival", async () => {
  const {canPlaceDecor,resourceAvailable}=await import("../src/game/placement");
  const h=harness(); h.act({type:"newGame"}); h.use("starter_chest");
  h.gather("garden_branch1"); h.gather("garden_branch2"); h.gather("garden_branch3");
  h.craft("fence"); h.equip("fence"); const m=h.map(),s=h.state();
  const node=m.objects.find(o=>o.id==="garden_wood_repeat")!;
  assert(!canPlaceDecor(s,node.cell)); h.gather(node.id); h.equip("fence");
  assert(!m.decorZones.some(p=>dist(p,node.cell)===0));
  assert(canPlaceDecor(s,node.cell)); assert(!h.dispatch({type:"place",...node.cell,rotation:7 as 0}).ok);
  assert.equal(count(s,"fence"),1); h.act({type:"place",...node.cell,rotation:1});
  assert(!s.hotbar.includes("fence"));assert(!walkable(s,node.cell.c,node.cell.r));
  assert(!canPlaceDecor(s,node.cell));
  h.advance(200000); assert(!resourceAvailable(s,node.id));
  const loaded=harness(h.store,h.now());loaded.act({type:"continue"});
  assert(loaded.state().decor.some(d=>d.id==="fence"&&dist(d,node.cell)===0&&d.rotation===1));
  const legacy=JSON.parse(h.store.getItem(PRIMARY)!);
  delete legacy.decor[0].rotation; legacy.hotbar=legacy.hotbar.slice(0,7); legacy.selected=Math.min(legacy.selected,6);
  assert(validState(legacy)); const oldStore=new Mem();oldStore.setItem(PRIMARY,JSON.stringify(legacy));
  assert.equal(readSave(oldStore).state!.decor[0].rotation,0);
  Object.assign(legacy.decor[0],{rotation:3});assert(!validState(legacy));
  loaded.act({type:"removeDecor",...node.cell});
  assert(resourceAvailable(loaded.state(),node.id));assert(loaded.state().hotbar.includes("fence"));
  for (const cell of [s.player,m.spawn,m.plots[0].cell,m.objects[0].cell,{c:-1,r:8}]) assert(!canPlaceDecor(s,cell));
  const waterR=m.terrain.findIndex(row=>row.includes("w"));assert(!canPlaceDecor(s,{r:waterR,c:m.terrain[waterR].indexOf("w")}));
});

test("a fence cannot seal the only exit from the gardener's cell", async () => {
  const {canPlaceDecor}=await import("../src/game/placement");
  const s=createState(1800000000000); Object.assign(s.player,{c:10,r:11});
  const more= [{c:11,r:11},{c:10,r:10},{c:10,r:12}];
  s.decor=more.map(cell=>({...cell,id:"fence",location:"garden"}));
  assert(!canPlaceDecor(s,{c:9,r:11}));
});

test("1.3: stone credit measures units across respawns and maps, never failed use, wood, weeds, crafting costs or sales", () => {
  const h=harness(); h.act({type:"newGame"}); h.use("starter_chest");
  const s=h.state(), meadow=()=>quests(s).find(q=>q.id==="meadow")!;
  assert.equal(s.stats.stoneMined,0); assert(!winCriteria(s)[0]); assert(!meadow().ready);
  h.gather("garden_branch1"); h.gather("garden_weed1");
  const id="garden_stone_repeat", node=h.map().objects.find(o=>o.id===id)!.resource!;
  h.reach(id); assert(!h.dispatch({type:"interact",id}).ok);
  assert.equal(s.stats.stoneMined,0);
  h.gather(id); assert.equal(s.stats.stoneMined,node.quantity);
  assert(!h.dispatch({type:"interact",id}).ok);
  const oldBag=s.inventory;
  h.advance(node.respawnSeconds*1000+1);
  s.inventory=s.inventory.map(i=>i??{id:"daisy",qty:99}).map(i=>i.id==="stone"?{id:"stone",qty:99}:i);
  assert.match(h.dispatch({type:"interact",id}).message,/место/);
  assert.equal(s.stats.stoneMined,node.quantity);
  s.inventory=oldBag;
  h.gather(id);
  assert.equal(s.stats.stoneMined,8); assert(!meadow().ready); // still level 1
  assert(!winCriteria(s)[0]);
  s.player.level=3;
  assert(meadow().ready); h.act({type:"claim",id:"meadow"}); assert(!h.dispatch({type:"claim",id:"meadow"}).ok);
  h.craft("lantern"); assert.equal(count(s,"stone"),2);
  h.crop("daisy",1); h.sell("daisy",1);
  assert.equal(s.stats.stoneMined,8); assert(meadow().claimed);
  h.use("gate_meadow"); h.gather("meadow_stone1");
  assert.equal(s.stats.stoneMined,12); assert(winCriteria(s)[0]); assert.equal(s.cleared.includes(id),false);
  const loaded=harness(h.store,h.now()); loaded.act({type:"continue"});
  assert.equal(loaded.state().stats.stoneMined,12); assert(quests(loaded.state()).find(q=>q.id==="meadow")!.claimed);
  loaded.state().player.level=8; loaded.use("gate_grove"); loaded.gather("grove_stone1");
  assert.equal(loaded.state().stats.stoneMined,16);
});

test("1.3: fresh fountain shows real remaining units, keeps other gates and allows the win after the last stone", () => {
  const h=harness(); h.act({type:"newGame"}); h.use("starter_chest");
  const s=h.state(); s.player.level=9; h.use("gate_meadow"); h.use("gate_grove");
  h.reach("final_fountain");
  const fountain=()=>h.dispatch({type:"interact",id:"final_fountain"});
  const empty=fountain(); assert(!empty.ok); assert.match(empty.message,/добыть ещё 9 камней/); assert.match(empty.message,/установить цветочную арку/);
  h.gather("grove_stone1"); h.reach("final_fountain"); assert.match(fountain().message,/добыть ещё 5 камней/);
  h.gather("grove_stone2"); h.reach("final_fountain"); assert.match(fountain().message,/добыть ещё 1 камень/);
  s.collected=CROPS.slice(0,8).map(c=>c.id); s.stats.orders=1;
  s.decor.push({...MAPS.grove.decorZones[0],id:"flower_arch",location:"grove"});
  assert(!fountain().ok); assert(!s.won);
  h.advance(66000); h.gather("grove_stone1"); h.use("final_fountain");
  assert(s.won); assert.equal(s.result,"win");
});

test("1.3 migration preserves mined stock, costs of existing décor, unique mined nodes, earned quest and win; never resets or double credits", () => {
  const decode=(fixture:GameState,legacy=true)=>{
    const wire=JSON.parse(JSON.stringify(fixture)); if(legacy) delete wire.stats.stoneMined;
    const store=new Mem();store.setItem(PRIMARY,JSON.stringify(wire));return readSave(store).state!;
  };
  const blank=createState(); assert.equal(decode(blank).stats.stoneMined,0);
  blank.player.level=9; blank.stats.gathered=100; blank.resources.garden_branch1=-1;
  assert.equal(decode(blank).stats.stoneMined,0); // level, weeds/wood, or total gathers alone prove nothing
  const byNode=createState(); byNode.resources.meadow_stone1=1; byNode.resources.grove_stone1=99999;
  byNode.cleared=["garden_stone1"]; byNode.resources.garden_stone1=-1;
  assert.equal(decode(byNode).stats.stoneMined,12); // same garden rock counted once
  const byBag=createState(); byBag.inventory[11]={id:"stone",qty:5};
  byBag.inventory[12]={id:"bench",qty:1};
  byBag.decor.push({id:"lantern",location:"garden",...MAPS.garden.decorZones[0]});
  assert.equal(decode(byBag).stats.stoneMined,13); assert.equal(count(decode(byBag),"stone"),5);
  byBag.stats.stoneMined=2; assert.equal(decode(byBag,false).stats.stoneMined,2);
  const oldQuest=createState(); oldQuest.player.level=3; oldQuest.claimed.push("meadow");
  assert.equal(decode(oldQuest).stats.stoneMined,6); assert(quests(decode(oldQuest)).find(q=>q.id==="meadow")!.ready);
  const oldWin=createState(); oldWin.won=true; oldWin.freeplay=true;
  const won=decode(oldWin); assert(won.won&&won.freeplay); assert(winCriteria(won)[0]);
  const invalid=JSON.parse(JSON.stringify(blank));invalid.stats.stoneMined=-1;assert(!validState(invalid));
});

test("1.3: a level-9 legacy miner who used one respawning rock for 100 stones can claim Meadow and finish at the fountain without more mining", () => {
  const s=createState(1800000000000); s.player.level=9; s.stats.gathered=25;
  s.resources.grove_stone1=s.now+20000; // old format retains only the last extraction
  s.unlocked=["garden","meadow","grove"]; Object.assign(s.player, MAPS.grove.spawn,{location:"grove"});
  s.collected=CROPS.slice(0,8).map(c=>c.id); s.stats.orders=1;
  s.decor.push({...MAPS.grove.decorZones[0],location:"grove",id:"flower_arch"});
  const wire=JSON.parse(JSON.stringify(s)); delete wire.stats.stoneMined;
  const store=new Mem();store.setItem(PRIMARY,JSON.stringify(wire));const h=harness(store); h.act({type:"continue"});
  assert.equal(count(h.state(),"stone"),0);assert.equal(h.state().stats.stoneMined,9);
  h.act({type:"claim",id:"meadow"}); assert(!h.dispatch({type:"claim",id:"meadow"}).ok);
  h.use("final_fountain");assert(h.state().won);
  const saved=readSave(store).state!; assert.equal(saved.stats.stoneMined,9);assert(saved.won); assert(saved.claimed.includes("meadow"));
});
