// Kedudukan objek BAHARU (import model/imej, tambah primitif/teks): di TENGAH pandangan
// kamera editor semasa, bukan titik tetap dekat asalan — dlm environment besar pengguna
// tak perlu cari & seret objek dari (0,0,0) ke tempat dia sedang bekerja.
// Modul daun: tiada import (THREE dihantar eksplisit).
//
// Sinar dari tengah skrin:
//  1. kena permukaan objek sedia ada (lantai/meja environment) → objek diletak DI ATAS
//     permukaan tu; kalau permukaan tegak (dinding) → diletak di depan dinding.
//  2. tak kena apa-apa tapi kena lantai y=0 (dlm jarak munasabah) → di atas lantai tu.
//  3. selain tu (kamera pandang langit) → terapung 5 m di depan kamera.
const MAX_HIT_DISTANCE = 100;
const MAX_GROUND_DISTANCE = 40;
const AIR_DISTANCE = 5;

function isSpawnSurface(node, root) {
    if (!node.isMesh) return false;
    const ud = root.userData || {};
    // Zon sasaran & penanda waypoint = isipadu/penanda tak kelihatan masa main; bukan
    // permukaan sebenar utk letak objek.
    if (ud.primType === 'zone' || ud.primType === 'waypoint') return false;
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    return !mats.every(m => !m || m.visible === false || (m.transparent && m.opacity < 0.3));
}

export function findSpawnPoint(THREE, camera, objects) {
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
    const dir = raycaster.ray.direction.clone();
    const camPos = raycaster.ray.origin.clone(); // kedudukan DUNIA (kamera dlm cameraRig)

    const meshes = [];
    (objects || []).forEach(root => {
        if (!root.visible) return;
        root.traverseVisible(node => { if (isSpawnSurface(node, root)) meshes.push(node); });
    });
    const hits = raycaster.intersectObjects(meshes, false);
    const hit = hits.find(h => h.distance <= MAX_HIT_DISTANCE && h.face);
    if (hit) {
        const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
        if (normal.dot(dir) > 0) normal.negate(); // permukaan DoubleSide dilihat dari belakang
        return { point: hit.point.clone(), kind: normal.y > 0.5 ? 'floor' : 'wall', dir };
    }

    const ground = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), ground)
        && ground.distanceTo(camPos) <= MAX_GROUND_DISTANCE) {
        return { point: ground, kind: 'floor', dir };
    }
    return { point: camPos.add(dir.clone().multiplyScalar(AIR_DISTANCE)), kind: 'air', dir };
}

// Alih object3D (belum/sudah dlm `parent`) supaya duduk di titik spawn. worldBox (pilihan):
// kotak dunia objek yg dah dikira pemanggil (cth. computeVisibleWorldBox3 utk model).
export function placeObjectAtSpawn(THREE, object3D, spawn, parent, worldBox = null) {
    object3D.updateMatrixWorld(true);
    const box = worldBox || new THREE.Box3().setFromObject(object3D);
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());

    let target;
    let anchor;
    if (spawn.kind === 'wall') {
        // Depan dinding: undur ke arah kamera sebanyak separuh lebar objek.
        const back = Math.max(size.x, size.z) / 2 + 0.05;
        target = spawn.point.clone().sub(spawn.dir.clone().multiplyScalar(back));
        anchor = center;
    } else {
        // Lantai / udara: TAPAK objek (bawah kotak) di titik tu.
        target = spawn.point.clone();
        anchor = new THREE.Vector3(center.x, box.min.y, center.z);
    }

    // Titik spawn dlm ruang dunia; position objek dlm ruang `parent`. Objek yg BELUM
    // dimasukkan ke parent: matrixWorld = matrix tempatan, jadi kotaknya dah dlm ruang
    // parent — tukar titik spawn sahaja.
    if (parent) {
        parent.updateMatrixWorld(true);
        parent.worldToLocal(target);
        if (object3D.parent) parent.worldToLocal(anchor);
    }
    object3D.position.add(target.sub(anchor));
    object3D.updateMatrixWorld(true);
}

// Imej/teks (satah nipis menghadap +Z): pusing (yaw sahaja) supaya menghadap kamera.
export function faceCameraYaw(object3D, camera, parent) {
    const camPos = camera.getWorldPosition(object3D.position.clone());
    if (parent) parent.worldToLocal(camPos);
    object3D.rotation.y = Math.atan2(camPos.x - object3D.position.x, camPos.z - object3D.position.z);
}
