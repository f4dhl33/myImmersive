// Senarai hierarki (objek 3D + media audio) dalam panel kiri — diekstrak dari index.html.
// Banyak getter/setter/callback sebab senarai ni "live" terhadap hampir semua state app
// (selectedModel, loadedModelsList, uploadedAudios, hideCameraHelperPref, activeAudioElement)
// dan setiap baris ada butang yang panggil balik ke sistem lain (selectObject, deleteObject,
// scheduleAutoSave, updateAudioDropdown) — index.html kekal punca kebenaran utk semua tu.
import { peekAssetUrl } from '../services/asset-url.js';
import { escapeHtml } from '../core/html-escape.js';

export function createHierarchy({
    getSelectedModel, getPreviewCameraMarker, getLoadedModelsList, getUploadedAudios,
    getHideCameraHelperPref, setHideCameraHelperPref, getIsPreviewMode, getCameraHelper,
    getPlayZoneMarker, getHidePlayZonePref, setHidePlayZonePref, onTogglePlayZone,
    getUnloadedObjects,
    getActiveAudioElement, setActiveAudioElement,
    selectObject, deleteObject, scheduleAutoSave, updateAudioDropdown
}) {
    function renderObjectsList() {
        const selectedModel = getSelectedModel();
        const previewCameraMarker = getPreviewCameraMarker();
        const loadedModelsList = getLoadedModelsList();

        const tree = document.getElementById('hierarchy-tree-objects');
        tree.innerHTML = "";

        const liCam = document.createElement('li');
        liCam.className = `hierarchy-item camera-item ${selectedModel === previewCameraMarker ? 'selected' : ''}`;
        liCam.dataset.id = previewCameraMarker.userData.id;
        liCam.innerHTML = `
            <span>${escapeHtml(previewCameraMarker.userData.fileName)}</span>
            <label class="camera-row-toggle" title="Hide the camera frustum helper (yellow/white lines in the 3D viewport) while editing — doesn't affect the camera object itself.">
                <input type="checkbox" id="chk-hide-camera-row">📷
            </label>
        `;
        liCam.addEventListener('click', (e) => {
            e.stopPropagation();
            selectObject(previewCameraMarker);
        });

        const chkHideCameraHelper = liCam.querySelector('#chk-hide-camera-row');
        chkHideCameraHelper.checked = getHideCameraHelperPref();
        chkHideCameraHelper.addEventListener('click', (e) => e.stopPropagation());
        chkHideCameraHelper.addEventListener('change', () => {
            setHideCameraHelperPref(chkHideCameraHelper.checked);
            localStorage.setItem('hideCameraHelperInViewport', chkHideCameraHelper.checked ? '1' : '0');
            if (!getIsPreviewMode()) getCameraHelper().visible = !chkHideCameraHelper.checked;
        });

        tree.appendChild(liCam);

        // PLAY ZONE — kotak sempadan kamera per-scene (lihat js/core/play-zone.js).
        // "On" = aktif semasa main (disimpan dlm projek); 👁 = sorok wireframe dlm editor sahaja.
        const pz = getPlayZoneMarker && getPlayZoneMarker();
        if (pz) {
            const liPz = document.createElement('li');
            liPz.className = `hierarchy-item camera-item ${selectedModel === pz ? 'selected' : ''}`;
            liPz.style.cssText = 'background:#3a2600; border-color:#ff9800; color:#ffb74d;';
            liPz.dataset.id = pz.userData.id;
            liPz.innerHTML = `
                <span>${escapeHtml(pz.userData.fileName)}</span>
                <span style="display:flex; gap:2px;">
                    <label class="camera-row-toggle" style="color:#ffb74d;" title="ON = the camera cannot leave this box during Preview / viewer / VR (VR fades to black outside). Not used in AR.">
                        <input type="checkbox" class="chk-pz-enabled">On
                    </label>
                    <label class="camera-row-toggle" style="color:#ffb74d;" title="Hide the Play Zone wireframe in the editor viewport (editing only — doesn't turn the zone off).">
                        <input type="checkbox" class="chk-pz-hide">🙈
                    </label>
                </span>
            `;
            liPz.addEventListener('click', (e) => {
                e.stopPropagation();
                selectObject(pz);
            });
            const chkOn = liPz.querySelector('.chk-pz-enabled');
            chkOn.checked = !!pz.userData.enabled;
            chkOn.addEventListener('click', (e) => e.stopPropagation());
            chkOn.addEventListener('change', () => onTogglePlayZone(chkOn.checked));
            const chkHide = liPz.querySelector('.chk-pz-hide');
            chkHide.checked = getHidePlayZonePref();
            chkHide.addEventListener('click', (e) => e.stopPropagation());
            chkHide.addEventListener('change', () => {
                setHidePlayZonePref(chkHide.checked);
                localStorage.setItem('hidePlayZoneInViewport', chkHide.checked ? '1' : '0');
            });
            tree.appendChild(liPz);
        }

        // Objek yg GAGAL dimuat — tak boleh dipilih, tapi datanya kekal dlm projek.
        ((getUnloadedObjects && getUnloadedObjects()) || []).forEach(o => {
            const li = document.createElement('li');
            li.className = 'hierarchy-item';
            li.style.cssText = 'opacity:0.75; color:#ff8a80; cursor:default;';
            li.title = 'This object failed to load (network / large file). It is NOT deleted — its data stays in the project. Refresh the page to retry.';
            li.innerHTML = `<span class="media-title-text">⚠️ ${escapeHtml(o.fileName || 'Object')} (failed to load)</span>`;
            tree.appendChild(li);
        });

        if (loadedModelsList.length === 0) return;

        loadedModelsList.forEach((model) => {
            const li = document.createElement('li');
            li.className = `hierarchy-item ${selectedModel === model ? 'selected' : ''}`;
            li.dataset.id = model.userData.id;

            // Nota: togol "visible/hidden initial" (👁️) sengaja dibuang dari sini — dah
            // ada dalam panel kanan (Physics Settings → Visibility), tak perlu duplikat.
            li.innerHTML = `
                <span class="media-title-text">${escapeHtml(model.userData.fileName)} ${model.userData.mixer ? '🎬' : ''}</span>
                <div class="hierarchy-item-actions">
                    <button class="btn-rename-obj" title="Rename Object">✏️</button>
                    <button class="btn-delete-obj" title="Delete This Model">✕</button>
                </div>
            `;

            li.addEventListener('click', (e) => {
                e.stopPropagation();
                selectObject(model);
            });

            const btnRename = li.querySelector('.btn-rename-obj');
            btnRename.addEventListener('click', (e) => {
                e.stopPropagation();
                const newName = prompt('New name for this object:', model.userData.fileName);
                if (!newName || newName.trim() === '') return;
                model.userData.fileName = newName.trim();
                if (getSelectedModel() === model) {
                    document.getElementById('selected-object-name').textContent = model.userData.fileName;
                }
                renderObjectsList();
                scheduleAutoSave();
            });

            const btnDel = li.querySelector('.btn-delete-obj');
            btnDel.addEventListener('click', (e) => {
                e.stopPropagation();
                const objLabel = model.userData.fileName || 'this object';
                if (!confirm(`Delete "${objLabel}"?\n\nThis action cannot be undone.`)) return;
                deleteObject(model);
            });

            tree.appendChild(li);
        });
    }

    function renderMediaList() {
        const uploadedAudios = getUploadedAudios();
        const tree = document.getElementById('hierarchy-tree-media');
        tree.innerHTML = "";

        const keys = Object.keys(uploadedAudios);
        if (keys.length === 0) {
            tree.innerHTML = `<li class="hierarchy-empty-msg">No media files imported</li>`;
            return;
        }

        keys.forEach((fileName) => {
            const li = document.createElement('li');
            li.className = 'hierarchy-item';

            li.innerHTML = `
                <span class="media-title-text">🎵 ${escapeHtml(fileName)}</span>
                <div class="hierarchy-item-actions">
                    <button class="btn-play-audio" title="Test This Sound">▶</button>
                    <button class="btn-delete-obj" title="Delete This Audio">✕</button>
                </div>
            `;

            const btnPlay = li.querySelector('.btn-play-audio');
            btnPlay.addEventListener('click', (e) => {
                e.stopPropagation();
                const activeAudioElement = getActiveAudioElement();
                if (activeAudioElement) {
                    activeAudioElement.pause();
                }
                setActiveAudioElement(new Audio(peekAssetUrl(uploadedAudios[fileName])));
                getActiveAudioElement().play();
            });

            const btnDel = li.querySelector('.btn-delete-obj');
            btnDel.addEventListener('click', (e) => {
                e.stopPropagation();
                if (!confirm(`Delete audio file "${fileName}"?\n\nThis action cannot be undone. Any "Play Audio" action using this file will fail.`)) return;
                delete uploadedAudios[fileName];
                updateAudioDropdown();
                renderMediaList();
                scheduleAutoSave();
            });

            tree.appendChild(li);
        });
    }

    function updateHierarchyUISelection() {
        const selectedModel = getSelectedModel();
        const items = document.querySelectorAll('#hierarchy-tree-objects .hierarchy-item');
        items.forEach(item => {
            if (selectedModel && item.dataset.id == selectedModel.userData.id) {
                item.classList.add('selected');
            } else {
                item.classList.remove('selected');
            }
        });
    }

    return { renderObjectsList, renderMediaList, updateHierarchyUISelection };
}
