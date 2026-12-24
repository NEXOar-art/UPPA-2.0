import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Send, Megaphone, CheckCircle2, MessageCircle, ExternalLink, Sparkles } from 'lucide-react';
import { useSurfaceTheme } from '../../hooks/useSurfaceTheme';
import { SmartThemeSwitch } from '../common/SmartThemeSwitch';

interface ContactAdModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmitInquiry: (data: {
    nombre: string;
    businessName: string;
    contactEmail: string;
    phone: string;
    linkUrl?: string;
    notes?: string;
  }) => void;
}

export const ContactAdModal: React.FC<ContactAdModalProps> = ({
  isOpen,
  onClose,
  onSubmitInquiry,
}) => {
  const { theme: formTheme, isLight: isFormLight, toggleTheme: toggleFormTheme } = useSurfaceTheme('forms');
  const [nombre, setNombre] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [whatsappLink, setWhatsappLink] = useState('');

  const handleResetAndClose = () => {
    setSubmitted(false);
    setNombre('');
    setBusinessName('');
    setContactEmail('');
    setPhone('');
    setLinkUrl('');
    setNotes('');
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleResetAndClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  if (!isOpen) return null;

  const buildWhatsAppUrl = (data: {
    nombre: string;
    businessName: string;
    contactEmail: string;
    phone: string;
    linkUrl?: string;
    notes?: string;
  }) => {
    const rawNumber = '5493489686939'; // Formato internacional WhatsApp para número celular 3489686939 (Campana/Zárate)
    const textLines = [
      '👋 *Hola! Quiero solicitar incluir mi negocio en el banner publicitario de UPPA.*',
      '',
      `👤 *Nombre:* ${data.nombre}`,
      `🏪 *Negocio / Comercio:* ${data.businessName}`,
      `✉️ *E-mail:* ${data.contactEmail}`,
      `📱 *Celular:* ${data.phone}`,
    ];

    if (data.linkUrl && data.linkUrl.trim()) {
      textLines.push(`🔗 *Enlace / Web:* ${data.linkUrl.trim()}`);
    }

    if (data.notes && data.notes.trim()) {
      textLines.push(`📝 *Propuesta / Detalle:* ${data.notes.trim()}`);
    }

    textLines.push('', '🚀 _Solicitud enviada desde UPPA (Zárate ↔ Campana)_');

    const encodedText = encodeURIComponent(textLines.join('\n'));
    return `https://wa.me/${rawNumber}?text=${encodedText}`;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const data = { nombre, businessName, contactEmail, phone, linkUrl, notes };
    const url = buildWhatsAppUrl(data);
    setWhatsappLink(url);
    onSubmitInquiry(data);
    setSubmitted(true);
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-2.5 sm:p-4 bg-[#101114]/90 backdrop-blur-md animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="contact-ad-modal-title"
      onClick={handleResetAndClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        data-surface-theme={formTheme}
        className={`w-full max-w-lg max-h-[92dvh] sm:max-h-[88dvh] flex flex-col bg-[#202329] border-2 border-[#FFF19A]/45 rounded-2xl sm:rounded-3xl shadow-[6px_6px_0px_rgba(0,0,0,0.65)] text-white relative overflow-hidden uppa-theme-surface ${
          isFormLight ? 'uppa-light-surface' : ''
        }`}
      >
        {/* Encabezado fijo siempre visible */}
        <div className="flex items-center justify-between gap-2.5 px-3.5 py-3 sm:px-5 sm:py-3.5 border-b border-white/10 shrink-0 bg-[#202329]">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#101114] border-2 border-[#FFF19A]/40 text-[#FFF19A] flex items-center justify-center shrink-0">
              <Megaphone className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <h2
                id="contact-ad-modal-title"
                className="text-sm sm:text-base font-black text-white leading-tight truncate"
              >
                Incluir Negocio en el Banner
              </h2>
              <p className="text-[11px] text-[#FFF19A] font-mono leading-tight mt-0.5 truncate">
                Auspicio Local UPPA · Zárate ↔ Campana
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <SmartThemeSwitch
              isLight={isFormLight}
              onToggle={toggleFormTheme}
              compact
            />
            <button
              type="button"
              onClick={handleResetAndClose}
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#101114] hover:bg-white/10 border border-white/15 text-[#9299A5] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              title="Cerrar formulario de auspicio"
              aria-label="Cerrar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {submitted ? (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-5 sm:px-5 sm:py-6 space-y-4 text-center animate-in zoom-in-95 duration-200">
              <div className="w-14 h-14 rounded-2xl bg-[#B7F36B]/15 border-2 border-[#B7F36B] flex items-center justify-center mx-auto text-[#B7F36B]">
                <CheckCircle2 className="w-8 h-8" />
              </div>

              <div>
                <h3 className="text-lg font-black text-white">¡Formulario Completado!</h3>
                <p className="text-xs text-[#9299A5] mt-1 max-w-sm mx-auto leading-relaxed">
                  Tu solicitud para incluir <span className="text-[#FFF19A] font-bold">{businessName || 'tu negocio'}</span> ha sido registrada. Tocá el botón para enviar el mensaje directo por WhatsApp.
                </p>
              </div>

              <div className="pt-1 space-y-2.5">
                <a
                  href={whatsappLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Enviar solicitud de auspicio comercial al WhatsApp 3489686939"
                  className="w-full min-h-[46px] rounded-xl uppa-cta-green font-black text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer px-3"
                >
                  <MessageCircle className="w-5 h-5 shrink-0" />
                  <span>Enviar por WhatsApp al 3489686939</span>
                  <ExternalLink className="w-4 h-4 shrink-0" />
                </a>

                <p className="text-[11px] font-mono text-[#B7F36B]">
                  Línea oficial de auspicios: +54 9 3489 68-6939
                </p>
              </div>
            </div>

            <div className="shrink-0 px-3.5 py-3 sm:px-5 border-t border-white/10 bg-[#181b20] flex items-center justify-center">
              <button
                type="button"
                onClick={handleResetAndClose}
                title="Cerrar ventana y regresar a la aplicación"
                className="w-full sm:w-auto min-h-[44px] px-6 py-2 rounded-xl bg-[#101114] hover:bg-white/10 border border-white/15 text-white text-xs font-bold cursor-pointer transition-colors"
              >
                Volver a la App
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col">
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 py-3 sm:px-5 sm:py-4 space-y-2.5 sm:space-y-3">
              <div className="bg-[#101114] border border-[#FFF19A]/30 p-2.5 sm:p-3 rounded-xl flex items-start gap-2">
                <Sparkles className="w-4 h-4 text-[#FFF19A] shrink-0 mt-0.5" />
                <p className="text-[11px] sm:text-[11.5px] text-[#9299A5] leading-snug">
                  Mostrá tu comercio en el carrusel automático a imagen completa y con acceso directo a tu web o WhatsApp al tocar la imagen.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                <div>
                  <label className="block text-xs font-bold text-white mb-1">
                    Tu Nombre y Apellido <span className="text-[#FFF19A]">*</span>
                  </label>
                  <input
                    required
                    type="text"
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                    placeholder="Ej: Lucía Gómez"
                    className="w-full min-h-[40px] sm:min-h-[42px] bg-[#101114] border-2 border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A] transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-white mb-1">
                    Nombre del Negocio <span className="text-[#FFF19A]">*</span>
                  </label>
                  <input
                    required
                    type="text"
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="Ej: Rotisería Malvinas"
                    className="w-full min-h-[40px] sm:min-h-[42px] bg-[#101114] border-2 border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A] transition-colors"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                <div>
                  <label className="block text-xs font-bold text-white mb-1">
                    E-mail <span className="text-[#FFF19A]">*</span>
                  </label>
                  <input
                    required
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="contacto@tunegocio.com"
                    className="w-full min-h-[40px] sm:min-h-[42px] bg-[#101114] border-2 border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A] transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-white mb-1">
                    Celular / WhatsApp <span className="text-[#FFF19A]">*</span>
                  </label>
                  <input
                    required
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Ej: 3489 15-xxxxxx"
                    className="w-full min-h-[40px] sm:min-h-[42px] bg-[#101114] border-2 border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A] font-mono transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-white mb-1">
                  Página Web o Enlace <span className="text-[#9299A5] text-[10px]">(opcional)</span>
                </label>
                <input
                  type="url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://tunegocio.com o perfil de Instagram"
                  className="w-full min-h-[40px] sm:min-h-[42px] bg-[#101114] border-2 border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A] transition-colors font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-white mb-1">
                  Propuesta o Promoción <span className="text-[#9299A5] text-[10px]">(opcional)</span>
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ej: Descuento 10% en pizzas para usuarios de UPPA"
                  className="w-full bg-[#101114] border-2 border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A] resize-none transition-colors"
                />
              </div>
            </div>

            {/* Pie fijo siempre visible con el botón de envío */}
            <div className="shrink-0 px-3.5 py-2.5 sm:px-5 sm:py-3.5 border-t border-white/10 bg-[#181b20] space-y-1.5">
              <button
                type="submit"
                title="Enviar datos del comercio y abrir WhatsApp 3489686939"
                className="w-full min-h-[44px] sm:min-h-[46px] uppa-cta-yellow font-black text-xs rounded-xl flex items-center justify-center gap-2 cursor-pointer px-3"
              >
                <Send className="w-4 h-4 shrink-0" />
                <span>Enviar y Abrir WhatsApp (3489686939)</span>
              </button>
              <p className="text-[10px] text-center text-[#9299A5] font-mono leading-tight">
                Se enviará notificación directa al WhatsApp 3489686939
              </p>
            </div>
          </form>
        )}
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }

  return modalContent;
};
