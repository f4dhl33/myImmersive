import { escapeHtml } from '../core/html-escape.js';

// Dialog "projek diubah di tempat lain" — dipaparkan oleh saveCurrentProject() bila
// simpanan ditolak sebab projek dah disimpan dari komputer/tab lain sejak kita buka.
// Guna gaya modal sedia ada (.app-gate / .gate-box), z-index lebih tinggi drpd skrin
// projek supaya kekal kelihatan walaupun "My Projects" yg mencetus simpanan tu.
let openDialog = null;

export function showProjectConflictDialog({ projectName, onReload, onOverwrite }) {
    if (openDialog) return; // sudah dipaparkan
    const wrap = document.createElement('div');
    wrap.className = 'app-gate';
    wrap.style.zIndex = '10000';
    wrap.innerHTML = `
        <div class="gate-box" style="width:380px; border-color:#ff9800;">
            <h2 style="color:#ff9800;">⚠️ Project changed elsewhere</h2>
            <p style="font-size:12px; color:#ccc; line-height:1.5;">
                "${escapeHtml(projectName || 'This project')}" was saved from another computer or browser tab
                after you opened it here. Your latest changes here were <b>not</b> saved, so nothing was overwritten.
            </p>
            <button type="button" data-act="reload" style="margin-bottom:8px;">🔄 Load the latest version (discard my changes here)</button>
            <button type="button" data-act="overwrite" class="btn-secondary" style="padding:8px; background:#8a2a2a;">💾 Overwrite with my version (discard the other changes)</button>
            <div data-role="status" class="gate-error-text" style="margin:10px 0 0;"></div>
        </div>
    `;
    document.body.appendChild(wrap);
    openDialog = wrap;

    const statusEl = wrap.querySelector('[data-role="status"]');
    const buttons = wrap.querySelectorAll('button');
    const run = async (fn) => {
        buttons.forEach(b => { b.disabled = true; });
        statusEl.textContent = '';
        try {
            await fn();
            wrap.remove();
            openDialog = null;
        } catch (err) {
            statusEl.textContent = err.message || 'Failed — please try again.';
            buttons.forEach(b => { b.disabled = false; });
        }
    };
    wrap.querySelector('[data-act="reload"]').addEventListener('click', () => run(onReload));
    wrap.querySelector('[data-act="overwrite"]').addEventListener('click', () => {
        if (!confirm('Overwrite the project with your version?\n\nThe changes saved from the other computer or tab will be lost.')) return;
        run(onOverwrite);
    });
}

export function closeProjectConflictDialog() {
    if (openDialog) { openDialog.remove(); openDialog = null; }
}
