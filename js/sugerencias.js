// Comentarios y sugerencias. El autor ve las suyas; la líder ve todas y responde.
import { db, auth } from "./firebase.js";
import {
  collection, doc, addDoc, updateDoc, query, where, orderBy, limit,
  onSnapshot, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, aviso, esLider, perfil, fecha, estadoVacio } from "./util.js";
import { registrarAccion } from "./bitacora.js";

let uid = null;
let desuscribir = null;
let sugerencias = [];
let respondiendo = null;

/* ---------- Ciclo de vida ---------- */
export function iniciarSugerencias() {
  detenerSugerencias();
  uid = auth.currentUser?.uid || null;
  if (!uid) return;

  const q = esLider()
    ? query(collection(db, "sugerencias"), orderBy("fecha", "desc"), limit(100))
    : query(collection(db, "sugerencias"), where("autorUid", "==", uid));

  desuscribir = onSnapshot(q, snap => {
    sugerencias = snap.docs.map(d => ({
      id: d.id,
      pendiente: d.metadata.hasPendingWrites,
      ...d.data({ serverTimestamps: "estimate" })
    }));
    sugerencias.sort((a, b) => (b.fecha?.toMillis?.() || 0) - (a.fecha?.toMillis?.() || 0));
    render();
  }, err => {
    console.error(err);
    aviso("No se pudieron cargar las sugerencias.");
  });
}

export function detenerSugerencias() {
  desuscribir?.();
  desuscribir = null;
  sugerencias = [];
  uid = null;
}

/* ---------- Lista ---------- */
function render() {
  const lista = $("lista-sugerencias");
  if (!lista) return;

  const nuevas = sugerencias.filter(s => s.estado === "nueva").length;

  $("sugerencias-resumen").textContent = esLider()
    ? `${sugerencias.length} ${sugerencias.length === 1 ? "sugerencia" : "sugerencias"} · ${nuevas} nuevas`
    : `${sugerencias.length} ${sugerencias.length === 1 ? "enviada" : "enviadas"}`;

  $("sugerencias-detalle").textContent = esLider()
    ? (nuevas ? `${nuevas} por atender` : "Todo atendido")
    : "Tus comentarios y sus respuestas";

  lista.replaceChildren();

  if (!sugerencias.length) {
    lista.append(estadoVacio(
      "sobre",
      "Todavía no hay sugerencias",
      esLider()
        ? "Cuando el equipo envíe una, aparecerá aquí."
        : "Envía la primera con el botón Enviar sugerencia."
    ));
    return;
  }

  sugerencias.forEach(s => lista.append(tarjeta(s)));
}

function tarjeta(s) {
  const card = document.createElement("article");
  card.className = "sugerencia" + (s.estado === "atendida" ? " atendida" : "");

  const cab = document.createElement("div");
  cab.className = "sugerencia-cab";

  const titulo = document.createElement("div");
  titulo.className = "sugerencia-titulo";

  const autor = document.createElement("strong");
  autor.textContent = esLider() ? (s.autorNombre || "Empleado") : "Tu sugerencia";

  const meta = document.createElement("span");
  meta.className = "meta";
  meta.textContent = fecha(s.fecha);

  titulo.append(autor, meta);

  const estado = document.createElement("span");
  estado.className = "badge " + (s.estado === "atendida" ? "verde" : "amarillo");
  estado.textContent = s.estado === "atendida" ? "Atendida" : "Nueva";

  cab.append(titulo, estado);

  const texto = document.createElement("p");
  texto.className = "sugerencia-texto";
  texto.textContent = s.texto || "";

  card.append(cab, texto);

  if (s.respuesta) {
    const respuesta = document.createElement("div");
    respuesta.className = "sugerencia-respuesta";

    const etiqueta = document.createElement("span");
    etiqueta.className = "resumen-etiqueta";
    etiqueta.textContent = "Respuesta de la líder";

    const cuerpo = document.createElement("p");
    cuerpo.textContent = s.respuesta;

    respuesta.append(etiqueta, cuerpo);
    card.append(respuesta);
  }

  if (esLider()) {
    const acciones = document.createElement("div");
    acciones.className = "sugerencia-acciones";

    const responder = document.createElement("button");
    responder.type = "button";
    responder.className = "primario chico";
    responder.textContent = s.respuesta ? "Editar respuesta" : "Responder";
    responder.onclick = () => abrirRespuesta(s);

    acciones.append(responder);

    if (s.estado === "nueva") {
      const atender = document.createElement("button");
      atender.type = "button";
      atender.className = "secundario chico";
      atender.textContent = "Marcar atendida";
      atender.onclick = () => marcarAtendida(s);
      acciones.append(atender);
    }

    card.append(acciones);
  }

  return card;
}

/* ---------- Alta ---------- */
function abrirFormulario() {
  $("sugerencia-texto").value = "";
  $("sugerencia-error").hidden = true;
  $("dlg-sugerencia").showModal();
  $("sugerencia-texto").focus();
}

$("btn-nueva-sugerencia").onclick = () => abrirFormulario();
$("cancelar-sugerencia").onclick = () => $("dlg-sugerencia").close();

$("form-sugerencia").addEventListener("submit", e => {
  e.preventDefault();
  const user = auth.currentUser;
  if (!user) return;

  const texto = $("sugerencia-texto").value.trim();
  const err = $("sugerencia-error");
  err.hidden = true;

  if (!texto) {
    err.textContent = "Escribe tu comentario o sugerencia.";
    err.hidden = false;
    return;
  }

  $("dlg-sugerencia").close();
  aviso(navigator.onLine
    ? "Enviando sugerencia…"
    : "Guardado en el teléfono. Se enviará cuando haya internet.");

  addDoc(collection(db, "sugerencias"), {
    autorUid: user.uid,
    autorNombre: perfil?.nombre || "",
    texto,
    fecha: serverTimestamp(),
    estado: "nueva",
    respuesta: "",
    respondidoPor: "",
    respondidoEn: null
  }).then(() => {
    registrarAccion("sugerencia", "Envió una sugerencia");
    aviso("Sugerencia enviada.");
  }).catch(x => {
    console.error(x);
    if (!$("dlg-sugerencia").open) $("dlg-sugerencia").showModal();
    aviso(x?.code === "permission-denied"
      ? "Firebase rechazó la sugerencia. Verifica que las reglas de Firestore estén publicadas."
      : "No se pudo enviar la sugerencia. Revisa tu conexión e intenta de nuevo.");
  });
});

/* ---------- Respuesta de la líder ---------- */
function abrirRespuesta(s) {
  respondiendo = s.id;
  $("respuesta-original").textContent = s.texto || "";
  $("respuesta-texto").value = s.respuesta || "";
  $("respuesta-error").hidden = true;
  $("dlg-respuesta").showModal();
  $("respuesta-texto").focus();
}

$("cancelar-respuesta").onclick = () => {
  respondiendo = null;
  $("dlg-respuesta").close();
};

$("form-respuesta").addEventListener("submit", e => {
  e.preventDefault();
  if (!esLider() || !respondiendo) return;

  const texto = $("respuesta-texto").value.trim();
  const err = $("respuesta-error");
  err.hidden = true;

  if (!texto) {
    err.textContent = "Escribe una respuesta.";
    err.hidden = false;
    return;
  }

  const id = respondiendo;
  respondiendo = null;
  $("dlg-respuesta").close();

  updateDoc(doc(db, "sugerencias", id), {
    estado: "atendida",
    respuesta: texto,
    respondidoPor: perfil?.nombre || "",
    respondidoEn: serverTimestamp()
  }).then(() => {
    registrarAccion("sugerencia", "Respondió una sugerencia");
    aviso("Respuesta guardada.");
  }).catch(x => {
    console.error(x);
    aviso(x?.code === "permission-denied"
      ? "Firebase rechazó la respuesta. Verifica que las reglas estén publicadas."
      : "No se pudo guardar la respuesta.");
  });
});

function marcarAtendida(s) {
  updateDoc(doc(db, "sugerencias", s.id), {
    estado: "atendida",
    respondidoPor: perfil?.nombre || "",
    respondidoEn: serverTimestamp()
  }).then(() => {
    registrarAccion("sugerencia", `Marcó atendida una sugerencia de ${s.autorNombre || "un empleado"}`);
    aviso("Sugerencia marcada como atendida.");
  }).catch(x => {
    console.error(x);
    aviso("No se pudo marcar la sugerencia.");
  });
}
