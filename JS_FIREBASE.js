/*
  Puente Firebase para OCCHIAPP.

  Objetivo:
  - Firebase Auth controla el acceso.
  - Firestore guarda la base principal.
  - localStorage funciona como cache local para las pantallas existentes.
  - La cache local nunca debe borrar o pisar masivamente Firestore por accidente.
*/

(function(){
  const cfg = window.OCCHIAPP_FIREBASE_CONFIG || {};
  const clinicId = cfg.clinicId || "occhiapp-demo";
  const exactKeys = ["occhiapp_pacientes", "occhiapp_agenda", "productos", "productos_counter", "occhiapp_catalogo_cotizacion"];
  const prefixKeys = ["occhiapp_folio_"];
  const PENDING_KEY = "occhiapp_pending_cloud_keys";
  const META_KEY = "occhiapp_firebase_sync_meta";
  const firebaseConfig = cfg.firebase || {};
  const syncConfig = cfg.sync || {};
  const minPullIntervalMs = Number(syncConfig.minPullIntervalMs) || 300000;
  const pushDebounceMs = Number(syncConfig.pushDebounceMs) || 2500;
  const readOnlyMode = !!syncConfig.readOnlyMode;
  const authOnlyMode = !!syncConfig.authOnlyMode;
  const dataSyncEnabled = !!(cfg.enabled && syncConfig.dataSyncEnabled !== false && !authOnlyMode);
  const pushPendingBeforePull = !!syncConfig.pushPendingBeforePull;
  const repairAppStateFromCollections = !!syncConfig.repairAppStateFromCollections;
  const preferLargestPatientsSource = !!syncConfig.preferLargestPatientsSource;
  const writeAppStateOnSync = syncConfig.writeAppStateOnSync !== false;
  const allowExplicitDeletes = syncConfig.allowExplicitDeletes !== false;
  const hasFirebaseConfig = !!(cfg.enabled && firebaseConfig.apiKey && firebaseConfig.projectId);
  const hasFirebaseSdk = !!window.firebase;
  let db = null;
  let auth = null;
  let ready = false;
  let applyingRemote = false;
  let pullInFlight = null;
  const pending = new Map();
  const queuedChanges = new Map();

  const routes = {
    clinic: `clinics/${clinicId}`,
    patients: `clinics/${clinicId}/patients`,
    appointments: `clinics/${clinicId}/appointments`,
    inventory: `clinics/${clinicId}/inventory`,
    financeMovements: `clinics/${clinicId}/financeMovements`,
    counters: `clinics/${clinicId}/counters`,
    appState: `clinics/${clinicId}/appState`
  };

  const collectionSpecs = {
    occhiapp_pacientes: {
      collection: "patients",
      route: routes.patients,
      idOf: item => item?.id || item?.idPaciente,
      idField: "id",
      label: "pacientes",
      maxDeletes: Number(syncConfig.maxPatientDeletesPerSync ?? 5),
      maxDeleteRatio: Number(syncConfig.maxPatientDeleteRatio ?? 0.15)
    },
    productos: {
      collection: "inventory",
      route: routes.inventory,
      idOf: item => item?.id || item?.codigo || item?.sku,
      idField: "id",
      label: "inventario",
      maxDeletes: Number(syncConfig.maxInventoryDeletesPerSync ?? 10),
      maxDeleteRatio: Number(syncConfig.maxInventoryDeleteRatio ?? 0.25)
    },
    occhiapp_agenda: {
      collection: "appointments",
      route: routes.appointments,
      idOf: item => item?.idCita || item?.id,
      idField: "idCita",
      label: "agenda",
      maxDeletes: Number(syncConfig.maxAppointmentDeletesPerSync ?? 10),
      maxDeleteRatio: Number(syncConfig.maxAppointmentDeleteRatio ?? 0.35)
    }
  };

  window.OCCHIAPP_DATA_ROUTES = routes;

  function now(){
    return window.firebase?.firestore?.FieldValue?.serverTimestamp
      ? window.firebase.firestore.FieldValue.serverTimestamp()
      : new Date().toISOString();
  }

  function isTrackedKey(key){
    return exactKeys.includes(key) || prefixKeys.some(prefix => key.startsWith(prefix));
  }

  function isListKey(key){
    return !!collectionSpecs[key];
  }

  function stateDocId(key){
    return encodeURIComponent(key).replace(/\./g, "%2E");
  }

  function readJson(key){
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch(e) {
      return null;
    }
  }

  function parseStorageValue(raw){
    if(raw === null || raw === undefined){ return null; }
    try {
      return JSON.parse(raw);
    } catch(e) {
      return raw;
    }
  }

  function readStorageValue(key){
    return parseStorageValue(localStorage.getItem(key));
  }

  function readMeta(){
    return readJson(META_KEY) || {};
  }

  function writeMeta(meta){
    localStorage.setItem(META_KEY, JSON.stringify(meta || {}));
  }

  function hashValue(value){
    const text = typeof value === "string" ? value : JSON.stringify(value ?? null);
    let hash = 0;
    for(let i = 0; i < text.length; i += 1){
      hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
    }
    return `${text.length}:${hash}`;
  }

  function readCloudHash(key){
    return readMeta().cloudHashes?.[key] || null;
  }

  function rememberCloudHash(key, value){
    const meta = readMeta();
    meta.cloudHashes = meta.cloudHashes || {};
    meta.cloudHashes[key] = hashValue(value);
    writeMeta(meta);
  }

  function rememberPull(){
    const meta = readMeta();
    meta.lastPullAt = Date.now();
    meta.lastPullPath = location.pathname;
    writeMeta(meta);
  }

  function recentlyPulled(){
    const lastPullAt = Number(readMeta().lastPullAt || 0);
    return lastPullAt && (Date.now() - lastPullAt) < minPullIntervalMs;
  }

  function pendingKeys(){
    try {
      return JSON.parse(localStorage.getItem(PENDING_KEY) || "[]").filter(Boolean);
    } catch(e) {
      return [];
    }
  }

  function writePendingKeys(keys){
    const unique = Array.from(new Set(keys.filter(isTrackedKey)));
    if(unique.length){
      localStorage.setItem(PENDING_KEY, JSON.stringify(unique));
    } else {
      localStorage.removeItem(PENDING_KEY);
    }
  }

  function markPending(key){
    if(!isTrackedKey(key)){ return; }
    writePendingKeys([...pendingKeys(), key]);
  }

  function clearPending(key){
    writePendingKeys(pendingKeys().filter(item => item !== key));
    queuedChanges.delete(key);
  }

  function currentUserMeta(){
    const session = readJson("oa_session");
    return {
      uid: auth?.currentUser?.uid || null,
      email: auth?.currentUser?.email || session?.email || null
    };
  }

  function cleanDoc(value){
    if(value === undefined){ return null; }
    if(value === null || typeof value !== "object"){ return value; }
    if(Array.isArray(value)){ return value.map(cleanDoc); }
    return Object.fromEntries(Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .map(([key, item]) => [key, cleanDoc(item)]));
  }

  function sameJson(a, b){
    return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  }

  function doc(collection, id){
    return db.collection("clinics").doc(clinicId).collection(collection).doc(String(id));
  }

  function appStateDoc(key){
    return doc("appState", stateDocId(key));
  }

  function normalizeList(value){
    return Array.isArray(value) ? value : [];
  }

  function listById(list, spec){
    const map = new Map();
    normalizeList(list).forEach((item, index) => {
      const id = spec.idOf(item) || `${spec.collection}_${index + 1}`;
      if(!id){ return; }
      const normalized = { ...cleanDoc(item), [spec.idField]: String(id), id: String(id) };
      map.set(String(id), normalized);
    });
    return map;
  }

  function deletionIsSafe(key, previousList, nextList, removedIds){
    if(!removedIds.length){ return true; }
    if(!allowExplicitDeletes){ return false; }

    const spec = collectionSpecs[key];
    const previousCount = normalizeList(previousList).length;
    const nextCount = normalizeList(nextList).length;
    const removedCount = removedIds.length;

    if(previousCount <= 0){ return false; }
    if(removedCount <= 2){ return true; }
    if(removedCount > spec.maxDeletes){ return false; }
    if(previousCount >= 20 && (removedCount / previousCount) > spec.maxDeleteRatio){ return false; }
    if(nextCount === 0 && previousCount > 0){ return false; }
    return true;
  }

  function warnBlocked(key, reason, detail){
    console.warn(`OCCHIAPP Firebase: sincronizacion protegida (${key}). ${reason}`, detail || "");
    window.dispatchEvent(new CustomEvent("occhiapp:firebase-sync-blocked", {
      detail: { key, reason, ...detail }
    }));
  }

  async function saveAppState(key, value){
    if(readOnlyMode || !ready || !writeAppStateOnSync){ return false; }
    await appStateDoc(key).set({
      key,
      value,
      route: `${routes.appState}/${stateDocId(key)}`,
      updatedAt: now(),
      updatedBy: currentUserMeta()
    }, { merge: true });
    return true;
  }

  async function remoteAppStateCount(key){
    if(!ready){ return 0; }
    const snap = await appStateDoc(key).get();
    if(!snap.exists){ return 0; }
    const value = snap.data()?.value;
    return Array.isArray(value) ? value.length : 0;
  }

  async function canWriteWholeAppState(key, nextList, previousList, blockedDelete){
    if(!isListKey(key)){ return true; }
    if(blockedDelete){ return false; }
    const nextCount = normalizeList(nextList).length;
    const previousCount = normalizeList(previousList).length;

    if(previousCount && nextCount < previousCount){
      const removed = previousCount - nextCount;
      if(!deletionIsSafe(key, previousList, nextList, Array.from({ length: removed }, (_, i) => i))){
        return false;
      }
    }

    if(!previousCount){
      const remoteCount = await remoteAppStateCount(key);
      if(remoteCount >= 20 && nextCount < remoteCount * 0.85){
        warnBlocked(key, "appState no se sobrescribio porque el local parece incompleto.", {
          localCount: nextCount,
          remoteCount
        });
        return false;
      }
    }
    return true;
  }

  function patientFinanceWrites(patient, patientId){
    const writes = [];
    normalizeList(patient.finanzas).forEach((movement, index) => {
      const folio = movement?.folio || `${patientId}_${index + 1}`;
      writes.push({
        type: "set",
        ref: doc("financeMovements", folio),
        data: {
          ...cleanDoc(movement),
          id: String(folio),
          patientId: String(patientId),
          clinicId,
          updatedAt: now(),
          updatedBy: currentUserMeta()
        }
      });
    });
    return writes;
  }

  async function commitWrites(writes){
    if(!writes.length){ return 0; }
    const chunkSize = 420;
    for(let i = 0; i < writes.length; i += chunkSize){
      const batch = db.batch();
      const chunk = writes.slice(i, i + chunkSize);
      chunk.forEach(write => {
        if(write.type === "delete"){
          batch.delete(write.ref);
        } else {
          batch.set(write.ref, cleanDoc(write.data), { merge: true });
        }
      });
      await batch.commit();
    }
    return writes.length;
  }

  async function syncListKeyToCloud(key, nextValue, previousValue){
    if(readOnlyMode || !ready || !isListKey(key)){ return false; }

    const spec = collectionSpecs[key];
    const nextList = normalizeList(nextValue);
    const previousList = normalizeList(previousValue);
    const nextMap = listById(nextList, spec);
    const previousMap = listById(previousList, spec);
    const writes = [];
    const removedIds = [];

    nextMap.forEach((item, id) => {
      const previous = previousMap.get(id);
      if(previous && sameJson(previous, item)){ return; }
      writes.push({
        type: "set",
        ref: doc(spec.collection, id),
        data: {
          ...item,
          clinicId,
          updatedAt: now(),
          updatedBy: currentUserMeta()
        }
      });

      if(key === "occhiapp_pacientes"){
        writes.push(...patientFinanceWrites(item, id));
      }
    });

    previousMap.forEach((item, id) => {
      if(!nextMap.has(id)){ removedIds.push(id); }
    });

    const canDelete = deletionIsSafe(key, previousList, nextList, removedIds);
    if(canDelete){
      removedIds.forEach(id => {
        writes.push({ type: "delete", ref: doc(spec.collection, id) });
      });
    } else if(removedIds.length){
      warnBlocked(key, `se bloquearon ${removedIds.length} eliminaciones automaticas.`, {
        removedIds: removedIds.slice(0, 12),
        previousCount: previousList.length,
        nextCount: nextList.length
      });
    }

    const written = await commitWrites(writes);
    const blockedDelete = !canDelete && removedIds.length > 0;
    const canWriteAppState = await canWriteWholeAppState(key, nextList, previousList, blockedDelete);
    if(canWriteAppState){
      await saveAppState(key, nextList);
      rememberCloudHash(key, nextList);
    }

    clearPending(key);
    return written > 0 || canWriteAppState;
  }

  async function syncSimpleKeyToCloud(key, value){
    if(readOnlyMode || !ready){ return false; }
    const nextHash = hashValue(value);
    if(readCloudHash(key) === nextHash){
      clearPending(key);
      return false;
    }

    await saveAppState(key, value);

    if(key === "productos_counter" || key.startsWith("occhiapp_folio_")){
      const id = key.replace(/^occhiapp_/, "");
      await doc("counters", id).set({
        key,
        value,
        clinicId,
        updatedAt: now(),
        updatedBy: currentUserMeta()
      }, { merge: true });
    }

    rememberCloudHash(key, value);
    clearPending(key);
    return true;
  }

  async function syncKeyToCloud(key, change){
    if(readOnlyMode || !ready || !isTrackedKey(key)){ return false; }
    const queued = change || queuedChanges.get(key) || null;
    const value = queued ? parseStorageValue(queued.newValue) : readStorageValue(key);
    const previous = queued ? parseStorageValue(queued.oldValue) : null;

    if(value === null || value === undefined){
      clearPending(key);
      return false;
    }

    if(isListKey(key)){
      return syncListKeyToCloud(key, value, previous);
    }

    return syncSimpleKeyToCloud(key, value);
  }

  async function syncKeyFromCloud(key){
    if(!ready || !isTrackedKey(key)){ return false; }
    const snap = await appStateDoc(key).get();
    if(!snap.exists){ return false; }
    const value = snap.data().value;
    applyingRemote = true;
    try {
      localStorage.setItem(key, typeof value === "string" ? value : JSON.stringify(value));
    } finally {
      applyingRemote = false;
    }
    window.dispatchEvent(new CustomEvent("occhiapp:data-sync", { detail: { key, value } }));
    rememberCloudHash(key, value);
    return true;
  }

  async function appStateFromCloud(){
    const result = {};
    const snap = await db.collection("clinics").doc(clinicId).collection("appState").get();

    snap.forEach(item => {
      const data = item.data() || {};
      const key = data.key || decodeURIComponent(item.id || "");
      if(key && isTrackedKey(key)){
        result[key] = data.value;
      }
    });

    return result;
  }

  async function collectionToArray(key){
    const spec = collectionSpecs[key];
    const snap = await db.collection("clinics").doc(clinicId).collection(spec.collection).get();
    const list = [];
    snap.forEach(item => {
      const data = item.data() || {};
      const id = data[spec.idField] || data.id || item.id;
      list.push(cleanDoc({ ...data, [spec.idField]: id, id }));
    });
    return list;
  }

  async function countersFromCloud(){
    const result = {};
    const snap = await db.collection("clinics").doc(clinicId).collection("counters").get();
    snap.forEach(item => {
      const data = item.data() || {};
      if(data.key){ result[data.key] = data.value; }
    });
    return result;
  }

  function setLocalCache(key, value){
    const next = typeof value === "string" ? value : JSON.stringify(value);
    const current = localStorage.getItem(key);
    if(current === next){ return false; }
    localStorage.setItem(key, next);
    return true;
  }

  function keysInStorage(){
    const keys = [];
    for(let i = 0; i < localStorage.length; i += 1){
      const key = localStorage.key(i);
      if(key && isTrackedKey(key)){ keys.push(key); }
    }
    return Array.from(new Set([...exactKeys, ...keys]));
  }

  function hydrateFromState(nextState){
    let changed = false;
    applyingRemote = true;
    try {
      Object.entries(nextState).forEach(([key, value]) => {
        if(!isTrackedKey(key)){ return; }
        changed = setLocalCache(key, value) || changed;
        rememberCloudHash(key, value);
      });
    } finally {
      applyingRemote = false;
    }
    return changed;
  }

  async function syncAllToCloud(){
    if(readOnlyMode || !ready){ return false; }
    const keys = keysInStorage().filter(key => localStorage.getItem(key) !== null);
    await Promise.all(keys.map(key => syncKeyToCloud(key)));
    window.dispatchEvent(new CustomEvent("occhiapp:firebase-sync-ok", {
      detail: { direction: "push", keys }
    }));
    return true;
  }

  async function syncPendingToCloud(){
    if(readOnlyMode || !ready){ return false; }
    const keys = pendingKeys().filter(key => localStorage.getItem(key) !== null);
    if(!keys.length){ return false; }
    await Promise.all(keys.map(key => syncKeyToCloud(key)));
    return true;
  }

  async function syncAllFromCloud(options = {}){
    if(!ready){ return false; }
    if(pullInFlight){ return pullInFlight; }

    pullInFlight = (async () => {
      if(pushPendingBeforePull){
        await syncPendingToCloud();
      }
      if(!options.force && recentlyPulled()){
        return false;
      }

      let nextState = await appStateFromCloud();
      let usedCollectionFallback = false;

      if(!Object.keys(nextState).length || syncConfig.pullMode === "collections"){
        const [patients, appointments, inventory, counters] = await Promise.all([
          collectionToArray("occhiapp_pacientes"),
          collectionToArray("occhiapp_agenda"),
          collectionToArray("productos"),
          countersFromCloud()
        ]);

        usedCollectionFallback = true;
        nextState = {
          ...nextState,
          occhiapp_pacientes: patients,
          occhiapp_agenda: appointments,
          productos: inventory,
          ...counters
        };
      } else if(preferLargestPatientsSource){
        const patients = await collectionToArray("occhiapp_pacientes");
        const appStatePatients = Array.isArray(nextState.occhiapp_pacientes) ? nextState.occhiapp_pacientes : [];
        if(patients.length > appStatePatients.length){
          nextState.occhiapp_pacientes = patients;
          usedCollectionFallback = true;
        }
      }

      const changed = hydrateFromState(nextState);

      if(usedCollectionFallback && repairAppStateFromCollections && syncConfig.pullMode !== "collections"){
        await Promise.all(Object.entries(nextState)
          .filter(([key]) => isTrackedKey(key))
          .map(([key, value]) => saveAppState(key, value).then(() => rememberCloudHash(key, value)))
        );
      }

      rememberPull();
      window.dispatchEvent(new CustomEvent("occhiapp:data-sync-all", {
        detail: { direction: "pull", changed, keys: Object.keys(nextState) }
      }));
      return changed;
    })();

    try {
      return await pullInFlight;
    } finally {
      pullInFlight = null;
    }
  }

  function mergeQueuedChange(key, oldValue, newValue){
    const previous = queuedChanges.get(key);
    queuedChanges.set(key, {
      oldValue: previous ? previous.oldValue : oldValue,
      newValue
    });
  }

  function scheduleSync(key, oldValue, newValue){
    if(!ready || !syncConfig.autoPushOnWrite || applyingRemote || readOnlyMode || !isTrackedKey(key)){ return; }
    markPending(key);
    mergeQueuedChange(key, oldValue, newValue);
    clearTimeout(pending.get(key));
    pending.set(key, setTimeout(() => {
      syncKeyToCloud(key).catch(err => {
        console.warn("Firebase sync:", err);
        window.dispatchEvent(new CustomEvent("occhiapp:firebase-sync-error", {
          detail: { key, error: err }
        }));
      });
      pending.delete(key);
    }, pushDebounceMs));
  }

  function patchLocalStorage(){
    if(window.__occhiFirebasePatched){ return; }
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value){
      const storageKey = String(key);
      const current = this === localStorage ? localStorage.getItem(storageKey) : null;
      originalSetItem.call(this, key, value);
      if(this === localStorage){
        if(current === String(value)){ return; }
        scheduleSync(storageKey, current, String(value));
      }
    };
    window.__occhiFirebasePatched = true;
  }

  function init(){
    patchLocalStorage();

    if(!hasFirebaseConfig || !hasFirebaseSdk){
      window.OcchiFirebase.status = hasFirebaseConfig ? "sdk-missing" : "not-configured";
      return false;
    }

    if(!window.firebase.apps.length){
      window.firebase.initializeApp(firebaseConfig);
    }

    auth = window.firebase.auth ? window.firebase.auth() : null;

    if(!dataSyncEnabled){
      db = null;
      ready = false;
      window.OcchiFirebase.status = auth ? "auth-only" : "auth-unavailable";
      return true;
    }

    db = window.firebase.firestore();
    ready = true;
    window.OcchiFirebase.status = "ready";

    if(syncConfig.autoPullOnLoad && !auth){
      syncAllFromCloud({ force: true }).catch(err => console.warn("Firebase pull:", err));
    }

    return true;
  }

  window.OcchiFirebase = {
    routes,
    status: "loading",
    get ready(){ return ready; },
    get authOnly(){ return authOnlyMode; },
    get dataSyncEnabled(){ return dataSyncEnabled; },
    get clinicId(){ return clinicId; },
    init,
    syncKeyToCloud,
    flushKey: syncKeyToCloud,
    syncKeyFromCloud,
    syncAllToCloud,
    syncAllFromCloud,
    syncPendingToCloud,
    migrateLocalToFirebase: syncAllToCloud
  };

  document.addEventListener("DOMContentLoaded", init);
})();
