// Calcule les prévisions des matchs à venir, tient le journal des pronostics et le note une fois les matchs joués.
import fs from 'node:fs';
import { Etat, serie, moyenneJoueur, groupe, FENETRE, choisir } from './modele.mjs';
import { charger, habitues, manque, tousFoot, SEUIL_MIN } from './reglage.mjs';
const DATA = new URL('../data/', import.meta.url);
const lire = (f, d) => { try { return JSON.parse(fs.readFileSync(new URL(f, DATA), 'utf8')); } catch { return d; } };
const ecrire = (f, o) => { const t = new URL(f + '.tmp', DATA); fs.writeFileSync(t, JSON.stringify(o)); fs.renameSync(t, new URL(f, DATA)); };
const HORS = /out|injured reserve|suspen/i;
const SEUIL_JOURNAL = 0.6;

export function prevoir() {
  const R = lire('reglage.json'), manuel = lire('coachs.json', {}), sortie = [];
  const ligues = charger(), touts = tousFoot(ligues), pfDe = L => L.pf ?? L.sport;
  for (const L of ligues) {
    const { avenir = [], absents = {}, coachs = {} } = L.db, joues = L.coupe ? touts : L.db.joues, reg = R.equipes[pfDe(L)], regJ = R.joueurs[pfDe(L)];
    if (!reg || !regJ || !avenir.length) continue;
    const parEq = new Map(), ids = new Map();
    for (const m of joues) for (const t of [m.h, m.a]) { const l = parEq.get(t.id) ?? []; l.unshift(m); parEq.set(t.id, l); ids.set(t.id, t.n); }
    const chg = {}; for (const [id, n] of ids) { const d = manuel[n] ?? coachs[n]?.depuis; if (d) chg[id] = d; }
    const E = {}; for (const c of Object.keys(reg)) { E[c] = new Etat(reg[c].K, reg[c].dv, chg); for (const e of serie(joues, c)) E[c].ajouter(e); }
    // Joueurs
    const J = new Map(), poste = {}, def = {}; const tot = {};
    for (const m of joues) {
      const s = [{}, {}];
      for (const j of m.pl) {
        if (L.sport === 'foot' && !j[3]) continue;
        const g = groupe(L.sport, j[4]); if (g === 'G' && L.sport === 'foot') continue;
        const o = J.get(j[0]) ?? { v: [], min: [] }; Object.assign(o, { id: j[0], n: j[1], g, eq: j[2] ? m.a.id : m.h.id, d: m.d });
        o.v.unshift(j[6]); o.min.unshift(j[5]); if (o.v.length > FENETRE) { o.v.pop(); o.min.pop(); } J.set(j[0], o);
        for (const k in regJ) { s[j[2]][k] = (s[j[2]][k] ?? 0) + (j[6][k] ?? 0); if (j[5] >= SEUIL_MIN[L.sport]) { const q = (poste[g] ??= {})[k] ??= [0, 0]; q[0] += j[6][k] ?? 0; q[1]++; } }
      }
      for (const i of [0, 1]) { const a = def[i ? m.h.id : m.a.id] ??= []; a.unshift(s[i]); if (a.length > FENETRE) a.pop(); for (const k in regJ) { const t = tot[k] ??= [0, 0]; t[0] += s[i][k] ?? 0; t[1]++; } }
    }
    const equipe = t => {
      const l = parEq.get(t.id) ?? [], H = habitues(l, t.id), der = new Set((l[0]?.pl ?? []).map(j => j[0]));
      const cote = m => m.h.id === t.id ? 0 : 1, k = L.sport === 'basket' ? 'points.M' : 'buts.M';
      const forme = l.filter(m => m.S[k]).slice(0, 5).map(m => { const i = cote(m), x = m.S[k]; return { r: x[i] > x[1 - i] ? 'V' : x[i] < x[1 - i] ? 'D' : 'N', s: `${x[i]}-${x[1 - i]}`, c: i ? m.h.n : m.a.n }; });
      const out = H.l.filter(o => absents[o.n]).map(o => ({ n: o.n, s: absents[o.n] }));
      const nonVus = L.sport === 'foot' ? H.l.filter(o => o.part >= .7 && !der.has(o.id)).map(o => o.n) : [];
      const miss = { basket: 240, hockey: 300 }[L.sport];
      return { ...t, nb: Math.min(20, l.length), forme, blesses: out, nonVus, coach: coachs[t.n]?.nom ?? null, coachDepuis: chg[t.id] ?? null, manque: miss ? manque(H, o => HORS.test(absents[o.n] ?? ''), miss) : 0 };
    };
    for (const m of avenir) {
      const h = equipe(m.h), a = equipe(m.a); if (h.nb < 5 || a.nb < 5) continue;
      const mk = [];
      for (const [c, r] of Object.entries(reg)) {
        if (E[c].L.length < 40 || E[c].n(m.h.id) < 5 || E[c].n(m.a.id) < 5) continue; let p = E[c].prevoir(m.h.id, m.a.id); const b = E[c].R.mu; // b : niveau moyen de la ligue, le scénario « surprise »
        if (r.beta) p = p.map((x, i) => x * Math.max(.7, 1 + r.beta * ([h, a][i].manque - r.moy)));
        for (const [v, mu, mu0] of [['T', p[0] + p[1], b[0] + b[1]], ['H', p[0], b[0]], ['A', p[1], b[1]]]) mk.push([c, v, +mu.toFixed(3), +r.vues[v].phi.toFixed(3), +mu0.toFixed(3)]);
      }
      const jo = [];
      for (const [i, t] of [[0, m.h], [1, m.a]]) {
        const l5 = (parEq.get(t.id) ?? []).slice(0, 5), opp = def[i ? m.h.id : m.a.id] ?? [];
        for (const o of J.values()) {
          if (o.eq !== t.id || o.v.length < 5 || HORS.test(absents[o.n] ?? '')) continue;
          const pres = l5.filter(x => x.pl.some(j => j[0] === o.id && (L.sport !== 'foot' || j[3]))).length; if (pres < (L.sport === 'foot' ? 3 : 2)) continue;
          const mn = o.min.slice(0, 10).reduce((x, y) => x + y, 0) / Math.min(10, o.min.length); if (mn < SEUIL_MIN[L.sport]) continue;
          const st = {};
          for (const [k, r] of Object.entries(regJ)) {
            const po = poste[o.g][k], all = tot[k][0] / tot[k][1], f = (opp.reduce((x, y) => x + (y[k] ?? 0), 0) + 10 * all) / (opp.length + 10) / all;
            st[k] = +Math.max(.01, moyenneJoueur(o.v.map(x => x[k] ?? 0), po[0] / po[1], r.K, r.dv) * f ** r.adv).toFixed(3);
          }
          jo.push({ id: o.id, n: o.n, e: i, min: Math.round(mn), pres, inc: absents[o.n] ?? null, st });
        }
      }
      sortie.push({ id: m.id, d: m.d, sport: L.sport, ...(L.pf && { pf: L.pf }), ligue: L.nom, lid: L.id, h, a, mk, jo });
    }
  }
  sortie.sort((x, y) => x.d < y.d ? -1 : 1);
  journal(sortie, ligues, R);
  ecrire('pronostics.json', { date: new Date().toISOString(), matchs: sortie });
  return sortie.length;
}

function journal(sortie, ligues, R) {
  const J = lire('journal.json', { ouverts: {}, matchs: 0, tr: {} }), t = Date.now();
  for (const m of sortie) {
    const dans = new Date(m.d) - t; if (dans < 0 || dans > 24 * 36e5) continue;
    const c = [];
    for (const [k, v, mu, phi] of m.mk) { const x = choisir(mu, phi, SEUIL_JOURNAL); if (x) c.push([k, v, x.sens, x.ligne, +x.p.toFixed(3)]); }
    for (const j of m.jo) for (const k in j.st) { const x = choisir(j.st[k], R.joueurs[m.pf ?? m.sport][k].phi, SEUIL_JOURNAL); if (x) c.push([k, j.id, x.sens, x.ligne, +x.p.toFixed(3)]); }
    J.ouverts[m.id] = { d: m.d, sport: m.sport, ...(m.pf && { pf: m.pf }), c };
  }
  const joues = new Map(ligues.flatMap(L => L.db.joues.map(m => [m.id, m]))), paris = new Map((lire('resultats.json', null)?.m ?? []).map(m => [m.id, { p: m.p, j: m.j }]));
  for (const [id, o] of Object.entries(J.ouverts)) {
    const m = joues.get(id);
    if (!m) { if (t - new Date(o.d) > 10 * 864e5) delete J.ouverts[id]; continue; }
    J.matchs++; const parType = {}; const pj = new Map(), po = { p: [], j: [] }; paris.set(id, po);
    for (const [k, v, sens, ligne, p] of o.c) {
      let x, type = 'equipes';
      if (m.S[k] && 'THA'.includes(v)) x = v === 'T' ? m.S[k][0] + m.S[k][1] : m.S[k][v === 'H' ? 0 : 1];
      else { type = 'joueurs'; const j = m.pl.find(q => q[0] === v); if (!j || (o.sport === 'foot' && !j[3])) continue; x = j[6][k]; }
      if (x === undefined) continue;
      if (type === 'equipes') { po.p.push([k, v, sens, ligne, p]); const g = parType[k.split('.')[0]] ??= [0, 0, 0, 0]; g[0]++; g[1] += p; g[2] += (sens === '+') === (x > ligne) ? 1 : 0; g[3] += p * (1 - p); }
      else { const j = m.pl.find(q => q[0] === v); if (!pj.has(v)) { pj.set(v, [j[1], j[2], {}]); po.j.push(pj.get(v)); } pj.get(v)[2][k] = [sens, ligne, x]; }
      const r = (J.tr[`${o.sport}.${type}`] ??= [0, 0, 0]); r[0]++; r[1] += p; r[2] += (sens === '+') === (x > ligne) ? 1 : 0;
    }
    delete J.ouverts[id];
    // Disjoncteur : par type de pari, réussite réelle face à l'annoncée. Un match compte pour un (ses paris sont liés) et les vieux matchs s'effacent.
    for (const [s, g] of Object.entries(parType)) { const c = (J.types ??= {})[`${o.pf ?? o.sport}.${s}`] ??= [0, 0, 0, 0]; [1, g[1] / g[0], g[2] / g[0], g[3] / g[0]].forEach((x, i) => c[i] = c[i] * .98 + x); }
  }
  J.stop = Object.entries(J.types ?? {}).filter(([, [n, p, g, va]]) => n >= 12 && (g - p) / Math.sqrt(va) < -1.6).map(([k]) => k);
  ecrire('journal.json', J);
  // Feuille de résultats des 7 derniers jours, avec les paris calculés avant chaque match
  const eq = x => ({ n: x.n, ab: x.ab, l: x.l });
  ecrire('resultats.json', { m: ligues.flatMap(L => L.db.joues.filter(m => t - new Date(m.d) < 7 * 864e5).map(m => ({ id: m.id, d: m.d, sp: L.sport, li: L.nom, h: eq(m.h), a: eq(m.a), S: m.S, R: m.R, p: paris.get(m.id)?.p ?? [], j: paris.get(m.id)?.j ?? [] }))).sort((a, b) => a.d < b.d ? 1 : -1) });
}
if (process.argv[1]?.endsWith('prevision.mjs')) console.log(prevoir(), 'matchs à venir analysés');
