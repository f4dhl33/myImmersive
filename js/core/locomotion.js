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
    getPlayZone         // () => Object3D | null — zon AKTIF sahaja
}) {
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
