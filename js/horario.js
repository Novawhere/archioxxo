// Horario de la semana: la líder publica una imagen; todo el personal la consulta.
import { db, auth } from "./firebase.js";
import {
  collection, doc, query, orderBy, limit, onSnapshot,
  getDoc, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, aviso, esLider, perfil, fecha } from "./util.js";
import {
  comprimirImagen, visorCargando, visorImagen, visorError
} from "./imagenes.js";
import { registrarAccion } from "./bitacora.js";

let desuscribir = null;
let actual = null;
let foto = null;
let procesando = false;
let versionEditor = 0;

/* ---------- Ciclo de vida ---------- */
export function iniciarHorario() {
  detenerHorario();

  const q = query(collection(db, "horarios"), orderBy("creado", "desc"), limit(1));
  desuscribir = onSnapshot(q, snap => {
    if (snap.empty) {
      actual = null;
      render();
      return;
    }
    const d = snap.docs[0];
    actual = { id: d.id, ...d.data({ serverTimestamps: "estimate" }) };
    render();
  }, err => {
    console.error(err);
    aviso("No se pudo cargar el horario.");
  });
}

export function detenerHorario() {
  desuscribir?.();
  desuscribir = null;
  actual = null;
}

/* ---------- Vista ---------- */
function render() {
  const ver = $("horario-ver");
  const img = $("horario-thumb");
  const semana = $("horario-semana");
  const vacio = $("horario-vacio");
  const resumen = $("horario-resumen");
  if (!ver || !img || !semana || !vacio || !resumen) return;

  if (!actual) {
    ver.hidden = true;
    semana.hidden = true;
    vacio.hidden = false;
    resumen.textContent = "Sin horario publicado";
    img.removeAttribute("src");
    ver.onclick = null;
    return;
  }

  vacio.hidden = true;
  ver.hidden = false;
  semana.hidden = false;
  img.src = actual.thumb || "";
  img.alt = `Horario ${actual.semana || "de la semana"}`;
  semana.textContent = [actual.semana, fecha(actual.creado)].filter(Boolean).join(" · ");
  resumen.textContent = actual.semana || "Horario de la semana";
  ver.onclick = () => abrirVisor(actual);
}

async function abrirVisor(h) {
  const alt = h.semana || "Horario de la semana";
  visorCargando(alt);
  try {
    if (!h.imagenId) throw new Error("El horario no tiene imagen.");
    const snap = await getDoc(doc(db, "horarios", h.id, "imagenes", h.imagenId));
    if (!snap.exists()) throw new Error("La imagen ya no está disponible.");
    visorImagen(snap.data().datos, alt);
  } catch (x) {
    console.error(x);
    visorError("No se pudo cargar el horario. Revisa tu conexión.");
  }
}

/* ---------- Publicación (solo líder) ---------- */
function abrirFormulario() {
  if (!esLider()) return;
  versionEditor++;
  foto = null;
  procesando = false;
  $("horario-semana-input").value = "";
  $("horario-archivo").value = "";
  $("horario-error").hidden = true;
  $("horario-aviso").textContent = "Una sola imagen. Se comprime antes de guardar.";
  renderPreview();
  actualizarBoton();
  $("dlg-horario").showModal();
}

function renderPreview() {
  const caja = $("horario-preview");
  caja.replaceChildren();

  if (!foto) return;

  const cont = document.createElement("div");
  cont.className = "preview-imagen";

  const img = document.createElement("img");
  img.src = foto.thumb;
  img.alt = "";
  if (foto.ancho) img.width = foto.ancho;
  if (foto.alto) img.height = foto.alto;

  const quitar = document.createElement("button");
  quitar.type = "button";
  quitar.className = "quitar-imagen";
  quitar.setAttribute("aria-label", "Quitar imagen del horario");
  quitar.textContent = "×";
  quitar.onclick = () => {
    foto = null;
    renderPreview();
  };

  cont.append(img, quitar);
  caja.append(cont);
}

function actualizarBoton() {
  const boton = $("btn-guardar-horario");
  if (procesando) {
    boton.disabled = true;
    boton.textContent = "Preparando imagen…";
    return;
  }
  boton.disabled = false;
  boton.textContent = "Publicar";
}

$("horario-archivo").addEventListener("change", async e => {
  const archivo = e.target.files?.[0];
  e.target.value = "";
  if (!archivo || procesando) return;

  const version = versionEditor;
  procesando = true;
  actualizarBoton();
  $("horario-aviso").textContent = "Preparando imagen…";

  try {
    const preparada = await comprimirImagen(archivo);
    if (version !== versionEditor) return;
    foto = preparada;
    renderPreview();
    $("horario-aviso").textContent = "Imagen lista. Revisa que se lea bien antes de publicar.";
  } catch (x) {
    console.error(x);
    if (version === versionEditor) $("horario-aviso").textContent = x.message || "No se pudo preparar la imagen.";
  } finally {
    if (version === versionEditor) {
      procesando = false;
      actualizarBoton();
    }
  }
});

$("btn-publicar-horario").onclick = () => abrirFormulario();
$("cancelar-horario").onclick = () => {
  versionEditor++;
  $("dlg-horario").close();
};

$("dlg-horario").addEventListener("close", () => {
  versionEditor++;
  procesando = false;
});

$("form-horario").addEventListener("submit", e => {
  e.preventDefault();
  if (!esLider()) return;

  const err = $("horario-error");
  err.hidden = true;

  if (procesando) {
    err.textContent = "Espera a que termine de prepararse la imagen.";
    err.hidden = false;
    return;
  }
  if (!foto) {
    err.textContent = "Elige la imagen del horario.";
    err.hidden = false;
    return;
  }

  const user = auth.currentUser;
  if (!user) return;

  const semana = $("horario-semana-input").value.trim() || "Horario de la semana";
  const ref = doc(collection(db, "horarios"));
  const lote = writeBatch(db);

  lote.set(ref, {
    semana,
    thumb: foto.thumb,
    ancho: foto.ancho,
    alto: foto.alto,
    imagenId: foto.id,
    creado: serverTimestamp(),
    creadoPor: user.uid,
    autor: perfil?.nombre || "Líder"
  });

  lote.set(doc(db, "horarios", ref.id, "imagenes", foto.id), {
    datos: foto.completo,
    tipo: "image/jpeg",
    ancho: foto.anchoCompleto,
    alto: foto.altoCompleto,
    creado: serverTimestamp()
  });

  $("dlg-horario").close();
  aviso(navigator.onLine
    ? "Publicando horario…"
    : "Guardado en el teléfono. Se enviará cuando haya internet.");

  lote.commit().then(() => {
    registrarAccion("horario", `Publicó el horario: ${semana}`);
    aviso("Horario publicado.");
  }).catch(x => {
    console.error(x);
    if (!$("dlg-horario").open) $("dlg-horario").showModal();
    actualizarBoton();
    aviso(x?.code === "permission-denied"
      ? "Firebase rechazó el horario. Verifica que las reglas de Firestore estén publicadas."
      : "No se pudo publicar el horario. Revisa tu conexión e intenta de nuevo.");
  });
});
