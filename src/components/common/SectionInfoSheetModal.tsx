import React, { useEffect, useState } from 'react';
import {
  X,
  Info,
  Bus,
  Car,
  MessageSquare,
  MapPin,
  Navigation,
  Radio,
  Star,
  KeyRound,
  Bell,
  Clock,
  CheckCircle2,
  Ticket,
  Users,
  Calendar,
  ShieldCheck,
  MessageCircle,
  Sparkles,
  Sun,
  Moon,
} from 'lucide-react';

export type AppSectionId = 'map' | 'taxi' | 'chat';
export type InfoGuideTheme = 'dark' | 'light';

const INFO_GUIDE_THEME_STORAGE_KEY = 'uppa_info_guide_theme_v1';

function readStoredInfoGuideTheme(): InfoGuideTheme {
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved = window.localStorage.getItem(INFO_GUIDE_THEME_STORAGE_KEY);
    return saved === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

interface SectionInfoSheetModalProps {
  isOpen: boolean;
  initialSection: AppSectionId;
  isViajanteMode?: boolean;
  onClose: () => void;
}

type IconTone = 'yellow' | 'lime' | 'sky';

function getIconToneClass(tone: IconTone, isLight: boolean): string {
  if (isLight) {
    if (tone === 'lime') return 'text-emerald-700';
    if (tone === 'sky') return 'text-sky-700';
    return 'text-amber-700';
  }
  if (tone === 'lime') return 'text-[#B7F36B]';
  if (tone === 'sky') return 'text-sky-300';
  return 'text-[#FFF19A]';
}

interface FeatureItem {
  title: string;
  description: string;
  tone: IconTone;
  renderIcon: (className: string) => React.ReactNode;
}

interface SectionConfig {
  id: AppSectionId;
  label: string;
  subtitle: string;
  accentColor: string;
  headerTone: IconTone;
  renderHeaderIcon: (className: string) => React.ReactNode;
  conceptCard?: {
    badge: string;
    title: string;
    description: string;
  };
  features: FeatureItem[];
}

const VIAJANTE_SECTION: SectionConfig = {
  id: 'taxi',
  label: 'Viajante · Viaje Compartido',
  subtitle: 'Concepto de Viajante y Funcionalidad del Viaje Compartido',
  accentColor: '#38BDF8',
  headerTone: 'sky',
  renderHeaderIcon: (cls) => <Users className={`w-5 h-5 ${cls}`} />,
  conceptCard: {
    badge: '¿Qué significa "Viajante" en UPPA?',
    title: 'Concepto de Viajante en la aplicación',
    description:
      'En UPPA, el Viajante es el usuario de la comunidad que se suma a un Auto Taxi ya pedido con la opción "Viaje Compartido" por otro Pasajero (o agenda su traslado con anticipación para coincidir), con el objetivo de compartir un mismo recorrido o trayecto compatible y dividir el costo del viaje entre ambos, cuidando el bolsillo y aprovechando los asientos libres del vehículo.',
  },
  features: [
    {
      title: 'Viajes Compartidos Disponibles y Vinculación Directa',
      description:
        'En "Viajante · Viaje Compartido" ves únicamente pedidos reales de Auto Taxi publicados con Viaje Compartido activo (cuando hay autos habilitados). Podés revisar origen, destino, orden de recogida y vincularte para compartir el traslado y coordinar gastos por WhatsApp con el pasajero.',
      tone: 'lime',
      renderIcon: (cls) => <MessageCircle className={`w-4 h-4 ${cls}`} />,
    },
    {
      title: 'Agendar Viaje Programado en 2° Plano',
      description:
        'Desde "Agendar Viaje" cargás fecha, horario, zona de salida y destino con tus datos y DNI protegidos. Tu programación queda monitoreando en segundo plano para emparejarse automáticamente cuando aparezca un Pasajero con Viaje Compartido compatible.',
      tone: 'yellow',
      renderIcon: (cls) => <Calendar className={`w-4 h-4 ${cls}`} />,
    },
    {
      title: 'Testigo Inteligente y Alarma de Compatibilidad',
      description:
        'El sistema analiza rutas y horarios: la luz testigo se enciende en ámbar (con alarma sonora) apenas detecta un Viaje Compartido compatible para que puedas vincularte al instante, y pasa a verde cuando tu viaje ya quedó emparejado.',
      tone: 'sky',
      renderIcon: (cls) => <Sparkles className={`w-4 h-4 ${cls}`} />,
    },
    {
      title: 'Seguimiento en Vivo y Botón "SUBIR AL VEHICULO"',
      description:
        'Cuando un chofer habilitado acepta el traslado y valida el código del pasajero, seguís el progreso paso a paso en tu panel. Al abordar el auto, tocás "SUBIR AL VEHICULO" para completar la etapa Viaje Compartido y avanzar juntos hasta el destino.',
      tone: 'lime',
      renderIcon: (cls) => <Navigation className={`w-4 h-4 ${cls}`} />,
    },
    {
      title: 'DNI Privado y Políticas & Descargo',
      description:
        'Tu DNI permanece oculto para el público y solo se habilita a las partes al concretarse el viaje. Además tenés acceso rápido a "Políticas & Descargo" en la cabecera de la sección.',
      tone: 'yellow',
      renderIcon: (cls) => <ShieldCheck className={`w-4 h-4 ${cls}`} />,
    },
  ],
};

const BASE_SECTIONS: SectionConfig[] = [
  {
    id: 'map',
    label: 'Mapa en Vivo',
    subtitle: 'Corredor Zárate ↔ Campana · Tiempo Real',
    accentColor: '#FFF19A',
    headerTone: 'yellow',
    renderHeaderIcon: (cls) => <Bus className={`w-5 h-5 ${cls}`} />,
    features: [
      {
        title: 'Recorrido Línea 228 y Colectora',
        description:
          'Visualizá en tiempo real los recorridos completos entre Zárate y Campana / B° Malvinas, con paradas oficiales numeradas y estimación de llegada.',
        tone: 'yellow',
        renderIcon: (cls) => <MapPin className={`w-4 h-4 ${cls}`} />,
      },
      {
        title: 'Ubicación de Colectivos y Alertas Waze',
        description:
          'Reportá dónde está el colectivo ahora mismo o alertá sobre demoras, congestión, cortes, accidentes o controles para ayudar a otros vecinos.',
        tone: 'lime',
        renderIcon: (cls) => <Radio className={`w-4 h-4 ${cls}`} />,
      },
      {
        title: 'Botones Rápidos del Corredor',
        description:
          'Mostrá u ocultá paradas de colectivo, estaciones de servicio y escuelas sobre el mapa, o usá tu GPS en vivo para centrar tu ubicación.',
        tone: 'yellow',
        renderIcon: (cls) => <Navigation className={`w-4 h-4 ${cls}`} />,
      },
      {
        title: 'Panel Inferior, QR Compartir y Viaje Activo (4s)',
        description:
          'Accedé rápido a Pedir Transporte, Taxis & Motos, Chat, Ticket, compartir la app con el ícono QR (entre Ticket y Admin) o Admin. Al iniciar un pedido, tu tarjeta de progreso aparece 4 segundos para despejar el mapa.',
        tone: 'lime',
        renderIcon: (cls) => <Clock className={`w-4 h-4 ${cls}`} />,
      },
      {
        title: 'Avisos de Vehículos Disponibles',
        description:
          'Cuando un prestador finaliza su viaje y presiona DISPONIBLE, aparece un aviso breve de 5 segundos en el mapa para que los pasajeros puedan solicitarlo.',
        tone: 'yellow',
        renderIcon: (cls) => <Bell className={`w-4 h-4 ${cls}`} />,
      },
    ],
  },
  {
    id: 'taxi',
    label: 'Taxis & Motos',
    subtitle: 'Transporte Alternativo Colaborativo',
    accentColor: '#B7F36B',
    headerTone: 'lime',
    renderHeaderIcon: (cls) => <Car className={`w-5 h-5 ${cls}`} />,
    features: [
      {
        title: 'Disponibilidad de Servicios (Auto, Moto, Delivery & Flete)',
        description:
          'Tanto Pasajeros como Viajantes pueden cambiar entre Auto Taxi, Moto Taxi, Delivery y Flete desde la tarjeta "Disponibilidad de Servicios", recorrer las unidades activas y pedir Delivery o Flete directo por WhatsApp.',
        tone: 'lime',
        renderIcon: (cls) => <Car className={`w-4 h-4 ${cls}`} />,
      },
      {
        title: 'Solicitudes Solo para Choferes Disponibles',
        description:
          'Los prestadores habilitados en estado DISPONIBLE ven en Taxis & Motos las solicitudes de pasajeros con su destino para aceptar el traslado.',
        tone: 'lime',
        renderIcon: (cls) => <CheckCircle2 className={`w-4 h-4 ${cls}`} />,
      },
      {
        title: 'Código de Viaje para el Pasajero',
        description:
          'Emití un pedido con origen y destino (12 min de vigencia). Al ser aceptado, el pasajero recibe su Código de Viaje para verificar que aborda el móvil indicado.',
        tone: 'yellow',
        renderIcon: (cls) => <KeyRound className={`w-4 h-4 ${cls}`} />,
      },
      {
        title: 'Ficha con WhatsApp del Pasajero y GPS al Aceptar',
        description:
          'Cuando el prestador acepta la solicitud, aparece automáticamente la ficha del viaje con el WhatsApp del pasajero y el botón de GPS para trazar la ruta directa hasta su ubicación.',
        tone: 'lime',
        renderIcon: (cls) => <Navigation className={`w-4 h-4 ${cls}`} />,
      },
      {
        title: 'Calificación Exclusiva Post-Viaje',
        description:
          'Una vez finalizado el viaje, el pasajero puede calificar de 1 a 5 estrellas al prestador para el ranking de las últimas 3 horas.',
        tone: 'yellow',
        renderIcon: (cls) => <Star className={`w-4 h-4 ${cls}`} />,
      },
    ],
  },
  {
    id: 'chat',
    label: 'Chat Comunitario',
    subtitle: 'Comunicación Vecinal en Tiempo Real',
    accentColor: '#FFF19A',
    headerTone: 'yellow',
    renderHeaderIcon: (cls) => <MessageSquare className={`w-5 h-5 ${cls}`} />,
    features: [
      {
        title: 'Canales por Recorrido y Sentido',
        description:
          'Elegí entre Todos, Campana ➔ Zárate, Zárate ➔ Campana, Zárate ↔ Luján, Zárate ↔ Escobar o General & Avisos para dirigir tus comentarios según el recorrido que estás haciendo.',
        tone: 'yellow',
        renderIcon: (cls) => <MessageSquare className={`w-4 h-4 ${cls}`} />,
      },
      {
        title: 'Filtros por Rol y Buscador',
        description:
          'Filtrá mensajes por Pasajeros, Choferes o Colectivos y buscá rápidamente referencias a paradas o barrios.',
        tone: 'lime',
        renderIcon: (cls) => <Users className={`w-4 h-4 ${cls}`} />,
      },
      {
        title: 'Respuestas, Reacciones y Reportes',
        description:
          'Respondé mensajes citando al vecino, reaccioná en vivo o reportá contenido inapropiado para mantener ordenada la comunidad.',
        tone: 'yellow',
        renderIcon: (cls) => <Radio className={`w-4 h-4 ${cls}`} />,
      },
      {
        title: 'Tickets de Consulta y Soporte',
        description:
          'Desde la barra inferior podés abrir un Ticket de Consulta categorizado y enviarlo directamente a uppatransportecolaborativo@gmail.com.',
        tone: 'lime',
        renderIcon: (cls) => <Ticket className={`w-4 h-4 ${cls}`} />,
      },
    ],
  },
];

export const SectionInfoSheetModal: React.FC<SectionInfoSheetModalProps> = ({
  isOpen,
  initialSection,
  isViajanteMode = false,
  onClose,
}) => {
  const [selectedSection, setSelectedSection] = useState<AppSectionId>(initialSection);
  const [theme, setTheme] = useState<InfoGuideTheme>(() => readStoredInfoGuideTheme());

  useEffect(() => {
    if (isOpen) {
      setSelectedSection(initialSection);
      setTheme(readStoredInfoGuideTheme());
    }
  }, [isOpen, initialSection]);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next: InfoGuideTheme = prev === 'light' ? 'dark' : 'light';
      try {
        window.localStorage.setItem(INFO_GUIDE_THEME_STORAGE_KEY, next);
      } catch {
        // Ignorar errores de almacenamiento
      }
      return next;
    });
  };

  if (!isOpen) return null;

  const isLight = theme === 'light';
  const sections = BASE_SECTIONS.map((sec) =>
    sec.id === 'taxi' && isViajanteMode ? VIAJANTE_SECTION : sec
  );

  const activeConfig = sections.find((s) => s.id === selectedSection) || sections[0];
  const isViajanteActive = isViajanteMode && activeConfig.id === 'taxi';

  return (
    <div
      className={`fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 backdrop-blur-md animate-in fade-in duration-200 transition-colors ${
        isLight ? 'bg-slate-900/55' : 'bg-black/80'
      }`}
    >
      <div
        className={`w-full max-w-xl max-h-[88dvh] flex flex-col border-2 rounded-3xl overflow-hidden transition-colors duration-200 ${
          isLight
            ? 'bg-[#F8FAFC] border-slate-300 shadow-[0_18px_48px_rgba(15,23,42,0.32)] text-slate-900'
            : 'bg-[#202329] border-white/20 shadow-[0_14px_38px_rgba(0,0,0,0.75)] text-white'
        }`}
      >
        <div
          className={`h-1.5 w-full shrink-0 ${
            isViajanteActive
              ? isLight
                ? 'bg-gradient-to-r from-sky-500 via-emerald-500 to-sky-500'
                : 'bg-gradient-to-r from-sky-400 via-[#B7F36B] to-sky-400'
              : isLight
              ? 'bg-gradient-to-r from-amber-400 via-emerald-500 to-amber-400'
              : 'bg-gradient-to-r from-[#FFF19A] via-[#B7F36B] to-[#FFF19A]'
          }`}
        />

        {/* Modal Header */}
        <div
          className={`p-4 sm:p-5 border-b flex items-center justify-between gap-2.5 shrink-0 transition-colors duration-200 ${
            isLight ? 'bg-white border-slate-200' : 'bg-[#181B20] border-white/10'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl border-2 flex items-center justify-center shrink-0 transition-colors ${
                isViajanteActive
                  ? isLight
                    ? 'bg-sky-50 border-sky-400'
                    : 'bg-[#101114] border-sky-400/60'
                  : isLight
                  ? 'bg-amber-50 border-amber-400'
                  : 'bg-[#101114] border-[#FFF19A]/50'
              }`}
            >
              <Info
                className={`w-5 h-5 ${
                  isViajanteActive
                    ? isLight
                      ? 'text-sky-700'
                      : 'text-sky-300'
                    : isLight
                    ? 'text-amber-700'
                    : 'text-[#FFF19A]'
                }`}
              />
            </div>
            <div className="min-w-0">
              <h2
                className={`text-sm sm:text-base font-black font-display tracking-tight truncate ${
                  isLight ? 'text-slate-900' : 'text-white'
                }`}
              >
                {isViajanteActive
                  ? 'Guía de Viajante · Viaje Compartido'
                  : 'Guía de Funcionalidades · UPPA'}
              </h2>
              <p className={`text-[11px] truncate ${isLight ? 'text-slate-600' : 'text-[#9299A5]'}`}>
                {isViajanteActive
                  ? 'Concepto de Viajante y herramientas de la sección'
                  : 'Detalle completo de herramientas según cada sección'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Llave de cambio Modo Claro / Oscuro */}
            <button
              type="button"
              role="switch"
              aria-checked={isLight}
              onClick={toggleTheme}
              title={isLight ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro'}
              aria-label={isLight ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro'}
              className={`inline-flex items-center gap-1.5 pl-1.5 pr-1 py-1 rounded-full border transition-all cursor-pointer active:scale-95 ${
                isLight
                  ? 'bg-slate-100 border-slate-300 text-slate-800 hover:border-amber-500'
                  : 'bg-[#101114] border-white/20 text-[#FFF19A] hover:border-[#FFF19A]/70'
              }`}
            >
              <span className="text-[9.5px] font-black uppercase tracking-wider hidden sm:inline pl-1">
                {isLight ? 'Claro' : 'Oscuro'}
              </span>
              <span
                className={`relative w-11 h-6 rounded-full flex items-center px-0.5 transition-colors ${
                  isLight ? 'bg-amber-400/90' : 'bg-[#2B303A]'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center shadow-sm transform transition-transform duration-200 ${
                    isLight
                      ? 'translate-x-5 bg-white text-amber-600'
                      : 'translate-x-0 bg-[#FFF19A] text-[#101114]'
                  }`}
                >
                  {isLight ? <Sun className="w-3 h-3" /> : <Moon className="w-3 h-3" />}
                </span>
              </span>
            </button>

            <button
              type="button"
              onClick={onClose}
              title="Cerrar hoja informativa"
              aria-label="Cerrar hoja informativa"
              className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all ${
                isLight
                  ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-600 hover:text-slate-900'
                  : 'bg-[#101114] hover:bg-white/10 border-white/15 text-[#9299A5] hover:text-white'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Section Tabs Selector */}
        <div
          className={`px-4 py-2.5 border-b flex items-center gap-1.5 overflow-x-auto shrink-0 transition-colors duration-200 ${
            isLight ? 'bg-slate-100 border-slate-200' : 'bg-[#101114]/70 border-white/10'
          }`}
        >
          {sections.map((sec) => {
            const isSelected = sec.id === selectedSection;
            const isViajanteTab = isViajanteMode && sec.id === 'taxi';
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setSelectedSection(sec.id)}
                title={`Ver funcionalidades de ${sec.label}`}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-black whitespace-nowrap border transition-all cursor-pointer active:scale-95 ${
                  isSelected
                    ? isViajanteTab
                      ? isLight
                        ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                        : 'bg-sky-300 text-[#101114] border-sky-300'
                      : isLight
                      ? 'bg-slate-900 text-[#FFF19A] border-slate-900 shadow-sm'
                      : 'bg-[#FFF19A] text-[#101114] border-[#FFF19A]'
                    : isLight
                    ? 'bg-white text-slate-700 hover:text-slate-900 border-slate-300 hover:border-slate-400'
                    : 'bg-[#202329] text-[#9299A5] hover:text-white border-white/10 hover:border-white/30'
                }`}
              >
                {sec.label}
              </button>
            );
          })}
        </div>

        {/* Sheet Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
          <div
            className={`p-3.5 rounded-2xl border flex items-center gap-3 transition-colors ${
              isLight ? 'bg-white border-slate-200 shadow-sm' : 'bg-[#101114] border-white/15'
            }`}
          >
            <div
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                isLight ? 'bg-slate-100 border-slate-200' : 'bg-[#202329] border-white/15'
              }`}
            >
              {activeConfig.renderHeaderIcon(getIconToneClass(activeConfig.headerTone, isLight))}
            </div>
            <div className="min-w-0">
              <h3 className={`text-sm font-black ${isLight ? 'text-slate-900' : 'text-white'}`}>
                {activeConfig.label}
              </h3>
              <p className={`text-[11px] ${isLight ? 'text-slate-600' : 'text-[#9299A5]'}`}>
                {activeConfig.subtitle}
              </p>
            </div>
          </div>

          {activeConfig.conceptCard && (
            <div
              className={`p-3.5 sm:p-4 rounded-2xl border-2 space-y-1.5 transition-colors ${
                isLight ? 'bg-sky-50 border-sky-300' : 'bg-sky-500/10 border-sky-400/45'
              }`}
            >
              <span
                className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${
                  isLight ? 'bg-sky-600 text-white' : 'bg-sky-300 text-[#101114]'
                }`}
              >
                {activeConfig.conceptCard.badge}
              </span>
              <h4
                className={`text-xs sm:text-sm font-black leading-snug ${
                  isLight ? 'text-slate-900' : 'text-white'
                }`}
              >
                {activeConfig.conceptCard.title}
              </h4>
              <p
                className={`text-[11.5px] leading-relaxed ${
                  isLight ? 'text-slate-700' : 'text-white/85'
                }`}
              >
                {activeConfig.conceptCard.description}
              </p>
            </div>
          )}

          <div className="space-y-2.5">
            {activeConfig.features.map((feat, idx) => (
              <div
                key={idx}
                className={`p-3.5 rounded-2xl border transition-colors flex items-start gap-3 ${
                  isLight
                    ? 'bg-white border-slate-200 hover:border-slate-300 shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
                    : 'bg-[#101114]/90 border-white/10 hover:border-white/25'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                    isLight ? 'bg-slate-100 border-slate-200' : 'bg-[#202329] border-white/15'
                  }`}
                >
                  {feat.renderIcon(getIconToneClass(feat.tone, isLight))}
                </div>
                <div className="space-y-1 min-w-0">
                  <h4
                    className={`text-xs font-black leading-snug ${
                      isLight ? 'text-slate-900' : 'text-white'
                    }`}
                  >
                    {feat.title}
                  </h4>
                  <p
                    className={`text-[11.5px] leading-relaxed ${
                      isLight ? 'text-slate-700' : 'text-[#9299A5]'
                    }`}
                  >
                    {feat.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div
          className={`p-3.5 sm:px-5 border-t flex items-center justify-between gap-2 shrink-0 transition-colors duration-200 ${
            isLight ? 'bg-white border-slate-200' : 'bg-[#181B20] border-white/10'
          }`}
        >
          <span
            className={`text-[10.5px] font-mono ${isLight ? 'text-slate-500' : 'text-[#9299A5]'}`}
          >
            UPPA Transporte Colaborativo · Zárate &amp; Campana
          </span>
          <button
            type="button"
            onClick={onClose}
            className={`min-h-[38px] px-4 py-1.5 rounded-xl font-black text-xs cursor-pointer active:scale-95 transition-all ${
              isLight
                ? 'bg-slate-900 hover:bg-slate-800 text-[#FFF19A]'
                : 'bg-[#FFF19A] text-[#101114]'
            }`}
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
};
