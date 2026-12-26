// Cotes 1xBet, Melbet et betPawa par l'API OddsPapi (la clé reste dans data/cle-oddspapi.txt, sur ce PC).
// Offre gratuite : 250 requêtes par mois, donc relève espacée. Avec une offre payante, baisser HEURES.
import fs from 'node:fs'; import { LIGUES } from './config.mjs'; import { SITES } from './selection.mjs';
const DATA = new URL('../data/', import.meta.url), API = 'https://api.oddspapi.io/v4';
export const BOOKS = SITES.map(s => s[0]), HEURES = 16, QUOTA = 245;
const SPORT = { foot: 10, basket: 11, hockey: 15 };
const TOURNOI = { 'eng.1': [/^premier.league$/, /england/], 'esp.1': [/^laliga$/, /spain/], 'ita.1': [/^serie.a$/, /italy/], 'ger.1': [/^bundesliga$/, /germany/], 'fra.1': [/^ligue.1$/, /france/],
  'por.1': [/^(primeira.liga|liga.portugal)$/, /portugal/], 'ned.1': [/^eredivisie$/, /netherlands/], 'eng.2': [/^championship$/, /england/], 'bel.1': [/^((belgian.)?pro.league|(jupiler|first).*)$/, /belgium/],
  'tur.1': [/^s.?u?per.lig$/, /turk/], 'sco.1': [/^premiership$/, /scotland/], 'ksa.1': [/^(saudi.)?(pro(fessional)?.league|saudi.league)$/, /saudi/], 'esp.2': [/^(laliga.2|laliga.hypermotion|segunda.division)$/, /spain/],
  nba: [/^nba$/, /./], nhl: [/^nhl$/, /./], 'uefa.champions': [/^uefa.champions.league$/, /international/], 'uefa.europa': [/^uefa.europa.league$/, /international/], euroligue: [/^euroleague$/, /./], khl: [/^khl$/, /./] };
const sportDe = l => LIGUES.find(x => x.id === l).sport;
const lire = (f, d) => { try { return JSON.parse(fs.readFileSync(new URL(f, DATA), 'utf8')); } catch { return d; } };
const ecrire = (f, o) => fs.writeFileSync(new URL(f, DATA), JSON.stringify(o));
const pause = ms => new Promise(r => setTimeout(r, ms));
export const cle = () => { if (process.env.ODDSPAPI_KEY) return process.env.ODDSPAPI_KEY.trim(); try { return fs.readFileSync(new URL('cle-oddspapi.txt', DATA), 'utf8').trim(); } catch { return ''; } };

async function api(chemin, q) {
  const mois = new Date().toISOString().slice(0, 7); let c = lire('cotes-quota.json', {}); if (c.mois !== mois) c = { mois, n: 0 };
  if (c.n >= QUOTA) throw new Error(`Quota mensuel atteint (${QUOTA} requêtes)`);
  c.n++; ecrire('cotes-quota.json', c);
  await pause(1500);
  const r = await fetch(`${API}/${chemin}?${new URLSearchParams({ ...q, apiKey: cle() })}`, { signal: AbortSignal.timeout(60000) });
  if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(`OddsPapi ${chemin} : HTTP ${r.status} ${e.error?.code ?? ''}`); } // jamais l'adresse : elle contient la clé
  return r.json();
}

// Compte réel chez OddsPapi (lecture gratuite) : d'autres relevés ont pu utiliser la même clé
async function recaler() {
  try {
    const r = await fetch(`${API}/account?${new URLSearchParams({ apiKey: cle() })}`, { signal: AbortSignal.timeout(20000) }), a = await r.json(), s = a.subscriptions?.find(s => s.is_active), mois = new Date().toISOString().slice(0, 7), c = lire('cotes-quota.json', {});
    if (s?.request_count > (c.mois === mois ? c.n : 0) && s.request_limit <= 250) ecrire('cotes-quota.json', { mois, n: s.request_count });
  } catch { /* compte illisible : on garde le nôtre */ }
}
const STAT = {
  foot: { '': 'buts', corners: 'corners', shots: 'tirs', shotsongoal: 'cadres', 'yellow-cards': 'cartons', offsides: 'horsjeu', fouls: 'fautes', foulscommitted: 'fautes', 'red-cards': 'rouges', redcards: 'rouges', 'free-kicks': 'francs', freekicks: 'francs' },
  basket: { '': 'points', points: 'points', rebounds: 'rebonds', assists: 'passes', '3pointers': 'trois', steals: 'interceptions', blocks: 'contres' },
  hockey: { '': 'buts', shots: 'tirs', shotsongoal: 'tirs', hits: 'mises', blocks: 'bloques', blockedshots: 'bloques' },
};
const STATJ = { foot: { shots: 'tirs', shotsongoal: 'cadres', foulscommitted: 'fautes' }, basket: STAT.basket, hockey: { shots: 'tirs', shotsongoal: 'tirs', hits: 'mises', blocks: 'bloques', blockedshots: 'bloques' } };
const PER = { foot: { fulltime: 'M', p1: 'H1', p2: 'H2' }, basket: { result: 'M', p1: 'Q1', p2: 'Q2', p3: 'Q3', p4: 'Q4', 'p1+p2': 'H1', 'p3+p4': 'H2' }, hockey: { fulltime: 'M', p1: 'P1', p2: 'P2', p3: 'P3' } };
export function traduire(sport, m) { // marché OddsPapi -> [statistique, vue]
  const x = /^(totals|teamtotals|playertotals)(?:-(.+?))?(?:-team([12]))?$/.exec(m.marketType); if (!x || m.marketLength !== 2 || m.handicap % 1 === 0 || m.handicap % .5) return null;
  let per = PER[sport][m.period]; const joueur = x[1] === 'playertotals';
  const st = (joueur ? STATJ : STAT)[sport][x[2] ?? ''];
  // Hockey : buts sans prolongation (« fulltime »), autres statistiques sur tout le match (« result »)
  if (sport === 'hockey' && st !== 'buts') per = m.period === 'result' ? 'M' : m.period === 'fulltime' ? null : per;
  if (joueur) per = m.period === 'result' || (sport === 'foot' && m.period === 'fulltime') ? 'M' : null;
  if (!st || !per) return null;
  return joueur ? [st, 'J'] : [`${st}.${per}`, x[1] === 'totals' ? 'T' : x[3] === '1' ? 'H' : 'A'];
}
const mots = s => new Set(s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !/^(the|club|football|calcio)$/.test(w)));
export const commun = (a, b) => { const A = mots(a), B = mots(b); return [...A].filter(w => B.has(w)).length / Math.max(1, Math.min(A.size, B.size)); };

// Délai entre deux relevés : au moins HEURES, plus long si nécessaire pour que le quota tienne jusqu'à la fin du mois
function ecartH(matchs) {
  const t = new Date(), mois = t.toISOString().slice(0, 7), q = lire('cotes-quota.json', {}), reste = Math.max(1, QUOTA - (q.mois === mois ? q.n : 0));
  const heures = (Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1) - t) / 36e5;
  const nt = new Set(matchs.filter(m => new Date(m.d) - t < 3 * 864e5).map(m => m.lid)).size, cout = BOOKS.length * Math.ceil(nt / 5) + 1.5;
  return Math.max(HEURES, heures * cout / reste);
}

export async function releverCotes(matchs, force = false) {
  const etat = lire('cotes-etat.json', {}), out = lire('cotes.json', {});
  if (!cle()) return { etat: 'cle-absente' };
  const fk = new URL('cle-oddspapi.txt', DATA), cleRecente = fs.existsSync(fk) && fs.statSync(fk).mtime > new Date(etat.date ?? 0);
  // Championnat ajouté depuis le dernier relevé : on relève tout de suite, une seule fois
  const { vus, livres } = lire('cotes-ref.json', {}), ajoutes = !etat.erreur && (Object.keys(TOURNOI).some(l => !vus?.includes(l)) || BOOKS.some(b => !livres?.includes(b)));
  if (!force && !cleRecente && !ajoutes && etat.date && Date.now() - new Date(etat.date) < ecartH(matchs) * 36e5) return { etat: etat.erreur ? 'erreur' : 'ok', ...etat };
  const proches = matchs.filter(m => new Date(m.d) > Date.now() && new Date(m.d) - Date.now() < 3 * 864e5);
  const nv = { date: new Date().toISOString(), erreur: null, n: 0 };
  await recaler();
  try {
    let ref = lire('cotes-ref.json', null);
    if (!ref || Date.now() - new Date(ref.date) > 30 * 864e5) {
      ref = { date: nv.date, marches: {}, tournois: {}, vus: [] };
      for (const m of await api('markets', {})) {
        const sp = Object.keys(SPORT).find(s => SPORT[s] === m.sportId); if (!sp) continue; const t = traduire(sp, m); if (!t) continue;
        for (const o of m.outcomes) if (/^(over|under)/i.test(o.outcomeName)) ref.marches[o.outcomeId] = [...t, /^over/i.test(o.outcomeName) ? '+' : '-', m.handicap];
      }
    }
    // Tournois : cherchés une fois, puis seulement quand un championnat est ajouté
    const nouv = Object.keys(TOURNOI).filter(l => !ref.vus?.includes(l) && !ref.tournois[l]);
    if (nouv.length) {
      for (const sp of new Set(nouv.map(sportDe))) { const T = await api('tournaments', { sportId: SPORT[sp] }); for (const t of T) for (const [l, [a, b]] of Object.entries(TOURNOI))
        if (sportDe(l) === sp && a.test(t.tournamentSlug) && b.test(t.categorySlug)) ref.tournois[l] ??= t.tournamentId;
        for (const l of nouv) if (sportDe(l) === sp && !ref.tournois[l]) console.log('Cotes : tournoi introuvable', l, T.filter(t => TOURNOI[l][1].test(t.categorySlug)).map(t => t.tournamentSlug).slice(0, 40).join(' ')); }
      ref.vus = Object.keys(TOURNOI); ecrire('cotes-ref.json', ref);
    }
    ref.livres = BOOKS; ecrire('cotes-ref.json', ref);
    const ts = [...new Set(proches.map(m => ref.tournois[m.lid]).filter(Boolean))];
    let fx = lire('cotes-matchs.json', { date: 0, l: [] });
    const manquants = proches.some(m => ref.tournois[m.lid] && !fx.l.some(f => Math.abs(new Date(f.d) - new Date(m.d)) < 36e5 && f.t === ref.tournois[m.lid]));
    if (ts.length && (nouv.length || Date.now() - new Date(fx.date) > (manquants ? 2 : 5) * 864e5)) {
      fx = { date: nv.date, l: [] };
      for (const sp of new Set(proches.map(m => m.sport))) for (const f of await api('fixtures', { sportId: SPORT[sp], from: nv.date.slice(0, 19) + 'Z', to: new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 19) + 'Z', statusId: 0 }))
        if (Object.values(ref.tournois).includes(f.tournamentId)) fx.l.push({ id: f.fixtureId, t: f.tournamentId, d: f.startTime, h: f.participant1Name, a: f.participant2Name });
      ecrire('cotes-matchs.json', fx);
    }
    const lien = new Map();
    for (const m of proches) { const f = fx.l.filter(f => f.t === ref.tournois[m.lid] && Math.abs(new Date(f.d) - new Date(m.d)) < 3 * 36e5).map(f => [commun(f.h, m.h.n) + commun(f.a, m.a.n), f]).sort((a, b) => b[0] - a[0])[0]; if (f && f[0] >= .9) lien.set(f[1].id, m); }
    console.log('Cotes : tournois', JSON.stringify(ref.tournois), '| marchés reconnus', Object.keys(ref.marches).length, '| matchs reliés', lien.size + '/' + proches.length);
    boucle: for (const b of BOOKS) for (let i = 0; i < ts.length; i += 5) {
      let rep; try { rep = await api('odds-by-tournaments', { tournamentIds: ts.slice(i, i + 5).join(','), bookmaker: b, verbosity: 3 }); }
      catch (e) { if (b === BOOKS[0]) throw e; console.log(`Cotes ${b} :`, e.message); continue boucle; } // un site en panne ne bloque pas les autres
      for (const f of Array.isArray(rep) ? rep : [rep]) {
        const m = lien.get(f.fixtureId), o = f.bookmakerOdds?.[b]; if (!m || !o || o.suspended) continue; const c = {};
        for (const mk of Object.values(o.markets ?? {})) if (mk.marketActive !== false) for (const [oid, x] of Object.entries(mk.outcomes ?? {})) {
          const r = ref.marches[oid]; if (!r) continue; const [k, v, s, l] = r;
          for (const p of Object.values(x.players ?? {})) { if (!p.active || !(p.price > 1)) continue; let qui = v;
            if (v === 'J') { const j = p.playerName && m.jo.map(j => [commun(j.n, p.playerName), j]).sort((a, b) => b[0] - a[0])[0]; if (!j || j[0] < 1) continue; qui = j[1].id; }
            c[`${k}|${qui}|${s}|${l}`] = p.price; nv.n++; }
        }
        (out[m.id] ??= {})[b] = c;
      }
    }
    const vivants = new Set(matchs.map(m => m.id)); for (const id in out) if (!vivants.has(id)) delete out[id];
    ecrire('cotes.json', out);
    for (const b of BOOKS) { const l = Object.values(out).map(o => Object.keys(o[b] ?? {}).length); console.log(`Cotes ${b} : ${l.reduce((a, x) => a + x, 0)} sur ${l.filter(Boolean).length} matchs`); }
  } catch (e) { nv.erreur = e.message; console.log('Cotes :', e.message); }
  ecrire('cotes-etat.json', nv); return { etat: nv.erreur ? 'erreur' : 'ok', ...nv };
}
