import type { GameState } from './types';
import { note } from './economy';

export type ObjectiveId = 'line' | 'railhead' | 'mine' | 'platform' | 'sale' | 'mill' | 'black' | 'improve' | 'strike' | 'scout' | 'guard' | 'gang' | 'town' | 'valley';
export interface Objective { id: ObjectiveId; title: string; why: string; how: string; done: (s: GameState) => boolean; progress?: (s: GameState) => string }

/** The guided path through the first mining-to-market loop. Each step is checked against real simulation state. */
export const OBJECTIVES: Objective[] = [
  { id: 'line', title: 'Sign for a line to the Eureka claim',
    why: 'Your gold is up in the Sawtooth, across the river. Nothing moves until there is a railroad to it.',
    how: 'Draw a railroad from Prosperity to the claim and sign the contract. The bank lends what your cash will not cover.',
    done: (s) => s.jobs.length > 0 || s.edges.length > 0 },
  { id: 'railhead', title: 'Bring the railhead to the claim',
    why: 'The gangs lay a hundred yards of track a day, and the contract is already paid.',
    how: 'Let the days run; the arrows at the top hurry them. If the line stops short of the claim, draw on from its end.',
    done: (s) => s.stats.reachedClaim,
    progress: (s) => (s.jobs.length ? `Railhead ${Math.round((s.jobs[0].progress / s.jobs[0].length) * 100)}% built` : '') },
  { id: 'mine', title: 'Open the Eureka mine',
    why: 'A claim is only a hole in a map until men are digging in it.',
    how: 'Build → Mine, then tap level ground on the claim, near the track. Grade the site first if it is too rough.',
    done: (s) => s.stats.minesBuilt > 0 },
  { id: 'platform', title: 'Build a loading platform',
    why: 'Ore has to get from the stockpile into the hoppers.',
    how: 'Build → Loading platform, then tap the track beside the mine.',
    done: (s) => s.stats.platformsBuilt > 0 },
  { id: 'sale', title: 'Sell the first shipment',
    why: 'Ore on a stockpile is a cost. Ore sold in the city is a business.',
    how: 'The Prospector runs the service on its own once a platform exists. Follow it from the Trains panel.',
    done: (s) => s.stats.firstSale },
  { id: 'mill', title: 'Raise a stamp mill',
    why: 'Eight tons of rock carry one ton of value. Crush it at the mine and haul only what pays.',
    how: 'Build → Stamp mill, then tap level ground beside the mine. The next train carries concentrate.',
    done: (s) => s.stats.firstConcSale },
  { id: 'black', title: 'Close a month in the black',
    why: 'Wages, coal, upkeep and interest are due every day. The line has to earn more than it eats.',
    how: 'Watch the month in Finance. Revenue must beat operating costs and interest.',
    done: (s) => s.stats.profitableMonth },
  { id: 'improve', title: 'Improve the works',
    why: 'Profit is for spending on what makes more of it.',
    how: 'Open Works and buy an improvement, or order rolling stock in Trains.',
    done: (s) => s.stats.upgrades > 0 },
  { id: 'strike', title: 'Find the second strike',
    why: 'The Eureka will not last for ever. There is talk of silver beyond the western ridge.',
    how: 'Survey → tap the rumoured ground to prospect it, file the claim, and decide whether the ridge is worth crossing.',
    done: (s) => s.stats.minesBuilt > 1 },
];

const peace = (id: ObjectiveId) => OBJECTIVES.find((o) => o.id === id)!;
/** In a war the same railroad has to be built, and then kept. */
export const WAR_OBJECTIVES: Objective[] = [
  peace('line'),
  { id: 'scout', title: 'Send the scout out',
    why: 'Most of the map is blank, and somebody else is already drawing on it.',
    how: 'Open Guard, pick the scout and point to the edge of the known country. Track and works only go on ground somebody has seen.',
    done: (s) => s.frontier.exploredShare >= 0.26,
    progress: (s) => `${Math.round(s.frontier.exploredShare * 100)}% of the valley mapped` },
  peace('railhead'), peace('mine'), peace('platform'), peace('sale'),
  { id: 'guard', title: 'Put the line under guard',
    why: 'Gold on a moving train is an invitation. The first gang will not be long.',
    how: 'Hire marshals until four fighters are on the payroll, or raise a blockhouse beside the line.',
    done: (s) => s.frontier.units.filter((u) => u.faction === 0 && u.kind !== 'gang' && u.kind !== 'scout').length >= 4 || s.frontier.posts.some((p) => p.faction === 0 && p.kind === 'blockhouse' && p.built >= 1),
    progress: (s) => `${s.frontier.units.filter((u) => u.faction === 0 && u.kind !== 'gang' && u.kind !== 'scout').length} of 4 fighters` },
  peace('mill'),
  { id: 'gang', title: 'Break a gang',
    why: 'Outlaws come back until they have nowhere to go back to. There is a bounty on every camp.',
    how: 'Find a hideout, bring four or more marshals and a powder crew, and burn it.',
    done: (s) => s.frontier.tally.gangs > 0 },
  { id: 'town', title: 'Carry a town',
    why: 'The governor counts towns before he signs anything. A town follows whoever brings its mail.',
    how: 'Run a line to a town, open a platform beside it and give it a train. Contracts earn goodwill too.',
    done: (s) => s.frontier.towns.some((t) => t.holder === 0) },
  { id: 'valley', title: 'Take the valley',
    why: 'There is room for one railroad here.',
    how: `Three ways to finish it: hold 60% of the valley for 30 days and take the charter, buy 51% of every rival, or burn their seats to the ground.`,
    done: (s) => !!s.frontier.outcome?.won,
    progress: (s) => `${Math.round(s.frontier.control[0] ?? 0)}% of the valley` },
];
export const objectivesFor = (s: GameState) => (s.frontier.mode === 'war' ? WAR_OBJECTIVES : OBJECTIVES);

export function tickObjectives(s: GameState) {
  const list = objectivesFor(s);
  while (s.objective < list.length && list[s.objective].done(s)) {
    note(s, 'good', `Done: ${list[s.objective].title}.`);
    s.events.push({ type: 'objective', index: s.objective });
    s.objective++;
  }
}
