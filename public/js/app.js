fetch('campus-config.json').then(r => r.json()).then(async function (cfg) {
  const G = window.Geo;
  const $ = id => document.getElementById(id);
  const map = window.makeCampusMap('map', cfg);
  const campusBounds = map.campusBounds;

  const placesLayer = L.layerGroup().addTo(map);   // markers for the search results
  const routeLayer = L.layerGroup();               // route line + A/B markers (only shown on the Directions tab)

  const listEl = $('results'), countEl = $('count'), searchBox = $('searchBox');
  const fromSel = $('fromSel'), toSel = $('toSel');
  let allLocs = [];          // every place (for the Directions menus and nearby-place hints)
  let current = [];          // places matching the search box
  let markers = new Map();   // id -> marker
  let activeId = null;
  let myPos = null, meMarker = null;
  let mode = 'walk';
  let tab = 'places';
  let searchSeq = 0;
  let routeSeq = 0;
  let lastRoute = false;

  const hasCoords = l => l.latitude !== null && l.longitude !== null;
  const inCampus = l => hasCoords(l) && campusBounds.contains([l.latitude, l.longitude]);
  const ll = l => [l.latitude, l.longitude];
  const byId = id => allLocs.find(l => l.id === Number(id));
  const pinIcon = () => L.divIcon({ className: '', html: '<div class="pin"></div>', iconSize: [22, 22], iconAnchor: [11, 22], popupAnchor: [0, -22] });
  const abIcon = (letter, cls) => L.divIcon({ className: '', html: '<div class="ab ' + cls + '">' + letter + '</div>', iconSize: [28, 28], iconAnchor: [14, 14] });

  function toast(msg) {
    const t = document.createElement('div');
    t.className = 'toast'; t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // ---------------- tabs ----------------
  function switchTab(name) {
    tab = name;
    $('tabPlaces').classList.toggle('on', name === 'places');
    $('tabDirections').classList.toggle('on', name === 'directions');
    $('tabPlaces').setAttribute('aria-selected', name === 'places');
    $('tabDirections').setAttribute('aria-selected', name === 'directions');
    $('viewPlaces').hidden = name !== 'places';
    $('viewDirections').hidden = name !== 'directions';
    map.closePopup();
    if (name === 'places') { map.removeLayer(routeLayer); placesLayer.addTo(map); }
    else { map.removeLayer(placesLayer); routeLayer.addTo(map); }
  }
  $('tabPlaces').onclick = () => switchTab('places');
  $('tabDirections').onclick = () => switchTab('directions');

  // ---------------- places list + markers ----------------
  function clearMarkers() {
    placesLayer.clearLayers();
    markers = new Map();
    activeId = null;
    map.closePopup();
  }

  function etaText(loc) {
    if (!myPos || !hasCoords(loc)) return '';
    const d = G.distanceM(myPos, ll(loc));
    return G.fmtDistance(d) + ' · ' + G.eta(d, 'walk');
  }

  function popupNode(loc) {
    const box = el('div', 'popup');
    box.append(el('h3', '', loc.name), el('p', '', loc.description || ''));
    const e = etaText(loc);
    if (e) box.append(el('div', 'eta', e + ' from you'));
    const btns = el('div', 'btns');
    const to = el('button', '', 'Directions to here');
    to.onclick = () => { setTo(loc.id); };
    const from = el('button', 'alt', 'Start from here');
    from.onclick = () => { setFrom(loc.id); };
    btns.append(to, from);
    if (hasCoords(loc)) {
      const a = el('a', 'plain', 'Open in Google Maps');
      a.href = 'https://www.google.com/maps/dir/?api=1&destination=' + loc.latitude + ',' + loc.longitude;
      a.target = '_blank'; a.rel = 'noopener';
      btns.append(a);
    }
    box.append(btns);
    return box;
  }

  function select(loc, fly) {
    activeId = loc.id;
    listEl.querySelectorAll('.item').forEach(li => li.classList.toggle('active', Number(li.dataset.id) === loc.id));
    markers.forEach((m, id) => { const e = m.getElement(); if (e && e.firstChild) e.firstChild.classList.toggle('active', id === loc.id); });
    if (!inCampus(loc)) return toast('This place has no coordinates yet.');
    if (fly) map.flyTo(ll(loc), 18, { duration: 0.8 });
    const m = markers.get(loc.id);
    if (m) m.openPopup();
  }

  function render() {
    clearMarkers();
    listEl.innerHTML = '';

    if (!current.length) {
      listEl.append(el('li', 'empty', 'No locations match your search.'));
      countEl.textContent = '0 results';
      return;
    }
    countEl.textContent = current.length + (current.length === 1 ? ' location' : ' locations');

    current.forEach(loc => {
      const li = el('li', 'item'); li.dataset.id = loc.id;
      li.append(el('div', 'name', loc.name), el('div', 'desc', loc.description || ''));
      const e = etaText(loc);
      if (e) li.append(el('div', 'dist', e));
      li.addEventListener('click', () => select(loc, true));
      listEl.append(li);

      if (inCampus(loc)) {
        const m = L.marker(ll(loc), { icon: pinIcon() }).addTo(placesLayer);
        m.bindPopup(() => popupNode(loc));
        m.on('click', () => select(loc, false));
        markers.set(loc.id, m);
      }
    });

    const pts = current.filter(inCampus).map(ll);
    if (tab === 'places') {
      if (pts.length === 1) map.setView(pts[0], 17);
      else if (pts.length > 1) map.fitBounds(pts, { padding: [50, 50], maxZoom: 17 });
      else map.fitBounds(campusBounds);
    }
  }

  async function load(q) {
    const mySeq = ++searchSeq;
    try {
      const r = await fetch('/api/locations?query=' + encodeURIComponent(q || ''));
      const rows = await r.json();
      if (mySeq !== searchSeq) return;     // a newer search has started, so this old answer is ignored
      current = rows;
      if (myPos) current.sort((a, b) => (inCampus(a) ? G.distanceM(myPos, ll(a)) : 1e9) - (inCampus(b) ? G.distanceM(myPos, ll(b)) : 1e9));
      render();
    } catch (e) {
      if (mySeq === searchSeq) countEl.textContent = 'Could not load locations';
    }
  }

  let timer;
  searchBox.addEventListener('input', () => {
    clearMarkers();                         // the previous marker disappears as soon as you type
    clearTimeout(timer);
    timer = setTimeout(() => load(searchBox.value.trim()), 200);
  });

  // ---------------- my location ----------------
  function locate() {
    return new Promise(resolve => {
      if (!navigator.geolocation) { toast('Your browser cannot share location.'); return resolve(null); }
      navigator.geolocation.getCurrentPosition(pos => {
        const p = [pos.coords.latitude, pos.coords.longitude];
        if (!campusBounds.contains(p)) { toast('You appear to be outside the campus area.'); return resolve(null); }
        myPos = p;
        if (meMarker) meMarker.remove();
        meMarker = L.marker(p, { icon: L.divIcon({ className: '', html: '<div class="me-dot"></div>', iconSize: [14, 14] }) }).addTo(map);
        resolve(p);
      }, () => { toast('Location permission was denied.'); resolve(null); }, { enableHighAccuracy: true, timeout: 10000 });
    });
  }
  $('locateBtn').addEventListener('click', async () => {
    if (await locate()) { toast('Showing distance and time from you.'); load(searchBox.value.trim()); }
  });

  // ---------------- directions ----------------
  function fillSelects() {
    const make = sel => {
      const keep = sel.value;
      sel.innerHTML = '';
      const first = document.createElement('option'); first.value = ''; first.textContent = 'Choose a place'; sel.append(first);
      const me = document.createElement('option'); me.value = 'me'; me.textContent = 'My location'; sel.append(me);
      allLocs.filter(inCampus).sort((a, b) => a.name.localeCompare(b.name)).forEach(l => {
        const o = document.createElement('option'); o.value = String(l.id); o.textContent = l.name; sel.append(o);
      });
      sel.value = keep;
    };
    make(fromSel); make(toSel);
  }

  function setTo(id) { toSel.value = String(id); if (!fromSel.value && myPos) fromSel.value = 'me'; switchTab('directions'); if (fromSel.value) showRoute(); }
  function setFrom(id) { fromSel.value = String(id); switchTab('directions'); if (toSel.value) showRoute(); }

  document.querySelectorAll('.mode').forEach(b => b.addEventListener('click', () => {
    mode = b.dataset.mode;
    document.querySelectorAll('.mode').forEach(x => x.classList.toggle('on', x === b));
    if (lastRoute) showRoute();
  }));
  $('swapBtn').onclick = () => { const t = fromSel.value; fromSel.value = toSel.value; toSel.value = t; if (lastRoute) showRoute(); };
  $('goBtn').onclick = () => showRoute();
  $('clearBtn').onclick = () => { clearRoute(); fromSel.value = ''; toSel.value = ''; };

  function clearRoute() {
    routeSeq++;
    routeLayer.clearLayers();
    $('summary').hidden = true; $('summary').className = 'summary';
    $('steps').innerHTML = '';
    lastRoute = false;
  }

  function showMessage(text, isError) {
    const s = $('summary');
    s.hidden = false; s.className = 'summary' + (isError ? ' error' : '');
    s.innerHTML = '';
    s.append(el('div', 'line', text));
  }

  function pointOf(v) {
    if (v === 'me') return { name: 'My location', pos: myPos };
    const l = byId(v);
    return l ? { name: l.name, pos: ll(l) } : null;
  }

  function nearestPlace(lngLat, maxM) {
    const p = [lngLat[1], lngLat[0]];
    let best = null, bestD = maxM;
    allLocs.filter(inCampus).forEach(l => { const d = G.distanceM(p, ll(l)); if (d < bestD) { best = l; bestD = d; } });
    return best ? best.name : null;
  }

  async function showRoute() {
    const mySeq = ++routeSeq;
    routeLayer.clearLayers(); $('steps').innerHTML = '';
    if (!fromSel.value || !toSel.value) return showMessage('Choose where you are starting and where you are going.', true);
    if (fromSel.value === toSel.value) return showMessage('The start and the destination are the same place.', true);
    for (const v of [fromSel.value, toSel.value]) {
      if (v === 'me' && !myPos) { showMessage('Finding your location…'); if (!(await locate())) return showMessage('Could not get your location. Pick a start place from the list instead.', true); }
    }
    if (mySeq !== routeSeq) return;
    const A = pointOf(fromSel.value), B = pointOf(toSel.value);
    const straight = G.distanceM(A.pos, B.pos);
    showMessage('Finding the best route…');

    routeLayer.addLayer(L.marker(A.pos, { icon: abIcon('A', '') }));
    routeLayer.addLayer(L.marker(B.pos, { icon: abIcon('B', 'b') }));

    const profile = { walk: 'foot', bike: 'bike', drive: 'car' }[mode];
    const url = 'https://routing.openstreetmap.de/routed-' + profile + '/route/v1/driving/' +
      A.pos[1] + ',' + A.pos[0] + ';' + B.pos[1] + ',' + B.pos[0] + '?overview=full&geometries=geojson&steps=true';
    let data = null;
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 9000);
      const r = await fetch(url, { signal: ctl.signal }); clearTimeout(t);
      data = await r.json();
      if (data.code !== 'Ok' || !data.routes || !data.routes[0]) data = null;
    } catch (e) { data = null; }
    if (mySeq !== routeSeq) return;

    lastRoute = true;
    const s = $('summary'); s.hidden = false; s.className = 'summary'; s.innerHTML = '';
    const stepsEl = $('steps');

    if (data) {
      const route = data.routes[0];
      const path = route.geometry.coordinates.map(c => [c[1], c[0]]);
      routeLayer.addLayer(L.polyline(path, { color: '#1e6fff', weight: 6, opacity: .9 }));
      map.fitBounds(L.latLngBounds(path).extend(A.pos).extend(B.pos), { padding: [60, 60], maxZoom: 18 });

      const big = el('div', 'big', G.fmtDistance(route.distance) + ' · ');
      big.append(el('small', '', G.eta(route.distance, mode)));
      s.append(big, el('div', 'route-names', A.name + '  →  ' + B.name),
        el('div', 'line', 'Straight-line distance: ' + G.fmtDistance(straight)),
        el('div', 'line', 'Time assumes about ' + G.SPEEDS[mode] + ' km/h.'));
      const snap = (data.waypoints || []).some(w => w.distance > 150);
      if (snap) s.append(el('div', 'note', 'Some roads near the start or end are not fully mapped, so this route is approximate.'));

      const steps = (route.legs[0].steps || []).filter(st => st.distance > 0 || (st.maneuver && st.maneuver.type === 'arrive'));
      steps.forEach((st, i) => {
        const near = st.name ? null : nearestPlace(st.maneuver.location, 80);
        const li = el('li', i === steps.length - 1 ? 'last' : '');
        li.append(el('span', '', G.stepText(st, B.name, near, mode)), el('span', 'd', st.distance > 0 ? G.fmtDistance(st.distance) : ''));
        stepsEl.append(li);
      });
    } else {
      routeLayer.addLayer(L.polyline([A.pos, B.pos], { color: '#1e6fff', weight: 5, dashArray: '8 10' }));
      map.fitBounds(L.latLngBounds([A.pos, B.pos]), { padding: [80, 80], maxZoom: 18 });
      const approx = straight * 1.3;
      const big = el('div', 'big', G.fmtDistance(straight) + ' · ');
      big.append(el('small', '', '~' + G.eta(approx, mode)));
      s.append(big, el('div', 'route-names', A.name + '  →  ' + B.name),
        el('div', 'line', 'Straight-line distance. The time adds about 30% for bends in the path.'),
        el('div', 'note', 'Turn-by-turn directions could not be loaded (they need an internet connection). Showing a straight line instead.'));
      const li = el('li', 'last');
      li.append(el('span', '', 'Head ' + G.compass(G.bearing(A.pos, B.pos)) + ' for about ' + G.fmtDistance(straight) + ' to reach ' + B.name + '.'), el('span', 'd', ''));
      stepsEl.append(li);
    }
  }

  // ---------------- start ----------------
  try { allLocs = await (await fetch('/api/locations')).json(); } catch (e) { allLocs = []; }
  fillSelects();
  load('');
});
