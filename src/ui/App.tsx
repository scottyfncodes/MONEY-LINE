import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { audio } from '../audio/audio';
import { TIME, WORLD, fmtMoney } from '../sim/config';
import { hasSeen } from '../sim/frontier/fog';
import { availableCredit, avgDaily, creditLimit } from '../sim/economy';
import { objectivesFor } from '../sim/objectives';
import { dateLabel } from '../sim/sim';
import type { GameState } from '../sim/types';
import { isPhone, useUI, type BuildKind, type Tool } from '../store';
import { GameView, frameOpening, theWorld } from './GameView';
import { SidePanel } from './Panels';
import { Glyph, usePhone } from './bits';
import { ControlBar, GuardBar, Outcome, Setup, Telegram } from './Frontier';
import { isFighter, mine, squadOf } from './orders';
import './titleArt.js';

const ICONS: Record<Exclude<Tool, 'guard' | 'valley'>, ReactNode> = {
  inspect: <><circle cx="10.5" cy="10.5" r="6" /><path d="M15 15l6 6" /></>,
  survey: <><rect x="8" y="3" width="9" height="5" rx="1" /><path d="M12 8v5M12 13l-5 8M12 13l5 8M5 5.5h3" /></>,
  terrain: <><path d="M2 19l6-10 4 6 3-4 7 8z" /><path d="M6.5 11.5l1.5 1 1.5-1" /></>,
  rail: <><path d="M8 2l-2 20M16 2l2 20M7 7h10M6.6 12h10.8M6.2 17h11.6" /></>,
  build: <><path d="M4 20L14 10" /><path d="M12 6l6 6 3-3-6-6z" /></>,
  trains: <><rect x="5" y="4" width="14" height="13" rx="2" /><path d="M5 11h14M8 21l2-4M16 21l-2-4" /><circle cx="9" cy="14" r=".8" /><circle cx="15" cy="14" r=".8" /></>,
  finance: <><path d="M6 3h9l4 4v14H6z" /><path d="M9 10h7M9 13.5h7M9 17h4" /></>,
  works: <><circle cx="12" cy="12" r="3.2" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1" /></>,
};
const TOOLS: Array<[Tool, string, string]> = [
  ['inspect', 'Inspect', 'Look at anything in the valley'], ['survey', 'Survey', 'Prospect ground, survey deposits, file claims'],
  ['terrain', 'Terrain', 'Excavate, fill, grade, blast, clear'], ['rail', 'Railroad', 'Lay or lift track'],
  ['build', 'Build', 'Mines, mills and platforms'], ['trains', 'Trains', 'Engines, hoppers and services'],
  ['guard', 'Guard', 'Riders, posts and orders'], ['valley', 'Valley', 'Towns, contracts, rivals and the charter'],
  ['finance', 'Finance', 'Bank, books and market'], ['works', 'Works', 'Improvements'],
];
function Icon({ tool }: { tool: Tool }) { if (tool === 'guard' || tool === 'valley') return <Glyph of={tool} />; return <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[tool]}</svg>; }

function TopBar() {
  const g = useUI((s) => s.game)!;
  const speed = useUI((s) => s.speed);
  const set = useUI((s) => s.set);
  const setTool = useUI((s) => s.setTool);
  const menu = useUI((s) => s.menu);
  useUI((s) => s.rev);
  const f = g.finance, pl = avgDaily(g);
  const stat = (label: string, value: string, tone = '', extra?: string) => (
    <button type="button" className="stat" onClick={() => { if (useUI.getState().tool !== 'finance') setTool('finance'); }} title="Open Finance">
      <span className="lab">{label}</span><span className={`val ${tone}`}>{value}{extra && <small> {extra}</small>}</span>
    </button>
  );
  return (
    <header className="topbar">
      <button type="button" className="brand" onClick={() => set({ menu: !menu })} aria-expanded={menu} aria-label="MONEY LINE menu">Money Line</button>
      <div className="stats">
        {stat('Cash', fmtMoney(f.cash), f.cash < 0 ? 'bad' : '')}
        {stat('Debt', fmtMoney(f.debt), f.debt > 0 ? 'debt' : '')}
        {stat('Credit', fmtMoney(availableCredit(g)), '', `of ${fmtMoney(creditLimit(g))}`)}
        {stat('Daily P/L', `${pl >= 0 ? '+ ' : '− '}${fmtMoney(Math.abs(pl))}`, pl >= 0 ? 'good' : 'bad')}
      </div>
      <div className="clock"><span className="lab">Day {g.day + 1}</span><span className="val">{dateLabel(g.day)}</span></div>
      <div className="speeds" role="group" aria-label="Game speed">
        {[['Pause', <path key="p" d="M8 5v14M16 5v14" strokeWidth="3" />], ['Run', <path key="r" d="M8 5l11 7-11 7z" fill="currentColor" />], ['Fast', <path key="f" d="M4 6l8 6-8 6zM13 6l8 6-8 6z" fill="currentColor" />], ['Faster', <path key="ff" d="M2 6l7 6-7 6zM9 6l7 6-7 6zM16 6l6 6-6 6z" fill="currentColor" />]].map(([name, icon], i) => (
          <button type="button" key={i} className={speed === i ? 'on' : ''} onClick={() => set({ speed: i })} aria-pressed={speed === i} aria-label={`${name}${i ? ` (${TIME.speeds[i]}×)` : ''}`} title={`${name}${i ? ` ${TIME.speeds[i]}×` : ''}`}>
            <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" fill="none" aria-hidden="true">{icon}</svg>
          </button>
        ))}
      </div>
    </header>
  );
}

function ToolRail() {
  const tool = useUI((s) => s.tool);
  const setTool = useUI((s) => s.setTool);
  const war = useUI((s) => s.game!.frontier.mode === 'war');
  const phone = usePhone();
  // eight tools fit across a phone; the books open from the figures at the top, and the valley from its own button
  const tools = TOOLS.filter(([id]) => (id !== 'guard' || war) && !(phone && (id === 'valley' || (war && id === 'finance'))));
  return (
    <nav className="rail" aria-label="Tools">
      {tools.map(([id, name, tip]) => (
        <button type="button" key={id} className={tool === id ? 'on' : ''} onClick={() => { void audio.unlock(); audio.play('click', 0.4); const g = useUI.getState().game; if (id === 'rail' && tool !== 'rail' && g && !g.stats.reachedClaim && !g.jobs.length) frameOpening(false, !isPhone()); setTool(id); }} aria-pressed={tool === id} title={tip}>
          <Icon tool={id} /><span>{name}</span>
        </button>
      ))}
    </nav>
  );
}

/** The one tap that starts the current objective: the right tool in hand and the right ground in view. */
function objectiveAction(g: GameState, tool: Tool, buildKind: BuildKind): { label: string; run: () => void } | null {
  const ui = useUI.getState;
  const take = (t: Tool, extra: Parameters<ReturnType<typeof ui>['set']>[0] = {}) => { if (ui().tool !== t) ui().setTool(t); ui().set({ panelOpen: t === 'finance' || t === 'works' || t === 'trains' || t === 'valley' || !isPhone(), ...extra }); };
  const build = (kind: BuildKind, label: string, at: { x: number; z: number } | undefined) =>
    tool === 'build' && buildKind === kind ? null : { label, run: () => { take('build', { buildKind: kind }); if (at) theWorld?.focus(at.x, at.z, 38); } };
  const layTrack = tool === 'rail' ? null : { label: 'Lay the track', run: () => { frameOpening(false, !isPhone()); ui().setTool('rail'); } };
  const gold = g.deposits.find((d) => d.owned && d.resource === 'gold'), at = g.mines[0];
  switch (objectivesFor(g)[g.objective]?.id) {
    case 'line': return layTrack;
    case 'railhead': { const j = g.jobs[0]; if (!j) return layTrack; return { label: 'See the railhead', run: () => { const p = j.pts[Math.min(j.pts.length - 1, Math.max(0, j.applied))]; theWorld?.focus(p.x, p.z, 36); } }; }
    case 'mine': return build('mine', 'Site the mine', gold);
    case 'platform': return build('platform', 'Place the platform', at ?? gold);
    case 'sale': { const t = g.trains[0]; return t ? { label: 'Follow the train', run: () => { theWorld?.followTrain(t.id); ui().set({ selection: { kind: 'train', id: t.id } }); } } : null; }
    case 'mill': return g.mills.length ? null : build('mill', 'Site the mill', at);
    case 'black': return tool === 'finance' ? null : { label: 'Open the books', run: () => take('finance') };
    case 'improve': return tool === 'works' ? null : { label: 'See the improvements', run: () => take('works') };
    case 'strike': { const r = g.deposits.find((d) => !d.discovered && d.rumor)?.rumor; return tool === 'survey' ? null : { label: 'Take the Survey tool', run: () => { take('survey'); if (r) theWorld?.focus(r.x, r.z, 46); } }; }
    case 'scout': { const sc = mine(g).find((u) => u.kind === 'scout'); if (sc && squadOf(g, ui().squad).includes(sc)) return null;
      return sc ? { label: 'Call the scout', run: () => { ui().muster([sc.id]); theWorld?.focus(sc.x + 14, sc.z, 90); } } : { label: 'Hire a scout', run: () => { take('guard'); ui().set({ panelOpen: true }); } }; }
    case 'guard': return tool === 'guard' ? null : { label: 'Open the payroll', run: () => { take('guard'); ui().set({ panelOpen: true }); } };
    case 'gang': { const h = g.frontier.hideouts.find((q) => q.found && !q.dead); return h ? { label: `Show the ${h.name}`, run: () => { const all = mine(g).filter((u) => isFighter(u.kind)); if (all.length) ui().muster(all.map((u) => u.id)); theWorld?.focus(h.x, h.z, 50); } } : null; }
    case 'town': { const t = [...g.frontier.towns].filter((q) => hasSeen(g, q.x, q.z)).sort((a, b) => Math.hypot(a.x - g.city.x, a.z - g.city.z) - Math.hypot(b.x - g.city.x, b.z - g.city.z))[0]; return t ? { label: `Show ${t.name}`, run: () => { ui().set({ selection: { kind: 'town', id: t.id }, tool: 'inspect', panelOpen: true, squad: [] }); theWorld?.focus(t.x, t.z, 50); } } : null; }
    case 'valley': return tool === 'valley' ? null : { label: 'See who holds it', run: () => take('valley') };
    default: return null;
  }
}

function Objectives() {
  const g = useUI((s) => s.game)!;
  const tool = useUI((s) => s.tool);
  const buildKind = useUI((s) => s.buildKind);
  useUI((s) => s.rev);
  const phone = usePhone();
  const box = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(true);
  // On a phone the valley comes first: the card opens to announce each new step and folds to one line once a tool is in hand.
  useEffect(() => { setOpen(true); }, [g.objective]);
  useEffect(() => { if (phone && tool !== 'inspect') setOpen(false); }, [phone, tool]);
  // whatever sits under the card (toasts, the payment plate) keeps clear of it
  useEffect(() => {
    const el = box.current; if (!el) return;
    const sync = () => document.documentElement.style.setProperty('--objh', `${Math.round(el.getBoundingClientRect().height)}px`);
    const ro = new ResizeObserver(sync); ro.observe(el); sync();
    return () => ro.disconnect();
  }, []);
  const list = objectivesFor(g), cur = list[g.objective];
  const act = cur ? objectiveAction(g, tool, buildKind) : null;
  return (
    <section ref={box} className={`objectives ${open ? '' : 'shut'}`} aria-label="Objectives">
      <button type="button" className="objhead" onClick={() => setOpen(!open)} aria-expanded={open}>
        <h2>Objectives</h2><span className="objmini">{cur ? cur.title : 'The line is yours'}</span><em>{Math.min(g.objective + 1, list.length)} of {list.length}</em>
      </button>
      {open && (cur ? (
        <div className="objbody">
          {g.objective > 0 && <p className="done"><i aria-hidden="true">☒</i>{list[g.objective - 1].title}</p>}
          <p className="now"><i aria-hidden="true">☐</i>{cur.title}</p>
          <p className="why">{cur.why}</p>
          <p className="how">{cur.how}</p>
          {cur.progress?.(g) && <p className="prog">{cur.progress(g)}</p>}
          {act && <button type="button" className="btn primary act" onClick={() => { void audio.unlock(); audio.play('click', 0.4); act.run(); }}>{act.label}</button>}
          {list[g.objective + 1] && <p className="next"><i aria-hidden="true">☐</i>{list[g.objective + 1].title}</p>}
        </div>
      ) : <div className="objbody"><p className="now">The line is yours.</p><p className="why">Every objective is met. The valley is open: deposits run out, markets turn, and there is always another ridge.</p></div>)}
    </section>
  );
}

function Toasts() {
  const toasts = useUI((s) => s.toasts);
  useUI((s) => s.rev);
  const now = performance.now();
  return <div className="toasts" role="status" aria-live="polite">{toasts.filter((t) => t.until > now).map((t) => (
    <div key={t.id} className={`toast ${t.kind} ${t.action ? 'act' : ''}`}><span>{t.text}</span>
      {t.action && <button type="button" onClick={() => { t.action!.run(); useUI.setState((s) => ({ toasts: s.toasts.filter((x) => x.id !== t.id) })); }}>{t.action.label}</button>}
    </div>
  ))}</div>;
}

function Minimap() {
  const ref = useRef<HTMLCanvasElement>(null);
  const rev = useUI((s) => s.rev);
  useEffect(() => { const c = ref.current; if (!c || !theWorld || rev % 2) return; const ctx = c.getContext('2d'); if (ctx) { ctx.setTransform(2, 0, 0, 2, 0, 0); theWorld.drawMap(ctx, c.width / 2); } }, [rev]);
  const go = (e: React.PointerEvent<HTMLCanvasElement>) => { const r = e.currentTarget.getBoundingClientRect(); theWorld?.focus(((e.clientX - r.left) / r.width) * WORLD.size, ((e.clientY - r.top) / r.height) * WORLD.size); };
  // with riders picked, a right-click on the map sends them there
  const send = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ui = useUI.getState(), party = squadOf(ui.game!, ui.squad), r = e.currentTarget.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * WORLD.size, z = ((e.clientY - r.top) / r.height) * WORLD.size;
    for (const [ids, order] of [[party.filter((u) => isFighter(u.kind)), 'hunt'], [party.filter((u) => !isFighter(u.kind)), 'move']] as const) if (ids.length) ui.run({ type: 'order', units: ids.map((u) => u.id), order, x, z });
  };
  return (
    <div className="minimap">
      <canvas ref={ref} width={352} height={352} onContextMenu={(e) => e.preventDefault()} onPointerDown={(e) => (e.button === 2 ? send(e) : go(e))} onPointerMove={(e) => e.buttons === 1 && go(e)} aria-label="Overview map. Click to move the view." />
      <div className="mapbtns">
        <button type="button" onClick={() => theWorld?.rotate(Math.PI / 4)} aria-label="Rotate view left" title="Rotate (Q)">↺</button>
        <button type="button" onClick={() => theWorld?.rotate(-Math.PI / 4)} aria-label="Rotate view right" title="Rotate (E)">↻</button>
        <button type="button" onClick={() => theWorld?.zoom(0.75)} aria-label="Zoom in">+</button>
        <button type="button" onClick={() => theWorld?.zoom(1.33)} aria-label="Zoom out">−</button>
      </div>
    </div>
  );
}

export function Credit() { return <a className="credit" data-haveanapp href="https://haveanapp.com" target="_blank" rel="noopener">by HaveAnApp</a>; }

function HowTo({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="How to play">
      <div className="sheet">
        <img className="sheetlogo" src="/assets/brand/logo.svg" alt="MONEY LINE" width="346" height="70" />
        <header><h2>How the line pays</h2><button type="button" className="x" onClick={onClose} aria-label="Close">×</button></header>
        <ol className="steps">
          <li><b>Draw the line.</b> Railroad → put a finger (or the mouse) on the gold marker at Prosperity and drag to the claim. The price runs beside your hand: flat ground is cheap, rivers and rock are not.</li>
          <li><b>Borrow and sign.</b> If the contract costs more than you hold, the bank offers the difference on the spot. Interest is charged every day. Crews then build the line day by day.</li>
          <li><b>Open the mine.</b> Build → Mine on the claim, then a Platform on the track beside it. Rough ground has to be graded first.</li>
          <li><b>Haul and sell.</b> Your engine runs the service by itself. Every shipment is sold at the city market at the day's price.</li>
          <li><b>Mill it.</b> A stamp mill turns eight tons of ore into one of concentrate. Then improve the works, and look beyond the ridge.</li>
        </ol>
        <h3 className="sheetsub">When there is a rival in the valley</h3>
        <ol className="steps" start={6}>
          <li><b>Scout.</b> The map is blank until somebody rides over it. Scouts find ore, towns, gangs and other people's railroads. Track and works only go on ground that has been seen.</li>
          <li><b>Guard.</b> Outlaws hold up trains; rivals burn works and blow up track. Marshals stop riders, Gatlings stop marshals, powder crews stop Gatlings and level buildings. Work gangs mend what is broken.</li>
          <li><b>Win the towns.</b> Bring a town its trains and it declares for you. Contracts earn goodwill and ready money.</li>
          <li><b>Take the valley.</b> Hold 60% of it for thirty days, buy out every rival's stock, or burn their seats down.</li>
        </ol>
        <dl className="keys">
          <dt>Drag</dt><dd>move the view</dd><dt>Two fingers</dt><dd>zoom and turn</dd><dt>Right-drag, Q / E</dt><dd>rotate</dd><dt>Wheel</dt><dd>zoom</dd><dt>W A S D</dt><dd>move</dd>
          <dt>Space</dt><dd>pause</dd><dt>1 2 3</dt><dd>speed</dd><dt>Esc</dt><dd>put the tool down</dd>
          <dt>Drag a box</dt><dd>pick riders (Guard)</dd><dt>Right-click</dt><dd>send them, or attack</dd><dt>F</dt><dd>all fighters</dd><dt>Shift 4–9</dt><dd>name a party; 4–9 calls it</dd><dt>.</dt><dd>go to the last alarm</dd>
        </dl>
      </div>
    </div>
  );
}

function Menu() {
  const ui = useUI();
  const g = ui.game!;
  if (!ui.menu) return null;
  const item = (label: string, fn: () => void) => <button type="button" onClick={fn}>{label}</button>;
  return (
    <div className="menu" role="menu">
      {item('Save now', () => { void ui.save().then(() => ui.toast('good', 'Saved.')); ui.set({ menu: false }); })}
      {item(ui.sound ? 'Sound: on' : 'Sound: off', () => { void audio.unlock(); audio.setEnabled(!ui.sound); ui.set({ sound: !ui.sound }); })}
      {item(ui.music ? 'Music: on' : 'Music: off', () => { void audio.unlock(); audio.setMusic(!ui.music); ui.set({ music: !ui.music }); })}
      {item('How to play', () => ui.set({ help: true, menu: false }))}
      {item('Back to title', () => { void ui.save().then(() => ui.probeSave()); ui.set({ screen: 'title', menu: false }); })}
      <p>World seed {g.seed} · saved automatically <Credit /></p>
    </div>
  );
}

function Receivership() {
  const ui = useUI();
  const g = ui.game!;
  if (!g.finance.receivership) return null;
  return (
    <div className="modal" role="alertdialog" aria-modal="true" aria-label="Receivership">
      <div className="sheet">
        <header><h2>Receivership</h2></header>
        <p>Forty-five days without cash or credit. The bank has taken the line, {fmtMoney(g.finance.debt)} of debt still on it, on day {g.day + 1}.</p>
        <div className="btnrow">
          {!g.finance.restructured && <button type="button" className="btn primary" onClick={() => ui.run({ type: 'restructure' })}>Plead for a restructuring</button>}
          <button type="button" className="btn" onClick={() => ui.startNew({ mode: g.frontier.mode, difficulty: g.frontier.difficulty }, g.seed)}>Start a new venture</button>
        </div>
      </div>
    </div>
  );
}

function Title() {
  const ui = useUI();
  const [help, setHelp] = useState(false);
  const [setup, setSetup] = useState(false);
  const art = useRef<HTMLCanvasElement>(null);
  useEffect(() => { void ui.probeSave(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // the core sample: mountain, mine and train on top; shaft, galleries and the gold seam beneath
    const w = window as unknown as { Diorama: { paint: (c: HTMLCanvasElement, cfg: object) => unknown }; WORLD: { noon: object } };
    const draw = () => {
      const cv = art.current; if (!cv || !w.Diorama) return;
      const W = innerWidth, H = innerHeight, desk = W >= 900;
      w.Diorama.paint(cv, {
        pal: w.WORLD.noon, extent: [4, 4, 19, 19], depth: 13, strata: [1, 3, 5.5, 8, 10.5], shadow: { color: 'rgba(8,24,17,.5)', blur: desk ? 26 : 14, offset: 1.6 },
        train: { s: 0.925, dir: 1, cars: 2 }, trainScale: 1.45, treeScale: 1.1,
        underground: { seam: [9.2, 5.6, 8.6], shaftX: 9.5, levels: [3.2, 6.2, 9.4], reach: [5, 4.6, 6], right: [[8, 13, 4.5], [14, 18, 8]] },
        ...(desk ? { tw: Math.min(30, Math.max(17, (H - 260) / 21)), focus: [11.5, 11.5, -3.6], at: [0.5, 0.57] } : { tw: Math.min(H > 760 ? 16.6 : 14.2, W / 23.5), focus: [11.5, 11.5, -3.6], at: [0.5, H > 760 ? 0.56 : 0.59] }),
      });
    };
    void (document.fonts ? document.fonts.ready : Promise.resolve()).then(draw);
    addEventListener('resize', draw);
    return () => removeEventListener('resize', draw);
  }, []);
  const begin = (fn: () => void) => { void audio.unlock(); audio.play('click', 0.5); fn(); };
  return (
    <div className="coach">
      <canvas ref={art} className="coachart" aria-hidden="true" />
      <div className="lining" aria-hidden="true" />
      <main className="tscreen">
        <h1><span>Money</span> <span>Line</span></h1>
        <p className="ttag">Dig Deep. Lay Track. Strike Rich.</p>
        <p className="tpremise">The year is 1890. There is gold in the Sawtooth. The bank will lend you sixty thousand dollars.</p>
        <div className="tmenu">
          <button type="button" className="tbtn primary" onClick={() => begin(() => setSetup(true))}>New Venture</button>
          <button type="button" className="tbtn second" disabled={!ui.saveInfo} onClick={() => begin(() => { void ui.continueGame(); })}>
            Continue <small>{ui.saveInfo ? `Day ${ui.saveInfo.day + 1} · ${fmtMoney(ui.saveInfo.cash)}` : 'No venture saved yet'}</small>
          </button>
          <div className="tsmall">
            <button type="button" role="switch" aria-checked={ui.sound} onClick={() => { const on = !ui.sound; void audio.unlock(); audio.setEnabled(on); ui.set({ sound: on }); }}>Sound <b>{ui.sound ? 'On' : 'Off'}</b></button>
            <a className="tby" data-haveanapp href="https://haveanapp.com" target="_blank" rel="noopener">by HaveAnApp</a>
            <button type="button" onClick={() => setHelp(true)}>How to play</button>
          </div>
        </div>
      </main>
      {help && <HowTo onClose={() => setHelp(false)} />}
      {setup && <Setup onClose={() => setSetup(false)} />}
    </div>
  );
}

/** Logged through the global reporter when it is installed (main.tsx); falls back to the console. */
function renderFault(e: Error) {
  const r = (window as unknown as { __mlReport?: (e: Error) => void }).__mlReport;
  if (r) r(e); else console.error('[MONEY LINE] render:', e);
}

class Boundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: Error) { return { error: e.message }; }
  // the boundary shows its own screen; the reporter only logs and records
  componentDidCatch(e: Error) { renderFault(e); }
  render() {
    if (!this.state.error) return this.props.children;
    return <main className="title"><div className="cert"><h1>MONEY LINE</h1><p className="premise">The game hit a problem and stopped: {this.state.error}. Your last autosave is intact.</p><div className="actions"><button type="button" className="btn primary big" onClick={() => location.reload()}>Reload</button></div></div></main>;
  }
}

export function App() {
  const screen = useUI((s) => s.screen);
  useEffect(() => {
    // run state for measurement tools: numbers that change during play
    const w = window as unknown as { __game: Record<string, unknown> };
    const sync = () => {
      const s = useUI.getState(), g = s.game;
      w.__game = !g || s.screen === 'title' ? { state: 'title', score: 0, time: 0 }
        : { state: g.finance.receivership ? 'over' : 'playing', score: Math.round(g.finance.totals.revenue), time: g.tick / 20, day: g.day, cash: Math.round(g.finance.cash), debt: Math.round(g.finance.debt),
            objective: g.objective, track: g.edges.length, mines: g.mines.length, shipments: g.stats.shipmentsSold, speed: s.speed, tool: s.tool };
    };
    sync(); return useUI.subscribe(sync);
  }, []);
  useEffect(() => {
    // the browser chrome takes its colour from the identity's palette
    fetch('/assets/brand/palette.json').then((r) => r.json()).then((p: { background?: string }) => { if (p.background) document.querySelector('meta[name=theme-color]')?.setAttribute('content', p.background); }).catch(() => { /* keeps the default */ });
  }, []);
  const help = useUI((s) => s.help);
  const set = useUI((s) => s.set);
  const drawing = useUI((s) => s.drawing);
  const tool = useUI((s) => s.tool);
  const war = useUI((s) => s.game?.frontier.mode === 'war');
  return (
    <Boundary>
      {screen === 'title' ? <Title /> : (
        <div className={`game ${drawing ? 'drawing' : ''} ${tool === 'rail' ? 'laying' : ''} ${war ? 'war' : ''}`}>
          <GameView />
          <TopBar /><Menu /><ToolRail /><Objectives /><ControlBar /><SidePanel /><GuardBar /><Minimap /><Telegram /><Toasts /><Receivership /><Outcome />
          {help && <HowTo onClose={() => set({ help: false })} />}
        </div>
      )}
    </Boundary>
  );
}
