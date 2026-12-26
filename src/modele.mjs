// Moteur statistique : force d'attaque / de défense de chaque équipe sur ses 20 derniers matchs,
// corrigée de l'adversaire, pondérée par la forme récente, puis loi de probabilité ajustée sur les écarts réels.
export const FENETRE = 20;

// ---------- Lois de probabilité ----------
const G = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
export function lgamma(x) {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
  x -= 1; let a = 0.99999999999980993; const t = x + 7.5;
  for (let i = 0; i < 8; i++) a += G[i] / (x + i + 1);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
// Loi de moyenne mu et de variance phi*mu : binomiale négative (phi>1), Poisson (phi~1), binomiale (phi<1)
export function loi(mu, phi) {
  mu = Math.max(mu, 0.01);
  const max = Math.ceil(mu + 9 * Math.sqrt(mu * Math.max(phi, 1)) + 8), p = new Float64Array(max + 1);
  let s = 0;
  for (let k = 0; k <= max; k++) {
    let l;
    if (phi > 1.02) { const r = mu / (phi - 1); l = lgamma(k + r) - lgamma(r) - lgamma(k + 1) + r * Math.log(1 / phi) + k * Math.log(1 - 1 / phi); }
    else if (phi < 0.98) { const q = 1 - phi, n = mu / q; l = k > n ? -Infinity : lgamma(n + 1) - lgamma(k + 1) - lgamma(n - k + 1) + k * Math.log(q) + (n - k) * Math.log(1 - q); }
    else l = k * Math.log(mu) - mu - lgamma(k + 1);
    p[k] = Math.exp(l); s += p[k];
  }
  for (let k = 0; k <= max; k++) p[k] /= s;
  return p;
}
export function plusDe(p, ligne) { let s = 0; for (let k = Math.floor(ligne) + 1; k < p.length; k++) s += p[k]; return Math.min(1, s); }

// ---------- Équipes ----------
// Index d'une ligue pour une statistique : matchs joués, dans l'ordre, qui possèdent cette statistique
export function serie(joues, cle) {
  return joues.filter(m => m.S[cle]).map(m => ({ m, d: m.d, h: m.h.id, a: m.a.id, x: m.S[cle] }));
}
export class Etat {
  constructor(K, demiVie, coachs = {}) { this.K = K; this.dv = demiVie; this.eq = new Map(); this.L = []; this.coachs = coachs; }
  ajouter(e) {
    this.L.push(e.x); if (this.L.length > 400) this.L.shift();
    for (const [id, opp, i] of [[e.h, e.a, 0], [e.a, e.h, 1]]) {
      const l = this.eq.get(id) ?? []; l.unshift({ opp, i, pour: e.x[i], contre: e.x[1 - i], d: e.d });
      if (l.length > FENETRE) l.pop(); this.eq.set(id, l);
    }
    this.R = null;
  }
  calculer() {
    const n = this.L.length, mu = [0, 1].map(i => Math.max(0.02, this.L.reduce((s, x) => s + x[i], 0) / n));
    let att = new Map(), def = new Map();
    for (let passe = 0; passe < 3; passe++) {
      const A = new Map(), D = new Map();
      for (const [id, l] of this.eq) {
        const mm = (mu[0] + mu[1]) / 2; let pa = this.K * mm, qa = pa, pd = pa, qd = pa;
        l.forEach((g, j) => {
          let w = 0.5 ** (j / this.dv); if (this.coachs[id] && g.d < this.coachs[id]) w *= 0.5;
          pa += w * g.pour; qa += w * mu[g.i] * (def.get(g.opp) ?? 1);
          pd += w * g.contre; qd += w * mu[1 - g.i] * (att.get(g.opp) ?? 1);
        });
        A.set(id, pa / qa); D.set(id, pd / qd);
      }
      att = A; def = D;
    }
    this.R = { mu, att, def };
  }
  prevoir(h, a) {
    if (!this.R) this.calculer();
    const { mu, att, def } = this.R, f = (m, k) => m.get(k) ?? 1;
    return [mu[0] * f(att, h) * f(def, a), mu[1] * f(att, a) * f(def, h)];
  }
  n(id) { return this.eq.get(id)?.length ?? 0; }
}

// ---------- Joueurs ----------
// hist : dernières valeurs d'un joueur (la plus récente en premier) ; moyenne ramenée vers celle de son poste
export function moyenneJoueur(hist, moyPoste, K, demiVie) {
  let p = K * moyPoste, q = K;
  for (let j = 0; j < hist.length && j < FENETRE; j++) { const w = 0.5 ** (j / demiVie); p += w * hist[j]; q += w; }
  return p / q;
}
export const groupe = (sport, pos) => sport === 'foot'
  ? (/^G/.test(pos) ? 'G' : /^(CD|LB|RB|D|LWB|RWB|SW)/.test(pos) ? 'D' : /^(F|CF|LF|RF|S|LW|RW)/.test(pos) ? 'A' : 'M')
  : sport === 'hockey' ? (/^(D|LD|RD)/i.test(pos) ? 'D' : 'A') : (/C/.test(pos) ? 'C' : /G/.test(pos) ? 'G' : 'F');

// ---------- Choix d'une ligne ----------
// Parmi toutes les lignes x,5 : celle dont la confiance est la plus proche au-dessus du seuil (donc la meilleure cote possible)
export function choisir(mu, phi, seuil, maxi = seuil > .9 ? .985 : .93) {
  const P = loi(mu, phi); let best = null, s = 0;
  for (let k = 0; k < P.length - 1; k++) {
    s += P[k]; const ligne = k + .5;
    for (const [sens, p] of [['-', s], ['+', 1 - s]])
      if (p >= seuil && p <= maxi && (!best || p < best.p)) best = { sens, ligne, p };
  }
  return best;
}
// Chance corrigée d'un pari coté. Test sur 2 121 matchs et leurs vraies cotes passées : le bookmaker estime mieux que nous.
// Avec 25 % de notre calcul et 75 % du sien (marge retirée), la réussite annoncée rejoint la réussite réelle
export const POIDS = .25;
export const chance = (p, cote, inverse) => POIDS * p + (1 - POIDS) * (inverse > 1 ? (1 / cote) / (1 / cote + 1 / inverse) : 1 / cote / 1.06);
export const avantage = (p, cote, inverse) => { const q = chance(p, cote, inverse); return { p: q, ev: q * cote - 1 }; };
// Cote à partir de laquelle le pari est payé au juste prix ; c.cor : chance déjà corrigée par une cote
export const coteMini = c => (c.cor ? 1 : (1 - (1 - POIDS) / 1.06) / POIDS) / c.p;
let der = []; // dernière loi calculée : les lignes d'une même statistique la réutilisent
export const probabilite = (mu, phi, sens, ligne) => { if (der[0] !== mu || der[1] !== phi) der = [mu, phi, loi(mu, phi)]; const o = plusDe(der[2], ligne); return sens === '+' ? o : 1 - o; };
