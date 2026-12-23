// Movie Night – Míša & Jon's "what shall we watch?" site.
// Everything is saved in this browser (localStorage). Use Settings → Backup to move it.
{
  const API = 'https://api.themoviedb.org/3';
  const IMG = 'https://image.tmdb.org/t/p/';
  const LS = { key: 'mn.key', data: 'mn.data', lib: 'mn.lib' };
  const WEEK = 7 * 864e5, DAY = 864e5;

  // ---------- small helpers ----------
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const yearOf = s => parseInt(String(s || '').slice(0, 4)) || null;
  const keyOf = t => t ? t.type + ':' + t.id : '';
  const mins = m => !m ? '' : m >= 60 ? Math.floor(m / 60) + 'h ' + (m % 60 ? (m % 60) + 'm' : '') : m + 'm';

  // ---------- saved state ----------
  let apiKey = load(LS.key, '');
  let data = load(LS.data, null);
  if (!data) {
    data = {
      items: (window.STARTER_LIST || []).map((s, i) => newItem(s, 's' + i)),
      services: [],        // provider ids Míša & Jon pay for
      providerList: [],    // NZ providers from TMDB
      providerTs: 0,
      seeded: (window.STARTER_LIST || []).map(s => (s.q || '').toLowerCase() + '|' + (s.year || ''))
    };
    (window.STARTER_LIST || []).forEach((s, ix) => { if (s.status) data.items[ix].status = s.status; });
    save(LS.data, data);
  }
  let lib = load(LS.lib, { items: [], ts: 0, svc: '' });
  if (lib.items.length && lib.items[0].lang === undefined) lib.ts = 0;

  function newItem(s, id) {
    return {
      id: id || 'i' + Date.now() + Math.random().toString(36).slice(2, 6),
      q: s.q, year: s.year || null, hint: s.hint || '', label: s.label || '', czech: !!s.czech,
      status: 'towatch', star: false, votes: { misa: null, jon: null }, note: '', ep: null, added: Date.now(),
      tmdb: null, prov: null, match: 'pending', candidates: [], over: {}
    };
  }
  // Add any titles from starter-list.js this browser hasn't seen yet (never re-adds removed ones).
  {
    const sk = s => (s.q || '').toLowerCase() + '|' + (s.year || '');
    if (!data.seeded) data.seeded = (window.STARTER_LIST || []).slice(0, 54).map(sk); // the first batch
    const seen = new Set(data.seeded);
    const fresh = (window.STARTER_LIST || []).filter(s => !seen.has(sk(s)));
    if (fresh.length) {
      const now = Date.now();
      fresh.forEach((s, ix) => {
        const it = newItem(s, 'b' + now + '-' + ix);
        if (s.status) it.status = s.status;
        it.added = now - ix; // keeps your list's order when sorted by "Recently added"
        data.items.push(it);
        data.seeded.push(sk(s));
      });
      save(LS.data, data);
    }
  }

  // Titles saved before "date added" existed: keep the list's current order (top = newest).
  if (data.items.some(i => !i.added)) {
    const n = data.items.length;
    data.items.forEach((i, ix) => { if (!i.added) i.added = n - ix; });
    save(LS.data, data);
  }
  const persist = () => save(LS.data, data);

  // ---------- what's on screen ----------
  const ui = {
    tab: ['decide', 'library', 'watch'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'decide',
    kind: 'any', weight: 'any', mood: 'any', off: [], notStreaming: false,
    libF: 'all', libKind: 'any', status: 'towatch', busy: '', error: '',
    lang: 'any', showSeen: false, starOnly: false, moreOpen: false, wq: '', wKind: 'any', wLang: 'any', limit: 25, dSort: load('mn.dSort', 'match'), wSort: load('mn.wSort', 'added-new')
  };

  // ---------- TMDB ----------
  async function tm(path, params = {}) {
    const u = new URL(API + path);
    const k = apiKey.trim();
    const headers = { accept: 'application/json' };
    if (k.length > 40) headers.Authorization = 'Bearer ' + k; else params.api_key = k;
    for (const [a, b] of Object.entries(params)) if (b != null && b !== '') u.searchParams.set(a, b);
    const r = await fetch(u, { headers });
    if (r.status === 401) throw new Error('badkey');
    if (!r.ok) throw new Error('TMDB error ' + r.status);
    return r.json();
  }

  // Search that forgives small differences: "Friday Night Dinners" still finds "Friday Night Dinner".
  async function searchTitles(q) {
    const words = q.trim().split(/\s+/);
    const tries = [q.trim()];
    const singular = words.map(w => w.length > 3 && /s$/i.test(w) && !/ss$/i.test(w) ? w.slice(0, -1) : w).join(' ');
    if (singular !== q.trim()) tries.push(singular);
    if (/^the\s/i.test(q.trim())) tries.push(q.trim().replace(/^the\s+/i, ''));
    if (words.length > 2) tries.push(words.slice(0, -1).join(' '));
    const seen = new Set(), out = [];
    for (const t of tries) {
      const r = await tm('/search/multi', { query: t, include_adult: 'false', language: 'en-NZ' });
      for (const x of r.results || []) {
        if ((x.media_type === 'movie' || x.media_type === 'tv') && !seen.has(x.media_type + x.id)) { seen.add(x.media_type + x.id); out.push(x); }
      }
      if (out.length) break;
    }
    return out;
  }

  const slim = r => ({
    type: r.media_type, id: r.id, title: r.title || r.name,
    year: yearOf(r.release_date || r.first_air_date), poster: r.poster_path
  });

  async function fetchDetails(type, id) {
    const d = await tm(`/${type}/${id}`, { append_to_response: 'watch/providers', language: 'en-NZ' });
    const nz = (d['watch/providers'] && d['watch/providers'].results && d['watch/providers'].results.NZ) || {};
    const seen = new Set(), stream = [];
    for (const p of [...(nz.flatrate || []), ...(nz.free || []), ...(nz.ads || [])]) {
      if (!seen.has(p.provider_id)) { seen.add(p.provider_id); stream.push({ id: p.provider_id, name: p.provider_name }); }
    }
    return {
      tmdb: {
        type, id, title: d.title || d.name,
        year: yearOf(d.release_date || d.first_air_date),
        poster: d.poster_path,
        runtime: d.runtime || null,
        epRuntime: (d.episode_run_time || [])[0] || (d.last_episode_to_air && d.last_episode_to_air.runtime) || null,
        seasons: d.number_of_seasons || null,
        genres: (d.genres || []).map(g => g.id),
        genreNames: (d.genres || []).map(g => g.name),
        overview: d.overview || '',
        lang: d.original_language || '',
        rating: d.vote_count >= 20 ? Math.round(d.vote_average * 10) / 10 : null,
        date: d.release_date || d.first_air_date || ''
      },
      prov: { stream, rent: !!((nz.rent || []).length || (nz.buy || []).length), link: nz.link || null, ts: Date.now() }
    };
  }

  async function applyMatch(it, type, id) {
    const d = await fetchDetails(type, id);
    it.tmdb = d.tmdb; it.prov = d.prov;
  }

  async function autoMatch(it) {
    const c = await searchTitles(it.q);
    const q = it.q.toLowerCase();
    const score = r => {
      let s = 0;
      const t = (r.title || r.name || '').toLowerCase(), o = (r.original_title || r.original_name || '').toLowerCase();
      if (t === q || o === q) s += 5;
      if (it.hint && r.media_type === it.hint) s += 3;
      const y = yearOf(r.release_date || r.first_air_date);
      if (it.year && y) s += y === it.year ? 4 : Math.abs(y - it.year) <= 1 ? 2 : 0;
      s += Math.min(2, (r.popularity || 0) / 50);
      return s;
    };
    c.sort((a, b) => score(b) - score(a));
    it.candidates = c.slice(0, 8).map(slim);
    if (!c.length) { it.match = 'notfound'; return; }
    await applyMatch(it, c[0].media_type, c[0].id);
    it.match = 'auto';
  }

  // If a title from starter-list.js turns out to be on the list already (say, added by hand),
  // drop the new copy. Only untouched copies whose year fits are dropped; the original is kept as is.
  function dropDouble(it) {
    if (!/^b\d/.test(it.id) || !it.tmdb || !it.year || !it.tmdb.year || Math.abs(it.year - it.tmdb.year) > 1) return;
    if (it.star || it.note || it.ep || it.status !== 'towatch' || it.votes.misa !== null || it.votes.jon !== null) return;
    if (sheetFor && sheetFor.id === it.id) return;
    if (data.items.some(o => o !== it && keyOf(o.tmdb) === keyOf(it.tmdb))) data.items = data.items.filter(o => o !== it);
  }

  // Match new titles and refresh old streaming info, a few at a time.
  let syncing = false, syncAgain = false;
  async function sync() {
    if (!apiKey) return;
    if (syncing) { syncAgain = true; return; }
    syncing = true;
    try {
      await loadProviders();
      const todo = data.items.filter(it => it.match === 'pending' || (it.tmdb && (!it.prov || Date.now() - it.prov.ts > WEEK || it.tmdb.lang === undefined || it.tmdb.rating === undefined)));
      let done = 0;
      const work = async it => {
        try {
          if (it.match === 'pending') { await autoMatch(it); dropDouble(it); }
          else await applyMatch(it, it.tmdb.type, it.tmdb.id);
        } catch (e) { if (e.message === 'badkey' || navigator.onLine === false) throw e; }
        done++;
        ui.busy = `Finding posters and streaming info… ${done} of ${todo.length}`;
        if (done % 4 === 0 || done === todo.length) { persist(); quietRender(); }
      };
      const queue = todo.slice();
      await Promise.all([0, 1, 2].map(async () => { while (queue.length) await work(queue.shift()); }));
      persist();
      ui.busy = ''; ui.error = '';
      if (data.services.length) await loadLibrary();
    } catch (e) {
      ui.busy = '';
      ui.error = e.message === 'badkey' ? 'That TMDB key didn\'t work. Check it in Settings.' : 'Couldn\'t reach TMDB right now. Try again later.';
    }
    syncing = false;
    quietRender();
    if (syncAgain) { syncAgain = false; sync(); }
  }

  async function loadProviders(force) {
    if (!force && data.providerList.length && Date.now() - data.providerTs < WEEK) return;
    const [m, t] = await Promise.all([
      tm('/watch/providers/movie', { watch_region: 'NZ' }),
      tm('/watch/providers/tv', { watch_region: 'NZ' })
    ]);
    const map = new Map();
    for (const p of [...(m.results || []), ...(t.results || [])]) {
      const pr = (p.display_priorities && p.display_priorities.NZ) ?? p.display_priority ?? 99;
      if (!map.has(p.provider_id) || map.get(p.provider_id).pr > pr) map.set(p.provider_id, { id: p.provider_id, name: p.provider_name, pr });
    }
    data.providerList = [...map.values()].sort((a, b) => a.pr - b.pr).slice(0, 30);
    data.providerTs = Date.now();
    persist();
  }

  // Library = what's streaming now on the services you pay for.
  let libLoading = false, libFailed = 0; // after a failure, wait 5 minutes before trying again by itself
  const libStale = () => Date.now() - libFailed > 5 * 6e4 && apiKey && data.services.length && (lib.svc !== data.services.slice().sort().join(',') || Date.now() - lib.ts > DAY);
  async function loadLibrary(force) {
    const svc = data.services.slice().sort().join(',');
    if (!apiKey || !svc || libLoading) return;
    if (!force && lib.svc === svc && Date.now() - lib.ts < DAY && lib.items.length) return;
    libLoading = true;
    try { await fillLibrary(svc); libFailed = 0; ui.error = ''; } catch (e) { libFailed = Date.now(); throw e; } finally { libLoading = false; ui.busy = ''; }
  }
  async function fillLibrary(svc) {
    ui.busy = 'Loading what\'s streaming…'; quietRender();
    const all = new Map();
    for (const pid of data.services) {
      for (const type of ['movie', 'tv']) {
        for (const page of [1, 2]) {
          const r = await tm(`/discover/${type}`, {
            watch_region: 'NZ', with_watch_providers: pid,
            with_watch_monetization_types: 'flatrate|free|ads',
            sort_by: 'popularity.desc', page, language: 'en-NZ'
          });
          for (const x of r.results || []) {
            const k = type + ':' + x.id;
            if (!all.has(k)) all.set(k, {
              type, id: x.id, title: x.title || x.name, year: yearOf(x.release_date || x.first_air_date),
              poster: x.poster_path, genres: x.genre_ids || [], overview: x.overview || '', svc: [], pop: x.popularity || 0,
              lang: x.original_language || '', date: x.release_date || x.first_air_date || ''
            });
            const it = all.get(k);
            if (!it.svc.includes(pid)) it.svc.push(pid);
          }
        }
      }
    }
    lib = { items: [...all.values()].sort((a, b) => b.pop - a.pop), ts: Date.now(), svc };
    save(LS.lib, lib);
  }

  // ---------- light / heavy and mood, from genres ----------
  const HEAVY = [18, 10752, 80, 36, 27, 53, 10768, 99];
  const LIGHTG = [35, 10751, 16, 10762];
  const THRILL = [53, 28, 80, 9648, 27, 878, 10759, 10765, 12];
  const CRY = [18, 10749];
  // Trash TV: trashy, easy-watch telly. Anything TMDB calls "Reality" counts automatically;
  // the button on a title overrides that either way (saved as over.trash = 'yes' or 'no').
  const REALITY = 10764;
  const isTrash = (g, over) => over && over.trash ? over.trash === 'yes' : (g || []).includes(REALITY);
  const itemTrash = it => isTrash(it.tmdb && it.tmdb.genres, it.over);
  // Every title sits in exactly one group: movie, tv or trash.
  const groupOf = it => itemTrash(it) ? 'trash' : it.tmdb ? it.tmdb.type : it.hint;
  const itemKind = it => itemTrash(it) ? 'Trash TV' : kindOf(it.tmdb);

  function weightOf(g, over) {
    if (over && over.weight) return over.weight;
    if (isTrash(g, over)) return 'light';
    g = g || [];
    return !g.some(x => LIGHTG.includes(x)) && g.some(x => HEAVY.includes(x)) ? 'heavy' : 'light';
  }
  function moodsOf(g, over) {
    if (over && over.mood) return [over.mood];
    g = g || []; const m = [];
    if (g.some(x => LIGHTG.includes(x))) m.push('laugh');
    if (g.some(x => THRILL.includes(x))) m.push('thrill');
    if (g.some(x => CRY.includes(x)) && !m.includes('laugh')) m.push('cry');
    return m;
  }
  const MOODN = { laugh: 'Laugh', cry: 'Cry', thrill: 'Thrill' };

  // ---------- where can we watch it ----------
  const provName = id => (data.providerList.find(p => p.id === id) || {}).name || 'a service';
  function whereOf(it) {
    if (!it.tmdb) return { cls: 'w-unknown', text: apiKey ? (it.match === 'notfound' ? 'Couldn\'t find this title' : 'Looking it up…') : 'Add your TMDB key to see where' };
    const p = it.prov || { stream: [] };
    const mine = p.stream.filter(s => data.services.includes(s.id));
    if (mine.length) return { cls: 'w-stream', text: 'On ' + mine.map(s => s.name).join(', ') };
    if (p.stream.length) return { cls: data.services.length ? 'w-rent' : 'w-stream', text: (data.services.length ? 'Only on ' : 'On ') + p.stream[0].name };
    if (p.rent) return { cls: 'w-rent', text: 'Rent or buy only' };
    return { cls: 'w-none', text: 'Not available in NZ' };
  }

  // ---------- pictures ----------
  const thumb = (t, cls = 'thumb') => t && t.poster
    ? `<img class="${cls}" src="${IMG}w185${esc(t.poster)}" alt="" loading="lazy">`
    : `<div class="${cls}"></div>`;
  const bigPoster = (t, title) => t && t.poster
    ? `<img class="poster" src="${IMG}w342${esc(t.poster)}" alt="Poster for ${esc(title)}" loading="lazy">`
    : `<div class="poster-ph">${esc(title)}</div>`;
  const titleOf = it => (it.tmdb && it.tmdb.title) || it.label || it.q;
  const lengthOf = t => !t ? '' : t.type === 'movie' ? mins(t.runtime) : [t.seasons ? t.seasons + (t.seasons > 1 ? ' seasons' : ' season') : '', t.epRuntime ? mins(t.epRuntime) + ' eps' : ''].filter(Boolean).join(' · ');
  const ratingOf = t => t && t.rating ? t.rating.toFixed(1) + '/10' : '';
  const kindOf = t => !t ? '' : t.type === 'tv' ? 'TV show' : 'Movie';

  // ---------- our starred favourites (the ones we most want to watch) ----------
  // Once a title is watched it drops out of Starred by itself; "Undo" brings it back.
  const isStarred = it => !!it.star && it.status !== 'watched';
  const STAR = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" fill-opacity="var(--fill, 0)" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.600l6.200-.9z"/></svg>';
  const starMark = it => isStarred(it) ? '<span class="star-mark" role="img" aria-label="Starred">★</span> ' : '';

  // ---------- language ----------
  const isCzech = (t, it) => (t && t.lang === 'cs') || !!(it && it.czech);
  const langOk = (t, it, want = ui.lang) => want === 'any' || (want === 'cs' ? isCzech(t, it) : (t && t.lang === 'en' && !isCzech(t, it)));

  // ---------- sorting ----------
  const SORTS = [
    ['added-new', 'Recently added'], ['added-old', 'Oldest added'],
    ['az', 'A to Z'], ['za', 'Z to A'],
    ['rel-new', 'Newest release'], ['rel-old', 'Oldest release']
  ];
  // get(x) returns { title, added, date } for any row
  function sorter(mode, get) {
    const cmpStr = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' });
    switch (mode) {
      case 'added-new': return (a, b) => (get(b).added || 0) - (get(a).added || 0);
      case 'added-old': return (a, b) => (get(a).added || Infinity) - (get(b).added || Infinity);
      case 'az': return (a, b) => cmpStr(get(a).title, get(b).title);
      case 'za': return (a, b) => cmpStr(get(b).title, get(a).title);
      case 'rel-new': return (a, b) => (get(b).date || '').localeCompare(get(a).date || '');
      case 'rel-old': return (a, b) => (get(a).date || '9999').localeCompare(get(b).date || '9999');
    }
  }
  const sortSelect = (key, extra) => `<label class="sortbox"><span class="small">Sort</span>
    <select data-sort="${key}">${[...(extra || []), ...SORTS].map(([v, l]) => `<option value="${v}" ${ui[key] === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;

  // ---------- DECIDE ----------
  function decidePool() {
    const inList = new Set(data.items.map(i => keyOf(i.tmdb)));
    const active = data.services.filter(s => !ui.off.includes(s));
    const pool = [];
    for (const it of data.items) {
      if (!it.tmdb || (it.status === 'watched' && !ui.showSeen) || !langOk(it.tmdb, it)) continue;
      if (ui.starOnly && !isStarred(it)) continue;
      const streamsMine = (it.prov ? it.prov.stream : []).some(s => active.includes(s.id));
      const streamsAny = data.services.length === 0 && it.prov && it.prov.stream.length;
      if (!streamsMine && !streamsAny && !ui.notStreaming) continue;
      pool.push({ src: 'list', it, t: it.tmdb, g: it.tmdb.genres, over: it.over });
    }
    // Decide only suggests titles from the watchlist (the Library is for browsing and adding).
    return pool.filter(p => ui.kind === 'any' || groupOf(p.it) === ui.kind).map(p => {
      let sc = 50; const why = [];
      if (isStarred(p.it)) why.push('you starred it');
      const w = weightOf(p.g, p.over), m = moodsOf(p.g, p.over);
      if (ui.weight === 'any' || w === ui.weight) sc += 20;
      if (ui.mood === 'any') sc += 20; else if (m.includes(ui.mood)) sc += 25; else sc -= 15;
      if (p.src === 'list') {
        sc += 10;
        const v = p.it.votes;
        if (v.misa === 1 && v.jon === 1) { sc += 10; why.push('you\'re both keen'); }
        else if (v.misa === 0 || v.jon === 0) sc -= 10;
        if (p.it.status === 'watching') { sc += 5; why.push(p.it.ep ? `up to S${p.it.ep.s} E${p.it.ep.e}` : 'you\'re partway through'); }
      }
      const where = p.src === 'list' ? whereOf(p.it) : { cls: 'w-stream', text: 'On ' + p.x.svc.map(provName).join(', ') };
      return { ...p, sc: Math.max(5, Math.min(100, sc)), why: why.join(' · '), where, w, m };
    }).sort((a, b) => b.sc - a.sc || isStarred(b.it) - isStarred(a.it) || ((b.t.rating || 0) - (a.t.rating || 0)) || (b.it.added || 0) - (a.it.added || 0))
      .sort(ui.dSort === 'match' ? () => 0 : sorter(ui.dSort, r => r.src === 'list'
        ? { title: titleOf(r.it), added: r.it.added, date: r.it.tmdb.date }
        : { title: r.x.title, added: 0, date: r.x.date }));
  }

  const segBtns = (key, opts) => `<div class="seg">${opts.map(([v, l]) =>
    `<button data-act="set" data-k="${key}" data-v="${v}" class="${ui[key] === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;

  function viewDecide() {
    const svcChips = data.services.map(id => `<button class="chip ${ui.off.includes(id) ? '' : 'on'}" data-act="svc" data-id="${id}">${esc(provName(id))}</button>`).join('');
    const all = decidePool(), ranked = all.slice(0, ui.limit);
    const starsHidden = ui.starOnly ? data.items.filter(isStarred).length - all.length : 0;
    return `
      <section class="panel">
        <div><div class="label">What kind of thing?</div>${segBtns('kind', [['movie', 'Movie'], ['tv', 'TV show'], ['trash', 'Trash TV'], ['any', 'Any']])}</div>
        <div><div class="label">Light or heavy?</div>${segBtns('weight', [['light', 'Light'], ['heavy', 'Heavy'], ['any', 'Either']])}</div>
        <div><div class="label">Mood</div>${segBtns('mood', [['laugh', 'Laugh'], ['cry', 'Cry'], ['thrill', 'Thrill'], ['any', 'Any']])}</div>
        <div><div class="label">Language</div>${segBtns('lang', [['cs', 'Czech'], ['en', 'English'], ['any', 'Either']])}</div>
        <div><div class="label">Where can we watch it?</div>
          <div class="chips">${svcChips}
            <button class="chip dim ${ui.notStreaming ? 'on' : ''}" data-act="notStreaming">Not on our services</button>
          </div>
          ${data.services.length ? '' : '<div class="small" style="margin-top:6px">Pick the services you pay for in Settings.</div>'}
        </div>
        <label class="check"><input type="checkbox" id="showSeen" ${ui.showSeen ? 'checked' : ''}> Include ones we've already seen</label>
        <label class="check"><input type="checkbox" id="starOnly" ${ui.starOnly ? 'checked' : ''}> Only our starred ones</label>
      </section>
      <div class="row-head"><h2>Best matches</h2><span class="small">${all.length} match${all.length === 1 ? '' : 'es'}</span></div>
      <div style="margin-bottom:10px">${sortSelect('dSort', [['match', 'Best match']])}</div>
      <div class="list">
        ${ranked.map((r, i) => `
          <button class="item ${i === 0 && ui.dSort === 'match' ? 'top' : ''}" data-act="${r.src === 'list' ? 'openItem' : 'openLib'}" data-id="${r.src === 'list' ? r.it.id : r.x.type + ':' + r.x.id}">
            ${thumb(r.t)}
            <div class="body">
              <div class="t">${r.src === 'list' ? starMark(r.it) : ''}${esc(r.src === 'list' ? titleOf(r.it) : r.x.title)}</div>
              <div class="where ${r.where.cls}"><span class="dot"></span>${esc(r.where.text)}</div>
              <div class="meta">${[itemKind(r.it), r.t.year, r.src === 'list' ? lengthOf(r.t) : '', ratingOf(r.t), r.m.map(x => MOODN[x]).join('/'), r.w === 'heavy' ? 'Heavy' : 'Light'].filter(Boolean).map(esc).join(' · ')}</div>
              ${r.why ? `<div class="why">${esc(r.why)}</div>` : ''}
            </div>
            <div class="score"><b>${r.sc}%</b><span class="small">match</span></div>
          </button>`).join('') || `<div class="empty">${apiKey ? 'Nothing fits. Try loosening a filter.' : 'Add your TMDB key in Settings to get started.'}</div>`}
      </div>
      ${starsHidden > 0 ? `<p class="small" style="text-align:center">${starsHidden} more starred ${starsHidden === 1 ? 'title is' : 'titles are'} hidden by the filters above.</p>` : ''}
      ${all.length > ranked.length ? `<button class="btn quiet wide" style="margin-top:12px" data-act="more">Show ${Math.min(25, all.length - ranked.length)} more</button>` : ''}`;
  }

  // ---------- LIBRARY ----------
  function viewLibrary() {
    if (!apiKey) return `<div class="empty">Add your TMDB key in Settings to see what's streaming.</div>`;
    if (!data.services.length) return `<div class="empty">Pick the services you pay for in Settings, then everything streaming on them shows up here.<br><br><button class="btn" data-act="settings">Open Settings</button></div>`;
    const inList = new Set(data.items.map(i => keyOf(i.tmdb)));
    const items = lib.items.filter(x => (ui.libF === 'all' || x.svc.includes(+ui.libF)) && (ui.libKind === 'any' || x.type === ui.libKind));
    return `
      <p class="small">What's streaming now on your services, most popular first.</p>
      <div class="chips" style="margin-bottom:8px">
        <button class="chip ${ui.libF === 'all' ? 'on' : ''}" data-act="libF" data-v="all">All</button>
        ${data.services.map(id => `<button class="chip ${ui.libF === String(id) ? 'on' : ''}" data-act="libF" data-v="${id}">${esc(provName(id))}</button>`).join('')}
      </div>
      <div style="margin-bottom:14px">${segBtns('libKind', [['movie', 'Movies'], ['tv', 'TV shows'], ['any', 'Both']])}</div>
      <div class="grid">
        ${items.map(x => {
          const on = inList.has(x.type + ':' + x.id);
          return `<div class="tile">
            <button class="open" data-act="openLib" data-id="${x.type}:${x.id}">${bigPoster(x, x.title)}</button>
            <div class="meta">${esc(x.title)}${x.year ? ' · ' + x.year : ''}</div>
            <div class="small">${esc(x.svc.map(provName).join(', '))}</div>
            <button class="add ${on ? 'on' : ''}" data-act="${on ? 'noop' : 'addLib'}" data-id="${x.type}:${x.id}">${on ? 'On watchlist ✓' : '+ Watchlist'}</button>
          </div>`;
        }).join('') || '<div class="empty">Nothing loaded yet.</div>'}
      </div>
      <div style="margin-top:16px"><button class="btn quiet wide" data-act="reloadLib">Refresh</button></div>`;
  }

  // ---------- WATCHLIST ----------
  // Watchlist filters: Movie / TV show / Trash TV, and Czech / English
  const watchOk = it => (ui.wKind === 'any' || groupOf(it) === ui.wKind) && langOk(it.tmdb, it, ui.wLang);

  function viewWatch() {
    const counts = { towatch: 0, watching: 0, watched: 0 };
    const shown = data.items.filter(watchOk);
    shown.forEach(i => counts[i.status]++);
    counts.starred = shown.filter(isStarred).length;
    const tab = (icon, name, k) => [k, `${icon}${name}<span class="n">${counts[k]}</span>`];
    const backupOld = data.items.length && (!data.lastBackup || Date.now() - data.lastBackup > 14 * DAY);
    return `
      <button class="btn dashed wide" data-act="addSearch">+ Add a film or show</button>
      <div style="margin:12px 0 8px">${segBtns('status', [tab('★ ', 'Starred', 'starred'), tab('', 'To watch', 'towatch'), tab('', 'Watching', 'watching'), tab('', 'Watched', 'watched')])}</div>
      <div style="margin-bottom:8px">${segBtns('wKind', [['movie', 'Movies'], ['tv', 'TV shows'], ['trash', 'Trash TV'], ['any', 'All']])}</div>
      <div style="margin-bottom:10px">${segBtns('wLang', [['cs', 'Czech'], ['en', 'English'], ['any', 'Any language']])}</div>
      <div style="margin-bottom:10px">${sortSelect('wSort')}</div>
      <input type="search" id="wlSearch" placeholder="Search your list" value="${esc(ui.wq)}" autocomplete="off" aria-label="Search your list" style="margin-bottom:10px">
      <div class="list" id="wlList">${watchListHtml()}</div>
      ${backupOld ? `<div class="banner" style="margin-top:16px">Your list is only saved on this device. Copy a backup now and then, and paste it somewhere safe like your Notes.<br><button class="btn fill" data-act="copyBackup">Copy backup</button> <span class="small backup-msg"></span></div>` : ''}`;
  }

  const fold = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function watchListHtml() {
    const q = fold(ui.wq.trim());
    const items = data.items.filter(watchOk).filter(i => q ? [titleOf(i), i.q, i.label, i.note].some(x => fold(x).includes(q)) : ui.status === 'starred' ? isStarred(i) : i.status === ui.status)
      .sort(sorter(ui.wSort, i => ({ title: titleOf(i), added: i.added, date: i.tmdb && i.tmdb.date })));
    return items.map(it => {
          const w = whereOf(it);
          const done = it.status === 'watched';
          return `<div class="rowwrap"><button class="item" data-act="openItem" data-id="${it.id}">
            ${thumb(it.tmdb)}
            <div class="body">
              <div class="t">${esc(titleOf(it))}${it.czech ? ' <span class="small">CZ</span>' : ''}</div>
              <div class="where ${w.cls}"><span class="dot"></span>${esc(w.text)}</div>
              <div class="meta">${[itemKind(it), it.tmdb && it.tmdb.year, lengthOf(it.tmdb), ratingOf(it.tmdb)].filter(Boolean).map(esc).join(' · ')}</div>
              ${it.ep ? `<span class="badge">Up to S${+it.ep.s} E${+it.ep.e}</span>` : ''}
              ${it.match === 'notfound' ? '<span class="badge warn">Not found – tap to fix</span>' : ''}
              ${it.note ? `<div class="why">${esc(it.note)}</div>` : ''}
            </div>
          </button>
          <div class="side">${done ? '' : `<button class="tick star ${it.star ? 'on' : ''}" data-act="star" data-id="${it.id}" aria-pressed="${!!it.star}" aria-label="Star ${esc(titleOf(it))}">${STAR}<span>Star</span></button>`}
          <button class="tick ${done ? 'on' : ''}" data-act="quickWatched" data-id="${it.id}" aria-label="${done ? 'Move back to To watch' : 'Mark as watched'}">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
            <span>${done ? 'Undo' : 'Seen'}</span>
          </button></div></div>`;
        }).join('') || `<div class="empty">${q ? 'No titles match that search.' : ui.wKind !== 'any' || ui.wLang !== 'any' ? ui.wKind === 'trash' && ui.wLang === 'any' ? 'No Trash TV here. Open any title and tap "Mark as Trash TV".' : 'Nothing here fits those filters. Tap All and Any language to see everything.' : ui.status === 'starred' ? 'Nothing starred yet. Tap the star next to any title in To watch and it will show up here.' : 'Nothing here yet.'}</div>`;
  }

  // ---------- sheets (pop-ups from the bottom) ----------
  let sheetFor = null;
  function openSheet(html) { $('sheet').innerHTML = html; $('sheetWrap').hidden = false; }
  function closeSheet() { $('sheetWrap').hidden = true; $('sheet').innerHTML = ''; sheetFor = null; render(); }
  const closeBtn = `<button class="icon-btn close" data-act="close" aria-label="Close">✕</button>`;

  const THUMB_UP = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M7 10v11H3V10h4zm0 0l4-8a3 3 0 0 1 3 3v4h5.5a2 2 0 0 1 2 2.3l-1.3 8A2 2 0 0 1 18.2 21H7"/></svg>';
  const THUMB_DOWN = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" style="transform:rotate(180deg)"><path d="M7 10v11H3V10h4zm0 0l4-8a3 3 0 0 1 3 3v4h5.5a2 2 0 0 1 2 2.3l-1.3 8A2 2 0 0 1 18.2 21H7"/></svg>';

  function sheetItem(it) {
    sheetFor = { kind: 'item', id: it.id };
    const t = it.tmdb, w = whereOf(it);
    const opt = (k, v, l, cur) => `<button data-act="itemSet" data-k="${k}" data-v="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`;
    // Tap a thumb to vote; tap the same thumb again to clear it.
    const vote = (who, name) => `<div class="voter"><span>${name}</span>
      <button class="vote-btn ${it.votes[who] === 1 ? 'up' : ''}" data-act="vote" data-who="${who}" data-v="1" aria-label="${name}: keen">${THUMB_UP}</button>
      <button class="vote-btn ${it.votes[who] === 0 ? 'down' : ''}" data-act="vote" data-who="${who}" data-v="0" aria-label="${name}: not keen">${THUMB_DOWN}</button></div>`;
    const autoW = t ? (weightOf(t.genres, { trash: it.over.trash }) === 'heavy' ? 'Heavy' : 'Light') : '?';
    openSheet(`
      <div class="sheet-head">
        ${bigPoster(t, titleOf(it))}
        <div style="flex:1">
          <div class="t" style="font-size:22px">${esc(titleOf(it))}</div>
          <div class="meta">${[itemKind(it), t && t.year, lengthOf(t), ratingOf(t)].filter(Boolean).map(esc).join(' · ')}</div>
          <div class="where ${w.cls}"><span class="dot"></span>${esc(w.text)}</div>
          ${t && t.genreNames ? `<div class="meta">${esc(t.genreNames.join(', '))}</div>` : ''}
          ${it.prov && it.prov.link ? `<div class="meta"><a href="${esc(it.prov.link)}" target="_blank" rel="noopener">All NZ options</a></div>` : ''}
        </div>
        ${closeBtn}
      </div>
      ${t && t.overview ? `<p class="overview">${esc(t.overview)}</p>` : ''}
      ${it.note ? `<p class="why" style="font-size:14px">${esc(it.note)}</p>` : ''}
      <div class="stack">
        <div class="seg">${opt('status', 'towatch', 'To watch', it.status)}${opt('status', 'watching', 'Watching', it.status)}${opt('status', 'watched', 'Watched', it.status)}</div>
        ${it.status === 'watched' ? '' : `<button class="btn star-btn ${it.star ? 'fill on' : ''}" data-act="star" data-id="${it.id}" aria-pressed="${!!it.star}">${STAR}${it.star ? 'Starred' : 'Star this one'}</button>`}
        <button class="btn ${itemTrash(it) ? 'fill' : ''}" data-act="trash" aria-pressed="${itemTrash(it)}">${itemTrash(it) ? 'Trash TV ✓' : 'Mark as Trash TV'}</button>
        ${t && t.type === 'tv' ? `<div class="ep"><span class="small">Up to</span>
          <label class="small" for="epS">S</label><input type="number" id="epS" min="1" value="${it.ep ? +it.ep.s : ''}">
          <label class="small" for="epE">E</label><input type="number" id="epE" min="1" value="${it.ep ? +it.ep.e : ''}">
          <button class="btn" data-act="saveEp">Save</button></div>` : ''}
        <div class="votes">${vote('misa', 'Míša')}${vote('jon', 'Jon')}</div>
        <button class="more-link" data-act="toggleMore" aria-expanded="${ui.moreOpen}">${ui.moreOpen ? 'Less ▴' : 'More: weight, mood, note ▾'}</button>
        ${ui.moreOpen ? `
        <div><div class="label">Light or heavy?</div><div class="seg">${opt('weight', '', 'Auto (' + autoW + ')', it.over.weight || '')}${opt('weight', 'light', 'Light', it.over.weight || '')}${opt('weight', 'heavy', 'Heavy', it.over.weight || '')}</div></div>
        <div><div class="label">Mood</div><div class="seg">${opt('mood', '', 'Auto', it.over.mood || '')}${opt('mood', 'laugh', 'Laugh', it.over.mood || '')}${opt('mood', 'cry', 'Cry', it.over.mood || '')}${opt('mood', 'thrill', 'Thrill', it.over.mood || '')}</div></div>
        <div><label class="label" for="note">Note</label><textarea id="note" placeholder="e.g. Mum recommended">${esc(it.note)}</textarea>
          <div class="small">Saves as you type.</div></div>` : ''}
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn quiet" data-act="fixMatch">Wrong match?</button>
          <button class="btn quiet" data-act="remove">Remove</button>
        </div>
      </div>`);
  }

  function sheetLib(x) {
    sheetFor = { kind: 'lib', id: x.type + ':' + x.id };
    const on = data.items.some(i => keyOf(i.tmdb) === x.type + ':' + x.id);
    openSheet(`
      <div class="sheet-head">${bigPoster(x, x.title)}
        <div style="flex:1"><div class="t" style="font-size:22px">${esc(x.title)}</div>
          <div class="meta">${[kindOf(x), x.year].filter(Boolean).map(esc).join(' · ')}</div>
          <div class="where w-stream"><span class="dot"></span>On ${esc(x.svc.map(provName).join(', '))}</div>
        </div>${closeBtn}</div>
      ${x.overview ? `<p class="overview">${esc(x.overview)}</p>` : ''}
      ${on ? '<p class="small">Already on your watchlist.</p>' : `<button class="btn fill wide" data-act="addLib" data-id="${x.type}:${x.id}">+ Add to watchlist</button>`}`);
  }

  function sheetSearch(forItem) {
    sheetFor = { kind: 'search', id: forItem ? forItem.id : null };
    const it = forItem;
    openSheet(`
      <div class="sheet-head"><div class="t" style="font-size:22px">${it ? 'Pick the right one' : 'Add a film or show'}</div>${closeBtn}</div>
      ${apiKey ? '' : '<p class="small">Add your TMDB key in Settings first.</p>'}
      <form id="searchForm" class="stack" style="margin-top:10px">
        <label class="label" for="q">Search any title, streaming or not</label>
        <input type="text" id="q" value="${it ? esc(it.q) : ''}" placeholder="e.g. Severance" autocomplete="off">
        <button class="btn fill" type="submit">Search</button>
      </form>
      <div class="list" id="results" style="margin-top:12px">${it && it.candidates.length ? resultsHtml(it.candidates) : ''}</div>`);
    if (!it) setTimeout(() => $('q') && $('q').focus(), 50);
  }
  const resultsHtml = rs => rs.map(r => {
    const have = data.items.find(i => keyOf(i.tmdb) === r.type + ':' + r.id);
    return `<button class="item" data-act="pick" data-type="${r.type}" data-tid="${r.id}">
      ${thumb(r)}<div class="body"><div class="t">${esc(r.title)}</div><div class="meta">${esc(kindOf(r))}${r.year ? ' · ' + r.year : ''}</div>
      ${have ? '<div class="why">Already on your list ✓</div>' : ''}</div>
    </button>`;
  }).join('') || '<div class="empty">No results.</div>';

  function sheetSettings() {
    sheetFor = { kind: 'settings' };
    const chips = data.providerList.map(p => `<button class="chip ${data.services.includes(p.id) ? 'on' : ''}" data-act="toggleService" data-id="${p.id}">${esc(p.name)}</button>`).join('');
    openSheet(`
      <div class="sheet-head"><div class="t" style="font-size:22px">Settings</div>${closeBtn}</div>
      <div class="stack" style="margin-top:12px">
        <form id="keyForm" class="stack">
          <label class="label" for="key">TMDB key (API Read Access Token)</label>
          <input type="password" id="key" autocomplete="off" placeholder="${apiKey ? 'Saved – paste a new one to replace it' : 'Paste your key here'}">
          <div class="small">Saved in this browser only. It's never in the code.</div>
          <button class="btn fill" type="submit">Save key</button>
          ${apiKey ? '<button class="btn quiet" type="button" data-act="forgetKey">Remove key from this device</button>' : ''}
        </form>
        <div><div class="label">Services we pay for</div>
          <div class="chips">${chips || '<span class="small">Save your key first, then the NZ services show here.</span>'}</div></div>
        <button class="btn quiet" data-act="recheck">Re-check streaming info now</button>
        <div><div class="label">Use it like an app (iPhone)</div>
          <div class="small">In Safari tap Share → <b>Add to Home Screen</b>. It opens full-screen and your list is safer there. The Home Screen app starts empty: copy a backup here first, then paste it into Restore in the app, and add your key again.</div></div>
        <div><div class="label">Backup</div>
          <div class="small" style="margin-bottom:6px">Your list lives in this browser. Copy the backup to keep it safe, or paste it on another device to move it.</div>
          <textarea id="backup" spellcheck="false"></textarea>
          <div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap">
            <button class="btn" data-act="makeBackup">Show backup</button>
            <button class="btn" data-act="copyBackup">Copy</button>
            <button class="btn quiet" data-act="restore">Restore from pasted backup</button>
          </div>
          <div class="small backup-msg" id="backupMsg"></div>
        </div>
      </div>`);
  }

  // ---------- render ----------
  // Background updates wait while someone is typing, so the box (and phone keyboard) isn't pulled away.
  let renderWaiting = false;
  const typing = () => { const el = document.activeElement; return !!el && ['wlSearch', 'note', 'epS', 'epE'].includes(el.id); };
  function quietRender() { if (typing()) { renderWaiting = true; renderBanner(); } else render(); }
  document.addEventListener('focusout', () => setTimeout(() => { if (renderWaiting && !typing()) render(); }, 400));

  function renderBanner() {
    const msg = ui.error || ui.busy || (!apiKey ? 'Welcome! Add your free TMDB key in Settings to load posters and NZ streaming info.' : '');
    $('banner').hidden = !msg;
    $('banner').innerHTML = esc(msg) + (!apiKey ? '<br><button class="btn fill" data-act="settings">Open Settings</button>' : '');
  }

  function render() {
    renderWaiting = false;
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === ui.tab));
    renderBanner();
    $('view').innerHTML = ui.tab === 'decide' ? viewDecide() : ui.tab === 'library' ? viewLibrary() : viewWatch();
    if (!libLoading && !syncing && libStale()) loadLibrary().then(quietRender).catch(() => { ui.error = 'Couldn\'t load what\'s streaming. Try again later.'; quietRender(); });
    if (sheetFor && sheetFor.kind === 'item') { const it = data.items.find(i => i.id === sheetFor.id); if (it) { const st = $('sheet').scrollTop;
      const typed = ['epS', 'epE'].map($).filter(el => el && el.value !== el.defaultValue).map(el => [el.id, el.value]); // not saved yet
      sheetItem(it); $('sheet').scrollTop = st;
      typed.forEach(([id, v]) => { if ($(id)) $(id).value = v; }); } }
  }

  // ---------- undo message ----------
  let undoFn = null, toastTimer = 0;
  function hideToast() { clearTimeout(toastTimer); undoFn = null; $('toast').hidden = true; $('toast').innerHTML = ''; }
  function toast(text, undo, ms) {
    hideToast(); undoFn = undo;
    $('toast').innerHTML = `<span>${esc(text)}</span><button class="btn fill" data-act="undo">Undo</button>`;
    $('toast').hidden = false;
    toastTimer = setTimeout(hideToast, ms);
  }

  // ---------- backup ----------
  const titles = n => n + (n === 1 ? ' title' : ' titles');
  const backupText = () => JSON.stringify({ app: 'movie-night', v: 1, items: data.items, services: data.services });
  // The Watchlist reminder and Settings both have a message line: use the one in front.
  const say = t => { const el = ($('sheetWrap').hidden ? $('view') : $('sheet')).querySelector('.backup-msg'); if (el) el.textContent = t; };
  function readBackup() {
    try {
      const d = JSON.parse($('backup').value);
      if (d.app !== 'movie-night' || !Array.isArray(d.items)) return null;
      const items = d.items.filter(i => i && typeof i === 'object' && (i.q || i.tmdb)).map(i => {
        const base = newItem({ q: '' }), it = { ...base, ...i };
        it.id = String(it.id).replace(/[^\w-]/g, '') || base.id;
        it.votes = { ...base.votes, ...i.votes }; it.over = i.over || {}; it.candidates = i.candidates || [];
        if (!['towatch', 'watching', 'watched'].includes(it.status)) it.status = 'towatch';
        return it;
      });
      return { items, services: Array.isArray(d.services) ? d.services.map(Number).filter(Boolean) : [] };
    } catch (e) { return null; }
  }

  // ---------- clicks ----------
  const findItem = id => data.items.find(i => i.id === id);
  const findLib = id => lib.items.find(x => x.type + ':' + x.id === id);

  async function addFromTmdb(type, id) {
    const have = data.items.find(i => keyOf(i.tmdb) === type + ':' + id);
    if (have) { have.added = Date.now(); persist(); return; } // already there: move it to the top of "Recently added"
    const it = newItem({ q: '' });
    await applyMatch(it, type, id);
    it.q = it.tmdb.title; it.match = 'confirmed';
    data.items.unshift(it); persist();
  }

  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]');
    if (!b) { if (e.target === $('sheetWrap')) closeSheet(); return; }
    const a = b.dataset.act, id = b.dataset.id;
    const cur = sheetFor && sheetFor.kind === 'item' ? findItem(sheetFor.id) : null;
    try {
      switch (a) {
        case 'set': ui[b.dataset.k] = b.dataset.v; ui.limit = 25; render(); break;
        case 'more': ui.limit += 25; render(); break;
        case 'svc': { const n = +id; ui.off = ui.off.includes(n) ? ui.off.filter(x => x !== n) : [...ui.off, n]; render(); break; }
        case 'notStreaming': ui.notStreaming = !ui.notStreaming; ui.limit = 25; render(); break;
        case 'libF': ui.libF = b.dataset.v; render(); break;
        case 'openItem': ui.moreOpen = false; sheetItem(findItem(id)); break;
        case 'toggleMore': ui.moreOpen = !ui.moreOpen; render(); break;
        case 'vote': { const who = b.dataset.who, v = +b.dataset.v; cur.votes[who] = cur.votes[who] === v ? null : v; persist(); render(); break; }
        case 'openLib': { const x = findLib(id); if (x) sheetLib(x); else { const it = data.items.find(i => keyOf(i.tmdb) === id); if (it) sheetItem(it); } break; }
        case 'addLib': { b.disabled = true; const [type, tid] = id.split(':'); await addFromTmdb(type, +tid); if (sheetFor) closeSheet(); else render(); break; }
        case 'noop': break;
        case 'quickWatched': {
          const it = findItem(id);
          it.status = it.status === 'watched' ? 'towatch' : 'watched';
          if (it.status === 'watched') it.watchedOn = Date.now();
          persist(); render(); break;
        }
        case 'star': { const it = findItem(id); it.star = !it.star; persist(); render(); break; }
        case 'trash': cur.over.trash = itemTrash(cur) ? 'no' : 'yes'; persist(); render(); break;
        case 'close': closeSheet(); break;
        case 'settings': sheetSettings(); break;
        case 'addSearch': sheetSearch(null); break;
        case 'reloadLib': await loadLibrary(true); render(); break;
        case 'itemSet': {
          const k = b.dataset.k, v = b.dataset.v;
          if (k === 'status') { cur.status = v; if (v === 'watched') cur.ep = cur.ep; }
          else if (k.startsWith('vote-')) cur.votes[k.slice(5)] = v === 'null' ? null : +v;
          else cur.over[k] = v || undefined;
          persist(); render(); break;
        }
        case 'saveEp': { const s = +$('epS').value, n = +$('epE').value; cur.ep = s && n ? { s, e: n } : null; if (cur.ep && cur.status === 'towatch') cur.status = 'watching'; persist(); render(); break; }
        case 'remove': {
          const at = data.items.indexOf(cur);
          data.items = data.items.filter(i => i !== cur); persist(); closeSheet();
          toast(`Removed ${titleOf(cur)}`, () => { data.items.splice(at, 0, cur); persist(); render(); }, 10000);
          break;
        }
        case 'fixMatch': sheetSearch(cur); break;
        case 'pick': {
          const type = b.dataset.type, tid = +b.dataset.tid;
          b.disabled = true;
          if (sheetFor.id) { const it = findItem(sheetFor.id); await applyMatch(it, type, tid); it.match = 'confirmed'; persist(); sheetItem(it); render(); }
          else {
            const have = data.items.find(i => keyOf(i.tmdb) === type + ':' + tid);
            if (have) {
              have.added = Date.now(); persist();
              ui.tab = 'watch'; ui.status = have.status; ui.wq = ''; ui.wKind = ui.wLang = 'any'; ui.wSort = 'added-new'; save('mn.wSort', 'added-new');
              ui.moreOpen = false; sheetItem(have); render(); break;
            }
            await addFromTmdb(type, tid); ui.tab = 'watch'; ui.status = 'towatch'; ui.wKind = ui.wLang = 'any'; closeSheet();
          }
          break;
        }
        case 'toggleService': {
          libFailed = 0;
          const n = +id; data.services = data.services.includes(n) ? data.services.filter(x => x !== n) : [...data.services, n];
          persist(); b.classList.toggle('on'); render(); break;
        }
        case 'forgetKey': apiKey = ''; save(LS.key, ''); closeSheet(); break;
        case 'recheck': data.items.forEach(i => { if (i.prov) i.prov.ts = 0; }); persist(); closeSheet(); sync(); break;
        case 'makeBackup': $('backup').value = backupText(); break;
        case 'copyBackup': {
          const txt = backupText(); // always the current list, never whatever is in the box
          try {
            await navigator.clipboard.writeText(txt);
            data.lastBackup = Date.now(); persist();
            say('Copied. Paste it into your Notes.');
          } catch (err) {
            if ($('backup')) { $('backup').value = txt; $('backup').select(); }
            say($('backup') ? 'Couldn\'t copy automatically. Copy the text in the box.' : 'Couldn\'t copy automatically. Use Settings → Backup.');
          }
          break;
        }
        case 'restore': {
          const d = readBackup();
          if (!d) { say('That doesn\'t look like a Movie Night backup.'); break; }
          $('backupMsg').innerHTML = `<div class="banner" style="margin:10px 0 0">This swaps your current ${titles(data.items.length)} for the ${titles(d.items.length)} in the backup.<br>
            <button class="btn fill" data-act="restoreYes">Replace my list</button> <button class="btn quiet" data-act="restoreNo">Cancel</button></div>`;
          $('backupMsg').scrollIntoView({ block: 'nearest' });
          break;
        }
        case 'restoreNo': say(''); break;
        case 'restoreYes': {
          const d = readBackup();
          if (!d) { say('That doesn\'t look like a Movie Night backup.'); break; }
          const old = { items: data.items, services: data.services };
          data.items = d.items; data.services = d.services; libFailed = 0; persist();
          say('Restored ' + titles(d.items.length) + '.'); render(); sync();
          toast('List replaced', () => { data.items = old.items; data.services = old.services; persist(); if (sheetFor) closeSheet(); else render(); }, 20000);
          break;
        }
        case 'undo': { const fn = undoFn; hideToast(); if (fn) fn(); break; }
      }
    } catch (err) {
      ui.error = err.message === 'badkey' ? 'That TMDB key didn\'t work. Check it in Settings.' : 'Something went wrong talking to TMDB. Try again.';
      render();
    }
  });

  document.addEventListener('submit', async e => {
    e.preventDefault();
    if (e.target.id === 'keyForm') {
      const v = $('key').value.trim();
      if (!v) return;
      apiKey = v; save(LS.key, v); ui.error = '';
      try { await loadProviders(true); } catch (err) { ui.error = err.message === 'badkey' ? 'That TMDB key didn\'t work. Check you copied the whole thing.' : 'Couldn\'t reach TMDB.'; }
      sheetSettings(); render(); sync();
    }
    if (e.target.id === 'searchForm') {
      const q = $('q').value.trim(); if (!q || !apiKey) return;
      $('results').innerHTML = '<div class="empty">Searching…</div>';
      try {
        const found = await searchTitles(q);
        $('results').innerHTML = found.length ? resultsHtml(found.slice(0, 12).map(slim))
          : '<div class="empty">Nothing found. Try fewer words, or check the spelling.</div>';
      } catch (err) { $('results').innerHTML = '<div class="empty">Search didn\'t work. Check your key in Settings.</div>'; }
    }
  });

  document.addEventListener('input', e => {
    if (e.target.id === 'note' && sheetFor && sheetFor.kind === 'item') { const it = findItem(sheetFor.id); if (it) { it.note = e.target.value.trim(); persist(); } }
    if (e.target.id === 'wlSearch') { ui.wq = e.target.value; $('wlList').innerHTML = watchListHtml(); }
  });

  document.addEventListener('change', e => {
    if (e.target.id === 'showSeen') { ui.showSeen = e.target.checked; ui.limit = 25; render(); return; }
    if (e.target.id === 'starOnly') { ui.starOnly = e.target.checked; ui.limit = 25; render(); return; }
    const k = e.target.dataset && e.target.dataset.sort;
    if (!k) return;
    ui[k] = e.target.value; save('mn.' + k, ui[k]); render();
  });

  $('tabs').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    ui.tab = b.dataset.tab; history.replaceState(null, '', '#' + ui.tab); window.scrollTo(0, 0); render();
  });
  $('openSettings').addEventListener('click', sheetSettings);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('sheetWrap').hidden) closeSheet(); });

  window.addEventListener('online', () => { libFailed = 0; ui.error = ''; sync(); });

  render();
  sync();
}
