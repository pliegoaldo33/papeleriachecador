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
const aMinutos = (texto) => {
  const [h, m] = texto.split(":").map(Number);
  return h * 60 + m;
};

// Duración de la jornada sin contar el almuerzo.
const JORNADA = 60000 * (
  aMinutos(CONFIG.horaSalida) - aMinutos(CONFIG.horaEntrada) -
  (aMinutos(CONFIG.finAlmuerzo) - aMinutos(CONFIG.inicioAlmuerzo))
);

// Agrupa los registros por día y calcula las horas trabajadas.
function porDia(registros) {
  const dias = new Map();
  for (const registro of registros) {
    const clave = claveDia(new Date(registro.momento));
    if (!dias.has(clave)) dias.set(clave, {});
    dias.get(clave)[registro.tipo] = registro.momento;
  }

  const hoy = claveDia(new Date());
  return [...dias.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([clave, marcas]) => {
      // Un día pasado sin salida no se puede calcular.
      const fin = marcas.salida || (clave === hoy ? new Date().toISOString() : null);
      let trabajado = null;
      if (marcas.entrada && fin) {
        trabajado = new Date(fin) - new Date(marcas.entrada);
        if (marcas.inicio_almuerzo) {
          trabajado -= new Date(marcas.fin_almuerzo || fin) - new Date(marcas.inicio_almuerzo);
        }
      }
      return { clave, marcas, trabajado };
    });
}

function esRetardo(entradaIso) {
  const entrada = new Date(entradaIso);
  return entrada.getHours() * 60 + entrada.getMinutes() >
    aMinutos(CONFIG.horaEntrada) + CONFIG.minutosTolerancia;
}

function diaDeHoy(registros) {
  const hoy = claveDia(new Date());
  return porDia(registros).find((d) => d.clave === hoy) || { marcas: {}, trabajado: 0 };
}

function ultimoTipoHoy(registros) {
  const hoy = claveDia(new Date());
  const deHoy = registros.filter((r) => claveDia(new Date(r.momento)) === hoy);
  return deHoy.length ? deHoy[deHoy.length - 1].tipo : "ninguno";
}

// ---------- Piezas de pantalla ----------
function pintarLinea(lista, registros) {
  const { marcas } = diaDeHoy(registros);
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
        hecho ? hora(marcas[tipo]) : terminado ? "Sin registro" : "Pendiente")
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

function pintarHistorial(contenedor, registros) {
  const dias = porDia(registros);
  if (!dias.length) {
    contenedor.replaceChildren(vacio("div", "calendario", "Todavía no hay registros."));
    return;
  }

  const lunes = new Date();
  lunes.setDate(lunes.getDate() - ((lunes.getDay() + 6) % 7));
  const semana = dias.filter((d) => d.clave >= claveDia(lunes));

  const encabezados = ["Día", "Entrada", "Almuerzo", "Salida", "Trabajado"];
  const filas = dias.slice(0, 14).map(({ clave, marcas, trabajado }) => {
    const dia = new Date(`${clave}T12:00`).toLocaleDateString("es-MX", {
      weekday: "short", day: "numeric", month: "short"
    });
    const tarde = marcas.entrada && esRetardo(marcas.entrada);
    const valores = [
      mayuscula(dia),
      crear("span", tarde ? { class: "retardo" } : {}, hora(marcas.entrada) + (tarde ? " · Retardo" : "")),
      marcas.inicio_almuerzo ? `${hora(marcas.inicio_almuerzo)} – ${hora(marcas.fin_almuerzo)}` : "—",
      hora(marcas.salida),
      trabajado === null ? "Sin salida" : duracion(trabajado)
    ];
    return crear("tr", {}, ...valores.map((v, i) => crear("td", { "data-label": encabezados[i] }, v)));
  });

  contenedor.replaceChildren(
    cifras([
      ["Horas esta semana", duracion(semana.reduce((suma, d) => suma + (d.trabajado || 0), 0))],
      ["Días trabajados", String(semana.filter((d) => d.marcas.entrada).length)],
      ["Retardos", String(semana.filter((d) => d.marcas.entrada && esRetardo(d.marcas.entrada)).length)]
    ]),
    crear("table", {},
      crear("thead", {}, crear("tr", {}, ...encabezados.map((t) => crear("th", { scope: "col" }, t)))),
      crear("tbody", {}, ...filas)
    )
  );
}

// ---------- Actividades ----------
const filtros = { empleado: "todas", dueno: "todas" };
let actividadesActuales = [];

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
    .sort((a, b) => ORDEN.indexOf(a.estado) - ORDEN.indexOf(b.estado));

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
      accion = boton("Borrar", "peligro", () => {
        if (!confirm(`¿Borrar la actividad "${a.titulo}"?`)) return;
        intentar(() => Datos.borrarActividad(a.id), "Actividad borrada");
      });
      accion.prepend(icono("basura"));
    } else if (a.estado === "pendiente") {
      accion = boton("Empezar", "", mover(a.id, "en_curso", "Actividad en curso"));
    } else if (a.estado === "en_curso") {
      accion = boton("Marcar completada", "", mover(a.id, "completada", "Actividad completada"));
    } else {
      accion = boton("Regresar a en curso", "contorno", mover(a.id, "en_curso", "Actividad en curso"));
    }

    return crear("li", { class: `ficha ${a.estado}` },
      crear("span", { class: `etiqueta ${a.estado}` }, icono(a.estado), ESTADOS[a.estado]),
      crear("h3", {}, a.titulo),
      a.descripcion ? crear("p", {}, a.descripcion) : "",
      accion
    );
  }));
}

// ---------- Empleado ----------
function pintarChecador(nombre, registros) {
  const ultimo = ultimoTipoHoy(registros);
  $("saludo").textContent = `Hola, ${mayuscula(nombre)}`;
  $("estado-hoy").textContent = SITUACION[ultimo];

  const botones = SIGUIENTES[ultimo].map((tipo, i) => {
    const boton = crear("button", {
      type: "button",
      class: i === 0 ? "boton grande" : "boton contorno",
      alClic: () => {
        // La salida cierra el día, así que se confirma.
        if (tipo === "salida" && !confirm("¿Registrar tu salida? Ya no podrás checar más hoy.")) return;
        boton.disabled = true; // evita el doble clic
        intentar(() => Datos.checar(tipo), ACCIONES[tipo].listo);
      }
    }, icono(tipo), ACCIONES[tipo].boton);
    return boton;
  });
  $("botones-checador").replaceChildren(
    ...(botones.length ? botones : [crear("p", { class: "nota" }, "Tu jornada de hoy quedó registrada.")]));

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
function pintarResumen(nombre, registros) {
  const completadas = actividadesActuales.filter((a) => a.estado === "completada").length;
  const total = actividadesActuales.length;

  $("persona").replaceChildren(
    crear("span", { class: "avatar", "aria-hidden": "true" }, nombre.charAt(0)),
    crear("div", {},
      crear("h3", {}, mayuscula(nombre)),
      crear("span", { class: "pildora" }, SITUACION[ultimoTipoHoy(registros)]))
  );
  pintarLinea($("linea-dueno"), registros);

  $("resumen-hoy").replaceChildren(
    cifras([
      ["Horario", `${CONFIG.horaEntrada} – ${CONFIG.horaSalida}`],
      ["Almuerzo", `${CONFIG.inicioAlmuerzo} – ${CONFIG.finAlmuerzo}`]
    ]),
    avanceJornada(diaDeHoy(registros).trabajado || 0),
    avance("Actividades completadas", `${completadas} de ${total}`, completadas, total)
  );
}

// ---------- Navegación y carga ----------
let empleadoElegido = null; // a quién está viendo el dueño
let turno = 0; // evita que una carga vieja pise a una más nueva
let rolVisible = null;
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
  $(`nav-${rolVisible}`).querySelectorAll("a").forEach((enlace) => {
    if (enlace.hash === `#${actual.dataset.pantalla}`) enlace.setAttribute("aria-current", "page");
    else enlace.removeAttribute("aria-current");
  });
}

// Hace un cambio, muestra el resultado y vuelve a cargar.
async function intentar(accion, listo) {
  let error = "";
  try {
    await accion();
  } catch (e) {
    console.error(e);
    error = "No se pudo guardar. Revisa tu internet e intenta de nuevo.";
  }
  await pintar();
  if (error) avisar(error);
  else if (listo) mensaje(listo);
  return !error;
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

  let empleado = perfil;
  let empleados = [];
  if (perfil.rol === "dueno") {
    empleados = await Datos.empleados();
    empleado = empleados.find((e) => e.id === empleadoElegido) || empleados[0];
    empleadoElegido = empleado?.id || null;
  }

  const [registros, actividades] = empleado
    ? await Promise.all([Datos.registros(empleado.id), Datos.actividades(empleado.id)])
    : [[], []];
  if (actual !== turno) return;

  actividadesActuales = actividades;
  mostrarVista(perfil.rol, perfil.nombre);
  pintarActividades(perfil.rol);

  if (perfil.rol === "empleado") {
    pintarChecador(perfil.nombre, registros);
    pintarPendientes();
    pintarHistorial($("historial-empleado"), registros);
    return;
  }

  $("selector-empleado").hidden = empleados.length < 2;
  $("empleado").replaceChildren(...empleados.map((e) => crear("option", { value: e.id }, e.nombre)));
  $("empleado").value = empleadoElegido || "";
  if (!empleado) avisar("Todavía no hay empleados. Crea su cuenta en Supabase.");
  pintarResumen(empleado?.nombre || "Sin empleado", registros);
  pintarHistorial($("historial-dueno"), registros);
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
  const boton = formulario.querySelector("button");
  boton.disabled = true;
  const guardado = await intentar(() =>
    Datos.crearActividad(empleadoElegido, titulo, formulario.descripcion.value.trim()), "Actividad asignada");
  if (guardado) formulario.reset(); // si falló, no se pierde lo escrito
  boton.disabled = false;
});

$("negocio").textContent = `Checador · ${CONFIG.negocio}`;
$("horario").textContent =
  `Horario ${CONFIG.horaEntrada} – ${CONFIG.horaSalida}
Almuerzo ${CONFIG.inicioAlmuerzo} – ${CONFIG.finAlmuerzo}`;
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
