// Cámara, reconocimiento de rostro y ubicación del teléfono.
// El reconocimiento se hace en el teléfono con face-api; los modelos se descargan
// la primera vez (unos 7 MB) y después el navegador los guarda.
const Camara = (() => {
  const LIBRERIA = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15";
  const MODELOS = `${LIBRERIA}/model`;
  const UMBRAL = 0.5; // menos es más estricto; 0.6 es lo usual en face-api
  const LIMITE_MS = 45000;

  // Error con un texto que se le puede mostrar al empleado.
  const aviso = (texto) => Object.assign(new Error(texto), { mostrar: true });
  const esperar = (ms) => new Promise((listo) => setTimeout(listo, ms));

  // La librería solo se descarga cuando alguien va a checar.
  const cargarLibreria = () => window.faceapi ? Promise.resolve() : new Promise((listo, falla) => {
    const script = document.createElement("script");
    script.src = `${LIBRERIA}/dist/face-api.js`;
    script.onload = listo;
    script.onerror = () => { script.remove(); falla(new Error("face-api no cargó")); };
    document.head.append(script);
  });

  let modelos = null;
  function cargarModelos() {
    modelos ??= cargarLibreria().then(() => Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODELOS),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODELOS),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODELOS)
    ])).catch((e) => {
      modelos = null; // se reintenta la próxima vez
      console.error(e);
      throw aviso("No se pudo cargar el reconocimiento de rostro. Revisa tu internet.");
    });
    return modelos;
  }

  async function encenderCamara(video) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw aviso("Este navegador no permite usar la cámara. Abre la app en Chrome o Safari.");
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false
      });
      video.srcObject = stream;
      await video.play();
      return stream;
    } catch (e) {
      console.error(e);
      throw aviso(e.name === "NotAllowedError"
        ? "Permite el acceso a la cámara para checar."
        : "No se pudo encender la cámara.");
    }
  }

  // Foto pequeña del cuadro actual del video.
  function foto(video) {
    const lienzo = document.createElement("canvas");
    const escala = Math.min(1, 480 / video.videoWidth);
    lienzo.width = Math.round(video.videoWidth * escala);
    lienzo.height = Math.round(video.videoHeight * escala);
    lienzo.getContext("2d").drawImage(video, 0, 0, lienzo.width, lienzo.height);
    return new Promise((listo, falla) =>
      lienzo.toBlob((blob) => (blob ? listo(blob) : falla(aviso("No se pudo tomar la foto."))), "image/jpeg", 0.8));
  }

  // Promedio de varias lecturas: el registro queda más estable.
  function promedio(lecturas) {
    const suma = new Float32Array(128);
    for (const l of lecturas) l.forEach((v, i) => { suma[i] += v / lecturas.length; });
    return suma;
  }

  /**
   * Abre la cámara y espera un rostro.
   * Con `referencia` verifica que sea la misma persona; sin ella, lo registra.
   * Devuelve { descriptor, foto } o null si la persona cancela.
   */
  async function tomarRostro(referencia = null) {
    const dialogo = $("camara");
    const video = $("camara-video");
    const estado = (texto) => { $("camara-estado").textContent = texto; };
    $("camara-titulo").textContent = referencia ? "Verificando tu rostro" : "Registrar tu rostro";

    let cancelado = false;
    const cancelar = () => { cancelado = true; };
    $("camara-cancelar").addEventListener("click", cancelar, { once: true });
    dialogo.addEventListener("cancel", cancelar, { once: true });
    dialogo.showModal();

    let stream = null;
    try {
      estado("Encendiendo la cámara…");
      stream = await encenderCamara(video);
      estado("Preparando el reconocimiento…");
      await cargarModelos();

      const opciones = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
      const necesarias = referencia ? 2 : 3;
      const lecturas = [];
      const limite = Date.now() + LIMITE_MS;

      while (!cancelado) {
        if (Date.now() > limite) {
          throw aviso(referencia
            ? "No se reconoció tu rostro. Busca buena luz y mira de frente a la cámara."
            : "No se pudo leer tu rostro. Busca buena luz y mira de frente a la cámara.");
        }
        const cara = await faceapi.detectSingleFace(video, opciones).withFaceLandmarks().withFaceDescriptor();
        if (cancelado) break;

        if (!cara) {
          lecturas.length = 0;
          estado("Mira de frente a la cámara");
        } else if (cara.detection.box.width < video.videoWidth * 0.2) {
          lecturas.length = 0;
          estado("Acércate un poco más");
        } else if (referencia && faceapi.euclideanDistance(cara.descriptor, referencia) > UMBRAL) {
          lecturas.length = 0;
          estado("No te reconozco. Quédate quieto con buena luz…");
        } else {
          lecturas.push(cara.descriptor);
          estado(referencia ? "Rostro reconocido…" : "Leyendo tu rostro… no te muevas");
          if (lecturas.length >= necesarias) {
            const imagen = await foto(video);
            return { descriptor: promedio(lecturas), foto: imagen };
          }
        }
        await esperar(200);
      }
      return null;
    } finally {
      stream?.getTracks().forEach((pista) => pista.stop());
      video.srcObject = null;
      $("camara-cancelar").removeEventListener("click", cancelar);
      dialogo.removeEventListener("cancel", cancelar);
      dialogo.close();
    }
  }

  function ubicacion() {
    return new Promise((listo, falla) => {
      if (!navigator.geolocation) return falla(aviso("Este navegador no permite saber tu ubicación."));
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => listo({
          latitud: coords.latitude, longitud: coords.longitude, precision_metros: Math.round(coords.accuracy)
        }),
        (e) => falla(aviso(e.code === e.PERMISSION_DENIED
          ? "Permite el acceso a tu ubicación para checar."
          : "No se pudo obtener tu ubicación. Activa el GPS e intenta de nuevo.")),
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
      );
    });
  }

  // Distancia en metros entre dos puntos (haversine), igual que en la base de datos.
  function distancia(a, b) {
    const rad = (g) => (g * Math.PI) / 180;
    const h = Math.sin(rad(b.latitud - a.latitud) / 2) ** 2 +
      Math.cos(rad(a.latitud)) * Math.cos(rad(b.latitud)) * Math.sin(rad(b.longitud - a.longitud) / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }

  // Achica una foto del teléfono a JPEG de menos de ~450 KB, ya enderezada.
  async function reducirFoto(archivo) {
    let imagen;
    try {
      imagen = await createImageBitmap(archivo, { imageOrientation: "from-image" });
    } catch (e) {
      console.error(e);
      throw aviso("No se pudo abrir esa foto. Toma otra o elige una distinta.");
    }
    const lienzo = document.createElement("canvas");
    for (const [lado, calidad] of [[1280, 0.75], [1024, 0.6], [800, 0.5]]) {
      const escala = Math.min(1, lado / Math.max(imagen.width, imagen.height));
      lienzo.width = Math.round(imagen.width * escala);
      lienzo.height = Math.round(imagen.height * escala);
      lienzo.getContext("2d").drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
      const blob = await new Promise((listo) => lienzo.toBlob(listo, "image/jpeg", calidad));
      if (blob && blob.size <= 450000) return blob;
    }
    throw aviso("La foto es demasiado grande. Intenta con otra.");
  }

  return { aviso, tomarRostro, ubicacion, distancia, cargarModelos, reducirFoto };
})();
