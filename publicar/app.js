const TIPOS = {
  entrada: "Entrada",
  inicio_almuerzo: "Salida a almorzar",
  fin_almuerzo: "Regreso de almorzar",
  salida: "Salida"
};

// Texto del botón y mensaje de confirmación de cada registro.
const ACCIONES = {
  entrada: { boton: "Registrar entrada", listo: "Entrada registrada" },
  inicio_almuerzo: { boton: "Salir a almorzar", listo: "Buen provecho" },
  fin_almuerzo: { boton: "Regresar de almorzar", listo: "Regreso registrado" },
  salida: { boton: "Terminar jornada", listo: "Salida registrada" }
};

// Qué se puede checar según el último registro del día. El primero es el botón principal.
const SIGUIENTES = {
  ninguno: ["entrada"],
  entrada: ["inicio_almuerzo", "salida"],
  inicio_almuerzo: ["fin_almuerzo"],
  fin_almuerzo: ["salida"],
  salida: []
};

const SITUACION = {
  ninguno: "Sin registrar entrada",
  entrada: "Trabajando",
  inicio_almuerzo: "Almorzando",
  fin_almuerzo: "Trabajando",
  salida: "Jornada terminada"
};

const ESTADOS = { en_curso: "En curso", pendiente: "Pendiente", completada: "Completada" };
const ORDEN = Object.keys(ESTADOS);

const $ = (id) => document.getElementById(id);

// Crea un elemento. El texto nunca se interpreta como HTML.
function crear(etiqueta, atributos = {}, ...hijos) {
  const elemento = document.createElement(etiqueta);
  for (const [nombre, valor] of Object.entries(atributos)) {
    if (nombre === "alClic") elemento.addEventListener("click", valor);
    else if (valor !== false) elemento.setAttribute(nombre, valor);
  }
  elemento.append(...hijos);
  return elemento;
}

function icono(nombre) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const uso = document.createElementNS(ns, "use");
  uso.setAttribute("href", `#i-${nombre}`);
  svg.setAttribute("class", "icono");
  svg.setAttribute("aria-hidden", "true");
  svg.append(uso);
  return svg;
}

const mayuscula = (texto) => texto.charAt(0).toUpperCase() + texto.slice(1);

// ---------- Fechas y horas ----------
const claveDia = (fecha) => fecha.toLocaleDateString("en-CA"); // AAAA-MM-DD local
const reloj = (fecha) =>
  fecha.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const hora = (iso) => (iso ? reloj(new Date(iso)) : "—");
const duracion = (ms) => {
  const minutos = Math.max(0, Math.floor(ms / 60000));
  return `${Math.floor(minutos / 60)} h ${String(minutos % 60).padStart(2, "0")} min`;
};
const dinero = (pesos) =>
  pesos.toLocaleString("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });
// Pago por los minutos trabajados completos, redondeado al peso.
const pago = (ms) => Math.round(Math.floor(Math.max(0, ms) / 60000) * CONFIG.pagoPorHora / 60);
const aMinutos = (texto) => {
  const [h, m] = texto.split(":").map(Number);
  return h * 60 + m;
};

// Duración de la jornada sin contar el almuerzo.
const JORNADA = 60000 * (
  aMinutos(CONFIG.horaSalida) - aMinutos(CONFIG.horaEntrada) -
  (aMinutos(CONFIG.finAlmuerzo) - aMinutos(CONFIG.inicioAlmuerzo))
);

// Hora de cierre de un día (AAAA-MM-DD) en la hora del centro de México (UTC-6, sin horario de verano).
const cierre = (clave) => new Date(`${clave}T${CONFIG.horaSalida}:00-06:00`);

// Semana de lunes a domingo; 0 es la actual, -1 la anterior…
function semana(desplazada = 0) {
  const lunes = new Date();
  lunes.setHours(12, 0, 0, 0);
  lunes.setDate(lunes.getDate() - ((lunes.getDay() + 6) % 7) + 7 * desplazada);
  const domingo = new Date(lunes);
  domingo.setDate(lunes.getDate() + 6);
  return { lunes, domingo, desde: claveDia(lunes), hasta: claveDia(domingo) };
}

// Agrupa los registros por día y calcula las horas trabajadas.
// El día lo decide el servidor (columna fecha), con la hora de México.
function porDia(registros) {
  const dias = new Map();
  for (const registro of registros) {
    const clave = registro.fecha || claveDia(new Date(registro.momento));
    if (!dias.has(clave)) dias.set(clave, { marcas: {}, fotos: {}, corregidos: {} });
    const dia = dias.get(clave);
    dia.marcas[registro.tipo] = registro.momento;
    if (registro.foto) dia.fotos[registro.tipo] = registro.foto;
    if (registro.corregido_por) dia.corregidos[registro.tipo] = true;
  }

  const hoy = claveDia(new Date());
  return [...dias.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([clave, { marcas, fotos, corregidos }]) => {
      // Un día pasado sin salida no se puede calcular.
      const fin = marcas.salida || (clave === hoy ? new Date().toISOString() : null);
      let trabajado = null;
      if (marcas.entrada && fin) {
        // Después de la hora de cierre ya no cuenta (ni sube el pago).
        const limite = (iso) => Math.min(new Date(iso), cierre(clave));
        const hasta = limite(fin);
        trabajado = Math.max(0, hasta - new Date(marcas.entrada));
        if (marcas.inicio_almuerzo) {
          trabajado -= Math.max(0, Math.min(limite(marcas.fin_almuerzo || fin), hasta) - limite(marcas.inicio_almuerzo));
        }
        trabajado = Math.max(0, trabajado);
      }
      return { clave, marcas, fotos, corregidos, trabajado };
    });
}

function esRetardo(entradaIso) {
  const entrada = new Date(entradaIso);
  return entrada.getHours() * 60 + entrada.getMinutes() >
    aMinutos(CONFIG.horaEntrada) + CONFIG.minutosTolerancia;
}

function diaDeHoy(registros) {
  const hoy = claveDia(new Date());
  return porDia(registros).find((d) => d.clave === hoy) || { marcas: {}, fotos: {}, trabajado: 0 };
}

function ultimoTipoHoy(registros) {
  const hoy = claveDia(new Date());
  const deHoy = registros.filter((r) => claveDia(new Date(r.momento)) === hoy);
  return deHoy.length ? deHoy[deHoy.length - 1].tipo : "ninguno";
}

// ---------- Piezas de pantalla ----------
// Foto pequeña que abre la grande en otra pestaña. Solo la ve el dueño.
function miniatura(enlace, texto) {
  if (!enlace) return "";
  return crear("a", { class: "miniatura", href: enlace, target: "_blank", rel: "noopener", "aria-label": `Ver foto: ${texto}` },
    crear("img", { src: enlace, alt: "", loading: "lazy" }));
}

function pintarLinea(lista, registros, verFoto = null) {
  const { marcas, fotos } = diaDeHoy(registros);
  const siguiente = SIGUIENTES[ultimoTipoHoy(registros)][0];
  const terminado = Boolean(marcas.salida);

  lista.replaceChildren(...Object.entries(TIPOS).map(([tipo, texto]) => {
    const hecho = Boolean(marcas[tipo]);
    const clase = hecho ? "hecho" : tipo === siguiente ? "siguiente" : "";
    return crear("li", { class: clase },
      crear("span", { class: "punto" }, icono(tipo)),
      crear("span", { class: "paso" }, texto,
        tipo === "entrada" && hecho && esRetardo(marcas.entrada)
          ? crear("span", { class: "retardo" }, " · Retardo") : ""),
      crear("span", { class: "marca-hora" },
        hecho ? hora(marcas[tipo]) : terminado ? "Sin registro" : "Pendiente"),
      verFoto && fotos[tipo] ? miniatura(verFoto(fotos[tipo]), `${texto} ${hora(marcas[tipo])}`) : ""
    );
  }));
}

function avance(titulo, texto, parte, total) {
  const porcentaje = total ? Math.min(100, Math.round((parte / total) * 100)) : 0;
  const barra = crear("span");
  barra.style.width = `${porcentaje}%`;
  return crear("div", { class: "avance" },
    crear("p", { class: "avance-texto" }, crear("span", { class: "nota" }, titulo), crear("strong", {}, texto)),
    crear("div", {
      class: "progreso", role: "progressbar", "aria-label": titulo,
      "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": porcentaje
    }, barra)
  );
}

const avanceJornada = (trabajado) =>
  avance("Tiempo trabajado hoy", `${duracion(trabajado)} de ${duracion(JORNADA)}`, trabajado, JORNADA);

const cifras = (pares) =>
  crear("dl", { class: "cifras" },
    ...pares.map(([nombre, valor]) => crear("div", {}, crear("dt", {}, nombre), crear("dd", {}, valor))));

const vacio = (etiqueta, nombreIcono, texto) =>
  crear(etiqueta, { class: "vacio" }, icono(nombreIcono), crear("p", {}, texto));

// Con `empleados`, una fila por empleado y día (vista "Todos" del dueño).
// El pago solo lo ve el dueño (`conPago`).
// Con `empleado` (vista de uno), el dueño puede corregir las salidas olvidadas.
function pintarHistorial(contenedor, registros, { verFoto = null, conPago = false, empleados = null, empleado: unico = null } = {}) {
  const dias = empleados
    ? empleados.flatMap((e) => porDia(registros.filter((r) => r.empleado_id === e.id)).map((d) => ({ ...d, empleado: e })))
      .sort((a, b) => b.clave.localeCompare(a.clave) || a.empleado.nombre.localeCompare(b.empleado.nombre))
    : porDia(registros).slice(0, 14);
  if (!dias.length) {
    contenedor.replaceChildren(vacio("div", "calendario", "Todavía no hay registros."));
    return;
  }

  const { desde } = semana();
  const estaSemana = dias.filter((d) => d.clave >= desde);
  const trabajados = estaSemana.filter((d) => d.marcas.entrada).length;
  const horasSemana = estaSemana.reduce((suma, d) => suma + (d.trabajado || 0), 0);

  const encabezados = ["Día", ...(empleados ? ["Empleado"] : []), "Entrada", "Almuerzo", "Salida", "Trabajado",
    ...(conPago ? ["Pago"] : []), ...(verFoto ? ["Fotos"] : [])];
  const filas = dias.map(({ clave, marcas, fotos, corregidos, trabajado, empleado }) => {
    const dia = new Date(`${clave}T12:00`).toLocaleDateString("es-MX", {
      weekday: "short", day: "numeric", month: "short"
    });
    const tarde = marcas.entrada && esRetardo(marcas.entrada);
    const valores = [
      mayuscula(dia),
      ...(empleado ? [mayuscula(empleado.nombre)] : []),
      crear("span", tarde ? { class: "retardo" } : {}, hora(marcas.entrada) + (tarde ? " · Retardo" : "")),
      marcas.inicio_almuerzo ? `${hora(marcas.inicio_almuerzo)} – ${hora(marcas.fin_almuerzo)}` : "—",
      crear("span", {}, hora(marcas.salida),
        corregidos.salida ? crear("span", { class: "corregida" }, " · corregida") : ""),
      trabajado === null ? sinSalida(conPago && (empleado || unico), clave, marcas) : duracion(trabajado)
    ];
    if (conPago) valores.push(trabajado === null ? "—" : dinero(pago(trabajado)));
    if (verFoto) {
      const tipos = Object.keys(TIPOS).filter((t) => fotos[t]);
      valores.push(tipos.length
        ? crear("span", { class: "miniaturas" },
          ...tipos.map((t) => miniatura(verFoto(fotos[t]), `${TIPOS[t]} ${hora(marcas[t])}`)))
        : "—");
    }
    return crear("tr", {}, ...valores.map((v, i) => crear("td", { "data-label": encabezados[i] }, v)));
  });

  contenedor.replaceChildren(
    cifras([
      ["Horas esta semana", duracion(horasSemana)],
      ["Días trabajados", String(trabajados)],
      ["Retardos", String(estaSemana.filter((d) => d.marcas.entrada && esRetardo(d.marcas.entrada)).length)],
      ...(conPago ? [["Pago esta semana", dinero(pago(horasSemana))]] : [])
    ]),
    crear("table", {},
      crear("thead", {}, crear("tr", {}, ...encabezados.map((t) => crear("th", { scope: "col" }, t)))),
      crear("tbody", {}, ...filas)
    )
  );
}

// ---------- Calendario ----------
let mesDesplazado = 0; // 0 es el mes actual, -1 el anterior…
let diaElegido = claveDia(new Date());

function mesDe(desplazado) {
  const ahora = new Date();
  const primero = new Date(ahora.getFullYear(), ahora.getMonth() + desplazado, 1, 12);
  const ultimo = new Date(ahora.getFullYear(), ahora.getMonth() + desplazado + 1, 0, 12);
  return { primero, ultimo, desde: claveDia(primero), hasta: claveDia(ultimo) };
}

const fechaLarga = (clave) => mayuscula(new Date(`${clave}T12:00`)
  .toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" }));

/**
 * Mes con los días trabajados y las actividades de cada día.
 * Con `empleados` (vista "Todos"), cada día dice cuántos fueron.
 */
function pintarCalendario(contenedor, opciones) {
  const { registros, actividades, empleados = null, conPago = false } = opciones;
  const { primero, ultimo, desde, hasta } = mesDe(mesDesplazado);
  const hoy = claveDia(new Date());
  if (diaElegido < desde || diaElegido > hasta) diaElegido = hoy >= desde && hoy <= hasta ? hoy : desde;

  // Días trabajados: por empleado y día.
  const grupos = empleados
    ? empleados.map((e) => ({ empleado: e, dias: porDia(registros.filter((r) => r.empleado_id === e.id)) }))
    : [{ empleado: null, dias: porDia(registros) }];
  const delDia = (clave) => grupos.flatMap(({ empleado, dias }) =>
    dias.filter((d) => d.clave === clave && d.marcas.entrada).map((d) => ({ ...d, empleado })));
  const actividadesDel = (clave) => actividades.filter((a) => a.fecha === clave);

  const cambiarMes = (paso) => () => { mesDesplazado += paso; diaElegido = ""; pintar(); };
  const titulo = mayuscula(primero.toLocaleDateString("es-MX", { month: "long", year: "numeric" }));

  const celdas = [];
  for (let i = 0; i < (primero.getDay() + 6) % 7; i++) celdas.push(crear("span", { class: "dia vacio-dia", "aria-hidden": "true" }));
  for (let n = 1; n <= ultimo.getDate(); n++) {
    const clave = claveDia(new Date(primero.getFullYear(), primero.getMonth(), n, 12));
    const trabajos = delDia(clave);
    const tareas = actividadesDel(clave);
    const pendientes = tareas.filter((a) => a.estado !== "completada").length;

    let resumen = "";
    if (empleados) resumen = trabajos.length ? `${trabajos.length} de ${empleados.length}` : "";
    else if (trabajos.length) resumen = trabajos[0].trabajado === null ? "Sin salida" : `${Math.floor(trabajos[0].trabajado / 3600000)} h`;

    const partes = [fechaLarga(clave)];
    if (empleados) partes.push(`${trabajos.length} de ${empleados.length} trabajaron`);
    else partes.push(trabajos.length ? `trabajado, ${resumen}` : "sin registro");
    if (tareas.length) partes.push(`${tareas.length} ${tareas.length === 1 ? "actividad" : "actividades"}`);

    const clases = ["dia", trabajos.length && "trabajado", clave === hoy && "hoy", clave > hoy && "futuro",
      trabajos.some((t) => t.trabajado === null) && "olvido"].filter(Boolean).join(" ");
    celdas.push(crear("button", {
      type: "button",
      class: clases,
      "aria-pressed": String(clave === diaElegido),
      "aria-label": partes.join(", "),
      alClic: () => { diaElegido = clave; pintarCalendario(contenedor, opciones); contenedor.querySelector('[aria-pressed="true"]').focus(); }
    },
      crear("span", { class: "numero" }, String(n)),
      resumen ? crear("span", { class: "resumen-dia" }, resumen) : "",
      tareas.length ? crear("span", { class: `puntos${pendientes ? "" : " listas"}`, "aria-hidden": "true" }, `${tareas.length}`) : ""));
  }

  // Detalle del día elegido.
  const trabajos = delDia(diaElegido);
  const tareas = actividadesDel(diaElegido);
  const nombre = (e) => (e ? `${mayuscula(e.nombre)}: ` : "");
  const detalle = crear("div", { class: "detalle-dia", "aria-live": "polite" },
    crear("h3", {}, fechaLarga(diaElegido)),
    trabajos.length
      ? crear("ul", { class: "lista-dia" }, ...trabajos.map((t) => crear("li", {},
        crear("strong", {}, nombre(t.empleado) || "Trabajó: "),
        `${hora(t.marcas.entrada)} – ${t.marcas.salida ? hora(t.marcas.salida) : "sin salida"}`,
        t.trabajado === null ? "" : ` · ${duracion(t.trabajado)}`,
        conPago && t.trabajado !== null ? ` · ${dinero(pago(t.trabajado))}` : "")))
      : crear("p", { class: "nota" }, diaElegido > hoy ? "Todavía no llega este día." : "No hay registro de trabajo."),
    tareas.length
      ? crear("ul", { class: "lista-dia" }, ...tareas.map((a) => crear("li", {},
        crear("span", { class: `etiqueta ${a.estado}` }, icono(a.estado), ESTADOS[a.estado]),
        " ", a.titulo,
        empleados ? crear("span", { class: "para-quien" }, ` · ${mayuscula(empleados.find((e) => e.id === a.empleado_id)?.nombre || "")}`) : "")))
      : crear("p", { class: "nota" }, "Sin actividades para este día."));

  contenedor.replaceChildren(
    crear("div", { class: "mes" },
      crear("button", { type: "button", class: "boton contorno", "aria-label": "Mes anterior", alClic: cambiarMes(-1) }, icono("atras")),
      crear("p", { class: "mes-titulo", "aria-live": "polite" }, titulo),
      crear("button", { type: "button", class: "boton contorno", "aria-label": "Mes siguiente", alClic: cambiarMes(1) }, icono("flecha"))),
    crear("div", { class: "semana-dias", "aria-hidden": "true" }, ...["L", "M", "M", "J", "V", "S", "D"].map((d) => crear("span", {}, d))),
    crear("div", { class: "dias" }, ...celdas),
    crear("p", { class: "leyenda nota" },
      crear("span", { class: "muestra trabajado" }), empleados ? "Alguien trabajó" : "Día trabajado",
      crear("span", { class: "muestra hoy" }), "Hoy",
      crear("span", { class: "muestra actividad" }), "Actividades del día"),
    detalle);
}

// "Sin salida"; para el dueño, con botón para capturarla.
function sinSalida(empleado, clave, marcas) {
  const texto = crear("span", { class: "retardo" }, "Sin salida");
  if (!empleado) return texto;
  return crear("span", { class: "sin-salida" }, texto,
    crear("button", { type: "button", class: "boton contorno", alClic: () => abrirCorreccion(empleado, clave, marcas) },
      "Corregir"));
}

let correccion = null; // { empleado, clave } mientras la ventana está abierta

function abrirCorreccion(empleado, clave, marcas) {
  const [tipo, momento] = Object.keys(TIPOS).filter((t) => marcas[t]).map((t) => [t, marcas[t]]).pop();
  const ultima = hora(momento);
  const dia = new Date(`${clave}T12:00`).toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });
  $("corregir-texto").textContent = `${mayuscula(empleado.nombre)} · ${dia}. ` + (tipo === "inicio_almuerzo"
    ? `Salió a almorzar a las ${ultima} y no regresó; el almuerzo también terminará a la hora que pongas.`
    : `Su último registro fue ${TIPOS[tipo].toLowerCase()} a las ${ultima}.`);
  const campo = $("corregir-hora");
  campo.min = ultima;
  campo.value = CONFIG.horaSalida > ultima ? CONFIG.horaSalida : ultima;
  correccion = { empleado, clave };
  $("corregir").showModal();
  campo.focus();
}

// ---------- Actividades ----------
const filtros = { empleado: "todas", dueno: "todas" };
let actividadesActuales = [];
let perfilVisible = null; // quien inició sesión
let nombresEmpleados = null; // id → nombre, solo en la vista "Todos" del dueño
let verFotoActividades = () => null;
const evidencias = new Map(); // fotos elegidas que aún no se suben: id → { foto, url }

// "Hoy", "Mañana", "Ayer" o "vie 12 dic".
function cuandoEs(clave) {
  const hoy = new Date(`${claveDia(new Date())}T12:00`);
  const dias = Math.round((new Date(`${clave}T12:00`) - hoy) / 86400000);
  if (dias === 0) return "Hoy";
  if (dias === 1) return "Mañana";
  if (dias === -1) return "Ayer";
  return mayuscula(new Date(`${clave}T12:00`).toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" }));
}
const atrasada = (a) => a.estado !== "completada" && a.fecha < claveDia(new Date());

// Foto de evidencia grande, sin voltear; al tocarla se abre completa.
function fotoEvidencia(enlace, texto) {
  if (!enlace) return "";
  return crear("a", { class: "evidencia", href: enlace, target: "_blank", rel: "noopener", "aria-label": `Ver foto: ${texto}` },
    crear("img", { src: enlace, alt: "", loading: "lazy" }));
}

// El empleado toma la foto; hasta entonces el botón de completar no se activa.
function completarConEvidencia(a) {
  const elegida = evidencias.get(a.id);
  const entrada = crear("input", { type: "file", accept: "image/*", capture: "environment", hidden: "" });
  entrada.addEventListener("change", async () => {
    const archivo = entrada.files[0];
    if (!archivo) return;
    try {
      const foto = await Camara.reducirFoto(archivo);
      if (evidencias.has(a.id)) URL.revokeObjectURL(evidencias.get(a.id).url);
      evidencias.set(a.id, { foto, url: URL.createObjectURL(foto) });
      avisar("");
    } catch (e) {
      console.error(e);
      avisar(e.mostrar ? e.message : "No se pudo abrir esa foto.");
    }
    pintarActividades("empleado");
    $(`completar-${a.id}`)?.focus();
  });

  const tomar = crear("button", { type: "button", class: "boton contorno", alClic: () => entrada.click() },
    icono("camara"), elegida ? "Cambiar foto" : "Tomar foto de evidencia");

  const completar = crear("button", {
    type: "button",
    id: `completar-${a.id}`,
    class: "boton",
    disabled: !elegida,
    "aria-describedby": elegida ? false : `falta-${a.id}`,
    alClic: (evento) => {
      evento.currentTarget.disabled = true;
      intentar(async () => {
        await Datos.completarActividad(a.id, perfilVisible.id, elegida.foto);
        URL.revokeObjectURL(elegida.url);
        evidencias.delete(a.id);
      }, "Actividad completada");
    }
  }, icono("completada"), "Marcar completada");

  return [
    elegida
      ? crear("figure", { class: "evidencia previa" }, crear("img", { src: elegida.url, alt: "Foto de evidencia elegida" }))
      : crear("p", { class: "nota falta", id: `falta-${a.id}` }, "Toma una foto de lo que hiciste para poder completarla."),
    entrada, tomar, completar
  ];
}

function pintarActividades(rol) {
  const esDueno = rol === "dueno";
  const elegido = filtros[rol];
  const opciones = { todas: "Todas", ...ESTADOS };

  $(`filtros-${rol}`).replaceChildren(...Object.entries(opciones).map(([clave, texto]) => {
    const total = actividadesActuales.filter((a) => clave === "todas" || a.estado === clave).length;
    return crear("button", {
      type: "button",
      "aria-pressed": String(clave === elegido),
      alClic: () => {
        filtros[rol] = clave;
        pintarActividades(rol);
        $(`filtros-${rol}`).querySelector('[aria-pressed="true"]').focus();
      }
    }, `${texto} (${total})`);
  }));

  const visibles = actividadesActuales
    .filter((a) => elegido === "todas" || a.estado === elegido)
    .sort((a, b) => ORDEN.indexOf(a.estado) - ORDEN.indexOf(b.estado) || a.fecha.localeCompare(b.fecha));

  const lista = $(`actividades-${rol}`);
  if (!visibles.length) {
    lista.replaceChildren(vacio("li", "completada",
      actividadesActuales.length ? "No hay actividades en este filtro." : "No hay actividades asignadas."));
    return;
  }

  const boton = (texto, clase, alClic) =>
    crear("button", { type: "button", class: `boton ${clase}`, alClic }, texto);
  const mover = (id, estado, mensaje) => (evento) => {
    evento.currentTarget.disabled = true;
    intentar(() => Datos.cambiarEstado(id, estado), mensaje);
  };

  lista.replaceChildren(...visibles.map((a) => {
    let accion;
    if (esDueno) {
      const editarla = boton("Editar", "texto", () => abrirEdicion(a));
      editarla.prepend(icono("lapiz"));
      const borrar = boton("Borrar", "peligro", () => {
        if (!confirm(`¿Borrar la actividad "${a.titulo}"?`)) return;
        intentar(() => Datos.borrarActividad(a.id), "Actividad borrada");
      });
      borrar.prepend(icono("basura"));
      accion = crear("div", { class: "acciones-ficha" }, editarla, borrar);
    } else if (a.estado === "pendiente") {
      accion = boton("Empezar", "", mover(a.id, "en_curso", "Actividad en curso"));
    } else if (a.estado === "en_curso") {
      accion = completarConEvidencia(a);
    } else {
      accion = boton("Regresar a en curso", "contorno", mover(a.id, "en_curso", "Actividad en curso"));
    }

    return crear("li", { class: `ficha ${a.estado}` },
      crear("span", { class: `etiqueta ${a.estado}` }, icono(a.estado), ESTADOS[a.estado]),
      crear("h3", {}, a.titulo),
      crear("span", { class: `cuando${atrasada(a) ? " atrasada" : ""}` }, icono("calendario"),
        cuandoEs(a.fecha) + (atrasada(a) ? " · atrasada" : "")),
      esDueno && nombresEmpleados
        ? crear("span", { class: "para-quien" }, `Para ${mayuscula(nombresEmpleados.get(a.empleado_id) || "empleado eliminado")}`)
        : "",
      a.descripcion ? crear("p", {}, a.descripcion) : "",
      a.evidencia ? fotoEvidencia(verFotoActividades(a.evidencia), `Evidencia de ${a.titulo}`) : "",
      ...[accion].flat()
    );
  }));
}

// ---------- Editar actividad (dueño) ----------
let editando = null; // la actividad abierta en la ventana

function abrirEdicion(a) {
  editando = a;
  const opciones = todosEmpleados.filter((e) => e.activo || e.id === a.empleado_id);
  $("editar-para").replaceChildren(...opciones.map((e) =>
    crear("option", { value: e.id }, mayuscula(e.nombre) + (e.activo ? "" : " (dado de baja)"))));
  $("editar-para").value = a.empleado_id;
  $("editar-nombre").value = a.titulo;
  $("editar-descripcion").value = a.descripcion;
  $("editar-fecha").value = a.fecha;
  $("editar").showModal();
  $("editar-nombre").focus();
}

// ---------- Empleado ----------
// La primera vez el empleado registra su rostro; después se compara con él.
async function registrarRostro(perfil) {
  const rostro = await Camara.tomarRostro();
  if (!rostro) return false; // canceló
  const foto = await Datos.subirFoto(perfil.id, "rostro", rostro.foto);
  await Datos.registrarRostro(rostro.descriptor, foto);
}

// Verifica el rostro y la ubicación, sube la foto y guarda el registro.
// La base de datos vuelve a revisar la ubicación y que exista la foto.
async function checarConRostro(tipo, perfil) {
  const lugar = Camara.ubicacion();
  const papeleria = Datos.ajustes();
  lugar.catch(() => {}); // el error se muestra abajo, al esperarla
  papeleria.catch(() => {});

  const rostro = await Camara.tomarRostro(new Float32Array(perfil.rostro));
  if (!rostro) return false; // canceló

  mensaje("Revisando tu ubicación…");
  const [aqui, ajustes] = await Promise.all([lugar, papeleria]);
  const metros = Camara.distancia(ajustes, aqui);
  if (metros > ajustes.radio_metros + Math.min(aqui.precision_metros, 50)) {
    throw Camara.aviso(`Estás a ${Math.round(metros)} m de la papelería. Solo puedes checar ahí.`);
  }
  const foto = await Datos.subirFoto(perfil.id, tipo, rostro.foto);
  await Datos.checar(tipo, foto, aqui);
}

function pintarChecador(perfil, registros) {
  const ultimo = ultimoTipoHoy(registros);
  $("saludo").textContent = `Hola, ${mayuscula(perfil.nombre)}`;
  $("estado-hoy").textContent = SITUACION[ultimo];

  let botones;
  if (!perfil.rostro) {
    const boton = crear("button", {
      type: "button",
      class: "boton grande",
      alClic: () => {
        boton.disabled = true;
        intentar(() => registrarRostro(perfil), "Rostro registrado. Ya puedes checar.");
      }
    }, icono("camara"), "Registrar mi rostro");
    botones = [crear("p", { class: "nota" }, "Antes de checar por primera vez, registra tu rostro."), boton];
  } else {
    botones = SIGUIENTES[ultimo].map((tipo, i) => {
      const boton = crear("button", {
        type: "button",
        class: i === 0 ? "boton grande" : "boton contorno",
        alClic: () => {
          // La salida cierra el día, así que se confirma.
          if (tipo === "salida" && !confirm("¿Registrar tu salida? Ya no podrás checar más hoy.")) return;
          boton.disabled = true; // evita el doble clic
          intentar(() => checarConRostro(tipo, perfil), ACCIONES[tipo].listo);
        }
      }, icono(tipo), ACCIONES[tipo].boton);
      return boton;
    });
    if (!botones.length) botones = [crear("p", { class: "nota" }, "Tu jornada de hoy quedó registrada.")];
  }
  $("botones-checador").replaceChildren(...botones);

  pintarLinea($("linea-empleado"), registros);
  $("avance-empleado").replaceChildren(avanceJornada(diaDeHoy(registros).trabajado || 0));
}

function pintarPendientes() {
  const faltan = actividadesActuales.filter((a) => a.estado !== "completada").length;
  $("contador").textContent = faltan;
  $("contador").hidden = !faltan;
  $("pendientes").replaceChildren(
    crear("span", {}, !faltan ? "No tienes actividades pendientes"
      : faltan === 1 ? "Tienes 1 actividad por terminar" : `Tienes ${faltan} actividades por terminar`),
    icono("flecha")
  );
}

// ---------- Dueño ----------
function pintarResumen(nombre, registros, verFoto) {
  const completadas = actividadesActuales.filter((a) => a.estado === "completada").length;
  const total = actividadesActuales.length;

  $("persona").replaceChildren(
    crear("span", { class: "avatar", "aria-hidden": "true" }, nombre.charAt(0)),
    crear("div", {},
      crear("h3", {}, mayuscula(nombre)),
      crear("span", { class: "pildora" }, SITUACION[ultimoTipoHoy(registros)]))
  );
  pintarLinea($("linea-dueno"), registros, verFoto);

  $("resumen-hoy").replaceChildren(
    cifras([
      ["Horario", `${CONFIG.horaEntrada} – ${CONFIG.horaSalida}`],
      ["Almuerzo", `${CONFIG.inicioAlmuerzo} – ${CONFIG.finAlmuerzo}`]
    ]),
    avanceJornada(diaDeHoy(registros).trabajado || 0),
    avance("Actividades completadas", `${completadas} de ${total}`, completadas, total)
  );
}

// Hoy de todos los empleados: una tarjeta por persona.
function pintarHoyTodos(empleados, registros, verFoto) {
  $("hoy-todos").replaceChildren(...empleados.map((e) => {
    const suyos = registros.filter((r) => r.empleado_id === e.id);
    const actividades = actividadesActuales.filter((a) => a.empleado_id === e.id);
    const completadas = actividades.filter((a) => a.estado === "completada").length;
    const linea = crear("ol", { class: "linea" });
    pintarLinea(linea, suyos, verFoto);
    return crear("li", { class: "tarjeta" },
      crear("div", { class: "persona" },
        crear("span", { class: "avatar", "aria-hidden": "true" }, e.nombre.charAt(0)),
        crear("div", {},
          crear("h3", {}, mayuscula(e.nombre)),
          crear("span", { class: "pildora" }, SITUACION[ultimoTipoHoy(suyos)]))),
      linea,
      avanceJornada(diaDeHoy(suyos).trabajado || 0),
      avance("Actividades completadas", `${completadas} de ${actividades.length}`, completadas, actividades.length));
  }));
}

// Horas y pago de cada empleado en la semana elegida.
let semanaDesplazada = 0;

function pintarNomina(empleados, registros) {
  const { lunes, domingo } = semana(semanaDesplazada);
  const formato = (fecha, conAno) => fecha.toLocaleDateString("es-MX",
    { day: "numeric", month: "short", ...(conAno && { year: "numeric" }) });
  $("semana-texto").textContent =
    `${semanaDesplazada === 0 ? "Esta semana · " : ""}${formato(lunes)} – ${formato(domingo, true)}`;
  $("semana-siguiente").disabled = semanaDesplazada === 0;

  if (!empleados.length) {
    $("nomina").replaceChildren(vacio("div", "equipo", "Todavía no hay empleados. Crea sus cuentas en Equipo."));
    return;
  }

  const hoy = claveDia(new Date());
  const encabezados = ["Empleado", "Días trabajados", "Horas", "Retardos", "Pago"];
  let totalPago = 0;
  let totalHoras = 0;

  const filas = empleados.map((empleado) => {
    const dias = porDia(registros.filter((r) => r.empleado_id === empleado.id))
      .filter((d) => d.marcas.entrada);
    const olvidadas = dias.filter((d) => !d.marcas.salida && d.clave !== hoy).length;
    const horas = dias.reduce((suma, d) => suma + (d.trabajado || 0), 0);
    totalPago += pago(horas);
    totalHoras += horas;

    const valores = [
      crear("span", {}, mayuscula(empleado.nombre),
        empleado.activo ? "" : crear("span", { class: "nota" }, " · dado de baja")),
      crear("span", {}, String(dias.length),
        olvidadas ? " · " : "",
        olvidadas ? crear("a", {
          class: "retardo",
          href: "#historial",
          title: "Corregir en Historial",
          alClic: () => { empleadoElegido = empleado.id; pintar(); }
        }, `${olvidadas} sin salida`) : ""),
      duracion(horas),
      String(dias.filter((d) => esRetardo(d.marcas.entrada)).length),
      crear("strong", {}, dinero(pago(horas)))
    ];
    return crear("tr", {}, ...valores.map((v, i) => crear("td", { "data-label": encabezados[i] }, v)));
  });

  $("nomina").replaceChildren(
    cifras([
      ["Total a pagar", dinero(totalPago)],
      ["Horas trabajadas", duracion(totalHoras)],
      ["Pago por hora", dinero(CONFIG.pagoPorHora)]
    ]),
    crear("table", {},
      crear("thead", {}, crear("tr", {}, ...encabezados.map((t) => crear("th", { scope: "col" }, t)))),
      crear("tbody", {}, ...filas)
    ),
    crear("p", { class: "nota ayuda" },
      `Se pagan ${dinero(CONFIG.pagoPorHora)} por hora trabajada, contada por minuto y sin el almuerzo. ` +
      "Los días sin salida registrada no suman horas.")
  );
}

function pintarEquipo(empleados, verFoto) {
  $("lista-empleados").replaceChildren(...(empleados.length
    ? empleados.map((e) => {
      const foto = e.foto_rostro && verFoto(e.foto_rostro);
      const nombre = mayuscula(e.nombre);
      const borrarRostro = e.foto_rostro
        ? crear("button", {
          type: "button",
          class: "boton peligro",
          alClic: () => {
            if (!confirm(`¿Borrar el rostro de ${nombre}? Tendrá que registrarlo otra vez antes de checar.`)) return;
            intentar(() => Datos.borrarRostro(e.id), "Rostro borrado");
          }
        }, icono("camara"), "Borrar rostro")
        : "";
      const eliminar = crear("button", {
        type: "button",
        class: "boton peligro",
        alClic: (evento) => {
          if (!confirm(`¿Eliminar a ${nombre}?

Ya no podrá entrar a la app ni checar. ` +
            "Sus horas registradas se conservan para la nómina. Esto no se puede deshacer.")) return;
          evento.currentTarget.disabled = true;
          if (empleadoElegido === e.id) empleadoElegido = null;
          intentar(() => Datos.eliminarEmpleado(e.id), `${nombre} fue eliminado`);
        }
      }, icono("basura"), "Eliminar");
      return crear("li", { class: "ficha empleado" },
        foto ? miniatura(foto, `Rostro de ${e.nombre}`)
          : crear("span", { class: "avatar", "aria-hidden": "true" }, e.nombre.charAt(0)),
        crear("div", {},
          crear("h3", {}, mayuscula(e.nombre)),
          crear("p", {}, e.foto_rostro ? "Rostro registrado" : "Registrará su rostro al entrar")),
        crear("div", { class: "acciones-empleado" }, borrarRostro, eliminar));
    })
    : [vacio("li", "equipo", "Todavía no hay empleados.")]));
}

// Enlaces de las fotos privadas, guardados ~50 min para no pedirlos cada 30 s.
const enlaces = new Map();
async function enlacesDe(rutas) {
  const ahora = Date.now();
  const faltan = [...new Set(rutas)].filter((r) => !(enlaces.get(r)?.vence > ahora));
  if (faltan.length) {
    try {
      const nuevos = await Datos.enlacesFotos(faltan);
      for (const [ruta, url] of Object.entries(nuevos)) enlaces.set(ruta, { url, vence: ahora + 50 * 60000 });
    } catch (e) {
      console.error(e); // sin fotos, pero el resto de la pantalla sí se muestra
    }
  }
  return (ruta) => enlaces.get(ruta)?.url;
}

// ---------- Navegación y carga ----------
let empleadoElegido = null; // a quién está viendo el dueño: un id o "todos"
let empleadosActivos = [];
let todosEmpleados = []; // también los dados de baja
let turno = 0; // evita que una carga vieja pise a una más nueva
let rolVisible = null;
let cuantosEmpleados = 0;
const PANTALLAS_GENERALES = ["nomina", "equipo"]; // no dependen del empleado elegido
let relojMensaje;

function avisar(texto) {
  $("aviso").textContent = texto;
  $("aviso").hidden = !texto;
}

// Mensaje corto que desaparece solo.
function mensaje(texto) {
  $("mensaje").textContent = texto;
  $("mensaje").classList.add("visible");
  clearTimeout(relojMensaje);
  relojMensaje = setTimeout(() => {
    $("mensaje").classList.remove("visible");
    $("mensaje").textContent = "";
  }, 3000);
}

// Muestra la pantalla que indica la dirección (#actividades, #horas…).
function mostrarPantalla() {
  if (rolVisible !== "empleado" && rolVisible !== "dueno") return;
  const pantallas = [...$(`vista-${rolVisible}`).querySelectorAll("[data-pantalla]")];
  const pedida = location.hash.slice(1);
  const actual = pantallas.find((p) => p.dataset.pantalla === pedida) || pantallas[0];
  pantallas.forEach((p) => { p.hidden = p !== actual; });
  $("selector-empleado").hidden =
    cuantosEmpleados < 2 || PANTALLAS_GENERALES.includes(actual.dataset.pantalla);
  $(`nav-${rolVisible}`).querySelectorAll("a").forEach((enlace) => {
    if (enlace.hash === `#${actual.dataset.pantalla}`) enlace.setAttribute("aria-current", "page");
    else enlace.removeAttribute("aria-current");
  });
}

// Hace un cambio, muestra el resultado y vuelve a cargar.
// Si la acción devuelve false (la persona canceló), no se muestra el mensaje de listo.
async function intentar(accion, listo) {
  let error = "";
  let hecho = true;
  try {
    hecho = (await accion()) !== false;
  } catch (e) {
    console.error(e);
    // Los avisos de la base de datos (P0001) y de la cámara (mostrar) ya vienen en español.
    error = e.code === "P0001" || e.mostrar ? e.message : "No se pudo guardar. Revisa tu internet e intenta de nuevo.";
  }
  await pintar();
  if (error) avisar(error);
  else if (listo && hecho) mensaje(listo);
  return !error && hecho;
}

function mostrarVista(rol, nombre = "") {
  rolVisible = rol;
  const quien = rol === "dueno" ? "Dueño" : mayuscula(nombre);
  $("cargando").hidden = true;
  $("vista-acceso").hidden = rol !== null;
  $("vista-empleado").hidden = rol !== "empleado";
  $("vista-dueno").hidden = rol !== "dueno";
  $("sesion").hidden = rol === null;
  $("nav-empleado").hidden = rol !== "empleado";
  $("nav-dueno").hidden = rol !== "dueno";
  $("quien").textContent = quien;
  $("inicial").textContent = quien.charAt(0);
  mostrarPantalla();
}

async function cargar(actual) {
  const perfil = await Datos.perfilActual();
  if (actual !== turno) return;
  if (!perfil) return mostrarVista(null);

  if (perfil.rol === "sin_perfil") {
    mostrarVista("sin_perfil");
    return avisar("Esta cuenta no tiene perfil. Se creó antes de ejecutar el SQL: bórrala en Supabase y créala otra vez.");
  }

  if (perfil.rol === "empleado") {
    const mes = mesDe(mesDesplazado);
    const [registros, actividades, delMes] = await Promise.all([
      Datos.registros(perfil.id), Datos.actividades(perfil.id), Datos.registrosEntre(mes.desde, mes.hasta)]);
    const verFoto = await enlacesDe(actividades.map((a) => a.evidencia).filter(Boolean));
    if (actual !== turno) return;
    perfilVisible = perfil;
    actividadesActuales = actividades;
    verFotoActividades = verFoto;
    mostrarVista("empleado", perfil.nombre);
    pintarActividades("empleado");
    pintarChecador(perfil, registros);
    pintarPendientes();
    pintarCalendario($("calendario-empleado"), { registros: delMes, actividades });
    pintarHistorial($("historial-empleado"), registros);
    return;
  }

  // ---- Dueño: un empleado o todos (si hay más de uno).
  const todos = await Datos.empleados(); // incluye a los dados de baja, para la nómina
  const empleados = todos.filter((e) => e.activo);
  let empleado = empleados.find((e) => e.id === empleadoElegido) || null;
  const verTodos = !empleado && empleados.length > 1;
  if (!empleado && !verTodos) empleado = empleados[0] || null;
  empleadoElegido = verTodos ? "todos" : empleado?.id || null;

  // Registros de las últimas dos semanas de todos; se filtran aquí por empleado.
  const hace13 = new Date();
  hace13.setDate(hace13.getDate() - 13);
  const { desde, hasta } = semana(semanaDesplazada);
  const mes = mesDe(mesDesplazado);
  const [recientes, actividades, deLaSemana, delMes] = await Promise.all([
    Datos.registrosEntre(claveDia(hace13), claveDia(new Date())),
    verTodos ? Datos.actividades() : empleado ? Datos.actividades(empleado.id) : [],
    Datos.registrosEntre(desde, hasta),
    Datos.registrosEntre(mes.desde, mes.hasta)
  ]);
  if (actual !== turno) return;
  const registros = verTodos ? recientes : recientes.filter((r) => r.empleado_id === empleado?.id);
  cuantosEmpleados = empleados.length;
  empleadosActivos = empleados;
  todosEmpleados = todos;

  // Enlaces de todas las fotos privadas que se van a mostrar.
  const verFoto = await enlacesDe([
    ...actividades.map((a) => a.evidencia), ...registros.map((r) => r.foto), ...empleados.map((e) => e.foto_rostro)
  ].filter(Boolean));
  if (actual !== turno) return;

  perfilVisible = perfil;
  actividadesActuales = actividades;
  verFotoActividades = verFoto;
  nombresEmpleados = verTodos ? new Map(todos.map((e) => [e.id, e.nombre])) : null;
  mostrarVista("dueno");
  pintarActividades("dueno");

  $("empleado").replaceChildren(
    ...(empleados.length > 1 ? [crear("option", { value: "todos" }, "Todos")] : []),
    ...empleados.map((e) => crear("option", { value: e.id }, mayuscula(e.nombre))));
  $("empleado").value = empleadoElegido || "";
  if (!empleados.length) avisar("Todavía no hay empleados. Crea sus cuentas en Equipo.");

  // Formulario de actividad: en "Todos" hay que elegir para quién es.
  const para = $("para");
  const paraAntes = para.value;
  para.replaceChildren(
    crear("option", { value: "" }, "Elige…"),
    crear("option", { value: "todos" }, "Todos los empleados"),
    ...empleados.map((e) => crear("option", { value: e.id }, mayuscula(e.nombre))));
  para.value = [...para.options].some((o) => o.value === paraAntes) ? paraAntes : "";
  $("campo-para").hidden = !verTodos;
  para.required = verTodos;
  $("form-actividad").classList.toggle("con-para", verTodos);

  $("hoy-todos").hidden = !verTodos;
  $("hoy-uno").hidden = verTodos;
  if (verTodos) pintarHoyTodos(empleados, registros, verFoto);
  else pintarResumen(empleado?.nombre || "Sin empleado", registros, verFoto);
  pintarCalendario($("calendario-dueno"), {
    registros: verTodos ? delMes : delMes.filter((r) => r.empleado_id === empleado?.id),
    actividades, empleados: verTodos ? empleados : null, conPago: true
  });
  pintarHistorial($("historial-dueno"), registros,
    { verFoto, conPago: true, empleados: verTodos ? empleados : null, empleado });
  // En la nómina salen también los dados de baja que trabajaron esa semana.
  pintarNomina(todos.filter((e) => e.activo || deLaSemana.some((r) => r.empleado_id === e.id)), deLaSemana);
  pintarEquipo(empleados, verFoto);
}

async function pintar() {
  const actual = ++turno;
  try {
    avisar("");
    await cargar(actual);
  } catch (e) {
    console.error(e);
    if (actual !== turno) return;
    $("cargando").hidden = true;
    avisar("No se pudo cargar la información. Revisa tu internet y recarga la página.");
  }
}

function actualizarReloj() {
  const ahora = new Date();
  $("reloj").textContent = reloj(ahora);
  $("fecha-hoy").textContent = ahora.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });
}

// ---------- Eventos ----------
window.addEventListener("hashchange", () => {
  mostrarPantalla();
  window.scrollTo(0, 0);
});

// Salta la navegación sin cambiar la pantalla actual.
$("saltar").addEventListener("click", (evento) => {
  evento.preventDefault();
  $("contenido").focus();
});

$("ver-contrasena").addEventListener("click", (evento) => {
  const mostrar = $("contrasena").type === "password";
  $("contrasena").type = mostrar ? "text" : "password";
  evento.currentTarget.textContent = mostrar ? "Ocultar" : "Mostrar";
  evento.currentTarget.setAttribute("aria-pressed", String(mostrar));
});

$("form-acceso").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const formulario = evento.target;
  const boton = formulario.querySelector('[type="submit"]');
  boton.disabled = true;
  boton.textContent = "Entrando…";
  avisar("");
  try {
    await Datos.iniciarSesion(formulario.correo.value.trim(), formulario.contrasena.value);
    formulario.reset();
    $("contrasena").type = "password";
    $("ver-contrasena").textContent = "Mostrar";
    $("ver-contrasena").setAttribute("aria-pressed", "false");
    await pintar();
  } catch (e) {
    console.error(e);
    avisar(e.code === "invalid_credentials"
      ? "Correo o contraseña incorrectos."
      : e.code === "email_not_confirmed"
        ? "Ese correo no está confirmado en Supabase."
        : "No se pudo iniciar sesión. Intenta de nuevo.");
  }
  boton.disabled = false;
  boton.textContent = "Entrar";
});

$("salir").addEventListener("click", async () => {
  await Datos.cerrarSesion();
  empleadoElegido = null;
  semanaDesplazada = 0;
  mesDesplazado = 0;
  diaElegido = claveDia(new Date());
  perfilVisible = null;
  evidencias.forEach(({ url }) => URL.revokeObjectURL(url));
  evidencias.clear();
  filtros.empleado = filtros.dueno = "todas";
  history.replaceState(null, "", location.pathname + location.search);
  pintar();
});

$("empleado").addEventListener("change", (evento) => {
  empleadoElegido = evento.target.value;
  pintar();
});

$("form-actividad").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const formulario = evento.target;
  const titulo = formulario.titulo.value.trim();
  if (!titulo) return formulario.titulo.focus();
  if (!empleadoElegido) return avisar("Primero crea la cuenta del empleado.");
  let para = empleadoElegido;
  if (para === "todos") {
    if (!formulario.para.value) {
      avisar("Elige para quién es la actividad.");
      return formulario.para.focus();
    }
    para = formulario.para.value === "todos" ? empleadosActivos.map((e) => e.id) : formulario.para.value;
  }
  const boton = formulario.querySelector("button");
  boton.disabled = true;
  const guardado = await intentar(() =>
    Datos.crearActividad(para, titulo, formulario.descripcion.value.trim(), formulario.fecha.value),
    Array.isArray(para) ? `Actividad asignada a ${para.length} empleados` : "Actividad asignada");
  if (guardado) { // si falló, no se pierde lo escrito
    formulario.titulo.value = "";
    formulario.descripcion.value = "";
  }
  boton.disabled = false;
});

$("editar-cancelar").addEventListener("click", () => $("editar").close());
$("editar").addEventListener("close", () => { editando = null; });
$("form-editar").addEventListener("submit", (evento) => {
  evento.preventDefault();
  if (!editando) return;
  const formulario = evento.target;
  const titulo = formulario.titulo.value.trim();
  if (!titulo) return formulario.titulo.focus();
  const { id } = editando;
  const cambios = {
    empleado_id: formulario.para.value,
    titulo,
    descripcion: formulario.descripcion.value.trim(),
    fecha: formulario.fecha.value
  };
  $("editar").close();
  intentar(() => Datos.editarActividad(id, cambios), "Actividad actualizada");
});

$("corregir-cancelar").addEventListener("click", () => $("corregir").close());
$("corregir").addEventListener("close", () => { correccion = null; });
$("form-corregir").addEventListener("submit", (evento) => {
  evento.preventDefault();
  if (!correccion) return;
  const { empleado, clave } = correccion;
  const horaSalida = $("corregir-hora").value;
  $("corregir").close();
  intentar(() => Datos.corregirSalida(empleado.id, clave, horaSalida),
    `Salida de ${mayuscula(empleado.nombre)} corregida`);
});

$("semana-anterior").addEventListener("click", () => { semanaDesplazada--; pintar(); });
$("semana-siguiente").addEventListener("click", () => {
  semanaDesplazada = Math.min(0, semanaDesplazada + 1);
  pintar();
});

$("form-empleado").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const formulario = evento.target;
  const nombre = formulario.nombre.value.trim();
  const boton = formulario.querySelector("button");
  boton.disabled = true;
  const guardado = await intentar(async () => {
    empleadoElegido = await Datos.crearEmpleado(nombre, formulario.correo.value.trim(), formulario.contrasena.value);
  }, `Cuenta creada para ${nombre}`);
  if (guardado) formulario.reset();
  boton.disabled = false;
});

$("fecha-actividad").value = claveDia(new Date()); // por defecto, para hoy
$("negocio").textContent = `Checador · ${CONFIG.negocio}`;
$("horario").textContent =
  `Horario ${CONFIG.horaEntrada} – ${CONFIG.horaSalida}
Almuerzo ${CONFIG.inicioAlmuerzo} – ${CONFIG.finAlmuerzo}
Se checa con tu rostro, dentro de la papelería`;
actualizarReloj();
setInterval(actualizarReloj, 1000);

if (Datos.disponible) {
  setInterval(pintar, 30000); // trae los cambios del otro usuario
  document.addEventListener("visibilitychange", () => { if (!document.hidden) pintar(); });
  pintar();
} else {
  $("cargando").hidden = true;
  avisar("No se pudo conectar. Revisa tu internet y recarga la página.");
}
