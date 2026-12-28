import { canAfford, earn, note, shortfall, spend } from '../economy';
import { fail, ok, type GameState, type Result } from '../types';
import { absorb } from './absorb';
import { RIVAL, SHARES, rivalDef } from './config';
import { rivalById } from './refs';
import type { Rival } from './types';

/** What the market thinks a rival company is worth today. */
export const worthOf = (r: Rival) => Math.round(RIVAL.goodwill + Math.max(0, r.cash) * 0.4 + r.mines.length * RIVAL.perMine
  + r.lines.reduce((a, l) => a + (l.done && !l.cut ? l.length : 0), 0) * RIVAL.perCell + Math.max(0, r.income) * RIVAL.incomeDays);

/** Percent of a rival's stock that has found its way onto the market so far. */
export const onMarket = (s: GameState) => Math.min(100, SHARES.floatFirst + SHARES.block * Math.floor(s.day / SHARES.floatEvery));
export const blockSize = (r: Rival) => (r.shares >= SHARES.control - SHARES.final ? SHARES.control - r.shares : SHARES.block);

export interface Quote { pct: number; price: number; why: string | null }
export function quote(s: GameState, r: Rival): Quote {
  const pct = blockSize(r);
  const price = Math.round((worthOf(r) * (pct / 100) * (1 + (SHARES.climb * r.shares) / 10)) / 50) * 50;
  let why: string | null = null;
  if (r.fallen) why = 'The company is no more.';
  else if (r.shares + pct > onMarket(s)) why = `No more stock is for sale until day ${(Math.ceil((r.shares + pct - SHARES.floatFirst) / SHARES.block) * SHARES.floatEvery)}.`;
  else if (!canAfford(s, price)) why = shortfall(s, price);
  return { pct, price, why };
}
export function buyShares(s: GameState, id: number): Result {
  const r = rivalById(s, id);
  if (!r) return fail('No such company.');
  const q = quote(s, r);
  if (q.why) return fail(q.why);
  spend(s, q.price, 'shares');
  r.shares += q.pct;
  if (r.shares >= SHARES.control) { absorb(s, r, 'bought'); return ok(); }
  r.anger = Math.min(6, r.anger + SHARES.angerPerBlock);
  note(s, 'good', `${q.pct}% of ${rivalDef(id).company} bought for $${q.price.toLocaleString('en-US')}. The company now holds ${r.shares}%.`);
  if (r.shares === 30) s.events.push({ type: 'wire', from: id, text: 'SOMEBODY IS BUYING MY PAPER STOP I KNOW WHO STOP COUNT YOUR TRAINS STOP' });
  return ok();
}
export const saleValue = (r: Rival) => Math.round((worthOf(r) * (Math.min(SHARES.block, r.shares) / 100) * SHARES.sellFactor) / 50) * 50;
export function sellShares(s: GameState, id: number): Result {
  const r = rivalById(s, id);
  if (!r || r.fallen || r.shares <= 0) return fail('The company holds no such stock.');
  const v = saleValue(r);
  r.shares -= Math.min(SHARES.block, r.shares);
  earn(s, v, 'asset_sale');
  note(s, 'info', `Stock in ${rivalDef(id).company} sold for $${v.toLocaleString('en-US')}.`);
  return ok();
}
/** A shareholder's cut of the rival's profits, paid each day. */
export function payDividends(s: GameState) {
  for (const r of s.frontier.rivals) if (!r.fallen && r.shares > 0 && r.income > 0) earn(s, r.income * (r.shares / 100) * 0.6, 'dividends');
}
