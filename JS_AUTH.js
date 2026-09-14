/**
 * JS_AUTH.js
 * Autenticacion de OCCHIAPP.
 * - Usa Firebase Authentication cuando esta activo.
 * - Mantiene respaldo local solo para trabajo sin Firebase.
 * - Bloquea paginas internas marcadas con data-protected.
 */

(function(){
  const STORAGE_USERS = "oa_users";
  const STORAGE_SESSION = "oa_session";
  const DASHBOARD_URL = "PANTALLA_PRINCIPAL.html";
  const HOME_URL = "index.html";

  function readUsers(){
    try { return JSON.parse(localStorage.getItem(STORAGE_USERS)) || []; }
    catch(e){ return []; }
  }
  function writeUsers(users){ localStorage.setItem(STORAGE_USERS, JSON.stringify(users)); }
  function getSession(){ try { return JSON.parse(localStorage.getItem(STORAGE_SESSION)); } catch(e){ return null; } }
  function setSession(sessionObj){ localStorage.setItem(STORAGE_SESSION, JSON.stringify(sessionObj)); }
  function clearSession(){ localStorage.removeItem(STORAGE_SESSION); }

  function byId(id){ return document.getElementById(id); }
  function qs(sel, root){ return (root||document).querySelector(sel); }
  function on(el, ev, fn){ if(el){ el.addEventListener(ev, fn); } }
  function isEmail(s){ return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s); }

  function firebaseAuthEnabled(){
    return !!(
      window.OCCHIAPP_FIREBASE_CONFIG?.enabled &&
      window.firebase &&
      window.firebase.auth
    );
  }

  function getFirebaseAuth(){
    return firebaseAuthEnabled() ? window.firebase.auth() : null;
  }

  function userNameFromEmail(email){
    return String(email || "Usuario").split("@")[0] || "Usuario";
  }

  function profileFromEmail(email){
    const normalized = String(email || "").trim().toLowerCase();
    return window.OCCHIAPP_FIREBASE_CONFIG?.authorizedUsers?.[normalized] || null;
  }

  function sessionFromFirebaseUser(user){
    if(!user){ return null; }
    const profile = profileFromEmail(user.email);
    return {
      uid: user.uid,
      name: profile?.name || user.displayName || userNameFromEmail(user.email),
      email: user.email,
      role: profile?.role || "Cuenta autorizada",
      provider: "firebase"
    };
  }

  function firebaseErrorMessage(error){
    const code = error?.code || "";
    console.error("Firebase Auth error:", code, error);
    if(code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found")){
      return "Correo o contraseña incorrectos.";
    }
    if(code.includes("operation-not-allowed")){
      return "El acceso por correo y contraseña no está habilitado en Firebase Authentication.";
    }
    if(code.includes("unauthorized-domain")){
      return "Este dominio todavía no está autorizado en Firebase Authentication.";
    }
    if(code.includes("invalid-api-key") || code.includes("app-not-authorized")){
      return "La configuración de Firebase no coincide con esta app.";
    }
    if(code.includes("too-many-requests")){
      return "Demasiados intentos. Espera un momento e intenta de nuevo.";
    }
    if(code.includes("network-request-failed")){
      return "No hay conexión con Firebase. Revisa internet e intenta de nuevo.";
    }
    if(code.includes("requires-recent-login")){
      return "Por seguridad, cierra sesión e inicia de nuevo antes de cambiar la contraseña.";
    }
    return `No se pudo completar la operación. Código: ${code || "sin código"}.`;
  }

  async function syncFirebaseToLocal(){
    if(window.OcchiFirebase?.authOnly || window.OcchiFirebase?.dataSyncEnabled === false){ return; }
    if(!window.OcchiFirebase?.ready){ return; }
    try {
      const changed = await window.OcchiFirebase.syncAllFromCloud({ force: true });
      if(changed && document.documentElement.hasAttribute("data-protected")){
        const reloadKey = `occhiapp_auth_cloud_reload_${location.pathname}`;
        if(!sessionStorage.getItem(reloadKey)){
          sessionStorage.setItem(reloadKey, "1");
          location.reload();
        }
      }
    } catch(error) {
      console.warn("OCCHIAPP Firebase sync error:", error);
      alert("Entraste correctamente, pero no se pudieron cargar los datos de Firebase. Revisa conexión y reglas de Firestore.");
    }
  }

  function hydrateSession(session){
    if(!session){ return; }
    const values = {
      name: session.name || "Usuario",
      email: session.email || "Cuenta autorizada",
      role: session.role || "Cuenta autorizada"
    };

    document.querySelectorAll("[data-session]").forEach(el => {
      const key = el.getAttribute("data-session");
      el.textContent = values[key] || "";
    });
  }

  function redirectHomeWithNotice(){
    alert("Primero inicia sesión.");
    window.location.href = HOME_URL;
  }

  function handleRegister(root){
    const btn = qs('button, .btn, .btn-pill', root);

    on(btn, "click", function(e){
      e.preventDefault();

      if(firebaseAuthEnabled()){
        alert("Las cuentas autorizadas se crean desde Firebase. Pide al administrador que agregue el correo.");
        return;
      }

      const nameI = qs('input[type="text"]', root);
      const emailI = qs('input[type="email"]', root);
      const passI = qs('input[type="password"]', root);
      const name = (nameI?.value || "").trim();
      const email = (emailI?.value || "").trim().toLowerCase();
      const pass = (passI?.value || "").trim();

      if(!name || !email || !pass){ return alert("Completa nombre, correo y contraseña."); }
      if(!isEmail(email)){ return alert("Correo inválido."); }
      if(pass.length < 6){ return alert("La contraseña debe tener al menos 6 caracteres."); }

      const users = readUsers();
      if(users.some(u => u.email === email)){
        return alert("El correo ya está registrado. Inicia sesión.");
      }
      users.push({ name, email, pass });
      writeUsers(users);

      setSession({ name, email, provider: "local" });
      alert("Cuenta creada. ¡Bienvenido!");
      window.location.href = DASHBOARD_URL;
    });
  }

  function handleLogin(root){
    const emailI = qs('input[type="email"]', root);
    const passI = qs('input[type="password"]', root);
    const btn = qs('button, .btn, .btn-pill', root);

    on(btn, "click", async function(e){
      e.preventDefault();
      const email = (emailI?.value || "").trim().toLowerCase();
      const pass = (passI?.value || "").trim();

      if(!email || !pass){ return alert("Ingresa correo y contraseña."); }
      if(!isEmail(email)){ return alert("Correo inválido."); }

      if(firebaseAuthEnabled()){
        try {
          const credential = await getFirebaseAuth().signInWithEmailAndPassword(email, pass);
          setSession(sessionFromFirebaseUser(credential.user));
          await syncFirebaseToLocal();
          alert("Acceso concedido.");
          window.location.href = DASHBOARD_URL;
        } catch(error) {
          alert(firebaseErrorMessage(error));
        }
        return;
      }

      const users = readUsers();
      const user = users.find(u => u.email === email && u.pass === pass);
      if(!user){ return alert("Credenciales incorrectas."); }

      setSession({ name: user.name, email: user.email, provider: "local" });
      alert("Acceso concedido.");
      window.location.href = DASHBOARD_URL;
    });
  }

  function wireLogout(){
    const btnById = byId("btnLogout");
    const btnsData = document.querySelectorAll('[data-action="logout"]');
    const all = [...(btnById ? [btnById] : []), ...btnsData];

    all.forEach(btn => on(btn, "click", async function(e){
      e.preventDefault();
      try {
        if(firebaseAuthEnabled()){
          await getFirebaseAuth().signOut();
        }
      } finally {
        clearSession();
        alert("Sesión cerrada.");
        window.location.href = HOME_URL;
      }
    }));
  }

  function wirePasswordChange(){
    const form = byId("passwordChangeForm");
    if(!form){ return; }

    on(form, "submit", async function(e){
      e.preventDefault();

      const currentI = byId("currentPassword");
      const newI = byId("newPassword");
      const confirmI = byId("confirmPassword");
      const current = (currentI?.value || "").trim();
      const next = (newI?.value || "").trim();
      const confirm = (confirmI?.value || "").trim();

      if(!current || !next || !confirm){
        alert("Completa todos los campos.");
        return;
      }
      if(next.length < 6){
        alert("La nueva contraseña debe tener al menos 6 caracteres.");
        return;
      }
      if(next !== confirm){
        alert("La nueva contraseña y la confirmación no coinciden.");
        return;
      }

      if(firebaseAuthEnabled()){
        const auth = getFirebaseAuth();
        const user = auth.currentUser;
        if(!user?.email){
          redirectHomeWithNotice();
          return;
        }
        try {
          const credential = window.firebase.auth.EmailAuthProvider.credential(user.email, current);
          await user.reauthenticateWithCredential(credential);
          await user.updatePassword(next);
          form.reset();
          alert("Contraseña actualizada.");
        } catch(error) {
          alert(firebaseErrorMessage(error));
        }
        return;
      }

      const session = getSession();
      if(!session?.email){
        redirectHomeWithNotice();
        return;
      }

      const users = readUsers();
      const index = users.findIndex(u => u.email === session.email);
      if(index < 0){
        alert("No se encontró la cuenta activa.");
        return;
      }
      if(users[index].pass !== current){
        alert("La contraseña actual no es correcta.");
        return;
      }

      users[index].pass = next;
      writeUsers(users);
      form.reset();
      alert("Contraseña actualizada.");
    });
  }

  function guardProtected(){
    const needAuth = document.documentElement.hasAttribute("data-protected");

    if(firebaseAuthEnabled()){
      getFirebaseAuth().onAuthStateChanged(user => {
        if(user){
          const session = sessionFromFirebaseUser(user);
          setSession(session);
          hydrateSession(session);
          syncFirebaseToLocal();
          return;
        }

        clearSession();
        if(needAuth){
          redirectHomeWithNotice();
        }
      });
      return;
    }

    const session = getSession();
    if(needAuth && !session){
      redirectHomeWithNotice();
      return;
    }
    hydrateSession(session);
  }

  document.addEventListener("DOMContentLoaded", function(){
    const loginForm = byId("loginForm");
    const registerForm = byId("registerForm");

    if(loginForm){ handleLogin(loginForm); }
    if(registerForm){ handleRegister(registerForm); }

    wireLogout();
    wirePasswordChange();
    guardProtected();
  });
})();
