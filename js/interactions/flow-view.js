// 🗺️ RAJAH ALIRAN INTERAKSI — paparan nod untuk SEMUA trigger/action dalam scene semasa,
// supaya projek besar mudah disemak ("trigger apa untuk apa") tanpa klik objek satu-satu.
//
//   Lajur 1: OBJEK PENCETUS (pemilik action)  →  Lajur 2: ACTION (badge trigger + kesan)
//   →  Lajur 3: SASARAN (objek / scene). "🔀 Enable/Disable" dilukis sbg lengkung putus-putus
//   ke action yg dikawal. Sasaran yg dah dipadam ditanda merah ⚠️.
//
// Hover nod = serlah sambungannya. Klik action = pilih objek pemilik + buka borang edit.
// Klik objek = pilih objek. Roda = zum, seret latar = pan. Paparan SAHAJA — tiada data diubah.
// Modul daun: hanya import html-escape.js (daun).
import { escapeHtml } from '../core/html-escape.js';

const TRIGGERS = {
    onClick: { label: 'CLICK', color: '#007acc', text: '#fff' },
    onHover: { label: 'HOVER', color: '#e67e22', text: '#fff' },
    onStart: { label: 'START', color: '#2ecc71', text: '#06310f' },
    onPlaceInZone: { label: 'ZONE · PLACE', color: '#00e5ff', text: '#003844' },
    onUserEnterZone: { label: 'ZONE · ENTER', color: '#00e5ff', text: '#003844' },
    onAnimEnd: { label: 'ANIM END', color: '#f06292', text: '#3b0a1c' },
    onMoveEnd: { label: 'MOVED', color: '#f06292', text: '#3b0a1c' }
};
const PHASE_TEXT = { end: 'at END', start: 'back at START', away: 'moved forward', back: 'returned' };
const FILTER_GROUPS = [
    { key: 'click', label: 'Click', triggers: ['onClick'] },
    { key: 'hover', label: 'Hover', triggers: ['onHover'] },
    { key: 'start', label: 'Start', triggers: ['onStart'] },
    { key: 'zone', label: 'Zone', triggers: ['onPlaceInZone', 'onUserEnterZone'] },
    { key: 'chain', label: 'Anim End / Moved', triggers: ['onAnimEnd', 'onMoveEnd'] }
];
// Action yg bertindak pada objek sasaran (kosong / 'self' = objek pemilik sendiri).
const TARGETED = ['toggleModelAnim', 'stepMove', 'toggleTargetVisibility', 'changeColor', 'rotateAnim'];

const COL_A = { x: 0, w: 200 }, COL_B = { x: 290, w: 300 }, COL_C = { x: 700, w: 210 };
const OBJ_H = 34, ACT_H = 46, GAP = 8, GROUP_GAP = 22, TGT_GAP = 10;

const CSS = `
#flow-view { position: fixed; inset: 0; z-index: 200; background: rgba(0,0,0,0.55); display: none; }
#flow-view.open { display: block; }
#flow-view .fv-box { position: absolute; inset: 24px; background: #1e1e1e; border: 1px solid #007acc;
  border-radius: 8px; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,0.7); }
#flow-view .fv-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 8px 12px;
  border-bottom: 1px solid #333; background: #252526; font-size: 12px; color: #ddd; }
#flow-view .fv-title { font-weight: bold; color: #4fc3f7; margin-right: 6px; }
#flow-view .fv-bar input[type=text] { width: 200px; margin: 0; padding: 4px 6px; font-size: 12px; }
#flow-view .fv-bar label { display: flex; align-items: center; gap: 3px; margin: 0; cursor: pointer; font-size: 11px; }
#flow-view .fv-bar label input { width: auto; margin: 0; }
#flow-view .fv-bar button { width: auto; margin: 0; padding: 4px 10px; font-size: 11px; }
#flow-view .fv-spacer { flex: 1; }
#flow-view .fv-stats { color: #999; font-size: 11px; }
#flow-view .fv-canvas { flex: 1; position: relative; overflow: hidden; cursor: grab; }
#flow-view .fv-canvas.panning { cursor: grabbing; }
#flow-view svg { width: 100%; height: 100%; display: block; user-select: none; }
#flow-view .fv-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  color: #888; font-size: 13px; pointer-events: none; text-align: center; padding: 20px; }
#flow-view .fv-help { position: absolute; left: 10px; bottom: 8px; font-size: 10px; color: #777; pointer-events: none; }
#flow-view .fv-node { cursor: pointer; }
#flow-view .fv-node rect.fv-bg { stroke-width: 1.2; }
#flow-view .fv-node:hover rect.fv-bg { stroke: #fff; }
#flow-view .fv-dim { opacity: 0.15; }
#flow-view .fv-hl path.fv-edge-line { stroke-width: 2.6; }
#flow-view .fv-search-hit rect.fv-bg { stroke: #ffcc00; stroke-width: 2.4; }
#flow-view .fv-colhead { fill: #888; font-size: 11px; font-weight: bold; letter-spacing: 0.5px; }
#flow-view text { font-family: inherit; pointer-events: none; }
`;

export function createFlowView({ getModels, getCameraMarker, getSceneName, getScenesMeta, onSelectObject, onEditAction }) {
    let root = null, svg = null, viewport = null, emptyEl = null, statsEl = null, searchEl = null;
    const filters = { click: true, hover: true, start: true, zone: true, chain: true };
    let view = { tx: 40, ty: 40, s: 1 };
    let graph = null;   // { nodes: Map(key → {el, twin, label}), edges: [{from, to, el}] }
    let contentBox = null;

    function build() {
        if (root) return;
        const style = document.createElement('style');
        style.textContent = CSS;
        document.head.appendChild(style);

        root = document.createElement('div');
        root.id = 'flow-view';
        root.innerHTML = `
            <div class="fv-box">
                <div class="fv-bar">
                    <span class="fv-title">🗺️ Interaction Flow — <span class="fv-scene"></span></span>
                    <input type="text" class="fv-search" placeholder="🔍 Search object / action...">
                    ${FILTER_GROUPS.map(g => `<label><input type="checkbox" data-filter="${g.key}" checked>${g.label}</label>`).join('')}
                    <span class="fv-spacer"></span>
                    <span class="fv-stats"></span>
                    <button type="button" class="btn-secondary fv-fit" title="Fit whole diagram to screen">⤢ Fit</button>
                    <button type="button" class="btn-delete-obj fv-close" title="Close (Esc)">✕</button>
                </div>
                <div class="fv-canvas">
                    <svg xmlns="http://www.w3.org/2000/svg">
                        <defs></defs>
                        <g class="fv-viewport"></g>
                    </svg>
                    <div class="fv-empty" style="display:none"></div>
                    <div class="fv-help">Hover = highlight links · Click action = edit · Click object = select · Scroll = zoom · Drag = pan</div>
                </div>
            </div>`;
        document.body.appendChild(root);
        svg = root.querySelector('svg');
        viewport = root.querySelector('.fv-viewport');
        emptyEl = root.querySelector('.fv-empty');
        statsEl = root.querySelector('.fv-stats');
        searchEl = root.querySelector('.fv-search');

        root.querySelector('.fv-close').addEventListener('click', close);
        root.querySelector('.fv-fit').addEventListener('click', fit);
        root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
        searchEl.addEventListener('input', applySearch);
        root.querySelectorAll('[data-filter]').forEach(cb => cb.addEventListener('change', () => {
            filters[cb.dataset.filter] = cb.checked;
            render();
        }));
        window.addEventListener('keydown', (e) => {
            if (isOpen() && e.key === 'Escape') { e.stopPropagation(); close(); }
        }, true);
        setupPanZoom();
    }

    // ---------------- Data → graf ----------------
    function objKey(obj) { return 'o:' + obj.userData.id; }
    // Nama sama (cth beberapa "🧊 Cube") dibezakan dgn #2, #3 ikut susunan scene.
    let dupLabels = new Map();
    function computeDupLabels(all) {
        dupLabels = new Map();
        const count = new Map(), seen = new Map();
        all.forEach(o => { const n = rawName(o); count.set(n, (count.get(n) || 0) + 1); });
        all.forEach(o => {
            const n = rawName(o);
            if (count.get(n) < 2) return;
            const i = (seen.get(n) || 0) + 1;
            seen.set(n, i);
            dupLabels.set(o, `${n} #${i}`);
        });
    }
    function rawName(obj) { return obj.userData.fileName || obj.name || 'Object'; }
    function objName(obj) { return dupLabels.get(obj) || rawName(obj); }

    function shortLabel(act) {
        switch (act.action) {
            case 'popInfo': return `💬 Show Text${act.noteTitle ? ` "${act.noteTitle}"` : act.note ? ` "${act.note}"` : ''}`;
            case 'toggleModelAnim': return `🎬 Animation${act.animClip ? ` "${act.animClip}"` : ''} (${act.animMode || 'once'})`;
            case 'stepMove': return `🚗 Step Move (${act.stepX}, ${act.stepY}, ${act.stepZ})${act.stepMode === 'toggle' ? ' ↔' : ''}`;
            case 'toggleTargetVisibility': return '👁️ Hide / Show';
            case 'playSound': return `🎵 Audio: ${act.audioFile || '(none)'}`;
            case 'changeColor': return `🎨 Color ${act.colorHex ? act.colorHex : 'Random'}${act.colorMode === 'once' ? ' (once)' : act.colorHex ? ' ↔' : ''}`;
            case 'rotateAnim': return '↻ Rotation';
            case 'changeScene': return '🎬 Switch Scene';
            case 'toggleActions': return `🔀 ${({ enable: 'Enable', disable: 'Disable', toggle: 'Toggle' })[act.toggleActionsMode] || 'Toggle'} actions`;
            case 'undoLastTrigger': return '↩️ Undo Last Trigger';
            case 'resetScene': return '🔄 Reset Current Scene';
            case 'resetAll': return '🏠 Reset All / Home';
            default: return '⚡ Action';
        }
    }

    function collect() {
        const models = getModels();
        const cam = getCameraMarker && getCameraMarker();
        const all = cam ? [cam, ...models] : models.slice();
        const byId = new Map(all.map(o => [String(o.userData.id), o]));
        computeDupLabels(all);
        const enabledTriggers = new Set(FILTER_GROUPS.filter(g => filters[g.key]).flatMap(g => g.triggers));
        const actionIndex = new Map();     // act.id → {owner, act}
        all.forEach(o => (o.userData.interactions || []).forEach(a => actionIndex.set(a.id, { owner: o, act: a })));

        const sources = [];
        let total = 0;
        all.forEach(o => {
            const acts = (o.userData.interactions || []).filter(a => enabledTriggers.has(a.trigger));
            total += (o.userData.interactions || []).length;
            if (acts.length) sources.push({ obj: o, acts });
        });
        return { sources, byId, actionIndex, total, scenes: getScenesMeta ? getScenesMeta() : [] };
    }

    // ---------------- Lukis ----------------
    const NS = 'http://www.w3.org/2000/svg';
    function el(tag, attrs, parent) {
        const n = document.createElementNS(NS, tag);
        for (const k in attrs) n.setAttribute(k, attrs[k]);
        if (parent) parent.appendChild(n);
        return n;
    }
    function clip(text, width, px = 6.6) {
        const max = Math.max(4, Math.floor(width / px));
        return text.length > max ? text.slice(0, max - 1) + '…' : text;
    }
    function curve(x1, y1, x2, y2) {
        const dx = Math.max(40, (x2 - x1) / 2);
        return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
    }

    function render() {
        if (!root) return;
        viewport.innerHTML = '';
        root.querySelector('.fv-scene').textContent = (getSceneName && getSceneName()) || 'Scene';
        const data = collect();
        const nodes = new Map();
        const edges = [];
        graph = { nodes, edges };

        const shownActs = data.sources.reduce((n, s) => n + s.acts.length, 0);
        statsEl.textContent = `${data.sources.length} object(s) · ${shownActs}${shownActs !== data.total ? ' / ' + data.total : ''} action(s)`;
        if (!data.total || !shownActs) {
            emptyEl.style.display = 'flex';
            emptyEl.textContent = !data.total
                ? 'No interactions in this scene yet. Select an object and add actions in the Interaction Panel.'
                : 'No actions match the selected trigger filters.';
            contentBox = null;
            return;
        }
        emptyEl.style.display = 'none';

        const edgeLayer = el('g', {}, viewport);
        const nodeLayer = el('g', {}, viewport);
        const head = (x, w, t) => { const n = el('text', { x: x + w / 2, y: -14, 'text-anchor': 'middle', class: 'fv-colhead' }, nodeLayer); n.textContent = t; };
        head(COL_A.x, COL_A.w, 'TRIGGERED BY (OBJECT)');
        head(COL_B.x, COL_B.w, 'WHEN → DO (ACTION)');
        head(COL_C.x, COL_C.w, 'AFFECTS (TARGET)');

        // 1) Lajur A + B: kumpulan action setiap objek pencetus.
        let y = 0;
        const actPos = new Map();   // act.id → {y, key}
        const targetsWanted = new Map(); // key → {ys:[], make()}
        const pendingEdges = [];

        data.sources.forEach(src => {
            const groupH = src.acts.length * ACT_H + (src.acts.length - 1) * GAP;
            const ay = y + groupH / 2 - OBJ_H / 2;
            const aKey = 'A:' + objKey(src.obj);
            drawObjectNode(nodeLayer, nodes, aKey, objKey(src.obj), COL_A.x, ay, COL_A.w, src.obj, false);

            src.acts.forEach((act, i) => {
                const by = y + i * (ACT_H + GAP);
                const bKey = 'B:' + act.id;
                drawActionNode(nodeLayer, nodes, bKey, COL_B.x, by, src.obj, act, data);
                actPos.set(act.id, { y: by, key: bKey });
                const trig = TRIGGERS[act.trigger] || TRIGGERS.onClick;
                pendingEdges.push({ from: aKey, to: bKey, x1: COL_A.x + COL_A.w, y1: ay + OBJ_H / 2, x2: COL_B.x, y2: by + ACT_H / 2, color: trig.color });

                // Sasaran lajur C
                const midY = by + ACT_H / 2;
                const want = (key, make) => {
                    if (!targetsWanted.has(key)) targetsWanted.set(key, { ys: [], make });
                    targetsWanted.get(key).ys.push(midY);
                    pendingEdges.push({ from: bKey, to: key, color: '#9e9e9e', toC: true, y1: midY });
                };
                if (TARGETED.includes(act.action)) {
                    const ids = (act.targetObjectIds && act.targetObjectIds.length) ? act.targetObjectIds : ['self'];
                    const seen = new Set();
                    ids.forEach(id => {
                        const o = id === 'self' ? src.obj : data.byId.get(String(id));
                        if (!o) {
                            const k = 'C:missing:' + act.id + ':' + id;
                            want(k, (ty) => drawMissingNode(nodeLayer, nodes, k, ty, '⚠️ Deleted object'));
                        } else if (!seen.has(o)) {
                            seen.add(o);
                            const k = 'C:' + objKey(o);
                            want(k, (ty) => drawObjectNode(nodeLayer, nodes, k, objKey(o), COL_C.x, ty, COL_C.w, o, true));
                        }
                    });
                } else if (act.action === 'changeScene') {
                    const meta = data.scenes.find(s => s.id === act.targetSceneId);
                    if (meta) {
                        const k = 'C:scene:' + meta.id;
                        want(k, (ty) => drawSceneNode(nodeLayer, nodes, k, ty, meta.name));
                    } else {
                        const k = 'C:missing:' + act.id;
                        want(k, (ty) => drawMissingNode(nodeLayer, nodes, k, ty, '⚠️ Deleted scene'));
                    }
                }
            });
            y += groupH + GROUP_GAP;
        });

        // 2) Lajur C: letak di purata Y sumbernya, kemudian elak bertindih.
        const tlist = [...targetsWanted.entries()].map(([key, t]) => ({ key, t, want: t.ys.reduce((a, b) => a + b, 0) / t.ys.length - OBJ_H / 2 }));
        tlist.sort((a, b) => a.want - b.want);
        let cursor = -Infinity;
        const tY = new Map();
        tlist.forEach(item => {
            const ty = Math.max(item.want, cursor);
            tY.set(item.key, ty);
            item.t.make(ty);
            cursor = ty + OBJ_H + TGT_GAP;
        });

        // 3) Garisan A→B dan B→C.
        pendingEdges.forEach(pe => {
            let d;
            if (pe.toC) {
                const ty = tY.get(pe.to) + OBJ_H / 2;
                d = curve(COL_B.x + COL_B.w, pe.y1, COL_C.x, ty);
            } else {
                d = curve(pe.x1, pe.y1, pe.x2, pe.y2);
            }
            addEdge(edgeLayer, edges, pe.from, pe.to, d, pe.color, false);
        });

        // 4) 🔀 Enable/Disable → lengkung ke action yg dikawal (di sebelah kanan lajur B).
        data.sources.forEach(src => src.acts.forEach(act => {
            if (act.action !== 'toggleActions') return;
            const from = actPos.get(act.id);
            (act.targetActionIds || []).forEach((tid, i) => {
                const to = actPos.get(tid);
                const x = COL_B.x + COL_B.w;
                if (!to) {
                    // Action sasaran dipadam / ditapis keluar.
                    const exists = data.actionIndex.has(tid);
                    if (!exists) {
                        const k = 'C:missing:' + act.id + ':' + tid;
                        const ty = (tY.size ? Math.max(...[...tY.values()]) + OBJ_H + TGT_GAP : from.y);
                        drawMissingNode(nodeLayer, nodes, k, ty, '⚠️ Deleted action');
                        tY.set(k, ty);
                        addEdge(edgeLayer, edges, from.key, k, curve(x, from.y + ACT_H / 2, COL_C.x, ty + OBJ_H / 2), '#e53935', true);
                    }
                    return;
                }
                const y1 = from.y + ACT_H / 2, y2 = to.y + ACT_H / 2;
                const bulge = 40 + Math.min(120, Math.abs(y2 - y1) * 0.25) + i * 6;
                const d = `M${x},${y1} C${x + bulge},${y1} ${x + bulge},${y2} ${x + 2},${y2}`;
                addEdge(edgeLayer, edges, from.key, to.key, d, '#ab47bc', true);
            });
        }));

        const allY = [y, ...[...tY.values()].map(v => v + OBJ_H)];
        contentBox = { x: COL_A.x - 20, y: -40, w: COL_C.x + COL_C.w + 40, h: Math.max(...allY) + 60 };
        applySearch();
    }

    // Satu <marker> anak panah bagi setiap warna (context-stroke tak disokong semua browser).
    function arrowFor(color) {
        const id = 'fv-arrow-' + color.replace('#', '');
        if (!svg.querySelector('#' + id)) {
            const m = el('marker', { id, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto' }, svg.querySelector('defs'));
            el('path', { d: 'M0,0 L10,5 L0,10 z', fill: color }, m);
        }
        return `url(#${id})`;
    }

    function addEdge(layer, edges, from, to, d, color, dashed) {
        const g = el('g', { class: 'fv-edge' }, layer);
        el('path', {
            d, fill: 'none', stroke: color, 'stroke-width': 1.6, class: 'fv-edge-line',
            'marker-end': arrowFor(color), ...(dashed ? { 'stroke-dasharray': '5 4' } : {})
        }, g);
        edges.push({ from, to, el: g });
    }

    function nodeGroup(layer, nodes, key, twin, x, y, label, onClick) {
        const g = el('g', { class: 'fv-node', transform: `translate(${x},${y})` }, layer);
        el('title', {}, g).textContent = label;
        nodes.set(key, { el: g, twin, label: label.toLowerCase() });
        g.addEventListener('mouseenter', () => highlight(key));
        g.addEventListener('mouseleave', () => highlight(null));
        g.addEventListener('click', (e) => { if (!dragMoved) { e.stopPropagation(); onClick && onClick(); } });
        return g;
    }

    function drawObjectNode(layer, nodes, key, twin, x, y, w, obj, isTarget) {
        const isCam = obj === (getCameraMarker && getCameraMarker());
        const name = objName(obj);
        const g = nodeGroup(layer, nodes, key, twin, x, y, name, () => { close(); onSelectObject(obj); });
        el('rect', { class: 'fv-bg', width: w, height: OBJ_H, rx: 6, fill: isTarget ? '#2d2d30' : '#1f3346', stroke: isTarget ? '#555' : '#3a6d99' }, g);
        // Nama primitif/imej dah bermula dgn emoji ("🧊 Cube") — jangan tambah ikon kedua.
        const hasIcon = /^\p{Extended_Pictographic}/u.test(name);
        const icon = hasIcon ? '' : (isCam ? '📷 ' : obj.userData.primType === 'zone' ? '🎯 ' : obj.userData.kind === 'image' ? '🖼️ ' : obj.userData.kind === 'text' ? '🔤 ' : '📦 ');
        const hidden = obj.userData.initialVisibility === false ? ' (hidden)' : '';
        el('text', { x: 10, y: OBJ_H / 2 + 4, fill: '#eee', 'font-size': 12 }, g).textContent = clip(`${icon}${name}${hidden}`, w - 16);
    }

    function drawSceneNode(layer, nodes, key, y, name) {
        const g = nodeGroup(layer, nodes, key, key, COL_C.x, y, 'Scene: ' + name, null);
        el('rect', { class: 'fv-bg', width: COL_C.w, height: OBJ_H, rx: 17, fill: '#3b2a4d', stroke: '#8e6bb8' }, g);
        el('text', { x: 12, y: OBJ_H / 2 + 4, fill: '#e1d4f5', 'font-size': 12 }, g).textContent = clip('🎬 Scene: ' + name, COL_C.w - 18);
    }

    function drawMissingNode(layer, nodes, key, y, text) {
        const g = nodeGroup(layer, nodes, key, key, COL_C.x, y, text, null);
        el('rect', { class: 'fv-bg', width: COL_C.w, height: OBJ_H, rx: 6, fill: '#4a1f1f', stroke: '#e53935', 'stroke-dasharray': '4 3' }, g);
        el('text', { x: 10, y: OBJ_H / 2 + 4, fill: '#ff8a80', 'font-size': 12 }, g).textContent = text;
    }

    function drawActionNode(layer, nodes, key, x, y, owner, act, data) {
        const trig = TRIGGERS[act.trigger] || TRIGGERS.onClick;
        const label = shortLabel(act);
        let watch = '';
        if (act.trigger === 'onPlaceInZone') {
            const names = (act.watchObjectIds || []).map(id => { const o = data.byId.get(String(id)); return o ? objName(o) : '⚠️deleted'; });
            watch = names.length ? 'when placed: ' + names.join(', ') : 'when placed: (no object chosen)';
        } else if (PHASE_TEXT[act.endPhase]) {
            watch = 'only when ' + PHASE_TEXT[act.endPhase];
        }
        const full = `${act.name ? act.name + ' · ' : ''}${trig.label} → ${label}${watch ? ' · ' + watch : ''}${act.startDisabled ? ' · 🔒 disabled at start' : ''}${act.runOnce ? ' · runs once' : ''}`;
        const g = nodeGroup(layer, nodes, key, key, x, y, full, () => { close(); onEditAction(owner, act); });
        const w = COL_B.w;
        el('rect', { class: 'fv-bg', width: w, height: ACT_H, rx: 6, fill: '#2a2a2e', stroke: trig.color, ...(act.startDisabled ? { 'stroke-dasharray': '5 3' } : {}) }, g);
        // Badge trigger
        const bw = trig.label.length * 6.2 + 12;
        el('rect', { x: 6, y: 6, width: bw, height: 15, rx: 3, fill: trig.color }, g);
        el('text', { x: 6 + bw / 2, y: 17, 'text-anchor': 'middle', fill: trig.text, 'font-size': 9, 'font-weight': 'bold' }, g).textContent = trig.label;
        let bx = 6 + bw + 4;
        const chip = (t, bg) => {
            const cw = t.length * 6 + 10;
            el('rect', { x: bx, y: 6, width: cw, height: 15, rx: 3, fill: bg }, g);
            el('text', { x: bx + cw / 2, y: 17, 'text-anchor': 'middle', fill: '#fff', 'font-size': 9, 'font-weight': 'bold' }, g).textContent = t;
            bx += cw + 4;
        };
        if (act.startDisabled) chip('🔒 OFF', '#6d4c41');
        if (act.runOnce) chip('1×', '#555');
        if (act.name) el('text', { x: bx + 2, y: 17, fill: '#ffcc80', 'font-size': 11, 'font-weight': 'bold' }, g).textContent = clip(act.name, w - bx - 10, 6.8);
        const line2 = label + (watch ? '  · ' + watch : '');
        el('text', { x: 8, y: 37, fill: '#ddd', 'font-size': 11.5 }, g).textContent = clip(line2, w - 14, 6.4);
    }

    // ---------------- Serlah / carian ----------------
    function highlight(key) {
        if (!graph) return;
        const { nodes, edges } = graph;
        if (!key) {
            nodes.forEach(n => n.el.classList.remove('fv-dim'));
            edges.forEach(e => e.el.classList.remove('fv-dim', 'fv-hl'));
            applySearch();
            return;
        }
        const twin = nodes.get(key).twin;
        const S = new Set([...nodes.entries()].filter(([, n]) => n.twin === twin).map(([k]) => k));
        const lit = new Set(S);
        edges.forEach(e => {
            const on = S.has(e.from) || S.has(e.to);
            e.el.classList.toggle('fv-hl', on);
            e.el.classList.toggle('fv-dim', !on);
            if (on) { lit.add(e.from); lit.add(e.to); }
        });
        nodes.forEach((n, k) => n.el.classList.toggle('fv-dim', !lit.has(k)));
    }

    function applySearch() {
        if (!graph) return;
        const q = (searchEl.value || '').trim().toLowerCase();
        graph.nodes.forEach(n => n.el.classList.toggle('fv-search-hit', !!q && n.label.includes(q)));
    }

    // ---------------- Pan / zum ----------------
    let dragMoved = false;
    function applyView() { viewport.setAttribute('transform', `translate(${view.tx},${view.ty}) scale(${view.s})`); }
    function setupPanZoom() {
        const canvas = root.querySelector('.fv-canvas');
        let start = null;
        canvas.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            start = { x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty };
            dragMoved = false;
        });
        window.addEventListener('pointermove', (e) => {
            if (!start) return;
            const dx = e.clientX - start.x, dy = e.clientY - start.y;
            if (!dragMoved && Math.hypot(dx, dy) < 4) return;
            dragMoved = true;
            canvas.classList.add('panning');
            view.tx = start.tx + dx; view.ty = start.ty + dy;
            applyView();
        });
        window.addEventListener('pointerup', () => {
            start = null;
            canvas.classList.remove('panning');
            setTimeout(() => { dragMoved = false; }, 0);
        });
        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            const r = svg.getBoundingClientRect();
            const px = e.clientX - r.left, py = e.clientY - r.top;
            const ns = Math.min(3, Math.max(0.2, view.s * Math.exp(-e.deltaY * 0.0015)));
            view.tx = px - (px - view.tx) * (ns / view.s);
            view.ty = py - (py - view.ty) * (ns / view.s);
            view.s = ns;
            applyView();
        }, { passive: false });
    }

    function fit() {
        if (!contentBox) { view = { tx: 40, ty: 40, s: 1 }; applyView(); return; }
        const r = svg.getBoundingClientRect();
        const s = Math.min(1.2, Math.max(0.2, Math.min(r.width / contentBox.w, r.height / contentBox.h)));
        view.s = s;
        view.tx = (r.width - contentBox.w * s) / 2 - contentBox.x * s;
        view.ty = Math.max(10, (r.height - contentBox.h * s) / 2) - contentBox.y * s;
        applyView();
    }

    function isOpen() { return !!root && root.classList.contains('open'); }
    function open() {
        build();
        root.classList.add('open');
        render();
        fit();
    }
    function close() { if (root) root.classList.remove('open'); }

    return { open, close, isOpen, refresh: () => { if (isOpen()) render(); } };
}
