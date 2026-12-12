// Guarda y lee la información en Supabase.
const Datos = (() => {
  // Si no hay internet, la librería no carga y la app muestra un aviso.
  const cliente = window.supabase?.createClient(CONFIG.supabaseUrl, CONFIG.supabaseClave);

  // Devuelve los datos o lanza el error para que la app lo muestre.
  const pedir = async (consulta) => {
    const { data, error } = await consulta;
    if (error) throw error;
    return data;
  };

  return {
    disponible: Boolean(cliente),

    async iniciarSesion(correo, contrasena) {
      const { error } = await cliente.auth.signInWithPassword({ email: correo, password: contrasena });
      if (error) throw error;
    },

    async cerrarSesion() {
      await cliente.auth.signOut({ scope: "local" });
    },

    // null si nadie ha iniciado sesión.
    async perfilActual() {
      const { data } = await cliente.auth.getSession();
      if (!data.session) return null;
      const perfil = await pedir(
        cliente.from("perfiles").select("id, nombre, rol, rostro").eq("id", data.session.user.id).maybeSingle()
      );
      return perfil || { rol: "sin_perfil" };
    },

    async empleados() {
      return pedir(cliente.from("perfiles").select("id, nombre, foto_rostro, activo").eq("rol", "empleado").order("nombre"));
    },

    // Los últimos registros, del más antiguo al más reciente.
    async registros(empleadoId) {
      const filas = await pedir(
        cliente.from("registros").select("tipo, momento, fecha, foto, corregido_por")
          .eq("empleado_id", empleadoId).order("momento", { ascending: false }).limit(200)
      );
      return filas.reverse();
    },

    // Registros de todos los empleados entre dos fechas (AAAA-MM-DD), para la nómina.
    async registrosEntre(desde, hasta) {
      return pedir(
        cliente.from("registros").select("empleado_id, tipo, momento, fecha, foto, corregido_por")
          .gte("fecha", desde).lte("fecha", hasta).order("momento")
      );
    },

    // Solo el dueño puede hacerlo; la base de datos lo revisa.
    async crearEmpleado(nombre, correo, contrasena) {
      return pedir(cliente.rpc("crear_empleado", { nombre, correo, contrasena }));
    },

    // La hora y el empleado los pone el servidor; también revisa la foto y la ubicación.
    async checar(tipo, foto, lugar) {
      await pedir(cliente.from("registros").insert({ tipo, foto, ...lugar }));
    },

    // Ubicación de la papelería y radio permitido.
    async ajustes() {
      return pedir(cliente.from("ajustes").select("latitud, longitud, radio_metros").single());
    },

    // Sube una foto a la carpeta del empleado y devuelve su ruta.
    async subirFoto(empleadoId, nombre, imagen) {
      const ruta = `${empleadoId}/${Date.now()}-${nombre}.jpg`;
      await pedir(cliente.storage.from("fotos").upload(ruta, imagen, { contentType: "image/jpeg" }));
      return ruta;
    },

    async registrarRostro(descriptor, foto) {
      await pedir(cliente.rpc("registrar_rostro", { descriptor: Array.from(descriptor), foto }));
    },

    // El dueño captura una salida olvidada. dia: AAAA-MM-DD, hora: HH:MM (hora de México).
    async corregirSalida(empleadoId, dia, hora) {
      await pedir(cliente.rpc("corregir_salida", { empleado: empleadoId, dia, hora }));
    },

    // Le quita el acceso; sus registros se conservan.
    async eliminarEmpleado(empleadoId) {
      await pedir(cliente.rpc("eliminar_empleado", { empleado: empleadoId }));
    },

    async borrarRostro(empleadoId) {
      await pedir(cliente.rpc("borrar_rostro", { empleado: empleadoId }));
    },

    // Enlaces temporales (1 hora) para ver fotos privadas. Devuelve { ruta: enlace }.
    async enlacesFotos(rutas) {
      if (!rutas.length) return {};
      const filas = await pedir(cliente.storage.from("fotos").createSignedUrls(rutas, 3600));
      return Object.fromEntries(filas.filter((f) => f.signedUrl).map((f) => [f.path, f.signedUrl]));
    },

    // Sin empleado, trae las de todos (solo el dueño puede verlas).
    async actividades(empleadoId = null) {
      let consulta = cliente.from("actividades").select("id, empleado_id, titulo, descripcion, estado, evidencia, fecha");
      if (empleadoId) consulta = consulta.eq("empleado_id", empleadoId);
      return pedir(consulta.order("fecha").order("creada"));
    },

    // Una actividad por cada empleado de la lista.
    // fecha: AAAA-MM-DD, el día en que se debe hacer.
    async crearActividad(empleadoIds, titulo, descripcion, fecha) {
      await pedir(cliente.from("actividades").insert(
        [].concat(empleadoIds).map((id) => ({ empleado_id: id, titulo, descripcion, fecha }))));
    },

    // Solo el dueño: cambia para quién es, el título, los detalles o el día.
    async editarActividad(id, cambios) {
      await pedir(cliente.from("actividades").update(cambios).eq("id", id));
    },

    // Sube la foto de evidencia y marca la actividad como completada.
    // La base de datos no deja completarla si la foto no existe.
    async completarActividad(id, empleadoId, foto) {
      const evidencia = await this.subirFoto(empleadoId, "evidencia", foto);
      await pedir(cliente.from("actividades").update({ estado: "completada", evidencia }).eq("id", id));
    },

    async cambiarEstado(id, estado) {
      await pedir(cliente.from("actividades").update({ estado }).eq("id", id));
    },

    async borrarActividad(id) {
      await pedir(cliente.from("actividades").delete().eq("id", id));
    }
  };
})();
