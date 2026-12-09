// Arranque, sesión y navegación. Las funciones viven en js/.
import { auth, db, DOMINIO } from "./js/firebase.js";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut }
  from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, pantalla, setPerfil, perfil, esLider } from "./js/util.js";
import { iniciarTema } from "./js/tema.js";
import { iniciarAnuncios, detenerAnuncios } from "./js/anuncios.js";
import { iniciarTelefonos, detenerTelefonos } from "./js/telefonos.js";
import { iniciarPreinventarios, detenerPreinventarios } from "./js/preinventarios.js";
import { iniciarLider, detenerLider } from "./js/lider.js";
import { iniciarHorario, detenerHorario } from "./js/horario.js";
import { iniciarCortes, detenerCortes } from "./js/cortes.js";
import { iniciarSugerencias, detenerSugerencias } from "./js/sugerencias.js";
import { iniciarBitacora, detenerBitacora } from "./js/bitacora.js";

iniciarTema();

/* ---------- PWA / modo sin conexión ---------- */
if ("serviceWorker" in navigator) {
  addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" })
      .catch(x => console.error("No se pudo activar el modo sin conexión.", x));
  });
}

/* ---------- Mensajes de acceso ---------- */
function mensajeAuth(code) {
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Usuario o contraseña incorrectos.";
    case "auth/too-many-requests":
      return "Demasiados intentos. Espera unos minutos e intenta de nuevo.";
    case "auth/network-request-failed":
      return "No hay conexión. Para entrar por primera vez necesitas internet.";
    case "auth/unauthorized-domain":
      return "Este sitio no está autorizado en Firebase. Agrega el dominio en Authentication → Settings → Authorized domains.";
    default:
      return "No se pudo entrar. Intenta de nuevo.";
  }
}

/* ---------- Estado de red ---------- */
const actualizarRed = () => { $("aviso-red").hidden = navigator.onLine; };
addEventListener("online", actualizarRed);
addEventListener("offline", actualizarRed);
actualizarRed();

/* ---------- Navegación entre secciones ---------- */
function irA(vista) {
  document.querySelectorAll("[data-vista]").forEach(s => {
    s.hidden = s.dataset.vista !== vista;
  });
  document.querySelectorAll("[data-ir]").forEach(b => {
    const activa = b.dataset.ir === vista;
    b.classList.toggle("activa", activa);
    if (activa) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  scrollTo({ top: 0 });
}

document.addEventListener("click", e => {
  const tab = e.target.closest("[data-ir]");
  if (tab && !tab.disabled) irA(tab.dataset.ir);
});

/* ---------- Login / sesión ---------- */
$("form-login").addEventListener("submit", async e => {
  e.preventDefault();
  const usuario = $("usuario").value.trim().toLowerCase();
  const err = $("login-error");
  err.hidden = true;

  if (!/^[a-z0-9._-]{2,30}$/.test(usuario)) {
    err.textContent = "El usuario solo puede tener letras, números, punto, guion y guion bajo.";
    err.hidden = false;
    return;
  }

  $("btn-login").disabled = true;
  try {
    await signInWithEmailAndPassword(auth, `${usuario}@${DOMINIO}`, $("clave").value);
  } catch (x) {
    err.textContent = mensajeAuth(x.code);
    err.hidden = false;
  } finally {
    $("btn-login").disabled = false;
  }
});

document.addEventListener("click", e => {
  if (e.target.closest("[data-accion='salir']")) signOut(auth);
});

onAuthStateChanged(auth, async user => {
  detenerAnuncios();
  detenerTelefonos();
  detenerPreinventarios();
  detenerLider();
  detenerHorario();
  detenerCortes();
  detenerSugerencias();
  detenerBitacora();
  setPerfil(null);
  document.body.classList.remove("en-app");
  $("clave").value = "";

  if (!user) { pantalla("login"); return; }

  pantalla("carga");
  try {
    const snap = await getDoc(doc(db, "usuarios", user.uid));
    if (!snap.exists()) { pantalla("sinrol"); return; }
    setPerfil(snap.data());
    iniciar();
  } catch (x) {
    console.error(x);
    pantalla("error");
  }
});

function iniciar() {
  const nombre = perfil?.nombre || "Usuario";
  $("nombre-usuario").textContent = nombre;
  $("rol-usuario").textContent = esLider() ? "Líder" : "Empleado";
  $("avatar-usuario").textContent = (nombre.trim()[0] || "U").toUpperCase();

  // La líder lleva el avatar en rojo; el empleado, en tinta.
  $("avatar-usuario").classList.toggle("lider", esLider());

  document.querySelectorAll(".solo-lider").forEach(el => { el.hidden = !esLider(); });
  document.querySelectorAll(".solo-empleado").forEach(el => { el.hidden = esLider(); });
  document.body.classList.add("en-app");
  pantalla("app");
  irA("inicio");
  iniciarAnuncios();
  iniciarTelefonos();
  iniciarPreinventarios();
  iniciarLider();
  iniciarHorario();
  iniciarCortes();
  iniciarSugerencias();
  iniciarBitacora();
}
