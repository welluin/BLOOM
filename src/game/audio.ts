import type { GameAPI } from "./contracts";
export function mountAudio(game: GameAPI) {
  let unlocked = false,
    last = -1,
    track: HTMLAudioElement | null = null,
    trackId = "",
    stepAt = -Infinity,
    rightStep = false;
  const pool = new Map<string, HTMLAudioElement[]>();
  const base = "./assets/audio/";
  const files: Record<string, string> = {
    ui_click: "ui_click",
    step: "step",
    water: "water",
    plant: "plant",
    hoe: "gather",
    harvest: "harvest",
    gather: "gather",
    craft: "craft",
    purchase: "purchase",
    reward: "reward",
    fail: "fail",
    start: "ui_click",
    travel: "reward",
  };
  function sync() {
    const s = game.getState();
    if (!unlocked) return;
    const room = s.started ? s.player.location : "";
    if (room !== trackId) {
      if (track) {
        track.pause();
        track = null;
      }
      trackId = room;
      if (room) {
        track = new Audio(base + room + "_loop.wav");
        track.loop = true;
        track.preload = "auto";
      }
    }
    if (track) {
      track.volume = (s.settings.music / 100) * (s.panel ? 0.65 : 1);
      if (document.hidden || s.settings.music === 0) track.pause();
      else if (track.paused) void track.play().catch(() => {});
    }
    const e = s.event;
    if (last === e.id) return;
    last = e.id;
    const id = files[e.kind];
    if (!id || !s.settings.sound || document.hidden) return;
    // Grid movement can emit two events at a corner; one quiet footfall is enough.
    if (id === "step" && performance.now() - stepAt < 225) return;
    if (id === "step") stepAt = performance.now();
    let sounds = pool.get(id);
    if (!sounds) {
      sounds = [];
      pool.set(id, sounds);
    }
    let sound = sounds.find((a) => a.paused || a.ended);
    if (!sound) {
      if (sounds.length >= 3) sound = sounds[0];
      else {
        sound = new Audio(base + id + ".wav");
        sounds.push(sound);
      }
    }
    if (id === "step") {
      rightStep = !rightStep;
      sound.volume = (s.settings.sound / 100) * (rightStep ? 0.79 : 0.74);
      sound.playbackRate = rightStep ? 0.96 : 1.03;
    } else {
      sound.volume = s.settings.sound / 100;
    }
    sound.currentTime = 0;
    void sound.play().catch(() => {});
  }
  function unlock() {
    unlocked = true;
    sync();
  }
  window.addEventListener("pointerdown", unlock, { once: true, capture: true });
  window.addEventListener("keydown", unlock, { once: true, capture: true });
  document.addEventListener("visibilitychange", sync);
  const off = game.subscribe(sync);
  return () => {
    off();
    window.removeEventListener("pointerdown", unlock, true);
    window.removeEventListener("keydown", unlock, true);
    document.removeEventListener("visibilitychange", sync);
    track?.pause();
    for (const arr of pool.values()) arr.forEach((a) => a.pause());
  };
}
