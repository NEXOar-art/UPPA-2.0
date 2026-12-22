import { TransitRoute, MapEvent, TaxiListing, PaymentProof, ChatMessage, AdListing, LiveBus, User } from '../types';
import cvAtsBadgeImg from '../assets/images/cv_ats_badge_1794631754333.jpg';
import {
  LINEA_228_STOPS,
  LINEA_228_COORDINATES,
  VIGALONDO_MCDONALDS_STOPS,
  VIGALONDO_MCDONALDS_COORDINATES,
  CAMPANA_CENTRO_ZARATE_STOPS,
  CAMPANA_CENTRO_ZARATE_COORDINATES,
} from './linea228Stops';
import {
  ZARATE_LUJAN_ROUTE_ID,
  ZARATE_LUJAN_ROUTE_COLOR,
  ZARATE_LUJAN_STOPS,
  ZARATE_LUJAN_COORDINATES,
} from './zarateLujanRoute';
import {
  ZARATE_ESCOBAR_ROUTE_ID,
  ZARATE_ESCOBAR_ROUTE_COLOR,
  ZARATE_ESCOBAR_STOPS,
  ZARATE_ESCOBAR_COORDINATES,
} from './zarateEscobarRoute';
import {
  LINEA_194_ROUTE_ID,
  LINEA_194_ROUTE_COLOR,
  LINEA_194_STOPS,
  LINEA_194_COORDINATES,
} from './linea194Route';
import {
  LINEA_204_ROUTE_ID,
  LINEA_204_ROUTE_COLOR,
  LINEA_204_STOPS,
  LINEA_204_COORDINATES,
} from './linea204Route';
import {
  LIMA_ZARATE_ROUTE_ID,
  LIMA_ZARATE_ROUTE_COLOR,
  LIMA_ZARATE_STOPS,
  LIMA_ZARATE_COORDINATES,
} from './limaZarateRoute';

export const INITIAL_USER: User = {
  id: 'usr-comunidad',
  name: '',
  email: '',
  role: 'passenger',
  barrio: '',
  phone: '',
  avatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=vecino&backgroundColor=12141c',
};

export const MOCK_ROUTES: TransitRoute[] = [
  {
    id: 'route-campana-centro-zarate',
    name: 'Campana Centro ↔ Zárate Centro',
    shortName: 'Centro Campana ↔ Zárate',
    code: 'CC-ZAR',
    description: 'Recorrido troncal directo que une el Centro de Campana (Plaza Eduardo Costa / Estación) con Zárate Centro y Terminal por Autovía RP 6.',
    color: '#06b6d4', // Cyan electric
    status: 'normal',
    frequencyMinutes: 10,
    currentDelayMinutes: 0,
    lastUpdated: 'En vivo',
    coordinates: CAMPANA_CENTRO_ZARATE_COORDINATES,
    stops: CAMPANA_CENTRO_ZARATE_STOPS,
  },
  {
    id: 'route-vigalondo-mcdonalds',
    name: 'Linea 228 (Justo Vigalondo ↔ McDonald\'s)',
    shortName: 'Vigalondo ↔ McDonald\'s',
    code: '228-MCD',
    description: 'Corredor habilitado directo: Justo Vigalondo (B° Malvinas) pasando por Las Campanas, Ariel del Plata hasta McDonald\'s Panamericana (Colectora Sur / Av. 6 de Julio).',
    color: '#f59e0b', // Amber electric
    status: 'normal',
    frequencyMinutes: 12,
    currentDelayMinutes: 0,
    lastUpdated: 'En vivo',
    coordinates: VIGALONDO_MCDONALDS_COORDINATES,
    stops: VIGALONDO_MCDONALDS_STOPS,
  },
  {
    id: 'route-zarate-malvinas',
    name: 'Linea 228(Malvinas-Zarate)',
    shortName: 'Linea 228(Malvinas-Zarate)',
    code: '228',
    description: 'Recorrido oficial completo desde Barrio Malvinas pasando por Las Campanas, Ariel del Plata, Colectora Panamericana, Casco Céntrico y RP 6 hasta Zárate Centro.',
    color: '#06b6d4', // Cyan electric
    status: 'delayed',
    frequencyMinutes: 15,
    currentDelayMinutes: 8,
    lastUpdated: 'En vivo',
    coordinates: LINEA_228_COORDINATES,
    stops: LINEA_228_STOPS,
  },
  {
    id: ZARATE_LUJAN_ROUTE_ID,
    name: 'Corredor Zárate ↔ Luján (RP 6)',
    shortName: 'Zárate ↔ Luján (RP 6)',
    code: 'Z-L',
    description: 'Recorrido regional directo por Ruta Provincial 6 uniendo Zárate Terminal, Campana Las Acacias, Los Pioneros, Cardales, Open Door y Luján.',
    color: ZARATE_LUJAN_ROUTE_COLOR,
    status: 'normal',
    frequencyMinutes: 30,
    currentDelayMinutes: 0,
    lastUpdated: 'En vivo',
    coordinates: ZARATE_LUJAN_COORDINATES,
    stops: ZARATE_LUJAN_STOPS,
  },
  {
    id: ZARATE_ESCOBAR_ROUTE_ID,
    name: 'Corredor Zárate ↔ Escobar (Panamericana)',
    shortName: 'Zárate ↔ Escobar',
    code: 'Z-E',
    description: 'Recorrido regional uniendo Terminal Zárate, Campana centro, Colectora Sur y Terminal de Escobar.',
    color: ZARATE_ESCOBAR_ROUTE_COLOR,
    status: 'normal',
    frequencyMinutes: 25,
    currentDelayMinutes: 0,
    lastUpdated: 'En vivo',
    coordinates: ZARATE_ESCOBAR_COORDINATES,
    stops: ZARATE_ESCOBAR_STOPS,
  },
  {
    id: LINEA_194_ROUTE_ID,
    name: 'Línea 194 · Zárate ↔ Once (Panamericana)',
    shortName: 'Línea 194 · Zárate ↔ Once',
    code: '194',
    description: 'Recorrido expreso y común Línea 194 uniendo Terminal Zárate, Campana, Carmela, Belén de Escobar y Terminal Once (CABA).',
    color: LINEA_194_ROUTE_COLOR,
    status: 'normal',
    frequencyMinutes: 20,
    currentDelayMinutes: 0,
    lastUpdated: 'En vivo',
    coordinates: LINEA_194_COORDINATES,
    stops: LINEA_194_STOPS,
  },
  {
    id: LINEA_204_ROUTE_ID,
    name: 'Línea 204 · Terminal Zárate ↔ Terminal Escobar',
    shortName: 'Línea 204 · Zárate ↔ Escobar',
    code: '204',
    description: 'Recorrido Línea 204 uniendo Terminal de Zárate, RP 6, Campana centro, 6 de Julio, Colectora Sur/Oeste, Sofitel y Terminal Escobar.',
    color: LINEA_204_ROUTE_COLOR,
    status: 'normal',
    frequencyMinutes: 22,
    currentDelayMinutes: 0,
    lastUpdated: 'En vivo',
    coordinates: LINEA_204_COORDINATES,
    stops: LINEA_204_STOPS,
  },
  {
    id: LIMA_ZARATE_ROUTE_ID,
    name: 'Corredor Lima ↔ Zárate (Colectora / Antártida Arg.)',
    shortName: 'Lima ↔ Zárate',
    code: 'L-Z',
    description: 'Recorrido completo desde Estación Lima por Calle 8/13/18/20/7, Rotonda Lima, Colectora Norte, Parque Industrial, Av. Antártida Argentina y Terminal de Transferencia Zárate.',
    color: LIMA_ZARATE_ROUTE_COLOR,
    status: 'normal',
    frequencyMinutes: 20,
    currentDelayMinutes: 0,
    lastUpdated: 'En vivo',
    coordinates: LIMA_ZARATE_COORDINATES,
    stops: LIMA_ZARATE_STOPS,
  },
  {
    id: 'route-colectora-interurbano',
    name: 'Zarate-Campana Colectora',
    shortName: 'Zarate-Campana Colectora',
    code: 'L-228C',
    description: 'Servicio directo por Colectora Sur y Norte con paradas estratégicas en fábricas, parques industriales y accesos rápidos.',
    color: '#3b82f6', // Tesla Electric Blue
    status: 'normal',
    frequencyMinutes: 20,
    currentDelayMinutes: 4,
    lastUpdated: 'Hace 4 min',
    coordinates: [
      [-34.095650, -59.038650], // Terminal Zárate (Centro de Transferencia)
      [-34.118395, -59.019539], // Av. Lavalle y Perito Moreno (FONAVI)
      [-34.115650, -59.013400], // Rotonda Acceso RN 9 / Colectora
      [-34.145626, -59.003746], // Paraje El Tatú / Fernando Ochoa
      [-34.152605, -58.997094], // Parque Industrial Campana / RP 6 y Bidegain
      [-34.184349, -58.948380], // Tenaris Siderca (Colectora Norte & Necochea)
      [-34.163200, -58.958950], // Plaza Eduardo Costa (Palacio Municipal Campana)
      [-34.185935, -58.946814], // Colectora Norte y Dr. Salk
      [-34.191145, -58.944410], // McDonald's y Colectora Sur
      [-34.192982, -58.943026], // Colectora Sur y Viale
      [-34.193448, -58.942756], // Colectora Sur y Secundaria 3
      [-34.200217, -58.940283], // Colectora Sur y Grassi
    ],
    stops: [
      { id: 'st-col-1', name: 'Terminal Zárate (Andén Colectora)', lat: -34.095650, lng: -59.038650, sequence: 1 },
      { id: 'st-col-2', name: 'Av. Lavalle y Perito Moreno', lat: -34.118395, lng: -59.019539, sequence: 2 },
      { id: 'st-col-3', name: 'Rotonda Acceso RN 9 / Colectora', lat: -34.115650, lng: -59.013400, sequence: 3 },
      { id: 'st-col-4', name: 'Ruta 6 y Fernando Ochoa', lat: -34.145626, lng: -59.003746, sequence: 4 },
      { id: 'st-col-5', name: 'Ruta 6 y Bidegain', lat: -34.152605, lng: -58.997094, sequence: 5 },
      { id: 'st-col-6', name: 'Colectora Norte y Necochea', lat: -34.184349, lng: -58.948380, sequence: 6 },
      { id: 'st-col-7', name: 'Plaza Eduardo Costa (Campana)', lat: -34.163200, lng: -58.958950, sequence: 7 },
      { id: 'st-col-8', name: "McDonald's y Colectora Sur", lat: -34.191145, lng: -58.944410, sequence: 8 },
      { id: 'st-col-9', name: 'Colectora Sur y Viale', lat: -34.192982, lng: -58.943026, sequence: 9 },
      { id: 'st-col-10', name: 'Escuela Secundaria N° 3 (Colectora)', lat: -34.193448, lng: -58.942756, sequence: 10 },
      { id: 'st-col-11', name: 'Colectora Sur y Grassi', lat: -34.200217, lng: -58.940283, sequence: 11 },
    ],
  },
  {
    id: 'route-ariel-plata',
    name: 'Bº Ariel del Plata-Zarate',
    shortName: 'Bº Ariel del Plata-Zarate',
    code: 'L-204A',
    description: 'Conexión integral para vecinos de Barrio Ariel del Plata y Las Campanas con el centro de Campana y Zárate.',
    color: '#10b981', // Emerald Electric
    status: 'normal',
    frequencyMinutes: 25,
    currentDelayMinutes: 3,
    lastUpdated: 'Hace 2 min',
    coordinates: [
      [-34.095650, -59.038650], // Terminal Zárate
      [-34.123396, -59.016664], // Ruta 6 y Ruta 12
      [-34.163534, -58.957937], // Belgrano y Mitre
      [-34.191145, -58.944410], // McDonald's y Colectora Sur
      [-34.200625, -58.937410], // Escuela Técnica Roberto Rocca
      [-34.204011, -58.935267], // Galería Ariel del Plata
      [-34.202119, -58.936479], // Escuela Ariel del Plata
      [-34.205930, -58.939113], // Sociedad de Fomento Ariel del Plata
      [-34.207054, -58.939631], // Casaux y Goujon
      [-34.208539, -58.939095], // Casaux y Chapuis (Las Campanas)
    ],
    stops: [
      { id: 'st-ap-1', name: 'Terminal Zárate (Andén Principal)', lat: -34.095650, lng: -59.038650, sequence: 1 },
      { id: 'st-ap-2', name: 'Ruta 6 y Ruta 12', lat: -34.123396, lng: -59.016664, sequence: 2 },
      { id: 'st-ap-3', name: 'Belgrano y Mitre', lat: -34.163534, lng: -58.957937, sequence: 3 },
      { id: 'st-ap-4', name: "McDonald's y Colectora Sur", lat: -34.191145, lng: -58.944410, sequence: 4 },
      { id: 'st-ap-5', name: 'Escuela Técnica Roberto Rocca', lat: -34.200625, lng: -58.937410, sequence: 5 },
      { id: 'st-ap-6', name: 'Galería Ariel del Plata', lat: -34.204011, lng: -58.935267, sequence: 6 },
      { id: 'st-ap-7', name: 'Escuela Ariel del Plata (Calle Aguer)', lat: -34.202119, lng: -58.936479, sequence: 7 },
      { id: 'st-ap-8', name: 'Sociedad de Fomento Ariel del Plata', lat: -34.205930, lng: -58.939113, sequence: 8 },
      { id: 'st-ap-9', name: 'Casaux y Goujon', lat: -34.207054, lng: -58.939631, sequence: 9 },
      { id: 'st-ap-10', name: 'Casaux y Chapuis (Las Campanas / B° Malvinas)', lat: -34.208539, lng: -58.939095, sequence: 10 },
    ],
  },
  {
    id: 'route-local-zarate',
    name: 'Zarate-Local',
    shortName: 'Zarate-Local',
    code: 'L-LOC',
    description: 'Circuito urbano dentro de Zárate pasando por Costanera, Centro Comercial, Hospital y Villa Angus.',
    color: '#f59e0b', // Amber Neon
    status: 'normal',
    frequencyMinutes: 15,
    currentDelayMinutes: 2,
    lastUpdated: 'Hace 1 min',
    coordinates: [
      [-34.0920, -59.0190], // Costanera Zárate
      [-34.101650, -59.032180], // Plaza Mitre
      [-34.095650, -59.038650], // Terminal Zárate
      [-34.108050, -59.023380], // Hospital Virgen del Carmen (Pellegrini & Lavalle)
      [-34.1160, -59.0290], // Villa Fox
    ],
    stops: [
      { id: 'st-40', name: 'Costanera Eduardo Buscaglia', lat: -34.0920, lng: -59.0190, sequence: 1 },
      { id: 'st-41', name: 'Plaza Mitre (Zárate)', lat: -34.101650, lng: -59.032180, sequence: 2 },
      { id: 'st-42', name: 'Terminal de Zárate (Centro Transferencia)', lat: -34.095650, lng: -59.038650, sequence: 3 },
      { id: 'st-43', name: 'Hospital Virgen del Carmen (Lavalle & Pellegrini)', lat: -34.108050, lng: -59.023380, sequence: 4 },
      { id: 'st-44', name: 'Villa Fox (Plaza)', lat: -34.1160, lng: -59.0290, sequence: 5 },
    ],
  },
];

export const MOCK_EVENTS: MapEvent[] = [];

export const MOCK_LIVE_BUSES: LiveBus[] = [
  {
    id: 'bus-38',
    routeId: 'route-zarate-malvinas',
    internalNumber: 'Int. 38',
    lat: -34.1350,
    lng: -58.9890,
    heading: 135,
    nextStopName: 'Tenaris / Límite Zárate',
    etaMinutes: 6,
    occupancy: 'media',
    speedKmH: 42,
  },
  {
    id: 'bus-mcd-01',
    routeId: 'route-vigalondo-mcdonalds',
    internalNumber: 'Int. 22',
    lat: -34.1974,
    lng: -58.9424,
    heading: 45,
    nextStopName: "McDonald's Campana / Colectora",
    etaMinutes: 3,
    occupancy: 'media',
    speedKmH: 38,
  },
  {
    id: 'bus-15',
    routeId: 'route-zarate-malvinas',
    internalNumber: 'Int. 15',
    lat: -34.2040,
    lng: -58.9385,
    heading: 195,
    nextStopName: 'Barrio Malvinas (Justo Vigalondo)',
    etaMinutes: 4,
    occupancy: 'alta',
    speedKmH: 34,
  },
  {
    id: 'bus-09',
    routeId: 'route-colectora-interurbano',
    internalNumber: 'Int. 09',
    lat: -34.1290,
    lng: -58.9980,
    heading: 315,
    nextStopName: 'Terminal Zárate',
    etaMinutes: 9,
    occupancy: 'baja',
    speedKmH: 48,
  },
];

const now = Date.now();
const hour = 3600 * 1000;

// Prestadores de Servicio Habilitados 100% Reales (Sin prestadores simulados)
export const MOCK_TAXI_LISTINGS: TaxiListing[] = [];


export const MOCK_PAYMENTS: PaymentProof[] = [
  {
    id: 'pay-1',
    userId: 'usr-d5',
    userName: 'Carlos Tevez (Remís)',
    whatsapp: '5493487590011',
    vehicleType: 'auto',
    vehicleModel: 'Renault Logan 2021',
    zone: 'Malvinas ↔ Campana',
    amount: 36000,
    hours: 12,
    proofUrl: 'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?auto=format&fit=crop&w=600&q=80',
    proofFileName: 'comprobante_transferencia_luciaveronicag.pdf',
    status: 'pending',
    createdAt: 'Hace 14 min',
    alias: 'luciaveronicag',
    adminNotes: 'Verificar acreditación en cuenta bancaria de Lucia Veronica Gimenez',
  },
  {
    id: 'pay-2',
    userId: 'usr-d1',
    userName: 'Juan Manuel Pérez',
    whatsapp: '5493487612233',
    vehicleType: 'auto',
    vehicleModel: 'Chevrolet Classic Blanco',
    zone: 'B° Malvinas ↔ Zárate Centro',
    amount: 36000,
    hours: 12,
    proofUrl: 'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?auto=format&fit=crop&w=600&q=80',
    proofFileName: 'recibo_banco_luciaveronicag.jpg',
    status: 'approved',
    createdAt: 'Hace 3 horas',
    approvedAt: 'Hace 2 horas y 55 min',
    alias: 'luciaveronicag',
  },
];

export const MOCK_CHAT_MESSAGES: ChatMessage[] = [];


export const MOCK_ADS: AdListing[] = [
  {
    id: 'ad-rotiseria-malvinas',
    businessName: 'Rotisería Malvinas',
    category: 'Gastronomía & Viandas',
    title: 'Empanadas, pizzas caseras, minutas y viandas calientes',
    description: 'Todo Casero: comidas caseras al paso y viandas familiares en Barrio Malvinas, Campana. Menú del día con entrega inmediata.',
    phone: '+54 9 3489 69-0058',
    linkUrl: 'https://rotiseria-malvinas.vercel.app',
    whatsappUrl: 'https://wa.me/5493489690058?text=Hola%20Rotiseria%20Malvinas,%20vengo%20desde%20la%20app%20UPPA',
    imageUrl: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=400&q=80',
    flyerUrl: '/assets/aistudio/FLYER_TODO_CASERO_364bf0a3.jpg',
    zone: 'Barrio Malvinas, Campana',
    discountBadge: '🍕 Promo Viandas',
    isActive: true,
  },
  {
    id: 'ad-nexo-art',
    businessName: 'Nexo Art',
    category: 'Diseño Web & Tiendas Online',
    title: 'DISEÑO WEB-SKILL-TIENDAS ONLINE',
    description: 'Diseño Web, Skill y Tiendas Online profesionales para comercios y emprendedores en Zárate y Campana.',
    phone: '+54 9 3489 68-6939',
    linkUrl: 'https://nexo-art.vercel.app',
    whatsappUrl: 'https://wa.me/5493489686939?text=Hola%20Nexo%20Art,%20vengo%20desde%20la%20app%20UPPA',
    imageUrl: 'https://images.unsplash.com/photo-1626785774573-4b799315345d?auto=format&fit=crop&w=400&q=80',
    flyerUrl: '/assets/aistudio/FLYER_NEXO_ART_147c1af9.png',
    zone: 'Zárate ↔ Campana',
    discountBadge: '🌐 Web & Tiendas',
    isActive: true,
  },
  {
    id: 'ad-cv-ats',
    businessName: 'CV-ATS',
    category: 'Empleo & Desarrollo Profesional',
    title: 'Hacemos tu CV y carta de presentación',
    description: 'Redacción profesional de currículum vitae optimizado para filtros ATS y carta de presentación personalizada.',
    phone: '+54 9 3489 68-6939',
    linkUrl: 'https://nexoar-art.github.io/CV-ATS/',
    whatsappUrl: 'https://wa.me/5493489686939?text=Hola%20CV-ATS,%20vengo%20desde%20la%20app%20UPPA',
    imageUrl: cvAtsBadgeImg,
    flyerUrl: '/assets/aistudio/FLYER_CV-ATS_ccc238bb.jpg',
    zone: 'Zárate ↔ Campana · Online',
    discountBadge: '📄 CV + Carta',
    isActive: true,
  },
  {
    id: 'ad-mercado-de-locales',
    businessName: 'Tienda Online Mercado de Locales',
    category: 'Tienda Online & Compras',
    title: 'Todo lo que buscás, en un solo lugar',
    description: 'Explorá nuestros productos, comprá de manera online y recibí tu compra donde estés. Hogar y Deco, Tecnología, Belleza y Cuidado y más categorías.',
    phone: '',
    linkUrl: 'https://mercado-de-locales.mishop.ar',
    imageUrl: '/assets/aistudio/MERCADO_FLYER_2b68040a.jpg',
    flyerUrl: '/assets/aistudio/MERCADO_FLYER_2b68040a.jpg',
    zone: 'Zárate ↔ Campana · Online',
    discountBadge: '🛒 Tienda Online',
    isActive: true,
  },
];
