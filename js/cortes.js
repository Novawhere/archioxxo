// Cuentas de efectivo por corte de caja. El empleado registra sus cortes;
// la líder ve todos, valida o anula sin poder cambiar las cifras capturadas.
import { db, auth } from "./firebase.js";
import {
  collection, doc, addDoc, updateDoc, query, where, orderBy, limit,
  onSnapshot, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, aviso, esLider, perfil, fecha, estadoVacio } from "./util.js";
import { registrarAccion } from "./bitacora.js";

let uid = null;
let desuscribir = null;
let cortes = [];
let confirmarAccion = null;

const dinero = n => Number(n || 0).toLocaleString("es-MX", {
  style: "currency", currency: "MXN"
});

const redondear = n => Math.round((Number(n) || 0) * 100) / 100;

const claseDiferencia = n => (n > 0 ? "positivo" : n < 0 ? "negativo" : "cero");

function textoDiferencia(n) {
  const abs = dinero(Math.abs(n));
  if (n > 0) return `Sobraron ${abs}`;
  if (n < 0) return `Faltaron ${abs}`;
  return "Cuadró";
}

const NOMBRE_ESTADO = {
  registrado: "Registrado",
  validado: "Validado",
  anulado: "Anulado"
};

/* ---------- Ciclo de vida ---------- */
export function iniciarCortes() {
  detenerCortes();
  uid = auth.currentUser?.uid || null;
  if (!uid) return;

  const q = esLider()
    ? query(collection(db, "cortes"), orderBy("fecha", "desc"), limit(100))
    : query(collection(db, "cortes"), where("empleadoUid", "==", uid));

  desuscribir = onSnapshot(q, snap => {
    cortes = snap.docs.map(d => ({
      id: d.id,
      pendiente: d.metadata.hasPendingWrites,
      ...d.data({ serverTimestamps: "estimate" })
    }));
    cortes.sort((a, b) => (b.fecha?.toMillis?.() || 0) - (a.fecha?.toMillis?.() || 0));
    render();
  }, err => {
    console.error(err);
    aviso("No se pudieron cargar los cortes de caja.");
  });
}

export function detenerCortes() {
  desuscribir?.();
  desuscribir = null;
  cortes = [];
  uid = null;
}

/* ---------- Lista ---------- */
function render() {
  const lista = $("lista-cortes");
  if (!lista) return;

  const pendientes = cortes.filter(c => c.estado === "registrado").length;

  $("cortes-resumen").textContent = esLider()
    ? `${cortes.length} ${cortes.length === 1 ? "corte" : "cortes"} · ${pendientes} por validar`
    : `${cortes.length} ${cortes.length === 1 ? "corte registrado" : "cortes registrados"}`;

  $("cortes-total").textContent = esLider()
    ? (pendientes ? `${pendientes} por validar` : "Todo validado")
    : "Solo tú ves tus cortes";

  lista.replaceChildren();

  if (!cortes.length) {
    lista.append(estadoVacio(
      "portapapeles",
      "Todavía no hay cortes",
      esLider()
        ? "Cuando el equipo registre un corte, aparecerá aquí."
        : "Registra el primero con el botón Nuevo corte."
    ));
    return;
  }

  cortes.forEach(c => lista.append(tarjeta(c)));
}

function tarjeta(c) {
  const card = document.createElement("article");
  card.className = "corte" + (c.estado === "anulado" ? " anulado" : "");

  const cab = document.createElement("div");
  cab.className = "corte-cab";

  const titulo = document.createElement("div");
  titulo.className = "corte-titulo";

  const h = document.createElement("strong");
  h.textContent = c.caja || "Caja principal";

  const meta = document.createElement("span");
  meta.className = "meta";
  const quien = esLider() && c.empleadoNombre ? ` · ${c.empleadoNombre}` : "";
  meta.textContent = `${fecha(c.fecha)}${quien}`;

  titulo.append(h, meta);

  const estado = document.createElement("span");
  estado.className = "badge " + (c.estado === "validado" ? "verde" : c.estado === "anulado" ? "rojo" : "amarillo");
  estado.textContent = NOMBRE_ESTADO[c.estado] || "Registrado";

  cab.append(titulo, estado);

  const cifras = document.createElement("div");
  cifras.className = "corte-cifras";
  cifras.append(
    cifra("Esperado", dinero(c.esperado)),
    cifra("Contado", dinero(c.contado)),
    cifra("Diferencia", dinero(c.diferencia), claseDiferencia(c.diferencia))
  );

  const detalle = document.createElement("p");
  detalle.className = "corte-detalle";
  detalle.textContent = `Fondo ${dinero(c.fondo)} · Ventas ${dinero(c.ventas)} · Gastos ${dinero(c.gastos)}`;

  card.append(cab, cifras, detalle);

  if (c.notas) {
    const notas = document.createElement("p");
    notas.className = "corte-notas";
    notas.textContent = c.notas;
    card.append(notas);
  }

  if (c.estado === "validado" && c.validadoPor) {
    const validado = document.createElement("p");
    validado.className = "meta";
    validado.textContent = `Validado por ${c.validadoPor}`;
    card.append(validado);
  }

  if (esLider() && c.estado === "registrado") {
    const acciones = document.createElement("div");
    acciones.className = "corte-acciones";

    const validar = document.createElement("button");
    validar.type = "button";
    validar.className = "primario chico";
    validar.textContent = "Validar";
    validar.onclick = () => pedirConfirmacion({
      titulo: "¿Validar este corte?",
      texto: `Se marcará como validado el corte de ${c.empleadoNombre || "un empleado"} (${c.caja || "caja principal"}).`,
      boton: "Sí, validar"
    }, () => cambiarEstadoCorte(c, "validado"));

    const anular = document.createElement("button");
    anular.type = "button";
    anular.className = "secundario chico peligro-texto";
    anular.textContent = "Anular";
    anular.onclick = () => pedirConfirmacion({
      titulo: "¿Anular este corte?",
      texto: "El corte seguirá visible, pero quedará marcado como anulado.",
      boton: "Sí, anular"
    }, () => cambiarEstadoCorte(c, "anulado"));

    acciones.append(validar, anular);
    card.append(acciones);
  }

  return card;
}

function cifra(etiqueta, valor, clase = "") {
  const caja = document.createElement("div");
  caja.className = "corte-cifra";

  const nombre = document.createElement("span");
  nombre.textContent = etiqueta;

  const monto = document.createElement("strong");
  if (clase) monto.className = clase;
  monto.textContent = valor;

  caja.append(nombre, monto);
  return caja;
}

/* ---------- Validar / anular ---------- */
function pedirConfirmacion({ titulo, texto, boton }, accion) {
  $("confirmar-corte-titulo").textContent = titulo;
  $("confirmar-corte-texto").textContent = texto;
  $("confirmar-corte-si").textContent = boton || "Aceptar";
  $("confirmar-corte-si").className = "primario";
  confirmarAccion = accion;
  $("dlg-confirmar-corte").showModal();
}

$("confirmar-corte-no").onclick = () => {
  confirmarAccion = null;
  $("dlg-confirmar-corte").close();
};

$("confirmar-corte-si").onclick = () => {
  const accion = confirmarAccion;
  confirmarAccion = null;
  $("dlg-confirmar-corte").close();
  accion?.();
};

function cambiarEstadoCorte(c, estado) {
  updateDoc(doc(db, "cortes", c.id), {
    estado,
    validadoPor: perfil?.nombre || "",
    validadoEn: serverTimestamp()
  }).then(() => {
    registrarAccion("corte", `${estado === "validado" ? "Validó" : "Anuló"} el corte de ${c.empleadoNombre || "un empleado"} (${c.caja || "caja principal"})`);
    aviso(estado === "validado" ? "Corte validado." : "Corte anulado.");
  }).catch(x => {
    console.error(x);
    aviso(x?.code === "permission-denied"
      ? "Firebase rechazó el cambio. Verifica que las reglas estén publicadas."
      : "No se pudo actualizar el corte.");
  });
}

/* ---------- Alta ---------- */
function abrirFormulario() {
  $("corte-caja").value = "Caja principal";
  $("corte-fondo").value = "0";
  $("corte-ventas").value = "";
  $("corte-gastos").value = "0";
  $("corte-contado").value = "";
  $("corte-notas").value = "";
  $("corte-error").hidden = true;
  actualizarCalculo();
  $("dlg-corte").showModal();
  $("corte-ventas").focus();
}

function leerNumero(id) {
  const crudo = $(id).value.trim().replace(",", ".");
  if (crudo === "") return null;
  const n = Number(crudo);
  return Number.isFinite(n) && n >= 0 ? redondear(n) : null;
}

function actualizarCalculo() {
  const caja = $("corte-calculo");
  caja.replaceChildren();
  caja.className = "corte-calculo";

  const fondo = leerNumero("corte-fondo");
  const ventas = leerNumero("corte-ventas");
  const gastos = leerNumero("corte-gastos");
  const contado = leerNumero("corte-contado");

  if ([fondo, ventas, gastos, contado].some(n => n === null)) {
    const p = document.createElement("p");
    p.className = "ayuda";
    p.textContent = "Escribe ventas y efectivo contado para ver el cálculo.";
    caja.append(p);
    return;
  }

  const esperado = redondear(fondo + ventas - gastos);
  const diferencia = redondear(contado - esperado);

  const filaEsperado = document.createElement("div");
  filaEsperado.className = "corte-calculo-fila";
  filaEsperado.append(etiqueta("Esperado en caja"), valor(dinero(esperado)));

  const filaDiferencia = document.createElement("div");
  filaDiferencia.className = "corte-calculo-fila";
  const v = valor(textoDiferencia(diferencia));
  v.className = claseDiferencia(diferencia);
  filaDiferencia.append(etiqueta("Diferencia"), v);

  caja.append(filaEsperado, filaDiferencia);
}

function etiqueta(texto) {
  const span = document.createElement("span");
  span.textContent = texto;
  return span;
}

function valor(texto) {
  const strong = document.createElement("strong");
  strong.textContent = texto;
  return strong;
}

$("btn-nuevo-corte").onclick = () => abrirFormulario();
$("cancelar-corte").onclick = () => $("dlg-corte").close();

["corte-fondo", "corte-ventas", "corte-gastos", "corte-contado"].forEach(id => {
  $(id).addEventListener("input", actualizarCalculo);
});

$("form-corte").addEventListener("submit", e => {
  e.preventDefault();
  const err = $("corte-error");
  err.hidden = true;

  const fondo = leerNumero("corte-fondo");
  const ventas = leerNumero("corte-ventas");
  const gastos = leerNumero("corte-gastos");
  const contado = leerNumero("corte-contado");

  if (ventas === null) {
    err.textContent = "Escribe las ventas en efectivo (puede ser 0).";
    err.hidden = false;
    return;
  }
  if (contado === null) {
    err.textContent = "Escribe el efectivo contado (puede ser 0).";
    err.hidden = false;
    return;
  }
  if (fondo === null || gastos === null) {
    err.textContent = "Revisa el fondo inicial y los gastos: deben ser números de 0 o más.";
    err.hidden = false;
    return;
  }

  const user = auth.currentUser;
  if (!user) return;

  const caja = $("corte-caja").value.trim() || "Caja principal";
  const notas = $("corte-notas").value.trim();
  const esperado = redondear(fondo + ventas - gastos);
  const diferencia = redondear(contado - esperado);

  $("dlg-corte").close();
  aviso(navigator.onLine
    ? "Guardando corte…"
    : "Guardado en el teléfono. Se enviará cuando haya internet.");

  addDoc(collection(db, "cortes"), {
    empleadoUid: user.uid,
    empleadoNombre: perfil?.nombre || "",
    caja,
    fecha: serverTimestamp(),
    fondo,
    ventas,
    gastos,
    contado,
    esperado,
    diferencia,
    notas,
    estado: "registrado",
    validadoPor: "",
    validadoEn: null
  }).then(() => {
    registrarAccion("corte", `Registró un corte de caja: ${caja}`);
    aviso("Corte guardado.");
  }).catch(x => {
    console.error(x);
    if (!$("dlg-corte").open) $("dlg-corte").showModal();
    aviso(x?.code === "permission-denied"
      ? "Firebase rechazó el corte. Verifica que las reglas de Firestore estén publicadas."
      : "No se pudo guardar el corte. Revisa tu conexión e intenta de nuevo.");
  });
});
