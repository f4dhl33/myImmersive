// ACARA RANTAIAN — trigger yg dicetus oleh sistem sendiri (bukan pengguna):
//   'onAnimEnd'  — animasi objek tamat satu kitaran (sampai hujung/awal julat masa)
//   'onMoveEnd'  — Step Move objek selesai (lancar: bila tiba; instant: terus)
// Acara dibaris gilir & diproses SEKALI setiap bingkai (flushChainEvents dlm animate()),
// bukan terus dlm kod animasi/gerakan — jadi rantaian (gerak → gerak → gerak ...) berjalan
// satu langkah sebingkai, tiada rekursi/hang walaupun pengguna buat gelung tanpa henti.
// Dikongsi editor + viewer. Modul daun: tiada import.
//
// info.phase:
//   onAnimEnd: 'end'   = sampai HUJUNG (main ke depan)   | 'start' = kembali ke AWAL (main undur)
//   onMoveEnd: 'away'  = selesai bergerak (langkah biasa / Toggle klik 1)
//              'back'  = selesai kembali ke asal (Toggle klik 2)

export const CHAIN_TRIGGERS = ['onAnimEnd', 'onMoveEnd'];

let handler = null;
let queue = [];

export function setChainHandler(fn) { handler = fn; }

export function emitChainEvent(obj, type, info) {
    if (obj) queue.push({ obj, type, info: info || {} });
}

export function flushChainEvents() {
    if (!queue.length) return;
    const q = queue;
    queue = [];   // acara baharu semasa flush → bingkai seterusnya
    if (!handler) return;
    q.forEach(e => { try { handler(e.obj, e.type, e.info); } catch (err) { console.error('chain trigger', err); } });
}

// Buang acara tertunggak (scene mula semula / Undo / Reset — objek mungkin dah dipulihkan).
export function clearChainEvents() { queue = []; }

// Penapis "Which end" pada action (act.endPhase: 'any' | 'end' | 'start' | 'away' | 'back').
export function matchesEndPhase(act, info) {
    if (!act.endPhase || act.endPhase === 'any' || !info || !info.phase) return true;
    return act.endPhase === info.phase;
}
