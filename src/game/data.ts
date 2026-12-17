import { hotkeyLabel } from "./contracts";
import garden from "../../maps/garden.json";
import meadow from "../../maps/meadow.json";
import grove from "../../maps/grove.json";
import type {
  Cell,
  CropDef,
  GameState,
  ItemDef,
  LocationId,
  Plot,
  QuestView,
  RecipeDef,
} from "./contracts";
export interface MapObject {
  id: string;
  asset: string;
  assetPath: string;
  cell: Cell;
  kind: string;
  collisionCells: Cell[];
  displaySize: number[];
  action?: string;
  approach?: Cell;
  resource?: {
    itemId: string | null;
    toolId: string;
    quantity: number;
    respawnSeconds: number;
    restorationFirstClear: boolean;
    xp: number;
  };
  [key: string]: any;
}
export interface WorldMap {
  id: LocationId;
  title: string;
  requiredLevel: number;
  description: string;
  grid: { cols: number; rows: number; tileWidth: number; tileHeight: number };
  spawn: Cell;
  terrain: string[];
  legend: Record<
    string,
    { walkable: boolean; asset: string; assetPath: string }
  >;
  objects: MapObject[];
  plots: { id: string; cell: Cell; approach: Cell }[];
  decorZones: Cell[];
  transitions: {
    id: string;
    objectId: string;
    targetLocation: LocationId;
    targetSpawn: Cell;
    requiresLevel: number;
  }[];
  [key: string]: any;
}
export const MAPS = { garden, meadow, grove } as unknown as Record<
  LocationId,
  WorldMap
>;
const row = (
  id: string,
  name: string,
  seconds: number,
  buy: number,
  sell: number,
  xp: number,
  level: number,
  extra = false,
): CropDef => ({
  id,
  name,
  seconds,
  buy,
  sell,
  xp,
  level,
  rare: id === "moonflower" || id === "golden_orchid",
  icon: "assets/plants/" + (extra ? "expansion/" : "sprites/") + id + ".png",
  seed: "seed_" + id,
  flower: id,
});
export const CROPS = [
  row("daisy", "Ромашка", 20, 20, 35, 10, 1),
  row("lavender", "Лаванда", 35, 30, 55, 15, 1),
  row("rose", "Роза", 45, 40, 75, 20, 2),
  row("sunflower", "Подсолнух", 60, 45, 90, 25, 2),
  row("hydrangea", "Гортензия", 75, 60, 120, 35, 3),
  row("lily", "Лилия", 90, 80, 160, 45, 4),
  row("moonflower", "Лунный цветок", 120, 150, 320, 70, 8),
  row("golden_orchid", "Золотая орхидея", 180, 250, 550, 100, 8),
  row("tulip", "Тюльпан", 30, 25, 50, 12, 2, true),
  row("peony", "Пион", 65, 55, 110, 30, 4, true),
  row("iris", "Ирис", 55, 45, 95, 25, 3, true),
  row("poppy", "Мак", 45, 35, 75, 20, 2, true),
  row("forget_me_not", "Незабудка", 40, 30, 60, 16, 3, true),
  row("cornflower", "Василёк", 50, 40, 85, 23, 3, true),
  row("chrysanthemum", "Хризантема", 100, 90, 185, 50, 5, true),
  row("snowdrop", "Подснежник", 110, 110, 235, 60, 6, true),
];
export const CROP = Object.fromEntries(CROPS.map((c) => [c.id, c])) as Record<
  string,
  CropDef
>;
export const ITEMS: Record<string, ItemDef> = {};
function item(
  id: string,
  name: string,
  description: string,
  kind: ItemDef["kind"],
  sell = 0,
  icon = "assets/items/sprites/" + id + ".png",
) {
  ITEMS[id] = { id, name, description, kind, sell, icon };
}
for (const c of CROPS) {
  item(
    c.id,
    c.name,
    "Цветок для продажи, букета или заказа.",
    "flower",
    c.sell,
    c.icon,
  );
  item(
    c.seed,
    "Семена: " + c.name,
    "Посади на вскопанной грядке, затем полей.",
    "seed",
    0,
    c.icon.replace("/" + c.id + ".png", "/" + c.seed + ".png"),
  );
}
export const TOOLS = [
  "hoe",
  "watering_can",
  "axe",
  "pickaxe",
  "pruning_shears",
];
[
  ["hoe", "Мотыга", "Вскопай пустую грядку."],
  ["watering_can", "Лейка", "Полей посаженные семена, чтобы запустить рост."],
  ["axe", "Топор", "Заготавливай древесину из веток."],
  ["pickaxe", "Кирка", "Разбивай залежи камня."],
  ["pruning_shears", "Секатор", "Срезай созревшие цветы и убирай сорняки."],
].forEach(([id, n, d]) => item(id, n, d, "tool"));
item("wood", "Древесина", "Материал для декора.", "material");
item("stone", "Камень", "Материал для декора.", "material");
item(
  "wildflower_bouquet",
  "Полевой букет",
  "Ромашки и лаванда, собранные для первого заказа.",
  "bouquet",
  240,
);
item(
  "romantic_bouquet",
  "Романтический букет",
  "Ароматная композиция из роз и лилий.",
  "bouquet",
  610,
);
for (const [id, n] of Object.entries({
  fence: "Забор",
  bench: "Скамейка",
  lantern: "Садовый фонарь",
  flower_arch: "Цветочная арка",
  flowerbed: "Клумба",
  birdhouse: "Скворечник",
  rose_trellis: "Шпалера роз",
  terracotta_planter: "Терракотовая клумба",
  fountain: "Фонтан",
})) {
  const extra = [
    "birdhouse",
    "rose_trellis",
    "terracotta_planter",
    "fountain",
  ].includes(id);
  item(
    id,
    n,
    "Перетащи на пояс, выбери слот и укажи свободную клетку. R — повернуть.",
    "decor",
    0,
    extra ? "assets/environment/expansion/" + id + ".png" : undefined,
  );
}
function recipe(
  id: string,
  ingredients: Record<string, number>,
  level = 1,
): RecipeDef {
  return { id, name: ITEMS[id].name, ingredients, level, icon: ITEMS[id].icon };
}
export const RECIPES = [
  recipe("wildflower_bouquet", { daisy: 3, lavender: 2 }),
  recipe("romantic_bouquet", { rose: 3, lily: 2 }, 4),
  recipe("fence", { wood: 6 }),
  recipe("bench", { wood: 10, stone: 2 }),
  recipe("lantern", { wood: 4, stone: 6 }),
  recipe("flower_arch", { wood: 12, rose: 8 }, 3),
  recipe("flowerbed", { stone: 8, daisy: 4 }),
  recipe("birdhouse", { wood: 8, stone: 1 }),
  recipe("rose_trellis", { wood: 8, rose: 3 }, 2),
  recipe("terracotta_planter", { stone: 5, daisy: 4 }),
  recipe("fountain", { stone: 15, wood: 4 }, 8),
];
export const SKILLS = [
  {
    id: "gardener",
    name: "Садоводство",
    description: "Каждый ранг: +10 п.п. к шансу получить семя при сборе.",
  },
  {
    id: "trader",
    name: "Торговля",
    description: "Каждый ранг: +5% к цене продажи цветов и букетов.",
  },
  {
    id: "crafter",
    name: "Ремесло",
    description: "Каждый ранг: +3 опыта за изготовленный предмет.",
  },
];
export const count = (s: GameState, id: string) =>
  s.inventory.reduce((sum, v) => sum + (v?.id === id ? v.qty : 0), 0);
export const nextXP = (level: number) => 100 + 50 * (level - 1);
export const stageOf = (p: Plot, now: number) =>
  !p.crop || !p.wateredAt
    ? 0
    : Math.min(
        4,
        Math.max(
          0,
          Math.floor(((now - p.wateredAt) / (CROP[p.crop].seconds * 1000)) * 4),
        ),
      );
export const coreCount = (s: GameState) =>
  CROPS.slice(0, 8).filter((c) => s.collected.includes(c.id)).length;
export const salePrice = (s: GameState, id: string) =>
  Math.floor(
    ((ITEMS[id]?.sell || 0) * (100 + 5 * (s.skills.trader || 0))) / 100,
  );
export const MEADOW_STONES = 6, FINAL_STONES = 9;
function stones(n: number) {
  return n === 1 ? "камень" : n >= 2 && n <= 4 ? "камня" : "камней";
}
// One checklist drives the fountain, the profile, and the restoration meter.
export function restorationGoals(s: GameState) {
  const mined = Math.min(FINAL_STONES, s.stats.stoneMined), left = FINAL_STONES - mined;
  const flowers = coreCount(s), visits = s.unlocked.length;
  const arch = s.decor.some(d => d.id === "flower_arch"), order = s.stats.orders > 0;
  return [
    { done: left === 0, percent: 25 * mined / FINAL_STONES, label: `Камни: ${mined}/${FINAL_STONES}`, remaining: `добыть ещё ${left} ${stones(left)} киркой в любой локации` },
    { done: flowers === 8, percent: 25 * flowers / 8, label: `Основные цветы: ${flowers}/8`, remaining: `собрать недостающие основные виды цветов (осталось: ${8 - flowers})` },
    { done: visits === 3, percent: 15 * (visits - 1) / 2, label: `Локации: ${visits}/3`, remaining: `посетить остальные локации (осталось: ${3 - visits})` },
    { done: arch, percent: arch ? 25 : 0, label: "Цветочная арка", remaining: "установить цветочную арку" },
    { done: order, percent: order ? 10 : 0, label: "Доставка", remaining: "выполнить заказ" },
  ];
}
export const winCriteria = (s: GameState) => restorationGoals(s).map(g => g.done);
export const restoration = (s: GameState) =>
  Math.floor(restorationGoals(s).reduce((n,g) => n + g.percent, 0));
export function quests(s: GameState): QuestView[] {
  const q = (
    id: string,
    name: string,
    description: string,
    current: number,
    goal: number,
    coins: number,
    xp: number,
    progressLines?: string[],
  ) => ({
    progressLines,
    id,
    name,
    description,
    current: Math.min(goal, current),
    goal,
    coins,
    xp,
    ready: current >= goal,
    claimed: s.claimed.includes(id),
  });
  return [
    q(
      "inheritance",
      "Наследство",
      "Открой сундук возле дома и вскопай первую грядку.",
      Number(s.chest) + Number(s.stats.prepared > 0),
      2,
      0,
      20,
    ),
    q(
      "first",
      "Первые цветы",
      "Посади, полей и срежь 3 ромашки.",
      s.stats.grown.daisy || 0,
      3,
      70,
      40,
    ),
    q(
      "harvest",
      "Восстановление сада",
      "Собери 10 цветов любого вида.",
      s.stats.harvested,
      10,
      50,
      25,
    ),
    q(
      "variety",
      "Цветочное разнообразие",
      "Выращивай основные цветы: открой 4 из первых восьми видов.",
      coreCount(s),
      4,
      120,
      120,
    ),
    q(
      "meadow",
      "Подготовка к лугу",
      `Добудь ${MEADOW_STONES} камней киркой в любой локации и достигни 3-го уровня. Камни можно тратить: добыча уже засчитана.`,
      Math.min(MEADOW_STONES, s.stats.stoneMined) + Number(s.player.level >= 3),
      MEADOW_STONES + 1,
      150,
      100,
      [`Добыто камней: ${Math.min(MEADOW_STONES, s.stats.stoneMined)} / ${MEADOW_STONES}`,
       `Уровень: ${s.player.level} (нужен 3)`],
    ),
    q(
      "decor",
      "Сад для гостей",
      "Изготовь и размести три разных украшения.",
      s.stats.placed.length,
      3,
      200,
      150,
    ),
    q(
      "grove",
      "В путь к роще",
      "Открой 6 основных видов, размести 3 разных украшения и достигни уровня 8.",
      Math.min(6, coreCount(s)) +
        Math.min(3, s.stats.placed.length) +
        Number(s.player.level >= 8),
      10,
      350,
      220,
    ),
    q(
      "botanist",
      "Гербарий ботаника",
      "Выращивай все 16 видов: в подарок рецепт фонтана.",
      s.collected.length,
      16,
      400,
      0,
    ),
  ];
}
export const slotHint = (s: GameState, id: string) => {
  const index = s.hotbar.indexOf(id);
  return index < 0 ? " из рюкзака" : " (" + hotkeyLabel(index) + ")";
};
export function guide(s: GameState): string {
  if (!s.chest)
    return "Осмотри сундук у крыльца: кликни по нему или подойди и нажми E.";
  if (!s.stats.prepared)
    return (
      "Выбери мотыгу" +
      slotHint(s, "hoe") +
      " и кликни по месту для грядки справа от поляны."
    );
  const p = Object.values(s.plots);
  if (p.some((v) => v.crop && !v.wateredAt))
    return (
      "Выбери лейку" +
      slotHint(s, "watering_can") +
      " и полей посаженные семена: без воды они не растут."
    );
  if (p.some((v) => v.crop && stageOf(v, s.now) === 4))
    return (
      "Цветок созрел! Выбери секатор" +
      slotHint(s, "pruning_shears") +
      " и срежь его."
    );
  if (!s.stats.harvested) {
    if (!p.some((v) => v.crop))
      return (
        "Выбери семена ромашки" +
        slotHint(s, "seed_daisy") +
        " и посади их на вскопанной земле."
      );
    return "Ромашки растут 20 секунд. Пока ждёшь, расчисти ветки топором или камни киркой.";
  }
  if (quests(s).some((q) => q.ready && !q.claimed))
    return "В журнале (J) есть выполненная цель. Забери награду.";
  if (!s.stats.orders && s.stats.harvested >= 3)
    return "Для почты нужен полевой букет: 3 ромашки и 2 лаванды. Собери его на верстаке.";
  if (s.won)
    return "Сад восстановлен. Дополни гербарий и обустрой любимое место.";
  if (winCriteria(s).every(Boolean))
    return "Все готово! Подойди к фонтану в зачарованной роще.";
  return (
    quests(s).find((q) => !q.claimed)?.description ||
    "Загляни к фонтану в роще: проверь цели восстановления."
  );
}

/** Passive proficiency is earned solely by play, independently of spendable talents. */
export function masteries(s:GameState) {
 const records: [string,number][] = [
  ['Садоводство',s.stats.prepared+s.stats.harvested],
  ['Сбор',s.stats.gathered??s.cleared.length],
  ['Ремесло',s.stats.crafted],
  ['Торговля',s.stats.trades??0],
  ['Исследование',s.collected.length+s.unlocked.length-1],
 ];
 return records.map(([name,actions])=>({name,actions,level:1+Math.floor(Math.log2(1+actions/5))}));
}
