// Simpan/muat projek + urus scene (tukar/tambah/namakan semula/padam/susun semula) —
// diekstrak dari index.html. SEMUA rujukan state/DOM dihantar sebagai getter/setter (byk
// diisytiharkan LEWAT dlm index.html, cth gltfLoader/fbxLoader/bgColorPicker) — lihat nota
// serupa dalam modul lain. draggedSceneId (drag-reorder scene) KEKAL tempatan dalam fail ni
// sahaja — tiada kod lain di index.html perlukannya.
//
// PENTING — saveCurrentProject() ada SEKATAN isPreviewMode (PENJAGA PUSAT, satu-satunya
// fungsi yang tulis `data` projek ke Supabase). JANGAN alih keluar/kurangkan sekatan ni —
// insiden kehilangan data 2026-10-27 punca laluan simpan TANPA sekatan ni. Lihat nota penuh
// pada fungsi tu.
import { setupAnimationMixerFor as setupAnimationMixerForShared } from '../core/model-utils.js';
import { resolveAssetUrl, resolveAssetUrls } from './asset-url.js';
import { escapeHtml } from '../core/html-escape.js';
import { serializePlayZone, applyPlayZoneData } from '../core/play-zone.js';
import { showProjectConflictDialog, closeProjectConflictDialog } from '../ui/conflict-dialog.js';

export function createProjectStore({
    THREE, contentRoot,
    getScene, getRenderer, getPreviewCameraMarker, getCameraHelper, getPlayZoneMarker,
    getLoadedModelsList, getUploadedAudios,
    getBgColorPicker, getChkArAutoPlace, getShapeTextureLoader, getGltfLoader, getFbxLoader,
    getActiveProjectId, getActiveProjectName, getIsPreviewMode, getIsARSession,
    getIsRestoringProject, setIsRestoringProject,
    getActiveSceneId, setActiveSceneId,
    getSceneDataCache, setSceneDataCache,
    getProjectScenesMeta, setProjectScenesMeta,
    getSavedSceneBackgroundForAR, setSavedSceneBackgroundForAR,
    getUndoStack, setUndoStack, getRedoStack, setRedoStack,
    getHoveredModel, setHoveredModel,
    loadProjectRow, saveProjectRow,
    deleteObject, deselectObject, selectObject,
    renderObjectsList, renderMediaList, updateAudioDropdown,
    addPrimitive, isBasicShapeMesh, fixModelMaterialLighting, restoreImageFromUrl,
    rebuildWaypointPath, refreshCutterEditVisuals, recenterOrbitPivot,
    buildPhysicsWorldFromScene, fireSceneStartTriggers, applyPreviewVisibilityAndCamera,
    scheduleAutoSave, setSaveStatusText
}) {
    function getDefaultSceneData() {
        return {
            bgColor: '#87ceeb',
            arAutoPlace: false,
            camera: {
                position: [0, 2, 6],
                rotation: [0, 0, 0],
                interactions: []
            },
            playZone: null,
            objects: []
        };
    }

    // OBJEK GAGAL DIMUAT (model/gambar — rangkaian, fail besar, URL tamat dll.) TIDAK ada
    // dlm viewport. Data asalnya disimpan di sini & DITULIS SEMULA setiap kali scene
    // diserialize, supaya simpanan seterusnya tak memadamnya drpd projek. Kes sebenar
    // 2026-12-03: kereta Kia (GLB 27 MB) hilang kekal drpd projek Tester — gagal dimuat,
    // kemudian suntingan lain (hidupkan Play Zone) mencetus autosave tanpa objek tu.
    // Direset oleh clearViewportObjects() (selepas scene semasa diserialize ke cache).
    let unloadedObjects = [];
    function getUnloadedObjects() { return unloadedObjects; }

    // Serialize HANYA objek/kamera/latar scene yang SEDANG hidup dalam viewport
    // (tidak termasuk audio — audio dikongsi sepanjang projek, bukan per-scene),
    // + objek yg gagal dimuat (unloadedObjects — dikekalkan tanpa perubahan).
    function serializeSceneObjectsCameraColor() {
        const previewCameraMarker = getPreviewCameraMarker();
        const objects = getLoadedModelsList().map(m => {
            const ud = m.userData;
            return {
                id: ud.id,
                fileName: ud.fileName,
                kind: ud.kind || 'model',
                primType: ud.primType || null,
                textContent: ud.textContent !== undefined ? ud.textContent : null,
                fileUrl: (ud.kind === 'model' || ud.kind === 'image') ? (ud.sourceUrl || null) : null,
                fileExt: ud.fileExt || null,
                position: m.position.toArray(),
                rotation: [m.rotation.x, m.rotation.y, m.rotation.z],
                scale: m.scale.toArray(),
                initialPosition: ud.initialPosition.toArray(),
                initialRotation: [ud.initialRotation.x, ud.initialRotation.y, ud.initialRotation.z],
                initialScale: ud.initialScale.toArray(),
                initialVisibility: ud.initialVisibility,
                colliderActiveWhenHidden: ud.colliderActiveWhenHidden || false,
                cameraPassThrough: ud.cameraPassThrough || false,
                isCutter: ud.isCutter || false,
                excludeFromCutout: ud.excludeFromCutout || false,
                interactions: ud.interactions || [],
                isGrabbable: ud.isGrabbable || false,
                isSolid: ud.isSolid || false,
                returnToOriginalOnRelease: ud.returnToOriginalOnRelease || false,
                bounciness: (typeof ud.bounciness === 'number') ? ud.bounciness : 0.4,
                colliderTrim: ud.colliderTrim || null,
                colliderParts: (Array.isArray(ud.colliderParts) && ud.colliderParts.length) ? ud.colliderParts.slice() : null,
                customColor: ud.customColor || null,
                customTextureUrl: ud.customTextureUrl || null
            };
        });

        return {
            bgColor: getBgColorPicker().value,
            arAutoPlace: getChkArAutoPlace().checked,
            camera: {
                position: previewCameraMarker.position.toArray(),
                rotation: [previewCameraMarker.rotation.x, previewCameraMarker.rotation.y, previewCameraMarker.rotation.z],
                interactions: previewCameraMarker.userData.interactions || []
            },
            playZone: serializePlayZone(getPlayZoneMarker()),
            objects: objects.concat(
                unloadedObjects
                    .filter(u => !objects.some(o => String(o.id) === String(u.id)))
                    .map(u => JSON.parse(JSON.stringify(u)))
            )
        };
    }

    // Serialize KESELURUHAN projek (semua scene + audio dikongsi) untuk disimpan ke profile.
    function serializeSceneForSave() {
        const activeSceneId = getActiveSceneId();
        const sceneDataCache = getSceneDataCache();
        if (activeSceneId) {
            sceneDataCache[activeSceneId] = serializeSceneObjectsCameraColor();
        }

        const uploadedAudios = getUploadedAudios();
        const audios = Object.keys(uploadedAudios).map(fileName => ({
            fileName: fileName,
            url: uploadedAudios[fileName]
        }));

        const scenesOut = getProjectScenesMeta().map(meta => {
            const sd = sceneDataCache[meta.id] || getDefaultSceneData();
            return {
                id: meta.id,
                name: meta.name,
                bgColor: sd.bgColor,
                arAutoPlace: sd.arAutoPlace || false,
                camera: sd.camera,
                playZone: sd.playZone || null,
                objects: sd.objects
            };
        });

        return {
            activeSceneId: activeSceneId,
            scenes: scenesOut,
            audios: audios
        };
    }

    // PENJAGA PUSAT — SATU-SATUNYA fungsi yang benar-benar menulis `data` (kandungan
    // scene/objek) projek ke Supabase (saveProjectRow() cuma dipanggil dari sini).
    // Sekatan `isPreviewMode` di sini bermakna TIADA laluan/butang/kod lain — tak kira
    // scheduleAutoSave(), klik butang, atau apa-apa yang akan ditambah pada masa depan —
    // boleh terlepas pandang simpan keadaan fizik/ujian Pratonton/VR/AR secara TAK
    // SENGAJA. (Insiden 2026-10-27: butang "My Projects" panggil saveCurrentProject()
    // terus TANPA sekatan ni, jadi keadaan rosak semasa ujian VR grab [objek jatuh tembus
    // lantai akibat bug fizik] berjaya tersimpan kekal ke Supabase, nyaris kehilangan
    // seluruh projek pengguna — cuma dapat dipulihkan sebab kebetulan ada fail eksport
    // HTML standalone projek tu. Jangan alih keluar/kurangkan sekatan ni — kalau satu
    // laluan/butang BENAR-BENAR perlu simpan semasa Pratonton aktif pada masa depan,
    // kena keluar Pratonton (setPreviewMode(false), yg pulihkan snapshot dulu) SEBELUM
    // simpan, bukan buang sekatan ni.)
    async function saveCurrentProject() {
        const activeProjectId = getActiveProjectId();
        if (!activeProjectId) return;
        if (getIsPreviewMode() || previewSandboxActive) {
            console.warn('[Save] Blocked — refusing to save while Preview/VR/AR mode is active (would persist test-only physics/interaction state).');
            return;
        }
        // Scene sedang dimuat (buka projek / tukar scene / pulih drpd sandbox): viewport
        // belum lengkap; simpan sekarang = tulis scene separuh siap (objek "hilang").
        if (getIsRestoringProject()) {
            console.warn('[Save] Skipped: scene is still loading.');
            return;
        }
        // Konflik belum diselesaikan pengguna: jangan cuba simpan lagi (dialog dah terbuka).
        if (conflictPendingProjectId === activeProjectId) {
            setSaveStatusText('⚠️ Not saved: project changed elsewhere');
            return;
        }
        const dataObj = serializeSceneForSave();
        try {
            await saveProjectRow(activeProjectId, dataObj);
            const now = new Date();
            setSaveStatusText('💾 Saved ' + now.toLocaleTimeString());
        } catch (err) {
            if (err && err.code === 'PROJECT_CONFLICT') {
                handleSaveConflict(activeProjectId);
                return;
            }
            console.error('Auto-save gagal:', err);
            setSaveStatusText('⚠️ Save failed!');
        }
    }

    // Projek dah disimpan dari komputer/tab lain sejak kita buka (lihat saveProjectRow
    // dlm supabase.js). Hentikan autosave & biar pengguna pilih: muat versi terkini, atau
    // tulis ganti dgn versi di sini. TIADA apa ditulis sehingga pengguna memilih.
    let conflictPendingProjectId = null;
    function handleSaveConflict(projectId) {
        conflictPendingProjectId = projectId;
        console.warn('[Save] Conflict: project was changed elsewhere — autosave paused.');
        setSaveStatusText('⚠️ Not saved: project changed elsewhere');
        showProjectConflictDialog({
            projectName: getActiveProjectName ? getActiveProjectName() : '',
            onReload: async () => {
                await loadProjectIntoEditor(projectId);
                conflictPendingProjectId = null;
            },
            onOverwrite: async () => {
                if (getActiveProjectId() !== projectId) throw new Error('Another project is open now.');
                await saveProjectRow(projectId, serializeSceneForSave(), { force: true });
                conflictPendingProjectId = null;
                setSaveStatusText('💾 Saved (overwritten) ' + new Date().toLocaleTimeString());
            }
        });
    }

    // Dikongsi dgn view.html — lihat js/core/model-utils.js.
    function setupAnimationMixerFor(object3D, animations) {
        return setupAnimationMixerForShared(THREE, object3D, animations);
    }

    function restoreModelFromUrl(objData) {
        return new Promise((resolve) => {
            const url = objData.fileUrl;
            if (!url) { resolve(null); return; }

            const ext = objData.fileExt || 'glb';

            const onLoaded = (loadedRoot, animations) => {
                const mixerInfo = setupAnimationMixerFor(loadedRoot, animations);

                loadedRoot.userData = {
                    id: objData.id,
                    fileName: objData.fileName,
                    kind: 'model',
                    sourceUrl: url,
                    fileExt: ext,
                    initialPosition: new THREE.Vector3().fromArray(objData.initialPosition),
                    initialRotation: new THREE.Euler(objData.initialRotation[0], objData.initialRotation[1], objData.initialRotation[2]),
                    initialScale: new THREE.Vector3().fromArray(objData.initialScale),
                    initialVisibility: objData.initialVisibility,
                    colliderActiveWhenHidden: objData.colliderActiveWhenHidden || false,
                    cameraPassThrough: objData.cameraPassThrough || false,
                    isCutter: objData.isCutter || false,
                    excludeFromCutout: objData.excludeFromCutout || false,
                    interactions: objData.interactions || [],
                    isGrabbable: objData.isGrabbable || false,
                    isSolid: objData.isSolid || false,
                    returnToOriginalOnRelease: objData.returnToOriginalOnRelease || false,
                    bounciness: (typeof objData.bounciness === 'number') ? objData.bounciness : 0.4,
                    colliderTrim: objData.colliderTrim || null,
                    colliderParts: objData.colliderParts || null,
                    isRotating: false,
                    mixer: mixerInfo.mixer,
                    animAction: mixerInfo.animAction,
                    animState: 'stopped',
                    stepStateToggle: false
                };

                loadedRoot.position.fromArray(objData.position);
                loadedRoot.rotation.set(objData.rotation[0], objData.rotation[1], objData.rotation[2]);
                loadedRoot.scale.fromArray(objData.scale);

                fixModelMaterialLighting(loadedRoot);

                contentRoot.add(loadedRoot);
                getLoadedModelsList().push(loadedRoot);

                resolve(loadedRoot);
            };

            let settled = false;
            const onErr = (err) => {
                if (settled) return;
                settled = true;
                console.error('Ralat memuat semula model dari Storage:', objData.fileName, err);
                resolve(null);
            };

            // url = pengecam (format /object/public/...) — bucket privat, kena signed URL dulu.
            resolveAssetUrl(url).then((loadUrl) => {
                if (ext === 'fbx') {
                    getFbxLoader().load(loadUrl, (fbx) => onLoaded(fbx, fbx.animations), undefined, onErr);
                } else {
                    getGltfLoader().load(loadUrl, (gltf) => onLoaded(gltf.scene, gltf.animations), undefined, onErr);
                }
            }).catch(onErr); // URL tandatangan gagal → jangan biar muatan scene tergantung
        });
    }

    // Generasi muatan scene: dinaikkan setiap kali viewport dikosongkan. Muatan scene
    // `await` objek SATU-SATU (GLB/gambar/texture async); kalau muatan lain bermula di
    // tengah jalan (cth. klik projek 2 kali, tukar scene semasa scene masih dimuat),
    // rantaian lama terus menambah objek SELEPAS viewport dikosongkan oleh rantaian baharu,
    // jadi objek berganda dgn ID sama. Kes sebenar 2026-12-02: projek Tester ada drone,
    // cutter, kucing & p2.gif masing-masing 2 kali; Step Move pada satu salinan gerakkan
    // salinan LAIN sebab carian sasaran ikut ID pulangkan padanan pertama.
    let sceneLoadGen = 0;

    // SANDBOX PRATONTON (lihat beginPreviewSceneSandbox / endPreviewSceneSandbox):
    // salinan dalam (deep copy) SEMUA data scene projek diambil masa masuk Pratonton, dan
    // viewport dimuat semula drpd salinan tu bila keluar. Apa-apa yg berlaku semasa
    // Pratonton (fizik, Step Move, sorok/papar, warna, tukar scene...) TIDAK BOLEH
    // sampai ke data projek. `previewSandboxActive` kekal true dari saat masuk hingga
    // muat semula selepas keluar SIAP: saveCurrentProject() menolak simpan sepanjang itu.
    let previewHomeSceneId = null;
    let previewCacheBackup = null;
    let previewSandboxActive = false;

    function clearViewportObjects() {
        sceneLoadGen++;
        unloadedObjects = [];
        // Mixer animasi dibersihkan dalam deleteObject() (object-factory.js) — satu laluan
        // utk padam tunggal & tukar babak.
        [...getLoadedModelsList()].forEach(m => deleteObject(m));
        setHoveredModel(null);
        setUndoStack([]);
        setRedoStack([]);
    }

    // Papar satu set data scene (bgColor/camera/objects) ke dalam viewport semasa.
    // TIDAK clear dulu — panggil clearViewportObjects() sebelum ni kalau perlu.
    async function applySceneDataToViewport(sceneData) {
        const renderer = getRenderer();
        const bg = (sceneData && sceneData.bgColor) || '#87ceeb';
        // Semasa sesi AR (passthrough) aktif, scene.background MESTI kekal null
        // supaya kamera dunia sebenar kelihatan — jangan timpa dengan warna latar
        // scene baru (itu akan "tutup" passthrough, tinggal objek je kelihatan).
        // Simpan warna baru tu untuk dipulihkan bila sesi AR tamat nanti.
        if (renderer.xr.isPresenting && getIsARSession()) {
            setSavedSceneBackgroundForAR(new THREE.Color(bg));
        } else {
            getScene().background = new THREE.Color(bg);
        }
        getBgColorPicker().value = bg;
        getChkArAutoPlace().checked = !!(sceneData && sceneData.arAutoPlace);

        const previewCameraMarker = getPreviewCameraMarker();
        const cam = (sceneData && sceneData.camera) || getDefaultSceneData().camera;
        previewCameraMarker.position.fromArray(cam.position);
        previewCameraMarker.rotation.set(cam.rotation[0], cam.rotation[1], cam.rotation[2]);
        previewCameraMarker.userData.interactions = cam.interactions || [];
        getCameraHelper().update();
        applyPlayZoneData(getPlayZoneMarker(), sceneData && sceneData.playZone);

        const gen = sceneLoadGen;
        const seenIds = new Set();
        for (const objData of ((sceneData && sceneData.objects) || [])) {
            // Data yg DAH tersimpan berganda (pepijat di atas): kekalkan yg pertama sahaja.
            // ID mesti unik: snapshot Pratonton, sasaran action & pemilihan semua ikut ID.
            const idKey = objData.id != null ? String(objData.id) : null;
            if (idKey !== null) {
                if (seenIds.has(idKey)) {
                    console.warn('Objek berganda (ID sama) dilangkau semasa muat:', objData.fileName, idKey);
                    continue;
                }
                seenIds.add(idKey);
            }

            let obj = null;
            try {
                if (objData.kind === 'model') {
                    obj = await restoreModelFromUrl(objData);
                } else if (objData.kind === 'image') {
                    obj = await restoreImageFromUrl(objData);
                } else {
                    obj = await restorePrimitiveFromData(objData);
                }
            } catch (err) {
                console.error('Ralat memuat objek:', objData.fileName, err);
                obj = null;
            }
            // Muatan lain dah bermula sementara kita menunggu: buang objek yg baru siap
            // ni & berhenti (rantaian baharu yg akan isi viewport).
            if (gen !== sceneLoadGen) {
                if (obj) deleteObject(obj);
                return false;
            }
            if (!obj) {
                // Kekalkan data — lihat nota unloadedObjects.
                unloadedObjects.push(JSON.parse(JSON.stringify(objData)));
            }
        }
        if (unloadedObjects.length) {
            const names = unloadedObjects.map(o => o.fileName).join(', ');
            console.warn('[Load] Failed to load (kept in project data):', names);
            setSaveStatusText(`⚠️ Failed to load: ${names} — kept in project, refresh to retry`);
        }
        recenterOrbitPivot();
        refreshCutterEditVisuals(getIsPreviewMode());
        return true;
    }

    // Bina semula primitif (box/sphere/cylinder/plane/zone/waypoint/text) daripada
    // objData — dikongsi antara applySceneDataToViewport() (muat scene) DAN
    // duplicateSelectedObject() (duplicate), elak duplikasi logik.
    //
    // Pulangkan PROMISE (bukan mesh terus) — sama macam restoreModelFromUrl/
    // restoreImageFromUrl — supaya applySceneDataToViewport() boleh await ia. SEBAB:
    // texture custom (shapeTextureLoader.load) dimuat secara ASYNC; kalau fungsi ni
    // pulang serta-merta sebelum texture siap muat, applyCutoutEffect() (dipanggil
    // lepas semua objek scene siap dimuat) boleh terus clone material (lihat
    // ensureCutoutMaterials dlm occluder.js) SEBELUM texture sempat terpasang — clone material
    // tu snapshot BEKU, texture yang terpasang LEPAS clone dibuat takkan terpapar pada
    // clone tu langsung, jadi bahagian objek yang kena cutout kekal base color je
    // (texture tak pernah sampai ke situ). Isu ni laporan pengguna: "selepas export,
    // cutter kena objek ada texture, keseluruhan texture terpotong tinggal base color".
    // Jarang nampak di editor sebab ada "jeda" semula jadi (load projek → pengguna
    // tengok-tengok → klik Preview) yang beri masa texture siap muat sebelum
    // applyCutoutEffect() jalan — tapi fail export/view.html terus jalan tanpa jeda tu,
    // jadi race condition ni selalu kena.
    function restorePrimitiveFromData(objData) {
        return new Promise((resolve) => {
            const mesh = addPrimitive(objData.primType, { presetText: objData.textContent, id: objData.id, skipSelect: true });
            if (!mesh) { resolve(null); return; }

            // Nama yg ditukar pengguna (✏️ Rename) — addPrimitive() beri nama LALAI
            // ("🧊 Cube" dll); tanpa baris ni nama asal hilang setiap kali scene dimuat/ditukar
            // dan autosave seterusnya menulis nama lalai tu ke projek.
            if (objData.fileName) mesh.userData.fileName = objData.fileName;

            mesh.position.fromArray(objData.position);
            mesh.rotation.set(objData.rotation[0], objData.rotation[1], objData.rotation[2]);
            mesh.scale.fromArray(objData.scale);
            mesh.userData.initialPosition.fromArray(objData.initialPosition);
            mesh.userData.initialRotation.set(objData.initialRotation[0], objData.initialRotation[1], objData.initialRotation[2]);
            mesh.userData.initialScale.fromArray(objData.initialScale);
            mesh.userData.initialVisibility = objData.initialVisibility;
            mesh.userData.colliderActiveWhenHidden = objData.colliderActiveWhenHidden || false;
            mesh.userData.cameraPassThrough = objData.cameraPassThrough || false;
            mesh.userData.isCutter = objData.isCutter || false;
            mesh.userData.excludeFromCutout = objData.excludeFromCutout || false;
            mesh.userData.interactions = objData.interactions || [];
            mesh.userData.isGrabbable = objData.isGrabbable || false;
            mesh.userData.isSolid = objData.isSolid || false;
            mesh.userData.returnToOriginalOnRelease = objData.returnToOriginalOnRelease || false;
            mesh.userData.bounciness = (typeof objData.bounciness === 'number') ? objData.bounciness : 0.4;
            mesh.userData.colliderTrim = objData.colliderTrim || null;

            const finish = () => {
                if (objData.primType === 'waypoint') rebuildWaypointPath();
                resolve(mesh);
            };

            if (isBasicShapeMesh(mesh)) {
                if (objData.customColor) {
                    mesh.material.color.set(objData.customColor).convertSRGBToLinear();
                    mesh.userData.customColor = objData.customColor;
                }
                if (objData.customTextureUrl) {
                    mesh.userData.customTextureUrl = objData.customTextureUrl;
                    resolveAssetUrl(objData.customTextureUrl).then((loadUrl) => getShapeTextureLoader().load(loadUrl, (tex) => {
                        mesh.material.map = tex;
                        mesh.material.needsUpdate = true;
                        finish();
                    }, undefined, (err) => {
                        console.error('Ralat memuat texture bentuk:', err);
                        finish();
                    }));
                    return;
                }
            }
            finish();
        });
    }

    async function loadProjectIntoEditor(projectId) {
        let myGen = null;
        setIsRestoringProject(true);
        setSaveStatusText('⏳ Loading project...');

        try {
            // Muatan GAGAL (rangkaian lemah/putus, sesi tamat...) MESTI jadi ralat, BUKAN
            // "projek baharu kosong". Kes sebenar 2026-12-14: dulu ralat = null = projek
            // kosong "New project."; sebarang suntingan / klik My Projects lepas tu menulis
            // projek kosong tu ke atas data sebenar (semua scene & objek hilang). Viewport
            // belum disentuh di titik ni — pemanggil (openProjectById) kekalkan skrin projek.
            const row = await loadProjectRow(projectId);
            const data = row ? row.data : null;
            // Versi terkini baru dibaca → konflik lama (jika ada) utk projek ni selesai.
            if (conflictPendingProjectId === projectId) conflictPendingProjectId = null;

            clearViewportObjects();
            myGen = sceneLoadGen;
            const uploadedAudios = getUploadedAudios();
            Object.keys(uploadedAudios).forEach(fn => delete uploadedAudios[fn]);
            updateAudioDropdown();
            renderMediaList();

            let sceneDataCache = {};
            let projectScenesMeta = [];
            setSceneDataCache(sceneDataCache);
            setProjectScenesMeta(projectScenesMeta);
            setActiveSceneId(null);

            if (!data || !Array.isArray(data.scenes) || data.scenes.length === 0) {
                const newId = 'scene_' + (Date.now() + Math.random());
                projectScenesMeta = [{ id: newId, name: 'Scene 1' }];
                setProjectScenesMeta(projectScenesMeta);
                sceneDataCache[newId] = getDefaultSceneData();
                setActiveSceneId(newId);

                if (!(await applySceneDataToViewport(sceneDataCache[newId]))) return;
                renderScenesList();
                renderObjectsList();
                deselectObject();
                setSaveStatusText('New project.');
                return;
            }

            (data.audios || []).forEach(a => {
                uploadedAudios[a.fileName] = a.url;
            });
            // Prefetch signed URL audio — "Play Sound" guna new Audio() segerak dlm handler
            // klik (peekAssetUrl), jadi tandatangan kena dah sedia dlm cache sebelum tu.
            resolveAssetUrls(Object.values(uploadedAudios)).catch(() => {});
            updateAudioDropdown();
            renderMediaList();

            projectScenesMeta = data.scenes.map(s => ({ id: s.id, name: s.name || 'Scene' }));
            setProjectScenesMeta(projectScenesMeta);
            data.scenes.forEach(s => {
                sceneDataCache[s.id] = { bgColor: s.bgColor, arAutoPlace: !!s.arAutoPlace, camera: s.camera, playZone: s.playZone || null, objects: s.objects || [] };
            });

            const resolvedActiveSceneId = (data.activeSceneId && projectScenesMeta.some(s => s.id === data.activeSceneId))
                ? data.activeSceneId
                : projectScenesMeta[0].id;
            setActiveSceneId(resolvedActiveSceneId);

            if (!(await applySceneDataToViewport(sceneDataCache[resolvedActiveSceneId]))) return;

            renderScenesList();
            renderObjectsList();
            deselectObject();
            setSaveStatusText('💾 Project loaded.');
        } finally {
            // Jangan buka semula autosave kalau muatan LAIN yg lebih baru masih berjalan:
            // autosave di tengah muatan akan simpan scene separuh siap.
            if (myGen === null || myGen === sceneLoadGen) setIsRestoringProject(false);
        }
    }

    // Pulangkan true kalau scene benar-benar bertukar & siap dimuat (false kalau tiada
    // perubahan ATAU muatan ni dipintas oleh muatan lain yg lebih baru).
    async function switchToScene(sceneId, { skipSerialize = false } = {}) {
        const activeSceneId = getActiveSceneId();
        const projectScenesMeta = getProjectScenesMeta();
        if (sceneId === activeSceneId) return false;
        if (!projectScenesMeta.some(s => s.id === sceneId)) return false;

        let myGen = null, done = false;
        // Dibaca SEBELUM setIsRestoringProject(true) di bawah: adakah scene semasa MASIH
        // dimuat (klik scene lain sebelum muatan siap)?
        const midLoad = getIsRestoringProject();
        setIsRestoringProject(true);
        setSaveStatusText('⏳ Loading scene...');
        try {
            const sceneDataCache = getSceneDataCache();
            // Semasa Pratonton, viewport = keadaan UJIAN (objek dah dianjak/jatuh/disorok).
            // JANGAN tulis ke cache: ia akan jadi data scene sebenar & di-autosave selepas
            // keluar Pratonton (objek "hilang"/beralih). Scene yg diedit dah disimpan ke
            // cache oleh beginPreviewSceneSandbox() masa masuk Pratonton.
            // Semasa scene MASIH DIMUAT (midLoad), viewport cuma separuh siap — JANGAN tulis
            // ke cache juga; cache dah ada data penuh scene tu. Kes sebenar 2026-12-14: di
            // komputer baharu (GLB belum di-cache, muatan lambat) pengguna tukar scene
            // sebelum siap → objek yg belum dimuat terpadam drpd projek selepas autosave.
            if (activeSceneId && !skipSerialize && !getIsPreviewMode() && !midLoad) {
                sceneDataCache[activeSceneId] = serializeSceneObjectsCameraColor();
            }

            clearViewportObjects();
            myGen = sceneLoadGen;
            deselectObject();

            setActiveSceneId(sceneId);
            const target = sceneDataCache[sceneId] || getDefaultSceneData();
            if (!(await applySceneDataToViewport(target))) return false;

            renderScenesList();
            renderObjectsList();
            // Jangan timpa amaran "Failed to load" drpd applySceneDataToViewport().
            if (unloadedObjects.length === 0) setSaveStatusText('💾 Scene loaded.');
            done = true;
        } finally {
            if (myGen === null || myGen === sceneLoadGen) setIsRestoringProject(false);
        }
        if (done) scheduleAutoSave();
        return done;
    }

    // Dipanggil SEKALI masa masuk Pratonton (sebelum apa-apa tukar scene/simulasi):
    // simpan keadaan editor scene semasa ke cache & ingat scene tu.
    function beginPreviewSceneSandbox() {
        const id = getActiveSceneId();
        const cache = getSceneDataCache();
        // Scene masih dimuat (cth. sesi VR/AR dimulakan sebelum muatan siap): viewport
        // separuh siap — kekalkan data penuh dlm cache (lihat nota midLoad di switchToScene).
        if (id && !getIsRestoringProject()) cache[id] = serializeSceneObjectsCameraColor();
        previewHomeSceneId = id;
        previewCacheBackup = JSON.parse(JSON.stringify(cache));
        previewSandboxActive = true;
    }

    // Dipanggil masa keluar Pratonton: pulihkan SEMUA data scene drpd salinan masa masuk,
    // kosongkan viewport & muat semula scene yg diedit tadi drpd salinan tu, jadi editor
    // kembali TEPAT ke keadaan sebelum Pratonton.
    async function endPreviewSceneSandbox() {
        if (!previewCacheBackup) { previewSandboxActive = false; return false; }
        const home = previewHomeSceneId;
        const backup = previewCacheBackup;
        previewHomeSceneId = null;
        previewCacheBackup = null;

        // Ganti isi objek cache yg SAMA (index.html & modul lain pegang rujukan ke dia).
        const cache = getSceneDataCache();
        Object.keys(cache).forEach(k => delete cache[k]);
        Object.assign(cache, backup);

        let myGen = null, ok = false;
        setIsRestoringProject(true);
        try {
            clearViewportObjects();
            myGen = sceneLoadGen;
            deselectObject();
            const sceneId = (home && cache[home]) ? home : getActiveSceneId();
            setActiveSceneId(sceneId);
            ok = await applySceneDataToViewport(cache[sceneId] || getDefaultSceneData());
            if (ok) {
                renderScenesList();
                renderObjectsList();
                // Objek yg GAGAL dimuat semula (cth. rangkaian) tiada dlm viewport: jangan
                // autosave, kalau tidak objek tu terpadam drpd projek.
                const expected = new Set(((cache[sceneId] && cache[sceneId].objects) || []).map(o => String(o.id))).size;
                if (getLoadedModelsList().length < expected) {
                    ok = false;
                    console.warn('[Sandbox] Some objects failed to reload; autosave skipped to protect project data.');
                    setSaveStatusText('⚠️ Some objects failed to reload: refresh the page (not saved).');
                }
            }
        } finally {
            if (myGen === null || myGen === sceneLoadGen) {
                setIsRestoringProject(false);
                previewSandboxActive = false;
            }
        }
        // Simpan suntingan editor yg mungkin belum sempat disimpan sebelum Pratonton
        // (autosave yg tertangguh disekat semasa Pratonton).
        if (ok) scheduleAutoSave();
        return ok;
    }

    // Tukar scene dicetus oleh tindakan interaksi (onClick/onHover) semasa Pratonton/VR/AR
    // sedang aktif — bukan dari klik senarai scene dalam editor. Selepas scene bertukar,
    // letak semula visibility awal & kamera ikut Kedudukan Awal Kamera scene baru tu
    // (macam "portal"/teleport ke scene lain).
    async function changeSceneDuringInteraction(targetSceneId) {
        const activeSceneId = getActiveSceneId();
        if (!targetSceneId || targetSceneId === activeSceneId) return;
        if (!getProjectScenesMeta().some(s => s.id === targetSceneId)) return;

        if (!(await switchToScene(targetSceneId))) return;

        if (getIsPreviewMode()) {
            if (getIsARSession()) {
                // ANCHOR: guna kedudukan/orientasi penjangkaran YANG SAMA dari
                // penempatan scene pertama untuk SEMUA scene lain dalam sesi AR
                // ni — pengguna tak perlu tap-to-place berulang kali setiap kali
                // tukar scene (lokasi fizikal pengguna di dunia sebenar tak
                // berubah hanya sebab kandungan/scene bertukar).
                getLoadedModelsList().forEach(m => {
                    m.visible = (m.userData.primType === 'zone') ? false : (m.userData.initialVisibility !== false);
                });
                buildPhysicsWorldFromScene();
                fireSceneStartTriggers();
            } else {
                applyPreviewVisibilityAndCamera();
            }
        }
    }

    function addNewScene() {
        const projectScenesMeta = getProjectScenesMeta();
        const name = prompt('New Scene Name:', 'Scene ' + (projectScenesMeta.length + 1));
        if (!name) return;

        const newId = 'scene_' + (Date.now() + Math.random());
        projectScenesMeta.push({ id: newId, name: name });
        getSceneDataCache()[newId] = getDefaultSceneData();
        switchToScene(newId);
    }

    function renameScene(sceneId) {
        const meta = getProjectScenesMeta().find(s => s.id === sceneId);
        if (!meta) return;

        const newName = prompt('New name for this scene:', meta.name);
        if (!newName) return;

        meta.name = newName;
        renderScenesList();
        scheduleAutoSave();
    }

    function deleteSceneUI(sceneId) {
        let projectScenesMeta = getProjectScenesMeta();
        if (projectScenesMeta.length <= 1) {
            alert('Cannot delete — the project must have at least one scene.');
            return;
        }
        const meta = projectScenesMeta.find(s => s.id === sceneId);
        if (!meta) return;

        if (!confirm(`Delete scene "${meta.name}"?\n\nAll objects & actions in this scene will be lost. This action cannot be undone.`)) return;

        const wasActive = sceneId === getActiveSceneId();
        projectScenesMeta = projectScenesMeta.filter(s => s.id !== sceneId);
        setProjectScenesMeta(projectScenesMeta);
        delete getSceneDataCache()[sceneId];

        if (wasActive) {
            setActiveSceneId(null);
            switchToScene(projectScenesMeta[0].id);
        } else {
            renderScenesList();
            scheduleAutoSave();
        }
    }

    function reorderScene(draggedId, targetId) {
        const projectScenesMeta = getProjectScenesMeta();
        const fromIndex = projectScenesMeta.findIndex(s => s.id === draggedId);
        const toIndex = projectScenesMeta.findIndex(s => s.id === targetId);
        if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return;

        const [moved] = projectScenesMeta.splice(fromIndex, 1);
        projectScenesMeta.splice(toIndex, 0, moved);

        renderScenesList();
        scheduleAutoSave();
    }

    let draggedSceneId = null;

    function renderScenesList() {
        const activeSceneId = getActiveSceneId();
        const projectScenesMeta = getProjectScenesMeta();
        const list = document.getElementById('scenes-list');
        list.innerHTML = '';

        if (projectScenesMeta.length === 0) {
            list.innerHTML = '<li class="hierarchy-empty-msg">No scenes yet</li>';
            return;
        }

        projectScenesMeta.forEach((meta, index) => {
            const li = document.createElement('li');
            li.className = 'hierarchy-item scene-drag-item' + (meta.id === activeSceneId ? ' selected' : '');
            li.draggable = true;

            const firstBadge = index === 0 ? ' <span class="hint-text" style="color:#ffcc00;">(Default)</span>' : '';

            li.innerHTML = `
                <span class="media-title-text">⠿ 🎬 ${escapeHtml(meta.name)}${firstBadge}</span>
                <div class="hierarchy-item-actions">
                    <button class="btn-vis-obj" title="Rename Scene">✏️</button>
                    <button class="btn-delete-obj" title="Delete This Scene">✕</button>
                </div>
            `;

            li.addEventListener('click', () => switchToScene(meta.id));

            li.addEventListener('dragstart', (e) => {
                draggedSceneId = meta.id;
                li.classList.add('dragging');
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', meta.id);
            });

            li.addEventListener('dragend', () => {
                draggedSceneId = null;
                document.querySelectorAll('#scenes-list .hierarchy-item').forEach(el => {
                    el.classList.remove('dragging', 'drag-over');
                });
            });

            li.addEventListener('dragover', (e) => {
                if (!draggedSceneId || draggedSceneId === meta.id) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                li.classList.add('drag-over');
            });

            li.addEventListener('dragleave', () => {
                li.classList.remove('drag-over');
            });

            li.addEventListener('drop', (e) => {
                e.preventDefault();
                li.classList.remove('drag-over');
                if (!draggedSceneId || draggedSceneId === meta.id) return;
                reorderScene(draggedSceneId, meta.id);
            });

            const btnRename = li.querySelector('.btn-vis-obj');
            btnRename.addEventListener('click', (e) => {
                e.stopPropagation();
                renameScene(meta.id);
            });

            const btnDel = li.querySelector('.btn-delete-obj');
            btnDel.addEventListener('click', (e) => {
                e.stopPropagation();
                deleteSceneUI(meta.id);
            });

            list.appendChild(li);
        });
    }

    return {
        getDefaultSceneData, serializeSceneObjectsCameraColor, serializeSceneForSave, saveCurrentProject,
        setupAnimationMixerFor, restoreModelFromUrl, clearViewportObjects, applySceneDataToViewport,
        getUnloadedObjects,
        restorePrimitiveFromData, loadProjectIntoEditor, switchToScene, changeSceneDuringInteraction,
        beginPreviewSceneSandbox, endPreviewSceneSandbox,
        addNewScene, renameScene, deleteSceneUI, reorderScene, renderScenesList
    };
}
