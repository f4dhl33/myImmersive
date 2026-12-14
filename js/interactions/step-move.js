// Action "Step Move": anjak objek sasaran sebanyak (stepX, stepY, stepZ) dlm paksi
// tempatan objek. Dikongsi editor (triggers.js) + viewer (view.html).
//
// Gaya gerakan (config.stepAnim):
//   'instant' (lalai, projek lama) — terus lompat ke lokasi baharu (teleport).
//   'smooth'  — bergerak lancar ke lokasi baharu dlm config.stepDuration saat (ease in-out).
// Gerakan lancar dikemas kini setiap bingkai oleh updateStepMoveTweens(delta) dlm gelung
// animate() halaman masing-masing. Modul daun: tiada import (THREE dihantar eksplisit).

const tweens = new Map(); // objek -> { from: Vector3, to: Vector3, t: saat berlalu, dur: saat }

function easeInOutCubic(x) {
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function applyStepMove(THREE, targets, config) {
    const smooth = config.stepAnim === 'smooth';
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

        // Klik lagi semasa objek masih bergerak: langkah seterusnya bermula dari DESTINASI
        // gerakan semasa (bukan kedudukan separuh jalan) supaya jumlah anjakan kekal tepat
        // (Accumulate tak "hilang" langkah, Toggle tetap kembali tepat ke asal).
        const active = tweens.get(targetObj);
        const base = active ? active.to.clone() : targetObj.position.clone();
        const dest = base.add(stepVec);

        if (smooth) {
            tweens.set(targetObj, { from: targetObj.position.clone(), to: dest, t: 0, dur });
        } else {
            tweens.delete(targetObj);
            targetObj.position.copy(dest);
        }
    });
}

export function updateStepMoveTweens(delta) {
    if (tweens.size === 0) return;
    const dt = Math.min(delta || 0, 0.1); // bingkai tersekat jangan lompat jauh
    tweens.forEach((tw, obj) => {
        tw.t += dt;
        const k = Math.min(tw.t / tw.dur, 1);
        obj.position.lerpVectors(tw.from, tw.to, easeInOutCubic(k));
        if (k >= 1) tweens.delete(obj);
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
    if (obj) tweens.delete(obj);
    else tweens.clear();
}
