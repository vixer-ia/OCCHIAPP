/*
  Configuracion Firebase de OCCHIAPP.

  Cuando tengas creado el proyecto en Firebase:
  1. Copia aqui los datos de configuracion de la app web.
  2. Cambia enabled a true.
  3. Ajusta clinicId si quieres separar datos por consultorio.
*/

window.OCCHIAPP_FIREBASE_CONFIG = {
  enabled: true,
  clinicId: "occhiapp",
  firebase: {
    apiKey: "AIzaSyCyQPi1sp7MpXyGZN1DHUgRXe1j2Or6Gqc",
    authDomain: "occhiapp.firebaseapp.com",
    projectId: "occhiapp",
    storageBucket: "occhiapp.firebasestorage.app",
    messagingSenderId: "646796359603",
    appId: "1:646796359603:web:72dfdf8d98edeee21dfdc6",
    measurementId: "G-ECECXETKFC"
  },
  sync: {
    authOnlyMode: false,
    dataSyncEnabled: true,
    autoPushOnWrite: true,
    autoPullOnLoad: true,
    sourceOfTruth: "firebase",
    pullMode: "appState",
    minPullIntervalMs: 300000,
    pushDebounceMs: 2500,
    readOnlyMode: false,
    pushPendingBeforePull: false,
    repairAppStateFromCollections: false,
    preferLargestPatientsSource: false,
    writeAppStateOnSync: true,
    allowExplicitDeletes: true,
    maxPatientDeletesPerSync: 5,
    maxPatientDeleteRatio: 0.15,
    maxInventoryDeletesPerSync: 10,
    maxInventoryDeleteRatio: 0.25,
    maxAppointmentDeletesPerSync: 10,
    maxAppointmentDeleteRatio: 0.35,
    mirrorCollectionsOnWrite: false,
    pruneCollectionsOnWrite: false
  },
  authorizedUsers: {
    "vixeria9@gmail.com": {
      name: "Marcos Javier Victoria Cervantes",
      role: "Desarrollador"
    },
    "opticov.mx@gmail.com": {
      name: "Sergio Adin Pablo Covarrubias",
      role: "Optometrista"
    }
  }
};
