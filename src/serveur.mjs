// Fonctionne en continu sur ce PC. Page sur http://localhost:4321 (ce PC uniquement).
import http from 'node:http'; import fs from 'node:fs';
import { cycle, RACINE } from './cycle.mjs';
const PORT = 4321, MINUTES = 15;
const J = f => [`data/${f}.json`, 'application/json'];
const F = { '/': ['src/page.html', 'text/html'], '/modele.mjs': ['src/modele.mjs', 'text/javascript'], '/selection.mjs': ['src/selection.mjs', 'text/javascript'], '/pronostics.json': J('pronostics'), '/reglage.json': J('reglage'), '/journal.json': J('journal'), '/cotes.json': J('cotes'), '/resultats.json': J('resultats') };
const etat = { version: 0, encours: '', derniere: null, prochaine: null, erreur: null, cotes: { etat: 'cle-absente' } };
async function boucle() {
  for (;;) {
    try { etat.cotes = await cycle(x => etat.encours = x); etat.erreur = null; etat.derniere = new Date().toISOString(); }
    catch (e) { etat.erreur = e.message; console.error(e.message); }
    etat.encours = ''; etat.version++; etat.prochaine = new Date(Date.now() + MINUTES * 6e4).toISOString();
    await new Promise(r => setTimeout(r, MINUTES * 6e4));
  }
}
http.createServer((q, r) => {
  const u = q.url.split('?')[0]; r.setHeader('Cache-Control', 'no-store');
  if (u === '/etat.json') { r.setHeader('Content-Type', 'application/json'); return r.end(JSON.stringify(etat)); }
  const f = F[u]; if (!f) { r.statusCode = 404; return r.end(); }
  fs.readFile(new URL(f[0], RACINE), (e, b) => { r.setHeader('Content-Type', f[1] + '; charset=utf-8'); r.end(e ? (f[1].includes('json') ? 'null' : '') : b); });
}).listen(PORT, '127.0.0.1', () => { console.log(`Pronostics : http://localhost:${PORT}`); boucle(); });
