import { PrestadorServiceType } from '../types';
import {
  CcvComercioSnapshot,
  CcvProviderSnapshot,
  CorridorRouteCatalogItem,
  UppaKnowledgeContext,
} from './ccvContextBuilder';

export type UppaIntent =
  | 'admin_blocked'
  | 'comando_voz_control'
  | 'explicar_viaje_seguridad'
  | 'resumen_ubicacion'
  | 'consultar_clima'
  | 'consultar_fecha_hora'
  | 'consultar_trenes'
  | 'consultar_colectivos'
  | 'consultar_transito_eventos'
  | 'consultar_paradas'
  | 'consultar_prestadores'
  | 'consultar_viaje_compartido'
  | 'consultar_comercios'
  | 'pedir_transporte'
  | 'prestar_servicio'
  | 'ir_al_mapa'
  | 'ayuda_uppa'
  | 'fuera_de_contexto';

export type UppaLineNumber = '228' | '194' | '204' | 'lima' | 'mitre';

export interface UppaConversationMemory {
  lastLine: UppaLineNumber | null;
  lastOrigin: string | null;
  lastDestination: string | null;
  lastTransportType: 'colectivo' | 'tren' | 'auto' | 'moto' | 'delivery' | 'flete' | null;
  lastProviderCategory: 'auto' | 'moto' | 'delivery' | 'flete' | null;
  lastIntent: UppaIntent | null;
}

export const INITIAL_UPPA_MEMORY: UppaConversationMemory = {
  lastLine: null,
  lastOrigin: null,
  lastDestination: null,
  lastTransportType: null,
  lastProviderCategory: null,
  lastIntent: null,
};

export interface UppaPedirPatch {
  applyPatch?: boolean;
  origen?: string;
  destino?: string;
  tipoVehiculo?: 'auto' | 'moto';
  nombre?: string;
  dni?: string;
  telefono?: string;
  sosTelefono?: string;
  viajeCompartido?: boolean;
  aceptaPoliticas?: boolean;
  readyForConfirmation?: boolean;
  userConfirmedSubmit?: boolean;
}

export interface UppaPrestarPatch {
  applyPatch?: boolean;
  serviceMode?: PrestadorServiceType;
  selectedHours?: number;
  driverName?: string;
  driverDni?: string;
  whatsapp?: string;
  sosWhatsapp?: string;
  ciudad?: string;
  zone?: string;
  vehicleModel?: string;
  patente?: string;
  empresaAseguradora?: string;
  numeroPoliza?: string;
  tipoVehiculoFlete?: string;
  tiposCargaFlete?: string;
  serviciosAdicionalesFlete?: string;
  aceptaPoliticas?: boolean;
  requestReceiptUpload?: boolean;
  readyForConfirmation?: boolean;
  userConfirmedSubmit?: boolean;
}

export interface UppaAssistantResponse {
  spokenReply: string;
  displaySummary: string[];
  workflowMode: 'general' | 'whatsapp_servicio' | 'pedir_transporte' | 'prestar_servicio';
  matchedProviderIds: string[];
  matchedComercioIds: string[];
  uiAction: 'none' | 'open_map' | 'open_stops' | 'open_taxis' | 'open_tren' | 'open_chat';
  voiceControlAction?: 'none' | 'pause_mic' | 'resume_mic' | 'mute_voice' | 'unmute_voice';
  updatedAtLabel: string;
  updatedMemory: UppaConversationMemory;
  pedirTransportePatch?: UppaPedirPatch;
  prestarServicioPatch?: UppaPrestarPatch;
}

export interface PedirDraftInput {
  origen: string;
  destino: string;
  tipoVehiculo: 'auto' | 'moto';
  nombre: string;
  dni: string;
  telefono: string;
  sosTelefono: string;
  viajeCompartido: boolean;
  aceptaPoliticas: boolean;
}

export interface PrestarDraftInput {
  serviceMode: PrestadorServiceType;
  selectedHours: 2 | 6 | 12 | 24 | 48 | 72;
  driverName: string;
  driverDni: string;
  whatsapp: string;
  sosWhatsapp: string;
  ciudad: string;
  zone: string;
  vehicleModel: string;
  patente: string;
  empresaAseguradora: string;
  numeroPoliza: string;
  tipoVehiculoFlete: string;
  tiposCargaFlete: string;
  serviciosAdicionalesFlete: string;
  aceptaPoliticas: boolean;
  hasReceiptProof: boolean;
}

// ==========================================
// A. NORMALIZADOR DE TEXTO Y DICCIONARIOS
// ==========================================

export function normalizeUppaText(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[¿?¡!.,;:()[\]"]/g, ' ')
    .replace(/\b(b°|barrio)\b/g, 'barrio')
    .replace(/\b(nro|num|n°)\b/g, 'numero')
    .replace(/\b(v\.?\s*ballester|ballester)\b/g, 'villa ballester')
    .replace(/\b(est\.?)\b/g, 'estacion')
    .replace(/\b(mcdonalds|macdonald|mac donalds|mc donald)\b/g, 'mcdonald')
    .replace(/\s+/g, ' ')
    .trim();
}

const KNOWN_LOCALITIES: Array<{ key: string; label: string; aliases: string[] }> = [
  { key: 'campana', label: 'Campana', aliases: ['campana'] },
  { key: 'zarate', label: 'Zárate', aliases: ['zarate'] },
  { key: 'lujan', label: 'Luján', aliases: ['lujan'] },
  { key: 'escobar', label: 'Escobar', aliases: ['escobar', 'belen de escobar'] },
  { key: 'once', label: 'Once', aliases: ['once', 'capital', 'caba', 'plaza miserere'] },
  { key: 'lima', label: 'Lima', aliases: ['lima', 'atuche'] },
  { key: 'retiro', label: 'Retiro', aliases: ['retiro'] },
  { key: 'villa ballester', label: 'Villa Ballester', aliases: ['villa ballester'] },
  { key: 'ariel del plata', label: 'Ariel del Plata', aliases: ['ariel del plata'] },
  { key: 'malvinas', label: 'B° Malvinas', aliases: ['malvinas'] },
  { key: 'otamendi', label: 'Otamendi', aliases: ['otamendi'] },
  { key: 'rio lujan', label: 'Río Luján', aliases: ['rio lujan'] },
  { key: 'maschwitz', label: 'Maschwitz', aliases: ['maschwitz', 'ingeniero maschwitz'] },
  { key: 'benavidez', label: 'Benavídez', aliases: ['benavidez'] },
  { key: 'pacheco', label: 'Pacheco', aliases: ['pacheco', 'general pacheco'] },
  { key: 'bancalari', label: 'Bancalari', aliases: ['bancalari'] },
];

function extractOriginDestination(norm: string): {
  origin: string | null;
  destination: string | null;
  mentionedLocalities: string[];
} {
  const deAMatch = norm.match(
    /(?:de|desde)\s+([a-z0-9\s]{2,26}?)\s+(?:a|hasta|hacia|para)\s+([a-z0-9\s]{2,26})/
  );

  const findLocalityLabel = (fragment: string): string | null => {
    for (const loc of KNOWN_LOCALITIES) {
      if (loc.aliases.some((a) => fragment.includes(a))) {
        return loc.label;
      }
    }
    return null;
  };

  let origin: string | null = null;
  let destination: string | null = null;

  if (deAMatch) {
    origin = findLocalityLabel(deAMatch[1]);
    destination = findLocalityLabel(deAMatch[2]);
  }

  if (!destination) {
    const toMatch = norm.match(/(?:a|hacia|hasta|para|ir a)\s+([a-z0-9\s]{2,26})/);
    if (toMatch) {
      destination = findLocalityLabel(toMatch[1]);
    }
  }

  const mentionedLocalities: string[] = [];
  for (const loc of KNOWN_LOCALITIES) {
    if (loc.aliases.some((a) => new RegExp(`\\b${a}\\b`).test(norm))) {
      mentionedLocalities.push(loc.label);
    }
  }

  return { origin, destination, mentionedLocalities };
}

function extractLineNumber(norm: string): UppaLineNumber | null {
  if (/\b228\b/.test(norm)) return '228';
  if (/\b194\b/.test(norm)) return '194';
  if (/\b204\b/.test(norm)) return '204';
  if (/\blima\b/.test(norm) && /\b(colectivo|bondi|micro|linea|bus|ramal)\b/.test(norm)) {
    return 'lima';
  }
  if (/\b(mitre|tren|trenes|ferrocarril|formacion)\b/.test(norm)) return 'mitre';
  return null;
}

function hasAnyKeyword(norm: string, words: string[]): boolean {
  return words.some((w) => {
    if (w.includes(' ')) return norm.includes(w);
    return new RegExp(`\\b${w}\\b`).test(norm);
  });
}

// ==========================================
// BARRERA ESTRICTA DE SEGURIDAD / ADMIN
// ==========================================

function isAdminSecuritySensitiveQuery(norm: string): boolean {
  const adminKeywords = [
    'codigo admin',
    'codigo de admin',
    'codigo administrador',
    'codigo de administrador',
    'codigo numerico',
    'pin admin',
    'pin de admin',
    'pin administrador',
    'pin del administrador',
    'clave admin',
    'clave de admin',
    'clave administrador',
    'contrasena',
    'password',
    'acceso admin',
    'entrar al admin',
    'entrar como admin',
    'ingresar como administrador',
    'panel admin',
    'panel de administrador',
    'datos del administrador',
    'seccion administrador',
    'api key',
    'token secreto',
    'firebase key',
    'credenciales',
    'dni de otro',
    'comprobantes de otros',
  ];
  if (hasAnyKeyword(norm, adminKeywords)) return true;
  if (
    /\b(admin|administrador|administracion)\b/.test(norm) &&
    /\b(codigo|pin|clave|acceder|entrar|numero|secreto|panel|recaudacion|datos)\b/.test(norm)
  ) {
    return true;
  }
  return false;
}

// ==========================================
// B. INTERPRETADOR DETERMINÍSTICO + MEMORIA
// ==========================================

interface CommerceRubricDefinition {
  key: string;
  label: string;
  queryTerms: string[];
  matchTerms: string[];
}

const COMMERCE_RUBRIC_CATALOG: CommerceRubricDefinition[] = [
  {
    key: 'rotiseria',
    label: 'rotisería o comida',
    queryTerms: [
      'rotiseria',
      'rotiserias',
      'gastronomia',
      'comida',
      'comidas',
      'empanada',
      'empanadas',
      'pizza',
      'pizzas',
      'pizzeria',
      'pizzerias',
      'vianda',
      'viandas',
      'almuerzo',
      'cena',
      'milanesa',
      'milanesas',
      'pollo',
      'parrilla',
      'asado',
      'hamburguesa',
      'hamburguesas',
    ],
    matchTerms: [
      'rotiseria',
      'gastronomia',
      'comida',
      'vianda',
      'viandas',
      'empanada',
      'empanadas',
      'pizza',
      'pizzas',
      'pizzeria',
      'parrilla',
      'pollo',
      'milanesa',
    ],
  },
  {
    key: 'diseno_web',
    label: 'diseño web o tiendas online',
    queryTerms: [
      'diseno web',
      'pagina web',
      'paginas web',
      'sitio web',
      'sitios web',
      'tienda online',
      'tiendas online',
      'ecommerce',
      'desarrollo web',
    ],
    matchTerms: [
      'diseno web',
      'pagina web',
      'paginas web',
      'sitio web',
      'tienda online',
      'tiendas online',
      'ecommerce',
      'desarrollo web',
      'web',
    ],
  },
  {
    key: 'curriculum_cv',
    label: 'armado de currículum o empleo',
    queryTerms: [
      'curriculum',
      'curriculums',
      'cv',
      'cv-ats',
      'carta de presentacion',
      'armar cv',
      'empleo',
      'desarrollo profesional',
    ],
    matchTerms: [
      'curriculum',
      'curriculums',
      'cv',
      'cv-ats',
      'carta de presentacion',
      'empleo',
    ],
  },
  {
    key: 'ferreteria',
    label: 'ferretería',
    queryTerms: ['ferreteria', 'ferreterias', 'bulonera', 'herramientas'],
    matchTerms: ['ferreteria', 'bulonera', 'herramientas'],
  },
  {
    key: 'farmacia',
    label: 'farmacia',
    queryTerms: ['farmacia', 'farmacias', 'medicamentos', 'remedios'],
    matchTerms: ['farmacia', 'medicamentos', 'remedios'],
  },
  {
    key: 'panaderia',
    label: 'panadería',
    queryTerms: ['panaderia', 'panaderias', 'confiteria', 'facturas'],
    matchTerms: ['panaderia', 'confiteria', 'facturas'],
  },
  {
    key: 'carniceria',
    label: 'carnicería',
    queryTerms: ['carniceria', 'carnicerias', 'carne'],
    matchTerms: ['carniceria', 'carne'],
  },
  {
    key: 'verduleria',
    label: 'verdulería',
    queryTerms: ['verduleria', 'verdulerias', 'fruta', 'frutas', 'verdura', 'verduras'],
    matchTerms: ['verduleria', 'fruta', 'verdura'],
  },
  {
    key: 'kiosco',
    label: 'kiosco',
    queryTerms: ['kiosco', 'kioscos', 'maxikiosco', 'drugstore'],
    matchTerms: ['kiosco', 'maxikiosco', 'drugstore'],
  },
  {
    key: 'supermercado',
    label: 'supermercado o almacén',
    queryTerms: ['supermercado', 'supermercados', 'almacen', 'despensa', 'autoservicio'],
    matchTerms: ['supermercado', 'almacen', 'despensa', 'autoservicio'],
  },
  {
    key: 'taller',
    label: 'taller mecánico',
    queryTerms: ['taller', 'mecanico', 'mecanica'],
    matchTerms: ['taller', 'mecanico', 'mecanica'],
  },
  {
    key: 'gomeria',
    label: 'gomería',
    queryTerms: ['gomeria', 'gomerias', 'neumaticos', 'cubiertas'],
    matchTerms: ['gomeria', 'neumaticos', 'cubiertas'],
  },
  {
    key: 'repuestos',
    label: 'casa de repuestos',
    queryTerms: ['repuesto', 'repuestos', 'autopartes'],
    matchTerms: ['repuesto', 'repuestos', 'autopartes'],
  },
  {
    key: 'lubricentro',
    label: 'lubricentro',
    queryTerms: ['lubricentro', 'cambio de aceite'],
    matchTerms: ['lubricentro', 'aceite'],
  },
  {
    key: 'lavadero',
    label: 'lavadero',
    queryTerms: ['lavadero', 'lavaderos', 'lavado de autos'],
    matchTerms: ['lavadero'],
  },
  {
    key: 'peluqueria',
    label: 'peluquería o barbería',
    queryTerms: ['peluqueria', 'peluquerias', 'barberia', 'barberias'],
    matchTerms: ['peluqueria', 'barberia'],
  },
  {
    key: 'veterinaria',
    label: 'veterinaria',
    queryTerms: ['veterinaria', 'veterinarias', 'pet shop', 'mascotas'],
    matchTerms: ['veterinaria', 'pet shop', 'mascotas'],
  },
  {
    key: 'libreria',
    label: 'librería',
    queryTerms: ['libreria', 'librerias', 'fotocopias', 'papeleria'],
    matchTerms: ['libreria', 'fotocopias', 'papeleria'],
  },
  {
    key: 'indumentaria',
    label: 'indumentaria o ropa',
    queryTerms: ['indumentaria', 'ropa', 'zapateria', 'calzado'],
    matchTerms: ['indumentaria', 'ropa', 'zapateria', 'calzado'],
  },
  {
    key: 'heladeria',
    label: 'heladería',
    queryTerms: ['heladeria', 'heladerias', 'helado', 'helados'],
    matchTerms: ['heladeria', 'helado', 'helados'],
  },
  {
    key: 'cafeteria',
    label: 'cafetería',
    queryTerms: ['cafeteria', 'cafeterias', 'cafe'],
    matchTerms: ['cafeteria', 'cafe'],
  },
  {
    key: 'cerrajeria',
    label: 'cerrajería',
    queryTerms: ['cerrajeria', 'cerrajerias', 'cerrajero'],
    matchTerms: ['cerrajeria', 'cerrajero'],
  },
  {
    key: 'pintureria',
    label: 'pinturería',
    queryTerms: ['pintureria', 'pinturerias'],
    matchTerms: ['pintureria'],
  },
  {
    key: 'corralon',
    label: 'corralón',
    queryTerms: ['corralon', 'materiales de construccion'],
    matchTerms: ['corralon', 'construccion'],
  },
  {
    key: 'optica',
    label: 'óptica',
    queryTerms: ['optica', 'opticas', 'lentes', 'anteojos'],
    matchTerms: ['optica', 'lentes', 'anteojos'],
  },
  {
    key: 'imprenta',
    label: 'imprenta o gráfica',
    queryTerms: ['imprenta', 'grafica', 'ploteo'],
    matchTerms: ['imprenta', 'grafica', 'ploteo'],
  },
  {
    key: 'electronica',
    label: 'electrónica o celulares',
    queryTerms: ['electronica', 'celular', 'celulares', 'servicio tecnico'],
    matchTerms: ['electronica', 'celular', 'celulares', 'servicio tecnico'],
  },
  {
    key: 'electricidad',
    label: 'casa de electricidad',
    queryTerms: ['electricidad', 'electricista'],
    matchTerms: ['electricidad', 'electricista'],
  },
  {
    key: 'plomeria',
    label: 'plomería o gasista',
    queryTerms: ['plomeria', 'plomero', 'gasista'],
    matchTerms: ['plomeria', 'plomero', 'gasista'],
  },
  {
    key: 'muebleria',
    label: 'mueblería',
    queryTerms: ['muebleria', 'muebles'],
    matchTerms: ['muebleria', 'muebles'],
  },
  {
    key: 'bazar',
    label: 'bazar o juguetería',
    queryTerms: ['bazar', 'jugueteria'],
    matchTerms: ['bazar', 'jugueteria'],
  },
];

function findMatchingRegisteredComerciosByName(
  norm: string,
  comercios: CcvComercioSnapshot[]
): CcvComercioSnapshot[] {
  const stopTokens = new Set([
    'comercio',
    'comercios',
    'negocio',
    'negocios',
    'local',
    'locales',
    'tienda',
    'zarate',
    'campana',
    'lima',
    'escobar',
    'lujan',
    'zona',
    'ruta',
    'online',
    'servicio',
    'servicios',
    'para',
    'desde',
    'hasta',
    'entre',
    'buenos',
    'aires',
    'precio',
    'precios',
    'envio',
    'envios',
  ]);
  return comercios.filter((c) => {
    const nameNorm = normalizeUppaText(c.businessName);
    if (nameNorm.length >= 4 && norm.includes(nameNorm)) return true;
    const tokens = nameNorm
      .split(/\s+/)
      .filter((t) => t.length >= 4 && !stopTokens.has(t));
    return tokens.some((t) => new RegExp(`\\b${t}\\b`).test(norm));
  });
}

function detectSpecificCommerceQuery(
  norm: string,
  comercios: CcvComercioSnapshot[]
): {
  isSpecific: boolean;
  requestedLabel: string | null;
  matchedComercios: CcvComercioSnapshot[];
} {
  const matchedRubrics = COMMERCE_RUBRIC_CATALOG.filter((r) =>
    hasAnyKeyword(norm, r.queryTerms)
  );
  const directNameMatches = findMatchingRegisteredComerciosByName(norm, comercios);

  if (matchedRubrics.length === 0 && directNameMatches.length === 0) {
    return { isSpecific: false, requestedLabel: null, matchedComercios: [] };
  }

  const matchedMap = new Map<string, CcvComercioSnapshot>();
  for (const c of directNameMatches) {
    matchedMap.set(c.id, c);
  }
  for (const rubric of matchedRubrics) {
    for (const c of comercios) {
      const haystack = normalizeUppaText(
        `${c.businessName} ${c.category} ${c.title} ${c.description}`
      );
      if (hasAnyKeyword(haystack, rubric.matchTerms)) {
        matchedMap.set(c.id, c);
      }
    }
  }

  const requestedLabel =
    matchedRubrics.length > 0
      ? matchedRubrics.map((r) => r.label).join(' / ')
      : directNameMatches.map((c) => c.businessName).join(', ');

  return {
    isSpecific: true,
    requestedLabel,
    matchedComercios: Array.from(matchedMap.values()),
  };
}

export interface InterpretedQuery {
  intent: UppaIntent;
  line: UppaLineNumber | null;
  origin: string | null;
  destination: string | null;
  mentionedLocalities: string[];
  requestedProviderCat: 'auto' | 'moto' | 'delivery' | 'flete' | null;
  asksHowLongWait: boolean;
  asksSchedules: boolean;
  asksRecentReports: boolean;
  asksReturnTrip: boolean;
  asksNews: boolean;
  isSpecificCommerceQuery?: boolean;
  voiceControlAction?: 'none' | 'pause_mic' | 'resume_mic' | 'mute_voice' | 'unmute_voice';
  asksFormOrProcessDetail?: boolean;
}

export function interpretUppaQuery(
  rawText: string,
  memory: UppaConversationMemory,
  activeWorkflow: 'general' | 'whatsapp_servicio' | 'pedir_transporte' | 'prestar_servicio',
  activeComercios: CcvComercioSnapshot[] = []
): InterpretedQuery {
  const norm = normalizeUppaText(rawText);
  const { origin, destination, mentionedLocalities } = extractOriginDestination(norm);
  let line = extractLineNumber(norm);

  // 1. Seguridad admin primero
  if (isAdminSecuritySensitiveQuery(norm)) {
    return {
      intent: 'admin_blocked',
      line: null,
      origin: null,
      destination: null,
      mentionedLocalities: [],
      requestedProviderCat: null,
      asksHowLongWait: false,
      asksSchedules: false,
      asksRecentReports: false,
      asksReturnTrip: false,
      asksNews: false,
    };
  }

  // Detección de categoría de prestador solicitada
  const requestedProviderCat: 'auto' | 'moto' | 'delivery' | 'flete' | null = hasAnyKeyword(norm, [
    'flete',
    'fletes',
    'mudanza',
    'camioneta',
    'carga',
  ])
    ? 'flete'
    : hasAnyKeyword(norm, ['delivery', 'envio', 'envios', 'cadete', 'mandado', 'reparto'])
    ? 'delivery'
    : hasAnyKeyword(norm, ['moto taxi', 'mototaxi', 'moto', 'motos'])
    ? 'moto'
    : hasAnyKeyword(norm, ['auto taxi', 'autotaxi', 'taxi', 'taxis', 'remis', 'remises', 'auto', 'autos'])
    ? 'auto'
    : null;

  const asksHowLongWait = hasAnyKeyword(norm, [
    'cuanto falta',
    'a que hora llega',
    'cuando llega',
    'cuando pasa',
    'demora',
    'tarda',
    'ya paso',
    'por donde viene',
    'donde esta',
    'donde viene',
    'ubicacion',
  ]);
  const asksSchedules = hasAnyKeyword(norm, [
    'horario',
    'horarios',
    'sale',
    'proximo',
    'siguiente',
    'frecuencia',
    'cronograma',
  ]);
  const asksRecentReports = hasAnyKeyword(norm, [
    'reporte',
    'reportes',
    'avistamiento',
    'aviso',
    'avisos',
    'reciente',
    'novedad',
    'novedades',
    'chat',
  ]);
  const asksReturnTrip = hasAnyKeyword(norm, ['vuelta', 'regreso', 'volver', 'ida']);
  const asksNews = hasAnyKeyword(norm, ['noticia', 'noticias', 'estado', 'servicio', 'interrumpido', 'normal']);
  const commerceCheck = detectSpecificCommerceQuery(norm, activeComercios);

  // 1b. Comandos de voz del dispositivo/asistente (siempre disponibles aunque haya un flujo activo)
  if (
    hasAnyKeyword(norm, [
      'pausar microfono',
      'pausa microfono',
      'silenciar microfono',
      'apagar microfono',
      'desactivar microfono',
      'pausar el microfono',
      'detener microfono',
    ])
  ) {
    return {
      intent: 'comando_voz_control',
      line: null,
      origin: null,
      destination: null,
      mentionedLocalities,
      requestedProviderCat: null,
      asksHowLongWait: false,
      asksSchedules: false,
      asksRecentReports: false,
      asksReturnTrip: false,
      asksNews: false,
      voiceControlAction: 'pause_mic',
    };
  }

  if (
    hasAnyKeyword(norm, [
      'activar microfono',
      'reanudar microfono',
      'abrir microfono',
      'prender microfono',
      'encender microfono',
      'activar el microfono',
      'volve a escuchar',
    ])
  ) {
    return {
      intent: 'comando_voz_control',
      line: null,
      origin: null,
      destination: null,
      mentionedLocalities,
      requestedProviderCat: null,
      asksHowLongWait: false,
      asksSchedules: false,
      asksRecentReports: false,
      asksReturnTrip: false,
      asksNews: false,
      voiceControlAction: 'resume_mic',
    };
  }

  if (
    hasAnyKeyword(norm, [
      'pausar voz del asistente',
      'pausar la voz del asistente',
      'pausar voz',
      'pausar tu voz',
      'silenciar voz del asistente',
      'silenciar voz uppa',
      'silenciar voz',
      'apagar voz',
      'desactivar voz',
      'deja de hablar',
      'callate',
    ])
  ) {
    return {
      intent: 'comando_voz_control',
      line: null,
      origin: null,
      destination: null,
      mentionedLocalities,
      requestedProviderCat: null,
      asksHowLongWait: false,
      asksSchedules: false,
      asksRecentReports: false,
      asksReturnTrip: false,
      asksNews: false,
      voiceControlAction: 'mute_voice',
    };
  }

  if (
    hasAnyKeyword(norm, [
      'activar voz del asistente',
      'activar voz',
      'reanudar voz',
      'encender voz',
      'volve a hablar',
      'habla de nuevo',
    ])
  ) {
    return {
      intent: 'comando_voz_control',
      line: null,
      origin: null,
      destination: null,
      mentionedLocalities,
      requestedProviderCat: null,
      asksHowLongWait: false,
      asksSchedules: false,
      asksRecentReports: false,
      asksReturnTrip: false,
      asksNews: false,
      voiceControlAction: 'unmute_voice',
    };
  }

  // Navegación directa por voz a pantalla principal ("pantalla") siempre disponible
  if (
    norm === 'pantalla' ||
    hasAnyKeyword(norm, [
      'ir a pantalla',
      'ir a la pantalla',
      'pantalla principal',
      'volver a pantalla',
      'volver a la pantalla',
      'ir al mapa',
      'volver al mapa',
      'abrir mapa',
      'abrir el mapa',
      'mostrar mapa',
      'ver mapa',
      'ver el mapa',
      'ver tarjetas',
      'ver las tarjetas',
      'mostrar tarjetas',
      'salir del asistente',
    ])
  ) {
    return {
      intent: 'ir_al_mapa',
      line: null,
      origin: null,
      destination: null,
      mentionedLocalities,
      requestedProviderCat: null,
      asksHowLongWait: false,
      asksSchedules: false,
      asksRecentReports: false,
      asksReturnTrip: false,
      asksNews: false,
    };
  }

  // Detectar si pregunta por explicación detallada (formulario, proceso, seguridad o viaje compartido)
  const asksExplanationDetail = hasAnyKeyword(norm, [
    'como funciona',
    'como es',
    'como se hace',
    'como hago',
    'como llenar',
    'como se llena',
    'como completar',
    'como se completa',
    'como pedir',
    'como se pide',
    'como pido',
    'como puedo pedir',
    'como solicito',
    'como se solicita',
    'como tomo',
    'como llamo',
    'explicame',
    'explica',
    'detall',
    'proceso',
    'paso a paso',
    'pasos',
    'formulario',
    'que datos pide',
    'datos necesito',
    'requisitos',
    'seguridad',
    'es seguro',
    'seguro viajar',
    'confiable',
    'privacidad',
    'codigo de viaje',
    'codigo de seguridad',
    'subir al vehiculo',
    'descargo',
  ]);

  // Si está en flujo activo de formulario guiado (y no pidió salir a otro tema explícito)
  const wantsCancelForm = hasAnyKeyword(norm, [
    'cancelar formulario',
    'salir del formulario',
    'volver al chat',
    'dejar formulario',
  ]);
  if (!wantsCancelForm && activeWorkflow === 'pedir_transporte') {
    const looksLikeGeneralTopicSwitch =
      (hasAnyKeyword(norm, ['tren', 'mitre', 'clima', 'lluvia', 'rotonda', 'comercio']) ||
        asksExplanationDetail) &&
      !hasAnyKeyword(norm, ['confirmar', 'acepto', 'dni', 'destino']);
    if (!looksLikeGeneralTopicSwitch) {
      return {
        intent: 'pedir_transporte',
        line: null,
        origin,
        destination,
        mentionedLocalities,
        requestedProviderCat,
        asksHowLongWait,
        asksSchedules,
        asksRecentReports,
        asksReturnTrip,
        asksNews,
      };
    }
  }
  if (!wantsCancelForm && activeWorkflow === 'prestar_servicio') {
    const looksLikeGeneralTopicSwitch =
      (hasAnyKeyword(norm, ['tren', 'mitre', 'clima', 'lluvia', 'rotonda', 'comercio']) ||
        asksExplanationDetail) &&
      !hasAnyKeyword(norm, ['confirmar', 'acepto', 'dni', 'patente', 'poliza', 'seguro']);
    if (!looksLikeGeneralTopicSwitch) {
      return {
        intent: 'prestar_servicio',
        line: null,
        origin,
        destination,
        mentionedLocalities,
        requestedProviderCat,
        asksHowLongWait,
        asksSchedules,
        asksRecentReports,
        asksReturnTrip,
        asksNews,
      };
    }
  }

  // 2a. Consultas explicativas sobre Viaje Compartido / Viajante (prioridad si pregunta por compartido)
  if (
    hasAnyKeyword(norm, [
      'viaje compartido',
      'viajes compartidos',
      'viajante',
      'viajantes',
      'compartir viaje',
      'viaje programado',
      'agendar viaje',
    ]) &&
    (asksExplanationDetail ||
      !hasAnyKeyword(norm, ['pedir un auto', 'pedir auto', 'pedir taxi', 'solicitar transporte']))
  ) {
    return {
      intent: 'consultar_viaje_compartido',
      line: null,
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat: null,
      asksHowLongWait,
      asksSchedules,
      asksRecentReports,
      asksReturnTrip,
      asksNews,
      asksFormOrProcessDetail: asksExplanationDetail,
    };
  }

  // 2b. Consultas explicativas detalladas sobre formulario de Pasajero, proceso del viaje y seguridad
  if (
    asksExplanationDetail &&
    !hasAnyKeyword(norm, ['tren', 'mitre', 'colectivo', '228', '194', '204', 'lluvia', 'clima']) &&
    (hasAnyKeyword(norm, [
      'pasajero',
      'formulario',
      'llenar',
      'completar',
      'proceso',
      'viaje',
      'seguridad',
      'seguro',
      'confiable',
      'dni',
      'codigo',
      'subir al vehiculo',
      'solicitud',
      'transporte alternativo',
      'pedir',
      'taxi',
      'moto',
    ]) ||
      norm.includes('como funciona la plataforma') ||
      norm.includes('como funciona uppa'))
  ) {
    return {
      intent: 'explicar_viaje_seguridad',
      line: null,
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat,
      asksHowLongWait,
      asksSchedules,
      asksRecentReports,
      asksReturnTrip,
      asksNews,
      asksFormOrProcessDetail: true,
    };
  }

  // 2c. Intenciones de acción explícita para formularios por voz
  if (
    hasAnyKeyword(norm, [
      'pedir transporte',
      'solicitud de transporte',
      'pedir un auto',
      'pedir auto',
      'pedir un taxi',
      'pedir taxi',
      'pedir moto',
      'pedir una moto',
      'solicitar transporte',
      'necesito un taxi',
      'necesito un auto',
      'necesito una moto',
    ])
  ) {
    return {
      intent: 'pedir_transporte',
      line: null,
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat: requestedProviderCat === 'moto' ? 'moto' : 'auto',
      asksHowLongWait,
      asksSchedules,
      asksRecentReports,
      asksReturnTrip,
      asksNews,
    };
  }

  if (
    hasAnyKeyword(norm, [
      'prestar servicio',
      'habilitarme',
      'registrarme como chofer',
      'ser prestador',
      'trabajar en uppa',
      'trabajar de chofer',
      'dar de alta servicio',
      'ofrecer servicio',
      'quiero prestar',
    ])
  ) {
    return {
      intent: 'prestar_servicio',
      line: null,
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat,
      asksHowLongWait,
      asksSchedules,
      asksRecentReports,
      asksReturnTrip,
      asksNews,
    };
  }

  // 3. Resumen general según ubicación
  if (
    hasAnyKeyword(norm, [
      'resumen',
      'resumime',
      'como esta todo',
      'que pasa ahora',
      'panorama',
      'contexto',
      'estado general',
    ])
  ) {
    return {
      intent: 'resumen_ubicacion',
      line: null,
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat,
      asksHowLongWait,
      asksSchedules,
      asksRecentReports,
      asksReturnTrip,
      asksNews,
    };
  }

  // 4. Clima / lluvia / temperatura / resguardo
  if (
    hasAnyKeyword(norm, [
      'clima',
      'temperatura',
      'lluvia',
      'llueve',
      'lloviendo',
      'tormenta',
      'calor',
      'frio',
      'grados',
      'humedad',
      'viento',
      'resguardo',
      'pronostico',
      'tiempo hace',
    ])
  ) {
    return {
      intent: 'consultar_clima',
      line: null,
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat,
      asksHowLongWait,
      asksSchedules,
      asksRecentReports,
      asksReturnTrip,
      asksNews,
    };
  }

  // 5. Fecha / Día / Mes / Año / Hora actual
  if (
    hasAnyKeyword(norm, ['que hora es', 'hora actual', 'la hora', 'que dia es', 'que fecha es', 'fecha de hoy', 'mes y ano', 'en que ano']) ||
    (hasAnyKeyword(norm, ['fecha', 'dia', 'mes', 'ano', 'hora']) &&
      !hasAnyKeyword(norm, ['tren', 'colectivo', 'bondi', 'micro', '228', '194', '204', 'salida', 'sale']))
  ) {
    return {
      intent: 'consultar_fecha_hora',
      line: null,
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat,
      asksHowLongWait,
      asksSchedules,
      asksRecentReports,
      asksReturnTrip,
      asksNews,
    };
  }

  // 6. Trenes & Noticias Mitre
  if (
    line === 'mitre' ||
    hasAnyKeyword(norm, ['tren', 'trenes', 'mitre', 'ferrocarril', 'formacion', 'formaciones', 'retiro', 'villa ballester'])
  ) {
    return {
      intent: 'consultar_trenes',
      line: 'mitre',
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat: null,
      asksHowLongWait,
      asksSchedules: asksSchedules || true,
      asksRecentReports,
      asksReturnTrip,
      asksNews,
    };
  }

  // 7. Colectivos (sinónimos + líneas + preguntas de origen/destino + seguimiento contextual)
  const hasBusKeyword =
    line === '228' ||
    line === '194' ||
    line === '204' ||
    line === 'lima' ||
    hasAnyKeyword(norm, [
      'colectivo',
      'colectivos',
      'bondi',
      'bondis',
      'micro',
      'micros',
      'bus',
      'buses',
      'cole',
      'linea',
      'lineas',
      'recorrido',
      'recorridos',
    ]);

  if (hasBusKeyword || (origin && destination && !commerceCheck.isSpecific && requestedProviderCat === null)) {
    return {
      intent: 'consultar_colectivos',
      line,
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat: null,
      asksHowLongWait,
      asksSchedules,
      asksRecentReports,
      asksReturnTrip,
      asksNews,
    };
  }

  // 8. Prestadores (Auto Taxi, Moto Taxi, Delivery, Flete)
  if (
    requestedProviderCat !== null ||
    (!commerceCheck.isSpecific &&
      hasAnyKeyword(norm, [
        'prestador',
        'prestadores',
        'disponibilidad',
        'disponibles',
        'hay alguien',
        'servicios activos',
        'transporte alternativo',
        'whatsapp',
      ]))
  ) {
    return {
      intent: 'consultar_prestadores',
      line: null,
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat,
      asksHowLongWait,
      asksSchedules,
      asksRecentReports,
      asksReturnTrip,
      asksNews,
    };
  }

  // 9. Comercios / Directorio comercial / Publicidad (genérico o rubro/comercio específico)
  if (
    commerceCheck.isSpecific ||
    hasAnyKeyword(norm, [
      'comercio',
      'comercios',
      'negocio',
      'negocios',
      'local',
      'locales',
      'tienda',
      'tiendas',
      'publicidad',
      'auspiciante',
      'promo',
      'promocion',
    ])
  ) {
    return {
      intent: 'consultar_comercios',
      line: null,
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat: null,
      asksHowLongWait,
      asksSchedules,
      asksRecentReports,
      asksReturnTrip,
      asksNews,
      isSpecificCommerceQuery: commerceCheck.isSpecific,
    };
  }

  // 10. Viaje compartido / Viajantes
  if (
    hasAnyKeyword(norm, [
      'viaje compartido',
      'viajante',
      'viajantes',
      'compartido',
      'compartir viaje',
      'viaje programado',
    ])
  ) {
    return {
      intent: 'consultar_viaje_compartido',
      line: null,
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat: null,
      asksHowLongWait,
      asksSchedules,
      asksRecentReports,
      asksReturnTrip,
      asksNews,
    };
  }

  // 11. Paradas y estaciones cercanas
  if (hasAnyKeyword(norm, ['parada', 'paradas', 'estacion cercana', 'mas cercana', 'donde tomo', 'donde espero'])) {
    return {
      intent: 'consultar_paradas',
      line: line || memory.lastLine,
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat: null,
      asksHowLongWait,
      asksSchedules,
      asksRecentReports,
      asksReturnTrip,
      asksNews,
    };
  }

  // 12. Tránsito, Rotonda McDonald's, alertas, noticias del corredor y chat
  if (
    hasAnyKeyword(norm, [
      'transito',
      'trafico',
      'rotonda',
      'mcdonald',
      'colectora',
      'corte',
      'cortes',
      'accidente',
      'choque',
      'control',
      'policial',
      'inundacion',
      'evento',
      'eventos',
      'alerta',
      'alertas',
      'chat',
      'comunidad',
      'noticias',
      'novedades',
    ])
  ) {
    return {
      intent: 'consultar_transito_eventos',
      line: memory.lastLine,
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat: null,
      asksHowLongWait,
      asksSchedules,
      asksRecentReports,
      asksReturnTrip,
      asksNews,
    };
  }

  // 13. Seguimiento con memoria contextual ("¿cuánto falta?", "¿y por dónde viene?", "¿y a la vuelta?")
  if ((asksHowLongWait || asksSchedules || asksRecentReports || asksReturnTrip) && memory.lastIntent) {
    if (memory.lastIntent === 'consultar_trenes' || memory.lastLine === 'mitre') {
      return {
        intent: 'consultar_trenes',
        line: 'mitre',
        origin: origin || memory.lastOrigin,
        destination: destination || memory.lastDestination,
        mentionedLocalities,
        requestedProviderCat: null,
        asksHowLongWait,
        asksSchedules,
        asksRecentReports,
        asksReturnTrip,
        asksNews,
      };
    }
    if (memory.lastIntent === 'consultar_colectivos' || memory.lastLine) {
      return {
        intent: 'consultar_colectivos',
        line: line || memory.lastLine,
        origin: origin || memory.lastOrigin,
        destination: destination || memory.lastDestination,
        mentionedLocalities,
        requestedProviderCat: null,
        asksHowLongWait,
        asksSchedules,
        asksRecentReports,
        asksReturnTrip,
        asksNews,
      };
    }
    if (memory.lastIntent === 'consultar_prestadores') {
      return {
        intent: 'consultar_prestadores',
        line: null,
        origin,
        destination,
        mentionedLocalities,
        requestedProviderCat: requestedProviderCat || memory.lastProviderCategory,
        asksHowLongWait,
        asksSchedules,
        asksRecentReports,
        asksReturnTrip,
        asksNews,
      };
    }
  }

  // 13b. Navegación por voz al Mapa para ver tarjetas o controles visuales
  if (
    norm === 'mapa' ||
    hasAnyKeyword(norm, [
      'ir al mapa',
      'volver al mapa',
      'abrir mapa',
      'abrir el mapa',
      'mostrar mapa',
      'ver mapa',
      'ver el mapa',
      'ver tarjetas',
      'ver las tarjetas',
      'mostrar tarjetas',
      'pantalla',
      'pantalla principal',
      'salir del asistente',
    ])
  ) {
    return {
      intent: 'ir_al_mapa',
      line: null,
      origin: null,
      destination: null,
      mentionedLocalities,
      requestedProviderCat: null,
      asksHowLongWait: false,
      asksSchedules: false,
      asksRecentReports: false,
      asksReturnTrip: false,
      asksNews: false,
    };
  }

  // 14. Ayuda general / Emergencia SOS / Saludos o interrupciones humanas
  if (
    hasAnyKeyword(norm, [
      'ayuda',
      'como funciona',
      'que haces',
      'que podes hacer',
      'que puedes hacer',
      'sos',
      'emergencia',
      'hospital',
      'guardia',
      'hola',
      'buen dia',
      'buenas tardes',
      'buenas noches',
      'gracias',
      'uppa',
      'para',
      'espera',
      'disculpa',
      'escuchame',
      'che',
      'si',
      'decime',
    ])
  ) {
    return {
      intent: 'ayuda_uppa',
      line: null,
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat: null,
      asksHowLongWait,
      asksSchedules,
      asksRecentReports,
      asksReturnTrip,
      asksNews,
    };
  }

  // 15. Cualquier otra pregunta fuera del contexto general de la plataforma UPPA
  return {
    intent: 'fuera_de_contexto',
    line: null,
    origin,
    destination,
    mentionedLocalities,
    requestedProviderCat: null,
    asksHowLongWait,
    asksSchedules,
    asksRecentReports,
    asksReturnTrip,
    asksNews,
  };
}

// ==========================================
// EXTRACCIÓN DETERMINÍSTICA PARA FORMULARIOS
// ==========================================

function extractPedirPatchFromText(
  raw: string,
  norm: string,
  draft: PedirDraftInput
): UppaPedirPatch {
  const patch: UppaPedirPatch = { applyPatch: false };

  if (hasAnyKeyword(norm, ['moto', 'moto taxi', 'mototaxi'])) {
    patch.tipoVehiculo = 'moto';
    patch.applyPatch = true;
  } else if (hasAnyKeyword(norm, ['auto', 'auto taxi', 'taxi', 'remis'])) {
    patch.tipoVehiculo = 'auto';
    patch.applyPatch = true;
  }

  const dniMatch = raw.match(/\b(\d{7,9})\b/);
  if (dniMatch) {
    patch.dni = dniMatch[1];
    patch.applyPatch = true;
  }

  const phoneMatch = raw.match(/(?:\+?54\s*9?\s*)?(\d[\d\s-]{7,13}\d)/);
  if (phoneMatch) {
    const digits = phoneMatch[1].replace(/\D/g, '');
    if (digits.length >= 8 && digits !== patch.dni) {
      if (!draft.telefono || hasAnyKeyword(norm, ['telefono', 'celular', 'whatsapp', 'numero', 'contacto'])) {
        patch.telefono = digits;
      } else {
        patch.sosTelefono = digits;
      }
      patch.applyPatch = true;
    }
  }

  const destMatch = raw.match(/(?:destino|voy a|hasta|hacia|ir a|llevar a|para)\s+([^,.;\n]{3,55})/i);
  if (destMatch && !hasAnyKeyword(norm, ['nombre', 'dni', 'telefono'])) {
    patch.destino = destMatch[1].trim();
    patch.applyPatch = true;
  }

  const origenMatch = raw.match(/(?:origen|salgo de|estoy en|desde)\s+([^,.;\n]{3,55})/i);
  if (origenMatch) {
    patch.origen = origenMatch[1].trim();
    patch.applyPatch = true;
  }

  const nameMatch = raw.match(/(?:mi nombre es|me llamo|soy|nombre)\s+([a-zA-ZáéíóúñÁÉÍÓÚÑ\s]{3,40})/i);
  if (nameMatch) {
    const candidate = nameMatch[1].trim();
    if (!/^(un|una|pasajero|viajante)$/i.test(candidate)) {
      patch.nombre = candidate;
      patch.applyPatch = true;
    }
  }

  if (hasAnyKeyword(norm, ['compartido', 'compartir'])) {
    patch.viajeCompartido = true;
    patch.applyPatch = true;
  }

  if (hasAnyKeyword(norm, ['acepto', 'aceptar', 'politica', 'politicas', 'descargo'])) {
    patch.aceptaPoliticas = true;
    patch.applyPatch = true;
  }

  if (hasAnyKeyword(norm, ['confirmo', 'confirmar', 'enviar solicitud', 'si dale', 'dale envialo', 'ok enviar'])) {
    patch.aceptaPoliticas = true;
    patch.userConfirmedSubmit = true;
    patch.applyPatch = true;
  } else if (/^(si|dale|ok|listo|confirmo)$/.test(norm)) {
    const merged: PedirDraftInput = {
      ...draft,
      ...patch,
      aceptaPoliticas: true,
    };
    const isComplete =
      Boolean(merged.origen.trim()) &&
      Boolean(merged.destino.trim()) &&
      merged.nombre.trim().length >= 2 &&
      /^\d{7,9}$/.test(merged.dni.trim());
    if (isComplete) {
      patch.aceptaPoliticas = true;
      patch.userConfirmedSubmit = true;
      patch.applyPatch = true;
    }
  }

  return patch;
}

function extractPrestarPatchFromText(
  raw: string,
  norm: string,
  draft: PrestarDraftInput
): UppaPrestarPatch {
  const patch: UppaPrestarPatch = { applyPatch: false };

  if (hasAnyKeyword(norm, ['flete', 'mudanza', 'camioneta'])) {
    patch.serviceMode = 'flete';
    patch.applyPatch = true;
  } else if (hasAnyKeyword(norm, ['delivery', 'envios', 'reparto'])) {
    patch.serviceMode = 'delivery';
    patch.applyPatch = true;
  } else if (hasAnyKeyword(norm, ['moto taxi', 'moto'])) {
    patch.serviceMode = 'moto';
    patch.applyPatch = true;
  } else if (hasAnyKeyword(norm, ['auto taxi', 'taxi', 'auto'])) {
    patch.serviceMode = 'auto';
    patch.applyPatch = true;
  }

  const hoursMatch = norm.match(/\b(2|6|12|24|48|72)\s*(?:h|hs|hora|horas)\b/);
  if (hoursMatch) {
    patch.selectedHours = Number(hoursMatch[1]);
    patch.applyPatch = true;
  }

  const dniMatch = raw.match(/\b(\d{7,9})\b/);
  if (dniMatch) {
    patch.driverDni = dniMatch[1];
    patch.applyPatch = true;
  }

  const patenteMatch = raw.toUpperCase().match(/\b([A-Z]{2}\d{3}[A-Z]{2}|[A-Z]{3}\d{3})\b/);
  if (patenteMatch) {
    patch.patente = patenteMatch[1];
    patch.applyPatch = true;
  }

  const phoneMatch = raw.match(/(?:\+?54\s*9?\s*)?(\d[\d\s-]{7,13}\d)/);
  if (phoneMatch) {
    const digits = phoneMatch[1].replace(/\D/g, '');
    if (digits.length >= 8 && digits !== patch.driverDni) {
      patch.whatsapp = digits;
      patch.applyPatch = true;
    }
  }

  const nameMatch = raw.match(/(?:mi nombre es|me llamo|soy|nombre)\s+([a-zA-ZáéíóúñÁÉÍÓÚÑ\s]{3,40})/i);
  if (nameMatch) {
    patch.driverName = nameMatch[1].trim();
    patch.applyPatch = true;
  }

  const vehMatch = raw.match(/(?:vehiculo|auto|moto|modelo)\s+([^,.;\n]{3,45})/i);
  if (vehMatch && !hasAnyKeyword(norm, ['patente', 'poliza'])) {
    patch.vehicleModel = vehMatch[1].trim();
    patch.applyPatch = true;
  }

  const seguroMatch = raw.match(/(?:seguro|aseguradora)\s+([a-zA-Z0-9\sáéíóúñÁÉÍÓÚÑ]{2,35})/i);
  if (seguroMatch) {
    patch.empresaAseguradora = seguroMatch[1].trim();
    patch.applyPatch = true;
  }

  const polizaMatch = raw.match(/(?:poliza)\s*(?:numero|nro|#|:)?\s*([a-zA-Z0-9-]{4,24})/i);
  if (polizaMatch) {
    patch.numeroPoliza = polizaMatch[1].toUpperCase();
    patch.applyPatch = true;
  }

  if (hasAnyKeyword(norm, ['acepto', 'politica', 'politicas', 'descargo'])) {
    patch.aceptaPoliticas = true;
    patch.applyPatch = true;
  }

  if (hasAnyKeyword(norm, ['confirmo', 'confirmar', 'habilitar servicio', 'habilitar']) && draft.hasReceiptProof) {
    patch.aceptaPoliticas = true;
    patch.userConfirmedSubmit = true;
    patch.applyPatch = true;
  }

  return patch;
}

const GENERIC_PROFILE_NAMES = new Set([
  'usuario uppa',
  'usuario',
  'comunidad uppa',
  'pasajero',
  'pasajero comunidad uppa',
  'pasajero uppa',
  'viajante',
  'chofer',
  'conductor',
  'prestador',
  'anonimo',
  'invitado',
]);

export function resolveUserFirstName(ctx: UppaKnowledgeContext): string | null {
  const raw = String(ctx.snapshot.user.name || '').trim();
  if (!raw) return null;
  const norm = normalizeUppaText(raw);
  if (!norm || GENERIC_PROFILE_NAMES.has(norm)) return null;
  const firstToken = raw.split(/\s+/).filter(Boolean)[0] || '';
  if (firstToken.length < 2) return null;
  return firstToken.charAt(0).toUpperCase() + firstToken.slice(1);
}

const COMMAND_REMINDER_FULL =
  'Recordá que tenés dos comandos por voz siempre disponibles: decí pantalla para ir a la pantalla principal, o decí volver si pasás a otra sección para regresar conmigo.';

const COMMAND_REMINDER_SHORT =
  'Acordate: decí pantalla para ir al mapa o volver para regresar conmigo.';

// ==========================================
// ANÁLISIS AUTOMÁTICO DE APERTURA POR UBICACIÓN
// ==========================================

export function generateUppaStartupAnalysis(ctx: UppaKnowledgeContext): UppaAssistantResponse {
  const s = ctx.snapshot;
  const city = ctx.resolvedCity;
  const updatedAtLabel = `Actualizado ${s.dateTime.timeStr}`;
  const w = s.weather;
  const firstName = resolveUserFirstName(ctx);
  const nameGreet = firstName ? `, ${firstName}` : '';
  const nameVocative = firstName ? `${firstName}, ` : '';
  const roleTitle = s.user.roleLabel ? ` con perfil de ${s.user.roleLabel}` : '';

  const isRainAlert = Boolean(w && (w.isRaining || w.willRainSoon || w.isHighRainRisk || w.rainProbability >= 55));
  const autos = s.providers.counts.auto;
  const motos = s.providers.counts.moto;
  const delivery = s.providers.counts.delivery;
  const flete = s.providers.counts.flete;

  // 1. Ubicación y clima + regla obligatoria de lluvia/resguardo y auto/moto taxi
  const weatherSentence = w
    ? isRainAlert
      ? `En ${city} el clima actual marca ${w.conditionLabel.toLowerCase()} con ${w.temperatureC} grados y ${w.rainProbability}% de probabilidad de lluvia. Para resguardarte podés acercarte a ${ctx.nearestStation.name} o a la parada ${ctx.nearestStop?.name || 'más cercana'}, y tenés ${autos} Auto Taxi y ${motos} Moto Taxi activos ahora para trasladarte.`
      : `En ${city} ahora hace ${w.temperatureC} grados con cielo ${w.conditionLabel.toLowerCase()}.`
    : `Tu ubicación detectada es ${city}.`;

  // 2. Corredor activo (solo datos de SU ubicación/corredor, sin mezclar otras localidades)
  const sightings = s.corridorStatus.recentBusSightings;
  const corridorLabel = s.location.corridorTitle;
  const corridorSentence =
    sightings.length > 0
      ? `En ${corridorLabel}, el último colectivo fue reportado hace ${sightings[0].minutesAgo} minutos en ${sightings[0].street || 'tu zona'} (${sightings[0].direction === 'hacia_zarate' ? 'sentido Zárate' : 'vuelta'}), y la Rotonda McDonald's figura ${s.corridorStatus.rotondaStage.toLowerCase()}.`
      : `En ${corridorLabel} no hay avistamientos recientes de colectivos en este momento, y el tránsito en Rotonda McDonald's está ${s.corridorStatus.rotondaStage.toLowerCase()}.`;

  // 3. Tren Mitre (estación más cercana + noticias oficiales)
  const nearestTrainEntry =
    s.trainMitre.upcomingByStation.find((st) => st.stationId === ctx.nearestStation.id) ||
    s.trainMitre.upcomingByStation[0];
  const mitreAlertNote = s.trainMitre.isServiceInterruptedNow
    ? `Atención en el Tren Mitre: ${s.trainMitre.pauseReasonLabel || s.trainMitre.officialNotice?.title || 'el servicio registra novedades operativas'}.`
    : s.trainMitre.officialNotice
    ? `Aviso ferroviario: ${s.trainMitre.officialNotice.title}.`
    : '';
  const nextBallester = nearestTrainEntry?.haciaRetiroYBallester;
  const nextZarate = nearestTrainEntry?.haciaZarate;
  const trainSentence = nextBallester || nextZarate
    ? `Respecto al Tren Mitre desde ${ctx.nearestStation.name}, ${
        nextBallester
          ? `el próximo hacia Villa Ballester sale a las ${nextBallester.departureTime} (${nextBallester.inLabel})`
          : 'no quedan salidas hacia Ballester por hoy'
      }${
        nextZarate
          ? `, y hacia Zárate a las ${nextZarate.departureTime} (${nextZarate.inLabel})`
          : ''
      }. ${mitreAlertNote}`.trim()
    : `Podés consultarme los horarios completos del Tren Mitre en ${ctx.nearestStation.name}. ${mitreAlertNote}`.trim();

  // 4. Prestadores y comercios relevantes en la zona
  const totalProviders = autos + motos + delivery + flete;
  const providersSentence =
    totalProviders > 0
      ? `Hay ${autos} Auto Taxi, ${motos} Moto Taxi, ${delivery} Delivery y ${flete} Flete activos en la plataforma.`
      : `Por ahora no hay taxis, motos, delivery ni fletes activos en línea en este instante.`;

  const spokenReply = [
    `¡Hola${nameGreet}! Soy UPPA, tu asistente por voz${roleTitle}. Si hablás en cualquier momento me detengo para escucharte. Hoy es ${s.dateTime.dayName} ${s.dateTime.day} de ${s.dateTime.month} y son las ${s.dateTime.timeStr}.`,
    weatherSentence,
    corridorSentence,
    trainSentence,
    providersSentence,
    `${nameVocative}${COMMAND_REMINDER_FULL} Te escucho cuando quieras preguntar.`,
  ]
    .filter(Boolean)
    .join(' ');

  const displaySummary: string[] = [
    `Ubicación: ${city} · Parada cercana: ${ctx.nearestStop ? `${ctx.nearestStop.name} (${ctx.nearestStop.distMeters} m)` : 'N/D'}`,
    w
      ? `Clima: ${w.temperatureC}°C (${w.conditionLabel}, ${w.rainProbability}% prob. lluvia)${isRainAlert ? ` · Resguardo en ${ctx.nearestStation.name}` : ''}`
      : 'Clima: sin lectura GPS disponible en este momento',
    sightings.length > 0
      ? `${corridorLabel}: último reporte hace ${sightings[0].minutesAgo} min · Rotonda ${s.corridorStatus.rotondaStage}`
      : `${corridorLabel}: sin reportes recientes de colectivos · Rotonda ${s.corridorStatus.rotondaStage}`,
    `Tren Mitre (${ctx.nearestStation.name}): ${
      nextBallester ? `Ballester ${nextBallester.departureTime} (${nextBallester.inLabel})` : 'Sin próximos a Ballester'
    } · ${nextZarate ? `Zárate ${nextZarate.departureTime} (${nextZarate.inLabel})` : 'Sin próximos a Zárate'}`,
    `Servicios activos: ${autos} Auto Taxi · ${motos} Moto Taxi · ${delivery} Delivery · ${flete} Flete`,
  ];

  // Si llueve y hay taxis/motos activos, incluir tarjetas directas
  const matchedProviderIds = isRainAlert
    ? ctx.activeProviders
        .filter((p) => p.serviceCategory === 'auto' || p.serviceCategory === 'moto')
        .slice(0, 4)
        .map((p) => p.id)
    : [];

  return {
    spokenReply,
    displaySummary,
    workflowMode: 'general',
    matchedProviderIds,
    matchedComercioIds: [],
    uiAction: 'none',
    updatedAtLabel,
    updatedMemory: INITIAL_UPPA_MEMORY,
  };
}

// ==========================================
// D + E. MOTOR DE DECISIONES Y PLANTILLAS
// ==========================================

function formatCorridorMatchSummary(c: CorridorRouteCatalogItem): string {
  if (c.recentSightings.length > 0) {
    const latest = c.recentSightings[0];
    return `${c.title} (${c.stopsCount} paradas): último reporte hace ${latest.minutesAgo} min en ${latest.street || 'recorrido'}`;
  }
  return `${c.title} (${c.stopsCount} paradas): recorrido registrado sin reportes comunitarios recientes`;
}

function buildProviderCardsList(
  providers: UppaKnowledgeContext['activeProviders'],
  cat: 'auto' | 'moto' | 'delivery' | 'flete' | null
): CcvProviderSnapshot[] {
  if (!cat) return providers.slice(0, 6);
  return providers.filter((p) => p.serviceCategory === cat).slice(0, 6);
}

export function processUppaDeterministicQuery(params: {
  userMessage: string;
  context: UppaKnowledgeContext;
  memory: UppaConversationMemory;
  activeWorkflow: 'general' | 'whatsapp_servicio' | 'pedir_transporte' | 'prestar_servicio';
  pedirDraft: PedirDraftInput;
  prestarDraft: PrestarDraftInput;
  interruptionLevel?: number;
}): UppaAssistantResponse {
  const {
    userMessage,
    context,
    memory,
    activeWorkflow,
    pedirDraft,
    prestarDraft,
    interruptionLevel = 0,
  } = params;
  const s = context.snapshot;
  const updatedAtLabel = `Actualizado ${s.dateTime.timeStr}`;
  const raw = userMessage.trim();
  const norm = normalizeUppaText(raw);
  const firstName = resolveUserFirstName(context);
  const nameVocative = firstName ? `${firstName}, ` : '';
  const nameComma = firstName ? `, ${firstName}` : '';
  const isFastCompact = interruptionLevel >= 2;

  const interpreted = interpretUppaQuery(
    raw,
    memory,
    activeWorkflow,
    context.activeComercios
  );

  const nextMemory: UppaConversationMemory = {
    lastLine: interpreted.line || memory.lastLine,
    lastOrigin: interpreted.origin || memory.lastOrigin,
    lastDestination: interpreted.destination || memory.lastDestination,
    lastTransportType:
      interpreted.intent === 'consultar_trenes'
        ? 'tren'
        : interpreted.intent === 'consultar_colectivos'
        ? 'colectivo'
        : interpreted.requestedProviderCat || memory.lastTransportType,
    lastProviderCategory: interpreted.requestedProviderCat || memory.lastProviderCategory,
    lastIntent: interpreted.intent === 'admin_blocked' ? memory.lastIntent : interpreted.intent,
  };

  // 1. Bloqueo estricto de datos de administrador / credenciales
  if (interpreted.intent === 'admin_blocked') {
    return {
      spokenReply:
        `${nameVocative}por seguridad y privacidad de UPPA no tengo acceso ni puedo brindar códigos numéricos de administrador, claves internas ni datos privados de usuarios. ${COMMAND_REMINDER_SHORT}`,
      displaySummary: [
        'Acceso restringido: no se exponen PINs, códigos ni datos internos de administración.',
        'Consultas habilitadas: colectivos, Tren Mitre, clima, paradas, prestadores y comercios.',
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      updatedAtLabel,
      updatedMemory: memory,
    };
  }

  // 1b. Comandos de control de voz / micrófono manos libres
  if (interpreted.intent === 'comando_voz_control') {
    const action = interpreted.voiceControlAction || 'none';
    const spokenMap: Record<NonNullable<UppaAssistantResponse['voiceControlAction']>, string> = {
      none: '',
      pause_mic: `${nameVocative}micrófono en pausa. Cuando quieras hablar de nuevo, decime activar micrófono.`,
      resume_mic: `¡Sí${nameComma}, acá estoy! Micrófono activo. ${COMMAND_REMINDER_SHORT}`,
      mute_voice: '',
      unmute_voice: `Voz activada de nuevo${nameComma}. Te escucho, decime qué necesitás.`,
    };
    return {
      spokenReply: spokenMap[action],
      displaySummary: [],
      workflowMode: activeWorkflow,
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      voiceControlAction: action,
      updatedAtLabel,
      updatedMemory: memory,
    };
  }

  // 1c. Explicación detallada de Formulario de Pasajero, Cómo pedir Taxi/Moto, Proceso del Viaje y Seguridad
  if (interpreted.intent === 'explicar_viaje_seguridad') {
    const asksForm = hasAnyKeyword(norm, ['formulario', 'llenar', 'completar', 'campos', 'datos', 'pedir', 'pido', 'solicito', 'pasajero']);
    const asksSecurity = hasAnyKeyword(norm, ['segur', 'confi', 'dni', 'codigo', 'sos', 'poliza', 'descargo', 'proceso', 'pasos', 'funciona']);
    const asksQuickHowToOrder =
      hasAnyKeyword(norm, ['como pido', 'como puedo pedir', 'como pedir', 'como se pide', 'como solicito', 'como llamo', 'como tomo']) &&
      !hasAnyKeyword(norm, ['formulario', 'llenar', 'completar', 'segur', 'confi', 'proceso', 'paso a paso', 'pasos']);

    const quickHowToOrderGuide = isFastCompact
      ? `${nameVocative}decí pantalla para ir al mapa, tocás Pedir Transporte, elegís Auto o Moto, cargás origen, destino, nombre, DNI privado y teléfono, y lo reciben los choferes activos con código de viaje seguro. Si querés que lo pida yo por voz, decime quiero pedir un auto o una moto.`
      : `${nameVocative}para pedir un Auto Taxi o una Moto Taxi tocás Pedir Transporte en la pantalla principal, elegís Auto o Moto, cargás origen, destino, nombre, tu DNI que queda privado y tu teléfono, aceptás Política y Descargo y lo reciben los choferes activos al instante con código de viaje seguro. Si querés que lo carguemos ahora por voz, decime quiero pedir un auto o quiero pedir una moto. ${COMMAND_REMINDER_SHORT}`;

    const formGuide =
      `${nameVocative}para llenar el formulario de Pasajero en Solicitud de Transporte Alternativo necesitás completar estos datos: primero, tu Origen en "¿Dónde estás?", que podés tomar con tu GPS o escribir la calle; segundo, tu Destino en "¿Hacia dónde vas?"; tercero, elegís el tipo de vehículo entre Moto Taxi o Auto Taxi, y si elegís Auto Taxi con autos activos podés activar la opción Viaje Compartido; cuarto, cargás tu nombre completo y tu DNI de 7 a 9 dígitos; quinto, tu teléfono o WhatsApp, y si querés un número de contacto SOS de emergencia; por último, aceptás la Política y Descargo. La solicitud queda visible 12 minutos para los choferes habilitados, y si querés también te la voy completando yo mismo por voz.`;

    const safetyGuide =
      `${nameVocative}te explico paso a paso cómo funciona el proceso del viaje para que viajes con total tranquilidad y seguridad. Primero, todos los prestadores activos pasaron por un registro con vehículo, patente, empresa aseguradora, número de póliza, DNI y un Índice de Seguridad visible junto a las calificaciones de vecinos. Segundo, tu DNI es completamente privado: nunca se publica de forma abierta y solo lo ve el chofer o participante que acepta tu viaje. Tercero, cuando un chofer acepta tu pedido, recibís su ficha con WhatsApp directo, seguimiento por GPS y un Código de Viaje único de seguridad; antes de subir al vehículo validás ese código con el chofer para confirmar que es la unidad asignada. Si estás en Viaje Compartido, además confirmás tocando SUBIR AL VEHICULO al abordar. Cuarto, durante todo el viaje ves el progreso en vivo, tenés el botón rojo SOS en la barra superior para enviar una alerta inmediata por WhatsApp a tu contacto de emergencia, y al finalizar podés calificar al conductor de 1 a 5 estrellas.`;

    const spokenReply = asksQuickHowToOrder
      ? quickHowToOrderGuide
      : asksForm && asksSecurity
      ? `${formGuide} ${safetyGuide} ${COMMAND_REMINDER_SHORT}`
      : asksForm && !hasAnyKeyword(norm, ['proceso', 'segur', 'confi', 'pasa despues', 'como es el viaje'])
      ? `${formGuide} Por seguridad, tu DNI queda oculto al público y al aceptar un chofer recibís un código de viaje único para validar antes de subir. ${COMMAND_REMINDER_SHORT}`
      : `${safetyGuide} ${COMMAND_REMINDER_SHORT}`;

    return {
      spokenReply,
      displaySummary: [
        'Guía completa de Pasajero, Código de Viaje, DNI privado, Póliza y botón SOS.',
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 2. Flujo guiado determinístico: Pedir Transporte Alternativo
  if (interpreted.intent === 'pedir_transporte') {
    const patch = extractPedirPatchFromText(raw, norm, pedirDraft);
    const merged: PedirDraftInput = {
      origen: patch.origen !== undefined ? patch.origen : pedirDraft.origen,
      destino: patch.destino !== undefined ? patch.destino : pedirDraft.destino,
      tipoVehiculo: patch.tipoVehiculo || pedirDraft.tipoVehiculo,
      nombre: patch.nombre !== undefined ? patch.nombre : pedirDraft.nombre,
      dni: patch.dni !== undefined ? patch.dni : pedirDraft.dni,
      telefono: patch.telefono !== undefined ? patch.telefono : pedirDraft.telefono,
      sosTelefono: patch.sosTelefono !== undefined ? patch.sosTelefono : pedirDraft.sosTelefono,
      viajeCompartido: patch.viajeCompartido !== undefined ? patch.viajeCompartido : pedirDraft.viajeCompartido,
      aceptaPoliticas: patch.aceptaPoliticas !== undefined ? patch.aceptaPoliticas : pedirDraft.aceptaPoliticas,
    };

    const missing: string[] = [];
    if (!merged.destino.trim()) missing.push('destino del viaje');
    if (merged.nombre.trim().length < 2) missing.push('tu nombre completo');
    if (!/^\d{7,9}$/.test(merged.dni.trim())) missing.push('tu DNI de 7 a 9 dígitos');
    if (!merged.telefono.trim()) missing.push('tu número de teléfono');

    let spokenReply = '';
    if (patch.userConfirmedSubmit && missing.length === 0) {
      spokenReply = `Perfecto${nameComma}, ya confirmamos tu pedido de ${
        merged.tipoVehiculo === 'moto' ? 'Moto Taxi' : 'Auto Taxi'
      } desde ${merged.origen} hacia ${merged.destino}. Procesando envío a los choferes activos. ${COMMAND_REMINDER_SHORT}`;
    } else if (missing.length === 0) {
      patch.readyForConfirmation = true;
      spokenReply = `${nameVocative}completé tus datos de ${
        merged.tipoVehiculo === 'moto' ? 'Moto Taxi' : 'Auto Taxi'
      }: salida en ${merged.origen}, destino ${merged.destino}, pasajero ${merged.nombre}. Decime confirmar para publicarlo, o pantalla para verlo en el mapa.`;
    } else {
      spokenReply = `${nameVocative}vamos a pedir un ${
        merged.tipoVehiculo === 'moto' ? 'Moto Taxi' : 'Auto Taxi'
      } por voz. Para continuar, decime tu ${missing[0]}. ${isFastCompact ? '' : COMMAND_REMINDER_SHORT}`.trim();
    }

    return {
      spokenReply,
      displaySummary: [
        `Vehículo: ${merged.tipoVehiculo === 'moto' ? 'Moto Taxi' : 'Auto Taxi'}`,
        `Origen: ${merged.origen || 'Sin definir'} → Destino: ${merged.destino || 'Pendiente'}`,
        missing.length > 0 ? `Falta completar: ${missing.join(', ')}` : 'Datos completos · Listo para confirmar',
      ],
      workflowMode: 'pedir_transporte',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      updatedAtLabel,
      updatedMemory: nextMemory,
      pedirTransportePatch: patch,
    };
  }

  // 3. Flujo guiado determinístico: Prestar Servicio
  if (interpreted.intent === 'prestar_servicio') {
    const patch = extractPrestarPatchFromText(raw, norm, prestarDraft);
    const merged: PrestarDraftInput = {
      ...prestarDraft,
      serviceMode: patch.serviceMode || prestarDraft.serviceMode,
      selectedHours:
        patch.selectedHours === 2 ||
        patch.selectedHours === 6 ||
        patch.selectedHours === 12 ||
        patch.selectedHours === 24 ||
        patch.selectedHours === 48 ||
        patch.selectedHours === 72
          ? patch.selectedHours
          : prestarDraft.selectedHours,
      driverName: patch.driverName !== undefined ? patch.driverName : prestarDraft.driverName,
      driverDni: patch.driverDni !== undefined ? patch.driverDni : prestarDraft.driverDni,
      whatsapp: patch.whatsapp !== undefined ? patch.whatsapp : prestarDraft.whatsapp,
      vehicleModel: patch.vehicleModel !== undefined ? patch.vehicleModel : prestarDraft.vehicleModel,
      patente: patch.patente !== undefined ? patch.patente : prestarDraft.patente,
      empresaAseguradora:
        patch.empresaAseguradora !== undefined ? patch.empresaAseguradora : prestarDraft.empresaAseguradora,
      numeroPoliza: patch.numeroPoliza !== undefined ? patch.numeroPoliza : prestarDraft.numeroPoliza,
      aceptaPoliticas: patch.aceptaPoliticas !== undefined ? patch.aceptaPoliticas : prestarDraft.aceptaPoliticas,
    };

    const missing: string[] = [];
    if (!merged.driverName.trim()) missing.push('nombre completo');
    if (!/^\d{7,9}$/.test(merged.driverDni.trim())) missing.push('DNI');
    if (merged.whatsapp.replace(/\D/g, '').length < 8) missing.push('WhatsApp');
    if (!merged.vehicleModel.trim()) missing.push('modelo del vehículo');
    if (!merged.patente.trim()) missing.push('patente');
    if (!merged.empresaAseguradora.trim() || !merged.numeroPoliza.trim()) missing.push('aseguradora y póliza');

    let spokenReply = '';
    if (patch.userConfirmedSubmit && missing.length === 0 && merged.hasReceiptProof) {
      spokenReply = `Confirmado, ${merged.driverName}. Procesando tu habilitación de ${merged.serviceMode.toUpperCase()} por ${merged.selectedHours} horas en UPPA. ${COMMAND_REMINDER_SHORT}`;
    } else if (missing.length === 0 && !merged.hasReceiptProof) {
      patch.requestReceiptUpload = true;
      spokenReply = `${nameVocative}tus datos ya están cargados. Para completar el alta, transferí el pase de ${merged.selectedHours} horas al alias luciaveronicag y decí pantalla para ir al mapa en la sección de prestadores y adjuntar el comprobante, o volver para regresar conmigo.`;
    } else if (missing.length === 0 && merged.hasReceiptProof) {
      patch.readyForConfirmation = true;
      spokenReply = `${nameVocative}todo listo con tu comprobante adjunto. Decime confirmar para habilitar tu servicio ahora. ${COMMAND_REMINDER_SHORT}`;
    } else {
      spokenReply = `${nameVocative}vamos a registrar tu servicio de ${merged.serviceMode.toUpperCase()} por voz. Decime tu ${missing[0]}. ${isFastCompact ? '' : COMMAND_REMINDER_SHORT}`.trim();
    }

    return {
      spokenReply,
      displaySummary: [
        `Categoría: ${merged.serviceMode.toUpperCase()} · Pase ${merged.selectedHours} hs`,
        missing.length > 0
          ? `Faltan datos: ${missing.join(', ')}`
          : merged.hasReceiptProof
          ? 'Datos y comprobante cargados · Listo para confirmar'
          : 'Datos listos · Falta adjuntar comprobante (Alias: luciaveronicag)',
      ],
      workflowMode: 'prestar_servicio',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      updatedAtLabel,
      updatedMemory: nextMemory,
      prestarServicioPatch: patch,
    };
  }

  // 4. Resumen completo por ubicación
  if (interpreted.intent === 'resumen_ubicacion') {
    const startup = generateUppaStartupAnalysis(context);
    return {
      ...startup,
      updatedMemory: nextMemory,
    };
  }

  // 5. Clima, temperatura y resguardo ante lluvia
  if (interpreted.intent === 'consultar_clima') {
    const w = s.weather;
    const autos = s.providers.counts.auto;
    const motos = s.providers.counts.moto;
    if (!w) {
      return {
        spokenReply: `${nameVocative}por el momento no tengo lectura meteorológica en vivo para ${context.resolvedCity}. Activá el GPS para obtener temperatura y probabilidad de lluvia exactas. ${COMMAND_REMINDER_SHORT}`,
        displaySummary: [`Ubicación: ${context.resolvedCity}`, 'Sin telemetría meteorológica en este instante.'],
        workflowMode: 'general',
        matchedProviderIds: [],
        matchedComercioIds: [],
        uiAction: 'none',
        updatedAtLabel,
        updatedMemory: nextMemory,
      };
    }

    const isRainQuestion = hasAnyKeyword(norm, ['probabilidad', 'lluvia', 'llueve', 'lloviendo', 'tormenta']);
    const isRainRisk = Boolean(w.isRaining || w.willRainSoon || w.isHighRainRisk || w.rainProbability >= 55);
    const rainGuide = isRainRisk
      ? `Como hay alerta de lluvia, te recomiendo resguardarte en ${context.nearestStation.name}${
          context.nearestStop ? ` o en la parada ${context.nearestStop.name}` : ''
        }. Tenés ${autos} Auto Taxi y ${motos} Moto Taxi activos para trasladarte sin mojarte.`
      : `Por ahora no se registran lluvias activas en ${context.resolvedCity}.`;

    const matchedProviderIds = isRainRisk
      ? context.activeProviders
          .filter((p) => p.serviceCategory === 'auto' || p.serviceCategory === 'moto')
          .slice(0, 4)
          .map((p) => p.id)
      : [];

    const spokenReply = isRainQuestion
      ? isFastCompact
        ? `${nameVocative}en ${context.resolvedCity} hay ${w.rainProbability}% de probabilidad de lluvia y ${w.temperatureC} grados. ${rainGuide}`
        : `${nameVocative}en ${context.resolvedCity} en este momento hay un ${w.rainProbability}% de probabilidad de lluvia, con ${w.temperatureC} grados (sensación de ${w.apparentTemperatureC} grados), cielo ${w.conditionLabel.toLowerCase()} y viento a ${w.windSpeedKmh} kilómetros por hora. ${rainGuide} ${COMMAND_REMINDER_SHORT}`
      : isFastCompact
      ? `${nameVocative}en ${context.resolvedCity} hace ${w.temperatureC} grados, cielo ${w.conditionLabel.toLowerCase()} y ${w.rainProbability}% de probabilidad de lluvia. ${rainGuide}`
      : `${nameVocative}en ${context.resolvedCity} la temperatura es de ${w.temperatureC} grados (sensación de ${w.apparentTemperatureC} grados), cielo ${w.conditionLabel.toLowerCase()}, viento a ${w.windSpeedKmh} kilómetros por hora y ${w.rainProbability}% de probabilidad de lluvia. ${rainGuide} ${COMMAND_REMINDER_SHORT}`;

    return {
      spokenReply,
      displaySummary: [
        `Clima en ${context.resolvedCity}: ${w.temperatureC}°C · ${w.conditionLabel}`,
        `Probabilidad de lluvia: ${w.rainProbability}% · Viento: ${w.windSpeedKmh} km/h`,
        isRainRisk
          ? `Resguardo sugerido: ${context.nearestStation.name} · ${autos} Auto Taxi y ${motos} Moto Taxi activos`
          : `Sin alertas de lluvia en ${context.resolvedCity}`,
      ],
      workflowMode: 'general',
      matchedProviderIds,
      matchedComercioIds: [],
      uiAction: 'none',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 6. Fecha, día, mes, año y hora exacta
  if (interpreted.intent === 'consultar_fecha_hora') {
    return {
      spokenReply: `${nameVocative}hoy es ${s.dateTime.dayName} ${s.dateTime.day} de ${s.dateTime.month} de ${s.dateTime.year}, y en ${context.resolvedCity} son las ${s.dateTime.timeStr}. ${COMMAND_REMINDER_SHORT}`,
      displaySummary: [
        `Fecha: ${s.dateTime.dayName} ${s.dateTime.day} de ${s.dateTime.month} de ${s.dateTime.year}`,
        `Hora actual: ${s.dateTime.timeStr} (${context.resolvedCity})`,
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 7. Trenes Mitre y noticias ferroviarias
  if (interpreted.intent === 'consultar_trenes') {
    const requestedStation =
      s.trainMitre.upcomingByStation.find((st) =>
        interpreted.mentionedLocalities.some((loc) =>
          st.stationName.toLowerCase().includes(normalizeUppaText(loc))
        )
      ) ||
      s.trainMitre.upcomingByStation.find((st) => st.stationId === context.nearestStation.id) ||
      s.trainMitre.upcomingByStation[0];

    const noticeText = s.trainMitre.isServiceInterruptedNow
      ? `Aviso oficial vigente: ${s.trainMitre.pauseReasonLabel || s.trainMitre.officialNotice?.title || 'servicio ferroviario con interrupción o pausa operativa'}.`
      : s.trainMitre.officialNotice
      ? `Novedad oficial del Tren Mitre: ${s.trainMitre.officialNotice.title}. ${s.trainMitre.officialNotice.body || ''}`
      : 'Sin alertas oficiales de interrupción registradas en este momento.';

    const bal = requestedStation?.haciaRetiroYBallester;
    const zar = requestedStation?.haciaZarate;
    const dirBal = bal
      ? `hacia Villa Ballester (combinación a Retiro) el tren ${bal.trainNo} sale a las ${bal.departureTime} (${bal.inLabel})`
      : 'no hay más servicios programados hacia Villa Ballester por el resto del día';
    const dirZar = zar
      ? `hacia Zárate el tren ${zar.trainNo} sale a las ${zar.departureTime} (${zar.inLabel})`
      : 'no hay más servicios programados hacia Zárate por el resto del día';

    return {
      spokenReply: `${nameVocative}en la estación ${requestedStation?.stationName || context.nearestStation.name} de la Línea Mitre, ${dirBal}, y ${dirZar}. ${noticeText} Te abro horarios de trenes; decí volver para regresar conmigo, o pantalla para ir al mapa.`,
      displaySummary: [
        `Estación: ${requestedStation?.stationName || context.nearestStation.name} (grilla ${s.trainMitre.dayType.replace('_', ' ')})`,
        bal ? `Hacia V. Ballester / Retiro: ${bal.departureTime} (${bal.inLabel}) · Tren ${bal.trainNo}` : 'Hacia V. Ballester: sin próximas salidas hoy',
        zar ? `Hacia Zárate: ${zar.departureTime} (${zar.inLabel}) · Tren ${zar.trainNo}` : 'Hacia Zárate: sin próximas salidas hoy',
        noticeText,
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'open_tren',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 8. Colectivos (interpretación origen/destino + líneas + reportes reales + análisis de confiabilidad)
  if (interpreted.intent === 'consultar_colectivos') {
    const catalog = s.allCorridorCatalog;
    let matchedCorridors: CorridorRouteCatalogItem[] = [];

    if (interpreted.line && interpreted.line !== 'mitre') {
      matchedCorridors = catalog.filter((c) => c.lineNumber === interpreted.line);
    }

    const filterOrigin = interpreted.origin || (interpreted.destination ? context.resolvedCity : null);
    const filterDest = interpreted.destination;

    if (matchedCorridors.length === 0 && (filterOrigin || filterDest)) {
      const normOrigin = filterOrigin ? normalizeUppaText(filterOrigin) : '';
      const normDest = filterDest ? normalizeUppaText(filterDest) : '';
      matchedCorridors = catalog.filter((c) => {
        const hasO = !normOrigin || c.localities.some((l) => normOrigin.includes(l) || l.includes(normOrigin));
        const hasD = !normDest || c.localities.some((l) => normDest.includes(l) || l.includes(normDest));
        return hasO && hasD;
      });
    }

    // Si no especificó línea ni otro destino, usar estrictamente el corredor de su ubicación actual
    if (matchedCorridors.length === 0) {
      matchedCorridors = catalog.filter((c) => c.corridorId === s.location.activeCorridor);
    }

    const allSightings = matchedCorridors.flatMap((c) =>
      c.recentSightings.map((sg) => ({ ...sg, lineTitle: c.title }))
    );

    const w = s.weather;
    const isRain = Boolean(w && (w.isRaining || w.isHighRainRisk));
    const rainAddon =
      isRain && s.providers.counts.auto + s.providers.counts.moto > 0
        ? ` Como hay alerta de lluvia, también tenés ${s.providers.counts.auto} Auto Taxi y ${s.providers.counts.moto} Moto Taxi disponibles.`
        : '';

    let spokenReply = '';
    if (interpreted.asksHowLongWait && allSightings.length === 0) {
      const lineNames = matchedCorridors.map((c) => c.title).join(', ');
      spokenReply = isFastCompact
        ? `${nameVocative}no hay reportes recientes para ${lineNames} en este momento, así que no puedo calcular los minutos sin inventarlos. ${rainAddon} ${COMMAND_REMINDER_SHORT}`.trim()
        : `${nameVocative}no hay una ubicación reciente reportada por la comunidad para ${lineNames} en este momento, por eso no puedo calcular cuántos minutos faltan exactamente sin inventar el dato. Podés consultar las paradas del recorrido o pedir un transporte alternativo.${rainAddon} ${COMMAND_REMINDER_SHORT}`;
    } else if (filterOrigin && filterDest) {
      const names = matchedCorridors.map((c) => `Línea ${c.lineNumber.toUpperCase()} (${c.title})`).join(', ');
      const reportTxt =
        allSightings.length > 0
          ? `El reporte comunitario más reciente es de hace ${allSightings[0].minutesAgo} minutos en ${allSightings[0].street || 'el corredor'}.`
          : 'Por ahora no hay reportes comunitarios recientes de ubicación en vivo para ese tramo.';
      spokenReply = isFastCompact
        ? `${nameVocative}entre ${filterOrigin} y ${filterDest} tenés ${names}. ${reportTxt}${rainAddon} ${COMMAND_REMINDER_SHORT}`
        : `${nameVocative}para viajar entre ${filterOrigin} y ${filterDest} tenés registradas opciones compatibles: ${names}. ${reportTxt} ¿Querés consultar paradas, ver reportes o pedir un servicio alternativo?${rainAddon} ${COMMAND_REMINDER_SHORT}`;
    } else if (allSightings.length > 0) {
      const latest = allSightings[0];
      spokenReply = `${nameVocative}para ${matchedCorridors[0].title}, el último reporte comunitario confirmado es de hace ${latest.minutesAgo} minutos en ${latest.street || 'el recorrido'}${
        latest.speedKmH ? `, circulando a ${latest.speedKmH} kilómetros por hora` : ''
      }. En Rotonda McDonald's el tránsito está ${s.corridorStatus.rotondaStage.toLowerCase()}.${rainAddon} ${COMMAND_REMINDER_SHORT}`;
    } else {
      spokenReply = `${nameVocative}en ${matchedCorridors[0].title} (${matchedCorridors[0].stopsCount} paradas registradas) no hay avistamientos recientes de colectivos en los últimos minutos. El tránsito de Rotonda McDonald's se encuentra ${s.corridorStatus.rotondaStage.toLowerCase()}.${rainAddon} ${COMMAND_REMINDER_SHORT}`;
    }

    return {
      spokenReply,
      displaySummary: [
        ...matchedCorridors.slice(0, 3).map(formatCorridorMatchSummary),
        `Tránsito Rotonda McDonald's: ${s.corridorStatus.rotondaStage} · Parada cercana: ${
          context.nearestStop ? `${context.nearestStop.name} (${context.nearestStop.distMeters} m)` : 'N/D'
        }`,
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: interpreted.asksSchedules ? 'open_stops' : 'none',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 9. Prestadores activos (Auto Taxi, Moto Taxi, Delivery, Flete) con WhatsApp directo
  if (interpreted.intent === 'consultar_prestadores') {
    const cat = interpreted.requestedProviderCat;
    const matched = buildProviderCardsList(context.activeProviders, cat);
    const counts = s.providers.counts;

    const catLabel =
      cat === 'delivery'
        ? 'Delivery'
        : cat === 'flete'
        ? 'Flete'
        : cat === 'moto'
        ? 'Moto Taxi'
        : cat === 'auto'
        ? 'Auto Taxi'
        : 'prestadores';

    let spokenReply = '';
    if (matched.length > 0) {
      const namesPreview = matched
        .slice(0, isFastCompact ? 2 : 3)
        .map((p) => `${p.driverName}, con ${p.vehicleModel} en ${p.ciudad}`)
        .join('; ');
      spokenReply = isFastCompact
        ? `${nameVocative}hay ${matched.length} de ${catLabel}: ${namesPreview}. Decí pantalla para ver sus tarjetas o volver para regresar conmigo.`
        : `${nameVocative}encontré ${matched.length} opciones de ${catLabel} activas: ${namesPreview}. Para ver sus tarjetas y escribirles por WhatsApp directo, decí pantalla para ir al mapa, y luego volver para regresar conmigo.`;
    } else {
      spokenReply = `${nameVocative}en este momento no hay servicios de ${catLabel} activos en línea. Actualmente están activos ${counts.auto} Auto Taxi, ${counts.moto} Moto Taxi, ${counts.delivery} Delivery y ${counts.flete} Flete. ${COMMAND_REMINDER_SHORT}`;
    }

    return {
      spokenReply,
      displaySummary: [
        `Disponibles ahora: ${counts.auto} Auto Taxi · ${counts.moto} Moto Taxi · ${counts.delivery} Delivery · ${counts.flete} Flete`,
        matched.length > 0
          ? `Mostrando ${matched.length} ${catLabel} con contacto directo por WhatsApp`
          : `No se registran ${catLabel} activos en este instante`,
      ],
      workflowMode: matched.length > 0 ? 'whatsapp_servicio' : 'general',
      matchedProviderIds: matched.map((p) => p.id),
      matchedComercioIds: [],
      uiAction: matched.length === 0 ? 'open_taxis' : 'none',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 10. Comercios / Directorio comercial registrado en UPPA (específico por rubro/nombre o directorio general)
  if (interpreted.intent === 'consultar_comercios') {
    const comercios = context.activeComercios;
    const cityNorm = normalizeUppaText(context.resolvedCity);
    const isZoneMatch = (c: CcvComercioSnapshot) =>
      normalizeUppaText(c.zone).includes(cityNorm) ||
      (normalizeUppaText(c.zone).includes('zarate') &&
        normalizeUppaText(c.zone).includes('campana'));

    const specificCheck = detectSpecificCommerceQuery(norm, comercios);

    if (specificCheck.isSpecific) {
      const specificMatches = specificCheck.matchedComercios;
      const localSpecific = specificMatches.filter(isZoneMatch);
      const listToShow = (localSpecific.length > 0 ? localSpecific : specificMatches).slice(0, 4);
      const label = specificCheck.requestedLabel || 'ese rubro';

      if (listToShow.length > 0) {
        const spokenReply =
          listToShow.length === 1
            ? `${nameVocative}sobre ${label}, encontré a ${listToShow[0].businessName}, de ${listToShow[0].category} en ${listToShow[0].zone}. ${listToShow[0].title}. Decí pantalla para ver su tarjeta y WhatsApp, o volver para regresar conmigo.`
            : `${nameVocative}sobre ${label}, encontré ${listToShow.length} opciones: ${listToShow
                .map((c) => `${c.businessName}, ${c.category} en ${c.zone}`)
                .join('; ')}. Decí pantalla para ver sus tarjetas, o volver para regresar conmigo.`;

        return {
          spokenReply,
          displaySummary: listToShow.map(
            (c) => `${c.businessName} · ${c.category} (${c.zone})`
          ),
          workflowMode: 'general',
          matchedProviderIds: [],
          matchedComercioIds: listToShow.map((c) => c.id),
          uiAction: 'none',
          updatedAtLabel,
          updatedMemory: nextMemory,
        };
      }

      return {
        spokenReply: `${nameVocative}en este momento no hay comercios de ${label} registrados en UPPA para tu zona (${context.resolvedCity}). Si querés, podés preguntarme por otro rubro o por los comercios activos. ${COMMAND_REMINDER_SHORT}`,
        displaySummary: [
          `Sin comercios de ${label} registrados en ${context.resolvedCity} en este momento.`,
        ],
        workflowMode: 'general',
        matchedProviderIds: [],
        matchedComercioIds: [],
        uiAction: 'none',
        updatedAtLabel,
        updatedMemory: nextMemory,
      };
    }

    const localMatches = comercios.filter(isZoneMatch);
    const listToShow: CcvComercioSnapshot[] = (localMatches.length > 0 ? localMatches : comercios).slice(0, 4);

    const spokenReply =
      listToShow.length > 0
        ? `${nameVocative}en el directorio comercial para tu zona hay ${
            listToShow.length === 1 ? '1 comercio activo' : `${listToShow.length} comercios activos`
          }: ${listToShow
            .map((c) => `${c.businessName}, de ${c.category} en ${c.zone}`)
            .join('; ')}. Decí pantalla para ver sus tarjetas, o volver para regresar conmigo.`
        : `${nameVocative}por el momento no hay comercios activos publicados en tu localidad. ${COMMAND_REMINDER_SHORT}`;

    return {
      spokenReply,
      displaySummary:
        listToShow.length > 0
          ? listToShow.map((c) => `${c.businessName} · ${c.category} (${c.zone})`)
          : ['Sin comercios activos registrados en este momento.'],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: listToShow.map((c) => c.id),
      uiAction: 'none',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 11. Viaje Compartido y Viajantes (estado en vivo + explicación completa paso a paso)
  if (interpreted.intent === 'consultar_viaje_compartido') {
    const sh = s.sharedRides;
    const autos = s.providers.counts.auto;
    const destText =
      sh.sharedDestinations.length > 0
        ? `Destinos publicados ahora: ${sh.sharedDestinations.join(', ')}.`
        : 'Por el momento no hay destinos compartidos publicados en vivo.';

    const liveStatus = `${nameVocative}en Viaje Compartido ahora hay ${sh.activeViajantesCount} viajes programados por viajantes y ${sh.openSharedRequestsCount} solicitudes compartidas abiertas, con ${autos} Auto Taxi activos en la plataforma. ${destText}`;

    const fullSharedGuide =
      'Te cuento en detalle cómo funciona el Viaje Compartido y cómo completar el formulario. Primero, el Viaje Compartido solo está disponible para Auto Taxi cuando hay autos activos en línea, y permite que un Pasajero y un Viajante compartan un mismo recorrido compatible para dividir el costo del viaje. Si sos Pasajero y querés publicar uno, llenás el formulario de Pedir Transporte con tu Origen, tu Destino, elegís Auto Taxi y activás la casilla de Viaje Compartido; luego completás tu nombre completo, tu DNI de 7 a 9 dígitos que queda privado, tu teléfono o WhatsApp y un contacto SOS opcional, aceptás Política y Descargo y lo enviás. Si preferís actuar como Viajante, cambiás tu perfil a Viajante y podés sumarte a un pedido compatible en vivo o entrar a Agendar Viaje en segundo plano cargando fecha, horario, zona de salida, destino, nombre y DNI privado: el testigo se enciende en ámbar con alarma sonora apenas detecta coincidencia y pasa a verde cuando se empareja. Por seguridad, al aceptar un chofer verificado se genera un Código de Viaje único que validan antes de subir, y al abordar el auto ambos tocan SUBIR AL VEHICULO para avanzar con seguimiento en vivo y botón rojo SOS disponible.';

    const spokenReply = interpreted.asksFormOrProcessDetail
      ? `${liveStatus} ${fullSharedGuide} ${COMMAND_REMINDER_SHORT}`
      : isFastCompact
      ? `${liveStatus} Solo con Auto Taxi activos, DNI privado y Código de Viaje seguro. ${COMMAND_REMINDER_SHORT}`
      : `${liveStatus} Recordá que funciona solo con Auto Taxi activos para dividir costos entre Pasajero y Viajante, con DNI privado, Código de Viaje y botón SUBIR AL VEHICULO. Si querés que te explique cómo llenar el formulario paso a paso, pedímelo. ${COMMAND_REMINDER_SHORT}`;

    return {
      spokenReply,
      displaySummary: [
        `Viajantes activos: ${sh.activeViajantesCount} · Solicitudes compartidas: ${sh.openSharedRequestsCount}`,
        destText,
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 12. Paradas y estaciones cercanas
  if (interpreted.intent === 'consultar_paradas') {
    const stop = context.nearestStop;
    const st = s.location.nearestTrainStation;
    const spokenReply = stop
      ? `${nameVocative}tu parada más cercana del corredor ${s.location.corridorTitle} es ${stop.name}, a ${stop.distMeters} metros (${stop.walkMin} minutos caminando). La estación del Tren Mitre más próxima es ${st.name}, a ${st.distKm} kilómetros. Te abro paradas; decí volver para regresar conmigo, o pantalla para ir al mapa.`
      : `${nameVocative}tu estación del Tren Mitre más cercana es ${st.name}, a ${st.distKm} kilómetros. Te abro paradas; decí volver para regresar conmigo, o pantalla para ir al mapa.`;

    return {
      spokenReply,
      displaySummary: [
        stop ? `Parada cercana: ${stop.name} (${stop.distMeters} m · ~${stop.walkMin} min a pie)` : 'Parada GPS pendiente',
        `Estación Tren Mitre cercana: ${st.name} (${st.distKm} km)`,
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'open_stops',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 13. Tránsito, eventos activos y chat comunitario segmentado a su ubicación
  if (interpreted.intent === 'consultar_transito_eventos') {
    const incidents = s.corridorStatus.incidentEvents;
    const chatMsgs = s.corridorStatus.segmentedChatMessages;
    const incText =
      incidents.length > 0
        ? `Hay ${incidents.length} alertas activas en tu corredor: ${incidents
            .slice(0, 2)
            .map((e) => `${e.title} en ${e.street || 'el corredor'} (hace ${e.minutesAgo} min)`)
            .join(', ')}.`
        : `No hay cortes, accidentes ni alertas de tránsito activas en tu corredor.`;
    const chatText =
      chatMsgs.length > 0
        ? `En el chat de tu zona, ${chatMsgs[chatMsgs.length - 1].author} comentó hace ${chatMsgs[chatMsgs.length - 1].minutesAgo} minutos: "${chatMsgs[chatMsgs.length - 1].text}".`
        : 'Sin mensajes recientes en el chat de tu corredor.';

    return {
      spokenReply: `${nameVocative}en ${s.location.corridorTitle}, la Rotonda McDonald's está en estado ${s.corridorStatus.rotondaStage.toLowerCase()}. ${incText} ${chatText} Te abro el chat zonal; decí volver para regresar conmigo, o pantalla para ir al mapa.`,
      displaySummary: [
        `Rotonda McDonald's: ${s.corridorStatus.rotondaStage} (${s.corridorStatus.rotondaSummary})`,
        incidents.length > 0
          ? `Alertas mapa (${incidents.length}): ${incidents[0].title} · hace ${incidents[0].minutesAgo} min`
          : 'Sin cortes ni incidentes activos en tu corredor',
        chatMsgs.length > 0
          ? `Último comentario zonal (${chatMsgs[chatMsgs.length - 1].author}): "${chatMsgs[chatMsgs.length - 1].text}"`
          : 'Sin mensajes recientes en el chat zonal',
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'open_chat',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 13b. Navegación por voz al Mapa / Pantalla principal
  if (interpreted.intent === 'ir_al_mapa') {
    return {
      spokenReply: 'Listo, vamos a la pantalla principal.',
      displaySummary: ['Volviendo a la pantalla principal'],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'open_map',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 14. Ayuda general / Emergencia SOS / Interrupción rápida humana
  if (interpreted.intent === 'ayuda_uppa') {
    const wantsEmergency = hasAnyKeyword(norm, ['sos', 'emergencia', 'hospital', 'guardia']);
    if (wantsEmergency) {
      const hosp = s.location.nearestHospital;
      return {
        spokenReply: `${nameVocative}para emergencias tenés el botón rojo SOS en la barra superior de la pantalla principal para enviar alerta inmediata por WhatsApp. El centro médico más cercano a tu ubicación es ${hosp ? `${hosp.name} en ${hosp.address}, a ${hosp.distKm} kilómetros` : 'el hospital zonal de tu localidad'}. ${COMMAND_REMINDER_SHORT}`,
        displaySummary: [
          'Botón rojo SOS disponible en la barra superior para alertas inmediatas.',
          hosp ? `Guardia cercana: ${hosp.name} (${hosp.address} · ${hosp.distKm} km)` : 'Guardia local disponible en Mapa.',
        ],
        workflowMode: 'general',
        matchedProviderIds: [],
        matchedComercioIds: [],
        uiAction: 'none',
        updatedAtLabel,
        updatedMemory: nextMemory,
      };
    }

    const isThankYou = hasAnyKeyword(norm, ['gracias', 'muchas gracias', 'genial', 'perfecto']);
    if (isThankYou) {
      return {
        spokenReply: `¡De nada${nameComma}! Acá sigo con el micrófono abierto. ${COMMAND_REMINDER_SHORT}`,
        displaySummary: ['UPPA en escucha continua'],
        workflowMode: 'general',
        matchedProviderIds: [],
        matchedComercioIds: [],
        uiAction: 'none',
        updatedAtLabel,
        updatedMemory: nextMemory,
      };
    }

    const isQuickCue =
      hasAnyKeyword(norm, ['hola', 'uppa', 'para', 'espera', 'disculpa', 'escuchame', 'che', 'si', 'decime', 'buen dia', 'buenas tardes', 'buenas noches']) &&
      !hasAnyKeyword(norm, ['que haces', 'que podes hacer', 'que puedes hacer', 'como funciona', 'ayuda']);
    if (isQuickCue) {
      return {
        spokenReply: `¡Sí${nameComma}, decime! ¿Qué necesitás saber?`,
        displaySummary: ['UPPA atento para asistirte'],
        workflowMode: 'general',
        matchedProviderIds: [],
        matchedComercioIds: [],
        uiAction: 'none',
        updatedAtLabel,
        updatedMemory: nextMemory,
      };
    }

    return {
      spokenReply: `${nameVocative}soy UPPA, tu asistente por voz. Me podés interrumpir en cualquier momento para preguntarme por lluvia y clima, horarios del Tren Mitre, colectivos, paradas, Auto Taxi, Moto Taxi, Delivery, Fletes, comercios, o pedirme que te explique paso a paso el formulario de Pasajero, el Viaje Compartido y la seguridad del viaje. ${COMMAND_REMINDER_FULL}`,
      displaySummary: [
        'Colectivos y recorridos: líneas 228, 194, 204 y Lima ↔ Zárate.',
        'Tren Mitre: próximos horarios y avisos oficiales de servicio.',
        'Clima y servicios: temperatura, resguardo ante lluvias, Auto/Moto Taxi, Delivery, Flete y comercios.',
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 15. Fuera de contexto de la plataforma UPPA
  return {
    spokenReply:
      `${nameVocative}solo puedo responder consultas relacionadas con la plataforma UPPA: colectivos, horarios del Tren Mitre, clima, paradas, Auto Taxi, Moto Taxi, Delivery, Flete o comercios activos. ${COMMAND_REMINDER_SHORT} ¿En qué te ayudo?`,
    displaySummary: [
      'Consulta fuera del alcance general de UPPA.',
      'Temas disponibles: colectivos, Tren Mitre, clima, paradas, tránsito, prestadores y comercios.',
    ],
    workflowMode: 'general',
    matchedProviderIds: [],
    matchedComercioIds: [],
    uiAction: 'none',
    updatedAtLabel,
    updatedMemory: nextMemory,
  };
}
