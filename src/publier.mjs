// Version en ligne : un tour complet puis écriture du site statique dans site/ (lancé par GitHub Actions).
import fs from 'node:fs'; import { createHash } from 'node:crypto'; import { cycle, RACINE } from './cycle.mjs';
const cotes = await cycle(console.log), site = new URL('site/', RACINE); fs.mkdirSync(site, { recursive: true });
// Numéro de version du site : la page le compare à etat.json et se recharge seule quand il change. Les modules le portent dans leur adresse, pour ne jamais mélanger deux versions
const src = ['page.html', 'modele.mjs', 'selection.mjs'].map(f => [f, fs.readFileSync(new URL('src/' + f, RACINE), 'utf8')]), page = createHash('sha256').update(src.map(x => x[1]).join('')).digest('hex').slice(0, 10);
for (const [f, t] of src) fs.writeFileSync(new URL(f === 'page.html' ? 'index.html' : f, site), t.replace(/(from '\.\/(?:modele|selection)\.mjs)'/g, `$1?v=${page}'`).replace('name="version" content=""', `name="version" content="${page}"`));
for (const f of ['pronostics', 'reglage', 'journal', 'cotes', 'resultats']) { const s = new URL(`data/${f}.json`, RACINE); fs.writeFileSync(new URL(f + '.json', site), fs.existsSync(s) ? fs.readFileSync(s) : 'null'); }
const t = Date.now(); fs.writeFileSync(new URL('etat.json', site), JSON.stringify({ version: t, page, encours: '', derniere: new Date(t).toISOString(), prochaine: new Date(t + 36e5).toISOString(), erreur: null, cotes, enLigne: true }));
