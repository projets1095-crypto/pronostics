// Autres sources publiques que ESPN : Euroligue (site officiel) et KHL (données de l'application officielle).
// lister : matchs de la période, au format commun ; detail : statistiques complètes d'un match terminé.
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const iso = d => new Date(d).toISOString().replace(/:\d\d\.\d{3}Z$/, 'Z');
const nomPropre = s => { const [a, b = ''] = s.toLowerCase().split(',').map(x => x.trim()); return `${b} ${a}`.trim().replace(/(^|[\s'-])\p{L}/gu, c => c.toUpperCase()); };

const EL = 'https://api-live.euroleague.net/v2/competitions/E/seasons', KHL = 'https://khl.api.webcaster.pro/api/khl_mobile';
const equipeKHL = t => ({ id: 'K' + t.id, n: /^(dinamo|dynamo)\b/i.test(t.name) ? `${t.name.split(' ')[0]} ${t.location}` : t.name, ab: t.name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase(), l: t.image });

export const SOURCES = {
  euroligue: {
    hotes: ['api-live.euroleague.net', 'live.euroleague.net'], fils: 1, pause: 3000, max: 40, // lecture lente, par lots : le site le demande
    async lister(L, json, complet, fin) {
      const an = new Date().getUTCMonth() >= 7 ? new Date().getUTCFullYear() : new Date().getUTCFullYear() - 1, out = [];
      for (const s of complet ? [an] : [an - 1, an]) for (const g of (await json(`${EL}/E${s}/games?limit=500`)).data ?? []) {
        if (!g.utcDate || g.utcDate.slice(0, 7) < L.debut || !g.local?.club || !g.road?.club) continue;
        const eq = t => ({ id: t.club.code, n: t.club.name, ab: t.club.tvCode ?? t.club.code, l: t.club.images?.crest });
        out.push({ id: `E${s}-${g.gameCode}`, d: iso(g.utcDate), h: eq(g.local), a: eq(g.road), fini: g.played, avenir: !g.played && new Date(g.utcDate) > Date.now() && new Date(g.utcDate) <= fin });
      }
      return out;
    },
    async detail(m, json) {
      const [s, c] = m.id.split('-'), b = await json(`https://live.euroleague.net/api/Boxscore?gamecode=${c}&seasoncode=${s}`);
      if (b.Live || b.Stats?.length !== 2 || b.ByQuarter?.length !== 2) return null;
      if (b.Stats[0].PlayersStats[0]?.Team?.trim() !== m.h.id || b.Stats[1].PlayersStats[0]?.Team?.trim() !== m.a.id) return null; // ordre des équipes incertain : on n'utilise pas
      const S = {}, T = b.Stats.map(x => x.totr), Q = b.ByQuarter;
      if (!T.every(t => num(t.Points) > 30)) return null;
      for (let q = 1; q < 5; q++) S['points.Q' + q] = Q.map(x => num(x['Quarter' + q]));
      S['points.H1'] = [0, 1].map(i => S['points.Q1'][i] + S['points.Q2'][i]); S['points.H2'] = [0, 1].map(i => S['points.Q3'][i] + S['points.Q4'][i]);
      const B = { points: 'Points', trois: 'FieldGoalsMade3', rebonds: 'TotalRebounds', passes: 'Assistances', interceptions: 'Steals', contres: 'BlocksFavour', pertes: 'Turnovers', fautes: 'FoulsCommited' };
      for (const k in B) S[k + '.M'] = T.map(t => num(t[B[k]]));
      const pl = b.Stats.flatMap((x, i) => x.PlayersStats.flatMap(p => { const [mm, ss] = String(p.Minutes).split(':'), min = num(mm) + num(ss) / 60; return min ? [[p.Player_ID.trim(), nomPropre(p.Player), i, p.IsStarter ? 1 : 0, '', +min.toFixed(1), Object.fromEntries(['points', 'rebonds', 'passes', 'trois', 'interceptions', 'contres'].map(k => [k, num(p[B[k]])]))]] : []; }));
      return { S, pl };
    },
  },
  khl: {
    hotes: ['khl.api.webcaster.pro'], fils: 2, pause: 600, max: 200,
    async lister(L, json, complet, fin) {
      const de = Math.floor((complet ? Date.now() - 5 * 864e5 : Date.parse(L.debut + '-01')) / 1000), out = new Map();
      for (let p = 1; p < 80; p++) {
        const l = await json(`${KHL}/events_v2?q%5Bstart_at_gt_time_from_unixtime%5D=${de}&q%5Bstart_at_lt_time_from_unixtime%5D=${Math.floor(fin / 1000)}&order_direction=asc&locale=en&page=${p}`), avant = out.size;
        for (const { event: e } of l) if (/^Regular/.test(e.stage_name) && !e.not_regular && e.team_a && e.team_b)
          out.set(e.id, { id: 'K' + e.id, d: iso(e.event_start_at), h: equipeKHL(e.team_a), a: equipeKHL(e.team_b), fini: e.game_state_key === 'finished', avenir: e.game_state_key === 'not_yet_started' && e.event_start_at > Date.now() });
        if (l.length < 16 || (out.size === avant && p > 3)) break;
      }
      return [...out.values()];
    },
    async detail(m, json) {
      const e = (await json(`${KHL}/event_v2.json?id=${m.id.slice(1)}&locale=en`)).event, T = [e.team_a, e.team_b], S = {}, z = e.scores;
      if (e.game_state_key !== 'finished' || !z?.third_period || !T.every(t => t.shots > 5)) return null;
      ['first', 'second', 'third'].forEach((n, i) => { S[`buts.P${i + 1}`] = z[n + '_period'].split(':').map(num); });
      S['buts.M'] = [0, 1].map(i => S['buts.P1'][i] + S['buts.P2'][i] + S['buts.P3'][i]);
      for (const [k, c] of Object.entries({ tirs: 'shots', mises: 'hits', bloques: 'bls', penalites: 'pim' })) S[k + '.M'] = T.map(t => num(t[c]));
      const pl = T.flatMap((t, i) => (t.players ?? []).flatMap(p => { const v = Object.fromEntries((p.match_stats ?? []).map(x => [x.id, num(x.val)])); return p.role_key === 'goaltender' || !v.toi ? [] : [['K' + p.id, p.name.split(' ').slice(1).concat(p.name.split(' ')[0]).join(' '), i, 0, /^def/.test(p.role_key) ? 'D' : 'C', +v.toi.toFixed(1), { tirs: v.shots ?? 0, mises: v.hits ?? 0, bloques: v.bls ?? 0 }]]; }));
      return { S, pl };
    },
  },
};
