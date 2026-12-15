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
} from 'lucide-react';

export type AppSectionId = 'map' | 'taxi' | 'chat';

interface SectionInfoSheetModalProps {
  isOpen: boolean;
  initialSection: AppSectionId;
  isViajanteMode?: boolean;
  onClose: () => void;
}

interface FeatureItem {
  title: string;
  description: string;
  icon: React.ReactNode;
}

interface SectionConfig {
  id: AppSectionId;
  label: string;
  subtitle: string;
  accentColor: string;
  headerIcon: React.ReactNode;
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
  headerIcon: <Users className="w-5 h-5 text-sky-300" />,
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
      icon: <MessageCircle className="w-4 h-4 text-[#B7F36B]" />,
    },
    {
      title: 'Agendar Viaje Programado en 2° Plano',
      description:
        'Desde "Agendar Viaje" cargás fecha, horario, zona de salida y destino con tus datos y DNI protegidos. Tu programación queda monitoreando en segundo plano para emparejarse automáticamente cuando aparezca un Pasajero con Viaje Compartido compatible.',
      icon: <Calendar className="w-4 h-4 text-[#FFF19A]" />,
    },
    {
      title: 'Testigo Inteligente y Alarma de Compatibilidad',
      description:
        'El sistema analiza rutas y horarios: la luz testigo se enciende en ámbar (con alarma sonora) apenas detecta un Viaje Compartido compatible para que puedas vincularte al instante, y pasa a verde cuando tu viaje ya quedó emparejado.',
      icon: <Sparkles className="w-4 h-4 text-sky-300" />,
    },
    {
      title: 'Seguimiento en Vivo y Botón "SUBIR AL VEHICULO"',
      description:
        'Cuando un chofer habilitado acepta el traslado y valida el código del pasajero, seguís el progreso paso a paso en tu panel. Al abordar el auto, tocás "SUBIR AL VEHICULO" para completar la etapa Viaje Compartido y avanzar juntos hasta el destino.',
      icon: <Navigation className="w-4 h-4 text-[#B7F36B]" />,
    },
    {
      title: 'DNI Privado y Políticas & Descargo',
      description:
        'Tu DNI permanece oculto para el público y solo se habilita a las partes al concretarse el viaje. Además tenés acceso rápido a "Políticas & Descargo" en la cabecera de la sección.',
      icon: <ShieldCheck className="w-4 h-4 text-[#FFF19A]" />,
    },
  ],
};

const BASE_SECTIONS: SectionConfig[] = [
  {
    id: 'map',
    label: 'Mapa en Vivo',
    subtitle: 'Corredor Zárate ↔ Campana · Tiempo Real',
    accentColor: '#FFF19A',
    headerIcon: <Bus className="w-5 h-5 text-[#FFF19A]" />,
    features: [
      {
        title: 'Recorrido Línea 228 y Colectora',
        description:
          'Visualizá en tiempo real los recorridos completos entre Zárate y Campana / B° Malvinas, con paradas oficiales numeradas y estimación de llegada.',
        icon: <MapPin className="w-4 h-4 text-[#FFF19A]" />,
      },
      {
        title: 'Ubicación de Colectivos y Alertas Waze',
        description:
          'Reportá dónde está el colectivo ahora mismo o alertá sobre demoras, congestión, cortes, accidentes o controles para ayudar a otros vecinos.',
        icon: <Radio className="w-4 h-4 text-[#B7F36B]" />,
      },
      {
        title: 'Botones Rápidos del Corredor',
        description:
          'Mostrá u ocultá paradas de colectivo, estaciones de servicio y escuelas sobre el mapa, o usá tu GPS en vivo para centrar tu ubicación.',
        icon: <Navigation className="w-4 h-4 text-[#FFF19A]" />,
      },
      {
        title: 'Panel Inferior, QR Compartir y Viaje Activo (4s)',
        description:
          'Accedé rápido a Pedir Transporte, Taxis & Motos, Chat, Ticket, compartir la app con el ícono QR (entre Ticket y Admin) o Admin. Al iniciar un pedido, tu tarjeta de progreso aparece 4 segundos para despejar el mapa.',
        icon: <Clock className="w-4 h-4 text-[#B7F36B]" />,
      },
      {
        title: 'Avisos de Vehículos Disponibles',
        description:
          'Cuando un prestador finaliza su viaje y presiona DISPONIBLE, aparece un aviso breve de 5 segundos en el mapa para que los pasajeros puedan solicitarlo.',
        icon: <Bell className="w-4 h-4 text-[#FFF19A]" />,
      },
    ],
  },
  {
    id: 'taxi',
    label: 'Taxis & Motos',
    subtitle: 'Transporte Alternativo Colaborativo',
    accentColor: '#B7F36B',
    headerIcon: <Car className="w-5 h-5 text-[#B7F36B]" />,
    features: [
      {
        title: 'Disponibilidad de Servicios (Auto, Moto, Delivery & Flete)',
        description:
          'Tanto Pasajeros como Viajantes pueden cambiar entre Auto Taxi, Moto Taxi, Delivery y Flete desde la tarjeta "Disponibilidad de Servicios", recorrer las unidades activas y pedir Delivery o Flete directo por WhatsApp.',
        icon: <Car className="w-4 h-4 text-[#B7F36B]" />,
      },
      {
        title: 'Solicitudes Solo para Choferes Disponibles',
        description:
          'Los prestadores habilitados en estado DISPONIBLE ven en Taxis & Motos las solicitudes de pasajeros con su destino para aceptar el traslado.',
        icon: <CheckCircle2 className="w-4 h-4 text-[#B7F36B]" />,
      },
      {
        title: 'Código de Viaje para el Pasajero',
        description:
          'Emití un pedido con origen y destino (12 min de vigencia). Al ser aceptado, el pasajero recibe su Código de Viaje para verificar que aborda el móvil indicado.',
        icon: <KeyRound className="w-4 h-4 text-[#FFF19A]" />,
      },
      {
        title: 'Ficha con WhatsApp del Pasajero y GPS al Aceptar',
        description:
          'Cuando el prestador acepta la solicitud, aparece automáticamente la ficha del viaje con el WhatsApp del pasajero y el botón de GPS para trazar la ruta directa hasta su ubicación.',
        icon: <Navigation className="w-4 h-4 text-[#B7F36B]" />,
      },
      {
        title: 'Calificación Exclusiva Post-Viaje',
        description:
          'Una vez finalizado el viaje, el pasajero puede calificar de 1 a 5 estrellas al prestador para el ranking de las últimas 3 horas.',
        icon: <Star className="w-4 h-4 text-[#FFF19A]" />,
      },
    ],
  },
  {
    id: 'chat',
    label: 'Chat Comunitario',
    subtitle: 'Comunicación Vecinal en Tiempo Real',
    accentColor: '#FFF19A',
    headerIcon: <MessageSquare className="w-5 h-5 text-[#FFF19A]" />,
    features: [
      {
        title: 'Canales por Recorrido y Sentido',
        description:
          'Elegí entre Todos, Campana ➔ Zárate, Zárate ➔ Campana, Zárate ↔ Luján, Zárate ↔ Escobar o General & Avisos para dirigir tus comentarios según el recorrido que estás haciendo.',
        icon: <MessageSquare className="w-4 h-4 text-[#FFF19A]" />,
      },
      {
        title: 'Filtros por Rol y Buscador',
        description:
          'Filtrá mensajes por Pasajeros, Choferes o Colectivos y buscá rápidamente referencias a paradas o barrios.',
        icon: <Users className="w-4 h-4 text-[#B7F36B]" />,
      },
      {
        title: 'Respuestas, Reacciones y Reportes',
        description:
          'Respondé mensajes citando al vecino, reaccioná en vivo o reportá contenido inapropiado para mantener ordenada la comunidad.',
        icon: <Radio className="w-4 h-4 text-[#FFF19A]" />,
      },
      {
        title: 'Tickets de Consulta y Soporte',
        description:
          'Desde la barra inferior podés abrir un Ticket de Consulta categorizado y enviarlo directamente a uppatransportecolaborativo@gmail.com.',
        icon: <Ticket className="w-4 h-4 text-[#B7F36B]" />,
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

  useEffect(() => {
    if (isOpen) {
      setSelectedSection(initialSection);
    }
  }, [isOpen, initialSection]);

  if (!isOpen) return null;

  const sections = BASE_SECTIONS.map((sec) =>
    sec.id === 'taxi' && isViajanteMode ? VIAJANTE_SECTION : sec
  );

  const activeConfig = sections.find((s) => s.id === selectedSection) || sections[0];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-xl max-h-[88dvh] flex flex-col bg-[#202329] border-2 border-white/20 rounded-3xl shadow-[0_14px_38px_rgba(0,0,0,0.75)] overflow-hidden text-white">
        <div
          className={`h-1.5 w-full shrink-0 ${
            isViajanteMode && activeConfig.id === 'taxi'
              ? 'bg-gradient-to-r from-sky-400 via-[#B7F36B] to-sky-400'
              : 'bg-gradient-to-r from-[#FFF19A] via-[#B7F36B] to-[#FFF19A]'
          }`}
        />

        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-white/10 flex items-center justify-between gap-3 shrink-0 bg-[#181B20]">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl bg-[#101114] border-2 flex items-center justify-center shrink-0 ${
                isViajanteMode && activeConfig.id === 'taxi'
                  ? 'border-sky-400/60'
                  : 'border-[#FFF19A]/50'
              }`}
            >
              <Info
                className={`w-5 h-5 ${
                  isViajanteMode && activeConfig.id === 'taxi' ? 'text-sky-300' : 'text-[#FFF19A]'
                }`}
              />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black text-white font-display tracking-tight truncate">
                {isViajanteMode && activeConfig.id === 'taxi'
                  ? 'Guía de Viajante · Viaje Compartido'
                  : 'Guía de Funcionalidades · UPPA'}
              </h2>
              <p className="text-[11px] text-[#9299A5] truncate">
                {isViajanteMode && activeConfig.id === 'taxi'
                  ? 'Concepto de Viajante y herramientas de la sección'
                  : 'Detalle completo de herramientas según cada sección'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="Cerrar hoja informativa"
            aria-label="Cerrar hoja informativa"
            className="w-9 h-9 rounded-xl bg-[#101114] hover:bg-white/10 border border-white/15 text-[#9299A5] hover:text-white flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Section Tabs Selector */}
        <div className="px-4 py-2.5 bg-[#101114]/70 border-b border-white/10 flex items-center gap-1.5 overflow-x-auto shrink-0">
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
                      ? 'bg-sky-300 text-[#101114] border-sky-300'
                      : 'bg-[#FFF19A] text-[#101114] border-[#FFF19A]'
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
          <div className="p-3.5 rounded-2xl bg-[#101114] border border-white/15 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#202329] border border-white/15 flex items-center justify-center shrink-0">
              {activeConfig.headerIcon}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-white">{activeConfig.label}</h3>
              <p className="text-[11px] text-[#9299A5]">{activeConfig.subtitle}</p>
            </div>
          </div>

          {activeConfig.conceptCard && (
            <div className="p-3.5 sm:p-4 rounded-2xl bg-sky-500/10 border-2 border-sky-400/45 space-y-1.5">
              <span className="inline-block px-2 py-0.5 rounded-md bg-sky-300 text-[#101114] text-[10px] font-black uppercase tracking-wider">
                {activeConfig.conceptCard.badge}
              </span>
              <h4 className="text-xs sm:text-sm font-black text-white leading-snug">
                {activeConfig.conceptCard.title}
              </h4>
              <p className="text-[11.5px] text-white/85 leading-relaxed">
                {activeConfig.conceptCard.description}
              </p>
            </div>
          )}

          <div className="space-y-2.5">
            {activeConfig.features.map((feat, idx) => (
              <div
                key={idx}
                className="p-3.5 rounded-2xl bg-[#101114]/90 border border-white/10 hover:border-white/25 transition-colors flex items-start gap-3"
              >
                <div className="w-8 h-8 rounded-xl bg-[#202329] border border-white/15 flex items-center justify-center shrink-0 mt-0.5">
                  {feat.icon}
                </div>
                <div className="space-y-1 min-w-0">
                  <h4 className="text-xs font-black text-white leading-snug">{feat.title}</h4>
                  <p className="text-[11.5px] text-[#9299A5] leading-relaxed">{feat.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="p-3.5 sm:px-5 border-t border-white/10 bg-[#181B20] flex items-center justify-between gap-2 shrink-0">
          <span className="text-[10.5px] text-[#9299A5] font-mono">
            UPPA Transporte Colaborativo · Zárate &amp; Campana
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#FFF19A] text-[#101114] font-black text-xs cursor-pointer active:scale-95 transition-all"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
};
