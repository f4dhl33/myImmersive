// SATU SESI AKTIF SETIAP AKAUN (2026-12-14). Projek yg dibuka di 2 komputer/tab serentak
// = simpanan terakhir menulis ganti seluruh projek; kes sebenar pengguna hampir kehilangan
// objek. Kini editor hanya boleh aktif di SATU tempat:
//   - Log masuk / buka app di tempat baharu: kalau akaun masih aktif di tempat lain
//     (degupan < STALE_MS), pengguna diberi amaran & mesti sahkan.
//   - Sahkan → tempat baharu "menuntut" sesi; tempat lama dikesan (semakan berkala +
//     bila tetingkap difokus) & dilog keluar serta-merta, tanpa simpan apa-apa lagi.
//   - Sesi refresh komputer lain turut dibatalkan di pelayan (signOut scope 'others').
//
// Penanda disimpan dlm auth user_metadata.active_session (tiada jadual/SQL baharu):
//   { id: tabId, device: deviceId, seq: nombor tuntutan, seen_at: ms }
// `seq` (bukan jam) tentukan siapa pemilik terkini — jam komputer berbeza mungkin tak
// selari. Degupan tempat lama yg terlewat (tulis seq lama selepas tuntutan baharu)
// dikesan oleh tempat baharu (seq dlm metadata < seq sendiri) & dituntut semula.
//
// tabId disimpan dlm sessionStorage: muat semula tab yg sama ≠ tempat lain. Had diketahui:
// "Duplicate tab" menyalin sessionStorage (2 tab, id sama) — kes tu masih dilindungi oleh
// semakan konflik simpanan (saveProjectRow dlm supabase.js).
const DEVICE_KEY = 'myImmersive.deviceId';
const TAB_KEY = 'myImmersive.tabSessionId';
const CHECK_MS = 15000;      // semak pemilik sesi
const HEARTBEAT_MS = 60000;  // kemas kini seen_at
const STALE_MS = 3 * 60000;  // tiada degupan selama ni = tempat lama dianggap dah tutup

function randomId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function storedId(storage, key) {
    let v = null;
    try { v = storage.getItem(key); } catch (e) { /* storan disekat */ }
    if (!v) {
        v = randomId();
        try { storage.setItem(key, v); } catch (e) { /* abaikan */ }
    }
    return v;
}

// Ralat yg bermaksud sesi INI tak sah lagi (dibatalkan dari komputer lain / tamat).
// Ralat rangkaian (status 0 / AuthRetryableFetchError) BUKAN sebab utk log keluar.
function isAuthError(err) {
    if (!err) return false;
    if (err.name === 'AuthRetryableFetchError' || err.status === 0) return false;
    if (err.name === 'AuthSessionMissingError') return true;
    return err.status === 401 || err.status === 403;
}

export function createSessionGuard({ getFreshUser, setActiveSessionMeta, signOutOtherSessions, signOutLocal, onKicked }) {
    const deviceId = storedId(localStorage, DEVICE_KEY);
    const tabId = storedId(sessionStorage, TAB_KEY);
    let mySeq = 0;
    let active = false;
    let timer = null;
    let lastBeat = 0;
    let checking = false;

    const metaOf = (user) => (user && user.user_metadata && user.user_metadata.active_session) || null;

    async function writeMeta() {
        await setActiveSessionMeta({ id: tabId, device: deviceId, seq: mySeq, seen_at: Date.now() });
        lastBeat = Date.now();
    }

    // Dipanggil selepas log masuk / bila app dibuka dgn sesi sedia ada, SEBELUM skrin
    // projek. Pulang true = teruskan; false = pengguna batal (jangan masuk).
    async function claim() {
        let meta = null;
        try {
            meta = metaOf(await getFreshUser());
        } catch (err) {
            if (isAuthError(err)) return false;
            console.warn('[Session] Could not check other sessions (network):', err);
        }

        const otherIsLive = meta && meta.id !== tabId && (Date.now() - (meta.seen_at || 0)) < STALE_MS;
        if (otherIsLive) {
            const secs = Math.max(0, Math.round((Date.now() - meta.seen_at) / 1000));
            const ok = confirm(
                '⚠️ This account is already open on another computer or browser tab' +
                ` (last active ${secs < 60 ? secs + ' seconds' : Math.round(secs / 60) + ' minute(s)'} ago).\n\n` +
                'Only one place can be signed in at a time, so two places cannot overwrite each other\'s work.\n\n' +
                'If you continue here, the other computer or tab will be signed out immediately ' +
                'and any changes there that were not saved yet will be lost.\n\n' +
                'Continue and sign in here?'
            );
            if (!ok) {
                // Tab lain dlm browser SAMA berkongsi sesi log masuk — jangan log keluar
                // (itu akan turut log keluar tab tu). Komputer lain: log keluar di sini sahaja.
                if (meta.device !== deviceId) await signOutLocal().catch(() => {});
                return false;
            }
        }

        mySeq = Math.max(mySeq, (meta && meta.seq) || 0) + 1;
        try {
            await writeMeta();
        } catch (err) {
            console.warn('[Session] Could not claim session:', err);
        }
        // Batalkan sesi komputer lain di pelayan (token refresh). Tab dlm browser yg sama
        // berkongsi sesi INI, jadi tak terjejas — mereka dikesan melalui penanda di atas.
        signOutOtherSessions().catch(err => console.warn('[Session] signOut others failed:', err));
        start();
        return true;
    }

    async function check() {
        if (!active || checking) return;
        checking = true;
        try {
            let user;
            try {
                user = await getFreshUser();
            } catch (err) {
                if (isAuthError(err)) kick('revoked');
                return; // ralat rangkaian: cuba lagi nanti
            }
            if (!active) return;
            const meta = metaOf(user);
            if (meta && meta.id !== tabId) {
                const newer = (meta.seq || 0) > mySeq || ((meta.seq || 0) === mySeq && String(meta.id) > String(tabId));
                if (newer) { kick('taken-over', meta); return; }
                // Degupan lewat drpd tempat lama — tuntut semula.
                await writeMeta().catch(() => {});
                return;
            }
            if (!meta || Date.now() - lastBeat >= HEARTBEAT_MS) await writeMeta().catch(() => {});
        } finally {
            checking = false;
        }
    }

    function onWake() {
        if (document.visibilityState === 'visible') check();
    }

    function start() {
        if (active) return;
        active = true;
        timer = setInterval(check, CHECK_MS);
        window.addEventListener('focus', onWake);
        document.addEventListener('visibilitychange', onWake);
    }

    function stop() {
        active = false;
        clearInterval(timer);
        timer = null;
        window.removeEventListener('focus', onWake);
        document.removeEventListener('visibilitychange', onWake);
    }

    function kick(reason, meta) {
        if (!active) return;
        stop();
        console.warn('[Session] Signed out here:', reason);
        // Komputer lain: log keluar sesi ni. Tab lain dlm browser yg sama: sesi dikongsi
        // dgn tab baharu — cuma kunci tab ni (onKicked papar skrin log masuk).
        if (!meta || meta.device !== deviceId) signOutLocal().catch(() => {});
        onKicked(reason);
    }

    // Log keluar biasa: lepaskan penanda supaya log masuk di tempat lain tak diberi amaran.
    async function release() {
        const wasActive = active;
        stop();
        if (!wasActive) return;
        try {
            const meta = metaOf(await getFreshUser());
            if (meta && meta.id === tabId) await setActiveSessionMeta(null);
        } catch (e) { /* abaikan */ }
    }

    return { claim, release, stop, check, isActive: () => active };
}
