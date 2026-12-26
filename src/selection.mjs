// Règles de la Sélection, partagées par la page et par le suivi des résultats.
import { choisir, probabilite, avantage, chance, loi, plusDe } from './modele.mjs';
// Très sûr (.92) : environ 6 % d'échec au test sur 830 matchs, mais des cotes trop petites pour gagner de l'argent à la longue
export const SUR = .92, NIVEAUX = [SUR, .7, .6, .5], FIGE = 24 * 36e5, MAX = s => s === 'foot' ? 4 : 2;
// Fiabilité d'un type de pari dans la compétition du match
export const qualite = (R, m, k, v) => R.equipes[m.pf ?? m.sport]?.[k]?.vues[v];
// Disjoncteur : type de pari qui échoue trop souvent en ce moment
export const arrete = (J, m, k) => !!J?.stop?.includes(`${m.pf ?? m.sport}.${k.split('.')[0]}`);
// Mise prudente, en % du budget : le quart de la mise « optimale », entre 0,5 et 2 %
export function mise(c, cote) { if (!(cote > 1) || !c.cor) return .5; return Math.min(2, Math.max(.5, Math.floor((c.p * cote - 1) / (cote - 1) * 25 * 2) / 2)); }
// Pause : le niveau gagne nettement moins souvent qu'annoncé
export const enPause = b => !!b && b[0] >= 30 && (b[2] - b[1]) / Math.sqrt(b[3]) < -2;
export const fiab = q => !q.stable ? 'Faible' : q.gain >= .04 && q.ecart <= .04 ? 'Forte' : q.gain >= .01 && q.ecart <= .05 ? 'Moyenne' : 'Faible';
// Sites de paris suivis : [nom chez OddsPapi, nom affiché]. betPawa : version Cameroun, le Bénin n'est pas fourni
export const SITES = [['1xbet', '1xBet'], ['melbet', 'Melbet'], ['betpawa.cm', 'betPawa']];
// o : cotes du match, { '1xbet': {...}, melbet: {...}, 'betpawa.cm': {...} }
export const cotesDe = (o, k, v, c) => { const a = `${k}|${v}|${c.sens}|${c.ligne}`, z = `${k}|${v}|${c.sens === '+' ? '-' : '+'}|${c.ligne}`; return SITES.map(([b]) => [o?.[b]?.[a], o?.[b]?.[z]]); };
// Parmi les lignes réellement cotées, la plus avantageuse au niveau demandé
export function cotee(o, k, v, mu, phi, sl, mx = sl > .9 ? .985 : .93) {
  let best = null;
  for (const b in o ?? {}) for (const x in o[b]) {
    if (!x.startsWith(k + '|' + v + '|')) continue; const [, , sens, l] = x.split('|'), { ev, p } = avantage(probabilite(mu, phi, sens, +l), o[b][x], o[b][`${k}|${v}|${sens === '+' ? '-' : '+'}|${l}`]); if (p < sl || p > mx || sl > .9 && o[b][x] < 1.03) continue;
    if (!best || ev > best.ev) best = { sens, ligne: +l, p, ev, cor: 1 };
  }
  return best;
}
// Pari choisi par notre calcul seul : si un site le cote, sa chance est corrigée avec la meilleure cote
export const corriger = (o, k, v, c) => { const b = c && !c.cor && cotesDe(o, k, v, c).filter(x => x[0] > 1).sort((x, y) => y[0] - x[0])[0]; return b ? { ...c, ...avantage(c.p, ...b), cor: 1 } : c; };
// Anti-surprise : chances du pari si les deux équipes jouent à un niveau moyen (favori relâché, petite équipe qui se dépasse).
// Au test, les paris qui tombent sous 50 % dans ce cas résistent moins bien quand le favori ne gagne pas. Non mesuré pour les joueurs.
export const surprise = (m, k, v, c) => { const t = m.mk.find(x => x[0] === k && x[1] === v); return t?.[4] ? probabilite(t[4], t[3], c.sens, c.ligne) : null; };
export const solide = (m, k, v, c) => (surprise(m, k, v, c) ?? 1) >= .5;
// Cote connue mais trop basse pour le risque : on ne propose pas ce pari
export const malPaye = (o, k, v, c) => { const x = corriger(o, k, v, c); return !!x.cor && x.ev < 0; };
// Un pari par match : sur match entier, coté à un prix juste de préférence, sinon le type le plus fiable au test, sans répéter toujours le même
export function candidats(matchs, R, C, seuil, J) {
  const L = [], vus = {}, sur = seuil > .9;
  for (const m of matchs) {
    const c = [], cm = C?.[m.id];
    for (const [k, v, mu, phi] of m.mk) {
      const [s, per] = k.split('.'), r = qualite(R, m, k, v); if (!r || per !== 'M' || fiab(r) === 'Faible' || arrete(J, m, k)) continue;
      const bon = x => solide(m, k, v, x) && (sur || !malPaye(cm, k, v, x)), o = cotee(cm, k, v, mu, phi, seuil, Math.min(.985, seuil + .12));
      if (o && (sur || o.ev >= 0) && o.ev <= .12 && bon(o)) { c.push({ m, k, v, s, per, c: o, note: 1 + o.ev }); continue; }
      if (fiab(r) !== 'Forte' || s === 'francs') continue; // coups francs : compte calculé, conseillé seulement s'il est coté
      const x = corriger(cm, k, v, choisir(mu, phi, seuil)); if (x && x.p >= seuil && x.p < seuil + .1 && bon(x)) c.push({ m, k, v, s, per, c: x, note: r.gain - .03 * (vus[m.sport + s] ?? 0) });
    }
    c.sort((a, b) => b.note - a.note); if (c[0]) { vus[m.sport + c[0].s] = (vus[m.sport + c[0].s] ?? 0) + 1; L.push(c[0]); }
  }
  return L.sort((a, b) => b.note - a.note);
}
// ---------- Combiné ----------
// Paris d'un match utilisables dans un combiné sur le site b, avec leur chance corrigée
export function jambes(m, R, C, b, J) {
  const o = C?.[m.id]?.[b], L = [], lois = {}; if (!o) return L;
  for (const x in o) {
    const [k, v, sens, l] = x.split('|'), co = o[x], inv = o[`${k}|${v}|${sens === '+' ? '-' : '+'}|${l}`]; if (!(co >= 1.1 && co <= 6 && inv > 1)) continue;
    const t = m.mk.find(y => y[0] === k && y[1] === v), q = t && qualite(R, m, k, v); if (!q || fiab(q) === 'Faible' || arrete(J, m, k)) continue;
    const P = lois[k + v] ??= loi(t[2], t[3]), u = plusDe(P, +l), p = chance(sens === '+' ? u : 1 - u, co, inv); if (p * co > 1.1) continue; // trop beau : cote sans doute périmée
    L.push({ m, k, v, c: { sens, ligne: +l }, co, p, lp: Math.log(p), lc: Math.log(co) });
  }
  return L;
}
// n paris de matchs différents, cote totale d'au moins « cible », avec la plus grande chance de tout gagner
export function combiner(parMatch, n, cible) {
  const M = parMatch.filter(l => l.length); if (M.length < n) return null; let a = 0, b = 8, best = null; const but = Math.log(cible) - 1e-9;
  for (let i = 0; i < 24; i++) {
    const w = i ? (a + b) / 2 : 8, s = x => x.lp + w * x.lc, L = M.map(l => l.reduce((y, x) => s(x) > s(y) ? x : y)).sort((x, y) => s(y) - s(x)).slice(0, n);
    const c = L.reduce((t, x) => t + x.lc, 0), p = L.reduce((t, x) => t + x.lp, 0);
    if (c >= but) { if (!best || p > best.lp) best = { L, p: Math.exp(p), lp: p, cote: Math.exp(c) }; if (i) b = w; } else if (i) a = w; else return null;
  }
  return best;
}
