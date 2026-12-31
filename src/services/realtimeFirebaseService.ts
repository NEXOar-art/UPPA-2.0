import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limitToLast,
  onSnapshot,
  serverTimestamp,
  Timestamp,
  increment,
  deleteField,
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  db,
  ensureFirebaseAuthSession,
  handleFirestoreError,
  notifyFirestoreSyncHealthy,
  OperationType,
  reportFirestorePermissionIssue,
} from '../config/firebase';
import {
  UsuarioFirestore,
  ReporteFirestore,
  MensajeChatFirestore,
  SolicitudTransporteFirestore,
  ViajeProgramadoFirestore,
  HabilitacionChofer,
  PushNotificationPayload,
  AnalyticsSummary,
  CalificacionChoferFirestore,
  BusDirection,
  CorridorId,
  PrestadorServiceType,
} from '../types';
import {
  saveActiveDriverSession,
  ActiveDriverSession,
} from './driverActivationService';
import { calculateDriverSafetyIndex } from '../utils/driverSafety';
import { normalizeDni } from '../utils/dniPrivacy';
import {
  computeEventExpiresAtMs,
  isReporteExpired,
} from '../utils/eventExpiration';
import {
  analyzeOptimalPickupOrder,
  computeViajanteToViajanteMatch,
  getSpanishDayOfWeek,
  inferCoordsFromLocationText,
  resolveCoordsFromLocationText,
} from '../utils/sharedRideMatcher';
import { normalizeSosPhone } from '../utils/sosWhatsapp';

// Collection Constants
export const COL_USUARIOS = 'usuarios';
export const COL_REPORTES = 'reportes';
export const COL_SALAS_CHAT = 'salas_chat';
export const COL_MENSAJES = 'mensajes';
export const COL_MENSAJES_GLOBAL = 'mensajes_comunitarios';
export const COL_SOLICITUDES = 'solicitudes_transporte';
export const COL_VIAJES_PROGRAMADOS = 'viajes_programados';
export const COL_HABILITACIONES = 'habilitaciones_chofer';
export const COL_CODIGOS_HABILITACION = 'codigos_habilitacion';
export const COL_CALIFICACIONES = 'calificaciones_chofer';
export const COL_ANALYTICS = 'analytics';

// Master Admin Security PIN
export const ADMIN_MASTER_PIN = '0608';

// Tiempo de exposición en pantalla de eventos push: 7s reportes/transporte, 4.5s chat para mantener la pantalla despejada
export const PUSH_EVENT_EXPOSURE_TIME_MS = 7 * 1000;
export const PUSH_CHAT_EVENT_EXPOSURE_TIME_MS = 4500;

// Registro de eventos activos para deduplicación: si se repiten, solo se toma 1
const activePushEventsMap = new Map<string, number>();

function cleanExpiredPushDeduplicationCache() {
  const now = Date.now();
  for (const [key, timestamp] of activePushEventsMap.entries()) {
    const ttl = key.endsWith('::chat') ? PUSH_CHAT_EVENT_EXPOSURE_TIME_MS : PUSH_EVENT_EXPOSURE_TIME_MS;
    if (now - timestamp > ttl) {
      activePushEventsMap.delete(key);
    }
  }
}

// Local storage cache keys for offline resilience
const STORAGE_PREFIX = 'UPPA_REALTIME_';

function getCached<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function trimCacheArrayIfNeeded(key: string, data: any): any {
  if (!Array.isArray(data)) return data;
  if (key === 'habilitaciones') {
    return data.map((item: any) =>
      item?.estado === 'pendiente'
        ? item
        : { ...item, comprobanteUrl: item?.comprobanteUrl ? '' : undefined }
    );
  }
  if (key.startsWith('chat_') && data.length > 120) {
    return data.slice(-120);
  }
  if (key === 'solicitudes' && data.length > 75) {
    return data.slice(0, 75);
  }
  if (key === 'reportes' && data.length > 100) {
    return data.slice(0, 100);
  }
  if (key === 'viajes_programados' && data.length > 45) {
    return data.slice(0, 45);
  }
  if (key === 'calificaciones_chofer' && data.length > 50) {
    return data.slice(0, 50);
  }
  return data;
}

function setCached<T>(key: string, data: T) {
  const prepared = trimCacheArrayIfNeeded(key, data);
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(prepared));
  } catch (e) {
    if (Array.isArray(prepared)) {
      try {
        const compacted =
          key === 'habilitaciones'
            ? prepared.map((item: any) => ({ ...item, comprobanteUrl: undefined }))
            : prepared.slice(0, 25);
        localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(compacted));
        return;
      } catch {}
    }
    console.warn('LocalStorage cache write notice:', e);
  }
}

interface SharedChannelEntry<T> {
  hasValue: boolean;
  latestValue: T | undefined;
  callbacks: Set<(value: T) => void>;
  errorCallbacks: Set<(err: any) => void>;
  stopUpstream: (() => void) | null;
}

const sharedSubscriptionHub = new Map<string, SharedChannelEntry<any>>();

/**
 * Multiplexa suscripciones concurrentes al mismo canal Firestore / localStorage para evitar
 * múltiples listeners onSnapshot idénticos cuando App, TaxiMarketplace, AdminPanel o modales
 * observan simultáneamente la misma colección.
 */
function subscribeShared<T>(
  channelKey: string,
  startUpstream: (emit: (value: T) => void, emitError: (err: any) => void) => () => void,
  callback: (value: T) => void,
  onError?: (err: any) => void,
  initialValue?: T
): () => void {
  let entry = sharedSubscriptionHub.get(channelKey) as SharedChannelEntry<T> | undefined;
  if (!entry) {
    entry = {
      hasValue: initialValue !== undefined,
      latestValue: initialValue,
      callbacks: new Set(),
      errorCallbacks: new Set(),
      stopUpstream: null,
    };
    sharedSubscriptionHub.set(channelKey, entry);
  }

  entry.callbacks.add(callback);
  if (onError) entry.errorCallbacks.add(onError);

  if (entry.hasValue) {
    try {
      callback(entry.latestValue as T);
    } catch (e) {
      console.warn(`Error delivering initial shared snapshot (${channelKey}):`, e);
    }
  }

  if (!entry.stopUpstream) {
    const activeEntry = entry;
    activeEntry.stopUpstream = startUpstream(
      (nextVal: T) => {
        activeEntry.hasValue = true;
        activeEntry.latestValue = nextVal;
        activeEntry.callbacks.forEach((cb) => {
          try {
            cb(nextVal);
          } catch (e) {
            console.warn(`Error in shared subscription callback (${channelKey}):`, e);
          }
        });
      },
      (err: any) => {
        activeEntry.errorCallbacks.forEach((errCb) => {
          try {
            errCb(err);
          } catch {}
        });
      }
    );
  }

  return () => {
    const current = sharedSubscriptionHub.get(channelKey) as SharedChannelEntry<T> | undefined;
    if (!current) return;
    current.callbacks.delete(callback);
    if (onError) current.errorCallbacks.delete(onError);
    if (current.callbacks.size === 0) {
      if (current.stopUpstream) {
        try {
          current.stopUpstream();
        } catch {}
        current.stopUpstream = null;
      }
      sharedSubscriptionHub.delete(channelKey);
    }
  };
}

/**
 * Envuelve suscripciones onSnapshot para que:
 * 1) Esperen a la inicialización de Firebase Auth (incluyendo acceso anónimo si aplica).
 * 2) Se re-suscriban automáticamente cuando cambie el usuario autenticado (ej: al iniciar sesión con Google/Email/WhatsApp).
 * 3) Permitan reintento manual global vía evento `uppa-firestore-retry-sync`.
 */
function subscribeWithAuthResync(
  attachFirestoreListener: () => () => void,
  pathLabel: string
): () => void {
  let disposed = false;
  let activeUnsub: (() => void) | null = null;
  let currentUid: string | undefined = auth.currentUser?.uid;

  const reattach = () => {
    if (disposed) return;
    if (activeUnsub) {
      try {
        activeUnsub();
      } catch {}
      activeUnsub = null;
    }
    try {
      activeUnsub = attachFirestoreListener();
    } catch (err) {
      reportFirestorePermissionIssue(err, OperationType.LIST, pathLabel);
    }
  };

  // Adjuntar inicialmente tras asegurar sesión Firebase Auth
  ensureFirebaseAuthSession()
    .then((uid) => {
      if (disposed) return;
      const effectiveUid = uid || auth.currentUser?.uid;
      currentUid = effectiveUid;
      if (effectiveUid) {
        reattach();
        return;
      }
      // Si aún no hay sesión Firebase Auth (p.ej. pantalla de Login con Auth anónimo deshabilitado),
      // esperar a que Firebase Auth complete el login o que exista sesión local explícita.
      const hasLocalSession =
        typeof window !== 'undefined' && Boolean(window.localStorage?.getItem('uppa_session_user'));
      if (hasLocalSession) {
        reattach();
      }
    })
    .catch(() => {
      if (!disposed && auth.currentUser) reattach();
    });

  // Re-suscribir automáticamente si cambia la sesión Firebase (login/logout)
  const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
    if (disposed) return;
    const nextUid = fbUser?.uid;
    if (nextUid && nextUid !== currentUid) {
      currentUid = nextUid;
      reattach();
    }
  });

  // Re-suscribir ante reintento manual del usuario
  const handleManualRetry = () => {
    if (disposed) return;
    ensureFirebaseAuthSession()
      .then((uid) => {
        if (disposed) return;
        currentUid = uid || auth.currentUser?.uid;
        reattach();
      })
      .catch(() => {
        if (!disposed) reattach();
      });
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('uppa-firestore-retry-sync', handleManualRetry);
  }

  return () => {
    disposed = true;
    unsubAuth();
    if (typeof window !== 'undefined') {
      window.removeEventListener('uppa-firestore-retry-sync', handleManualRetry);
    }
    if (activeUnsub) {
      try {
        activeUnsub();
      } catch {}
      activeUnsub = null;
    }
  };
}

// ---------------------------------------------------------------------------
// In-App Real-Time Notification System (FCM + Web Audio Push)
// ---------------------------------------------------------------------------
type NotificationListener = (notification: PushNotificationPayload) => void;
const notificationListeners: Set<NotificationListener> = new Set();

export function onPushNotification(listener: NotificationListener) {
  notificationListeners.add(listener);
  return () => {
    notificationListeners.delete(listener);
  };
}

export function triggerInAppPushNotification(
  title: string,
  body: string,
  type: PushNotificationPayload['type'],
  data?: any
): PushNotificationPayload | null {
  cleanExpiredPushDeduplicationCache();
  const now = Date.now();

  const exposureDurationMs =
    type === 'chat' ? PUSH_CHAT_EVENT_EXPOSURE_TIME_MS : PUSH_EVENT_EXPOSURE_TIME_MS;

  // Clave de deduplicación: si se repiten eventos idénticos durante la ventana de exposición, solo se toma 1
  const dedupeKey = `${title.trim().toLowerCase()}::${body.trim().toLowerCase()}::${type}`;
  if (activePushEventsMap.has(dedupeKey)) {
    const previousTime = activePushEventsMap.get(dedupeKey)!;
    if (now - previousTime < exposureDurationMs) {
      // Ignorar evento repetido para no saturar la pantalla
      return null;
    }
  }

  // Registrar momento de publicación con tiempo de exposición correspondiente (4.5s chat / 7s otros)
  activePushEventsMap.set(dedupeKey, now);

  const notif: PushNotificationPayload = {
    id: `notif-${now}-${Math.random().toString(36).substring(2, 6)}`,
    title,
    body,
    type,
    timestamp: now,
    exposureExpiresAt: now + exposureDurationMs,
    data,
    read: false,
  };

  // Play subtle acoustic chime using Web Audio API
  try {
    if (typeof window !== 'undefined' && 'AudioContext' in window) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(type === 'reporte' ? 587.33 : 880, ctx.currentTime); // D5 or A5
      osc.frequency.exponentialRampToValueAtTime(1174.66, ctx.currentTime + 0.15); // D6
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.35);
    }
  } catch {
    // Audio context not allowed or inactive
  }

  // Trigger web notification if permission granted
  try {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      new Notification(title, {
        body,
        icon: '/favicon.ico',
      });
    }
  } catch {}

  // Broadcast to all registered UI listeners
  notificationListeners.forEach((fn) => {
    try {
      fn(notif);
    } catch (e) {
      console.error('Error invoking notification listener:', e);
    }
  });

  // Also dispatch window custom event
  try {
    window.dispatchEvent(new CustomEvent('uppa-push-notification', { detail: notif }));
  } catch {}

  return notif;
}

export async function requestNotificationPermission(): Promise<boolean> {
  try {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      const res = await Notification.requestPermission();
      return res === 'granted';
    }
    return false;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// 1. USUARIOS COLLECTION: usuarios/{uid}
// ---------------------------------------------------------------------------
export function subscribeToUsuarios(
  callback: (usuarios: UsuarioFirestore[]) => void,
  onError?: (error: any) => void
) {
  return subscribeShared<UsuarioFirestore[]>(
    'col_usuarios',
    (emit, emitError) => {
      const colRef = collection(db, COL_USUARIOS);
      return subscribeWithAuthResync(
        () =>
          onSnapshot(
            colRef,
            (snapshot) => {
              notifyFirestoreSyncHealthy(COL_USUARIOS);
              const list: UsuarioFirestore[] = snapshot.docs.map((d) => ({
                uid: d.id,
                ...(d.data() as Omit<UsuarioFirestore, 'uid'>),
              }));
              setCached('usuarios', list);
              emit(list);
            },
            (err) => {
              console.warn('Firestore usuarios subscription offline/error:', err);
              reportFirestorePermissionIssue(err, OperationType.LIST, COL_USUARIOS);
              emitError(err);
              emit(getCached<UsuarioFirestore[]>('usuarios', []));
            }
          ),
        COL_USUARIOS
      );
    },
    callback,
    onError,
    getCached<UsuarioFirestore[]>('usuarios', [])
  );
}

export async function guardarUsuarioFirestore(
  uid: string,
  data: Partial<UsuarioFirestore>
): Promise<UsuarioFirestore> {
  const path = `${COL_USUARIOS}/${uid}`;
  try {
    const docRef = doc(db, COL_USUARIOS, uid);
    const existingSnap = await getDoc(docRef);

    const payload: any = {
      ...data,
      ultimaConexion: serverTimestamp(),
    };

    if (!existingSnap.exists()) {
      payload.fechaRegistro = serverTimestamp();
      payload.activo = payload.activo ?? true;
      payload.esChofer = payload.esChofer ?? false;
      payload.rol = payload.rol ?? 'pasajero';
      await setDoc(docRef, payload);
    } else {
      await updateDoc(docRef, payload);
    }

    return { uid, ...existingSnap.data(), ...payload } as UsuarioFirestore;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function actualizarEstadoUsuario(
  uid: string,
  activo: boolean
): Promise<void> {
  const path = `${COL_USUARIOS}/${uid}`;
  try {
    const docRef = doc(db, COL_USUARIOS, uid);
    await updateDoc(docRef, { activo });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function actualizarRolUsuario(
  uid: string,
  rol: UsuarioFirestore['rol']
): Promise<void> {
  const path = `${COL_USUARIOS}/${uid}`;
  try {
    const docRef = doc(db, COL_USUARIOS, uid);
    const esChofer = rol.startsWith('chofer');
    const tipoVehiculo =
      rol === 'chofer_moto' || rol === 'chofer_delivery'
        ? 'moto'
        : rol === 'chofer_auto' || rol === 'chofer_flete'
        ? 'auto'
        : rol === 'chofer_micro'
        ? 'micro'
        : null;
    const tipoServicioPrestador =
      rol === 'chofer_delivery'
        ? 'delivery'
        : rol === 'chofer_flete'
        ? 'flete'
        : rol === 'chofer_moto'
        ? 'moto'
        : rol === 'chofer_auto'
        ? 'auto'
        : null;
    await updateDoc(docRef, {
      rol,
      esChofer,
      tipoVehiculo,
      tipoServicioPrestador,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function eliminarUsuarioFirestore(uid: string): Promise<void> {
  const path = `${COL_USUARIOS}/${uid}`;
  try {
    const docRef = doc(db, COL_USUARIOS, uid);
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function guardarFcmToken(uid: string, token: string): Promise<void> {
  const path = `${COL_USUARIOS}/${uid}/tokens/${token}`;
  try {
    const tokenDoc = doc(db, COL_USUARIOS, uid, 'tokens', token);
    await setDoc(tokenDoc, {
      token,
      actualizadoEn: serverTimestamp(),
      plataforma: 'web',
    });
  } catch (error) {
    console.warn('Error saving FCM token to Firestore:', error);
  }
}

// ---------------------------------------------------------------------------
// 2. REPORTES COLLECTION: reportes/{reporteId}
// ---------------------------------------------------------------------------
const MOCK_INITIAL_REPORTES: ReporteFirestore[] = [];

/**
 * Validador estricto de eventos de la comunidad:
 * Rechaza y purga cualquier evento o reporte simulado, de prueba o con datos ficticios.
 * Solo permite publicar eventos 100% reales aportados por la comunidad.
 */
export function isRealCommunityReport(r: any): boolean {
  if (!r) return false;
  const id = String(r.id || '').toLowerCase();
  const desc = String(r.descripcion || r.description || r.body || '').toLowerCase();
  const title = String(r.title || '').toLowerCase();
  const user = String(r.nombreUsuario || r.reportedBy || '').toLowerCase();
  const userId = String(r.usuarioId || r.reportedByUserId || '').toLowerCase();

  // 1. Identificadores de simulación
  if (
    id.startsWith('rep-init') ||
    id.startsWith('ev-1') ||
    id.startsWith('ev-2') ||
    id.startsWith('ev-3') ||
    id.startsWith('ev-4') ||
    id.startsWith('ev-5') ||
    id.startsWith('mock') ||
    id.startsWith('dummy') ||
    id.startsWith('demo')
  ) {
    return false;
  }

  // 2. Usuarios simulados
  if (
    user.includes('marta pasajera') ||
    user.includes('gaston r. chofer') ||
    user.includes('mariano chofer') ||
    user.includes('esteban v.') ||
    user.includes('carla morales') ||
    user.includes('martín s.') ||
    user.includes('martin s.') ||
    user.includes('vecinos unidos malvinas') ||
    user.includes('valeria r.')
  ) {
    return false;
  }

  if (
    userId === 'usr-1' ||
    userId === 'usr-2' ||
    userId === 'usr-3' ||
    userId === 'usr-88' ||
    userId === 'usr-91' ||
    userId === 'usr-43' ||
    userId === 'usr-12' ||
    userId === 'usr-29'
  ) {
    return false;
  }

  // 3. Contenido de prueba simulado
  if (
    desc.includes('cruce rp6 y bidegain') ||
    desc.includes('choque leve entre dos autos') ||
    desc.includes('congestión intensa en justo vigalondo') ||
    desc.includes('congestion intensa en justo vigalondo') ||
    desc.includes('interno 42 detenido') ||
    desc.includes('plaza eduardo costa no pasó') ||
    desc.includes('plaza eduardo costa no paso') ||
    desc.includes('interno 38 pasó recién') ||
    desc.includes('interno 38 paso recien') ||
    desc.includes('calle principal con pozo grande') ||
    desc.includes('calle anegada') ||
    desc.includes('parada hospital zárate: chofer no frenó') ||
    desc.includes('parada hospital zarate: chofer no freno')
  ) {
    return false;
  }

  if (
    title.includes('micro averiado con falla') ||
    title.includes('demora de más de 25') ||
    title.includes('demora de mas de 25') ||
    title.includes('coche en circulación con cupo') ||
    title.includes('coche en circulacion con cupo') ||
    title.includes('calle anegada') ||
    title.includes('coche siguió de largo') ||
    title.includes('coche siguio de largo')
  ) {
    return false;
  }

  return true;
}

// Purga inmediata de eventos y reportes simulados almacenados en localStorage del navegador
if (typeof window !== 'undefined' && window.localStorage) {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (
        key &&
        (key.startsWith('UPPA_REALTIME_reportes') ||
          key.includes('REPORTES') ||
          key.includes('reportes') ||
          key.includes('events'))
      ) {
        const val = localStorage.getItem(key);
        if (val) {
          try {
            const parsed = JSON.parse(val);
            if (Array.isArray(parsed)) {
              const clean = parsed.filter(isRealCommunityReport);
              localStorage.setItem(key, JSON.stringify(clean));
            } else if (!isRealCommunityReport(parsed)) {
              keysToRemove.push(key);
            }
          } catch {
            keysToRemove.push(key);
          }
        }
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {}
}

export interface BusLocationActivityPoint {
  id: string;
  direction: BusDirection;
  corridor?: CorridorId;
  createdAtMs: number;
}

const BUS_ACTIVITY_24H_STORAGE_KEY = 'UPPA_BUS_ACTIVITY_24H_V1';
const BUS_ACTIVITY_WINDOW_MS = 24 * 60 * 60 * 1000;
const busActivityListeners = new Set<(points: BusLocationActivityPoint[]) => void>();

function readBusActivity24hStore(nowMs: number = Date.now()): BusLocationActivityPoint[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(BUS_ACTIVITY_24H_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is BusLocationActivityPoint =>
        Boolean(p) &&
        typeof p.id === 'string' &&
        (p.direction === 'hacia_zarate' ||
          p.direction === 'hacia_malvinas' ||
          p.direction === 'hacia_lujan' ||
          p.direction === 'hacia_escobar' ||
          p.direction === 'hacia_once' ||
          p.direction === 'hacia_escobar_204' ||
          p.direction === 'hacia_lima') &&
        typeof p.createdAtMs === 'number' &&
        Number.isFinite(p.createdAtMs) &&
        nowMs - p.createdAtMs <= BUS_ACTIVITY_WINDOW_MS &&
        p.createdAtMs <= nowMs + 60000
    );
  } catch {
    return [];
  }
}

function writeAndNotifyBusActivity24h(points: BusLocationActivityPoint[]) {
  const nowMs = Date.now();
  const dedup = new Map<string, BusLocationActivityPoint>();
  points.forEach((p) => {
    if (
      p &&
      typeof p.createdAtMs === 'number' &&
      nowMs - p.createdAtMs <= BUS_ACTIVITY_WINDOW_MS &&
      p.createdAtMs <= nowMs + 60000
    ) {
      // Evita duplicar entre id local temporal y documento Firestore emitido en el mismo segundo
      const bucketKey = `${p.corridor || 'zarate-campana'}_${p.direction}_${Math.floor(p.createdAtMs / 2000)}`;
      if (!dedup.has(p.id) && !dedup.has(bucketKey)) {
        dedup.set(bucketKey, p);
      }
    }
  });
  const sorted = Array.from(dedup.values()).sort((a, b) => a.createdAtMs - b.createdAtMs);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(BUS_ACTIVITY_24H_STORAGE_KEY, JSON.stringify(sorted));
    } catch {}
  }
  busActivityListeners.forEach((cb) => {
    try {
      cb(sorted);
    } catch {}
  });
}

function mergeBusActivityPoints(incoming: BusLocationActivityPoint[]) {
  const existing = readBusActivity24hStore();
  writeAndNotifyBusActivity24h([...existing, ...incoming]);
}

export function appendBusLocationActivityPoint(point: BusLocationActivityPoint) {
  const existing = readBusActivity24hStore();
  writeAndNotifyBusActivity24h([...existing, point]);
}

export function subscribeToBusActivity24h(
  callback: (points: BusLocationActivityPoint[]) => void
): () => void {
  busActivityListeners.add(callback);
  callback(readBusActivity24hStore());
  return () => {
    busActivityListeners.delete(callback);
  };
}

function resolveReporteCreatedMs(rep: Partial<ReporteFirestore>): number {
  if (typeof rep.creadoEnMs === 'number' && Number.isFinite(rep.creadoEnMs)) return rep.creadoEnMs;
  if (typeof rep.creadoEn === 'number' && Number.isFinite(rep.creadoEn)) return rep.creadoEn;
  if (typeof rep.creadoEn?.toMillis === 'function') {
    const ms = rep.creadoEn.toMillis();
    if (typeof ms === 'number' && Number.isFinite(ms)) return ms;
  }
  if (typeof rep.creadoEn?.seconds === 'number') return rep.creadoEn.seconds * 1000;
  if (typeof (rep.creadoEn as any)?._seconds === 'number') return (rep.creadoEn as any)._seconds * 1000;
  return 0;
}

export function subscribeToReportes(
  callback: (reportes: ReporteFirestore[]) => void,
  onError?: (error: any) => void
) {
  const cachedRealOnly = getCached<ReporteFirestore[]>('reportes', []).filter(
    (item) => isRealCommunityReport(item) && !isReporteExpired(item)
  );

  return subscribeShared<ReporteFirestore[]>(
    'col_reportes',
    (emit, emitError) => {
      const colRef = collection(db, COL_REPORTES);
      const q = query(colRef, orderBy('creadoEn', 'desc'));

      return subscribeWithAuthResync(
        () =>
          onSnapshot(
            q,
            (snapshot) => {
              notifyFirestoreSyncHealthy(COL_REPORTES);
              const nowMs = Date.now();
              const realReports: ReporteFirestore[] = [];
              const recentBusPoints: BusLocationActivityPoint[] = [];

              snapshot.docs.forEach((d) => {
                const data = {
                  id: d.id,
                  ...(d.data() as Omit<ReporteFirestore, 'id'>),
                };
                if (isRealCommunityReport(data)) {
                  const createdMs = resolveReporteCreatedMs(data);
                  if (
                    data.tipo === 'ubicacion_colectivo' &&
                    createdMs > 0 &&
                    nowMs - createdMs <= BUS_ACTIVITY_WINDOW_MS
                  ) {
                    const isZL = data.ruta === 'zarate-lujan' || data.sentido === 'hacia_lujan';
                    const isZE = data.ruta === 'zarate-escobar' || data.sentido === 'hacia_escobar';
                    const is194 = data.ruta === 'linea-194' || data.sentido === 'hacia_once';
                    const is204 = data.ruta === 'linea-204' || data.sentido === 'hacia_escobar_204';
                    const isLZ = data.ruta === 'lima-zarate' || data.sentido === 'hacia_lima';
                    const dir: BusDirection =
                      data.sentido === 'hacia_lujan'
                        ? 'hacia_lujan'
                        : data.sentido === 'hacia_escobar'
                        ? 'hacia_escobar'
                        : data.sentido === 'hacia_once'
                        ? 'hacia_once'
                        : data.sentido === 'hacia_escobar_204'
                        ? 'hacia_escobar_204'
                        : data.sentido === 'hacia_lima'
                        ? 'hacia_lima'
                        : data.sentido === 'hacia_zarate' ||
                          (data.sentido !== 'hacia_malvinas' && data.ruta === 'campana-zarate')
                        ? 'hacia_zarate'
                        : isZL
                        ? 'hacia_lujan'
                        : isZE
                        ? 'hacia_escobar'
                        : is194
                        ? 'hacia_once'
                        : is204
                        ? 'hacia_escobar_204'
                        : isLZ
                        ? 'hacia_lima'
                        : 'hacia_malvinas';
                    recentBusPoints.push({
                      id: data.id,
                      direction: dir,
                      corridor: isZL
                        ? 'zarate-lujan'
                        : isZE
                        ? 'zarate-escobar'
                        : is194
                        ? 'linea-194'
                        : is204
                        ? 'linea-204'
                        : isLZ
                        ? 'lima-zarate'
                        : 'zarate-campana',
                      createdAtMs: createdMs,
                    });
                  }

                  if (!isReporteExpired(data)) {
                    realReports.push(data);
                  }
                } else {
                  const currentAuthUid = auth.currentUser?.uid;
                  if (
                    currentAuthUid &&
                    (data.usuarioId === currentAuthUid || (d.data() as any)?.authUid === currentAuthUid)
                  ) {
                    try {
                      deleteDoc(doc(db, COL_REPORTES, d.id)).catch(() => {});
                    } catch {}
                  }
                }
              });

              if (recentBusPoints.length > 0) {
                mergeBusActivityPoints(recentBusPoints);
              }

              setCached('reportes', realReports);
              emit(realReports);
            },
            (err) => {
              console.warn('Firestore reportes onSnapshot error/offline fallback:', err);
              reportFirestorePermissionIssue(err, OperationType.LIST, COL_REPORTES);
              emitError(err);
              const cached = getCached<ReporteFirestore[]>('reportes', []);
              const realOnly = (cached || []).filter(
                (item) => isRealCommunityReport(item) && !isReporteExpired(item)
              );
              emit(realOnly);
            }
          ),
        COL_REPORTES
      );
    },
    callback,
    onError,
    cachedRealOnly
  );
}

export async function crearReporte(data: {
  usuarioId: string;
  nombreUsuario: string;
  tipo: ReporteFirestore['tipo'];
  descripcion: string;
  ubicacion: { lat: number; lng: number };
  calle?: string;
  ruta?: string;
  sentido?: BusDirection;
  velocidadKmH?: number;
  rumboGrados?: number | null;
  rumboCardinal?: string;
  precisionMetros?: number;
  lecturasGps?: number;
  expiresAtMs?: number;
}): Promise<ReporteFirestore> {
  const path = COL_REPORTES;
  const now = Date.now();
  const cleanCalle = data.calle?.trim() || undefined;
  const resolvedExpiresAtMs = computeEventExpiresAtMs(data.tipo, now, data.expiresAtMs);
  const isZarateLujan = data.ruta === 'zarate-lujan' || data.sentido === 'hacia_lujan';
  const isZarateEscobar = data.ruta === 'zarate-escobar' || data.sentido === 'hacia_escobar';
  const isLinea194 = data.ruta === 'linea-194' || data.sentido === 'hacia_once';
  const isLinea204 = data.ruta === 'linea-204' || data.sentido === 'hacia_escobar_204';
  const isLimaZarate = data.ruta === 'lima-zarate' || data.sentido === 'hacia_lima';
  const resolvedCorridor: CorridorId = isZarateLujan
    ? 'zarate-lujan'
    : isZarateEscobar
    ? 'zarate-escobar'
    : isLinea194
    ? 'linea-194'
    : isLinea204
    ? 'linea-204'
    : isLimaZarate
    ? 'lima-zarate'
    : 'zarate-campana';
  const resolvedSentido: BusDirection =
    data.sentido === 'hacia_lujan'
      ? 'hacia_lujan'
      : data.sentido === 'hacia_escobar'
      ? 'hacia_escobar'
      : data.sentido === 'hacia_once'
      ? 'hacia_once'
      : data.sentido === 'hacia_escobar_204'
      ? 'hacia_escobar_204'
      : data.sentido === 'hacia_lima'
      ? 'hacia_lima'
      : data.sentido === 'hacia_zarate'
      ? 'hacia_zarate'
      : data.sentido === 'hacia_malvinas'
      ? 'hacia_malvinas'
      : isZarateLujan
      ? 'hacia_lujan'
      : isZarateEscobar
      ? 'hacia_escobar'
      : isLinea194
      ? 'hacia_once'
      : isLinea204
      ? 'hacia_escobar_204'
      : isLimaZarate
      ? 'hacia_lima'
      : data.ruta === 'campana-zarate'
      ? 'hacia_zarate'
      : 'hacia_malvinas';

  if (data.tipo === 'ubicacion_colectivo') {
    appendBusLocationActivityPoint({
      id: `bus-act-${now}`,
      direction: resolvedSentido,
      corridor: resolvedCorridor,
      createdAtMs: now,
    });
  }

  try {
    await ensureFirebaseAuthSession();
    const colRef = collection(db, COL_REPORTES);
    const newDoc = doc(colRef);

    const nuevoReporte: any = {
      usuarioId: data.usuarioId,
      authUid: auth.currentUser?.uid || null,
      nombreUsuario: data.nombreUsuario,
      tipo: data.tipo,
      descripcion: data.descripcion,
      ubicacion: data.ubicacion,
      ...(cleanCalle ? { calle: cleanCalle } : {}),
      ruta:
        data.ruta ||
        (isZarateLujan
          ? 'zarate-lujan'
          : isZarateEscobar
          ? 'zarate-escobar'
          : isLinea194
          ? 'linea-194'
          : isLinea204
          ? 'linea-204'
          : isLimaZarate
          ? 'lima-zarate'
          : 'campana-zarate'),
      sentido: resolvedSentido,
      ...(data.velocidadKmH !== undefined ? { velocidadKmH: data.velocidadKmH } : {}),
      ...(data.rumboGrados !== undefined && data.rumboGrados !== null ? { rumboGrados: data.rumboGrados } : {}),
      ...(data.rumboCardinal ? { rumboCardinal: data.rumboCardinal } : {}),
      ...(data.precisionMetros !== undefined ? { precisionMetros: data.precisionMetros } : {}),
      ...(data.lecturasGps !== undefined ? { lecturasGps: data.lecturasGps } : {}),
      creadoEnMs: now,
      ...(resolvedExpiresAtMs !== undefined ? { expiresAtMs: resolvedExpiresAtMs } : {}),
      estado: 'activo',
      confirmaciones: 1,
      creadoEn: serverTimestamp(),
    };

    await setDoc(newDoc, nuevoReporte);
    notifyFirestoreSyncHealthy(path);

    const busDirectionLabel =
      resolvedSentido === 'hacia_lujan'
        ? 'De Zárate hacia Luján'
        : resolvedSentido === 'hacia_escobar'
        ? 'De Zárate hacia Escobar'
        : resolvedSentido === 'hacia_once'
        ? 'De Zárate hacia Once'
        : resolvedSentido === 'hacia_escobar_204'
        ? 'Línea 204 · De Zárate hacia Escobar'
        : resolvedSentido === 'hacia_lima'
        ? 'De Zárate hacia Lima'
        : resolvedSentido === 'hacia_zarate'
        ? isZarateLujan
          ? 'De Luján hacia Zárate'
          : isZarateEscobar
          ? 'De Escobar hacia Zárate'
          : isLinea194
          ? 'De Once hacia Zárate'
          : isLinea204
          ? 'Línea 204 · De Escobar hacia Zárate'
          : isLimaZarate
          ? 'De Lima hacia Zárate'
          : 'De Campana hacia Zárate'
        : 'De Zárate hacia Malvinas';

    // Trigger instant FCM / in-app push notification
    const typeLabel =
      data.tipo === 'ubicacion_colectivo'
        ? `📍 Ubicación de colectivo ahora (${busDirectionLabel})`
        : data.tipo === 'accidente'
        ? '🚨 Accidente en ruta/calle (3 hs)'
        : data.tipo === 'corte'
        ? '🚧 Corte de calle / desvío (3 hs)'
        : data.tipo === 'control'
        ? '👮 Control policial (3.5 hs)'
        : data.tipo === 'inundacion'
        ? '🌧️ Calle anegada / inundada (24 hs)'
        : data.tipo === 'congestion'
        ? '🚗 Congestión / tránsito lento (2 hs)'
        : data.tipo === 'desperfecto'
        ? '🔧 Unidad averiada por desperfecto (5 hs)'
        : data.tipo === 'no_paro'
        ? '❌ No paró el colectivo (5 min)'
        : data.tipo === 'servicio_normal'
        ? '⚡ Servicio normal / con asiento (5 min)'
        : data.tipo === 'alerta'
        ? '⚠️ Alerta general / peligro (6 hs)'
        : '⏳ Demora en el recorrido';

    const streetSuffix = cleanCalle ? ` · 📍 ${cleanCalle}` : '';
    triggerInAppPushNotification(
      `${typeLabel} (${data.ruta || 'Zárate ↔ Campana'})`,
      `${data.nombreUsuario}: ${data.descripcion}${streetSuffix}`,
      'reporte',
      { reporteId: newDoc.id, ubicacion: data.ubicacion, calle: cleanCalle }
    );

    return { id: newDoc.id, ...nuevoReporte, creadoEn: now };
  } catch (error) {
    console.warn('Firestore crearReporte notice (fallback local):', error);
    reportFirestorePermissionIssue(error, OperationType.CREATE, path);
    const localId = `rep-local-${now}`;
    const fallbackReport: ReporteFirestore = {
      id: localId,
      usuarioId: data.usuarioId,
      nombreUsuario: data.nombreUsuario,
      tipo: data.tipo,
      descripcion: data.descripcion,
      ubicacion: data.ubicacion,
      ...(cleanCalle ? { calle: cleanCalle } : {}),
      ruta:
        data.ruta ||
        (isZarateLujan
          ? 'zarate-lujan'
          : isZarateEscobar
          ? 'zarate-escobar'
          : isLinea194
          ? 'linea-194'
          : isLinea204
          ? 'linea-204'
          : isLimaZarate
          ? 'lima-zarate'
          : 'campana-zarate'),
      sentido: resolvedSentido,
      velocidadKmH: data.velocidadKmH,
      rumboGrados: data.rumboGrados ?? null,
      rumboCardinal: data.rumboCardinal,
      precisionMetros: data.precisionMetros,
      lecturasGps: data.lecturasGps,
      creadoEnMs: now,
      ...(resolvedExpiresAtMs !== undefined ? { expiresAtMs: resolvedExpiresAtMs } : {}),
      estado: 'activo',
      confirmaciones: 1,
      creadoEn: now,
    };
    const cached = getCached<ReporteFirestore[]>('reportes', []);
    const filteredCached = (cached || []).filter((r) => !r.id?.startsWith('rep-init-') && !r.id?.startsWith('ev-'));
    setCached('reportes', [fallbackReport, ...filteredCached]);

    const busDirectionLabel =
      resolvedSentido === 'hacia_lujan'
        ? 'De Zárate hacia Luján'
        : resolvedSentido === 'hacia_escobar'
        ? 'De Zárate hacia Escobar'
        : resolvedSentido === 'hacia_once'
        ? 'De Zárate hacia Once'
        : resolvedSentido === 'hacia_escobar_204'
        ? 'Línea 204 · De Zárate hacia Escobar'
        : resolvedSentido === 'hacia_lima'
        ? 'De Zárate hacia Lima'
        : resolvedSentido === 'hacia_zarate'
        ? isZarateLujan
          ? 'De Luján hacia Zárate'
          : isZarateEscobar
          ? 'De Escobar hacia Zárate'
          : isLinea194
          ? 'De Once hacia Zárate'
          : isLinea204
          ? 'Línea 204 · De Escobar hacia Zárate'
          : isLimaZarate
          ? 'De Lima hacia Zárate'
          : 'De Campana hacia Zárate'
        : 'De Zárate hacia Malvinas';

    const typeLabel =
      data.tipo === 'ubicacion_colectivo'
        ? `📍 Ubicación de colectivo ahora (${busDirectionLabel})`
        : data.tipo === 'accidente'
        ? '🚨 Accidente reportado'
        : data.tipo === 'corte'
        ? '⛔ Corte de ruta'
        : data.tipo === 'control'
        ? '👮 Control policial / tránsito'
        : data.tipo === 'inundacion'
        ? '🌧️ Calle anegada / inundada'
        : data.tipo === 'congestion'
        ? '🚗 Tráfico denso'
        : '⏳ Demora en el recorrido';

    const streetSuffix = cleanCalle ? ` · 📍 ${cleanCalle}` : '';
    triggerInAppPushNotification(
      `${typeLabel} (${data.ruta || 'Zárate ↔ Campana'})`,
      `${data.nombreUsuario}: ${data.descripcion}${streetSuffix}`,
      'reporte',
      { reporteId: localId, ubicacion: data.ubicacion, calle: cleanCalle }
    );

    return fallbackReport;
  }
}

export async function actualizarEstadoReporte(
  reporteId: string,
  estado: ReporteFirestore['estado']
): Promise<void> {
  const path = `${COL_REPORTES}/${reporteId}`;
  try {
    const docRef = doc(db, COL_REPORTES, reporteId);
    await updateDoc(docRef, { estado });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function actualizarCalleReporte(
  reporteId: string,
  calle: string
): Promise<void> {
  if (!reporteId || reporteId.startsWith('rep-local-') || !calle.trim()) return;
  try {
    const docRef = doc(db, COL_REPORTES, reporteId);
    await updateDoc(docRef, { calle: calle.trim() });
  } catch {
    // No bloquear la UX si falla la actualización secundaria de calle
  }
}

export async function confirmarReporte(reporteId: string): Promise<void> {
  const path = `${COL_REPORTES}/${reporteId}`;
  try {
    const docRef = doc(db, COL_REPORTES, reporteId);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const current = snap.data().confirmaciones || 1;
      await updateDoc(docRef, { confirmaciones: current + 1 });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function eliminarReporte(reporteId: string): Promise<void> {
  const path = `${COL_REPORTES}/${reporteId}`;
  try {
    const docRef = doc(db, COL_REPORTES, reporteId);
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------------------------------------------------------------------------
// 3. CHAT COMUNITARIO: salas_chat/{salaId}/mensajes/{mensajeId}
// ---------------------------------------------------------------------------
// Exposición de mensajes en chat: se borran automáticamente al cumplir 20 minutos de exposición
export const CHAT_MESSAGE_TTL_MS = 20 * 60 * 1000; // 20 minutos de exposición exacta

export function getMessageTimestampMs(enviadoEn: any): number {
  if (!enviadoEn) return Date.now();
  if (typeof enviadoEn === 'number') return enviadoEn;
  if (typeof enviadoEn.toMillis === 'function') return enviadoEn.toMillis();
  if (typeof enviadoEn.seconds === 'number') return enviadoEn.seconds * 1000;
  if (typeof enviadoEn === 'string') {
    const parsed = Date.parse(enviadoEn);
    return isNaN(parsed) ? Date.now() : parsed;
  }
  return Date.now();
}

export function isChatMessageValid(enviadoEn: any): boolean {
  const ts = getMessageTimestampMs(enviadoEn);
  return (Date.now() - ts) < CHAT_MESSAGE_TTL_MS;
}

// In-Memory Cross-Tab Broadcast Channel para sincronización instantánea
const chatBroadcastChannel = typeof window !== 'undefined' && 'BroadcastChannel' in window
  ? new BroadcastChannel('uppa_community_chat')
  : null;

/**
 * Validador estricto para garantizar que solo se muestren chats 100% reales.
 * Descarta cualquier mensaje simulado, prefijado con 'msg-init-', o textos predeterminados de prueba.
 */
export function isRealChatMessage(m: any): boolean {
  if (!m || !m.id) return false;
  const idStr = String(m.id);
  if (
    idStr.startsWith('msg-init-') ||
    idStr === 'msg-1' ||
    idStr === 'msg-2' ||
    idStr === 'msg-3' ||
    idStr === 'msg-4' ||
    idStr === 'msg-5' ||
    idStr === 'msg-6' ||
    idStr.startsWith('mock-') ||
    idStr.startsWith('sim-')
  ) {
    return false;
  }
  const textStr = String(m.texto || '');
  if (
    textStr.includes('¿Alguien sabe si el 228 pasó por Justo Vigalondo') ||
    textStr.includes('Viene saliendo de Barrio Malvinas hacia McDonald') ||
    textStr.includes('Tengo moto disponible en Colectora y Grassi') ||
    textStr.includes('Saliendo servicio desde Terminal de Zárate hacia Campana') ||
    textStr.includes('Auto Taxi disponible en Plaza Eduardo Costa') ||
    textStr.includes('¡Bienvenidos al Chat Comunitario en tiempo real de Campana y Zárate!') ||
    textStr.includes('El micro de las 14:00 no pasó por la plaza') ||
    textStr.includes('Confirmado, el interno 42 quedó tirado en la colectora')
  ) {
    return false;
  }
  return true;
}

// Purga inmediata de chats simulados almacenados previamente en la caché del navegador
if (typeof window !== 'undefined' && window.localStorage) {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && (key.startsWith('uppa_cache_chat_') || key.includes('chat'))) {
        const val = localStorage.getItem(key);
        if (val && (val.includes('msg-init') || val.includes('Lucas Pasajero') || val.includes('Esteban Chofer') || val.includes('Carlos Auto Taxi'))) {
          try {
            const parsed = JSON.parse(val);
            if (Array.isArray(parsed)) {
              const clean = parsed.filter((item) => isRealChatMessage(item));
              localStorage.setItem(key, JSON.stringify(clean));
            }
          } catch {
            localStorage.removeItem(key);
          }
        }
      }
    }
  } catch {}
}

export function getInitialMockChat(_salaId?: string): MensajeChatFirestore[] {
  // Chat comunitario 100% real: no simular mensajes para evitar confusiones al usuario
  return [];
}

export function subscribeToChat(
  salaId: string,
  callback: (mensajes: MensajeChatFirestore[]) => void,
  onError?: (error: any) => void
) {
  const safeSala = salaId || 'todos';
  const rawCache = getCached<MensajeChatFirestore[]>(`chat_${safeSala}`, []);
  const initialCache = (rawCache || [])
    .filter((m) => isRealChatMessage(m) && isChatMessageValid(m.enviadoEn))
    .sort((a, b) => getMessageTimestampMs(a.enviadoEn) - getMessageTimestampMs(b.enviadoEn));
  if (rawCache && rawCache.length !== initialCache.length) {
    setCached(`chat_${safeSala}`, initialCache);
  }

  return subscribeShared<MensajeChatFirestore[]>(
    `col_chat_${safeSala}`,
    (emit, emitError) => {
      const subcolRef = collection(db, COL_SALAS_CHAT, safeSala, COL_MENSAJES);
      const q = query(subcolRef, orderBy('enviadoEn', 'asc'), limitToLast(250));
      let currentMessages: MensajeChatFirestore[] = initialCache;

      const emitActiveMessages = (msgs: MensajeChatFirestore[]) => {
        const seen = new Set<string>();
        const valid: MensajeChatFirestore[] = [];

        for (const m of msgs) {
          if (!m || !m.id) continue;
          if (!isRealChatMessage(m)) continue;
          if (!seen.has(m.id) && isChatMessageValid(m.enviadoEn)) {
            seen.add(m.id);
            valid.push({
              ...m,
              enviadoEn: getMessageTimestampMs(m.enviadoEn),
              reacciones: m.reacciones || {},
            });
          }
        }

        valid.sort((a, b) => getMessageTimestampMs(a.enviadoEn) - getMessageTimestampMs(b.enviadoEn));

        currentMessages = valid;
        setCached(`chat_${safeSala}`, valid);
        if (safeSala === 'todos') {
          setCached('chat_todos', valid);
        }
        emit(valid);
      };

      const handleBroadcast = (event: MessageEvent) => {
        if (event.data?.type === 'NEW_CHAT_MESSAGE') {
          const incoming = event.data.message as MensajeChatFirestore;
          const matchesSala =
            safeSala === 'todos' ||
            !incoming?.salaId ||
            incoming.salaId === safeSala ||
            (incoming.salaId === 'todos' && incoming.texto?.startsWith('🚨 [ALERTA OFICIAL UPPA]'));
          if (incoming && matchesSala && isRealChatMessage(incoming) && isChatMessageValid(incoming.enviadoEn)) {
            const merged = [...currentMessages.filter((m) => m.id !== incoming.id), incoming];
            emitActiveMessages(merged);
          }
        } else if (event.data?.type === 'DELETE_CHAT_MESSAGE') {
          const deletedId = event.data.messageId;
          emitActiveMessages(currentMessages.filter((m) => m.id !== deletedId));
        } else if (event.data?.type === 'REACT_CHAT_MESSAGE') {
          const { mensajeId, emoji } = event.data;
          emitActiveMessages(
            currentMessages.map((m) => {
              if (m.id !== mensajeId) return m;
              const currentReactions = { ...(m.reacciones || {}) };
              currentReactions[emoji] = (currentReactions[emoji] || 0) + 1;
              return { ...m, reacciones: currentReactions };
            })
          );
        }
      };

      if (chatBroadcastChannel) {
        chatBroadcastChannel.addEventListener('message', handleBroadcast);
      }

      const unsubFirestoreSynced = subscribeWithAuthResync(() => {
        const unsubRoom = onSnapshot(
          q,
          (snapshot) => {
            notifyFirestoreSyncHealthy(`${COL_SALAS_CHAT}/${safeSala}/${COL_MENSAJES}`);
            const remoteList: MensajeChatFirestore[] = snapshot.docs
              .map((d) => {
                const dData = d.data();
                return {
                  id: d.id,
                  salaId: dData.salaId || safeSala,
                  usuarioId: dData.usuarioId || 'usr',
                  authUid: dData.authUid,
                  nombreUsuario: dData.nombreUsuario || 'Vecino UPPA',
                  texto: dData.texto || '',
                  rol: dData.rol || 'pasajero',
                  avatarUrl: dData.avatarUrl,
                  enviadoEn: getMessageTimestampMs(dData.enviadoEn || dData.timestampMs),
                  replyTo: dData.replyTo,
                  reportado: dData.reportado,
                  reacciones: dData.reacciones || {},
                  imagenUrl: typeof dData.imagenUrl === 'string' && dData.imagenUrl.length > 0 ? dData.imagenUrl : undefined,
                };
              })
              .filter((m) => isRealChatMessage(m));

            const mergedMap = new Map<string, MensajeChatFirestore>();
            for (const m of currentMessages) {
              if (isRealChatMessage(m) && isChatMessageValid(m.enviadoEn)) {
                mergedMap.set(m.id, m);
              }
            }
            for (const m of remoteList) {
              if (isRealChatMessage(m) && isChatMessageValid(m.enviadoEn)) {
                mergedMap.set(m.id, m);
              }
            }

            emitActiveMessages(Array.from(mergedMap.values()));
          },
          (err) => {
            console.warn(`Firestore chat sala ${safeSala} onSnapshot notice:`, err);
            reportFirestorePermissionIssue(err, OperationType.LIST, `${COL_SALAS_CHAT}/${safeSala}/${COL_MENSAJES}`);
            emitError(err);
            emitActiveMessages(getCached<MensajeChatFirestore[]>(`chat_${safeSala}`, currentMessages));
          }
        );

        let unsubGlobal = () => {};
        if (safeSala === 'todos') {
          try {
            const globalColRef = collection(db, COL_MENSAJES_GLOBAL);
            const qGlobal = query(globalColRef, orderBy('enviadoEn', 'asc'), limitToLast(250));
            unsubGlobal = onSnapshot(
              qGlobal,
              (snap) => {
                notifyFirestoreSyncHealthy(COL_MENSAJES_GLOBAL);
                const list: MensajeChatFirestore[] = snap.docs
                  .map((d) => {
                    const data = d.data();
                    return {
                      id: d.id,
                      salaId: data.salaId || 'todos',
                      usuarioId: data.usuarioId || 'usr',
                      authUid: data.authUid,
                      nombreUsuario: data.nombreUsuario || 'Vecino UPPA',
                      texto: data.texto || '',
                      rol: data.rol || 'pasajero',
                      avatarUrl: data.avatarUrl,
                      enviadoEn: getMessageTimestampMs(data.enviadoEn || data.timestampMs),
                      replyTo: data.replyTo,
                      reportado: data.reportado,
                      reacciones: data.reacciones || {},
                      imagenUrl: typeof data.imagenUrl === 'string' && data.imagenUrl.length > 0 ? data.imagenUrl : undefined,
                    };
                  })
                  .filter((m) => isRealChatMessage(m));
                const mergedMap = new Map<string, MensajeChatFirestore>();
                for (const m of currentMessages) {
                  if (isRealChatMessage(m) && isChatMessageValid(m.enviadoEn)) mergedMap.set(m.id, m);
                }
                for (const m of list) {
                  if (isRealChatMessage(m) && isChatMessageValid(m.enviadoEn)) mergedMap.set(m.id, m);
                }
                emitActiveMessages(Array.from(mergedMap.values()));
              },
              (globalErr) => {
                console.warn(`Firestore ${COL_MENSAJES_GLOBAL} onSnapshot notice:`, globalErr);
                reportFirestorePermissionIssue(globalErr, OperationType.LIST, COL_MENSAJES_GLOBAL);
                emitError(globalErr);
              }
            );
          } catch (e) {
            reportFirestorePermissionIssue(e, OperationType.LIST, COL_MENSAJES_GLOBAL);
          }
        }

        return () => {
          unsubRoom();
          unsubGlobal();
        };
      }, `${COL_SALAS_CHAT}/${safeSala}/${COL_MENSAJES}`);

      return () => {
        if (chatBroadcastChannel) {
          chatBroadcastChannel.removeEventListener('message', handleBroadcast);
        }
        unsubFirestoreSynced();
      };
    },
    callback,
    onError,
    initialCache
  );
}

export async function enviarMensajeChat(
  salaId: string,
  data: {
    usuarioId: string;
    nombreUsuario: string;
    texto: string;
    rol?: string;
    avatarUrl?: string;
    replyTo?: { id: string; nombreUsuario: string; texto: string };
    imagenUrl?: string;
  }
): Promise<MensajeChatFirestore> {
  const safeSala = salaId || 'todos';
  const rawImagen = typeof data.imagenUrl === 'string' ? data.imagenUrl.trim() : '';
  const safeImagenUrl =
    rawImagen &&
    rawImagen.length <= 550000 &&
    (rawImagen.startsWith('data:image/') || rawImagen.startsWith('https://'))
      ? rawImagen
      : undefined;
  const cleanText = data.texto.trim() || (safeImagenUrl ? '📷 Foto compartida' : '');
  const now = Date.now();
  const generatedId = `msg_${now}_${Math.random().toString(36).substring(2, 8)}`;

  const localMessage: MensajeChatFirestore = {
    id: generatedId,
    salaId: safeSala,
    usuarioId: data.usuarioId,
    authUid: auth.currentUser?.uid || undefined,
    nombreUsuario: data.nombreUsuario || 'Vecino UPPA',
    texto: cleanText,
    rol: (data.rol as any) || 'pasajero',
    avatarUrl: data.avatarUrl || `https://api.dicebear.com/7.x/bottts/svg?seed=${data.usuarioId}&backgroundColor=12141c`,
    enviadoEn: now,
    replyTo: data.replyTo,
    reacciones: {},
    imagenUrl: safeImagenUrl,
  };

  // 1. Guardar de inmediato en la memoria local (cache) para todos los canales
  try {
    const cached = getCached<MensajeChatFirestore[]>(`chat_${safeSala}`, []);
    const updated = [...cached.filter((m) => m.id !== generatedId && isChatMessageValid(m.enviadoEn)), localMessage];
    setCached(`chat_${safeSala}`, updated);

    // Garantizar que siempre se guarde también en 'todos'
    const cachedTodos = getCached<MensajeChatFirestore[]>('chat_todos', []);
    setCached('chat_todos', [...cachedTodos.filter((m) => m.id !== generatedId && isChatMessageValid(m.enviadoEn)), localMessage]);
  } catch (e) {
    console.warn('Chat local cache write warning:', e);
  }

  // 2. Difundir a todas las pestañas abiertas mediante BroadcastChannel
  try {
    chatBroadcastChannel?.postMessage({
      type: 'NEW_CHAT_MESSAGE',
      salaId: safeSala,
      message: localMessage,
    });
  } catch (e) {
    console.warn('BroadcastChannel postMessage warning:', e);
  }

  // 3. Notificación push interna para alertar a otros usuarios
  try {
    triggerInAppPushNotification(
      `💬 Mensaje de ${data.nombreUsuario}`,
      cleanText.length > 50 ? cleanText.substring(0, 47) + '...' : cleanText,
      'chat',
      { salaId: safeSala, mensajeId: generatedId }
    );
  } catch (e) {}

  // 4. Guardar en Firestore asegurando sesión Firebase Auth y existencia del documento padre salas_chat/{salaId}
  try {
    const authUid = await ensureFirebaseAuthSession();
    const safeTexto = cleanText.slice(0, 1500);
    const safeNombre = (data.nombreUsuario || 'Vecino UPPA').trim().slice(0, 100) || 'Vecino UPPA';
    const safeUsuarioId = (data.usuarioId || authUid || 'usr-comunidad').trim().slice(0, 128) || 'usr-comunidad';

    const firestorePayload: any = {
      id: generatedId,
      salaId: safeSala,
      usuarioId: safeUsuarioId,
      authUid: authUid || null,
      nombreUsuario: safeNombre,
      texto: safeTexto,
      rol: data.rol || 'pasajero',
      enviadoEn: now,
      timestampMs: now,
      avatarUrl: localMessage.avatarUrl,
      reacciones: {},
    };

    if (data.replyTo) {
      firestorePayload.replyTo = data.replyTo;
    }

    if (safeImagenUrl) {
      firestorePayload.imagenUrl = safeImagenUrl;
    }

    // Asegurar documentos padre en salas_chat para sincronización ordenada de la sala
    const todosRoomRef = doc(db, COL_SALAS_CHAT, 'todos');
    await setDoc(todosRoomRef, { salaId: 'todos', activa: true, ultimoMensajeEn: now }, { merge: true }).catch((roomErr) => {
      reportFirestorePermissionIssue(roomErr, OperationType.WRITE, `${COL_SALAS_CHAT}/todos`);
    });

    if (safeSala !== 'todos') {
      const specificRoomRef = doc(db, COL_SALAS_CHAT, safeSala);
      await setDoc(specificRoomRef, { salaId: safeSala, activa: true, ultimoMensajeEn: now }, { merge: true }).catch((roomErr) => {
        reportFirestorePermissionIssue(roomErr, OperationType.WRITE, `${COL_SALAS_CHAT}/${safeSala}`);
      });
    }

    const writes: Promise<void>[] = [];

    const globalRef = doc(db, COL_SALAS_CHAT, 'todos', COL_MENSAJES, generatedId);
    writes.push(
      setDoc(globalRef, firestorePayload)
        .then(() => notifyFirestoreSyncHealthy(`${COL_SALAS_CHAT}/todos/${COL_MENSAJES}/${generatedId}`))
        .catch((fsErr) => {
          console.warn('Firestore setDoc global chat notice:', fsErr);
          reportFirestorePermissionIssue(fsErr, OperationType.CREATE, `${COL_SALAS_CHAT}/todos/${COL_MENSAJES}/${generatedId}`);
        })
    );

    if (safeSala !== 'todos') {
      const specificRef = doc(db, COL_SALAS_CHAT, safeSala, COL_MENSAJES, generatedId);
      writes.push(
        setDoc(specificRef, firestorePayload)
          .then(() => notifyFirestoreSyncHealthy(`${COL_SALAS_CHAT}/${safeSala}/${COL_MENSAJES}/${generatedId}`))
          .catch((fsErr) => {
            console.warn('Firestore setDoc specific chat notice:', fsErr);
            reportFirestorePermissionIssue(fsErr, OperationType.CREATE, `${COL_SALAS_CHAT}/${safeSala}/${COL_MENSAJES}/${generatedId}`);
          })
      );
    }

    // Colección raíz para acceso de toda la comunidad sin filtros
    const rootRef = doc(db, COL_MENSAJES_GLOBAL, generatedId);
    writes.push(
      setDoc(rootRef, firestorePayload)
        .then(() => notifyFirestoreSyncHealthy(`${COL_MENSAJES_GLOBAL}/${generatedId}`))
        .catch((fsErr) => {
          console.warn('Firestore setDoc mensajes_comunitarios notice:', fsErr);
          reportFirestorePermissionIssue(fsErr, OperationType.CREATE, `${COL_MENSAJES_GLOBAL}/${generatedId}`);
        })
    );

    await Promise.allSettled(writes);
  } catch (fsErr) {
    console.warn('Firestore setDoc notice:', fsErr);
    reportFirestorePermissionIssue(fsErr, OperationType.CREATE, `${COL_SALAS_CHAT}/${safeSala}/${COL_MENSAJES}`);
  }

  return localMessage;
}

export async function reaccionarMensajeChat(
  salaId: string,
  mensajeId: string,
  emoji: string
): Promise<void> {
  const safeSala = salaId || 'todos';

  // Broadcast entre pestañas
  try {
    chatBroadcastChannel?.postMessage({
      type: 'REACT_CHAT_MESSAGE',
      mensajeId,
      emoji,
    });
  } catch {}

  // Actualizar caché local
  try {
    const updateCache = (key: string) => {
      const cached = getCached<MensajeChatFirestore[]>(key, []);
      const updated = cached.map((m) => {
        if (m.id !== mensajeId) return m;
        const currentReactions = { ...(m.reacciones || {}) };
        currentReactions[emoji] = (currentReactions[emoji] || 0) + 1;
        return { ...m, reacciones: currentReactions };
      });
      setCached(key, updated);
    };
    updateCache(`chat_${safeSala}`);
    updateCache('chat_todos');
  } catch {}

  // Actualizar en Firestore solo en los documentos existentes para evitar falsos permission-denied
  if (mensajeId.startsWith('msg_local_')) return;
  try {
    await ensureFirebaseAuthSession();
    const fieldKey = `reacciones.${emoji}`;
    const safeUpdateReaction = async (docRef: ReturnType<typeof doc>, pathStr: string) => {
      try {
        const snap = await getDoc(docRef);
        if (!snap.exists()) return;
        await updateDoc(docRef, { [fieldKey]: increment(1) });
      } catch (e: any) {
        if (e?.code !== 'not-found') {
          reportFirestorePermissionIssue(e, OperationType.UPDATE, pathStr);
        }
      }
    };

    const tasks: Promise<void>[] = [
      safeUpdateReaction(
        doc(db, COL_SALAS_CHAT, 'todos', COL_MENSAJES, mensajeId),
        `${COL_SALAS_CHAT}/todos/${COL_MENSAJES}/${mensajeId}`
      ),
      safeUpdateReaction(
        doc(db, COL_MENSAJES_GLOBAL, mensajeId),
        `${COL_MENSAJES_GLOBAL}/${mensajeId}`
      ),
    ];

    if (safeSala !== 'todos') {
      tasks.push(
        safeUpdateReaction(
          doc(db, COL_SALAS_CHAT, safeSala, COL_MENSAJES, mensajeId),
          `${COL_SALAS_CHAT}/${safeSala}/${COL_MENSAJES}/${mensajeId}`
        )
      );
    }

    await Promise.allSettled(tasks);
  } catch {}
}

export async function eliminarMensajeChat(salaId: string, mensajeId: string): Promise<void> {
  const safeSala = salaId || 'todos';
  const path = `${COL_SALAS_CHAT}/${safeSala}/${COL_MENSAJES}/${mensajeId}`;
  try {
    chatBroadcastChannel?.postMessage({
      type: 'DELETE_CHAT_MESSAGE',
      messageId: mensajeId,
    });
  } catch {}

  try {
    await ensureFirebaseAuthSession();
    const writes: Promise<void>[] = [
      deleteDoc(doc(db, COL_SALAS_CHAT, safeSala, COL_MENSAJES, mensajeId)).catch(() => {}),
      deleteDoc(doc(db, COL_SALAS_CHAT, 'todos', COL_MENSAJES, mensajeId)).catch(() => {}),
      deleteDoc(doc(db, COL_MENSAJES_GLOBAL, mensajeId)).catch(() => {}),
    ];
    await Promise.allSettled(writes);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function reportarMensajeChat(salaId: string, mensajeId: string): Promise<void> {
  const safeSala = salaId || 'todos';
  const path = `${COL_SALAS_CHAT}/${safeSala}/${COL_MENSAJES}/${mensajeId}`;
  try {
    await ensureFirebaseAuthSession();
    const docRef = doc(db, COL_SALAS_CHAT, safeSala, COL_MENSAJES, mensajeId);
    await updateDoc(docRef, { reportado: true });
    updateDoc(doc(db, COL_MENSAJES_GLOBAL, mensajeId), { reportado: true }).catch(() => {});
    triggerInAppPushNotification(
      '⚠️ Mensaje reportado por la comunidad',
      'El mensaje ha sido marcado para moderación administrativa.',
      'admin'
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------------------------------------------------------------------------
// 4. SOLICITUDES DE TRANSPORTE ALTERNATIVO: solicitudes_transporte/{solicitudId}
// Temporizador de 12 minutos exactos para ser aceptadas
// Exposición de 16 minutos exactos tras ser aceptadas en pantalla para mantener el panel limpio
// ---------------------------------------------------------------------------
export const SOLICITUD_TIMEOUT_MS = 12 * 60 * 1000; // 12 minutos
export const SOLICITUD_ACEPTADA_MAX_VISIBILITY_MS = 16 * 60 * 1000; // 16 minutos de visibilidad tras ser aceptada (viaje realizado)
export const SOLICITUD_ADMIN_RETENTION_MS = 24 * 60 * 60 * 1000; // 24 horas máximas de retención en Admin y Firestore

export function getSolicitudCreatedMs(sol: Partial<SolicitudTransporteFirestore>): number {
  const raw = sol.fechaSolicitud as any;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (raw && typeof raw.toMillis === 'function') {
    const ms = raw.toMillis();
    if (Number.isFinite(ms)) return ms;
  }
  if (raw && typeof raw.seconds === 'number' && Number.isFinite(raw.seconds)) {
    return raw.seconds * 1000;
  }
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  const updated = sol.actualizadoEn as any;
  if (typeof updated === 'number' && Number.isFinite(updated)) return updated;
  if (updated && typeof updated.toMillis === 'function') {
    const ms = updated.toMillis();
    if (Number.isFinite(ms)) return ms;
  }
  if (updated && typeof updated.seconds === 'number' && Number.isFinite(updated.seconds)) {
    return updated.seconds * 1000;
  }
  return Date.now();
}

export function isSolicitudOlderThan24h(
  sol: SolicitudTransporteFirestore,
  now: number = Date.now()
): boolean {
  const createdMs = getSolicitudCreatedMs(sol);
  return now - createdMs >= SOLICITUD_ADMIN_RETENTION_MS;
}

const purgedSolicitudIdsInSession = new Set<string>();

export async function purgeExpiredSolicitudes24h(
  list: SolicitudTransporteFirestore[],
  options?: { allowRemoteDelete?: boolean; now?: number }
): Promise<{ active: SolicitudTransporteFirestore[]; purgedCount: number }> {
  const now = options?.now ?? Date.now();
  const active: SolicitudTransporteFirestore[] = [];
  const expired: SolicitudTransporteFirestore[] = [];

  for (const sol of list) {
    if (isSolicitudOlderThan24h(sol, now)) {
      expired.push(sol);
    } else {
      active.push(sol);
    }
  }

  if (expired.length === 0) {
    return { active, purgedCount: 0 };
  }

  setCached('solicitudes', active);

  const expiredIds = expired.map((s) => s.id).filter(Boolean);
  if (expiredIds.length > 0) {
    try {
      solicitudesBroadcastChannel?.postMessage({
        type: 'DELETE_SOLICITUDES',
        solicitudIds: expiredIds,
      });
    } catch {}
    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(
          new CustomEvent('uppa-solicitudes-local-sync', {
            detail: { deletedIds: expiredIds },
          })
        );
      } catch {}
    }
  }

  if (options?.allowRemoteDelete) {
    const toDeleteRemote = expired
      .filter((s) => s.id && !s.id.startsWith('sol-') && !purgedSolicitudIdsInSession.has(s.id))
      .slice(0, 20);

    if (toDeleteRemote.length > 0) {
      try {
        await ensureFirebaseAuthSession();
      } catch {}

      await Promise.allSettled(
        toDeleteRemote.map(async (sol) => {
          purgedSolicitudIdsInSession.add(sol.id);
          try {
            await deleteDoc(doc(db, COL_SOLICITUDES, sol.id));
          } catch (err) {
            // Si falta permiso o ya fue borrado por otra sesión, no bloquear la limpieza visual
            purgedSolicitudIdsInSession.delete(sol.id);
            reportFirestorePermissionIssue(err, OperationType.DELETE, `${COL_SOLICITUDES}/${sol.id}`);
          }
        })
      );
    }
  }

  return { active, purgedCount: expired.length };
}

export function isSolicitudExpired(sol: SolicitudTransporteFirestore, now: number = Date.now()): boolean {
  if (sol.estado === 'expirada') return true;
  if (sol.estado !== 'pendiente') return false;
  const createdMs = typeof sol.fechaSolicitud === 'number'
    ? sol.fechaSolicitud
    : typeof sol.fechaSolicitud?.seconds === 'number'
    ? sol.fechaSolicitud.seconds * 1000
    : Date.now();
  const limit = sol.expiresAt || (createdMs + SOLICITUD_TIMEOUT_MS);
  return now >= limit;
}

export function getSolicitudRemainingSeconds(sol: SolicitudTransporteFirestore, now: number = Date.now()): number {
  if (sol.estado !== 'pendiente') return 0;
  const createdMs = typeof sol.fechaSolicitud === 'number'
    ? sol.fechaSolicitud
    : typeof sol.fechaSolicitud?.seconds === 'number'
    ? sol.fechaSolicitud.seconds * 1000
    : Date.now();
  const limit = sol.expiresAt || (createdMs + SOLICITUD_TIMEOUT_MS);
  const diffMs = limit - now;
  return Math.max(0, Math.floor(diffMs / 1000));
}

/**
 * Las solicitudes de pasajeros que expiran tras 12 minutos sin chofer asignado
 * permanecen en pantalla únicamente hasta 3 minutos luego de expiradas.
 * Al cumplirse los 3 minutos de expirada, desaparecen de la vista para mantener limpio el panel.
 */
export const SOLICITUD_EXPIRADA_MAX_VISIBILITY_MS = 3 * 60 * 1000; // 3 minutos

export function isSolicitudExpiradaOver3Min(sol: SolicitudTransporteFirestore, now: number = Date.now()): boolean {
  if (sol.estado === 'aceptado') return false;
  const createdMs = typeof sol.fechaSolicitud === 'number'
    ? sol.fechaSolicitud
    : typeof sol.fechaSolicitud?.seconds === 'number'
    ? sol.fechaSolicitud.seconds * 1000
    : Date.now();
  const limit = sol.expiresAt || (createdMs + SOLICITUD_TIMEOUT_MS);
  if (now < limit) return false;
  const expiredElapsed = now - limit;
  return expiredElapsed >= SOLICITUD_EXPIRADA_MAX_VISIBILITY_MS;
}

export function getSolicitudExpiradaRemainingSeconds(sol: SolicitudTransporteFirestore, now: number = Date.now()): number {
  const createdMs = typeof sol.fechaSolicitud === 'number'
    ? sol.fechaSolicitud
    : typeof sol.fechaSolicitud?.seconds === 'number'
    ? sol.fechaSolicitud.seconds * 1000
    : Date.now();
  const limit = sol.expiresAt || (createdMs + SOLICITUD_TIMEOUT_MS);
  if (now < limit) return 0;
  const expiredElapsed = now - limit;
  const remaining = Math.max(0, SOLICITUD_EXPIRADA_MAX_VISIBILITY_MS - expiredElapsed);
  return Math.ceil(remaining / 1000);
}

/**
 * Valida si una solicitud aceptada ya superó los 16 minutos de visibilidad en pantalla.
 * Al cumplirse los 16 minutos, debe desaparecer de la vista para dar lugar a nuevas peticiones.
 */
export function isSolicitudAceptadaExpired(sol: SolicitudTransporteFirestore, now: number = Date.now()): boolean {
  if (sol.estado !== 'aceptado' && sol.estado !== 'en_camino') return false;
  const acceptedMs = typeof sol.fechaAceptado === 'number'
    ? sol.fechaAceptado
    : typeof sol.actualizadoEn === 'number'
    ? sol.actualizadoEn
    : typeof sol.actualizadoEn?.seconds === 'number'
    ? sol.actualizadoEn.seconds * 1000
    : typeof sol.fechaSolicitud === 'number'
    ? sol.fechaSolicitud
    : typeof sol.fechaSolicitud?.seconds === 'number'
    ? sol.fechaSolicitud.seconds * 1000
    : now;
  return (now - acceptedMs) >= SOLICITUD_ACEPTADA_MAX_VISIBILITY_MS;
}

/**
 * Calcula los segundos restantes de exposición de los 16 minutos para solicitudes aceptadas.
 */
export function getSolicitudAceptadaRemainingSeconds(sol: SolicitudTransporteFirestore, now: number = Date.now()): number {
  if (sol.estado !== 'aceptado' && sol.estado !== 'en_camino') return 0;
  const acceptedMs = typeof sol.fechaAceptado === 'number'
    ? sol.fechaAceptado
    : typeof sol.actualizadoEn === 'number'
    ? sol.actualizadoEn
    : typeof sol.actualizadoEn?.seconds === 'number'
    ? sol.actualizadoEn.seconds * 1000
    : typeof sol.fechaSolicitud === 'number'
    ? sol.fechaSolicitud
    : typeof sol.fechaSolicitud?.seconds === 'number'
    ? sol.fechaSolicitud.seconds * 1000
    : now;
  const diffMs = (acceptedMs + SOLICITUD_ACEPTADA_MAX_VISIBILITY_MS) - now;
  return Math.max(0, Math.floor(diffMs / 1000));
}

// ---------------------------------------------------------------------------
// 5. PRESTADORES DE SERVICIO CON TIEMPO EXPIRADO:
// Se muestran en pantalla hasta 10 minutos con leyenda "Tiempo expirado".
// Cumplidos los 10 minutos deben dejar de aparecer en pantalla.
// ---------------------------------------------------------------------------
export const EXPIRED_DRIVER_MAX_VISIBILITY_MS = 10 * 60 * 1000; // 10 minutos

export function isDriverExpiredOver10Min(endsAt: number, now = Date.now()): boolean {
  if (endsAt > now) return false;
  return (now - endsAt) > EXPIRED_DRIVER_MAX_VISIBILITY_MS;
}

export function getDriverExpiredRemainingSeconds(endsAt: number, now = Date.now()): number {
  if (endsAt > now) return 0;
  const elapsed = now - endsAt;
  const remaining = Math.max(0, EXPIRED_DRIVER_MAX_VISIBILITY_MS - elapsed);
  return Math.ceil(remaining / 1000);
}

const MOCK_INITIAL_SOLICITUDES: SolicitudTransporteFirestore[] = [];


// In-Memory Cross-Tab Broadcast Channel para solicitudes de transporte
const solicitudesBroadcastChannel = typeof window !== 'undefined' && 'BroadcastChannel' in window
  ? new BroadcastChannel('uppa_solicitudes_transporte')
  : null;

export function subscribeToSolicitudesTransporte(
  callback: (solicitudes: SolicitudTransporteFirestore[]) => void,
  onError?: (error: any) => void
) {
  const initialSolicitudes = getCached<SolicitudTransporteFirestore[]>(
    'solicitudes',
    MOCK_INITIAL_SOLICITUDES
  ).filter((s) => !isSolicitudOlderThan24h(s));

  return subscribeShared<SolicitudTransporteFirestore[]>(
    'col_solicitudes',
    (emit, emitError) => {
      let currentSolicitudes: SolicitudTransporteFirestore[] = initialSolicitudes;

      const handleBroadcast = (event: MessageEvent) => {
        if (event.data?.type === 'NEW_SOLICITUD') {
          const sol = event.data.solicitud as SolicitudTransporteFirestore;
          if (sol && !isSolicitudOlderThan24h(sol)) {
            currentSolicitudes = [sol, ...currentSolicitudes.filter((s) => s.id !== sol.id && !isSolicitudOlderThan24h(s))];
            setCached('solicitudes', currentSolicitudes);
            emit(currentSolicitudes);
          }
        } else if (event.data?.type === 'UPDATE_SOLICITUD') {
          const { solicitudId, patch } = event.data;
          currentSolicitudes = currentSolicitudes
            .map((s) => (s.id === solicitudId ? { ...s, ...patch } : s))
            .filter((s) => !isSolicitudOlderThan24h(s));
          setCached('solicitudes', currentSolicitudes);
          emit(currentSolicitudes);
        } else if (event.data?.type === 'DELETE_SOLICITUDES') {
          const deletedSet = new Set<string>(event.data.solicitudIds || []);
          currentSolicitudes = currentSolicitudes.filter((s) => !deletedSet.has(s.id));
          setCached('solicitudes', currentSolicitudes);
          emit(currentSolicitudes);
        }
      };

      if (solicitudesBroadcastChannel) {
        solicitudesBroadcastChannel.addEventListener('message', handleBroadcast);
      }

      const handleLocalWindowSync = (event: Event) => {
        const custom = event as CustomEvent<{
          solicitud?: SolicitudTransporteFirestore;
          solicitudId?: string;
          patch?: Partial<SolicitudTransporteFirestore>;
          deletedIds?: string[];
        }>;
        if (custom.detail?.deletedIds && custom.detail.deletedIds.length > 0) {
          const deletedSet = new Set(custom.detail.deletedIds);
          currentSolicitudes = currentSolicitudes.filter((s) => !deletedSet.has(s.id));
          setCached('solicitudes', currentSolicitudes);
          emit(currentSolicitudes);
        } else if (custom.detail?.solicitud) {
          const incoming = custom.detail.solicitud;
          if (!isSolicitudOlderThan24h(incoming)) {
            currentSolicitudes = [incoming, ...currentSolicitudes.filter((s) => s.id !== incoming.id && !isSolicitudOlderThan24h(s))];
            setCached('solicitudes', currentSolicitudes);
            emit(currentSolicitudes);
          }
        } else if (custom.detail?.solicitudId && custom.detail.patch) {
          currentSolicitudes = currentSolicitudes
            .map((s) => (s.id === custom.detail.solicitudId ? { ...s, ...custom.detail.patch } : s))
            .filter((s) => !isSolicitudOlderThan24h(s));
          setCached('solicitudes', currentSolicitudes);
          emit(currentSolicitudes);
        }
      };
      if (typeof window !== 'undefined') {
        window.addEventListener('uppa-solicitudes-local-sync', handleLocalWindowSync);
      }

      const colRef = collection(db, COL_SOLICITUDES);
      const q = query(colRef, orderBy('fechaSolicitud', 'desc'));

      const unsubFirestore = subscribeWithAuthResync(
        () =>
          onSnapshot(
            q,
            (snapshot) => {
              notifyFirestoreSyncHealthy(COL_SOLICITUDES);
              const rawList: SolicitudTransporteFirestore[] = snapshot.docs.map((d) => ({
                id: d.id,
                ...(d.data() as Omit<SolicitudTransporteFirestore, 'id'>),
              }));
              const freshList = rawList.filter((s) => !isSolicitudOlderThan24h(s));
              currentSolicitudes = freshList;
              setCached('solicitudes', freshList);
              emit(freshList);
              if (freshList.length < rawList.length) {
                void purgeExpiredSolicitudes24h(rawList, { allowRemoteDelete: false });
              }
            },
            (err) => {
              console.warn('Firestore solicitudes onSnapshot error/offline fallback:', err);
              reportFirestorePermissionIssue(err, OperationType.LIST, COL_SOLICITUDES);
              emitError(err);
              emit(
                getCached<SolicitudTransporteFirestore[]>('solicitudes', currentSolicitudes).filter(
                  (s) => !isSolicitudOlderThan24h(s)
                )
              );
            }
          ),
        COL_SOLICITUDES
      );

      return () => {
        if (solicitudesBroadcastChannel) {
          solicitudesBroadcastChannel.removeEventListener('message', handleBroadcast);
        }
        if (typeof window !== 'undefined') {
          window.removeEventListener('uppa-solicitudes-local-sync', handleLocalWindowSync);
        }
        unsubFirestore();
      };
    },
    callback,
    onError,
    initialSolicitudes
  );
}

export async function crearSolicitudTransporte(data: {
  pasajeroId: string;
  nombrePasajero: string;
  pasajeroDni?: string;
  telefonoPasajero?: string;
  pasajeroSosTelefono?: string;
  origen: string;
  destino: string;
  origenCoords?: { lat: number; lng: number };
  destinoCoords?: { lat: number; lng: number };
  tipoVehiculoRequerido: 'moto' | 'auto';
  precioEstimado?: number;
  distanciaKm?: number;
  viajeCompartido?: boolean;
  viajeCompartidoFecha?: string;
  viajeCompartidoHora?: string;
  matchedViajeProgramadoId?: string | null;
  matchedViajeProgramadoScore?: number | null;
  esEntreViajantes?: boolean;
  viajeLaboral?: boolean;
  empresaDestino?: string | null;
  viajanteId?: string | null;
  viajanteNombre?: string | null;
  viajanteDni?: string | null;
  viajanteTelefono?: string | null;
  viajanteSosTelefono?: string | null;
  viajanteOrigen?: string | null;
  viajanteDestino?: string | null;
  viajanteCoords?: { lat: number; lng: number } | null;
  viajeProgramadoId?: string | null;
  ordenRecogidaSugerido?: 'pasajero_primero' | 'viajante_primero' | null;
  razonOrdenRecogida?: string | null;
  ahorroEstimadoKm?: number | null;
}): Promise<SolicitudTransporteFirestore> {
  const localId = `sol-${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const now = Date.now();
  const expiresAt = now + SOLICITUD_TIMEOUT_MS; // 12 minutos
  const cleanPasajeroDni = normalizeDni(data.pasajeroDni);
  const cleanPasajeroSos = normalizeSosPhone(data.pasajeroSosTelefono);
  const cleanViajanteDni = normalizeDni(data.viajanteDni);
  const cleanViajanteSos = normalizeSosPhone(data.viajanteSosTelefono);

  const allowViajeCompartido =
    data.tipoVehiculoRequerido === 'auto' && Boolean(data.viajeCompartido);
  const isPreLinkedViajante = allowViajeCompartido && Boolean(data.viajanteId);
  const cleanEmpresaDestino = (data.empresaDestino || '').trim() || null;

  const nuevaSolicitud: SolicitudTransporteFirestore = {
    id: localId,
    pasajeroId: data.pasajeroId,
    nombrePasajero: data.nombrePasajero,
    ...(cleanPasajeroDni ? { pasajeroDni: cleanPasajeroDni } : {}),
    telefonoPasajero: data.telefonoPasajero || '',
    pasajeroSosTelefono: cleanPasajeroSos || null,
    origen: data.origen,
    destino: data.destino,
    origenCoords: data.origenCoords || { lat: -34.2096, lng: -58.9426 },
    destinoCoords: data.destinoCoords || { lat: -34.1914, lng: -58.9447 },
    estado: 'pendiente',
    tipoVehiculoRequerido: data.tipoVehiculoRequerido,
    choferId: null,
    choferNombre: null,
    choferDni: null,
    choferTelefono: null,
    fechaSolicitud: now,
    expiresAt,
    precioEstimado: data.precioEstimado || (data.tipoVehiculoRequerido === 'moto' ? 2200 : 3800),
    distanciaKm: data.distanciaKm || 4.5,
    viajeCompartido: allowViajeCompartido,
    viajeCompartidoFecha: data.viajeCompartidoFecha || '',
    viajeCompartidoHora: data.viajeCompartidoHora || '',
    esEntreViajantes: allowViajeCompartido && Boolean(data.esEntreViajantes),
    viajeLaboral: Boolean(data.viajeLaboral || cleanEmpresaDestino),
    empresaDestino: cleanEmpresaDestino,
    viajanteId: isPreLinkedViajante ? data.viajanteId || null : null,
    viajanteNombre: isPreLinkedViajante ? data.viajanteNombre || null : null,
    viajanteDni: isPreLinkedViajante ? cleanViajanteDni || null : null,
    viajanteTelefono: isPreLinkedViajante ? data.viajanteTelefono || '' : null,
    viajanteSosTelefono: isPreLinkedViajante ? cleanViajanteSos || null : null,
    viajanteOrigen: isPreLinkedViajante ? data.viajanteOrigen || null : null,
    viajanteDestino: isPreLinkedViajante ? data.viajanteDestino || null : null,
    viajanteCoords: isPreLinkedViajante ? data.viajanteCoords || null : null,
    viajanteLinkedAt: isPreLinkedViajante ? now : null,
    viajeProgramadoId: isPreLinkedViajante ? data.viajeProgramadoId || null : null,
    ordenRecogidaSugerido: isPreLinkedViajante ? data.ordenRecogidaSugerido || null : null,
    razonOrdenRecogida: isPreLinkedViajante ? data.razonOrdenRecogida || null : null,
    ahorroEstimadoKm: isPreLinkedViajante ? data.ahorroEstimadoKm ?? null : null,
    viajanteSubioVehiculo: false,
    viajanteSubioVehiculoEn: null,
    matchedViajeProgramadoId: allowViajeCompartido ? data.matchedViajeProgramadoId || null : null,
    matchedViajeProgramadoScore:
      allowViajeCompartido && typeof data.matchedViajeProgramadoScore === 'number'
        ? data.matchedViajeProgramadoScore
        : null,
  };

  // 1. Guardar de inmediato en caché local
  try {
    const cached = getCached<SolicitudTransporteFirestore[]>('solicitudes', MOCK_INITIAL_SOLICITUDES);
    setCached('solicitudes', [nuevaSolicitud, ...cached.filter((s) => s.id !== localId)]);
  } catch {}

  // 2. Broadcast a otras pestañas y misma ventana
  try {
    solicitudesBroadcastChannel?.postMessage({
      type: 'NEW_SOLICITUD',
      solicitud: nuevaSolicitud,
    });
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('uppa-solicitudes-local-sync', {
          detail: { solicitud: nuevaSolicitud },
        })
      );
    } catch {}
  }

  // 3. Notificación push interna
  try {
    const waitingForViajante = allowViajeCompartido && !isPreLinkedViajante;
    triggerInAppPushNotification(
      allowViajeCompartido
        ? waitingForViajante
          ? `🤝 Buscando Viajante · Viaje Compartido (Auto)`
          : `🤝 Nuevo Viaje Compartido (${data.tipoVehiculoRequerido === 'moto' ? 'Moto' : 'Auto'})`
        : `🚕 Nueva solicitud de transporte (${data.tipoVehiculoRequerido === 'moto' ? 'Moto' : 'Auto'})`,
      waitingForViajante
        ? `${data.nombrePasajero} busca Viajante: ${data.origen} ➔ ${data.destino} (⏱️ 12 min · Podés anular y pedir Auto Taxi directo)`
        : `${data.nombrePasajero} necesita viaje: ${data.origen} ➔ ${data.destino}${
            allowViajeCompartido ? ' · Disponible para Viajantes' : ''
          } (⏱️ Temporizador de 12 min)`,
      'transporte',
      { solicitudId: localId, viajeCompartido: Boolean(allowViajeCompartido) }
    );
  } catch {}

  // 4. Escribir en Firestore
  try {
    const authUid = await ensureFirebaseAuthSession();
    const docRef = doc(db, COL_SOLICITUDES, localId);
    await setDoc(docRef, {
      ...nuevaSolicitud,
      authUid: authUid || null,
      fechaSolicitud: serverTimestamp(),
      expiresAt,
    });
    notifyFirestoreSyncHealthy(`${COL_SOLICITUDES}/${localId}`);
  } catch (error) {
    console.warn('Firestore crearSolicitudTransporte notice (resilient write active):', error);
    reportFirestorePermissionIssue(error, OperationType.CREATE, `${COL_SOLICITUDES}/${localId}`);
  }

  return nuevaSolicitud;
}

export function generarCodigoSeguridadViaje(): string {
  // Genera un código alfanumérico limpio de 4 caracteres (ej: "7K4M", "A9W2", "B3Z8")
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let result = '';
  for (let i = 0; i < 4; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export async function aceptarSolicitudTransporte(
  solicitudId: string,
  choferId: string,
  choferNombre: string,
  choferTelefono: string,
  choferCoords?: { lat: number; lng: number } | null,
  choferDni?: string | null,
  choferSosTelefono?: string | null
): Promise<SolicitudTransporteFirestore | null> {
  const cached = getCached<SolicitudTransporteFirestore[]>('solicitudes', MOCK_INITIAL_SOLICITUDES);
  let existing = cached.find((s) => s.id === solicitudId);

  // Verificar estado real en Firestore para evitar que dos choferes acepten el mismo viaje
  try {
    const docRef = doc(db, COL_SOLICITUDES, solicitudId);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const serverData = { id: snap.id, ...(snap.data() as Omit<SolicitudTransporteFirestore, 'id'>) };
      existing = serverData;
    }
  } catch {
    // offline fallback usa caché local
  }

  if (existing && isSolicitudExpired(existing)) {
    throw new Error('Esta solicitud ha expirado tras 12 minutos sin chofer asignado. El pasajero debe emitir una nueva solicitud.');
  }
  if (existing && existing.estado !== 'pendiente') {
    if (existing.choferId && existing.choferId !== choferId) {
      throw new Error('Esta solicitud ya fue aceptada por otro prestador de servicio.');
    }
    if (existing.estado === 'anulado' || existing.estado === 'cancelado' || existing.estado === 'completado') {
      throw new Error(`Esta solicitud ya se encuentra ${existing.estado}.`);
    }
  }

  // Verificar que el prestador no tenga otro viaje activo en curso (solo puede hacer un viaje a la vez hasta finalizar)
  const normChoferName = (choferNombre || '').trim().toLowerCase();
  const anotherActiveRide = cached.find((s) => {
    if (s.id === solicitudId) return false;
    if (s.estado !== 'aceptado' && s.estado !== 'en_camino') return false;
    const matchId = Boolean(choferId && s.choferId === choferId);
    const matchName = Boolean(normChoferName && s.choferNombre?.trim().toLowerCase() === normChoferName);
    return matchId || matchName;
  });
  if (anotherActiveRide) {
    throw new Error('Ya tenés un viaje activo en curso. Finalizalo con "FINALIZAR Y PASAR A DISPONIBLE" antes de aceptar otro.');
  }

  let resolvedChoferDni = normalizeDni(choferDni);
  if (!resolvedChoferDni) {
    try {
      const habs = getCached<HabilitacionChofer[]>('habilitaciones', MOCK_INITIAL_HABILITACIONES);
      const cleanPhoneSuffix = (choferTelefono || '').replace(/\D/g, '').slice(-8);
      const matchingHab = habs.find((h) => {
        if (!h.dni) return false;
        if (choferId && h.driverId === choferId) return true;
        if (normChoferName && h.driverName?.trim().toLowerCase() === normChoferName) return true;
        const hPhoneSuffix = (h.whatsapp || '').replace(/\D/g, '').slice(-8);
        return Boolean(cleanPhoneSuffix.length >= 8 && hPhoneSuffix === cleanPhoneSuffix);
      });
      if (matchingHab?.dni) {
        resolvedChoferDni = normalizeDni(matchingHab.dni);
      }
    } catch {}
  }

  const now = Date.now();
  // Se genera automáticamente un código alfanumérico que solo verá el pasajero solicitante
  const codigoSeguridad = existing?.codigoSeguridad || generarCodigoSeguridadViaje();

  let sharedPickupPatch: Partial<SolicitudTransporteFirestore> = {};
  if (existing?.viajanteId && existing?.viajanteNombre) {
    const analysis = analyzeOptimalPickupOrder({
      pasajeroNombre: existing.nombrePasajero,
      pasajeroOrigen: existing.origen,
      pasajeroCoords: existing.origenCoords,
      viajanteNombre: existing.viajanteNombre,
      viajanteOrigen: existing.viajanteOrigen || existing.origen,
      viajanteCoords: existing.viajanteCoords,
      destino: existing.destino,
      destinoCoords: existing.destinoCoords,
      driverCoords: choferCoords || null,
    });
    sharedPickupPatch = {
      ordenRecogidaSugerido: analysis.ordenSugerido,
      razonOrdenRecogida: analysis.razon,
      ahorroEstimadoKm: analysis.ahorroEstimadoKm,
    };
  }

  let resolvedChoferSos = normalizeSosPhone(choferSosTelefono);
  if (!resolvedChoferSos) {
    try {
      const habs = getCached<HabilitacionChofer[]>('habilitaciones', MOCK_INITIAL_HABILITACIONES);
      const cleanPhoneSuffix = (choferTelefono || '').replace(/\D/g, '').slice(-8);
      const matchingSosHab = habs.find((h) => {
        if (!normalizeSosPhone(h.sosTelefono)) return false;
        if (choferId && h.driverId === choferId) return true;
        if (normChoferName && h.driverName?.trim().toLowerCase() === normChoferName) return true;
        const hPhoneSuffix = (h.whatsapp || '').replace(/\D/g, '').slice(-8);
        return Boolean(cleanPhoneSuffix.length >= 8 && hPhoneSuffix === cleanPhoneSuffix);
      });
      if (matchingSosHab?.sosTelefono) {
        resolvedChoferSos = normalizeSosPhone(matchingSosHab.sosTelefono);
      }
    } catch {}
  }

  const patch = {
    estado: 'aceptado' as const,
    choferId,
    choferNombre,
    choferDni: resolvedChoferDni || null,
    choferTelefono,
    ...(resolvedChoferSos ? { choferSosTelefono: resolvedChoferSos } : {}),
    fechaAceptado: now,
    codigoSeguridad,
    codigoValidado: false,
    intentosFallidosCodigo: 0,
    ...sharedPickupPatch,
  };

  const updatedList = cached.map((s) => (s.id === solicitudId ? { ...s, ...patch } : s));
  try {
    setCached('solicitudes', updatedList);
  } catch {}

  try {
    solicitudesBroadcastChannel?.postMessage({
      type: 'UPDATE_SOLICITUD',
      solicitudId,
      patch,
    });
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('uppa-solicitudes-local-sync', {
          detail: { solicitudId, patch },
        })
      );
    } catch {}
  }

  // SEGURIDAD: NO incluir el código de abordaje en el push global (el pasajero lo ve exclusivamente en su tarjeta privada)
  triggerInAppPushNotification(
    '✅ ¡Viaje Aceptado!',
    `${choferNombre} aceptó el viaje y va en camino con GPS. El pasajero ya tiene su código de abordaje en pantalla.`,
    'transporte',
    { solicitudId, choferId }
  );

  // Cuando un prestador acepta un servicio, pasa automáticamente a estado OCUPADO en caché y Firestore
  if (choferId) setDriverDisponibilidad(choferId, 'ocupado');
  if (choferNombre) setDriverDisponibilidad(choferNombre, 'ocupado');
  if (choferTelefono) setDriverDisponibilidad(choferTelefono, 'ocupado');
  syncDriverDisponibilidadToFirestore([choferId, choferNombre, choferTelefono], 'ocupado').catch(() => {});

  try {
    await ensureFirebaseAuthSession();
    const docRef = doc(db, COL_SOLICITUDES, solicitudId);
    await updateDoc(docRef, {
      ...patch,
      actualizadoEn: serverTimestamp(),
    });
    notifyFirestoreSyncHealthy(`${COL_SOLICITUDES}/${solicitudId}`);
  } catch (error) {
    console.warn('Firestore aceptarSolicitud notice (resilient mode active):', error);
    reportFirestorePermissionIssue(error, OperationType.UPDATE, `${COL_SOLICITUDES}/${solicitudId}`);
  }

  return existing ? { ...existing, ...patch } : null;
}

/**
 * Registra que el prestador presionó el botón de GPS para dirigirse al pasajero,
 * cumpliendo el Paso 5 ("Viaje iniciado") de la barra de progreso inteligente.
 */
export async function activarGpsHaciaPasajero(solicitudId: string): Promise<void> {
  if (!solicitudId) return;
  const now = Date.now();
  const cached = getCached<SolicitudTransporteFirestore[]>('solicitudes', MOCK_INITIAL_SOLICITUDES);
  const existing = cached.find((s) => s.id === solicitudId);
  if (existing && !existing.codigoValidado) {
    return;
  }
  const patch: Partial<SolicitudTransporteFirestore> = {
    gpsActivadoChofer: true,
    gpsActivadoEn: now,
  };

  setCached(
    'solicitudes',
    cached.map((s) => (s.id === solicitudId ? { ...s, ...patch } : s))
  );

  try {
    solicitudesBroadcastChannel?.postMessage({
      type: 'UPDATE_SOLICITUD',
      solicitudId,
      patch,
    });
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('uppa-solicitudes-local-sync', {
          detail: { solicitudId, patch },
        })
      );
    } catch {}
  }

  try {
    await ensureFirebaseAuthSession();
    const docRef = doc(db, COL_SOLICITUDES, solicitudId);
    await updateDoc(docRef, {
      ...patch,
      actualizadoEn: serverTimestamp(),
    });
    notifyFirestoreSyncHealthy(`${COL_SOLICITUDES}/${solicitudId}`);
  } catch (err) {
    console.warn('Firestore activarGpsHaciaPasajero notice (resilient mode):', err);
    reportFirestorePermissionIssue(err, OperationType.UPDATE, `${COL_SOLICITUDES}/${solicitudId}`);
  }
}

/**
 * Actualiza en tiempo real las coordenadas GPS del pasajero sobre su solicitud activa
 * para que el prestador asignado y la vista de mapa tengan su ubicación exacta cada 3 segundos.
 */
export async function actualizarUbicacionPasajeroSolicitud(
  solicitudId: string,
  coords: { lat: number; lng: number }
): Promise<void> {
  if (!solicitudId || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) return;
  const now = Date.now();
  const cached = getCached<SolicitudTransporteFirestore[]>('solicitudes', MOCK_INITIAL_SOLICITUDES);
  const existing = cached.find((s) => s.id === solicitudId);
  if (
    existing &&
    existing.estado !== 'pendiente' &&
    existing.estado !== 'aceptado' &&
    existing.estado !== 'en_camino'
  ) {
    return;
  }

  const patch: Partial<SolicitudTransporteFirestore> = {
    origenCoords: { lat: coords.lat, lng: coords.lng },
    origenCoordsUpdatedAt: now,
  };

  setCached(
    'solicitudes',
    cached.map((s) => (s.id === solicitudId ? { ...s, ...patch } : s))
  );

  try {
    solicitudesBroadcastChannel?.postMessage({
      type: 'UPDATE_SOLICITUD',
      solicitudId,
      patch,
    });
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('uppa-solicitudes-local-sync', {
          detail: { solicitudId, patch },
        })
      );
    } catch {}
  }

  try {
    await ensureFirebaseAuthSession();
    const docRef = doc(db, COL_SOLICITUDES, solicitudId);
    await updateDoc(docRef, {
      ...patch,
      actualizadoEn: serverTimestamp(),
    });
    notifyFirestoreSyncHealthy(`${COL_SOLICITUDES}/${solicitudId}`);
  } catch {
    // Silent resilient mode during 3s background GPS ticks
  }
}

/**
 * Registra al instante que el pasajero envió el código al prestador (por WhatsApp o en la app),
 * notificando al prestador sin esperar demoras de red.
 */
export async function enviarCodigoSeguridadAlChofer(
  solicitudId: string,
  senderName?: string
): Promise<void> {
  if (!solicitudId) return;
  const now = Date.now();
  const cached = getCached<SolicitudTransporteFirestore[]>('solicitudes', MOCK_INITIAL_SOLICITUDES);
  const existing = cached.find((s) => s.id === solicitudId);
  const cleanSender = senderName?.trim() || null;
  const patch: Partial<SolicitudTransporteFirestore> = {
    codigoEnviadoPasajero: true,
    ...(cleanSender ? { codigoEnviadoPor: cleanSender } : {}),
    codigoEnviadoEn: now,
    actualizadoEn: now,
  };

  setCached(
    'solicitudes',
    cached.map((s) => (s.id === solicitudId ? { ...s, ...patch } : s))
  );

  try {
    solicitudesBroadcastChannel?.postMessage({
      type: 'UPDATE_SOLICITUD',
      solicitudId,
      patch,
    });
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('uppa-solicitudes-local-sync', {
          detail: { solicitudId, patch },
        })
      );
    } catch {}
  }

  const senderLabel = cleanSender || existing?.nombrePasajero || 'El usuario';
  triggerInAppPushNotification(
    existing?.viajeCompartido ? '🔐 Código Enviado por Viajante' : '🔐 Código Enviado por el Pasajero',
    `${senderLabel} envió su código de viaje. Validalo para continuar con el proceso del viaje al instante.`,
    'transporte',
    { solicitudId, choferId: existing?.choferId }
  );

  void (async () => {
    try {
      await ensureFirebaseAuthSession();
      const docRef = doc(db, COL_SOLICITUDES, solicitudId);
      await updateDoc(docRef, {
        ...patch,
        actualizadoEn: serverTimestamp(),
      });
      notifyFirestoreSyncHealthy(`${COL_SOLICITUDES}/${solicitudId}`);
    } catch (err) {
      reportFirestorePermissionIssue(err, OperationType.UPDATE, `${COL_SOLICITUDES}/${solicitudId}`);
    }
  })();
}

/**
 * Valida el código alfanumérico provisto por el pasajero al subir al vehículo.
 * Optimizado para respuesta instantánea: valida contra caché local si está disponible,
 * activa GPS hacia el pasajero automáticamente y sincroniza Firestore sin bloquear el arranque del viaje.
 */
export async function validarCodigoSeguridadViaje(
  solicitudId: string,
  codigoIngresado: string,
  choferId?: string
): Promise<{
  success: boolean;
  error?: string;
  anular?: boolean;
  codigoValidado?: boolean;
  patch?: Partial<SolicitudTransporteFirestore>;
}> {
  const cached = getCached<SolicitudTransporteFirestore[]>('solicitudes', MOCK_INITIAL_SOLICITUDES);
  let sol = cached.find((s) => s.id === solicitudId);

  // Solo consultar Firestore si no tenemos la solicitud o su código en caché local
  if (!sol || !sol.codigoSeguridad) {
    try {
      const docRef = doc(db, COL_SOLICITUDES, solicitudId);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        sol = { id: snap.id, ...(snap.data() as Omit<SolicitudTransporteFirestore, 'id'>) };
      }
    } catch {}
  }

  if (!sol) {
    return { success: false, error: 'Solicitud no encontrada.' };
  }
  if (choferId && sol.choferId && sol.choferId !== choferId) {
    return { success: false, error: 'Solo el prestador asignado a este viaje puede validar el código.' };
  }
  if (sol.estado === 'anulado' || sol.estado === 'cancelado' || sol.estado === 'completado') {
    return { success: false, error: `El viaje ya se encuentra ${sol.estado}.` };
  }

  const expectedCode = (sol.codigoSeguridad || '').trim().toUpperCase();
  const enteredCode = (codigoIngresado || '').trim().toUpperCase();

  if (expectedCode && enteredCode === expectedCode) {
    // Código correcto -> Habilitar viaje en curso y GPS de recogida al instante
    const now = Date.now();
    const patch: Partial<SolicitudTransporteFirestore> = {
      estado: 'en_camino' as const,
      codigoValidado: true,
      codigoValidadoEn: now,
      gpsActivadoChofer: true,
      gpsActivadoEn: now,
      actualizadoEn: now,
    };

    setCached(
      'solicitudes',
      cached.map((s) => (s.id === solicitudId ? { ...s, ...patch } : s))
    );

    try {
      solicitudesBroadcastChannel?.postMessage({
        type: 'UPDATE_SOLICITUD',
        solicitudId,
        patch,
      });
    } catch {}

    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(
          new CustomEvent('uppa-solicitudes-local-sync', {
            detail: { solicitudId, patch },
          })
        );
      } catch {}
    }

    triggerInAppPushNotification(
      '🚀 ¡Código Validado · Viaje Iniciado!',
      `Código correcto. El viaje hacia ${sol.destino} comenzó al instante.`,
      'transporte',
      { solicitudId, choferId: sol.choferId }
    );

    void (async () => {
      try {
        await ensureFirebaseAuthSession();
        const docRef = doc(db, COL_SOLICITUDES, solicitudId);
        await updateDoc(docRef, {
          ...patch,
          actualizadoEn: serverTimestamp(),
        });
        notifyFirestoreSyncHealthy(`${COL_SOLICITUDES}/${solicitudId}`);
      } catch (err) {
        console.warn('Firestore validarCodigoSeguridadViaje:', err);
        reportFirestorePermissionIssue(err, OperationType.UPDATE, `${COL_SOLICITUDES}/${solicitudId}`);
      }
    })();

    return { success: true, codigoValidado: true, patch };
  }

  // Código incorrecto -> incrementar intentos en caché y Firestore, o anular
  const intentos = (sol.intentosFallidosCodigo || 0) + 1;
  if (intentos >= 3) {
    await anularViajePorCodigo(solicitudId, 'Código de seguridad incorrecto ingresado 3 veces.');
    return {
      success: false,
      anular: true,
      error: 'Código incorrecto. Se superó el límite de intentos (3) y el viaje ha quedado anulado.',
    };
  }

  const patch = {
    intentosFallidosCodigo: intentos,
  };
  setCached(
    'solicitudes',
    cached.map((s) => (s.id === solicitudId ? { ...s, ...patch } : s))
  );

  try {
    solicitudesBroadcastChannel?.postMessage({
      type: 'UPDATE_SOLICITUD',
      solicitudId,
      patch,
    });
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('uppa-solicitudes-local-sync', {
          detail: { solicitudId, patch },
        })
      );
    } catch {}
  }

  void (async () => {
    try {
      await ensureFirebaseAuthSession();
      const docRef = doc(db, COL_SOLICITUDES, solicitudId);
      await updateDoc(docRef, {
        intentosFallidosCodigo: intentos,
        actualizadoEn: serverTimestamp(),
      });
    } catch (err) {
      reportFirestorePermissionIssue(err, OperationType.UPDATE, `${COL_SOLICITUDES}/${solicitudId}`);
    }
  })();

  return {
    success: false,
    error: `Código incorrecto (intento ${intentos}/3). Verificá el código provisto por el pasajero.`,
  };
}

/**
 * Anula un viaje debido a código incorrecto o decisión de las partes.
 * El chofer vuelve automáticamente a estado DESOCUPADO.
 */
export async function anularViajePorCodigo(
  solicitudId: string,
  motivo: string = 'Código de seguridad incorrecto'
): Promise<void> {
  const cached = getCached<SolicitudTransporteFirestore[]>('solicitudes', MOCK_INITIAL_SOLICITUDES);
  const sol = cached.find((s) => s.id === solicitudId);
  const now = Date.now();

  const patch = {
    estado: 'anulado' as const,
    motivoAnulacion: motivo,
    fechaAnulado: now,
    actualizadoEn: now,
  };

  setCached(
    'solicitudes',
    cached.map((s) => (s.id === solicitudId ? { ...s, ...patch } : s))
  );

  try {
    solicitudesBroadcastChannel?.postMessage({
      type: 'UPDATE_SOLICITUD',
      solicitudId,
      patch,
    });
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('uppa-solicitudes-local-sync', {
          detail: { solicitudId, patch },
        })
      );
    } catch {}
  }

  // Liberar al chofer para que vuelva a figurar DESOCUPADO en toda la red
  const freeKeys = [sol?.choferId, sol?.choferNombre, sol?.choferTelefono].filter(Boolean) as string[];
  freeKeys.forEach((k) => setDriverDisponibilidad(k, 'desocupado'));
  syncDriverDisponibilidadToFirestore(freeKeys, 'desocupado').catch(() => {});

  triggerInAppPushNotification(
    '❌ Viaje Anulado',
    `El viaje ha quedado anulado: ${motivo}.`,
    'transporte',
    { solicitudId }
  );

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('uppa-viaje-anulado', {
          detail: { solicitudId, choferId: sol?.choferId, motivo },
        })
      );
    } catch {}
  }

  try {
    await ensureFirebaseAuthSession();
    const docRef = doc(db, COL_SOLICITUDES, solicitudId);
    await updateDoc(docRef, {
      ...patch,
      actualizadoEn: serverTimestamp(),
    });
    notifyFirestoreSyncHealthy(`${COL_SOLICITUDES}/${solicitudId}`);
  } catch (err) {
    console.warn('Firestore anularViajePorCodigo notice:', err);
    reportFirestorePermissionIssue(err, OperationType.UPDATE, `${COL_SOLICITUDES}/${solicitudId}`);
  }
}

// ---------------------------------------------------------------------------
// GESTIÓN DE DISPONIBILIDAD DE PRESTADORES (DISPONIBLE / OCUPADO / EN PAUSA)
// ---------------------------------------------------------------------------
export type DriverDisponibilidadEstado = 'desocupado' | 'ocupado' | 'en_pausa';

const disponibilidadBroadcastChannel = typeof window !== 'undefined' && 'BroadcastChannel' in window
  ? new BroadcastChannel('uppa_driver_disponibilidad')
  : null;

const disponibilidadListeners = new Set<(map: Record<string, DriverDisponibilidadEstado>) => void>();
const localDisponibilidadLockUntil = new Map<string, number>();

function markLocalDisponibilidadLock(keys: string[], durationMs = 4500) {
  const until = Date.now() + durationMs;
  keys.forEach((k) => {
    if (!k) return;
    localDisponibilidadLockUntil.set(k, until);
    localDisponibilidadLockUntil.set(k.trim().toLowerCase(), until);
  });
}

function isLocalDisponibilidadLocked(keys: (string | undefined)[]): boolean {
  const now = Date.now();
  for (const k of keys) {
    if (!k) continue;
    const until =
      localDisponibilidadLockUntil.get(k) ||
      localDisponibilidadLockUntil.get(k.trim().toLowerCase()) ||
      0;
    if (until > now) return true;
  }
  return false;
}

export function getDriversDisponibilidadMap(): Record<string, DriverDisponibilidadEstado> {
  return getCached<Record<string, DriverDisponibilidadEstado>>('driver_disponibilidad', {});
}

export function getDriverDisponibilidad(key: string): DriverDisponibilidadEstado {
  if (!key) return 'desocupado';
  const map = getDriversDisponibilidadMap();
  const normalizedKey = key.trim().toLowerCase();
  return map[normalizedKey] || map[key] || 'desocupado';
}

export function setDriverDisponibilidad(key: string, estado: DriverDisponibilidadEstado): void {
  if (!key) return;
  const current = getDriversDisponibilidadMap();
  const normalizedKey = key.trim().toLowerCase();
  const updated: Record<string, DriverDisponibilidadEstado> = {
    ...current,
    [key]: estado,
    [normalizedKey]: estado,
  };
  markLocalDisponibilidadLock([key]);
  setCached('driver_disponibilidad', updated);

  disponibilidadListeners.forEach((cb) => {
    try {
      cb(updated);
    } catch {}
  });

  try {
    disponibilidadBroadcastChannel?.postMessage({
      type: 'DISPONIBILIDAD_UPDATE',
      map: updated,
    });
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('uppa_disponibilidad_change', { detail: updated }));
    } catch {}
  }
}

function syncDisponibilidadMapFromHabilitaciones(list: HabilitacionChofer[]): void {
  const current = getDriversDisponibilidadMap();
  const next: Record<string, DriverDisponibilidadEstado> = { ...current };
  let changed = false;

  list.forEach((h) => {
    if (h.estado !== 'activo') return;
    const remoteState: DriverDisponibilidadEstado =
      h.isOnline === false || h.disponibilidad === 'en_pausa'
        ? 'en_pausa'
        : h.disponibilidad === 'ocupado'
        ? 'ocupado'
        : 'desocupado';

    const keys = [h.id, h.driverId, h.driverName, h.whatsapp].filter(Boolean) as string[];
    if (isLocalDisponibilidadLocked(keys)) return;

    keys.forEach((k) => {
      const norm = k.trim().toLowerCase();
      if (next[k] !== remoteState || next[norm] !== remoteState) {
        next[k] = remoteState;
        next[norm] = remoteState;
        changed = true;
      }
    });
  });

  if (changed) {
    setCached('driver_disponibilidad', next);
    disponibilidadListeners.forEach((cb) => {
      try {
        cb(next);
      } catch {}
    });
    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent('uppa_disponibilidad_change', { detail: next }));
      } catch {}
    }
  }
}

/**
 * Sincroniza la disponibilidad (desocupado / ocupado / en_pausa) tanto en caché/BroadcastChannel
 * como en las fichas activas de Firestore (habilitaciones) para que Mapa, Taxis & Motos
 * y todos los usuarios vean el mismo estado en tiempo real.
 */
export async function syncDriverDisponibilidadToFirestore(
  identifiers: (string | undefined | null)[],
  estado: DriverDisponibilidadEstado
): Promise<void> {
  const cleanIds = Array.from(
    new Set(
      identifiers
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .map((v) => v.trim())
    )
  );
  const normSet = new Set(cleanIds.map((v) => v.toLowerCase()));
  const phoneDigitsSet = new Set(
    cleanIds
      .map((v) => v.replace(/\D/g, ''))
      .filter((d) => d.length >= 6)
      .map((d) => d.slice(-8))
  );

  const currentHabs = obtenerHabilitacionesActuales();
  const matchingHabs = currentHabs.filter((h) => {
    if (h.estado !== 'activo') return false;
    const hId = (h.id || '').trim();
    const hDriverId = (h.driverId || '').trim();
    const hName = (h.driverName || '').trim().toLowerCase();
    const hPhoneDigits = (h.whatsapp || '').replace(/\D/g, '');
    const hPhoneSuffix = hPhoneDigits.length >= 6 ? hPhoneDigits.slice(-8) : '';

    return (
      (hId && (cleanIds.includes(hId) || normSet.has(hId.toLowerCase()))) ||
      (hDriverId && (cleanIds.includes(hDriverId) || normSet.has(hDriverId.toLowerCase()))) ||
      (hName && normSet.has(hName)) ||
      (hPhoneSuffix && phoneDigitsSet.has(hPhoneSuffix))
    );
  });

  const allKeys = Array.from(
    new Set([
      ...cleanIds,
      ...matchingHabs.flatMap((m) => [m.id, m.driverId, m.driverName, m.whatsapp].filter(Boolean)),
    ])
  ) as string[];

  markLocalDisponibilidadLock(allKeys);
  allKeys.forEach((k) => setDriverDisponibilidad(k, estado));

  const now = Date.now();
  const isOnline = estado !== 'en_pausa';

  if (matchingHabs.length > 0) {
    const updatedHabs = currentHabs.map((h) =>
      matchingHabs.some((m) => m.id === h.id)
        ? { ...h, disponibilidad: estado, isOnline, disponibilidadUpdatedAt: now }
        : h
    );
    setCached('habilitaciones', updatedHabs);
    notifyHabilitacionesListeners(updatedHabs);

    try {
      await ensureFirebaseAuthSession();
      for (const m of matchingHabs) {
        try {
          const docRef = doc(db, COL_HABILITACIONES, m.id);
          await updateDoc(docRef, {
            disponibilidad: estado,
            isOnline,
            disponibilidadUpdatedAt: now,
          });
          notifyFirestoreSyncHealthy(`${COL_HABILITACIONES}/${m.id}`);
        } catch (err) {
          console.warn('Firestore syncDriverDisponibilidadToFirestore resilient mode:', err);
          reportFirestorePermissionIssue(err, OperationType.UPDATE, `${COL_HABILITACIONES}/${m.id}`);
        }
      }
    } catch (err) {
      console.warn('syncDriverDisponibilidadToFirestore auth/update notice:', err);
    }
  }
}

if (disponibilidadBroadcastChannel) {
  disponibilidadBroadcastChannel.onmessage = (event) => {
    if (event.data?.type === 'DISPONIBILIDAD_UPDATE' && event.data.map) {
      setCached('driver_disponibilidad', event.data.map);
      disponibilidadListeners.forEach((cb) => {
        try {
          cb(event.data.map);
        } catch {}
      });
    } else if (event.data?.type === 'VEHICULO_DESOCUPADO' && event.data.detail) {
      if (typeof window !== 'undefined') {
        try {
          window.dispatchEvent(
            new CustomEvent('uppa-vehiculo-desocupado', {
              detail: event.data.detail,
            })
          );
        } catch {}
      }
    }
  };
}

/**
 * Anuncia a toda la comunidad en tiempo real (Firestore + BroadcastChannel + ventana)
 * que un prestador presionó DESOCUPADO para mostrar el pop-up de 5 segundos en el mapa.
 */
export async function anunciarVehiculoDesocupado(
  choferId: string,
  choferNombre: string,
  vehicleType?: 'auto' | 'moto'
): Promise<void> {
  const now = Date.now();
  const detail = {
    choferId: choferId || '',
    choferNombre: choferNombre || 'Prestador habilitado',
    vehicleType: vehicleType || 'auto',
    timestamp: now,
  };

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('uppa-vehiculo-desocupado', { detail })
      );
    } catch {}
  }

  try {
    disponibilidadBroadcastChannel?.postMessage({
      type: 'VEHICULO_DESOCUPADO',
      detail,
    });
  } catch {}

  try {
    const currentHabs = obtenerHabilitacionesActuales();
    const normName = (choferNombre || '').trim().toLowerCase();
    const matchingHabs = currentHabs.filter(
      (h) =>
        h.estado === 'activo' &&
        ((choferId && h.driverId === choferId) ||
          (normName && h.driverName.trim().toLowerCase() === normName))
    );

    if (matchingHabs.length > 0) {
      const updatedHabs = currentHabs.map((h) =>
        matchingHabs.some((m) => m.id === h.id)
          ? {
              ...h,
              disponibilidad: 'desocupado' as const,
              isOnline: true,
              disponibilidadUpdatedAt: now,
              ultimoDesocupadoAt: now,
            }
          : h
      );
      setCached('habilitaciones', updatedHabs);
      notifyHabilitacionesListeners(updatedHabs);

      await ensureFirebaseAuthSession();
      for (const m of matchingHabs) {
        try {
          const docRef = doc(db, COL_HABILITACIONES, m.id);
          await updateDoc(docRef, {
            disponibilidad: 'desocupado',
            isOnline: true,
            disponibilidadUpdatedAt: now,
            ultimoDesocupadoAt: now,
          });
          notifyFirestoreSyncHealthy(`${COL_HABILITACIONES}/${m.id}`);
        } catch (err) {
          console.warn('Firestore anunciarVehiculoDesocupado resilient mode:', err);
          reportFirestorePermissionIssue(err, OperationType.UPDATE, `${COL_HABILITACIONES}/${m.id}`);
        }
      }
    }
  } catch (err) {
    console.warn('anunciarVehiculoDesocupado error:', err);
  }
}

export function subscribeToDriversDisponibilidad(
  callback: (map: Record<string, DriverDisponibilidadEstado>) => void
): () => void {
  callback(getDriversDisponibilidadMap());
  disponibilidadListeners.add(callback);

  const windowHandler = (ev: Event) => {
    const custom = ev as CustomEvent<Record<string, DriverDisponibilidadEstado>>;
    if (custom.detail) {
      callback(custom.detail);
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('uppa_disponibilidad_change', windowHandler);
  }

  return () => {
    disponibilidadListeners.delete(callback);
    if (typeof window !== 'undefined') {
      window.removeEventListener('uppa_disponibilidad_change', windowHandler);
    }
  };
}

export async function actualizarEstadoSolicitud(
  solicitudId: string,
  estado: SolicitudTransporteFirestore['estado']
): Promise<void> {
  const path = `${COL_SOLICITUDES}/${solicitudId}`;
  try {
    const docRef = doc(db, COL_SOLICITUDES, solicitudId);
    await updateDoc(docRef, {
      estado,
      actualizadoEn: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Permite al Pasajero anular la búsqueda de Viaje Compartido (cuando ningún Viajante aceptó)
 * y habilitar inmediatamente la llamada de la solicitud para que los prestadores de Auto Taxi
 * la vean y puedan aceptarla como viaje individual sin hacerle perder tiempo.
 */
export async function anularBusquedaViajeCompartido(
  solicitudId: string
): Promise<void> {
  const now = Date.now();
  const cached = getCached<SolicitudTransporteFirestore[]>('solicitudes', MOCK_INITIAL_SOLICITUDES);
  const existing = cached.find((s) => s.id === solicitudId);
  const nextExpiresAt = Math.max(existing?.expiresAt || 0, now + 12 * 60 * 1000);

  const patch: Partial<SolicitudTransporteFirestore> = {
    viajeCompartido: false,
    matchedViajeProgramadoId: null,
    matchedViajeProgramadoScore: null,
    viajeCompartidoAnuladoPorPasajero: true,
    viajeCompartidoAnuladoEn: now,
    expiresAt: nextExpiresAt,
  };

  // 1. Actualización inmediata en caché local
  try {
    const updatedList = cached.map((s) =>
      s.id === solicitudId ? { ...s, ...patch } : s
    );
    setCached('solicitudes', updatedList);
  } catch {}

  // 2. Broadcast a otras pestañas y misma ventana
  try {
    solicitudesBroadcastChannel?.postMessage({
      type: 'UPDATE_SOLICITUD',
      solicitudId,
      patch,
    });
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('uppa-solicitudes-local-sync', {
          detail: { solicitudId, patch },
        })
      );
    } catch {}
  }

  // 3. Aviso push interno para habilitar llamada inmediata a Auto Taxi
  try {
    triggerInAppPushNotification(
      '🚕 Nueva solicitud de Auto Taxi',
      `${existing?.nombrePasajero || 'Pasajero'} anuló la búsqueda de Viaje Compartido y solicita Auto Taxi directo${
        existing?.origen && existing?.destino ? `: ${existing.origen} ➔ ${existing.destino}` : ''
      } (⏱️ 12 min)`,
      'transporte',
      { solicitudId, viajeCompartido: false }
    );
  } catch {}

  // 4. Persistir en Firestore
  const path = `${COL_SOLICITUDES}/${solicitudId}`;
  try {
    const docRef = doc(db, COL_SOLICITUDES, solicitudId);
    await updateDoc(docRef, {
      ...patch,
      actualizadoEn: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Finaliza automáticamente cualquier viaje activo del chofer cuando éste aprieta "desocupado".
 * Marca las solicitudes aceptadas como 'completado', purga la cola activa para los pasajeros,
 * actualiza el estado de disponibilidad del chofer a 'desocupado' y notifica a las pestañas y al pasajero.
 */
export async function finalizarViajeDeChofer(
  choferId: string,
  choferNombre?: string,
  solicitudId?: string,
  extraIdentifiers?: (string | undefined | null)[]
): Promise<{ finishedCount: number; finishedIds: string[] }> {
  const cached = getCached<SolicitudTransporteFirestore[]>('solicitudes', MOCK_INITIAL_SOLICITUDES);
  const normChoferNombre = choferNombre ? choferNombre.toLowerCase().trim() : '';
  const extraIdSet = new Set(
    (extraIdentifiers || [])
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim())
  );
  const extraNormSet = new Set(Array.from(extraIdSet).map((v) => v.toLowerCase()));

  // Buscar solicitudes activas aceptadas asignadas a este chofer (o por ID explícito)
  const matching = cached.filter((s) => {
    if (solicitudId && s.id === solicitudId && s.estado !== 'completado') return true;
    if (s.estado !== 'aceptado' && s.estado !== 'en_camino') return false;
    if (choferId && s.choferId === choferId) return true;
    if (s.choferId && extraIdSet.has(s.choferId)) return true;
    if (normChoferNombre && s.choferNombre && s.choferNombre.toLowerCase().trim() === normChoferNombre) return true;
    if (s.choferNombre && extraNormSet.has(s.choferNombre.toLowerCase().trim())) return true;
    return false;
  });

  const now = Date.now();
  const patch = {
    estado: 'completado' as const,
    fechaCompletado: now,
  };

  const finishedIds: string[] = [];

  // Actualizar caché local
  const updatedList = cached.map((s) => {
    const isTarget = matching.some((m) => m.id === s.id);
    if (isTarget) {
      finishedIds.push(s.id);
      return { ...s, ...patch };
    }
    return s;
  });
  setCached('solicitudes', updatedList);

  const targetIds = new Set<string>(matching.map((m) => m.id));
  if (solicitudId) {
    targetIds.add(solicitudId);
    if (!finishedIds.includes(solicitudId)) {
      finishedIds.push(solicitudId);
    }
  }

  const finishedItems: SolicitudTransporteFirestore[] = [...matching];

  // Broadcast y persistencia para cada solicitud completada
  for (const targetId of targetIds) {
    let item = matching.find((m) => m.id === targetId);
    try {
      solicitudesBroadcastChannel?.postMessage({
        type: 'UPDATE_SOLICITUD',
        solicitudId: targetId,
        patch,
      });
    } catch {}

    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(
          new CustomEvent('uppa-solicitudes-local-sync', {
            detail: { solicitudId: targetId, patch },
          })
        );
      } catch {}
    }

    triggerInAppPushNotification(
      '🏁 ¡Viaje Completado!',
      `${item?.choferNombre || choferNombre || 'El chofer'} ha finalizado el viaje con éxito.`,
      'transporte',
      { solicitudId: targetId, choferId }
    );

    try {
      await ensureFirebaseAuthSession();
      const docRef = doc(db, COL_SOLICITUDES, targetId);
      if (!item) {
        try {
          const snap = await getDoc(docRef);
          if (snap.exists()) {
            item = { id: snap.id, ...(snap.data() as Omit<SolicitudTransporteFirestore, 'id'>) };
            finishedItems.push(item);
          }
        } catch {}
      }
      await updateDoc(docRef, {
        ...patch,
        actualizadoEn: serverTimestamp(),
      });
      notifyFirestoreSyncHealthy(`${COL_SOLICITUDES}/${targetId}`);
    } catch (err) {
      console.warn('Firestore finalizarViajeDeChofer resilient mode:', err);
      reportFirestorePermissionIssue(err, OperationType.UPDATE, `${COL_SOLICITUDES}/${targetId}`);
    }
  }

  // Limpiar / completar los Viajes Programados vinculados del Viajante para que desaparezcan y no se mezclen con viajes futuros
  try {
    const cachedVp = getCached<ViajeProgramadoFirestore[]>('viajes_programados', []);
    const linkedVpIdsToClear = new Set<string>();
    const linkedViajanteIds = new Set<string>();

    finishedItems.forEach((sol) => {
      if (sol.viajeProgramadoId) linkedVpIdsToClear.add(sol.viajeProgramadoId);
      if (sol.viajanteId) linkedViajanteIds.add(sol.viajanteId);
    });

    cachedVp.forEach((vp) => {
      if (vp.estado === 'completado' || vp.estado === 'cancelado') return;
      if (
        (vp.solicitudVinculadaId && targetIds.has(vp.solicitudVinculadaId)) ||
        linkedVpIdsToClear.has(vp.id) ||
        (vp.estado === 'emparejado' && linkedViajanteIds.has(vp.viajanteId))
      ) {
        linkedVpIdsToClear.add(vp.id);
      }
    });

    // También verificar en Firestore viajes emparejados vinculados por solicitudVinculadaId
    try {
      await ensureFirebaseAuthSession();
      for (const targetId of targetIds) {
        const q = query(
          collection(db, COL_VIAJES_PROGRAMADOS),
          where('solicitudVinculadaId', '==', targetId)
        );
        const snap = await getDocs(q);
        snap.forEach((d) => linkedVpIdsToClear.add(d.id));
      }
    } catch {}

    if (linkedVpIdsToClear.size > 0) {
      const vpPatch: Partial<ViajeProgramadoFirestore> = {
        estado: 'completado',
        actualizadoEn: now,
      };
      const updatedVpList = cachedVp.map((vp) =>
        linkedVpIdsToClear.has(vp.id) ? { ...vp, ...vpPatch } : vp
      );
      setCached('viajes_programados', updatedVpList);

      for (const vpId of linkedVpIdsToClear) {
        try {
          viajesProgramadosBroadcastChannel?.postMessage({
            type: 'UPDATE_VIAJE_PROGRAMADO',
            viajeId: vpId,
            patch: vpPatch,
          });
        } catch {}

        if (typeof window !== 'undefined') {
          try {
            window.dispatchEvent(
              new CustomEvent('uppa-viajes-programados-local-sync', {
                detail: { viajeId: vpId, patch: vpPatch },
              })
            );
          } catch {}
        }

        try {
          await updateDoc(doc(db, COL_VIAJES_PROGRAMADOS, vpId), vpPatch);
        } catch {}
      }
    }
  } catch (cleanupErr) {
    console.warn('Error al limpiar viajes_programados al finalizar viaje:', cleanupErr);
  }

  // Notificar al evento local en ventana para limpiar navegación de chofer y estado de viaje programado en vivo
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('uppa-viaje-finalizado', {
          detail: { choferId, choferNombre, finishedIds },
        })
      );
    } catch {}
  }

  // Actualizar disponibilidad a DISPONIBLE ('desocupado') en caché, BroadcastChannel, todas las secciones y Firestore
  const allFreeKeys = Array.from(
    new Set(
      [
        choferId,
        choferNombre,
        ...(extraIdentifiers || []),
        ...finishedItems.flatMap((it) => [it.choferId, it.choferNombre, it.choferTelefono]),
      ].filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
    )
  );
  allFreeKeys.forEach((k) => setDriverDisponibilidad(k, 'desocupado'));
  await syncDriverDisponibilidadToFirestore(allFreeKeys, 'desocupado').catch(() => {});

  return { finishedCount: targetIds.size, finishedIds };
}

// ---------------------------------------------------------------------------
// 5. HABILITACIÓN DE CHOFERES (CON CLAVE ADMIN "0608" Y TEMPORIZADOR EN VIVO)
// ---------------------------------------------------------------------------
const MOCK_INITIAL_HABILITACIONES: HabilitacionChofer[] = [
  {
    id: 'hab-1',
    driverId: 'drv-lucia',
    driverName: 'Lucia Veronica Gimenez',
    vehicleType: 'auto',
    vehicleModel: 'Chevrolet Spin 2022 Gris',
    whatsapp: '5493489690058',
    zone: 'Zárate ↔ Campana Colectora',
    horas: 24,
    estado: 'activo',
    activadoConClaveAdmin: true,
    claveAdminUsada: '0608',
    activationCode: 'UPPA-TX-0608',
    startsAt: Date.now() - 4 * 3600 * 1000,
    endsAt: Date.now() + 20 * 3600 * 1000,
    alias: 'luciaveronicag',
    cvu: '0000003100020253501840',
    titular: 'Lucia Veronica Gimenez',
    createdAt: Date.now() - 5 * 3600 * 1000,
    comprobanteFileName: 'comprobante_luciaveronicag_pago.pdf',
    habilitadoPor: 'Administrador (Clave 0608)',
  },
];

// In-Memory & Cross-Tab Broadcast Channel para habilitaciones de choferes
const habilitacionesBroadcastChannel = typeof window !== 'undefined' && 'BroadcastChannel' in window
  ? new BroadcastChannel('uppa_habilitaciones_chofer')
  : null;

const habilitacionesListeners = new Set<(habilitaciones: HabilitacionChofer[]) => void>();

function notifyHabilitacionesListeners(list: HabilitacionChofer[]) {
  habilitacionesListeners.forEach((cb) => {
    try {
      cb(list);
    } catch (e) {
      console.warn('Error in habilitaciones listener callback:', e);
    }
  });

  try {
    habilitacionesBroadcastChannel?.postMessage({
      type: 'SYNC_HABILITACIONES',
      list,
    });
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('uppa_habilitaciones_change', { detail: list }));
    } catch {}
  }
}

// Escuchar cambios de otras pestañas en tiempo real
if (habilitacionesBroadcastChannel) {
  habilitacionesBroadcastChannel.onmessage = (event) => {
    if (event.data?.type === 'SYNC_HABILITACIONES' && Array.isArray(event.data.list)) {
      setCached('habilitaciones', event.data.list);
      habilitacionesListeners.forEach((cb) => cb(event.data.list));
    }
  };
}

export function obtenerHabilitacionesActuales(): HabilitacionChofer[] {
  const cached = getCached<HabilitacionChofer[]>('habilitaciones', MOCK_INITIAL_HABILITACIONES);
  return cached.filter((h) => h.id !== 'hab-2' && h.driverId !== 'drv-carlos');
}

function normalizeHabilitacionDoc(id: string, data: Record<string, any>): HabilitacionChofer {
  const toMs = (val: any): number | undefined => {
    if (typeof val === 'number') return val;
    if (val?.toMillis) return val.toMillis();
    if (typeof val?.seconds === 'number') return val.seconds * 1000;
    if (typeof val === 'string') {
      const parsed = new Date(val).getTime();
      if (!isNaN(parsed)) return parsed;
    }
    return undefined;
  };

  const createdMs = toMs(data.createdAt) ?? toMs(data.startsAt) ?? Date.now();
  return {
    id,
    ...(data as Omit<HabilitacionChofer, 'id'>),
    createdAt: createdMs,
    startsAt: toMs(data.startsAt) ?? data.startsAt,
    endsAt: toMs(data.endsAt) ?? data.endsAt,
  };
}

export async function sincronizarHabilitacionesDesdeFirestore(): Promise<HabilitacionChofer[]> {
  try {
    await ensureFirebaseAuthSession();
    const colRef = collection(db, COL_HABILITACIONES);
    const snapshot = await getDocs(colRef);
    notifyFirestoreSyncHealthy(COL_HABILITACIONES);

    const firestoreList: HabilitacionChofer[] = snapshot.docs
      .map((d) => normalizeHabilitacionDoc(d.id, d.data()))
      .filter((h) => h.id !== 'hab-2' && h.driverId !== 'drv-carlos');

    const currentCache = getCached<HabilitacionChofer[]>('habilitaciones', []).filter(
      (h) => h.id !== 'hab-2' && h.driverId !== 'drv-carlos'
    );
    const firestoreIds = new Set(firestoreList.map((h) => h.id));
    const nowMs = Date.now();
    const recentUnsynced = currentCache.filter((h) => {
      if (firestoreIds.has(h.id)) return false;
      const age = nowMs - Number(h.createdAt || h.startsAt || 0);
      return age >= 0 && age < 25_000;
    });
    const merged = [...firestoreList, ...recentUnsynced].sort(
      (a, b) => (Number(b.createdAt || b.startsAt || 0)) - (Number(a.createdAt || a.startsAt || 0))
    );

    setCached('habilitaciones', merged);
    syncDisponibilidadMapFromHabilitaciones(firestoreList);
    notifyHabilitacionesListeners(merged);
    return merged;
  } catch (err) {
    console.warn('Firestore sincronizarHabilitacionesDesdeFirestore fallback:', err);
    reportFirestorePermissionIssue(err, OperationType.LIST, COL_HABILITACIONES);
    return obtenerHabilitacionesActuales();
  }
}

export function subscribeToHabilitacionesChofer(
  callback: (habilitaciones: HabilitacionChofer[]) => void,
  onError?: (error: any) => void
) {
  const initialList = getCached<HabilitacionChofer[]>('habilitaciones', MOCK_INITIAL_HABILITACIONES)
    .filter((h) => h.id !== 'hab-2' && h.driverId !== 'drv-carlos');

  return subscribeShared<HabilitacionChofer[]>(
    'col_habilitaciones',
    (emit, emitError) => {
      const forwardList = (list: HabilitacionChofer[]) => {
        emit(list);
      };
      habilitacionesListeners.add(forwardList);

      const colRef = collection(db, COL_HABILITACIONES);
      const unsubFirestore = subscribeWithAuthResync(
        () =>
          onSnapshot(
            colRef,
            (snapshot) => {
              notifyFirestoreSyncHealthy(COL_HABILITACIONES);
              const firestoreList: HabilitacionChofer[] = snapshot.docs
                .map((d) => normalizeHabilitacionDoc(d.id, d.data()))
                .filter((h) => h.id !== 'hab-2' && h.driverId !== 'drv-carlos');

              const currentCache = getCached<HabilitacionChofer[]>('habilitaciones', []).filter(
                (h) => h.id !== 'hab-2' && h.driverId !== 'drv-carlos'
              );
              const firestoreIds = new Set(firestoreList.map((h) => h.id));
              const nowMs = Date.now();
              const recentUnsynced = currentCache.filter((h) => {
                if (firestoreIds.has(h.id)) return false;
                const age = nowMs - Number(h.createdAt || h.startsAt || 0);
                return age >= 0 && age < 25_000;
              });
              const merged = [...firestoreList, ...recentUnsynced].sort(
                (a, b) => Number(b.createdAt || b.startsAt || 0) - Number(a.createdAt || a.startsAt || 0)
              );

              setCached('habilitaciones', merged);
              syncDisponibilidadMapFromHabilitaciones(firestoreList);
              notifyHabilitacionesListeners(merged);
            },
            (err) => {
              console.warn('Firestore habilitaciones onSnapshot offline fallback:', err);
              reportFirestorePermissionIssue(err, OperationType.LIST, COL_HABILITACIONES);
              emitError(err);
              emit(obtenerHabilitacionesActuales());
            }
          ),
        COL_HABILITACIONES
      );

      return () => {
        habilitacionesListeners.delete(forwardList);
        unsubFirestore();
      };
    },
    callback,
    onError,
    initialList
  );
}

export const HABILITACION_PENDIENTE_TIMEOUT_MS = 25 * 60 * 1000; // Referencia histórica de espera

export async function solicitarHabilitacionChofer(data: {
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
  comprobanteUrl?: string;
  comprobanteFileName?: string;
  comprobanteSizeBytes?: number;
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
}): Promise<HabilitacionChofer> {
  const effectiveDriverId = (data.driverId || '').trim() || `drv-${Date.now()}`;
  const isInitialPlaceholder = Boolean(data.comprobanteFileName?.startsWith('Registro inicial'));
  const current = getCached<HabilitacionChofer[]>('habilitaciones', MOCK_INITIAL_HABILITACIONES);
  const cleanInputPhone = (data.whatsapp || '').replace(/\D/g, '').slice(-8);
  const cleanInputName = (data.driverName || '').trim().toLowerCase();

  const matchesSameDriver = (h: HabilitacionChofer) => {
    if (h.driverId && h.driverId === effectiveDriverId) return true;
    const hPhone = (h.whatsapp || '').replace(/\D/g, '').slice(-8);
    if (cleanInputPhone.length >= 8 && hPhone.length >= 8 && hPhone === cleanInputPhone) return true;
    if (
      cleanInputName &&
      cleanInputName !== 'chofer uppa' &&
      h.driverName &&
      h.driverName.trim().toLowerCase() === cleanInputName
    ) {
      return true;
    }
    return false;
  };

  // Si es un placeholder automático de registro y ya existe una solicitud pendiente/activa del mismo chofer, no duplicar
  if (isInitialPlaceholder) {
    const existingForDriver = current.find(
      (h) =>
        h.driverId === effectiveDriverId &&
        (h.estado === 'pendiente' || (h.estado === 'activo' && Boolean(h.endsAt && h.endsAt > Date.now())))
    );
    if (existingForDriver) {
      return existingForDriver;
    }
  } else {
    // No permitir superponer peticiones si ya abonó y tiene el temporizador activo,
    // o si ya envió un comprobante real pendiente de aprobación.
    const activeHab = current.find(
      (h) =>
        matchesSameDriver(h) &&
        h.estado === 'activo' &&
        Boolean(h.endsAt && h.endsAt > Date.now())
    );
    if (activeHab) {
      throw new Error(
        'Ya abonaste y estás prestando servicio con el temporizador activo. Debés esperar a que finalice el tiempo antes de volver a abonar.'
      );
    }

    const pendingPaidHab = current.find(
      (h) =>
        matchesSameDriver(h) &&
        h.estado === 'pendiente' &&
        Boolean(h.comprobanteUrl) &&
        !h.comprobanteFileName?.startsWith('Registro inicial')
    );
    if (pendingPaidHab) {
      throw new Error(
        'Ya enviaste tus datos y comprobante de pago. Tu solicitud está pendiente de habilitación por el Administrador.'
      );
    }
  }

  const localId = `hab-${Date.now()}`;
  const rawDigits = (data.whatsapp || '').replace(/\D/g, '');
  const formattedWhatsapp =
    rawDigits.length >= 6
      ? (rawDigits.startsWith('54') ? rawDigits : `549${rawDigits}`).slice(0, 30)
      : '54900000000';
  const safeDriverName = (data.driverName || '').trim().slice(0, 100) || 'Chofer UPPA';
  const now = Date.now();
  const cleanPatente = (data.patente || '').trim().toUpperCase();
  const cleanAseguradora = (data.empresaAseguradora || '').trim().slice(0, 80);
  const cleanPoliza = (data.numeroPoliza || '').trim().toUpperCase().slice(0, 60);

  // Calcular índice de seguridad real según ítems cargados
  const isFlete = Boolean(data.esFlete || data.serviceType === 'flete');
  const isAuto = data.vehicleType === 'auto' && !isFlete;
  const resolvedServiceType: PrestadorServiceType =
    data.serviceType ||
    (isFlete
      ? 'flete'
      : data.vehicleType === 'moto' && data.bolsoDelivery
      ? 'delivery'
      : data.vehicleType === 'moto'
      ? 'moto'
      : 'auto');
  const cleanTipoVehiculoFlete = (data.tipoVehiculoFlete || '').trim().slice(0, 60);
  const cleanTiposCargaFlete = (data.tiposCargaFlete || '').trim().slice(0, 140);
  const cleanServiciosAdicionalesFlete = (data.serviciosAdicionalesFlete || '').trim().slice(0, 220);
  const resolvedAsientos = isAuto ? (data.asientos || 4) : isFlete ? 0 : 1;
  const resolvedAire = isAuto ? (data.aireAcondicionado ?? true) : false;
  const resolvedBaul = isFlete ? false : (data.baul ?? true);
  const resolvedMascotas = isAuto ? Boolean(data.aceptaMascotas) : false;
  const resolvedCasco = !isAuto && !isFlete ? (data.cascoExtra ?? true) : false;
  const resolvedBolsoDelivery = !isAuto && !isFlete ? Boolean(data.bolsoDelivery || resolvedServiceType === 'delivery') : false;

  const indiceSeguridad =
    typeof data.indiceSeguridad === 'number'
      ? data.indiceSeguridad
      : calculateDriverSafetyIndex({
          vehicleType: data.vehicleType,
          serviceType: resolvedServiceType,
          esFlete: isFlete,
          tipoVehiculoFlete: cleanTipoVehiculoFlete,
          tiposCargaFlete: cleanTiposCargaFlete,
          serviciosAdicionalesFlete: cleanServiciosAdicionalesFlete,
          patente: cleanPatente,
          empresaAseguradora: cleanAseguradora,
          numeroPoliza: cleanPoliza,
          asientos: resolvedAsientos,
          aireAcondicionado: resolvedAire,
          baul: resolvedBaul,
          aceptaMascotas: resolvedMascotas,
          cascoExtra: resolvedCasco,
          bolsoDelivery: resolvedBolsoDelivery,
          whatsapp: rawDigits.length >= 6 ? formattedWhatsapp : '',
        }).percentage;

  const cleanDni = normalizeDni(data.dni);
  const cleanSosTelefono = normalizeSosPhone(data.sosTelefono);
  const cleanCiudad = (data.ciudad || '').trim().slice(0, 80);
  const resolvedVehicleModel =
    (data.vehicleModel || '').trim() ||
    (isFlete
      ? cleanTipoVehiculoFlete || 'Flete UPPA'
      : data.vehicleType === 'moto'
      ? resolvedBolsoDelivery
        ? 'Delivery UPPA'
        : 'Moto Taxi UPPA'
      : 'Auto Taxi UPPA');
  const newHab: HabilitacionChofer = {
    id: localId,
    driverId: effectiveDriverId,
    driverName: safeDriverName,
    ...(cleanDni ? { dni: cleanDni } : {}),
    vehicleType: data.vehicleType,
    serviceType: resolvedServiceType,
    ...(isFlete ? { esFlete: true } : {}),
    ...(cleanTipoVehiculoFlete ? { tipoVehiculoFlete: cleanTipoVehiculoFlete } : {}),
    ...(cleanTiposCargaFlete ? { tiposCargaFlete: cleanTiposCargaFlete } : {}),
    ...(cleanServiciosAdicionalesFlete
      ? { serviciosAdicionalesFlete: cleanServiciosAdicionalesFlete }
      : {}),
    vehicleModel: resolvedVehicleModel,
    patente: cleanPatente,
    ...(cleanAseguradora ? { empresaAseguradora: cleanAseguradora } : {}),
    ...(cleanPoliza ? { numeroPoliza: cleanPoliza } : {}),
    whatsapp: formattedWhatsapp,
    ...(cleanSosTelefono ? { sosTelefono: cleanSosTelefono } : {}),
    ...(cleanCiudad ? { ciudad: cleanCiudad } : {}),
    zone: (data.zone || '').trim() || cleanCiudad || 'Zárate ↔ Campana',
    horas: data.horas || 12,
    estado: 'pendiente',
    activadoConClaveAdmin: false,
    alias: 'luciaveronicag',
    cvu: '0000003100020253501840',
    titular: 'Lucia Veronica Gimenez',
    comprobanteUrl: data.comprobanteUrl || '',
    comprobanteFileName:
      data.comprobanteFileName ||
      (data.comprobanteUrl ? 'comprobante_transferencia.jpg' : 'Sin comprobante adjunto'),
    ...(typeof data.comprobanteSizeBytes === 'number'
      ? { comprobanteSizeBytes: data.comprobanteSizeBytes }
      : {}),
    ...(data.comprobanteUrl ? { comprobanteSubidoEn: now } : {}),
    createdAt: now,
    adminNotes: data.comprobanteUrl
      ? 'Solicitud y comprobante de pago guardados en base de datos. Listo para verificar y habilitar en Administración UPPA.'
      : 'Solicitud recibida en espera de comprobante / verificación en Administración UPPA.',
    asientos: resolvedAsientos,
    aireAcondicionado: resolvedAire,
    baul: resolvedBaul,
    aceptaMascotas: resolvedMascotas,
    cascoExtra: resolvedCasco,
    bolsoDelivery: resolvedBolsoDelivery,
    indiceSeguridad,
  };

  // 1. Si había un placeholder inicial pendiente de este mismo chofer, reemplazarlo limpiamente
  const cleanedPrev = current.filter(
    (h) =>
      h.id !== newHab.id &&
      !(
        !isInitialPlaceholder &&
        h.driverId === effectiveDriverId &&
        h.estado === 'pendiente' &&
        h.comprobanteFileName?.startsWith('Registro inicial')
      )
  );
  const updated = [newHab, ...cleanedPrev];
  setCached('habilitaciones', updated);
  notifyHabilitacionesListeners(updated);

  // 2. Disparar notificación push interna para alertar a la administración
  const adminVehicleLabel = isFlete
    ? 'Flete'
    : resolvedBolsoDelivery
    ? 'Delivery'
    : data.vehicleType === 'moto'
    ? 'Moto Taxi'
    : 'Auto Taxi';
  try {
    triggerInAppPushNotification(
      '📋 Nueva Solicitud de Chofer Pendiente',
      `${safeDriverName} envió solicitud para prestar servicio (${adminVehicleLabel}) por ${newHab.horas}h en Administración UPPA.`,
      'admin',
      { habilitacionId: localId }
    );
  } catch {}

  // 3. Escribir en Firestore de forma resiliente (sin campos undefined)
  try {
    const authUid = await ensureFirebaseAuthSession();
    const colRef = collection(db, COL_HABILITACIONES);
    const docRef = doc(colRef, localId);
    const firestorePayload = Object.fromEntries(
      Object.entries({
        ...newHab,
        authUid: authUid || null,
        createdAt: serverTimestamp(),
      }).filter(([, v]) => v !== undefined)
    );
    await setDoc(docRef, firestorePayload);
    notifyFirestoreSyncHealthy(`${COL_HABILITACIONES}/${localId}`);
  } catch (err) {
    console.warn('Firestore solicitarHabilitacionChofer notice (persisted in local cache):', err);
    reportFirestorePermissionIssue(err, OperationType.CREATE, `${COL_HABILITACIONES}/${localId}`);
  }

  return newHab;
}

export async function marcarSolicitudWhatsappEnviada(habId: string): Promise<void> {
  if (!habId) return;
  const now = Date.now();
  const current = getCached<HabilitacionChofer[]>('habilitaciones', MOCK_INITIAL_HABILITACIONES);
  const updated = current.map((h) =>
    h.id === habId ? { ...h, whatsappEnviadoEn: now } : h
  );
  setCached('habilitaciones', updated);
  notifyHabilitacionesListeners(updated);

  try {
    await ensureFirebaseAuthSession().catch(() => null);
    const docRef = doc(db, COL_HABILITACIONES, habId);
    await updateDoc(docRef, { whatsappEnviadoEn: now });
  } catch (err) {
    console.warn('Firestore marcarSolicitudWhatsappEnviada notice:', err);
  }
}

/**
 * Habilitación de Chofer:
 * Solo el Administrador entra con su clave autorizada.
 * En ese momento se asigna el código y COMIENZA EL TEMPORIZADOR EN VIVO solo para ese driver.
 */
export async function habilitarChoferConClaveAdmin(
  habilitacionId: string,
  pinIngresado: string,
  horasConfirmadas?: number
): Promise<{ success: boolean; session: ActiveDriverSession; message: string }> {
  const cleanPin = pinIngresado.trim();
  if (cleanPin !== ADMIN_MASTER_PIN) {
    throw new Error('Clave de seguridad inválida. Verificá los 4 dígitos e intentá nuevamente.');
  }

  const path = `${COL_HABILITACIONES}/${habilitacionId}`;
  try {
    await ensureFirebaseAuthSession().catch(() => null);
    const docRef = doc(db, COL_HABILITACIONES, habilitacionId);
    let snapExists = false;
    let docData: any = null;

    try {
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        snapExists = true;
        docData = snap.data();
      }
    } catch (readErr) {
      console.warn('Firestore getDoc habilitacion notice:', readErr);
    }

    if (!docData) {
      const cachedList = getCached<HabilitacionChofer[]>('habilitaciones', MOCK_INITIAL_HABILITACIONES);
      docData = cachedList.find((h) => h.id === habilitacionId);
    }

    if (!docData) {
      throw new Error('No se encontró el registro de chofer a habilitar.');
    }

    const hours = horasConfirmadas || docData.horas || 12;
    const now = Date.now();
    const durationMs = hours * 3600 * 1000;
    const endsAt = now + durationMs;

    const prefix = docData.vehicleType === 'moto' ? 'MOTO' : 'TX';
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const activationCode = `UPPA-${prefix}-${randomSuffix}`;

    const updatePayload = {
      estado: 'activo',
      horas: hours,
      activadoConClaveAdmin: true,
      claveAdminUsada: ADMIN_MASTER_PIN,
      activationCode,
      startsAt: now,
      endsAt,
      habilitadoPor: 'Administrador (Clave 0608)',
      actualizadoEn: serverTimestamp(),
    };

    try {
      if (snapExists) {
        await updateDoc(docRef, updatePayload);
      } else {
        const sanitizedFull = Object.fromEntries(
          Object.entries({
            ...docData,
            ...updatePayload,
            id: habilitacionId,
            driverName: (docData.driverName || 'Chofer UPPA').trim().slice(0, 100),
            vehicleType: docData.vehicleType === 'moto' ? 'moto' : 'auto',
            whatsapp: String(docData.whatsapp || '54900000000').slice(0, 30),
            createdAt: serverTimestamp(),
          }).filter(([, v]) => v !== undefined)
        );
        await setDoc(docRef, sanitizedFull);
      }
      notifyFirestoreSyncHealthy(path);
    } catch (e) {
      console.warn('Update/Set doc warning, maintaining session:', e);
    }

    // Actualizar caché local y notificar a Administración UPPA en vivo
    const currentList = getCached<HabilitacionChofer[]>('habilitaciones', MOCK_INITIAL_HABILITACIONES);
    const updatedList = currentList.map((h) =>
      h.id === habilitacionId
        ? {
            ...h,
            estado: 'activo' as const,
            horas: hours,
            activadoConClaveAdmin: true,
            claveAdminUsada: ADMIN_MASTER_PIN,
            activationCode,
            startsAt: now,
            endsAt,
            habilitadoPor: 'Administrador (Clave 0608)',
          }
        : h
    );
    setCached('habilitaciones', updatedList);
    notifyHabilitacionesListeners(updatedList);

    // Save and activate live driver session with running countdown timer
    const session: ActiveDriverSession = {
      driverId: docData.driverId || `tx-${Date.now()}`,
      driverName: docData.driverName,
      vehicleType: docData.vehicleType || 'auto',
      vehicleModel: docData.vehicleModel || 'Vehículo Habilitado',
      patente: docData.patente || '',
      whatsapp: docData.whatsapp,
      ...(normalizeSosPhone(docData.sosTelefono) ? { sosTelefono: normalizeSosPhone(docData.sosTelefono) } : {}),
      ...(docData.ciudad ? { ciudad: String(docData.ciudad).trim() } : {}),
      zone: docData.zone || docData.ciudad || 'Zárate ↔ Campana',
      activationCode,
      hoursPaid: hours,
      startsAt: now,
      endsAt,
      isOnline: true,
      asientos: docData.asientos,
      aireAcondicionado: docData.aireAcondicionado,
      baul: docData.baul,
      aceptaMascotas: docData.aceptaMascotas,
      cascoExtra: docData.cascoExtra,
      bolsoDelivery: docData.bolsoDelivery,
      ...(docData.serviceType ? { serviceType: docData.serviceType } : {}),
      ...(docData.esFlete ? { esFlete: true } : {}),
      ...(docData.tipoVehiculoFlete ? { tipoVehiculoFlete: docData.tipoVehiculoFlete } : {}),
      ...(docData.tiposCargaFlete ? { tiposCargaFlete: docData.tiposCargaFlete } : {}),
      ...(docData.serviciosAdicionalesFlete
        ? { serviciosAdicionalesFlete: docData.serviciosAdicionalesFlete }
        : {}),
    };

    saveActiveDriverSession(session);

    // Notify driver and admin
    triggerInAppPushNotification(
      '🟢 ¡Chofer Habilitado con Éxito!',
      `${docData.driverName} fue habilitado con clave 0608. Temporizador iniciado por ${hours} horas.`,
      'transporte',
      { session }
    );

    return {
      success: true,
      session,
      message: `¡Chofer ${docData.driverName} habilitado exitosamente con clave 0608! Temporizador en vivo iniciado por ${hours}h.`,
    };
  } catch (error: any) {
    if (error.message && error.message.includes('Clave')) throw error;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Habilitación Inmediata de Chofer tras enviar datos + comprobante y presionar "Entendido / Cerrar".
 * Mantiene la ficha y la imagen del comprobante visibles en Administración UPPA dentro de Choferes Habilitados,
 * inicia el temporizador en vivo y habilita de inmediato la visualización y aceptación de pedidos de pasajeros.
 */
export async function activarHabilitacionInmediataChofer(params: {
  habilitacionId?: string | null;
  driverId: string;
  driverName: string;
  dni?: string;
  vehicleType: 'moto' | 'auto';
  vehicleModel: string;
  patente?: string;
  empresaAseguradora?: string;
  numeroPoliza?: string;
  whatsapp: string;
  sosTelefono?: string;
  ciudad?: string;
  zone: string;
  horas: number;
  activationCode?: string;
  comprobanteUrl?: string;
  comprobanteFileName?: string;
  comprobanteSizeBytes?: number;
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
}): Promise<{ success: boolean; session: ActiveDriverSession; habilitacion: HabilitacionChofer; message: string }> {
  const cachedList = getCached<HabilitacionChofer[]>('habilitaciones', MOCK_INITIAL_HABILITACIONES);
  const cleanPhone = (params.whatsapp || '').replace(/\D/g, '').slice(-8);
  const cleanName = (params.driverName || '').trim().toLowerCase();

  let targetHab =
    (params.habilitacionId
      ? cachedList.find((h) => h.id === params.habilitacionId)
      : undefined) ||
    cachedList.find((h) => {
      if (h.estado !== 'pendiente') return false;
      if (params.driverId && h.driverId === params.driverId) return true;
      const hPhone = (h.whatsapp || '').replace(/\D/g, '').slice(-8);
      if (cleanPhone.length >= 8 && hPhone === cleanPhone) return true;
      return Boolean(cleanName && h.driverName?.trim().toLowerCase() === cleanName);
    });

  const targetId = params.habilitacionId || targetHab?.id || `hab-${Date.now()}`;
  const path = `${COL_HABILITACIONES}/${targetId}`;

  await ensureFirebaseAuthSession().catch(() => null);
  const docRef = doc(db, COL_HABILITACIONES, targetId);
  let snapExists = false;
  let docData: any = null;

  try {
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      snapExists = true;
      docData = snap.data();
    }
  } catch (readErr) {
    console.warn('Firestore getDoc activarHabilitacionInmediataChofer notice:', readErr);
  }

  const baseData = docData || targetHab || {};
  const hours = params.horas || baseData.horas || 12;
  const now = Date.now();
  const endsAt = now + hours * 3600 * 1000;
  const resolvedVehicleType: 'moto' | 'auto' =
    (params.vehicleType || baseData.vehicleType) === 'moto' ? 'moto' : 'auto';
  const prefix = resolvedVehicleType === 'moto' ? 'MOTO' : 'TX';
  const activationCode =
    params.activationCode ||
    baseData.activationCode ||
    `UPPA-${prefix}-${Math.floor(1000 + Math.random() * 9000)}`;
  const resolvedDriverName =
    (baseData.driverName || params.driverName || 'Chofer UPPA').trim().slice(0, 100);
  const resolvedDriverId = baseData.driverId || params.driverId || `drv-${now}`;
  const resolvedWhatsapp = String(baseData.whatsapp || params.whatsapp || '54900000000').slice(0, 30);
  const resolvedSosTelefono = normalizeSosPhone(params.sosTelefono || baseData.sosTelefono);
  const habilitadoPorLabel = 'Habilitación Rápida (Comprobante en BD)';
  const adminNotesText =
    'Habilitado inmediatamente tras enviar comprobante (Entendido / Cerrar). Ficha y comprobante disponibles en Administración UPPA.';

  const updatePayload = {
    estado: 'activo' as const,
    horas: hours,
    activadoConClaveAdmin: false,
    activationCode,
    startsAt: now,
    endsAt,
    habilitadoPor: habilitadoPorLabel,
    disponibilidad: 'desocupado' as const,
    adminNotes: adminNotesText,
    ...(params.serviceType || baseData.serviceType
      ? { serviceType: params.serviceType || baseData.serviceType }
      : {}),
    ...(params.esFlete || baseData.esFlete ? { esFlete: true } : {}),
    ...(params.bolsoDelivery !== undefined ? { bolsoDelivery: params.bolsoDelivery } : {}),
    ...(resolvedSosTelefono ? { sosTelefono: resolvedSosTelefono } : {}),
    actualizadoEn: serverTimestamp(),
  };

  try {
    if (snapExists) {
      await updateDoc(docRef, {
        ...updatePayload,
        driverName: baseData.driverName || resolvedDriverName,
      });
    } else {
      const sanitizedFull = Object.fromEntries(
        Object.entries({
          ...baseData,
          id: targetId,
          driverId: resolvedDriverId,
          driverName: resolvedDriverName,
          ...(params.dni || baseData.dni ? { dni: normalizeDni(params.dni || baseData.dni) } : {}),
          vehicleType: resolvedVehicleType,
          vehicleModel:
            baseData.vehicleModel ||
            params.vehicleModel ||
            (resolvedVehicleType === 'moto' ? 'Moto Taxi UPPA' : 'Auto Taxi UPPA'),
          patente: (baseData.patente || params.patente || '').trim().toUpperCase(),
          ...(baseData.empresaAseguradora || params.empresaAseguradora
            ? { empresaAseguradora: baseData.empresaAseguradora || params.empresaAseguradora }
            : {}),
          ...(baseData.numeroPoliza || params.numeroPoliza
            ? { numeroPoliza: baseData.numeroPoliza || params.numeroPoliza }
            : {}),
          whatsapp: resolvedWhatsapp,
          ...(resolvedSosTelefono ? { sosTelefono: resolvedSosTelefono } : {}),
          ...((baseData.ciudad || params.ciudad)
            ? { ciudad: String(baseData.ciudad || params.ciudad).trim() }
            : {}),
          zone: baseData.zone || params.zone || baseData.ciudad || params.ciudad || 'Zárate ↔ Campana',
          comprobanteUrl: baseData.comprobanteUrl || params.comprobanteUrl || '',
          comprobanteFileName:
            baseData.comprobanteFileName || params.comprobanteFileName || 'comprobante_transferencia.jpg',
          ...(typeof (baseData.comprobanteSizeBytes ?? params.comprobanteSizeBytes) === 'number'
            ? { comprobanteSizeBytes: baseData.comprobanteSizeBytes ?? params.comprobanteSizeBytes }
            : {}),
          asientos: baseData.asientos ?? params.asientos,
          aireAcondicionado: baseData.aireAcondicionado ?? params.aireAcondicionado,
          baul: baseData.baul ?? params.baul,
          aceptaMascotas: baseData.aceptaMascotas ?? params.aceptaMascotas,
          cascoExtra: baseData.cascoExtra ?? params.cascoExtra,
          bolsoDelivery: baseData.bolsoDelivery ?? params.bolsoDelivery,
          ...((baseData.serviceType || params.serviceType)
            ? { serviceType: baseData.serviceType || params.serviceType }
            : {}),
          ...((baseData.esFlete ?? params.esFlete) ? { esFlete: true } : {}),
          ...((baseData.tipoVehiculoFlete || params.tipoVehiculoFlete)
            ? { tipoVehiculoFlete: baseData.tipoVehiculoFlete || params.tipoVehiculoFlete }
            : {}),
          ...((baseData.tiposCargaFlete || params.tiposCargaFlete)
            ? { tiposCargaFlete: baseData.tiposCargaFlete || params.tiposCargaFlete }
            : {}),
          ...((baseData.serviciosAdicionalesFlete || params.serviciosAdicionalesFlete)
            ? { serviciosAdicionalesFlete: baseData.serviciosAdicionalesFlete || params.serviciosAdicionalesFlete }
            : {}),
          indiceSeguridad: baseData.indiceSeguridad ?? params.indiceSeguridad,
          alias: baseData.alias || 'luciaveronicag',
          cvu: baseData.cvu || '0000003100020253501840',
          titular: baseData.titular || 'Lucia Veronica Gimenez',
          createdAt: serverTimestamp(),
          ...updatePayload,
        }).filter(([, v]) => v !== undefined)
      );
      await setDoc(docRef, sanitizedFull);
    }
    notifyFirestoreSyncHealthy(path);
  } catch (e) {
    console.warn('Firestore activarHabilitacionInmediataChofer resilient fallback:', e);
    reportFirestorePermissionIssue(e, OperationType.UPDATE, path);
  }

  const resolvedEsFlete = Boolean(
    baseData.esFlete ?? params.esFlete ?? (baseData.serviceType || params.serviceType) === 'flete'
  );
  const resolvedServiceType: PrestadorServiceType =
    baseData.serviceType ||
    params.serviceType ||
    (resolvedEsFlete
      ? 'flete'
      : resolvedVehicleType === 'moto' && (baseData.bolsoDelivery ?? params.bolsoDelivery)
      ? 'delivery'
      : resolvedVehicleType);
  const resolvedTipoVehiculoFlete = baseData.tipoVehiculoFlete || params.tipoVehiculoFlete;
  const resolvedTiposCargaFlete = baseData.tiposCargaFlete || params.tiposCargaFlete;
  const resolvedServiciosAdicionalesFlete =
    baseData.serviciosAdicionalesFlete || params.serviciosAdicionalesFlete;

  const resolvedHab: HabilitacionChofer = {
    ...(baseData as HabilitacionChofer),
    id: targetId,
    driverId: resolvedDriverId,
    driverName: resolvedDriverName,
    vehicleType: resolvedVehicleType,
    serviceType: resolvedServiceType,
    ...(resolvedEsFlete ? { esFlete: true } : {}),
    ...(resolvedTipoVehiculoFlete ? { tipoVehiculoFlete: resolvedTipoVehiculoFlete } : {}),
    ...(resolvedTiposCargaFlete ? { tiposCargaFlete: resolvedTiposCargaFlete } : {}),
    ...(resolvedServiciosAdicionalesFlete
      ? { serviciosAdicionalesFlete: resolvedServiciosAdicionalesFlete }
      : {}),
    vehicleModel:
      baseData.vehicleModel ||
      params.vehicleModel ||
      (resolvedEsFlete
        ? resolvedTipoVehiculoFlete || 'Flete UPPA'
        : resolvedVehicleType === 'moto'
        ? 'Moto Taxi UPPA'
        : 'Auto Taxi UPPA'),
    patente: (baseData.patente || params.patente || '').trim().toUpperCase(),
    whatsapp: resolvedWhatsapp,
    ...(resolvedSosTelefono ? { sosTelefono: resolvedSosTelefono } : {}),
    ...((baseData.ciudad || params.ciudad)
      ? { ciudad: String(baseData.ciudad || params.ciudad).trim() }
      : {}),
    zone: baseData.zone || params.zone || baseData.ciudad || params.ciudad || 'Zárate ↔ Campana',
    horas: hours,
    estado: 'activo',
    activadoConClaveAdmin: false,
    activationCode,
    startsAt: now,
    endsAt,
    habilitadoPor: habilitadoPorLabel,
    disponibilidad: 'desocupado',
    adminNotes: adminNotesText,
    comprobanteUrl: baseData.comprobanteUrl || params.comprobanteUrl || '',
    comprobanteFileName:
      baseData.comprobanteFileName || params.comprobanteFileName || 'comprobante_transferencia.jpg',
    createdAt:
      typeof baseData.createdAt === 'number' && baseData.createdAt > 0 ? baseData.createdAt : now,
  };

  const existsInCache = cachedList.some((h) => h.id === targetId);
  const updatedList = existsInCache
    ? cachedList.map((h) => (h.id === targetId ? { ...h, ...resolvedHab } : h))
    : [resolvedHab, ...cachedList];

  setCached('habilitaciones', updatedList);
  notifyHabilitacionesListeners(updatedList);

  const session: ActiveDriverSession = {
    driverId: resolvedDriverId,
    driverName: resolvedDriverName,
    vehicleType: resolvedVehicleType,
    serviceType: resolvedServiceType,
    ...(resolvedEsFlete ? { esFlete: true } : {}),
    ...(resolvedTipoVehiculoFlete ? { tipoVehiculoFlete: resolvedTipoVehiculoFlete } : {}),
    ...(resolvedTiposCargaFlete ? { tiposCargaFlete: resolvedTiposCargaFlete } : {}),
    ...(resolvedServiciosAdicionalesFlete
      ? { serviciosAdicionalesFlete: resolvedServiciosAdicionalesFlete }
      : {}),
    vehicleModel: resolvedHab.vehicleModel,
    patente: resolvedHab.patente || '',
    whatsapp: resolvedWhatsapp,
    ...(resolvedSosTelefono ? { sosTelefono: resolvedSosTelefono } : {}),
    ...(resolvedHab.ciudad ? { ciudad: resolvedHab.ciudad } : {}),
    zone: resolvedHab.zone,
    activationCode,
    hoursPaid: hours,
    startsAt: now,
    endsAt,
    isOnline: true,
    asientos: resolvedHab.asientos,
    aireAcondicionado: resolvedHab.aireAcondicionado,
    baul: resolvedHab.baul,
    aceptaMascotas: resolvedHab.aceptaMascotas,
    cascoExtra: resolvedHab.cascoExtra,
    bolsoDelivery: resolvedHab.bolsoDelivery,
  };

  saveActiveDriverSession(session);
  setDriverDisponibilidad(targetId, 'desocupado');
  setDriverDisponibilidad(resolvedDriverId, 'desocupado');
  setDriverDisponibilidad(resolvedDriverName, 'desocupado');
  setDriverDisponibilidad(resolvedWhatsapp, 'desocupado');
  syncDriverDisponibilidadToFirestore(
    [targetId, resolvedDriverId, resolvedDriverName, resolvedWhatsapp],
    'desocupado'
  ).catch(() => {});

  try {
    triggerInAppPushNotification(
      '🟢 ¡Prestador Habilitado al Instante!',
      `${resolvedDriverName} envió su comprobante y ya está habilitado por ${hours}h. Su ficha con comprobante está visible en Administración UPPA.`,
      'admin',
      { habilitacionId: targetId, session }
    );
  } catch {}

  return {
    success: true,
    session,
    habilitacion: resolvedHab,
    message: `¡Habilitación activa para ${resolvedDriverName}! Temporizador iniciado por ${hours}h.`,
  };
}

export async function revocarHabilitacionChofer(habilitacionId: string): Promise<void> {
  const currentList = getCached<HabilitacionChofer[]>('habilitaciones', MOCK_INITIAL_HABILITACIONES);
  const updatedList = currentList.map((h) =>
    h.id === habilitacionId ? { ...h, estado: 'revocado' as const } : h
  );
  setCached('habilitaciones', updatedList);
  notifyHabilitacionesListeners(updatedList);

  const path = `${COL_HABILITACIONES}/${habilitacionId}`;
  try {
    await ensureFirebaseAuthSession().catch(() => null);
    const docRef = doc(db, COL_HABILITACIONES, habilitacionId);
    await updateDoc(docRef, {
      estado: 'revocado',
      actualizadoEn: serverTimestamp(),
    });
    notifyFirestoreSyncHealthy(path);
  } catch (error) {
    console.warn('Firestore revocarHabilitacionChofer resilient mode:', error);
    reportFirestorePermissionIssue(error, OperationType.UPDATE, path);
  }
}

/**
 * Publica cada 3 segundos las coordenadas GPS reales del prestador habilitado en línea
 * en Firestore y canales locales para que todos los usuarios vean su ubicación fiel.
 */
export async function actualizarUbicacionChoferGps(
  identifiers: string[],
  coords: {
    lat: number;
    lng: number;
    speed?: number | null;
    heading?: number | null;
    accuracy?: number;
    zone?: string;
  }
): Promise<void> {
  if (!Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) return;
  const normalizedIds = new Set(
    identifiers.map((v) => String(v || '').trim().toLowerCase()).filter(Boolean)
  );
  if (normalizedIds.size === 0) return;

  const now = Date.now();
  const cleanZone = coords.zone?.trim() || undefined;
  const currentList = getCached<HabilitacionChofer[]>('habilitaciones', MOCK_INITIAL_HABILITACIONES);
  const matchingIds: string[] = [];

  const updatedList = currentList.map((h) => {
    const isMatch =
      h.estado === 'activo' &&
      (normalizedIds.has(h.id.toLowerCase()) ||
        normalizedIds.has((h.driverId || '').toLowerCase()) ||
        normalizedIds.has((h.driverName || '').trim().toLowerCase()));
    if (isMatch) {
      matchingIds.push(h.id);
      return {
        ...h,
        lat: coords.lat,
        lng: coords.lng,
        speed: coords.speed ?? null,
        heading: coords.heading ?? null,
        gpsAccuracy: coords.accuracy ?? 15,
        gpsUpdatedAt: now,
        ...(cleanZone ? { zone: cleanZone } : {}),
      };
    }
    return h;
  });

  if (matchingIds.length === 0) return;

  setCached('habilitaciones', updatedList);
  notifyHabilitacionesListeners(updatedList);

  try {
    await ensureFirebaseAuthSession();
    for (const habId of matchingIds) {
      const docRef = doc(db, COL_HABILITACIONES, habId);
      await updateDoc(docRef, {
        lat: coords.lat,
        lng: coords.lng,
        speed: coords.speed ?? null,
        heading: coords.heading ?? null,
        gpsAccuracy: coords.accuracy ?? 15,
        gpsUpdatedAt: now,
        ...(cleanZone ? { zone: cleanZone } : {}),
        actualizadoEn: serverTimestamp(),
      });
    }
    notifyFirestoreSyncHealthy(COL_HABILITACIONES);
  } catch {
    // Silent resilient mode during 3s background GPS ticks
  }
}

// ---------------------------------------------------------------------------
// 6. DASHBOARD Y ANALÍTICAS EN TIEMPO REAL
// ---------------------------------------------------------------------------
export async function obtenerMetricasEnTiempoReal(): Promise<AnalyticsSummary> {
  try {
    const [snapUsuarios, snapReportes, snapSolicitudes] = await Promise.all([
      getDocs(collection(db, COL_USUARIOS)).catch(() => null),
      getDocs(collection(db, COL_REPORTES)).catch(() => null),
      getDocs(collection(db, COL_SOLICITUDES)).catch(() => null),
    ]);

    const totalUsuarios = snapUsuarios ? snapUsuarios.size : 48;
    const reportesDocs = snapReportes
      ? snapReportes.docs
          .map((d) => d.data())
          .filter((r: any) => !r.id?.startsWith('rep-init-') && !r.id?.startsWith('ev-'))
      : [];
    const solicitudesDocs = snapSolicitudes ? snapSolicitudes.docs.map((d) => d.data()) : [];

    const reportesActivos = reportesDocs.filter((r: any) => r.estado === 'activo').length;
    const viajesSolicitados = solicitudesDocs.length;
    const viajesCompletados = solicitudesDocs.filter((s: any) => s.estado === 'completado').length;

    return {
      usuariosConectados: Math.max(1, totalUsuarios),
      reportesActivos,
      viajesSolicitados,
      viajesCompletados,
      mensajesEnviados: 142,
      tiempoPromedioAceptacionMinutos: 3.4,
      solicitudesEmergencia: 0,
      reportesPorZona: [
        { zona: 'Colectora Sur (McDonald\'s)', cantidad: reportesDocs.filter((r: any) => r.ruta === 'vigalondo-mcdonalds').length },
        { zona: 'Justo Vigalondo (B° Malvinas)', cantidad: reportesDocs.filter((r: any) => r.ruta?.includes('vigalondo')).length },
        { zona: 'Zárate Centro / Terminal', cantidad: reportesDocs.filter((r: any) => r.ruta?.includes('zarate')).length },
      ],
      demorasPorHorario: [
        { franja: '06:00 - 09:00', cantidad: 0 },
        { franja: '09:00 - 12:00', cantidad: 0 },
        { franja: '12:00 - 15:00', cantidad: 0 },
        { franja: '15:00 - 18:00', cantidad: 0 },
        { franja: '18:00 - 21:00', cantidad: 0 },
        { franja: '21:00 - 00:00', cantidad: 0 },
      ],
    };
  } catch (e) {
    return {
      usuariosConectados: 1,
      reportesActivos: 0,
      viajesSolicitados: 0,
      viajesCompletados: 0,
      mensajesEnviados: 0,
      tiempoPromedioAceptacionMinutos: 0,
      solicitudesEmergencia: 0,
      reportesPorZona: [],
      demorasPorHorario: [
        { franja: '07:00 - 09:00', cantidad: 0 },
        { franja: '17:00 - 19:00', cantidad: 0 },
      ],
    };
  }
}

// ---------------------------------------------------------------------------
// 7. SISTEMA DE CÓDIGOS DE HABILITACIÓN ÚNICOS EN CLOUD FIRESTORE
// Colección raíz: codigos_habilitacion
// Documento ID: H4K9P2 (código de 6 caracteres garantizado único)
// ---------------------------------------------------------------------------

/**
 * Genera un código aleatorio de 6 caracteres alfanumérico (ej: 8J2K9P)
 */
export function generarCodigoAleatorio(): string {
  const caracteres = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let codigo = '';
  for (let i = 0; i < 6; i++) {
    codigo += caracteres.charAt(Math.floor(Math.random() * caracteres.length));
  }
  return codigo;
}

/**
 * Paso 2: Lógica de Administrador
 * Genera y guarda un código único en Firestore codigos_habilitacion.
 * El ID del documento es el propio código garantizando que nunca se repita.
 */
export async function crearCodigoHabilitacion(tipoVehiculo: 'moto' | 'auto'): Promise<string> {
  await ensureFirebaseAuthSession();
  let codigoUnico = false;
  let codigo = '';

  while (!codigoUnico) {
    codigo = generarCodigoAleatorio();
    const docRef = doc(db, COL_CODIGOS_HABILITACION, codigo);
    try {
      const docSnap = await getDoc(docRef);

      // Si el documento NO existe, significa que el código es 100% único y libre
      if (!docSnap.exists()) {
        codigoUnico = true;
        await setDoc(docRef, {
          codigo,
          usado: false,
          tipoVehiculo: tipoVehiculo,
          creadoEn: Date.now(),
          usadoPor: null,
          fechaCreacion: serverTimestamp(),
        });
        notifyFirestoreSyncHealthy(`${COL_CODIGOS_HABILITACION}/${codigo}`);
      }
    } catch (e) {
      reportFirestorePermissionIssue(e, OperationType.CREATE, `${COL_CODIGOS_HABILITACION}/${codigo}`);
      // Fallback offline resiliente
      codigoUnico = true;
      try {
        await setDoc(docRef, {
          codigo,
          usado: false,
          tipoVehiculo: tipoVehiculo,
          creadoEn: Date.now(),
          usadoPor: null,
        });
      } catch {}
    }
  }

  // Notificar al admin y sistema push
  triggerInAppPushNotification(
    '🔑 Código de Habilitación Generado',
    `Nuevo código ${codigo} generado para ${tipoVehiculo === 'moto' ? 'Moto Taxi' : 'Auto Taxi'}.`,
    'admin',
    { codigo, tipoVehiculo }
  );

  return codigo; // Este es el código que se le entrega al chofer
}

/**
 * Paso 3: Lógica del Chofer
 * Cuando el chofer pega el código en su app:
 * Valida si existe, si no está usado, marca como usado y actualiza su perfil en Firestore.
 */
export async function habilitarChofer(codigoIngresado: string, choferUid: string): Promise<string> {
  const cleanCode = codigoIngresado.trim().toUpperCase();
  if (!cleanCode || cleanCode.length < 4) {
    throw new Error('El código ingresado es demasiado corto o inválido.');
  }

  const activeAuthUid = (await ensureFirebaseAuthSession()) || choferUid;

  const codigoRef = doc(db, COL_CODIGOS_HABILITACION, cleanCode);
  const codigoSnap = await getDoc(codigoRef);

  if (!codigoSnap.exists()) {
    throw new Error('El código de habilitación no es válido.');
  }

  const datosCodigo = codigoSnap.data();

  if (datosCodigo.usado) {
    throw new Error('Este código ya fue utilizado.');
  }

  // 1. Marcamos el código como usado para que nadie más lo use
  await updateDoc(codigoRef, {
    usado: true,
    usadoPor: activeAuthUid,
    actualizadoEn: serverTimestamp(),
  });

  // 2. Habilitamos el perfil del chofer en la colección usuarios
  const usuarioRef = doc(db, COL_USUARIOS, choferUid);
  try {
    await updateDoc(usuarioRef, {
      esChofer: true,
      tipoVehiculo: datosCodigo.tipoVehiculo,
      habilitado: true,
      activo: true,
      ultimaConexion: serverTimestamp(),
    });
  } catch (err) {
    // Si el documento de usuario aún no existía, inicializarlo
    try {
      await setDoc(usuarioRef, {
        uid: choferUid,
        esChofer: true,
        tipoVehiculo: datosCodigo.tipoVehiculo,
        habilitado: true,
        activo: true,
        rol: datosCodigo.tipoVehiculo === 'moto' ? 'chofer_moto' : 'chofer_auto',
        fechaRegistro: serverTimestamp(),
      }, { merge: true });
    } catch (e) {
      console.warn('Update user profile warning:', e);
    }
  }

  // 3. Iniciar sesión y temporizador en vivo para el chofer
  const hours = 12;
  const now = Date.now();
  const endsAt = now + hours * 3600 * 1000;
  saveActiveDriverSession({
    driverId: choferUid,
    driverName: 'Chofer Habilitado UPPA',
    vehicleType: datosCodigo.tipoVehiculo || 'auto',
    vehicleModel: datosCodigo.tipoVehiculo === 'moto' ? 'Moto Habilitada' : 'Auto Taxi Habilitado',
    whatsapp: '',
    zone: 'Zárate ↔ Campana',
    activationCode: cleanCode,
    hoursPaid: hours,
    startsAt: now,
    endsAt,
    isOnline: true,
  });

  // 4. Emitir notificación push en pantalla
  triggerInAppPushNotification(
    '🟢 Chofer Habilitado con Éxito',
    `Código ${cleanCode} activado. Tu servicio de ${datosCodigo.tipoVehiculo === 'moto' ? 'Moto Taxi' : 'Auto Taxi'} ya está visible en el mapa.`,
    'transporte',
    { codigo: cleanCode, choferUid }
  );

  return '¡Tu cuenta ha sido habilitada con éxito para prestar servicio!';
}

/**
 * Escucha en tiempo real de todos los códigos generados (para el panel admin)
 */
export function suscribirCodigosHabilitacion(
  callback: (codigos: any[]) => void
): () => void {
  const colRef = collection(db, COL_CODIGOS_HABILITACION);
  const q = query(colRef, orderBy('creadoEn', 'desc'));
  return subscribeWithAuthResync(
    () =>
      onSnapshot(
        q,
        (snap) => {
          notifyFirestoreSyncHealthy(COL_CODIGOS_HABILITACION);
          const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          callback(list);
        },
        (err) => {
          console.warn('Error onSnapshot codigos_habilitacion:', err);
          reportFirestorePermissionIssue(err, OperationType.LIST, COL_CODIGOS_HABILITACION);
        }
      ),
    COL_CODIGOS_HABILITACION
  );
}

// ---------------------------------------------------------------------------
// 8. SISTEMA DE CALIFICACIÓN DE PRESTADORES Y RANKING EN VIVO (ÚLTIMAS 3 HORAS)
// - Escala: 1 a 5 (1 = Malo, 5 = Muy Bueno)
// - Ranking con lista de los últimos 20 prestadores
// - Publicados solo por 3 horas, renovándose automáticamente con nuevos integrantes
// ---------------------------------------------------------------------------

export const RANKING_WINDOW_MS = 3 * 60 * 60 * 1000; // 3 horas

export function getCalificacionInfo(puntuacion: number): {
  label: string;
  badgeClass: string;
  stars: string;
  description: string;
} {
  switch (puntuacion) {
    case 5:
      return {
        label: 'Muy Bueno',
        badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40',
        stars: '★★★★★',
        description: 'Puntaje máximo de excelencia y puntualidad',
      };
    case 4:
      return {
        label: 'Bueno',
        badgeClass: 'bg-cyan-500/20 text-cyan-300 border-cyan-400/40',
        stars: '★★★★☆',
        description: 'Servicio satisfactorio y viaje correcto',
      };
    case 3:
      return {
        label: 'Regular',
        badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-400/40',
        stars: '★★★☆☆',
        description: 'Servicio estándar con aspectos a mejorar',
      };
    case 2:
      return {
        label: 'Insuficiente',
        badgeClass: 'bg-orange-500/20 text-orange-300 border-orange-400/40',
        stars: '★★☆☆☆',
        description: 'Inconvenientes o demoras en el servicio',
      };
    case 1:
    default:
      return {
        label: 'Malo',
        badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-400/40',
        stars: '★☆☆☆☆',
        description: 'Deficiente o sin cumplir lo acordado',
      };
  }
}

// Calificaciones 100% Reales dentro de la ventana de 3 horas (sin datos simulados)
const MOCK_INITIAL_RATINGS: CalificacionChoferFirestore[] = [];

const ratingsBroadcastChannel = typeof window !== 'undefined' && 'BroadcastChannel' in window
  ? new BroadcastChannel('uppa_calificaciones_ranking')
  : null;

export async function calificarChofer(data: {
  driverId: string;
  driverName: string;
  pasajeroId: string;
  pasajeroNombre: string;
  rolCalificador?: 'pasajero' | 'viajante' | string;
  solicitudId?: string;
  puntuacion: 1 | 2 | 3 | 4 | 5;
  comentario?: string;
}): Promise<CalificacionChoferFirestore> {
  const now = Date.now();
  const id = `cal-${now}_${Math.random().toString(36).substring(2, 6)}`;
  const calificacion: CalificacionChoferFirestore = {
    id,
    driverId: data.driverId,
    driverName: data.driverName,
    pasajeroId: data.pasajeroId,
    pasajeroNombre: data.pasajeroNombre,
    ...(data.rolCalificador ? { rolCalificador: data.rolCalificador } : {}),
    ...(data.solicitudId ? { solicitudId: data.solicitudId } : {}),
    puntuacion: data.puntuacion,
    comentario: data.comentario?.trim() || '',
    timestamp: now,
    expiresAt: now + RANKING_WINDOW_MS, // 3 horas exactas
  };

  // Guardar en caché local
  try {
    const cached = getCached<CalificacionChoferFirestore[]>('calificaciones_chofer', MOCK_INITIAL_RATINGS);
    setCached('calificaciones_chofer', [calificacion, ...cached.filter((c) => c.id !== id)]);
  } catch {}

  // Broadcast local & cross-tab
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('uppa_calificaciones_local_update', { detail: { calificacion } })
      );
    }
    ratingsBroadcastChannel?.postMessage({
      type: 'NEW_CALIFICACION',
      calificacion,
    });
  } catch {}

  // Guardar en Firestore
  try {
    const authUid = await ensureFirebaseAuthSession();
    const docRef = doc(db, COL_CALIFICACIONES, id);
    await setDoc(docRef, {
      ...calificacion,
      authUid: authUid || null,
      fechaCreacion: serverTimestamp(),
    });
    notifyFirestoreSyncHealthy(`${COL_CALIFICACIONES}/${id}`);
  } catch (e) {
    console.warn('Firestore calificarChofer notice (resilient write active):', e);
    reportFirestorePermissionIssue(e, OperationType.CREATE, `${COL_CALIFICACIONES}/${id}`);
  }

  // Notificar
  const calInfo = getCalificacionInfo(data.puntuacion);
  const rolLabel = data.rolCalificador === 'viajante' ? 'Viajante' : 'Pasajero';
  triggerInAppPushNotification(
    `⭐ Nueva Calificación a ${data.driverName}`,
    `Calificado como "${calInfo.label}" (${data.puntuacion}/5) por ${data.pasajeroNombre} (${rolLabel}).`,
    'transporte',
    { calificacion }
  );

  return calificacion;
}

export function computeDriverAverageRating(
  calificaciones: CalificacionChoferFirestore[],
  identifiers: {
    id?: string | null;
    userId?: string | null;
    driverId?: string | null;
    driverName?: string | null;
  }
): { average: number; count: number } {
  if (!calificaciones || calificaciones.length === 0) {
    return { average: 0, count: 0 };
  }

  const candidateIds = new Set<string>();
  [identifiers.id, identifiers.userId, identifiers.driverId].forEach((raw) => {
    const clean = (raw || '').trim();
    if (clean && clean !== 'chofer' && clean !== 'prestador uppa') {
      candidateIds.add(clean);
    }
  });
  const cleanName = (identifiers.driverName || '').trim().toLowerCase();
  const hasUsableName = Boolean(cleanName && cleanName !== 'prestador uppa' && cleanName !== 'chofer');

  if (candidateIds.size === 0 && !hasUsableName) {
    return { average: 0, count: 0 };
  }

  const seenIds = new Set<string>();
  let sum = 0;
  let count = 0;

  for (const cal of calificaciones) {
    if (!cal || typeof cal.puntuacion !== 'number' || cal.puntuacion < 1 || cal.puntuacion > 5) {
      continue;
    }
    if (cal.id && seenIds.has(cal.id)) continue;

    const calDriverId = (cal.driverId || '').trim();
    const calDriverName = (cal.driverName || '').trim().toLowerCase();
    const idMatch = Boolean(calDriverId && candidateIds.has(calDriverId));
    const nameMatch = Boolean(hasUsableName && calDriverName && calDriverName === cleanName);

    if (idMatch || nameMatch) {
      if (cal.id) seenIds.add(cal.id);
      sum += cal.puntuacion;
      count += 1;
    }
  }

  if (count === 0) {
    return { average: 0, count: 0 };
  }

  return {
    average: Math.round((sum / count) * 10) / 10,
    count,
  };
}

function filterTopRanking3Hours(list: CalificacionChoferFirestore[]): CalificacionChoferFirestore[] {
  const now = Date.now();
  const valid3Hours = list.filter((item) => now - item.timestamp < RANKING_WINDOW_MS);
  const sorted = [...valid3Hours].sort((a, b) => {
    if (a.puntuacion !== b.puntuacion) {
      return b.puntuacion - a.puntuacion;
    }
    return b.timestamp - a.timestamp;
  });
  return sorted.slice(0, 20);
}

export function subscribeToCalificacionesChofer(
  callback: (calificaciones: CalificacionChoferFirestore[]) => void,
  onError?: (err: any) => void
): () => void {
  const initialRaw = getCached<CalificacionChoferFirestore[]>(
    'calificaciones_chofer',
    MOCK_INITIAL_RATINGS
  );

  return subscribeShared<CalificacionChoferFirestore[]>(
    'col_calificaciones_all',
    (emit, emitError) => {
      let currentList = initialRaw;

      const applyIncomingCal = (cal?: CalificacionChoferFirestore) => {
        if (!cal) return;
        currentList = [cal, ...currentList.filter((c) => c.id !== cal.id)];
        setCached('calificaciones_chofer', currentList);
        emit(currentList);
      };

      const handleBroadcast = (event: MessageEvent) => {
        if (event.data?.type === 'NEW_CALIFICACION') {
          applyIncomingCal(event.data.calificacion as CalificacionChoferFirestore);
        }
      };

      const handleLocalUpdate = (event: Event) => {
        const detail = (event as CustomEvent<{ calificacion?: CalificacionChoferFirestore }>).detail;
        if (detail?.calificacion) {
          applyIncomingCal(detail.calificacion);
        }
      };

      if (ratingsBroadcastChannel) {
        ratingsBroadcastChannel.addEventListener('message', handleBroadcast);
      }
      if (typeof window !== 'undefined') {
        window.addEventListener('uppa_calificaciones_local_update', handleLocalUpdate);
      }

      const colRef = collection(db, COL_CALIFICACIONES);
      const q = query(colRef, orderBy('timestamp', 'desc'));

      const unsub = subscribeWithAuthResync(
        () =>
          onSnapshot(
            q,
            (snap) => {
              notifyFirestoreSyncHealthy(COL_CALIFICACIONES);
              const list = snap.docs.map((d) => ({
                id: d.id,
                ...(d.data() as Omit<CalificacionChoferFirestore, 'id'>),
              }));
              currentList = list;
              setCached('calificaciones_chofer', list);
              emit(list);
            },
            (err) => {
              console.warn('Firestore calificaciones subscription offline/notice:', err);
              reportFirestorePermissionIssue(err, OperationType.LIST, COL_CALIFICACIONES);
              emitError(err);
              emit(currentList);
            }
          ),
        COL_CALIFICACIONES
      );

      return () => {
        if (ratingsBroadcastChannel) {
          ratingsBroadcastChannel.removeEventListener('message', handleBroadcast);
        }
        if (typeof window !== 'undefined') {
          window.removeEventListener('uppa_calificaciones_local_update', handleLocalUpdate);
        }
        unsub();
      };
    },
    callback,
    onError,
    initialRaw
  );
}

export function subscribeToRankingChoferes(
  callback: (ranking: CalificacionChoferFirestore[]) => void,
  onError?: (err: any) => void
): () => void {
  return subscribeToCalificacionesChofer(
    (all) => callback(filterTopRanking3Hours(all)),
    onError
  );
}

// ---------------------------------------------------------------------------
// 9. PRESENCIA EN TIEMPO REAL DE PERSONAS CONECTADAS (Línea 228 En Vivo)
// ---------------------------------------------------------------------------
const PRESENCE_DOC_ID = 'presencia_en_vivo';
const PRESENCE_TTL_MS = 90 * 1000; // 90s de ventana activa por sesión conectada
const PRESENCE_HEARTBEAT_MS = 25 * 1000; // Latido cada 25s

const presenceBroadcastChannel =
  typeof window !== 'undefined' && 'BroadcastChannel' in window
    ? new BroadcastChannel('uppa_live_presence')
    : null;

export function subscribeToConnectedUsersPresence(
  presenceKey: string,
  callback: (connectedCount: number) => void
): () => void {
  const safeKey =
    String(presenceKey || 'visitante')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 64) || 'visitante';

  let disposed = false;
  let remoteSessions: Record<string, number> = {};
  let localSessions: Record<string, number> = getCached<Record<string, number>>('live_presence', {});
  let lastEmittedCount = -1;

  const emitCount = () => {
    if (disposed) return;
    const now = Date.now();
    const activeKeys = new Set<string>([safeKey]);

    const addValid = (map: Record<string, any>) => {
      if (!map || typeof map !== 'object') return;
      for (const [k, rawTs] of Object.entries(map)) {
        const ts = typeof rawTs === 'number' ? rawTs : Number(rawTs);
        if (Number.isFinite(ts) && ts > 0 && now - ts < PRESENCE_TTL_MS) {
          activeKeys.add(k);
        }
      }
    };

    addValid(localSessions);
    addValid(remoteSessions);

    const nextCount = Math.max(1, activeKeys.size);
    if (nextCount !== lastEmittedCount) {
      lastEmittedCount = nextCount;
      callback(nextCount);
    }
  };

  const pruneLocal = () => {
    const now = Date.now();
    const cleaned: Record<string, number> = {};
    for (const [k, ts] of Object.entries(localSessions)) {
      if (typeof ts === 'number' && ts > 0 && now - ts < PRESENCE_TTL_MS) {
        cleaned[k] = ts;
      }
    }
    localSessions = cleaned;
    setCached('live_presence', cleaned);
  };

  const sendHeartbeat = async () => {
    if (disposed) return;
    const now = Date.now();
    localSessions = { ...localSessions, [safeKey]: now };
    pruneLocal();
    emitCount();

    try {
      presenceBroadcastChannel?.postMessage({
        type: 'PRESENCE_HEARTBEAT',
        key: safeKey,
        ts: now,
      });
    } catch {}

    try {
      const uid = await ensureFirebaseAuthSession();
      if (!uid || disposed) return;
      const docRef = doc(db, COL_SALAS_CHAT, PRESENCE_DOC_ID);
      await setDoc(
        docRef,
        {
          salaId: PRESENCE_DOC_ID,
          activa: true,
          sessions: {
            [safeKey]: now,
          },
        },
        { merge: true }
      );
    } catch {
      // Silencioso: no disparar banner si auth anónima u offline está pendiente
    }
  };

  const handleLeave = () => {
    const updated = { ...localSessions };
    delete updated[safeKey];
    localSessions = updated;
    setCached('live_presence', updated);

    try {
      presenceBroadcastChannel?.postMessage({
        type: 'PRESENCE_LEAVE',
        key: safeKey,
      });
    } catch {}

    if (auth.currentUser) {
      try {
        const docRef = doc(db, COL_SALAS_CHAT, PRESENCE_DOC_ID);
        updateDoc(docRef, {
          [`sessions.${safeKey}`]: deleteField(),
        }).catch(() => {});
      } catch {}
    }
  };

  const handleBroadcast = (event: MessageEvent) => {
    if (event.data?.type === 'PRESENCE_HEARTBEAT' && event.data?.key) {
      localSessions = {
        ...localSessions,
        [String(event.data.key)]: Number(event.data.ts) || Date.now(),
      };
      emitCount();
    } else if (event.data?.type === 'PRESENCE_LEAVE' && event.data?.key) {
      const updated = { ...localSessions };
      delete updated[String(event.data.key)];
      localSessions = updated;
      emitCount();
    }
  };

  if (presenceBroadcastChannel) {
    presenceBroadcastChannel.addEventListener('message', handleBroadcast);
  }

  const handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      sendHeartbeat();
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', handleLeave);
  }

  emitCount();
  sendHeartbeat();

  const heartbeatInterval = setInterval(sendHeartbeat, PRESENCE_HEARTBEAT_MS);
  const cleanupTickInterval = setInterval(() => {
    pruneLocal();
    emitCount();
  }, 10000);

  let activeSnapshotUnsub: (() => void) | null = null;
  const attachSnapshot = () => {
    if (disposed || !auth.currentUser) return;
    if (activeSnapshotUnsub) {
      try {
        activeSnapshotUnsub();
      } catch {}
      activeSnapshotUnsub = null;
    }
    const docRef = doc(db, COL_SALAS_CHAT, PRESENCE_DOC_ID);
    activeSnapshotUnsub = onSnapshot(
      docRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          if (data?.sessions && typeof data.sessions === 'object') {
            remoteSessions = data.sessions as Record<string, number>;
          }
        }
        emitCount();
      },
      () => {
        // Fallback silencioso a presencia local
        emitCount();
      }
    );
  };

  ensureFirebaseAuthSession()
    .then((uid) => {
      if (!disposed && uid) {
        attachSnapshot();
      }
    })
    .catch(() => {});

  const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
    if (!disposed && fbUser) {
      attachSnapshot();
      sendHeartbeat();
    }
  });

  return () => {
    disposed = true;
    clearInterval(heartbeatInterval);
    clearInterval(cleanupTickInterval);
    unsubAuth();
    if (activeSnapshotUnsub) {
      try {
        activeSnapshotUnsub();
      } catch {}
    }
    if (presenceBroadcastChannel) {
      presenceBroadcastChannel.removeEventListener('message', handleBroadcast);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', handleLeave);
    }
    handleLeave();
  };
}

// ============================================================================
// VIAJES PROGRAMADOS EN SEGUNDO PLANO & VIAJE COMPARTIDO (ROL VIAJANTE)
// ============================================================================

export const VIAJE_PROGRAMADO_TIMEOUT_MS = 20 * 60 * 1000; // 20 minutos desde que el Viajante lo guardó

export function resolveViajeProgramadoCreatedMs(vp: ViajeProgramadoFirestore): number {
  const raw = vp.creadoEn;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (raw && typeof (raw as { seconds?: unknown }).seconds === 'number') {
    return (raw as { seconds: number }).seconds * 1000;
  }
  const upd = vp.actualizadoEn;
  if (typeof upd === 'number' && Number.isFinite(upd) && upd > 0) return upd;
  return 0;
}

export function isViajeProgramadoExpired(
  vp: ViajeProgramadoFirestore,
  nowMs: number = Date.now()
): boolean {
  if (vp.estado === 'cancelado' || vp.estado === 'completado') return true;
  const createdMs = resolveViajeProgramadoCreatedMs(vp);
  if (!createdMs) return false;
  return nowMs - createdMs >= VIAJE_PROGRAMADO_TIMEOUT_MS;
}

export function getViajeProgramadoRemainingSeconds(
  vp: ViajeProgramadoFirestore,
  nowMs: number = Date.now()
): number {
  const createdMs = resolveViajeProgramadoCreatedMs(vp);
  if (!createdMs) return 20 * 60;
  return Math.max(0, Math.ceil((createdMs + VIAJE_PROGRAMADO_TIMEOUT_MS - nowMs) / 1000));
}

const attemptedExpireViajeIds = new Set<string>();

async function purgeExpiredViajesProgramados(
  list: ViajeProgramadoFirestore[]
): Promise<ViajeProgramadoFirestore[]> {
  const now = Date.now();
  const expiredIds = list
    .filter(
      (vp) =>
        vp.estado !== 'cancelado' &&
        vp.estado !== 'completado' &&
        isViajeProgramadoExpired(vp, now)
    )
    .map((vp) => vp.id);

  if (expiredIds.length === 0) return list;

  const expiredSet = new Set(expiredIds);
  const patch: Partial<ViajeProgramadoFirestore> = {
    estado: 'cancelado',
    actualizadoEn: now,
  };
  const updatedList = list.map((vp) => (expiredSet.has(vp.id) ? { ...vp, ...patch } : vp));
  try {
    setCached('viajes_programados', updatedList);
  } catch {}

  for (const viajeId of expiredIds) {
    if (attemptedExpireViajeIds.has(viajeId)) continue;
    attemptedExpireViajeIds.add(viajeId);

    try {
      viajesProgramadosBroadcastChannel?.postMessage({
        type: 'UPDATE_VIAJE_PROGRAMADO',
        viajeId,
        patch,
      });
    } catch {}

    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(
          new CustomEvent('uppa-viajes-programados-local-sync', {
            detail: { viajeId, patch },
          })
        );
      } catch {}
    }

    try {
      await ensureFirebaseAuthSession();
      await updateDoc(doc(db, COL_VIAJES_PROGRAMADOS, viajeId), { ...patch });
    } catch {}
  }

  return updatedList;
}

const viajesProgramadosBroadcastChannel =
  typeof window !== 'undefined' && 'BroadcastChannel' in window
    ? new BroadcastChannel('uppa_viajes_programados')
    : null;

export function subscribeToViajesProgramados(
  callback: (viajes: ViajeProgramadoFirestore[]) => void,
  onError?: (err: any) => void
): () => void {
  const initialViajes = getCached<ViajeProgramadoFirestore[]>('viajes_programados', []);

  return subscribeShared<ViajeProgramadoFirestore[]>(
    'col_viajes_programados',
    (emit, emitError) => {
      let currentViajes = initialViajes;

      const emitList = (next: ViajeProgramadoFirestore[]) => {
        currentViajes = next;
        setCached('viajes_programados', next);
        emit(next);
      };

      purgeExpiredViajesProgramados(currentViajes)
        .then((cleaned) => {
          if (cleaned !== currentViajes) emitList(cleaned);
        })
        .catch(() => {});

      const expirySweepTimer = setInterval(() => {
        const latest = getCached<ViajeProgramadoFirestore[]>('viajes_programados', currentViajes);
        purgeExpiredViajesProgramados(latest)
          .then((cleaned) => {
            if (cleaned !== latest) emitList(cleaned);
          })
          .catch(() => {});
      }, 30000);

      const handleBroadcast = (event: MessageEvent) => {
        const prev = getCached<ViajeProgramadoFirestore[]>('viajes_programados', currentViajes);
        if (event.data?.type === 'NEW_VIAJE_PROGRAMADO' && event.data.viaje) {
          const incoming = event.data.viaje as ViajeProgramadoFirestore;
          emitList([incoming, ...prev.filter((v) => v.id !== incoming.id)]);
        } else if (
          event.data?.type === 'UPDATE_VIAJE_PROGRAMADO' &&
          event.data.viajeId &&
          event.data.patch
        ) {
          emitList(
            prev.map((v) =>
              v.id === event.data.viajeId ? { ...v, ...event.data.patch } : v
            )
          );
        }
      };

      if (viajesProgramadosBroadcastChannel) {
        viajesProgramadosBroadcastChannel.addEventListener('message', handleBroadcast);
      }

      const handleLocalSync = (ev: Event) => {
        const detail = (ev as CustomEvent).detail as {
          viaje?: ViajeProgramadoFirestore;
          viajeId?: string;
          patch?: Partial<ViajeProgramadoFirestore>;
        } | null;
        if (!detail) return;
        const prev = getCached<ViajeProgramadoFirestore[]>('viajes_programados', currentViajes);
        if (detail.viaje) {
          emitList([detail.viaje, ...prev.filter((v) => v.id !== detail.viaje!.id)]);
        } else if (detail.viajeId && detail.patch) {
          emitList(prev.map((v) => (v.id === detail.viajeId ? { ...v, ...detail.patch } : v)));
        }
      };

      if (typeof window !== 'undefined') {
        window.addEventListener('uppa-viajes-programados-local-sync', handleLocalSync);
      }

      const colRef = collection(db, COL_VIAJES_PROGRAMADOS);
      const q = query(colRef, orderBy('creadoEn', 'desc'), limitToLast(60));

      const unsubFirestore = subscribeWithAuthResync(
        () =>
          onSnapshot(
            q,
            (snapshot) => {
              notifyFirestoreSyncHealthy(COL_VIAJES_PROGRAMADOS);
              const list: ViajeProgramadoFirestore[] = snapshot.docs.map((d) => ({
                id: d.id,
                ...(d.data() as Omit<ViajeProgramadoFirestore, 'id'>),
              }));
              emitList(list);
              purgeExpiredViajesProgramados(list)
                .then((cleaned) => {
                  if (cleaned !== list) emitList(cleaned);
                })
                .catch(() => {});
            },
            (err) => {
              console.warn('Firestore viajes_programados onSnapshot fallback:', err);
              reportFirestorePermissionIssue(err, OperationType.LIST, COL_VIAJES_PROGRAMADOS);
              emitError(err);
              emit(getCached<ViajeProgramadoFirestore[]>('viajes_programados', currentViajes));
            }
          ),
        COL_VIAJES_PROGRAMADOS
      );

      return () => {
        clearInterval(expirySweepTimer);
        if (viajesProgramadosBroadcastChannel) {
          viajesProgramadosBroadcastChannel.removeEventListener('message', handleBroadcast);
        }
        if (typeof window !== 'undefined') {
          window.removeEventListener('uppa-viajes-programados-local-sync', handleLocalSync);
        }
        unsubFirestore();
      };
    },
    callback,
    onError,
    initialViajes
  );
}

export async function crearViajeProgramado(data: {
  viajanteId: string;
  viajanteNombre: string;
  viajanteDni?: string;
  viajanteTelefono?: string;
  viajanteSosTelefono?: string;
  direccionEspera?: string;
  origen: string;
  destino: string;
  origenCoords?: { lat: number; lng: number } | null;
  destinoCoords?: { lat: number; lng: number } | null;
  fecha: string;
  hora: string;
  diaSemana?: string;
  publicadoSegundoPlano?: boolean;
  viajeCompartido?: boolean;
  viajeLaboral?: boolean;
  empresaDestino?: string;
  notas?: string;
}): Promise<ViajeProgramadoFirestore> {
  const localId = `vp-${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const now = Date.now();
  const diaSemana = (data.diaSemana || getSpanishDayOfWeek(data.fecha)).trim();
  const cleanViajanteDni = normalizeDni(data.viajanteDni);
  const cleanViajanteSos = normalizeSosPhone(data.viajanteSosTelefono);
  const resolvedWaitingAddress = (data.direccionEspera || data.origen || '').trim();
  const cleanEmpresaDestino = (data.empresaDestino || '').trim() || null;
  const allowViajeCompartido = data.viajeCompartido !== false;

  const [authUid, resolvedDestCoords] = await Promise.all([
    ensureFirebaseAuthSession().catch(() => null),
    data.destinoCoords
      ? Promise.resolve(data.destinoCoords)
      : resolveCoordsFromLocationText(data.destino).catch(() => inferCoordsFromLocationText(data.destino)),
  ]);

  const resolvedOrigCoords =
    data.origenCoords || inferCoordsFromLocationText(resolvedWaitingAddress) || null;

  const nuevoViaje: ViajeProgramadoFirestore = {
    id: localId,
    viajanteId: data.viajanteId,
    authUid: authUid || null,
    viajanteNombre: data.viajanteNombre.trim(),
    ...(cleanViajanteDni ? { viajanteDni: cleanViajanteDni } : {}),
    viajanteTelefono: data.viajanteTelefono || '',
    viajanteSosTelefono: cleanViajanteSos || null,
    direccionEspera: resolvedWaitingAddress,
    origen: resolvedWaitingAddress,
    destino: data.destino.trim(),
    origenCoords: resolvedOrigCoords,
    destinoCoords: resolvedDestCoords || null,
    fecha: data.fecha.trim(),
    hora: data.hora.trim(),
    diaSemana,
    publicadoSegundoPlano: allowViajeCompartido && data.publicadoSegundoPlano !== false,
    viajeCompartido: allowViajeCompartido,
    viajeLaboral: Boolean(data.viajeLaboral || cleanEmpresaDestino),
    empresaDestino: cleanEmpresaDestino,
    estado: 'activo',
    solicitudVinculadaId: null,
    pasajeroVinculadoNombre: null,
    notas: data.notas?.trim() || '',
    propuestaViajanteId: null,
    propuestaViajanteNombre: null,
    propuestaEstado: null,
    creadoEn: now,
    actualizadoEn: now,
  };

  try {
    const prev = getCached<ViajeProgramadoFirestore[]>('viajes_programados', []);
    setCached('viajes_programados', [nuevoViaje, ...prev.filter((v) => v.id !== localId)]);
  } catch {}

  try {
    viajesProgramadosBroadcastChannel?.postMessage({
      type: 'NEW_VIAJE_PROGRAMADO',
      viaje: nuevoViaje,
    });
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('uppa-viajes-programados-local-sync', {
          detail: { viaje: nuevoViaje },
        })
      );
    } catch {}
  }

  try {
    const docRef = doc(db, COL_VIAJES_PROGRAMADOS, localId);
    await setDoc(docRef, {
      ...nuevoViaje,
      creadoEn: now,
      actualizadoEn: now,
    });
    notifyFirestoreSyncHealthy(`${COL_VIAJES_PROGRAMADOS}/${localId}`);
  } catch (err) {
    console.warn('Firestore crearViajeProgramado notice:', err);
    reportFirestorePermissionIssue(err, OperationType.CREATE, `${COL_VIAJES_PROGRAMADOS}/${localId}`);
  }

  return nuevoViaje;
}

export async function cancelarViajeProgramado(viajeId: string): Promise<void> {
  if (!viajeId) return;
  const now = Date.now();
  const patch: Partial<ViajeProgramadoFirestore> = {
    estado: 'cancelado',
    actualizadoEn: now,
  };

  try {
    const prev = getCached<ViajeProgramadoFirestore[]>('viajes_programados', []);
    setCached(
      'viajes_programados',
      prev.map((v) => (v.id === viajeId ? { ...v, ...patch } : v))
    );
  } catch {}

  try {
    viajesProgramadosBroadcastChannel?.postMessage({
      type: 'UPDATE_VIAJE_PROGRAMADO',
      viajeId,
      patch,
    });
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('uppa-viajes-programados-local-sync', {
          detail: { viajeId, patch },
        })
      );
    } catch {}
  }

  try {
    await ensureFirebaseAuthSession();
    await updateDoc(doc(db, COL_VIAJES_PROGRAMADOS, viajeId), {
      ...patch,
    });
    notifyFirestoreSyncHealthy(`${COL_VIAJES_PROGRAMADOS}/${viajeId}`);
  } catch (err) {
    console.warn('Firestore cancelarViajeProgramado notice:', err);
    reportFirestorePermissionIssue(err, OperationType.UPDATE, `${COL_VIAJES_PROGRAMADOS}/${viajeId}`);
  }
}

/**
 * Vincula a un Viajante con una solicitud "Viaje Compartido" publicada por un Pasajero,
 * calculando el orden óptimo de recogida (quién buscar primero) y marcando el viaje programado como emparejado.
 * El Pasajero conserva exclusivamente el código de viaje para validar con el prestador.
 */
export async function vincularViajeCompartido(params: {
  solicitudId: string;
  viajanteId: string;
  viajanteNombre: string;
  viajanteDni?: string;
  viajanteTelefono?: string;
  viajanteSosTelefono?: string;
  viajanteOrigen: string;
  viajanteDestino?: string;
  viajanteCoords?: { lat: number; lng: number } | null;
  viajeProgramadoId?: string | null;
  driverCoords?: { lat: number; lng: number } | null;
}): Promise<SolicitudTransporteFirestore | null> {
  const cachedSols = getCached<SolicitudTransporteFirestore[]>('solicitudes', MOCK_INITIAL_SOLICITUDES);
  let targetSol = cachedSols.find((s) => s.id === params.solicitudId) || null;

  try {
    const snap = await getDoc(doc(db, COL_SOLICITUDES, params.solicitudId));
    if (snap.exists()) {
      targetSol = { id: snap.id, ...(snap.data() as Omit<SolicitudTransporteFirestore, 'id'>) };
    }
  } catch {}

  if (!targetSol) {
    throw new Error('No se encontró la publicación de viaje compartido.');
  }
  if (!targetSol.viajeCompartido) {
    throw new Error('Esta solicitud es privada y no fue publicada como Viaje Compartido.');
  }
  if (targetSol.tipoVehiculoRequerido !== 'auto') {
    throw new Error('El Viaje Compartido solo se puede vincular en pedidos de Auto Taxi.');
  }
  if (isSolicitudExpired(targetSol)) {
    throw new Error('Esta publicación de viaje compartido ya expiró.');
  }
  if (
    targetSol.estado === 'completado' ||
    targetSol.estado === 'cancelado' ||
    targetSol.estado === 'anulado'
  ) {
    throw new Error(`Este viaje ya se encuentra ${targetSol.estado}.`);
  }
  if (targetSol.viajanteId && targetSol.viajanteId !== params.viajanteId) {
    throw new Error(`Este viaje compartido ya fue vinculado por ${targetSol.viajanteNombre || 'otro viajante'}.`);
  }

  let resolvedViajanteDni = normalizeDni(params.viajanteDni);
  let resolvedViajanteSos =
    params.viajanteSosTelefono !== undefined
      ? normalizeSosPhone(params.viajanteSosTelefono)
      : '';
  if ((!resolvedViajanteDni || params.viajanteSosTelefono === undefined) && params.viajeProgramadoId) {
    try {
      const prevVp = getCached<ViajeProgramadoFirestore[]>('viajes_programados', []);
      const matchingVp = prevVp.find((v) => v.id === params.viajeProgramadoId);
      if (!resolvedViajanteDni && matchingVp?.viajanteDni) {
        resolvedViajanteDni = normalizeDni(matchingVp.viajanteDni);
      }
      if (params.viajanteSosTelefono === undefined && matchingVp?.viajanteSosTelefono) {
        resolvedViajanteSos = normalizeSosPhone(matchingVp.viajanteSosTelefono);
      }
    } catch {}
  }

  const analysis = analyzeOptimalPickupOrder({
    pasajeroNombre: targetSol.nombrePasajero,
    pasajeroOrigen: targetSol.origen,
    pasajeroCoords: targetSol.origenCoords,
    viajanteNombre: params.viajanteNombre,
    viajanteOrigen: params.viajanteOrigen,
    viajanteCoords: params.viajanteCoords,
    destino: targetSol.destino,
    destinoCoords: targetSol.destinoCoords,
    driverCoords: params.driverCoords || null,
  });

  const now = Date.now();
  const solPatch: Partial<SolicitudTransporteFirestore> = {
    viajanteId: params.viajanteId,
    viajanteNombre: params.viajanteNombre,
    viajanteDni: resolvedViajanteDni || null,
    viajanteTelefono: params.viajanteTelefono || '',
    viajanteSosTelefono: resolvedViajanteSos || null,
    viajanteOrigen: params.viajanteOrigen,
    viajanteDestino: params.viajanteDestino || targetSol.destino,
    viajanteCoords: params.viajanteCoords || null,
    viajanteLinkedAt: now,
    viajeProgramadoId: params.viajeProgramadoId || null,
    ordenRecogidaSugerido: analysis.ordenSugerido,
    razonOrdenRecogida: analysis.razon,
    ahorroEstimadoKm: analysis.ahorroEstimadoKm,
    viajanteSubioVehiculo: false,
    viajanteSubioVehiculoEn: null,
  };

  setCached(
    'solicitudes',
    cachedSols.map((s) => (s.id === params.solicitudId ? { ...s, ...solPatch } : s))
  );

  try {
    solicitudesBroadcastChannel?.postMessage({
      type: 'UPDATE_SOLICITUD',
      solicitudId: params.solicitudId,
      patch: solPatch,
    });
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('uppa-solicitudes-local-sync', {
          detail: { solicitudId: params.solicitudId, patch: solPatch },
        })
      );
    } catch {}
  }

  try {
    await ensureFirebaseAuthSession();
    await updateDoc(doc(db, COL_SOLICITUDES, params.solicitudId), {
      ...solPatch,
      actualizadoEn: serverTimestamp(),
    });
    notifyFirestoreSyncHealthy(`${COL_SOLICITUDES}/${params.solicitudId}`);
  } catch (err) {
    console.warn('Firestore vincularViajeCompartido solicitud update notice:', err);
    reportFirestorePermissionIssue(err, OperationType.UPDATE, `${COL_SOLICITUDES}/${params.solicitudId}`);
  }

  // Si usó un Viaje Programado, marcarlo como emparejado
  if (params.viajeProgramadoId) {
    const vpPatch: Partial<ViajeProgramadoFirestore> = {
      estado: 'emparejado',
      solicitudVinculadaId: params.solicitudId,
      pasajeroVinculadoNombre: targetSol.nombrePasajero,
      actualizadoEn: now,
    };
    try {
      const prevVp = getCached<ViajeProgramadoFirestore[]>('viajes_programados', []);
      setCached(
        'viajes_programados',
        prevVp.map((v) => (v.id === params.viajeProgramadoId ? { ...v, ...vpPatch } : v))
      );
      viajesProgramadosBroadcastChannel?.postMessage({
        type: 'UPDATE_VIAJE_PROGRAMADO',
        viajeId: params.viajeProgramadoId,
        patch: vpPatch,
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('uppa-viajes-programados-local-sync', {
            detail: { viajeId: params.viajeProgramadoId, patch: vpPatch },
          })
        );
      }
      await updateDoc(doc(db, COL_VIAJES_PROGRAMADOS, params.viajeProgramadoId), vpPatch);
    } catch {}
  }

  triggerInAppPushNotification(
    '🤝 ¡Viaje Compartido Vinculado!',
    `${params.viajanteNombre} se sumó al viaje de ${targetSol.nombrePasajero}. Orden óptimo: 1° buscar a ${analysis.primerPunto.nombre} ➔ 2° ${analysis.segundoPunto.nombre}.`,
    'transporte',
    { solicitudId: params.solicitudId, viajanteId: params.viajanteId }
  );

  return { ...targetSol, ...solPatch };
}

function broadcastViajeProgramadoPatch(
  viajeId: string,
  patch: Partial<ViajeProgramadoFirestore>
): void {
  try {
    const prevVp = getCached<ViajeProgramadoFirestore[]>('viajes_programados', []);
    setCached(
      'viajes_programados',
      prevVp.map((v) => (v.id === viajeId ? { ...v, ...patch } : v))
    );
  } catch {}

  try {
    viajesProgramadosBroadcastChannel?.postMessage({
      type: 'UPDATE_VIAJE_PROGRAMADO',
      viajeId,
      patch,
    });
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('uppa-viajes-programados-local-sync', {
          detail: { viajeId, patch },
        })
      );
    } catch {}
  }
}

/**
 * Paso 1 del acuerdo mutuo Viajante ↔ Viajante:
 * Un usuario con rol "Viajante" propone compartir Auto Taxi a otro "Viajante" con destino GPS compatible.
 */
export async function proponerViajeEntreViajantes(params: {
  targetViajeProgramadoId: string;
  proponenteId: string;
  proponenteNombre: string;
  proponenteDni?: string;
  proponenteTelefono?: string;
  proponenteSosTelefono?: string;
  proponenteOrigen: string;
  proponenteDestino: string;
  proponenteCoords?: { lat: number; lng: number } | null;
  proponenteDestCoords?: { lat: number; lng: number } | null;
  proponenteVpId?: string | null;
  proponenteViajeLaboral?: boolean;
  proponenteEmpresaDestino?: string | null;
  matchScore?: number;
  distanciaDestinoKm?: number | null;
}): Promise<ViajeProgramadoFirestore | null> {
  if (!params.targetViajeProgramadoId) return null;
  const cachedVp = getCached<ViajeProgramadoFirestore[]>('viajes_programados', []);
  let targetVp = cachedVp.find((v) => v.id === params.targetViajeProgramadoId) || null;

  try {
    const snap = await getDoc(doc(db, COL_VIAJES_PROGRAMADOS, params.targetViajeProgramadoId));
    if (snap.exists()) {
      targetVp = { id: snap.id, ...(snap.data() as Omit<ViajeProgramadoFirestore, 'id'>) };
    }
  } catch {}

  if (!targetVp) {
    throw new Error('No se encontró el viaje programado del otro Viajante.');
  }
  if (targetVp.viajeCompartido === false || targetVp.estado !== 'activo') {
    throw new Error('Este viaje ya no está disponible para Viaje Compartido.');
  }
  if (
    targetVp.propuestaEstado === 'pendiente' &&
    targetVp.propuestaViajanteId &&
    targetVp.propuestaViajanteId !== params.proponenteId
  ) {
    throw new Error('Este Viajante ya recibió otra propuesta de viaje compartido pendiente.');
  }

  const now = Date.now();
  const cleanDni = normalizeDni(params.proponenteDni);
  const cleanSos = normalizeSosPhone(params.proponenteSosTelefono);
  const resolvedCoords =
    params.proponenteCoords || inferCoordsFromLocationText(params.proponenteOrigen) || null;

  const syntheticProponenteVp: ViajeProgramadoFirestore = {
    id: params.proponenteVpId || 'vp-proponente',
    viajanteId: params.proponenteId,
    viajanteNombre: params.proponenteNombre,
    origen: params.proponenteOrigen,
    destino: params.proponenteDestino,
    origenCoords: resolvedCoords,
    destinoCoords:
      params.proponenteDestCoords || inferCoordsFromLocationText(params.proponenteDestino),
    fecha: targetVp.fecha,
    hora: targetVp.hora,
    diaSemana: targetVp.diaSemana,
    publicadoSegundoPlano: true,
    viajeCompartido: true,
    viajeLaboral: Boolean(params.proponenteViajeLaboral || params.proponenteEmpresaDestino),
    empresaDestino: params.proponenteEmpresaDestino || null,
    estado: 'activo',
    creadoEn: now,
  };
  const matchInfo = computeViajanteToViajanteMatch(targetVp, syntheticProponenteVp);

  const patch: Partial<ViajeProgramadoFirestore> = {
    propuestaViajanteId: params.proponenteId,
    propuestaViajanteNombre: params.proponenteNombre.trim(),
    ...(cleanDni ? { propuestaViajanteDni: cleanDni } : {}),
    propuestaViajanteTelefono: params.proponenteTelefono || '',
    propuestaViajanteSosTelefono: cleanSos || null,
    propuestaViajanteOrigen: params.proponenteOrigen.trim(),
    propuestaViajanteDestino: params.proponenteDestino.trim(),
    propuestaViajanteCoords: resolvedCoords,
    propuestaViajanteVpId: params.proponenteVpId || null,
    propuestaViajeLaboral: Boolean(
      params.proponenteViajeLaboral || params.proponenteEmpresaDestino
    ),
    propuestaEmpresaDestino: (params.proponenteEmpresaDestino || '').trim() || null,
    propuestaEstado: 'pendiente',
    propuestaScore: params.matchScore ?? matchInfo.score,
    propuestaDistanciaDestinoKm:
      params.distanciaDestinoKm ?? matchInfo.distanciaEntreDestinosKm ?? null,
    propuestaCreadaEn: now,
    actualizadoEn: now,
  };

  broadcastViajeProgramadoPatch(targetVp.id, patch);

  try {
    await ensureFirebaseAuthSession();
    await updateDoc(doc(db, COL_VIAJES_PROGRAMADOS, targetVp.id), patch);
    notifyFirestoreSyncHealthy(`${COL_VIAJES_PROGRAMADOS}/${targetVp.id}`);
  } catch (err) {
    console.warn('Firestore proponerViajeEntreViajantes notice:', err);
    reportFirestorePermissionIssue(err, OperationType.UPDATE, `${COL_VIAJES_PROGRAMADOS}/${targetVp.id}`);
  }

  triggerInAppPushNotification(
    '🤝 Propuesta de Viaje Compartido (Viajante)',
    `${params.proponenteNombre} quiere compartir Auto Taxi hacia ${targetVp.destino}. Aceptá la propuesta para publicar automáticamente.`,
    'transporte',
    { viajeId: targetVp.id, proponenteId: params.proponenteId }
  );

  return { ...targetVp, ...patch };
}

/**
 * Rechaza o cancela una propuesta pendiente entre Viajantes.
 */
export async function rechazarPropuestaViajeEntreViajantes(viajeId: string): Promise<void> {
  if (!viajeId) return;
  const now = Date.now();
  const patch: Partial<ViajeProgramadoFirestore> = {
    propuestaViajanteId: null,
    propuestaViajanteNombre: null,
    propuestaViajanteDni: null,
    propuestaViajanteTelefono: null,
    propuestaViajanteSosTelefono: null,
    propuestaViajanteOrigen: null,
    propuestaViajanteDestino: null,
    propuestaViajanteCoords: null,
    propuestaViajanteVpId: null,
    propuestaViajeLaboral: false,
    propuestaEmpresaDestino: null,
    propuestaEstado: null,
    propuestaScore: null,
    propuestaDistanciaDestinoKm: null,
    propuestaCreadaEn: null,
    actualizadoEn: now,
  };

  broadcastViajeProgramadoPatch(viajeId, patch);

  try {
    await ensureFirebaseAuthSession();
    await updateDoc(doc(db, COL_VIAJES_PROGRAMADOS, viajeId), patch);
    notifyFirestoreSyncHealthy(`${COL_VIAJES_PROGRAMADOS}/${viajeId}`);
  } catch (err) {
    console.warn('Firestore rechazarPropuestaViajeEntreViajantes notice:', err);
    reportFirestorePermissionIssue(err, OperationType.UPDATE, `${COL_VIAJES_PROGRAMADOS}/${viajeId}`);
  }
}

/**
 * Paso 2 del acuerdo mutuo Viajante ↔ Viajante:
 * Cuando ambos Viajantes están de acuerdo, publica AUTOMÁTICAMENTE la solicitud
 * exclusiva para prestadores de Auto Taxi (NUNCA Moto Taxi) con el mismo flujo completo de estadios.
 */
export async function aceptarYPublicarViajeEntreViajantes(params: {
  viajeId: string;
}): Promise<{ solicitud: SolicitudTransporteFirestore; viaje: ViajeProgramadoFirestore }> {
  const cachedVp = getCached<ViajeProgramadoFirestore[]>('viajes_programados', []);
  let vpA = cachedVp.find((v) => v.id === params.viajeId) || null;

  try {
    const snap = await getDoc(doc(db, COL_VIAJES_PROGRAMADOS, params.viajeId));
    if (snap.exists()) {
      vpA = { id: snap.id, ...(snap.data() as Omit<ViajeProgramadoFirestore, 'id'>) };
    }
  } catch {}

  if (!vpA) {
    throw new Error('No se encontró el viaje programado.');
  }
  if (vpA.propuestaEstado !== 'pendiente' || !vpA.propuestaViajanteId || !vpA.propuestaViajanteNombre) {
    throw new Error('No hay una propuesta pendiente válida de otro Viajante.');
  }

  const origCoordsA = vpA.origenCoords || inferCoordsFromLocationText(vpA.origen) || undefined;
  const destCoordsA = vpA.destinoCoords || inferCoordsFromLocationText(vpA.destino) || undefined;
  const origCoordsB =
    vpA.propuestaViajanteCoords ||
    inferCoordsFromLocationText(vpA.propuestaViajanteOrigen || '') ||
    null;

  const analysis = analyzeOptimalPickupOrder({
    pasajeroNombre: vpA.viajanteNombre,
    pasajeroOrigen: vpA.direccionEspera || vpA.origen,
    pasajeroCoords: origCoordsA || null,
    viajanteNombre: vpA.propuestaViajanteNombre,
    viajanteOrigen: vpA.propuestaViajanteOrigen || vpA.origen,
    viajanteCoords: origCoordsB,
    destino: vpA.destino,
    destinoCoords: destCoordsA || null,
  });

  const combinedEmpresa =
    (vpA.empresaDestino || vpA.propuestaEmpresaDestino || '').trim() || null;
  const isViajeLaboral = Boolean(
    vpA.viajeLaboral || vpA.propuestaViajeLaboral || combinedEmpresa
  );

  // Publicación AUTOMÁTICA exclusiva para Auto Taxi (tipoVehiculoRequerido: 'auto')
  const createdSolicitud = await crearSolicitudTransporte({
    pasajeroId: vpA.viajanteId,
    nombrePasajero: vpA.viajanteNombre,
    pasajeroDni: vpA.viajanteDni,
    telefonoPasajero: vpA.viajanteTelefono || '',
    pasajeroSosTelefono: vpA.viajanteSosTelefono || undefined,
    origen: vpA.direccionEspera || vpA.origen,
    destino: vpA.destino,
    origenCoords: origCoordsA,
    destinoCoords: destCoordsA,
    tipoVehiculoRequerido: 'auto',
    viajeCompartido: true,
    viajeCompartidoFecha: vpA.fecha,
    viajeCompartidoHora: vpA.hora,
    esEntreViajantes: true,
    viajeLaboral: isViajeLaboral,
    empresaDestino: combinedEmpresa,
    viajanteId: vpA.propuestaViajanteId,
    viajanteNombre: vpA.propuestaViajanteNombre,
    viajanteDni: vpA.propuestaViajanteDni || undefined,
    viajanteTelefono: vpA.propuestaViajanteTelefono || '',
    viajanteSosTelefono: vpA.propuestaViajanteSosTelefono || undefined,
    viajanteOrigen: vpA.propuestaViajanteOrigen || vpA.origen,
    viajanteDestino: vpA.propuestaViajanteDestino || vpA.destino,
    viajanteCoords: origCoordsB,
    viajeProgramadoId: vpA.id,
    ordenRecogidaSugerido: analysis.ordenSugerido,
    razonOrdenRecogida: analysis.razon,
    ahorroEstimadoKm: analysis.ahorroEstimadoKm,
  });

  const now = Date.now();
  const patchA: Partial<ViajeProgramadoFirestore> = {
    estado: 'emparejado',
    propuestaEstado: 'aceptada',
    solicitudVinculadaId: createdSolicitud.id,
    pasajeroVinculadoNombre: vpA.propuestaViajanteNombre,
    actualizadoEn: now,
  };
  broadcastViajeProgramadoPatch(vpA.id, patchA);

  try {
    await ensureFirebaseAuthSession();
    await updateDoc(doc(db, COL_VIAJES_PROGRAMADOS, vpA.id), patchA);
  } catch (err) {
    console.warn('Firestore aceptarYPublicarViajeEntreViajantes vpA notice:', err);
  }

  // Si el Viajante B también tenía un viaje programado agendado, marcarlo como emparejado con la misma solicitud
  if (vpA.propuestaViajanteVpId) {
    const patchB: Partial<ViajeProgramadoFirestore> = {
      estado: 'emparejado',
      solicitudVinculadaId: createdSolicitud.id,
      pasajeroVinculadoNombre: vpA.viajanteNombre,
      actualizadoEn: now,
    };
    broadcastViajeProgramadoPatch(vpA.propuestaViajanteVpId, patchB);
    try {
      await updateDoc(doc(db, COL_VIAJES_PROGRAMADOS, vpA.propuestaViajanteVpId), patchB);
    } catch {}
  }

  triggerInAppPushNotification(
    '🚕 ¡Auto Taxi Publicado (Viajante ↔ Viajante)!',
    `${vpA.viajanteNombre} y ${vpA.propuestaViajanteNombre} acordaron Viaje Compartido rumbo a ${vpA.destino}. Solo visible para prestadores Auto Taxi.`,
    'transporte',
    { solicitudId: createdSolicitud.id, esEntreViajantes: true }
  );

  return {
    solicitud: createdSolicitud,
    viaje: { ...vpA, ...patchA },
  };
}

/**
 * Registra que el Viajante presionó "SUBIR AL VEHICULO", cumpliendo el ítem
 * "Viaje Compartido" en el proceso del viaje para habilitar el avance de los siguientes pasos.
 */
export async function registrarViajanteSubioVehiculo(
  solicitudId: string,
  viajanteId?: string
): Promise<SolicitudTransporteFirestore | null> {
  if (!solicitudId) return null;
  const cachedSols = getCached<SolicitudTransporteFirestore[]>('solicitudes', MOCK_INITIAL_SOLICITUDES);
  let targetSol = cachedSols.find((s) => s.id === solicitudId) || null;

  try {
    const snap = await getDoc(doc(db, COL_SOLICITUDES, solicitudId));
    if (snap.exists()) {
      targetSol = { id: snap.id, ...(snap.data() as Omit<SolicitudTransporteFirestore, 'id'>) };
    }
  } catch {}

  if (!targetSol) {
    throw new Error('No se encontró la solicitud de viaje compartido.');
  }
  if (
    targetSol.estado === 'completado' ||
    targetSol.estado === 'cancelado' ||
    targetSol.estado === 'anulado'
  ) {
    throw new Error(`El viaje ya se encuentra ${targetSol.estado}.`);
  }
  if (!targetSol.codigoValidado) {
    throw new Error(
      'Primero alguno de los usuarios debe pasar el código al chofer y el chofer debe validarlo para continuar el viaje.'
    );
  }
  if (viajanteId && targetSol.viajanteId && targetSol.viajanteId !== viajanteId) {
    throw new Error('Solo el Viajante vinculado a este viaje puede confirmar el abordaje.');
  }

  const now = Date.now();
  const patch: Partial<SolicitudTransporteFirestore> = {
    viajanteSubioVehiculo: true,
    viajanteSubioVehiculoEn: now,
  };

  setCached(
    'solicitudes',
    cachedSols.map((s) => (s.id === solicitudId ? { ...s, ...patch } : s))
  );

  try {
    solicitudesBroadcastChannel?.postMessage({
      type: 'UPDATE_SOLICITUD',
      solicitudId,
      patch,
    });
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('uppa-solicitudes-local-sync', {
          detail: { solicitudId, patch },
        })
      );
    } catch {}
  }

  try {
    await ensureFirebaseAuthSession();
    await updateDoc(doc(db, COL_SOLICITUDES, solicitudId), {
      ...patch,
      actualizadoEn: serverTimestamp(),
    });
    notifyFirestoreSyncHealthy(`${COL_SOLICITUDES}/${solicitudId}`);
  } catch (err) {
    console.warn('Firestore registrarViajanteSubioVehiculo notice:', err);
    reportFirestorePermissionIssue(err, OperationType.UPDATE, `${COL_SOLICITUDES}/${solicitudId}`);
  }

  triggerInAppPushNotification(
    '🚘 ¡Viajante a bordo!',
    `${targetSol.viajanteNombre || 'El Viajante'} subió al vehículo. Se completó el ítem "Viaje Compartido" y continúa el recorrido.`,
    'transporte',
    { solicitudId, viajanteId: targetSol.viajanteId }
  );

  return { ...targetSol, ...patch };
}

/**
 * Registra que el Pasajero presionó "SUBIR AL VEHICULO" tras verificarse el código de viaje.
 * En viajes compartidos, habilita automáticamente en el rol del Prestador el botón
 * "Ir a buscar al viajante" para dirigirse hacia la posición del Viajante.
 */
export async function registrarPasajeroSubioVehiculo(
  solicitudId: string,
  pasajeroId?: string
): Promise<SolicitudTransporteFirestore | null> {
  if (!solicitudId) return null;
  const cachedSols = getCached<SolicitudTransporteFirestore[]>('solicitudes', MOCK_INITIAL_SOLICITUDES);
  let targetSol = cachedSols.find((s) => s.id === solicitudId) || null;

  try {
    const snap = await getDoc(doc(db, COL_SOLICITUDES, solicitudId));
    if (snap.exists()) {
      targetSol = { id: snap.id, ...(snap.data() as Omit<SolicitudTransporteFirestore, 'id'>) };
    }
  } catch {}

  if (!targetSol) {
    throw new Error('No se encontró la solicitud de viaje.');
  }
  if (
    targetSol.estado === 'completado' ||
    targetSol.estado === 'cancelado' ||
    targetSol.estado === 'anulado'
  ) {
    throw new Error(`El viaje ya se encuentra ${targetSol.estado}.`);
  }
  if (!targetSol.codigoValidado) {
    throw new Error(
      'Primero se debe pasar el código al chofer y el chofer debe validarlo para continuar el viaje.'
    );
  }
  if (
    pasajeroId &&
    pasajeroId !== 'usr-anon' &&
    pasajeroId !== 'usr-comunidad' &&
    targetSol.pasajeroId &&
    targetSol.pasajeroId !== 'usr-anon' &&
    targetSol.pasajeroId !== 'usr-comunidad' &&
    targetSol.pasajeroId !== pasajeroId
  ) {
    throw new Error('Solo el pasajero titular de este viaje puede confirmar su subida.');
  }

  const now = Date.now();
  const patch: Partial<SolicitudTransporteFirestore> = {
    pasajeroSubioVehiculo: true,
    pasajeroSubioVehiculoEn: now,
  };

  setCached(
    'solicitudes',
    cachedSols.map((s) => (s.id === solicitudId ? { ...s, ...patch } : s))
  );

  try {
    solicitudesBroadcastChannel?.postMessage({
      type: 'UPDATE_SOLICITUD',
      solicitudId,
      patch,
    });
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('uppa-solicitudes-local-sync', {
          detail: { solicitudId, patch },
        })
      );
    } catch {}
  }

  try {
    await ensureFirebaseAuthSession();
    await updateDoc(doc(db, COL_SOLICITUDES, solicitudId), {
      ...patch,
      actualizadoEn: serverTimestamp(),
    });
    notifyFirestoreSyncHealthy(`${COL_SOLICITUDES}/${solicitudId}`);
  } catch (err) {
    console.warn('Firestore registrarPasajeroSubioVehiculo notice:', err);
    reportFirestorePermissionIssue(err, OperationType.UPDATE, `${COL_SOLICITUDES}/${solicitudId}`);
  }

  const isSharedWithViajante = Boolean(targetSol.viajeCompartido && targetSol.viajanteId);
  triggerInAppPushNotification(
    '🧑 ¡Pasajero a bordo!',
    isSharedWithViajante && !targetSol.viajanteSubioVehiculo
      ? `${targetSol.nombrePasajero} subió al vehículo. Ya podés usar "Ir a buscar al viajante" (${targetSol.viajanteNombre || 'Viajante'}).`
      : `${targetSol.nombrePasajero} confirmó su subida al vehículo.`,
    'transporte',
    { solicitudId, pasajeroId: targetSol.pasajeroId }
  );

  return { ...targetSol, ...patch };
}




