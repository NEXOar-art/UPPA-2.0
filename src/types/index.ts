export type UserRole =
  | 'pasajero'
  | 'viajante'
  | 'chofer_micro'
  | 'chofer_moto'
  | 'chofer_auto'
  | 'chofer_delivery'
  | 'chofer_flete'
  | 'administrador'
  | 'passenger'
  | 'driver'
  | 'admin'
  | 'advertiser'
  | 'cliente';

export function mapRoleToAppRole(rol?: string, esChofer?: boolean): UserRole {
  if (rol === 'administrador' || rol === 'admin') return 'admin';
  if (rol === 'viajante') return 'viajante';
  if (
    esChofer ||
    rol === 'chofer_auto' ||
    rol === 'chofer_moto' ||
    rol === 'chofer_delivery' ||
    rol === 'chofer_flete' ||
    rol === 'chofer_micro' ||
    rol === 'driver'
  ) {
    return 'driver';
  }
  return 'passenger';
}
export const mapFirestoreRolToAppRole = mapRoleToAppRole;

export interface User {
  id: string;
  name: string;
  nombre?: string;
  email: string;
  role: UserRole;
  phone?: string;
  barrio?: string;
  avatarUrl?: string;
  uid?: string;
  rol?:
    | 'pasajero'
    | 'viajante'
    | 'chofer_micro'
    | 'chofer_moto'
    | 'chofer_auto'
    | 'chofer_delivery'
    | 'chofer_flete'
    | 'administrador'
    | 'cliente'
    | string;
  esChofer?: boolean;
  tipoVehiculo?: 'moto' | 'auto' | 'micro' | null;
  tipoServicioPrestador?: 'auto' | 'moto' | 'delivery' | 'flete' | null;
  activo?: boolean;
  fotoPerfil?: string;
  telefono?: string;
  sosTelefono?: string;
  estado?: 'activo' | 'inactivo' | 'suspendido';
  emailVerificado?: boolean;
  ultimaConexion?: any;
  fechaRegistro?: any;
  aceptaPoliticas?: boolean;
  fechaAceptacionPoliticas?: string;
  politicasVersion?: string;
}

export interface UsuarioFirestore {
  uid: string;
  nombre: string;
  email: string;
  rol:
    | 'pasajero'
    | 'viajante'
    | 'chofer_micro'
    | 'chofer_moto'
    | 'chofer_auto'
    | 'chofer_delivery'
    | 'chofer_flete'
    | 'administrador';
  esChofer: boolean;
  tipoVehiculo: 'moto' | 'auto' | 'micro' | null;
  tipoServicioPrestador?: 'auto' | 'moto' | 'delivery' | 'flete' | null;
  activo: boolean;
  emailVerificado?: boolean;
  fotoPerfil?: string;
  telefono?: string;
  sosTelefono?: string;
  barrio?: string;
  ultimaConexion?: any;
  fechaRegistro?: any;
  aceptaPoliticas?: boolean;
  fechaAceptacionPoliticas?: string;
  politicasVersion?: string;
}

export type EventType =
  | 'bus_location' // 📍 Ubicación del Colectivo en tiempo real (1 minuto)
  | 'late'         // ⏳ Micro llega tarde / Demora
  | 'breakdown'    // 🔧 Unidad averiada por desperfecto mecánico (5 horas)
  | 'missed'       // ❌ No paró el colectivo (5 minutos)
  | 'accident'     // 💥 Accidente en ruta/calle (3 horas)
  | 'traffic'      // 🚗 Congestión / tránsito lento (2 horas)
  | 'moving'       // ⚡ Servicio normal / con asiento (5 minutos)
  | 'danger'       // ⚠️ Alerta general / peligro (6 horas)
  | 'corte'        // 🚧 Corte de calle / desvío (3 horas)
  | 'control'      // 👮 Control policial (3.5 horas)
  | 'inundacion';  // 🌧️ Calle anegada / inundada (24 horas)

export type CorridorId =
  | 'zarate-campana'
  | 'zarate-lujan'
  | 'zarate-escobar'
  | 'linea-194'
  | 'linea-204'
  | 'lima-zarate';
export type BusDirection =
  | 'hacia_malvinas'
  | 'hacia_zarate'
  | 'hacia_lujan'
  | 'hacia_escobar'
  | 'hacia_once'
  | 'hacia_escobar_204'
  | 'hacia_lima';

export interface MapEvent {
  id: string;
  routeId: string;
  type: EventType;
  title: string;
  description?: string;
  lat: number;
  lng: number;
  reportedBy: string;
  reportedByUserId: string;
  confirmations: number;
  confirmedByUserIds: string[];
  reportedAt: string;
  direction?: BusDirection | 'ambas';
  sentido?: BusDirection;
  velocidadKmH?: number;
  rumboGrados?: number | null;
  rumboCardinal?: string;
  precisionMetros?: number;
  lecturasGps?: number;
  createdAtMs?: number;
  expiresAtMs?: number;
  isVerified?: boolean;
  ruta?: string;
  estado?: 'activo' | 'resuelto' | 'oculto';
  streetAddress?: string;
}

export interface ReporteFirestore {
  id: string;
  usuarioId: string;
  nombreUsuario: string;
  tipo:
    | 'demora'
    | 'accidente'
    | 'corte'
    | 'control'
    | 'inundacion'
    | 'congestion'
    | 'alerta'
    | 'desperfecto'
    | 'no_paro'
    | 'servicio_normal'
    | 'ubicacion_colectivo';
  descripcion: string;
  ubicacion: {
    lat: number;
    lng: number;
  };
  calle?: string;
  ruta: string; // 'campana-zarate' | 'zarate-campana' | 'zarate-lujan' | 'zarate-escobar' | 'linea-194' | 'vigalondo-mcdonalds' | 'general'
  sentido?: BusDirection;
  velocidadKmH?: number;
  rumboGrados?: number | null;
  rumboCardinal?: string;
  precisionMetros?: number;
  lecturasGps?: number;
  creadoEnMs?: number;
  expiresAtMs?: number;
  estado: 'activo' | 'resuelto' | 'oculto';
  creadoEn: any;
  confirmaciones?: number;
}

export interface BusStop {
  id: string;
  name: string;
  lat: number;
  lng: number;
  sequence: number;
  zone?: string;
  description?: string;
}

export interface TransitRoute {
  id: string;
  name: string;
  shortName: string;
  code: string;
  description: string;
  color: string;
  coordinates: [number, number][]; // [lat, lng]
  stops: BusStop[];
  status: 'normal' | 'delayed' | 'critical';
  frequencyMinutes: number;
  currentDelayMinutes: number;
  lastUpdated: string;
}

export interface DriverActivationCode {
  code: string;
  driverName: string;
  vehicleType: 'moto' | 'auto';
  vehicleModel: string;
  whatsapp: string;
  hours: number;
  paymentId?: string;
  isUsed: boolean;
  activatedAt?: number;
  expiresAt?: number;
  createdAt: string;
  activatedByAdmin?: boolean;
  adminPinUsed?: string;
}

export type PrestadorServiceType = 'auto' | 'moto' | 'delivery' | 'flete';

export function resolveListingServiceType(
  t: {
    serviceType?: PrestadorServiceType | string | null;
    esFlete?: boolean | null;
    bolsoDelivery?: boolean | null;
    vehicleType?: string | null;
  }
): PrestadorServiceType {
  if (t.esFlete || t.serviceType === 'flete') return 'flete';
  const vt = String(t.vehicleType || '').toLowerCase().trim();
  const isMoto = vt.includes('moto');
  if (t.serviceType === 'delivery' || (isMoto && Boolean(t.bolsoDelivery))) return 'delivery';
  if (isMoto) return 'moto';
  return 'auto';
}

export function formatProvidersBreakdown(counts: {
  auto: number;
  moto: number;
  delivery: number;
  flete: number;
}): string {
  const parts: string[] = [];
  if (counts.auto > 0) parts.push(`${counts.auto} Auto Taxi`);
  if (counts.moto > 0) parts.push(`${counts.moto} Moto Taxi`);
  if (counts.delivery > 0) parts.push(`${counts.delivery} Delivery`);
  if (counts.flete > 0) parts.push(`${counts.flete} Flete`);
  if (parts.length === 0) return '0 prestadores activos';
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}`;
}

export interface HabilitacionChofer {
  id: string;
  driverId: string;
  driverName: string;
  dni?: string;
  vehicleType: 'moto' | 'auto';
  vehicleModel: string;
  whatsapp: string;
  sosTelefono?: string;
  ciudad?: string;
  zone: string;
  horas: number;
  estado: 'pendiente' | 'activo' | 'expirado' | 'revocado';
  activadoConClaveAdmin?: boolean;
  claveAdminUsada?: string; // '0608'
  activationCode?: string;
  startsAt?: number;
  endsAt?: number;
  comprobanteUrl?: string;
  comprobanteFileName?: string;
  comprobanteSizeBytes?: number;
  comprobanteSubidoEn?: number;
  alias?: string; // 'luciaveronicag'
  cvu?: string; // '0000003100020253501840'
  titular?: string; // 'Lucia Veronica Gimenez'
  createdAt?: any;
  habilitadoPor?: string;
  adminNotes?: string;
  // Confort, Patente, Seguro y Capacidad del Servicio
  patente?: string;
  empresaAseguradora?: string;
  numeroPoliza?: string;
  asientos?: number;
  aireAcondicionado?: boolean;
  baul?: boolean;
  aceptaMascotas?: boolean;
  cascoExtra?: boolean;
  bolsoDelivery?: boolean;
  serviceType?: PrestadorServiceType;
  esFlete?: boolean;
  tipoVehiculoFlete?: string;
  tiposCargaFlete?: string;
  serviciosAdicionalesFlete?: string;
  indiceSeguridad?: number;
  rating?: number;
  completedRides?: number;
  whatsappEnviadoEn?: number;
  ultimoDesocupadoAt?: number;
  disponibilidad?: 'desocupado' | 'ocupado' | 'en_pausa';
  disponibilidadUpdatedAt?: number;
  isOnline?: boolean;
  lat?: number;
  lng?: number;
  speed?: number | null;
  heading?: number | null;
  gpsAccuracy?: number;
  gpsUpdatedAt?: number;
}

export interface TaxiListing {
  id: string;
  userId: string;
  driverName: string;
  vehicleType: 'moto' | 'auto';
  vehicleModel: string;
  plate?: string;
  patente?: string;
  whatsapp: string;
  sosTelefono?: string;
  ciudad?: string;
  zone: string;
  lat: number;
  lng: number;
  hoursPaid: number;
  startsAt: number;
  endsAt: number;
  status: 'active' | 'expired' | 'pending';
  rating: number;
  ratingCount?: number;
  completedRides: number;
  avatarUrl?: string;
  activationCode?: string;
  isOnline?: boolean;
  disponibilidad?: 'desocupado' | 'ocupado' | 'en_pausa';
  // Confort, Seguro y Capacidad del Servicio
  empresaAseguradora?: string;
  numeroPoliza?: string;
  asientos?: number;
  aireAcondicionado?: boolean;
  baul?: boolean;
  aceptaMascotas?: boolean;
  cascoExtra?: boolean;
  bolsoDelivery?: boolean;
  serviceType?: PrestadorServiceType;
  esFlete?: boolean;
  tipoVehiculoFlete?: string;
  tiposCargaFlete?: string;
  serviciosAdicionalesFlete?: string;
  indiceSeguridad?: number;
}

export interface SolicitudTransporteFirestore {
  id: string;
  pasajeroId: string;
  nombrePasajero: string;
  pasajeroDni?: string;
  telefonoPasajero?: string;
  origen: string;
  destino: string;
  origenCoords?: { lat: number; lng: number };
  origenCoordsUpdatedAt?: number;
  destinoCoords?: { lat: number; lng: number };
  estado: 'pendiente' | 'aceptado' | 'en_camino' | 'completado' | 'cancelado' | 'expirada' | 'anulado';
  tipoVehiculoRequerido: 'moto' | 'auto';
  choferId: string | null;
  choferNombre?: string | null;
  choferDni?: string | null;
  choferTelefono?: string | null;
  choferSosTelefono?: string | null;
  codigoSeguridad?: string; // Código alfanumérico generado al aceptar, visible solo para el pasajero
  codigoEnviadoPasajero?: boolean; // True cuando un participante envía el código al chofer
  codigoEnviadoPor?: string | null; // Nombre de quien envió el código (Pasajero o Viajante)
  codigoEnviadoEn?: number;
  codigoValidado?: boolean; // True cuando el chofer ingresa el código correcto al subir al vehículo
  codigoValidadoEn?: number;
  gpsActivadoChofer?: boolean; // True cuando el prestador presiona el botón de GPS hacia el pasajero (Paso 5)
  gpsActivadoEn?: number;
  intentosFallidosCodigo?: number;
  motivoAnulacion?: string;
  fechaSolicitud: any;
  fechaAceptado?: number; // Timestamp de aceptación para ventana de exposición de 30 minutos
  fechaCompletado?: number;
  expiresAt?: number; // Temporizador límite de 12 minutos
  actualizadoEn?: any;
  precioEstimado?: number;
  distanciaKm?: number;
  // Campos de Viaje Compartido (Pasajero <-> Viajante)
  viajeCompartido?: boolean;
  viajeCompartidoFecha?: string;
  viajeCompartidoHora?: string;
  viajanteId?: string | null;
  viajanteNombre?: string | null;
  viajanteDni?: string | null;
  viajanteTelefono?: string | null;
  viajanteOrigen?: string | null;
  viajanteDestino?: string | null;
  viajanteCoords?: { lat: number; lng: number } | null;
  viajanteLinkedAt?: number | null;
  viajeProgramadoId?: string | null;
  ordenRecogidaSugerido?: 'pasajero_primero' | 'viajante_primero' | null;
  razonOrdenRecogida?: string | null;
  ahorroEstimadoKm?: number | null;
  viajanteSubioVehiculo?: boolean;
  viajanteSubioVehiculoEn?: number | null;
  pasajeroSubioVehiculo?: boolean;
  pasajeroSubioVehiculoEn?: number | null;
  pasajeroSosTelefono?: string | null;
  viajanteSosTelefono?: string | null;
  matchedViajeProgramadoId?: string | null;
  matchedViajeProgramadoScore?: number | null;
  // Campos para Viaje Compartido entre dos Viajantes y Viajes Laborales
  esEntreViajantes?: boolean;
  viajeLaboral?: boolean;
  empresaDestino?: string | null;
  // Flag cuando el Pasajero anula la búsqueda de Viajante y habilita la llamada directa a Auto Taxi
  viajeCompartidoAnuladoPorPasajero?: boolean;
  viajeCompartidoAnuladoEn?: number | null;
}

export interface ViajeProgramadoFirestore {
  id: string;
  viajanteId: string;
  authUid?: string | null;
  viajanteNombre: string;
  viajanteDni?: string;
  viajanteTelefono?: string;
  viajanteSosTelefono?: string | null;
  direccionEspera?: string;
  origen: string;
  destino: string;
  origenCoords?: { lat: number; lng: number } | null;
  destinoCoords?: { lat: number; lng: number } | null;
  fecha: string; // YYYY-MM-DD
  hora: string; // HH:mm
  diaSemana: string; // Lunes..Domingo
  publicadoSegundoPlano: boolean;
  viajeCompartido?: boolean;
  viajeLaboral?: boolean;
  empresaDestino?: string | null;
  estado: 'activo' | 'emparejado' | 'cancelado' | 'completado';
  solicitudVinculadaId?: string | null;
  pasajeroVinculadoNombre?: string | null;
  notas?: string;
  // Propuesta mutua entre dos usuarios con rol Viajante antes de publicar automáticamente en Auto Taxi
  propuestaViajanteId?: string | null;
  propuestaViajanteNombre?: string | null;
  propuestaViajanteDni?: string | null;
  propuestaViajanteTelefono?: string | null;
  propuestaViajanteSosTelefono?: string | null;
  propuestaViajanteOrigen?: string | null;
  propuestaViajanteDestino?: string | null;
  propuestaViajanteCoords?: { lat: number; lng: number } | null;
  propuestaViajanteVpId?: string | null;
  propuestaViajeLaboral?: boolean;
  propuestaEmpresaDestino?: string | null;
  propuestaEstado?: 'pendiente' | 'aceptada' | null;
  propuestaScore?: number | null;
  propuestaDistanciaDestinoKm?: number | null;
  propuestaCreadaEn?: number | null;
  creadoEn: any;
  actualizadoEn?: any;
}

export interface CalificacionChoferFirestore {
  id: string;
  driverId: string;
  driverName: string;
  pasajeroId: string;
  pasajeroNombre: string;
  rolCalificador?: 'pasajero' | 'viajante' | string;
  solicitudId?: string;
  puntuacion: 1 | 2 | 3 | 4 | 5; // 1 = Malo, 2 = Insuficiente, 3 = Regular, 4 = Bueno, 5 = Muy Bueno
  comentario?: string;
  timestamp: number;
  expiresAt: number; // Vigencia de 3 horas en el ranking
}

export interface PaymentProof {
  id: string;
  userId: string;
  userName: string;
  whatsapp: string;
  vehicleType: 'moto' | 'auto';
  vehicleModel: string;
  zone: string;
  amount: number;
  hours: number;
  proofUrl: string;
  proofFileName: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  approvedAt?: string;
  alias: string;
  adminNotes?: string;
  activationCode?: string;
}

export interface ChatMessage {
  id: string;
  channel: 'campana-zarate' | 'zarate-campana' | 'general' | 'colectora-ruta6' | 'zarate-malvinas';
  userId: string;
  userName: string;
  content: string;
  timestamp: string;
  sentiment: 'positive' | 'neutral' | 'negative';
  mapEventId?: string;
  userRole?: string;
  avatarUrl?: string;
  replyTo?: {
    id: string;
    userName: string;
    content: string;
  };
  isReported?: boolean;
}

export interface MensajeChatFirestore {
  id: string;
  salaId: string;
  usuarioId: string;
  authUid?: string;
  nombreUsuario: string;
  texto: string;
  rol: string;
  enviadoEn: any;
  avatarUrl?: string;
  replyTo?: {
    id: string;
    nombreUsuario: string;
    texto: string;
  };
  reportado?: boolean;
  reacciones?: Record<string, number>;
  userReactions?: Record<string, string[]>;
  telefonoContacto?: string;
  imagenUrl?: string;
}

export interface PushNotificationPayload {
  id: string;
  title: string;
  body: string;
  type: 'reporte' | 'chat' | 'transporte' | 'admin';
  timestamp: number;
  exposureExpiresAt?: number;
  data?: any;
  read?: boolean;
}

export interface CodigoHabilitacionFirestore {
  codigo: string;
  usado: boolean;
  tipoVehiculo: 'moto' | 'auto';
  creadoEn: number;
  usadoPor: string | null;
}

export interface AdListing {
  id: string;
  businessName: string;
  category: string;
  title: string;
  description: string;
  phone: string;
  linkUrl: string;
  whatsappUrl?: string;
  imageUrl?: string;
  flyerUrl?: string;
  zone: string;
  discountBadge?: string;
  isActive: boolean;
}

export interface LiveBus {
  id: string;
  routeId: string;
  internalNumber: string;
  lat: number;
  lng: number;
  heading: number; // degrees
  nextStopName: string;
  etaMinutes: number;
  occupancy: 'baja' | 'media' | 'alta';
  speedKmH: number;
}

export interface AnalyticsSummary {
  usuariosConectados: number;
  reportesActivos: number;
  viajesSolicitados: number;
  viajesCompletados: number;
  mensajesEnviados: number;
  tiempoPromedioAceptacionMinutos: number;
  solicitudesEmergencia: number;
  reportesPorZona: { zona: string; cantidad: number }[];
  demorasPorHorario: { franja: string; cantidad: number }[];
}

export type WeatherConditionKey =
  | 'sunny'
  | 'night_clear'
  | 'partly_cloudy'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'storm';

export interface GpsWeatherData {
  temperatureC: number;
  apparentTemperatureC: number;
  rainProbability: number;
  windSpeedKmh?: number;
  humidityPercent?: number;
  visibilityKm?: number;
  pressureHpa?: number;
  isRaining: boolean;
  willRainSoon: boolean;
  isHighRainRisk: boolean;
  isDay: boolean;
  weatherCode: number;
  conditionKey: WeatherConditionKey;
  conditionLabel: string;
  precipitationMm: number;
  lat: number;
  lng: number;
  fetchedAt: number;
  source: 'gps' | 'corridor';
}

export interface MitreOfficialAlertItem {
  level: 'info' | 'warning' | 'danger';
  title: string;
  body: string;
}

export interface MitreTimeWindow {
  startMinutes: number;
  endMinutes: number;
  startLabel: string;
  endLabel: string;
  dateHints: Array<{ day: number; month: number }>;
}

export interface MitreOfficialNoticeData {
  sourceUrl: string;
  hasNotice: boolean;
  alerts: MitreOfficialAlertItem[];
  primaryTitle: string;
  primaryBody: string;
  combinedBannerText: string;
  isTotalInterruptionKeyword: boolean;
  timeWindow: MitreTimeWindow | null;
  fetchedAt: number;
  lastUpdatedAt: number;
  cached?: boolean;
}

export interface MitreOfficialLiveState {
  notice: MitreOfficialNoticeData | null;
  loading: boolean;
  isServiceInterruptedNow: boolean;
  pauseReasonLabel: string | null;
}
