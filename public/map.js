/* Small Leaflet helpers shared by the event map, Explore and Journeys. */
'use strict';
const PMap = {
  // a colour from the current theme, e.g. PMap.color('--accent')
  color: name => getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
  ok: () => typeof window.L !== 'undefined',
  create(el, { center = [20, 0], zoom = 2, minimal = false } = {}) {
    if (!PMap.ok()) { el.innerHTML = '<p class="muted small" style="padding:12px">Map unavailable (could not load the map library).</p>'; return null; }
    const map = L.map(el, {
      zoomControl: false, attributionControl: true,
      // smooth zooming: quarter steps, half a level per button press, and much calmer scroll/trackpad zoom
      zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 160, wheelDebounceTime: 30,
      bounceAtZoomLimits: false, inertia: true, inertiaDeceleration: 2200, inertiaMaxSpeed: 1600, easeLinearity: 0.2,
      zoomAnimation: true, fadeAnimation: true, markerZoomAnimation: true, zoomAnimationThreshold: 6,
      minZoom: 2, maxZoom: 19, tapTolerance: 20,
    }).setView(center, zoom);
    // a "back to start" button above the zoom buttons: flies back to the starting view (your dot and the route)
    map._pmHome = () => map.flyTo(center, zoom, { duration: 0.6 });
    const Home = L.Control.extend({ options: { position: 'bottomright' }, onAdd() {
      const b = L.DomUtil.create('button', 'pm-home');
      b.type = 'button'; b.title = 'Back to the start'; b.setAttribute('aria-label', 'Back to the start');
      b.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/><circle cx="12" cy="12" r="7.5"/></svg>';
      L.DomEvent.disableClickPropagation(b);
      L.DomEvent.on(b, 'click', e => { L.DomEvent.preventDefault(e); map._pmHome?.(); });
      return b;
    } });
    L.control.zoom({ position: 'bottomright', zoomInTitle: 'Zoom in', zoomOutTitle: 'Zoom out' }).addTo(map);
    new Home().addTo(map); // added after, so it sits above the zoom buttons
    el.classList.add('pm-map');
    PMap.last = map; // the most recent map (handy for checks)
    if (minimal) { map.attributionControl.setPrefix(false); el.classList.add('map-min'); }
    // map style follows the colour scheme: a calm light basemap, or a dark one for dark mode
    const dark = PMap.color('--tiles') === 'dark';
    const osm = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
    const vector = () => {
      // smooth, modern vector map (OpenFreeMap, drawn on the device by MapLibre) in PaceMates' own warm colours
      const v = L.maplibreGL({ style: PMap._styles[dark ? 'dark' : 'light'], attribution: `<a href="https://openfreemap.org">OpenFreeMap</a> ${osm}`, interactive: false }).addTo(map);
      el.classList.add('map-vector');
      return v;
    };
    if (PMap.vectorReady() && PMap._styles[dark ? 'dark' : 'light']) vector();
    else {
      // the vector map is still downloading: show plain map tiles straight away, then swap in the vector map when it's ready
      const raster = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, maxNativeZoom: 19, attribution: osm, keepBuffer: 4, updateWhenZooming: false, updateWhenIdle: false }).addTo(map);
      Promise.all([PMap.loadVector(), PMap.loadStyle(dark)]).then(() => {
        if (!map._loaded && !map._container) return;
        if (!document.body.contains(el) || !PMap.vectorReady() || !PMap._styles[dark ? 'dark' : 'light']) return;
        const v = vector();
        v.getMaplibreMap?.().once('idle', () => { try { map.removeLayer(raster); } catch { /* map closed */ } });
        setTimeout(() => { try { map.removeLayer(raster); } catch { /* map closed */ } }, 4000); // in case it never reports idle
      });
    }
    el.classList.toggle('map-dark', dark);
    el.classList.toggle('map-calm', !dark);
    // maps created inside freshly inserted HTML need a size check once laid out
    setTimeout(() => map.invalidateSize(), 50);
    return map;
  },
  // live maps (following you on a walk or run): "back to start" centres on where you are now
  setHome(map, latlng, zoom) { if (map) map._pmHome = () => map.flyTo(latlng, zoom || Math.max(map.getZoom(), 16), { duration: 0.6 }); },
  // the vector map library is big, so it loads quietly in the background after the page opens
  vectorReady: () => !!(window.maplibregl && L.maplibreGL && (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } })()),
  _styles: {},
  _styleLoads: {},
  loadStyle(dark) {
    const key = dark ? 'dark' : 'light';
    return (PMap._styleLoads[key] ||= fetch('https://tiles.openfreemap.org/styles/liberty').then(r => r.json())
      .then(j => { PMap._styles[key] = PMap.recolour(j, dark); }).catch(() => { delete PMap._styleLoads[key]; }));
  },
  loadVector() {
    if (PMap._vec) return PMap._vec;
    const add = (tag, attrs) => new Promise((ok, no) => { const e = document.createElement(tag); Object.assign(e, attrs); e.onload = ok; e.onerror = no; document.head.appendChild(e); });
    // the map style (recoloured) downloads at the same time as the library
    const style = PMap.loadStyle(PMap.color('--tiles') === 'dark');
    return (PMap._vec = Promise.all([style, add('link', { rel: 'stylesheet', href: 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css' }).catch(() => {})
      .then(() => add('script', { src: 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js' }))
      .then(() => add('script', { src: 'https://cdn.jsdelivr.net/npm/@maplibre/maplibre-gl-leaflet@0.0.22/leaflet-maplibre-gl.js' }))])
      .catch(() => { PMap._vec = null; }));
  },
  // PaceMates' map palette: warm cream land, fresh greens, soft aqua water, peachy buildings, honey main roads
  recolour(style, dark) {
    // "dusk": a darker, playful palette (deep indigo land, emerald parks, ocean-blue water, golden main roads)
    const P = { bg: '#1f2335', land: '#242840', park: '#1f6b4e', wood: '#1b5c43', grass: '#25775a', water: '#1d6fae', waterLine: '#2f86c4', sand: '#4a4438', building: '#2d3250',
      minor: '#363c5c', minorCase: '#262a42', mid: '#454c74', midCase: '#2a2f4a', major: '#59628f', majorCase: '#30365a', motor: '#7468ad', motorCase: '#3a3366', rail: '#3f4566',
      text: '#d9d6f2', halo: '#1f2335', waterText: '#9ad2ff' };
    const set = (l, prop, v) => { l.paint = { ...(l.paint || {}), [prop]: v }; };
    for (const l of style.layers || []) {
      const id = l.id;
      if (l.type === 'background') set(l, 'background-color', P.bg);
      else if (l.type === 'fill') {
        if (/water/.test(id)) set(l, 'fill-color', P.water);
        else if (/park/.test(id)) set(l, 'fill-color', P.park);
        else if (/wood|forest/.test(id)) set(l, 'fill-color', P.wood);
        else if (/grass|pitch|cemetery|wetland/.test(id)) set(l, 'fill-color', P.grass);
        else if (/sand/.test(id)) set(l, 'fill-color', P.sand);
        else if (/residential/.test(id)) set(l, 'fill-color', P.land);
        else if (/building/.test(id)) set(l, 'fill-color', P.building);
        else set(l, 'fill-color', P.land); // schools, hospitals, aeroways… blend in
      } else if (l.type === 'fill-extrusion') { set(l, 'fill-extrusion-color', P.building); set(l, 'fill-extrusion-opacity', 0.75); }
      else if (l.type === 'line') {
        const casing = /casing/.test(id);
        if (/waterway/.test(id)) set(l, 'line-color', P.waterLine);
        else if (/park_outline/.test(id)) set(l, 'line-color', P.wood);
        else if (/rail/.test(id)) set(l, 'line-color', P.rail);
        else if (/motorway/.test(id)) set(l, 'line-color', casing ? P.motorCase : P.motor);
        else if (/trunk|primary|major/.test(id)) set(l, 'line-color', casing ? P.majorCase : P.major);
        else if (/secondary|tertiary/.test(id)) set(l, 'line-color', casing ? P.midCase : P.mid);
        else if (/minor|street|service|link|track|path|pedestrian/.test(id)) set(l, 'line-color', casing ? P.minorCase : P.minor);
      } else if (l.type === 'symbol' && l.layout?.['text-field']) {
        set(l, 'text-color', /water/.test(id) ? P.waterText : P.text); set(l, 'text-halo-color', P.halo); set(l, 'text-halo-width', 1.4);
      }
    }
    return style;
  },
  line(map, pts, color, { weight = 5, opacity = 0.9, dash = null } = {}) {
    return L.polyline(pts, { color, weight, opacity, dashArray: dash, lineCap: 'round', lineJoin: 'round', smoothFactor: 1.5, className: 'pm-route' }).addTo(map);
  },
  dot(map, latlng, color, { label = '', radius = 8 } = {}) {
    const m = L.circleMarker(latlng, { radius, color: '#fff', weight: 3, fillColor: color, fillOpacity: 1 }).addTo(map);
    if (label) m.bindTooltip(label, { permanent: true, direction: 'top', offset: [0, -8], className: 'map-label' });
    return m;
  },
  pin(map, latlng, text) {
    return L.marker(latlng, { icon: L.divIcon({ className: 'map-pin', html: '<span class="pin"></span>', iconSize: [20, 20], iconAnchor: [10, 10] }) })
      .addTo(map).bindTooltip(text, { direction: 'top', offset: [0, -20] });
  },
  fit(map, layers, maxZoom = 17) {
    const pts = layers.flatMap(l => (l.getLatLngs ? l.getLatLngs().flat(2) : [l.getLatLng()]));
    if (!pts.length) return;
    const bounds = L.latLngBounds(pts);
    map._pmHome = () => map.flyToBounds(bounds, { padding: [28, 28], maxZoom, duration: 0.6 }); // "back to start" returns here
    const go = () => { map.invalidateSize(); map.fitBounds(bounds, { padding: [28, 28], maxZoom }); };
    map.invalidateSize();
    if (map.getSize().x > 0) go(); else setTimeout(go, 120); // wait until the map has been laid out
  },
};
// colours for other people on the map: distinct from each other and readable on light or dark maps
const PALETTE = ['#e5484d', '#8e4ec6', '#12a594', '#f5a524', '#d6409f', '#3e63dd', '#2b9a66', '#ad7f58', '#0090ff', '#e54666'];

// start fetching the vector map soon after the page opens, so it's ready before anyone opens a map
if (typeof window !== 'undefined') setTimeout(() => PMap.ok() && PMap.loadVector(), 0); // start straight away
