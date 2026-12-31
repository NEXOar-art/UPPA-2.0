import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  User,
  MapEvent,
  MensajeChatFirestore,
  CorridorId,
  TaxiListing,
  ViajeProgramadoFirestore,
  SolicitudTransporteFirestore,
} from '../../types';
import { isZarateLujanEvent } from '../../data/zarateLujanRoute';
import { isZarateEscobarEvent } from '../../data/zarateEscobarRoute';
import { isLinea194Event } from '../../data/linea194Route';
import { isLinea204Event } from '../../data/linea204Route';
import { isLimaZarateEvent } from '../../data/limaZarateRoute';
import {
  subscribeToChat,
  enviarMensajeChat,
  reaccionarMensajeChat,
  eliminarMensajeChat,
  reportarMensajeChat,
  getMessageTimestampMs,
  isRealChatMessage,
} from '../../services/realtimeFirebaseService';
import { auth, ensureFirebaseAuthSession } from '../../config/firebase';
import { playMicroSound } from '../../utils/soundEffects';
import { useSurfaceTheme } from '../../hooks/useSurfaceTheme';
import { SmartThemeSwitch } from '../common/SmartThemeSwitch';
import {
  Send,
  MessageSquare,
  Trash2,
  Flag,
  Reply,
  AtSign,
  Clock,
  Shield,
  Car,
  Bike,
  Bus,
  User as UserIcon,
  X,
  Check,
  Zap,
  Radio,
  Search,
  Phone,
  RefreshCw,
  Smile,
  ChevronDown,
  RotateCcw,
  Info,
  AlertTriangle,
  Package,
  Truck,
  Instagram,
  Camera,
  Image as ImageIcon,
} from 'lucide-react';

interface CommunityChatProps {
  currentUser: User;
  activeCorridor?: CorridorId;
  activeContextEvent?: MapEvent | null;
  onClearContextEvent?: () => void;
  onOpenInfo?: () => void;
  availableTaxis?: TaxiListing[];
  viajesProgramados?: ViajeProgramadoFirestore[];
  activeRequests?: SolicitudTransporteFirestore[];
  mapEvents?: MapEvent[];
  onRequestSharedAlternative?: () => void;
  onOpenTaxis?: () => void;
}

export type ChannelType =
  | 'todos'
  | 'campana-zarate'
  | 'zarate-campana'
  | 'zarate-lujan'
  | 'zarate-escobar'
  | 'linea-194'
  | 'linea-204'
  | 'lima-zarate'
  | 'general';
export type RoleFilter = 'todos' | 'choferes' | 'pasajeros' | 'colectivos';

export interface ChannelOptionConfig {
  id: ChannelType;
  label: string;
  shortLabel: string;
  icon: string;
  desc: string;
  activePillClass: string;
  badgeClass: string;
}

export const CHANNEL_OPTIONS: ChannelOptionConfig[] = [
  {
    id: 'todos',
    label: 'Todos los Mensajes',
    shortLabel: 'Todos',
    icon: '🌐',
    desc: 'Todos los recorridos de la comunidad',
    activePillClass: 'bg-[#FFF19A] text-[#101114] border-white/25',
    badgeClass: 'bg-white/10 text-white border-white/20',
  },
  {
    id: 'campana-zarate',
    label: 'Campana ➔ Zárate',
    shortLabel: 'Campana ➔ Zárate',
    icon: '🏙️',
    desc: 'Línea 228 · Sentido Zárate Centro y Terminal',
    activePillClass: 'bg-cyan-400 text-[#101114] border-[#101114]',
    badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/40',
  },
  {
    id: 'zarate-campana',
    label: 'Zárate ➔ Campana',
    shortLabel: 'Zárate ➔ Campana',
    icon: '🏙️',
    desc: 'Línea 228 · Sentido B° Malvinas y Colectora',
    activePillClass: 'bg-cyan-400 text-[#101114] border-[#101114]',
    badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/40',
  },
  {
    id: 'zarate-lujan',
    label: 'Zárate ↔ Luján',
    shortLabel: 'Zárate ↔ Luján',
    icon: '🚌',
    desc: 'Corredor RP 6 · Terminal Zárate, Cardales, Open Door, Luján',
    activePillClass: 'bg-fuchsia-500 text-white border-[#101114]',
    badgeClass: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-400/45',
  },
  {
    id: 'zarate-escobar',
    label: 'Zárate ↔ Escobar',
    shortLabel: 'Zárate ↔ Escobar',
    icon: '🚐',
    desc: 'Corredor RP 6 / Colectora Sur · Terminal Zárate a Escobar',
    activePillClass: 'bg-emerald-500 text-[#101114] border-[#101114]',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/45',
  },
  {
    id: 'linea-194',
    label: 'Línea 194 · Zárate ↔ Once',
    shortLabel: 'Línea 194 (Once)',
    icon: '🟠',
    desc: 'Panamericana · Zárate, Campana, Carmela, Belén de Escobar y Terminal Once',
    activePillClass: 'bg-orange-500 text-[#101114] border-[#101114]',
    badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-400/45',
  },
  {
    id: 'linea-204',
    label: 'Línea 204 · Zárate ↔ Escobar',
    shortLabel: 'Línea 204',
    icon: '🟣',
    desc: 'RP 6 / Campana / Colectora · Terminal Zárate a Terminal Escobar',
    activePillClass: 'bg-indigo-500 text-white border-[#101114]',
    badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/45',
  },
  {
    id: 'lima-zarate',
    label: 'Lima ↔ Zárate',
    shortLabel: 'Lima ↔ Zárate',
    icon: '🌹',
    desc: 'Estación Lima, Rotonda Lima, Colectora Norte, Av. Antártida Arg. y Terminal Zárate',
    activePillClass: 'bg-rose-500 text-white border-[#101114]',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-400/45',
  },
  {
    id: 'general',
    label: 'General & Avisos',
    shortLabel: 'General',
    icon: '💬',
    desc: 'Novedades y consultas vecinales',
    activePillClass: 'bg-[#B7F36B] text-[#101114] border-[#101114]',
    badgeClass: 'bg-[#B7F36B]/15 text-[#B7F36B] border-[#B7F36B]/40',
  },
];

export const ROLE_OPTIONS: { id: RoleFilter; label: string; shortLabel: string; icon: string; desc: string }[] = [
  { id: 'todos', label: 'Todos los Roles', shortLabel: 'Rol: Todos', icon: '👥', desc: 'Pasajeros, choferes y colectivos' },
  { id: 'pasajeros', label: 'Pasajeros', shortLabel: 'Pasajeros', icon: '👤', desc: 'Mensajes de vecinos y pasajeros' },
  { id: 'choferes', label: 'Taxis y Motos', shortLabel: 'Taxis/Motos', icon: '🚕', desc: 'Choferes de auto taxi y moto taxi' },
  { id: 'colectivos', label: 'Colectivos', shortLabel: 'Colectivos', icon: '🚌', desc: 'Choferes de colectivos de cada recorrido' },
];

const QUICK_REACTIONS = ['👍', '🚌', '🛵', '🚕', '❤️', '⚠️'];

function resolveDefaultChannelForCorridor(corridor?: CorridorId): ChannelType {
  if (corridor === 'zarate-lujan') return 'zarate-lujan';
  if (corridor === 'zarate-escobar') return 'zarate-escobar';
  if (corridor === 'linea-194') return 'linea-194';
  if (corridor === 'linea-204') return 'linea-204';
  if (corridor === 'lima-zarate') return 'lima-zarate';
  return 'todos';
}

function isSafeChatImageUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  return url.startsWith('data:image/') || url.startsWith('https://');
}

/**
 * Comprime la foto en el cliente para que se suba rápido y cumpla cómodamente
 * con el límite de tamaño de Firestore (< 1 MiB por documento).
 */
async function compressChatImage(file: File): Promise<{ dataUrl: string; sizeKb: number }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      el.src = objectUrl;
    });

    const attempts = [
      { maxSide: 960, quality: 0.74 },
      { maxSide: 800, quality: 0.62 },
      { maxSide: 640, quality: 0.52 },
    ];

    let dataUrl = '';
    for (const attempt of attempts) {
      const scale = Math.min(1, attempt.maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('No se pudo procesar la foto en este dispositivo.');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      dataUrl = canvas.toDataURL('image/jpeg', attempt.quality);
      if (dataUrl.length <= 320000) break;
    }

    if (!dataUrl || dataUrl.length > 520000) {
      throw new Error('La foto es demasiado pesada. Probá con otra imagen.');
    }

    const approxBytes = Math.round(((dataUrl.length - 'data:image/jpeg;base64,'.length) * 3) / 4);
    return {
      dataUrl,
      sizeKb: Math.max(1, Math.round(approxBytes / 1024)),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const CommunityChat: React.FC<CommunityChatProps> = ({
  currentUser,
  activeCorridor,
  activeContextEvent,
  onClearContextEvent,
  onOpenInfo,
}) => {
  const { theme: chatTheme, isLight: isChatLight, toggleTheme: toggleChatTheme } = useSurfaceTheme('chat');
  const [selectedChannel, setSelectedChannel] = useState<ChannelType>(() =>
    resolveDefaultChannelForCorridor(activeCorridor)
  );
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [messages, setMessages] = useState<MensajeChatFirestore[]>([]);
  const [inputText, setInputText] = useState('');
  const [replyingTo, setReplyingTo] = useState<{ id: string; nombreUsuario: string; texto: string } | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [nowTimestamp, setNowTimestamp] = useState<number>(Date.now());
  const [isSending, setIsSending] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [showReactionPickerForId, setShowReactionPickerForId] = useState<string | null>(null);
  const [reactionBursts, setReactionBursts] = useState<
    { id: string; msgId: string; emoji: string; offsetX: number; delayMs: number }[]
  >([]);
  const [sendPulseActive, setSendPulseActive] = useState<boolean>(false);
  const [firestoreSyncIssue, setFirestoreSyncIssue] = useState<{
    path?: string | null;
    anonymousAuthBlocked?: boolean;
    hasAuthUser?: boolean;
  } | null>(null);

  const [isChannelDropdownOpen, setIsChannelDropdownOpen] = useState(false);
  const [isRoleDropdownOpen, setIsRoleDropdownOpen] = useState(false);
  const [isCameraMenuOpen, setIsCameraMenuOpen] = useState(false);
  const [attachedImage, setAttachedImage] = useState<{ dataUrl: string; sizeKb: number } | null>(null);
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; caption: string; author: string } | null>(null);
  const channelDropdownRef = useRef<HTMLDivElement | null>(null);
  const roleDropdownRef = useRef<HTMLDivElement | null>(null);
  const cameraMenuRef = useRef<HTMLDivElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (channelDropdownRef.current && !channelDropdownRef.current.contains(e.target as Node)) {
        setIsChannelDropdownOpen(false);
      }
      if (roleDropdownRef.current && !roleDropdownRef.current.contains(e.target as Node)) {
        setIsRoleDropdownOpen(false);
      }
      if (cameraMenuRef.current && !cameraMenuRef.current.contains(e.target as Node)) {
        setIsCameraMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxImage(null);
        setIsCameraMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const showNotice = (msg: string) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(null), 3500);
  };

  const playChime = () => {
    try {
      if (typeof window !== 'undefined' && 'AudioContext' in window) {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(659.25, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(1046.5, ctx.currentTime + 0.12);
        gain.gain.setValueAtTime(0.04, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.25);
      }
    } catch {}
  };

  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      const twentyMinMs = 20 * 60 * 1000;
      setNowTimestamp(now);
      setMessages((prev) => prev.filter((m) => now - getMessageTimestampMs(m.enviadoEn) < twentyMinMs));
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const isChatPath = (p?: string | null) =>
      Boolean(p && (p.includes('salas_chat') || p.includes('mensajes_comunitarios')));

    const onPermError = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (!isChatPath(detail?.path)) return;
      setFirestoreSyncIssue({
        path: detail?.path,
        anonymousAuthBlocked: detail?.anonymousAuthBlocked,
        hasAuthUser: detail?.hasAuthUser,
      });
    };
    const onSyncOk = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      const okPath = detail?.path as string | undefined;
      if (!isChatPath(okPath)) return;
      setFirestoreSyncIssue((prev) => {
        if (!prev) return null;
        if (!prev.path || !okPath) return null;
        // Limpiar si el mismo canal o prefijo volvió a sincronizar correctamente
        const sameTarget =
          (okPath.includes('mensajes_comunitarios') && prev.path.includes('mensajes_comunitarios')) ||
          (okPath.includes('salas_chat') && prev.path.includes('salas_chat'));
        return sameTarget ? null : prev;
      });
    };
    window.addEventListener('uppa-firestore-permission-error', onPermError);
    window.addEventListener('uppa-firestore-sync-ok', onSyncOk);
    return () => {
      window.removeEventListener('uppa-firestore-permission-error', onPermError);
      window.removeEventListener('uppa-firestore-sync-ok', onSyncOk);
    };
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToChat(
      selectedChannel,
      (roomMessages) => {
        setMessages(roomMessages);
        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 70);
      },
      () => {
        // El diagnóstico detallado se propaga por evento `uppa-firestore-permission-error`
      }
    );

    return () => unsubscribe();
  }, [selectedChannel]);

  useEffect(() => {
    if (activeCorridor) {
      setSelectedChannel(resolveDefaultChannelForCorridor(activeCorridor));
    }
  }, [activeCorridor]);

  useEffect(() => {
    if (activeContextEvent) {
      const streetPart = activeContextEvent.streetAddress
        ? ` (📍 ${activeContextEvent.streetAddress})`
        : '';
      setInputText(`Consulta sobre reporte en ${activeContextEvent.title}${streetPart}: `);
      if (isZarateLujanEvent(activeContextEvent)) {
        setSelectedChannel('zarate-lujan');
      } else if (isZarateEscobarEvent(activeContextEvent)) {
        setSelectedChannel('zarate-escobar');
      } else if (isLinea194Event(activeContextEvent)) {
        setSelectedChannel('linea-194');
      } else if (isLinea204Event(activeContextEvent)) {
        setSelectedChannel('linea-204');
      } else if (isLimaZarateEvent(activeContextEvent)) {
        setSelectedChannel('lima-zarate');
      } else if (activeContextEvent.direction === 'hacia_zarate') {
        setSelectedChannel('campana-zarate');
      } else if (activeContextEvent.direction === 'hacia_malvinas') {
        setSelectedChannel('zarate-campana');
      }
      inputRef.current?.focus();
    }
  }, [activeContextEvent]);

  const filteredMessages = useMemo(() => {
    const twentyMinMs = 20 * 60 * 1000;
    let list = messages.filter(
      (m) => isRealChatMessage(m) && nowTimestamp - getMessageTimestampMs(m.enviadoEn) < twentyMinMs
    );

    if (selectedChannel !== 'todos') {
      list = list.filter(
        (m) =>
          m.salaId === selectedChannel ||
          (selectedChannel === 'general' &&
            Boolean(
              m.texto?.startsWith('📢 [EVENTO EN VIVO]') ||
                m.texto?.includes('[Rotonda Macdonald]')
            )) ||
          (m.salaId === 'todos' && m.texto?.startsWith('🚨 [ALERTA OFICIAL UPPA]'))
      );
    }

    if (roleFilter === 'choferes') {
      list = list.filter(
        (m) =>
          m.rol === 'chofer_moto' ||
          m.rol === 'chofer_auto' ||
          m.rol === 'chofer_delivery' ||
          m.rol === 'chofer_flete' ||
          m.rol === 'driver'
      );
    } else if (roleFilter === 'colectivos') {
      list = list.filter((m) => m.rol === 'chofer_micro');
    } else if (roleFilter === 'pasajeros') {
      list = list.filter((m) => m.rol === 'pasajero' || !m.rol);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (m) =>
          m.texto.toLowerCase().includes(q) ||
          m.nombreUsuario.toLowerCase().includes(q) ||
          (m.replyTo && m.replyTo.texto.toLowerCase().includes(q))
      );
    }

    return list;
  }, [messages, selectedChannel, roleFilter, searchQuery, nowTimestamp]);

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setIsCameraMenuOpen(false);
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      showNotice('Seleccioná un archivo de imagen válido');
      return;
    }

    try {
      setIsProcessingPhoto(true);
      const compressed = await compressChatImage(file);
      setAttachedImage(compressed);
      playMicroSound('ui_tap');
      showNotice('Foto lista para enviar');
      setTimeout(() => inputRef.current?.focus(), 40);
    } catch (err: any) {
      showNotice(err?.message || 'No se pudo cargar la foto');
    } finally {
      setIsProcessingPhoto(false);
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const rawText = inputText.trim();
    const photoToSend = attachedImage?.dataUrl;
    if (!rawText && !photoToSend) return;

    const textToSend = rawText || '📷 Foto compartida';

    playChime();
    setSendPulseActive(true);
    setTimeout(() => setSendPulseActive(false), 450);
    setInputText('');
    setAttachedImage(null);
    setIsCameraMenuOpen(false);
    const currentReply = replyingTo;
    setReplyingTo(null);

    setTimeout(() => {
      inputRef.current?.focus();
    }, 20);

    const now = Date.now();
    const tempId = `msg_local_${now}_${Math.random().toString(36).substring(2, 7)}`;
    const userRole =
      currentUser.rol ||
      (currentUser.role === 'admin'
        ? 'administrador'
        : currentUser.role === 'driver'
        ? currentUser.tipoServicioPrestador === 'delivery'
          ? 'chofer_delivery'
          : currentUser.tipoServicioPrestador === 'flete'
          ? 'chofer_flete'
          : currentUser.tipoServicioPrestador === 'moto'
          ? 'chofer_moto'
          : 'chofer_auto'
        : 'pasajero');
    const senderName = currentUser.name?.trim() || currentUser.email?.split('@')[0] || 'Vecino UPPA';

    const optimisticMessage: MensajeChatFirestore = {
      id: tempId,
      salaId: selectedChannel,
      usuarioId: currentUser.uid || currentUser.id || 'usr-comunidad',
      nombreUsuario: senderName,
      texto: textToSend,
      rol: userRole as any,
      avatarUrl:
        currentUser.avatarUrl ||
        `https://api.dicebear.com/7.x/bottts/svg?seed=${currentUser.id || 'usr'}&backgroundColor=101114`,
      enviadoEn: now,
      replyTo: currentReply || undefined,
      telefonoContacto: currentUser.phone || undefined,
      reacciones: {},
      imagenUrl: photoToSend,
    };

    setMessages((prev) => [...prev, optimisticMessage]);

    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 40);

    try {
      setIsSending(true);
      const sent = await enviarMensajeChat(selectedChannel, {
        usuarioId: optimisticMessage.usuarioId,
        nombreUsuario: optimisticMessage.nombreUsuario,
        texto: textToSend,
        rol: userRole,
        avatarUrl: optimisticMessage.avatarUrl,
        replyTo: currentReply || undefined,
        imagenUrl: photoToSend,
      });

      setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...sent, reacciones: m.reacciones } : m)));
    } catch (err: any) {
      console.warn('Sincronización en segundo plano:', err);
    } finally {
      setIsSending(false);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 10);
    }
  };

  const handleToggleReaction = (msgId: string, emoji: string) => {
    const burstBase = `${msgId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newBursts = [-22, 0, 22].map((offsetX, idx) => ({
      id: `${burstBase}_${idx}`,
      msgId,
      emoji,
      offsetX,
      delayMs: idx * 55,
    }));
    setReactionBursts((prev) => [...prev.slice(-12), ...newBursts]);
    setTimeout(() => {
      const ids = new Set(newBursts.map((b) => b.id));
      setReactionBursts((prev) => prev.filter((b) => !ids.has(b.id)));
    }, 950);

    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== msgId) return m;
        const currentReactions = { ...(m.reacciones || {}) };
        const currentCount = currentReactions[emoji] || 0;
        currentReactions[emoji] = currentCount + 1;
        return {
          ...m,
          reacciones: currentReactions,
        };
      })
    );
    setShowReactionPickerForId(null);
    showNotice(`Reaccionaste con ${emoji}`);

    reaccionarMensajeChat(selectedChannel, msgId, emoji).catch(() => {});
  };

  const handleMention = (userName: string) => {
    setInputText((prev) => `${prev} @${userName} `);
    inputRef.current?.focus();
  };

  const handleDelete = async (mensajeId: string) => {
    setMessages((prev) => prev.filter((m) => m.id !== mensajeId));
    try {
      await eliminarMensajeChat(selectedChannel, mensajeId);
      showNotice('Mensaje borrado');
    } catch {
      showNotice('Mensaje eliminado');
    }
  };

  const handleReport = async (mensajeId: string) => {
    try {
      await reportarMensajeChat(selectedChannel, mensajeId);
      showNotice('Mensaje reportado para moderación comunitaria');
    } catch {
      showNotice('Reporte recibido');
    }
  };

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    try {
      await ensureFirebaseAuthSession();
      window.dispatchEvent(new CustomEvent('uppa-firestore-retry-sync'));
      showNotice('Chat sincronizado');
    } finally {
      setTimeout(() => setIsRefreshing(false), 600);
    }
  };

  const getRoleBadge = (rol?: string) => {
    switch (rol) {
      case 'administrador':
      case 'admin':
        return { label: 'Admin', bg: 'bg-[#FFF19A]/15 text-[#FFF19A] border-[#FFF19A]/45', icon: Shield };
      case 'chofer_moto':
        return { label: 'Moto Taxi', bg: 'bg-[#B7F36B]/15 text-[#B7F36B] border-[#B7F36B]/45', icon: Bike };
      case 'chofer_delivery':
        return { label: 'Delivery', bg: 'bg-[#B7F36B]/15 text-[#B7F36B] border-[#B7F36B]/45', icon: Package };
      case 'chofer_flete':
        return { label: 'Flete', bg: 'bg-sky-400/15 text-sky-300 border-sky-400/45', icon: Truck };
      case 'chofer_auto':
      case 'driver':
        return { label: 'Auto Taxi', bg: 'bg-[#FFF19A]/15 text-[#FFF19A] border-[#FFF19A]/45', icon: Car };
      case 'chofer_micro':
        return { label: 'Colectivo', bg: 'bg-white/10 text-white border-white/25', icon: Bus };
      default:
        return { label: 'Pasajero', bg: 'bg-[#101114] text-[#9299A5] border-white/15', icon: UserIcon };
    }
  };

  const formatFriendlyTime = (ts: any) => {
    const ms = getMessageTimestampMs(ts);
    const d = new Date(ms);
    const diffMs = nowTimestamp - ms;
    const diffMins = Math.floor(diffMs / 60000);

    if (diffMins < 1) return 'Ahora mismo';
    if (diffMins < 60) return `Hace ${diffMins} min`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) {
      return `Hoy ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
    }
    return `${d.getDate()}/${d.getMonth() + 1} ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
  };

  const userRoleBadge = getRoleBadge(currentUser.rol || currentUser.role);
  const CurrentUserRoleIcon = userRoleBadge.icon;

  const currentChannelOption = CHANNEL_OPTIONS.find((c) => c.id === selectedChannel) || CHANNEL_OPTIONS[0];
  const currentRoleOption = ROLE_OPTIONS.find((r) => r.id === roleFilter) || ROLE_OPTIONS[0];
  const hasActiveFilters = selectedChannel !== 'todos' || roleFilter !== 'todos' || searchQuery.trim() !== '';

  const myUid = currentUser.uid || currentUser.id;

  return (
    <div
      data-surface-theme={chatTheme}
      className={`w-full h-full flex flex-col uppa-aurora-canvas uppa-theme-surface text-white overflow-hidden font-sans relative ${
        isChatLight ? 'uppa-light-surface' : ''
      }`}
    >
      {/* Top Header */}
      <div className="px-3 py-2.5 sm:px-4 border-b border-white/15 uppa-frosted-bar shrink-0 relative z-20">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <motion.div
              whileHover={{ rotate: -6, scale: 1.06 }}
              whileTap={{ scale: 0.94 }}
              className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FFF19A]/25 via-[#202329]/90 to-[#B7F36B]/15 border-2 border-[#FFF19A]/55 shadow-[0_0_16px_rgba(255,241,154,0.22),inset_0_1px_0_rgba(255,255,255,0.25)] flex items-center justify-center text-[#FFF19A] shrink-0"
            >
              <MessageSquare className="w-4 h-4" />
            </motion.div>
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-xs sm:text-sm font-black bg-gradient-to-r from-white via-white to-[#FFF19A] bg-clip-text text-transparent font-display truncate uppercase tracking-tight">
                Chat Comunitario
              </h2>
              {onOpenInfo && (
                <button
                  type="button"
                  onClick={onOpenInfo}
                  title="Ver funcionalidades del Chat Comunitario"
                  aria-label="Información de Chat Comunitario"
                  className="w-6 h-6 rounded-full bg-white/10 backdrop-blur-md border border-white/25 hover:border-[#FFF19A] text-[#FFF19A] flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all"
                >
                  <Info className="w-3.5 h-3.5" />
                </button>
              )}
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9.5px] font-black bg-gradient-to-r from-[#B7F36B]/20 to-emerald-400/15 text-[#B7F36B] border border-[#B7F36B]/50 shadow-[0_0_12px_rgba(183,243,107,0.2)] shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-[#B7F36B] animate-ping" />
                <span>EN VIVO</span>
              </span>
              <span className="text-[10px] text-[#9299A5] font-mono hidden sm:inline truncate">
                · {filteredMessages.length} mensaje{filteredMessages.length !== 1 ? 's' : ''}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <AnimatePresence>
              {actionNotice && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.9, y: -4, filter: 'blur(6px)' }}
                  animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, scale: 0.9, filter: 'blur(6px)' }}
                  transition={{ duration: 0.2 }}
                  className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-[#FFF5AE] to-[#FFE866] text-[#101114] border border-white/70 shadow-[0_4px_14px_rgba(255,241,154,0.3)] text-[10px] font-black"
                >
                  {actionNotice}
                </motion.div>
              )}
            </AnimatePresence>

            <div className="flex items-center gap-1.5 bg-white/[0.06] backdrop-blur-md px-2 sm:px-2.5 py-1.5 rounded-xl border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] text-xs">
              <img
                src={
                  currentUser.avatarUrl ||
                  `https://api.dicebear.com/7.x/bottts/svg?seed=${currentUser.id || 'usr'}&backgroundColor=101114`
                }
                alt={currentUser.name}
                className="w-5 h-5 rounded-full border border-[#FFF19A]/60 object-cover"
              />
              <span className="hidden min-[420px]:inline font-bold text-white text-[11px] max-w-[74px] sm:max-w-[110px] truncate">
                {currentUser.name}
              </span>
              <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border hidden sm:inline-flex items-center gap-0.5 ${userRoleBadge.bg}`}>
                <CurrentUserRoleIcon className="w-2.5 h-2.5" />
                <span>{userRoleBadge.label}</span>
              </span>
            </div>

            <SmartThemeSwitch
              isLight={isChatLight}
              onToggle={toggleChatTheme}
              compact
              title={
                isChatLight
                  ? 'Chat en modo claro (tocá para volver a oscuro)'
                  : 'Chat en modo oscuro (tocá para pasar a claro)'
              }
            />

            <a
              href="https://www.instagram.com/uppatransportecolaborativo"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => playMicroSound('ui_tap')}
              title="Seguinos en Instagram @uppatransportecolaborativo"
              aria-label="Abrir Instagram de UPPA"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-[#F58529]/20 via-[#DD2A7B]/20 to-[#8134AF]/20 hover:from-[#F58529]/35 hover:via-[#DD2A7B]/35 hover:to-[#8134AF]/35 text-pink-200 hover:text-white border border-pink-400/40 hover:border-pink-300/80 backdrop-blur-md transition-all cursor-pointer flex items-center justify-center shadow-[0_0_12px_rgba(221,42,123,0.18),inset_0_1px_0_rgba(255,255,255,0.18)] active:scale-95 shrink-0"
            >
              <Instagram className="w-4 h-4 shrink-0" />
            </a>

            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/[0.06] backdrop-blur-md hover:bg-white/12 text-[#9299A5] hover:text-white border border-white/20 hover:border-[#FFF19A]/50 transition-all cursor-pointer flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] shrink-0"
              title="Sincronizar mensajes recientes del chat"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-[#FFF19A]' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Intelligent Search & Filter Bar */}
      <div className="px-3 py-2 sm:px-4 border-b border-white/10 bg-[#12151B]/75 backdrop-blur-xl shrink-0 relative z-20">
        <div className="flex items-center gap-1.5 sm:gap-2">
          <div className="relative flex-1 min-w-[110px]">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#9299A5]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar en el chat (ej: 228, Tenaris, chofer...)"
              className="w-full min-h-[40px] pl-8 pr-8 rounded-xl bg-white/[0.06] backdrop-blur-md border-2 border-white/15 text-xs text-white placeholder:text-[#9299A5] focus:outline-none focus:border-[#FFF19A]/80 focus:bg-white/[0.09] focus:shadow-[0_0_16px_rgba(255,241,154,0.16)] transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#9299A5] hover:text-white p-1 cursor-pointer"
                title="Borrar texto de búsqueda"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Canal Dropdown */}
          <div className="relative" ref={channelDropdownRef}>
            <button
              type="button"
              onClick={() => {
                setIsChannelDropdownOpen((prev) => !prev);
                setIsRoleDropdownOpen(false);
              }}
              className={`min-h-[40px] px-2.5 sm:px-3 rounded-xl border-2 text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 ${
                selectedChannel !== 'todos'
                  ? `${currentChannelOption.activePillClass} shadow-[0_4px_14px_rgba(255,255,255,0.14)]`
                  : 'bg-white/[0.06] backdrop-blur-md hover:bg-white/12 text-white border-white/20 hover:border-white/35'
              }`}
              title="Elegir recorrido o canal al que va dirigido tu comentario"
            >
              <span className="text-sm leading-none">{currentChannelOption.icon}</span>
              <span className="text-[10.5px] sm:text-[11px] max-w-[92px] sm:max-w-[135px] truncate">
                {currentChannelOption.shortLabel}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  isChannelDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            <AnimatePresence>
              {isChannelDropdownOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -8, scale: 0.95, filter: 'blur(8px)' }}
                  animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, y: -6, scale: 0.95, filter: 'blur(6px)' }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute right-0 sm:left-0 sm:right-auto top-full mt-1.5 w-72 rounded-2xl uppa-glass-ios p-1.5 z-50"
                >
                  <div className="px-2.5 py-1.5 border-b border-white/10 mb-1 flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#FFF19A] font-mono">
                      Recorrido / Canal
                    </span>
                    <span className="text-[9px] text-[#9299A5]">{CHANNEL_OPTIONS.length} opciones</span>
                  </div>
                  <div className="space-y-0.5 max-h-[300px] overflow-y-auto">
                    {CHANNEL_OPTIONS.map((ch) => {
                      const isSelected = selectedChannel === ch.id;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => {
                            setSelectedChannel(ch.id);
                            setIsChannelDropdownOpen(false);
                          }}
                          title={`Ver y publicar mensajes en ${ch.label}`}
                          className={`w-full text-left px-2.5 py-2 rounded-xl text-xs flex items-center gap-2.5 transition-all cursor-pointer ${
                            isSelected
                              ? `${ch.activePillClass} font-black shadow-sm`
                              : 'text-white hover:bg-white/10 font-semibold'
                          }`}
                        >
                          <span className="text-base">{ch.icon}</span>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate text-[11.5px]">{ch.label}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 shrink-0 stroke-[3]" />}
                            </div>
                            <span className={`text-[9.5px] block truncate ${isSelected ? 'opacity-80' : 'text-[#9299A5]'}`}>
                              {ch.desc}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Rol Dropdown */}
          <div className="relative" ref={roleDropdownRef}>
            <button
              type="button"
              onClick={() => {
                setIsRoleDropdownOpen((prev) => !prev);
                setIsChannelDropdownOpen(false);
              }}
              className={`min-h-[40px] px-2.5 sm:px-3 rounded-xl border-2 text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 ${
                roleFilter !== 'todos'
                  ? 'bg-gradient-to-r from-[#CAFB8D] to-[#9EE84B] text-[#101114] border-white/50 shadow-[0_4px_14px_rgba(183,243,107,0.28)]'
                  : 'bg-white/[0.06] backdrop-blur-md hover:bg-white/12 text-white border-white/20 hover:border-white/35'
              }`}
              title="Filtrar mensajes por rol de usuario"
            >
              <span className="text-sm leading-none">{currentRoleOption.icon}</span>
              <span className="hidden sm:inline text-[11px] max-w-[85px] truncate">
                {currentRoleOption.shortLabel}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  isRoleDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            <AnimatePresence>
              {isRoleDropdownOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -8, scale: 0.95, filter: 'blur(8px)' }}
                  animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, y: -6, scale: 0.95, filter: 'blur(6px)' }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute right-0 top-full mt-1.5 w-60 rounded-2xl uppa-glass-ios p-1.5 z-50"
                >
                  <div className="px-2.5 py-1.5 border-b border-white/10 mb-1 flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#B7F36B] font-mono">
                      Filtrar por Rol
                    </span>
                    <span className="text-[9px] text-[#9299A5]">4 opciones</span>
                  </div>
                  <div className="space-y-0.5">
                    {ROLE_OPTIONS.map((rf) => {
                      const isSelected = roleFilter === rf.id;
                      return (
                        <button
                          key={rf.id}
                          type="button"
                          onClick={() => {
                            setRoleFilter(rf.id);
                            setIsRoleDropdownOpen(false);
                          }}
                          title={`Mostrar mensajes de ${rf.label}`}
                          className={`w-full text-left px-2.5 py-2 rounded-xl text-xs flex items-center gap-2.5 transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-gradient-to-r from-[#CAFB8D] to-[#9EE84B] text-[#101114] font-black shadow-sm'
                              : 'text-white hover:bg-white/10 font-semibold'
                          }`}
                        >
                          <span className="text-base">{rf.icon}</span>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between">
                              <span className="truncate text-[11.5px]">{rf.label}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-[#101114] shrink-0 stroke-[3]" />}
                            </div>
                            <span className={`text-[9.5px] block truncate ${isSelected ? 'text-[#101114]/80' : 'text-[#9299A5]'}`}>
                              {rf.desc}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSelectedChannel('todos');
                setRoleFilter('todos');
                setSearchQuery('');
              }}
              className="min-h-[40px] px-2.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-400/40 backdrop-blur-md text-[11px] font-bold flex items-center gap-1 transition-all shrink-0 cursor-pointer uppa-blur-pop"
              title="Restablecer todos los filtros del chat"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Limpiar</span>
            </button>
          )}
        </div>
      </div>

      {/* Firestore Permission / Sync Notice */}
      {firestoreSyncIssue && (
        <div className="px-3 py-2.5 sm:px-4 bg-amber-500/15 border-b border-amber-400/40 flex items-center justify-between gap-3 text-xs text-amber-100 shrink-0">
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div className="min-w-0 leading-snug">
              <p className="font-black text-[11px] text-amber-200">
                Sincronización bloqueada por reglas de Firestore
                {firestoreSyncIssue.path ? ` (${firestoreSyncIssue.path})` : ''}
              </p>
              <p className="text-[10.5px] text-amber-100/90">
                {firestoreSyncIssue.anonymousAuthBlocked && !firestoreSyncIssue.hasAuthUser
                  ? 'Habilitá el acceso Anónimo en Firebase Authentication o ingresá con Google/Correo, y verificá las reglas en Firestore.'
                  : 'Las reglas publicadas actualmente en Firestore están bloqueando la lectura/escritura comunitaria de mensajes en esa colección.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleManualRefresh}
            className="px-2.5 py-1.5 rounded-lg bg-amber-400 text-[#101114] font-black text-[10.5px] shrink-0 cursor-pointer hover:brightness-95 active:scale-95 transition-all"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Context Event Pin Banner */}
      {activeContextEvent && (
        <div className="p-2.5 bg-gradient-to-r from-[#282419]/85 via-[#202329]/85 to-[#161920]/90 backdrop-blur-xl border-b border-[#FFF19A]/35 px-4 flex items-center justify-between text-xs text-white uppa-blur-motion">
          <div className="flex items-center gap-2 min-w-0">
            <Zap className="w-3.5 h-3.5 text-[#FFF19A] shrink-0" />
            <div className="min-w-0 truncate">
              <span className="truncate">
                Comentando sobre reporte: <strong className="text-[#FFF19A]">{activeContextEvent.title}</strong>
              </span>
              {activeContextEvent.streetAddress && (
                <span className="ml-2 text-[11px] font-bold text-[#B7F36B]">
                  📍 {activeContextEvent.streetAddress}
                </span>
              )}
            </div>
          </div>
          {onClearContextEvent && (
            <button
              type="button"
              onClick={onClearContextEvent}
              className="text-[#9299A5] hover:text-white p-1.5 rounded cursor-pointer shrink-0"
              title="Quitar contexto del reporte"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Message Stream */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4">
        {filteredMessages.length === 0 ? (
          searchQuery ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.96, filter: 'blur(8px)' }}
              animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
              className="text-center text-xs text-[#9299A5] py-16 space-y-3 max-w-sm mx-auto"
            >
              <div className="w-12 h-12 rounded-2xl uppa-frosted-card border-2 border-[#FFF19A]/45 flex items-center justify-center mx-auto text-[#FFF19A]">
                <MessageSquare className="w-6 h-6" />
              </div>
              <h3 className="font-black text-sm text-white uppercase tracking-tight">
                No hay mensajes que coincidan
              </h3>
              <p className="text-[11.5px] leading-relaxed text-[#9299A5]">
                Probá buscando con otra palabra o limpiando el filtro.
              </p>
            </motion.div>
          ) : (
            <div className="h-full min-h-[160px] flex items-center justify-center">
              <div className="w-14 h-14 rounded-2xl uppa-frosted-card flex items-center justify-center text-[#9299A5]/70">
                <MessageSquare className="w-6 h-6" />
              </div>
            </div>
          )
        ) : (
          filteredMessages.map((msg) => {
            const firebaseAuthUid = auth.currentUser?.uid;
            const isMe = Boolean(
              myUid
                ? msg.usuarioId === myUid ||
                  msg.authUid === myUid ||
                  (firebaseAuthUid && msg.authUid === firebaseAuthUid)
                : msg.nombreUsuario === currentUser.name
            );
            const roleInfo = getRoleBadge(msg.rol);
            const RoleIcon = roleInfo.icon;
            const isDriver =
              msg.rol === 'chofer_moto' ||
              msg.rol === 'chofer_auto' ||
              msg.rol === 'chofer_delivery' ||
              msg.rol === 'chofer_flete' ||
              msg.rol === 'driver';
            const cleanDriverPhone = (msg.telefonoContacto || '').replace(/\D/g, '');
            const msgBursts = reactionBursts.filter((b) => b.msgId === msg.id);

            return (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 12, scale: 0.96, filter: 'blur(7px)' }}
                animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
                transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                className={`flex gap-2.5 max-w-full ${isMe ? 'flex-row-reverse' : 'flex-row'} group`}
              >
                <motion.img
                  whileHover={{ scale: 1.08 }}
                  src={
                    msg.avatarUrl ||
                    `https://api.dicebear.com/7.x/bottts/svg?seed=${msg.usuarioId}&backgroundColor=101114`
                  }
                  alt={msg.nombreUsuario}
                  className={`w-8 h-8 rounded-full border shrink-0 bg-[#202329] object-cover mt-0.5 shadow-md ${
                    isMe
                      ? 'border-[#FFF19A]/60 shadow-[0_0_12px_rgba(255,241,154,0.2)]'
                      : isDriver
                      ? 'border-[#B7F36B]/55 shadow-[0_0_12px_rgba(183,243,107,0.18)]'
                      : 'border-white/20'
                  }`}
                />

                <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} max-w-[85%] sm:max-w-[75%]`}>
                  <div className="flex items-center gap-1.5 text-[11px] mb-1 px-1 flex-wrap">
                    <button
                      type="button"
                      className={`font-black cursor-pointer hover:underline ${
                        isMe ? 'text-[#FFF19A]' : 'text-white'
                      }`}
                      onClick={() => handleMention(msg.nombreUsuario)}
                      title={`Mencionar a ${msg.nombreUsuario}`}
                    >
                      {msg.nombreUsuario}
                      {isMe ? ' (Tú)' : ''}
                    </button>
                    <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border backdrop-blur-sm flex items-center gap-0.5 ${roleInfo.bg}`}>
                      <RoleIcon className="w-2.5 h-2.5" />
                      <span>{roleInfo.label}</span>
                    </span>
                    {msg.salaId && msg.salaId !== 'todos' && (() => {
                      const msgChannel = CHANNEL_OPTIONS.find((c) => c.id === msg.salaId);
                      if (!msgChannel) return null;
                      return (
                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-black border backdrop-blur-sm flex items-center gap-1 ${msgChannel.badgeClass}`}>
                          <span>{msgChannel.icon}</span>
                          <span>{msgChannel.shortLabel}</span>
                        </span>
                      );
                    })()}
                    <span className="text-[10px] text-[#9299A5] font-mono flex items-center gap-0.5">
                      <Clock className="w-2.5 h-2.5" />
                      {formatFriendlyTime(msg.enviadoEn)}
                    </span>
                  </div>

                  {msg.replyTo && (
                    <div className="mb-1 px-2.5 py-1.5 rounded-xl bg-white/[0.06] backdrop-blur-md border border-white/10 border-l-2 border-l-[#FFF19A] text-[10px] text-[#9299A5] max-w-full truncate">
                      <strong className="text-[#FFF19A]">@{msg.replyTo.nombreUsuario}: </strong>
                      <span>{msg.replyTo.texto}</span>
                    </div>
                  )}

                  <motion.div
                    whileHover={{ y: -1.5 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                    className={`p-3 rounded-2xl text-xs leading-relaxed relative border backdrop-blur-xl transition-shadow ${
                      isMe
                        ? 'bg-gradient-to-br from-[#2B291E]/85 via-[#22252D]/90 to-[#16181F]/95 text-white border-[#FFF19A]/55 rounded-tr-xs shadow-[inset_0_1px_0_rgba(255,241,154,0.28),0_10px_24px_rgba(0,0,0,0.45)] group-hover:shadow-[inset_0_1px_0_rgba(255,241,154,0.35),0_12px_28px_rgba(255,241,154,0.12)]'
                        : isDriver
                        ? 'bg-gradient-to-br from-[#1F2A23]/82 via-[#20242D]/88 to-[#16181F]/94 text-white border-[#B7F36B]/40 rounded-tl-xs shadow-[inset_0_1px_0_rgba(183,243,107,0.22),0_10px_24px_rgba(0,0,0,0.45)]'
                        : 'bg-gradient-to-br from-[#282D38]/78 via-[#1E222A]/88 to-[#16181F]/94 text-white border-white/18 rounded-tl-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_10px_24px_rgba(0,0,0,0.45)] group-hover:border-white/30'
                    }`}
                  >
                    {/* Floating Emoji Reaction Bursts */}
                    {msgBursts.length > 0 && (
                      <div className="absolute -top-2 left-1/2 -translate-x-1/2 pointer-events-none z-30">
                        {msgBursts.map((burst) => (
                          <span
                            key={burst.id}
                            className="uppa-emoji-burst absolute text-base select-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.75)]"
                            style={
                              {
                                '--burst-x': `${burst.offsetX}px`,
                                animationDelay: `${burst.delayMs}ms`,
                              } as React.CSSProperties
                            }
                          >
                            {burst.emoji}
                          </span>
                        ))}
                      </div>
                    )}

                    {isSafeChatImageUrl(msg.imagenUrl) && (
                      <button
                        type="button"
                        onClick={() =>
                          setLightboxImage({
                            url: msg.imagenUrl!,
                            caption: msg.texto !== '📷 Foto compartida' ? msg.texto : '',
                            author: msg.nombreUsuario,
                          })
                        }
                        title="Tocá para ampliar la foto"
                        className={`block w-full overflow-hidden rounded-xl border border-white/20 bg-black/20 cursor-zoom-in ${
                          msg.texto && msg.texto !== '📷 Foto compartida' ? 'mb-2' : ''
                        }`}
                      >
                        <img
                          src={msg.imagenUrl}
                          alt={msg.texto || `Foto enviada por ${msg.nombreUsuario}`}
                          loading="lazy"
                          className="block max-h-[260px] w-full max-w-[300px] object-cover transition-transform duration-200 hover:scale-[1.02]"
                        />
                      </button>
                    )}

                    {(!isSafeChatImageUrl(msg.imagenUrl) || msg.texto !== '📷 Foto compartida') && (
                      <p className="whitespace-pre-wrap break-words text-[12.5px]">{msg.texto}</p>
                    )}

                    {isDriver && !isMe && (
                      <div className="mt-2.5 pt-2 border-t border-white/10 flex items-center gap-2 flex-wrap">
                        {cleanDriverPhone.length >= 8 && (
                          <a
                            href={`https://wa.me/${cleanDriverPhone}?text=${encodeURIComponent(
                              `Hola ${msg.nombreUsuario}, te escribo desde la app UPPA por tu mensaje en el chat: "${msg.texto}"`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Contactar por WhatsApp a ${msg.nombreUsuario}`}
                            className="px-3 min-h-[36px] rounded-xl uppa-cta-green font-black text-[11px] flex items-center gap-1.5 cursor-pointer"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            <span>Contactar Chofer</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => setReplyingTo({ id: msg.id, nombreUsuario: msg.nombreUsuario, texto: msg.texto })}
                          title={`Responder a ${msg.nombreUsuario} en el chat`}
                          className="px-3 min-h-[36px] rounded-xl bg-white/[0.06] hover:bg-white/12 border border-white/20 text-white text-[11px] font-bold cursor-pointer backdrop-blur-md transition-all"
                        >
                          Responder acá
                        </button>
                      </div>
                    )}

                    {msg.reacciones && Object.keys(msg.reacciones).length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {Object.entries(msg.reacciones).map(([emoji, count]) => (
                          <motion.button
                            key={`${emoji}_${count}`}
                            initial={{ scale: 0.85 }}
                            animate={{ scale: 1 }}
                            whileHover={{ scale: 1.08 }}
                            whileTap={{ scale: 0.9 }}
                            type="button"
                            onClick={() => handleToggleReaction(msg.id, emoji)}
                            title={`Sumar reacción ${emoji}`}
                            className="px-2 py-0.5 rounded-lg bg-white/[0.07] backdrop-blur-md border border-white/20 text-[11px] flex items-center gap-1 hover:border-[#FFF19A] hover:bg-[#FFF19A]/15 transition-colors cursor-pointer"
                          >
                            <span>{emoji}</span>
                            <span className="font-mono text-[10px] text-[#FFF19A] font-bold">{count}</span>
                          </motion.button>
                        ))}
                      </div>
                    )}

                    <div
                      className={`absolute -bottom-3.5 ${
                        isMe ? 'left-2' : 'right-2'
                      } hidden group-hover:flex items-center gap-0.5 uppa-glass-ios px-1.5 py-0.5 rounded-full text-[10px] z-10 uppa-blur-pop`}
                    >
                      <button
                        type="button"
                        onClick={() => setShowReactionPickerForId(showReactionPickerForId === msg.id ? null : msg.id)}
                        className="p-1.5 hover:text-[#FFF19A] text-[#9299A5] cursor-pointer transition-transform hover:scale-110"
                        title="Reaccionar con emoji"
                      >
                        <Smile className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setReplyingTo({ id: msg.id, nombreUsuario: msg.nombreUsuario, texto: msg.texto })}
                        className="p-1.5 hover:text-[#FFF19A] text-[#9299A5] cursor-pointer transition-transform hover:scale-110"
                        title="Responder este mensaje"
                      >
                        <Reply className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMention(msg.nombreUsuario)}
                        className="p-1.5 hover:text-[#B7F36B] text-[#9299A5] cursor-pointer transition-transform hover:scale-110"
                        title={`Mencionar a ${msg.nombreUsuario}`}
                      >
                        <AtSign className="w-3.5 h-3.5" />
                      </button>
                      {isMe ? (
                        <button
                          type="button"
                          onClick={() => handleDelete(msg.id)}
                          className="p-1.5 hover:text-rose-400 text-[#9299A5] cursor-pointer transition-transform hover:scale-110"
                          title="Borrar mi mensaje"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleReport(msg.id)}
                          className="p-1.5 hover:text-[#FFF19A] text-[#9299A5] cursor-pointer transition-transform hover:scale-110"
                          title="Reportar mensaje inapropiado"
                        >
                          <Flag className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <AnimatePresence>
                      {showReactionPickerForId === msg.id && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.85, y: 4, filter: 'blur(6px)' }}
                          animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
                          exit={{ opacity: 0, scale: 0.85, filter: 'blur(6px)' }}
                          transition={{ duration: 0.16 }}
                          className="absolute -bottom-11 left-0 uppa-glass-ios border-2 border-[#FFF19A]/55 p-1.5 rounded-full flex items-center gap-1.5 z-20"
                        >
                          {QUICK_REACTIONS.map((emoji) => (
                            <motion.button
                              key={emoji}
                              whileHover={{ scale: 1.32, y: -2 }}
                              whileTap={{ scale: 0.85 }}
                              type="button"
                              onClick={() => handleToggleReaction(msg.id, emoji)}
                              title={`Reaccionar con ${emoji}`}
                              className="w-7 h-7 rounded-full hover:bg-white/15 flex items-center justify-center text-sm cursor-pointer"
                            >
                              {emoji}
                            </motion.button>
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.div>
                </div>
              </motion.div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Reply Context Bar */}
      <AnimatePresence>
        {replyingTo && (
          <motion.div
            initial={{ opacity: 0, y: 8, filter: 'blur(6px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: 8, filter: 'blur(6px)' }}
            transition={{ duration: 0.18 }}
            className="px-4 py-2 bg-gradient-to-r from-[#2A2618]/85 to-[#1B1E25]/90 backdrop-blur-xl border-t border-[#FFF19A]/45 flex items-center justify-between text-xs text-white"
          >
            <div className="flex items-center gap-2 truncate">
              <Reply className="w-3.5 h-3.5 text-[#FFF19A] shrink-0" />
              <span className="truncate">
                Respondiendo a <strong className="text-[#FFF19A]">@{replyingTo.nombreUsuario}</strong>: "{replyingTo.texto}"
              </span>
            </div>
            <button
              type="button"
              onClick={() => setReplyingTo(null)}
              className="p-1.5 text-[#9299A5] hover:text-white cursor-pointer"
              title="Cancelar respuesta"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Identity & Target Corridor Footer */}
      <div className="px-3 pt-2 pb-1 bg-[#181B22]/85 backdrop-blur-xl border-t border-white/15 flex items-center justify-between gap-2 text-[11px] text-[#9299A5]">
        <div className="flex items-center gap-1.5 min-w-0 truncate">
          <span className="hidden sm:inline">Publicarás como:</span>
          <strong className="text-white font-bold truncate">{currentUser.name}</strong>
          <span className="text-[#FFF19A] shrink-0">({userRoleBadge.label})</span>
        </div>
        <button
          type="button"
          onClick={() => setIsChannelDropdownOpen((prev) => !prev)}
          title="Cambiar el recorrido al que va dirigido tu mensaje"
          className={`px-2 py-0.5 rounded-md border backdrop-blur-md text-[10px] font-black inline-flex items-center gap-1 shrink-0 cursor-pointer transition-all hover:scale-[1.02] ${currentChannelOption.badgeClass}`}
        >
          <Radio className="w-2.5 h-2.5 animate-pulse" />
          <span className="text-[10px] opacity-80">Dirigido a:</span>
          <span>{currentChannelOption.icon}</span>
          <span>{currentChannelOption.shortLabel}</span>
        </button>
      </div>

      {/* Vista previa de foto adjunta antes de enviar */}
      <AnimatePresence>
        {attachedImage && (
          <motion.div
            initial={{ opacity: 0, y: 8, filter: 'blur(6px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: 8, filter: 'blur(6px)' }}
            transition={{ duration: 0.18 }}
            className="px-3 py-2 bg-[#1B1F27]/92 backdrop-blur-xl border-t border-[#FFF19A]/40 flex items-center gap-3 text-xs shrink-0"
          >
            <img
              src={attachedImage.dataUrl}
              alt="Vista previa de foto"
              className="w-12 h-12 rounded-xl object-cover border-2 border-[#FFF19A]/60 shrink-0"
            />
            <div className="flex-1 min-w-0">
              <p className="font-bold text-white text-[12px] truncate">Foto lista para enviar</p>
              <p className="text-[10.5px] text-[#9299A5] font-mono">
                Optimizada · {attachedImage.sizeKb} KB · Podés sumar un comentario
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAttachedImage(null)}
              className="w-8 h-8 rounded-lg bg-white/10 hover:bg-rose-500/25 text-white hover:text-rose-200 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              title="Quitar foto adjunta"
              aria-label="Quitar foto adjunta"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Inputs ocultos de cámara y galería */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handlePhotoFileChange}
        className="hidden"
        aria-hidden="true"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        onChange={handlePhotoFileChange}
        className="hidden"
        aria-hidden="true"
      />

      {/* Input Bar */}
      <form
        onSubmit={handleSendMessage}
        className="p-3 uppa-frosted-bar border-t border-white/10 flex items-center gap-2 shrink-0 relative z-20"
      >
        {/* Herramienta Cámara (Tomar foto o Elegir de galería) */}
        <div className="relative shrink-0" ref={cameraMenuRef}>
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.94 }}
            type="button"
            disabled={isProcessingPhoto || isSending}
            onClick={() => setIsCameraMenuOpen((prev) => !prev)}
            className={`w-[44px] h-[44px] rounded-xl border-2 flex items-center justify-center transition-all cursor-pointer disabled:opacity-50 ${
              attachedImage || isCameraMenuOpen
                ? 'bg-[#B7F36B]/20 border-[#B7F36B] text-[#B7F36B] shadow-[0_0_14px_rgba(183,243,107,0.28)]'
                : 'bg-white/[0.08] border-white/20 text-white hover:border-[#FFF19A] hover:text-[#FFF19A]'
            }`}
            title="Sacar o subir una foto para acompañar tu comentario"
            aria-label="Herramienta cámara para subir foto"
          >
            {isProcessingPhoto ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Camera className="w-5 h-5" />
            )}
          </motion.button>

          <AnimatePresence>
            {isCameraMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: 8, scale: 0.94, filter: 'blur(6px)' }}
                animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
                exit={{ opacity: 0, y: 6, scale: 0.94, filter: 'blur(6px)' }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="absolute bottom-full left-0 mb-2 w-48 rounded-2xl uppa-glass-ios border border-white/25 p-1.5 shadow-2xl z-40"
              >
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-bold text-white hover:bg-white/12 flex items-center gap-2.5 cursor-pointer transition-colors"
                >
                  <Camera className="w-4 h-4 text-[#FFF19A] shrink-0" />
                  <span>Tomar foto</span>
                </button>
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-bold text-white hover:bg-white/12 flex items-center gap-2.5 cursor-pointer transition-colors"
                >
                  <ImageIcon className="w-4 h-4 text-[#B7F36B] shrink-0" />
                  <span>Elegir de galería</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <input
          ref={inputRef}
          type="text"
          maxLength={1500}
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder={
            attachedImage
              ? 'Agregá un comentario opcional para tu foto...'
              : selectedChannel === 'todos'
              ? `Escribí un mensaje visible para toda la comunidad como ${currentUser.name}...`
              : `Escribí tu comentario para ${currentChannelOption.label} como ${currentUser.name}...`
          }
          className={`flex-1 min-w-0 min-h-[44px] px-4 rounded-xl bg-white/[0.06] backdrop-blur-md border-2 text-xs text-white focus:outline-none focus:bg-white/[0.09] placeholder:text-[#9299A5] transition-all ${
            sendPulseActive
              ? 'border-[#B7F36B] shadow-[0_0_20px_rgba(183,243,107,0.3)]'
              : inputText.trim() || attachedImage
              ? 'border-[#FFF19A]/70 shadow-[0_0_18px_rgba(255,241,154,0.16)]'
              : 'border-white/15 focus:border-[#FFF19A]/75'
          }`}
        />
        <motion.button
          whileHover={inputText.trim() || attachedImage ? { scale: 1.04, y: -1 } : undefined}
          whileTap={inputText.trim() || attachedImage ? { scale: 0.94 } : undefined}
          type="submit"
          disabled={(!inputText.trim() && !attachedImage) || isSending || isProcessingPhoto}
          className="min-h-[44px] px-3.5 sm:px-4 rounded-xl uppa-cta-yellow font-black text-xs flex items-center justify-center gap-1.5 transition-all disabled:opacity-40 cursor-pointer group shrink-0"
          title="Publicar mensaje en el chat comunitario"
        >
          <Send className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          <span className="hidden sm:inline">Enviar</span>
        </motion.button>
      </form>

      {/* Visor ampliado de fotos del chat */}
      <AnimatePresence>
        {lightboxImage && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setLightboxImage(null)}
            className="fixed inset-0 z-[120] bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Foto de ${lightboxImage.author}`}
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="absolute top-4 right-4 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-white flex items-center justify-center cursor-pointer transition-colors"
              title="Cerrar vista ampliada"
              aria-label="Cerrar foto"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={lightboxImage.url}
              alt={lightboxImage.caption || `Foto enviada por ${lightboxImage.author}`}
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[80vh] rounded-2xl object-contain shadow-2xl border border-white/15"
            />
            <div
              onClick={(e) => e.stopPropagation()}
              className="mt-3 max-w-lg text-center px-4"
            >
              <p className="text-xs font-bold text-[#FFF19A]">{lightboxImage.author}</p>
              {lightboxImage.caption && (
                <p className="text-xs text-white/90 mt-1 break-words">{lightboxImage.caption}</p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
