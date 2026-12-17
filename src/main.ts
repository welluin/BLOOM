import { createGame } from "./game/state";
import { mountAudio } from "./game/audio";
import { mountWorld } from "./world/index";
import { mountUI } from "./ui/index";
const root = document.getElementById("game")!,
  world = document.getElementById("world")!,
  overlay = document.getElementById("ui")!;
let storage: Storage | null = null;
try {
  storage = window.localStorage;
} catch {
  /* blocked by browser privacy settings */
}
const game = createGame({ storage });
const offAudio = mountAudio(game);
const offWorld = mountWorld(world, game);
overlay.replaceChildren();
const offUI = mountUI(overlay, game);
function saveWhenHidden() {
  if (document.hidden) game.flush();
}
document.addEventListener("visibilitychange", saveWhenHidden);
window.addEventListener("pagehide", () => game.flush());
root.addEventListener("contextmenu", (e) => {
  if ((e.target as Element).closest("#world")) e.preventDefault();
});
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    offUI?.();
    offWorld?.();
    offAudio();
    game.destroy();
    document.removeEventListener("visibilitychange", saveWhenHidden);
  });
