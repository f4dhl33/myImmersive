// Cipta/padam/duplicate objek (primitif, imej 2D, teks) — diekstrak dari index.html.
import { findSpawnPoint, placeObjectAtSpawn, faceCameraYaw } from '../core/spawn-point.js';
// restoreModelFromUrl/restorePrimitiveFromData (model GLB/FBX & primitif projek tersimpan)
// dihantar sebagai callback — belum/tak diekstrak ke modul berasingan, kekal index.html.
import { fixModelMaterialLighting as fixModelMaterialLightingShared } from '../core/model-utils.js';
import { resolveAssetUrl } from '../services/asset-url.js';

export function createObjectFactory({
    THREE, contentRoot, getLoadedModelsList,
    getCurrentUser, getActiveProjectId, uploadAssetToStorage,
    getSelectedModel, getPreviewCameraMarker, getIsPreviewMode,
    deselectObject, selectObject, renderObjectsList,
    recenterOrbitPivot, rebuildWaypointPath, refreshCutterEditVisuals,
    scheduleAutoSave, setSaveStatusText,
    restoreModelFromUrl, restorePrimitiveFromData, getMainCamera, getActiveSceneId
}) {
    // Objek BAHARU (bukan dimuat semula dari projek): letak di tengah pandangan kamera
    // editor semasa — lihat js/core/spawn-point.js.
    function spawnInView(mesh, { faceCamera = false, flat = false } = {}) {
        const camera = getMainCamera && getMainCamera();
        if (!camera) return;
        const spawn = findSpawnPoint(THREE, camera, getLoadedModelsList());
        if (faceCamera) {
            mesh.position.copy(contentRoot.worldToLocal(spawn.point.clone()));
            faceCameraYaw(mesh, camera, contentRoot);
        }
        placeObjectAtSpawn(THREE, mesh, flat ? { ...spawn, kind: 'floor' } : spawn, contentRoot);
        if (flat) mesh.position.y += 0.02;
    }

    function addPrimitive(type, options) {
        options = options || {};
        const loadedModelsList = getLoadedModelsList();
        let geometry, material, mesh, nameStr;
        let isText = false;
        let fullUserText = null;

        material = new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.4, metalness: 0.2, side: THREE.DoubleSide, envMapIntensity: 0.5 }); // lihat nota PENCAHAYAAN DITALA (index.html)

        if (type === 'box') {
            geometry = new THREE.BoxGeometry(1, 1, 1);
            nameStr = 'Cube';
        } else if (type === 'sphere') {
            geometry = new THREE.SphereGeometry(0.6, 32, 32);
            nameStr = 'Sphere';
        } else if (type === 'cylinder') {
            geometry = new THREE.CylinderGeometry(0.5, 0.5, 1.2, 32);
            nameStr = 'Cylinder';
        } else if (type === 'plane') {
            geometry = new THREE.PlaneGeometry(2, 2);
            nameStr = 'Plane';
        } else if (type === 'zone') {
            geometry = new THREE.BoxGeometry(0.4, 0.4, 0.4);
            material = new THREE.MeshBasicMaterial({ color: 0x61ff33, wireframe: true, transparent: true, opacity: 0.8 });
            nameStr = 'Target Zone';
        } else if (type === 'waypoint') {
            geometry = new THREE.CircleGeometry(0.15, 24);
            material = new THREE.MeshBasicMaterial({ color: 0x2196f3, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
            nameStr = 'Waypoint';
        } else if (type === 'text') {
            const userText = options.presetText !== undefined ? options.presetText : prompt("Please type the text to display:", "Info Text");
            if (!userText) return null;

            isText = true;
            fullUserText = userText;
            nameStr = userText.length > 15 ? userText.substring(0, 15) + '...' : userText;

            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            canvas.width = 1024;
            canvas.height = 256;

            ctx.fillStyle = 'rgba(20, 20, 20, 0.8)';
            ctx.roundRect ? ctx.roundRect(0, 0, canvas.width, canvas.height, 30) : ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.fill();

            ctx.strokeStyle = '#007acc';
            ctx.lineWidth = 15;
            ctx.strokeRect(0, 0, canvas.width, canvas.height);

            ctx.font = 'bold 80px "Segoe UI", sans-serif';
            ctx.fillStyle = 'white';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(userText, canvas.width / 2, canvas.height / 2);

            const texture = new THREE.CanvasTexture(canvas);
            material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide });
            geometry = new THREE.PlaneGeometry(4, 1);
        }

        mesh = new THREE.Mesh(geometry, material);
        const offsetCount = loadedModelsList.length;
        mesh.position.set((offsetCount % 3) - 1, isText ? 1.5 : 0.5, (offsetCount % 2) - 0.5);

        if (type === 'waypoint') {
            mesh.rotation.x = -Math.PI / 2;
            mesh.position.y = 0.02;
        }
        if (!options.skipSelect) spawnInView(mesh, { faceCamera: isText, flat: type === 'waypoint' });

        mesh.userData = {
            id: options.id || (Date.now() + Math.random()),
            fileName: (isText ? '🔤 Text: ' : type === 'zone' ? '🎯 ' : type === 'waypoint' ? '📍 ' : '🧊 ') + nameStr,
            kind: 'primitive',
            primType: type,
            textContent: fullUserText,
            initialPosition: new THREE.Vector3().copy(mesh.position),
            initialRotation: new THREE.Euler().copy(mesh.rotation),
            initialScale: new THREE.Vector3().copy(mesh.scale),
            initialVisibility: type !== 'zone',
            colliderActiveWhenHidden: false,
            isCutter: false,
            excludeFromCutout: false,
            interactions: [],
            isGrabbable: false,
            isSolid: false,
            returnToOriginalOnRelease: false,
            bounciness: 0.4,
            colliderTrim: null,
            customColor: null,
            customTextureUrl: null,
            isRotating: false,
            mixer: null,
            animAction: null,
            animState: 'stopped',
            stepStateToggle: false
        };

        contentRoot.add(mesh);
        loadedModelsList.push(mesh);

        if (type === 'waypoint') rebuildWaypointPath();

        // Tiada recenterOrbitPivot() di sini: objek baharu dah di tengah pandangan, dan
        // pivot "pusat semua objek" akan lompatkan pandangan dlm environment besar.
        if (!options.skipSelect) {
            renderObjectsList();
            selectObject(mesh);
        }

        scheduleAutoSave();
        return mesh;
    }

    // GAMBAR 2D (satah bertekstur dari fail imej dimuat naik)
    function buildImagePlaneMesh(url, fileName, fileExt, options) {
        options = options || {};
        return new Promise((resolve) => {
            const loader = new THREE.TextureLoader();

            // `url` = pengecam yg disimpan (sourceUrl di bawah KEKAL pengecam, bukan signed URL
            // yg luput) — bucket privat, muat lalu signed URL sahaja.
            resolveAssetUrl(url).then((loadUrl) => loader.load(loadUrl, (texture) => {
                // Upload baharu yg siap selepas scene/projek ditukar (lihat addImagePlane).
                if (options.isStillValid && !options.isStillValid()) {
                    texture.dispose();
                    resolve(null);
                    return;
                }
                texture.encoding = THREE.sRGBEncoding;

                const imgW = texture.image ? texture.image.width : 0;
                const imgH = texture.image ? texture.image.height : 0;
                const aspect = (imgW && imgH) ? (imgW / imgH) : 1;
                const height = 2;
                const width = height * aspect;

                const geometry = new THREE.PlaneGeometry(width, height);
                const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide });
                const mesh = new THREE.Mesh(geometry, material);

                const loadedModelsList = getLoadedModelsList();
                const offsetCount = loadedModelsList.length;
                mesh.position.set((offsetCount % 3) - 1, height / 2, (offsetCount % 2) - 0.5);
                if (!options.skipSelect) spawnInView(mesh, { faceCamera: true });

                mesh.userData = {
                    id: options.id || (Date.now() + Math.random()),
                    fileName: fileName,
                    kind: 'image',
                    sourceUrl: url,
                    fileExt: fileExt,
                    initialPosition: new THREE.Vector3().copy(mesh.position),
                    initialRotation: new THREE.Euler().copy(mesh.rotation),
                    initialScale: new THREE.Vector3().copy(mesh.scale),
                    initialVisibility: true,
                    colliderActiveWhenHidden: false,
                    isCutter: false,
                    excludeFromCutout: false,
                    interactions: [],
                    isGrabbable: false,
                    isSolid: false,
                    returnToOriginalOnRelease: false,
                    bounciness: 0.4,
                    colliderTrim: null,
                    isRotating: false,
                    mixer: null,
                    animAction: null,
                    animState: 'stopped',
                    stepStateToggle: false
                };

                contentRoot.add(mesh);
                loadedModelsList.push(mesh);

                if (!options.skipSelect) {
                    renderObjectsList();
                    selectObject(mesh);
                }

                scheduleAutoSave();
                resolve(mesh);
            }, undefined, (err) => {
                console.error('Ralat memuat gambar:', err);
                resolve(null);
            }));
        });
    }

    // Upload gambar BAHARU ke Supabase Storage dahulu, kemudian papar.
    async function addImagePlane(file, options) {
        // Sama spt upload model (index.html): kalau scene/projek bertukar atau Pratonton
        // dimasuki sebelum gambar siap, jangan tambah ke tempat yg salah.
        const projectId = getActiveProjectId();
        const sceneId = getActiveSceneId ? getActiveSceneId() : null;
        const isStillValid = () => getActiveProjectId() === projectId
            && (!getActiveSceneId || getActiveSceneId() === sceneId)
            && !getIsPreviewMode();
        const url = await uploadAssetToStorage(getCurrentUser().id, file, projectId);
        const fileExt = (file.name.split('.').pop() || 'png').toLowerCase();
        const mesh = await buildImagePlaneMesh(url, '🖼️ ' + file.name, fileExt, { ...(options || {}), isStillValid });
        if (!mesh && !isStillValid()) {
            throw new Error(`"${file.name}" finished loading after you switched scene/project or entered Preview, so it was not added. Please upload it again.`);
        }
        return mesh;
    }

    // Muat semula gambar SEDIA ADA terus dari URL Storage (tiada upload semula).
    function restoreImageFromUrl(objData) {
        if (!objData.fileUrl) return Promise.resolve(null);

        return buildImagePlaneMesh(objData.fileUrl, objData.fileName, objData.fileExt, { id: objData.id, skipSelect: true }).then(mesh => {
            if (mesh) {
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
            }
            return mesh;
        });
    }

    function deleteObject(model) {
        const previewCameraMarker = getPreviewCameraMarker();
        if (model === previewCameraMarker) {
            alert("The Main Camera cannot be deleted!");
            return;
        }
        if (model.userData && model.userData.isPlayZone) {
            alert("The Play Zone cannot be deleted — untick 'On' to turn it off.");
            return;
        }

        const wasWaypoint = model.userData.primType === 'waypoint';

        if (getSelectedModel() === model) {
            deselectObject();
        }
        contentRoot.remove(model);

        // Henti & nyahcache AnimationMixer — tanpa ni mixer terus hidup memegang seluruh
        // graf mesh/skeleton model yg dah dibuang (bocor memori setiap padam/tukar babak).
        if (model.userData.mixer) {
            model.userData.mixer.stopAllAction();
            model.userData.mixer.uncacheRoot(model);
        }

        model.traverse((child) => {
            if (child.isMesh) {
                if (child.geometry) child.geometry.dispose();
                const materials = Array.isArray(child.material) ? child.material : [child.material];
                materials.forEach(mat => {
                    if (!mat) return;
                    if (mat.map) mat.map.dispose();
                    mat.dispose();
                });
            }
        });

        const loadedModelsList = getLoadedModelsList();
        const index = loadedModelsList.indexOf(model);
        if (index > -1) {
            loadedModelsList.splice(index, 1);
        }
        if (wasWaypoint) rebuildWaypointPath();
        renderObjectsList();
        recenterOrbitPivot();
        scheduleAutoSave();
    }

    // ---------------------------------------------------------------
    // DUPLICATE OBJEK — serialize objek dipilih ke format objData yang SAMA dengan
    // simpan/muat projek, lepas tu bina semula terus guna fungsi sedia ada
    // (restoreModelFromUrl/restoreImageFromUrl/restorePrimitiveFromData) dengan ID
    // baharu & kedudukan diselar sedikit, supaya salinan konsisten dengan cara projek
    // sebenar dimuat (tak perlu tulis logik berasingan).
    // ---------------------------------------------------------------
    function serializeOneObjectForCopy(m) {
        const ud = m.userData;
        return {
            fileName: ud.fileName,
            kind: ud.kind || 'model',
            primType: ud.primType || null,
            textContent: ud.textContent !== undefined ? ud.textContent : null,
            fileUrl: (ud.kind === 'model' || ud.kind === 'image') ? (ud.sourceUrl || null) : null,
            fileExt: ud.fileExt || null,
            position: m.position.toArray(),
            rotation: [m.rotation.x, m.rotation.y, m.rotation.z],
            scale: m.scale.toArray(),
            initialVisibility: ud.initialVisibility,
            colliderActiveWhenHidden: ud.colliderActiveWhenHidden || false,
            cameraPassThrough: ud.cameraPassThrough || false,
            isCutter: ud.isCutter || false,
            excludeFromCutout: ud.excludeFromCutout || false,
            interactions: JSON.parse(JSON.stringify(ud.interactions || [])),
            isGrabbable: ud.isGrabbable || false,
            isSolid: ud.isSolid || false,
            returnToOriginalOnRelease: ud.returnToOriginalOnRelease || false,
            bounciness: (typeof ud.bounciness === 'number') ? ud.bounciness : 0.4,
            colliderTrim: ud.colliderTrim ? JSON.parse(JSON.stringify(ud.colliderTrim)) : null,
            colliderParts: Array.isArray(ud.colliderParts) ? ud.colliderParts.slice() : null,
            customColor: ud.customColor || null,
            customTextureUrl: ud.customTextureUrl || null
        };
    }

    async function duplicateSelectedObject() {
        const isPreviewMode = getIsPreviewMode();
        const selectedModel = getSelectedModel();
        const previewCameraMarker = getPreviewCameraMarker();
        if (isPreviewMode) return;
        if (!selectedModel || selectedModel === previewCameraMarker || selectedModel.userData.isPlayZone) {
            alert('Please select an object first (the Main Camera and Play Zone cannot be duplicated).');
            return;
        }

        const objData = serializeOneObjectForCopy(selectedModel);
        objData.id = Date.now() + Math.random();
        // Anjak sedikit (bukan bertindih terus di atas asal) supaya nampak terus ada 2 objek.
        objData.position = [objData.position[0] + 0.4, objData.position[1], objData.position[2] + 0.4];
        objData.initialPosition = objData.position.slice();
        objData.initialRotation = objData.rotation.slice();
        objData.initialScale = objData.scale.slice();
        // targetObjectIds dalam interactions kekal menunjuk ke objek LAIN yang disasarkan
        // (contoh: "onClick, hide object X") — objek itu tak berubah, jadi tak perlu diselaraskan.
        // Cuma beri id baharu pada setiap interaction entry itu sendiri.
        const idMap = new Map();
        objData.interactions = (objData.interactions || []).map(act => {
            const newId = Date.now() + Math.random();
            idMap.set(String(act.id), newId);
            return { ...act, id: newId };
        });
        // "Enable / Disable Actions" yg menyasar action objek INI sendiri → tunjuk ke salinan
        // baharu (action objek lain kekal spt asal).
        objData.interactions.forEach(act => {
            if (Array.isArray(act.targetActionIds)) {
                act.targetActionIds = act.targetActionIds.map(id => idMap.has(String(id)) ? idMap.get(String(id)) : id);
            }
        });

        let newMesh = null;
        if (objData.kind === 'model') {
            newMesh = await restoreModelFromUrl(objData);
        } else if (objData.kind === 'image') {
            newMesh = await restoreImageFromUrl(objData);
        } else {
            newMesh = await restorePrimitiveFromData(objData);
        }

        if (newMesh) {
            renderObjectsList();
            selectObject(newMesh);
            recenterOrbitPivot();
            refreshCutterEditVisuals(isPreviewMode);
            scheduleAutoSave();
            setSaveStatusText('📄 Duplicated "' + (newMesh.userData.fileName || 'object') + '"');
        }
    }

    // Dikongsi dgn view.html — lihat js/core/model-utils.js.
    function fixModelMaterialLighting(root) {
        return fixModelMaterialLightingShared(THREE, root);
    }

    return {
        addPrimitive, buildImagePlaneMesh, addImagePlane, restoreImageFromUrl,
        deleteObject, serializeOneObjectForCopy, duplicateSelectedObject, fixModelMaterialLighting
    };
}
