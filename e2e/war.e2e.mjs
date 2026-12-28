// End-to-end: a railroad war played through the real interface: hire, select, order, fortify, sign, lose, win, save.
// On a desktop with a mouse and on a phone with a finger.   npm run build && npm run preview &  then  node e2e/war.e2e.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const URL = process.env.ML_URL ?? 'http://localhost:4173/';
const OUT = new globalThis.URL('./out/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function open(tag, opts) {
  const page = await (await browser.newContext(opts)).newPage(), errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  const ok = (cond, what) => { if (!cond) throw new Error(`FAILED (${tag}): ${what}`); console.log(`  ✓ ${tag}: ${what}`); };
  const S = (fn, arg) => page.evaluate(fn, arg);
  const h = {
    page, S, ok, errors,
    shot: (n) => page.screenshot({ path: `${OUT}war-${tag}-${n}.png` }),
    tool: (name) => page.getByRole('navigation', { name: 'Tools' }).getByRole('button', { name, exact: true }).click(),
    look: async (x, z, dist) => { await S(([x, z, dist]) => { Object.assign(window.__ml.world.cam, { x, z, dist, yaw: 0.3, pitch: 0.9, follow: null }); }, [x, z, dist]); await page.waitForTimeout(500); },
    guard: () => S(() => window.__ml.state.frontier.units.filter((u) => u.faction === 0).map((u) => ({ id: u.id, kind: u.kind, x: u.x, z: u.z, order: u.order.type, ...(({ x, y }) => ({ sx: x, sy: y }))(window.__ml.screenOf(u.x, u.z)) }))),
    speed: (n) => S((n) => window.__ml.ui.getState().set({ speed: n }), n),
    days: (n) => S((n) => window.__ml.advanceDays(n), n),
    squad: () => S(() => window.__ml.ui.getState().squad.length),
  };
  await page.goto(URL);
  await page.getByRole('button', { name: 'New Venture' }).click();
  ok(await page.getByRole('radio', { name: 'Railroad War' }).getAttribute('aria-checked') === 'true', 'the setup opens on Railroad War');
  await page.getByRole('radio', { name: 'Greenhorn' }).click();
  await page.getByRole('button', { name: 'Open the books' }).click();
  await page.waitForFunction(() => !!window.__ml?.state);
  await h.speed(0); await page.waitForTimeout(500);
  ok(await S(() => { const f = window.__ml.state.frontier; return f.mode === 'war' && f.difficulty === 0 && f.rivals.length === 1; }), 'one baron, at the difficulty chosen');
  return h;
}

async function desktop() {
  const { page, S, ok, errors, shot, tool, look, guard, speed, days, squad } = await open('desktop', { viewport: { width: 1440, height: 900 } });
  await tool('Guard');
  await page.getByRole('button', { name: /^Hire a marshal/ }).click();
  ok(await S(() => window.__ml.state.frontier.hires.length) === 1, 'a marshal is hired from the panel');
  await days(3); let men = await guard();
  ok(men.length === 3, 'and reports for work');
  await S(() => window.__ml.ui.getState().set({ panelOpen: false }));
  const c = { x: men.reduce((a, u) => a + u.x, 0) / men.length, z: men.reduce((a, u) => a + u.z, 0) / men.length };
  await look(c.x, c.z, 60); men = await guard();
  const xs = men.map((u) => u.sx), ys = men.map((u) => u.sy);
  await page.mouse.move(Math.min(...xs) - 40, Math.min(...ys) - 50); await page.mouse.down();
  await page.mouse.move(Math.max(...xs) + 40, Math.max(...ys) + 40, { steps: 6 }); await shot('box'); await page.mouse.up(); await page.waitForTimeout(150);
  ok(await squad() === 3, 'a box dragged around the riders selects all of them');
  const to = await S(([x, z]) => window.__ml.screenOf(x, z), [c.x + 12, c.z - 4]);
  await page.mouse.click(to.x, to.y, { button: 'right' }); await page.waitForTimeout(150);
  ok((await guard()).every((u) => u.order === 'move' || u.order === 'hunt'), 'a right click sends them');
  await speed(3); await page.waitForTimeout(2500); await speed(0);
  men = await guard();
  ok(men.some((u) => Math.hypot(u.x - c.x - 12, u.z - c.z + 4) < 5), 'and they ride there');
  await page.keyboard.press('Shift+Digit4'); await page.keyboard.press('Escape');
  ok(await squad() === 0, 'Escape lets the party go');
  await page.keyboard.press('Digit4'); ok(await squad() === 3, 'and 4 calls the saved party back');
  await page.keyboard.press('Escape');

  await S(() => { window.__ml.state.finance.cash = 60000; window.__ml.ui.getState().set({ panelOpen: true }); });
  await page.getByRole('button', { name: /^Blockhouse/ }).click();
  const spot = await S(([x, z]) => { const s = window.__ml.state; for (let r = 8; r < 20; r++) for (let a = 0; a < 6.2; a += 0.4) { const p = { x: Math.round(x + Math.cos(a) * r), z: Math.round(z + Math.sin(a) * r) }; if (!window.__ml.postSite(s, p.x, p.z)) return p; } return null; }, [c.x, c.z]);
  ok(!!spot, 'there is level ground for a blockhouse');
  await look(spot.x, spot.z, 50); const at = await S(([x, z]) => window.__ml.screenOf(x, z), [spot.x, spot.z]);
  await page.mouse.move(at.x, at.y); await page.waitForTimeout(120); await page.mouse.click(at.x, at.y); await page.waitForTimeout(200);
  ok(await S(() => window.__ml.state.frontier.posts.filter((p) => p.faction === 0).length) === 1, 'a blockhouse is placed by clicking the ground');
  await shot('post');

  await tool('Valley'); ok(await page.getByText('Who holds the valley').isVisible(), 'the valley panel shows who holds what');
  await page.getByRole('button', { name: /^Buy 10%/ }).first().click();
  ok(await S(() => window.__ml.state.frontier.rivals[0].shares) === 10, 'ten percent of the rival is bought');

  await S(() => window.__ml.ui.getState().set({ speed: 1 })); await page.waitForTimeout(900);
  const saved = await S(() => { const s = window.__ml.state; window.__ml.ui.getState().set({ speed: 0 }); return { t: s.tick, u: s.frontier.units.length, p: s.frontier.posts.length, sh: s.frontier.rivals[0].shares, ex: s.frontier.exploredShare }; });
  await page.getByRole('button', { name: 'MONEY LINE menu' }).click(); await page.getByRole('button', { name: 'Save now' }).click(); await page.waitForTimeout(600);
  await page.reload(); await page.getByRole('button', { name: /^Continue/ }).click(); await page.waitForFunction(() => !!window.__ml?.state);
  const back = await S(() => { const s = window.__ml.state; return { t: s.tick, u: s.frontier.units.length, p: s.frontier.posts.length, sh: s.frontier.rivals[0].shares, ex: s.frontier.exploredShare }; });
  ok(back.t - saved.t < 10 && back.u === saved.u && back.p === saved.p && back.sh === saved.sh && Math.abs(back.ex - saved.ex) < 0.01, 'a war is saved and comes back with its guard, posts, stock and map');

  await S(() => { const s = window.__ml.state; s.frontier.rivals[0].hp = 1; const r = s.frontier.rivals[0]; const u = s.frontier.units.find((q) => q.faction === 0 && q.kind === 'marshal'); for (const q of [...s.frontier.units]) if (q.faction !== 0) s.frontier.units.splice(s.frontier.units.indexOf(q), 1); u.x = u.px = r.x + 3; u.z = u.pz = r.z; u.path = []; u.order = { type: 'attack', target: { k: 'hq', id: r.id } }; });
  await days(2); await speed(1);
  await page.getByRole('dialog').getByText(/Victory/).waitFor({ timeout: 8000 });
  ok(true, 'taking the last seat ends the war with a victory');
  await shot('victory');
  await page.getByRole('button', { name: 'Keep the trains running' }).click(); await page.waitForTimeout(300);
  ok(await page.getByText(/Victory/).count() === 0, 'and the game can go on');
  ok(errors.length === 0, `no console or page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
}

async function phone() {
  const { page, S, ok, errors, shot, tool, look, guard, squad } = await open('phone', devices['iPhone 13']);
  await tool('Guard');
  const small = await page.locator('.game button:visible').evaluateAll((l) => l.map((b) => ({ n: b.textContent || b.getAttribute('aria-label'), r: b.getBoundingClientRect() })).filter((q) => q.r.width > 0 && (q.r.height < 43.5 || q.r.width < 40)).map((q) => `${q.n} ${Math.round(q.r.width)}x${Math.round(q.r.height)}`));
  ok(small.length === 0, `every control is big enough for a thumb${small.length ? ': ' + small.join(', ') : ''}`);
  await page.getByRole('button', { name: /^Scouts/ }).tap(); await page.waitForTimeout(200);
  ok(await squad() === 1, 'the scout is called from the bar');
  const sc = (await guard()).find((u) => u.kind === 'scout');
  await look(sc.x + 6, sc.z + 2, 60); const to = await S(([x, z]) => window.__ml.screenOf(x, z), [sc.x + 6, sc.z - 6]);
  await page.touchscreen.tap(to.x, to.y); await page.waitForTimeout(300);
  ok((await guard()).find((u) => u.kind === 'scout').order === 'move', 'a tap on the ground sends the scout');
  await shot('order');
  ok(await S(() => document.documentElement.scrollWidth <= innerWidth), 'nothing spills off the side of the screen');
  ok(errors.length === 0, `no console or page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
}
const done = await Promise.allSettled([desktop(), phone()]);
await browser.close();
for (const d of done) if (d.status === 'rejected') { console.error(d.reason.message.slice(0, 900)); process.exitCode = 1; }
if (!process.exitCode) console.log('\nThe railroad war works through the interface.');
