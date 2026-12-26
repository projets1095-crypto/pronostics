// Suivi des paris conseillés : figés avant le match, puis notés gagnés ou perdus avec le vrai résultat.
import fs from 'node:fs';
import { candidats, cotesDe, SITES, NIVEAUX, FIGE, MAX } from './selection.mjs';
import { charger } from './reglage.mjs';
const DATA = new URL('../data/', import.meta.url);
const lire = (f, d) => { try { return JSON.parse(fs.readFileSync(new URL(f, DATA), 'utf8')) ?? d; } catch { return d; } };
const jour = d => new Date(d).toISOString().slice(0, 10), GARDE = 600;
export function suivre() {
  const P = lire('pronostics.json'), R = lire('reglage.json'), C = lire('cotes.json', {}), J = lire('journal.json', { ouverts: {}, matchs: 0, tr: {} });
  if (!P || !R) return; J.paris ??= []; J.bilan ??= {};
  const t = +new Date(P.date), meilleure = (id, k, v, c) => { const l = cotesDe(C[id], k, v, c).map(x => x[0] || 0), b = Math.max(...l); return b > 1 ? [b, SITES[l.indexOf(b)][1]] : [null, null]; };
  // 1. Figer
  const proches = P.matchs.filter(m => { const x = new Date(m.d); return x > Date.now() && x > t && x - t <= FIGE; });
  for (const n of NIVEAUX) {
    const deja = J.paris.filter(x => x.n === n), nb = {}; for (const x of deja) { const g = jour(x.d) + x.sp; nb[g] = (nb[g] ?? 0) + 1; }
    for (const x of candidats(proches.filter(m => !deja.some(y => y.id === m.id)), R, C, n, J)) {
      const g = jour(x.m.d) + x.m.sport; if ((nb[g] ?? 0) >= MAX(x.m.sport)) continue; nb[g] = (nb[g] ?? 0) + 1;
      const [co, si] = meilleure(x.m.id, x.k, x.v, x.c);
      J.paris.push({ id: x.m.id, n, d: x.m.d, sp: x.m.sport, li: x.m.ligue, h: x.m.h.n, a: x.m.a.n, k: x.k, v: x.v, s: x.c.sens, l: x.c.ligne, p: +x.c.p.toFixed(3), ...(x.c.cor && { cor: 1 }), co, si });
    }
  }
  // 2. Noter
  const joues = new Map(charger().flatMap(L => L.db.joues.map(m => [m.id, m])));
  for (const x of J.paris) {
    if (x.r !== undefined) continue;
    const m = joues.get(x.id);
    if (!m) { if (!x.co && new Date(x.d) > Date.now()) [x.co, x.si] = meilleure(x.id, x.k, x.v, { sens: x.s, ligne: x.l }); if (Date.now() - new Date(x.d) > 4 * 864e5) x.r = null; continue; }
    const S = m.S[x.k]; if (!S) { x.r = null; continue; } // match reporté ou statistique absente : annulé, pas compté
    x.x = x.v === 'T' ? S[0] + S[1] : S[x.v === 'H' ? 0 : 1]; x.r = (x.s === '+') === (x.x > x.l) ? 1 : 0;
    const f = m.S[x.sp === 'basket' ? 'points.M' : 'buts.M']; if (f) x.f = f.join('-');
    // [paris, réussite annoncée, gagnés, variance, paris avec cote, gain pour 1 misé]
    const b = J.bilan[x.n] ??= [0, 0, 0, 0, 0, 0]; b[0]++; b[1] += x.p; b[2] += x.r; b[3] += x.p * (1 - x.p); if (x.co) { b[4]++; b[5] += x.r ? x.co - 1 : -1; }
  }
  J.paris.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
  const finis = J.paris.filter(x => x.r !== undefined).length; let trop = finis - GARDE; if (trop > 0) J.paris = J.paris.filter(x => x.r === undefined || trop-- <= 0);
  const tmp = new URL('journal.json.tmp', DATA); fs.writeFileSync(tmp, JSON.stringify(J)); fs.renameSync(tmp, new URL('journal.json', DATA));
  console.log('Suivi :', J.paris.length, 'paris,', J.paris.filter(x => x.r === undefined).length, 'en attente');
}
