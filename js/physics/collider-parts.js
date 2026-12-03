// "Collider Parts": pilih bahagian (mesh) tertentu dlm model GLB/FBX yg menentukan kotak
// collider fizik, bukan seluruh model. Contoh: hanya tapak/rangka model, atau mesh
// "collision proxy" tersembunyi yg disediakan pencipta model.
//
// userData.colliderParts = [indeks, ...]: indeks mesh mengikut urutan root.traverse()
// (deterministik utk fail yg sama, jadi stabil merentas simpan/muat). null/[] = semua
// bahagian (gelagat asal). Modul daun: tiada import (dikongsi colliders.js + panel UI).

export function listModelParts(root) {
    const parts = [];
    root.traverse(node => { if (node.isMesh) parts.push(node); });
    return parts;
}

// Set node mesh yg dipilih, atau null kalau tiada pilihan sah (guna seluruh model).
export function getColliderPartNodes(root) {
    const indices = root && root.userData && root.userData.colliderParts;
    if (!Array.isArray(indices) || indices.length === 0) return null;
    const parts = listModelParts(root);
    const set = new Set();
    indices.forEach(i => { if (parts[i]) set.add(parts[i]); });
    return set.size > 0 ? set : null;
}
