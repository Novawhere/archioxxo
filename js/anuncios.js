// Anuncios de la pantalla Inicio. Los ve todo el personal; solo la líder los edita.
import { db } from "./firebase.js";
import {
  collection, query, orderBy, onSnapshot, addDoc, updateDoc, deleteDoc, doc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, aviso, fecha, esLider, perfil, estadoVacio } from "./util.js";

let desuscribir = null;
let idBorrar = null;

/* ---------- Lista ---------- */
export function iniciarAnuncios() {
  detenerAnuncios();
  const q = query(collection(db, "anuncios"), orderBy("fecha", "desc"));
  desuscribir = onSnapshot(q, { includeMetadataChanges: true }, snap => {
    const lista = $("lista-anuncios");
    lista.replaceChildren();
    if (snap.empty) {
      lista.append(estadoVacio(
        "campana",
        esLider() ? "Aún no hay anuncios" : "Sin anuncios por ahora",
        esLider()
          ? "Publica el primero con el botón Nuevo anuncio."
          : "Cuando tu líder publique algo, aparecerá aquí."
      ));
      return;
    }
    snap.docs.forEach(d => lista.append(tarjeta(d)));
  }, err => {
    console.error(err);
    aviso("No se pudieron cargar los anuncios.");
  });
}

export function detenerAnuncios() {
  if (desuscribir) { desuscribir(); desuscribir = null; }
}

function tarjeta(d) {
  const a = d.data({ serverTimestamps: "estimate" });
  const art = document.createElement("article");
  art.className = "anuncio";

  const h = document.createElement("h3");
  h.textContent = a.titulo || "(Sin título)";

  const p = document.createElement("p");
  p.className = "texto";
  p.textContent = a.texto || "";

  const m = document.createElement("div");
  m.className = "meta";
  m.textContent = `${a.autor || "Líder"} · ${fecha(a.fecha)}${a.editado ? " (editado)" : ""}`;
  if (d.metadata.hasPendingWrites) {
    const b = document.createElement("span");
    b.className = "pendiente";
    b.textContent = "Sin enviar aún";
    m.append(b);
  }

  art.append(h, p, m);

  if (esLider()) {
    const fila = document.createElement("div");
    fila.className = "acciones-item";

    const ed = document.createElement("button");
    ed.className = "secundario chico";
    ed.textContent = "Editar";
    ed.onclick = () => abrirAnuncio(d.id, a);

    const bo = document.createElement("button");
    bo.className = "secundario chico";
    bo.textContent = "Borrar";
    bo.onclick = () => abrirBorrar(d.id, a.titulo);

    fila.append(ed, bo);
    art.append(fila);
  }

  return art;
}

/* ---------- Alta y edición ---------- */
function abrirAnuncio(id, a) {
  $("dlg-anuncio-titulo").textContent = id ? "Editar anuncio" : "Nuevo anuncio";
  $("anuncio-id").value = id || "";
  $("anuncio-titulo").value = a?.titulo || "";
  $("anuncio-texto").value = a?.texto || "";
  $("btn-publicar").textContent = id ? "Guardar cambios" : "Publicar";
  $("dlg-anuncio").showModal();
}

$("btn-nuevo").onclick = () => abrirAnuncio();
$("cancelar-anuncio").onclick = () => $("dlg-anuncio").close();

$("form-anuncio").addEventListener("submit", e => {
  e.preventDefault();
  const id = $("anuncio-id").value;
  const titulo = $("anuncio-titulo").value.trim();
  const texto = $("anuncio-texto").value.trim();
  if (!titulo || !texto) return;

  $("dlg-anuncio").close();
  // Sin await: sin internet la escritura queda en cola y se sube al reconectar.
  const op = id
    ? updateDoc(doc(db, "anuncios", id), { titulo, texto, editado: serverTimestamp() })
    : addDoc(collection(db, "anuncios"), {
        titulo, texto, fecha: serverTimestamp(), autor: perfil?.nombre || "Líder"
      });

  op.catch(x => {
    console.error(x);
    aviso("No se pudo guardar el anuncio. Revisa tus permisos.");
  });
  aviso(navigator.onLine ? "Anuncio guardado." : "Guardado en el teléfono. Se enviará cuando haya internet.");
});

/* ---------- Borrar (solo líder) ---------- */
function abrirBorrar(id, titulo) {
  idBorrar = id;
  $("borrar-titulo").textContent = titulo || "";
  $("dlg-borrar").showModal();
}

$("cancelar-borrar").onclick = () => $("dlg-borrar").close();

$("confirmar-borrar").onclick = () => {
  $("dlg-borrar").close();
  deleteDoc(doc(db, "anuncios", idBorrar)).catch(x => {
    console.error(x);
    aviso("No se pudo borrar el anuncio.");
  });
  aviso("Anuncio borrado.");
};
