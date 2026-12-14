// Action "Step Move": anjak objek sasaran sebanyak (stepX, stepY, stepZ) dlm paksi
// tempatan objek. Dikongsi editor (triggers.js) + viewer (view.html).
//
// Gaya gerakan (config.stepAnim):
//   'instant' (lalai, projek lama) — terus lompat ke lokasi baharu (teleport).
//   'smooth'  — bergerak lancar ke lokasi baharu dlm config.stepDuration saat (ease in-out).
//   'linear'  — sama tetapi kelajuan tetap (tiada pecutan/nyahpecutan); sesuai utk rantai
//               "After Movement" supaya gerakan berterusan tak tersentak setiap langkah.
// Gerakan lancar dikemas kini setiap bingkai oleh updateStepMoveTweens(delta) dlm gelung
// animate() halaman masing-masing. Modul daun (THREE dihantar eksplisit; hanya import
// chain-events.js, juga daun). Bila gerakan SELESAI → acara 'onMoveEnd' (trigger
// "After Movement") pada objek yg bergerak.
import { emitChainEvent } from './chain-events.js';

const tweens = new Map(); // objek -> { from: Vector3, to: Vector3, t: saat berlalu, dur: saat, phase, linear }
const carry = new Map();  // objek -> baki saat gerakan linear yg baru tamat (bingkai semasa sahaja)

function easeInOutCubic(x) {
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function applyStepMove(THREE, targets, config) {
    const smooth = config.stepAnim === 'smooth' || config.stepAnim === 'linear';
    const linear = config.stepAnim === 'linear';
    const dur = Math.max(0.05, Number(config.stepDuration) || 1);

    targets.forEach(targetObj => {
        const stepVec = new THREE.Vector3(config.stepX || 0, config.stepY || 0, config.stepZ || 0);
        stepVec.applyQuaternion(targetObj.quaternion);

        let sign = 1;
        if (config.stepMode === 'toggle') {
            sign = targetObj.userData.stepStateToggle ? -1 : 1;
            targetObj.userData.stepStateToggle = !targetObj.userData.stepStateToggle;
        }
        stepVec.multiplyScalar(sign);
        const phase = sign > 0 ? 'away' : 'back';

        // Klik lagi semasa objek masih bergerak: langkah seterusnya bermula dari DESTINASI
        // gerakan semasa (bukan kedudukan separuh jalan) supaya jumlah anjakan kekal tepat
        // (Accumulate tak "hilang" langkah, Toggle tetap kembali tepat ke asal).
        const active = tweens.get(targetObj);
        const base = active ? active.to.clone() : targetObj.position.clone();
        const dest = base.add(stepVec);

        if (smooth) {
            // Linear disambung dlm bingkai yg sama gerakan sebelumnya tamat (rantai After
            // Movement) → mula dgn baki masa itu supaya kelajuan kekal sekata tanpa sentakan.
            const t0 = linear ? Math.min(carry.get(targetObj) || 0, dur) : 0;
            carry.delete(targetObj);
            const from = targetObj.position.clone();
            tweens.set(targetObj, { from, to: dest, t: t0, dur, phase, linear });
            if (t0 > 0) targetObj.position.lerpVectors(from, dest, t0 / dur);
        } else {
            tweens.delete(targetObj);
            targetObj.position.copy(dest);
            emitChainEvent(targetObj, 'onMoveEnd', { phase });
        }
    });
}

export function updateStepMoveTweens(delta) {
    carry.clear(); // baki hanya sah dlm bingkai ia dihasilkan
    if (tweens.size === 0) return;
    const dt = Math.min(delta || 0, 0.1); // bingkai tersekat jangan lompat jauh
    tweens.forEach((tw, obj) => {
        tw.t += dt;
        const k = Math.min(tw.t / tw.dur, 1);
        obj.position.lerpVectors(tw.from, tw.to, tw.linear ? k : easeInOutCubic(k));
        if (k >= 1) {
            tweens.delete(obj);
            if (tw.linear) carry.set(obj, tw.t - tw.dur);
            emitChainEvent(obj, 'onMoveEnd', { phase: tw.phase });
        }
    });
}

// Destinasi gerakan lancar yg sedang berjalan (null kalau tiada) — snapshot Undo ambil
// kedudukan AKHIR, bukan separuh jalan.
export function getStepMoveDestination(obj) {
    const tw = tweens.get(obj);
    return tw ? tw.to : null;
}

// Henti gerakan lancar (objek dipulihkan ke kedudukan asal semasa keluar Pratonton, dll).
export function cancelStepMove(obj) {
    if (obj) { tweens.delete(obj); carry.delete(obj); }
    else { tweens.clear(); carry.clear(); }
}
