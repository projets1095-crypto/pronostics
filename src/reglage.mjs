// Règle les algorithmes sur les matchs les plus anciens, puis mesure leur fiabilité sur les plus récents
// (jamais vus pendant le réglage). Chaque prévision n'utilise que les matchs joués AVANT.
import fs from 'node:fs';
import { LIGUES } from './config.mjs';
import { Etat, serie, loi, plusDe, moyenneJoueur, groupe, FENETRE } from './modele.mjs';
const DATA = new URL('../data/', import.meta.url);
export const SPORTS = ['foot', 'basket', 'hockey'];
export const PROFILS = [['foot', 'foot'], ['basket', 'basket'], ['hockey', 'hockey'], ['euroligue', 'basket'], ['khl', 'hockey']];
// Pour une coupe : tous les matchs de football, championnats et coupes, dans l'ordre
export const tousFoot = ligues => ligues.filter(l => l.sport === 'foot').flatMap(l => l.db.joues.map(m => l.coupe ? Object.assign(m, { cp: 1 }) : m)).sort((a, b) => a.d < b.d ? -1 : 1);
// Cartons rouges des matchs enregistrés avant que la collecte ne les lise : id -> 0 (aucun), [match] ou [match, 1re, 2e]
const ROUGES = JSON.parse(fs.readFileSync(new URL('./rouges.json', import.meta.url), 'utf8'));
// Football : ajoute les cartons rouges et les coups francs (chaque faute ou hors-jeu de l'adversaire en donne un)
function completer(m) {
  if (!m.R && m.id in ROUGES) { const r = ROUGES[m.id], z = [0, 0]; m.R = r ? { M: r[0], ...(r[1] && { H1: r[1], H2: r[2] }) } : { M: z, H1: z, H2: z }; }
  for (const p of ['M', 'H1', 'H2']) {
    const f = m.S['fautes.' + p], h = m.S['horsjeu.' + p]; if (f && h) m.S['francs.' + p] = [f[1] + h[1], f[0] + h[0]];
    if (m.R?.[p]) m.S['rouges.' + p] = m.R[p];
  }
}
// Seulement les championnats entièrement téléchargés
export const charger = () => LIGUES.flatMap(L => { try { const db = JSON.parse(fs.readFileSync(new URL(L.id + '.json', DATA), 'utf8')); if (db.debut !== L.debut) return []; if (L.sport === 'foot') db.joues.forEach(completer); return [{ ...L, db }]; } catch { return []; } });

const KS = [3, 8, 20, 50], DV = [5, 12, 40];
// Journée sportive : décalée de 10 h pour qu'une soirée américaine reste une seule journée
const jour = d => new Date(new Date(d) - 10 * 36e5).toISOString().slice(0, 10);

// Prévisions "comme si on y était" pour une statistique
function rejouer(series, K, dv) {
  const out = [];
  for (const s of series) {
    const E = new Etat(K, dv);
    for (let i = 0; i < s.length;) {
      let j = i; while (j < s.length && jour(s[j].d) === jour(s[i].d)) j++;
      for (let k = i; k < j; k++) if (E.L.length >= 40 && E.n(s[k].h) >= 5 && E.n(s[k].a) >= 5) out.push({ e: s[k], p: E.prevoir(s[k].h, s[k].a), base: E.R.mu });
      for (let k = i; k < j; k++) E.ajouter(s[k]);
      i = j;
    }
  }
  return out.sort((a, b) => a.e.d < b.e.d ? -1 : 1);
}
// Surdispersion : variance réelle / moyenne prévue
const phiDe = l => l.reduce((s, [x, mu]) => s + (x - mu) ** 2 / Math.max(mu, .02), 0) / Math.max(1, l.length);
const vues = { T: [r => r.e.x[0] + r.e.x[1], p => p[0] + p[1]], H: [r => r.e.x[0], p => p[0]], A: [r => r.e.x[1], p => p[1]] };

// Mesure sur toutes les lignes x,5 utiles : tranches de confiance annoncées et réussite réelle
function mesurer(items, demi = true) {
  const tr = Array.from({ length: 9 }, () => [0, 0, 0]); let b = 0, b0 = 0, n = 0;
  for (const { x, mu, phi, mu0, phi0 } of items) {
    const P = loi(mu, phi), P0 = loi(mu0, phi0), sd = Math.sqrt(mu * phi), pas = Math.max(1, Math.round(sd / 3)), L = [];
    for (let l = Math.max(0, Math.floor(mu - 1.5 * sd)) + 0.5; l < mu + 1.5 * sd; l += pas) L.push(l);
    for (const l of L) {
      const p = plusDe(P, l), p0 = plusDe(P0, l), y = x > l ? 1 : 0, w = 1 / L.length;
      if (Math.max(p, p0) < .05 || Math.min(p, p0) > .95) continue;
      b += w * (p - y) ** 2; b0 += w * (p0 - y) ** 2; n += w;
      const f = Math.max(p, 1 - p), ok = (p >= .5) === !!y ? 1 : 0, t = tr[Math.min(8, Math.floor((f - .5) / .05))];
      t[0] += w; t[1] += w * f; t[2] += w * ok;
    }
  }
  return { n: items.length, gain: n ? 1 - b / b0 : 0, tr, stable: !demi || [0, 1].every(i => mesurer(items.slice(...(i ? [items.length >> 1] : [0, items.length >> 1])), false).gain > 0) };
}
const ecart = tr => { const n = tr.reduce((s, t) => s + t[0], 0); return n ? tr.reduce((s, t) => s + Math.abs(t[1] - t[2]), 0) / n : 1; };
// Réussite réelle des choix annoncés à au moins 60 %
const reussite = tr => { const t = tr.slice(2).reduce((a, x) => [a[0] + x[0], a[1] + x[1], a[2] + x[2]], [0, 0, 0]); return { annonce: t[1] / t[0], reel: t[2] / t[0] }; };

// Poids des absents (basket, hockey) : part habituelle de la statistique d'équipe qui manque
export function habitues(hist, equipe, n = 10) { // hist : derniers matchs de l'équipe, récents d'abord
  const M = new Map(), l = hist.slice(0, n);
  for (const m of l) for (const j of m.pl) if ((m.h.id === equipe ? 0 : 1) === j[2]) { const o = M.get(j[0]) ?? { id: j[0], n: j[1], c: 0, min: 0 }; o.c++; o.min += j[5]; M.set(j[0], o); }
  return { total: l.length, l: [...M.values()].filter(o => o.c >= l.length * .5).map(o => ({ ...o, min: o.min / o.c, part: o.c / l.length })) };
}
export const manque = (H, absent, minJeu) => H.l.filter(o => absent(o)).reduce((s, o) => s + o.min * o.part, 0) / minJeu;

function absences(ligue) {
  const minJeu = ligue.sport === 'basket' ? 240 : 300, hist = new Map(), out = new Map();
  for (const m of ligue.db.joues) {
    out.set(m.id, [m.h.id, m.a.id].map((t, i) => {
      const l = hist.get(t) ?? []; if (l.length < 5) return 0;
      const la = new Set(m.pl.filter(j => j[2] === i).map(j => j[0])); return manque(habitues(l, t), o => !la.has(o.id), minJeu);
    }));
    for (const t of [m.h.id, m.a.id]) { const l = hist.get(t) ?? []; l.unshift(m); if (l.length > 10) l.pop(); hist.set(t, l); }
  }
  return out;
}

const JOUEURS = { foot: ['tirs', 'cadres', 'fautes', 'subies', 'cartons'], basket: ['points', 'rebonds', 'passes', 'trois', 'interceptions', 'contres'], hockey: ['tirs', 'mises', 'bloques'] };
export const SEUIL_MIN = { foot: 0, basket: 18, hockey: 11 };

function rejouerJoueurs(ligues, stat) {
  const obs = [];
  for (const L of ligues) {
    const H = new Map(), P = new Map(), D = new Map(); // joueur, poste, défense adverse
    for (const m of L.db.joues) {
      const tot = [0, 0];
      const ajout = [];
      for (const j of m.pl) {
        if (L.sport === 'foot' && !j[3]) continue;
        const g = groupe(L.sport, j[4]); if (g === 'G' && L.sport === 'foot') continue;
        const h = H.get(j[0]) ?? { v: [], min: [] }, po = P.get(g) ?? [0, 0], x = j[6][stat]; tot[j[2]] += x;
        const mn = h.min.length ? h.min.slice(0, 10).reduce((a, b) => a + b, 0) / Math.min(10, h.min.length) : 0;
        if (h.v.length >= 5 && po[1] > 200 && mn >= SEUIL_MIN[L.sport]) {
          const opp = D.get(j[2] ? m.h.id : m.a.id) ?? [], all = D.get('*') ?? [1, 1];
          const f = (opp.reduce((a, b) => a + b, 0) + 10 * all[0] / all[1]) / (opp.length + 10) / (all[0] / all[1]);
          obs.push({ d: m.d, x, v: h.v.slice(), po: po[0] / po[1], f });
        }
        ajout.push([h, j, g, x]);
      }
      for (const [h, j, g, x] of ajout) {
        h.v.unshift(x); h.min.unshift(j[5]); if (h.v.length > FENETRE) { h.v.pop(); h.min.pop(); } H.set(j[0], h);
        if (j[5] >= SEUIL_MIN[L.sport]) { const po = P.get(g) ?? [0, 0]; po[0] += x; po[1]++; P.set(g, po); }
      }
      for (const i of [0, 1]) { const id = i ? m.h.id : m.a.id, l = D.get(id) ?? []; l.unshift(tot[i]); if (l.length > FENETRE) l.pop(); D.set(id, l); const a = D.get('*') ?? [0, 0]; a[0] += tot[i]; a[1]++; D.set('*', a); }
    }
  }
  return obs.sort((a, b) => a.d < b.d ? -1 : 1);
}

// Coupes : mêmes réglages que le football, mais fiabilité mesurée seulement sur les matchs de coupe
function coupes(ligues, R) {
  const J = tousFoot(ligues); R.equipes.coupe = {}; R.joueurs.coupe = R.joueurs.foot;
  for (const [cle, F] of Object.entries(R.equipes.foot)) {
    const r = rejouer([serie(J, cle)], F.K, F.dv).filter(o => o.e.m.cp); if (r.length < 50) continue;
    const C = { ...F, n: r.length, test: r.length, vues: {} };
    for (const [v, [fx, fp]] of Object.entries(vues)) { const phi = F.vues[v].phi, q = mesurer(r.map(o => ({ x: fx(o), mu: fp(o.p), phi, mu0: fp(o.base), phi0: phi }))); C.vues[v] = { phi, gain: q.gain, stable: q.stable, ecart: ecart(q.tr), ...reussite(q.tr), tr: q.tr }; }
    R.equipes.coupe[cle] = C;
  }
}

export function regler() {
  const ligues = charger(), R = { v2: 1, date: new Date().toISOString(), ligues: ligues.map(l => l.id), equipes: {}, joueurs: {}, marche: {}, resume: {} };
  for (const [pf, sp] of PROFILS) {
    const Ls = ligues.filter(l => (l.pf ?? l.sport) === pf); if (!Ls.length) continue; const cles = [...new Set(Ls.flatMap(l => l.db.joues.flatMap(m => Object.keys(m.S))))];
    R.equipes[pf] = {}; const resume = Array.from({ length: 9 }, () => [0, 0, 0]);
    // Effet des absents sur les totaux d'équipe : mis à zéro. Le test connaît la feuille de match réelle, la prévision
    // seulement les forfaits annoncés ; l'effet n'était d'ailleurs significatif sur aucun marché principal.
    const abs = null;
    for (const cle of cles) {
      const series = Ls.map(l => serie(l.db.joues, cle)); let best = null;
      for (const K of KS) for (const dv of DV) {
        const r = rejouer(series, K, dv), c = Math.floor(r.length * .6), tr = r.slice(0, c);
        const err = tr.reduce((s, o) => s + (o.e.x[0] - o.p[0]) ** 2 + (o.e.x[1] - o.p[1]) ** 2, 0);
        if (!best || err < best.err) best = { K, dv, err, r, c };
      }
      const { r, c, K, dv } = best; let beta = 0;
      if (abs) { // effet des absents, estimé sur le réglage, gardé seulement s'il y réduit nettement l'erreur
        let sx = 0, sxx = 0, sxy = 0, sy = 0, n = 0;
        for (const o of r.slice(0, c)) for (const i of [0, 1]) { const a = abs.get(o.e.m.id)[i], y = o.e.x[i] / o.p[i] - 1; sx += a; sxx += a * a; sxy += a * y; sy += y; n++; }
        const vx = sxx - sx * sx / n, b = (sxy - sx * sy / n) / vx, moy = sx / n;
        const res = r.slice(0, c).flatMap(o => [0, 1].map(i => o.e.x[i] / o.p[i] - 1 - b * (abs.get(o.e.m.id)[i] - moy)));
        const se = Math.sqrt(res.reduce((s, x) => s + x * x, 0) / n / vx);
        if (Math.abs(b) > 2 * se) { beta = b; best.moy = moy; }
      }
      const adj = o => beta ? o.p.map((p, i) => p * Math.max(.7, 1 + beta * (abs.get(o.e.m.id)[i] - best.moy))) : o.p;
      const F = { K, dv, beta, moy: best.moy ?? 0, n: r.length, test: r.length - c, vues: {} };
      for (const [v, [fx, fp]] of Object.entries(vues)) {
        const tr = r.slice(0, c), te = r.slice(c), phi = phiDe(tr.map(o => [fx(o), fp(adj(o))])), phi0 = phiDe(tr.map(o => [fx(o), fp(o.base)]));
        const q = mesurer(te.map(o => ({ x: fx(o), mu: fp(adj(o)), phi, mu0: fp(o.base), phi0 })));
        F.vues[v] = { phi: phiDe(r.map(o => [fx(o), fp(adj(o))])), gain: q.gain, stable: q.stable && te.length >= 50, ecart: ecart(q.tr), ...reussite(q.tr), tr: q.tr }; // moins de 50 matchs de test : jamais conseillé
        q.tr.forEach((t, i) => t.forEach((z, k) => resume[i][k] += z));
      }
      if (!r.length) continue; R.equipes[pf][cle] = F;
      // Confrontation honnête à la ligne d'un bookmaker (DraftKings) sur le total principal
      if (pf === sp) if ((sp === 'basket' && cle === 'points.M') || (sp === 'foot' && cle === 'buts.M')) {
        let g = 0, n = 0, em = 0, eb = 0;
        for (const o of r.slice(c)) { const ou = o.e.m.ou, x = o.e.x[0] + o.e.x[1], p = adj(o), P = plusDe(loi(p[0] + p[1], F.vues.T.phi), ou); if (!ou || x === ou) continue; n++; if ((P > .5) === (x > ou)) g++; em += Math.abs(x - p[0] - p[1]); eb += Math.abs(x - ou); }
        R.marche[sp] = { n, reussite: g / n, erreurModele: em / n, erreurBookmaker: eb / n };
      }
    }
    R.joueurs[pf] = {}; const rj = Array.from({ length: 9 }, () => [0, 0, 0]);
    for (const stat of JOUEURS[sp]) {
      const obs = rejouerJoueurs(Ls, stat), c = Math.floor(obs.length * .6); let best = null;
      for (const K of [2, 5, 10, 20]) for (const dv of [5, 12, 40]) for (const adv of [0, .5, 1]) {
        let err = 0; for (let i = 0; i < c; i++) { const o = obs[i]; err += (o.x - moyenneJoueur(o.v, o.po, K, dv) * o.f ** adv) ** 2; }
        if (!best || err < best.err) best = { K, dv, adv, err };
      }
      const mu = o => Math.max(.01, moyenneJoueur(o.v, o.po, best.K, best.dv) * o.f ** best.adv);
      const phi = phiDe(obs.slice(0, c).map(o => [o.x, mu(o)])), phi0 = phiDe(obs.slice(0, c).map(o => [o.x, o.po]));
      const q = mesurer(obs.slice(c).map(o => ({ x: o.x, mu: mu(o), phi, mu0: o.po, phi0 })));
      if (!obs.length) continue; R.joueurs[pf][stat] = { K: best.K, dv: best.dv, adv: best.adv, phi, n: obs.length, test: obs.length - c, gain: q.gain, stable: q.stable && obs.length - c >= 500, ecart: ecart(q.tr), ...reussite(q.tr), tr: q.tr };
      q.tr.forEach((t, i) => t.forEach((z, k) => rj[i][k] += z));
    }
    if (R.resume[sp]) for (const [k, l] of [['equipes', resume], ['joueurs', rj]]) l.forEach((t, i) => t.forEach((z, j) => R.resume[sp][k][i][j] += z)); else R.resume[sp] = { equipes: resume, joueurs: rj };
  }
  if (ligues.some(l => l.coupe) && R.equipes.foot) coupes(ligues, R);
  fs.writeFileSync(new URL('reglage.json', DATA), JSON.stringify(R));
  return R;
}
if (process.argv[1]?.endsWith('reglage.mjs')) {
  const R = regler(), pc = x => (100 * x).toFixed(1).padStart(5) + '%';
  for (const sp of Object.keys(R.equipes)) {
    console.log('\n## ' + sp);
    for (const [c, f] of Object.entries(R.equipes[sp])) console.log(c.padEnd(17), `K${f.K} dv${f.dv} abs${f.beta.toFixed(2)} test${f.test}`.padEnd(28), ...Object.entries(f.vues).map(([v, q]) => `${v} phi${q.phi.toFixed(2)} gain${pc(q.gain)} éc${pc(q.ecart)} ${pc(q.annonce)}→${pc(q.reel)} |`));
    for (const [c, f] of Object.entries(R.joueurs[sp])) console.log('J ' + c.padEnd(15), `K${f.K} dv${f.dv} adv${f.adv} test${f.test} phi${f.phi.toFixed(2)} gain${pc(f.gain)} éc${pc(f.ecart)} ${pc(f.annonce)}→${pc(f.reel)}`);
    if (R.resume[sp]) for (const k of ['equipes', 'joueurs']) console.log(k, R.resume[sp][k].map(t => t[0] ? `${pc(t[1] / t[0])}→${pc(t[2] / t[0])}` : '-').join('  '));
  }
  console.log(R.marche);
}
