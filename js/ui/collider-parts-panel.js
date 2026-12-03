// Panel "🧩 Collider Parts" dlm Collider Shape (inspector): senarai bahagian (mesh) model
// GLB/FBX yg dipilih, dgn checkbox utk pilih bahagian mana yg membina kotak collider.
// Data: userData.colliderParts (lihat js/physics/collider-parts.js). Hover baris →
// kotak kuning di sekeliling bahagian tu dlm viewport.
import { listModelParts } from '../physics/collider-parts.js';

export function createColliderPartsPanel({ THREE, scene, getPreviewCameraMarker, scheduleAutoSave }) {
    const section = document.getElementById('collider-parts-section');
    const list = document.getElementById('collider-parts-list');
    const btnAll = document.getElementById('btn-collider-parts-all');
    const btnVisible = document.getElementById('btn-collider-parts-visible');

    let currentModel = null;
    let highlight = null;

    function clearHighlight() {
        if (!highlight) return;
        scene.remove(highlight);
        highlight.geometry.dispose();
        highlight.material.dispose();
        highlight = null;
    }

    function showHighlight(node) {
        clearHighlight();
        node.updateMatrixWorld(true);
        const box = new THREE.Box3();
        if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
        box.copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld);
        highlight = new THREE.Box3Helper(box, new THREE.Color(0xffd400));
        highlight.material.depthTest = false;
        highlight.renderOrder = 999;
        scene.add(highlight);
    }

    function isNodeVisible(node, root) {
        for (let n = node; n; n = n.parent) {
            if (n.visible === false) return false;
            if (n === root) break;
        }
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        return !mats.every(m => m && (m.visible === false || (m.transparent && m.opacity <= 0.02)));
    }

    function commit(indices) {
        if (!currentModel) return;
        currentModel.userData.colliderParts = indices.length ? indices : null;
        scheduleAutoSave(); // turut bina semula wireframe "Show Colliders" mod Editing
    }

    function render() {
        list.innerHTML = '';
        const model = currentModel;
        const parts = listModelParts(model);
        const chosen = new Set(Array.isArray(model.userData.colliderParts) ? model.userData.colliderParts : []);

        parts.forEach((node, i) => {
            const li = document.createElement('li');
            li.className = 'hierarchy-item';
            li.style.cssText = 'display:flex; align-items:center; gap:6px; padding:3px 6px;';

            const chk = document.createElement('input');
            chk.type = 'checkbox';
            chk.checked = chosen.has(i);
            chk.style.cssText = 'width:auto; margin:0;';

            const label = document.createElement('span');
            label.style.cssText = 'flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;';
            const verts = node.geometry && node.geometry.attributes.position ? node.geometry.attributes.position.count : 0;
            label.textContent = `${node.name || 'Part ' + (i + 1)}  ·  ${verts} v${isNodeVisible(node, model) ? '' : '  (hidden)'}`;
            label.title = label.textContent;

            chk.addEventListener('change', () => {
                const next = [];
                list.querySelectorAll('input[type=checkbox]').forEach((c, idx) => { if (c.checked) next.push(idx); });
                commit(next);
            });
            li.addEventListener('click', (e) => {
                if (e.target === chk) return;
                chk.checked = !chk.checked;
                chk.dispatchEvent(new Event('change'));
            });
            li.addEventListener('mouseenter', () => showHighlight(node));
            li.addEventListener('mouseleave', clearHighlight);

            li.appendChild(chk);
            li.appendChild(label);
            list.appendChild(li);
        });
    }

    btnAll.addEventListener('click', () => {
        if (!currentModel) return;
        commit([]);
        render();
    });
    btnVisible.addEventListener('click', () => {
        if (!currentModel) return;
        const idx = [];
        listModelParts(currentModel).forEach((node, i) => { if (isNodeVisible(node, currentModel)) idx.push(i); });
        commit(idx);
        render();
    });

    // Dipanggil setiap kali pemilihan berubah (bersama syncColliderTrimInputsFromModel).
    function syncColliderPartsPanel(model) {
        clearHighlight();
        const isModel = !!model && model !== getPreviewCameraMarker() && model.userData.kind === 'model';
        currentModel = isModel ? model : null;
        section.style.display = isModel ? 'block' : 'none';
        if (isModel) render();
        else list.innerHTML = '';
    }

    return { syncColliderPartsPanel };
}
