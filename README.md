# Campus Compass

Campus map for the University of Abuja main campus. Runs with plain Node.js:
no XAMPP, no MySQL, no npm install.

## Start
1. Install Node.js 22.13 or newer (https://nodejs.org).
2. Open PowerShell in this folder.
3. Run:

    node server.js

4. Open http://localhost:3000 (public site) and http://localhost:3000/admin (admin).

Default admin login: admin / admin123
To change it, copy .env.example to .env, edit the values, and restart.

## Campus area
The map cannot be moved outside the campus area, and the admin panel refuses
coordinates outside it. The area is set in public/campus-config.json
("bounds": south-west corner, then north-east corner). Edit it if the area
needs to be bigger or smaller.

## Directions and travel time
- Open the Directions tab, choose where you start and where you are going, pick Walk, Bike or Drive, then press "Show route".
- You can also click a building on the map and use "Directions to here" or "Start from here".
- Travel time is worked out from distance at about 5 km/h walking, 15 km/h by bike and 25 km/h driving.
  Change these speeds in SPEEDS at the top of public/js/geo.js.
- Turn-by-turn steps come from the free OpenStreetMap routing service (routing.openstreetmap.de), which needs
  internet. Without it the app shows a straight line and a compass direction instead.
  That service asks for light, non-commercial use (about 1 request per second), which is fine for this project.

## Adding buildings
Log in to /admin, click "Add location", switch the map to Satellite, and click
on the building. The coordinates fill in by themselves.

## Notes
- Data lives in one file: data/campus.db (created on first run).
- Maps use OpenStreetMap (Streets) and Esri (Satellite). No API key needed.
- Leaflet is bundled in public/vendor, so only map tiles need internet.
