// Ligues suivies. Pour en ajouter une : copier une ligne et mettre le code ESPN de la ligue.
export const LIGUES = [
  { id: 'eng.1', sport: 'foot', path: 'soccer/eng.1', nom: 'Premier League', debut: '2026-03' },
  { id: 'esp.1', sport: 'foot', path: 'soccer/esp.1', nom: 'La Liga', debut: '2026-03' },
  { id: 'ita.1', sport: 'foot', path: 'soccer/ita.1', nom: 'Serie A', debut: '2026-03' },
  { id: 'ger.1', sport: 'foot', path: 'soccer/ger.1', nom: 'Bundesliga', debut: '2026-03' },
  { id: 'fra.1', sport: 'foot', path: 'soccer/fra.1', nom: 'Ligue 1', debut: '2026-03' },
  { id: 'nba', sport: 'basket', path: 'basketball/nba', nom: 'NBA', debut: '2026-10' },
  { id: 'nhl', sport: 'hockey', path: 'hockey/nhl', nom: 'NHL', debut: '2026-10' },
  { id: 'por.1', sport: 'foot', path: 'soccer/por.1', nom: 'Liga Portugal', debut: '2026-03' },
  { id: 'ned.1', sport: 'foot', path: 'soccer/ned.1', nom: 'Eredivisie', debut: '2026-03' },
  { id: 'eng.2', sport: 'foot', path: 'soccer/eng.2', nom: 'Championship', debut: '2026-03' },
  { id: 'bel.1', sport: 'foot', path: 'soccer/bel.1', nom: 'Pro League belge', debut: '2026-03' },
  { id: 'tur.1', sport: 'foot', path: 'soccer/tur.1', nom: 'Süper Lig', debut: '2026-03' },
  { id: 'sco.1', sport: 'foot', path: 'soccer/sco.1', nom: 'Premiership écossaise', debut: '2026-03' },
  { id: 'ksa.1', sport: 'foot', path: 'soccer/ksa.1', nom: 'Saudi Pro League', debut: '2026-03' },
  { id: 'esp.2', sport: 'foot', path: 'soccer/esp.2', nom: 'La Liga 2', debut: '2026-03' },
  // Coupes : force des équipes calculée sur tous leurs matchs, championnat compris
  { id: 'uefa.champions', sport: 'foot', pf: 'coupe', coupe: true, path: 'soccer/uefa.champions', nom: 'Ligue des champions', debut: '2026-03' },
  { id: 'uefa.europa', sport: 'foot', pf: 'coupe', coupe: true, path: 'soccer/uefa.europa', nom: 'Ligue Europa', debut: '2026-03' },
  { id: 'euroligue', sport: 'basket', pf: 'euroligue', source: 'euroligue', nom: 'Euroligue', debut: '2026-01' },
  { id: 'khl', sport: 'hockey', pf: 'khl', source: 'khl', nom: 'KHL', debut: '2026-09' },
];
export const JOURS_A_VENIR = 10;
