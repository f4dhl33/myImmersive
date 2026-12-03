// PLAY ZONE — kotak sempadan per-scene yg mengurung kamera pengguna (cth. dalam satu
// bilik/bengkel). Wujud tetap dlm setiap scene sama spt "Initial Camera Position".
// Dikongsi editor (index.html, loop.js, project-store.js) + viewer (view.html).
// Modul daun: tiada import — THREE dihantar sbg parameter.
//
// Data scene (disimpan dlm projek):
//   scene.playZone = { enabled: bool, position:[x,y,z], rotation:[x,y,z], scale:[sx,sy,sz] }
//   Kotak unit 1×1×1 yg diskala — saiz kotak = scale (meter).
// Gelagat semasa main:
//   Desktop/telefon (orbit) — kamera & titik orbit dikunci di dalam kotak.
//   VR — badan pengguna tak boleh dihalang, jadi skrin pudar ke gelap bila kepala keluar.
//   AR — tak terpakai (dunia sebenar).

export const PLAY_ZONE_ID = 'scene_play_zone';
const COLOR_ON = 0xff9800;
const COLOR_OFF = 0x888888;

export function createPlayZoneMarker(THREE) {
    const group = new THREE.Group();
    group.name = 'PlayZone';
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    const lines = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: COLOR_OFF }));
    lines.name = 'PlayZoneLines';
    lines.raycast = () => {}; // jangan halang klik objek dlm viewport — pilih melalui senarai
    group.add(lines);
    group.userData = {
        id: PLAY_ZONE_ID,
        fileName: '🚧 Play Zone',
        isPlayZone: true,
        enabled: false,
        hasData: false,
        initialPosition: new THREE.Vector3(0, 2, 0),
        initialRotation: new THREE.Euler(0, 0, 0),
        initialScale: new THREE.Vector3(10, 4, 10),
        initialVisibility: true,
        interactions: []
    };
    group.position.set(0, 2, 0);
    group.scale.set(10, 4, 10);
    return group;
}

export function refreshPlayZoneLook(marker) {
    const lines = marker.getObjectByName('PlayZoneLines');
    if (lines) lines.material.color.setHex(marker.userData.enabled ? COLOR_ON : COLOR_OFF);
}

export function applyPlayZoneData(marker, data) {
    const ud = marker.userData;
    if (data && Array.isArray(data.scale)) {
        marker.position.fromArray(data.position || [0, 2, 0]);
        const r = data.rotation || [0, 0, 0];
        marker.rotation.set(r[0], r[1], r[2]);
        marker.scale.fromArray(data.scale);
        ud.enabled = !!data.enabled;
        ud.hasData = true;
    } else {
        marker.position.set(0, 2, 0);
        marker.rotation.set(0, 0, 0);
        marker.scale.set(10, 4, 10);
        ud.enabled = false;
        ud.hasData = false;
    }
    ud.initialPosition.copy(marker.position);
    ud.initialRotation.copy(marker.rotation);
    ud.initialScale.copy(marker.scale);
    refreshPlayZoneLook(marker);
}

export function serializePlayZone(marker) {
    if (!marker.userData.hasData && !marker.userData.enabled) return null;
    return {
        enabled: !!marker.userData.enabled,
        position: marker.position.toArray(),
        rotation: [marker.rotation.x, marker.rotation.y, marker.rotation.z],
        scale: marker.scale.toArray()
    };
}

// Saiz awal bila Play Zone dihidupkan kali pertama: kotak meliputi semua objek + kamera
// permulaan (sedikit ruang), lantai di y terendah, tinggi sekurang-kurangnya 3 m.
export function fitPlayZoneToContent(THREE, marker, objects, cameraPos) {
    const box = new THREE.Box3();
    objects.forEach(o => { if (o.visible !== false) box.expandByObject(o); });
    if (cameraPos) box.expandByPoint(cameraPos);
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, 1.5, 0), new THREE.Vector3(10, 3, 10));
    box.min.x -= 0.5; box.min.z -= 0.5;
    box.max.x += 0.5; box.max.z += 0.5;
    box.max.y = Math.max(box.max.y + 0.5, box.min.y + 3);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    marker.position.copy(center);
    marker.rotation.set(0, 0, 0);
    marker.scale.set(Math.max(size.x, 0.5), Math.max(size.y, 0.5), Math.max(size.z, 0.5));
    marker.userData.hasData = true;
}

// Bina objek zon (tak kelihatan) drpd data — utk viewer. null = tiada zon aktif.
export function buildPlayZoneFromData(THREE, data) {
    if (!data || !data.enabled || !Array.isArray(data.scale)) return null;
    const zone = new THREE.Object3D();
    zone.position.fromArray(data.position || [0, 0, 0]);
    const r = data.rotation || [0, 0, 0];
    zone.rotation.set(r[0], r[1], r[2]);
    zone.scale.fromArray(data.scale);
    zone.updateMatrixWorld(true);
    return zone;
}

// Kunci `point` (koordinat dunia) di dalam kotak zon, dgn jarak tepi `margin` meter.
// Zon mesti anak scene (tiada induk berskala). Pulangkan true kalau titik diubah.
export function clampToPlayZone(zone, point, margin = 0.15) {
    zone.updateMatrixWorld();
    const local = zone.worldToLocal(point.clone());
    let changed = false;
    ['x', 'y', 'z'].forEach(a => {
        const s = Math.abs(zone.scale[a]) || 1e-6;
        const half = Math.max(0.5 - margin / s, 0);
        const v = Math.min(half, Math.max(-half, local[a]));
        if (v !== local[a]) { local[a] = v; changed = true; }
    });
    if (changed) point.copy(zone.localToWorld(local));
    return changed;
}

export function distanceOutsidePlayZone(zone, point) {
    const p = point.clone();
    clampToPlayZone(zone, p, 0);
    return p.distanceTo(point);
}

// Desktop/telefon: kunci kamera di dalam zon; titik orbit dianjak SAMA banyak supaya arah
// pandangan kekal (mod POV letak titik orbit 0.01 m di depan — kalau dikunci berasingan,
// titik tu boleh jatuh di belakang kamera di tepi dinding & pandangan terbalik).
export function constrainOrbitToPlayZone(zone, camera, controls) {
    const before = camera.position.clone();
    if (clampToPlayZone(zone, camera.position, 0.15)) {
        controls.target.add(camera.position.clone().sub(before));
    }
}

// VR: sfera hitam kecil mengelilingi kepala; legap bila kepala keluar zon.
export function createPlayZoneFader(THREE) {
    const mat = new THREE.MeshBasicMaterial({
        color: 0x000000, side: THREE.BackSide, transparent: true, opacity: 0,
        depthTest: false, depthWrite: false
    });
    const fader = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 12), mat);
    fader.name = 'PlayZoneFader';
    fader.renderOrder = 10000;
    fader.visible = false;
    fader.raycast = () => {};
    return fader;
}

// Pudar penuh dlm 0.4 m selepas melepasi sempadan.
export function updatePlayZoneFader(fader, zone, headWorldPos) {
    const out = zone ? distanceOutsidePlayZone(zone, headWorldPos) : 0;
    const o = Math.min(1, out / 0.4);
    fader.material.opacity = o;
    fader.visible = o > 0.001;
}
