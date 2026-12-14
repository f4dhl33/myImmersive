// Utiliti model KONGSI editor (index.html) + viewer (view.html) — modul daun (hanya import
// chain-events.js, juga daun), THREE dihantar eksplisit sebab kedua-dua halaman bina objek
// THREE jambatan sendiri.
import { emitChainEvent } from '../interactions/chain-events.js';

// BETULKAN COLOR SPACE TEKSTUR MODEL DIMUAT NAIK (ELAK TERLALU TERANG/PUDAR)
export function fixModelMaterialLighting(THREE, root) {
    root.traverse((child) => {
        if (!child.isMesh || !child.material) return;
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach(mat => {
            if (mat.map) mat.map.encoding = THREE.sRGBEncoding;
            if (mat.emissiveMap) mat.emissiveMap.encoding = THREE.sRGBEncoding;
            if (mat.envMapIntensity !== undefined) mat.envMapIntensity = 0.5; // lihat nota PENCAHAYAAN DITALA (index.html)

            // Material VFX (api/glow/asap): alpha SANGAT rendah + emissive kuat
            // (contoh diffuse alpha 0.07, emissiveFactor putih penuh) — shader
            // piawai darab KESELURUHAN piksel (termasuk glow terang) dengan
            // alpha rendah tu, jadi glow yang patut terang jadi hampir tak
            // nampak. Tukar jadi additive blending supaya glow terbit penuh
            // tanpa terikat alpha asap (macam software/viewer asal render dia).
            const hasEmissiveGlow = mat.emissiveMap && mat.emissive &&
                (mat.emissive.r > 0 || mat.emissive.g > 0 || mat.emissive.b > 0);
            if (mat.transparent && mat.opacity < 0.2 && hasEmissiveGlow) {
                mat.blending = THREE.AdditiveBlending;
                mat.depthWrite = false;
            }

            // Tone mapping ACES mampatkan bahagian terang — material additive
            // (glow/particle) patut "terbit" penuh tanpa kena mampatan ni.
            if (mat.blending === THREE.AdditiveBlending) {
                mat.toneMapped = false;
            }

            mat.needsUpdate = true;
        });
    });
}

// SEMUA klip animasi dlm fail (GLB dari Sketchfab dll selalunya ada >1: "Open", "Walk"...).
// Disimpan dlm WeakMap, BUKAN userData: userData kadang di-JSON-kan (clone/serialize) dan
// AnimationClip berat/tak perlu disimpan — klip sentiasa dibaca semula dari fail masa muat.
const clipsByRoot = new WeakMap();

export function getModelAnimationClips(root) {
    return (root && clipsByRoot.get(root)) || [];
}

// Tukar klip aktif (userData.animAction) ikut NAMA klip. Klip lain dihentikan dulu (three
// pulihkan pose asal bila action dinyahaktif). Nama tak dijumpai / kosong = kekal klip semasa
// (projek lama tanpa animClip terus guna klip pertama spt dulu).
export function selectAnimationClip(root, clipName) {
    const ud = root && root.userData;
    if (!ud || !ud.mixer || !clipName) return;
    const clip = getModelAnimationClips(root).find(c => c.name === clipName);
    if (!clip || (ud.animAction && ud.animAction.getClip() === clip)) return;
    if (ud.animAction) ud.animAction.stop();
    ud.animAction = ud.mixer.clipAction(clip);
    ud.animState = 'stopped';
}

// Dipanggil oleh trigger "Play Animation" (editor + viewer) sebelum main: pilih klip &
// ingat mod main pd objek SASARAN — gelung animasi baca mod ni bila sampai hujung klip.
// (Dulu mod dicari dlm interactions objek sasaran sendiri, jadi animasi yg dicetus oleh
// objek LAIN tiada mod → "Once" jadi berulang.)
export function prepareAnimTarget(root, config) {
    selectAnimationClip(root, config.animClip);
    root.userData.activeAnimMode = config.animMode || null;
}

// Mod main aktif utk objek ni (lihat prepareAnimTarget); fallback gelagat lama.
export function getActiveAnimConfig(root) {
    if (root.userData.activeAnimMode) return { animMode: root.userData.activeAnimMode };
    return (root.userData.interactions || []).find(a => a.action === 'toggleModelAnim');
}

// Reset animasi ke keadaan awal scene: henti semua klip, kembali ke klip pertama.
export function resetModelAnimation(root) {
    const ud = root.userData;
    if (!ud.mixer) return;
    ud.mixer.stopAllAction();
    const clips = getModelAnimationClips(root);
    if (clips.length) ud.animAction = ud.mixer.clipAction(clips[0]);
    if (ud.animAction) {
        ud.animAction.reset();
        ud.animAction.paused = false;
    }
    ud.animState = 'stopped';
    ud.activeAnimMode = null;
    ud.mixer.update(0);
}

export function setupAnimationMixerFor(THREE, object3D, animations) {
    let mixer = null, animAction = null;
    if (animations && animations.length > 0) {
        clipsByRoot.set(object3D, animations.slice());
        mixer = new THREE.AnimationMixer(object3D);
        animAction = mixer.clipAction(animations[0]);

        mixer.addEventListener('finished', function (e) {
            if (e.action === object3D.userData.animAction) {
                if (object3D.userData.interactions) {
                    const animAct = getActiveAnimConfig(object3D);
                    if (animAct && animAct.animMode === 'toggleReverse') {
                        if (object3D.userData.animState === 'playing_fwd') {
                            object3D.userData.animState = 'atEnd';
                        } else if (object3D.userData.animState === 'playing_rev') {
                            object3D.userData.animState = 'atStart';
                        }
                    } else {
                        object3D.userData.animState = 'stopped';
                    }
                }
                // Trigger "When Animation Finishes" — klip penuh LoopOnce tamat di sini (julat
                // masa dipotong pula dikesan oleh gelung animate(), lihat notifyAnimEnd).
                emitChainEvent(object3D, 'onAnimEnd', { phase: e.direction < 0 ? 'start' : 'end' });
            }
        });
        // Mod Loop (LoopRepeat, klip penuh): setiap kali satu kitaran tamat.
        mixer.addEventListener('loop', function (e) {
            if (e.action === object3D.userData.animAction) {
                emitChainEvent(object3D, 'onAnimEnd', { phase: e.action.timeScale < 0 ? 'start' : 'end' });
            }
        });
    }
    return { mixer, animAction };
}
