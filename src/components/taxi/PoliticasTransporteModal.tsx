import React from 'react';
import { createPortal } from 'react-dom';
import { ShieldCheck, X, AlertTriangle, Check } from 'lucide-react';

export const UPPA_POLITICAS_VERSION = '2026-12-26';

interface PoliticasTransporteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAccept?: () => void;
}

export const PoliticasTransporteModal: React.FC<PoliticasTransporteModalProps> = ({
  isOpen,
  onClose,
  onAccept,
}) => {
  if (!isOpen) return null;

  const modalContent = (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-2.5 sm:p-5 bg-black/85 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="uppa-politicas-modal-title"
        className="w-full max-w-2xl bg-[#202329] border-2 border-white/20 rounded-2xl sm:rounded-3xl text-white shadow-[0_8px_0_rgba(0,0,0,0.65)] relative flex flex-col max-h-[92dvh] sm:max-h-[88dvh] overflow-hidden"
      >
        {/* Top Accent Stripe */}
        <div className="h-1.5 bg-[#FFF19A] w-full shrink-0" />

        {/* Modal Header */}
        <div className="px-3.5 py-3 sm:p-5 border-b border-white/10 flex items-start justify-between gap-2.5 sm:gap-3 shrink-0 bg-[#101114]">
          <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-[#202329] border border-[#FFF19A]/50 flex items-center justify-center text-[#FFF19A] shrink-0 mt-0.5">
              <ShieldCheck className="w-4 h-4 sm:w-5 sm:h-5 text-[#FFF19A]" />
            </div>
            <div className="min-w-0 flex-1">
              <h2
                id="uppa-politicas-modal-title"
                className="text-[13px] sm:text-base font-extrabold text-white tracking-tight leading-snug font-display break-words"
              >
                POLÍTICA Y DESCARGO DE RESPONSABILIDAD DE UPPA
              </h2>
              <div className="flex items-center flex-wrap gap-x-2 gap-y-1 mt-1">
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#FFF19A]/15 text-[#FFF19A] border border-[#FFF19A]/40 whitespace-nowrap">
                  Versión {UPPA_POLITICAS_VERSION}
                </span>
                <p className="text-[10.5px] sm:text-[11px] text-[#9299A5] whitespace-nowrap">
                  Última actualización: <strong className="text-[#FFF19A]">26/12/2026</strong>
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar política y descargo de responsabilidad"
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#202329] hover:bg-white/10 border border-white/15 text-[#9299A5] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
            title="Cerrar política y descargo de responsabilidad"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Notice badge */}
        <div className="px-3.5 py-2 sm:px-4 sm:py-2.5 bg-[#101114]/90 border-b border-white/10 text-[#FFF19A] text-xs flex items-start sm:items-center gap-2 shrink-0">
          <AlertTriangle className="w-4 h-4 text-[#FFF19A] shrink-0 mt-0.5 sm:mt-0" />
          <p className="text-[11px] leading-snug text-[#9299A5]">
            El registro y el uso de UPPA en cualquier rol implican la <strong className="text-white">lectura y aceptación obligatoria</strong> de la presente Política y Descargo de Responsabilidad.
          </p>
        </div>

        {/* Scrollable Content with all 26 points + Final Disclaimer */}
        <div className="flex-1 min-h-0 p-3.5 sm:p-6 overflow-y-auto overscroll-contain space-y-3 text-xs sm:text-[13px] text-[#9299A5] leading-relaxed font-normal bg-[#101114]/50">
          {/* 1 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">1.</span> Naturaleza de la Plataforma
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              UPPA es una plataforma digital colaborativa cuyo objetivo es facilitar el contacto entre personas que necesitan trasladarse, personas que ofrecen transporte y usuarios que desean compartir viajes, gastos o trayectos.
            </p>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              UPPA actúa exclusivamente como intermediaria tecnológica para facilitar la comunicación entre usuarios y no presta servicios de transporte, logística, mensajería ni viajes propios.
            </p>
          </div>

          {/* 2 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-2">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">2.</span> Roles de la Plataforma
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              Dentro de UPPA podrán participar los siguientes roles:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className="p-2 rounded-lg bg-[#101114] border border-white/10">
                <strong className="text-white block">Pasajero</strong>
                <span className="text-[11px] text-[#9299A5]">Usuario que solicita, reserva o coordina un traslado.</span>
              </div>
              <div className="p-2 rounded-lg bg-[#101114] border border-white/10">
                <strong className="text-white block">Conductor</strong>
                <span className="text-[11px] text-[#9299A5]">Usuario que ofrece transporte mediante automóvil u otro vehículo habilitado.</span>
              </div>
              <div className="p-2 rounded-lg bg-[#101114] border border-white/10">
                <strong className="text-white block">Motociclista</strong>
                <span className="text-[11px] text-[#9299A5]">Usuario que ofrece transporte utilizando motocicletas u otros vehículos similares.</span>
              </div>
              <div className="p-2 rounded-lg bg-[#101114] border border-white/10">
                <strong className="text-[#B7F36B] block">Viajante</strong>
                <span className="text-[11px] text-[#9299A5]">Usuario que publica, ofrece o busca viajes compartidos con fines de movilidad colaborativa, pudiendo compartir gastos, trayectos, asientos disponibles o coordinar desplazamientos con otros usuarios.</span>
              </div>
              <div className="p-2 rounded-lg bg-[#101114] border border-white/10 sm:col-span-2">
                <strong className="text-[#FFF19A] block">Transportista o Prestador (Delivery y Flete)</strong>
                <span className="text-[11px] text-[#9299A5]">Usuario que realiza traslados de personas, entregas de Delivery, mudanzas, fletes, paquetes, encomiendas o mercaderías bajo su exclusiva responsabilidad.</span>
              </div>
            </div>
          </div>

          {/* 3 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">3.</span> Independencia de los Usuarios
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              Todos los usuarios actúan de manera independiente.
            </p>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              UPPA no posee relación laboral, comercial, societaria, contractual ni de dependencia con conductores, motociclistas, viajantes, transportistas, pasajeros o cualquier otro usuario registrado.
            </p>
          </div>

          {/* 4 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">4.</span> Responsabilidad del Prestador o Viajante
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              Cada conductor, motociclista, transportista o viajante es el único responsable de:
            </p>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-white/90 pl-1">
              <li>• La información publicada.</li>
              <li>• La disponibilidad ofrecida.</li>
              <li>• Las tarifas acordadas.</li>
              <li>• Los horarios.</li>
              <li>• Los recorridos.</li>
              <li>• El estado del vehículo utilizado.</li>
              <li>• El cumplimiento de la normativa vigente.</li>
              <li>• La calidad y seguridad del servicio brindado.</li>
            </ul>
          </div>

          {/* 5 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">5.</span> Verificación de Identidad
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              UPPA podrá solicitar información para mejorar la seguridad de la comunidad, pero no garantiza la identidad, antecedentes, conducta, historial, capacidad legal o veracidad de la información proporcionada por los usuarios.
            </p>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              Cada usuario deberá verificar por sus propios medios la identidad de las personas con las que interactúe.
            </p>
          </div>

          {/* 6 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">6.</span> Estado del Vehículo
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">UPPA no inspecciona, certifica ni garantiza:</p>
            <ul className="grid grid-cols-2 sm:grid-cols-3 gap-1 text-[11px] text-white/90 pl-1">
              <li>• Estado mecánico.</li>
              <li>• Estado técnico.</li>
              <li>• Condiciones sanitarias.</li>
              <li>• Cobertura de seguros.</li>
              <li>• Documentación legal.</li>
              <li>• Habilitaciones para circular.</li>
            </ul>
          </div>

          {/* 7 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">7.</span> Licencias y Habilitaciones
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              Es responsabilidad exclusiva de cada conductor, motociclista, viajante o transportista contar con:
            </p>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-white/90 pl-1">
              <li>• Licencia de conducir vigente.</li>
              <li>• Seguro obligatorio.</li>
              <li>• Documentación legal requerida.</li>
              <li>• Habilitaciones exigidas por la legislación local.</li>
            </ul>
          </div>

          {/* 8 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">8.</span> Acuerdos Entre Usuarios
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              Toda coordinación realizada mediante la plataforma constituye un acuerdo privado entre usuarios. UPPA no participa ni interviene en:
            </p>
            <ul className="grid grid-cols-2 sm:grid-cols-3 gap-1 text-[11px] text-white/90 pl-1">
              <li>• Negociaciones.</li>
              <li>• Tarifas.</li>
              <li>• Pagos.</li>
              <li>• Reembolsos.</li>
              <li>• Comisiones entre particulares.</li>
              <li>• Compartición de gastos.</li>
              <li>• Acuerdos de viaje.</li>
            </ul>
          </div>

          {/* 9 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">9.</span> Disponibilidad del Servicio
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              La publicación de un viaje, traslado o recorrido no garantiza:
            </p>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-white/90 pl-1">
              <li>• Disponibilidad efectiva.</li>
              <li>• Confirmación automática.</li>
              <li>• Prestación del servicio.</li>
              <li>• Cumplimiento del recorrido publicado.</li>
            </ul>
          </div>

          {/* 10 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">10.</span> Cancelaciones y Modificaciones
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">UPPA no será responsable por:</p>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-white/90 pl-1">
              <li>• Cancelaciones.</li>
              <li>• Cambios de itinerario.</li>
              <li>• Reprogramaciones.</li>
              <li>• Ausencias.</li>
              <li>• Modificaciones de horarios.</li>
              <li>• Alteraciones de precios acordados entre usuarios.</li>
            </ul>
          </div>

          {/* 11 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">11.</span> Pagos
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              Todos los pagos realizados dentro o fuera de la plataforma son responsabilidad exclusiva de las partes intervinientes.
            </p>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              UPPA no actúa como entidad financiera, procesador de pagos ni garante de operaciones económicas.
            </p>
          </div>

          {/* 12 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">12.</span> Transporte Compartido y Viajes Colaborativos
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              Los viajes publicados por los usuarios bajo la modalidad de viaje compartido o colaborativo constituyen acuerdos privados entre particulares. UPPA no garantiza:
            </p>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-white/90 pl-1">
              <li>• La realización efectiva del viaje.</li>
              <li>• La puntualidad.</li>
              <li>• La seguridad.</li>
              <li>• La cantidad de pasajeros.</li>
              <li>• El cumplimiento total del recorrido publicado.</li>
            </ul>
          </div>

          {/* 13 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">13.</span> Seguridad Personal
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              Todo usuario utiliza la plataforma bajo su exclusiva responsabilidad y asume los riesgos inherentes a los traslados y encuentros presenciales coordinados con terceros. Se recomienda compartir la ubicación en tiempo real, los datos del vehículo, el código de viaje y la identidad del conductor o viajante con personas de confianza antes de iniciar cada trayecto.
            </p>
          </div>

          {/* 14 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">14.</span> Objetos Perdidos y Equipaje
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              UPPA no se responsabiliza por objetos olvidados, extraviados, hurtados, robados o dañados durante el traslado o en cualquiera de los vehículos publicados. Cada usuario es responsable del cuidado de sus pertenencias personales y equipaje.
            </p>
          </div>

          {/* 15 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">15.</span> Daños Personales y Materiales
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              UPPA no será responsable por lesiones, accidentes de tránsito, perjuicios físicos o emocionales, ni por daños materiales ocasionados a vehículos, equipajes, mercaderías o pertenencias de terceros. Cualquier reclamo deberá resolverse directamente entre las partes involucradas y sus respectivas compañías aseguradoras.
            </p>
          </div>

          {/* 16 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">16.</span> Conducta de los Usuarios
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              Todos los pasajeros, conductores, motociclistas, viajantes y transportistas deberán mantener un trato respetuoso, responsable y acorde a las normas de convivencia durante toda comunicación, coordinación y desarrollo del viaje.
            </p>
          </div>

          {/* 17 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">17.</span> Información Publicada y Datos del Trayecto
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              Cada usuario es el único responsable por la exactitud, veracidad, legalidad y actualización de los datos de perfil, ubicaciones, horarios, viajes programados, paradas, reportes comunitarios y comentarios publicados dentro de la plataforma.
            </p>
          </div>

          {/* 18 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">18.</span> Uso Indebido de la Plataforma
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              Queda estrictamente prohibido utilizar UPPA para actividades ilícitas, fraudulentas, acosadoras, violentas, discriminatorias, suplantación de identidad o cualquier conducta contraria a la legislación vigente y a la buena fe comunitaria.
            </p>
          </div>

          {/* 19 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">19.</span> Menores de Edad
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              Los menores de edad no pueden operar como prestadores ni viajantes independientes y solo podrán utilizar los servicios bajo estricta autorización, supervisión y responsabilidad de sus padres, madres o tutores legales.
            </p>
          </div>

          {/* 20 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">20.</span> Transporte de Paquetes y Mercaderías
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              UPPA no inspecciona, supervisa ni garantiza el traslado de paquetes, encomiendas, documentación o mercaderías coordinado entre usuarios y transportistas. Las partes asumen plena responsabilidad legal por el contenido lícito de lo transportado.
            </p>
          </div>

          {/* 21 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">21.</span> Seguros y Coberturas
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              UPPA no otorga ni contrata pólizas de seguro para pasajeros, conductores, motociclistas, viajantes, vehículos ni cargas transportadas. La contratación y vigencia de los seguros obligatorios corresponde exclusivamente a quien opera el vehículo.
            </p>
          </div>

          {/* 22 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">22.</span> Conflictos entre Usuarios
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              Toda controversia, reclamo económico, disputa por gastos compartidos, denuncia o desacuerdo surgido antes, durante o después de un viaje deberá ser resuelto exclusivamente de forma directa entre las partes intervinientes.
            </p>
          </div>

          {/* 23 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">23.</span> Derecho de Suspensión, Privacidad y Modificaciones
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              UPPA podrá suspender, restringir o eliminar cuentas o publicaciones que incumplan estas políticas o pongan en riesgo a la comunidad. Los datos ingresados se emplean exclusivamente para facilitar la coordinación entre usuarios. UPPA podrá actualizar esta política en cualquier momento, rigiendo la versión vigente al momento de cada uso.
            </p>
          </div>

          {/* 24 */}
          <div className="p-3.5 rounded-xl bg-rose-950/30 border-2 border-rose-400/40 space-y-2">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-rose-400 font-mono">24.</span> Exención General de Responsabilidad y Aceptación Obligatoria
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              Al registrarse, solicitar transporte, ofrecer servicio como prestador o participar como viajante, el usuario acepta obligatoriamente esta política y declara que UPPA no será responsable por:
            </p>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-white/90 pl-1">
              <li>• Accidentes de tránsito, retrasos o cortes de ruta.</li>
              <li>• Robos, hurtos, daños personales o materiales.</li>
              <li>• Ausencias, cancelaciones o cambios de itinerario.</li>
              <li>• Infracciones, falta de seguros o fallas mecánicas.</li>
              <li>• Cobros indebidos, reembolsos o conflictos de pago.</li>
              <li>• Desacuerdos en viajes compartidos o datos falsos.</li>
            </ul>
          </div>

          {/* 25 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">25.</span> Fuentes Externas, Diarios y Actualización Continua 24/7
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              Con fines meramente informativos, UPPA consulta y resume automáticamente <strong className="text-white">cada 10 minutos, las 24 horas y todos los días de la semana</strong>, titulares y avisos públicos de terceros: <span className="text-white/90">Diario Campana 360 (360Noticia), La Voz de Zárate, El Día de Escobar, Diario de Luján, Infobae</span>, avisos oficiales de <span className="text-white/90">Tren Mitre (argentina.gob.ar)</span> y datos meteorológicos por GPS.
            </p>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              UPPA no es autora, editora ni titular de dichas fuentes externas, y no garantiza su disponibilidad permanente, exactitud, integridad ni ausencia de demoras propias de cada medio o sitio público. Cada noticia o aviso pertenece a su fuente original.
            </p>
          </div>

          {/* 26 */}
          <div className="p-3 rounded-xl bg-[#202329] border border-white/10 space-y-1.5">
            <h4 className="font-bold text-white text-xs sm:text-sm flex items-center gap-1.5">
              <span className="text-[#FFF19A] font-mono">26.</span> Asistente UPPA, Sección Líneas y Estimaciones del Tren Mitre
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              El <strong className="text-white">Asistente de Voz UPPA</strong> ofrece resúmenes breves y multitemáticos (tránsito, cortes, obras, desvíos, accidentes, paros, clima, seguridad, economía y servicios, comunidad, deportes y actualidad), además de un árbol 3D interactivo y reconocimiento de voz con corte automático al detectar silencio. El audio se procesa para responder tu consulta; no sustituye indicaciones oficiales de autoridades ni servicios de emergencia.
            </p>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              En la sección <strong className="text-white">Líneas</strong> (colectivos y trenes) y en las consultas sobre el <strong className="text-white">Tren Mitre</strong>, los horarios, paradas, trasbordo en Villa Ballester hacia Retiro y la ubicación «en viaje» se <strong className="text-white">estiman</strong> a partir de la grilla oficial pública vigente y los avisos oficiales disponibles. UPPA no cuenta con GPS satelital directo de las formaciones ni garantiza puntualidad, frecuencia efectiva o ausencia de cancelaciones.
            </p>
          </div>

          {/* DESCARGO FINAL DE RESPONSABILIDAD */}
          <div className="p-4 rounded-xl bg-[#202329] border-2 border-[#FFF19A]/50 space-y-2">
            <h4 className="font-black text-[#FFF19A] text-xs sm:text-sm uppercase tracking-wide">
              DESCARGO FINAL DE RESPONSABILIDAD
            </h4>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              UPPA es únicamente una herramienta tecnológica de conexión colaborativa e información pública entre pasajeros, conductores, motociclistas, viajantes y transportistas de Delivery y Flete. La plataforma no presta servicios de transporte, no emplea choferes, no fiscaliza vehículos ni interviene en acuerdos económicos o de reparto de gastos entre particulares.
            </p>
            <p className="text-[#9299A5] text-xs leading-relaxed">
              Toda solicitud de traslado, envío de Delivery o Flete, publicación de viaje programado, vinculación de viaje compartido o consulta de líneas y noticias se realiza bajo exclusiva responsabilidad de sus participantes, quienes liberan expresamente a UPPA, sus desarrolladores y administradores de cualquier reclamo, daño o perjuicio derivado del uso de la plataforma o de información provista por terceros.
            </p>
            <div className="pt-2 border-t border-white/10 text-[11px] font-bold text-white text-center">
              🚗 Auto Taxi • 🏍️ Moto Taxi • 📦 Delivery • 🚚 Flete • 👥 Viajes Compartidos • 🚌🚆 Líneas &amp; Tren Mitre • 🎙️ Asistente UPPA • 🤝 Comunidad UPPA
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-3.5 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:p-4 border-t border-white/10 bg-[#101114] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-3 shrink-0">
          <span className="text-[11px] text-[#9299A5] hidden sm:inline">
            Documento oficial · Política y Descargo de Responsabilidad UPPA
          </span>
          <button
            type="button"
            onClick={() => {
              onAccept?.();
              onClose();
            }}
            title="Confirmar lectura y aceptar la Política y Descargo de UPPA"
            className="w-full sm:w-auto px-3.5 sm:px-5 py-2.5 min-h-[46px] rounded-xl uppa-cta-yellow text-[11.5px] sm:text-xs font-black flex items-center justify-center gap-2 text-center cursor-pointer sm:ml-auto"
          >
            <Check className="w-4 h-4 stroke-[3] shrink-0" />
            <span className="leading-snug">Entendido y Acepto la Política &amp; Descargo</span>
          </button>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }

  return modalContent;
};
