import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { sideCss } from '../render/frontierKit';
import { UPGRADES, WORLD, fmtMoney } from '../sim/config';
import { dateLabel } from '../sim/sim';
import { CHARTER, CONTRACT, DIFFICULTY, HIREABLE, POSTS, RANKS, SHARES, TOWN, UNITS, rivalDef, surname } from '../sim/frontier/config';
import { canSee, hasSeen } from '../sim/frontier/fog';
import { myPosts, postUpkeep } from '../sim/frontier/posts';
import { onMarket, quote, saleValue, worthOf } from '../sim/frontier/shares';
import { companyName, expressRate, playerWorth, standings } from '../sim/frontier/towns';
import { OUTLAW, PLAYER, type Contract, type Difficulty, type PostKind, type Rival, type Town, type Unit } from '../sim/frontier/types';
import { beds, bedsUsed, damage, guardOf, guardWages } from '../sim/frontier/units';
import type { GameState } from '../sim/types';
import { isPhone, useUI } from '../store';
import { audio } from '../audio/audio';
import { theWorld } from './GameView';
import { Btn, Glyph, Health, Row, Section, tons, usePhone } from './bits';
import { doing, isFighter, mine, rollCall, squadOf } from './orders';

const side = (f: number) => ({ '--side': sideCss(f) }) as CSSProperties;
const go = (x: number, z: number, dist = 40) => theWorld?.focus(x, z, dist);

// ───────────────────────────── Guard ─────────────────────────────
export function GuardPanel({ g }: { g: GameState }) {
  const ui = useUI();
  const [post, setPost] = useState<number | null>(null);
  const f = g.frontier, camps = myPosts(g).filter((p) => p.kind === 'camp' && p.built >= 1), at = camps.some((c) => c.id === post) ? post : null;
  const used = bedsUsed(g), room = beds(g), roster = guardOf(g);
  return (
    <>
      <Section title="The payroll" aside={<span className={`tag ${used >= room ? 'bad' : ''}`}>{used} of {room} bunks</span>}>
        <Row k="Wages" v={`${fmtMoney(guardWages(g))}/day`} /><Row k="Posts" v={`${fmtMoney(postUpkeep(g))}/day`} />
        {used >= room && <p className="hint">Every bunk is taken. A company camp sleeps four more{g.upgrades.agency ? '' : '; an agency contract, eight'}.</p>}
      </Section>
      <Section title="Hire">
        {camps.length > 0 && (
          <label className="field"><span>Report to</span>
            <select value={at ?? ''} onChange={(e) => setPost(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Prosperity</option>{camps.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
        {HIREABLE.map((k) => {
          const d = UNITS[k], locked = k === 'gatling' && !g.upgrades.gatling_battery;
          return (
            <div className={`hire ${locked ? 'locked' : ''}`} key={k}>
              <span className="badge" style={side(PLAYER)}><Glyph of={k} size={22} /></span>
              <div><h4>{d.name}</h4><p className="hint">{d.blurb}</p><p className="edge">{d.strong}<span className="wage">${d.wage}/day</span></p></div>
              {locked ? <Btn kind="ghost" onClick={() => ui.setTool('works')} label={`${d.name}: see what Works needs first`} title={`Needs the ${UPGRADES.find((u) => u.id === 'gatling_battery')!.name}`}>See Works</Btn>
                : <Btn kind="primary" disabled={used >= room} label={`Hire a ${d.name.toLowerCase()}, ${fmtMoney(d.cost)}`} onClick={() => ui.run({ type: 'hire', kind: k, post: at })}>{fmtMoney(d.cost)}</Btn>}
            </div>
          );
        })}
        {f.hires.map((h) => (
          <div className="queue" key={h.id}>
            <span>{UNITS[h.kind].name}</span><div className="meter"><span style={{ width: `${(1 - h.left / h.total) * 100}%` }} /></div>
            <button type="button" className="x" onClick={() => ui.run({ type: 'cancelHire', id: h.id })} aria-label={`Cancel the ${UNITS[h.kind].name.toLowerCase()}`}>×</button>
          </div>
        ))}
      </Section>
      <Section title="Posts">
        {(Object.keys(POSTS) as PostKind[]).map((k) => (
          <button type="button" key={k} className={`pick ${ui.postKind === k ? 'on' : ''}`} aria-pressed={ui.postKind === k} onClick={() => ui.set({ postKind: ui.postKind === k ? null : k, squad: [], ...(isPhone() ? { panelOpen: false } : {}) })}>
            <span className="t withicon"><Glyph of={k} size={18} /> {POSTS[k].name}</span><span className="c">{fmtMoney(POSTS[k].cost)}</span><span className="d">{POSTS[k].blurb} ${POSTS[k].upkeep}/day.</span>
          </button>
        ))}
        <p className="hint">Pick one, then point to level ground your people have seen.</p>
        {myPosts(g).map((p) => <button type="button" className="lineitem" key={p.id} onClick={() => { ui.set({ tool: 'inspect', selection: { kind: 'post', id: p.id }, squad: [], postKind: null }); go(p.x, p.z); }}><Glyph of={p.kind} size={18} /><span>{p.name}</span><em>{p.built < 1 ? `${Math.round(p.built * 100)}% built` : `${Math.round((p.hp / p.max) * 100)}%`}</em></button>)}
      </Section>
      <Section title="On the books">
        {roster.length === 0 && <p className="status">Nobody yet. Marshals are the place to start.</p>}
        {roster.map((u) => (
          <button type="button" className={`lineitem ${ui.squad.includes(u.id) ? 'on' : ''}`} key={u.id} onClick={() => { ui.muster([u.id]); const p = theWorld?.frontier.spot(u) ?? u; go(p.x, p.z); }}>
            <Glyph of={u.kind} size={18} /><span>{u.name}{u.rank > 0 && <small>{RANKS.names[u.rank]}</small>}</span><em>{doing(g, u)}</em>
            {u.hp < u.max - 0.5 && <i className="hp" style={{ width: `${(u.hp / u.max) * 100}%` }} />}
          </button>
        ))}
      </Section>
    </>
  );
}

/** Orders for the riders in hand, or the quickest way to get some in hand. */
export function GuardBar() {
  const ui = useUI();
  const [sure, setSure] = useState(false);
  const phone = usePhone();
  const g = ui.game!, squad = squadOf(g, ui.squad), key = ui.squad.join();
  useEffect(() => setSure(false), [key]);
  if (g.frontier.mode !== 'war' || ui.tool !== 'guard' || (phone && ui.panelOpen)) return null;
  const all = mine(g), pick = (want: (u: Unit) => boolean) => ui.muster(all.filter(want).map((u) => u.id));
  const cls = phone ? 'dock guardbar' : `guardbar desk ${ui.panelOpen ? 'aside' : ''}`;
  if (ui.postKind) return (
    <aside className={`${cls} slim`} aria-label="Placing a post">
      <p className="docktitle">{POSTS[ui.postKind].name} · {fmtMoney(POSTS[ui.postKind].cost)}. {phone ? 'Tap' : 'Click'} level ground you have seen.</p><Btn kind="ghost" onClick={() => ui.set({ postKind: null })}>Cancel</Btn>
    </aside>
  );
  if (!squad.length) {
    const groups = ([['All fighters', all.filter((u) => isFighter(u.kind)).length, () => pick((u) => isFighter(u.kind))], ['Scouts', all.filter((u) => u.kind === 'scout').length, () => pick((u) => u.kind === 'scout')], ['Work gangs', all.filter((u) => u.kind === 'gang').length, () => pick((u) => u.kind === 'gang')]] as const).filter(([, n]) => n > 0);
    return (
      <aside className={cls} aria-label="Company guard">
        <p className="docktitle">{all.length ? phone ? 'Tap a rider, or call a party.' : 'Click a rider, drag a box around several, or call a party.' : 'Nobody is on the payroll yet.'}</p>
        <div className="dockrow">
          {groups.map(([n, c, fn]) => <Btn kind="ghost" key={n} onClick={() => { audio.play('click', 0.35, 1.15); fn(); }}>{n} <b>{c}</b></Btn>)}
          {!ui.panelOpen && <Btn kind={all.length ? undefined : 'primary'} onClick={() => ui.set({ panelOpen: true })}>Hire and build</Btn>}
        </div>
      </aside>
    );
  }
  const gangs = squad.some((u) => u.kind === 'gang'), hurt = damage(g).length, ids = squad.map((u) => u.id);
  const camps = myPosts(g).filter((p) => p.kind === 'camp' && p.built >= 1);
  const home = [{ x: g.city.x + 6.4, z: g.city.z + 4.6 }, ...camps.map((c) => ({ x: c.x + 2, z: c.z + 2 }))].sort((a, b) => Math.hypot(a.x - squad[0].x, a.z - squad[0].z) - Math.hypot(b.x - squad[0].x, b.z - squad[0].z))[0];
  return (
    <aside className={cls} aria-label="Orders">
      <p className="docktitle"><span className="roll">{squad.length === 1 ? <><b>{squad[0].name}</b> {[RANKS.names[squad[0].rank], UNITS[squad[0].kind].name].filter(Boolean).join(' ').toLowerCase()} · {doing(g, squad[0]).toLowerCase()}</> : rollCall(squad)}</span></p>
      {squad.length > 1 && <div className="faces">
        {squad.slice(0, 16).map((u) => <button type="button" key={u.id} title={`${u.name}, ${UNITS[u.kind].name.toLowerCase()}`} aria-label={`${u.name}, ${UNITS[u.kind].name.toLowerCase()}, ${Math.round((u.hp / u.max) * 100)}%`} onClick={() => ui.muster([u.id])}><Glyph of={u.kind} size={18} /><i className={u.hp / u.max < 0.35 ? 'low' : ''} style={{ width: `${(u.hp / u.max) * 100}%` }} /></button>)}
        {squad.length > 16 && <span>+{squad.length - 16}</span>}
      </div>}
      <p className="docksub">{phone ? 'Tap the ground, an enemy or a train to send them.' : 'Right-click ground, an enemy or a train to send them.'}</p>
      <div className="dockrow">
        <Btn kind="ghost" onClick={() => ui.run({ type: 'order', units: ids, order: 'stop' })}>Halt</Btn>
        <Btn kind="ghost" onClick={() => ui.run({ type: 'order', units: ids, order: 'move', x: home.x, z: home.z })} title="Fall back to the nearest bunks, where riders mend">Fall back</Btn>
        {gangs && <Btn kind="ghost" disabled={!hurt} onClick={() => ui.run({ type: 'order', units: ids, order: 'repair' })}>Mend</Btn>}
        <Btn kind={sure ? 'danger' : 'ghost'} onClick={() => { if (!sure) return setSure(true); ui.run({ type: 'dismiss', units: ids }); ui.muster([]); }}>{sure ? `Pay off ${squad.length === 1 ? 'for good' : `all ${squad.length}`}?` : 'Pay off'}</Btn>
        {phone && <Btn onClick={() => ui.muster([])}>Done</Btn>}
      </div>
    </aside>
  );
}

// ───────────────────────────── Valley ─────────────────────────────
function Held({ g }: { g: GameState }) {
  const rows = standings(g);
  return (
    <>
      {rows.map((r) => (
        <div className="held" key={r.id} style={side(r.id)}>
          <p><i /><b>{r.id === PLAYER ? 'Your company' : rivalDef(r.id).company}</b><span>{Math.round(r.pct)}%</span></p>
          <div className="holdbar"><span style={{ width: `${Math.min(100, r.pct)}%` }} /><u style={{ left: `${CHARTER.threshold}%` }} /></div>
          <small>{r.towns} town{r.towns === 1 ? '' : 's'}, {r.mines} working mine{r.mines === 1 ? '' : 's'}{r.held > 0 ? ` · past the mark ${r.held} of ${CHARTER.days} days` : ''}</small>
        </div>
      ))}
      <p className="hint">A company past the mark at {CHARTER.threshold}% for {CHARTER.days} days gets the governor's charter. Towns count double.</p>
    </>
  );
}
function RivalCard({ g, r }: { g: GameState; r: Rival }) {
  const run = useUI((s) => s.run);
  const d = rivalDef(r.id), q = quote(g, r), known = hasSeen(g, r.x, r.z);
  if (r.fallen) return <div className="card owned" style={side(r.id)}><header><h4>{d.company}</h4><span className="tag good">{r.fallen === 'bought' ? 'Bought out' : 'Broken'}</span></header><p className="status">{r.fallen === 'bought' ? `${d.baron} has retired to the coast. The works are yours.` : `${d.seat} is ash and ${d.baron} is gone.`}</p></div>;
  return (
    <div className="card rival" style={side(r.id)}>
      <header><h4>{d.company}</h4><span className="tag">{d.baron}</span></header>
      <Row k="Worth" v={fmtMoney(worthOf(r))} />
      <Row k="Built" v={`${r.lines.filter((l) => l.done).length} line${r.lines.filter((l) => l.done).length === 1 ? '' : 's'}, ${r.mines.length} mine${r.mines.length === 1 ? '' : 's'}`} />
      <Row k="Temper" v={r.anger >= 4 ? 'Out for blood' : r.anger >= 2 ? 'Angry' : r.anger >= 0.8 ? 'Watching you' : 'Unbothered'} tone={r.anger >= 2 ? 'bad' : undefined} />
      <Row k="Your stake" v={`${r.shares}% of ${SHARES.control}% for control`} />
      <div className="meter"><span style={{ width: `${(r.shares / SHARES.control) * 100}%` }} /></div>
      {q.why && !q.why.startsWith('Short') && <p className="hint">{q.why} {onMarket(g)}% has reached the market so far.</p>}
      <div className="btnrow">
        <Btn kind="primary" disabled={!!q.why && !q.why.startsWith('Short')} onClick={() => run({ type: 'buyShares', rival: r.id })}>Buy {q.pct}% · {fmtMoney(q.price)}</Btn>
        {r.shares > 0 && <Btn kind="ghost" onClick={() => run({ type: 'sellShares', rival: r.id })}>Sell {Math.min(SHARES.block, r.shares)}% · {fmtMoney(saleValue(r))}</Btn>}
        {known && <Btn kind="ghost" onClick={() => go(r.x, r.z, 46)}>Show {d.seat}</Btn>}
      </div>
    </div>
  );
}
function ContractCard({ g, c }: { g: GameState; c: Contract }) {
  const run = useUI((s) => s.run);
  const left = c.due - g.day, part = c.kind === 'haul' ? c.done / c.tons! : 0, full = g.frontier.contracts.filter((q) => q.accepted).length >= CONTRACT.maxOpen;
  const spot = c.kind === 'bounty' ? g.frontier.hideouts.find((h) => h.id === c.hideout) : g.frontier.towns.find((t) => t.id === c.town);
  return (
    <div className={`card ${c.accepted ? 'signed' : ''}`}>
      <header><h4>{c.title}</h4><span className="tag good">{fmtMoney(c.reward)}</span></header>
      {c.accepted ? (
        <>
          {c.kind === 'haul' && <><Row k="Delivered" v={`${tons(c.done)} of ${c.tons} t`} /><div className="meter"><span style={{ width: `${part * 100}%` }} /></div></>}
          <Row k="Due" v={`in ${left} day${left === 1 ? '' : 's'}`} tone={left < 10 ? 'bad' : undefined} />
        </>
      ) : <Row k="Terms" v={`${c.days} days${c.penalty ? ` · ${fmtMoney(c.penalty)} if broken` : ''}`} />}
      <div className="btnrow">
        {!c.accepted && <Btn kind="primary" disabled={full} onClick={() => run({ type: 'acceptContract', id: c.id })}>Sign</Btn>}
        {spot && hasSeen(g, spot.x, spot.z) && <Btn kind="ghost" onClick={() => go(spot.x, spot.z, 46)}>Show</Btn>}
        <Btn kind="ghost" onClick={() => run({ type: 'dropContract', id: c.id })}>{c.accepted ? 'Break it' : 'Decline'}</Btn>
      </div>
    </div>
  );
}
function TownCard({ g, t }: { g: GameState; t: Town }) {
  const run = useUI((s) => s.set);
  const war = g.frontier.mode === 'war', depot = g.stations.find((s) => s.town === t.id);
  const who = [PLAYER, ...g.frontier.rivals.filter((r) => !r.fallen).map((r) => r.id)];
  return (
    <div className="card">
      <header><h4>{t.name}</h4>{war && <span className="tag sided" style={t.holder != null ? side(t.holder) : undefined}>{t.holder == null ? 'Undeclared' : t.holder === PLAYER ? 'With you' : surname(t.holder)}</span>}</header>
      <p className="status">{t.blurb}</p>
      <Row k="Population" v={Math.round(t.pop).toLocaleString('en-US')} />
      <Row k="Mail and fares" v={`${tons(t.stock)} waiting, +${expressRate(t).toFixed(1)} t/day`} />
      {war && who.map((k) => (
        <div className="held slim" key={k} style={side(k)}><p><i /><b>{k === PLAYER ? 'Goodwill to you' : `To ${surname(k)}`}</b><span>{Math.round(t.support[k] ?? 0)}</span></p><div className="holdbar"><span style={{ width: `${t.support[k] ?? 0}%` }} /><u style={{ left: `${TOWN.holdAt}%` }} /></div></div>
      ))}
      <p className="hint">{depot ? `${depot.name} serves it. Every train that calls earns goodwill and more traffic.` : 'Lay a line here and put a platform beside the town. Every train that calls earns goodwill.'}</p>
      <div className="btnrow"><Btn kind="ghost" onClick={() => { go(t.x, t.z, 46); if (isPhone()) run({ panelOpen: false }); }}>Show</Btn></div>
    </div>
  );
}
export function ValleyPanel({ g }: { g: GameState }) {
  const f = g.frontier, war = f.mode === 'war', known = f.towns.filter((t) => hasSeen(g, t.x, t.z));
  const signed = f.contracts.filter((c) => c.accepted), open = f.contracts.filter((c) => !c.accepted);
  return (
    <>
      {war && <Section title="Who holds the valley" aside={<span className="tag">{Math.round(f.exploredShare * 100)}% mapped</span>}><Held g={g} /></Section>}
      <Section title="Contracts" aside={<span className="tag">{signed.length} of {CONTRACT.maxOpen} signed</span>}>
        {signed.map((c) => <ContractCard key={c.id} g={g} c={c} />)}{open.map((c) => <ContractCard key={c.id} g={g} c={c} />)}
        {f.contracts.length === 0 && <p className="status">{g.stats.firstSale ? `Nothing on offer. New terms are posted around day ${f.nextOffers + 1}.` : 'Nobody signs with a railroad that has not sold a ton. Get the first shipment in.'}</p>}
      </Section>
      {war && <Section title="Rival companies">{f.rivals.map((r) => <RivalCard key={r.id} g={g} r={r} />)}</Section>}
      <Section title="Towns">
        {known.map((t) => <TownCard key={t.id} g={g} t={t} />)}
        {known.length < f.towns.length && <p className="status">{known.length ? `${f.towns.length - known.length} more ${f.towns.length - known.length === 1 ? 'town lies' : 'towns lie'}` : 'There are towns'} somewhere past the edge of the map. Send a scout.</p>}
      </Section>
      <Section title="Dispatches"><ul className="log">{g.notes.slice(-14).reverse().map((n) => <li key={n.id} className={n.kind}><em>Day {n.day + 1}</em>{n.text}</li>)}</ul></Section>
    </>
  );
}

/** The panel for a thing on the frontier that has been picked on the map. */
export function FrontierCard({ g, kind, id }: { g: GameState; kind: 'post' | 'town' | 'hideout' | 'seat' | 'rmine' | 'foe'; id: number }) {
  const ui = useUI();
  const [sure, setSure] = useState(false);
  useEffect(() => setSure(false), [kind, id]);
  const f = g.frontier;
  const raid = () => { const all = mine(g).filter((u) => isFighter(u.kind)); if (all.length) ui.muster(all.map((u) => u.id)); else ui.toast('info', 'There are no fighters on the payroll.'); };
  const Raid = f.mode === 'war' ? <Btn kind="primary" onClick={raid}>Call the fighters</Btn> : null;
  if (kind === 'town') { const t = f.towns.find((q) => q.id === id); return t ? <Section title="Town"><TownCard g={g} t={t} /></Section> : null; }
  if (kind === 'post') {
    const p = f.posts.find((q) => q.id === id); if (!p) return null;
    const d = POSTS[p.kind], own = p.faction === PLAYER;
    return (
      <Section title={p.name} aside={<span className="tag sided" style={side(p.faction)}>{own ? d.name : rivalDef(p.faction).short}</span>}>
        <p className="status">{p.built < 1 ? 'Going up. A work gang beside it doubles the pace.' : d.blurb}</p>
        {p.built < 1 ? <Health label="Built" hp={p.built} max={1} /> : <Health hp={p.hp} max={p.max} />}
        <Row k="Watches" v={`${Math.round(d.sight)} cells around`} />{d.range > 0 && <Row k="Rifles reach" v={`${d.range.toFixed(0)} cells`} />}
        {own ? <><Row k="Upkeep" v={`${fmtMoney(d.upkeep)}/day`} /><Btn kind="danger" onClick={() => { if (!sure) return setSure(true); ui.run({ type: 'abandonPost', id: p.id }); ui.set({ selection: null, panelOpen: false }); }}>{sure ? 'Pull it down for good?' : 'Pull it down'}</Btn></> : Raid}
      </Section>
    );
  }
  if (kind === 'hideout') {
    const h = f.hideouts.find((q) => q.id === id); if (!h) return null;
    return (
      <Section title={`The ${h.name}`} aside={<span className="tag sided" style={side(OUTLAW)}>{h.dead ? 'Burned out' : 'Hideout'}</span>}>
        <p className="status">{h.dead ? 'Ashes and tin cups. They will not be back.' : 'They rob trains out of here, and will go on doing it until the place is burned down.'}</p>
        {!h.dead && <><Health hp={h.hp} max={h.max} /><Row k="Bounty" v={fmtMoney(h.bounty)} tone="good" /><Row k="Stolen money inside" v={h.loot > 0 ? fmtMoney(h.loot) : 'None'} /><p className="hint">Four marshals and a powder crew can do it. Go in together.</p>{Raid}</>}
      </Section>
    );
  }
  if (kind === 'seat') {
    const r = f.rivals.find((q) => q.id === id); if (!r) return null; const d = rivalDef(id);
    return <><Section title={d.seat} aside={<span className="tag sided" style={side(id)}>Seat of {d.short}</span>}><p className="status">{d.baron} runs {d.company} from behind this palisade. Burn it and the company is finished.</p>{canSee(g, r.x, r.z) ? <Health hp={r.hp} max={r.max} /> : <p className="hint">Nobody is close enough to see what state it is in.</p>}<p className="hint">Riders pour out of the gate when it is attacked. Bring powder crews, and enough rifles to cover them.</p>{Raid}</Section><Section title="The company"><RivalCard g={g} r={r} /></Section></>;
  }
  if (kind === 'rmine') {
    const r = f.rivals.find((q) => q.mines.some((m) => m.id === id)), m = r?.mines.find((q) => q.id === id); if (!r || !m) return null;
    const dep = g.deposits.find((q) => q.id === m.dep);
    return <Section title={dep?.name ?? 'Mine'} aside={<span className="tag sided" style={side(r.id)}>{rivalDef(r.id).short} mine</span>}><p className="status">Their claim, their ore. If the works burn, the claim is open to whoever files first.</p>{canSee(g, m.x, m.z) && <Health hp={m.hp} max={m.max} />}{Raid}</Section>;
  }
  const u = f.units.find((q) => q.id === id);
  if (!u || !canSee(g, u.x, u.z)) return <Section title="Rider"><p className="status">Gone from sight.</p></Section>;
  return <Section title={u.name} aside={<span className="tag sided" style={side(u.faction)}>{u.faction === OUTLAW ? 'Outlaw' : rivalDef(u.faction).short}</span>}><p className="status">{UNITS[u.kind].blurb}</p><Health hp={u.hp} max={u.max} label="Strength" />{u.loot > 0 && <Row k="Carrying" v={fmtMoney(u.loot)} tone="good" />}{Raid}</Section>;
}

// ───────────────────────────── on the map screen ─────────────────────────────
/** Who holds how much, always in view. Opens the Valley papers. */
export function ControlBar() {
  const g = useUI((s) => s.game)!;
  const setTool = useUI((s) => s.setTool), tool = useUI((s) => s.tool);
  useUI((s) => s.rev);
  if (g.frontier.mode !== 'war') return null;
  const rows = standings(g), lead = rows.find((r) => r.held > 0);
  const label = lead ? `${lead.id === PLAYER ? 'Charter' : `${surname(lead.id)}: charter`} in ${CHARTER.days - lead.held} days` : null;
  return (
    <button type="button" className={`control ${tool === 'valley' ? 'on' : ''} ${lead ? 'close' : ''}`} onClick={() => setTool('valley')} aria-label={`The valley: ${rows.map((r) => `${companyName(r.id)} ${Math.round(r.pct)}%`).join(', ')}`} title="Who holds the valley">
      <span className="names">{rows.map((r) => <span key={r.id} style={side(r.id)}><i />{r.id === PLAYER ? 'You' : surname(r.id)} <b>{Math.round(r.pct)}%</b></span>)}{label && <em>{label}</em>}</span>
      <span className="segs">{rows.map((r) => <s key={r.id}><b style={{ ...side(r.id), width: `${Math.min(100, r.pct)}%` }} /></s>)}<u style={{ left: `${CHARTER.threshold}%` }} /></span>
    </button>
  );
}

export function Telegram() {
  const wires = useUI((s) => s.wires);
  const w = wires[0];
  const drop = (id: number) => useUI.setState((s) => ({ wires: s.wires.filter((q) => q.id !== id) }));
  useEffect(() => { if (!w) return; const t = setTimeout(() => drop(w.id), 16000); return () => clearTimeout(t); }, [w?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!w) return null;
  const d = rivalDef(w.from);
  return (
    <button type="button" className="telegram" key={w.id} onClick={() => drop(w.id)} aria-label={`Telegram from ${d.baron}. ${w.text}. Dismiss.`}>
      <span className="wh"><b>Western Telegraph</b><em>{dateLabel(w.day)}</em></span>
      <span className="wt">{w.text}</span><span className="wf"><i style={side(w.from)} />{d.baron}, {d.company}</span>
    </button>
  );
}

const ENDS: Record<string, [string, string]> = {
  charter: ['The charter is signed', 'The governor has given the valley to the railroad that already ran it.'],
  buyout: ['Bought and paid for', 'Nobody fired a shot at the shareholders. Every rival company is a line in your books.'],
  conquest: ['The last railroad standing', 'Their seats are ash. What track they laid carries your trains now.'],
  razed: ['Prosperity has burned', 'The terminal is gone, and the company with it.'],
};
export function Outcome() {
  const ui = useUI();
  const g = ui.game!, o = g.frontier.outcome;
  if (!o || o.seen) return null;
  const f = g.frontier, [title, text] = o.won || o.how === 'razed' ? ENDS[o.how] : [`The valley is ${surname(o.by)}'s`, `${rivalDef(o.by).baron} held most of the valley for thirty days, and the governor signed.`];
  const t = f.tally;
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
      <div className="sheet outcome">
        <p className="over">{o.won ? 'Victory' : 'Defeat'} · Day {o.day + 1} · {DIFFICULTY[f.difficulty].name}</p>
        <h2>{title}</h2><p>{text}</p>
        <WorthChart g={g} />
        <div className="tallies">{([['Shipments sold', g.stats.shipmentsSold], ['Contracts kept', t.contracts], ['Gangs broken', t.gangs], ['Enemies felled', t.felled], ['Riders lost', t.fallen], ['Lost to robbers', fmtMoney(t.robbed)]] as const).map(([k, v]) => <div key={k}><b>{v}</b><span>{k}</span></div>)}</div>
        <div className="btnrow">
          {o.how !== 'razed' && <Btn kind={o.won ? 'primary' : undefined} onClick={() => { ui.run({ type: 'readOutcome' }, true); ui.set({ speed: 1 }); }}>{o.won ? 'Keep the trains running' : 'Play on regardless'}</Btn>}
          <Btn kind={o.won ? undefined : 'primary'} onClick={() => ui.startNew({ mode: f.mode, difficulty: f.difficulty }, g.seed)}>Start this venture again</Btn>
          <Btn kind="ghost" onClick={() => { void ui.save().then(() => ui.probeSave()); ui.set({ screen: 'title' }); }}>Back to title</Btn>
        </div>
      </div>
    </div>
  );
}

/** What each company was worth over the venture. Lines are named where they end; the pointer reads any day. */
function WorthChart({ g }: { g: GameState }) {
  const [at, setAt] = useState<number | null>(null);
  const box = useRef<SVGSVGElement>(null);
  const f = g.frontier, phone = usePhone(), W = phone ? 330 : 560, H = phone ? 200 : 190, L = 48, R = phone ? 62 : 104, T = 12, B = 24;
  const data = useMemo(() => {
    const last = { day: g.day, worth: [playerWorth(g), ...f.rivals.map((r) => (r.fallen ? 0 : worthOf(r)))] };
    const pts = [...f.history.filter((h) => h.day < g.day), last];
    const names = ['You', ...f.rivals.map((r) => surname(r.id))], ids = [PLAYER, ...f.rivals.map((r) => r.id)];
    const hi = Math.max(1000, ...pts.flatMap((p) => p.worth)), lo = Math.min(0, ...pts.flatMap((p) => p.worth));
    const step = [5000, 10000, 20000, 25000, 50000, 100000, 200000, 250000, 500000, 1e6, 2e6, 5e6].find((v) => (hi - lo) / v <= 4) ?? 1e7;
    return { pts, names, ids, top: Math.ceil(hi / step) * step, low: Math.floor(lo / step) * step, step };
  }, [g, f]);
  const { pts, names, ids, top, low, step } = data;
  if (pts.length < 2) return null;
  const d0 = pts[0].day, d1 = pts[pts.length - 1].day || 1;
  const X = (d: number) => L + ((d - d0) / Math.max(1, d1 - d0)) * (W - L - R), Y = (v: number) => T + (1 - (v - low) / (top - low)) * (H - T - B);
  const ticks: number[] = []; for (let v = low; v <= top + 1; v += step) ticks.push(v);
  // a company that fell has no worth to draw after that
  const runs = ids.map((_, i) => { const end = i === 0 ? pts.length : pts.findIndex((p, k) => k > 0 && p.worth[i] <= 0); return pts.slice(0, end < 0 ? pts.length : end); });
  const ends = runs.map((r, i) => ({ i, x: X(r[r.length - 1].day), y: Y(r[r.length - 1].worth[i]) })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 15) ends[k].y = ends[k - 1].y + 15;
  const short = (v: number) => (v === 0 ? '$0' : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1000)}k`);
  const cur = at == null ? null : pts[at];
  const move = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * W; let b = 0; pts.forEach((p, i) => { if (Math.abs(X(p.day) - x) < Math.abs(X(pts[b].day) - x)) b = i; }); setAt(b); };
  return (
    <figure className="worth">
      <figcaption>Company worth{cur ? <>, day {cur.day + 1}: {names.map((n, i) => <span key={n} style={side(ids[i])}><i />{n} <b>{cur.worth[i] > 0 || i === 0 ? fmtMoney(cur.worth[i]) : 'gone'}</b></span>)}</> : ', day by day'}</figcaption>
      <svg ref={box} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Worth at the end: ${names.map((n, i) => `${n} ${fmtMoney(pts[pts.length - 1].worth[i])}`).join(', ')}`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
        {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} className={v === 0 ? 'zero' : ''} /><text x={L - 8} y={Y(v) + 4} textAnchor="end">{short(v)}</text></g>)}
        <text x={L} y={H - 6}>Day {d0 + 1}</text><text x={W - R} y={H - 6} textAnchor="end">Day {d1 + 1}</text>
        {runs.map((r, i) => <path key={ids[i]} d={r.map((p, k) => `${k ? 'L' : 'M'}${X(p.day).toFixed(1)} ${Y(p.worth[i]).toFixed(1)}`).join('')} style={{ stroke: sideCss(ids[i]) }} />)}
        {ends.map((e) => <g key={e.i}><circle cx={e.x} cy={Y(runs[e.i][runs[e.i].length - 1].worth[e.i])} r="4" style={{ fill: sideCss(ids[e.i]) }} /><text x={e.x + 10} y={e.y + 4} className="name">{names[e.i]}</text></g>)}
        {cur && <g><line x1={X(cur.day)} x2={X(cur.day)} y1={T} y2={H - B} className="hair" />{ids.map((id, i) => (cur.worth[i] > 0 || i === 0) && <circle key={id} cx={X(cur.day)} cy={Y(cur.worth[i])} r="4.5" style={{ fill: sideCss(id) }} />)}</g>}
      </svg>
    </figure>
  );
}

// ───────────────────────────── a new venture ─────────────────────────────
export function Setup({ onClose }: { onClose: () => void }) {
  const ui = useUI();
  const [war, setWar] = useState(true);
  const [dif, setDif] = useState<Difficulty>(1);
  const [seed, setSeed] = useState<number>(WORLD.defaultSeed);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { first.current?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const d = DIFFICULTY[dif];
  return (
    <div className="modal setup" role="dialog" aria-modal="true" aria-label="New venture">
      <div className="sheet">
        <header><h2>New venture</h2><button type="button" className="x" onClick={onClose} aria-label="Close">×</button></header>
        <div className="modes" role="radiogroup" aria-label="Kind of venture">
          <button type="button" ref={first} role="radio" aria-checked={war} className={war ? 'on' : ''} onClick={() => setWar(true)}><Glyph of="guard" size={30} /><b>Railroad War</b><span>Barons, outlaws and four towns to win. Build the line, then keep it.</span></button>
          <button type="button" role="radio" aria-checked={!war} className={war ? '' : 'on'} onClick={() => setWar(false)}><Glyph of="valley" size={30} /><b>Free Build</b><span>The whole valley open and nobody shooting. Only the bank to worry about.</span></button>
        </div>
        {war && (
          <div className="diff">
            <div className="seg" role="radiogroup" aria-label="Difficulty">{([0, 1, 2] as Difficulty[]).map((k) => <button type="button" key={k} role="radio" aria-checked={dif === k} className={dif === k ? 'on' : ''} onClick={() => setDif(k)}>{DIFFICULTY[k].name}</button>)}</div>
            <p><b>{d.tag}.</b> {d.blurb}</p>
          </div>
        )}
        <div className="field seed"><span>Valley</span><output>{seed === WORLD.defaultSeed ? 'The Sawtooth' : `Survey no. ${seed}`}</output>
          <Btn kind="ghost" onClick={() => setSeed(1 + Math.floor(Math.random() * 9998))}>Another valley</Btn>
          {seed !== WORLD.defaultSeed && <Btn kind="ghost" onClick={() => setSeed(WORLD.defaultSeed)}>The Sawtooth</Btn>}
        </div>
        <div className="btnrow"><Btn kind="primary" onClick={() => { void audio.unlock(); audio.whistle(0.14); ui.startNew({ mode: war ? 'war' : 'peace', difficulty: dif }, seed); }}>Open the books</Btn></div>
        {ui.saveInfo && <p className="hint">This takes the place of the venture saved at day {ui.saveInfo.day + 1}.</p>}
      </div>
    </div>
  );
}
