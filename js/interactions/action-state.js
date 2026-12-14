// Keadaan AKTIF / TIDAK AKTIF setiap action semasa main (Pratonton, viewer, VR/AR, eksport).
// Dikongsi editor (triggers.js) + viewer (view.html). Modul daun: tiada import.
//
// Data (disimpan dlm config action, sebahagian projek):
//   act.startDisabled  — action tak berfungsi sehingga diaktifkan oleh action lain.
//   act.runOnce        — action menyahaktifkan dirinya selepas berjalan sekali.
//   action 'toggleActions': act.targetActionIds = [id action...], act.toggleActionsMode =
//                      'enable' | 'disable' | 'toggle'.
// Keadaan semasa main TIDAK disimpan ke projek — direset setiap kali scene bermula
// (fireSceneStartTriggers), sama spt animasi/Step Move. Konsep sama dgn komponen
// enabled/disabled dlm Unity: satu objek boleh ada banyak trigger yg dihidup/matikan
// mengikut langkah, tanpa perlu salinan objek yg disorok/dipapar.

const state = new Map(); // String(actionId) -> boolean (ada nilai = dah diubah semasa main)

export function resetActionStates() {
    state.clear();
}

// Salin / pulih keadaan semua action (utk Undo Last Trigger — scene-history.js).
export function captureActionStates() {
    return new Map(state);
}

export function restoreActionStates(saved) {
    state.clear();
    if (saved) saved.forEach((v, k) => state.set(k, v));
}

export function isActionEnabled(act) {
    const key = String(act.id);
    return state.has(key) ? state.get(key) : !act.startDisabled;
}

// Dipanggil sebaik action berjalan: "Run once only" → nyahaktif diri.
export function markActionRan(act) {
    if (act.runOnce) state.set(String(act.id), false);
}

export function findActionById(models, id) {
    const key = String(id);
    for (const m of models) {
        const list = m.userData && m.userData.interactions;
        if (!Array.isArray(list)) continue;
        const act = list.find(a => String(a.id) === key);
        if (act) return { act, owner: m };
    }
    return null;
}

// Laksana action 'toggleActions' ke atas action sasaran dlm objek yg dimuat.
export function applyToggleActions(config, models) {
    const mode = config.toggleActionsMode || 'toggle';
    (config.targetActionIds || []).forEach(id => {
        const found = findActionById(models, id);
        if (!found) return; // action dah dipadam / berada dlm scene lain
        const next = mode === 'enable' ? true : mode === 'disable' ? false : !isActionEnabled(found.act);
        state.set(String(found.act.id), next);
    });
}
