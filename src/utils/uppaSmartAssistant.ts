import { PrestadorServiceType } from '../types';
import {
  CcvComercioSnapshot,
  CcvProviderSnapshot,
  CorridorRouteCatalogItem,
  UppaKnowledgeContext,
} from './ccvContextBuilder';
import {
  filterTrafficAlertsForCorridor,
  TrafficNewsAlertItem,
  TrafficNewsHeadlineItem,
  TrafficNewsSourceId,
} from '../services/trafficNewsService';
import { parseSosVoiceAction } from './sosWhatsapp';
import { lookupMitreTrainByNumber } from '../data/trenMitreData';

export type UppaIntent =
  | 'admin_blocked'
  | 'comando_voz_control'
  | 'explicar_viaje_seguridad'
  | 'consultar_modo_uso_info'
  | 'consultar_politicas_descargo'
  | 'consultar_requisitos_prestador'
  | 'consultar_ranking_prestador'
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
  | 'consultar_usuarios_conectados'
  | 'guia_formulario'
  | 'pedir_transporte'
  | 'prestar_servicio'
  | 'ir_al_mapa'
  | 'navegar_seccion'
  | 'ayuda_uppa'
  | 'fuera_de_contexto';

export type UppaLineNumber = '228' | '194' | '204' | 'lima' | 'mitre';

export type UppaRoleContext =
  | 'pasajero'
  | 'viajante'
  | 'conductor'
  | 'motociclista'
  | 'transportista';

export interface UppaConversationMemory {
  lastLine: UppaLineNumber | null;
  lastOrigin: string | null;
  lastDestination: string | null;
  lastTransportType: 'colectivo' | 'tren' | 'auto' | 'moto' | 'delivery' | 'flete' | null;
  lastProviderCategory: 'auto' | 'moto' | 'delivery' | 'flete' | null;
  lastIntent: UppaIntent | null;
  lastRoleContext?: UppaRoleContext | null;
  lastComercioId?: string | null;
}

export const INITIAL_UPPA_MEMORY: UppaConversationMemory = {
  lastLine: null,
  lastOrigin: null,
  lastDestination: null,
  lastTransportType: null,
  lastProviderCategory: null,
  lastIntent: null,
  lastRoleContext: null,
  lastComercioId: null,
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
  writtenReply?: string;
  displaySummary: string[];
  workflowMode: 'general' | 'whatsapp_servicio' | 'pedir_transporte' | 'prestar_servicio';
  matchedProviderIds: string[];
  matchedComercioIds: string[];
  uiAction:
    | 'none'
    | 'open_map'
    | 'open_stops'
    | 'open_taxis'
    | 'open_tren'
    | 'open_chat'
    | 'open_sos'
    | 'open_viajante'
    | 'open_ticket'
    | 'open_publicidad';
  voiceControlAction?: 'none' | 'pause_mic' | 'resume_mic' | 'mute_voice' | 'unmute_voice';
  responsePriority?: 'instant_shortcut' | 'standard';
  matchedClusterId?: string;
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
    .replace(/(^|\s)n\s*[°º]\.?\s*/g, '$1numero ')
    .replace(/\b(nro|num)\b/g, 'numero')
    .replace(/\b(v\.?\s*ballester|ballester)\b/g, 'villa ballester')
    .replace(/\b(est\.?)\b/g, 'estacion')
    .replace(/\badmosferic(a|o)\b/g, 'atmosferic$1')
    .replace(/\bhpa\b/g, 'hectopascales')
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

const NEWS_SOURCE_META: Record<
  TrafficNewsSourceId,
  { label: string; cityLabel: string }
> = {
  '360noticia': { label: '360Noticia', cityLabel: 'Campana' },
  lavozdezarate: { label: 'La Voz de Zárate', cityLabel: 'Zárate' },
  eldiadeescobar: { label: 'El Día de Escobar', cityLabel: 'Escobar' },
  diariodelujan: { label: 'Diario de Luján', cityLabel: 'Luján' },
  infobae: { label: 'Infobae', cityLabel: 'nacional y AMBA' },
};

function detectRequestedNewsSource(norm: string): TrafficNewsSourceId | 'all_media' | null {
  if (!norm) return null;

  // 1. Mención directa al nombre del medio informativo
  if (
    /\b(360noticia|360 noticia|360 noticias|campana360|campana 360|360 campana|noticias 360|diario 360|trescientos sesenta noticia|trescientos sesenta noticias)\b/.test(
      norm
    )
  ) {
    return '360noticia';
  }
  if (/\b(la voz de zarate|voz de zarate|lavozdezarate|zarate la voz|diario la voz)\b/.test(norm)) {
    return 'lavozdezarate';
  }
  if (/\b(el dia de escobar|dia de escobar|eldiadeescobar|el dia escobar)\b/.test(norm)) {
    return 'eldiadeescobar';
  }
  if (/\b(diario de lujan|diariodelujan|lujan diario)\b/.test(norm)) {
    return 'diariodelujan';
  }
  if (/\b(infobae|info bae|info bye|infobay)\b/.test(norm)) {
    return 'infobae';
  }

  const hasStrictMediaCue = /\b(diario|diarios|periodico|periodicos|medio|medios|prensa|portal|portales|noticia|noticias|titular|titulares|resumen|publica|publico|publicaron|informa|informan|informo|novedades|que dice|que dicen|nota|notas)\b/.test(
    norm
  );
  if (!hasStrictMediaCue) return null;

  // Evitar capturar preguntas de horarios de colectivos/trenes/taxis cuando solo dicen "novedades" o "resumen" sin mencionar diario/noticias
  const isTransitScheduleOnly =
    /\b(colectivo|bondi|micro|228|194|204|horario|horarios|frecuencia|cuanto falta|proximo|cuando pasa|taxi|moto|flete|delivery)\b/.test(
      norm
    ) && !/\b(diario|diarios|periodico|prensa|portal|noticia|noticias|titular|titulares)\b/.test(norm);
  if (isTransitScheduleOnly) return null;

  // 2. Ciudad + intención de noticias/diario
  if (/\bcampana\b/.test(norm)) return '360noticia';
  if (/\bzarate\b/.test(norm)) return 'lavozdezarate';
  if (/\bescobar\b/.test(norm)) return 'eldiadeescobar';
  if (/\blujan\b/.test(norm)) return 'diariodelujan';

  // 3. Resumen general de diarios/medios
  if (
    /\b(diario|diarios|periodico|periodicos|prensa|medios locales|portales|titulares|resumen de noticias|noticias del dia|ultimas noticias|que dicen los diarios|que hay en los diarios|resumen de los diarios|resumen de diarios)\b/.test(
      norm
    )
  ) {
    return 'all_media';
  }

  return null;
}

function buildNewspaperSummaryReply(
  sourceId: TrafficNewsSourceId | 'all_media',
  allNews: TrafficNewsAlertItem[],
  nameVocative: string,
  sourceHeadlines?: Partial<Record<TrafficNewsSourceId, TrafficNewsHeadlineItem[]>>
): { spokenReply: string; displaySummary: string[] } {
  const active = (allNews || []).filter((n) => n.isStillActive !== false);
  const items =
    sourceId === 'all_media'
      ? active
      : active.filter((n) => n.sourceId === sourceId);

  const meta = sourceId === 'all_media' ? null : NEWS_SOURCE_META[sourceId];
  const header =
    sourceId === 'all_media'
      ? 'resumen de los diarios (Campana, Zárate, Escobar, Luján e Infobae)'
      : `resumen de ${meta!.label} (${meta!.cityLabel})`;

  // Recopilar titulares generales ya descargados de los mismos requests (sin pedidos extra)
  const generalHeadlines: Array<{ sourceLabel: string; title: string }> = [];
  if (sourceHeadlines) {
    const usedNorm = new Set(items.map((it) => normalizeUppaText(it.headline)));
    const targetSources: TrafficNewsSourceId[] =
      sourceId === 'all_media'
        ? ['infobae', '360noticia', 'lavozdezarate', 'eldiadeescobar', 'diariodelujan']
        : [sourceId];
    const perSourceLimit = sourceId === 'all_media' ? 2 : 6;
    for (const sId of targetSources) {
      const list = sourceHeadlines[sId] || [];
      let added = 0;
      for (const h of list) {
        const cleanTitle = h.title.trim().replace(/[.!?]+$/, '');
        const shortTitle =
          cleanTitle.length > 82
            ? `${cleanTitle.slice(0, 82).replace(/\s+\S*$/, '').trim()}...`
            : cleanTitle;
        const normT = normalizeUppaText(cleanTitle);
        if (!cleanTitle || usedNorm.has(normT)) continue;
        usedNorm.add(normT);
        generalHeadlines.push({
          sourceLabel: NEWS_SOURCE_META[sId].label,
          title: shortTitle,
        });
        added += 1;
        if (added >= perSourceLimit) break;
      }
    }
  }

  if (items.length === 0 && generalHeadlines.length === 0) {
    const emptyMsg =
      sourceId === 'all_media'
        ? `${nameVocative}en este momento no hay reportes recientes de cortes en ruta, eventos en calles, desvíos por obras ni accidentes en los diarios monitoreados.`
        : `${nameVocative}en ${meta!.label} (${meta!.cityLabel}) no figuran ahora cortes en ruta, eventos en calles, desvíos por obras ni accidentes recientes.`;
    return {
      spokenReply: emptyMsg.trim(),
      displaySummary: [
        `${header.charAt(0).toUpperCase() + header.slice(1)}: sin alertas recientes.`,
      ],
    };
  }

  const cortesRuta: TrafficNewsAlertItem[] = [];
  const eventosCalles: TrafficNewsAlertItem[] = [];
  const desviosObras: TrafficNewsAlertItem[] = [];
  const accidentes: TrafficNewsAlertItem[] = [];
  const clima: TrafficNewsAlertItem[] = [];
  let hasCorteRuta = false;
  let hasAccidente = false;
  let hasDesvioObra = false;

  for (const item of items) {
    const txt = normalizeUppaText(item.headline);
    const isCorteRuta =
      item.category === 'corte_ruta' ||
      item.category === 'paro_transporte' ||
      item.category === 'alto_impacto' ||
      /\b(corte.*ruta|ruta.*cort|panamericana cortada|autopista cortada|acceso.*cort|bloqueo|paro nacional|paro de colectivos|paro de trenes|paro de transporte)\b/.test(
        txt
      );
    const isAccidente =
      item.category === 'accidente_choque' ||
      /\b(choque|colision|accidente|vuelco|atropell|siniestro|incrust|camion volcado|rescate)\b/.test(
        txt
      );
    const isDesvioObra =
      item.category === 'obras_viales' ||
      item.category === 'desvio_transporte' ||
      /\b(obra|obras|desvio|desvios|paviment|repaviment|bacheo|reparacion|trabajos en|demora|demoras|cambio de recorrido|horario|tren sarmiento|tren mitre)\b/.test(
        txt
      );
    const isEventoCalle =
      item.category === 'protesta_vial' ||
      /\b(calle|calles|esquina|centrica|centro|avenida|av\.|barrio|barrios|manifestacion|marcha|piquete|operativo|evento|semaforo)\b/.test(
        txt
      );
    const isClima = item.category === 'clima_calzada';

    if (isCorteRuta) hasCorteRuta = true;
    if (isAccidente) hasAccidente = true;
    if (isDesvioObra) hasDesvioObra = true;

    if (isCorteRuta) {
      cortesRuta.push(item);
    } else if (isAccidente) {
      accidentes.push(item);
    } else if (isDesvioObra) {
      desviosObras.push(item);
    } else if (isEventoCalle) {
      eventosCalles.push(item);
    } else if (isClima) {
      clima.push(item);
    }
  }

  const fmtItem = (it: TrafficNewsAlertItem) => {
    const clean = it.headline.trim().replace(/[.!?]+$/, '');
    return sourceId === 'all_media' ? `${it.sourceLabel}: ${clean}` : clean;
  };

  const parts: string[] = [];
  const displaySummary: string[] = [];

  if (cortesRuta.length > 0) {
    const sample = cortesRuta.slice(0, 2).map(fmtItem).join('; ');
    parts.push(`Cortes/paros: ${sample}.`);
    displaySummary.push(`Cortes en ruta / paros (${cortesRuta.length}): ${sample}`);
  }
  if (accidentes.length > 0) {
    const sample = accidentes.slice(0, 2).map(fmtItem).join('; ');
    parts.push(`Accidentes: ${sample}.`);
    displaySummary.push(`Accidentes (${accidentes.length}): ${sample}`);
  }
  if (desviosObras.length > 0) {
    const sample = desviosObras.slice(0, 2).map(fmtItem).join('; ');
    parts.push(`Obras/desvíos: ${sample}.`);
    displaySummary.push(`Desvíos / obras (${desviosObras.length}): ${sample}`);
  }
  if (eventosCalles.length > 0) {
    const sample = eventosCalles.slice(0, 2).map(fmtItem).join('; ');
    parts.push(`Calles: ${sample}.`);
    displaySummary.push(`Eventos en calles (${eventosCalles.length}): ${sample}`);
  }
  if (clima.length > 0 && parts.length < 3) {
    const sample = clima.slice(0, 1).map(fmtItem).join('; ');
    parts.push(`Clima: ${sample}.`);
    displaySummary.push(`Clima (${clima.length}): ${sample}`);
  }

  // Verificar también los titulares generales para no contradecir si un titular ya menciona cortes/obras/accidentes
  for (const gh of generalHeadlines) {
    const ghNorm = normalizeUppaText(gh.title);
    if (
      /\b(corte.*ruta|ruta.*cort|panamericana cortada|autopista cortada|acceso.*cort|bloqueo|paro nacional|paro de colectivos|paro de trenes|paro de transporte)\b/.test(
        ghNorm
      )
    ) {
      hasCorteRuta = true;
    }
    if (/\b(choque|colision|accidente|vuelco|atropell|siniestro|incrust)\b/.test(ghNorm)) {
      hasAccidente = true;
    }
    if (
      /\b(obra|obras|desvio|desvios|paviment|repaviment|bacheo|reparacion|trabajos en|cambio de recorrido)\b/.test(
        ghNorm
      )
    ) {
      hasDesvioObra = true;
    }
  }

  // Indicar explícitamente si NO reporta las categorías críticas buscadas
  const missingCritical: string[] = [];
  if (!hasCorteRuta) missingCritical.push('cortes');
  if (!hasDesvioObra) missingCritical.push('obras');
  if (!hasAccidente) missingCritical.push('accidentes');
  if (missingCritical.length > 0 && sourceId !== 'all_media') {
    const listText =
      missingCritical.length === 1
        ? missingCritical[0]
        : `${missingCritical.slice(0, -1).join(', ')} ni ${missingCritical[missingCritical.length - 1]}`;
    parts.push(`Sin ${listText}.`);
  }

  // Clasificar y resumir otros temas relevantes además de tránsito (seguridad, economía, comunidad, deportes, actualidad)
  if (generalHeadlines.length > 0) {
    const classifyTopic = (rawTitle: string): 'seguridad' | 'economia' | 'comunidad' | 'deportes' | 'actualidad' => {
      const n = normalizeUppaText(rawTitle);
      if (/\b(futbol|goleador|primera b|torneo|club|partido|copa (?:america|libertadores|argentina|del mundo|mundial|sudamericana|liga|davis)|seleccion|campeon|deport|basquet|tenis|boxeo)\b/.test(n)) {
        return 'deportes';
      }
      if (/\b(policial|robo|robos|detenid|detuvieron|alcoholemia|intercept|operativo|fiscal|justicia|juez|estafa|drogas|cocaina|arma|inseguridad|delito|corto la cara|cuchill|agred|atac|herid|copa de vidrio|pirotecnia)\b/.test(n)) {
        return 'seguridad';
      }
      if (/\b(moratoria|impuesto|descuento|tarifa|sueldo|jubilac|decreto|precio|costo|inflacion|dolar|mercado|busqueda laboral|empleo|seguro|economia|banco|credito|atn|inundacion)\b/.test(n)) {
        return 'economia';
      }
      if (/\b(escuela|tecnica|gradu|recibio|abogado|universidad|beca|salud|hospital|vacun|enfermedad|cultura|recital|feria|navidad|religios|comunidad|vecino|obra social|energia|ambiental)\b/.test(n)) {
        return 'comunidad';
      }
      return 'actualidad';
    };

    const topicLabels: Record<'seguridad' | 'economia' | 'comunidad' | 'deportes' | 'actualidad', string> = {
      seguridad: 'Seguridad',
      economia: 'Economía y servicios',
      comunidad: 'Comunidad',
      deportes: 'Deportes',
      actualidad: 'Actualidad',
    };

    const grouped = new Map<
      'seguridad' | 'economia' | 'comunidad' | 'deportes' | 'actualidad',
      Array<{ sourceLabel: string; title: string }>
    >();
    for (const gh of generalHeadlines) {
      const t = classifyTopic(gh.title);
      const list = grouped.get(t) || [];
      list.push(gh);
      grouped.set(t, list);
    }

    const topicOrder: Array<'seguridad' | 'economia' | 'comunidad' | 'deportes' | 'actualidad'> = [
      'seguridad',
      'economia',
      'comunidad',
      'deportes',
      'actualidad',
    ];

    const maxTopics = items.length === 0 ? 4 : 3;
    let addedTopics = 0;
    for (const topic of topicOrder) {
      if (addedTopics >= maxTopics) break;
      const list = grouped.get(topic);
      if (!list || list.length === 0) continue;
      const chosen = list[0];
      const text = sourceId === 'all_media' ? `${chosen.sourceLabel}: ${chosen.title}` : chosen.title;
      parts.push(`${topicLabels[topic]}: ${text}.`);
      displaySummary.push(`${topicLabels[topic]}: ${text}`);
      addedTopics += 1;
    }
  }

  const spokenReply = `${nameVocative}${header}: ${parts.join(' ')}`.trim();
  return {
    spokenReply,
    displaySummary:
      displaySummary.length > 0
        ? displaySummary
        : items.slice(0, 3).map((it) => `${it.sourceLabel}: ${it.headline}`),
  };
}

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
  if (/\b(mitre|tren|trenes|ferrocarril|formacion|formaciones)\b/.test(norm)) return 'mitre';
  return null;
}

function extractTrainNumberFromQuery(norm: string): string | null {
  if (!norm) return null;
  // Evitar confundir teléfonos (8+ dígitos), años (19xx/20xx) o importes con números de tren
  const explicitMatch = norm.match(
    /\b(?:tren|formacion|servicio)\s+(?:numero\s+)?(\d{4})\b/
  );
  if (explicitMatch) {
    return explicitMatch[1];
  }
  const numeroWithTrainContext = norm.match(
    /\bnumero\s+(?:de\s+(?:tren|formacion|servicio)\s+)?(\d{4})\b/
  );
  if (
    numeroWithTrainContext &&
    !/\b(whatsapp|telefono|celular|contacto|dni|poliza|patente|comercio|documento|ticket)\b/.test(
      norm
    )
  ) {
    const candidate = numeroWithTrainContext[1];
    if (!/^(19\d\d|20[0-3]\d)$/.test(candidate)) {
      return candidate;
    }
  }
  // Si el usuario dice directamente un número 25xx o 27xx (rango oficial del ramal Mitre Ballester-Zárate)
  const mitreRangeMatch = norm.match(/\b(2[57]\d{2})\b/);
  if (
    mitreRangeMatch &&
    !/\b(pesos|dolares|metros|km|kilometros|whatsapp|telefono|celular|dni|poliza|calle|altura)\b/.test(
      norm
    ) &&
    !/\d{7,}/.test(norm.replace(/\s+/g, ''))
  ) {
    return mitreRangeMatch[1];
  }
  // Si dice "el 2334" o "2334" junto a indicios ferroviarios
  const contextNumMatch = norm.match(/\b(\d{4})\b/);
  if (
    contextNumMatch &&
    !/^(19\d\d|20[0-3]\d)$/.test(contextNumMatch[1]) &&
    /\b(tren|trenes|mitre|formacion|formaciones|ramal|grilla|estacion|ballester|retiro|escobar|campana|zarate|horario|horarios|pertenece|destino)\b/.test(
      norm
    ) &&
    !/\b(whatsapp|telefono|celular|dni|poliza|pesos|comercio|nexo|rotiseria)\b/.test(norm)
  ) {
    return contextNumMatch[1];
  }
  return null;
}

function asksTrainGridOrSmartServiceQuery(norm: string): boolean {
  return hasAnyKeyword(norm, [
    'grilla',
    'servicio inteligente',
    'tren inteligente',
    'todos los horarios',
    'horarios completos',
    'tabla de horarios',
    'cuantos trenes',
    'primer tren',
    'ultimo tren',
    'en circulacion',
    'en via',
    'corriendo ahora',
    'frecuencia del tren',
    'frecuencia de trenes',
    'como funciona el tren',
    'estaciones del mitre',
    'estaciones del tren',
    'servicios cortos',
    'servicio corto',
    'combinacion retiro',
    'combinaciones a retiro',
    'numeracion',
    'grafico horario',
    'marey',
  ]);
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

function tokenizeCommerceText(raw: string): string[] {
  return normalizeUppaText(raw)
    .replace(/[-_/&+]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

const COMMERCE_STOP_TOKENS = new Set([
  'comercio',
  'comercios',
  'negocio',
  'negocios',
  'local',
  'locales',
  'tienda',
  'tiendas',
  'zarate',
  'campana',
  'lima',
  'escobar',
  'lujan',
  'zona',
  'ruta',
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
  'con',
  'del',
  'las',
  'los',
  'una',
  'uno',
  'barrio',
  'promo',
  'profesional',
  'profesionales',
  'hacemos',
  'inmediata',
  'entrega',
  'paso',
]);

function extractFlyerBrandTokens(flyerUrl?: string): string[] {
  if (!flyerUrl) return [];
  const fileName = flyerUrl.split('/').pop() || '';
  const withoutExt = fileName.replace(/\.[a-z0-9]+$/i, '').replace(/_[a-f0-9]{6,}$/i, '');
  const rawTokens = normalizeUppaText(withoutExt)
    .replace(/[-_/&+]/g, ' ')
    .split(/\s+/)
    .filter(
      (t) =>
        t.length >= 2 &&
        t !== 'flyer' &&
        t !== 'banner' &&
        t !== 'img' &&
        t !== 'image' &&
        t !== 'ad' &&
        t !== 'promo' &&
        !COMMERCE_STOP_TOKENS.has(t)
    );
  return Array.from(new Set(rawTokens));
}

function getCleanWhatsappUrl(c: CcvComercioSnapshot): string | null {
  if (c.whatsappUrl) {
    const cleanBase = c.whatsappUrl.split('?')[0].trim();
    if (/^https?:\/\/wa\.me\/\d{8,15}$/i.test(cleanBase)) {
      return cleanBase;
    }
    return c.whatsappUrl;
  }
  const digits = String(c.phone || '').replace(/\D/g, '');
  if (digits.length >= 8) {
    return `https://wa.me/${digits}`;
  }
  return null;
}

function scoreComercioRelevance(
  normQuery: string,
  comercio: CcvComercioSnapshot,
  matchedRubrics: CommerceRubricDefinition[]
): number {
  let score = 0;
  const normalizedQuerySpaces = normQuery.replace(/[-_/&+]/g, ' ').replace(/\s+/g, ' ').trim();
  const businessNorm = normalizeUppaText(comercio.businessName);
  const businessSpaced = businessNorm.replace(/[-_/&+]/g, ' ').replace(/\s+/g, ' ').trim();

  // 1. Coincidencia exacta o directa por nombre del comercio
  if (businessNorm.length >= 3 && (normQuery.includes(businessNorm) || normalizedQuerySpaces.includes(businessSpaced))) {
    score += 36;
  }

  // 2. Coincidencia por tokens distintivos del nombre (soporta "CV ATS", "Nexo", "Malvinas", "Rotiseria")
  const nameTokens = tokenizeCommerceText(comercio.businessName).filter(
    (t) => (t.length >= 2 && (t === 'cv' || t === 'it')) || (t.length >= 3 && !COMMERCE_STOP_TOKENS.has(t))
  );
  let matchedNameTokens = 0;
  for (const tok of nameTokens) {
    if (new RegExp(`\\b${tok}\\b`).test(normalizedQuerySpaces)) {
      matchedNameTokens += 1;
      score += tok === 'malvinas' && /\b(colectivo|bondi|micro|parada|228|ruta)\b/.test(normalizedQuerySpaces)
        ? 4
        : 14;
    }
  }
  if (nameTokens.length > 0 && matchedNameTokens === nameTokens.length) {
    score += 12;
  }

  // 2b. Coincidencia por marca/nombre visible en el flyer (ej. "Todo Casero" en FLYER_TODO_CASERO)
  const flyerTokens = extractFlyerBrandTokens(comercio.flyerUrl);
  let matchedFlyerTokens = 0;
  for (const tok of flyerTokens) {
    if (tok.length >= 2 && new RegExp(`\\b${tok}\\b`).test(normalizedQuerySpaces)) {
      matchedFlyerTokens += 1;
      score += 14;
    }
  }
  if (flyerTokens.length >= 2 && matchedFlyerTokens === flyerTokens.length) {
    score += 18;
  }

  // 3. Coincidencia por rubro/cluster comercial detectado
  const haystack = normalizeUppaText(
    `${comercio.businessName} ${comercio.category} ${comercio.title} ${comercio.description} ${comercio.discountBadge || ''} ${flyerTokens.join(' ')}`
  ).replace(/[-_/&+]/g, ' ');
  for (const rubric of matchedRubrics) {
    if (hasAnyKeyword(haystack, rubric.matchTerms)) {
      score += 12;
    }
  }

  // 4. Coincidencia narrativa contra título, categoría, descripción y beneficio del comercio
  const queryContentTokens = Array.from(
    new Set(
      tokenizeCommerceText(normQuery).filter(
        (t) => (t.length >= 2 && (t === 'cv' || t === 'it')) || (t.length >= 4 && !COMMERCE_STOP_TOKENS.has(t))
      )
    )
  );
  const metaTokens = new Set(
    tokenizeCommerceText(
      `${comercio.category} ${comercio.title} ${comercio.description} ${comercio.discountBadge || ''} ${flyerTokens.join(' ')}`
    ).filter((t) => (t.length >= 2 && (t === 'cv' || t === 'it')) || (t.length >= 4 && !COMMERCE_STOP_TOKENS.has(t)))
  );
  for (const qTok of queryContentTokens) {
    if (metaTokens.has(qTok)) {
      score += 6;
    }
  }

  return score;
}

function findMatchingRegisteredComerciosByName(
  norm: string,
  comercios: CcvComercioSnapshot[]
): CcvComercioSnapshot[] {
  return comercios
    .map((c) => ({ c, score: scoreComercioRelevance(norm, c, []) }))
    .filter((entry) => entry.score >= 12)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.c);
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
    hasAnyKeyword(norm.replace(/[-_/&+]/g, ' '), r.queryTerms)
  );

  // Detectar también si la narrativa menciona términos propios de los comercios cargados
  // sin pasar por una palabra genérica de "comercio" (ej. "quiero comprar empanadas", "necesito armar un curriculum")
  const scoredAll = comercios
    .map((c) => ({ c, score: scoreComercioRelevance(norm, c, matchedRubrics) }))
    .filter((entry) => entry.score >= 10)
    .sort((a, b) => b.score - a.score);

  if (matchedRubrics.length === 0 && scoredAll.length === 0) {
    return { isSpecific: false, requestedLabel: null, matchedComercios: [] };
  }

  // Si un comercio puntual supera holgadamente a los demás (o coincide por nombre exacto), aislar SOLO ese comercio relevante
  let focusedComercios: CcvComercioSnapshot[] = [];
  if (scoredAll.length > 0) {
    const topScore = scoredAll[0].score;
    const secondScore = scoredAll[1]?.score ?? 0;
    if (topScore >= 24 || (scoredAll.length > 1 && topScore - secondScore >= 8)) {
      focusedComercios = [scoredAll[0].c];
    } else {
      focusedComercios = scoredAll
        .filter((entry) => entry.score >= Math.max(10, topScore * 0.68))
        .slice(0, 2)
        .map((entry) => entry.c);
    }
  }

  const requestedLabel =
    focusedComercios.length === 1
      ? focusedComercios[0].businessName
      : matchedRubrics.length > 0
      ? matchedRubrics.map((r) => r.label).join(' / ')
      : focusedComercios.map((c) => c.businessName).join(', ');

  return {
    isSpecific: true,
    requestedLabel,
    matchedComercios: focusedComercios,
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
  requestedNewsSource?: TrafficNewsSourceId | 'all_media' | null;
  isSpecificCommerceQuery?: boolean;
  asksWhatsappOrContact?: boolean;
  followUpComercioId?: string | null;
  isFastShortcut?: boolean;
  shortcutKind?: 'time_only' | 'date_only' | 'time_and_date' | 'quick_rain' | 'quick_temp' | 'quick_weather' | 'quick_train' | 'quick_bus' | 'quick_commerce';
  matchedClusterId?: string;
  voiceControlAction?: 'none' | 'pause_mic' | 'resume_mic' | 'mute_voice' | 'unmute_voice';
  asksFormOrProcessDetail?: boolean;
  requestedInfoSection?: 'map' | 'taxi' | 'viajante' | 'chat' | 'prestar' | 'tren' | 'all';
  requestedPolicyRole?: UppaRoleContext | 'all' | 'contextual';
  explicitlyMentionsNonViajanteService?: boolean;
  requestedWeatherMetrics?: Array<
    'pressure' | 'temperature' | 'humidity' | 'wind' | 'visibility' | 'rain' | 'all_indicators'
  >;
  navigationTarget?: 'map' | 'taxis' | 'sos' | 'viajante' | 'chat' | 'ticket' | 'publicidad';
  secondaryIntent?: 'consultar_clima' | 'consultar_fecha_hora' | 'consultar_trenes' | 'consultar_colectivos' | 'consultar_prestadores';
  extractedKeywords?: string[];
  queriedTrainNumber?: string | null;
  asksTrainGridOrSmartService?: boolean;
  requestedFormType?:
    | 'auspiciar'
    | 'prestar_servicio'
    | 'pedir_transporte'
    | 'viaje_compartido'
    | 'reportar_evento'
    | 'ticket'
    | 'sos'
    | 'cambiar_rol'
    | null;
}

// ==========================================
// B2. MOTOR DE CLUSTERIZACIÓN SEMÁNTICA Y NARRATIVA
// ==========================================

interface KnowledgeClusterPattern {
  id: string;
  intent: UppaIntent;
  phrasePatterns?: RegExp[];
  keywords: string[];
  narrativeCues: RegExp[];
  providerCatHint?: 'auto' | 'moto' | 'delivery' | 'flete';
}

const UPPA_KNOWLEDGE_CLUSTERS: KnowledgeClusterPattern[] = [
  {
    id: 'cluster_hora_fecha',
    intent: 'consultar_fecha_hora',
    phrasePatterns: [/\b(que hora es|la hora|decime la hora|hora actual|que dia es|que fecha es|fecha de hoy)\b/],
    keywords: ['hora', 'horario actual', 'reloj', 'fecha', 'dia', 'mes', 'ano', 'calendario'],
    narrativeCues: [/\b(se me hizo tarde|no tengo reloj|en que dia estamos|a que fecha estamos)\b/],
  },
  {
    id: 'cluster_clima_meteorologia',
    intent: 'consultar_clima',
    phrasePatterns: [/\b(va a llover|esta lloviendo|que clima hace|pronostico del tiempo|presion atmosferica)\b/],
    keywords: ['clima', 'lluvia', 'llueve', 'lloviendo', 'temperatura', 'termica', 'humedad', 'viento', 'visibilidad', 'presion', 'tormenta', 'nublado', 'frio', 'calor', 'paraguas'],
    narrativeCues: [/\b(salgo con paraguas|llevo paraguas|me voy a mojar|necesito abrigo|esta muy pesado|hay neblina|se largo a llover)\b/],
  },
  {
    id: 'cluster_tren_mitre',
    intent: 'consultar_trenes',
    phrasePatterns: [/\b(proximo tren|cuando sale el tren|horario del tren|linea mitre|ramal zarate)\b/],
    keywords: ['tren', 'trenes', 'mitre', 'ferrocarril', 'formacion', 'anden', 'ballester', 'retiro'],
    narrativeCues: [/\b(tomar el tren|subir al anden|se corto el tren|funciona el tren|combinar en ballester)\b/],
  },
  {
    id: 'cluster_colectivos_corredores',
    intent: 'consultar_colectivos',
    phrasePatterns: [/\b(donde esta el|por donde viene el|ya paso el|cuanto falta para el|colectivo de)\b/],
    keywords: ['colectivo', 'colectivos', 'bondi', 'micro', 'cole', '228', '194', '204', 'ramal', 'recorrido'],
    narrativeCues: [/\b(se quedo parado|se averio|se rompio|quedo tirado|viene atrasado|no pasa el colectivo|esperando el bondi)\b/],
  },
  {
    id: 'cluster_fletes_mudanza',
    intent: 'consultar_prestadores',
    providerCatHint: 'flete',
    phrasePatterns: [/\b(necesito un flete|busco flete|hacer una mudanza)\b/],
    keywords: ['flete', 'fletes', 'mudanza', 'camioneta', 'utilitario', 'carga', 'muebles', 'heladera', 'cajas', 'electrodomesticos', 'bultos', 'mudar'],
    narrativeCues: [/\b(mover|llevar|trasladar|mudar)\b.*\b(muebles|cajas|heladera|cosas pesadas|bultos|lavarropas|colchon)\b/],
  },
  {
    id: 'cluster_delivery_mandados',
    intent: 'consultar_prestadores',
    providerCatHint: 'delivery',
    phrasePatterns: [/\b(necesito un delivery|mandar un paquete|hacer un envio)\b/],
    keywords: ['delivery', 'cadete', 'envio', 'envios', 'mandado', 'reparto', 'encomienda', 'llaves', 'paquete', 'sobre'],
    narrativeCues: [/\b(llevar|mandar|enviar|retirar)\b.*\b(llaves|pedido|sobre|paquete|documentos|encargo)\b/],
  },
  {
    id: 'cluster_viaje_compartido',
    intent: 'consultar_viaje_compartido',
    phrasePatterns: [
      /\b(viaje compartido|viajes compartidos|como funciona viajante|agendar un viaje|destino laboral|viaje laboral|viajes laborales|alguien publico.*viaje|alguien programo.*viaje|alguien va.*trabajo|alguien va.*tenaris|alguien va.*siderca|alguien va.*toyota|alguien va.*axion|alguien va.*parque industrial|alguien va.*atucha)\b/,
    ],
    keywords: ['viajante', 'viajantes', 'compartido', 'compartir viaje', 'programado', 'agendar', 'laboral', 'laborales'],
    narrativeCues: [/\b(dividir gastos|ahorrar en el viaje|ir acompanado|compartir el auto|viajar todos los dias juntos|companeros de trabajo|mismo destino laboral)\b/],
  },
  {
    id: 'cluster_seguridad_confianza',
    intent: 'explicar_viaje_seguridad',
    phrasePatterns: [/\b(es seguro viajar|como es el proceso|como llenar el formulario|codigo de viaje)\b/],
    keywords: ['seguridad', 'seguro', 'confiable', 'privacidad', 'dni', 'poliza', 'formulario', 'desconfianza'],
    narrativeCues: [/\b(tengo miedo|desconfianza|como se quien es el chofer|quien ve mis datos|ven mi dni)\b/],
  },
  {
    id: 'cluster_prestador_requisitos',
    intent: 'consultar_requisitos_prestador',
    phrasePatterns: [/\b(que datos necesito para prestar|requisitos para trabajar|como ser prestador|como hago fletes|como hacer delivery|como trabajo con mi auto|como trabajo con mi moto)\b/],
    keywords: ['requisitos', 'habilitarme', 'alta', 'comprobante', 'poliza', 'patente', 'prestador', 'cambiar de rol', 'cambio de rol'],
    narrativeCues: [/\b(quiero trabajar con mi auto|ganar plata con mi moto|trabajar haciendo envios|activar mi vehiculo|pasar a flete|pasar a chofer|pasar a delivery)\b/],
  },
  {
    id: 'cluster_paradas_transito',
    intent: 'consultar_transito_eventos',
    keywords: ['transito', 'trafico', 'rotonda', 'colectora', 'corte', 'choque', 'accidente', 'chat', 'reten', 'operativo', 'control policial', 'gendarmeria', 'piquete', 'paro nacional', 'estado de sitio'],
    narrativeCues: [/\b(esta trabada la ruta|hay embotellamiento|mucho trafico en la rotonda|que comentaron recien|hay reten|hay control|hay policia|donde esta el colectivo)\b/],
  },
  {
    id: 'cluster_ticket_soporte',
    intent: 'guia_formulario',
    phrasePatterns: [/\b(abrir ticket|enviar ticket|hacer un reclamo|enviar consulta|soporte tecnico|como hago un ticket)\b/],
    keywords: ['ticket', 'tickets', 'soporte', 'reclamo', 'reclamos', 'queja', 'inconveniente app'],
    narrativeCues: [/\b(quiero mandar una consulta|tuve un problema con la app|necesito soporte)\b/],
  },
  {
    id: 'cluster_emergencia_sos',
    intent: 'ayuda_uppa',
    phrasePatterns: [/\b(boton sos|alerta sos|necesito ayuda urgente|tengo una emergencia)\b/],
    keywords: ['sos', 'emergencia', 'emergencias', 'auxilio', 'guardia', 'hospital', 'ambulancia', 'policia'],
    narrativeCues: [/\b(me paso algo|estoy en peligro|necesito un medico|donde queda la guardia)\b/],
  },
  {
    id: 'cluster_publicidad_anuncios',
    intent: 'consultar_comercios',
    phrasePatterns: [/\b(ver publicidad|mostrar publicidad|quiero anunciar|publicar mi negocio|los que publicitan|quienes publicitan|quienes anuncian)\b/],
    keywords: ['publicidad', 'publicidades', 'publicita', 'publicitan', 'publicitar', 'auspicio', 'auspiciante', 'auspician', 'anuncio', 'anuncios', 'anuncian', 'anunciante', 'anunciantes', 'patrocinador', 'patrocinadores', 'banner'],
    narrativeCues: [/\b(como promociono mi local|quiero aparecer en el banner|publicitar mi comercio|info de los que publicitan|como auspicio)\b/],
  },
];

const LONG_QUERY_STOP_WORDS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'a', 'en',
  'con', 'sin', 'por', 'para', 'que', 'me', 'te', 'se', 'lo', 'le', 'les', 'nos', 'mi',
  'tu', 'su', 'es', 'son', 'fue', 'era', 'esta', 'estoy', 'estas', 'estan', 'estaba',
  'hay', 'habia', 'tengo', 'tienes', 'tenes', 'tiene', 'quiero', 'queria', 'necesito',
  'necesitaria', 'puedo', 'podes', 'puedes', 'podria', 'podrias', 'decime', 'decir',
  'decirme', 'contame', 'contar', 'saber', 'preguntar', 'pregunta', 'consulta', 'hacer',
  'porfa', 'favor', 'hola', 'buenas', 'mira', 'fijate', 'resulta', 'porque', 'pero',
  'aunque', 'entonces', 'bueno', 'osea', 'tipo', 'igual', 'ahora', 'aca', 'ahi', 'alla',
  'muy', 'mas', 'menos', 'todo', 'todos', 'toda', 'todas', 'algo', 'sobre', 'como',
  'cual', 'cuando', 'donde', 'quien', 'cuanto', 'tambien', 'ademas', 'despues', 'antes',
  'ya', 'si', 'no', 'ni', 'o', 'u', 'y', 'este', 'esta', 'esto', 'ese', 'esa', 'eso',
]);

function stemSpanishKeyword(token: string): string {
  if (token.length < 4) return token;
  if (/^(averi|rompi|descomp)/.test(token)) return 'averia';
  if (/^(llovi|lluev|lluvi|torment)/.test(token)) return 'lluvia';
  if (/^(colectiv|bondi|micro|omnibus)/.test(token)) return 'colectivo';
  if (/^(parada|garita|refugio)/.test(token)) return 'parada';
  if (/^(horari|cronogram|frecuenci)/.test(token)) return 'horario';
  if (/^(rank|puntuac|calificac|estrell)/.test(token)) return 'ranking';
  if (/^(politic|descarg|responsab)/.test(token)) return 'politica';
  if (/^(requisit|habilit|documentac)/.test(token)) return 'requisito';
  if (/^(comerci|negoci|local|tiend)/.test(token)) return 'comercio';
  if (/^(flet|mudanz|camionet|utilitari)/.test(token)) return 'flete';
  if (/^(deliver|envi|repart|cadet|mandad|encomiend)/.test(token)) return 'delivery';
  if (/^(ticket|soport|reclam|quej)/.test(token)) return 'ticket';
  if (/^(publicid|auspic|anunci)/.test(token)) return 'publicidad';
  if (/^(emergenc|auxili|urgenc|ambulanc)/.test(token)) return 'emergencia';
  if (/^(viajant|compartid|programad)/.test(token)) return 'viajante';
  if (/^(taxi|remis)/.test(token)) return 'taxi';
  if (/^moto/.test(token)) return 'moto';
  if (/^(temperatur|termic)/.test(token)) return 'temperatura';
  if (/^(presion|hectopasc)/.test(token)) return 'presion';
  if (/^(humed)/.test(token)) return 'humedad';
  if (/^(visibil|neblin|niebl)/.test(token)) return 'visibilidad';
  if (/^(vient|rafag)/.test(token)) return 'viento';
  if (/^(transit|trafic|embote|demor|atras)/.test(token)) return 'transito';
  if (/^(coment|dij|habl|avist|report)/.test(token)) return 'reporte';
  if (/^(notici|novedad)/.test(token)) return 'noticia';
  if (/^(segur|confiab|privac)/.test(token)) return 'seguridad';
  if (/^(ferrocarr|formac|anden)/.test(token)) return 'tren';
  return token;
}

export function extractSemanticKeywords(norm: string): string[] {
  const rawTokens = norm
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !LONG_QUERY_STOP_WORDS.has(t));
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tok of rawTokens) {
    const stemmed = stemSpanishKeyword(tok);
    if (!seen.has(stemmed)) {
      seen.add(stemmed);
      result.push(stemmed);
    }
  }
  return result;
}

function splitLongQueryClauses(norm: string): string[] {
  const parts = norm
    .split(/(?:[,;?!]+|\b(?:y tambien|ademas|por otro lado|aprovecho para|y de paso)\b|\s+pero\s+|\s+y\s+)/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 4 && extractSemanticKeywords(p).length >= 1);
  return parts.length > 0 ? parts : [norm];
}

function detectVoiceSectionCommand(
  norm: string
): 'map' | 'taxis' | 'sos' | 'viajante' | 'chat' | 'ticket' | 'publicidad' | null {
  const clean = norm.replace(/&/g, ' y ').replace(/\s+/g, ' ').trim();
  const isInformational =
    /^(que |como |donde |cual |cuanto |cuando |por que |quien |hay |estan |explicame |contame |decime sobre |cuales )/.test(
      clean
    ) &&
    !hasAnyKeyword(clean, ['ir', 'volver', 'abrir', 'llevame', 'llevarme', 'pasame', 'entrar', 'salir', 'mostrar', 'ver']);

  if (isInformational) return null;

  const cmdVerbPrefix =
    '^(?:ir a |ir al |ir hacia |volver a |volver al |abrir |abrir el |abrir la |abrir los |mostrar |mostrar el |mostrar la |mostrar los |ver |ver el |ver la |ver los |llevame a |llevame al |llevarme a |llevarme al |pasame a |pasame al |entrar a |entrar al |entrar en |activar |activar modo |poner |poner modo |cambiar a |modo |seccion )?';

  if (new RegExp(`${cmdVerbPrefix}(?:mapa|mapa principal|el mapa|la pantalla principal|pantalla principal)$`).test(clean)) {
    return 'map';
  }
  if (
    new RegExp(
      `${cmdVerbPrefix}(?:taxis y motos|taxi y moto|taxis motos|seccion taxis|taxis|motos|taxi|moto)$`
    ).test(clean) &&
    !hasAnyKeyword(clean, ['pedir', 'pido', 'necesito', 'cuantos', 'disponibles', 'ranking', 'requisitos', 'mejor'])
  ) {
    // Solo tratar "taxi"/"moto" solo como comando si es una orden directa de navegación corta
    if (clean.split(' ').length <= 5) {
      return 'taxis';
    }
  }
  if (parseSosVoiceAction(clean, { isFinal: true })) {
    return 'sos';
  }
  if (
    new RegExp(`${cmdVerbPrefix}(?:viajante|viajantes|seccion viajante|rol viajante)$`).test(clean) &&
    !hasAnyKeyword(clean, ['que es', 'como funciona', 'politica', 'politicas', 'descargo'])
  ) {
    return 'viajante';
  }
  if (
    new RegExp(`${cmdVerbPrefix}(?:chat|chat comunitario|chat zonal|el chat|los mensajes|mensajes)$`).test(clean) &&
    !hasAnyKeyword(clean, ['que dijeron', 'que comentaron', 'hablaron', 'de la linea', 'del 228', 'del 194', 'del 204'])
  ) {
    return 'chat';
  }
  if (
    new RegExp(`${cmdVerbPrefix}(?:ticket|tickets|mis tickets|un ticket|ticket de consulta|soporte)$`).test(clean)
  ) {
    return 'ticket';
  }
  if (
    new RegExp(`${cmdVerbPrefix}(?:publicidad|publicidades|la publicidad|anuncios|banner publicitario|banner)$`).test(clean)
  ) {
    return 'publicidad';
  }
  return null;
}

function matchNarrativeClusterFallback(
  norm: string,
  memory: UppaConversationMemory
): {
  intent: UppaIntent;
  clusterId: string;
  providerCatHint?: 'auto' | 'moto' | 'delivery' | 'flete';
  navigationTarget?: 'ticket' | 'sos' | 'publicidad';
  secondaryIntent?: 'consultar_clima' | 'consultar_fecha_hora' | 'consultar_trenes' | 'consultar_colectivos' | 'consultar_prestadores';
} | null {
  const clauses = splitLongQueryClauses(norm);
  const queryKeywords = new Set(extractSemanticKeywords(norm));

  const ranked: Array<{
    cluster: KnowledgeClusterPattern;
    score: number;
  }> = [];

  for (const cluster of UPPA_KNOWLEDGE_CLUSTERS) {
    let score = 0;
    for (const rx of cluster.phrasePatterns || []) {
      if (rx.test(norm)) score += 6;
    }
    for (const rx of cluster.narrativeCues) {
      if (rx.test(norm)) score += 4.5;
    }

    let kwMatches = 0;
    for (const kw of cluster.keywords) {
      const stemmedKw = stemSpanishKeyword(kw.replace(/\s+/g, ' ').trim());
      if (hasAnyKeyword(norm, [kw]) || queryKeywords.has(stemmedKw)) {
        kwMatches += 1;
        score += kw.includes(' ') ? 3.5 : 2.8;
      }
    }

    // Bonus por coincidencia densa dentro de una misma cláusula de una pregunta larga
    if (clauses.length > 1) {
      for (const clause of clauses) {
        let clauseHits = 0;
        for (const kw of cluster.keywords) {
          const stemmedKw = stemSpanishKeyword(kw);
          if (hasAnyKeyword(clause, [kw]) || extractSemanticKeywords(clause).includes(stemmedKw)) {
            clauseHits += 1;
          }
        }
        if (clauseHits >= 2) {
          score += 2.5;
        }
      }
    }

    if (memory.lastIntent === cluster.intent && (score > 0 || kwMatches > 0)) {
      score += 1.5;
    }

    if (score > 0) {
      ranked.push({ cluster, score });
    }
  }

  ranked.sort((a, b) => b.score - a.score);
  const top = ranked[0];
  if (!top || top.score < 3.5) return null;

  const secondaryCandidate = ranked.find(
    (entry) =>
      entry.cluster.intent !== top.cluster.intent &&
      entry.score >= 3.5 &&
      (entry.cluster.intent === 'consultar_clima' ||
        entry.cluster.intent === 'consultar_fecha_hora' ||
        entry.cluster.intent === 'consultar_trenes' ||
        entry.cluster.intent === 'consultar_colectivos' ||
        entry.cluster.intent === 'consultar_prestadores')
  );

  const navigationTarget =
    top.cluster.id === 'cluster_ticket_soporte' ? 'ticket' : undefined;

  return {
    intent: top.cluster.intent,
    clusterId: top.cluster.id,
    providerCatHint: top.cluster.providerCatHint,
    navigationTarget,
    secondaryIntent: secondaryCandidate?.cluster.intent as
      | 'consultar_clima'
      | 'consultar_fecha_hora'
      | 'consultar_trenes'
      | 'consultar_colectivos'
      | 'consultar_prestadores'
      | undefined,
  };
}

function detectSecondaryIntentForLongQuery(
  norm: string,
  primaryIntent: UppaIntent
): 'consultar_clima' | 'consultar_fecha_hora' | 'consultar_trenes' | 'consultar_colectivos' | 'consultar_prestadores' | undefined {
  const clauses = splitLongQueryClauses(norm);
  if (clauses.length < 2 && norm.split(/\s+/).length < 10) return undefined;

  const hasScheduleTimePhrase = /a que hora (?:sale|salen|pasa|pasan|llega|llegan|viene|vienen|arranca|abre|cierra)/.test(norm);
  const checks: Array<{
    intent: 'consultar_clima' | 'consultar_fecha_hora' | 'consultar_trenes' | 'consultar_colectivos' | 'consultar_prestadores';
    match: boolean;
  }> = [
    {
      intent: 'consultar_trenes',
      match: hasAnyKeyword(norm, ['tren', 'mitre', 'formacion', 'ferrocarril']),
    },
    {
      intent: 'consultar_colectivos',
      match: hasAnyKeyword(norm, ['colectivo', 'bondi', 'micro', '228', '194', '204']),
    },
    {
      intent: 'consultar_clima',
      match: hasAnyKeyword(norm, ['llover', 'llueve', 'lluvia', 'clima', 'temperatura', 'paraguas', 'tormenta', 'presion', 'humedad', 'viento']),
    },
    {
      intent: 'consultar_prestadores',
      match: hasAnyKeyword(norm, ['auto taxi', 'moto taxi', 'taxi', 'moto', 'delivery', 'flete']),
    },
    {
      intent: 'consultar_fecha_hora',
      match:
        !hasScheduleTimePhrase &&
        hasAnyKeyword(norm, ['que hora es', 'que hora son', 'la hora', 'hora actual', 'que fecha', 'que dia es']),
    },
  ];

  const found = checks.find((c) => c.intent !== primaryIntent && c.match);
  return found?.intent;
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
  const queriedTrainNumber = extractTrainNumberFromQuery(norm);
  const asksTrainGridOrSmartService = asksTrainGridOrSmartServiceQuery(norm);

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
    'fletecito',
    'mudanza',
    'mudanzas',
    'camion',
    'camioneta',
    'utilitario',
    'carga y descarga',
    'tipo de carga',
    'cargas pesadas',
    'transportar carga',
    'llevar carga',
    'fletero',
  ])
    ? 'flete'
    : hasAnyKeyword(norm, [
        'delivery',
        'deliveri',
        'envio',
        'envios',
        'cadete',
        'cadeteria',
        'mandado',
        'mandados',
        'motomandado',
        'reparto',
        'repartidor',
        'repartir',
        'paquete',
        'encomienda',
      ])
    ? 'delivery'
    : hasAnyKeyword(norm, ['moto taxi', 'mototaxi', 'moto', 'motos', 'motoquero', 'motociclista', 'una moto'])
    ? 'moto'
    : hasAnyKeyword(norm, [
        'auto taxi',
        'autotaxi',
        'taxi',
        'taxis',
        'remis',
        'remises',
        'auto',
        'autos',
        'coche',
        'coches',
        'un auto',
        'uber',
        'cabify',
        'chofer',
      ])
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
    'comento',
    'comentaron',
    'dijo',
    'dijeron',
    'hablo',
    'hablaron',
    'paso',
    'averio',
    'averia',
    'rompio',
    'parado',
    'detenido',
  ]);
  const asksReturnTrip = hasAnyKeyword(norm, ['vuelta', 'regreso', 'volver', 'ida']);
  const asksNews = hasAnyKeyword(norm, [
    'noticia',
    'noticias',
    'estado',
    'servicio',
    'interrumpido',
    'normal',
    'averia',
    'averio',
    'problema',
    'inconveniente',
    'demora',
  ]);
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
      'silencio',
      'en silencio',
      'modo silencio',
      'pone silencio',
      'poner silencio',
      'guarda silencio',
      'guardar silencio',
      'silenciar',
      'silencia',
      'silenciate',
      'mutear',
      'mutea',
      'muteate',
      'pausar voz del asistente',
      'pausar la voz del asistente',
      'pausar asistente',
      'pausar el asistente',
      'pausar voz',
      'pausar tu voz',
      'silenciar voz del asistente',
      'silenciar asistente',
      'silenciar el asistente',
      'silenciar voz uppa',
      'silenciar voz',
      'apagar voz',
      'apaga la voz',
      'apagar asistente',
      'apagar el asistente',
      'desactivar voz',
      'desactivar asistente',
      'desactivar el asistente',
      'deja de hablar',
      'dejame de hablar',
      'no hables',
      'no hables mas',
      'callate',
      'basta ya',
      'sin voz',
    ]) ||
    /^(mute|basta|calla|sh+h*|quieto|quieta|calma|calmate|stop|para|para ya|frena|frenate|detenete|detente|corta|cortala|interrumpir)$/.test(
      norm
    )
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
      'quitar silencio',
      'quita silencio',
      'sacar silencio',
      'saca silencio',
      'salir del silencio',
      'desactivar silencio',
      'apagar silencio',
      'desmutear',
      'desmutea',
      'desmuteate',
      'desilenciar',
      'desilencia',
      'habilitar asistente',
      'habilitar el asistente',
      'habilita el asistente',
      'habilita asistente',
      'habilitar asitente',
      'habilitar el asitente',
      'activar asistente',
      'activar el asistente',
      'activa el asistente',
      'activar asitente',
      'reactivar asistente',
      'reactivar el asistente',
      'reactiva el asistente',
      'reactivar asitente',
      'encender asistente',
      'encende el asistente',
      'prender asistente',
      'prende el asistente',
      'reanudar asistente',
      'habilitar voz del asistente',
      'activar voz del asistente',
      'activar voz',
      'activa la voz',
      'reanudar voz',
      'encender voz',
      'prender voz',
      'habilitar voz',
      'habilita voz',
      'con voz',
      'volve a hablar',
      'volver a hablar',
      'habla de nuevo',
      'segui hablando',
      'podes hablar',
      'ya podes hablar',
    ]) ||
    /^(habilitar|habilita|reanudar|reanuda|habla|hablame|hablar|segui|continua|continuar|escuchame|te escucho|(?:(?:hola|oye|ey|che|buenas)\s+)?asis?tente(?:\s+uppa|\s+de\s+voz|\s+por\s+voz)?)$/.test(
      norm
    )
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

  // Navegación directa por voz a secciones de UPPA:
  // "mapa" (reemplaza "pantalla"), "taxis & motos", "sos", "viajante", "chat", "ticket", "publicidad"
  const directNavTarget = detectVoiceSectionCommand(norm);
  if (directNavTarget) {
    return {
      intent: directNavTarget === 'map' ? 'ir_al_mapa' : 'navegar_seccion',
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
      navigationTarget: directNavTarget,
      extractedKeywords: extractSemanticKeywords(norm),
    };
  }

  // Detección directa de diarios y medios específicos:
  // Campana (360Noticia), Zárate (La Voz de Zárate), Escobar (El Día de Escobar), Luján (Diario de Luján) e Infobae
  const requestedNewsSource = detectRequestedNewsSource(norm);
  if (
    requestedNewsSource &&
    !commerceCheck.isSpecific &&
    !hasAnyKeyword(norm, ['como publico', 'como reporto', 'reportar un evento', 'publicar un evento'])
  ) {
    return {
      intent: 'consultar_transito_eventos',
      line: null,
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat: null,
      asksHowLongWait,
      asksSchedules,
      asksRecentReports,
      asksReturnTrip,
      asksNews: true,
      requestedNewsSource,
      extractedKeywords: extractSemanticKeywords(norm),
    };
  }

  const explicitNonViajanteService = hasAnyKeyword(norm, [
    'moto taxi',
    'mototaxi',
    'motociclista',
    'moto',
    'motos',
    'delivery',
    'flete',
    'fletes',
    'transportista',
  ]);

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
    'como accedo',
    'como acceder',
    'como entro',
    'como entrar',
    'como me uno',
    'como unirme',
    'como participo',
    'como participar',
    'como publico',
    'como publicar',
    'como programo',
    'como programar',
    'explicame',
    'explica',
    'detall',
    'proceso',
    'paso a paso',
    'pasos',
    'formulario',
    'que datos pide',
    'que datos precisa',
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
    'desconfianza',
    'desconfio',
    'tengo miedo',
    'miedo de subir',
    'quien ve mis datos',
    'ven mis datos',
  ]);

  const asksRankingQuery =
    hasAnyKeyword(norm, [
      'ranking',
      'mejor calificado',
      'mejor calificada',
      'mejores calificados',
      'mejor puntuado',
      'mejor puntuada',
      'mejor puntaje',
      'mayor puntaje',
      'mejor reputacion',
      'mejor prestador',
      'mejor chofer',
      'mejor conductor',
      'mejor servicio',
      'mejores estrellas',
      'mas estrellas',
      'quien tiene mejor',
      'top prestador',
      'mejor indice de seguridad',
      'indice de seguridad',
    ]) && !hasAnyKeyword(norm, ['politica', 'politicas', 'descargo']);

  const asksPoliciesQuery =
    hasAnyKeyword(norm, [
      'politica',
      'politicas',
      'descargo',
      'descargo de responsabilidad',
      'responsabilidad de uppa',
      'responsabilidad de la plataforma',
      'responsabilidad legal',
      'terminos',
      'condiciones de uso',
      'reglamento',
    ]) &&
    !(
      (activeWorkflow === 'pedir_transporte' || activeWorkflow === 'prestar_servicio') &&
      hasAnyKeyword(norm, ['acepto', 'confirmar'])
    );

  const asksModeInfoQuery =
    hasAnyKeyword(norm, [
      'modo de uso',
      'modos de uso',
      'boton i',
      'icono i',
      'letra i',
      'contiene i',
      'contiene la i',
      'que tiene la i',
      'que dice la i',
      'informacion de la i',
      'informacion de uso',
      'guia de uso',
      'guia de funcionalidades',
      'como se usa',
      'para que sirve cada seccion',
      'informacion de todas las secciones',
      'como usar la plataforma',
      'como usar cada seccion',
    ]) ||
    (/\b(informacion|info|explicame|explica|resumime|resume)\b/.test(norm) &&
      /\b(i|modo de uso|secciones|herramientas)\b/.test(norm));

  const asksProviderRequirementsQuery =
    hasAnyKeyword(norm, [
      'que datos precisa',
      'datos precisa',
      'que datos pide',
      'datos pide',
      'que datos necesita',
      'datos necesita',
      'que datos necesito',
      'datos necesito',
      'que requisitos',
      'requisitos para prestar',
      'requisitos para ser prestador',
      'requisitos para trabajar',
      'requisitos para habilitar',
      'requisitos de moto taxi',
      'requisitos de auto taxi',
      'requisitos de delivery',
      'requisitos de flete',
      'datos para prestar',
      'datos de moto taxi',
      'datos de auto taxi',
      'datos de delivery',
      'datos de flete',
      'como prestar servicio',
      'como se presta servicio',
      'como ser prestador',
      'como hago para prestar',
      'como hago para hacer flete',
      'como hago para hacer delivery',
      'como hacer flete',
      'como hacer fletes',
      'como hacer delivery',
      'como trabajo de moto',
      'como trabajo con mi auto',
      'como trabajo con mi moto',
      'como me anoto para',
      'como ofrezco flete',
      'como ofrezco servicio',
      'que te piden para prestar',
      'que hay que cargar para prestar',
      'que necesito para prestar',
      'como se habilita un prestador',
    ]) ||
    (hasAnyKeyword(norm, ['explica', 'explicame', 'que pide', 'datos', 'formulario', 'pasos', 'paso a paso']) &&
      hasAnyKeyword(norm, ['prestar servicio', 'prestador', 'flete', 'delivery', 'moto taxi', 'auto taxi']) &&
      !hasAnyKeyword(norm, ['quiero prestar', 'habilitarme ahora', 'darme de alta ya']));

  // Si está en flujo activo de formulario guiado (y no pidió salir a otro tema explícito)
  const wantsCancelForm = hasAnyKeyword(norm, [
    'cancelar formulario',
    'salir del formulario',
    'volver al chat',
    'dejar formulario',
  ]);
  if (!wantsCancelForm && activeWorkflow === 'pedir_transporte') {
    const looksLikeGeneralTopicSwitch =
      (hasAnyKeyword(norm, [
        'tren',
        'mitre',
        'clima',
        'lluvia',
        'presion',
        'humedad',
        'viento',
        'visibilidad',
        'temperatura',
        'indicadores',
        'rotonda',
        'comercio',
      ]) ||
        asksRankingQuery ||
        asksPoliciesQuery ||
        asksModeInfoQuery ||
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
      (hasAnyKeyword(norm, [
        'tren',
        'mitre',
        'clima',
        'lluvia',
        'presion',
        'humedad',
        'viento',
        'visibilidad',
        'temperatura',
        'indicadores',
        'rotonda',
        'comercio',
      ]) ||
        asksRankingQuery ||
        asksPoliciesQuery ||
        asksModeInfoQuery ||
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

  // 1d. Ranking real del mejor prestador de servicio
  if (asksRankingQuery) {
    return {
      intent: 'consultar_ranking_prestador',
      line: null,
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat,
      asksHowLongWait: false,
      asksSchedules: false,
      asksRecentReports: true,
      asksReturnTrip: false,
      asksNews: false,
      explicitlyMentionsNonViajanteService: explicitNonViajanteService,
    };
  }

  // 1e. Políticas & Descargo de Responsabilidad (contextual por rol o todos los roles)
  if (asksPoliciesQuery) {
    const requestedPolicyRole: UppaRoleContext | 'all' | 'contextual' = hasAnyKeyword(norm, [
      'todos los roles',
      'cada rol',
      'todas las politicas',
      'todo los roles',
    ])
      ? 'all'
      : hasAnyKeyword(norm, ['viajante', 'viaje compartido'])
      ? 'viajante'
      : hasAnyKeyword(norm, ['motociclista', 'moto taxi', 'mototaxi', 'moto', 'motos'])
      ? 'motociclista'
      : hasAnyKeyword(norm, ['transportista', 'delivery', 'flete', 'fletes', 'encomienda', 'paquete'])
      ? 'transportista'
      : hasAnyKeyword(norm, ['conductor', 'auto taxi', 'chofer'])
      ? 'conductor'
      : hasAnyKeyword(norm, ['pasajero'])
      ? 'pasajero'
      : 'contextual';

    return {
      intent: 'consultar_politicas_descargo',
      line: null,
      origin: null,
      destination: null,
      mentionedLocalities,
      requestedProviderCat,
      asksHowLongWait: false,
      asksSchedules: false,
      asksRecentReports: false,
      asksReturnTrip: false,
      asksNews: false,
      requestedPolicyRole,
      explicitlyMentionsNonViajanteService: explicitNonViajanteService,
    };
  }

  // 1f. Información del ícono "i" (Modo de uso de todas las secciones)
  if (asksModeInfoQuery) {
    const requestedInfoSection: InterpretedQuery['requestedInfoSection'] = hasAnyKeyword(norm, [
      'todas las secciones',
      'toda la plataforma',
      'todas',
      'cada seccion',
      'secciones',
    ])
      ? 'all'
      : hasAnyKeyword(norm, ['viajante', 'viaje compartido'])
      ? 'viajante'
      : hasAnyKeyword(norm, ['chat', 'ticket', 'comunitario'])
      ? 'chat'
      : hasAnyKeyword(norm, ['prestar', 'habilitacion', 'comprobante'])
      ? 'prestar'
      : hasAnyKeyword(norm, ['tren', 'mitre'])
      ? 'tren'
      : hasAnyKeyword(norm, ['taxis', 'motos', 'taxi', 'moto', 'transporte alternativo'])
      ? 'taxi'
      : hasAnyKeyword(norm, ['mapa', 'colectivo', 'parada', 'waze'])
      ? 'map'
      : 'all';

    return {
      intent: 'consultar_modo_uso_info',
      line: null,
      origin: null,
      destination: null,
      mentionedLocalities,
      requestedProviderCat,
      asksHowLongWait: false,
      asksSchedules: false,
      asksRecentReports: false,
      asksReturnTrip: false,
      asksNews: false,
      requestedInfoSection,
      explicitlyMentionsNonViajanteService: explicitNonViajanteService,
    };
  }

  // 1g. Datos requeridos para Prestar Servicio (Auto Taxi, Moto Taxi, Delivery, Fletes)
  if (asksProviderRequirementsQuery) {
    return {
      intent: 'consultar_requisitos_prestador',
      line: null,
      origin: null,
      destination: null,
      mentionedLocalities,
      requestedProviderCat,
      asksHowLongWait: false,
      asksSchedules: false,
      asksRecentReports: false,
      asksReturnTrip: false,
      asksNews: false,
      explicitlyMentionsNonViajanteService: explicitNonViajanteService,
    };
  }

  // 1h. Cantidad de personas / usuarios conectados en tiempo real a UPPA
  if (
    hasAnyKeyword(norm, [
      'cuantas personas',
      'cuantos usuarios',
      'cuantos conectados',
      'cuantas conectadas',
      'gente conectada',
      'personas conectadas',
      'usuarios conectados',
      'usuarios activos',
      'usuarios en linea',
      'gente en linea',
      'cuantos somos',
      'cuanta gente hay',
      'hay gente conectada',
      'quienes estan conectados',
    ])
  ) {
    return {
      intent: 'consultar_usuarios_conectados',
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

  // 1i. Guías paso a paso de formularios de UPPA (auspiciar, cambiar de rol, reportar evento, ticket, SOS)
  const detectedFormGuide: InterpretedQuery['requestedFormType'] = hasAnyKeyword(norm, [
    'como auspicio',
    'como auspiciar',
    'auspiciar en la plataforma',
    'auspiciar mi',
    'quiero auspiciar',
    'como publicito',
    'como publicitar',
    'publicitar mi',
    'quiero publicitar',
    'poner publicidad',
    'contratar publicidad',
    'subir mi comercio',
    'poner mi negocio',
    'poner mi comercio',
    'aparecer en el banner',
    'anunciar mi comercio',
    'anunciar mi negocio',
    'como anuncio',
    'como hago para auspiciar',
    'como hago para publicitar',
    'formulario de publicidad',
    'formulario para auspiciar',
  ])
    ? 'auspiciar'
    : hasAnyKeyword(norm, [
        'cambiar de rol',
        'cambio de rol',
        'cambiar mi rol',
        'como cambio de rol',
        'como me cambio de rol',
        'como paso a chofer',
        'como paso a flete',
        'como paso a delivery',
        'como paso a moto',
        'como pasar a prestador',
        'pasar de pasajero a',
      ])
    ? 'cambiar_rol'
    : hasAnyKeyword(norm, [
        'como reporto',
        'como reportar',
        'como publico un evento',
        'publicar un evento',
        'como aviso un reten',
        'como aviso un corte',
        'como aviso un choque',
        'como marco el colectivo',
        'como reporto el colectivo',
        'reportar evento en el mapa',
      ])
    ? 'reportar_evento'
    : hasAnyKeyword(norm, [
        'como hago un ticket',
        'como mando un ticket',
        'como enviar un ticket',
        'como abro un ticket',
        'como abrir un ticket',
        'como contacto soporte',
        'como hacer un reclamo',
        'formulario de ticket',
      ])
    ? 'ticket'
    : hasAnyKeyword(norm, [
        'como configuro el sos',
        'como configurar el sos',
        'configurar sos',
        'registrar whatsapp sos',
        'agregar whatsapp sos',
        'cargar numero sos',
        'como cargo mi whatsapp de emergencia',
      ])
    ? 'sos'
    : null;

  if (detectedFormGuide) {
    return {
      intent: 'guia_formulario',
      line: null,
      origin: null,
      destination: null,
      mentionedLocalities,
      requestedProviderCat,
      asksHowLongWait: false,
      asksSchedules: false,
      asksRecentReports: false,
      asksReturnTrip: false,
      asksNews: false,
      requestedFormType: detectedFormGuide,
      explicitlyMentionsNonViajanteService: explicitNonViajanteService,
    };
  }

  // 2a. Consultas sobre Viaje Compartido, Viajes Programados y Destinos Laborales
  const asksSharedRideOrScheduledOrWork =
    hasAnyKeyword(norm, [
      'viaje compartido',
      'viajes compartidos',
      'viajante',
      'viajantes',
      'compartir viaje',
      'compartir un viaje',
      'viaje programado',
      'viajes programados',
      'agendar viaje',
      'agendar un viaje',
      'programar viaje',
      'programar un viaje',
      'destino laboral',
      'destinos laborales',
      'viaje laboral',
      'viajes laborales',
      'companero de trabajo',
      'companeros de trabajo',
      'publico un viaje',
      'publico viaje',
      'publicaron viaje',
      'publicaron un viaje',
      'programo un viaje',
      'programo viaje',
      'programaron viaje',
      'programaron un viaje',
    ]) ||
    /\b(alguien|hay\s+algun(?:o|a)?|hay\s+usuarios?)\b.*\b(publico|publicado|programo|programado|agendo|agendado|compartido|comparte|va\s+a(?:l)?|yendo\s+a(?:l)?)\b.*\b(viaje|trabajo|laboral|planta|fabrica|oficina|empresa|tenaris|siderca|axion|toyota|honda|atucha|parque\s+industrial|puerto|holcim)\b/.test(
      norm
    );

  if (
    asksSharedRideOrScheduledOrWork &&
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
    !hasAnyKeyword(norm, [
      'tren',
      'mitre',
      'colectivo',
      '228',
      '194',
      '204',
      'lluvia',
      'clima',
      'presion',
      'humedad',
      'visibilidad',
      'temperatura',
      'termica',
      'viento',
      'indicador',
      'indicadores',
      'prestar',
      'prestador',
      'delivery',
      'flete',
    ]) &&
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
      'desconfianza',
      'desconfio',
      'tengo miedo',
      'quien ve mis datos',
      'ven mis datos',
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
      explicitlyMentionsNonViajanteService: explicitNonViajanteService,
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
      explicitlyMentionsNonViajanteService: explicitNonViajanteService,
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
      explicitlyMentionsNonViajanteService: explicitNonViajanteService,
    };
  }

  // 3. Resumen general según ubicación (sin capturar pedidos específicos de clima, Tren Mitre o diarios)
  const asksSpecificTopicSummary = hasAnyKeyword(norm, [
    'clima',
    'tiempo',
    'lluvia',
    'temperatura',
    'meteorolog',
    'pronostico',
    'humedad',
    'viento',
    'presion',
    'tren',
    'trenes',
    'mitre',
    'villa ballester',
    'retiro',
  ]);
  if (
    !asksSpecificTopicSummary &&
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

  // 4. Clima / lluvia / temperatura / presión atmosférica / humedad / visibilidad / indicadores
  const mentionsPressureMetric =
    (hasAnyKeyword(norm, [
      'presion atmosferica',
      'presion barometrica',
      'hectopascales',
      'barometro',
      'barometrica',
    ]) ||
      (hasAnyKeyword(norm, ['presion']) &&
        !hasAnyKeyword(norm, ['neumatico', 'neumaticos', 'rueda', 'goma', 'arterial', 'sangre'])));
  const mentionsTempMetric = hasAnyKeyword(norm, [
    'temperatura',
    'sensacion termica',
    'termica',
    'grados',
    'calor',
    'frio',
  ]);
  const mentionsHumidityMetric = hasAnyKeyword(norm, ['humedad', 'humedo', 'bochorno']);
  const mentionsWindMetric = hasAnyKeyword(norm, ['viento', 'vientos', 'rafaga', 'rafagas', 'ventoso']);
  const mentionsVisibilityMetric = hasAnyKeyword(norm, ['visibilidad', 'neblina', 'niebla', 'alcance visual']);
  const mentionsRainMetric = hasAnyKeyword(norm, [
    'lluvia',
    'llueve',
    'lloviendo',
    'tormenta',
    'precipitacion',
    'precipitaciones',
    'milimetros',
  ]);
  const mentionsAllWeatherIndicators = hasAnyKeyword(norm, [
    'indicadores del clima',
    'indicador del clima',
    'indicadores meteorologicos',
    'todos los indicadores',
    'detalle del clima',
    'datos del clima',
    'variables del clima',
    'como funciona el clima',
    'metricas del clima',
  ]);

  if (
    mentionsPressureMetric ||
    mentionsTempMetric ||
    mentionsHumidityMetric ||
    mentionsWindMetric ||
    mentionsVisibilityMetric ||
    mentionsRainMetric ||
    mentionsAllWeatherIndicators ||
    hasAnyKeyword(norm, ['clima', 'resguardo', 'pronostico', 'tiempo hace', 'meteorologia', 'meteorologico'])
  ) {
    const requestedWeatherMetrics: NonNullable<InterpretedQuery['requestedWeatherMetrics']> = [];
    if (mentionsAllWeatherIndicators) requestedWeatherMetrics.push('all_indicators');
    if (mentionsPressureMetric) requestedWeatherMetrics.push('pressure');
    if (mentionsTempMetric) requestedWeatherMetrics.push('temperature');
    if (mentionsHumidityMetric) requestedWeatherMetrics.push('humidity');
    if (mentionsWindMetric) requestedWeatherMetrics.push('wind');
    if (mentionsVisibilityMetric) requestedWeatherMetrics.push('visibility');
    if (mentionsRainMetric) requestedWeatherMetrics.push('rain');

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
      asksFormOrProcessDetail: asksExplanationDetail || requestedWeatherMetrics.length > 0,
      requestedWeatherMetrics,
    };
  }

  // 5. Fecha / Día / Mes / Año / Hora actual (atajo instantáneo)
  const asksExactTime = hasAnyKeyword(norm, [
    'que hora es',
    'hora es',
    'hora actual',
    'la hora',
    'decime la hora',
    'hora tenes',
    'hora',
  ]);
  const asksExactDate = hasAnyKeyword(norm, [
    'que dia es',
    'que fecha es',
    'fecha de hoy',
    'mes y ano',
    'en que ano',
    'fecha',
    'dia',
    'mes',
    'ano',
  ]);
  if (
    (asksExactTime || asksExactDate) &&
    !queriedTrainNumber &&
    !asksTrainGridOrSmartService &&
    !hasAnyKeyword(norm, ['tren', 'colectivo', 'bondi', 'micro', '228', '194', '204', 'salida', 'sale', 'llega'])
  ) {
    const shortcutKind: InterpretedQuery['shortcutKind'] =
      asksExactTime && !asksExactDate
        ? 'time_only'
        : asksExactDate && !asksExactTime
        ? 'date_only'
        : 'time_and_date';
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
      isFastShortcut: true,
      shortcutKind,
      matchedClusterId: 'cluster_hora_fecha',
    };
  }

  // 6. Trenes & Noticias Mitre (incluye consulta por número de tren y grilla/servicio inteligente)
  if (
    line === 'mitre' ||
    Boolean(queriedTrainNumber) ||
    asksTrainGridOrSmartService ||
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
      queriedTrainNumber,
      asksTrainGridOrSmartService,
    };
  }

  // 6b. Paradas y estaciones cercanas explícitas (antes de colectivos si no pregunta dónde viene/reportes)
  const asksExplicitStop = hasAnyKeyword(norm, [
    'parada',
    'paradas',
    'estacion cercana',
    'mas cercana',
    'donde tomo',
    'donde espero',
  ]);
  if (asksExplicitStop && !asksHowLongWait && !asksRecentReports && !asksNews) {
    return {
      intent: 'consultar_paradas',
      line: line || memory.lastLine,
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat: null,
      asksHowLongWait: false,
      asksSchedules,
      asksRecentReports: false,
      asksReturnTrip,
      asksNews: false,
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

  const asksWhatsappOrContact =
    /\b(whatsapp|whatsap|whats\s*app|wsp|wasap|wapp|guasa|telefono|celular|numero|contacto|escribirle|mandarle|contactar|link|enlace|pagina|web)\b/.test(
      norm
    );
  const mentionsAdvertiserKeyword = hasAnyKeyword(norm, [
    'comercio',
    'comercios',
    'negocio',
    'negocios',
    'local',
    'locales',
    'tienda',
    'tiendas',
    'publicidad',
    'publicidades',
    'publicita',
    'publicitan',
    'publicitar',
    'auspiciante',
    'auspiciantes',
    'auspician',
    'anunciante',
    'anunciantes',
    'anuncian',
    'patrocinador',
    'patrocinadores',
    'promo',
    'promocion',
    'promociones',
  ]);
  const isAdvertiserFollowUp =
    !requestedProviderCat &&
    !commerceCheck.isSpecific &&
    !mentionsAdvertiserKeyword &&
    asksWhatsappOrContact &&
    Boolean(memory.lastComercioId) &&
    memory.lastIntent === 'consultar_comercios';

  // 8. Prestadores (Auto Taxi, Moto Taxi, Delivery, Flete)
  if (
    requestedProviderCat !== null ||
    (!commerceCheck.isSpecific &&
      !mentionsAdvertiserKeyword &&
      !isAdvertiserFollowUp &&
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

  // 9. Comercios / Directorio comercial / Publicidad (genérico, rubro/comercio específico o seguimiento de WhatsApp)
  if (commerceCheck.isSpecific || mentionsAdvertiserKeyword || isAdvertiserFollowUp) {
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
      isSpecificCommerceQuery: commerceCheck.isSpecific || isAdvertiserFollowUp,
      asksWhatsappOrContact,
      followUpComercioId: isAdvertiserFollowUp ? memory.lastComercioId || null : null,
    };
  }

  // 10. Viaje compartido / Viajes programados / Destinos laborales
  if (
    hasAnyKeyword(norm, [
      'viaje compartido',
      'viajes compartidos',
      'viajante',
      'viajantes',
      'compartido',
      'compartir viaje',
      'viaje programado',
      'viajes programados',
      'destino laboral',
      'destinos laborales',
      'viaje laboral',
      'viajes laborales',
      'alguien publico',
      'alguien programo',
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
      asksFormOrProcessDetail: asksExplanationDetail,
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

  // 12. Tránsito, Rotonda McDonald's, alertas, retenes policiales, noticias del corredor y chat
  if (
    hasAnyKeyword(norm, [
      'transito',
      'trafico',
      'rotonda',
      'mcdonald',
      'colectora',
      'corte',
      'cortes',
      'cortado',
      'cortada',
      'piquete',
      'piquetes',
      'manifestacion',
      'marcha',
      'accidente',
      'accidentes',
      'choque',
      'siniestro',
      'desvio',
      'control',
      'controles',
      'reten',
      'retenes',
      'reten policial',
      'operativo',
      'operativos',
      'policia',
      'policial',
      'gendarmeria',
      'cana',
      'alcoholemia',
      'vtv',
      'inspeccion',
      'inundacion',
      'inundaciones',
      'evento',
      'eventos',
      'alerta',
      'alertas',
      'chat',
      'comunidad',
      'noticias',
      'novedades',
      'noticia',
      'diario',
      'diarios',
      'periodico',
      'periodicos',
      'prensa',
      'portal',
      'titular',
      'titulares',
      'infobae',
      '360noticia',
      '360 noticia',
      'campana360',
      'campana 360',
      'la voz de zarate',
      'el dia de escobar',
      'diario de lujan',
      'medios',
      'paro',
      'paros',
      'paro nacional',
      'saqueo',
      'saqueos',
      'estado de sitio',
      'toque de queda',
      'panamericana',
      'ruta 9',
      'ruta nueve',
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
      requestedNewsSource: detectRequestedNewsSource(norm),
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

  // 13b. Atajo tardío por palabra suelta "mapa" si no aplicó ninguna consulta informativa previa
  if (norm === 'mapa' || norm === 'ir al mapa' || norm === 'volver al mapa') {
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
      navigationTarget: 'map',
    };
  }

  // 13c. Clasificación por clusterización semántica, palabras clave con stemming y análisis de cláusulas para preguntas largas
  const narrativeCluster = matchNarrativeClusterFallback(norm, memory);
  if (narrativeCluster) {
    return {
      intent: narrativeCluster.intent,
      line: line || (narrativeCluster.intent === 'consultar_colectivos' ? memory.lastLine : null),
      origin,
      destination,
      mentionedLocalities,
      requestedProviderCat: narrativeCluster.providerCatHint || requestedProviderCat,
      asksHowLongWait,
      asksSchedules,
      asksRecentReports,
      asksReturnTrip,
      asksNews,
      matchedClusterId: narrativeCluster.clusterId,
      navigationTarget: narrativeCluster.navigationTarget,
      secondaryIntent: narrativeCluster.secondaryIntent,
      extractedKeywords: extractSemanticKeywords(norm),
      explicitlyMentionsNonViajanteService:
        explicitNonViajanteService ||
        narrativeCluster.providerCatHint === 'flete' ||
        narrativeCluster.providerCatHint === 'delivery' ||
        narrativeCluster.providerCatHint === 'moto',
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
      'buenas',
      'buen dia',
      'buenos dias',
      'buenas tardes',
      'buenas noches',
      'que tal',
      'ey',
      'oye',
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
      matchedClusterId: 'cluster_soporte_ayuda',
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
  'Podés interrumpirme tocando el botón de micrófono o el círculo, y mutearme con silencio, cállate o mutear.';

const COMMAND_REMINDER_SHORT = '';

// ==========================================
// ANÁLISIS AUTOMÁTICO DE APERTURA POR UBICACIÓN
// ==========================================

export function generateUppaReentryPrompt(ctx: UppaKnowledgeContext): string {
  const firstName = resolveUserFirstName(ctx);
  return firstName
    ? `${firstName}, te escucho. Decime qué necesitás.`
    : 'Te escucho, decime qué necesitás.';
}

export function generateUppaStartupAnalysis(
  ctx: UppaKnowledgeContext,
  options?: { omitGreeting?: boolean }
): UppaAssistantResponse {
  const s = ctx.snapshot;
  const city = ctx.resolvedCity;
  const updatedAtLabel = `Actualizado ${s.dateTime.timeStr}`;
  const w = s.weather;
  const firstName = resolveUserFirstName(ctx);
  const nameGreet = firstName ? `, ${firstName}` : '';
  const nameVocative = firstName ? `${firstName}, ` : '';
  const roleTitle = s.user.roleLabel ? ` con perfil de ${s.user.roleLabel}` : '';
  const omitGreeting = Boolean(options?.omitGreeting);

  const isRainAlert = Boolean(w && (w.isRaining || w.willRainSoon || w.isHighRainRisk || w.rainProbability >= 55));
  const autos = s.providers.counts.auto;
  const motos = s.providers.counts.moto;
  const delivery = s.providers.counts.delivery;
  const flete = s.providers.counts.flete;

  // 1. Ubicación y clima + regla obligatoria de lluvia/resguardo (adaptada estrictamente a rol Viajante sin mezclar Moto Taxi)
  const isViajanteProfile = s.user.isViajante;
  const weatherSentence = w
    ? isRainAlert
      ? isViajanteProfile
        ? `En ${city} el clima actual marca ${w.conditionLabel.toLowerCase()} con ${w.temperatureC} grados y ${w.rainProbability}% de probabilidad de lluvia. Para resguardarte podés acercarte a ${ctx.nearestStation.name} o a la parada ${ctx.nearestStop?.name || 'más cercana'}, y tenés ${autos} Auto Taxi activos habilitados para Viaje Compartido.`
        : `En ${city} el clima actual marca ${w.conditionLabel.toLowerCase()} con ${w.temperatureC} grados y ${w.rainProbability}% de probabilidad de lluvia. Para resguardarte podés acercarte a ${ctx.nearestStation.name} o a la parada ${ctx.nearestStop?.name || 'más cercana'}, y tenés ${autos} Auto Taxi y ${motos} Moto Taxi activos ahora para trasladarte.`
      : `En ${city} ahora hace ${w.temperatureC} grados con cielo ${w.conditionLabel.toLowerCase()}.`
    : `Tu ubicación detectada es ${city}.`;

  // 2. Corredor activo: eventos, análisis de sentimiento y mensajes de chat ESTRICTAMENTE filtrados
  // a esta línea y solo sobre retrasos, accidentes en vía pública o problemas de tránsito + requests externos
  const sightings = s.corridorStatus.recentBusSightings;
  const incidentEvents = s.corridorStatus.incidentEvents;
  const corridorLabel = s.location.corridorTitle;
  const sentimentSummary = s.corridorStatus.sentimentSummary;
  const strictIncidentChats = s.corridorStatus.trafficIncidentChats;
  const latestSegChatNews = [...strictIncidentChats].reverse()[0] || null;

  const formatSentimentLine = (
    sum: typeof sentimentSummary
  ): string => {
    if (!sum.hasRealData && sum.evaluatedIncidentMessages === 0 && sum.activeIncidentEvents === 0) {
      return `Sentimiento de tránsito en ${corridorLabel}: sin mensajes de retrasos, accidentes ni problemas viales recientes.`;
    }
    const scorePart = sum.score !== null ? `, puntaje ${sum.score}/100` : '';
    const delayPart =
      sum.estimatedDelayMinutes !== null && sum.estimatedDelayMinutes > 0
        ? `, demora estimada ~${sum.estimatedDelayMinutes} min`
        : '';
    const countsPart = ` (${sum.evaluatedIncidentMessages} msj. de incidentes: ${sum.negativeCount} neg., ${sum.neutralCount} neu., ${sum.positiveCount} pos.${
      sum.activeIncidentEvents > 0 ? ` · ${sum.activeIncidentEvents} eventos mapa` : ''
    })`;
    return `Sentimiento de tránsito en ${corridorLabel}: ${sum.statusShortLabel}${scorePart}${delayPart}${countsPart}.`;
  };

  const sentimentSpokenNote =
    sentimentSummary.hasRealData ||
    sentimentSummary.evaluatedIncidentMessages > 0 ||
    sentimentSummary.activeIncidentEvents > 0
      ? ` El análisis de sentimiento de ${corridorLabel} sobre retrasos, accidentes y tránsito marca ${sentimentSummary.statusShortLabel.toLowerCase()}${
          sentimentSummary.score !== null ? ` con ${sentimentSummary.score} sobre 100` : ''
        }${
          sentimentSummary.estimatedDelayMinutes !== null && sentimentSummary.estimatedDelayMinutes > 0
            ? ` y demora estimada de ${sentimentSummary.estimatedDelayMinutes} minutos`
            : ''
        } (${sentimentSummary.evaluatedIncidentMessages} mensajes viales analizados).`
      : ` En ${corridorLabel} no se registran mensajes recientes de retrasos, accidentes ni problemas de tránsito para el análisis de sentimiento.`;

  const eventsSpokenNote =
    incidentEvents.length > 0
      ? ` Hay ${incidentEvents.length} evento${incidentEvents.length === 1 ? '' : 's'} activo${incidentEvents.length === 1 ? '' : 's'} en el mapa: ${incidentEvents
          .slice(0, 2)
          .map((e) => `${e.title} en ${e.street || 'el corredor'} (hace ${e.minutesAgo} min)`)
          .join('; ')}.`
      : ' No hay cortes ni accidentes reportados en el mapa de tu línea.';

  const segChatNote = latestSegChatNews
    ? ` En el chat exclusivo de ${corridorLabel} (solo alertas de tránsito), ${latestSegChatNews.author} reportó hace ${latestSegChatNews.minutesAgo} minutos: ${latestSegChatNews.text}.`
    : '';

  const corridorExternalNews = s.corridorStatus.externalTrafficNews.slice(0, 3);
  const corridorExternalKeys = new Set(
    corridorExternalNews.map((n) => `${n.sourceLabel}|${n.headline}`)
  );
  const otherExternalNews = s.allExternalTrafficNews
    .filter((n) => !corridorExternalKeys.has(`${n.sourceLabel}|${n.headline}`))
    .slice(0, 3);

  const externalNewsNote =
    corridorExternalNews.length > 0
      ? ` Avisos de medios consultados para tu línea: ${corridorExternalNews
          .map((n) => `${n.sourceLabel} informa ${n.headline.trim().replace(/[.!?]+$/, '')}`)
          .join('; ')}.`
      : otherExternalNews.length > 0
      ? ` No hay alertas de prensa específicas para ${corridorLabel}, pero los portales consultados registran ${otherExternalNews.length} noticia${otherExternalNews.length === 1 ? '' : 's'} vial${otherExternalNews.length === 1 ? '' : 'es'} en otras zonas.`
      : '';

  const corridorSentence =
    sightings.length > 0
      ? `En ${corridorLabel}, el último colectivo fue reportado hace ${sightings[0].minutesAgo} minutos en ${sightings[0].street || 'tu zona'} (${sightings[0].direction === 'hacia_zarate' ? 'sentido Zárate' : 'vuelta'}), y la Rotonda McDonald's figura ${s.corridorStatus.rotondaStage.toLowerCase()}.${eventsSpokenNote}${sentimentSpokenNote}${segChatNote}${externalNewsNote}`
      : `En ${corridorLabel} no hay avistamientos recientes de colectivos en este momento, y el tránsito en Rotonda McDonald's está ${s.corridorStatus.rotondaStage.toLowerCase()}.${eventsSpokenNote}${sentimentSpokenNote}${segChatNote}${externalNewsNote}`;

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

  // 4. Prestadores y viaje compartido (filtrado según rol Viajante)
  const totalProviders = autos + motos + delivery + flete;
  const providersSentence = isViajanteProfile
    ? `En modo Viajante hay ${autos} Auto Taxi activos para Viaje Compartido, ${s.sharedRides.openSharedRequestsCount} pedidos compartidos publicados, ${s.sharedRides.activeViajantesCount} viajes programados${
        s.sharedRides.workTripsCount > 0
          ? ` y ${s.sharedRides.workTripsCount} con destino laboral`
          : ''
      }.`
    : totalProviders > 0
    ? `Hay ${autos} Auto Taxi, ${motos} Moto Taxi, ${delivery} Delivery y ${flete} Flete activos en la plataforma.`
    : `Por ahora no hay taxis, motos, delivery ni fletes activos en línea en este instante.`;

  const connectedCount = Math.max(1, Math.round(s.platformPresence?.connectedUsersCount ?? 1));
  const presenceSpoken =
    connectedCount === 1
      ? 'Ahora mismo hay 1 persona conectada en UPPA.'
      : `Ahora mismo hay ${connectedCount} personas conectadas en UPPA.`;

  const globalAlertsList = s.globalAlerts || [];
  const globalAlertSpoken =
    globalAlertsList.length > 0
      ? ` Alerta global para todas las líneas y Tren Mitre: ${globalAlertsList
          .slice(0, 2)
          .map((e) => e.title)
          .join('; ')}.`
      : '';

  const openingSentence = omitGreeting
    ? `${nameVocative}reporte actualizado a las ${s.dateTime.timeStr}. ${presenceSpoken}`
    : `¡Hola${nameGreet}! Soy UPPA${roleTitle}. ${presenceSpoken} Tocá el botón de micrófono cuando quieras preguntarme o interrumpirme, o decime silencio para mutearme.`;

  const spokenReply = [
    openingSentence,
    globalAlertSpoken.trim(),
    weatherSentence,
    corridorSentence,
    trainSentence,
    providersSentence,
  ]
    .filter(Boolean)
    .join(' ');

  const displaySummary: string[] = [
    `Conectados ahora: ${connectedCount} ${connectedCount === 1 ? 'persona' : 'personas'} en UPPA`,
    ...(globalAlertsList.length > 0
      ? [`ALERTA GLOBAL: ${globalAlertsList.map((e) => e.title).join(' · ')}`]
      : []),
    `Ubicación: ${city} · Parada cercana: ${ctx.nearestStop ? `${ctx.nearestStop.name} (${ctx.nearestStop.distMeters} m)` : 'N/D'}`,
    w
      ? `Clima: ${w.temperatureC}°C (${w.conditionLabel}, ${w.rainProbability}% prob. lluvia)${isRainAlert ? ` · Resguardo en ${ctx.nearestStation.name}` : ''}`
      : 'Clima: sin lectura GPS disponible en este momento',
    sightings.length > 0
      ? `${corridorLabel}: último reporte hace ${sightings[0].minutesAgo} min · Rotonda ${s.corridorStatus.rotondaStage}`
      : `${corridorLabel}: sin reportes recientes de colectivos · Rotonda ${s.corridorStatus.rotondaStage}`,
    incidentEvents.length > 0
      ? `Eventos mapa (${corridorLabel}): ${incidentEvents
          .slice(0, 2)
          .map((e) => `${e.title} (${e.street || 'corredor'}, hace ${e.minutesAgo}m)`)
          .join(' · ')}`
      : `Eventos mapa (${corridorLabel}): sin cortes ni accidentes activos`,
    formatSentimentLine(sentimentSummary),
    ...(strictIncidentChats.length > 0
      ? strictIncidentChats
          .slice(-2)
          .reverse()
          .map(
            (m) =>
              `Alerta chat ${corridorLabel} (${m.author}, hace ${m.minutesAgo}m): "${m.text}"`
          )
      : []),
    ...(corridorExternalNews.length > 0
      ? corridorExternalNews.map(
          (n) => `Medio (${n.sourceLabel}): ${n.headline.trim().replace(/[.!?]+$/, '')}`
        )
      : []),
    ...(otherExternalNews.length > 0
      ? otherExternalNews
          .slice(0, 2)
          .map(
            (n) =>
              `Otras zonas (${n.sourceLabel}): ${n.headline.trim().replace(/[.!?]+$/, '')}`
          )
      : []),
    `Tren Mitre (${ctx.nearestStation.name}): ${
      nextBallester ? `Ballester ${nextBallester.departureTime} (${nextBallester.inLabel})` : 'Sin próximos a Ballester'
    } · ${nextZarate ? `Zárate ${nextZarate.departureTime} (${nextZarate.inLabel})` : 'Sin próximos a Zárate'}`,
    isViajanteProfile
      ? `Viajante: ${autos} Auto Taxi · ${s.sharedRides.openSharedRequestsCount} compartidos · ${s.sharedRides.activeViajantesCount} programados${
          s.sharedRides.workTripsCount > 0 ? ` · ${s.sharedRides.workTripsCount} laborales` : ''
        }`
      : `Servicios activos: ${autos} Auto Taxi · ${motos} Moto Taxi · ${delivery} Delivery · ${flete} Flete`,
  ];

  // Si llueve y hay taxis/motos activos, incluir tarjetas directas
  const matchedProviderIds = isRainAlert
    ? ctx.activeProviders
        .filter((p) =>
          isViajanteProfile
            ? p.serviceCategory === 'auto'
            : p.serviceCategory === 'auto' || p.serviceCategory === 'moto'
        )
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

/**
 * Optimiza semánticamente cualquier respuesta de voz en frases y oraciones cortas
 * entrecruzadas con palabras clave directas para comprensión rápida al escuchar.
 */
function compressSpokenForFastComprehension(
  raw: string,
  options?: { isDetailedGuide?: boolean }
): string {
  const input = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!input) return '';

  let compact = input
    // Recortar muletillas y rodeos verbales sin perder datos ni palabras clave
    .replace(/\b(te comento que|te cuento que|te informo que|cabe destacar que|es importante recordar que|es importante tener en cuenta que|a continuaci[oó]n|para tu tranquilidad|por lo tanto|por el momento|en este momento|actualmente)\s+/gi, '')
    .replace(/\ben caso de que\b/gi, 'si')
    .replace(/\bcon el fin de\b/gi, 'para')
    .replace(/\bdebido a que\b/gi, 'por')
    .replace(/\bpara poder\b/gi, 'para')
    .replace(/\bno se registran\b/gi, 'sin')
    .replace(/\ben la localidad de\b/gi, 'en')
    .replace(/\bse encuentra\b/gi, 'está')
    .replace(/\bten[eé]s disponibles?\b/gi, 'hay')
    .replace(/\bconviene contemplar\b/gi, 'prever')
    .replace(/\bpor esa novedad reportada conviene prever\b/gi, 'prever')
    .replace(/\s*;\s*/g, '. ')
    // Separar oraciones largas en micro-oraciones entrecruzadas y rápidas al oído
    .replace(/,\s+(adem[aá]s|sin embargo|por eso|mientras que|pero si|también)\s+/gi, (_m, kw) => {
      const cap = String(kw).charAt(0).toUpperCase() + String(kw).slice(1);
      return `. ${cap} `;
    })
    .replace(/\s*\.\s*\./g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Asegurar capitalización limpia tras cada punto y minúscula tras vocativo "Nombre, ..."
  compact = compact
    .replace(/\.\s+([a-záéíóúñ])/g, (_m, ch) => `. ${String(ch).toUpperCase()}`)
    .replace(/^([A-ZÁÉÍÓÚÑ][a-záéíóúñ]{1,20}),\s+(La|El|Los|Las|En|Sin|Por|Para|Hay|Hoy|No|Según|Sobre)\b/g, (_m, name, w) => `${name}, ${String(w).toLowerCase()}`);

  const maxSentences = options?.isDetailedGuide ? 8 : 5;
  const maxChars = options?.isDetailedGuide ? 640 : 380;
  const sentences = compact
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length <= maxSentences && compact.length <= maxChars) {
    return compact;
  }

  const kept: string[] = [];
  let totalLen = 0;
  for (const s of sentences) {
    const nextLen = totalLen === 0 ? s.length : totalLen + 1 + s.length;
    if (kept.length >= maxSentences || (kept.length >= 2 && nextLen > maxChars)) {
      break;
    }
    kept.push(s);
    totalLen = nextLen;
  }

  const joined = kept.join(' ').trim();
  return /[.!?]$/.test(joined) ? joined : `${joined}.`;
}

export function processUppaDeterministicQuery(params: {
  userMessage: string;
  context: UppaKnowledgeContext;
  memory: UppaConversationMemory;
  activeWorkflow: 'general' | 'whatsapp_servicio' | 'pedir_transporte' | 'prestar_servicio';
  pedirDraft: PedirDraftInput;
  prestarDraft: PrestarDraftInput;
  interruptionLevel?: number;
  alreadyGreeted?: boolean;
}): UppaAssistantResponse {
  const result = processUppaDeterministicQueryCore(params);
  const isDetailedGuide =
    result.workflowMode === 'pedir_transporte' ||
    result.workflowMode === 'prestar_servicio' ||
    result.updatedMemory?.lastIntent === 'consultar_politicas_descargo' ||
    result.updatedMemory?.lastIntent === 'guia_formulario' ||
    result.updatedMemory?.lastIntent === 'consultar_requisitos_prestador' ||
    (result.updatedMemory?.lastIntent === 'consultar_transito_eventos' &&
      (result.displaySummary?.length || 0) >= 3) ||
    (result.updatedMemory?.lastIntent === 'consultar_trenes' &&
      (result.displaySummary?.length || 0) >= 4) ||
    (result.updatedMemory?.lastIntent === 'consultar_prestadores' &&
      (result.displaySummary?.length || 0) >= 3);

  const compressedSpoken = compressSpokenForFastComprehension(result.spokenReply, {
    isDetailedGuide,
  });

  return {
    ...result,
    spokenReply: compressedSpoken || result.spokenReply,
  };
}

function processUppaDeterministicQueryCore(params: {
  userMessage: string;
  context: UppaKnowledgeContext;
  memory: UppaConversationMemory;
  activeWorkflow: 'general' | 'whatsapp_servicio' | 'pedir_transporte' | 'prestar_servicio';
  pedirDraft: PedirDraftInput;
  prestarDraft: PrestarDraftInput;
  interruptionLevel?: number;
  alreadyGreeted?: boolean;
}): UppaAssistantResponse {
  const {
    userMessage,
    context,
    memory,
    activeWorkflow,
    pedirDraft,
    prestarDraft,
    interruptionLevel = 0,
    alreadyGreeted = false,
  } = params;
  const s = context.snapshot;
  const updatedAtLabel = `Actualizado ${s.dateTime.timeStr}`;
  const raw = userMessage.trim();
  const norm = normalizeUppaText(raw);
  const firstName = resolveUserFirstName(context);
  const nameVocative = firstName ? `${firstName}, ` : '';
  const nameComma = firstName ? `, ${firstName}` : '';
  const isFastCompact = interruptionLevel >= 2;
  const optionalReminder = '';

  const interpreted = interpretUppaQuery(
    raw,
    memory,
    activeWorkflow,
    context.activeComercios
  );
  if (!interpreted.secondaryIntent) {
    interpreted.secondaryIntent = detectSecondaryIntentForLongQuery(norm, interpreted.intent);
  }
  const buildSecondaryAddon = (): string => {
    if (isFastCompact || !interpreted.secondaryIntent) return '';
    const sec = interpreted.secondaryIntent;
    if (sec === 'consultar_clima' && s.weather) {
      const w = s.weather;
      return ` Además, en ${context.resolvedCity} hace ${w.temperatureC} grados con ${w.rainProbability}% de probabilidad de lluvia.`;
    }
    if (sec === 'consultar_fecha_hora') {
      return ` Y te confirmo que ahora son las ${s.dateTime.timeStr}.`;
    }
    if (sec === 'consultar_trenes') {
      const nearestEntry =
        s.trainMitre.upcomingByStation.find((st) => st.stationId === context.nearestStation.id) ||
        s.trainMitre.upcomingByStation[0];
      const nextBal = nearestEntry?.haciaRetiroYBallester;
      const nextZar = nearestEntry?.haciaZarate;
      if (nextBal || nextZar) {
        return ` Respecto al Tren Mitre en ${context.nearestStation.name}${nextBal ? `, sale hacia Ballester a las ${nextBal.departureTime}` : ''}${nextZar ? ` y hacia Zárate a las ${nextZar.departureTime}` : ''}.`;
      }
    }
    if (sec === 'consultar_colectivos') {
      const latest = s.corridorStatus.recentBusSightings[0];
      return latest
        ? ` Sobre colectivos, el último reporte en ${s.location.corridorTitle} fue hace ${latest.minutesAgo} minutos.`
        : ` Sobre colectivos, por ahora no hay reportes recientes en ${s.location.corridorTitle}.`;
    }
    if (sec === 'consultar_prestadores') {
      const c = s.providers.counts;
      return ` En transporte alternativo hay ${c.auto} Auto Taxi y ${c.moto} Moto Taxi activos.`;
    }
    return '';
  };
  const secondaryAddon = buildSecondaryAddon();

  const explicitNonViajante = Boolean(
    interpreted.explicitlyMentionsNonViajanteService ||
      interpreted.requestedProviderCat === 'moto' ||
      interpreted.requestedProviderCat === 'delivery' ||
      interpreted.requestedProviderCat === 'flete' ||
      interpreted.requestedPolicyRole === 'motociclista' ||
      interpreted.requestedPolicyRole === 'transportista' ||
      interpreted.requestedPolicyRole === 'all'
  );

  const detectedTurnRole: UppaRoleContext | null =
    interpreted.requestedPolicyRole &&
    interpreted.requestedPolicyRole !== 'all' &&
    interpreted.requestedPolicyRole !== 'contextual'
      ? interpreted.requestedPolicyRole
      : interpreted.intent === 'consultar_viaje_compartido' ||
        interpreted.requestedInfoSection === 'viajante'
      ? 'viajante'
      : interpreted.requestedProviderCat === 'moto'
      ? 'motociclista'
      : interpreted.requestedProviderCat === 'delivery' ||
        interpreted.requestedProviderCat === 'flete'
      ? 'transportista'
      : interpreted.requestedProviderCat === 'auto'
      ? 'conductor'
      : memory.lastRoleContext ||
        (s.user.isViajante
          ? 'viajante'
          : s.user.isDriver
          ? 'conductor'
          : s.user.isPasajero
          ? 'pasajero'
          : null);

  // Contexto estricto de Viajante: si el usuario opera o conversa como Viajante (sin pedir explícitamente Moto/Delivery/Flete), nunca mencionar Moto Taxi
  const isViajanteContext =
    !explicitNonViajante &&
    (s.user.isViajante ||
      detectedTurnRole === 'viajante' ||
      memory.lastIntent === 'consultar_viaje_compartido');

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
    lastRoleContext: detectedTurnRole,
    lastComercioId:
      interpreted.intent === 'consultar_comercios' ? memory.lastComercioId ?? null : memory.lastComercioId ?? null,
  };

  // 1. Bloqueo estricto de datos de administrador / credenciales
  if (interpreted.intent === 'admin_blocked') {
    return {
      spokenReply:
        `${nameVocative}por seguridad y privacidad de UPPA no tengo acceso ni puedo brindar códigos numéricos de administrador, claves internas ni datos privados de usuarios.${optionalReminder}`.trim(),
      displaySummary: [
        'Acceso restringido: no se exponen PINs, códigos ni datos internos de administración.',
        'Consultas habilitadas: colectivos, Tren Mitre, clima, paradas, prestadores y comercios.',
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      responsePriority: 'instant_shortcut',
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
      resume_mic: `¡Sí${nameComma}, acá estoy! Micrófono activo.${optionalReminder}`,
      mute_voice: '',
      unmute_voice: `¡Listo${nameComma}! Ya estoy habilitado de nuevo y te escucho. Decime qué necesitás.`,
    };
    const summaryMap: Partial<Record<NonNullable<UppaAssistantResponse['voiceControlAction']>, string[]>> = {
      mute_voice: [
        'Asistente en silencio.',
        'Decí "Asistente" (o tocá el micrófono) para que vuelva a hablar.',
      ],
      unmute_voice: [
        'Asistente habilitado. Podés interrumpirme en cualquier momento o decir "Silencio" para callarme.',
      ],
    };
    return {
      spokenReply: spokenMap[action].trim(),
      displaySummary: summaryMap[action] || [],
      workflowMode: activeWorkflow,
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      voiceControlAction: action,
      responsePriority: 'instant_shortcut',
      updatedAtLabel,
      updatedMemory: memory,
    };
  }

  // 1c-bis. Información resumida del ícono "i" (Modo de uso de todas las secciones, filtrada según rol/contexto)
  if (interpreted.intent === 'consultar_modo_uso_info') {
    const sec = interpreted.requestedInfoSection || 'all';

    const mapInfo = isViajanteContext
      ? 'Mapa en Vivo: ves recorridos de colectivos en tiempo real, paradas oficiales, alertas Waze, botones fijos de ubicación de colectivos, GPS y el acceso rápido a Viaje Compartido y Ticket.'
      : 'Mapa en Vivo: ves el recorrido de las líneas 228, 194, 204 y Lima en tiempo real, paradas oficiales, botones fijos de ubicación de colectivos, alertas Waze, estaciones, escuelas, GPS en vivo, QR para compartir y el panel inferior para Pedir Transporte o Prestar Servicio.';

    const viajanteInfo =
      'Viajante y Viaje Compartido: el Viajante se suma a un Auto Taxi pedido con Viaje Compartido o agenda su viaje en segundo plano para dividir gastos. Incluye testigo ámbar y alarma al detectar coincidencia, testigo verde al emparejar, botón SUBIR AL VEHICULO y DNI privado.';

    const taxiInfo =
      'Taxis & Motos: desde Disponibilidad de Servicios cambiás entre Auto Taxi, Moto Taxi, Delivery y Flete. Al pedir Auto o Moto recibís un Código de Viaje único de 12 minutos de vigencia; el chofer disponible ve tu WhatsApp y ruta GPS al aceptar y al finalizar calificás de 1 a 5 estrellas para el ranking de las últimas 3 horas.';

    const chatInfo =
      'Chat Comunitario: tenés canales por sentido y recorrido, filtros por Pasajeros, Choferes o Colectivos, buscador de paradas o barrios, respuestas y reportes comunitarios, además del acceso a Tickets de consulta hacia soporte.';

    const prestarInfo =
      'Habilitación de Prestador: en el ícono i de Prestar Servicio tenés el Paso 1 para cargar datos personales, vehículo, patente y póliza, y el Paso 2 para transferir al alias luciaveronicag y adjuntar el comprobante.';

    const trenInfo =
      'Tren Mitre: muestra la grilla en tiempo real hacia Villa Ballester, Retiro y Zárate según el día hábil, sábado o domingo, junto a los avisos oficiales de servicio o pausas operativas.';

    let replyBody = '';
    if (sec === 'map') replyBody = mapInfo;
    else if (sec === 'viajante') replyBody = viajanteInfo;
    else if (sec === 'taxi') replyBody = isViajanteContext ? viajanteInfo : taxiInfo;
    else if (sec === 'chat') replyBody = chatInfo;
    else if (sec === 'prestar') replyBody = prestarInfo;
    else if (sec === 'tren') replyBody = trenInfo;
    else {
      // 'all' — resumen conciso adaptado al rol/contexto
      replyBody = isViajanteContext
        ? isFastCompact
          ? `${mapInfo} ${viajanteInfo} ${chatInfo}`
          : `Te resumo el modo de uso de las secciones según tu perfil de Viajante. ${mapInfo} ${viajanteInfo} ${chatInfo} ${trenInfo}`
        : isFastCompact
        ? `${mapInfo} ${taxiInfo} ${chatInfo}`
        : `Te resumo la guía de uso de todas las secciones de UPPA. ${mapInfo} ${taxiInfo} ${viajanteInfo} ${chatInfo} ${prestarInfo} ${trenInfo}`;
    }

    return {
      spokenReply: `${nameVocative}${replyBody}${optionalReminder}`.trim(),
      displaySummary: [
        'Guía resumida de modos de uso (ícono "i") de UPPA.',
        sec === 'all' ? 'Mapa · Taxis/Viajante · Chat · Tren Mitre' : `Sección consultada: ${sec}`,
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      responsePriority: isFastCompact || sec !== 'all' ? 'instant_shortcut' : 'standard',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 1c-ter. Políticas & Descargo de Responsabilidad (contextual por rol o resumen de todos los roles)
  if (interpreted.intent === 'consultar_politicas_descargo') {
    const targetRole: UppaRoleContext | 'all' =
      interpreted.requestedPolicyRole === 'all'
        ? 'all'
        : interpreted.requestedPolicyRole && interpreted.requestedPolicyRole !== 'contextual'
        ? interpreted.requestedPolicyRole
        : isViajanteContext
        ? 'viajante'
        : detectedTurnRole || 'pasajero';

    const baseDisclaimer =
      'Según la Política y Descargo de Responsabilidad de UPPA (versión 2026-12-26), la plataforma es solo una herramienta tecnológica colaborativa para Auto Taxi, Moto Taxi, Delivery, Flete, Viajes Compartidos y la sección Líneas. No presta transporte ni encomiendas, no emplea choferes y todos los usuarios actúan de forma independiente. Las tarifas y pagos se acuerdan en privado, verificando identidades por cuenta propia. Los diarios (Campana 360, Zárate, Escobar, Luján e Infobae), el clima y los avisos oficiales del Tren Mitre se actualizan automáticamente cada 10 minutos, 24 hs los 7 días, solo a título informativo y sin garantía sobre datos de terceros; los horarios y ubicación en viaje del Tren Mitre son estimaciones por grilla oficial pública sin GPS directo del tren.';

    const roleSummaries: Record<UppaRoleContext, string> = {
      pasajero:
        'Para el rol Pasajero: solicitás o coordinás traslados bajo tu exclusiva responsabilidad, acordás tarifas y pagos directo con el conductor, cuidás tu equipaje y verificás la identidad y el Código de Viaje antes de subir.',
      viajante:
        'Para el rol Viajante: participás en viajes compartidos de Auto Taxi como acuerdo privado para dividir gastos y trayectos. UPPA no garantiza realización, puntualidad ni cupos; debés aportar datos y DNI veraces, cuidar tus pertenencias, verificar identidad con código de viaje y mantener trato respetuoso.',
      conductor:
        'Para el rol Conductor de Auto Taxi: sos único responsable por tu licencia de conducir vigente, seguro obligatorio y póliza, estado mecánico y técnico del auto, documentación legal, tarifas, recorridos y seguridad del traslado.',
      motociclista:
        'Para el rol Motociclista de Moto Taxi: sos el único responsable por licencia vigente, casco, seguro obligatorio y póliza al día, estado técnico de la moto, normativa vial, horarios y tarifas acordadas.',
      transportista:
        'Para el rol Transportista o Prestador de Delivery y Fletes: realizás entregas, mudanzas, paquetes o mercaderías bajo tu exclusiva responsabilidad con vehículo asegurado y documentación vigente; UPPA no inspecciona ni asegura cargas y las partes responden por su licitud.',
    };

    const platformUpdateNote =
      'Actualización 26/12/2026: diarios y avisos oficiales se actualizan cada 10 minutos las 24 hs; sección Líneas y Tren Mitre son estimativos por grilla oficial sin GPS propio.';

    let spokenRoleBlock = '';
    if (targetRole === 'all') {
      spokenRoleBlock = isFastCompact
        ? `${baseDisclaimer} En síntesis por rol: el Pasajero verifica identidad y código; el Conductor y el Motociclista responden por licencia, seguro y vehículo; el Viajante acuerda viajes compartidos en privado; y el Transportista de Delivery o Flete responde por su unidad y las cargas.`
        : `${baseDisclaimer} Por rol: ${roleSummaries.pasajero} ${roleSummaries.viajante} ${roleSummaries.conductor} ${roleSummaries.motociclista} ${roleSummaries.transportista}`;
    } else {
      spokenRoleBlock = isFastCompact
        ? `${roleSummaries[targetRole]} UPPA es solo intermediaria tecnológica (Auto Taxi, Moto Taxi, Delivery, Flete, Viajes Compartidos y Líneas). ${platformUpdateNote}`
        : `${baseDisclaimer} ${roleSummaries[targetRole]}`;
    }

    return {
      spokenReply: `${nameVocative}${spokenRoleBlock}${optionalReminder}`.trim(),
      displaySummary: [
        `Política & Descargo UPPA · v2026-12-26 (26/12/2026) · Enfoque: ${targetRole.toUpperCase()}`,
        'Servicios: Auto Taxi, Moto Taxi, Delivery, Flete, Viajes Compartidos y Líneas.',
        'Fuentes 24/7 cada 10 min: diarios regionales, Infobae, clima y Tren Mitre (grilla oficial estimativa sin GPS propio).',
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      responsePriority: isFastCompact ? 'instant_shortcut' : 'standard',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 1c-quater. Datos requeridos para Prestar Servicio (Auto Taxi, Moto Taxi, Delivery, Fletes) + guía de cambio de rol
  if (interpreted.intent === 'consultar_requisitos_prestador') {
    const cat = interpreted.requestedProviderCat;
    const catDisplay =
      cat === 'flete'
        ? 'Flete'
        : cat === 'delivery'
        ? 'Delivery'
        : cat === 'moto'
        ? 'Moto Taxi'
        : cat === 'auto'
        ? 'Auto Taxi'
        : 'Auto Taxi, Moto Taxi, Delivery o Flete';
    const needsRoleSwitch = s.user.isPasajero || s.user.isViajante || !s.user.isDriver;
    const rolePrefix = needsRoleSwitch
      ? `Como ahora estás en rol de ${s.user.roleLabel || 'Pasajero'}, primero tenés que entrar a tu Perfil y cambiar tu rol a ${catDisplay} para habilitar el formulario. Una vez cambiado el rol: `
      : '';

    const step2Note =
      'Paso 2: elegís el pase (2, 6, 12, 24, 48 o 72 hs), transferís al alias luciaveronicag y adjuntás el comprobante para activarte.';

    let reqText = '';
    if (cat === 'flete') {
      reqText = `${rolePrefix}Paso 1 para Flete: nombre, DNI, WhatsApp, ciudad, patente, aseguradora, póliza, tipo de vehículo, tipo de carga, servicios adicionales y aceptar Políticas. ${step2Note}`;
    } else if (cat === 'delivery') {
      reqText = `${rolePrefix}Paso 1 para Delivery: nombre, DNI, WhatsApp, ciudad, vehículo de reparto, patente, aseguradora, póliza y aceptar Políticas. ${step2Note}`;
    } else if (cat === 'moto') {
      reqText = `${rolePrefix}Paso 1 para Moto Taxi: nombre, DNI, WhatsApp, ciudad, modelo y color de la moto con casco extra, patente, aseguradora, póliza y aceptar Políticas. ${step2Note}`;
    } else if (cat === 'auto') {
      reqText = `${rolePrefix}Paso 1 para Auto Taxi: nombre, DNI, WhatsApp, ciudad, modelo y color del auto, patente, aseguradora, póliza y aceptar Políticas. ${step2Note}`;
    } else {
      reqText = `${rolePrefix}Paso 1: nombre, DNI, WhatsApp, ciudad, vehículo, patente, aseguradora, póliza y aceptar Políticas. En Flete sumás tipo de carga y servicios adicionales. ${step2Note}`;
    }

    return {
      spokenReply: `${nameVocative}${reqText}`.trim(),
      displaySummary: [
        needsRoleSwitch
          ? `1° Cambiar rol en Perfil: ${s.user.roleLabel || 'Pasajero'} → ${catDisplay}`
          : `Rol habilitado: ${s.user.roleLabel || catDisplay}`,
        'Paso 1: datos personales, vehículo, patente, póliza y Políticas',
        'Paso 2: elegir pase, transferir a luciaveronicag y subir comprobante',
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      responsePriority: 'instant_shortcut',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 1c-quater-bis. Personas conectadas en tiempo real
  if (interpreted.intent === 'consultar_usuarios_conectados') {
    const connectedCount = Math.max(1, Math.round(s.platformPresence?.connectedUsersCount ?? 1));
    const spokenReply =
      connectedCount === 1
        ? `${nameVocative}en este momento hay 1 persona conectada en UPPA.`
        : `${nameVocative}en este momento hay ${connectedCount} personas conectadas en UPPA.`;
    return {
      spokenReply,
      displaySummary: [`Conectados ahora: ${connectedCount} ${connectedCount === 1 ? 'persona' : 'personas'} en UPPA`],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      responsePriority: 'instant_shortcut',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 1c-quater-ter. Guías paso a paso de formularios (Auspiciar, Cambiar Rol, Reportar Evento, Ticket, SOS)
  if (interpreted.intent === 'guia_formulario' && interpreted.requestedFormType) {
    const form = interpreted.requestedFormType;
    let spoken = '';
    let summary: string[] = [];

    if (form === 'auspiciar') {
      spoken = `${nameVocative}para auspiciar tu comercio en UPPA: 1) Abrí la sección Publicidad o enviá un Ticket desde el panel inferior. 2) Elegí el plan de banner para tu zona, completá nombre del comercio, rubro, descripción, promo y tu WhatsApp. 3) Subí el flyer, transferí al alias luciaveronicag y adjuntá el comprobante para activarlo.`;
      summary = [
        '1) Ir a Publicidad / Ticket desde el panel inferior',
        '2) Cargar nombre, rubro, zona, promo, WhatsApp y flyer',
        '3) Transferir a luciaveronicag y adjuntar comprobante',
      ];
    } else if (form === 'cambiar_rol') {
      const target =
        interpreted.requestedProviderCat === 'flete'
          ? 'Flete'
          : interpreted.requestedProviderCat === 'delivery'
          ? 'Delivery'
          : interpreted.requestedProviderCat === 'moto'
          ? 'Moto Taxi'
          : interpreted.requestedProviderCat === 'auto'
          ? 'Auto Taxi'
          : 'Auto Taxi, Moto Taxi, Delivery, Flete o Viajante';
      spoken = `${nameVocative}ahora estás con rol de ${s.user.roleLabel || 'Pasajero'}. Para cambiar a ${target}, tocá tu Perfil arriba a la derecha, elegí el nuevo rol y guardá. Eso te habilita al instante el formulario correspondiente.`;
      summary = [
        `Rol actual: ${s.user.roleLabel || 'Pasajero'}`,
        `Ir a Perfil (arriba a la derecha) → cambiar a ${target}`,
      ];
    } else if (form === 'reportar_evento') {
      spoken = `${nameVocative}para reportar un evento (colectivo, retén policial, corte o choque): 1) En el Mapa tocá el botón de reportar o el marcador del colectivo. 2) Elegí el tipo de alerta, confirmá la calle y enviá. Tu reporte se segmenta automático por GPS y línea.`;
      summary = [
        '1) En Mapa → botón Reportar o ubicación de colectivo',
        '2) Elegir tipo (retén, corte, choque, colectivo) y confirmar calle',
        'Se segmenta por GPS y línea (paros/estado de sitio van a todas)',
      ];
    } else if (form === 'ticket') {
      spoken = `${nameVocative}para enviar un Ticket: 1) Tocá Ticket en el panel inferior. 2) Escribí el asunto y detalle de tu consulta, reclamo o solicitud de publicidad. 3) Enviá y seguí la respuesta desde esa misma sección.`;
      summary = [
        '1) Panel inferior → Ticket',
        '2) Completar asunto y mensaje',
        '3) Enviar y revisar respuesta del equipo',
      ];
    } else if (form === 'sos') {
      spoken = `${nameVocative}para configurar tu WhatsApp SOS: 1) Tocá tu Perfil arriba a la derecha. 2) Cargá el número de WhatsApp de tu contacto de emergencia y guardá. Si no lo tenés cargado y activás SOS por voz, el sistema avisa dos veces, hace silencio y llama al 911.`;
      summary = [
        '1) Perfil (arriba a la derecha) → contacto SOS',
        '2) Guardar número de WhatsApp de confianza',
        'Sin número registrado: 2 avisos → silencio → llamada al 911',
      ];
    } else {
      spoken = `${nameVocative}decime qué formulario querés armar: prestar servicio, auspiciar comercio, pedir transporte, viaje compartido, reportar evento, ticket o SOS.`;
      summary = ['Formularios disponibles: Prestar Servicio, Auspiciar, Pedir Viaje, Ticket, Evento y SOS'];
    }

    return {
      spokenReply: spoken,
      displaySummary: summary,
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      responsePriority: 'instant_shortcut',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 1c-quinquies. Mejor Ranking de Servicio de Prestadores (en vivo + últimas 3 horas, filtrado por rol)
  if (interpreted.intent === 'consultar_ranking_prestador') {
    const requestedCat = isViajanteContext ? 'auto' : interpreted.requestedProviderCat;
    const catLabel =
      requestedCat === 'auto'
        ? 'Auto Taxi'
        : requestedCat === 'moto'
        ? 'Moto Taxi'
        : requestedCat === 'delivery'
        ? 'Delivery'
        : requestedCat === 'flete'
        ? 'Flete'
        : isViajanteContext
        ? 'Auto Taxi para Viaje Compartido'
        : 'todos los servicios';

    const topActiveList = s.providers.ranking.topActive.filter((p) =>
      requestedCat ? p.serviceCategory === requestedCat : true
    );
    const top3hList = s.providers.ranking.top3Hours.filter((entry) =>
      requestedCat ? entry.serviceCategory === requestedCat : true
    );

    let spokenReply = '';
    const summaryLines: string[] = [];

    if (topActiveList.length > 0) {
      const best = topActiveList[0];
      const votesPart =
        best.ratingCount > 0
          ? ` con ${best.ratingCount} ${best.ratingCount === 1 ? 'calificación' : 'calificaciones'}`
          : '';
      const runnerUp = topActiveList[1];
      const recentLeader = top3hList[0];
      const recentNote =
        recentLeader && recentLeader.driverName.toLowerCase() !== best.driverName.toLowerCase()
          ? ` Además, en el ranking comunitario de las últimas 3 horas lidera ${recentLeader.driverName} con ${recentLeader.avgScore} estrellas.`
          : recentLeader && recentLeader.latestComment
          ? ` Último comentario de pasajeros: "${recentLeader.latestComment}".`
          : '';
      const secondNote =
        !isFastCompact && runnerUp
          ? ` En segundo lugar está ${runnerUp.driverName} (${runnerUp.vehicleModel}) con ${runnerUp.rating} estrellas.`
          : '';

      spokenReply = `${nameVocative}el mejor ranking activo en ${catLabel} es ${best.driverName}, con ${best.vehicleModel} en ${best.ciudad}, puntuado con ${best.rating} de 5 estrellas${votesPart} y un Índice de Seguridad del ${best.safetyIndex}%.${secondNote}${recentNote} Decí mapa o taxis y motos para ver su tarjeta y contactarlo.`;

      summaryLines.push(
        `🥇 #1 Activo: ${best.driverName} · ${best.rating}★${votesPart} · Seguridad ${best.safetyIndex}% (${best.vehicleModel})`
      );
      if (runnerUp) {
        summaryLines.push(
          `🥈 #2 Activo: ${runnerUp.driverName} · ${runnerUp.rating}★ (${runnerUp.vehicleModel})`
        );
      }
    } else if (top3hList.length > 0) {
      const best3h = top3hList[0];
      spokenReply = `${nameVocative}ahora no hay prestadores de ${catLabel} conectados en línea, pero en el ranking de las últimas 3 horas lidera ${best3h.driverName} con ${best3h.avgScore} estrellas y ${best3h.votesCount} ${best3h.votesCount === 1 ? 'voto' : 'votos'}.${optionalReminder}`.trim();
      summaryLines.push(
        `🏆 Ranking 3h: ${best3h.driverName} · ${best3h.avgScore}★ (${best3h.votesCount} votos)`
      );
    } else {
      spokenReply = `${nameVocative}todavía no hay prestadores activos ni calificaciones registradas en las últimas 3 horas para ${catLabel}. Apenas se active un prestador o finalice un viaje calificado aparece en el ranking en vivo.${optionalReminder}`.trim();
      summaryLines.push(`Sin prestadores activos ni calificaciones recientes en ${catLabel}.`);
    }

    return {
      spokenReply,
      displaySummary: summaryLines,
      workflowMode: 'general',
      matchedProviderIds: topActiveList.slice(0, 3).map((p) => p.id),
      matchedComercioIds: [],
      uiAction: 'none',
      responsePriority: 'instant_shortcut',
      updatedAtLabel,
      updatedMemory: nextMemory,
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
      ? isViajanteContext
        ? `${nameVocative}decí mapa para ir al mapa o decí viajante para vincularte a un Auto Taxi con Viaje Compartido, con código de viaje seguro.`
        : `${nameVocative}decí mapa para ir al mapa o taxis y motos, tocás Pedir Transporte, elegís Auto o Moto, cargás origen, destino, nombre, DNI privado y teléfono, y lo reciben los choferes activos con código de viaje seguro. Si querés que lo pida yo por voz, decime quiero pedir un auto o una moto.`
      : isViajanteContext
      ? `${nameVocative}para coordinar un traslado como Viajante podés decir viajante para abrir la sección o Pedir Transporte en Auto Taxi, validar el Código de Viaje único antes de subir y confirmar con SUBIR AL VEHICULO.${optionalReminder}`
      : `${nameVocative}para pedir un Auto Taxi o una Moto Taxi tocás Pedir Transporte en el mapa o decís taxis y motos, elegís Auto o Moto, cargás origen, destino, nombre, tu DNI que queda privado y tu teléfono, aceptás Política y Descargo y lo reciben los choferes activos al instante con código de viaje seguro. Si querés que lo carguemos ahora por voz, decime quiero pedir un auto o quiero pedir una moto.${optionalReminder}`;

    const formGuide = isViajanteContext
      ? `${nameVocative}para viajar en Auto Taxi con Viaje Compartido completás Origen, Destino, activás Viaje Compartido, cargás nombre, DNI privado de 7 a 9 dígitos, teléfono o WhatsApp, contacto SOS opcional y Política y Descargo.`
      : `${nameVocative}para llenar el formulario de Pasajero en Solicitud de Transporte Alternativo necesitás completar estos datos: primero, tu Origen en "¿Dónde estás?", que podés tomar con tu GPS o escribir la calle; segundo, tu Destino en "¿Hacia dónde vas?"; tercero, elegís el tipo de vehículo entre Moto Taxi o Auto Taxi, y si elegís Auto Taxi con autos activos podés activar la opción Viaje Compartido; cuarto, cargás tu nombre completo y tu DNI de 7 a 9 dígitos; quinto, tu teléfono o WhatsApp, y si querés un número de contacto SOS de emergencia; por último, aceptás la Política y Descargo. La solicitud queda visible 12 minutos para los choferes habilitados, y si querés también te la voy completando yo mismo por voz.`;

    const safetyGuide =
      `${nameVocative}te explico paso a paso cómo funciona el proceso del viaje para que viajes con total tranquilidad y seguridad. Primero, todos los prestadores activos pasaron por un registro con vehículo, patente, empresa aseguradora, número de póliza, DNI y un Índice de Seguridad visible junto a las calificaciones de vecinos. Segundo, tu DNI es completamente privado: nunca se publica de forma abierta y solo lo ve el chofer o participante que acepta tu viaje. Tercero, cuando un chofer acepta tu pedido, recibís su ficha con WhatsApp directo, seguimiento por GPS y un Código de Viaje único de seguridad; antes de subir al vehículo validás ese código con el chofer para confirmar que es la unidad asignada. Si estás en Viaje Compartido, además confirmás tocando SUBIR AL VEHICULO al abordar. Cuarto, durante todo el viaje ves el progreso en vivo, tenés el botón rojo SOS en la barra superior para enviar una alerta inmediata por WhatsApp a tu contacto de emergencia, y al finalizar podés calificar al conductor de 1 a 5 estrellas.`;

    const spokenReply = asksQuickHowToOrder
      ? quickHowToOrderGuide.trim()
      : asksForm && asksSecurity
      ? `${formGuide} ${safetyGuide}${optionalReminder}`.trim()
      : asksForm && !hasAnyKeyword(norm, ['proceso', 'segur', 'confi', 'pasa despues', 'como es el viaje'])
      ? `${formGuide} Por seguridad, tu DNI queda oculto al público y al aceptar un chofer recibís un código de viaje único para validar antes de subir.${optionalReminder}`.trim()
      : `${safetyGuide}${optionalReminder}`.trim();

    return {
      spokenReply,
      displaySummary: [
        'Guía completa de Pasajero, Código de Viaje, DNI privado, Póliza y botón SOS.',
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      responsePriority: asksQuickHowToOrder || isFastCompact ? 'instant_shortcut' : 'standard',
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
      } desde ${merged.origen} hacia ${merged.destino}. Procesando envío a los choferes activos.`;
    } else if (missing.length === 0) {
      patch.readyForConfirmation = true;
      spokenReply = `${nameVocative}completé tus datos de ${
        merged.tipoVehiculo === 'moto' ? 'Moto Taxi' : 'Auto Taxi'
      }: salida en ${merged.origen}, destino ${merged.destino}, pasajero ${merged.nombre}. Decime confirmar para publicarlo, o mapa para verlo en el mapa.`;
    } else {
      spokenReply = `${nameVocative}vamos a pedir un ${
        merged.tipoVehiculo === 'moto' ? 'Moto Taxi' : 'Auto Taxi'
      } por voz. Para continuar, decime tu ${missing[0]}.`;
    }

    const nearbyBusForOrder = (() => {
      const catalogWithStops = (s.allCorridorCatalog || [])
        .filter((c) => Boolean(c.nearestStop))
        .sort((a, b) => a.nearestStop!.distMeters - b.nearestStop!.distMeters);
      const close = catalogWithStops.filter((c) => c.nearestStop!.distMeters <= 600);
      const picked = close.length > 0 ? close : catalogWithStops.slice(0, 1);
      if (picked.length === 0) return { spoken: '', lines: [] as string[] };
      const codes = Array.from(
        new Set(picked.map((c) => (c.lineNumber === 'lima' ? 'Lima ↔ Zárate' : c.lineNumber)))
      );
      const top = picked[0];
      const topSt = top.nearestStop!;
      const linesLabel =
        codes.length === 1
          ? `la línea ${codes[0]}`
          : `las líneas ${codes.slice(0, -1).join(', ')} y ${codes[codes.length - 1]}`;
      return {
        spoken:
          missing.length > 0 && !patch.userConfirmedSubmit
            ? ` Mientras tanto, por tu zona también pasa${codes.length === 1 ? '' : 'n'} ${linesLabel} (${topSt.name} a ${topSt.distMeters} m, ${top.stopsCount} paradas). Tocá Paradas de Colectivo en el gráfico o entrá a Líneas → Paradas.`
            : '',
        lines: [
          `Alternativa en colectivo (${s.location.hasRealGps ? 'tu GPS' : 'zona de referencia'}): ${
            codes.length === 1 ? `Línea ${codes[0]}` : `Líneas ${codes.join(', ')}`
          } · Parada más cercana: ${topSt.name} (${topSt.distMeters} m · ${top.stopsCount} paradas)`,
          'Podés ver todas las paradas con tu GPS tocando "Paradas de Colectivo" en el gráfico o en Líneas → botón Paradas.',
        ],
      };
    })();

    const finalOrderSpoken = `${spokenReply}${nearbyBusForOrder.spoken}${
      patch.userConfirmedSubmit || missing.length === 0 ? '' : optionalReminder
    }`.trim();
    const orderDisplay = [
      `Vehículo: ${merged.tipoVehiculo === 'moto' ? 'Moto Taxi' : 'Auto Taxi'}`,
      `Origen: ${merged.origen || 'Sin definir'} → Destino: ${merged.destino || 'Pendiente'}`,
      missing.length > 0 ? `Falta completar: ${missing.join(', ')}` : 'Datos completos · Listo para confirmar',
      ...nearbyBusForOrder.lines,
    ];

    return {
      spokenReply: finalOrderSpoken,
      writtenReply: orderDisplay.join('\n'),
      displaySummary: orderDisplay,
      workflowMode: 'pedir_transporte',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      responsePriority: 'instant_shortcut',
      updatedAtLabel,
      updatedMemory: nextMemory,
      pedirTransportePatch: patch,
    };
  }

  // 3. Flujo guiado determinístico: Prestar Servicio (con validación de cambio de rol desde Perfil)
  if (interpreted.intent === 'prestar_servicio') {
    const requestedCat = interpreted.requestedProviderCat;
    if (s.user.isPasajero || s.user.isViajante || !s.user.isDriver) {
      const targetLabel =
        requestedCat === 'flete'
          ? 'Flete'
          : requestedCat === 'delivery'
          ? 'Delivery'
          : requestedCat === 'moto'
          ? 'Moto Taxi'
          : requestedCat === 'auto'
          ? 'Auto Taxi'
          : 'Auto Taxi, Moto Taxi, Flete o Delivery';
      return {
        spokenReply: `${nameVocative}ahora estás en rol de ${s.user.roleLabel || 'Pasajero'}. Para prestar servicio de ${targetLabel} y llenar el formulario con tus datos, primero entrá a tu Perfil y cambiá tu rol a ${targetLabel}. Una vez hecho ese cambio, completás datos personales, vehículo, póliza, elegís el pase y adjuntás el comprobante al alias luciaveronicag.`,
        displaySummary: [
          `1° Cambiar rol en Perfil: ${s.user.roleLabel || 'Pasajero'} → ${targetLabel}`,
          '2° Completar formulario (datos, vehículo, patente, póliza y Políticas)',
          '3° Transferir pase a luciaveronicag y subir comprobante',
        ],
        workflowMode: 'general',
        matchedProviderIds: [],
        matchedComercioIds: [],
        uiAction: 'none',
        responsePriority: 'instant_shortcut',
        updatedAtLabel,
        updatedMemory: nextMemory,
      };
    }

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
      spokenReply = `Confirmado, ${merged.driverName}. Procesando tu habilitación de ${merged.serviceMode.toUpperCase()} por ${merged.selectedHours} horas en UPPA.`;
    } else if (missing.length === 0 && !merged.hasReceiptProof) {
      patch.requestReceiptUpload = true;
      spokenReply = `${nameVocative}tus datos ya están cargados. Transferí el pase de ${merged.selectedHours} horas al alias luciaveronicag y subí el comprobante desde Prestadores.`;
    } else if (missing.length === 0 && merged.hasReceiptProof) {
      patch.readyForConfirmation = true;
      spokenReply = `${nameVocative}todo listo con tu comprobante adjunto. Decime confirmar para habilitar tu servicio ahora.`;
    } else {
      spokenReply = `${nameVocative}vamos a registrar tu servicio de ${merged.serviceMode.toUpperCase()}. Decime tu ${missing[0]}.`;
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
      responsePriority: 'instant_shortcut',
      updatedAtLabel,
      updatedMemory: nextMemory,
      prestarServicioPatch: patch,
    };
  }

  // 4. Resumen completo por ubicación
  if (interpreted.intent === 'resumen_ubicacion') {
    const startup = generateUppaStartupAnalysis(context, { omitGreeting: alreadyGreeted });
    return {
      ...startup,
      updatedMemory: nextMemory,
    };
  }

  // 5. Clima, explicación detallada de indicadores meteorológicos y resguardo ante lluvia
  if (interpreted.intent === 'consultar_clima') {
    const w = s.weather;
    const autos = s.providers.counts.auto;
    const motos = s.providers.counts.moto;
    if (!w) {
      return {
        spokenReply: `${nameVocative}por el momento no tengo lectura meteorológica en vivo para ${context.resolvedCity}. Activá el GPS para obtener temperatura, presión atmosférica, humedad, visibilidad y probabilidad de lluvia exactas.${optionalReminder}`.trim(),
        displaySummary: [`Ubicación: ${context.resolvedCity}`, 'Sin telemetría meteorológica en este instante.'],
        workflowMode: 'general',
        matchedProviderIds: [],
        matchedComercioIds: [],
        uiAction: 'none',
        responsePriority: 'instant_shortcut',
        updatedAtLabel,
        updatedMemory: nextMemory,
      };
    }

    const metrics = interpreted.requestedWeatherMetrics || [];
    const wantsAllIndicators = metrics.includes('all_indicators');
    const wantsDetail = Boolean(interpreted.asksFormOrProcessDetail);
    const isRainRisk = Boolean(w.isRaining || w.willRainSoon || w.isHighRainRisk || w.rainProbability >= 55);
    const rainGuide = isRainRisk
      ? isViajanteContext
        ? `Como hay alerta de lluvia, te recomiendo resguardarte en ${context.nearestStation.name}${
            context.nearestStop ? ` o en la parada ${context.nearestStop.name}` : ''
          }. Tenés ${autos} Auto Taxi activos para Viaje Compartido y trasladarte sin mojarte.`
        : `Como hay alerta de lluvia, te recomiendo resguardarte en ${context.nearestStation.name}${
            context.nearestStop ? ` o en la parada ${context.nearestStop.name}` : ''
          }. Tenés ${autos} Auto Taxi y ${motos} Moto Taxi activos para trasladarte sin mojarte.`
      : `Por ahora no se registran lluvias activas en ${context.resolvedCity}.`;

    const matchedProviderIds = isRainRisk
      ? context.activeProviders
          .filter((p) =>
            isViajanteContext
              ? p.serviceCategory === 'auto'
              : p.serviceCategory === 'auto' || p.serviceCategory === 'moto'
          )
          .slice(0, 4)
          .map((p) => p.id)
      : [];

    const buildPressureDetail = (): string => {
      if (typeof w.pressureHpa !== 'number') {
        return 'La presión atmosférica mide el peso de la columna de aire sobre la superficie y ayuda a anticipar cambios de tiempo, aunque en este instante el barómetro de la estación no reportó el valor en hectopascales.';
      }
      const p = w.pressureHpa;
      const trendText =
        p < 1005
          ? 'Es una presión baja respecto al valor normal de 1013 hectopascales, lo que suele asociarse a sistemas de inestabilidad, nubosidad, ráfagas o lluvias próximas.'
          : p <= 1011
          ? 'Está levemente por debajo de la referencia normal de 1013 hectopascales, señal de atmósfera algo inestable o posible cambio gradual de tiempo.'
          : p <= 1018
          ? 'Está dentro del rango normal alrededor de 1013 hectopascales, lo que indica una atmósfera equilibrada y estable.'
          : 'Es una presión alta por encima de 1018 hectopascales, típica de aire más seco y condiciones estables con baja chance de tormentas.';
      return `La presión atmosférica actual en ${context.resolvedCity} es de ${p} hectopascales a nivel del mar. Este indicador mide el peso del aire sobre la superficie para anticipar frentes climáticos. ${trendText}`;
    };

    const buildTemperatureDetail = (): string => {
      const diff = w.apparentTemperatureC - w.temperatureC;
      const comfortText =
        w.temperatureC >= 30
          ? 'Es un registro caluroso, conviene hidratarse y buscar sombra al esperar transporte.'
          : w.temperatureC >= 22
          ? 'Es un ambiente cálido a templado agradable.'
          : w.temperatureC >= 14
          ? 'Es una temperatura templada a fresca.'
          : 'Es un registro frío, recomendable salir con abrigo.';
      const feelExplain =
        Math.abs(diff) >= 2
          ? `La diferencia entre la temperatura real de ${w.temperatureC} grados y la sensación térmica de ${w.apparentTemperatureC} grados se debe a cómo combinan la humedad${
              typeof w.humidityPercent === 'number' ? ` del ${w.humidityPercent}%` : ''
            } y el viento${
              typeof w.windSpeedKmh === 'number' ? ` de ${w.windSpeedKmh} kilómetros por hora` : ''
            } sobre el cuerpo.`
          : `La sensación térmica coincide cerca de ${w.apparentTemperatureC} grados por el equilibrio entre viento y humedad ambiente.`;
      const sourceText = w.source === 'gps' ? 'GPS de tu móvil' : 'zona del corredor actual';
      return `La temperatura real medida por ${sourceText} es de ${w.temperatureC} grados y la sensación térmica de ${w.apparentTemperatureC} grados. ${feelExplain} ${comfortText}`;
    };

    const buildHumidityDetail = (): string => {
      if (typeof w.humidityPercent !== 'number') {
        return 'La humedad relativa indica qué porcentaje de vapor de agua contiene el aire respecto al máximo posible a esta temperatura, aunque ahora no llegó el dato porcentual.';
      }
      const h = w.humidityPercent;
      const levelNote =
        h >= 80
          ? 'Es humedad alta: favorece neblina, rocío, vidrios empañados y mayor sensación térmica o de pesadez.'
          : h >= 45
          ? 'Es un nivel de humedad moderado y confortable para circular.'
          : 'Es aire seco, con rápida evaporación y menor chance de neblina.';
      return `La humedad relativa es del ${h}%, que mide la cantidad de vapor de agua presente en el aire. ${levelNote}`;
    };

    const buildWindDetail = (): string => {
      if (typeof w.windSpeedKmh !== 'number') {
        return 'El indicador de viento mide la velocidad del aire a 10 metros de altura sobre el corredor.';
      }
      const v = w.windSpeedKmh;
      const mobilityNote =
        v >= 35
          ? 'Son ráfagas fuertes: conviene extremar precaución en ruta y evitar esperas a la intemperie.'
          : v >= 18
          ? 'Es viento moderado a fresco a tener en cuenta si circulás por colectora o avenida abierta.'
          : 'Es viento leve a calmo, sin impacto significativo en la circulación.';
      return `El viento actual sopla a ${v} kilómetros por hora medido a 10 metros de altura sobre el corredor. ${mobilityNote}`;
    };

    const buildVisibilityDetail = (): string => {
      if (typeof w.visibilityKm !== 'number') {
        return 'La visibilidad mide el alcance visual horizontal en ruta y calle.';
      }
      const vis = w.visibilityKm;
      const visNote =
        vis >= 10
          ? 'Es visibilidad óptima para circular con claridad por rutas y calles.'
          : vis >= 4
          ? 'Es visibilidad moderada por bruma o nubosidad.'
          : 'Es visibilidad reducida por neblina o lluvia: mantené distancia de frenado y priorizá transporte seguro.';
      return `La visibilidad horizontal es de ${vis} kilómetros. ${visNote}`;
    };

    const buildRainDetail = (): string => {
      const precipText =
        w.precipitationMm > 0 ? `, con ${w.precipitationMm} milímetros acumulados recientes` : '';
      return `La probabilidad de lluvia en las próximas horas es del ${w.rainProbability}%, con estado ${w.conditionLabel.toLowerCase()}${precipText}. ${rainGuide}`;
    };

    let spokenReply = '';
    const metricSections: string[] = [];

    if (wantsAllIndicators) {
      spokenReply = `${nameVocative}en ${context.resolvedCity} los seis indicadores del clima funcionan así ahora: primero, temperatura de ${w.temperatureC} grados con sensación térmica de ${w.apparentTemperatureC} grados; segundo, probabilidad de lluvia del ${w.rainProbability}% y cielo ${w.conditionLabel.toLowerCase()}; tercero, viento a ${
        typeof w.windSpeedKmh === 'number' ? `${w.windSpeedKmh} kilómetros por hora` : 'valor no reportado'
      } a diez metros de altura; cuarto, humedad relativa del ${
        typeof w.humidityPercent === 'number' ? `${w.humidityPercent}%` : 'dato no disponible'
      }; quinto, visibilidad de ${
        typeof w.visibilityKm === 'number' ? `${w.visibilityKm} kilómetros` : 'dato no disponible'
      }; y sexto, presión atmosférica de ${
        typeof w.pressureHpa === 'number'
          ? `${w.pressureHpa} hectopascales frente a la referencia normal de 1013`
          : 'dato no disponible'
      }. ${rainGuide}${optionalReminder}`.trim();
    } else if (metrics.length > 0 && (wantsDetail || metrics.some((m) => m === 'pressure' || m === 'humidity' || m === 'visibility' || m === 'wind' || m === 'temperature'))) {
      if (metrics.includes('pressure')) metricSections.push(buildPressureDetail());
      if (metrics.includes('temperature')) metricSections.push(buildTemperatureDetail());
      if (metrics.includes('humidity')) metricSections.push(buildHumidityDetail());
      if (metrics.includes('wind')) metricSections.push(buildWindDetail());
      if (metrics.includes('visibility')) metricSections.push(buildVisibilityDetail());
      if (metrics.includes('rain')) metricSections.push(buildRainDetail());
      else if (isRainRisk) metricSections.push(rainGuide);

      spokenReply = isFastCompact
        ? `${nameVocative}${metricSections[0]}`
        : `${nameVocative}${metricSections.join(' ')}${optionalReminder}`.trim();
    } else {
      const pressureShort =
        typeof w.pressureHpa === 'number' ? `, presión de ${w.pressureHpa} hectopascales` : '';
      const humidityShort =
        typeof w.humidityPercent === 'number' ? `, humedad del ${w.humidityPercent}%` : '';
      const visibilityShort =
        typeof w.visibilityKm === 'number' ? ` y visibilidad de ${w.visibilityKm} kilómetros` : '';

      spokenReply = isFastCompact || alreadyGreeted
        ? `${nameVocative}en ${context.resolvedCity} hace ${w.temperatureC} grados (sensación ${w.apparentTemperatureC}), cielo ${w.conditionLabel.toLowerCase()} y ${w.rainProbability}% de probabilidad de lluvia. ${rainGuide}`
        : `${nameVocative}en ${context.resolvedCity} la temperatura es de ${w.temperatureC} grados (sensación de ${w.apparentTemperatureC} grados), cielo ${w.conditionLabel.toLowerCase()}, ${w.rainProbability}% de probabilidad de lluvia, viento a ${w.windSpeedKmh ?? 0} kilómetros por hora${humidityShort}${pressureShort}${visibilityShort}. ${rainGuide} Si querés que te explique algún indicador en detalle como la presión atmosférica o la temperatura, pedimelo.${optionalReminder}`;
    }

    const isQuickWeatherMetricShortcut =
      !wantsAllIndicators &&
      !wantsDetail &&
      metrics.length <= 1;

    const finalSpokenReply = `${spokenReply}${secondaryAddon}`.trim();

    return {
      spokenReply: finalSpokenReply,
      displaySummary: [
        `Clima en ${context.resolvedCity}: ${w.temperatureC}°C (ST ${w.apparentTemperatureC}°C) · ${w.conditionLabel}`,
        `Lluvia: ${w.rainProbability}% · Viento: ${w.windSpeedKmh ?? '—'} km/h · Humedad: ${
          typeof w.humidityPercent === 'number' ? `${w.humidityPercent}%` : '—'
        } · Presión: ${typeof w.pressureHpa === 'number' ? `${w.pressureHpa} hPa` : '—'}`,
        isRainRisk
          ? isViajanteContext
            ? `Resguardo sugerido: ${context.nearestStation.name} · ${autos} Auto Taxi p/ Viaje Compartido`
            : `Resguardo sugerido: ${context.nearestStation.name} · ${autos} Auto Taxi y ${motos} Moto Taxi activos`
          : `Visibilidad: ${typeof w.visibilityKm === 'number' ? `${w.visibilityKm} km` : '—'} · Sin alertas de lluvia`,
      ],
      workflowMode: 'general',
      matchedProviderIds,
      matchedComercioIds: [],
      uiAction: 'none',
      responsePriority: isQuickWeatherMetricShortcut || isFastCompact ? 'instant_shortcut' : 'standard',
      matchedClusterId: 'cluster_clima_meteorologia',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 6. Fecha, día, mes, año y hora exacta (atajo instantáneo ultra conciso)
  if (interpreted.intent === 'consultar_fecha_hora') {
    const shortcutKind = interpreted.shortcutKind || 'time_and_date';
    const spokenReply =
      shortcutKind === 'time_only'
        ? `${nameVocative}son las ${s.dateTime.timeStr}.`
        : shortcutKind === 'date_only'
        ? `${nameVocative}hoy es ${s.dateTime.dayName} ${s.dateTime.day} de ${s.dateTime.month} de ${s.dateTime.year}.`
        : `${nameVocative}hoy es ${s.dateTime.dayName} ${s.dateTime.day} de ${s.dateTime.month} de ${s.dateTime.year}, y son las ${s.dateTime.timeStr}.`;

    return {
      spokenReply: `${spokenReply}${secondaryAddon}`.trim(),
      displaySummary: [
        `Hora actual: ${s.dateTime.timeStr} (${context.resolvedCity})`,
        `Fecha: ${s.dateTime.dayName} ${s.dateTime.day} de ${s.dateTime.month} de ${s.dateTime.year}`,
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      responsePriority: 'instant_shortcut',
      matchedClusterId: 'cluster_hora_fecha',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 7. Trenes Mitre: consulta por N° de tren, grilla completa, servicio inteligente y próximos horarios
  if (interpreted.intent === 'consultar_trenes') {
    const nowForTrain = new Date(s.dateTime.updatedAtMs || Date.now());
    const grid = s.trainMitre.gridOverview;
    const noticeText = s.trainMitre.isServiceInterruptedNow
      ? `Aviso oficial vigente: ${s.trainMitre.pauseReasonLabel || s.trainMitre.officialNotice?.title || 'servicio ferroviario con interrupción o pausa operativa'}.`
      : s.trainMitre.officialNotice
      ? `Novedad oficial del Tren Mitre: ${s.trainMitre.officialNotice.title}. ${s.trainMitre.officialNotice.body || ''}`
      : 'Sin alertas oficiales de interrupción registradas en este momento.';

    // 7A. Búsqueda exacta por número de tren (ej: Nº 2334, tren 2534, 2721)
    if (interpreted.queriedTrainNumber) {
      const lookup = lookupMitreTrainByNumber(interpreted.queriedTrainNumber, nowForTrain);
      if (lookup.found && lookup.matches.length > 0) {
        const primary = lookup.matches[0];
        const keyStopIds = new Set(['villa_ballester', 'escobar', 'campana', 'zarate']);
        const keyStopsSpoken = primary.orderedStops
          .filter((st) => keyStopIds.has(st.stationId))
          .map((st) => `${st.stationName} ${st.time}`)
          .join(', ');
        const retiroPart = primary.retiroCombo.hasCombo
          ? ` Tiene combinación con Retiro: ${primary.retiroCombo.summary}.`
          : ' No cuenta con combinación directa a Retiro en este servicio.';
        const otherDays = lookup.matches.slice(1).map((m) => m.dayLabel);
        const otherDaysPart =
          otherDays.length > 0
            ? ` También figura en la grilla de ${otherDays.join(' y ')} (consultá los horarios de cada día en la tabla).`
            : '';
        const livePart = s.trainMitre.isServiceInterruptedNow
          ? ` ${noticeText}`
          : ` Estado: ${primary.liveStatusLabel}`;

        const allStopsLine = primary.orderedStops
          .map((st) => `${st.shortName} ${st.time}`)
          .join(' → ');

        const spokenReply = `${nameVocative}el tren número ${lookup.queriedTrainNo} de la Línea Mitre es un ${primary.formationLabel.toLowerCase()}, circula ${primary.directionLabel}, en la grilla de ${primary.dayLabel}. Sale de ${primary.originStationName} a las ${primary.originTime} y llega a ${primary.destinationStationName} a las ${primary.destinationTime}. Horarios principales: ${keyStopsSpoken}.${retiroPart}${otherDaysPart}${livePart}${secondaryAddon}`;

        const writtenReply = [
          `Tren Nº ${lookup.queriedTrainNo} · Línea Mitre (${primary.dayLabel})`,
          `Formación / tipo: ${primary.formationLabel}`,
          `Sentido: ${primary.directionLabel}`,
          `Salida: ${primary.originStationName} ${primary.originTime} → Llegada: ${primary.destinationStationName} ${primary.destinationTime}`,
          `Paradas: ${allStopsLine}`,
          primary.retiroCombo.hasCombo
            ? `Combinación Retiro: ${primary.retiroCombo.summary}`
            : 'Combinación Retiro: Sin combinación en este servicio',
          ...lookup.matches.slice(1).map(
            (m) =>
              `También en ${m.dayLabel}: ${m.originStationName} ${m.originTime} → ${m.destinationStationName} ${m.destinationTime}`
          ),
          s.trainMitre.isServiceInterruptedNow ? noticeText : `Estado actual: ${primary.liveStatusLabel}`,
        ].join('\n');

        return {
          spokenReply,
          writtenReply,
          displaySummary: [
            `Tren Nº ${lookup.queriedTrainNo} · ${primary.dayLabel}`,
            `${primary.isPartialEscobar ? 'Servicio corto Escobar' : 'Servicio completo Zárate'} · ${primary.directionLabel}`,
            `${primary.originStationName} ${primary.originTime} → ${primary.destinationStationName} ${primary.destinationTime}`,
            primary.retiroCombo.hasCombo
              ? `Retiro: ${primary.retiroCombo.retiroTime} hs`
              : 'Sin combinación directa a Retiro',
            s.trainMitre.isServiceInterruptedNow ? noticeText : primary.liveStatusLabel,
          ],
          workflowMode: 'general',
          matchedProviderIds: [],
          matchedComercioIds: [],
          uiAction: 'none',
          responsePriority: 'instant_shortcut',
          matchedClusterId: 'cluster_tren_mitre',
          updatedAtLabel,
          updatedMemory: nextMemory,
        };
      }

      // Número no existente en la grilla oficial Villa Ballester – Zárate (ej: Nº 2334)
      const topSuggestion = lookup.closestSuggestions[0] || null;
      const suggestionsSpoken =
        lookup.closestSuggestions.length > 0
          ? ` El número más parecido en la grilla es el tren ${topSuggestion.trainNo} (${topSuggestion.dayLabels.join('/')}, ${topSuggestion.directionLabel}, sale ${topSuggestion.originStationName} ${topSuggestion.originTime} y llega ${topSuggestion.destinationStationName} ${topSuggestion.destinationTime})${
              lookup.closestSuggestions.length > 1
                ? `, y también existen ${lookup.closestSuggestions
                    .slice(1)
                    .map((sg) => `el ${sg.trainNo}`)
                    .join(' y ')}`
                : ''
            }.`
          : '';

      const spokenReply = `${nameVocative}el tren número ${lookup.queriedTrainNo} no figura en la grilla oficial del ramal Villa Ballester – Zárate de la Línea Mitre cargada en UPPA. ${lookup.parityHint} ${lookup.numberingRule}${suggestionsSpoken}${secondaryAddon}`;

      const writtenReply = [
        `Tren Nº ${lookup.queriedTrainNo}: no figura en la grilla Villa Ballester – Zárate de la Línea Mitre.`,
        lookup.parityHint,
        lookup.numberingRule,
        ...(lookup.closestSuggestions.length > 0
          ? [
              'Números más cercanos disponibles:',
              ...lookup.closestSuggestions.map(
                (sg) =>
                  `• Tren ${sg.trainNo} (${sg.dayLabels.join('/')}) · ${sg.directionLabel} · ${sg.originStationName} ${sg.originTime} → ${sg.destinationStationName} ${sg.destinationTime}${
                    sg.isPartialEscobar ? ' [corto]' : ''
                  }`
              ),
            ]
          : []),
      ].join('\n');

      return {
        spokenReply,
        writtenReply,
        displaySummary: [
          `Tren Nº ${lookup.queriedTrainNo} no encontrado en ramal V. Ballester – Zárate`,
          'Rango válido: 25xx (completo Zárate) y 27xx (corto Escobar)',
          ...(topSuggestion
            ? [
                `¿Buscabas el Nº ${topSuggestion.trainNo}? ${topSuggestion.directionLabel} · ${topSuggestion.originTime} → ${topSuggestion.destinationTime}`,
              ]
            : []),
        ],
        workflowMode: 'general',
        matchedProviderIds: [],
        matchedComercioIds: [],
        uiAction: 'none',
        responsePriority: 'instant_shortcut',
        matchedClusterId: 'cluster_tren_mitre',
        updatedAtLabel,
        updatedMemory: nextMemory,
      };
    }

    // 7A-bis. Resumen integral de Tren Mitre (horarios, paradas, trasbordo, atrasos, cambios y por dónde viaja ahora)
    const rawTrainNorm = normalizeUppaText(userMessage);
    const asksFullMitreSummary =
      /\b(resumen|resumime|trasbordo|transbordo|combinacion|parada|paradas|atraso|atrasos|demora|demoras|cambio|cambios|por donde va|donde va|donde esta|viajando|recorrido|estado)\b/.test(
        rawTrainNorm
      );
    if (asksFullMitreSummary && grid) {
      const targetStation =
        s.trainMitre.upcomingByStation.find((st) =>
          interpreted.mentionedLocalities.some((loc) =>
            st.stationName.toLowerCase().includes(normalizeUppaText(loc))
          )
        ) ||
        s.trainMitre.upcomingByStation.find((st) => st.stationId === context.nearestStation.id) ||
        s.trainMitre.upcomingByStation[0];

      const bal = targetStation?.haciaRetiroYBallester;
      const zar = targetStation?.haciaZarate;
      const stationName = targetStation?.stationName || context.nearestStation.name;

      const schedulePart = `Horarios ${stationName}: Ballester ${
        bal ? `${bal.departureTime} (${bal.inLabel}, #${bal.trainNo})` : 'sin más salidas'
      }. Zárate ${
        zar ? `${zar.departureTime} (${zar.inLabel}, #${zar.trainNo})` : 'sin más salidas'
      }.`;

      const stopsCount = grid.stations?.length || 11;
      const stopsTextFull =
        grid.stations && grid.stations.length > 0
          ? `Paradas (${stopsCount}): ${grid.stations.join(', ')}.`
          : 'Paradas (11): Villa Ballester, Bancalari, Pacheco, Benavídez, Maschwitz, Escobar, Río Luján, Otamendi, Campana, Km. 83 y Zárate.';
      const stopsSpoken = `${stopsCount} paradas (Ballester, Escobar, Campana, Zárate).`;

      const transferPart =
        bal && bal.retiroCombo
          ? `Trasbordo Retiro: ${bal.retiroCombo}.`
          : 'Trasbordo Retiro en V. Ballester.';

      const mitreNewsHits = (s.allExternalTrafficNews || []).filter(
        (n) =>
          n.isStillActive !== false &&
          /\b(tren mitre|linea mitre|ramal zarate|villa ballester|paro de trenes)\b/.test(
            normalizeUppaText(n.headline)
          )
      );
      const newsAlertSnippet =
        mitreNewsHits.length > 0 ? ` Prensa: ${mitreNewsHits[0].headline.trim().replace(/[.!?]+$/, '')}.` : '';

      const delaysChangesPart = s.trainMitre.isServiceInterruptedNow
        ? `Estado: ${s.trainMitre.pauseReasonLabel || s.trainMitre.officialNotice?.title || 'interrumpido'}.${newsAlertSnippet}`
        : s.trainMitre.officialNotice
        ? `Estado: ${s.trainMitre.officialNotice.title}.${newsAlertSnippet}`
        : `Sin atrasos ni cambios oficiales.${newsAlertSnippet}`;

      const positionPart = s.trainMitre.isServiceInterruptedNow
        ? 'Ahora: circulación pausada.'
        : grid.inTransitNow.length > 0
        ? `En viaje: ${grid.inTransitNow
            .slice(0, 1)
            .map((tr) => {
              const fromClean = tr.fromStation.replace(/\bComb\./gi, 'Combinación').replace(/\bV\./g, 'Villa');
              const toClean = tr.toStation.replace(/\bComb\./gi, 'Combinación').replace(/\bV\./g, 'Villa');
              return `#${tr.trainNo} entre ${fromClean} (${tr.fromTime}) y ${toClean} (${tr.toTime})`;
            })
            .join('; ')}.`
        : 'Ahora: sin trenes en vía.';

      const spokenReply = `${nameVocative}Tren Mitre. ${schedulePart} ${transferPart} ${stopsSpoken} ${delaysChangesPart} ${positionPart}${secondaryAddon}`;

      return {
        spokenReply,
        writtenReply: [
          `${grid.branchName} · Resumen actual`,
          `• ${schedulePart}`,
          `• ${stopsTextFull}`,
          `• ${transferPart}`,
          `• ${delaysChangesPart}`,
          `• ${positionPart}`,
        ].join('\n'),
        displaySummary: [
          schedulePart,
          transferPart,
          stopsTextFull,
          delaysChangesPart,
          positionPart,
        ],
        workflowMode: 'general',
        matchedProviderIds: [],
        matchedComercioIds: [],
        uiAction: 'none',
        responsePriority: 'instant_shortcut',
        matchedClusterId: 'cluster_tren_mitre',
        updatedAtLabel,
        updatedMemory: nextMemory,
      };
    }

    // 7B. Consulta general de grilla completa / Servicio Inteligente de Trenes
    if (interpreted.asksTrainGridOrSmartService && grid) {
      const todaySummary =
        grid.daySummaries.find((d) => d.dayType === grid.todayDayType) || grid.daySummaries[0];
      const inTransitText = s.trainMitre.isServiceInterruptedNow
        ? noticeText
        : grid.inTransitNow.length > 0
        ? `Ahora mismo hay ${grid.inTransitNow.length} ${
            grid.inTransitNow.length === 1 ? 'tren en circulación' : 'trenes en circulación'
          }: ${grid.inTransitNow
            .slice(0, 3)
            .map(
              (tr) =>
                `tren ${tr.trainNo} entre ${tr.fromStation} (${tr.fromTime}) y ${tr.toStation} (${tr.toTime})`
            )
            .join('; ')}.`
        : 'En este instante no hay formaciones en tránsito sobre el ramal según la grilla.';

      const firstLastZar =
        todaySummary.firstToZarate && todaySummary.lastToZarate
          ? `hacia Zárate salen ${todaySummary.haciaZarateCount} servicios (primero ${todaySummary.firstToZarate.time}, último ${todaySummary.lastToZarate.time} desde ${todaySummary.firstToZarate.origin})`
          : '';
      const firstLastBal =
        todaySummary.firstToBallester && todaySummary.lastToBallester
          ? `hacia Villa Ballester salen ${todaySummary.haciaBallesterCount} servicios (primero ${todaySummary.firstToBallester.time}, último ${todaySummary.lastToBallester.time} desde ${todaySummary.firstToBallester.origin})`
          : '';

      const spokenReply = `${nameVocative}en la grilla de hoy (${todaySummary.dayLabel}) del ramal Villa Ballester – Zárate de la Línea Mitre hay ${todaySummary.totalServices} servicios (${grid.approxFrequencyLabel}): ${firstLastZar}, y ${firstLastBal}. ${grid.numberingRule} ${inTransitText}${secondaryAddon}`;

      return {
        spokenReply,
        writtenReply: [
          `${grid.branchName} · Hoy: ${todaySummary.dayLabel}`,
          `Servicios hoy: ${todaySummary.totalServices} (${todaySummary.retiroComboCount} con combinación a Retiro) · Frecuencia: ${grid.approxFrequencyLabel}`,
          `• Hacia Zárate: ${firstLastZar}`,
          `• Hacia V. Ballester: ${firstLastBal}`,
          `Estaciones: ${grid.stations.join(' – ')}`,
          grid.numberingRule,
          inTransitText,
        ].join('\n'),
        displaySummary: [
          `${grid.branchName} (${todaySummary.dayLabel})`,
          `Hoy: ${todaySummary.totalServices} trenes · ${todaySummary.retiroComboCount} con combo Retiro`,
          inTransitText,
          'Preguntame por un N° de tren (ej. 2534, 2721) para ver su formación y destino',
        ],
        workflowMode: 'general',
        matchedProviderIds: [],
        matchedComercioIds: [],
        uiAction: 'none',
        responsePriority: 'instant_shortcut',
        matchedClusterId: 'cluster_tren_mitre',
        updatedAtLabel,
        updatedMemory: nextMemory,
      };
    }

    // 7C. Próximos trenes para la estación solicitada o más cercana
    const requestedStation =
      s.trainMitre.upcomingByStation.find((st) =>
        interpreted.mentionedLocalities.some((loc) =>
          st.stationName.toLowerCase().includes(normalizeUppaText(loc))
        )
      ) ||
      s.trainMitre.upcomingByStation.find((st) => st.stationId === context.nearestStation.id) ||
      s.trainMitre.upcomingByStation[0];

    const bal = requestedStation?.haciaRetiroYBallester;
    const zar = requestedStation?.haciaZarate;
    const dirBal = bal
      ? `hacia Villa Ballester (combinación a Retiro) el tren ${bal.trainNo} sale a las ${bal.departureTime} (${bal.inLabel})`
      : 'no hay más servicios programados hacia Villa Ballester por el resto del día';
    const dirZar = zar
      ? `hacia Zárate el tren ${zar.trainNo} sale a las ${zar.departureTime} (${zar.inLabel})`
      : 'no hay más servicios programados hacia Zárate por el resto del día';

    const inTransitBrief =
      !s.trainMitre.isServiceInterruptedNow && grid && grid.inTransitNow.length > 0
        ? ` Ahora hay ${grid.inTransitNow.length} en vía (${grid.inTransitNow
            .slice(0, 2)
            .map((t) => `tren ${t.trainNo}`)
            .join(', ')}).`
        : '';

    return {
      spokenReply: `${nameVocative}en ${requestedStation?.stationName || context.nearestStation.name} (Línea Mitre), ${dirBal}, y ${dirZar}.${inTransitBrief} ${noticeText}${secondaryAddon}`.trim(),
      displaySummary: [
        `Estación: ${requestedStation?.stationName || context.nearestStation.name} (grilla ${s.trainMitre.dayType.replace('_', ' ')})`,
        bal ? `Hacia V. Ballester / Retiro: ${bal.departureTime} (${bal.inLabel}) · Tren ${bal.trainNo}` : 'Hacia V. Ballester: sin próximas salidas hoy',
        zar ? `Hacia Zárate: ${zar.departureTime} (${zar.inLabel}) · Tren ${zar.trainNo}` : 'Hacia Zárate: sin próximas salidas hoy',
        noticeText,
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      responsePriority: 'instant_shortcut',
      matchedClusterId: 'cluster_tren_mitre',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 8. Colectivos (interpretación origen/destino + líneas + chat segmentado estrictamente por línea + reportes reales)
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
    const allIncidents = matchedCorridors.flatMap((c) =>
      c.recentIncidents.map((inc) => ({ ...inc, lineTitle: c.title }))
    );

    const requestedDirHint: 'campana_a_zarate' | 'zarate_a_campana' | null =
      filterDest && normalizeUppaText(filterDest).includes('zarate')
        ? 'campana_a_zarate'
        : filterDest &&
          (normalizeUppaText(filterDest).includes('campana') ||
            normalizeUppaText(filterDest).includes('malvinas'))
        ? 'zarate_a_campana'
        : null;

    // Extraer únicamente alertas de retraso/accidente/tránsito de las líneas consultadas (nunca mezclar líneas ni charla general)
    const rawMatchedChats = matchedCorridors.flatMap((c) =>
      (c.trafficIncidentChats || []).map((m) => ({ ...m, lineTitle: c.title }))
    );
    const sortedMatchedChats = [...rawMatchedChats].sort((a, b) => {
      const dirScoreA = requestedDirHint && a.directionHint === requestedDirHint ? 2 : 0;
      const dirScoreB = requestedDirHint && b.directionHint === requestedDirHint ? 2 : 0;
      if (dirScoreB !== dirScoreA) return dirScoreB - dirScoreA;
      const incScoreA = a.isIncidentOrNews ? 1 : 0;
      const incScoreB = b.isIncidentOrNews ? 1 : 0;
      if (incScoreB !== incScoreA) return incScoreB - incScoreA;
      return a.minutesAgo - b.minutesAgo;
    });
    const topChatNews = sortedMatchedChats[0] || null;
    const chatNewsClause = topChatNews
      ? ` En el chat específico de ${topChatNews.lineTitle}, ${topChatNews.author} informó hace ${topChatNews.minutesAgo} minutos: "${topChatNews.text}".${
          topChatNews.isIncidentOrNews
            ? ' Por esa novedad reportada conviene prever demoras en ese tramo o evaluar un servicio alternativo.'
            : ''
        }`
      : '';
    const mapIncidentClause =
      allIncidents.length > 0
        ? ` Además figura una alerta en el mapa sobre ${allIncidents[0].title} en ${allIncidents[0].street || 'el corredor'} hace ${allIncidents[0].minutesAgo} minutos.`
        : '';

    const primaryCorridor = matchedCorridors[0];
    const primarySentiment = primaryCorridor?.sentimentSummary;
    const sentimentClause =
      primaryCorridor &&
      primarySentiment &&
      (primarySentiment.hasRealData ||
        primarySentiment.evaluatedIncidentMessages > 0 ||
        primarySentiment.activeIncidentEvents > 0)
        ? ` El sentimiento de tránsito de ${primaryCorridor.title} sobre retrasos, accidentes y demoras marca ${primarySentiment.statusShortLabel.toLowerCase()}${
            primarySentiment.score !== null ? ` (${primarySentiment.score}/100` : ' ('
          }${primarySentiment.evaluatedIncidentMessages} msj. viales analizados${
            primarySentiment.estimatedDelayMinutes !== null && primarySentiment.estimatedDelayMinutes > 0
              ? `, demora ~${primarySentiment.estimatedDelayMinutes} min`
              : ''
          }).`
        : '';
    const primaryExternalNews = primaryCorridor
      ? filterTrafficAlertsForCorridor(s.allExternalTrafficNews, primaryCorridor.corridorId).slice(0, 2)
      : [];
    const externalNewsClause =
      primaryExternalNews.length > 0
        ? ` Avisos de medios: ${primaryExternalNews
            .map((n) => `${n.sourceLabel} informa ${n.headline.trim().replace(/[.!?]+$/, '')}`)
            .join('; ')}.`
        : '';

    const w = s.weather;
    const isRain = Boolean(w && (w.isRaining || w.isHighRainRisk));
    const rainAddon =
      isRain && s.providers.counts.auto + (isViajanteContext ? 0 : s.providers.counts.moto) > 0
        ? isViajanteContext
          ? ` Como hay alerta de lluvia, también tenés ${s.providers.counts.auto} Auto Taxi disponibles para Viaje Compartido.`
          : ` Como hay alerta de lluvia, también tenés ${s.providers.counts.auto} Auto Taxi y ${s.providers.counts.moto} Moto Taxi disponibles.`
        : '';

    let spokenReply = '';
    if (interpreted.asksHowLongWait && allSightings.length === 0) {
      const lineNames =
        matchedCorridors.map((c) => c.title).join(', ') ||
        (interpreted.line ? `la Línea ${interpreted.line}` : 'esta línea');
      spokenReply = isFastCompact
        ? `${nameVocative}no hay ubicación GPS reciente para ${lineNames} en este momento, así que no puedo calcular los minutos sin inventarlos.${chatNewsClause}${sentimentClause}${rainAddon}`.trim()
        : `${nameVocative}no hay una ubicación reciente reportada por la comunidad para ${lineNames} en este momento, por eso no puedo calcular cuántos minutos faltan exactamente sin inventar el dato.${chatNewsClause}${sentimentClause}${mapIncidentClause}${externalNewsClause} Podés consultar las paradas del recorrido o pedir un transporte alternativo.${rainAddon}${optionalReminder}`.trim();
    } else if (topChatNews && (topChatNews.isIncidentOrNews || interpreted.asksRecentReports || interpreted.asksNews)) {
      const lineTitle = matchedCorridors[0]?.title || (interpreted.line ? `Línea ${interpreted.line}` : 'la línea');
      const sightingNote =
        allSightings.length > 0
          ? ` Además, el último avistamiento registrado en el corredor es de hace ${allSightings[0].minutesAgo} minutos en ${allSightings[0].street || 'el recorrido'}.`
          : '';
      spokenReply = `${nameVocative}según la información del chat de ${topChatNews.lineTitle}, ${topChatNews.author} comentó hace ${topChatNews.minutesAgo} minutos que ${topChatNews.text}.${
        topChatNews.isIncidentOrNews
          ? ' Conviene contemplar posibles demoras en esa línea por ese aviso reciente.'
          : ''
      }${sentimentClause}${mapIncidentClause}${externalNewsClause}${sightingNote} Esta información corresponde exclusivamente a ${lineTitle}.${rainAddon}${optionalReminder}`.trim();
    } else if (filterOrigin && filterDest) {
      const names = matchedCorridors.map((c) => `Línea ${c.lineNumber.toUpperCase()} (${c.title})`).join(', ');
      const reportTxt =
        allSightings.length > 0
          ? `El reporte comunitario más reciente es de hace ${allSightings[0].minutesAgo} minutos en ${allSightings[0].street || 'el corredor'}.`
          : topChatNews
          ? ''
          : 'Por ahora no hay reportes comunitarios recientes de ubicación en vivo para ese tramo.';
      spokenReply = isFastCompact
        ? `${nameVocative}entre ${filterOrigin} y ${filterDest} tenés ${names}. ${reportTxt}${chatNewsClause}${sentimentClause}${rainAddon}`.trim()
        : `${nameVocative}para viajar entre ${filterOrigin} y ${filterDest} tenés registradas opciones compatibles: ${names}. ${reportTxt}${chatNewsClause}${sentimentClause}${mapIncidentClause}${externalNewsClause} ¿Querés consultar paradas, ver reportes o pedir un servicio alternativo?${rainAddon}${optionalReminder}`.trim();
    } else if (allSightings.length > 0) {
      const latest = allSightings[0];
      spokenReply = `${nameVocative}para ${matchedCorridors[0].title}, el último reporte comunitario confirmado es de hace ${latest.minutesAgo} minutos en ${latest.street || 'el recorrido'}${
        latest.speedKmH ? `, circulando a ${latest.speedKmH} kilómetros por hora` : ''
      }. En Rotonda McDonald's el tránsito está ${s.corridorStatus.rotondaStage.toLowerCase()}.${sentimentClause}${chatNewsClause}${mapIncidentClause}${externalNewsClause}${rainAddon}${optionalReminder}`.trim();
    } else {
      spokenReply = `${nameVocative}en ${matchedCorridors[0].title} (${matchedCorridors[0].stopsCount} paradas registradas) no hay avistamientos recientes de colectivos en los últimos minutos. El tránsito de Rotonda McDonald's se encuentra ${s.corridorStatus.rotondaStage.toLowerCase()}.${sentimentClause}${chatNewsClause}${mapIncidentClause}${externalNewsClause}${rainAddon}${optionalReminder}`.trim();
    }

    const colSecondary =
      interpreted.secondaryIntent === 'consultar_clima' && rainAddon ? '' : secondaryAddon;

    return {
      spokenReply: `${spokenReply}${colSecondary}`.trim(),
      displaySummary: [
        ...matchedCorridors.slice(0, 3).map(formatCorridorMatchSummary),
        ...(primaryCorridor && primarySentiment
          ? [
              `Sentimiento (${primaryCorridor.title}): ${primarySentiment.statusShortLabel}${
                primarySentiment.score !== null ? ` (${primarySentiment.score}/100)` : ''
              } · ${primarySentiment.evaluatedIncidentMessages} msj. de retrasos/accidentes/tránsito`,
            ]
          : []),
        ...(topChatNews
          ? [`Alerta chat ${topChatNews.lineTitle} (${topChatNews.author}): "${topChatNews.text}"`]
          : []),
        ...primaryExternalNews.map(
          (n) => `Medio (${n.sourceLabel}): ${n.headline.trim().replace(/[.!?]+$/, '')}`
        ),
        `Tránsito Rotonda McDonald's: ${s.corridorStatus.rotondaStage} · Parada cercana: ${
          context.nearestStop ? `${context.nearestStop.name} (${context.nearestStop.distMeters} m)` : 'N/D'
        }`,
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      responsePriority: 'instant_shortcut',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 9. Prestadores activos (filtrados si está en contexto Viajante sin pedir otra categoría; soporta consulta combinada Flete + Delivery)
  if (interpreted.intent === 'consultar_prestadores') {
    const rawNorm = normalizeUppaText(userMessage);
    const asksBothFleteAndDelivery =
      !isViajanteContext &&
      /\bflete|fletes|mudanza|carga\b/.test(rawNorm) &&
      /\bdelivery|deliveries|envio|envios|cadete|cadeteria|reparto|encomienda\b/.test(rawNorm);

    const counts = s.providers.counts;

    if (asksBothFleteAndDelivery) {
      const fletes = buildProviderCardsList(context.activeProviders, 'flete');
      const deliveries = buildProviderCardsList(context.activeProviders, 'delivery');
      const combined = [...fletes, ...deliveries];
      let spokenReply = '';
      if (combined.length > 0) {
        const preview = [
          ...fletes.slice(0, 2).map((p) => `Flete ${p.driverName} (${p.ciudad})`),
          ...deliveries.slice(0, 2).map((p) => `Delivery ${p.driverName} (${p.ciudad})`),
        ].join('; ');
        spokenReply = `${nameVocative}en línea hay ${fletes.length} Flete y ${deliveries.length} Delivery disponibles: ${preview}.${secondaryAddon}`;
      } else {
        spokenReply = `${nameVocative}ahora no hay servicios de Flete ni Delivery activos. En línea: ${counts.auto} Auto Taxi y ${counts.moto} Moto Taxi.`;
      }
      return {
        spokenReply,
        displaySummary: [
          `Flete: ${fletes.length} activo${fletes.length === 1 ? '' : 's'} · Delivery: ${deliveries.length} activo${deliveries.length === 1 ? '' : 's'}`,
          `Otros en línea: ${counts.auto} Auto Taxi · ${counts.moto} Moto Taxi`,
        ],
        workflowMode: combined.length > 0 ? 'whatsapp_servicio' : 'general',
        matchedProviderIds: combined.map((p) => p.id),
        matchedComercioIds: [],
        uiAction: 'none',
        responsePriority: 'instant_shortcut',
        updatedAtLabel,
        updatedMemory: nextMemory,
      };
    }

    const cat = isViajanteContext ? 'auto' : interpreted.requestedProviderCat;
    const matched = buildProviderCardsList(context.activeProviders, cat);

    const catLabel =
      cat === 'delivery'
        ? 'Delivery'
        : cat === 'flete'
        ? 'Flete'
        : cat === 'moto'
        ? 'Moto Taxi'
        : cat === 'auto'
        ? isViajanteContext
          ? 'Auto Taxi para Viaje Compartido'
          : 'Auto Taxi'
        : 'prestadores';

    const shouldIncludeNearbyBusOption = cat === 'auto' || cat === 'moto' || !cat;

    let busSpokenAddon = '';
    const busDisplayLines: string[] = [];
    const livePlatformNotes: string[] = [];

    if (shouldIncludeNearbyBusOption) {
      const catalogWithStops = (s.allCorridorCatalog || [])
        .filter((c) => Boolean(c.nearestStop))
        .sort((a, b) => a.nearestStop!.distMeters - b.nearestStop!.distMeters);

      const immediateCorridors = catalogWithStops.filter(
        (c) => c.nearestStop!.distMeters <= 600
      );
      const nearbyFallbackCorridors = catalogWithStops.filter(
        (c) => c.nearestStop!.distMeters > 600 && c.nearestStop!.distMeters <= 1200
      );
      const selectedCorridors =
        immediateCorridors.length > 0
          ? immediateCorridors
          : nearbyFallbackCorridors.length > 0
          ? nearbyFallbackCorridors
          : catalogWithStops.slice(0, 1);

      if (selectedCorridors.length > 0) {
        const formatLineCode = (lineNo: string) =>
          lineNo === 'lima' ? 'Lima ↔ Zárate' : lineNo;
        const primaryLineCodes = Array.from(
          new Set(selectedCorridors.map((c) => formatLineCode(c.lineNumber)))
        );
        const primaryLinesListText =
          primaryLineCodes.length === 1
            ? `la línea ${primaryLineCodes[0]}`
            : primaryLineCodes.length === 2
            ? `las líneas ${primaryLineCodes[0]} y ${primaryLineCodes[1]}`
            : `las líneas ${primaryLineCodes.slice(0, -1).join(', ')} y ${
                primaryLineCodes[primaryLineCodes.length - 1]
              }`;

        const closest = selectedCorridors[0];
        const closestStop = closest.nearestStop!;
        const zoneRef = closestStop.zone ? ` (${closestStop.zone})` : '';
        const distLabel =
          closestStop.distMeters >= 1000
            ? `${(closestStop.distMeters / 1000).toFixed(1)} km`
            : `${closestStop.distMeters} m`;

        const secondaryCodes =
          immediateCorridors.length > 0
            ? Array.from(
                new Set(
                  nearbyFallbackCorridors
                    .map((c) => formatLineCode(c.lineNumber))
                    .filter((code) => !primaryLineCodes.includes(code))
                )
              )
            : [];

        const nearestSecondaryDist =
          secondaryCodes.length > 0 && nearbyFallbackCorridors[0]?.nearestStop
            ? nearbyFallbackCorridors[0].nearestStop.distMeters
            : null;
        const secondaryBit =
          secondaryCodes.length > 0 && nearestSecondaryDist !== null
            ? secondaryCodes.length === 1
              ? ` A ~${nearestSecondaryDist} m también pasa la línea ${secondaryCodes[0]}.`
              : ` A ~${nearestSecondaryDist} m también pasan las líneas ${secondaryCodes.join(' y ')}.`
            : '';

        // Datos reales en vivo generados en la plataforma para brindar información cercana, segura y verificada
        const closestSighting = selectedCorridors
          .flatMap((c) =>
            (c.recentSightings || []).map((st) => ({ ...st, line: formatLineCode(c.lineNumber) }))
          )
          .sort((a, b) => a.minutesAgo - b.minutesAgo)[0];
        const closestIncident = selectedCorridors
          .flatMap((c) =>
            (c.recentIncidents || []).map((ev) => ({ ...ev, line: formatLineCode(c.lineNumber) }))
          )
          .sort((a, b) => a.minutesAgo - b.minutesAgo)[0];

        if (closestSighting) {
          const where = closestSighting.street ? ` cerca de ${closestSighting.street}` : '';
          livePlatformNotes.push(
            `Colectivo línea ${closestSighting.line} reportado hace ${closestSighting.minutesAgo} min${where}.`
          );
        }
        if (closestIncident) {
          const where = closestIncident.street ? ` (${closestIncident.street})` : '';
          livePlatformNotes.push(
            `Aviso en línea ${closestIncident.line}: ${closestIncident.title}${where} hace ${closestIncident.minutesAgo} min.`
          );
        }
        if (s.weather && (s.weather.isRaining || s.weather.isWeatherAlert || s.weather.isHighRainRisk)) {
          livePlatformNotes.push(
            `Clima actual: ${s.weather.conditionLabel} (${s.weather.temperatureC}°C) — te conviene esperar bajo resguardo.`
          );
        }
        if (s.trainMitre?.isServiceInterruptedNow) {
          livePlatformNotes.push(
            `Tren Mitre con aviso oficial: ${s.trainMitre.pauseReasonLabel || s.trainMitre.officialNotice?.title || 'servicio interrumpido'}.`
          );
        }
        if (
          Array.isArray(s.sharedRides?.scheduledTrips) &&
          s.sharedRides.scheduledTrips.length > 0
        ) {
          const c = s.sharedRides.scheduledTrips.length;
          livePlatformNotes.push(
            `También hay ${c} viaje${c === 1 ? '' : 's'} compartido${c === 1 ? '' : 's'} publicado${c === 1 ? '' : 's'} en Viajante.`
          );
        }

        const spokenLiveBit =
          livePlatformNotes.length > 0 ? ` ${livePlatformNotes[0]}` : '';

        const gpsPrefix = s.location.hasRealGps
          ? 'Según tu GPS'
          : 'Según tu zona de referencia';

        const isVeryClose = closestStop.distMeters <= 600;
        busSpokenAddon = isVeryClose
          ? ` ${gpsPrefix}, en esta zona pasan ${primaryLinesListText}: parada más cercana ${closestStop.name}${zoneRef} a ${distLabel} (${closest.stopsCount} paradas en la ${formatLineCode(closest.lineNumber)}).${secondaryBit}${spokenLiveBit} Tocá "Paradas de Colectivo" en el gráfico o entrá a Líneas → Paradas.`
          : ` ${gpsPrefix}, tu parada más próxima es ${closestStop.name}${zoneRef} de ${primaryLinesListText} a ${distLabel} (${closest.stopsCount} paradas en total).${spokenLiveBit} Tocá "Paradas de Colectivo" en el gráfico o entrá a Líneas → Paradas.`;

        const headlineLabel =
          primaryLineCodes.length === 1
            ? `Línea ${primaryLineCodes[0]}`
            : `Líneas ${primaryLineCodes.join(', ')}`;
        busDisplayLines.push(
          `${s.location.hasRealGps ? 'Colectivos por tu GPS' : 'Colectivos por zona'}: ${headlineLabel}${
            secondaryCodes.length > 0 ? ` (+ ${secondaryCodes.join(', ')} a ~${nearestSecondaryDist} m)` : ''
          }`
        );

        selectedCorridors.slice(0, 4).forEach((c) => {
          const st = c.nearestStop!;
          const dText =
            st.distMeters >= 1000
              ? `${(st.distMeters / 1000).toFixed(1)} km`
              : `${st.distMeters} m`;
          const nearbyCountNote =
            st.stopsWithin1Km > 1 ? ` · ${st.stopsWithin1Km} paradas a <1 km` : '';
          busDisplayLines.push(
            `• ${c.title}: ${st.name} (${dText} · ~${st.walkMin} min a pie) · ${c.stopsCount} paradas${nearbyCountNote}`
          );
        });

        livePlatformNotes.forEach((n) => busDisplayLines.push(`• Estado en vivo: ${n}`));
        busDisplayLines.push(
          'Dónde ubicarlas: tocá "Paradas de Colectivo" en el gráfico 3D o entrá a Líneas → botón Paradas para ver el desglose con tu GPS.'
        );
      }
    }

    let spokenReply = '';
    if (matched.length > 0) {
      const namesPreview = matched
        .slice(0, isFastCompact ? 2 : 3)
        .map((p) => `${p.driverName} (${p.vehicleModel}, ${p.ciudad})`)
        .join('; ');
      const availWord = matched.length === 1 ? 'disponible' : 'disponibles';
      spokenReply = `${nameVocative}hay ${matched.length} ${catLabel} ${availWord}: ${namesPreview}.${busSpokenAddon}${secondaryAddon}`;
    } else {
      spokenReply = isViajanteContext
        ? `${nameVocative}ahora no hay Auto Taxi activos para Viaje Compartido.${busSpokenAddon}`
        : `${nameVocative}ahora no hay ${catLabel} activos (en línea: ${counts.auto} Auto, ${counts.moto} Moto, ${counts.delivery} Delivery, ${counts.flete} Flete).${busSpokenAddon}`;
    }

    const displaySummary = [
      isViajanteContext
        ? `Disponibles Viaje Compartido: ${counts.auto} Auto Taxi`
        : `Disponibles ahora: ${counts.auto} Auto Taxi · ${counts.moto} Moto Taxi · ${counts.delivery} Delivery · ${counts.flete} Flete`,
      matched.length > 0
        ? `Mostrando ${matched.length} ${catLabel} con contacto directo por WhatsApp`
        : `No se registran ${catLabel} activos en este instante`,
      ...busDisplayLines,
    ];

    return {
      spokenReply,
      writtenReply: [
        matched.length > 0
          ? `${matched.length} ${catLabel} ${matched.length === 1 ? 'disponible' : 'disponibles'} ahora: ${matched
              .slice(0, 3)
              .map((p) => `${p.driverName} (${p.vehicleModel}, ${p.ciudad})`)
              .join('; ')}`
          : `Sin ${catLabel} activos ahora (${counts.auto} Auto · ${counts.moto} Moto · ${counts.delivery} Delivery · ${counts.flete} Flete)`,
        ...busDisplayLines,
      ].join('\n'),
      displaySummary,
      workflowMode: matched.length > 0 ? 'whatsapp_servicio' : 'general',
      matchedProviderIds: matched.map((p) => p.id),
      matchedComercioIds: [],
      uiAction: 'none',
      responsePriority: 'instant_shortcut',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 10. Comercios / Publicitantes registrados en UPPA (respuesta precisa SOLO del comercio consultado + WhatsApp directo bajo pedido o seguimiento)
  if (interpreted.intent === 'consultar_comercios') {
    const comercios = context.activeComercios;
    const cityNorm = normalizeUppaText(context.resolvedCity);
    const isZoneMatch = (c: CcvComercioSnapshot) =>
      normalizeUppaText(c.zone).includes(cityNorm) ||
      (normalizeUppaText(c.zone).includes('zarate') &&
        normalizeUppaText(c.zone).includes('campana'));

    const asksContact = Boolean(
      interpreted.asksWhatsappOrContact ||
        /\b(whatsapp|whatsap|whats\s*app|wsp|wasap|wapp|guasa|telefono|celular|numero|contacto|escribirle|mandarle|contactar|link|enlace|pagina|web)\b/.test(
          norm
        )
    );

    const specificCheck = detectSpecificCommerceQuery(norm, comercios);
    const followUpMatch = interpreted.followUpComercioId
      ? comercios.find((c) => c.id === interpreted.followUpComercioId) || null
      : null;

    const getComercioLabel = (c: CcvComercioSnapshot): string => {
      const flyerToks = extractFlyerBrandTokens(c.flyerUrl);
      if (flyerToks.length >= 2) {
        const phrase = flyerToks.join(' ');
        if (!normalizeUppaText(c.businessName).includes(phrase)) {
          const pretty = flyerToks
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ');
          return `${c.businessName} (${pretty})`;
        }
      }
      return c.businessName;
    };

    const formatPreciseComercioDetails = (c: CcvComercioSnapshot): string => {
      const descPart = c.description ? ` ${c.description.replace(/\s+/g, ' ').trim()}` : '';
      const badgePart = c.discountBadge
        ? ` Promoción destacada: ${c.discountBadge.replace(/[^\p{L}\p{N}\s.,&+%/-]/gu, '').trim()}.`
        : '';
      const phonePart = c.phone ? ` Teléfono y WhatsApp: ${c.phone}.` : '';
      return `${getComercioLabel(c)}, rubro ${c.category} en ${c.zone}: ${c.title}.${descPart}${badgePart}${phonePart}`;
    };

    const formatWhatsappContactReply = (c: CcvComercioSnapshot): { spoken: string; written: string } => {
      const label = getComercioLabel(c);
      const waLink = getCleanWhatsappUrl(c);
      const webPart = c.linkUrl ? `\nWeb: ${c.linkUrl}` : '';
      if (c.phone) {
        const spoken = `${nameVocative}el WhatsApp de ${label} es ${c.phone}.${waLink ? ' También te dejé el enlace directo acá abajo.' : ''}`;
        const written = `${label} (${c.zone})\nWhatsApp: ${c.phone}${waLink ? `\nEnlace directo: ${waLink}` : ''}${webPart}`;
        return { spoken, written };
      }
      if (waLink) {
        return {
          spoken: `${nameVocative}te dejé acá abajo el enlace directo de WhatsApp de ${label}.`,
          written: `${label} (${c.zone})\nWhatsApp: ${waLink}${webPart}`,
        };
      }
      return {
        spoken: `${nameVocative}${label} no tiene un número de WhatsApp cargado en este momento.`,
        written: `${label} no tiene un WhatsApp cargado en este momento.`,
      };
    };

    const resolvedSpecificMatches =
      followUpMatch && specificCheck.matchedComercios.length === 0
        ? [followUpMatch]
        : specificCheck.matchedComercios;

    if (specificCheck.isSpecific || followUpMatch) {
      const localSpecific = resolvedSpecificMatches.filter(isZoneMatch);
      const listToShow = localSpecific.length > 0 ? localSpecific : resolvedSpecificMatches;
      const label =
        followUpMatch && listToShow.length === 1
          ? getComercioLabel(followUpMatch)
          : specificCheck.requestedLabel || 'ese comercio';

      if (listToShow.length > 0) {
        const primary = listToShow[0];
        const memoryWithComercio: UppaConversationMemory = {
          ...nextMemory,
          lastComercioId: primary.id,
        };

        if (asksContact && listToShow.length === 1) {
          const contactReply = formatWhatsappContactReply(primary);
          const waLink = getCleanWhatsappUrl(primary);
          return {
            spokenReply: `${contactReply.spoken}${secondaryAddon}`,
            writtenReply: `${contactReply.written}${secondaryAddon ? `\n\n${secondaryAddon.trim()}` : ''}`,
            displaySummary: [
              `${getComercioLabel(primary)} · WhatsApp ${primary.phone || 'disponible'}${waLink ? ` · ${waLink}` : ''}`,
            ],
            workflowMode: 'general',
            matchedProviderIds: [],
            matchedComercioIds: [primary.id],
            uiAction: 'none',
            responsePriority: 'instant_shortcut',
            matchedClusterId: 'cluster_comercios_directorio',
            updatedAtLabel,
            updatedMemory: memoryWithComercio,
          };
        }

        const primaryWa = getCleanWhatsappUrl(primary);
        const spokenReply =
          listToShow.length === 1
            ? `${nameVocative}${formatPreciseComercioDetails(primary)}${secondaryAddon} Si querés, pedime su WhatsApp o decí publicidad.`
            : `${nameVocative}sobre ${label}, encontré ${listToShow.length} opciones exactas: ${listToShow
                .map((c) => formatPreciseComercioDetails(c))
                .join(' ')}${secondaryAddon} Decime cuál te interesa si querés el WhatsApp directo.`;

        const writtenReply =
          listToShow.length === 1
            ? `${formatPreciseComercioDetails(primary)}${primaryWa ? `\nWhatsApp directo: ${primaryWa}` : ''}${primary.linkUrl ? `\nWeb: ${primary.linkUrl}` : ''}${secondaryAddon ? `\n\n${secondaryAddon.trim()}` : ''}`
            : `${listToShow
                .map((c) => {
                  const wa = getCleanWhatsappUrl(c);
                  return `${formatPreciseComercioDetails(c)}${wa ? `\nWhatsApp: ${wa}` : ''}`;
                })
                .join('\n\n')}${secondaryAddon ? `\n\n${secondaryAddon.trim()}` : ''}`;

        return {
          spokenReply,
          writtenReply,
          displaySummary: listToShow.map(
            (c) => `${getComercioLabel(c)} · ${c.category} (${c.zone})${c.phone ? ` · ${c.phone}` : ''}`
          ),
          workflowMode: 'general',
          matchedProviderIds: [],
          matchedComercioIds: listToShow.map((c) => c.id),
          uiAction: 'none',
          responsePriority: 'instant_shortcut',
          matchedClusterId: 'cluster_comercios_directorio',
          updatedAtLabel,
          updatedMemory: memoryWithComercio,
        };
      }

      return {
        spokenReply: `${nameVocative}en este momento no hay ningún comercio de ${label} registrado en UPPA para ${context.resolvedCity}. Si buscás otro rubro o comercio puntual, decime cuál necesitás.`,
        displaySummary: [
          `Sin comercios de ${label} registrados en ${context.resolvedCity} en este momento.`,
        ],
        workflowMode: 'general',
        matchedProviderIds: [],
        matchedComercioIds: [],
        uiAction: 'none',
        responsePriority: 'instant_shortcut',
        matchedClusterId: 'cluster_comercios_directorio',
        updatedAtLabel,
        updatedMemory: nextMemory,
      };
    }

    // Consulta genérica de quienes publicitan / comercios
    const localMatches = comercios.filter(isZoneMatch);
    const availablePool = localMatches.length > 0 ? localMatches : comercios;

    if (availablePool.length === 1) {
      const only = availablePool[0];
      const memoryWithOnly: UppaConversationMemory = {
        ...nextMemory,
        lastComercioId: only.id,
      };
      if (asksContact) {
        const contactReply = formatWhatsappContactReply(only);
        return {
          spokenReply: contactReply.spoken,
          writtenReply: contactReply.written,
          displaySummary: [`${getComercioLabel(only)} · WhatsApp ${only.phone || 'disponible'}`],
          workflowMode: 'general',
          matchedProviderIds: [],
          matchedComercioIds: [only.id],
          uiAction: 'none',
          responsePriority: 'instant_shortcut',
          matchedClusterId: 'cluster_comercios_directorio',
          updatedAtLabel,
          updatedMemory: memoryWithOnly,
        };
      }
      const wa = getCleanWhatsappUrl(only);
      return {
        spokenReply: `${nameVocative}${formatPreciseComercioDetails(only)} Si querés, pedime su WhatsApp.`,
        writtenReply: `${formatPreciseComercioDetails(only)}${wa ? `\nWhatsApp directo: ${wa}` : ''}`,
        displaySummary: [`${getComercioLabel(only)} · ${only.category} (${only.zone})`],
        workflowMode: 'general',
        matchedProviderIds: [],
        matchedComercioIds: [only.id],
        uiAction: 'none',
        responsePriority: 'instant_shortcut',
        matchedClusterId: 'cluster_comercios_directorio',
        updatedAtLabel,
        updatedMemory: memoryWithOnly,
      };
    }

    if (asksContact && availablePool.length > 0) {
      const spokenReply = `${nameVocative}estos son los WhatsApp de quienes publicitan en UPPA: ${availablePool
        .map((c) => `${getComercioLabel(c)}: ${c.phone || 'sin teléfono cargado'}`)
        .join('. ')}. Decime el nombre del que te interese si querés más detalle o el enlace directo.`;
      const writtenReply = availablePool
        .map((c) => {
          const wa = getCleanWhatsappUrl(c);
          return `${getComercioLabel(c)} (${c.category}): ${c.phone || 'sin número'}${wa ? `\nWhatsApp: ${wa}` : ''}`;
        })
        .join('\n\n');
      return {
        spokenReply,
        writtenReply,
        displaySummary: availablePool.map((c) => `${getComercioLabel(c)} · ${c.phone || 'sin número'}`),
        workflowMode: 'general',
        matchedProviderIds: [],
        matchedComercioIds: availablePool.map((c) => c.id),
        uiAction: 'none',
        responsePriority: 'instant_shortcut',
        matchedClusterId: 'cluster_comercios_directorio',
        updatedAtLabel,
        updatedMemory: nextMemory,
      };
    }

    const spokenReply =
      availablePool.length > 0
        ? `${nameVocative}en UPPA tenés publicados ${availablePool.length} anunciantes: ${availablePool
            .map((c) => `${getComercioLabel(c)} (${c.category})`)
            .join(', ')}. Decime cuál te interesa y te doy su detalle y WhatsApp.`
        : `${nameVocative}por el momento no hay comercios activos publicados en tu localidad.${optionalReminder}`.trim();

    return {
      spokenReply,
      displaySummary:
        availablePool.length > 0
          ? availablePool.map((c) => `${getComercioLabel(c)} · ${c.category}`)
          : ['Sin comercios activos registrados en este momento.'],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      responsePriority: 'instant_shortcut',
      matchedClusterId: 'cluster_comercios_directorio',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 11. Viaje Compartido, Viajes Programados y Destinos Laborales (detalle en vivo + guía real de acceso y pasos)
  if (interpreted.intent === 'consultar_viaje_compartido') {
    const sh = s.sharedRides;
    const autos = s.providers.counts.auto;
    const openReqs = sh.openSharedRequests || [];
    const scheduled = sh.scheduledTrips || [];
    const workTrips = sh.workTrips || [];

    // Detectar si el usuario preguntó por una empresa o destino concreto (ej. "Tenaris", "Toyota", "Axion", "Parque Industrial")
    const workTargetKeywords = [
      { key: 'tenaris', label: 'Tenaris' },
      { key: 'siderca', label: 'Siderca' },
      { key: 'axion', label: 'Axion' },
      { key: 'toyota', label: 'Toyota' },
      { key: 'honda', label: 'Honda' },
      { key: 'atucha', label: 'Atucha' },
      { key: 'holcim', label: 'Holcim' },
      { key: 'parque industrial', label: 'Parque Industrial' },
      { key: 'puerto', label: 'Puerto' },
    ];
    const requestedWorkTarget = workTargetKeywords.find((wk) => norm.includes(wk.key)) || null;
    const requestedDestNorm = interpreted.destination ? normalizeUppaText(interpreted.destination) : '';
    const filterTerm = requestedWorkTarget?.key || requestedDestNorm || '';

    const matchingOpenReqs = filterTerm
      ? openReqs.filter((r) =>
          normalizeUppaText(`${r.destination} ${r.origin} ${r.companyDestination || ''}`).includes(
            filterTerm
          )
        )
      : openReqs;
    const matchingScheduled = filterTerm
      ? scheduled.filter((v) =>
          normalizeUppaText(
            `${v.destination} ${v.origin} ${v.companyDestination || ''} ${v.notes || ''}`
          ).includes(filterTerm)
        )
      : scheduled;
    const matchingWorkTrips = filterTerm
      ? workTrips.filter((wt) =>
          normalizeUppaText(`${wt.destination} ${wt.origin} ${wt.company || ''}`).includes(
            filterTerm
          )
        )
      : workTrips;

    const asksOpenAction = hasAnyKeyword(norm, [
      'abrir viajante',
      'ir a viajante',
      'llevame a viajante',
      'abrir viaje compartido',
      'ir a viaje compartido',
      'abrir viajes compartidos',
      'ir a viajes compartidos',
      'llevame a viajes compartidos',
    ]);

    const publishedSummarySpoken =
      matchingOpenReqs.length > 0
        ? `Hay ${matchingOpenReqs.length} viaje${matchingOpenReqs.length === 1 ? '' : 's'} compartido${matchingOpenReqs.length === 1 ? '' : 's'} publicado${matchingOpenReqs.length === 1 ? '' : 's'}${
            requestedWorkTarget ? ` hacia ${requestedWorkTarget.label}` : ''
          }: ${matchingOpenReqs
            .slice(0, 3)
            .map(
              (r) =>
                `${r.passengerName} sale desde ${r.origin} hacia ${r.destination}${
                  r.companyDestination ? ` (destino laboral: ${r.companyDestination})` : ''
                }${r.date || r.time ? `, ${[r.date, r.time].filter(Boolean).join(' ')}` : ''}`
            )
            .join('; ')}.`
        : filterTerm
        ? `Por el momento no hay viajes compartidos publicados hacia ${requestedWorkTarget?.label || interpreted.destination}.`
        : 'Por el momento no hay viajes compartidos publicados abiertos.';

    const scheduledSummarySpoken =
      matchingScheduled.length > 0
        ? `En viajes programados hay ${matchingScheduled.length} activo${matchingScheduled.length === 1 ? '' : 's'}${
            requestedWorkTarget ? ` hacia ${requestedWorkTarget.label}` : ''
          }: ${matchingScheduled
            .slice(0, 3)
            .map(
              (v) =>
                `${v.viajanteName} programó de ${v.origin} a ${v.destination}${
                  v.dayOfWeek || v.date || v.time
                    ? ` (${[v.dayOfWeek, v.date, v.time ? `${v.time} hs` : ''].filter(Boolean).join(' ')})`
                    : ''
                }${v.companyDestination ? `, laboral en ${v.companyDestination}` : ''}${
                  v.isSharedEnabled ? ', con Viaje Compartido activado' : ''
                }`
            )
            .join('; ')}.`
        : filterTerm
        ? `Tampoco hay viajes programados hacia ${requestedWorkTarget?.label || interpreted.destination} en este momento.`
        : 'Tampoco hay viajes programados activos en este momento.';

    const workTripsSpoken =
      matchingWorkTrips.length > 0
        ? `Sobre destinos laborales, detecto ${matchingWorkTrips.length} viaje${matchingWorkTrips.length === 1 ? '' : 's'}: ${matchingWorkTrips
            .slice(0, 3)
            .map(
              (wt) =>
                `${wt.userName} va hacia ${wt.company || wt.destination} desde ${wt.origin} (${wt.scheduleLabel})`
            )
            .join('; ')}.`
        : 'Actualmente no hay usuarios con destino laboral registrado en empresas o parques industriales.';

    const autosNote =
      autos > 0
        ? `Hay ${autos} Auto Taxi activo${autos === 1 ? '' : 's'} habilitado${autos === 1 ? '' : 's'} para Viaje Compartido (solo Auto, no Moto).`
        : 'En este instante no hay Auto Taxi activos en línea; apenas se active uno, los viajes compartidos quedan listos para publicarse.';

    const accessAndStepsSpoken =
      'Para acceder a los Viajes Compartidos y sumarte o publicar el tuyo: desde tu Perfil cambiá tu rol a Viajante (o decí viajante por voz) para ver los pedidos publicados y agendar viajes en segundo plano; o entrá a Taxis y Motos como Pasajero. Paso 1 como Pasajero: completá Origen, Destino, elegí Auto Taxi, activá Viaje Compartido y si vas a trabajar marcá Viajes Laborales con tu empresa de destino; completá nombre, DNI privado, WhatsApp, aceptá Política y Descargo y enviá el pedido. Paso 2 como Viajante: podés unirte a un viaje compartido publicado o abrir Agendar Viaje Programado, cargar fecha, hora, origen, destino, activar el switch Viaje Compartido y opcionalmente Viajes Laborales (por ejemplo Tenaris Siderca, Axion Energy, Toyota o Parque Industrial), y tocar Guardar Viaje Programado. Paso 3 por seguridad: al coincidir por destino GPS o empresa recibís aviso, al aceptar un chofer verificado se genera un Código de Viaje único y al abordar ambos tocan SUBIR AL VEHICULO.';

    const conciseStepsSpoken =
      'Para acceder, cambiá tu rol a Viajante desde Perfil (o decí viajante) para ver compartidos y agendar viajes programados, o entrá a Taxis y Motos como Pasajero, elegí Auto Taxi, activá Viaje Compartido y opcionalmente Viajes Laborales con tu empresa de destino, aceptá Política y Descargo y enviá. Si querés el paso a paso completo con el código de viaje y seguridad, pedímelo.';

    const spokenReply = `${nameVocative}${publishedSummarySpoken} ${scheduledSummarySpoken} ${workTripsSpoken} ${autosNote} ${
      interpreted.asksFormOrProcessDetail ? accessAndStepsSpoken : conciseStepsSpoken
    }${asksOpenAction ? ' Te abro la sección Viajante; decí volver para regresar conmigo.' : ''}${
      !asksOpenAction ? optionalReminder : ''
    }`.trim();

    const displaySummary: string[] = [
      `Resumen en vivo: ${sh.openSharedRequestsCount} compartidos publicados · ${sh.activeViajantesCount} viajes programados · ${sh.workTripsCount} destinos laborales · ${autos} Auto Taxi activos`,
      ...(matchingOpenReqs.length > 0
        ? matchingOpenReqs.slice(0, 3).map(
            (r) =>
              `Publicado (${r.passengerName}): ${r.origin} → ${r.destination}${
                r.companyDestination ? ` · Laboral: ${r.companyDestination}` : ''
              }${r.date || r.time ? ` · ${[r.date, r.time].filter(Boolean).join(' ')}` : ''}`
          )
        : [
            filterTerm
              ? `Sin viajes compartidos publicados hacia ${requestedWorkTarget?.label || interpreted.destination}`
              : 'Sin viajes compartidos publicados en este momento',
          ]),
      ...(matchingScheduled.length > 0
        ? matchingScheduled.slice(0, 3).map(
            (v) =>
              `Programado (${v.viajanteName}): ${v.origin} → ${v.destination}${
                v.dayOfWeek || v.date || v.time
                  ? ` · ${[v.dayOfWeek, v.date, v.time ? `${v.time} hs` : ''].filter(Boolean).join(' ')}`
                  : ''
              }${v.companyDestination ? ` · Laboral: ${v.companyDestination}` : ''}${
                v.isSharedEnabled ? ' · Compartido ON' : ''
              }`
          )
        : [
            filterTerm
              ? `Sin viajes programados hacia ${requestedWorkTarget?.label || interpreted.destination}`
              : 'Sin viajes programados activos en este momento',
          ]),
      ...(matchingWorkTrips.length > 0
        ? matchingWorkTrips.slice(0, 3).map(
            (wt) =>
              `Destino laboral (${wt.userName}): ${wt.company || wt.destination} · desde ${wt.origin} (${wt.scheduleLabel})`
          )
        : ['Sin destinos laborales registrados en este momento']),
      'Cómo acceder: Perfil → rol "Viajante" (o decí "viajante") / "Taxis & Motos" como Pasajero.',
      'Pasos: 1) Origen, Destino y Auto Taxi → activar "Viaje Compartido" (y "Viajes Laborales" + empresa si vas a trabajar). 2) Completar datos (DNI privado), aceptar Política y Descargo y enviar o tocar "Guardar Viaje Programado". 3) Validar Código de Viaje y tocar "SUBIR AL VEHICULO".',
    ];

    return {
      spokenReply,
      displaySummary,
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: asksOpenAction ? 'open_viajante' : 'none',
      responsePriority: interpreted.asksFormOrProcessDetail ? 'standard' : 'instant_shortcut',
      matchedClusterId: 'cluster_viaje_compartido',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 12. Paradas y estaciones cercanas
  if (interpreted.intent === 'consultar_paradas') {
    const stop = context.nearestStop;
    const st = s.location.nearestTrainStation;
    const lineLabel =
      interpreted.line && interpreted.line !== 'mitre' ? ` para la línea ${interpreted.line.toUpperCase()}` : '';
    const spokenReply = stop
      ? `${nameVocative}tu parada más cercana${lineLabel} del corredor ${s.location.corridorTitle} es ${stop.name}, a ${stop.distMeters} metros (${stop.walkMin} min a pie). La estación del Tren Mitre más próxima es ${st.name}, a ${st.distKm} km.${secondaryAddon}`
      : `${nameVocative}tu estación del Tren Mitre más cercana es ${st.name}, a ${st.distKm} km.${secondaryAddon}`;

    return {
      spokenReply,
      displaySummary: [
        stop ? `Parada cercana: ${stop.name} (${stop.distMeters} m · ~${stop.walkMin} min a pie)` : 'Parada GPS pendiente',
        `Estación Tren Mitre cercana: ${st.name} (${st.distKm} km)`,
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      responsePriority: 'instant_shortcut',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 13. Tránsito, eventos activos, noticias externas segmentadas y chat comunitario
  if (interpreted.intent === 'consultar_transito_eventos') {
    // 13a. Resumen específico de un diario (Campana/360Noticia, Zárate/La Voz de Zárate, Escobar/El Día de Escobar, Luján/Diario de Luján, Infobae) o de todos los medios
    if (interpreted.requestedNewsSource) {
      const summaryResult = buildNewspaperSummaryReply(
        interpreted.requestedNewsSource,
        s.allExternalTrafficNews || [],
        nameVocative,
        s.externalNewsHeadlines
      );
      return {
        spokenReply: `${summaryResult.spokenReply}${secondaryAddon}`.trim(),
        displaySummary: summaryResult.displaySummary,
        workflowMode: 'general',
        matchedProviderIds: [],
        matchedComercioIds: [],
        uiAction: 'none',
        responsePriority: 'instant_shortcut',
        updatedAtLabel,
        updatedMemory: nextMemory,
      };
    }

    const requestedCorridor =
      interpreted.line && interpreted.line !== 'mitre'
        ? s.allCorridorCatalog.find((c) => c.lineNumber === interpreted.line)
        : null;
    const localityMatchedCorridor =
      !requestedCorridor && interpreted.mentionedLocalities.length > 0
        ? interpreted.mentionedLocalities.some((loc) => normalizeUppaText(loc).includes('lujan'))
          ? s.allCorridorCatalog.find((c) => c.corridorId === 'zarate-lujan') || null
          : interpreted.mentionedLocalities.some((loc) => normalizeUppaText(loc).includes('escobar'))
          ? s.allCorridorCatalog.find((c) => c.corridorId === 'zarate-escobar') || null
          : interpreted.mentionedLocalities.some((loc) => normalizeUppaText(loc).includes('lima'))
          ? s.allCorridorCatalog.find((c) => c.corridorId === 'lima-zarate') || null
          : interpreted.mentionedLocalities.some((loc) => normalizeUppaText(loc).includes('campana'))
          ? s.allCorridorCatalog.find((c) => c.corridorId === 'zarate-campana') || null
          : null
        : null;
    const effectiveCorridor = requestedCorridor || localityMatchedCorridor;
    const incidents = effectiveCorridor
      ? effectiveCorridor.recentIncidents
      : s.corridorStatus.incidentEvents;
    const chatMsgs = effectiveCorridor
      ? effectiveCorridor.trafficIncidentChats
      : s.corridorStatus.trafficIncidentChats;
    const sentiment = effectiveCorridor
      ? effectiveCorridor.sentimentSummary
      : s.corridorStatus.sentimentSummary;
    const externalNews = effectiveCorridor
      ? filterTrafficAlertsForCorridor(s.allExternalTrafficNews, effectiveCorridor.corridorId)
      : s.corridorStatus.externalTrafficNews;
    const scopeLabel = effectiveCorridor ? effectiveCorridor.title : s.location.corridorTitle;
    const latestIncidentChats = [...chatMsgs].reverse().slice(0, 2);
    const prioritizedMsg = latestIncidentChats[0] || null;
    const explicitlyWantsChat = hasAnyKeyword(norm, ['chat', 'comunidad', 'abrir chat']);

    const sentimentText =
      sentiment.hasRealData ||
      sentiment.evaluatedIncidentMessages > 0 ||
      sentiment.activeIncidentEvents > 0
        ? `El sentimiento de tránsito de ${scopeLabel} sobre retrasos, accidentes y demoras es ${sentiment.statusShortLabel.toLowerCase()}${
            sentiment.score !== null ? ` (${sentiment.score}/100` : ' ('
          }${sentiment.evaluatedIncidentMessages} msj. viales analizados${
            sentiment.estimatedDelayMinutes !== null && sentiment.estimatedDelayMinutes > 0
              ? `, demora ~${sentiment.estimatedDelayMinutes} min`
              : ''
          }).`
        : `No hay mensajes recientes de retrasos, accidentes ni problemas de tránsito para calcular el sentimiento de ${scopeLabel}.`;

    const globalAlerts = s.globalAlerts || [];
    const globalNote =
      globalAlerts.length > 0
        ? ` Alerta global para todas las líneas y Tren Mitre: ${globalAlerts
            .slice(0, 2)
            .map((e) => `${e.title}${e.street ? ` (${e.street})` : ''}`)
            .join('; ')}.`
        : '';

    const asksPoliceCheckpoint = hasAnyKeyword(norm, [
      'reten',
      'retenes',
      'operativo',
      'policia',
      'policial',
      'gendarmeria',
      'cana',
      'alcoholemia',
      'control',
      'controles',
    ]);
    const policeControls = incidents.filter((e) => e.type === 'control');
    const otherIncidents = incidents.filter((e) => e.type !== 'control');

    const incText = asksPoliceCheckpoint
      ? policeControls.length > 0
        ? `Hay ${policeControls.length} control o retén policial reportado en ${scopeLabel}: ${policeControls
            .slice(0, 2)
            .map((e) => `${e.title}${e.street ? ` en ${e.street}` : ''} (hace ${e.minutesAgo} min)`)
            .join(', ')}.`
        : `No hay retenes ni controles policiales reportados ahora en ${scopeLabel}.`
      : incidents.length > 0
      ? `Alertas activas en ${scopeLabel}: ${incidents
          .slice(0, 2)
          .map((e) => `${e.title}${e.street ? ` en ${e.street}` : ''} (hace ${e.minutesAgo} min)`)
          .join(', ')}.`
      : `Sin cortes, retenes ni accidentes reportados en ${scopeLabel}.`;

    const newsText =
      externalNews.length > 0
        ? ` Prensa: ${externalNews
            .slice(0, 2)
            .map((n) => `${n.sourceLabel}: ${n.headline.trim().replace(/[.!?]+$/, '')}`)
            .join('; ')}.`
        : '';
    const chatText = prioritizedMsg
      ? ` Chat ${scopeLabel} (${prioritizedMsg.author}): "${prioritizedMsg.text}".`
      : '';

    const formattedIncText = nameVocative
      ? incText.charAt(0).toLowerCase() + incText.slice(1)
      : incText;
    const otherWord = otherIncidents.length === 1 ? 'evento' : 'eventos';
    const conciseReply = asksPoliceCheckpoint
      ? `${nameVocative}${formattedIncText}${globalNote}${otherIncidents.length > 0 ? ` Además hay ${otherIncidents.length} ${otherWord} más en la línea.` : ''}`.trim()
      : `${nameVocative}en ${scopeLabel}, Rotonda McDonald's está ${s.corridorStatus.rotondaStage.toLowerCase()}. ${incText}${globalNote}${newsText}${chatText}${secondaryAddon}`.trim();

    return {
      spokenReply: conciseReply,
      displaySummary: [
        ...(globalAlerts.length > 0
          ? [`ALERTA GLOBAL: ${globalAlerts.map((e) => e.title).join(' · ')}`]
          : []),
        `Rotonda McDonald's: ${s.corridorStatus.rotondaStage}`,
        `Sentimiento (${scopeLabel}): ${sentiment.statusShortLabel}${
          sentiment.score !== null ? ` (${sentiment.score}/100)` : ''
        }`,
        incidents.length > 0
          ? `Alertas mapa (${incidents.length}): ${incidents
              .slice(0, 2)
              .map((e) => `${e.title} · hace ${e.minutesAgo} min`)
              .join(' | ')}`
          : `Sin cortes, retenes ni incidentes en ${scopeLabel}`,
        ...(latestIncidentChats.length > 0
          ? latestIncidentChats.map(
              (m) => `Chat ${scopeLabel} (${m.author}): "${m.text}"`
            )
          : []),
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: explicitlyWantsChat ? 'open_chat' : 'none',
      responsePriority: 'instant_shortcut',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 13b. Navegación por voz al Mapa principal ("mapa") o a secciones específicas
  if (interpreted.intent === 'ir_al_mapa') {
    return {
      spokenReply: 'Listo, vamos al mapa.',
      displaySummary: ['Volviendo al mapa principal'],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'open_map',
      responsePriority: 'instant_shortcut',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  if (interpreted.intent === 'navegar_seccion' && interpreted.navigationTarget) {
    const target = interpreted.navigationTarget;
    const navMap: Record<
      'map' | 'taxis' | 'sos' | 'viajante' | 'chat' | 'ticket' | 'publicidad',
      {
        action: UppaAssistantResponse['uiAction'];
        label: string;
        spoken: string;
      }
    > = {
      map: {
        action: 'open_map',
        label: 'Mapa principal',
        spoken: 'Listo, vamos al mapa.',
      },
      taxis: { action: 'open_taxis', label: 'Taxis & Motos', spoken: 'Listo, te llevo a Taxis y Motos.' },
      sos: {
        action: 'open_sos',
        label: 'SOS de emergencia',
        spoken: 'Alerta SOS activada. Abriendo WhatsApp y teléfono de emergencia.',
      },
      viajante: { action: 'open_viajante', label: 'Sección Viajante', spoken: 'Listo, te llevo a Viajante.' },
      chat: { action: 'open_chat', label: 'Chat comunitario', spoken: 'Listo, te llevo al chat.' },
      ticket: { action: 'open_ticket', label: 'Ticket de consulta', spoken: 'Listo, abro la sección Ticket.' },
      publicidad: { action: 'open_publicidad', label: 'Publicidad destacada', spoken: 'Listo, habilito Publicidad en el mapa.' },
    };
    const chosen = navMap[target];
    return {
      spokenReply: chosen.spoken,
      displaySummary: [`Navegando a ${chosen.label}`],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: chosen.action,
      responsePriority: 'instant_shortcut',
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
        spokenReply: `${nameVocative}para emergencias tenés el botón rojo SOS en la barra superior del mapa para enviar alerta inmediata por WhatsApp. El centro médico más cercano a tu ubicación es ${hosp ? `${hosp.name} en ${hosp.address}, a ${hosp.distKm} kilómetros` : 'el hospital zonal de tu localidad'}.${optionalReminder}`.trim(),
        displaySummary: [
          'Botón rojo SOS disponible en la barra superior para alertas inmediatas.',
          hosp ? `Guardia cercana: ${hosp.name} (${hosp.address} · ${hosp.distKm} km)` : 'Guardia local disponible en Mapa.',
        ],
        workflowMode: 'general',
        matchedProviderIds: [],
        matchedComercioIds: [],
        uiAction: 'none',
        responsePriority: 'instant_shortcut',
        updatedAtLabel,
        updatedMemory: nextMemory,
      };
    }

    const isThankYou = hasAnyKeyword(norm, ['gracias', 'muchas gracias', 'genial', 'perfecto']);
    if (isThankYou) {
      return {
        spokenReply: `¡De nada${nameComma}! Tocá el micrófono cuando necesites.${optionalReminder}`.trim(),
        displaySummary: ['UPPA listo para escuchar'],
        workflowMode: 'general',
        matchedProviderIds: [],
        matchedComercioIds: [],
        uiAction: 'none',
        responsePriority: 'instant_shortcut',
        updatedAtLabel,
        updatedMemory: nextMemory,
      };
    }

    const isQuickCue =
      hasAnyKeyword(norm, [
        'hola',
        'buenas',
        'que tal',
        'como estas',
        'todo bien',
        'como andas',
        'ey',
        'oye',
        'uppa',
        'para',
        'espera',
        'disculpa',
        'escuchame',
        'che',
        'si',
        'decime',
        'buen dia',
        'buenos dias',
        'buenas tardes',
        'buenas noches',
      ]) &&
      !hasAnyKeyword(norm, ['que haces', 'que podes hacer', 'que puedes hacer', 'como funciona', 'ayuda']);
    if (isQuickCue) {
      return {
        spokenReply: `¡Todo bien${nameComma}! Tocá el micrófono cuando quieras y te ayudo.`,
        displaySummary: ['UPPA listo para asistirte'],
        workflowMode: 'general',
        matchedProviderIds: [],
        matchedComercioIds: [],
        uiAction: 'none',
        responsePriority: 'instant_shortcut',
        updatedAtLabel,
        updatedMemory: nextMemory,
      };
    }

    return {
      spokenReply: isViajanteContext
        ? `${nameVocative}soy UPPA. Preguntame por Viaje Compartido, colectivos, Tren Mitre, eventos, clima, usuarios conectados o cómo completar cualquier formulario.`
        : `${nameVocative}soy UPPA. Preguntame por colectivos, Tren Mitre, motos o autos disponibles, retenes o eventos, clima, usuarios conectados o cómo completar cualquier formulario.`,
      displaySummary: [
        'Colectivos, Tren Mitre, clima y alertas globales / por zona',
        'Motos, autos, delivery, fletes, comercios y usuarios conectados',
        'Guías paso a paso: Prestar Servicio, Auspiciar, Ticket, Eventos y SOS',
      ],
      workflowMode: 'general',
      matchedProviderIds: [],
      matchedComercioIds: [],
      uiAction: 'none',
      responsePriority: 'instant_shortcut',
      updatedAtLabel,
      updatedMemory: nextMemory,
    };
  }

  // 15. Respuesta amable y breve cuando no coincide con un comando específico
  return {
    spokenReply: `${nameVocative}no estoy seguro de cómo ayudarte con eso todavía, pero decime si buscás colectivos, Tren Mitre, motos o autos, retenes o eventos, clima, comercios o cómo armar un formulario en UPPA.`.replace(/\s+/g, ' ').trim(),
    displaySummary: [
      'Preguntame por colectivos, Tren Mitre, motos/autos, eventos, clima o formularios.',
    ],
    workflowMode: 'general',
    matchedProviderIds: [],
    matchedComercioIds: [],
    uiAction: 'none',
    responsePriority: 'instant_shortcut',
    updatedAtLabel,
    updatedMemory: nextMemory,
  };
}
