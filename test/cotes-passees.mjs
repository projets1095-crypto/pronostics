// Relève les cotes passées (gratuites) de 1xBet, Melbet et betPawa sur les matchs déjà joués, pour tester le système contre de vrais prix.
// Usage : node test/cotes-passees.mjs <dossier de sortie>. Reprend là où il s'était arrêté.
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { execFileSync } from 'node:child_process';
import { LIGUES } from '../src/config.mjs'; import { cle, commun } from '../src/cotes.mjs';
const S = process.argv[2], API = 'https://api.oddspapi.io/v4', LIVRES = ['1xbet', 'melbet', 'betpawa.cm'], RESERVE = 60, ASSEZ = 2200, FIN = Date.now() + (+process.env.MINUTES || 330) * 6e4, PAR = 100;
const RYTHME = +process.env.RYTHME || 3100, t0 = Date.now();
const lire = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } }, pause = ms => new Promise(r => setTimeout(r, ms));
const E = { debut: new Date().toISOString(), lus: 0, avecCotes: 0, vides: 0, erreurs: {}, octets: 0 };
const envoyer = fini => { E.maj = new Date().toISOString(); E.fini = fini; E.minutes = Math.round((Date.now() - t0) / 6e4); fs.writeFileSync(path.join(S, 'etat.json'), JSON.stringify(E, null, 1));
  if (process.env.ENVOI) try { execFileSync('bash', [process.env.ENVOI, S], { stdio: 'ignore' }); } catch { console.log('envoi raté, nouvel essai plus tard'); } };
async function api(chemin, q) { // les messages ne contiennent jamais l'adresse : elle porte la clé
  for (let i = 0; ; i++) {
    let r; try { r = await fetch(`${API}/${chemin}?${new URLSearchParams({ ...q, apiKey: cle() })}`, { signal: AbortSignal.timeout(60000) }); if (r.ok) { const t = await r.text(); E.octets += t.length; return JSON.parse(t); } } catch { r = null; }
    const e = r ? (await r.json().catch(() => ({}))).error ?? {} : {}, code = e.code ?? (r ? 'HTTP ' + r.status : 'réseau');
    if (r?.status === 404) return null;
    if (code === 'REQUEST_LIMIT_EXCEEDED' || r?.status === 401 || r?.status === 403 || i >= 3 || (r && r.status < 500 && r.status !== 429)) throw Object.assign(new Error(code), { code, stop: code === 'REQUEST_LIMIT_EXCEEDED' || r?.status === 401 });
    await pause((e.retryMs ?? 3000) + 500);
  }
}
const reste = async () => { const a = await api('account', {}), s = a.subscriptions?.find(s => s.is_active) ?? a.subscriptions?.[0]; return s ? s.request_limit - s.request_count : 0; };

async function main() {
  const ref = lire('data/cotes-ref.json', null); if (!ref) throw new Error('liste des marchés absente');
  E.resteAvant = await reste(); console.log('demandes restantes', E.resteAvant);
  // 1. Matchs du fournisseur : une demande par compétition, gardés pour ne jamais la refaire
  const F = lire(path.join(S, 'matchs.json'), {}); let dispo = E.resteAvant;
  for (const L of LIGUES) { const t = ref.tournois[L.id]; if (!t || F[L.id]) continue; if (dispo <= RESERVE) { E.erreurs['quota gardé pour le site'] = (E.erreurs['quota gardé pour le site'] ?? 0) + 1; continue; }
    await pause(1000); dispo--; try { const l = await api('fixtures', { tournamentId: t, statusId: 2, from: '2026-01-01T00:00:00Z' }) ?? []; F[L.id] = l.map(f => [f.fixtureId, f.startTime, f.participant1Name, f.participant2Name, f.trueStartTime]); fs.writeFileSync(path.join(S, 'matchs.json'), JSON.stringify(F)); }
    catch (e) { E.erreurs[L.id + ' ' + e.code] = 1; if (e.stop) throw e; } }
  // 2. Relier à nos matchs
  const faits = new Set(); let part = 0;
  for (const f of fs.readdirSync(S)) if (/^p-\d+\.gz$/.test(f)) { part = Math.max(part, +f.slice(2, 5) + 1); for (const l of zlib.gunzipSync(fs.readFileSync(path.join(S, f))).toString().split('\n')) if (l) faits.add(JSON.parse(l).id); }
  const files = []; E.relies = {};
  for (const L of LIGUES) {
    const J = lire(`data/${L.id}.json`, { joues: [] }).joues, l = [], c = {}, parJour = new Map(); for (const f of F[L.id] ?? []) { const j = f[1].slice(0, 10); (parJour.get(j) ?? parJour.set(j, []).get(j)).push(f); }
    for (const m of J) {
      const pret = (c[m.h.id] ?? 0) >= 5 && (c[m.a.id] ?? 0) >= 5 || L.coupe; for (const t of [m.h.id, m.a.id]) c[t] = (c[t] ?? 0) + 1; if (!pret) continue;
      const d = new Date(m.d), v = [-1, 0, 1].flatMap(k => parJour.get(new Date(+d + k * 864e5).toISOString().slice(0, 10)) ?? []).filter(f => Math.abs(new Date(f[1]) - d) < 3 * 36e5);
      const b = v.map(f => [commun(f[2], m.h.n) + commun(f[3], m.a.n), f]).sort((x, y) => y[0] - x[0])[0]; if (b && b[0] >= .9) l.push({ id: m.id, li: L.id, d: m.d, f: b[1] });
    }
    E.relies[L.id] = `${l.length}/${(F[L.id] ?? []).length}`; files.push(l.reverse().filter(x => !faits.has(x.id)));
  }
  console.log('reliés', JSON.stringify(E.relies));
  // 3. Cotes : les plus récents d'abord, à tour de rôle entre compétitions
  const T = []; for (let i = 0; files.some(l => i < l.length); i++) for (const l of files) if (l[i]) T.push(l[i]);
  E.total = T.length; E.dejaFaits = faits.size; envoyer(false); let lot = [], suite = 0;
  const garder = () => { if (lot.length) { fs.writeFileSync(path.join(S, `p-${String(part++).padStart(3, '0')}.gz`), zlib.gzipSync(lot.join('\n'))); lot = []; } };
  for (const x of T) {
    if (Date.now() > FIN || faits.size + E.lus >= ASSEZ) break; // assez de matchs pour conclure, inutile de charger davantage le fournisseur
    const debut = Date.now();
    try {
      const r = await api('historical-odds', { fixtureId: x.f[0], bookmakers: LIVRES.join(',') }), o = {}; suite = 0; E.lus++;
      const t = Math.min(+new Date(x.f[1]), +new Date(x.f[4] ?? x.f[1]) || Infinity), H = [t - 24 * 36e5, t - 3 * 36e5, t - 5 * 6e4]; // 24 h, 3 h et 5 min avant
      for (const [b, B] of Object.entries(r?.bookmakers ?? {})) for (const mk of Object.values(B.markets ?? {})) for (const [oid, u] of Object.entries(mk.outcomes ?? {})) {
        const m = ref.marches[oid], h = u.players?.['0']; if (!m || m[1] === 'J' || !Array.isArray(h)) continue;
        const s = h.map(y => [+new Date(y.createdAt), y.price, y.active]).filter(y => y[0] <= H[2]).sort((a, c) => a[0] - c[0]);
        const p = H.map(z => { const y = s.findLast(y => y[0] <= z); return y && y[2] !== false && y[1] > 1 ? y[1] : 0; }); if (p.some(Boolean)) (o[b] ??= {})[m.join('|')] = p;
      }
      if (Object.keys(o).length) { E.avecCotes++; for (const b in o) E['matchs ' + b] = (E['matchs ' + b] ?? 0) + 1; } else E.vides++;
      lot.push(JSON.stringify({ id: x.id, li: x.li, d: x.d, o }));
    } catch (e) { E.erreurs[e.code ?? e.message] = (E.erreurs[e.code ?? e.message] ?? 0) + 1; if (e.stop || ++suite >= 15) break; }
    if (lot.length >= PAR || (part === 0 && lot.length >= 20)) { garder(); envoyer(false); console.log(E.lus, 'lus', E.avecCotes, 'avec cotes'); }
    await pause(Math.max(0, RYTHME - (Date.now() - debut)));
  }
  garder(); E.resteApres = await reste().catch(() => null); envoyer(true); console.log(JSON.stringify(E));
}
try { await main(); } catch (e) { E.arret = String(e.code ?? e.message).slice(0, 120); console.log('Arrêt :', E.arret); envoyer(true); }
