// LOCOMOTION gaya POV (orang pertama) semasa main — Pratonton editor, viewer, eksport.
// Dikongsi index.html (melalui loop.js) + view.html.
//
// Web (desktop/telefon, bukan XR) — gaya FPV / terbang bebas:
//   Seret tetikus / 1 jari = lihat sekeliling DI TEMPAT: yaw/pitch terus (tiada inersia,
//     tiada roll, had dongak ±85°). Tetikus kanan → pandang kanan, atas → dongak.
//     OrbitControls dimatikan sepenuhnya semasa ni (ownsCamera() → loop skip update()).
//   W/S atau ↑/↓ = maju/undur TEPAT ke arah yg dilihat (termasuk naik/turun);
//   A/D atau ←/→ = ke sisi (mendatar); Shift = laju x2.
//   Q = pusing lawan jam (kiri), E = pusing ikut jam (kanan).
//   Roda tetikus / cubit 2 jari = maju/undur ikut arah pandangan.
// Meta Quest VR:
//   Joystick KANAN = spt anak panah (atas/bawah maju/undur, kiri/kanan ke sisi).
//   Joystick KIRI  = putaran: kiri/kanan pusing 45° (snap), atas/bawah dongak/tunduk 15°
//     (snap, had ±60°). Snap kurang memeningkan berbanding putaran lancar dlm VR.
// AR: tiada (pengguna berjalan dlm dunia sebenar).
// PERLANGGARAN KAMERA (lalai): kamera = sfera jejari 25 cm; berhenti & gelincir di
// permukaan objek (web & VR joystick). Objek bertanda "Camera Can Pass Through"
// (userData.cameraPassThrough), Zone/Waypoint, Invisible Occluder, objek tersembunyi
// (kecuali "Keep Collider Active While Hidden") & objek sedang digenggam — boleh ditembusi.
// Play Zone (play-zone.js): VR — langkah yg bawa kepala keluar zon ditolak (gelincir
// sepanjang dinding); web — kamera dikunci oleh constrainOrbitToPlayZone selepas ni.
import { distanceOutsidePlayZone } from './play-zone.js';
import { appState } from './state.js';

const WALK_SPEED = 2.5;                 // m/s
const TURN_SPEED = Math.PI / 2;         // rad/s (Q/E)
const LOOK_DIST = 0.01;                 // titik orbit di depan kamera (kekal konsisten utk Play Zone/keluar)
const LOOK_SENS = 0.004;                // rad per piksel seret
const MAX_LOOK_PITCH = 85 * Math.PI / 180;
const WHEEL_STEP = 0.004;               // m per unit deltaY roda
const PINCH_STEP = 0.01;                // m per piksel perubahan jarak cubit
const CAM_RADIUS = 0.25;
const DEADZONE = 0.2;
const SNAP_YAW = Math.PI / 4;
const SNAP_PITCH = Math.PI / 12;
const MAX_PITCH = Math.PI / 3;
const KEYS = {
    KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b',
    KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r',
    KeyQ: 'ccw', KeyE: 'cw'
};

export function createLocomotion(THREE, {
    getRenderer, getCamera, getControls, getRig,
    isEnabled,          // () => bool — cth. editor: hanya semasa Pratonton
    isARSession,        // () => bool
    getPlayZone,        // () => Object3D | null — zon AKTIF sahaja
    getCollidables,     // () => Object3D[] — objek scene (cth. loadedModelsList)
    MeshBVH             // kelas MeshBVH (three-mesh-bvh) — pecutan sinar perlanggaran; pilihan
}) {
    const raycaster = new THREE.Raycaster();
    const _pos = new THREE.Vector3();
    const _dir = new THREE.Vector3();
    const _n = new THREE.Vector3();
    const _bestN = new THREE.Vector3();
    const _total = new THREE.Vector3();
    const _m = new THREE.Vector3();
    const _u = new THREE.Vector3();
    const _v = new THREE.Vector3();
    const _o = new THREE.Vector3();
    const _push = new THREE.Vector3();
    // Arah sinar "tolak keluar": 26 arah (6 paksi + 12 serong muka + 8 bucu kubus) —
    // permukaan condong ke serong atas/bawah (cth. badan robot) pun dikesan. Dgn 10 arah
    // mendatar sahaja, kamera boleh terhenti ~10 cm dari permukaan & satah klip dekat
    // (0.1 m, sudut ~17 cm di bucu skrin) memotong model → nampak "masuk ke dalam".
    const PUSH_DIRS = [];
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
        if (x || y || z) PUSH_DIRS.push(new THREE.Vector3(x, y, z).normalize());
    }

    function blocksCamera(obj) {
        const ud = obj.userData || {};
        if (ud.cameraPassThrough || ud.isCutter) return false;
        if (ud.primType === 'zone' || ud.primType === 'waypoint') return false;
        if (appState.grabbedObject === obj) return false;
        return obj.visible !== false || ud.colliderActiveWhenHidden === true;
    }

    // Semua mesh drpd objek yg menghalang (anak tersembunyi dlm model dilangkau).
    function gatherMeshes() {
        const out = [];
        (getCollidables ? getCollidables() : []).forEach(root => {
            if (!blocksCamera(root)) return;
            root.traverse(o => {
                if (o !== root && o.visible === false) return;
                if (o.isMesh) out.push(o);
            });
        });
        return out;
    }

    // Sinar perlanggaran — TERDEKAT merentasi semua mesh. Ciri:
    //  • DoubleSide sentiasa: model import kerap ada muka SATU SISI / normal terbalik;
    //    raycaster biasa abaikan muka belakang, jadi pada sudut tertentu permukaan tu
    //    "tiada" & kamera tembus.
    //  • BVH (three-mesh-bvh) dibina malas per geometri, hanya bila sinar kena sfera
    //    sempadan mesh. Tanpa BVH, model berat (~300k segi tiga, cth. kereta Sketchfab)
    //    ambil ~80 ms/bingkai semasa bergerak berhampirannya.
    //  • Gagal bina BVH (cth. index interleaved) → jatuh balik ke raycast biasa.
    const bvhCache = new WeakMap();      // geometry -> MeshBVH | false
    const _ray = new THREE.Ray();
    const _lray = new THREE.Ray();
    const _inv = new THREE.Matrix4();
    const _sphere = new THREE.Sphere();
    const _wp = new THREE.Vector3();
    const _dsMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

    function getBVH(geometry) {
        if (!MeshBVH) return false;
        let b = bvhCache.get(geometry);
        if (b === undefined) {
            try { b = new MeshBVH(geometry); } catch (e) { b = false; }
            bvhCache.set(geometry, b);
        }
        return b;
    }

    // Mesh bertulang (SkinnedMesh, cth. robot/watak): bentuk sebenar = pose tulang semasa.
    // "Bakar" pose ke geometri salinan (BVH sendiri), bakar semula + refit HANYA bila tulang
    // bergerak (animasi) — sekali sebingkai paling banyak. Tanpa ni raycast skin perlahan
    // (setiap segi tiga kira pose tulang) & tiada BVH.
    const skinCache = new WeakMap();     // mesh -> { geo, bvh, sig, frame } | false
    const _sv = new THREE.Vector3();
    let frameNo = 0;
    function boneSignature(mesh) {
        let s = 0;
        mesh.skeleton.bones.forEach((b, i) => {
            const e = b.matrixWorld.elements;
            for (let k = 0; k < 16; k++) s += e[k] * (k + 1) * (i + 1);
        });
        const e = mesh.matrixWorld.elements; // mesh sendiri (bindMode 'attached')
        for (let k = 0; k < 16; k++) s += e[k] * (k + 7);
        return s;
    }
    function bakeSkin(mesh, geo) {
        const n = mesh.geometry.attributes.position.count;
        const out = geo.attributes.position;
        for (let i = 0; i < n; i++) {
            mesh.boneTransform(i, _sv);
            out.setXYZ(i, _sv.x, _sv.y, _sv.z);
        }
        out.needsUpdate = true;
        geo.computeBoundingSphere();
    }
    function getSkinBVH(mesh) {
        if (!MeshBVH || !mesh.skeleton || !mesh.geometry.attributes.skinIndex) return false;
        let e = skinCache.get(mesh);
        if (e === false) return false;
        if (!e) {
            try {
                const src = mesh.geometry;
                const geo = new THREE.BufferGeometry();
                geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(src.attributes.position.count * 3), 3));
                if (src.index) geo.setIndex(new THREE.BufferAttribute(src.index.array.slice(), 1));
                bakeSkin(mesh, geo);
                e = { geo, bvh: new MeshBVH(geo), sig: boneSignature(mesh), frame: frameNo };
            } catch (err) { e = false; }
            skinCache.set(mesh, e);
            return e;
        }
        if (e.frame !== frameNo) {
            e.frame = frameNo;
            const sig = boneSignature(mesh);
            if (sig !== e.sig) { e.sig = sig; bakeSkin(mesh, e.geo); e.bvh.refit(); }
        }
        return e;
    }

    // Geometri + BVH yg dipakai utk perlanggaran mesh ni (skin → salinan pose semasa).
    const _col = { geo: null, bvh: false };
    function resolveCollider(mesh) {
        let geo = mesh.geometry;
        if (!geo || !geo.attributes || !geo.attributes.position) return null;
        let bvh = false;
        if (mesh.isSkinnedMesh) {
            const sk = getSkinBVH(mesh);
            if (sk) { geo = sk.geo; bvh = sk.bvh; }
        } else {
            bvh = null; // dibina malas oleh pemanggil (hanya bila perlu)
        }
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        _col.geo = geo; _col.bvh = bvh;
        return _col;
    }

    // Pulangkan { distance, point, face:{normal}, object } atau null.
    function raycastFirst(meshes, origin, dir, far) {
        _ray.set(origin, dir);
        let best = null;
        for (const mesh of meshes) {
            const col = resolveCollider(mesh);
            if (!col) continue;
            _sphere.copy(col.geo.boundingSphere).applyMatrix4(mesh.matrixWorld);
            if (!_ray.intersectsSphere(_sphere)) continue;
            if (origin.distanceTo(_sphere.center) - _sphere.radius > far) continue;
            const bvh = col.bvh === null ? getBVH(col.geo) : col.bvh;
            let hit = null;
            if (bvh) {
                _inv.copy(mesh.matrixWorld).invert();
                _lray.copy(_ray).applyMatrix4(_inv);
                const h = bvh.raycastFirst(_lray, THREE.DoubleSide);
                if (h) {
                    _wp.copy(h.point).applyMatrix4(mesh.matrixWorld);
                    hit = { distance: origin.distanceTo(_wp), point: _wp.clone(), face: h.face, object: mesh };
                }
            } else {
                const saved = mesh.material;
                mesh.material = _dsMat;            // DoubleSide sementara (raycast sahaja)
                raycaster.set(origin, dir);
                raycaster.far = far;
                const hs = [];
                try { mesh.raycast(raycaster, hs); } finally { mesh.material = saved; }
                hs.sort((a, b) => a.distance - b.distance);
                hit = hs[0] || null;
            }
            if (hit && hit.distance <= far && (!best || hit.distance < best.distance)) best = hit;
        }
        return best;
    }

    // Permukaan TERDEKAT dlm `maxDist` drpd titik `p` (dunia). Pulangkan jarak (Infinity
    // kalau tiada) & `outDir` = arah unit drpd permukaan ke p (arah tolak keluar).
    //  • Mesh ber-BVH: titik terdekat TEPAT (closestPointToPoint) — bucu & tepi tajam pun
    //    dikesan, tiada celah antara sinar.
    //  • Tanpa BVH (jarang): sandaran 26 sinar + jarak tegak ikut normal muka.
    const _cp = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };
    const _lp = new THREE.Vector3();
    const _d2 = new THREE.Vector3();
    function nearestSurface(meshes, p, maxDist, outDir) {
        let best = Infinity;
        for (const mesh of meshes) {
            const col = resolveCollider(mesh);
            if (!col) continue;
            _sphere.copy(col.geo.boundingSphere).applyMatrix4(mesh.matrixWorld);
            if (p.distanceTo(_sphere.center) - _sphere.radius > maxDist) continue;
            const bvh = col.bvh === null ? getBVH(col.geo) : col.bvh;
            if (bvh) {
                const e = mesh.matrixWorld.elements;
                const minS = Math.min(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10])) || 1e-6;
                _inv.copy(mesh.matrixWorld).invert();
                _lp.copy(p).applyMatrix4(_inv);
                if (!bvh.closestPointToPoint(_lp, _cp, 0, maxDist / minS)) continue;
                _wp.copy(_cp.point).applyMatrix4(mesh.matrixWorld);
                const dist = p.distanceTo(_wp);
                if (dist < best && dist > 1e-6) { best = dist; outDir.copy(p).sub(_wp).divideScalar(dist); }
            } else {
                const one = [mesh];
                for (const d of PUSH_DIRS) {
                    const hit = raycastFirst(one, p, d, maxDist * 1.25);
                    if (!hit) continue;
                    hitNormal(hit, d, _d2);
                    const perp = hit.distance * Math.max(-_d2.dot(d), 0.2);
                    if (perp < best) { best = perp; outDir.copy(_d2); }
                }
            }
        }
        return best;
    }

    function hitNormal(hit, rayDir, out) {
        if (hit.face) out.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
        else out.copy(rayDir).negate();
        if (out.dot(rayDir) > 0) out.negate(); // hadap ke arah kamera
        return out;
    }

    // Laraskan langkah `move` (dunia) drpd `origin` supaya kamera (sfera CAM_RADIUS) tak
    // menembusi objek:
    //  1) SAPU: 5 sinar (tengah + 4 di pinggir sfera, serenjang arah gerak) — tepi kamera
    //     tak boleh menyelinap masuk melalui bucu/tiang nipis. Jalan sehingga CAM_RADIUS
    //     (jarak tegak) drpd permukaan terdekat; baki langkah digelincir (maks 3 lantunan).
    //  2) TOLAK KELUAR: titik permukaan terdekat yg TEPAT (BVH) — kalau lebih dekat drpd
    //     CAM_RADIUS, kamera ditolak keluar. Dijalankan setiap bingkai (walaupun diam).
    function collideMove(origin, move) {
        const meshes = gatherMeshes();
        if (!meshes.length) return move;
        {
            _pos.copy(origin);
            _total.set(0, 0, 0);
            _m.copy(move);
            for (let i = 0; i < 3; i++) {
                const len = _m.length();
                if (len < 1e-5) break;
                _dir.copy(_m).divideScalar(len);
                // Asas serenjang utk sinar pinggir.
                _u.set(0, 1, 0);
                if (Math.abs(_dir.y) > 0.9) _u.set(1, 0, 0);
                _u.cross(_dir).normalize();
                _v.crossVectors(_dir, _u).normalize();
                let best = Infinity, found = false;
                for (let k = 0; k < 5; k++) {
                    _o.copy(_pos);
                    const off = CAM_RADIUS * 0.75;
                    if (k === 1) _o.addScaledVector(_u, off);
                    else if (k === 2) _o.addScaledVector(_u, -off);
                    else if (k === 3) _o.addScaledVector(_v, off);
                    else if (k === 4) _o.addScaledVector(_v, -off);
                    const hit = raycastFirst(meshes, _o, _dir, len + CAM_RADIUS * 4);
                    if (!hit) continue;
                    hitNormal(hit, _dir, _n);
                    // Sinar pinggir: sfera di offset 0.75R menonjol ~0.66R ke hadapan;
                    // sinar tengah: jarak tegak CAM_RADIUS.
                    const cosA = Math.max(-_n.dot(_dir), 0.25);
                    const need = k === 0 ? CAM_RADIUS / cosA : CAM_RADIUS * 0.66 / cosA;
                    const allowed = Math.max(0, hit.distance - need);
                    if (allowed < best) { best = allowed; _bestN.copy(_n); found = true; }
                }
                if (!found || best >= len) { _total.add(_m); _pos.add(_m); break; }
                _total.addScaledVector(_dir, best);
                _pos.addScaledVector(_dir, best);
                _m.copy(_dir).multiplyScalar(len - best);
                _m.addScaledVector(_bestN, -_m.dot(_bestN)); // gelincir
            }

            // TOLAK KELUAR: kamera mesti sentiasa >= CAM_RADIUS drpd permukaan terdekat
            // (beberapa pusingan — sudut antara 2 permukaan).
            for (let pass = 0; pass < 4; pass++) {
                const dist = nearestSurface(meshes, _pos, CAM_RADIUS, _push);
                if (!(dist < CAM_RADIUS - 1e-4)) break;
                _push.multiplyScalar(CAM_RADIUS - dist + 0.002);
                _pos.add(_push);
                _total.add(_push);
            }
            return move.copy(_total);
        }
    }

    const held = new Set();
    let shift = false;
    let yawLatched = false, pitchLatched = false;
    let povApplied = false;   // kita yg matikan zoom OrbitControls → pulihkan bila keluar
    let pendingForward = 0;   // drpd roda/cubit, dilaksana dlm update()
    let pinchDist = 0;
    let pendingYaw = 0, pendingPitch = 0; // drpd seret tetikus/jari
    let ownsCamera = false;
    const pointers = new Map(); // pointerId -> {x, y}
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');

    const UP = new THREE.Vector3(0, 1, 0);
    const fwd = new THREE.Vector3();
    const right = new THREE.Vector3();
    const move = new THREE.Vector3();
    const head = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    const axis = new THREE.Vector3();

    function isTyping() {
        const el = document.activeElement;
        if (!el) return false;
        const tag = el.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    }
    const onCanvas = (e) => e.target && e.target.tagName === 'CANVAS';
    const webActive = () => isEnabled() && !getRenderer().xr.isPresenting;

    window.addEventListener('keydown', (e) => {
        shift = e.shiftKey;
        if (!KEYS[e.code] || !isEnabled() || isTyping() || e.ctrlKey || e.metaKey || e.altKey) return;
        held.add(e.code);
        e.preventDefault(); // anak panah jangan skrol halaman
    });
    window.addEventListener('keyup', (e) => { shift = e.shiftKey; held.delete(e.code); });
    window.addEventListener('blur', () => { held.clear(); shift = false; });

    // SERET UTK LIHAT SEKELILING — 1 penuding sahaja (2 jari = cubit). Berhenti semasa
    // objek sedang digenggam (pointer-grab) supaya pandangan tak ikut berpusing.
    window.addEventListener('pointerdown', (e) => {
        if (!webActive() || !onCanvas(e)) return;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    window.addEventListener('pointermove', (e) => {
        const p = pointers.get(e.pointerId);
        if (!p) return;
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        p.x = e.clientX; p.y = e.clientY;
        if (pointers.size !== 1 || appState.grabbedObject || !webActive()) return;
        pendingYaw -= dx * LOOK_SENS;
        pendingPitch -= dy * LOOK_SENS;
    });
    const endPointer = (e) => pointers.delete(e.pointerId);
    window.addEventListener('pointerup', endPointer);
    window.addEventListener('pointercancel', endPointer);

    window.addEventListener('wheel', (e) => {
        if (!webActive() || !onCanvas(e)) return;
        pendingForward += -e.deltaY * WHEEL_STEP;
    }, { passive: true });
    const touchDist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    window.addEventListener('touchstart', (e) => {
        if (e.touches.length === 2) pinchDist = touchDist(e.touches);
    }, { passive: true });
    window.addEventListener('touchmove', (e) => {
        if (!webActive() || !onCanvas(e) || e.touches.length !== 2) return;
        const d = touchDist(e.touches);
        if (pinchDist) pendingForward += (d - pinchDist) * PINCH_STEP;
        pinchDist = d;
    }, { passive: true });

    // Arah mendatar (XZ) pandangan kamera/kepala.
    function horizontalBasis(camera) {
        camera.getWorldDirection(fwd);
        fwd.y = 0;
        if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
        fwd.normalize();
        right.crossVectors(fwd, UP).normalize();
    }

    // ---------------- WEB ----------------
    function updateWeb(dt) {
        const camera = getCamera();
        const controls = getControls();
        if (controls) {
            // OrbitControls pasif sepenuhnya semasa POV (pointer-grab hidupkan semula
            // selepas lepas genggam — paksa setiap bingkai).
            controls.enabled = false;
            povApplied = true;
        }
        ownsCamera = true;

        let f = 0, r = 0, turn = 0;
        held.forEach(code => {
            const k = KEYS[code];
            if (k === 'f') f += 1; else if (k === 'b') f -= 1;
            else if (k === 'r') r += 1; else if (k === 'l') r -= 1;
            else if (k === 'ccw') turn += 1; else if (k === 'cw') turn -= 1;
        });

        move.set(0, 0, 0);
        if (f || r) {
            // Gaya FPV/terbang bebas: W/S ikut arah pandangan PENUH (pandang bawah + W =
            // turun ke arah yg dilihat); A/D ke sisi mendatar.
            horizontalBasis(camera);
            camera.getWorldDirection(tmp);
            move.addScaledVector(tmp, f).addScaledVector(right, r);
            if (move.lengthSq() > 1) move.normalize();
            move.multiplyScalar(WALK_SPEED * (shift ? 2 : 1) * dt);
        }
        if (pendingForward) {
            camera.getWorldDirection(tmp); // roda: ikut arah pandangan penuh (boleh naik/turun)
            move.addScaledVector(tmp, pendingForward);
            pendingForward = 0;
        }
        // Sentiasa (walaupun tiada input): tolak keluar juga berlaku bila OBJEK yg bergerak
        // (animasi/fizik/aksi) menghampiri kamera yg sedang diam.
        collideMove(camera.getWorldPosition(head), move);
        camera.position.add(move);

        // PANDANGAN: yaw (Y dunia) + pitch (X tempatan), tiada roll — spt FPS.
        euler.setFromQuaternion(camera.quaternion, 'YXZ');
        euler.y += pendingYaw + turn * TURN_SPEED * dt;
        euler.x = Math.max(-MAX_LOOK_PITCH, Math.min(MAX_LOOK_PITCH, euler.x + pendingPitch));
        euler.z = 0;
        camera.quaternion.setFromEuler(euler);
        pendingYaw = 0; pendingPitch = 0;

        // Titik orbit kekal betul-betul di depan kamera — Play Zone anjak bersama kamera,
        // dan keluar Pratonton/OrbitControls tak "melompat".
        if (controls) {
            camera.getWorldDirection(tmp);
            controls.target.copy(camera.position).addScaledVector(tmp, LOOK_DIST);
        }
    }

    // ---------------- VR ----------------
    // Anjak rig; tolak komponen langkah yg bawa kepala lebih jauh keluar zon.
    function tryMoveRig(rig, camera, step, zone) {
        collideMove(camera.getWorldPosition(head), step);
        if (!zone) { rig.position.add(step); rig.updateMatrixWorld(true); return; }
        ['x', 'z'].forEach(a => {
            if (step[a] === 0) return;
            camera.getWorldPosition(head);
            const before = distanceOutsidePlayZone(zone, head);
            rig.position[a] += step[a];
            rig.updateMatrixWorld(true);
            camera.getWorldPosition(head);
            const after = distanceOutsidePlayZone(zone, head);
            if (after > 0 && after > before - 1e-6) {
                rig.position[a] -= step[a];
                rig.updateMatrixWorld(true);
            }
        });
    }

    // Putar rig di sekeliling KEPALA (bukan asal rig) supaya pengguna tak terganjak.
    function rotateRigAroundHead(rig, camera, worldAxis, angle) {
        camera.getWorldPosition(head);
        tmp.copy(rig.position).sub(head).applyAxisAngle(worldAxis, angle);
        rig.position.copy(head).add(tmp);
        rig.rotateOnWorldAxis(worldAxis, angle);
        rig.updateMatrixWorld(true);
    }

    function rigPitch(rig) {
        tmp.set(0, 0, -1).applyQuaternion(rig.quaternion);
        return Math.asin(Math.max(-1, Math.min(1, tmp.y)));
    }

    function updateVR(dt) {
        const session = getRenderer().xr.getSession();
        if (!session) return;
        const rig = getRig();
        const camera = getCamera();
        const zone = getPlayZone ? getPlayZone() : null;
        let lx = 0, ly = 0;
        for (const src of session.inputSources) {
            const gp = src.gamepad;
            if (!gp || gp.axes.length < 4) continue;
            const x = gp.axes[2], y = gp.axes[3]; // pemetaan 'xr-standard': thumbstick
            if (src.handedness === 'right') {
                if (Math.abs(x) < DEADZONE && Math.abs(y) < DEADZONE) continue;
                horizontalBasis(camera);
                move.set(0, 0, 0).addScaledVector(fwd, -y).addScaledVector(right, x);
                if (move.lengthSq() > 1) move.normalize();
                move.multiplyScalar(WALK_SPEED * dt);
                tryMoveRig(rig, camera, move, zone);
            } else if (src.handedness === 'left') {
                lx = x; ly = y;
            }
        }

        // Pusing kiri/kanan (snap 45°).
        if (!yawLatched && Math.abs(lx) > 0.6) {
            rotateRigAroundHead(rig, camera, UP, lx > 0 ? -SNAP_YAW : SNAP_YAW);
            yawLatched = true;
        } else if (yawLatched && Math.abs(lx) < 0.3) {
            yawLatched = false;
        }

        // Dongak/tunduk (snap 15°, had ±60°). Tolak atas = dongak, tolak bawah = tunduk.
        if (!pitchLatched && Math.abs(ly) > 0.6) {
            const want = ly < 0 ? SNAP_PITCH : -SNAP_PITCH; // axes[3] < 0 = tolak ke atas
            const cur = rigPitch(rig);
            const next = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, cur + want));
            if (Math.abs(next - cur) > 1e-4) {
                axis.set(1, 0, 0).applyQuaternion(rig.quaternion); // paksi kanan rig (dunia)
                axis.y = 0;
                if (axis.lengthSq() > 1e-6) {
                    axis.normalize();
                    // Putaran +ve pada paksi kanan = dongak.
                    rotateRigAroundHead(rig, camera, axis, next - cur);
                }
            }
            pitchLatched = true;
        } else if (pitchLatched && Math.abs(ly) < 0.3) {
            pitchLatched = false;
        }
    }

    function update(delta) {
        ownsCamera = false;
        if (!isEnabled()) {
            held.clear();
            pointers.clear();
            pendingForward = 0; pendingYaw = 0; pendingPitch = 0;
            if (povApplied) {
                const controls = getControls();
                if (controls) controls.enabled = true; // mod Editing: orbit biasa
                povApplied = false;
            }
            return;
        }
        const dt = Math.min(delta, 0.1); // elak lompatan besar selepas tab tersekat
        frameNo++;
        const renderer = getRenderer();
        if (renderer.xr.isPresenting) {
            pendingForward = 0;
            if (!isARSession()) updateVR(dt);
        } else {
            updateWeb(dt);
        }
    }

    // true = kamera dikawal modul ni bingkai ni → pemanggil JANGAN panggil controls.update().
    return { update, ownsCamera: () => ownsCamera };
}
