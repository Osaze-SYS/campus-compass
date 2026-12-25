// Shared map setup: locks the map to the campus and adds Streets / Satellite layers.
window.makeCampusMap = function (elementId, cfg) {
  const bounds = L.latLngBounds(cfg.bounds);
  const map = L.map(elementId, {
    maxBounds: bounds.pad(0.02),
    maxBoundsViscosity: 1.0,
    zoomSnap: 0.5
  });
  const streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, bounds: bounds.pad(0.02), attribution: '&copy; OpenStreetMap contributors'
  });
  const satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, maxNativeZoom: 17, bounds: bounds.pad(0.02), attribution: 'Tiles &copy; Esri'
  });
  streets.addTo(map);
  L.control.layers({ 'Streets': streets, 'Satellite': satellite }, null, { position: 'topright' }).addTo(map);
  map.fitBounds(bounds);
  map.setMinZoom(map.getBoundsZoom(bounds.pad(0.02)));
  map.campusBounds = bounds;
  return map;
};
