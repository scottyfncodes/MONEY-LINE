import { useSyncExternalStore, type ReactNode } from 'react';
import { WORLD, fmtMoney } from '../sim/config';
import { MILES_PER_CELL } from '../sim/rail';
import { isPhone } from '../store';
import { GLYPH } from './glyphs';

/** True on a phone-sized screen, and kept true or false as the window changes. */
export function usePhone(): boolean {
  return useSyncExternalStore((cb) => { const m = matchMedia('(max-width: 820px), (max-height: 480px)'); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); }, isPhone, () => false);
}

export const tons = (v: number) => `${v >= 100 ? Math.round(v).toLocaleString('en-US') : v.toFixed(1)} t`;
export const miles = (cells: number) => `${(cells * MILES_PER_CELL).toFixed(2)} mi`;
export const feet = (levels: number) => `${Math.round(levels * WORLD.levelMeters * 3.281).toLocaleString('en-US')} ft`;

export function Row({ k, v, tone }: { k: string; v: ReactNode; tone?: 'good' | 'bad' | 'dim' }) {
  return <div className="row"><span className="k">{k}</span><span className={`v ${tone ?? ''}`}>{v}</span></div>;
}
export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return <section className="sec"><header><h3>{title}</h3>{aside}</header>{children}</section>;
}
export function Btn({ children, onClick, disabled, kind, title, label }: { children: ReactNode; onClick: () => void; disabled?: boolean; kind?: 'primary' | 'ghost' | 'danger'; title?: string; label?: string }) {
  return <button type="button" className={`btn ${kind ?? ''}`} onClick={onClick} disabled={disabled} title={title} aria-label={label}>{children}</button>;
}

export function Glyph({ of, size = 24 }: { of: keyof typeof GLYPH; size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={GLYPH[of]} /></svg>;
}
/** How whole something is, with the number beside the bar. */
export function Health({ hp, max, label = 'Condition' }: { hp: number; max: number; label?: string }) {
  const p = Math.max(0, Math.min(1, hp / max));
  return <div className="health"><span className="k">{label}</span><div className={`meter ${p < 0.35 ? 'low' : ''}`}><span style={{ width: `${p * 100}%` }} /></div><span className="v">{Math.round(p * 100)}%</span></div>;
}
export { fmtMoney };
