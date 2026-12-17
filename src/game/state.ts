import { HOTBAR_SIZE, hotkeyLabel } from "./contracts";
import { canPlaceDecor, resourceAvailable } from "./placement";
import type {
  Action,
  ActionResult,
  Cell,
  GameAPI,
  GameState,
  LocationId,
  Panel,
  Slot,
} from "./contracts";
import {
  CROP,
  CROPS,
  ITEMS,
  MAPS,
  RECIPES,
  SKILLS,
  TOOLS,
  count,
  nextXP,
  quests,
  salePrice,
  slotHint,
  stageOf,
  restorationGoals,
} from "./data";
import {
  readSave,
  saveTo,
  readSettings,
  saveSettings,
  type StorageLike,
} from "./storage";
export const dist = (a: Cell, b: Cell) =>
  Math.abs(a.c - b.c) + Math.abs(a.r - b.r);
export function createState(now = Date.now()): GameState {
  const pots = Object.fromEntries(
    Object.values(MAPS).flatMap((m) =>
      m.plots.map((p) => [
        p.id,
        { prepared: false, crop: null, plantedAt: 0, wateredAt: 0 },
      ]),
    ),
  );
  return {
    version: 1,
    now,
    updatedAt: now,
    startedAt: now,
    started: false,
    hasSave: false,
    saveProblem: "",
    chest: false,
    player: {
      ...MAPS.garden.spawn,
      location: "garden",
      level: 1,
      xp: 0,
      coins: 0,
      energy: 100,
      facing: "south",
    },
    inventory: Array(60).fill(null),
    hotbar: Array(HOTBAR_SIZE).fill(null),
    selected: 0,
    plots: pots,
    resources: {},
    decor: [],
    cleared: [],
    collected: [],
    unlocked: ["garden"],
    stats: {
      prepared: 0,
      harvested: 0,
      grown: {},
      crafted: 0,
      placed: [],
      orders: 0,
      gathered: 0,
      stoneMined: 0,
      trades: 0,
    },
    claimed: [],
    skills: { gardener: 0, trader: 0, crafter: 0 },
    skillPoints: 0,
    order: {
      status: "idle",
      deadline: 0,
      item: "wildflower_bouquet",
      qty: 1,
      coins: 150,
      xp: 120,
    },
    won: false,
    freeplay: false,
    panel: "menu",
    result: null,
    toast: { id: 0, text: "", ok: true },
    event: { id: 0, kind: "", target: "" },
    settings: { music: 32, sound: 65, reducedMotion: false },
    lastWell: 0,
    energyAt: now,
  };
}
export const readyNode = resourceAvailable;
/** Runtime view for scene consumers. The belt owns no independent stacks or bindings. */
function syncHotbar(s: GameState) {
  s.hotbar = s.inventory.slice(0, HOTBAR_SIZE).map(slot => slot?.id ?? null);
}
export function walkable(s: GameState, c: number, r: number): boolean {
  const m = MAPS[s.player.location];
  return (
    Number.isInteger(c) &&
    Number.isInteger(r) &&
    !!m.legend[m.terrain[r]?.[c]]?.walkable &&
    !m.objects.some(
      (o) =>
        (!o.resource || readyNode(s, o.id)) &&
        o.collisionCells.some((p) => p.c === c && p.r === r),
    ) &&
    !s.decor.some(
      (d) => d.location === s.player.location && d.c === c && d.r === r,
    )
  );
}
const int = (n: unknown, min: number, max: number) =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;
export function inventoryAfter(
  slots: (Slot | null)[],
  cost: Record<string, number>,
  gain: Record<string, number>,
  preferredCostSlot?: number,
): (Slot | null)[] | null {
  const out = slots.map((v) => (v ? { ...v } : null));
  for (const [id, q] of Object.entries(cost)) {
    if (!ITEMS[id] || !int(q, 0, 100000)) return null;
    let left = q;
    const order = Array.from({length: out.length}, (_, i) => i);
    // When planting/building, consume the chosen physical stack, not a twin elsewhere.
    if (preferredCostSlot !== undefined && int(preferredCostSlot, 0, out.length - 1)) {
      order.splice(preferredCostSlot, 1);
      order.unshift(preferredCostSlot);
    }
    for (const i of order) {
      if (!left) break;
      const p = out[i];
      if (p?.id !== id) continue;
      const n = Math.min(left, p.qty);
      p.qty -= n;
      left -= n;
      if (!p.qty) out[i] = null;
    }
    if (left) return null;
  }
  // Keep the user's existing arrangement, including items deliberately stowed in the backpack.
  // Remember where each newly gained unit stacked so pickups can reach a free belt cell.
  const stackedOutside: { i: number; n: number; id: string }[] = [];
  for (const [id, q] of Object.entries(gain)) {
    if (!ITEMS[id] || !int(q, 0, 100000)) return null;
    let left = q;
    const max = ITEMS[id].kind === "tool" ? 1 : 99;
    for (let i=0; i<out.length && left; i++) {
      const p=out[i];
      if (p?.id !== id || p.qty >= max) continue;
      const n = Math.min(left, max - p.qty);
      p.qty += n;
      if (i >= HOTBAR_SIZE) stackedOutside.push({i,n,id});
      left -= n;
    }
    for (let i = 0; i < out.length && left; i++) {
      if (out[i]) continue;
      const n = Math.min(left, max);
      out[i] = { id, qty: n };
      left -= n;
    }
    if (left) return null;
  }
  // Only after checking capacity for the whole transaction: don't cause a false
  // "bag full" because one gain used a belt slot needed for a different item.
  for (const {i,n,id} of stackedOutside) {
    const belt=out.slice(0,HOTBAR_SIZE);
    // Consolidate a split pickup onto its new belt stack, even if it topped
    // up several existing backpack stacks during the provisional allocation.
    let dest=belt.findIndex(slot=>slot?.id===id && slot.qty<99);
    if(dest<0) dest=belt.indexOf(null);
    if(dest<0) continue;
    const source=out[i]!, target=out[dest]??{id,qty:0};
    const move=Math.min(n,99-target.qty);
    target.qty+=move; out[dest]=target; source.qty-=move;
    if(!source.qty) out[i]=null;
  }
  return out;
}
function gainXP(s: GameState, n: number) {
  s.player.xp += n;
  while (s.player.xp >= nextXP(s.player.level)) {
    s.player.xp -= nextXP(s.player.level);
    s.player.level++;
    s.skillPoints++;
  }
}
function event(s: GameState, kind: string, target = "") {
  s.event = { id: s.event.id + 1, kind, target };
}
const service: Partial<Record<Exclude<Panel, null>, string>> = {
  shop: "open_shop",
  craft: "open_crafting",
  order: "timed_order",
};
const panels = [
  "inventory",
  "profile",
  "shop",
  "craft",
  "quests",
  "collection",
  "map",
  "settings",
  "order",
  "pause",
  "tools",
  "help",
];
interface GameOptions {
  storage?: StorageLike | null;
  now?: () => number;
  random?: () => number;
  tick?: boolean;
}
export function createGame(
  options: GameOptions = {},
): GameAPI & { destroy: () => void; flush: () => boolean; tick: () => void } {
  const clock = options.now ?? Date.now,
    rand = options.random ?? Math.random,
    store = options.storage ?? null;
  const listeners = new Set<(s: GameState) => void>();
  let s = createState(clock());
  let prevWritten = -Infinity,
    movementDirty = false,
    problemReported = false;
  const found = readSave(store);
  if (found.state) {
    s = found.state;
    syncHotbar(s);
    s.started = false;
    s.panel = "menu";
    s.result = null;
    s.hasSave = true;
    s.now = clock();
    s.toast = { id: 0, text: "", ok: true };
    s.event = { id: 0, kind: "", target: "" };
  }
  s.settings = readSettings(store) ?? s.settings;
  s.saveProblem = found.problem;
  function notify() {
    for (const f of [...listeners]) f(s);
  }
  function show(text: string, ok = true) {
    s.toast = { id: s.toast.id + 1, text, ok };
  }
  function flush() {
    if (!s.started && !movementDirty) return false;
    s.updatedAt = clock();
    const ok = saveTo(store, s);
    movementDirty = false;
    prevWritten = s.updatedAt;
    if (!ok && !problemReported) {
      problemReported = true;
      s.saveProblem =
        "Браузер не разрешил записать игру. Разреши хранение данных или оставь вкладку открытой.";
      show(s.saveProblem, false);
    }
    if (ok) s.hasSave = true;
    return ok;
  }
  function time() {
    const now = clock();
    s.now = now;
    if (!s.started) return;
    const elapsed = Math.max(0, now - s.energyAt);
    if (s.order.status === "active") s.energyAt = now;
    else if (elapsed >= 2000) {
      s.player.energy = Math.min(
        100,
        s.player.energy + Math.floor(elapsed / 2000),
      );
      s.energyAt = now - (elapsed % 2000);
    }
    if (s.order.status === "active" && now >= s.order.deadline) {
      s.order.status = "failed";
      s.result = "loss";
      s.panel = "result";
      event(s, "fail");
      show("Заказ просрочен. Цветы и весь прогресс остались у тебя.", false);
      flush();
    }
    if (movementDirty && now - prevWritten >= 4000) flush();
  }
  function nearService(panel: Exclude<Panel, null>) {
    return MAPS[s.player.location].objects.some(
      (o) => o.action === service[panel] && dist(o.cell, s.player) <= 1,
    );
  }
  function err(message: string): ActionResult {
    show(message, false);
    notify();
    return { ok: false, message };
  }
  function done(
    message = "",
    persist = true,
    kind = "",
    target = "",
  ): ActionResult {
    if (kind) event(s, kind, target);
    if (message) show(message);
    if (persist) {
      s.updatedAt = s.now;
      flush();
    }
    notify();
    return { ok: true, message };
  }
  function energy(n: number) {
    if (s.player.energy < n) return false;
    s.player.energy -= n;
    return true;
  }
  const tired = () =>
    err("Не хватает энергии. Отдохни на скамье или восстанови силы у колодца.");
  function recovery() {
    if (!s.chest) return err("Сначала открой старый сундук.");
    if (
      s.player.coins >= 20 ||
      s.inventory.some(
        (v) => v && ["seed", "flower", "bouquet"].includes(ITEMS[v.id].kind),
      ) ||
      Object.values(s.plots).some((p) => p.crop)
    )
      return err(
        "У тебя уже есть семена, урожай или деньги на следующую посадку.",
      );
    if (!transact({}, { seed_daisy: 1 })) return err("В рюкзаке нет свободного места.");
    return done("В сундуке осталось запасное семечко ромашки.", true, "reward");
  }
  function open(p: Panel) {
    if (!p) return close();
    if (!panels.includes(p)) return err("Это окно недоступно.");
    if (!s.started && !["settings", "collection", "help"].includes(p))
      return err("Сначала начни или продолжи игру.");
    if (s.started && s.panel === "result" && s.result === "win" && !s.freeplay)
      return err("Сначала выбери продолжение свободной игры.");
    if (service[p] && !nearService(p))
      return err(
        "Подойди к " +
          (
            {
              shop: "лавке семян",
              craft: "верстаку",
              order: "почтовому ящику",
            } as Record<string, string>
          )[p] +
          " на карте.",
      );
    s.panel = p;
    return done("", false, "ui_click");
  }
  function close() {
    if (s.result === "win" && !s.freeplay) {
      s.panel = "result";
      return done("", false);
    }
    const loss = s.result === "loss";
    if (loss) {
      s.result = null;
      s.order.status = "idle";
    }
    s.panel = s.started ? null : "menu";
    return done("", loss, "ui_click");
  }
  function transact(
    cost: Record<string, number>,
    gain: Record<string, number>,
    preferredCostSlot?: number,
  ) {
    const b = inventoryAfter(s.inventory, cost, gain, preferredCostSlot);
    if (!b) return false;
    s.inventory = b;
    syncHotbar(s);
    return true;
  }
  function atPlot(id: string) {
    const p = s.plots[id],
      active = s.hotbar[s.selected];
    if (!s.chest) return err("Инструменты лежат в сундуке у крыльца.");
    if (!active) return err("Выбери инструмент или семена внизу экрана.");
    if (!p.prepared) {
      if (active !== "hoe")
        return err("Сначала вскопай грядку мотыгой" + slotHint(s, "hoe") + ".");
      if (!energy(1)) return tired();
      p.prepared = true;
      s.stats.prepared++;
      return done("Грядка готова. Теперь выбери семена. ", true, "hoe", id);
    }
    if (!p.crop) {
      const crop = CROP[active.replace(/^seed_/, "")];
      if (!active.startsWith("seed_") || !crop)
        return err(
          "Эта грядка свободна. Выбери семена из быстрых слотов или рюкзака.",
        );
      if (count(s, active) < 1)
        return err("Семена закончились. Загляни в лавку.");
      if (!energy(1)) return tired();
      transact({ [active]: 1 }, {}, s.selected);
      p.crop = crop.id;
      p.plantedAt = s.now;
      p.wateredAt = 0;
      return done(
        "Посажено: " +
          crop.name +
          ". Полей лейкой" +
          slotHint(s, "watering_can") +
          ".",
        true,
        "plant",
        id,
      );
    }
    const crop = CROP[p.crop];
    if (!p.wateredAt) {
      if (active !== "watering_can")
        return err(
          "Семена ждут первого полива. Выбери лейку" +
            slotHint(s, "watering_can") +
            ".",
        );
      if (!energy(1)) return tired();
      p.wateredAt = s.now;
      return done(
        "Полито. До цветения: " + crop.seconds + " с.",
        true,
        "water",
        id,
      );
    }
    if (stageOf(p, s.now) < 4)
      return err(
        "До цветения: " +
          Math.ceil((p.wateredAt + crop.seconds * 1000 - s.now) / 1000) +
          " с. Поливать повторно не нужно.",
      );
    if (active !== "pruning_shears")
      return err(
        "Цветок созрел! Возьми секатор" + slotHint(s, "pruning_shears") + ".",
      );
    if (s.player.energy < 1) return tired();
    let bag = inventoryAfter(s.inventory, {}, { [crop.id]: 1 });
    if (!bag) return err("Рюкзак полон. Цветок останется на грядке.");
    const bonus = rand() < 0.2 + 0.1 * s.skills.gardener;
    const withSeed = bonus ? inventoryAfter(bag, {}, { [crop.seed]: 1 }) : null;
    s.inventory = withSeed || bag;
    syncHotbar(s);
    energy(1);
    const first = !s.collected.includes(crop.id);
    if (first) s.collected.push(crop.id);
    s.stats.harvested++;
    s.stats.grown[crop.id] = (s.stats.grown[crop.id] || 0) + 1;
    gainXP(s, crop.xp);
    p.crop = null;
    p.plantedAt = 0;
    p.wateredAt = 0;
    return done(
      crop.name +
        " · +" +
        crop.xp +
        " опыта" +
        (first ? " · новая запись в гербарии!" : "") +
        (withSeed ? " · +1 семя" : ""),
      true,
      "harvest",
      id,
    );
  }
  function postalStart() {
    if (!nearService("order") || s.panel !== "order")
      return err("Чтобы принять заказ, подойди к почтовому ящику.");
    if (s.order.status === "active")
      return err("У тебя уже есть активный заказ.");
    if (s.stats.harvested < 3)
      return err("Сначала вырасти 3 цветка: почта откроет первый заказ.");
    const o = s.order;
    o.status = "active";
    o.deadline = s.now + 90000;
    s.result = null;
    s.panel = null;
    return done(
      "Заказ принят на 90 секунд: " +
        ITEMS[o.item].name +
        " ×" +
        o.qty +
        ". Доставь к почтовому ящику.",
      true,
      "ui_click",
    );
  }
  function nextOrder() {
    const pool = s.collected
      .filter((id) => !CROPS.slice(0, 8).some((c) => c.id === id))
      .concat(
        s.collected.filter((id) => CROPS.slice(0, 8).some((c) => c.id === id)),
      );
    if (s.stats.orders % 3 !== 0 && pool.length) {
      s.order.item = pool[(s.stats.orders - 1) % pool.length];
      s.order.qty = 2;
      s.order.coins = Math.round(ITEMS[s.order.item].sell * 2.7);
      s.order.xp = 70;
    } else {
      s.order.item = "wildflower_bouquet";
      s.order.qty = 1;
      s.order.coins = 150;
      s.order.xp = 120;
    }
  }
  function interact(id: string) {
    const map = MAPS[s.player.location],
      plot = map.plots.find((p) => p.id === id),
      obj = map.objects.find((o) => o.id === id);
    const target = plot || obj;
    if (!target || dist(s.player, target.cell) > 1)
      return err("Подойди ближе.");
    if (plot) return atPlot(id);
    if (!obj?.action) return err("Здесь можно просто полюбоваться садом.");
    switch (obj.action) {
      case "open_starter_chest": {
        if (s.chest) return recovery();
        if (
          !transact(
            {},
            Object.fromEntries([
              ...TOOLS.map((k) => [k, 1]),
              ["seed_daisy", 5],
            ]),
          )
        )
          return err("Рюкзак полон.");
        s.chest = true;
        s.selected = 0;
        return done(
          "В сундуке 5 инструментов и 5 семян ромашки. Отправляйся к грядкам!",
          true,
          "reward",
          id,
        );
      }
      case "open_shop":
        return open("shop");
      case "open_crafting":
        return open("craft");
      case "timed_order":
        return open("order");
      case "rest":
        s.player.energy = 100;
        s.energyAt = s.now;
        return done(
          "Минутка на скамейке. Энергия полностью восстановлена.",
          true,
          "reward",
          id,
        );
      case "refill_or_rest":
        if (s.player.energy === 100)
          return err("Силы уже полностью восстановлены.");
        if (s.now - s.lastWell < 15000)
          return err(
            "Колодец наполнится через " +
              Math.ceil((15000 - s.now + s.lastWell) / 1000) +
              " с.",
          );
        s.player.energy = Math.min(100, s.player.energy + 20);
        s.lastWell = s.now;
        return done("Прохладная вода: +20 энергии.", true, "water", id);
      case "travel": {
        const t = map.transitions.find((t) => t.objectId === id);
        if (!t) return err("Переход не найден.");
        if (s.player.level < t.requiresLevel)
          return err("Тропа закрыта до уровня " + t.requiresLevel + ".");
        s.player.location = t.targetLocation;
        Object.assign(s.player, t.targetSpawn);
        if (!s.unlocked.includes(t.targetLocation))
          s.unlocked.push(t.targetLocation);
        return done(MAPS[t.targetLocation].title, true, "travel", id);
      }
      case "gather": {
        const res = obj.resource;
        if (!res) return err("Нет ресурса.");
        if (!readyNode(s, id))
          return err(
            s.resources[id] === -1
              ? "Здесь уже чисто."
              : "Ресурс восстановится позже.",
          );
        if (s.hotbar[s.selected] !== res.toolId || !count(s, res.toolId))
          return err("Нужен инструмент: " + ITEMS[res.toolId].name + ".");
        if (s.player.energy < 3) return tired();
        if (res.itemId && !transact({}, { [res.itemId]: res.quantity }))
          return err("Освободи место в рюкзаке.");
        energy(3);
        s.resources[id] = res.respawnSeconds
          ? s.now + 1000 * res.respawnSeconds
          : -1;
        if (res.itemId === "stone") s.stats.stoneMined += res.quantity;
        s.stats.gathered = (s.stats.gathered ?? s.cleared.length) + 1;
        if (res.restorationFirstClear && !s.cleared.includes(id))
          s.cleared.push(id);
        gainXP(s, res.xp);
        return done(
          (res.itemId
            ? ITEMS[res.itemId].name + " ×" + res.quantity
            : "Сорняки убраны") +
            " · +" +
            res.xp +
            " опыта",
          true,
          "gather",
          id,
        );
      }
      case "show_rare_flower_hint":
        return done(
          "Лунный цветок и золотая орхидея продаются только в роще. Их собирают для финальной композиции.",
          false,
        );
      case "check_final_restoration": {
        if (s.won)
          return done(
            "Твой сад восстановлен. Фонтан журчит в честь хранительницы!",
            false,
          );
        const missing = restorationGoals(s).filter(g => !g.done);
        if (missing.length)
          return err("Для финала осталось: " + missing.map(g => g.remaining).join("; ") + ".");
        s.won = true;
        s.result = "win";
        s.panel = "result";
        return done("Сад снова цветёт!", true, "reward", id);
      }
      default:
        return err("Здесь нет действия.");
    }
  }
  function dispatch(a: Action): ActionResult {
    time();
    const id = a.id || "",
      q = a.qty ?? 1;
    if (a.type === "newGame") {
      if ((s.hasSave || s.started || found.problem) && !a.confirm)
        return err("Требуется подтверждение новой игры.");
      const settings = { ...s.settings };
      s = createState(clock());
      s.settings = settings;
      s.started = true;
      s.panel = null;
      movementDirty = true;
      return done(
        "", // The persistent HUD already explains the first step.
        true,
        "start",
      );
    }
    if (a.type === "continue") {
      if (!s.hasSave) return err("Сохранения пока нет.");
      s.started = true;
      s.result =
        s.won && !s.freeplay
          ? "win"
          : s.order.status === "failed"
            ? "loss"
            : null;
      s.panel = s.result ? "result" : null;
      time();
      return done("", false, "start");
    }
    if (a.type === "settings") {
      if (a.key === "sound" || a.key === "music") {
        if (!int(a.value, 0, 100)) return err("Громкость от 0 до 100.");
        s.settings[a.key] = a.value as number;
      } else if (a.key === "reducedMotion" && typeof a.value === "boolean")
        s.settings.reducedMotion = a.value;
      else return err("Неизвестная настройка.");
      saveSettings(store, s.settings);
      return done("", false);
    }
    if (a.type === "open") return open(a.panel || null);
    if (a.type === "close" || a.type === "resume") return close();
    if (!s.started) return err("Сначала начни игру.");
    if (a.type === "save") {
      const ok = flush();
      return ok
        ? done("Игра сохранена.", false, "ui_click")
        : err(s.saveProblem || "Не удалось сохранить игру.");
    }
    if (a.type === "menu") {
      flush();
      s.started = false;
      s.panel = "menu";
      s.result = null;
      return done("", false, "ui_click");
    }
    if (a.type === "freeplay") {
      if (!s.won) return err("Сначала восстанови сад.");
      s.freeplay = true;
      s.result = null;
      s.panel = null;
      return done("Свободная игра открыта. Сад твой!", true, "reward");
    }
    if (a.type === "move") {
      if (s.panel || !int(a.c, 0, 100) || !int(a.r, 0, 100))
        return { ok: false, message: "" };
      const dest = { c: a.c!, r: a.r! };
      if (dist(s.player, dest) !== 1 || !walkable(s, dest.c, dest.r))
        return { ok: false, message: "Путь закрыт." };
      Object.assign(s.player, dest);
      if (["north", "south", "east", "west"].includes(a.facing || ""))
        s.player.facing = a.facing!;
      movementDirty = true;
      return done("", false, "step");
    }
    if (a.type === "interact") {
      if (s.panel) return err("Сначала закрой окно.");
      return interact(id);
    }
    if (a.type === "select") {
      if (!int(a.index, 0, HOTBAR_SIZE - 1)) return err("Неверный слот.");
      s.selected = a.index!;
      movementDirty = true;
      return done("", false, "ui_click");
    }
    if (a.type === "equip") {
      if (!count(s, id)) return err("Предмета нет в рюкзаке.");
      const i = a.index ?? s.selected;
      if (!int(i, 0, HOTBAR_SIZE - 1)) return err("Неверный слот.");
      const previous = s.inventory[i]?.id === id ? i : s.inventory.findIndex(slot => slot?.id === id);
      if (previous !== i) [s.inventory[previous], s.inventory[i]] = [s.inventory[i], s.inventory[previous]];
      syncHotbar(s);
      s.selected = i;
      return done(
        ITEMS[id].name + " в ячейке " + hotkeyLabel(i) + ".",
        true,
        "ui_click",
      );
    }
    if (a.type === "moveSlot") {
      if (!int(a.index, 0, 59) || !int(q, 0, 59))
        return err("Нет такого слота.");
      const i = a.index!;
      if (i === q) return done("", false);
      const src = s.inventory[i],
        dst = s.inventory[q];
      if (!src) return err("Пустой слот.");
      if (src.id === dst?.id && ITEMS[src.id].kind !== "tool") {
        if (dst.qty >= 99) return err("В этой стопке уже 99 предметов.");
        const n = Math.min(src.qty, 99 - dst.qty);
        dst.qty += n;
        src.qty -= n;
        if (!src.qty) s.inventory[i] = null;
      } else [s.inventory[i], s.inventory[q]] = [dst, src];
      syncHotbar(s);
      return done("Предмет перемещён.", true, "ui_click");
    }
    if (a.type === "discard") {
      if (!a.confirm || !int(a.index, 0, 59) || !int(q, 1, 99))
        return err("Подтверди выброс.");
      const v = s.inventory[a.index!];
      if (!v || v.qty < q || ITEMS[v.id].kind === "tool")
        return err("Нельзя выбросить этот предмет.");
      v.qty -= q;
      if (!v.qty) s.inventory[a.index!] = null;
      syncHotbar(s);
      return done("Предмет убран из рюкзака.");
    }
    if (a.type === "emergencySeed") {
      if (
        !MAPS[s.player.location].objects.some(
          (o) =>
            o.action === "open_starter_chest" && dist(o.cell, s.player) <= 1,
        )
      )
        return err("Проверь старый сундук в саду.");
      return recovery();
    }
    if (a.type === "claim") {
      const quest = quests(s).find((x) => x.id === id);
      if (!quest || quest.claimed || !quest.ready)
        return err("Награда пока недоступна.");
      s.claimed.push(id);
      s.player.coins += quest.coins;
      gainXP(s, quest.xp);
      return done(
        "Награда: " +
          quest.coins +
          " монет, " +
          quest.xp +
          " опыта." +
          (id === "botanist" ? " Открыт рецепт фонтана." : ""),
        true,
        "reward",
        id,
      );
    }
    if (a.type === "skill") {
      if (
        !SKILLS.some((x) => x.id === id) ||
        s.skillPoints < 1 ||
        s.skills[id] >= 3
      )
        return err("Нет очка навыка или достигнут максимум.");
      s.skillPoints--;
      s.skills[id]++;
      return done("Навык улучшен.", true, "reward", id);
    }
    if (a.type === "orderStart" || a.type === "orderRetry") {
      if (a.type === "orderRetry" && s.result === "loss") {
        s.result = null;
        if (!nearService("order")) {
          s.panel = null;
          return done("Вернись к почтовому ящику, когда будешь готов.", false);
        }
        s.panel = "order";
      }
      return postalStart();
    }
    if (a.type === "orderDeliver") {
      if (
        s.panel !== "order" ||
        !nearService("order") ||
        s.order.status !== "active"
      )
        return err("Нет активного заказа или почта слишком далеко.");
      const o = s.order;
      if (!transact({ [o.item]: o.qty }, {}))
        return err(
          "Для доставки нужно: " + ITEMS[o.item].name + " ×" + o.qty + ".",
        );
      const { coins, xp } = o;
      o.status = "delivered";
      s.stats.orders++;
      s.player.coins += coins;
      gainXP(s, xp);
      nextOrder();
      return done(
        "Заказ доставлен! +" + coins + " монет, +" + xp + " опыта.",
        true,
        "reward",
      );
    }
    if (a.type === "buy" || a.type === "sell" || a.type === "craft") {
      if (!int(q, 1, 99)) return err("Количество: от 1 до 99.");
      const panel = a.type === "craft" ? "craft" : "shop";
      if (s.panel !== panel || !nearService(panel))
        return err(
          "Сначала подойди к " + (panel === "shop" ? "лавке." : "верстаку."),
        );
      if (a.type === "buy") {
        const c = CROP[id.replace(/^seed_/, "")];
        if (
          !c ||
          s.player.level < c.level ||
          (c.rare && s.player.location !== "grove")
        )
          return err("Семена пока недоступны.");
        const cost = c.buy * q;
        if (s.player.coins < cost) return err("Не хватает монет.");
        if (!transact({}, { [c.seed]: q })) return err("Нет места в рюкзаке.");
        s.player.coins -= cost;
        s.stats.trades = (s.stats.trades ?? 0) + q;
        return done("Куплено: " + c.name + " ×" + q + ".", true, "purchase");
      }
      if (a.type === "sell") {
        const price = salePrice(s, id);
        if (!price || !transact({ [id]: q }, {}))
          return err("Нечего продать в таком количестве.");
        s.player.coins += price * q;
        s.stats.trades = (s.stats.trades ?? 0) + q;
        return done("Продано за " + price * q + " монет.", true, "purchase");
      }
      const recipe = RECIPES.find((r) => r.id === id);
      if (
        !recipe ||
        s.player.level < recipe.level ||
        (id === "fountain" && !s.claimed.includes("botanist"))
      )
        return err("Рецепт пока не открыт.");
      const cost = Object.fromEntries(
        Object.entries(recipe.ingredients).map(([k, v]) => [k, q * v]),
      );
      if (!transact(cost, { [id]: q }))
        return err("Не хватает материалов или места для результата.");
      s.stats.crafted += q;
      gainXP(s, q * (6 + 3 * s.skills.crafter));
      return done(
        "Создано: " + recipe.name + " ×" + q + ".",
        true,
        "craft",
        id,
      );
    }
    if (a.type === "place" || a.type === "removeDecor") {
      if (s.panel || !int(a.c, 0, 99) || !int(a.r, 0, 99))
        return err("Сначала выбери место в мире.");
      const cell = { c: a.c!, r: a.r! };
      if (dist(s.player, cell) > 1) return err("Подойди к месту установки.");
      const i = s.decor.findIndex(
          (d) => d.location === s.player.location && dist(d, cell) === 0,
        );
      if (a.type === "removeDecor") {
        if (i < 0) return err("Здесь нет твоего украшения.");
        const d = s.decor[i];
        if (!transact({}, { [d.id]: 1 })) return err("Нет места в рюкзаке.");
        s.decor.splice(i, 1);
        return done("Украшение возвращено.", true, "craft");
      }
      if (dist(s.player, cell) === 0) return err("Отойди на соседнюю клетку.");
      const active = s.hotbar[s.selected] || "";
      if (
        (a.rotation !== undefined && a.rotation !== 0 && a.rotation !== 1) ||
        ITEMS[active]?.kind !== "decor" ||
        !canPlaceDecor(s, cell)
      )
        return err("Выбери украшение и свободную клетку земли.");
      if (!transact({ [active]: 1 }, {}, s.selected))
        return err("Украшения нет в рюкзаке.");
      s.decor.push({ ...cell, id: active, location: s.player.location, rotation: a.rotation ?? 0 });
      if (!s.stats.placed.includes(active)) s.stats.placed.push(active);
      return done(
        "Установлено: " + ITEMS[active].name + ".",
        true,
        "craft",
        active,
      );
    }
    return err("Неизвестное действие.");
  }
  const tick = () => {
    time();
    if (s.started) notify();
  };
  const timer = options.tick === false ? null : setInterval(tick, 500);
  return {
    getState: () => s,
    subscribe: (f) => {
      listeners.add(f);
      return () => {
        listeners.delete(f);
      };
    },
    dispatch,
    flush,
    tick,
    destroy() {
      if (timer !== null) clearInterval(timer);
      if (s.started) flush();
      listeners.clear();
    },
  };
}
