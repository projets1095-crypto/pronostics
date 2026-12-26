// Règles de la Sélection, partagées par la page et par le suivi des résultats.
import { choisir, probabilite, avantage, coteMini } from './modele.mjs';
export const NIVEAUX = [.7, .6, .5], FIGE = 24 * 36e5, MAX = s => s === 'foot' ? 5 : 3;
export const fiab = q => !q.stable ? 'Faible' : q.gain >= .04 && q.ecart <= .04 ? 'Forte' : q.gain >= .01 && q.ecart <= .05 ? 'Moyenne' : 'Faible';
// o : cotes du match, { '1xbet': {...}, melbet: {...} }
export const cotesDe = (o, k, v, c) => { const a = `${k}|${v}|${c.sens}|${c.ligne}`, z = `${k}|${v}|${c.sens === '+' ? '-' : '+'}|${c.ligne}`; return ['1xbet', 'melbet'].map(b => [o?.[b]?.[a], o?.[b]?.[z]]); };
// Parmi les lignes réellement cotées, la plus avantageuse au niveau demandé
export function cotee(o, k, v, mu, phi, sl, mx = .93) {
  let best = null;
  for (const b in o ?? {}) for (const x in o[b]) {
    if (!x.startsWith(k + '|' + v + '|')) continue; const [, , sens, l] = x.split('|'), p = probabilite(mu, phi, sens, +l); if (p < sl || p > mx) continue;
    const ev = avantage(p, o[b][x], o[b][`${k}|${v}|${sens === '+' ? '-' : '+'}|${l}`]).ev; if (!best || ev > best.ev) best = { sens, ligne: +l, p, ev };
  }
  return best;
}
// Anti-surprise : chances du pari si les deux équipes jouent à un niveau moyen (favori relâché, petite équipe qui se dépasse).
// Au test, les paris qui tombent sous 50 % dans ce cas résistent moins bien quand le favori ne gagne pas. Non mesuré pour les joueurs.
export const surprise = (m, k, v, c) => { const t = m.mk.find(x => x[0] === k && x[1] === v); return t?.[4] ? probabilite(t[4], t[3], c.sens, c.ligne) : null; };
export const solide = (m, k, v, c) => (surprise(m, k, v, c) ?? 1) >= .5;
// Cote connue mais trop basse pour le risque : on ne propose pas ce pari
export const malPaye = (o, k, v, c) => { const l = cotesDe(o, k, v, c).filter(x => x[0] > 1); return l.length > 0 && l.every(x => x[0] < coteMini(c.p) || avantage(c.p, ...x).ev < 0); };
// Un pari par match : sur match entier, coté à un prix juste de préférence, sinon le type le plus fiable au test, sans répéter toujours le même
export function candidats(matchs, R, C, seuil) {
  const L = [], vus = {};
  for (const m of matchs) {
    const c = [], cm = C?.[m.id];
    for (const [k, v, mu, phi] of m.mk) {
      const [s, per] = k.split('.'), r = R.equipes[m.sport][k].vues[v]; if (per !== 'M' || fiab(r) === 'Faible') continue;
      const bon = x => solide(m, k, v, x) && !malPaye(cm, k, v, x), o = cotee(cm, k, v, mu, phi, seuil, seuil + .12);
      if (o && o.ev >= 0 && o.ev <= .12 && bon(o)) { c.push({ m, k, v, s, per, c: o, note: 1 + o.ev }); continue; }
      if (fiab(r) !== 'Forte' || s === 'francs') continue; // coups francs : compte calculé, conseillé seulement s'il est coté
      const x = choisir(mu, phi, seuil); if (x && x.p < seuil + .1 && bon(x)) c.push({ m, k, v, s, per, c: x, note: r.gain - .03 * (vus[m.sport + s] ?? 0) });
    }
    c.sort((a, b) => b.note - a.note); if (c[0]) { vus[m.sport + c[0].s] = (vus[m.sport + c[0].s] ?? 0) + 1; L.push(c[0]); }
  }
  return L.sort((a, b) => b.note - a.note);
}
