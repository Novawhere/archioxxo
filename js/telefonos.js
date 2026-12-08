// Teléfonos con contador diario. Cada persona ve solo sus propios números.
import { db, auth } from "./firebase.js";
import {
  collection, doc, addDoc, updateDoc, query, where, orderBy, limit,
  onSnapshot, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  $, aviso, estadoVacio, icono, fechaMs, horaMs,
  inicioDelDiaCDMX
} from "./util.js";

const COL = "telefonos";

let uid = null;
let inicioDia = 0;
let desuscribirTelefonos = null;
let timerDia = null;

const telefonos = new Map(); // id -> datos
const usos = new Map();      // id -> [{delta, fechaMs}]
const unsubs = new Map();    // id -> cancelar suscripción de usos

let desuscribirHistorial = null;
let confirmarAccion = null;

/* =========================================================
   Ciclo de vida
   ========================================================= */
export function iniciarTelefonos() {
  detenerTelefonos();
  uid = auth.currentUser?.uid || null;
  if (!uid) return;

  inicioDia = inicioDelDiaCDMX();

  const q = query(collection(db, COL), where("ownerUid", "==", uid));
  desuscribirTelefonos = onSnapshot(q, snap => {
    const ids = new Set();
    snap.docs.forEach(d => {
      ids.add(d.id);
      telefonos.set(d.id, d.data({ serverTimestamps: "estimate" }));
    });
    // Números que ya no vienen en la instantánea (no debería pasar: no se borran).
    for (const id of [...telefonos.keys()]) {
      if (!ids.has(id)) {
        telefonos.delete(id);
        usos.delete(id);
        unsubs.get(id)?.();
        unsubs.delete(id);
      }
    }
    for (const id of ids) suscribirUsos(id);
    render();
  }, err => {
    console.error(err);
    aviso("No se pudieron cargar tus números.");
  });

  timerDia = setInterval(comprobarDia, 60_000);
  document.addEventListener("visibilitychange", alVolver);
}

export function detenerTelefonos() {
  desuscribirTelefonos?.();
  desuscribirTelefonos = null;

  unsubs.forEach(un => un());
  unsubs.clear();
  telefonos.clear();
  usos.clear();

  clearInterval(timerDia);
  timerDia = null;
  document.removeEventListener("visibilitychange", alVolver);
  uid = null;
}

function alVolver() {
  if (!document.hidden) comprobarDia();
}

// Si cambia el día con la app abierta, se recalcula la ventana de hoy.
function comprobarDia() {
  if (!uid) return;
  const nuevo = inicioDelDiaCDMX();
  if (nuevo === inicioDia) return;

  inicioDia = nuevo;
  unsubs.forEach(un => un());
  unsubs.clear();
  usos.clear();
  for (const id of telefonos.keys()) suscribirUsos(id);
  render();
}

/* =========================================================
   Suscripciones y cálculos
   ========================================================= */
function suscribirUsos(id) {
  if (unsubs.has(id)) return;
  const q = query(collection(db, COL, id, "usos"), where("fecha", ">=", new Date(inicioDia)));
  const un = onSnapshot(q, snap => {
    usos.set(id, snap.docs.map(d => {
      const u = d.data({ serverTimestamps: "estimate" });
      return { delta: u.delta, fechaMs: u.fecha?.toMillis?.() || 0 };
    }));
    render();
  }, err => {
    console.error(err);
  });
  unsubs.set(id, un);
}

const sumaDesde = (id, desde) =>
  (usos.get(id) || [])
    .filter(u => u.fechaMs >= desde)
    .reduce((total, u) => total + (u.delta || 0), 0);

// Total del día: todos los números, incluyendo archivados y sin importar reinicios.
const sumaHoy = id => sumaDesde(id, inicioDia);

// Contador del número: respeta su último reinicio manual.
function sumaContador(id, t) {
  const desde = Math.max(inicioDia, t.ultimoReinicio?.toMillis?.() || 0);
  return sumaDesde(id, desde);
}

const ultimoMovimiento = id =>
  (usos.get(id) || []).reduce((max, u) => Math.max(max, u.fechaMs), 0);

/* =========================================================
   Pantalla
   ========================================================= */
function render() {
  const lista = $("lista-telefonos");
  if (!lista) return;

  // Resumen del día
  let total = 0;
  let numeros = 0;
  for (const [id] of telefonos) {
    const suma = sumaHoy(id);
    total += suma;
    if (suma > 0) numeros++;
  }
  $("total-usos").textContent = String(Math.max(0, total));
  $("total-numeros").textContent = `en ${numeros} ${numeros === 1 ? "número" : "números"}`;

  // Lista: favoritos primero, luego por nombre. Archivados no se muestran.
  const visibles = [...telefonos.entries()]
    .filter(([, t]) => !t.archivado)
    .sort(([, a], [, b]) => {
      if (!!b.favorito !== !!a.favorito) return b.favorito ? 1 : -1;
      return (a.nombre || "").localeCompare(b.nombre || "", "es", { sensitivity: "base" });
    });

  lista.replaceChildren();

  if (!visibles.length) {
    lista.append(telefonos.size
      ? estadoVacio("telefono", "No tienes números activos", "Los números archivados no se muestran en la lista.")
      : estadoVacio("telefono", "Aún no tienes números", "Agrega el primero con el botón Agregar."));
    return;
  }

  visibles.forEach(([id, t]) => lista.append(tarjeta(id, t)));
}

// Muestra el número por pares para que se pueda leer y anotar de un vistazo.
function formatearNumero(numero) {
  const grupos = String(numero || "").replace(/\D/g, "").match(/.{1,2}/g);
  return grupos ? grupos.join(" ") : "";
}

function tarjeta(id, t) {
  const card = document.createElement("article");
  card.className = "telefono" + (t.favorito ? " favorito" : "");

  /* Cabecera: nombre + favorito + menú */
  const cab = document.createElement("div");
  cab.className = "telefono-cab";

  const nombre = document.createElement("h3");
  nombre.className = "telefono-nombre";
  nombre.textContent = t.nombre || "Sin nombre";

  const favorito = document.createElement("button");
  favorito.type = "button";
  favorito.className = "icono-btn" + (t.favorito ? " activo" : "");
  favorito.setAttribute("aria-label", t.favorito ? "Quitar de favoritos" : "Marcar como favorito");
  favorito.setAttribute("aria-pressed", t.favorito ? "true" : "false");
  favorito.append(icono("estrella"));
  favorito.onclick = () => {
    updateDoc(doc(db, COL, id), { favorito: !t.favorito })
      .catch(x => { console.error(x); aviso("No se pudo cambiar el favorito."); });
  };

  const menu = document.createElement("button");
  menu.type = "button";
  menu.className = "icono-btn";
  menu.setAttribute("aria-label", "Más acciones");
  menu.textContent = "⋯";
  menu.onclick = () => abrirMenu(id, t);

  cab.append(nombre, favorito, menu);

  /* Número: toca para llamar o copiar */
  const numeroFila = document.createElement("div");
  numeroFila.className = "telefono-numero-fila";

  const enlace = document.createElement("a");
  enlace.className = "telefono-numero";
  enlace.href = `tel:${t.numero}`;
  enlace.append(icono("telefono"), document.createTextNode(formatearNumero(t.numero)));

  const copiar = document.createElement("button");
  copiar.type = "button";
  copiar.className = "copiar";
  copiar.textContent = "Copiar";
  copiar.onclick = async () => {
    try {
      await navigator.clipboard.writeText(t.numero);
      aviso("Número copiado.");
    } catch {
      aviso(`Número: ${formatearNumero(t.numero)}`);
    }
  };

  numeroFila.append(enlace, copiar);

  /* Contador */
  const contador = Math.max(0, sumaContador(id, t));
  const ultimo = ultimoMovimiento(id);

  const filaContador = document.createElement("div");
  filaContador.className = "telefono-contador";

  const num = document.createElement("strong");
  num.textContent = String(contador);
  const etiqueta = document.createElement("span");
  etiqueta.textContent = contador === 1 ? "uso hoy" : "usos hoy";
  const ultimoTexto = document.createElement("span");
  ultimoTexto.className = "telefono-ultimo";
  ultimoTexto.textContent = ultimo ? `Último ${horaMs(ultimo)}` : "Sin usos hoy";

  filaContador.append(num, etiqueta, ultimoTexto);

  /* Botones − + historial */
  const controles = document.createElement("div");
  controles.className = "controles";

  const resta = document.createElement("button");
  resta.type = "button";
  resta.className = "secundario btn-resta";
  resta.setAttribute("aria-label", "Deshacer un uso");
  resta.textContent = "−";
  resta.disabled = contador <= 0;
  resta.onclick = () => registrarUso(id, -1);

  const suma = document.createElement("button");
  suma.type = "button";
  suma.className = "primario btn-suma";
  suma.setAttribute("aria-label", "Registrar un uso");
  suma.textContent = "+";
  suma.onclick = () => registrarUso(id, 1);

  const historial = document.createElement("button");
  historial.type = "button";
  historial.className = "secundario btn-historial";
  historial.setAttribute("aria-label", "Ver historial");
  historial.append(icono("historia"));

  controles.append(resta, suma, historial);

  card.append(cab, numeroFila, filaContador, controles);
  historial.onclick = () => abrirHistorial(id, t);

  return card;
}

/* =========================================================
   Movimientos
   ========================================================= */
function registrarUso(id, delta) {
  // Sin await: sin internet el uso queda en cola y se envía al reconectar.
  addDoc(collection(db, COL, id, "usos"), { delta, fecha: serverTimestamp() })
    .catch(x => {
      console.error(x);
      aviso("No se pudo registrar el uso. Revisa tus permisos.");
    });
}

/* =========================================================
   Alta y edición
   ========================================================= */
function abrirFormulario(id) {
  const t = id ? telefonos.get(id) : null;
  $("telefono-id").value = id || "";
  $("dlg-telefono-titulo").textContent = id ? "Editar número" : "Agregar número";
  $("telefono-nombre").value = t?.nombre || "";
  $("telefono-numero").value = t?.numero || "";
  $("telefono-error").hidden = true;
  $("dlg-telefono").showModal();
}

$("btn-agregar-telefono").onclick = () => abrirFormulario();
$("cancelar-telefono").onclick = () => $("dlg-telefono").close();

$("form-telefono").addEventListener("submit", e => {
  e.preventDefault();
  const id = $("telefono-id").value;
  const nombre = $("telefono-nombre").value.trim();
  const numero = $("telefono-numero").value.replace(/\D/g, "");
  const err = $("telefono-error");

  if (!nombre) {
    err.textContent = "Escribe un nombre para reconocer el número.";
    err.hidden = false;
    return;
  }
  if (!/^\d{10}$/.test(numero)) {
    err.textContent = "El número debe tener 10 dígitos, sin espacios ni guiones.";
    err.hidden = false;
    return;
  }
  const repetido = [...telefonos.entries()]
    .some(([idT, t]) => idT !== id && !t.archivado && t.numero === numero);
  if (repetido) {
    err.textContent = "Ese número ya está en tu lista.";
    err.hidden = false;
    return;
  }

  $("dlg-telefono").close();

  if (id) {
    updateDoc(doc(db, COL, id), { nombre, numero })
      .catch(x => { console.error(x); aviso("No se pudo guardar el número."); });
  } else {
    addDoc(collection(db, COL), {
      ownerUid: uid,
      nombre,
      numero,
      favorito: false,
      archivado: false,
      ultimoReinicio: null
    }).catch(x => { console.error(x); aviso("No se pudo guardar el número."); });
  }
  aviso(navigator.onLine ? "Número guardado." : "Guardado en el teléfono, se enviará cuando haya internet.");
});

/* =========================================================
   Menú de acciones
   ========================================================= */
function abrirMenu(id, t) {
  $("menu-titulo").textContent = t.nombre || "Acciones";
  $("menu-numero").textContent = formatearNumero(t.numero);

  $("menu-editar").onclick = () => {
    $("dlg-acciones").close();
    abrirFormulario(id);
  };
  $("menu-reiniciar").onclick = () => {
    $("dlg-acciones").close();
    pedirConfirmacion({
      titulo: `¿Reiniciar el contador de ${t.nombre}?`,
      texto: "El contador de este número vuelve a 0. El total del día no cambia.",
      boton: "Sí, reiniciar"
    }, () => {
      updateDoc(doc(db, COL, id), { ultimoReinicio: serverTimestamp() })
        .catch(x => { console.error(x); aviso("No se pudo reiniciar el contador."); });
      aviso(navigator.onLine ? "Contador reiniciado." : "Guardado en el teléfono, se enviará cuando haya internet.");
    });
  };
  $("menu-archivar").onclick = () => {
    $("dlg-acciones").close();
    pedirConfirmacion({
      titulo: `¿Archivar a ${t.nombre}?`,
      texto: "Dejará de aparecer en tu lista. Sus usos de hoy siguen contando en el total.",
      boton: "Sí, archivar"
    }, () => {
      updateDoc(doc(db, COL, id), { archivado: true })
        .catch(x => { console.error(x); aviso("No se pudo archivar el número."); });
      aviso(navigator.onLine ? "Número archivado." : "Guardado en el teléfono, se enviará cuando haya internet.");
    });
  };

  $("dlg-acciones").showModal();
}

$("menu-cancelar").onclick = () => $("dlg-acciones").close();

/* =========================================================
   Confirmación reutilizable
   ========================================================= */
function pedirConfirmacion({ titulo, texto, boton }, accion) {
  $("confirmar-titulo").textContent = titulo;
  $("confirmar-texto").textContent = texto;
  $("confirmar-si").textContent = boton || "Aceptar";
  confirmarAccion = accion;
  $("dlg-confirmar").showModal();
}

$("confirmar-no").onclick = () => $("dlg-confirmar").close();

$("confirmar-si").onclick = () => {
  $("dlg-confirmar").close();
  const fn = confirmarAccion;
  confirmarAccion = null;
  fn?.();
};

/* =========================================================
   Historial
   ========================================================= */
function abrirHistorial(id, t) {
  $("historial-titulo").textContent = `Historial de ${t.nombre}`;
  $("historial-lista").replaceChildren();
  $("dlg-historial").showModal();

  const q = query(collection(db, COL, id, "usos"), orderBy("fecha", "desc"), limit(30));
  desuscribirHistorial = onSnapshot(q, snap => {
    const lista = $("historial-lista");
    lista.replaceChildren();

    if (snap.empty) {
      const li = document.createElement("li");
      li.className = "historial-vacio";
      li.textContent = "Todavía no hay movimientos.";
      lista.append(li);
      return;
    }

    snap.docs.forEach(d => {
      const u = d.data({ serverTimestamps: "estimate" });
      const li = document.createElement("li");

      const delta = document.createElement("span");
      delta.className = "delta " + (u.delta > 0 ? "mas" : "menos");
      delta.textContent = u.delta > 0 ? "+1" : "−1";

      const cuando = document.createElement("span");
      cuando.className = "cuando";
      cuando.textContent = fechaMs(u.fecha?.toMillis?.() || 0);

      li.append(delta, cuando);
      lista.append(li);
    });
  }, err => {
    console.error(err);
    aviso("No se pudo cargar el historial.");
  });
}

$("historial-cerrar").onclick = () => $("dlg-historial").close();

$("dlg-historial").addEventListener("close", () => {
  desuscribirHistorial?.();
  desuscribirHistorial = null;
});
