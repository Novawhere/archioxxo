// Anuncios de la pantalla Inicio. Los ve todo el personal; solo la líder los edita.
import { db } from "./firebase.js";
import {
  collection, query, orderBy, onSnapshot, doc, getDoc, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, aviso, fecha, esLider, perfil, estadoVacio } from "./util.js";
import {
  comprimirImagen, visorCargando, visorImagen, visorError, MAX_IMAGENES
} from "./imagenes.js";
import { registrarAccion } from "./bitacora.js";

let desuscribir = null;
let idBorrar = null;
let tituloBorrar = "";
let imagenesBorrar = [];
let imagenes = [];
let imagenesOriginales = [];
let procesando = 0;
let versionEditor = 0;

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

  art.append(h, p);

  const fotos = Array.isArray(a.imagenes) ? a.imagenes : [];
  if (fotos.length) art.append(galeria(d.id, a.titulo, fotos));

  const m = document.createElement("div");
  m.className = "meta";
  m.textContent = `${a.autor || "Líder"} · ${fecha(a.fecha)}${a.editado ? " (editado)" : ""}`;
  if (d.metadata.hasPendingWrites) {
    const b = document.createElement("span");
    b.className = "pendiente";
    b.textContent = "Sin enviar aún";
    m.append(b);
  }
  art.append(m);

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
    bo.onclick = () => abrirBorrar(d.id, a.titulo, fotos);

    fila.append(ed, bo);
    art.append(fila);
  }

  return art;
}

function galeria(anuncioId, titulo, fotos) {
  const caja = document.createElement("div");
  caja.className = "anuncio-imagenes";

  fotos.forEach((foto, i) => {
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "anuncio-mini";
    boton.setAttribute("aria-label", `Ver imagen ${i + 1} de ${fotos.length} más grande`);

    const img = document.createElement("img");
    img.src = foto.thumb;
    img.alt = "";
    img.loading = "lazy";
    if (foto.ancho) img.width = foto.ancho;
    if (foto.alto) img.height = foto.alto;

    boton.append(img);
    boton.onclick = () => abrirImagen(anuncioId, foto, titulo, i, fotos.length);
    caja.append(boton);
  });

  return caja;
}

async function abrirImagen(anuncioId, foto, titulo, indice, total) {
  const alt = `${titulo || "Anuncio"}, imagen ${indice + 1} de ${total}`;
  visorCargando(alt);
  try {
    const snap = await getDoc(doc(db, "anuncios", anuncioId, "imagenes", foto.id));
    if (!snap.exists()) throw new Error("La imagen ya no está disponible.");
    visorImagen(snap.data().datos, alt);
  } catch (x) {
    console.error(x);
    visorError("No se pudo cargar la imagen. Revisa tu conexión.");
  }
}

/* ---------- Alta y edición ---------- */
function abrirAnuncio(id, a) {
  versionEditor++;
  procesando = 0;
  imagenesOriginales = Array.isArray(a?.imagenes) ? a.imagenes.map(x => ({ ...x })) : [];
  imagenes = imagenesOriginales.map(x => ({ ...x }));

  $("dlg-anuncio-titulo").textContent = id ? "Editar anuncio" : "Nuevo anuncio";
  $("anuncio-id").value = id || "";
  $("anuncio-titulo").value = a?.titulo || "";
  $("anuncio-texto").value = a?.texto || "";
  $("anuncio-imagenes").value = "";
  renderImagenesEditor();
  actualizarBotonPublicar();
  $("dlg-anuncio").showModal();
}

function renderImagenesEditor() {
  const caja = $("anuncio-imagenes-preview");
  caja.replaceChildren();

  imagenes.forEach((foto, i) => {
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
    quitar.setAttribute("aria-label", `Quitar imagen ${i + 1}`);
    quitar.textContent = "×";
    quitar.onclick = () => {
      imagenes.splice(i, 1);
      renderImagenesEditor();
    };

    cont.append(img, quitar);
    caja.append(cont);
  });

  $("anuncio-imagenes-aviso").textContent = `${imagenes.length} de ${MAX_IMAGENES}`;
  $("anuncio-imagenes").disabled = imagenes.length >= MAX_IMAGENES;
}

function actualizarBotonPublicar() {
  const boton = $("btn-publicar");
  if (procesando > 0) {
    boton.disabled = true;
    boton.textContent = "Preparando imágenes…";
    return;
  }
  boton.disabled = false;
  boton.textContent = $("anuncio-id").value ? "Guardar cambios" : "Publicar";
}

$("anuncio-imagenes").addEventListener("change", async e => {
  const archivos = Array.from(e.target.files || []);
  e.target.value = "";
  if (!archivos.length || procesando > 0) return;

  const espacio = MAX_IMAGENES - imagenes.length;
  if (espacio <= 0) {
    aviso(`Máximo ${MAX_IMAGENES} imágenes por anuncio.`);
    return;
  }
  if (archivos.length > espacio) {
    aviso(`Solo puedes agregar ${espacio} ${espacio === 1 ? "imagen" : "imágenes"} más.`);
  }

  const version = versionEditor;
  procesando++;
  actualizarBotonPublicar();

  try {
    for (const archivo of archivos.slice(0, espacio)) {
      try {
        const foto = await comprimirImagen(archivo);
        if (version !== versionEditor) return;
        imagenes.push(foto);
        renderImagenesEditor();
      } catch (x) {
        console.error(x);
        if (version === versionEditor) aviso(x.message || "No se pudo preparar la imagen.");
      }
    }
  } finally {
    if (version === versionEditor) {
      procesando = Math.max(0, procesando - 1);
      actualizarBotonPublicar();
    }
  }
});

$("dlg-anuncio").addEventListener("close", () => {
  versionEditor++;
  procesando = 0;
  $("anuncio-imagenes").value = "";
});

$("btn-nuevo").onclick = () => abrirAnuncio();
$("cancelar-anuncio").onclick = () => $("dlg-anuncio").close();

$("form-anuncio").addEventListener("submit", e => {
  e.preventDefault();
  if (procesando > 0) {
    aviso("Espera a que terminen de prepararse las imágenes.");
    return;
  }

  const id = $("anuncio-id").value;
  const titulo = $("anuncio-titulo").value.trim();
  const texto = $("anuncio-texto").value.trim();
  if (!titulo || !texto) return;

  const ref = id ? doc(db, "anuncios", id) : doc(collection(db, "anuncios"));
  const lista = imagenes.map(({ id: fotoId, thumb, ancho, alto }) => ({ id: fotoId, thumb, ancho, alto }));
  const nuevas = imagenes.filter(foto => foto.completo);
  const quitadas = imagenesOriginales.filter(original => !imagenes.some(foto => foto.id === original.id));

  const lote = writeBatch(db);
  if (id) {
    lote.update(ref, { titulo, texto, imagenes: lista, editado: serverTimestamp() });
  } else {
    lote.set(ref, {
      titulo, texto, imagenes: lista, fecha: serverTimestamp(), autor: perfil?.nombre || "Líder"
    });
  }

  nuevas.forEach(foto => {
    lote.set(doc(db, "anuncios", ref.id, "imagenes", foto.id), {
      datos: foto.completo,
      tipo: "image/jpeg",
      ancho: foto.anchoCompleto,
      alto: foto.altoCompleto,
      creado: serverTimestamp()
    });
  });

  quitadas.forEach(foto => {
    lote.delete(doc(db, "anuncios", ref.id, "imagenes", foto.id));
  });

  $("dlg-anuncio").close();
  aviso(navigator.onLine ? "Guardando anuncio…" : "Guardado en el teléfono. Se enviará cuando haya internet.");

  // Sin await: sin internet la operación queda en cola y se sube al reconectar.
  lote.commit().then(() => {
    registrarAccion("anuncio", id ? `Editó el anuncio: ${titulo}` : `Publicó el anuncio: ${titulo}`);
    aviso("Anuncio guardado.");
  }).catch(x => {
    console.error(x);
    // Si Firebase lo rechazó, reabre el formulario para no perder lo escrito.
    if (!$("dlg-anuncio").open) $("dlg-anuncio").showModal();
    actualizarBotonPublicar();
    aviso(x?.code === "permission-denied"
      ? "Firebase rechazó el guardado. Verifica que las reglas de Firestore estén publicadas."
      : "No se pudo guardar el anuncio. Revisa tu conexión e intenta de nuevo.");
  });
});

/* ---------- Borrar (solo líder) ---------- */
function abrirBorrar(id, titulo, fotos) {
  idBorrar = id;
  tituloBorrar = titulo || "";
  imagenesBorrar = Array.isArray(fotos) ? fotos.map(x => ({ ...x })) : [];
  $("borrar-titulo").textContent = tituloBorrar;
  $("dlg-borrar").showModal();
}

$("cancelar-borrar").onclick = () => $("dlg-borrar").close();

$("confirmar-borrar").onclick = () => {
  if (!idBorrar) return;
  const lote = writeBatch(db);
  lote.delete(doc(db, "anuncios", idBorrar));
  imagenesBorrar.forEach(foto => {
    lote.delete(doc(db, "anuncios", idBorrar, "imagenes", foto.id));
  });

  $("dlg-borrar").close();
  lote.commit().then(() => {
    registrarAccion("anuncio", `Borró el anuncio: ${tituloBorrar || "(sin título)"}`);
  }).catch(x => {
    console.error(x);
    aviso("No se pudo borrar el anuncio.");
  });
  aviso("Anuncio borrado.");
};
