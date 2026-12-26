// Un tour complet : nouveaux matchs, réglage quotidien, pronostics, cotes.
import fs from 'node:fs'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { releverCotes } from './cotes.mjs'; import { charger } from './reglage.mjs'; import { suivre } from './suivi.mjs';
export const RACINE = new URL('..', import.meta.url);
export const lire = f => { try { return JSON.parse(fs.readFileSync(new URL(f, RACINE), 'utf8')); } catch { return null; } };
const lancer = f => new Promise((ok, ko) => { const p = spawn(process.execPath, [fileURLToPath(new URL('src/' + f, RACINE))], { stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true }); p.on('error', ko); p.on('exit', c => c ? ko(new Error(f + ' a échoué')) : ok()); });
export async function cycle(dire = () => {}) {
  dire('Lecture des nouveaux matchs'); await lancer('collecte.mjs');
  const r = lire('data/reglage.json');
  if (!r || !r.equipes.foot['rouges.M'] || !r.v2 || charger().some(l => !r.ligues?.includes(l.id)) || Date.now() - new Date(r.date) > 864e5) { dire('Réglage des algorithmes'); await lancer('reglage.mjs'); }
  dire('Calcul des pronostics'); await lancer('prevision.mjs');
  dire('Cotes 1xBet, Melbet et betPawa'); const c = await releverCotes(lire('data/pronostics.json').matchs);
  suivre(); return c;
}
