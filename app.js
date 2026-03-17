// ════════════════════════════════════════════════════════
//  RAPID GO – app.js  v6  |  Better than Rapido & Uber
// ════════════════════════════════════════════════════════

// ── Firebase ──────────────────────────────────────────────
let db;
try {
    if (window.firebaseConfig) {
        firebase.initializeApp(window.firebaseConfig);
        db = firebase.firestore();
        console.log('🔥 Firebase OK');
    }
} catch (e) { console.warn('Firebase unavailable – local fallback.'); }

// ── App State ─────────────────────────────────────────────
const appState = {
    user: { name:'', phone:'', email:'', isLoggedIn:false, uid:'', referralCode:'', wallet:150 },
    booking: {
        type:'ride', origin:'', dest:'',
        originCoord:null, destCoord:null,
        date:'', item:'', distKm:0,
        selectedResult:null, currentResults:[],
        discountedPrice:null, scheduled:false, scheduledTime:'', womenOnly:false
    }
};

// ── Map vars ───────────────────────────────────────────────
let map, pickupMarker, dropMarker, routeLayer;
let pickupCoord = null, dropCoord = null;
let nearbyVehicleMarkers = [];
let lastRouteCoords = [];

// ── Vehicle config ─────────────────────────────────────────
const RIDE_VEHICLES = [
    { id:1, svc:'Rapid Bike',  icon:'bicycle',     mapEmoji:'🏍️', color:'orange', baseFare:25,  perKm:8,  speedKmh:22, capacity:'1 person',  desc:'Fastest • Bikes & scooters', safetyScore:4.7 },
    { id:2, svc:'Rapid Auto',  icon:'car-sport',   mapEmoji:'🛺',  color:'orange', baseFare:35,  perKm:13, speedKmh:28, capacity:'3 persons', desc:'Affordable 3-wheeler',        safetyScore:4.6 },
    { id:3, svc:'Rapid Mini',  icon:'car',         mapEmoji:'🚗',  color:'cyan',   baseFare:60,  perKm:16, speedKmh:32, capacity:'4 persons', desc:'AC hatchback',                safetyScore:4.8 },
    { id:4, svc:'Rapid Sedan', icon:'car',         mapEmoji:'🚙',  color:'cyan',   baseFare:90,  perKm:22, speedKmh:38, capacity:'4 persons', desc:'Premium AC sedan',            safetyScore:4.9 },
    { id:5, svc:'Rapid SUV',   icon:'car-outline', mapEmoji:'🚐',  color:'cyan',   baseFare:140, perKm:28, speedKmh:38, capacity:'6 persons', desc:'Spacious SUV',                safetyScore:4.8 },
    { id:6, svc:'Rapid Women', icon:'person',      mapEmoji:'🚗',  color:'cyan',   baseFare:70,  perKm:18, speedKmh:32, capacity:'4 persons', desc:'Women drivers only 🌸',       safetyScore:5.0, womenOnly:true },
];
const PARCEL_VEHICLES = [
    { id:7,  svc:'Bike Courier',      icon:'bicycle',      mapEmoji:'🏍️', color:'orange', baseFare:30,  perKm:9,  speedKmh:22, capacity:'≤2 kg',  desc:'Documents & small items',   safetyScore:4.6 },
    { id:8,  svc:'2-Hour Express',    icon:'flash',        mapEmoji:'🚗',  color:'cyan',   baseFare:70,  perKm:14, speedKmh:32, capacity:'≤5 kg',  desc:'Guaranteed 2-hr delivery',  safetyScore:4.8 },
    { id:9,  svc:'Same Day Delivery', icon:'cube',         mapEmoji:'🚐',  color:'orange', baseFare:50,  perKm:11, speedKmh:28, capacity:'≤10 kg', desc:'Delivered by end of day',   safetyScore:4.7 },
    { id:10, svc:'Large Cargo',       icon:'cube-outline', mapEmoji:'🚛',  color:'cyan',   baseFare:120, perKm:20, speedKmh:28, capacity:'≤30 kg', desc:'Furniture & appliances',    safetyScore:4.5 },
];

function calcPrice(v, km) {
    const h = new Date().getHours();
    const surge = (h>=8&&h<=10)||(h>=18&&h<=21) ? 1.15 : 1.0;
    return Math.round((v.baseFare + v.perKm * km) * surge);
}
function calcEta(v) {
    return v.id<=2 ? Math.floor(Math.random()*3)+1 : v.id<=4 ? Math.floor(Math.random()*4)+3 : Math.floor(Math.random()*5)+4;
}

// ── DOM Ready ──────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.screen').forEach(el => el.classList.add('hidden'));
    const splash = document.getElementById('splashScreen');
    if (splash) splash.style.display = 'flex';

    setTimeout(() => {
        if (splash) {
            splash.style.transition = 'opacity 0.6s';
            splash.style.opacity = '0';
            setTimeout(() => { splash.style.display='none'; switchScreen('selectionScreen'); }, 600);
        }
    }, 2800);

    const today = new Date().toISOString().split('T')[0];
    const di = document.getElementById('r_date');
    if (di) { di.min=today; di.value=today; }

    initMap();
    updateWalletBadge();
    checkWeather();
    injectDynamicStyles();
});

// ══════════════════════════════════════════════════════════
//  MAP SYSTEM
// ══════════════════════════════════════════════════════════
function initMap() {
    const el = document.getElementById('map');
    if (!el || typeof L === 'undefined') return;

    map = L.map('map', { zoomControl:true, attributionControl:false }).setView([17.0005, 81.8040], 14);

    // Dark themed tiles (matches app perfectly)
    currentTileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom:19, attribution:'© OpenStreetMap' }).addTo(map);
    L.control.attribution({ position:'bottomleft', prefix:'' }).addAttribution('© OpenStreetMap © CARTO').addTo(map);

    // Show nearby vehicles on load
    spawnNearbyVehicles([17.0005, 81.8040]);

    map.on('click', (e) => {
        const { lat, lng } = e.latlng;
        if (!pickupCoord) {
            placePickup(lat, lng);
            revGeo(lat, lng, name => { setInputVal('r_origin',name); setInputVal('p_origin',name); appState.booking.origin=name; });
        } else if (!dropCoord) {
            placeDrop(lat, lng);
            revGeo(lat, lng, name => { setInputVal('r_dest',name); setInputVal('p_dest',name); appState.booking.dest=name; });
            buildRoute();
        } else {
            resetMarkers();
            placePickup(lat, lng);
            revGeo(lat, lng, name => { setInputVal('r_origin',name); setInputVal('p_origin',name); appState.booking.origin=name; });
        }
    });
}

// ── Nearby vehicle icons on map ────────────────────────────
function spawnNearbyVehicles(center) {
    clearNearbyVehicles();
    const fleet = ['🏍️','🛺','🚗','🚗','🚙','🏍️','🛺','🚗','🏍️','🚗'];
    fleet.forEach((emoji, i) => {
        const angle = (i / fleet.length) * 2 * Math.PI;
        const r = 0.006 + Math.random() * 0.011;
        const lat = center[0] + r * Math.sin(angle) + (Math.random()-0.5)*0.003;
        const lng = center[1] + r * Math.cos(angle) + (Math.random()-0.5)*0.003;
        const delay = (i * 0.3).toFixed(1);
        const icon = L.divIcon({
            className: '',
            html: `<div style="font-size:22px;line-height:1;display:block;animation:vehicleFloat 2.8s ease-in-out ${delay}s infinite;filter:drop-shadow(0 2px 8px rgba(0,0,0,.8));user-select:none;">${emoji}</div>`,
            iconSize:[28,28], iconAnchor:[14,14]
        });
        nearbyVehicleMarkers.push(L.marker([lat,lng],{icon,interactive:false}).addTo(map));
    });
}

function clearNearbyVehicles() {
    nearbyVehicleMarkers.forEach(m => { try { map.removeLayer(m); } catch(e){} });
    nearbyVehicleMarkers = [];
}

// ── Live rider tracking on success screen ──────────────────
function startRiderAnimation(from, to, routeCoords) {
    if (!map || !window.trackMap) {
        // init track map if not yet created
        const trackEl = document.getElementById('trackingMap');
        if (!trackEl) return;
        window.trackMap = L.map('trackingMap', { zoomControl:false, attributionControl:false, dragging:false, scrollWheelZoom:false });
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom:19, attribution:'' }).addTo(window.trackMap);
    }
    setTimeout(() => window.trackMap.invalidateSize(), 100);
    window.trackMap.setView([from.lat, from.lng], 14);

    // Route line
    if (window.trackRouteLayer) window.trackMap.removeLayer(window.trackRouteLayer);
    const coords = (routeCoords && routeCoords.length > 1) ? routeCoords : [[from.lat,from.lng],[to.lat,to.lng]];
    window.trackRouteLayer = L.polyline(coords, { color:'#00F2FE', weight:5, opacity:0.8, dashArray:'10,6' }).addTo(window.trackMap);

    // Pickup/drop markers
    ['trackPickupM','trackDropM'].forEach(k => { if(window[k]) window.trackMap.removeLayer(window[k]); });
    window.trackPickupM = L.marker([from.lat,from.lng], { icon: L.divIcon({ className:'', html:'<div style="background:#00F2FE;width:14px;height:14px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 10px #00F2FE;"></div>', iconSize:[14,14], iconAnchor:[7,7] }) }).addTo(window.trackMap);
    window.trackDropM   = L.marker([to.lat,to.lng],   { icon: L.divIcon({ className:'', html:'<div style="background:#EE0979;width:14px;height:14px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 10px #EE0979;"></div>', iconSize:[14,14], iconAnchor:[7,7] }) }).addTo(window.trackMap);

    // Animated rider
    if (window.riderM) window.trackMap.removeLayer(window.riderM);
    const emoji = appState.booking.selectedResult?.mapEmoji || '🚗';
    window.riderM = L.marker([from.lat,from.lng], {
        icon: L.divIcon({ className:'', html:`<div class="rider-marker-live">${emoji}</div>`, iconSize:[40,40], iconAnchor:[20,20] })
    }).addTo(window.trackMap);

    // Fit bounds
    window.trackMap.fitBounds(L.latLngBounds(coords), { padding:[30,30] });

    // Animate along route
    if (window.riderAnimInterval) clearInterval(window.riderAnimInterval);
    let idx = 0;
    const totalSteps = coords.length;
    const intervalMs = Math.max(60, 45000 / Math.max(totalSteps,1));

    window.riderAnimInterval = setInterval(() => {
        if (idx >= totalSteps - 1) {
            clearInterval(window.riderAnimInterval);
            showToast('🎉 Driver has arrived!');
            const bar = document.getElementById('etaCountdownBar');
            if (bar) bar.textContent = '✅ Driver arrived!';
            return;
        }
        idx++;
        const [lat, lng] = coords[idx];
        window.riderM.setLatLng([lat, lng]);

        // Pan to follow
        if (idx % 8 === 0) window.trackMap.panTo([lat, lng], { animate:true, duration:0.8 });

        // Update ETA bar from remaining steps
        const remaining = totalSteps - idx;
        const etaSecs   = Math.round(remaining * intervalMs / 1000);
        const m = Math.floor(etaSecs/60), s = etaSecs%60;
        const bar = document.getElementById('etaCountdownBar');
        if (bar && etaSecs > 0) bar.textContent = `🚗 Driver arrives in ${m}:${String(s).padStart(2,'0')}`;
    }, intervalMs);
}

// ── Marker helpers ─────────────────────────────────────────
function setInputVal(id, val) { const el=document.getElementById(id); if(el) el.value=val; }

function makeMarkerIcon(color) {
    return L.divIcon({
        className:'',
        html:`<div style="background:${color};width:16px;height:16px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 14px ${color},0 2px 8px rgba(0,0,0,.6);"></div>`,
        iconSize:[16,16], iconAnchor:[8,8], popupAnchor:[0,-10]
    });
}

function placePickup(lat, lng) {
    pickupCoord={lat,lng};
    if (pickupMarker) map.removeLayer(pickupMarker);
    pickupMarker = L.marker([lat,lng],{icon:makeMarkerIcon('#00F2FE')}).addTo(map).bindPopup('<b style="color:#00F2FE">📍 Pickup</b>');
    map.setView([lat,lng], Math.max(map.getZoom(),14));
    spawnNearbyVehicles([lat,lng]); // re-centre vehicles around pickup
}

function placeDrop(lat, lng) {
    dropCoord={lat,lng};
    if (dropMarker) map.removeLayer(dropMarker);
    dropMarker = L.marker([lat,lng],{icon:makeMarkerIcon('#EE0979')}).addTo(map).bindPopup('<b style="color:#EE0979">🏁 Drop</b>');
}

function resetMarkers() {
    if (pickupMarker){map.removeLayer(pickupMarker);pickupMarker=null;}
    if (dropMarker)  {map.removeLayer(dropMarker);  dropMarker=null;}
    clearRoute(); pickupCoord=null; dropCoord=null;
    ['r_origin','r_dest','p_origin','p_dest'].forEach(id=>setInputVal(id,''));
    hideDistPreview(); spawnNearbyVehicles([17.0005,81.8040]);
}

function clearRoute() { if(routeLayer){map.removeLayer(routeLayer);routeLayer=null;} }

// ── OSRM Route ─────────────────────────────────────────────
function buildRoute() {
    if (!pickupCoord||!dropCoord) return;
    fetch(`https://router.project-osrm.org/route/v1/driving/${pickupCoord.lng},${pickupCoord.lat};${dropCoord.lng},${dropCoord.lat}?overview=full&geometries=polyline`)
        .then(r=>r.json())
        .then(data => {
            if (data.routes&&data.routes.length) {
                const km=data.routes[0].distance/1000;
                appState.booking.distKm=km;
                const coords=decodePolyline(data.routes[0].geometry);
                lastRouteCoords=coords; clearRoute();
                routeLayer=L.polyline(coords,{color:'#00F2FE',weight:5,opacity:0.78,dashArray:'10,7'}).addTo(map);
                map.fitBounds(L.latLngBounds(coords),{padding:[50,50]});
                showDistPreview(km); recalcPricing(km);
            }
        })
        .catch(()=>{
            const km=haversine(pickupCoord.lat,pickupCoord.lng,dropCoord.lat,dropCoord.lng);
            appState.booking.distKm=km;
            lastRouteCoords=[[pickupCoord.lat,pickupCoord.lng],[dropCoord.lat,dropCoord.lng]];
            showDistPreview(km); recalcPricing(km);
        });
}

function decodePolyline(str,prec=5){
    let i=0,lat=0,lng=0,res=[],factor=Math.pow(10,prec);
    while(i<str.length){let b,shift=0,r=0;do{b=str.charCodeAt(i++)-63;r|=(b&31)<<shift;shift+=5;}while(b>=32);lat+=r&1?~(r>>1):(r>>1);shift=0;r=0;do{b=str.charCodeAt(i++)-63;r|=(b&31)<<shift;shift+=5;}while(b>=32);lng+=r&1?~(r>>1):(r>>1);res.push([lat/factor,lng/factor]);}return res;
}
function haversine(la1,lo1,la2,lo2){const R=6371,dL=(la2-la1)*Math.PI/180,dO=(lo2-lo1)*Math.PI/180;const a=Math.sin(dL/2)**2+Math.cos(la1*Math.PI/180)*Math.cos(la2*Math.PI/180)*Math.sin(dO/2)**2;return R*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));}

function showDistPreview(km){
    const minPrice=calcPrice(RIDE_VEHICLES[0],km);
    ['distPreview','parcelDistPreview'].forEach(id=>{const el=document.getElementById(id);if(el)el.classList.remove('hidden');});
    const msg=`${km.toFixed(1)} km road distance • Fares from ₹${minPrice}`;
    ['distText','parcelDistText'].forEach(id=>{const el=document.getElementById(id);if(el)el.textContent=msg;});
}
function hideDistPreview(){['distPreview','parcelDistPreview'].forEach(id=>{const el=document.getElementById(id);if(el)el.classList.add('hidden');});}
function recalcPricing(km){
    let vList=appState.booking.type==='ride'?RIDE_VEHICLES:PARCEL_VEHICLES;
    if(appState.booking.womenOnly) vList=RIDE_VEHICLES.filter(v=>v.womenOnly);
    appState.booking.currentResults=vList.map(v=>({...v,price:calcPrice(v,km),waitMin:calcEta(v)}));
}

// ── Geocoding ──────────────────────────────────────────────
let _suggestTimers={};
window.debounceSuggest=function(q,key){
    clearTimeout(_suggestTimers[key]);
    if(!q||q.length<3){hideSugg(key);return;}
    _suggestTimers[key]=setTimeout(()=>{
        fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=6&addressdetails=1&countrycodes=in`,{headers:{'Accept-Language':'en','User-Agent':'RapidGoApp/1.0'}})
        .then(r=>r.json()).then(results=>{
            const box=document.getElementById(`${key}-suggestions`);
            if(!box||!results.length){hideSugg(key);return;}
            box.innerHTML='';
            results.forEach(r=>{
                const parts=r.display_name.split(',');
                const name=parts.slice(0,Math.min(3,parts.length)).join(', ').trim();
                const div=document.createElement('div');div.className='suggestion-item';
                div.innerHTML=`<ion-icon name="location-outline"></ion-icon><span>${name}</span>`;
                div.addEventListener('mousedown',e=>{e.preventDefault();pickSuggestion(key,name,parseFloat(r.lat),parseFloat(r.lon));});
                box.appendChild(div);
            });box.classList.remove('hidden');
        }).catch(()=>hideSugg(key));
    },350);
};
window.hideSuggestions=hideSugg;
function hideSugg(key){const b=document.getElementById(`${key}-suggestions`);if(b)b.classList.add('hidden');}
function pickSuggestion(key,name,lat,lng){
    hideSugg(key);if(map)map.setView([lat,lng],15);
    if(key==='pickup'||key==='p_pickup'){setInputVal(key==='pickup'?'r_origin':'p_origin',name);appState.booking.origin=name;placePickup(lat,lng);if(dropCoord)buildRoute();}
    else{setInputVal(key==='drop'?'r_dest':'p_dest',name);appState.booking.dest=name;placeDrop(lat,lng);if(pickupCoord)buildRoute();}
}
function revGeo(lat,lng,cb){
    fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&zoom=16`,{headers:{'Accept-Language':'en','User-Agent':'RapidGoApp/1.0'}})
    .then(r=>r.json()).then(d=>{
        if(!d||!d.address){cb(`${lat.toFixed(4)}, ${lng.toFixed(4)}`);return;}
        const a=d.address;
        const parts=[a.road||a.pedestrian||a.neighbourhood||a.suburb,a.city||a.town||a.village||a.county].filter(Boolean);
        cb(parts.length?parts.join(', '):(d.display_name||'').split(',').slice(0,2).join(', ')||`${lat.toFixed(4)}, ${lng.toFixed(4)}`);
    }).catch(()=>cb(`${lat.toFixed(4)}, ${lng.toFixed(4)}`));
}
window.getCurrentLocation=function(){
    const inp=document.getElementById('r_origin');if(!inp)return;
    inp.value='Locating…';
    if(!navigator.geolocation){showToast('📍 Geolocation not supported.');inp.value='';return;}
    navigator.geolocation.getCurrentPosition(
        pos=>{const{latitude:lat,longitude:lng}=pos.coords;placePickup(lat,lng);if(map)map.setView([lat,lng],15);revGeo(lat,lng,name=>{inp.value=name;appState.booking.origin=name;if(dropCoord)buildRoute();});},
        ()=>{showToast('📍 Location access denied.');inp.value='';}
    );
};

// ── Navigation ─────────────────────────────────────────────
function switchScreen(id){
    document.querySelectorAll('.screen').forEach(el=>{el.classList.add('hidden');el.classList.remove('active');});
    const t=document.getElementById(id);
    if(t){t.classList.remove('hidden');setTimeout(()=>t.classList.add('active'),10);}
    if(id==='homeScreen'&&map)setTimeout(()=>map.invalidateSize(),200);
    updateNav();
}
window.switchScreen=switchScreen;

function updateNav(){
    const li=document.getElementById('nav-login-btn'),pi=document.getElementById('nav-profile'),nr=document.getElementById('nav-rides'),nw=document.getElementById('nav-wallet');
    if(appState.user.isLoggedIn){li?.classList.add('hidden');pi?.classList.remove('hidden');nr?.classList.remove('hidden');nw?.classList.remove('hidden');}
    else{li?.classList.remove('hidden');pi?.classList.add('hidden');nr?.classList.add('hidden');nw?.classList.add('hidden');}
}
window.toggleMobileMenu=function(){document.getElementById('mobile-menu')?.classList.toggle('hidden');};

// ── Service Selection ──────────────────────────────────────
window.choseService=function(type){appState.booking.type=type;switchScreen('homeScreen');setTimeout(()=>{const btn=document.getElementById(type==='ride'?'tab-ride':'tab-parcel');if(btn)switchMainTab(type,btn);},60);};
window.switchMainTab=function(type,btn){document.querySelectorAll('.w-tab').forEach(b=>b.classList.remove('active'));if(btn)btn.classList.add('active');appState.booking.type=type;document.getElementById('bookRideForm').classList.toggle('hidden',type!=='ride');document.getElementById('sendParcelForm').classList.toggle('hidden',type!=='parcel');if(appState.booking.distKm>0)recalcPricing(appState.booking.distKm);};

// ── Handle Search ──────────────────────────────────────────
window.handleSearch=function(event,type){
    event.preventDefault();
    if(type==='ride'){appState.booking.origin=document.getElementById('r_origin').value;appState.booking.dest=document.getElementById('r_dest').value;appState.booking.date=document.getElementById('r_date').value;appState.booking.item='';appState.booking.originCoord=pickupCoord;appState.booking.destCoord=dropCoord;}
    else{appState.booking.origin=document.getElementById('p_origin').value;appState.booking.dest=document.getElementById('p_dest').value;appState.booking.item=document.getElementById('p_item').value;appState.booking.date='Today';appState.booking.originCoord=pickupCoord;appState.booking.destCoord=dropCoord;}
    const overlay=document.getElementById('searchOverlay'),overlayTxt=document.getElementById('searchOverlayText');
    if(overlay)overlay.classList.remove('hidden');
    const proceed=(km)=>{recalcPricing(km);setTimeout(()=>{overlay?.classList.add('hidden');document.getElementById('resTitle').textContent=type==='ride'?'Available Rides':'Available Couriers';const badge=document.getElementById('resDist');if(badge&&km>0){badge.innerHTML=`<ion-icon name="navigate"></ion-icon> ${km.toFixed(1)} km • Real-time pricing`;badge.style.display='inline-flex';}setSort('rec');switchScreen('resultsScreen');},1100);};
    if(appState.booking.originCoord&&appState.booking.destCoord){
        if(overlayTxt)overlayTxt.textContent='Calculating road distance…';
        fetch(`https://router.project-osrm.org/route/v1/driving/${appState.booking.originCoord.lng},${appState.booking.originCoord.lat};${appState.booking.destCoord.lng},${appState.booking.destCoord.lat}?overview=false`).then(r=>r.json()).then(d=>{const km=(d.routes&&d.routes[0])?d.routes[0].distance/1000:appState.booking.distKm||5;appState.booking.distKm=km;proceed(km);}).catch(()=>proceed(appState.booking.distKm||5));
    }else{
        if(overlayTxt)overlayTxt.textContent='Looking up locations…';
        const geoQ=q=>fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=1&countrycodes=in`,{headers:{'Accept-Language':'en'}}).then(r=>r.json()).then(d=>d[0]?{lat:+d[0].lat,lng:+d[0].lon}:null).catch(()=>null);
        Promise.all([geoQ(appState.booking.origin),geoQ(appState.booking.dest)]).then(([from,to])=>{if(from&&to){pickupCoord=from;dropCoord=to;placePickup(from.lat,from.lng);placeDrop(to.lat,to.lng);buildRoute();proceed(haversine(from.lat,from.lng,to.lat,to.lng));}else proceed(5);});
    }
};

// ── Sort & Render ──────────────────────────────────────────
window.setSort=function(sort){
    document.querySelectorAll('.filter-pill').forEach(b=>b.classList.remove('active'));
    document.getElementById(`filter-${sort}`)?.classList.add('active');
    let data=[...appState.booking.currentResults];
    if(sort==='low')data.sort((a,b)=>a.price-b.price);
    if(sort==='fast')data.sort((a,b)=>a.waitMin-b.waitMin);
    renderList(data);
};

function renderList(data){
    const originEl=document.getElementById('resOrigin'),destEl=document.getElementById('resDest');
    if(originEl)originEl.textContent=appState.booking.origin||'—';
    if(destEl)destEl.textContent=appState.booking.dest||'—';
    const c=document.getElementById('listContainer');c.innerHTML='';
    if(!data||!data.length){c.innerHTML='<p class="text-muted text-center" style="padding:40px 20px;">No vehicles available for this route.</p>';return;}
    data.forEach(item=>{
        const bg=item.color==='cyan'?'bg-cyan':'bg-orange';
        const distTxt=appState.booking.distKm>0?`${appState.booking.distKm.toFixed(1)} km`:'';
        const etaTxt=`${item.waitMin} min away`;
        const isSurge=(new Date().getHours()>=8&&new Date().getHours()<=10)||(new Date().getHours()>=18&&new Date().getHours()<=21);
        const starCount=Math.round(item.safetyScore||4.5);
        const stars='★'.repeat(starCount)+'☆'.repeat(5-starCount);
        const card=document.createElement('div');card.className='result-card';card.onclick=()=>selectResult(item);
        card.innerHTML=`
            <div class="result-info">
                <div class="icon-circle ${bg}"><ion-icon name="${item.icon}"></ion-icon></div>
                <div class="result-meta">
                    <div class="result-name">${item.svc}</div>
                    <div class="result-eta"><ion-icon name="time-outline"></ion-icon> ${etaTxt}${distTxt?' · '+distTxt:''}</div>
                    <div class="result-desc">${item.capacity} · ${item.desc}${isSurge?' · <span class="surge-tag">⚡ Surge</span>':''}</div>
                    <div style="font-size:.72rem;margin-top:3px;"><span style="color:#FFD700">${stars}</span> <span style="color:var(--muted)">${item.safetyScore} safety</span></div>
                </div>
            </div>
            <div class="result-pricing">
                <div class="price-display">₹${item.price}</div>
                <div class="book-badge">Book Now</div>
            </div>`;
        c.appendChild(card);
    });
}

function selectResult(item){
    if(!appState.user.isLoggedIn){showToast('🔐 Please log in to continue.');switchScreen('authScreen');return;}
    appState.booking.selectedResult=item;
    const ib=document.getElementById('detIconBox'),ie=document.getElementById('detIcon');
    if(ib)ib.className=`icon-circle ${item.color==='cyan'?'bg-cyan':'bg-orange'}`;
    if(ie)ie.name=item.icon;
    document.getElementById('detService').textContent=item.svc;
    const dist=appState.booking.distKm>0?` · ${appState.booking.distKm.toFixed(1)} km`:'';
    document.getElementById('detRoute').textContent=`${appState.booking.origin} → ${appState.booking.dest}${dist}`;
    document.getElementById('detPrice').textContent=`₹${item.price}`;
    document.getElementById('bdName').value=appState.user.name;
    const itmBox=document.getElementById('bdItemBox');
    if(appState.booking.type==='parcel'){itmBox?.classList.remove('hidden');document.getElementById('bdItem').value=appState.booking.item;document.getElementById('bdItem').setAttribute('required','true');}
    else{itmBox?.classList.add('hidden');document.getElementById('bdItem')?.removeAttribute('required');}
    // Show wallet balance on payment option
    const wbal = document.getElementById('walletPayBal');
    if(wbal) wbal.textContent = `Balance: ₹${appState.user.wallet}`;
    switchScreen('bookingDetailsScreen');
}

// ── Payment ────────────────────────────────────────────────
window.handleProceedToPayment=function(event){
    event.preventDefault();
    appState.user.name=document.getElementById('bdName').value;
    appState.user.phone=document.getElementById('bdPhone').value;
    const method=document.querySelector('input[name="payType"]:checked').value;
    const price=appState.booking.discountedPrice||appState.booking.selectedResult.price;
    if(method==='wallet'){
        if(appState.user.wallet<price){showToast('💳 Insufficient wallet balance!');return;}
        appState.user.wallet-=price; updateWalletBadge(); finalizeBooking('PAID (WALLET)','success');
    }else if(method==='before'){
        document.getElementById('gateAmount').textContent=`₹${price}`; switchScreen('gatewayScreen');
    }else{finalizeBooking('CASH PENDING','warn');}
};

window.processCardPayment=function(event){
    event.preventDefault();
    const btn=document.getElementById('payFinalBtn'),loader=document.getElementById('payLoader');
    btn.classList.add('hidden');loader.classList.remove('hidden');
    setTimeout(()=>{btn.classList.remove('hidden');loader.classList.add('hidden');event.target.reset();finalizeBooking('PAID ONLINE','success');},2000);
};

async function finalizeBooking(statusText,type){
    const finalPrice=appState.booking.discountedPrice||appState.booking.selectedResult.price;
    const id=Math.floor(10000+Math.random()*90000);
    if(db){try{await db.collection('bookings').add({bookingId:'RG-'+id,...appState.booking,service:appState.booking.selectedResult.svc,price:finalPrice,userName:appState.user.name,userPhone:appState.user.phone,promoCode:appliedPromo?.code||null,status:statusText,timestamp:firebase.firestore.FieldValue.serverTimestamp()});}catch(e){}}
    document.getElementById('succId').textContent=id;
    document.getElementById('succService').innerHTML=`<ion-icon name="${appState.booking.selectedResult.icon}" style="color:var(--cyan);vertical-align:middle;margin-right:5px;"></ion-icon> ${appState.booking.selectedResult.svc} — ₹${finalPrice}`;
    appliedPromo=null;appState.booking.discountedPrice=null;
    const sl=document.getElementById('succStatus');
    sl.textContent=statusText;sl.className='status-badge'+(type==='success'?'':' orange-badge');
    const dist=appState.booking.distKm>0?` (${appState.booking.distKm.toFixed(1)} km)`:'';
    document.getElementById('succRoute').textContent=`${appState.booking.origin} → ${appState.booking.dest}${dist}`;
    document.getElementById('succMsg').textContent=appState.booking.type==='ride'?'Your Rapid Go driver is on the way! Live tracking below 👇':'Courier assigned. Your parcel will be picked up shortly.';
    const schedNotice=document.getElementById('scheduleNotice');
    if(appState.booking.scheduled&&appState.booking.scheduledTime&&schedNotice){schedNotice.textContent=`⏰ Scheduled for ${appState.booking.scheduledTime}`;schedNotice.classList.remove('hidden');}
    else if(schedNotice)schedNotice.classList.add('hidden');
    switchScreen('successScreen');
    chatHistory=[];
    // Start live map animation after short delay
    setTimeout(()=>{
        const from=appState.booking.originCoord||pickupCoord;
        const to=appState.booking.destCoord||dropCoord;
        if(from&&to) startRiderAnimation(from,to,lastRouteCoords);
        startEtaCountdown(appState.booking.selectedResult?.waitMin||5);
    },700);
}

// ── Auth ───────────────────────────────────────────────────
let isSignup=false;
window.switchAuthMode=function(mode){
    isSignup=mode==='signup';
    document.getElementById('tabLogin').classList.toggle('active',!isSignup);
    document.getElementById('tabSignup').classList.toggle('active',isSignup);
    document.getElementById('authTitle').textContent=isSignup?'Create Account':'Welcome Back';
    document.getElementById('authSubtitle').textContent=isSignup?'Join Rapid Go today.':'Enter your details to continue.';
    document.getElementById('authSubmitBtn').textContent=isSignup?'Sign Up':'Log In';
    document.getElementById('nameFieldBox').classList.toggle('hidden',!isSignup);
};

window.handleAuth=async function(event){
    event.preventDefault();
    const email=document.getElementById('authEmail').value.trim().toLowerCase();
    const name=document.getElementById('authName').value.trim();
    const pass=event.target.querySelector('input[type="password"]').value;
    const btn=document.getElementById('authSubmitBtn');
    btn.disabled=true;btn.textContent=isSignup?'Creating Account...':'Logging In...';
    if(!db){
        if(isSignup){showAuthFeedback('success','✅ Account created! Please log in.');event.target.reset();setTimeout(()=>{window.switchAuthMode('login');},1800);btn.disabled=false;btn.textContent='Sign Up';return;}
        else{appState.user={name:name||email.split('@')[0],email,phone:'',isLoggedIn:true,uid:'local',wallet:150,referralCode:'RG'+(Math.random().toString(36).substr(2,6).toUpperCase())};document.getElementById('profName').textContent=appState.user.name;document.getElementById('profEmail').textContent=email;document.getElementById('profReferral').textContent=appState.user.referralCode;updateWalletBadge();btn.disabled=false;btn.textContent='Log In';switchScreen('selectionScreen');updateNav();return;}
    }
    try{
        if(isSignup){
            try{const methods=await firebase.auth().fetchSignInMethodsForEmail(email);if(methods&&methods.length>0){showAuthFeedback('error','⚠️ Email already registered. Log in instead.');btn.disabled=false;btn.textContent='Sign Up';setTimeout(()=>{window.switchAuthMode('login');document.getElementById('authEmail').value=email;},1800);return;}}catch(e){}
            const c=await firebase.auth().createUserWithEmailAndPassword(email,pass);
            await c.user.updateProfile({displayName:name});
            const refCode='RG'+Math.random().toString(36).substr(2,6).toUpperCase();
            await db.collection('users').doc(c.user.uid).set({name,email,referralCode:refCode,wallet:150,createdAt:firebase.firestore.FieldValue.serverTimestamp()});
            showAuthFeedback('success','✅ Account created! Please log in.');event.target.reset();setTimeout(()=>{window.switchAuthMode('login');document.getElementById('authEmail').value=email;},1800);
        }else{
            const c=await firebase.auth().signInWithEmailAndPassword(email,pass);
            const d=await db.collection('users').doc(c.user.uid).get();
            const ud=d.exists?d.data():{};
            appState.user={name:ud.name||c.user.displayName||email.split('@')[0],email,phone:ud.phone||'',uid:c.user.uid,referralCode:ud.referralCode||'',wallet:ud.wallet||150,isLoggedIn:true};
            document.getElementById('profName').textContent=appState.user.name;
            document.getElementById('profEmail').textContent=email;
            document.getElementById('profReferral').textContent=appState.user.referralCode||'—';
            updateWalletBadge();switchScreen('selectionScreen');updateNav();
        }
    }catch(e){
        let msg=e.message;
        if(e.code==='auth/wrong-password'||e.code==='auth/invalid-credential')msg='❌ Incorrect password.';
        else if(e.code==='auth/user-not-found')msg='❌ No account found with this email.';
        else if(e.code==='auth/email-already-in-use')msg='⚠️ Email already registered. Log in.';
        else if(e.code==='auth/weak-password')msg='⚠️ Password must be at least 6 characters.';
        else if(e.code==='auth/invalid-email')msg='❌ Enter a valid email address.';
        else if(e.code==='auth/too-many-requests')msg='⏳ Too many attempts. Wait a minute.';
        else msg='❌ '+(msg||'Something went wrong.');
        showAuthFeedback('error',msg);
    }
    btn.disabled=false;btn.textContent=isSignup?'Sign Up':'Log In';
};

window.handleForgotPassword=async function(){
    const email=document.getElementById('authEmail').value.trim();
    if(!email){showAuthFeedback('error','📧 Enter your email first.');return;}
    if(!db){showAuthFeedback('success','📧 Reset link sent (demo mode).');return;}
    try{await firebase.auth().sendPasswordResetEmail(email);showAuthFeedback('success','📧 Reset email sent! Check your inbox.');}
    catch(e){showAuthFeedback('error','❌ Could not send reset email.');}
};

function showAuthFeedback(type,msg){
    let el=document.getElementById('authFeedback');
    if(!el){el=document.createElement('div');el.id='authFeedback';const form=document.querySelector('#authScreen form');if(form)form.prepend(el);}
    el.className='auth-feedback auth-feedback-'+type;el.textContent=msg;el.style.display='block';
    if(type==='success')setTimeout(()=>{el.style.display='none';},3000);
}

window.logoutUser=function(){
    const reset=()=>{appState.user={name:'',phone:'',email:'',isLoggedIn:false,uid:'',wallet:150,referralCode:''};document.getElementById('authEmail').value='';document.getElementById('authName').value='';updateNav();updateWalletBadge();switchScreen('selectionScreen');showToast('👋 Logged out!');};
    try{firebase.auth().signOut().then(reset).catch(reset);}catch(e){reset();}
};

window.handleDriverEnroll=async function(event){
    event.preventDefault();
    const d={
        name:   document.getElementById('drvName')?.value||'',
        email:  document.getElementById('drvEmail')?.value||'',
        phone:  document.getElementById('drvPhone')?.value||'',
        address:document.getElementById('drvAddress')?.value||'',
        aadhaar:document.getElementById('drvAadhaar')?.value||'',
        license:document.getElementById('drvLicense')?.value||'',
        vehicle:document.getElementById('drvVehicle')?.value||'',
        status:'pending', timestamp:new Date().toISOString()
    };
    if(db){try{await db.collection('drivers').add(d);}catch(e){}}
    document.getElementById('driverForm')?.classList.add('hidden');
    document.getElementById('driverStatusView')?.classList.remove('hidden');
};

// ══════════════════════════════════════════════════════════
//  NEW POWER FEATURES
// ══════════════════════════════════════════════════════════

// ── PROMO CODES ────────────────────────────────────────────
const PROMO_CODES={
    'RAPIDGO10':{discount:10,type:'percent',desc:'10% off your ride!'},
    'FIRST50'  :{discount:50,type:'flat',   desc:'₹50 off first ride!'},
    'WELCOME20':{discount:20,type:'percent',desc:'20% welcome discount!'},
    'SAVE30'   :{discount:30,type:'flat',   desc:'₹30 instant cashback!'},
    'RAPIDVIP' :{discount:15,type:'percent',desc:'15% VIP discount!'},
};
let appliedPromo=null;
window.applyPromo=function(){
    const code=(document.getElementById('promoInput')?.value||'').trim().toUpperCase();
    const fb=document.getElementById('promoFeedback');if(!fb)return;
    fb.classList.remove('hidden');
    if(!code){fb.style.cssText='background:rgba(238,9,121,.1);color:#ff6b9d;padding:8px 12px;border-radius:10px;font-size:.82rem;font-weight:600;';fb.textContent='Enter a promo code.';return;}
    const promo=PROMO_CODES[code];
    if(!promo){fb.style.cssText='background:rgba(238,9,121,.1);color:#ff6b9d;padding:8px 12px;border-radius:10px;font-size:.82rem;font-weight:600;';fb.textContent='❌ Invalid promo code.';appliedPromo=null;return;}
    appliedPromo={code,...promo};
    fb.style.cssText='background:rgba(0,255,136,.1);color:#00FF88;padding:8px 12px;border-radius:10px;font-size:.82rem;font-weight:600;';
    fb.textContent=`✅ "${code}" applied — ${promo.desc}`;
    if(appState.booking.selectedResult){const orig=appState.booking.selectedResult.price;const newPrice=promo.type==='percent'?Math.round(orig*(1-promo.discount/100)):Math.max(0,orig-promo.discount);document.getElementById('detPrice').textContent=`₹${newPrice} (was ₹${orig})`;appState.booking.discountedPrice=newPrice;}
};

// ── FARE SHARE ─────────────────────────────────────────────
window.shareFareEstimate=function(){
    const r=appState.booking.selectedResult;
    if(!r){showToast('Search a route first!');return;}
    const text=`🚖 Rapid Go Fare\n${appState.booking.origin} → ${appState.booking.dest}\n${r.svc}: ₹${r.price} | ETA: ${r.waitMin} min\nBook: rapidgo.app`;
    if(navigator.share){navigator.share({title:'Rapid Go Fare',text}).catch(()=>{});}
    else{navigator.clipboard?.writeText(text).then(()=>showToast('📋 Fare estimate copied!')).catch(()=>{});}
};

// ── SCHEDULE RIDE ──────────────────────────────────────────
window.toggleSchedule=function(){const cb=document.getElementById('scheduleCheck');const box=document.getElementById('scheduleTimeBox');appState.booking.scheduled=cb?.checked||false;if(box)box.classList.toggle('hidden',!appState.booking.scheduled);};
window.setScheduledTime=function(v){appState.booking.scheduledTime=v;};

// ── WOMEN ONLY ─────────────────────────────────────────────
window.toggleWomenOnly=function(){const cb=document.getElementById('womenOnlyCheck');appState.booking.womenOnly=cb?.checked||false;if(appState.booking.distKm>0)recalcPricing(appState.booking.distKm);showToast(appState.booking.womenOnly?'🌸 Women-only drivers mode ON':'Women-only mode off');};

// ── WALLET ─────────────────────────────────────────────────
function updateWalletBadge(){
    const b=document.getElementById('walletBadge');if(b)b.textContent=`₹${appState.user.wallet}`;
    const pw=document.getElementById('profWallet');if(pw)pw.textContent=`₹${appState.user.wallet}`;
    const wm=document.getElementById('walletModalBal');if(wm)wm.textContent=`₹${appState.user.wallet}`;
    const wp=document.getElementById('walletPayBal');if(wp)wp.textContent=`₹${appState.user.wallet}`;
}
window.topUpWallet=function(amount){
    appState.user.wallet+=amount;
    updateWalletBadge();
    if(db&&appState.user.uid&&appState.user.uid!=='local'){db.collection('users').doc(appState.user.uid).update({wallet:appState.user.wallet}).catch(()=>{});}
    showToast(`💰 ₹${amount} added to wallet!`);
    closeWalletTopup();
};
window.showWalletTopup=function(){document.getElementById('walletTopupModal')?.classList.remove('hidden');};
window.closeWalletTopup=function(){document.getElementById('walletTopupModal')?.classList.add('hidden');};

// ── IN-APP CHAT ────────────────────────────────────────────
const DRIVER_REPLIES=["I'm on my way! 🚗","Almost there, 2 mins!","Reached pickup point 📍","I'm wearing a blue shirt","Please come to the main gate","Traffic is slow, sorry 🙏","You can track me on map 🗺️","Yes, I can see you!"];
let chatHistory=[];
window.openChat=function(){document.getElementById('chatModal')?.classList.remove('hidden');if(chatHistory.length===0){addChatMsg('driver',"Hi! I'm your Rapid Go driver. On my way 🙏");}renderChat();};
window.closeChat=function(){document.getElementById('chatModal')?.classList.add('hidden');};
window.sendChatMsg=function(){const inp=document.getElementById('chatInput');const msg=inp?.value.trim();if(!msg)return;addChatMsg('user',msg);inp.value='';renderChat();setTimeout(()=>{const reply=DRIVER_REPLIES[Math.floor(Math.random()*DRIVER_REPLIES.length)];addChatMsg('driver',reply);renderChat();showToast('💬 Driver: '+reply);},1200+Math.random()*1500);};
function addChatMsg(from,text){chatHistory.push({from,text,time:new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})});}
function renderChat(){const box=document.getElementById('chatMessages');if(!box)return;box.innerHTML=chatHistory.map(m=>`<div style="display:flex;flex-direction:column;align-items:${m.from==='user'?'flex-end':'flex-start'};margin-bottom:10px;"><div style="background:${m.from==='user'?'rgba(0,242,254,.2)':'rgba(255,255,255,.07)'};color:#fff;padding:10px 14px;border-radius:${m.from==='user'?'16px 16px 4px 16px':'16px 16px 16px 4px'};max-width:80%;font-size:.88rem;">${m.text}</div><span style="font-size:.68rem;color:var(--muted);margin-top:3px;">${m.time}</span></div>`).join('');box.scrollTop=box.scrollHeight;}
window.chatKeypress=function(e){if(e.key==='Enter')window.sendChatMsg();};

// ── RIDE HISTORY ───────────────────────────────────────────
window.loadRideHistory=function(){switchScreen('rideHistoryScreen');const list=document.getElementById('rideHistoryList');if(!appState.user.isLoggedIn){list.innerHTML='<p class="text-muted text-center" style="padding:40px 0;">Please log in to view history.</p>';return;}list.innerHTML='<div class="text-center text-muted" style="padding:30px 0;"><div class="spinner" style="margin:0 auto 10px;"></div>Loading...</div>';if(!db){list.innerHTML=renderSampleHistory();return;}db.collection('bookings').where('userPhone','==',appState.user.phone||'').orderBy('timestamp','desc').limit(20).get().then(snap=>{if(snap.empty){list.innerHTML=renderSampleHistory();return;}let html='';snap.forEach(doc=>html+=renderHistoryCard(doc.data()));list.innerHTML=html;}).catch(()=>{list.innerHTML=renderSampleHistory();});};
function renderHistoryCard(b){const status=b.status||'COMPLETED';const sc=status.includes('PAID')?'#00FF88':status.includes('CASH')?'#FFD700':'#00F2FE';return `<div class="input-modern mb-3 pointer-hover" style="flex-direction:column;align-items:flex-start;gap:8px;padding:16px;"><div class="d-flex justify-between w-100"><span class="fw-bold text-white">${b.service||'Ride'}</span><span style="color:${sc};font-size:.75rem;font-weight:700;">${status}</span></div><div class="text-muted font-size-sm">${b.bookingId||'—'} · ₹${b.price||'—'}${b.promoCode?` · 🏷️ ${b.promoCode}`:''}</div><div class="text-muted font-size-xs d-flex align-center gap-1"><ion-icon name="navigate-outline"></ion-icon>${b.origin||'—'} → ${b.dest||'—'}</div></div>`;}
function renderSampleHistory(){const samples=[{service:'Rapid Sedan',bookingId:'#RG-84721',price:248,status:'PAID ONLINE',origin:'Rajahmundry',dest:'Kakinada'},{service:'Rapid Auto',bookingId:'#RG-62930',price:89,status:'CASH PENDING',origin:'Main Rd',dest:'Bus Stand'},{service:'Bike Courier',bookingId:'#RG-51084',price:65,status:'PAID ONLINE',origin:'Downtown',dest:'Airport'}];return samples.map(renderHistoryCard).join('')+'<p class="text-muted font-size-xs text-center mt-3">Sample data shown. Real history loads from Firebase.</p>';}

// ── RATING ─────────────────────────────────────────────────
let currentRating=0,currentRatingBookingId='';
window.openRatingModal=function(){currentRating=0;currentRatingBookingId=document.getElementById('succId')?.textContent||'00000';document.getElementById('ratingRideInfo').textContent='Booking #RG-'+currentRatingBookingId;document.querySelectorAll('.star-btn').forEach(s=>{s.textContent='☆';s.style.color='#fff';});document.getElementById('ratingComment').value='';document.getElementById('ratingModal').classList.remove('hidden');};
window.setRating=function(n){currentRating=n;document.querySelectorAll('.star-btn').forEach((s,i)=>{s.textContent=i<n?'★':'☆';s.style.color=i<n?'#FFD700':'#fff';});};
window.submitRating=async function(){if(!currentRating){showToast('⭐ Select a rating first.');return;}const comment=document.getElementById('ratingComment').value;if(db){try{await db.collection('ratings').add({bookingId:currentRatingBookingId,rating:currentRating,comment,userEmail:appState.user.email,timestamp:firebase.firestore.FieldValue.serverTimestamp()});}catch(e){}}document.getElementById('ratingModal').classList.add('hidden');showToast('⭐ Thanks for your feedback!');};

// ── SOS ────────────────────────────────────────────────────
window.triggerSOS=function(){const confirmed=confirm('🚨 SOS Emergency\n\n• Alert Rapid Go safety team\n• Share GPS location\n• Call 112\n\nConfirm?');if(!confirmed)return;const send=(lat,lng)=>{if(db&&appState.user.isLoggedIn){db.collection('sos_alerts').add({userEmail:appState.user.email,userName:appState.user.name,lat,lng,timestamp:firebase.firestore.FieldValue.serverTimestamp()}).catch(()=>{});}showToast('🚨 SOS sent! Calling 112…');setTimeout(()=>{window.location.href='tel:112';},1500);};if(navigator.geolocation){navigator.geolocation.getCurrentPosition(p=>send(p.coords.latitude,p.coords.longitude),()=>send(0,0));}else send(0,0);};

// ── THEME TOGGLE ───────────────────────────────────────────
let isLightMode=false;
window.toggleTheme=function(){isLightMode=!isLightMode;const r=document.documentElement;if(isLightMode){r.style.setProperty('--bg','#F0F4F8');r.style.setProperty('--solid','#FFFFFF');r.style.setProperty('--surface','rgba(255,255,255,0.85)');r.style.setProperty('--muted','#5A6A7A');document.body.style.color='#0B0E14';document.getElementById('themeLabel').textContent='Switch to Dark Mode';document.getElementById('themeIcon').name='sunny-outline';}else{r.style.setProperty('--bg','#0B0E14');r.style.setProperty('--solid','#141923');r.style.setProperty('--surface','rgba(20,25,35,0.72)');r.style.setProperty('--muted','#8E9BAE');document.body.style.color='#fff';document.getElementById('themeLabel').textContent='Switch to Light Mode';document.getElementById('themeIcon').name='contrast-outline';}showToast(isLightMode?'☀️ Light mode on':'🌙 Dark mode on');};

// ── REFERRAL ───────────────────────────────────────────────
window.copyReferral=function(){const code=document.getElementById('profReferral')?.textContent;if(!code||code==='—')return;navigator.clipboard?.writeText(code).then(()=>showToast('📋 Referral code copied!')).catch(()=>{});};

// ── WEATHER WARNING ────────────────────────────────────────
async function checkWeather(){try{if(!navigator.geolocation)return;navigator.geolocation.getCurrentPosition(async pos=>{try{const{latitude:lat,longitude:lng}=pos.coords;const res=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current_weather=true`);const data=await res.json();const wCode=data?.current_weather?.weathercode,wind=data?.current_weather?.windspeed;if(wCode>=61||wind>40){const bar=document.getElementById('weatherBar');if(bar){bar.textContent=wCode>=80?'⛈️ Heavy storm expected. Take a cab, not a bike!':'🌧️ Rain expected. Consider booking a cab.';bar.classList.remove('hidden');}}}catch(e){}},()=>{});}catch(e){}}

// ── TOAST ──────────────────────────────────────────────────
function showToast(msg){let t=document.getElementById('rg-toast');if(!t){t=document.createElement('div');t.id='rg-toast';t.style.cssText='position:fixed;bottom:90px;left:50%;transform:translateX(-50%) translateY(20px);background:rgba(20,25,35,.97);color:#fff;padding:12px 22px;border-radius:30px;font-family:var(--font);font-size:.88rem;font-weight:600;z-index:9999;border:1px solid rgba(0,242,254,.25);box-shadow:0 8px 30px rgba(0,0,0,.5);opacity:0;transition:all .35s cubic-bezier(.175,.885,.32,1.275);pointer-events:none;white-space:nowrap;max-width:90vw;text-align:center;';document.body.appendChild(t);}t.textContent=msg;t.style.opacity='1';t.style.transform='translateX(-50%) translateY(0)';clearTimeout(t._timer);t._timer=setTimeout(()=>{t.style.opacity='0';t.style.transform='translateX(-50%) translateY(20px)';},2800);}
window.showToast=showToast;

// ── MAP LAYER CONTROL ─────────────────────────────────────
let currentTileLayer = null;
const MAP_LAYERS = {
    normal:    { url:'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',    attr:'© OpenStreetMap' },
    satellite: { url:'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', attr:'© Esri' },
    street:    { url:'https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png', attr:'© OpenStreetMap' },
};
window.setMapLayer = function(type, btn) {
    if (!map) return;
    if (currentTileLayer) map.removeLayer(currentTileLayer);
    const l = MAP_LAYERS[type];
    currentTileLayer = L.tileLayer(l.url, { maxZoom:19, attribution:l.attr }).addTo(map);
    currentTileLayer.bringToBack();
    document.querySelectorAll('.map-layer-btn').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    showToast(type === 'satellite' ? '🛰 Satellite view' : type === 'street' ? '🏙 Street view' : '🗺 Normal view');
};

// ── PAYMENT METHODS ────────────────────────────────────────
// In-memory saved methods (also tries localStorage via wrapper)
let savedPaymentMethods = [];
function loadSavedPM() {
    try {
        const raw = sessionStorage.getItem('rg_pm');
        savedPaymentMethods = raw ? JSON.parse(raw) : getDefaultCards();
    } catch(e) { savedPaymentMethods = getDefaultCards(); }
    renderSavedCards();
    const w = document.getElementById('pmWalletBal');
    if (w) w.textContent = `₹${appState.user.wallet}`;
}
function getDefaultCards() {
    return [{ id:'c1', type:'card', display:'•••• •••• •••• 4242', sub:'VISA', isDefault:true }];
}
function savePM() {
    try { sessionStorage.setItem('rg_pm', JSON.stringify(savedPaymentMethods)); } catch(e) {}
}
function renderSavedCards() {
    const el = document.getElementById('savedCardsList');
    if (!el) return;
    el.innerHTML = savedPaymentMethods.map(pm => `
        <div class="saved-pm-card">
            <ion-icon name="${pm.type==='upi'?'phone-portrait':'card'}" style="color:var(--cyan);font-size:1.5rem;flex-shrink:0;"></ion-icon>
            <div class="pm-info">
                <div class="fw-bold font-size-sm">${pm.display}</div>
                <div class="text-muted font-size-xs">${pm.sub}${pm.isDefault?' · <span style="color:var(--cyan);">DEFAULT</span>':''}</div>
            </div>
            <button class="pm-delete" onclick="deletePM('${pm.id}')">Remove</button>
        </div>
    `).join('');
}
window.deletePM = function(id) {
    savedPaymentMethods = savedPaymentMethods.filter(p => p.id !== id);
    savePM(); renderSavedCards();
    showToast('🗑 Payment method removed');
};
window.togglePMSection = function(id) {
    const el = document.getElementById(id);
    const chevronId = id === 'upiSection' ? 'upiChevron' : id === 'cardSection' ? 'cardChevron' : null;
    if (!el) return;
    const isHidden = el.classList.contains('hidden');
    // Close all
    ['upiSection','cardSection','walletSection'].forEach(s => {
        const sec = document.getElementById(s);
        if (sec) sec.classList.add('hidden');
    });
    ['upiChevron','cardChevron'].forEach(c => {
        const ch = document.getElementById(c);
        if (ch) ch.style.transform = '';
    });
    if (isHidden) {
        el.classList.remove('hidden');
        if (chevronId) document.getElementById(chevronId).style.transform = 'rotate(180deg)';
    }
};
window.setUPIPreset = function(app) {
    const inp = document.getElementById('upiId');
    if (!inp) return;
    const suffixes = { phonepe:'@ybl', gpay:'@okaxis', paytm:'@paytm', bhim:'@upi' };
    const cur = inp.value.replace(/@.*/,'');
    inp.value = (cur || 'yourname') + (suffixes[app]||'@upi');
    inp.focus();
};
window.formatCardNum = function(inp) {
    let v = inp.value.replace(/\D/g,'').substring(0,16);
    inp.value = v.replace(/(.{4})/g,'$1 ').trim();
};
window.formatExpiry = function(inp) {
    let v = inp.value.replace(/\D/g,'').substring(0,4);
    if (v.length >= 2) v = v.substring(0,2) + '/' + v.substring(2);
    inp.value = v;
};
window.saveUPI = function() {
    const id = document.getElementById('upiId')?.value.trim();
    if (!id || !id.includes('@')) { showToast('⚠️ Enter a valid UPI ID like name@upi'); return; }
    // Simulate verification
    showToast('⏳ Verifying UPI...');
    setTimeout(() => {
        const pm = { id:'upi_'+Date.now(), type:'upi', display:id, sub:'UPI', isDefault:false };
        savedPaymentMethods.push(pm); savePM(); renderSavedCards();
        document.getElementById('upiId').value = '';
        document.getElementById('upiSection')?.classList.add('hidden');
        showToast('✅ UPI ID saved successfully!');
    }, 1200);
};
window.saveCard = function() {
    const num = document.getElementById('pmCardNum')?.value.replace(/\s/g,'');
    const exp = document.getElementById('pmCardExp')?.value;
    const cvv = document.getElementById('pmCardCvv')?.value;
    const name= document.getElementById('pmCardName')?.value.trim();
    const isDefault = document.getElementById('pmSetDefault')?.checked;
    if (!num || num.length < 16) { showToast('⚠️ Enter valid 16-digit card number'); return; }
    if (!exp || exp.length < 5) { showToast('⚠️ Enter valid expiry MM/YY'); return; }
    if (!cvv || cvv.length < 3) { showToast('⚠️ Enter valid CVV'); return; }
    // Detect card type
    const cardType = num[0]==='4' ? 'VISA' : num[0]==='5' ? 'Mastercard' : num.substring(0,2)==='37' ? 'AmEx' : 'Card';
    if (isDefault) savedPaymentMethods.forEach(p => p.isDefault = false);
    const pm = { id:'card_'+Date.now(), type:'card', display:`•••• •••• •••• ${num.slice(-4)}`, sub:`${cardType} · Exp ${exp}${name?' · '+name:''}`, isDefault };
    savedPaymentMethods.push(pm); savePM(); renderSavedCards();
    ['pmCardNum','pmCardExp','pmCardCvv','pmCardName'].forEach(id => { const el=document.getElementById(id); if(el)el.value=''; });
    document.getElementById('cardSection')?.classList.add('hidden');
    showToast(`✅ ${cardType} card ending ${num.slice(-4)} saved!`);
};

// Load payment methods when screen opens
const origSwitchScreen = switchScreen;
window.switchScreen = function(id) {
    origSwitchScreen(id);
    if (id === 'paymentMethodsScreen') { loadSavedPM(); }
};

// ── CONTACT FORM ────────────────────────────────────────────
window.submitContact=async function(e){
    e.preventDefault();
    const name=document.getElementById('ctName')?.value||'';
    const email=document.getElementById('ctEmail')?.value||'';
    const msg=document.getElementById('ctMsg')?.value||'';
    if(db){try{await db.collection('contacts').add({name,email,msg,timestamp:firebase.firestore.FieldValue.serverTimestamp()});}catch(ex){}}
    showToast('✅ Message sent! We\'ll get back to you soon.');
    e.target.reset();
    setTimeout(()=>switchScreen('selectionScreen'),1800);
};

// ── ETA COUNTDOWN ──────────────────────────────────────────
let etaInterval=null;
function startEtaCountdown(minutes){clearInterval(etaInterval);let secs=minutes*60;const bar=document.getElementById('etaCountdownBar');if(!bar)return;bar.classList.remove('hidden');function tick(){if(secs<=0){bar.textContent='✅ Driver arriving now!';clearInterval(etaInterval);return;}const m=Math.floor(secs/60),s=secs%60;bar.textContent=`🚗 Driver arrives in ${m}:${String(s).padStart(2,'0')}`;secs--;}tick();etaInterval=setInterval(tick,1000);}

// ── MY RIDES NAV ───────────────────────────────────────────
document.getElementById('nav-rides')?.addEventListener('click',e=>{e.preventDefault();loadRideHistory();});

// ── INJECT STYLES ──────────────────────────────────────────
function injectDynamicStyles(){
    const s=document.createElement('style');
    s.textContent=`
.star-btn{transition:transform .2s;display:inline-block;}.star-btn:hover{transform:scale(1.3);}
#etaCountdownBar{background:rgba(0,242,254,.08);border:1px solid rgba(0,242,254,.2);color:var(--cyan);padding:10px 16px;border-radius:12px;font-size:.88rem;font-weight:700;text-align:center;margin-top:14px;}
.map-vehicle-dot{font-size:1.5rem;animation:vehicleFloat 3s ease-in-out infinite;cursor:default;filter:drop-shadow(0 2px 6px rgba(0,0,0,.5));user-select:none;}
@keyframes vehicleFloat{0%,100%{transform:translateY(0) rotate(-4deg);}50%{transform:translateY(-7px) rotate(4deg);}}
.rider-marker-live{font-size:2.2rem;animation:riderPulse 1.2s ease-in-out infinite;filter:drop-shadow(0 0 10px rgba(0,242,254,.9));transition:transform .1s;}
@keyframes riderPulse{0%,100%{transform:scale(1);}50%{transform:scale(1.18);}}
#trackingMap{width:100%;height:260px;border-radius:16px;border:1px solid rgba(0,242,254,.2);margin-top:16px;overflow:hidden;}
.weather-bar{background:rgba(255,165,0,.12);border:1px solid rgba(255,165,0,.3);color:#FFB74D;padding:9px 16px;border-radius:12px;font-size:.82rem;font-weight:600;text-align:center;margin-bottom:14px;}
.wallet-badge{background:rgba(0,242,254,.12);border:1px solid rgba(0,242,254,.25);color:var(--cyan);padding:4px 12px;border-radius:20px;font-size:.78rem;font-weight:700;cursor:pointer;transition:.2s;}.wallet-badge:hover{background:rgba(0,242,254,.22);}
.chat-modal{position:fixed;inset:0;z-index:8000;background:rgba(0,0,0,.8);backdrop-filter:blur(16px);display:flex;align-items:flex-end;justify-content:center;padding:0 0 0 0;}
.chat-box{background:var(--solid);border:1px solid rgba(0,242,254,.2);border-radius:24px 24px 0 0;width:100%;max-width:520px;padding:20px;max-height:70vh;display:flex;flex-direction:column;gap:12px;}
.chat-header{display:flex;align-items:center;justify-content:space-between;}
.chat-messages{flex:1;overflow-y:auto;min-height:140px;max-height:300px;}
.chat-input-row{display:flex;gap:8px;align-items:center;}
.chat-input-row input{flex:1;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);border-radius:30px;padding:10px 16px;color:#fff;font-family:var(--font);font-size:.88rem;outline:none;}.chat-input-row input:focus{border-color:var(--cyan);}
.schedule-notice{background:rgba(0,242,254,.08);color:var(--cyan);border:1px solid rgba(0,242,254,.2);padding:8px 14px;border-radius:10px;font-size:.82rem;font-weight:600;text-align:center;margin-top:8px;}
.wallet-topup-modal{position:fixed;inset:0;z-index:8500;background:rgba(0,0,0,.75);backdrop-filter:blur(14px);display:flex;align-items:center;justify-content:center;padding:20px;}
.topup-amounts{display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:12px;}
.topup-btn{background:rgba(0,242,254,.1);color:var(--cyan);border:1px solid rgba(0,242,254,.3);padding:12px 22px;border-radius:30px;font-family:var(--font);font-weight:700;cursor:pointer;font-size:.9rem;transition:.2s;}.topup-btn:hover{background:rgba(0,242,254,.25);}
    `;
    document.head.appendChild(s);
}
