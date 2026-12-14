// SEJARAH SCENE semasa main (Pratonton editor, viewer, VR/AR, eksport) — untuk action:
//   ↩️ Undo Last Trigger  — pulihkan scene TEPAT spt sebelum trigger terakhir (kedudukan,
//                           visibility, animasi, warna, putaran, action on/off). Objek yg
//                           digerakkan pengguna selepas trigger tu turut dipulihkan.
//                           Boleh diulang (timbunan, maks UNDO_MAX langkah).
//   🔄 Reset Scene        — scene semasa kembali ke keadaan awal (kamera ke Initial Camera
//                           Position, trigger "Sebaik Scene Dimulakan" dicetus semula).
//   🏠 Reset All / Home   — kembali ke scene PERTAMA dari awal (ulang semua misi).
// (Tiada action "Exit" — butang "✕ Exit Preview" sedia ada sudah memadai.)
// Dikongsi editor (triggers.js) + viewer (view.html). Modul daun: hanya import modul daun.
//
// Keadaan ni TIDAK PERNAH disimpan ke projek — hidup dlm memori semasa main sahaja.
// Dalam editor, Pratonton ialah sandbox (endPreviewSceneSandbox muat semula scene drpd
// salinan data bila keluar), jadi apa yg dipulihkan/direset di sini pun dibuang.
//
// Snapshot diambil SEBELUM trigger yg mengubah keadaan (bukan onStart, bukan trigger yg
// cuma papar info/bunyi). Utk "letak objek dlm zon", snapshot ambil kedudukan objek
// SEBELUM pengguna mula menggenggamnya (notePreGrab) — undo = objek kembali ke tempat asal.
import { appState } from '../core/state.js';
import { captureActionStates, restoreActionStates } from './action-state.js';
import { captureColorState, restoreColorState } from './color-action.js';
import { cancelStepMove, getStepMoveDestination } from './step-move.js';
import { CHAIN_TRIGGERS, clearChainEvents } from './chain-events.js';

const UNDO_MAX = 30;
const undoStack = [];
let sceneStart = null;
let pendingSnapshot = null;               // dari checkPlacementZones → digunakan oleh trigger zon
const preGrab = new WeakMap();            // objek -> { pos, quat } sebelum digenggam
const sounds = new Set();                 // Audio yg dimainkan oleh action

// Action yg mengubah keadaan scene (layak di-undo).
export const STATE_ACTIONS = ['toggleModelAnim', 'stepMove', 'toggleTargetVisibility', 'changeColor', 'rotateAnim', 'toggleActions'];
// Action "meta" — dilaksana SELEPAS action lain dlm cetusan yg sama.
export const META_ACTIONS = ['undoLastTrigger', 'resetScene', 'resetAll'];

export function notePreGrab(obj) {
    preGrab.set(obj, { pos: obj.position.clone(), quat: obj.quaternion.clone() });
}

function captureAnim(ud) {
    const a = ud.animAction;
    if (!ud.mixer || !a) return null;
    return {
        action: a, time: a.time, timeScale: a.timeScale, paused: a.paused,
        loop: a.loop, reps: a.repetitions, clamp: a.clampWhenFinished,
        animState: ud.animState, activeAnimMode: ud.activeAnimMode,
        customStartTime: ud.customStartTime, customEndTime: ud.customEndTime, animDir: ud.animDir
    };
}

function restoreAnim(ud, s) {
    if (!s || !ud.mixer) return;
    ud.mixer.stopAllAction();
    const a = s.action;
    ud.animAction = a;
    a.setLoop(s.loop, s.reps);
    a.clampWhenFinished = s.clamp;
    if (s.animState && s.animState !== 'stopped') {
        a.reset();
        a.play();
        a.time = s.time;
        a.timeScale = s.timeScale;
        a.paused = s.paused;
    }
    ud.animState = s.animState;
    ud.activeAnimMode = s.activeAnimMode;
    ud.customStartTime = s.customStartTime;
    ud.customEndTime = s.customEndTime;
    ud.animDir = s.animDir;
    ud.mixer.update(0);
}

// `dropped` (pilihan): objek yg baru dilepas dlm zon — guna kedudukan sebelum digenggam.
export function captureSnapshot(models, dropped = null) {
    const objs = new Map();
    models.forEach(m => {
        const ud = m.userData;
        const dest = getStepMoveDestination(m);
        let pos = (dest || m.position).clone();
        let quat = m.quaternion.clone();
        if (m === dropped && preGrab.has(m)) {
            const p = preGrab.get(m);
            pos = p.pos.clone();
            quat = p.quat.clone();
        }
        const body = ud._physicsBody;
        objs.set(m, {
            pos, quat, scale: m.scale.clone(),
            visible: m.visible,
            isRotating: !!ud.isRotating,
            stepStateToggle: !!ud.stepStateToggle,
            color: captureColorState(m),
            anim: captureAnim(ud),
            // Objek "terdok" dlm zon = badan STATIK; objek dilepas di tempat dipegang = dinamik.
            body: body ? { type: body.type, mass: body.mass } : null,
            dockedFromGrab: m === dropped
        });
    });
    return { objs, actions: captureActionStates() };
}

// Pulihkan objek yg masih wujud dlm scene. Fizik dibina semula oleh pemanggil, kemudian
// reapplyBodyTypes().
export function restoreSnapshot(snap, models) {
    if (!snap) return;
    models.forEach(m => {
        const s = snap.objs.get(m);
        if (!s) return;
        const ud = m.userData;
        cancelStepMove(m);
        m.position.copy(s.pos);
        m.quaternion.copy(s.quat);
        m.scale.copy(s.scale);
        m.visible = s.visible;
        ud.isRotating = s.isRotating;
        ud.stepStateToggle = s.stepStateToggle;
        restoreColorState(m, s.color);
        restoreAnim(ud, s.anim);
    });
    restoreActionStates(snap.actions);
}

export function reapplyBodyTypes(snap, models) {
    if (!snap) return;
    models.forEach(m => {
        const s = snap.objs.get(m);
        const body = m.userData._physicsBody;
        if (!s || !s.body || !body || s.dockedFromGrab) return;
        if (body.type !== s.body.type) {
            body.type = s.body.type;
            body.mass = s.body.mass;
            body.updateMassProperties();
        }
        body.velocity.set(0, 0, 0);
        body.angularVelocity.set(0, 0, 0);
    });
}

export function pushUndo(snap) {
    undoStack.push(snap);
    if (undoStack.length > UNDO_MAX) undoStack.shift();
}
export function clearUndo() { undoStack.length = 0; pendingSnapshot = null; }
export function setPendingSnapshot(snap) { pendingSnapshot = snap; }
export function takePendingSnapshot() { const s = pendingSnapshot; pendingSnapshot = null; return s; }

// Dipanggil dlm fireSceneStartTriggers SEBELUM trigger onStart: keadaan awal scene.
export function beginScene(models) {
    clearUndo();
    clearChainEvents();
    sceneStart = captureSnapshot(models);
}

// Simpan snapshot SEBELUM action dlm satu cetusan dijalankan (kalau layak).
export function recordBeforeTrigger(eventType, actions, models) {
    const pending = takePendingSnapshot();
    // onStart & trigger rantaian (animasi tamat / gerakan selesai) = automatik, bukan
    // tindakan pengguna — jangan penuhi timbunan Undo (gelung boleh cetus setiap kitaran).
    if (eventType === 'onStart' || CHAIN_TRIGGERS.includes(eventType)) return;
    if (actions.some(a => a.action === 'undoLastTrigger')) return;
    const changes = actions.some(a => STATE_ACTIONS.includes(a.action));
    if (pending) pushUndo(pending);                       // letak dlm zon = perubahan
    else if (changes) pushUndo(captureSnapshot(models));
}

export function trackSound(audio) {
    sounds.add(audio);
    audio.addEventListener('ended', () => sounds.delete(audio));
}
export function stopAllSounds() {
    sounds.forEach(a => { try { a.pause(); } catch (e) {} });
    sounds.clear();
}

function releaseGrab() {
    const obj = appState.grabbedObject;
    const st = appState.grabStartState;
    if (obj && st && st.prevLinearDamping !== null && obj.userData._physicsBody) {
        obj.userData._physicsBody.linearDamping = st.prevLinearDamping;
        obj.userData._physicsBody.angularDamping = st.prevAngularDamping;
    }
    appState.grabbedObject = null;
    appState.grabStartState = null;
}

// Laksana action meta. ctx (disediakan halaman):
//   models()           — senarai objek scene
//   rebuildPhysics()   — bina semula dunia fizik drpd transform semasa
//   restartScene()     — visibility awal + kamera ke Initial Camera Position + fizik +
//                        fireSceneStartTriggers (sama spt bila scene mula)
//   getFirstSceneId(), getActiveSceneId(), changeScene(id) (async)
//   message(text)      — popup ringkas
export async function runMetaAction(kind, ctx) {
    clearChainEvents();   // acara animasi/gerakan tertunggak drpd keadaan sebelum dipulihkan
    if (kind === 'undoLastTrigger') {
        const snap = undoStack.pop();
        if (!snap) { ctx.message('↩️ Nothing to undo'); return; }
        stopAllSounds();
        releaseGrab();
        const models = ctx.models();
        restoreSnapshot(snap, models);
        ctx.rebuildPhysics();
        reapplyBodyTypes(snap, models);
        ctx.message('↩️ Undone');
    } else if (kind === 'resetScene') {
        stopAllSounds();
        releaseGrab();
        const models = ctx.models();
        if (sceneStart) restoreSnapshot(sceneStart, models);
        models.forEach(m => { cancelStepMove(m); m.userData.isRotating = false; m.userData.stepStateToggle = false; });
        clearUndo();
        ctx.restartScene();
        ctx.message('🔄 Scene reset');
    } else if (kind === 'resetAll') {
        const first = ctx.getFirstSceneId();
        if (!first || first === ctx.getActiveSceneId()) {
            await runMetaAction('resetScene', ctx);
            return;
        }
        stopAllSounds();
        releaseGrab();
        clearUndo();
        await ctx.changeScene(first);
        ctx.message('🏠 Back to start');
    }
}
