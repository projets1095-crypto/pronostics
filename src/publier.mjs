// Version en ligne : un tour complet puis écriture du site statique dans site/ (lancé par GitHub Actions).
import fs from 'node:fs'; import { cycle, RACINE } from './cycle.mjs';
const cotes = await cycle(console.log), site = new URL('site/', RACINE); fs.mkdirSync(site, { recursive: true });
fs.copyFileSync(new URL('src/page.html', RACINE), new URL('index.html', site)); for (const f of ['modele.mjs', 'selection.mjs']) fs.copyFileSync(new URL('src/' + f, RACINE), new URL(f, site));
for (const f of ['pronostics', 'reglage', 'journal', 'cotes', 'resultats']) { const s = new URL(`data/${f}.json`, RACINE); fs.writeFileSync(new URL(f + '.json', site), fs.existsSync(s) ? fs.readFileSync(s) : 'null'); }
const t = Date.now(); fs.writeFileSync(new URL('etat.json', site), JSON.stringify({ version: t, encours: '', derniere: new Date(t).toISOString(), prochaine: new Date(t + 36e5).toISOString(), erreur: null, cotes, enLigne: true }));
