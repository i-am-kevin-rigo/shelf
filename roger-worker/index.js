// Lock CORS to YOUR own deployed origins (Firebase Hosting domains + localhost).
const ALLOWED_ORIGINS = [
  'https://YOUR_PROJECT.web.app',
  'https://YOUR_PROJECT.firebaseapp.com',
  'http://localhost:3000',
];

function corsHeaders(req) {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Content-Type': 'application/json',
  };
}

// ---- TMDB (films + series) ----
async function tmdbSearch(env, kind, q) {
  const r = await fetch(`https://api.themoviedb.org/3/search/${kind}?api_key=${env.TMDB_KEY}&query=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error('tmdb ' + r.status);
  const d = await r.json();
  return (d.results || []).slice(0, 8).map(x => ({
    id: x.id,
    type: kind === 'tv' ? 'series' : 'movie',
    title: x.title || x.name || '',
    year: ((x.release_date || x.first_air_date) || '').slice(0, 4),
    cover: x.poster_path ? `https://image.tmdb.org/t/p/w342${x.poster_path}` : '',
    backdrop: x.backdrop_path ? `https://image.tmdb.org/t/p/w1280${x.backdrop_path}` : '',
  }));
}
async function tmdbDetails(env, kind, id) {
  const r = await fetch(`https://api.themoviedb.org/3/${kind}/${id}?api_key=${env.TMDB_KEY}&append_to_response=credits`);
  if (!r.ok) throw new Error('tmdb ' + r.status);
  const d = await r.json();
  let creator = '';
  if (kind === 'movie') {
    const dir = ((d.credits && d.credits.crew) || []).find(c => c.job === 'Director');
    creator = dir ? dir.name : '';
  } else {
    creator = (d.created_by || []).map(c => c.name).filter(Boolean)[0]
      || ((d.networks || [])[0] || {}).name || '';
  }
  return {
    creator,
    year: ((d.release_date || d.first_air_date) || '').slice(0, 4),
    cover: d.poster_path ? `https://image.tmdb.org/t/p/w342${d.poster_path}` : '',
    backdrop: d.backdrop_path ? `https://image.tmdb.org/t/p/w1280${d.backdrop_path}` : '',
    genres: (d.genres || []).map(g => g.name),
  };
}

// ---- RAWG (games) ----
async function rawgSearch(env, q) {
  const r = await fetch(`https://api.rawg.io/api/games?key=${env.RAWG_KEY}&search=${encodeURIComponent(q)}&page_size=8`);
  if (!r.ok) throw new Error('rawg ' + r.status);
  const d = await r.json();
  return (d.results || []).map(x => ({
    id: x.id,
    type: 'game',
    title: x.name,
    year: (x.released || '').slice(0, 4),
    cover: x.background_image || '',
    backdrop: x.background_image || '',
  }));
}
async function rawgDetails(env, id) {
  const r = await fetch(`https://api.rawg.io/api/games/${id}?key=${env.RAWG_KEY}`);
  if (!r.ok) throw new Error('rawg ' + r.status);
  const d = await r.json();
  return {
    creator: ((d.developers || [])[0] || {}).name || ((d.publishers || [])[0] || {}).name || '',
    year: (d.released || '').slice(0, 4),
    cover: d.background_image || '',
    backdrop: d.background_image_additional || d.background_image || '',
    genres: (d.genres || []).map(g => g.name),
  };
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const cors = corsHeaders(req);
    const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: cors });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });

    // Normalized metadata search — keeps TMDB/RAWG keys server-side.
    if (url.pathname === '/search') {
      const type = (url.searchParams.get('type') || '').trim();
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) return json({ results: [] });
      try {
        let results;
        if (type === 'game') results = await rawgSearch(env, q);
        else if (type === 'movie') results = await tmdbSearch(env, 'movie', q);
        else if (type === 'series') results = await tmdbSearch(env, 'tv', q);
        else return json({ error: 'unknown type' }, 400);
        return json({ results });
      } catch (e) {
        return json({ error: String((e && e.message) || e) }, 502);
      }
    }

    // Enriched details for one picked result (director / creator / developer, backdrop).
    if (url.pathname === '/details') {
      const type = (url.searchParams.get('type') || '').trim();
      const id = (url.searchParams.get('id') || '').trim();
      if (!id) return json({});
      try {
        let det;
        if (type === 'game') det = await rawgDetails(env, id);
        else if (type === 'movie') det = await tmdbDetails(env, 'movie', id);
        else if (type === 'series') det = await tmdbDetails(env, 'tv', id);
        else return json({ error: 'unknown type' }, 400);
        return json(det);
      } catch (e) {
        return json({ error: String((e && e.message) || e) }, 502);
      }
    }

    return new Response(JSON.stringify({ ok: true, service: 'roger-worker' }), { headers: cors });
  },
};
