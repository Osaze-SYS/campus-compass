// Distance, time and plain-language direction helpers (no map code in here).
(function (root) {
  const SPEEDS = { walk: 5, bike: 15, drive: 25 };           // km/h, simple assumptions
  const MODE_WORD = { walk: 'walk', bike: 'by bike', drive: 'drive' };
  const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

  function distanceM(a, b) {                                  // a, b = [lat, lng]; straight line in metres
    const R = 6371000, rad = x => x * Math.PI / 180;
    const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function bearing(a, b) {                                    // degrees clockwise from north
    const rad = x => x * Math.PI / 180, deg = x => x * 180 / Math.PI;
    const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
    const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
    return (deg(Math.atan2(y, x)) + 360) % 360;
  }
  const compass = deg => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

  function fmtDistance(m) {
    if (m < 1000) {
      const r = m < 100 ? Math.max(5, Math.round(m / 5) * 5) : Math.round(m / 10) * 10;
      return r >= 1000 ? '1.0 km' : r + ' m';
    }
    return (m / 1000).toFixed(1) + ' km';
  }
  function etaMinutes(m, mode) { return (m / 1000) / SPEEDS[mode] * 60; }
  function fmtTime(min) {
    if (min < 1) return 'under 1 min';
    const r = Math.round(min);
    if (r < 60) return r + ' min';
    const h = Math.floor(r / 60), mm = r % 60;
    return h + ' h' + (mm ? ' ' + String(mm).padStart(2, '0') + ' min' : '');
  }
  const eta = (m, mode) => fmtTime(etaMinutes(m, mode)) + ' ' + MODE_WORD[mode];

  const SIDE = {
    'left': 'left', 'slight left': 'slightly left', 'sharp left': 'sharp left',
    'right': 'right', 'slight right': 'slightly right', 'sharp right': 'sharp right'
  };
  // Turns one routing step into a plain sentence. nearName = a known place close by (used when the road has no name).
  function stepText(step, destName, nearName, mode) {
    const m = step.maneuver || {}, name = step.name || '';
    const on = name ? ' on ' + name : '';
    const onto = name ? ' onto ' + name : '';
    const side = SIDE[m.modifier] || '';
    let t;
    switch (m.type) {
      case 'depart':
        t = (mode === 'drive' ? 'Head ' : mode === 'bike' ? 'Head ' : 'Walk ') + compass(m.bearing_after || 0) + on; break;
      case 'arrive':
        t = 'You have arrived at ' + destName +
          (m.modifier === 'left' ? '. It is on your left.' : m.modifier === 'right' ? '. It is on your right.' : '.');
        return t;
      case 'turn':
        if (m.modifier === 'straight') t = 'Continue straight' + on;
        else if (m.modifier === 'uturn') t = 'Make a U-turn' + on;
        else t = 'Turn ' + (side || 'ahead') + onto;
        break;
      case 'end of road':
        t = 'At the end of the road, turn ' + (side || 'ahead') + onto; break;
      case 'fork':
        t = 'At the fork, keep ' + (/left/.test(m.modifier || '') ? 'left' : /right/.test(m.modifier || '') ? 'right' : 'straight') + on; break;
      case 'roundabout': case 'rotary':
        t = 'At the roundabout, take exit ' + (m.exit || 1) + onto; break;
      case 'roundabout turn':
        t = 'At the roundabout, turn ' + (side || 'ahead') + onto; break;
      case 'exit roundabout': case 'exit rotary':
        t = 'Leave the roundabout' + onto; break;
      case 'merge':
        t = 'Merge ' + (side || 'ahead') + onto; break;
      case 'new name': case 'continue':
        t = (side && m.modifier !== 'straight' ? 'Bear ' + side.replace('slightly ', '') : 'Continue straight') + on; break;
      default:
        t = 'Continue' + on;
    }
    if (!name && nearName) t += ' (near ' + nearName + ')';
    return t;
  }

  const api = { SPEEDS, MODE_WORD, distanceM, bearing, compass, fmtDistance, etaMinutes, fmtTime, eta, stepText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Geo = api;
})(typeof window !== 'undefined' ? window : globalThis);
