(function () {
  const $ = id => document.getElementById(id);
  const loginView = $('loginView'), dashView = $('dashView'), logoutBtn = $('logoutBtn');
  const rowsEl = $('rows'), editor = $('editor'), editForm = $('editForm');
  let locations = [];
  let pickMap, pickMarker, cfg;
  fetch('campus-config.json').then(r => r.json()).then(c => { cfg = c; });

  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => ({}));
    if (r.status === 401 && url !== '/api/login') showLogin();
    if (!r.ok) throw new Error(data.error || 'Something went wrong.');
    return data;
  }

  function showLogin() { loginView.hidden = false; dashView.hidden = true; logoutBtn.hidden = true; }
  function showDash() { loginView.hidden = true; dashView.hidden = false; logoutBtn.hidden = false; loadAll(); }

  async function loadAll() {
    locations = await (await fetch('/api/locations')).json();
    $('total').textContent = locations.length;
    rowsEl.innerHTML = '';
    if (!locations.length) {
      const tr = document.createElement('tr'), td = document.createElement('td');
      td.colSpan = 4; td.textContent = 'No locations yet. Click "Add location".'; td.style.color = '#6b6b73';
      tr.appendChild(td); rowsEl.appendChild(tr); return;
    }
    locations.forEach(l => {
      const tr = document.createElement('tr');
      const name = document.createElement('td'); name.textContent = l.name; name.style.fontWeight = '650';
      const desc = document.createElement('td'); desc.textContent = l.description || '';
      const co = document.createElement('td'); co.className = 'coords';
      co.textContent = (l.latitude !== null && l.longitude !== null) ? l.latitude + ', ' + l.longitude : 'not set';
      const act = document.createElement('td'); act.className = 'act';
      const e = document.createElement('button'); e.className = 'edit'; e.textContent = 'Edit'; e.onclick = () => openEditor(l);
      const d = document.createElement('button'); d.className = 'del'; d.textContent = 'Delete'; d.onclick = () => remove(l);
      act.append(e, d);
      tr.append(name, desc, co, act); rowsEl.appendChild(tr);
    });
  }

  async function remove(l) {
    if (!confirm('Delete "' + l.name + '"? This cannot be undone.')) return;
    try { await api('DELETE', '/api/admin/locations/' + l.id); loadAll(); } catch (e) { alert(e.message); }
  }

  function setPick(lat, lng) {
    if (!pickMap.campusBounds.contains([lat, lng])) {
      $('editError').textContent = 'That point is outside the campus area. Pick a spot inside it.';
      return;
    }
    $('editError').textContent = '';
    editForm.latitude.value = lat.toFixed(6);
    editForm.longitude.value = lng.toFixed(6);
    if (pickMarker) pickMarker.setLatLng([lat, lng]); else pickMarker = L.marker([lat, lng]).addTo(pickMap);
  }

  function openEditor(l) {
    $('editTitle').textContent = l ? 'Edit location' : 'Add location';
    $('editError').textContent = '';
    editForm.reset();
    editForm.id.value = l ? l.id : '';
    editForm.name.value = l ? l.name : '';
    editForm.description.value = l ? l.description : '';
    editForm.latitude.value = l && l.latitude !== null ? l.latitude : '';
    editForm.longitude.value = l && l.longitude !== null ? l.longitude : '';
    editor.showModal();

    if (!pickMap) {
      pickMap = window.makeCampusMap('pickMap', cfg);
      pickMap.on('click', ev => setPick(ev.latlng.lat, ev.latlng.lng));
    }
    if (pickMarker) { pickMarker.remove(); pickMarker = null; }
    setTimeout(() => {
      pickMap.invalidateSize();
      if (l && l.latitude !== null && l.longitude !== null && pickMap.campusBounds.contains([l.latitude, l.longitude])) {
        pickMarker = L.marker([l.latitude, l.longitude]).addTo(pickMap);
        pickMap.setView([l.latitude, l.longitude], 17);
      } else {
        pickMap.fitBounds(pickMap.campusBounds);
      }
    }, 50);
  }

  $('addBtn').onclick = () => openEditor(null);
  $('cancelBtn').onclick = () => editor.close();

  editForm.addEventListener('submit', async ev => {
    ev.preventDefault();
    const body = { name: editForm.name.value, description: editForm.description.value, latitude: editForm.latitude.value, longitude: editForm.longitude.value };
    const id = editForm.id.value;
    try {
      await api(id ? 'PUT' : 'POST', id ? '/api/admin/locations/' + id : '/api/admin/locations', body);
      editor.close(); loadAll();
    } catch (e) { $('editError').textContent = e.message; }
  });

  $('loginForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    $('loginError').textContent = '';
    try {
      await api('POST', '/api/login', { username: ev.target.username.value, password: ev.target.password.value });
      ev.target.password.value = '';
      showDash();
    } catch (e) { $('loginError').textContent = e.message; }
  });

  logoutBtn.onclick = async () => { await api('POST', '/api/logout'); showLogin(); };

  fetch('/api/me').then(r => r.ok ? showDash() : showLogin());
})();
