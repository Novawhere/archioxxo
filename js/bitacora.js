// Bitácora de acciones. Cada usuario registra lo que hace; solo la líder la lee.
import { db, auth } from "./firebase.js";
import {
  collection, addDoc, query, orderBy, limit, onSnapshot, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, aviso, esLider, perfil, fecha, estadoVacio } from "./util.js";

let desuscribir = null;

/* ---------- Registro (se llama desde los demás módulos) ---------- */
export function registrarAccion(accion, detalle = "") {
  const user = auth.currentUser;
  if (!user) return;

  addDoc(collection(db, "bitacora"), {
    actorUid: user.uid,
    actorNombre: perfil?.nombre || "",
    accion: String(accion || "accion").slice(0, 40),
    detalle: String(detalle || "").slice(0, 300),
    fecha: serverTimestamp()
  }).catch(x => {
    // La bitácora no debe interrumpir la acción principal.
    console.error("No se pudo registrar la acción en la bitácora.", x);
  });
}

/* ---------- Lista para la líder ---------- */
export function iniciarBitacora() {
  detenerBitacora();
  if (!esLider()) return;

  const q = query(collection(db, "bitacora"), orderBy("fecha", "desc"), limit(100));
  desuscribir = onSnapshot(q, snap => {
    const lista = $("lista-bitacora");
    if (!lista) return;

    lista.replaceChildren();
    $("bitacora-resumen").textContent = snap.empty
      ? "Sin movimientos registrados"
      : `${snap.size} ${snap.size === 1 ? "movimiento reciente" : "movimientos recientes"}`;

    if (snap.empty) {
      lista.append(estadoVacio(
        "historia",
        "Todavía no hay acciones",
        "Aquí se registrarán los movimientos del equipo."
      ));
      return;
    }

    snap.docs.forEach(d => {
      lista.append(fila(d.data({ serverTimestamps: "estimate" })));
    });
  }, err => {
    console.error(err);
    aviso("No se pudo cargar la bitácora.");
  });
}

export function detenerBitacora() {
  desuscribir?.();
  desuscribir = null;
}

function fila(b) {
  const card = document.createElement("article");
  card.className = "bitacora-item";

  const cab = document.createElement("div");
  cab.className = "bitacora-cab";

  const quien = document.createElement("strong");
  quien.textContent = b.actorNombre || "Usuario";

  const cuando = document.createElement("span");
  cuando.className = "meta";
  cuando.textContent = fecha(b.fecha);

  cab.append(quien, cuando);

  const texto = document.createElement("p");
  texto.className = "bitacora-texto";
  texto.textContent = b.detalle || b.accion || "Acción registrada";

  card.append(cab, texto);
  return card;
}
