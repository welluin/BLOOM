/** Real input against a production build; a fresh, isolated browser profile per run.
 * CHROMIUM=/path/to/chrome node tests/browser-smoke.mjs
 * Debugging uses a pipe; static server listens only on 127.0.0.1. No browser extension, API or test backdoor.
 */
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))),
  out = process.env.BLOOM_SCREENSHOTS || path.join(root, "docs/screenshots");
const sleep = (n) => new Promise((r) => setTimeout(r, n));
const executable =
  process.env.CHROMIUM ||
  [
    process.env.PROGRAMFILES + "/Google/Chrome/Application/chrome.exe",
    process.env["PROGRAMFILES(X86)"] + "/Microsoft/Edge/Application/msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
  ].find(existsSync);
if (!executable)
  throw Error("Set CHROMIUM to the path of a Chromium browser executable.");
if (!existsSync(path.join(root, "dist/index.html")))
  throw Error("Run npm run build first.");
const profile = await fs.mkdtemp(path.join(os.tmpdir(), "bloom-game-qa-"));
await fs.mkdir(out, { recursive: true });
let browser, server;
const exceptions = [],
  badRequests = [];
const waitFor = async (fn, label, max = 12000) => {
  const end = Date.now() + max;
  while (Date.now() < end) {
    if (await fn()) return;
    await sleep(85);
  }
  throw Error("Timed out: " + label);
};
async function run() {
  const m = JSON.parse(
    await fs.readFile(path.join(root, "dist/maps/garden.json"), "utf8"),
  );
  server = spawn(
    process.execPath,
    ["scripts/play.mjs", "--port=0", "--no-browser"],
    { cwd: root, stdio: ["ignore", "pipe", "pipe"] },
  );
  const url = await new Promise((ok, no) => {
    const timer = setTimeout(() => no(Error("server timeout")), 8000);
    server.stdout.on("data", (d) => {
      const x = String(d).match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (x) {
        clearTimeout(timer);
        ok(x[0]);
      }
    });
    server.on("exit", (c) => {
      clearTimeout(timer);
      no(Error("server exit " + c));
    });
    server.stderr.on("data", (d) => process.stderr.write(d));
  });
  browser = spawn(
    executable,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--disable-background-networking",
      "--disable-default-apps",
      "--mute-audio",
      "--remote-debugging-pipe",
      "--user-data-dir=" + profile,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"], windowsHide: true },
  );
  let id = 0,
    buf = "",
    session = "",
    fatal = "";
  const calls = new Map();
  browser.stderr.on("data", (d) => {
    if (fatal.length < 2500) fatal += String(d);
  });
  browser.on("exit", (c) => {
    for (const x of calls.values())
      x.reject(Error("Browser exit " + c + " " + fatal));
    calls.clear();
  });
  browser.stdio[4].on("data", (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf("\0")) !== -1) {
      const raw = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!raw) continue;
      const x = JSON.parse(raw);
      if (x.id) {
        const p = calls.get(x.id);
        if (!p) continue;
        calls.delete(x.id);
        x.error
          ? p.reject(Error(JSON.stringify(x.error)))
          : p.resolve(x.result);
      } else if (x.method === "Runtime.exceptionThrown") {
        exceptions.push(
          x.params.exceptionDetails.exception?.description ||
            x.params.exceptionDetails.text,
        );
      } else if (
        x.method === "Network.responseReceived" &&
        x.params.response.status >= 400
      ) {
        badRequests.push(
          x.params.response.status + " " + x.params.response.url,
        );
      }
    }
  });
  function rpc(method, params = {}, ss = session) {
    const i = ++id;
    return new Promise((resolve, reject) => {
      calls.set(i, { resolve, reject });
      browser.stdio[3].write(
        JSON.stringify({
          id: i,
          method,
          params,
          ...(ss ? { sessionId: ss } : {}),
        }) + "\0",
      );
      setTimeout(() => {
        if (calls.delete(i))
          reject(Error("CDP timeout " + method + " " + fatal));
      }, 15000).unref();
    });
  }
  const target = await rpc("Target.createTarget", { url: "about:blank" });
  session = (
    await rpc("Target.attachToTarget", {
      targetId: target.targetId,
      flatten: true,
    })
  ).sessionId;
  const js = async (exp) => {
    const x = await rpc("Runtime.evaluate", {
      expression: exp,
      returnByValue: true,
      awaitPromise: true,
    });
    if (x.exceptionDetails)
      throw Error(
        x.exceptionDetails.exception?.description || x.exceptionDetails.text,
      );
    return x.result.value;
  };
  const mouse = async (x, y) => {
    for (const [type, buttons] of [
      ["mouseMoved", 0],
      ["mousePressed", 1],
      ["mouseReleased", 0],
    ])
      await rpc("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: type === "mouseMoved" ? "none" : "left",
        buttons,
        clickCount: type === "mouseMoved" ? 0 : 1,
      });
  };
  const press = async (key, code, duration = 30) => {
    const vk = key === "Escape" ? 27 : key.toUpperCase().charCodeAt(0);
    await rpc("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code,
      windowsVirtualKeyCode: vk,
    });
    await sleep(duration);
    await rpc("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      windowsVirtualKeyCode: vk,
    });
  };
  const click = async (selector) => {
    const xy = await js(
      "(()=>{const e=document.querySelector(" +
        JSON.stringify(selector) +
        ");if(!e||e.disabled||!e.offsetWidth)return null;const b=e.getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()",
    );
    assert.ok(xy, "No visible button: " + selector);
    await mouse(...xy);
  };
  const save = () => js("JSON.parse(localStorage.getItem('bloom.save.v1'))");
  async function image(name) {
    const x = await rpc("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: false,
    });
    await fs.writeFile(
      path.join(out, name + ".png"),
      Buffer.from(x.data, "base64"),
    );
  }
  async function worldClick(cell, dy = 0) {
    const pt = await js(
      `(()=>{const w=document.getElementById('world'),c=w.querySelector('canvas'),b=c.getBoundingClientRect(),[cx,cy]=w.dataset.camera.split(',').map(Number);return [b.x+(600+(${cell.c}-${cell.r})*24-cx)*b.width/c.width,b.y+(180+(${cell.c}+${cell.r})*12+${dy}-cy)*b.height/c.height]})()`,
    );
    await mouse(...pt);
  }
  const view = () =>
    js(
      "document.querySelector('.modal-layer')?.hidden?null:document.querySelector('.panel')?.dataset.view",
    );
  const isPanel = async (p) => {
    await waitFor(async () => (await view()) === p, "panel " + p);
    if(p) assert.equal(await js("getComputedStyle(document.querySelector('.modal-layer')).backgroundColor"), "rgba(0, 0, 0, 0)", "modal must not dim the garden");
  };
  await rpc("Runtime.enable");
  await rpc("Page.enable");
  await rpc("Network.enable");
  await rpc("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await rpc("Page.navigate", { url });
  await waitFor(
    () => js("document.querySelector('#world')?.dataset.worldReady==='true'"),
    "world loaded",
  );
  await isPanel("menu");
  await image("01-title");
  await click("[data-action=new]");
  await isPanel(null);
  await image("02-first-garden");
  assert((await save()).inventory.every((x) => x === null));
  const start = await js("document.querySelector('#world').dataset.cell");
  await press("s", "KeyS", 170);
  await waitFor(
    async () =>
      (await js("document.querySelector('#world').dataset.cell")) !== start,
    "WASD changes cell",
  );
  const chest = m.objects.find((o) => o.id === "starter_chest");
  await sleep(380);
  await worldClick(chest.cell, -10);
  await waitFor(async () => (await save()).chest, "click on chest grants kit");
  await sleep(650);
  await (await import("./bag-drag-scenario.mjs")).testBagDrag({rpc,js,press,save,isPanel,waitFor,sleep});
  const before = (await save()).inventory;
  await press("e", "KeyE");
  assert.deepEqual(
    (await save()).inventory,
    before,
    "E does not duplicate kit",
  );
  const plot = m.plots[0],
    pid = plot.id;
  await press("1", "Digit1");
  await worldClick(plot.cell);
  await waitFor(
    async () => (await save()).plots[pid].prepared,
    "hoe walks to plot and prepares",
  );
  await sleep(600);
  await press("6", "Digit6");
  await worldClick(plot.cell);
  await waitFor(
    async () => (await save()).plots[pid].crop === "daisy",
    "seed planted",
  );
  await sleep(600);
  await press("2", "Digit2");
  await worldClick(plot.cell);
  await waitFor(
    async () => (await save()).plots[pid].wateredAt > 0,
    "seed watered",
  );
  await sleep(3300); // Let the action toast clear before documentation screenshots.
  await press("i", "KeyI");
  await isPanel("inventory");
  assert.equal(
    await js("document.querySelectorAll('.inventory-grid .slot').length"),
    60,
  );
  await image("03-inventory");
  await press("Escape", "Escape");
  await isPanel(null);
  await press("j", "KeyJ");
  await isPanel("quests");
  await image("04-journal");
  await press("Escape", "Escape");
  await isPanel(null);
  await press("c", "KeyC");
  await isPanel("collection");
  await click('[data-action=colPage][data-index="1"]');
  assert.match(await js("document.querySelector('.page-controls').textContent"),/2 \/ 2/);
  await press("Escape", "Escape");
  await isPanel(null);
  await rpc("Page.reload", { ignoreCache: true });
  await waitFor(
    () => js("document.querySelector('#world')?.dataset.worldReady==='true'"),
    "world after reload",
  );
  await isPanel("menu");
  await click("[data-action=continue]");
  await isPanel(null);
  const loaded = await save();
  assert(loaded.chest && loaded.plots[pid].crop === "daisy");
  console.log(
    "PASS real input: WASD, click-to-walk, E, chest, hoe/seed/water, 3 HUD windows, save/reload; waiting for normal 20-second growth.",
  );
  await waitFor(
    async () => Date.now() - (await save()).plots[pid].wateredAt >= 20200,
    "normal real-time ripening",
    25000,
  );
  await press("5", "Digit5");
  await worldClick(plot.cell);
  await waitFor(
    async () => (await save()).stats.harvested === 1,
    "first harvest",
  );
  await image("05-harvest");
  // BLOOM 1.1: verify shortcut behaviour through actual clicks, not a test save.
  assert.ok((await save()).hotbar.includes("daisy"), "first harvest occupies a free hotbar slot");
  const remainingCount=(await save()).inventory.reduce((total,i)=>total+(i?.id==="seed_daisy"?i.qty:0),0);
  const remaining = m.plots.slice(1, 1 + remainingCount);
  for (const p of remaining) {
    await sleep(600);
    await press("1", "Digit1");
    await worldClick(p.cell);
    await waitFor(async () => (await save()).plots[p.id].prepared, "prepare " + p.id);
    await sleep(650);
    await press("6", "Digit6");
    await worldClick(p.cell);
    await waitFor(async () => (await save()).plots[p.id].crop === "daisy", "plant " + p.id);
  }
  await sleep(650);
  const depleted = await save();
  assert.ok(!depleted.inventory.some(i => i?.id === "seed_daisy"));
  assert.ok(!depleted.hotbar.includes("seed_daisy"), "empty seed packet unbound");
  assert.match(await js("document.querySelector('.hotbar [data-index=\"5\"]').title"), /Пусто/);
  await press("3", "Digit3");
  const branch = m.objects.find(o => o.id === "garden_branch1");
  await worldClick(branch.cell, -3);
  await waitFor(async () => (await save()).inventory.some(i => i?.id === "wood"), "real gathering");
  assert.ok((await save()).hotbar.includes("wood"), "gathered wood occupies freed slot");
  console.log("PASS 1.1 real input: harvest and gathering automatically equip free slots; last seed removes packet from bag and HUD.");
  for (const [w, h] of [
    [1024, 576],
    [1920, 1080],
    [2560, 1440],
  ]) {
    await rpc("Emulation.setDeviceMetricsOverride", {
      width: w,
      height: h,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(130);
    await press("i", "KeyI");
    await isPanel("inventory");
    assert(
      await js(
        "(()=>{const b=document.querySelector('.panel').getBoundingClientRect();return b.x>=-1&&b.y>=-1&&b.right<=innerWidth+1&&b.bottom<=innerHeight+1})()",
      ),
    );
    await press("Escape", "Escape");
    await isPanel(null);
  }
  assert.deepEqual(exceptions, [], "Runtime exceptions");
  assert.deepEqual(badRequests, [], "HTTP errors");
  console.log(
    "PASS actual timed harvest and layouts 1024×576, 1280×720, 1920×1080, 2560×1440; no HTTP errors or uncaught exceptions.",
  );
  console.log("Screenshots: " + out);
}
try {
  await run();
} catch (e) {
  console.error(e);
  console.error({ exceptions, badRequests });
  process.exitCode = 1;
} finally {
  browser?.kill();
  server?.kill();
  await sleep(200);
  try {
    await fs.rm(profile, { recursive: true, force: true });
  } catch {
    /* browser may still own temporary files on Windows */
  }
}
