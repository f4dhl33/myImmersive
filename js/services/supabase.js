// Servis luaran: Auth + Database (jadual `projects`) + Storage (project-assets) via Supabase.
// Diekstrak dari index.html — tiada kebergantungan pada DOM atau state editor (currentUser,
// activeProjectId, dll kekal di main script; fungsi di sini terima id/parameter terus).
// window.supabase (UMD SDK) mesti sudah dimuat sebelum modul ni jalan — dijamin sebab
// <script src=".../supabase-js@2/..."> di index.html adalah classic script (bukan
// defer/module), jadi ia execute semasa parsing, sebelum mana-mana <script type="module">
// (termasuk modul ni) yang sentiasa deferred sampai selepas dokumen siap di-parse.
const SUPABASE_URL = 'https://jmuraizgowqwmpmetupu.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_DZ8vjKrIJhXM34D7ddS6dw_nlIL18YD';
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Utk asset-url.js tandatangan URL aset dgn sesi log masuk yg SAMA (fail projek
// persendirian hanya boleh ditandatangan oleh pemiliknya).
export function getSupabaseClient() {
    return supabaseClient;
}

// ---- AUTH ----
export async function signUpUser(email, password) {
    const { data, error } = await supabaseClient.auth.signUp({ email, password });
    if (error) throw error;
    return data;
}

export async function signInUser(email, password) {
    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
}

export async function signOutUser() {
    await supabaseClient.auth.signOut();
}

// ---- SATU SESI AKTIF (js/core/session-guard.js) ----
// getUser() (BUKAN getSession) — panggil pelayan, jadi user_metadata sentiasa terkini
// dan sesi yg dah dibatalkan dari komputer lain dikesan (ralat 401/403).
export async function getFreshUser() {
    const { data, error } = await supabaseClient.auth.getUser();
    if (error) throw error;
    return data.user;
}

export async function setActiveSessionMeta(meta) {
    const { error } = await supabaseClient.auth.updateUser({ data: { active_session: meta } });
    if (error) throw error;
}

// Batalkan SEMUA sesi lain akaun ni (komputer lain) — sesi semasa kekal.
export async function signOutOtherSessions() {
    const { error } = await supabaseClient.auth.signOut({ scope: 'others' });
    if (error) throw error;
}

// Log keluar sesi INI sahaja (signOut() lalai = 'global', akan turut log keluar
// komputer baharu yg baru ambil alih).
export async function signOutLocal() {
    await supabaseClient.auth.signOut({ scope: 'local' });
}

export function onAuthStateChange(callback) {
    return supabaseClient.auth.onAuthStateChange(callback);
}

export async function getCurrentSession() {
    const { data: { session } } = await supabaseClient.auth.getSession();
    return session;
}

export async function requestPasswordReset(email, redirectUrl) {
    const { error } = await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: redirectUrl });
    if (error) throw error;
}

export async function updateUserPassword(newPassword) {
    const { error } = await supabaseClient.auth.updateUser({ password: newPassword });
    if (error) throw error;
}

// ---- STORAGE (fail model/gambar/audio) ----
// Path `userId/projectId/fail` — segmen projectId bagi polisi RLS storan skop baca
// PER-PROJEK tepat (lihat supabase/rls_policies.sql). Nilai pulangan kekal format URL
// /object/public/... walaupun bucket kini PRIVAT — ia PENGECAM yg disimpan dlm
// projects.data, bukan URL boleh-ambil; semua titik muat lalu resolveAssetUrl()
// (js/services/asset-url.js) utk dapat signed URL.
export async function uploadAssetToStorage(userId, file, projectId) {
    if (!userId) throw new Error('Please sign in first.');
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const folder = projectId ? `${userId}/${projectId}` : userId;
    const path = `${folder}/${Date.now()}_${Math.random().toString(36).slice(2)}_${safeName}`;

    const { error } = await supabaseClient.storage.from('project-assets').upload(path, file, {
        cacheControl: '3600',
        upsert: false
    });
    if (error) throw error;

    const { data } = supabaseClient.storage.from('project-assets').getPublicUrl(path);
    return data.publicUrl;
}

export async function deleteAllUserStorageFiles(userId) {
    const bucket = supabaseClient.storage.from('project-assets');
    const { data: entries, error } = await bucket.list(userId);
    if (error) { console.error('Gagal senaraikan fail Storage:', error); return; }
    if (!entries || entries.length === 0) return;

    // list() tak rekursif — sub-folder projectId (path baharu) muncul sbg entri tanpa
    // `id`; senaraikan isinya sekali lagi supaya fail dlm tu turut dipadam.
    const paths = [];
    for (const e of entries) {
        if (e.id) { paths.push(`${userId}/${e.name}`); continue; }
        const { data: sub, error: subErr } = await bucket.list(`${userId}/${e.name}`);
        if (subErr) { console.error('Gagal senaraikan sub-folder Storage:', subErr); continue; }
        (sub || []).forEach(f => { if (f.id) paths.push(`${userId}/${e.name}/${f.name}`); });
    }
    if (paths.length === 0) return;

    const { error: removeError } = await bucket.remove(paths);
    if (removeError) console.error('Gagal padam fail Storage:', removeError);
}

// ---- PROJEK (Firestore-setara: jadual `projects` di Supabase) ----
// KAWALAN KONFLIK (2026-12-14): projek dibuka di 2 komputer/tab serentak = simpanan
// terakhir menulis ganti SELURUH projek tanpa amaran. Kini setiap simpanan bersyarat
// pada updated_at yg terakhir kita baca/tulis; kalau baris dah diubah di tempat lain,
// tiada baris dikemas kini → ProjectConflictError (pemanggil tanya pengguna).
const knownUpdatedAt = new Map(); // projectId -> updated_at terakhir yg kita tahu

export class ProjectConflictError extends Error {
    constructor() {
        super('This project was changed on another computer or browser tab.');
        this.code = 'PROJECT_CONFLICT';
    }
}

function rememberUpdatedAt(projectId, rows) {
    const row = Array.isArray(rows) ? rows[0] : rows;
    if (row && row.updated_at) knownUpdatedAt.set(projectId, row.updated_at);
}

export async function fetchMyProjects(ownerId) {
    const { data, error } = await supabaseClient
        .from('projects')
        .select('id,name,is_public,updated_at')
        .eq('owner_id', ownerId)
        .order('updated_at', { ascending: false });
    if (error) { console.error(error); return []; }
    return data || [];
}

export async function createProjectRow(ownerId, name) {
    const { data, error } = await supabaseClient
        .from('projects')
        .insert({ owner_id: ownerId, name: name, data: {} })
        .select()
        .single();
    if (error) throw error;
    rememberUpdatedAt(data.id, data);
    return data;
}

export async function loadProjectRow(projectId) {
    const { data, error } = await supabaseClient
        .from('projects')
        .select('*')
        .eq('id', projectId)
        .single();
    // BALING ralat (bukan pulang null): pemanggil dulu anggap null = projek baharu kosong,
    // lalu autosave menulis projek kosong ke atas data sebenar. Lihat loadProjectIntoEditor().
    if (error) { console.error(error); throw new Error(error.message || 'Failed to load project.'); }
    rememberUpdatedAt(projectId, data);
    return data;
}

// force = true: tulis ganti walaupun projek dah diubah di tempat lain (pengguna pilih
// "Overwrite with my version"). updated_at turut dihantar supaya semakan tetap berfungsi
// walaupun pencetus set_updated_at tiada dlm DB (kalau ada, pencetus menimpanya).
export async function saveProjectRow(projectId, dataObj, { force = false } = {}) {
    let query = supabaseClient
        .from('projects')
        .update({ data: dataObj, updated_at: new Date().toISOString() })
        .eq('id', projectId);
    const known = knownUpdatedAt.get(projectId);
    if (known && !force) query = query.eq('updated_at', known);
    const { data, error } = await query.select('updated_at');
    if (error) throw error;
    if (!data || data.length === 0) throw new ProjectConflictError();
    rememberUpdatedAt(projectId, data);
}

export async function deleteProjectRow(projectId) {
    const { error } = await supabaseClient.from('projects').delete().eq('id', projectId);
    if (error) throw error;
    knownUpdatedAt.delete(projectId);
}

// Nama / status awam: pencetus turut ubah updated_at. Kalau kita masih ada versi terkini,
// ingat updated_at baharu (elak konflik palsu pd simpanan seterusnya). Kalau projek dah
// diubah di tempat lain, tetap kemas kini TAPI jangan majukan updated_at yg kita tahu —
// simpanan `data` seterusnya mesti masih dikesan sbg konflik.
async function updateProjectMeta(projectId, patch) {
    const known = knownUpdatedAt.get(projectId);
    if (known) {
        const { data, error } = await supabaseClient.from('projects').update(patch)
            .eq('id', projectId).eq('updated_at', known).select('updated_at');
        if (error) throw error;
        if (data && data.length) { rememberUpdatedAt(projectId, data); return; }
    }
    const { error } = await supabaseClient.from('projects').update(patch).eq('id', projectId);
    if (error) throw error;
}

export async function renameProjectRow(projectId, newName) {
    await updateProjectMeta(projectId, { name: newName });
}

export async function togglePublicRow(projectId, isPublic) {
    await updateProjectMeta(projectId, { is_public: isPublic });
}

export async function deleteAllUserProjects(ownerId) {
    const { error } = await supabaseClient.from('projects').delete().eq('owner_id', ownerId);
    if (error) throw error;
}
