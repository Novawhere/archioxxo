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
import { registrarAccion } from "./bitacora.js";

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

// Muestra el número por pares para que se pueda leer y anotar de un vistazo.
function formatearNumero(numero) {
  const grupos = String(numero || "").replace(/\D/g, "").match(/.{1,2}/g);
  return grupos ? grupos.join(" ") : "";
}

// Nombre corto aleatorio para números sin nombre (dos letras, sin I ni O).
const LETRAS_NOMBRE = "ABCDEFGHJKLMNPQRSTUVWXYZ";
function generarNombreAleatorio() {
  const usados = new Set(
    [...telefonos.values()].map(t => (t.nombre || "").trim().toUpperCase())
  );
  for (let intento = 0; intento < 200; intento++) {
    const nombre = LETRAS_NOMBRE[Math.floor(Math.random() * LETRAS_NOMBRE.length)]
      + LETRAS_NOMBRE[Math.floor(Math.random() * LETRAS_NOMBRE.length)];
    if (!usados.has(nombre)) return nombre;
  }
  return `N${Date.now().toString().slice(-4)}`;
}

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

  // Lista: ordenada de menor uso a mayor (ascendente), favoritos primero dentro del mismo uso.
  const visibles = [...telefonos.entries()]
    .filter(([, t]) => !t.archivado)
    .sort(([idA, a], [idB, b]) => {
      // Menor uso primero (contador visible, respeta reinicios)
      const sumaA = Math.max(0, sumaContador(idA, a));
      const sumaB = Math.max(0, sumaContador(idB, b));
      if (sumaA !== sumaB) return sumaA - sumaB;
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

// Tarjeta horizontal: información a la izquierda y panel de acciones a la derecha.
function tarjeta(id, t) {
  const card = document.createElement("article");
  card.className = "telefono"
    + (t.favorito ? " favorito" : "")
    + (t.ticketDigital ? " ticket" : "");

  /* --- SECCIÓN IZQUIERDA: información (≈70% del ancho) --- */
  const izq = document.createElement("div");
  izq.className = "telefono-izq";

  /* Fila superior: nombre + usos */
  const filaSup = document.createElement("div");
  filaSup.className = "telefono-fila-sup";

  const nombre = document.createElement("span");
  nombre.className = "telefono-nombre-peq";
  nombre.textContent = t.nombre || "Sin nombre";

  const usos = document.createElement("span");
  usos.className = "telefono-usos-peq";
  const sumaH = Math.max(0, sumaContador(id, t));
  usos.textContent = `${sumaH} ${sumaH === 1 ? "uso" : "usos"} hoy`;

  filaSup.append(nombre, usos);

  // Etiqueta de ticket digital (convive con favoritos: favorito = borde amarillo,
  // ticket = franja roja y distintivo).
  if (t.ticketDigital) {
    const ticket = document.createElement("span");
    ticket.className = "telefono-ticket";
    ticket.textContent = "Ticket digital";
    filaSup.append(ticket);
  }

  // Menú de acciones (reiniciar contador, archivar, editar).
  const btnMenu = document.createElement("button");
  btnMenu.type = "button";
  btnMenu.className = "telefono-menu-btn";
  btnMenu.setAttribute("aria-label", "Más acciones");
  btnMenu.textContent = "⋯";
  btnMenu.onclick = () => abrirMenu(id, t);
  filaSup.append(btnMenu);

  /* Fila inferior: número destacado + botón copiar */
  const filaInf = document.createElement("div");
  filaInf.className = "telefono-fila-inf";

  const numeroContenedor = document.createElement("div");
  numeroContenedor.className = "telefono-numero-contenedor";

  const enlace = document.createElement("a");
  enlace.className = "telefono-numero";
  enlace.href = `tel:${t.numero}`;
  enlace.append(document.createTextNode(formatearNumero(t.numero)));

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

  numeroContenedor.append(enlace, copiar);
  filaInf.append(numeroContenedor);

  izq.append(filaSup, filaInf);

  /* --- SECCIÓN DERECHA: panel de controles 3x2 (≈30% del ancho) --- */
  const der = document.createElement("div");
  der.className = "telefono-der";

  // Cuadrícula 3 columnas x 2 filas
  const grid = document.createElement("div");
  grid.className = "telefono-grid";

  // Botones: favoritos, digital, editar (primera fila)
  const btnFav = document.createElement("button");
  btnFav.type = "button";
  btnFav.className = "telefono-btn-grid favorito";
  btnFav.setAttribute("aria-label", t.favorito ? "Quitar de favoritos" : "Marcar como favorito");
  btnFav.setAttribute("aria-pressed", String(!!t.favorito));
  btnFav.classList.toggle("activo", !!t.favorito);
  btnFav.append(icono("estrella"));
  btnFav.onclick = () => {
    updateDoc(doc(db, COL, id), { favorito: !t.favorito })
      .catch(x => { console.error(x); aviso("No se pudo cambiar el favorito."); });
    render();
  };

  const btnDigital = document.createElement("button");
  btnDigital.type = "button";
  btnDigital.className = "telefono-btn-grid digital";
  btnDigital.setAttribute("aria-label", t.ticketDigital ? "Quitar ticket digital" : "Marcar como ticket digital");
  btnDigital.setAttribute("aria-pressed", String(!!t.ticketDigital));
  btnDigital.classList.toggle("activo", !!t.ticketDigital);
  btnDigital.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="14" rx="2"/><path d="M6 2l3 6h4l3-6"/><path d="M6 16l3-6h4l3-6"/></svg>`;
  btnDigital.onclick = () => {
    const nuevo = !t.ticketDigital;
    updateDoc(doc(db, COL, id), { ticketDigital: nuevo })
      .catch(x => { console.error(x); aviso("No se pudo cambiar el ticket digital."); });
    render();
  };

  const btnEditar = document.createElement("button");
  btnEditar.type = "button";
  btnEditar.className = "telefono-btn-grid editar";
  btnEditar.setAttribute("aria-label", "Editar número");
  btnEditar.textContent = "Editar";
  btnEditar.onclick = () => {
    abrirFormulario(id);
  };

  // Botones: -, +, historial (segunda fila)
  const btnMenos = document.createElement("button");
  btnMenos.type = "button";
  btnMenos.className = "telefono-btn-grid menos";
  btnMenos.setAttribute("aria-label", "Deshacer un uso");
  btnMenos.textContent = "−";
  btnMenos.disabled = sumaH <= 0;
  btnMenos.onclick = () => registrarUso(id, -1);

  const btnMas = document.createElement("button");
  btnMas.type = "button";
  btnMas.className = "telefono-btn-grid mas";
  btnMas.setAttribute("aria-label", "Registrar un uso");
  btnMas.textContent = "+";
  btnMas.onclick = () => registrarUso(id, 1);

  const btnHistorial = document.createElement("button");
  btnHistorial.type = "button";
  btnHistorial.className = "telefono-btn-grid historial";
  btnHistorial.setAttribute("aria-label", "Ver historial");
  btnHistorial.append(icono("historia"));
  btnHistorial.onclick = () => abrirHistorial(id, t);

  // Insertar en grid: primera fila (3 botones)
  grid.append(btnFav, btnDigital, btnEditar);
  // Segunda fila (3 botones)
  grid.append(btnMenos, btnMas, btnHistorial);

  der.append(grid);

  card.append(izq, der);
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
  // Si ya tiene nombre, mostrarlo; si no, el sistema pondrá uno aleatorio al guardar.
  $("telefono-nombre").value = t?.nombre || "";
  $("telefono-numero").value = t?.numero || "";
  // Si el documento tiene ticketDigital, lo reflejamos en la UI (aunque el formulario no lo pide explícitamente;
  // solo lo usamos para el render y el conflicto). Lo dejamos en hidden para posible uso futuro.
  $("telefono-ticketDigital").value = t?.ticketDigital !== undefined ? t.ticketDigital : "";
  $("telefono-error").hidden = true;
  $("dlg-telefono").showModal();
}

$("btn-agregar-telefono").onclick = () => abrirFormulario();
$("cancelar-telefono").onclick = () => $("dlg-telefono").close();

$("form-telefono").addEventListener("submit", e => {
  e.preventDefault();
  const id = $("telefono-id").value;
  const nombreEscrito = $("telefono-nombre").value.trim();
  const numero = $("telefono-numero").value.replace(/\D/g, "");
  const ticketDigital = $("telefono-ticketDigital").value === "true";
  const err = $("telefono-error");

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

  // Si no escribes nombre, se asigna uno corto aleatorio.
  const nombre = nombreEscrito || generarNombreAleatorio();
  if (id) {
    updateDoc(doc(db, COL, id), { nombre, numero, ticketDigital })
      .then(() => registrarAccion("telefono", "Editó un número"))
      .catch(x => { console.error(x); aviso("No se pudo guardar el número."); });
  } else {
    addDoc(collection(db, COL), {
      ownerUid: uid,
      nombre,
      numero,
      favorito: false,
      archivado: false,
      ultimoReinicio: null,
      ticketDigital: false
    }).then(() => registrarAccion("telefono", "Agregó un número"))
      .catch(x => { console.error(x); aviso("No se pudo guardar el número."); });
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
        .then(() => registrarAccion("telefono", "Reinició el contador de un número"))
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
        .then(() => registrarAccion("telefono", "Archivó un número"))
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
  desuscribirHistorial?.();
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
