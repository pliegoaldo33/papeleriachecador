// Aquí se cambian los datos del negocio.
const CONFIG = {
  negocio: "Papelería",
  horaEntrada: "08:30", // formato de 24 horas
  horaSalida: "21:00",
  inicioAlmuerzo: "14:30",
  finAlmuerzo: "15:30",
  minutosTolerancia: 10, // después de esto, la entrada cuenta como retardo
  pagoPorDia: 350, // pesos por cada día con entrada registrada

  // Conexión con Supabase. La clave "publishable" puede ser pública:
  // los permisos de la base de datos son los que protegen la información.
  // Nunca pongas aquí una clave "secret" o "service_role".
  supabaseUrl: "https://yacpjrzvvqipjuhiisnr.supabase.co",
  supabaseClave: "sb_publishable_-vfmwBiTtzccm4MtDBHGtw_spd3hfYe"
};
