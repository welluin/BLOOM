export const HOTBAR_SIZE = 10;
export const hotkeyLabel = (index: number) => String((index + 1) % HOTBAR_SIZE);
export type LocationId = "garden" | "meadow" | "grove";
export type Panel =
  | "tools"
  | "menu"
  | "inventory"
  | "profile"
  | "shop"
  | "craft"
  | "quests"
  | "collection"
  | "map"
  | "settings"
  | "order"
  | "pause"
  | "result"
  | "help"
  | null;
export interface Cell {
  c: number;
  r: number;
}
export interface Slot {
  id: string;
  qty: number;
}
export interface Plot {
  prepared: boolean;
  crop: string | null;
  plantedAt: number;
  wateredAt: number;
}
export interface GameState {
  version: 1;
  now: number;
  updatedAt: number;
  started: boolean;
  hasSave: boolean;
  saveProblem: string;
  chest: boolean;
  player: Cell & {
    location: LocationId;
    level: number;
    xp: number;
    coins: number;
    energy: number;
    facing: string;
  };
  inventory: (Slot | null)[];
  hotbar: (string | null)[];
  selected: number;
  plots: Record<string, Plot>;
  resources: Record<string, number>;
  decor: (Cell & { id: string; location: LocationId; rotation?: 0 | 1 })[];
  cleared: string[];
  collected: string[];
  unlocked: LocationId[];
  stats: {
    prepared: number;
    harvested: number;
    grown: Record<string, number>;
    crafted: number;
    placed: string[];
    orders: number;
    gathered?: number;
    /** Lifetime units of stone gained by mining; never decreases when materials are spent. */
    stoneMined: number;
    trades?: number;
  };
  claimed: string[];
  skills: Record<string, number>;
  skillPoints: number;
  order: {
    status: "idle" | "active" | "failed" | "delivered";
    deadline: number;
    item: string;
    qty: number;
    coins: number;
    xp: number;
  };
  won: boolean;
  freeplay: boolean;
  panel: Panel;
  result: "win" | "loss" | null;
  toast: { id: number; text: string; ok: boolean };
  event: { id: number; kind: string; target: string };
  settings: { music: number; sound: number; reducedMotion: boolean };
  lastWell: number;
  energyAt: number;
  startedAt: number;
}
export interface Action {
  type: string;
  id?: string;
  c?: number;
  r?: number;
  index?: number;
  qty?: number;
  panel?: Panel;
  key?: string;
  value?: number | boolean;
  facing?: string;
  confirm?: boolean;
  rotation?: 0 | 1;
  location?: LocationId;
}
export interface ActionResult {
  ok: boolean;
  message: string;
}
export interface GameAPI {
  getState(): GameState;
  subscribe(fn: (s: GameState) => void): () => void;
  dispatch(a: Action): ActionResult;
}
export type GameApi = GameAPI;
export interface ItemDef {
  id: string;
  name: string;
  description: string;
  icon: string;
  kind: "tool" | "seed" | "flower" | "material" | "decor" | "bouquet";
  sell: number;
}
export interface CropDef {
  id: string;
  name: string;
  seconds: number;
  buy: number;
  sell: number;
  xp: number;
  level: number;
  rare: boolean;
  icon: string;
  seed: string;
  flower: string;
}
export interface RecipeDef {
  id: string;
  name: string;
  ingredients: Record<string, number>;
  level: number;
  icon: string;
}
export interface QuestView {
  id: string;
  name: string;
  description: string;
  progressLines?: string[];
  current: number;
  goal: number;
  coins: number;
  xp: number;
  ready: boolean;
  claimed: boolean;
}
