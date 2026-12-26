// Télécharge les statistiques publiques (ESPN) et les garde dans data/. Seuls les nouveaux matchs sont téléchargés.
import fs from 'node:fs';
import { LIGUES, JOURS_A_VENIR } from './config.mjs';
import { SOURCES } from './sources.mjs';
const DATA = new URL('../data/', import.meta.url);
const API = 'https://site.api.espn.com/apis/site/v2/sports';
const pause = ms => new Promise(r => setTimeout(r, ms));

// Au premier refus d'un site (403 ou 429) on n'y retourne plus pendant ce tour ; la suite se fera au prochain.
const refus = new Set(), site = u => new URL(u).host, ESPN = site(API);
let reste = Number(process.env.MAX_MATCHS) || 2500; // matchs téléchargés au plus par tour
async function json(url) {
  if (refus.has(site(url))) throw new Error(site(url) + ' demande de ralentir');
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (r.status === 403 || r.status === 429) refus.add(site(url));
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) {
      if (i >= 3 || refus.has(site(url))) throw new Error(`${e.message} : ${url}`);
      await pause(1000 * 2 ** i);
    }
  }
}
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

function base(ev) {
  const c = ev.competitions[0].competitors;
  const eq = ha => { const t = c.find(x => x.homeAway === ha).team; return { id: t.id, n: t.displayName, ab: t.abbreviation, l: t.logo }; };
  return { id: ev.id, d: ev.date, h: eq('home'), a: eq('away') };
}

const TIR = /^(Shot|Goal|Penalty - (Scored|Saved|Missed))/;
export function extraire(sport, m, s) {
  const S = {}, comp = s.header.competitions[0].competitors;
  const cote = id => id === m.h.id ? 0 : id === m.a.id ? 1 : -1;
  const add = (k, i, v = 1) => { if (i >= 0) (S[k] ??= [0, 0])[i] += v; };
  const zero = (stats, pers) => { for (const k of stats) for (const p of pers) S[`${k}.${p}`] = [0, 0]; };
  const lignes = [0, 1].map(i => (comp.find(c => cote(c.team?.id ?? c.id) === i).linescores ?? []).map(x => num(x.displayValue)));
  const box = [{}, {}];
  for (const t of s.boxscore?.teams ?? []) for (const x of t.statistics ?? []) box[cote(t.team.id)][x.name] = x.displayValue;
  const somme = (l, a, b) => l.slice(a, b).reduce((x, y) => x + y, 0);
  const pl = [];

  if (sport === 'foot') {
    if (box[0].foulsCommitted === undefined || lignes[0].length < 2) return null;
    if (box.every(x => !num(x.foulsCommitted) && !num(x.totalShots))) return null; // feuille vide : des zéros qui ne sont pas de vrais résultats
    lignes.forEach((l, i) => { add('buts.M', i, l[0] + l[1]); add('buts.H1', i, l[0]); add('buts.H2', i, l[1]); });
    const B = { corners: 'wonCorners', fautes: 'foulsCommitted', tirs: 'totalShots', cadres: 'shotsOnTarget', horsjeu: 'offsides', cartons: 'yellowCards' };
    for (const [k, b] of Object.entries(B)) S[k + '.M'] = box.map(x => num(x[b]));
    // Découpage par mi-temps à partir du commentaire minute par minute
    const noms = [m.h.n, m.a.n], vu = new Set(), H1 = {}, H2 = {}; m = { ...m, R: { M: box.map(x => num(x.redCards)) } };
    for (const c of s.commentary ?? []) {
      const p = c.play; if (!p?.team || !p.period || vu.has(p.id)) continue; vu.add(p.id);
      const i = cote(p.team.id) >= 0 ? cote(p.team.id) : noms.indexOf(p.team.displayName), t = p.type?.text ?? '';
      const o = p.period.number === 1 ? H1 : H2;
      const inc = k => { if (i >= 0) (o[k] ??= [0, 0])[i]++; };
      if (t === 'Corner Awarded') inc('corners');
      else if (t === 'Foul' || t === 'Handball') inc('fautes');
      else if (t === 'Yellow Card') inc('cartons');
      else if (/Red Card/.test(t)) inc('rouges');
      else if (t === 'Offside') inc('horsjeu');
      else if (TIR.test(t)) { inc('tirs'); if (/On Target|^Goal|Scored|Saved/.test(t)) inc('cadres'); }
    }
    // On ne garde le découpage que s'il recoupe la feuille de match officielle
    for (const k of Object.keys(B)) {
      const h1 = H1[k] ?? [0, 0], h2 = H2[k] ?? [0, 0], M = S[k + '.M'];
      const ecart = Math.abs(h1[0] + h2[0] - M[0]) + Math.abs(h1[1] + h2[1] - M[1]);
      if (vu.size > 30 && ecart <= Math.max(1, 0.1 * (M[0] + M[1]))) { S[k + '.H1'] = h1; S[k + '.H2'] = h2; }
    }
    const r1 = H1.rouges ?? [0, 0], r2 = H2.rouges ?? [0, 0]; if (vu.size > 30 && r1.every((x, i) => x + r2[i] === m.R.M[i])) { m.R.H1 = r1; m.R.H2 = r2; }
    for (const r of s.rosters ?? []) for (const j of r.roster ?? []) {
      const st = Object.fromEntries((j.stats ?? []).map(x => [x.name, x.value]));
      if (!st.appearances) continue;
      pl.push([j.athlete.id, j.athlete.displayName, cote(r.team.id), j.starter ? 1 : 0, j.position?.abbreviation ?? '', 0,
        { tirs: st.totalShots ?? 0, cadres: st.shotsOnTarget ?? 0, fautes: st.foulsCommitted ?? 0, subies: st.foulsSuffered ?? 0, cartons: st.yellowCards ?? 0 }]);
    }
  } else {
    const hockey = sport === 'hockey', np = hockey ? 3 : 4;
    if (lignes[0].length < np || !s.boxscore?.players?.length) return null;
    if (hockey) lignes.forEach((l, i) => {
      add('buts.M', i, somme(l, 0, 3)); for (let q = 0; q < 3; q++) add(`buts.P${q + 1}`, i, l[q]);
    }); else lignes.forEach((l, i) => {
      add('points.M', i, somme(l, 0)); add('points.H1', i, somme(l, 0, 2)); add('points.H2', i, somme(l, 2, 4));
      for (let q = 0; q < 4; q++) add(`points.Q${q + 1}`, i, l[q]);
    });
    if (hockey) {
      S['tirs.M'] = box.map(x => num(x.shotsTotal)); S['mises.M'] = box.map(x => num(x.hits));
      S['bloques.M'] = box.map(x => num(x.blockedShots)); S['penalites.M'] = box.map(x => num(x.penaltyMinutes));
      const n = {}; for (const p of s.plays ?? []) {
        const i = cote(p.team?.id), q = p.period?.number, t = p.type?.text ?? ''; if (i < 0 || q > 3) continue;
        if (t === 'Shot' || t === 'Goal') (n[`tirs.P${q}`] ??= [0, 0])[i]++;
      }
      const tot = [0, 1].map(i => [1, 2, 3].reduce((a, q) => a + (n[`tirs.P${q}`]?.[i] ?? 0), 0));
      if (lignes[0].length > 3 || Math.abs(tot[0] - S['tirs.M'][0]) + Math.abs(tot[1] - S['tirs.M'][1]) <= 4)
        for (const q of [1, 2, 3]) S[`tirs.P${q}`] = n[`tirs.P${q}`] ?? [0, 0];
    } else {
      const made = x => num(String(x).split('-')[0]);
      S['trois.M'] = box.map(x => made(x['threePointFieldGoalsMade-threePointFieldGoalsAttempted']));
      const B = { rebonds: 'totalRebounds', passes: 'assists', interceptions: 'steals', contres: 'blocks', pertes: 'turnovers', fautes: 'fouls' };
      for (const [k, b] of Object.entries(B)) S[k + '.M'] = box.map(x => num(x[b]));
    }
    for (const t of s.boxscore.players) for (const b of t.statistics) for (const j of b.athletes ?? []) {
      if (!j.stats?.length || j.didNotPlay || b.name === 'goalies') continue;
      const v = Object.fromEntries(b.keys.map((k, i) => [k, j.stats[i]]));
      const [mm, ss] = String(hockey ? v.timeOnIce : v.minutes).split(':'); const min = num(mm) + num(ss) / 60;
      if (!min) continue;
      pl.push([j.athlete.id, j.athlete.displayName, cote(t.team.id), j.starter ? 1 : 0, j.athlete.position?.abbreviation ?? b.name ?? '', +min.toFixed(1), hockey
        ? { tirs: num(v.shotsTotal), mises: num(v.hits), bloques: num(v.blockedShots) }
        : { points: num(v.points), rebonds: num(v.rebounds), passes: num(v.assists), trois: num(String(v['threePointFieldGoalsMade-threePointFieldGoalsAttempted']).split('-')[0]), interceptions: num(v.steals), contres: num(v.blocks) }]);
    }
  }
  return { ...m, S, pl, ou: s.pickcenter?.[0]?.overUnder ?? null };
}

const lire = f => { try { return JSON.parse(fs.readFileSync(new URL(f, DATA), 'utf8')); } catch { return null; } };
const ecrire = (f, o) => { const u = new URL(f, DATA), t = new URL(f + '.tmp', DATA); fs.writeFileSync(t, JSON.stringify(o)); fs.renameSync(t, u); };

// Coachs : fiables chez ESPN pour NBA et NHL seulement. Un changement constaté est daté et gardé.
// Pour le football, la source est périmée : data/coachs.json permet de le noter à la main {"Nom de l'équipe":"AAAA-MM-JJ"}.
async function coachs(L, db) {
  db.coachs ??= {};
  if (L.sport === 'foot' || L.source) return;
  const jour = new Date().toISOString().slice(0, 10);
  if (db.coachsVus === jour) return;
  const equipes = new Map(db.joues.flatMap(m => [[m.h.id, m.h.n], [m.a.id, m.a.n]]));
  for (const [id, n] of equipes) try {
    const c = (await json(`${API}/${L.path}/teams/${id}/roster`)).coach?.[0]; if (!c) continue;
    const nom = `${c.firstName} ${c.lastName}`, avant = db.coachs[n];
    if (avant?.nom !== nom) db.coachs[n] = { nom, depuis: avant ? jour : null };
  } catch { /* sans conséquence : on réessaie demain */ }
  db.coachsVus = jour;
}

export async function collecter() {
  fs.mkdirSync(DATA, { recursive: true });
  const fin = new Date(Date.now() + JOURS_A_VENIR * 864e5);
  let echecs = 0;
  for (const L of LIGUES) if (!process.env.SEUL || process.env.SEUL === L.id) try {
    const db = lire(L.id + '.json') ?? { joues: [], ignores: [] };
    // Historique fourni avec le site (source qui limite les lectures) : seuls les matchs suivants restent à lire
    const depart = L.source && new URL(`./depart-${L.id}.json`, import.meta.url);
    if (depart && fs.existsSync(depart)) { const la = new Set(db.joues.map(m => m.id)); for (const m of JSON.parse(fs.readFileSync(depart, 'utf8'))) if (!la.has(m.id)) db.joues.push(m); }
    // Matchs récents de football enregistrés avant l'ajout des cartons rouges : relus une fois
    const revoir = new Set(db.joues.filter(m => L.sport === 'foot' && !m.R && Date.now() - new Date(m.d) < 8 * 864e5).map(m => m.id));
    const connus = new Set([...db.joues.map(m => m.id).filter(id => !revoir.has(id)), ...db.ignores]);
    const evs = [], prem = db.debut === L.debut ? new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 7) : L.debut;
    const src = SOURCES[L.source], hote = () => src ? src.hotes.some(h => refus.has(h)) : refus.has(ESPN);
    const liste = src ? await src.lister(L, json, db.debut === L.debut, fin) : null;
    if (!src) for (let [y, mo] = prem.split('-').map(Number); new Date(Date.UTC(y, mo - 1, 1)) <= fin; mo === 12 ? (y++, mo = 1) : mo++)
      evs.push(...((await json(`${API}/${L.path}/scoreboard?dates=${y}${String(mo).padStart(2, '0')}&limit=500`)).events ?? []));
    const bons = [...new Map(evs.map(e => [e.id, e])).values()].filter(e => L.sport === 'foot' || e.season?.type === 2);
    const nouveaux = src ? liste.filter(e => e.fini && !connus.has(e.id)).map(({ fini, avenir, ...m }) => m) : bons.filter(e => e.status.type.completed && !/POSTPONED|CANCEL|ABANDON|FORFEIT/.test(e.status.type.name) && !connus.has(e.id));
    db.avenir = src ? liste.filter(e => e.avenir).map(({ fini, avenir, ...m }) => m) : bons.filter(e => e.status.type.state === 'pre' && new Date(e.date) <= fin && !/POSTPONED|CANCEL/.test(e.status.type.name)).map(base);
    let k = 0, erreurs = 0;
    const file = nouveaux.slice(0, Math.min(reste, process.env.TOUT ? 1e4 : src?.max ?? 1e4)), partiel = file.length < nouveaux.length; reste -= file.length;
    await Promise.all(Array.from({ length: src?.fils ?? 4 }, async () => {
      for (let e; !hote() && (e = file.shift());) {
        await pause(src?.pause ?? 200);
        try {
          const x = src && await src.detail(e, json), r = src ? x && { ...e, ...x, ou: null } : extraire(L.sport, base(e), await json(`${API}/${L.path}/summary?event=${e.id}`));
          if (r && revoir.has(e.id)) db.joues = db.joues.filter(m => m.id !== e.id);
          if (r) db.joues.push(r); else if (!revoir.has(e.id)) db.ignores.push(e.id);
        } catch (x) { erreurs++; if (erreurs < 4) console.error('  !', x.message); }
        if (++k % 100 === 0) { console.log(`  ${L.nom} ${k}/${nouveaux.length}`); ecrire(L.id + '.json', db); }
      }
    }));
    const manque = nouveaux.length - (k - erreurs); // championnat complet (ou presque, pour une source lente) : il peut être affiché
    if (!erreurs && !partiel && !hote() || src && manque <= .03 * db.joues.length) db.debut = L.debut;
    db.absents = {};
    try {
      if (L.sport !== 'foot' && !src) for (const t of (await json(`${API}/${L.path}/injuries`)).injuries ?? [])
        for (const i of t.injuries ?? []) db.absents[i.athlete?.displayName] = i.status;
    } catch (x) { console.error('  ! blessures indisponibles', x.message); }
    await coachs(L, db);
    db.joues.sort((a, b) => a.d < b.d ? -1 : 1); db.maj = new Date().toISOString();
    ecrire(L.id + '.json', db);
    console.log(`${L.nom} : ${db.joues.length} matchs joués, ${db.avenir.length} à venir, +${k - erreurs} nouveaux${erreurs ? `, ${erreurs} erreurs` : ''}, ${db.ignores.length} sans stats${db.debut === L.debut ? '' : ' (incomplet)'}`);
  } catch (e) { echecs++; console.error(`! ${L.nom} non mis à jour : ${e.message}`); }
  if (echecs === LIGUES.length) throw new Error('Aucun championnat mis à jour');
}
if (process.argv[1]?.endsWith('collecte.mjs')) await collecter();
