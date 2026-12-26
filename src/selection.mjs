// Règles de la Sélection, partagées par la page et par le suivi des résultats.
import { choisir, probabilite, avantage, coteMini } from './modele.mjs';
// Très sûr (.92) : environ 6 % d'échec au test sur 830 matchs, mais des cotes trop petites pour gagner de l'argent à la longue
export const SUR = .92, NIVEAUX = [SUR, .7, .6, .5], FIGE = 24 * 36e5, MAX = s => s === 'foot' ? 4 : 2;
// Fiabilité d'un type de pari dans la compétition du match
export const qualite = (R, m, k, v) => R.equipes[m.pf ?? m.sport]?.[k]?.vues[v];
// Disjoncteur : type de pari qui échoue trop souvent en ce moment
export const arrete = (J, m, k) => !!J?.stop?.includes(`${m.pf ?? m.sport}.${k.split('.')[0]}`);
// Mise prudente, en % du budget : le quart de la mise « optimale », entre 0,5 et 2 %
export function mise(p, cote, inverse) { if (!(cote > 1)) return .5; const a = avantage(p, cote, inverse); return Math.min(2, Math.max(.5, Math.floor(a.ev / (cote - 1) * 25 * 2) / 2)); }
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
    if (!x.startsWith(k + '|' + v + '|')) continue; const [, , sens, l] = x.split('|'), p = probabilite(mu, phi, sens, +l); if (p < sl || p > mx) continue;
    const { ev, p: pm } = avantage(p, o[b][x], o[b][`${k}|${v}|${sens === '+' ? '-' : '+'}|${l}`]); if (sl > .9 && (pm < .9 || o[b][x] < 1.03)) continue; // très sûr : le site de paris doit être d'accord
    if (!best || ev > best.ev) best = { sens, ligne: +l, p, ev };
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
export function candidats(matchs, R, C, seuil, J) {
  const L = [], vus = {}, sur = seuil > .9;
  for (const m of matchs) {
    const c = [], cm = C?.[m.id];
    for (const [k, v, mu, phi] of m.mk) {
      const [s, per] = k.split('.'), r = qualite(R, m, k, v); if (!r || per !== 'M' || fiab(r) === 'Faible' || arrete(J, m, k)) continue;
      const bon = x => solide(m, k, v, x) && (sur || !malPaye(cm, k, v, x)), o = cotee(cm, k, v, mu, phi, seuil, Math.min(.985, seuil + .12));
      if (o && (sur || o.ev >= 0) && o.ev <= .12 && bon(o)) { c.push({ m, k, v, s, per, c: o, note: 1 + o.ev }); continue; }
      if (fiab(r) !== 'Forte' || s === 'francs') continue; // coups francs : compte calculé, conseillé seulement s'il est coté
      const x = choisir(mu, phi, seuil); if (x && x.p < seuil + .1 && bon(x)) c.push({ m, k, v, s, per, c: x, note: r.gain - .03 * (vus[m.sport + s] ?? 0) });
    }
    c.sort((a, b) => b.note - a.note); if (c[0]) { vus[m.sport + c[0].s] = (vus[m.sport + c[0].s] ?? 0) + 1; L.push(c[0]); }
  }
  return L.sort((a, b) => b.note - a.note);
}
