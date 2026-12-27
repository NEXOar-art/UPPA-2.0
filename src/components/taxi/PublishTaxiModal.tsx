import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { TaxiListing, PaymentProof, PrestadorServiceType } from '../../types';
import {
  generateActivationCode,
  ActiveDriverSession,
} from '../../services/driverActivationService';
import {
  solicitarHabilitacionChofer,
  activarHabilitacionInmediataChofer,
} from '../../services/realtimeFirebaseService';
import { calculateDriverSafetyIndex } from '../../utils/driverSafety';
import { isValidDni, normalizeDni } from '../../utils/dniPrivacy';
import { normalizeSosPhone } from '../../utils/sosWhatsapp';
import {
  UPPA_SUGGESTED_CITIES,
  BUENOS_AIRES_PROVINCE_CITIES,
  normalizeCityName,
} from '../../utils/cityResolver';
import { playMicroSound } from '../../utils/soundEffects';
import { PoliticasTransporteModal } from './PoliticasTransporteModal';
import { useSurfaceTheme } from '../../hooks/useSurfaceTheme';
import { SmartThemeSwitch } from '../common/SmartThemeSwitch';
import {
  X,
  Copy,
  Check,
  Upload,
  Car,
  Bike,
  Truck,
  Package,
  ShieldCheck,
  ShieldAlert,
  AlertCircle,
  KeyRound,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  CheckCircle2,
  Send,
  FileCheck2,
  Edit3,
  Database,
  Clock,
  PhoneCall,
  MapPin,
  Info,
  MessageCircle,
} from 'lucide-react';

interface PublishTaxiModalProps {
  isOpen: boolean;
  initialTab?: 'transfer' | 'enter-code';
  initialVehicleType?: PrestadorServiceType;
  initialCity?: string;
  onClose: () => void;
  onSubmit: (
    listing: Omit<TaxiListing, 'id' | 'startsAt' | 'endsAt' | 'status' | 'rating' | 'completedRides'>,
    payment: Omit<PaymentProof, 'id' | 'createdAt' | 'status'>
  ) => void;
  onActivateDriverSession?: (session: ActiveDriverSession) => void;
  currentUserId: string;
  currentUserName: string;
  currentUserPhone?: string;
  currentUserSosPhone?: string;
  activePaidEndsAt?: number;
  hasPendingHabilitacion?: boolean;
}

const FLETE_VEHICLE_TYPES = [
  'Camioneta',
  'Utilitario',
  'Camión pequeño',
  'Camión grande',
] as const;

const FLETE_CARGA_TYPES = [
  'Muebles',
  'Electrodomésticos',
  'Materiales de construcción',
  'Mercadería comercial',
  'Mudanzas completas',
  'Motos o bicicletas',
  'Otros',
] as const;

const FLETE_ADDITIONAL_SERVICES = [
  'Carga y descarga',
  'Ayudante incluido',
  'Embalaje',
  'Desarme y armado de muebles',
  'Subida por escalera',
  'Servicio urgente',
] as const;

const MAX_PROOF_IMAGE_BYTES = 80 * 1024; // 80 KB máximo para guardar en base de datos

async function processReceiptImageUnderLimit(file: File): Promise<{
  dataUrl: string;
  finalFile: File;
  sizeBytes: number;
  wasOptimized: boolean;
}> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Por favor seleccioná una imagen válida (JPG, PNG o WebP) del comprobante.');
  }

  const readAsDataUrl = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      reader.readAsDataURL(blob);
    });

  if (file.size <= MAX_PROOF_IMAGE_BYTES) {
    const dataUrl = await readAsDataUrl(file);
    return {
      dataUrl,
      finalFile: file,
      sizeBytes: file.size,
      wasOptimized: false,
    };
  }

  // Optimizar automáticamente imágenes > 60 KB mediante canvas para no superar los 60 KB
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo procesar la imagen del comprobante.'));
      el.src = objectUrl;
    });

    const attempts: Array<{ maxDim: number; quality: number }> = [
      { maxDim: 1080, quality: 0.8 },
      { maxDim: 920, quality: 0.7 },
      { maxDim: 760, quality: 0.6 },
      { maxDim: 620, quality: 0.5 },
      { maxDim: 480, quality: 0.38 },
    ];

    for (const { maxDim, quality } of attempts) {
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round((img.width || 1) * scale));
      const h = Math.max(1, Math.round((img.height || 1) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.drawImage(img, 0, 0, w, h);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
      );

      if (blob && blob.size <= MAX_PROOF_IMAGE_BYTES) {
        const cleanBaseName = file.name.replace(/\.[^.]+$/, '') || 'comprobante';
        const finalFile = new File([blob], `${cleanBaseName}.jpg`, { type: 'image/jpeg' });
        const dataUrl = await readAsDataUrl(blob);
        return {
          dataUrl,
          finalFile,
          sizeBytes: blob.size,
          wasOptimized: true,
        };
      }
    }

    throw new Error(
      'La imagen seleccionada supera los 80 KB permitidos tras optimizar. Probá con una captura o foto más liviana.'
    );
  } finally {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {}
  }
}

const PRESET_TIERS = [
  { hours: 2, price: 6000, label: '2 Horas', badge: 'Turno Corto' },
  { hours: 6, price: 16000, label: '6 Horas', badge: 'Medio Turno' },
  { hours: 12, price: 25000, label: '12 Horas', badge: 'Promoción' },
  { hours: 24, price: 45000, label: '24 Horas', badge: 'Día Completo' },
];

export const PublishTaxiModal: React.FC<PublishTaxiModalProps> = ({
  isOpen,
  initialTab = 'transfer',
  initialVehicleType = 'auto',
  initialCity = '',
  onClose,
  onSubmit,
  onActivateDriverSession,
  currentUserId,
  currentUserName,
  currentUserPhone = '',
  currentUserSosPhone = '',
  activePaidEndsAt = 0,
  hasPendingHabilitacion = false,
}) => {
  const { theme: formTheme, isLight: isFormLight, toggleTheme: toggleFormTheme } = useSurfaceTheme('forms');
  // Transfer Step Form
  const [selectedHours, setSelectedHours] = useState<number>(12);
  const [driverName, setDriverName] = useState('');
  const [driverDni, setDriverDni] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [sosWhatsapp, setSosWhatsapp] = useState('');
  const [serviceMode, setServiceMode] = useState<PrestadorServiceType>('auto');
  const [vehicleModel, setVehicleModel] = useState('');
  const [tipoVehiculoFlete, setTipoVehiculoFlete] = useState<string>('');
  const [tiposCargaFlete, setTiposCargaFlete] = useState<string>('');
  const [selectedServiciosAdicionales, setSelectedServiciosAdicionales] = useState<string[]>([]);
  const serviciosAdicionalesFlete = selectedServiciosAdicionales.join(', ');
  const [patente, setPatente] = useState('');
  const [empresaAseguradora, setEmpresaAseguradora] = useState('');
  const [numeroPoliza, setNumeroPoliza] = useState('');
  const [ciudad, setCiudad] = useState('');
  const [zone, setZone] = useState('');
  const [proofFileName, setProofFileName] = useState<string>('');
  const [copiedAlias, setCopiedAlias] = useState(false);
  const [copiedCbu, setCopiedCbu] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Confort y Capacidad del Servicio
  const [asientos, setAsientos] = useState<number>(4);
  const [aireAcondicionado, setAireAcondicionado] = useState<boolean>(true);
  const [baul, setBaul] = useState<boolean>(true);
  const [aceptaMascotas, setAceptaMascotas] = useState<boolean>(false);
  const [cascoExtra, setCascoExtra] = useState<boolean>(true);
  const [bolsoDelivery, setBolsoDelivery] = useState<boolean>(false);

  // Tipo de vehículo subyacente compatible con reglas de base de datos ('auto' | 'moto')
  const vehicleType: 'auto' | 'moto' =
    serviceMode === 'moto' || serviceMode === 'delivery' ? 'moto' : 'auto';
  const isFleteMode = serviceMode === 'flete';
  const isDeliveryMode = serviceMode === 'delivery';
  const isDirectWhatsappOnly = isFleteMode || isDeliveryMode;

  // Generated code & step state
  const [formStep, setFormStep] = useState<'form' | 'review-payment' | 'submitted'>('form');
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [proofDataUrl, setProofDataUrl] = useState<string | null>(null);
  const [proofSizeBytes, setProofSizeBytes] = useState<number | null>(null);
  const [proofStatusNote, setProofStatusNote] = useState<string | null>(null);
  const [isProcessingProof, setIsProcessingProof] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isActivatingOnClose, setIsActivatingOnClose] = useState(false);
  const [generatedCodeResult, setGeneratedCodeResult] = useState<string | null>(null);
  const [createdHabId, setCreatedHabId] = useState<string | null>(null);
  const [codeSuccessMsg, setCodeSuccessMsg] = useState<string | null>(null);
  const [aceptaPoliticas, setAceptaPoliticas] = useState(false);
  const [isPoliticasOpen, setIsPoliticasOpen] = useState(false);
  const [isStepInfoOpen, setIsStepInfoOpen] = useState(false);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const [nowTs, setNowTs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!isOpen || !activePaidEndsAt || activePaidEndsAt <= Date.now()) return;
    setNowTs(Date.now());
    const timer = setInterval(() => {
      setNowTs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [isOpen, activePaidEndsAt]);

  useEffect(() => {
    scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [formStep]);

  useEffect(() => {
    if (isOpen) {
      setIsStepInfoOpen(false);
      setNowTs(Date.now());
      setFormStep('form');
      setProofPreviewUrl(null);
      setProofDataUrl(null);
      setProofSizeBytes(null);
      setProofStatusNote(null);
      setIsProcessingProof(false);
      setIsSubmitting(false);
      setIsActivatingOnClose(false);
      setGeneratedCodeResult(null);
      setCreatedHabId(null);
      setErrorMsg('');
      setCodeSuccessMsg(null);
      const validDefaultName =
        currentUserName &&
        currentUserName.trim() !== 'Comunidad UPPA' &&
        currentUserName.trim() !== 'Pasajero'
          ? currentUserName.trim()
          : '';
      setDriverName(validDefaultName);
      setDriverDni('');
      setWhatsapp(currentUserPhone || '');
      setSosWhatsapp(currentUserSosPhone || '');
      const resolvedInitMode: PrestadorServiceType =
        initialVehicleType === 'flete' ||
        initialVehicleType === 'delivery' ||
        initialVehicleType === 'moto' ||
        initialVehicleType === 'auto'
          ? initialVehicleType
          : 'auto';
      setServiceMode(resolvedInitMode);
      setVehicleModel('');
      setTipoVehiculoFlete('');
      setTiposCargaFlete('');
      setSelectedServiciosAdicionales([]);
      setPatente('');
      setEmpresaAseguradora('');
      setNumeroPoliza('');
      setCiudad(normalizeCityName(initialCity) || '');
      setZone('');
      setProofFileName('');
      setAsientos(4);
      setAireAcondicionado(true);
      setBaul(true);
      setAceptaMascotas(false);
      setCascoExtra(resolvedInitMode === 'moto');
      setBolsoDelivery(resolvedInitMode === 'delivery');
      setAceptaPoliticas(false);
    }
  }, [isOpen, initialVehicleType, initialCity, currentUserName, currentUserPhone, currentUserSosPhone]);

  if (!isOpen) return null;

  const handleSelectServiceMode = (mode: PrestadorServiceType) => {
    playMicroSound('ui_tap');
    setServiceMode(mode);
    setErrorMsg('');
    if (mode === 'auto') {
      setBolsoDelivery(false);
    } else if (mode === 'moto') {
      setBolsoDelivery(false);
      setCascoExtra(true);
    } else if (mode === 'delivery') {
      setBolsoDelivery(true);
      setCascoExtra(false);
    } else if (mode === 'flete') {
      setBolsoDelivery(false);
    }
  };

  const toggleServicioAdicionalFlete = (option: string) => {
    playMicroSound('ui_tap');
    setSelectedServiciosAdicionales((prev) =>
      prev.includes(option) ? prev.filter((item) => item !== option) : [...prev, option]
    );
  };

  const serviceDisplayLabel =
    serviceMode === 'flete'
      ? 'Flete'
      : serviceMode === 'delivery'
      ? 'Delivery'
      : serviceMode === 'moto'
      ? 'Moto Taxi'
      : 'Auto Taxi';

  const resolvedVehicleDisplay = isFleteMode
    ? tipoVehiculoFlete || 'Flete'
    : vehicleModel.trim();

  const remainingActiveMs = activePaidEndsAt > nowTs ? activePaidEndsAt - nowTs : 0;
  const isTimerActiveLock = remainingActiveMs > 0;
  const isBlockedFromNewPayment = (isTimerActiveLock || hasPendingHabilitacion) && formStep !== 'submitted';

  const formatTimerRemaining = (ms: number) => {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const currentTier = PRESET_TIERS.find((t) => t.hours === selectedHours) || PRESET_TIERS[2];
  const totalAmount = currentTier.price;

  // Cálculo real del índice de seguridad del vehículo según ítems completados
  const currentSafetyIndex = calculateDriverSafetyIndex({
    vehicleType,
    serviceType: serviceMode,
    esFlete: isFleteMode,
    tipoVehiculoFlete,
    tiposCargaFlete,
    serviciosAdicionalesFlete,
    patente,
    empresaAseguradora,
    numeroPoliza,
    asientos,
    aireAcondicionado,
    baul,
    aceptaMascotas,
    cascoExtra,
    bolsoDelivery: serviceMode === 'delivery' ? true : false,
    whatsapp,
  }).percentage;

  const handleCopyAlias = () => {
    navigator.clipboard.writeText('luciaveronicag');
    setCopiedAlias(true);
    setTimeout(() => setCopiedAlias(false), 2000);
  };

  const handleCopyCbu = () => {
    navigator.clipboard.writeText('0000003100020253501840');
    setCopiedCbu(true);
    setTimeout(() => setCopiedCbu(false), 2000);
  };


  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg('');
    setProofStatusNote(null);
    setIsProcessingProof(true);
    try {
      const processed = await processReceiptImageUnderLimit(file);
      setProofFileName(processed.finalFile.name);
      setProofDataUrl(processed.dataUrl);
      setProofPreviewUrl(processed.dataUrl);
      setProofSizeBytes(processed.sizeBytes);
      const kbStr = (processed.sizeBytes / 1024).toFixed(1);
      setProofStatusNote(
        processed.wasOptimized
          ? `Comprobante optimizado (${kbStr} KB) listo para guardar en la base de datos.`
          : `Comprobante cargado (${kbStr} KB) listo para guardar en la base de datos.`
      );
      playMicroSound('ui_tap');
    } catch (err: any) {
      setProofFileName('');
      setProofDataUrl(null);
      setProofPreviewUrl(null);
      setProofSizeBytes(null);
      setErrorMsg(err?.message || 'La imagen del comprobante no pudo procesarse.');
    } finally {
      setIsProcessingProof(false);
    }
  };

  // Paso 1 -> Paso 2: Validar datos personales y del vehículo, y habilitar Alias/CVU + Resumen + Adjuntar Comprobante
  const handleProceedToPaymentAndReview = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMsg('');
    if (isBlockedFromNewPayment) {
      setErrorMsg(
        isTimerActiveLock
          ? 'Ya tenés un servicio abonado activo. Debés esperar a que finalice el temporizador antes de volver a abonar.'
          : 'Ya enviaste una solicitud con comprobante pendiente de habilitación.'
      );
      return;
    }

    const cleanWhatsapp = whatsapp.replace(/\D/g, '');
    if (!driverName.trim()) {
      setErrorMsg('Por favor ingresá tu nombre o apodo para el servicio.');
      return;
    }
    if (!isValidDni(driverDni)) {
      setErrorMsg('Ingresá un DNI válido (7 a 9 dígitos) para validar tu registro de chofer.');
      return;
    }
    if (cleanWhatsapp.length < 8) {
      setErrorMsg('Ingresá un número de WhatsApp válido (mínimo 8 dígitos, ej: 3487 55-2190).');
      return;
    }
    if (isFleteMode) {
      if (!tipoVehiculoFlete.trim()) {
        setErrorMsg('Seleccioná el Tipo de vehículo para tu servicio de Flete.');
        return;
      }
    } else if (!vehicleModel.trim()) {
      setErrorMsg(
        isDeliveryMode
          ? 'Detallá tu vehículo para Delivery (ej: Honda Wave 110 / Bicicleta).'
          : vehicleType === 'moto'
          ? 'Detallá tu vehículo (ej: Moto Honda Titan 150 Roja).'
          : 'Detallá tu vehículo (ej: Chevrolet Corsa Gris 2012).'
      );
      return;
    }
    if (!patente.trim()) {
      setErrorMsg('Por favor ingresá la Patente / Matrícula de tu vehículo.');
      return;
    }
    if (!empresaAseguradora.trim()) {
      setErrorMsg('Ingresá la Empresa Aseguradora del vehículo para el registro verificado.');
      return;
    }
    if (!numeroPoliza.trim()) {
      setErrorMsg('Ingresá el Número de Póliza del seguro del vehículo.');
      return;
    }
    if (isFleteMode) {
      if (!tiposCargaFlete.trim()) {
        setErrorMsg('Seleccioná el Tipo de carga que realizás en Flete.');
        return;
      }
      if (selectedServiciosAdicionales.length === 0) {
        setErrorMsg('Tildá al menos un Servicio adicional disponible en tu Flete.');
        return;
      }
    }
    if (!ciudad.trim()) {
      setErrorMsg('Ingresá la ciudad donde prestás servicio (ej: Campana, Zárate, Escobar).');
      return;
    }
    if (!aceptaPoliticas) {
      setErrorMsg('Debés leer y aceptar la Política & Descargo de UPPA antes de avanzar.');
      return;
    }

    playMicroSound('ui_tap');
    setFormStep('review-payment');
  };

  // Paso 2 -> Final: Guardar datos + imagen del comprobante directamente en Firestore & Administración UPPA
  const handleConfirmFinalSubmission = async () => {
    if (isSubmitting) return;
    setErrorMsg('');
    if (!aceptaPoliticas) {
      setErrorMsg('Debés aceptar la Política & Descargo de UPPA para enviar la solicitud.');
      return;
    }
    if (isBlockedFromNewPayment) {
      setErrorMsg(
        isTimerActiveLock
          ? 'Ya tenés un servicio abonado activo. Esperá a que termine el temporizador para volver a abonar.'
          : 'Ya existe una solicitud con comprobante pendiente de aprobación.'
      );
      return;
    }

    if (!proofDataUrl) {
      setErrorMsg(
        'Por favor adjuntá la imagen del comprobante de transferencia para enviarla a la base de datos.'
      );
      scrollBodyRef.current?.scrollTo({ top: scrollBodyRef.current.scrollHeight, behavior: 'smooth' });
      return;
    }

    const cleanWhatsapp = whatsapp.replace(/\D/g, '');
    const normalizedSosPhone = normalizeSosPhone(sosWhatsapp);
    const cleanPatente = patente.trim().toUpperCase();
    const cleanAseguradora = empresaAseguradora.trim();
    const cleanPoliza = numeroPoliza.trim().toUpperCase();
    const cleanCiudad = normalizeCityName(ciudad) || ciudad.trim();
    const cleanZona = zone.trim() || cleanCiudad || 'Zárate ↔ Campana';
    const formattedWhatsapp = cleanWhatsapp.startsWith('54') ? cleanWhatsapp : `549${cleanWhatsapp}`;

    const finalVehicleModel = isFleteMode
      ? tipoVehiculoFlete.trim() || 'Flete'
      : vehicleModel.trim();
    const isAutoTaxi = serviceMode === 'auto';
    const isMotoTaxi = serviceMode === 'moto';
    const isDeliveryService = serviceMode === 'delivery';

    setIsSubmitting(true);
    try {
      // 1. Generate unique Activation Code
      const generatedCodeObj = generateActivationCode({
        driverName: driverName.trim(),
        vehicleType,
        vehicleModel: finalVehicleModel,
        whatsapp: cleanWhatsapp,
        hours: selectedHours,
      });

      // 2. Register driver request + receipt image in Firestore for Administración UPPA
      const finalProofName = proofFileName || 'comprobante_transferencia.jpg';
      const createdHab = await solicitarHabilitacionChofer({
        driverId: currentUserId || `usr-driver-${Date.now()}`,
        driverName: driverName.trim(),
        dni: normalizeDni(driverDni),
        vehicleType,
        serviceType: serviceMode,
        esFlete: isFleteMode,
        ...(isFleteMode
          ? {
              tipoVehiculoFlete: tipoVehiculoFlete.trim(),
              tiposCargaFlete: tiposCargaFlete.trim(),
              serviciosAdicionalesFlete: serviciosAdicionalesFlete.trim(),
            }
          : {}),
        vehicleModel: finalVehicleModel,
        patente: cleanPatente,
        empresaAseguradora: cleanAseguradora,
        numeroPoliza: cleanPoliza,
        whatsapp: formattedWhatsapp,
        sosTelefono: normalizedSosPhone || undefined,
        ciudad: cleanCiudad,
        zone: cleanZona,
        horas: selectedHours,
        comprobanteUrl: proofDataUrl,
        comprobanteFileName: finalProofName,
        comprobanteSizeBytes: proofSizeBytes || undefined,
        asientos: isAutoTaxi ? asientos : isFleteMode ? 0 : 1,
        aireAcondicionado: isAutoTaxi ? aireAcondicionado : false,
        baul: isFleteMode ? false : baul,
        aceptaMascotas: isAutoTaxi ? aceptaMascotas : false,
        cascoExtra: isMotoTaxi ? cascoExtra : false,
        bolsoDelivery: isDeliveryService ? true : false,
        indiceSeguridad: currentSafetyIndex,
      });
      if (createdHab?.id) setCreatedHabId(createdHab.id);

      // 3. Submit payment proof
      onSubmit(
        {
          userId: currentUserId,
          driverName: driverName.trim(),
          vehicleType,
          serviceType: serviceMode,
          ...(isFleteMode
            ? {
                esFlete: true,
                tipoVehiculoFlete: tipoVehiculoFlete.trim(),
                tiposCargaFlete: tiposCargaFlete.trim(),
                serviciosAdicionalesFlete: serviciosAdicionalesFlete.trim(),
              }
            : {}),
          vehicleModel: finalVehicleModel,
          patente: cleanPatente,
          empresaAseguradora: cleanAseguradora,
          numeroPoliza: cleanPoliza,
          whatsapp: formattedWhatsapp,
          sosTelefono: normalizedSosPhone || undefined,
          ciudad: cleanCiudad,
          zone: cleanZona,
          lat: -34.175 + (Math.random() - 0.5) * 0.03,
          lng: -58.965 + (Math.random() - 0.5) * 0.03,
          hoursPaid: selectedHours,
          activationCode: generatedCodeObj.code,
          asientos: isAutoTaxi ? asientos : isFleteMode ? 0 : 1,
          aireAcondicionado: isAutoTaxi ? aireAcondicionado : false,
          baul: isFleteMode ? false : baul,
          aceptaMascotas: isAutoTaxi ? aceptaMascotas : false,
          cascoExtra: isMotoTaxi ? cascoExtra : false,
          bolsoDelivery: isDeliveryService ? true : false,
          indiceSeguridad: currentSafetyIndex,
        },
        {
          userId: currentUserId,
          userName: driverName.trim(),
          whatsapp: cleanWhatsapp,
          vehicleType,
          vehicleModel: finalVehicleModel,
          zone: cleanZona,
          amount: totalAmount,
          hours: selectedHours,
          proofUrl: proofDataUrl,
          proofFileName: finalProofName,
          alias: 'luciaveronicag',
          activationCode: generatedCodeObj.code,
        }
      );

      playMicroSound('payment_done');
      setGeneratedCodeResult(generatedCodeObj.code);
      setFormStep('submitted');
    } catch (err: any) {
      console.error('Error al registrar solicitud de chofer:', err);
      setErrorMsg(err?.message || 'No se pudo registrar la solicitud. Intentá nuevamente.');
    } finally {
      setIsSubmitting(false);
    }
  };


  const handleEntendidoAndEnable = async () => {
    if (isActivatingOnClose) return;
    setIsActivatingOnClose(true);
    setErrorMsg('');
    const cleanWhatsapp = whatsapp.replace(/\D/g, '');
    const normalizedSosPhone = normalizeSosPhone(sosWhatsapp);
    const formattedWhatsapp = cleanWhatsapp.startsWith('54') ? cleanWhatsapp : `549${cleanWhatsapp}`;
    const finalVehicleModel = isFleteMode
      ? tipoVehiculoFlete.trim() || 'Flete'
      : vehicleModel.trim();
    const isAutoTaxi = serviceMode === 'auto';
    const isMotoTaxi = serviceMode === 'moto';
    const isDeliveryService = serviceMode === 'delivery';
    try {
      const result = await activarHabilitacionInmediataChofer({
        habilitacionId: createdHabId,
        driverId: currentUserId || `usr-driver-${Date.now()}`,
        driverName: driverName.trim() || 'Chofer UPPA',
        dni: normalizeDni(driverDni),
        vehicleType,
        serviceType: serviceMode,
        esFlete: isFleteMode,
        ...(isFleteMode
          ? {
              tipoVehiculoFlete: tipoVehiculoFlete.trim(),
              tiposCargaFlete: tiposCargaFlete.trim(),
              serviciosAdicionalesFlete: serviciosAdicionalesFlete.trim(),
            }
          : {}),
        vehicleModel: finalVehicleModel,
        patente: patente.trim().toUpperCase(),
        empresaAseguradora: empresaAseguradora.trim(),
        numeroPoliza: numeroPoliza.trim().toUpperCase(),
        whatsapp: formattedWhatsapp,
        sosTelefono: normalizedSosPhone || undefined,
        ciudad: normalizeCityName(ciudad) || ciudad.trim(),
        zone: zone.trim() || normalizeCityName(ciudad) || ciudad.trim() || 'Zárate ↔ Campana',
        horas: selectedHours,
        activationCode: generatedCodeResult || undefined,
        comprobanteUrl: proofDataUrl || undefined,
        comprobanteFileName: proofFileName || 'comprobante_transferencia.jpg',
        comprobanteSizeBytes: proofSizeBytes || undefined,
        asientos: isAutoTaxi ? asientos : isFleteMode ? 0 : 1,
        aireAcondicionado: isAutoTaxi ? aireAcondicionado : false,
        baul: isFleteMode ? false : baul,
        aceptaMascotas: isAutoTaxi ? aceptaMascotas : false,
        cascoExtra: isMotoTaxi ? cascoExtra : false,
        bolsoDelivery: isDeliveryService ? true : false,
        indiceSeguridad: currentSafetyIndex,
      });
      onActivateDriverSession?.(result.session);
      onClose();
    } catch (err: any) {
      console.error('Error al habilitar chofer al cerrar:', err);
      setErrorMsg(err?.message || 'No se pudo completar la habilitación inmediata. Intentá nuevamente.');
    } finally {
      setIsActivatingOnClose(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[95] flex items-center justify-center p-2.5 sm:p-4 bg-[#101114]/90 backdrop-blur-md animate-in fade-in duration-200">
      <div
        data-surface-theme={formTheme}
        className={`w-full max-w-lg bg-[#202329] border-2 border-[#FFF19A]/40 rounded-2xl sm:rounded-3xl p-4 sm:p-5 md:p-6 text-white shadow-[6px_6px_0px_rgba(0,0,0,0.65)] relative overflow-hidden flex flex-col max-h-[92dvh] sm:max-h-[90dvh] uppa-theme-surface ${
          isFormLight ? 'uppa-light-surface' : ''
        }`}
      >
        {/* Minimalist Top Bar */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10 shrink-0 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#101114] border-2 border-[#B7F36B]/50 flex items-center justify-center text-[#B7F36B] shrink-0">
              {isFleteMode ? (
                <Truck className="w-5 h-5" />
              ) : isDeliveryMode ? (
                <Package className="w-5 h-5" />
              ) : vehicleType === 'moto' ? (
                <Bike className="w-5 h-5" />
              ) : (
                <Car className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black text-white font-display leading-tight truncate tracking-tight">
                Habilitación de Chofer
              </h2>
              <p className="text-[11px] text-[#9299A5] truncate">
                Registro verificado de prestador UPPA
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
              onClick={() => setIsStepInfoOpen((prev) => !prev)}
              aria-label="Información de Habilitación de Chofer"
              aria-expanded={isStepInfoOpen}
              title="PASO 1 · CARGAR DATOS PERSONALES Y VEHÍCULO — Completá tus datos y luego se habilitarán el Alias, CVU y resumen para adjuntar tu comprobante"
              className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                isStepInfoOpen
                  ? 'bg-[#FFF19A] border-[#FFF19A] text-[#101114]'
                  : 'bg-[#101114] border-[#FFF19A]/50 hover:border-[#FFF19A] text-[#FFF19A]'
              }`}
            >
              <Info className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setIsPoliticasOpen(true)}
              aria-label="Políticas & Descargo"
              title="Ver Política y Descargo de Responsabilidad"
              className="w-8 h-8 rounded-lg bg-[#101114] border border-[#FFF19A]/50 hover:border-[#FFF19A] text-[#FFF19A] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <ShieldAlert className="w-4 h-4" />
            </button>

            <button
              type="button"
              disabled={isActivatingOnClose}
              onClick={formStep === 'submitted' ? handleEntendidoAndEnable : onClose}
              title="Cerrar ventana de habilitación de chofer"
              aria-label="Cerrar"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#101114] hover:bg-[#101114]/80 border border-white/15 text-[#9299A5] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-50"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Detalle desplegable del icono de información */}
        {isStepInfoOpen && (
          <div className="mt-2.5 py-2.5 px-3 rounded-xl bg-[#101114] border border-[#FFF19A]/45 text-center space-y-0.5 shrink-0 animate-in fade-in duration-150 relative">
            <button
              type="button"
              onClick={() => setIsStepInfoOpen(false)}
              aria-label="Cerrar información"
              className="absolute top-2 right-2 w-6 h-6 rounded-md bg-white/5 hover:bg-white/10 text-[#9299A5] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            <h3 className="text-[11px] sm:text-xs font-black text-[#FFF19A] tracking-wider uppercase font-display flex items-center justify-center gap-1.5 pr-6">
              <Sparkles className="w-3.5 h-3.5 text-[#FFF19A] shrink-0" />
              <span>PASO 1 · CARGAR DATOS PERSONALES Y VEHÍCULO</span>
            </h3>
            <p className="text-[10.5px] text-[#9299A5] leading-snug">
              Completá tus datos y luego se habilitarán el Alias, CVU y resumen para adjuntar tu comprobante
            </p>
          </div>
        )}

        {/* Título dinámico del Paso 2 */}
        {!isBlockedFromNewPayment && formStep === 'review-payment' && (
          <div className="py-2.5 px-3 rounded-xl bg-[#101114] border-2 border-[#B7F36B]/55 text-center my-3 shrink-0 space-y-0.5">
            <h3 className="text-xs sm:text-sm font-black text-[#B7F36B] tracking-wider uppercase font-display flex items-center justify-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#B7F36B]" />
              <span>PASO 2 · TRANSFERIR, VERIFICAR DATOS Y ENVIAR</span>
            </h3>
            <p className="text-[10px] text-[#9299A5]">
              Revisá todo lo que vas a mandar, realizá la transferencia y adjuntá el comprobante
            </p>
          </div>
        )}

        {/* Error / Success message */}
        {errorMsg && (
          <div className="mt-3 mb-1 p-3 rounded-xl bg-rose-500/15 border-2 border-rose-400/50 text-rose-200 text-xs flex items-center gap-2 shrink-0">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {codeSuccessMsg && (
          <div className="mt-3 mb-1 p-3 rounded-xl bg-[#B7F36B]/15 border-2 border-[#B7F36B]/50 text-[#B7F36B] text-xs flex items-center gap-2 shrink-0">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{codeSuccessMsg}</span>
          </div>
        )}

        {/* Scrollable Form Content */}
        <div ref={scrollBodyRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain pr-1 pt-3">
          {isBlockedFromNewPayment ? (
            <div className="py-5 space-y-4 text-center animate-in fade-in duration-200">
              <div className="w-14 h-14 rounded-2xl bg-[#FFF19A]/15 border-2 border-[#FFF19A] text-[#FFF19A] mx-auto flex items-center justify-center">
                <Clock className="w-7 h-7" />
              </div>

              <div className="space-y-1.5">
                <h3 className="text-base font-black text-white">
                  {isTimerActiveLock
                    ? 'Ya Tenés un Servicio Abonado Activo'
                    : 'Solicitud y Comprobante Ya Enviados'}
                </h3>
                <p className="text-xs text-[#9299A5] max-w-sm mx-auto leading-relaxed">
                  {isTimerActiveLock
                    ? 'Actualmente estás prestando servicio con tu temporizador en curso. No podés volver a abonar ni superponer peticiones hasta que finalice la duración actual.'
                    : 'Ya enviaste tus datos y la imagen del comprobante a la base de datos. Tu solicitud está pendiente de habilitación por el Administrador y no se pueden superponer peticiones.'}
                </p>
              </div>

              {isTimerActiveLock && (
                <div className="p-3.5 rounded-2xl bg-[#101114] border-2 border-[#B7F36B]/55 max-w-xs mx-auto space-y-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-[#9299A5] block">
                    Tiempo Restante del Temporizador
                  </span>
                  <span className="text-2xl font-mono font-black text-[#B7F36B] tracking-widest">
                    {formatTimerRemaining(remainingActiveMs)}
                  </span>
                </div>
              )}

              <div className="pt-1 max-w-sm mx-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full min-h-[44px] py-2.5 px-5 rounded-xl bg-[#101114] hover:bg-white/5 text-white border-2 border-white/20 text-xs font-black transition-all cursor-pointer active:scale-95"
                >
                  Entendido / Cerrar
                </button>
              </div>
            </div>
          ) : formStep === 'submitted' && generatedCodeResult ? (
            <div className="py-3 space-y-3.5 animate-in fade-in duration-200 text-center">
              <div className="w-14 h-14 rounded-2xl bg-[#B7F36B]/15 border-2 border-[#B7F36B] text-[#B7F36B] mx-auto flex items-center justify-center">
                <CheckCircle2 className="w-7 h-7" />
              </div>

              <div>
                <h3 className="text-base font-black text-white">
                  ¡Datos y Comprobante Guardados en Base de Datos!
                </h3>
                <p className="text-xs text-[#9299A5] mt-1 max-w-sm mx-auto leading-relaxed">
                  Tu ficha y la imagen del comprobante ya quedaron registrados para <strong className="text-white">Administración UPPA</strong>. Presioná <strong className="text-[#B7F36B]">Entendido / Cerrar</strong> para habilitar tu servicio al instante{isDirectWhatsappOnly ? ' y comenzar a recibir contactos directos por WhatsApp (sin proceso de viaje).' : ' y comenzar a ver solicitudes de pasajeros.'}
                </p>
              </div>

              {/* Resumen Real del Prestador */}
              <div className="p-3.5 rounded-2xl bg-[#101114] border-2 border-white/15 max-w-sm mx-auto text-left space-y-2 text-xs">
                <div className="flex justify-between text-white">
                  <span className="text-[#9299A5]">Prestador:</span>
                  <span className="font-bold text-white">{driverName}</span>
                </div>
                <div className="flex justify-between text-white">
                  <span className="text-[#9299A5]">DNI (privado):</span>
                  <span className="font-mono font-bold text-[#FFF19A]">{normalizeDni(driverDni)}</span>
                </div>
                <div className="flex justify-between text-white gap-2">
                  <span className="text-[#9299A5] shrink-0">Servicio y Vehículo:</span>
                  <span className="font-bold text-[#B7F36B] text-right">
                    {serviceDisplayLabel} ({resolvedVehicleDisplay})
                  </span>
                </div>
                {isFleteMode && (
                  <>
                    <div className="flex justify-between text-white gap-2">
                      <span className="text-[#9299A5] shrink-0">Tipos de carga:</span>
                      <span className="font-bold text-white text-right">{tiposCargaFlete}</span>
                    </div>
                    <div className="flex justify-between text-white gap-2">
                      <span className="text-[#9299A5] shrink-0">Servicios adicionales:</span>
                      <span className="font-bold text-[#FFF19A] text-right">{serviciosAdicionalesFlete}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between text-white items-center">
                  <span className="text-[#9299A5]">Patente / Matrícula:</span>
                  <span className="font-mono font-black text-[#101114] uppercase bg-white px-2 py-0.5 rounded border border-[#9299A5]">
                    {patente.toUpperCase()}
                  </span>
                </div>
                <div className="flex justify-between text-white gap-2">
                  <span className="text-[#9299A5] shrink-0">Seguro Vehicular:</span>
                  <span className="font-bold text-white text-right">
                    {empresaAseguradora.trim()} · Póliza{' '}
                    <span className="font-mono text-[#B7F36B]">{numeroPoliza.trim().toUpperCase()}</span>
                  </span>
                </div>
                <div className="flex justify-between text-white">
                  <span className="text-[#9299A5]">Ciudad donde prestás servicio:</span>
                  <span className="font-bold text-[#FFF19A]">{normalizeCityName(ciudad) || ciudad.trim()}</span>
                </div>
                <div className="flex justify-between text-white">
                  <span className="text-[#9299A5]">Índice de Seguridad / Confort:</span>
                  <span className="font-black text-[#B7F36B] font-mono">
                    {currentSafetyIndex}%{isDeliveryMode ? ' · Delivery' : isFleteMode ? ' · Flete' : ''}
                  </span>
                </div>
                <div className="flex justify-between text-white">
                  <span className="text-[#9299A5]">Tiempo Solicitado:</span>
                  <span className="font-black text-[#FFF19A]">{selectedHours} Horas (${totalAmount.toLocaleString('es-AR')} ARS)</span>
                </div>
                <div className="flex justify-between text-white">
                  <span className="text-[#9299A5]">WhatsApp de contacto:</span>
                  <span className="font-mono text-white">+{whatsapp.replace(/\D/g, '')}</span>
                </div>
                {normalizeSosPhone(sosWhatsapp) && (
                  <div className="flex justify-between text-white">
                    <span className="text-red-300 font-bold">WhatsApp SOS (Emergencia):</span>
                    <span className="font-mono font-bold text-red-300">
                      +{normalizeSosPhone(sosWhatsapp)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-white">
                  <span className="text-[#9299A5]">Comprobante en BD:</span>
                  <span className="font-semibold text-[#B7F36B] truncate max-w-[180px]">
                    {proofFileName || 'comprobante_transferencia.jpg'}
                  </span>
                </div>
                <div className="flex justify-between text-white pt-1.5 border-t border-white/10 gap-2">
                  <span className="text-[#9299A5] shrink-0">Estado al cerrar:</span>
                  <span className="text-[#B7F36B] font-black text-right">
                    Habilitación Inmediata ({createdHabId || 'Activa'})
                  </span>
                </div>
              </div>

              {/* Comprobante Guardado en Base de Datos */}
              <div className="max-w-sm mx-auto space-y-2">
                {proofPreviewUrl && (
                  <div className="p-2.5 rounded-xl bg-[#101114] border-2 border-[#B7F36B]/55 flex items-center gap-3 text-left">
                    <img
                      src={proofPreviewUrl}
                      alt="Comprobante guardado en base de datos"
                      className="w-14 h-14 rounded-lg object-cover border border-[#B7F36B] shrink-0"
                    />
                    <div className="min-w-0 flex-1 text-[11px]">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#B7F36B]/15 border border-[#B7F36B]/40 text-[#B7F36B] font-black text-[9.5px] mb-1">
                        <Database className="w-3 h-3" />
                        <span>✓ Guardado en Base de Datos UPPA</span>
                      </span>
                      <span className="font-bold text-white block truncate">{proofFileName}</span>
                      <span className="text-[#9299A5] font-mono text-[10px]">
                        {proofSizeBytes ? `${(proofSizeBytes / 1024).toFixed(1)} KB` : 'Imagen adjunta'}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="p-3.5 rounded-2xl bg-[#101114] border border-[#B7F36B]/35 text-[11px] text-[#9299A5] max-w-sm mx-auto text-left space-y-1.5">
                <div className="flex items-center gap-2 font-black text-[#B7F36B]">
                  <ShieldCheck className="w-4 h-4 text-[#B7F36B] shrink-0" />
                  <span>Activación Rápida + Ficha Visible en Admin UPPA</span>
                </div>
                <p className="text-[#9299A5] text-[11px] leading-relaxed">
                  Al tocar <strong className="text-white">Entendido / Cerrar</strong> quedarás habilitado de inmediato como <strong className="text-[#B7F36B]">Disponible</strong>{' '}
                  {isDirectWhatsappOnly
                    ? 'con comunicación directa por WhatsApp (sin proceso de viaje),'
                    : 'para aceptar solicitudes de pasajeros,'}{' '}
                  mientras tu ficha y comprobante quedan visibles en <strong className="text-white">Administración UPPA</strong>.
                </p>
              </div>

              <div className="pt-2 max-w-sm mx-auto">
                <button
                  type="button"
                  disabled={isActivatingOnClose}
                  onClick={handleEntendidoAndEnable}
                  title="Habilitar tu servicio de chofer al instante y volver a la aplicación"
                  className="w-full min-h-[46px] py-2.5 px-5 rounded-xl uppa-cta-green text-xs font-black uppercase tracking-wider transition-all cursor-pointer active:scale-95 disabled:opacity-60"
                >
                  {isActivatingOnClose ? 'Habilitando Chofer...' : 'Entendido / Cerrar'}
                </button>
              </div>
            </div>
          ) : formStep === 'review-payment' ? (
            <div className="space-y-3.5 animate-in fade-in duration-200">
              {/* 1. Datos Bancarios Habilitados después de apretar "Enviar Solicitud y Adjuntar Comprobante" */}
              <div className="p-3.5 rounded-2xl bg-[#101114] border-2 border-[#FFF19A]/60 space-y-2.5 shadow-[0_0_20px_rgba(255,241,154,0.12)]">
                <div className="flex items-center justify-between text-xs pb-1 border-b border-white/10">
                  <span className="text-[#FFF19A] font-black uppercase tracking-wide">
                    Datos Habilitados para Transferir
                  </span>
                  <span className="text-sm font-black text-[#B7F36B] font-mono">
                    ${totalAmount.toLocaleString('es-AR')} ARS
                  </span>
                </div>

                <div className="flex items-center justify-between p-2 rounded-xl bg-[#202329] border border-white/10 gap-2">
                  <div className="text-xs truncate">
                    <span className="text-[#9299A5] font-mono text-[11px]">Alias:</span>{' '}
                    <strong className="text-[#B7F36B] font-mono font-black tracking-wider">luciaveronicag</strong>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyAlias}
                    title="Copiar Alias bancario luciaveronicag"
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-[#FFF19A] hover:bg-[#fff5b8] text-[#101114] text-[11px] font-black flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                  >
                    {copiedAlias ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedAlias ? 'Copiado' : 'Copiar Alias'}</span>
                  </button>
                </div>

                <div className="flex items-center justify-between p-2 rounded-xl bg-[#202329] border border-white/10 gap-2">
                  <div className="text-xs truncate max-w-[240px]">
                    <span className="text-[#9299A5] font-mono text-[11px]">CVU:</span>{' '}
                    <span className="text-white font-mono text-[11px] font-bold">0000003100020253501840</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyCbu}
                    title="Copiar CVU 0000003100020253501840"
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-[#101114] hover:bg-white/10 border border-white/15 text-white text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                  >
                    {copiedCbu ? <Check className="w-3 h-3 text-[#B7F36B]" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedCbu ? 'Copiado' : 'Copiar CVU'}</span>
                  </button>
                </div>

                <div className="text-xs text-[#9299A5] font-medium px-1">
                  Titular: <strong className="text-white">Lucia Veronica Gimenez</strong>
                </div>
              </div>

              {/* 2. Vista Previa Completa de Todos los Datos Cargados para que el Prestador Vea lo que Va a Mandar */}
              <div className="p-3.5 rounded-2xl bg-[#101114] border-2 border-white/15 space-y-2 text-xs">
                <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
                  <span className="text-[11px] font-black uppercase tracking-wider text-white flex items-center gap-1.5">
                    <FileCheck2 className="w-3.5 h-3.5 text-[#FFF19A]" />
                    <span>Resumen de Datos a Enviar</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      playMicroSound('ui_tap');
                      setFormStep('form');
                    }}
                    className="text-[11px] font-bold text-[#FFF19A] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>Editar datos</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11.5px]">
                  <div className="p-2 rounded-xl bg-[#202329] border border-white/5">
                    <span className="text-[#9299A5] block text-[10px]">Nombre / Apodo</span>
                    <strong className="text-white">{driverName.trim()}</strong>
                  </div>
                  <div className="p-2 rounded-xl bg-[#202329] border border-white/5">
                    <span className="text-[#9299A5] block text-[10px]">DNI (Privado hasta aceptar viaje)</span>
                    <strong className="text-[#FFF19A] font-mono">{normalizeDni(driverDni)}</strong>
                  </div>
                  <div className="p-2 rounded-xl bg-[#202329] border border-white/5">
                    <span className="text-[#9299A5] block text-[10px]">WhatsApp de Contacto</span>
                    <strong className="text-white font-mono">{whatsapp.trim()}</strong>
                  </div>
                  <div className="p-2 rounded-xl bg-[#202329] border border-red-500/25">
                    <span className="text-red-300 block text-[10px]">WhatsApp SOS (Opcional)</span>
                    <strong className="text-white font-mono">
                      {normalizeSosPhone(sosWhatsapp) ? `+${normalizeSosPhone(sosWhatsapp)}` : 'Sin configurar'}
                    </strong>
                  </div>
                  <div className="p-2 rounded-xl bg-[#202329] border border-white/5">
                    <span className="text-[#9299A5] block text-[10px]">Servicio y Vehículo</span>
                    <strong className="text-[#B7F36B]">
                      {serviceDisplayLabel} · {resolvedVehicleDisplay}
                    </strong>
                  </div>
                  <div className="p-2 rounded-xl bg-[#202329] border border-white/5">
                    <span className="text-[#9299A5] block text-[10px]">Patente / Matrícula</span>
                    <strong className="font-mono uppercase text-[#FFF19A]">{patente.trim().toUpperCase()}</strong>
                  </div>
                  <div className="p-2 rounded-xl bg-[#202329] border border-white/5">
                    <span className="text-[#9299A5] block text-[10px]">Empresa Aseguradora</span>
                    <strong className="text-white">{empresaAseguradora.trim()}</strong>
                  </div>
                  <div className="p-2 rounded-xl bg-[#202329] border border-white/5">
                    <span className="text-[#9299A5] block text-[10px]">Número de Póliza</span>
                    <strong className="font-mono uppercase text-[#B7F36B]">{numeroPoliza.trim().toUpperCase()}</strong>
                  </div>
                  {isFleteMode && (
                    <>
                      <div className="p-2 rounded-xl bg-[#202329] border border-[#B7F36B]/30">
                        <span className="text-[#B7F36B] block text-[10px]">Tipos de carga</span>
                        <strong className="text-white">{tiposCargaFlete}</strong>
                      </div>
                      <div className="p-2 rounded-xl bg-[#202329] border border-[#FFF19A]/30">
                        <span className="text-[#FFF19A] block text-[10px]">Servicios adicionales</span>
                        <strong className="text-white">{serviciosAdicionalesFlete}</strong>
                      </div>
                    </>
                  )}
                  <div className="p-2 rounded-xl bg-[#202329] border border-[#FFF19A]/30">
                    <span className="text-[#FFF19A] block text-[10px]">Ciudad del Servicio</span>
                    <strong className="text-white">{normalizeCityName(ciudad) || ciudad.trim()}</strong>
                  </div>
                  <div className="p-2 rounded-xl bg-[#202329] border border-white/5">
                    <span className="text-[#9299A5] block text-[10px]">Zona / Barrio Habitual</span>
                    <strong className="text-white">{zone.trim() || normalizeCityName(ciudad) || ciudad.trim()}</strong>
                  </div>
                  <div className="p-2 rounded-xl bg-[#202329] border border-white/5 sm:col-span-2">
                    <span className="text-[#9299A5] block text-[10px]">Turno y Seguridad</span>
                    <strong className="text-white">
                      {selectedHours}h (${totalAmount.toLocaleString('es-AR')}) · Seg. {currentSafetyIndex}%
                    </strong>
                  </div>
                </div>

                <div className="px-2.5 py-1.5 rounded-xl bg-[#202329]/80 border border-white/5 text-[10.5px] text-[#9299A5] flex flex-wrap gap-x-3 gap-y-1">
                  {isFleteMode ? (
                    <>
                      <span className="text-[#B7F36B] font-black">🚚 Flete directo por WhatsApp (sin proceso de viaje)</span>
                      <span>Vehículo: <strong className="text-white">{tipoVehiculoFlete}</strong></span>
                      <span>Carga: <strong className="text-white">{tiposCargaFlete}</strong></span>
                      <span>Adicional: <strong className="text-white">{serviciosAdicionalesFlete}</strong></span>
                    </>
                  ) : isDeliveryMode ? (
                    <>
                      <span className="text-[#B7F36B] font-black">
                        🎒 Bolso/Mochila Delivery: Sí (+40% · Directo por WhatsApp, sin proceso de viaje)
                      </span>
                      <span>Baúl/Portaequipaje: <strong className="text-white">{baul ? 'Sí' : 'No'}</strong></span>
                    </>
                  ) : serviceMode === 'auto' ? (
                    <>
                      <span>Asientos: <strong className="text-white">{asientos}</strong></span>
                      <span>Aire: <strong className="text-white">{aireAcondicionado ? 'Sí' : 'No'}</strong></span>
                      <span>Baúl: <strong className="text-white">{baul ? 'Sí' : 'No'}</strong></span>
                      <span>Mascotas: <strong className="text-white">{aceptaMascotas ? 'Sí' : 'No'}</strong></span>
                    </>
                  ) : (
                    <>
                      <span>Casco extra: <strong className="text-white">{cascoExtra ? 'Sí' : 'No'}</strong></span>
                      <span>Baúl/Portaequipaje: <strong className="text-white">{baul ? 'Sí' : 'No'}</strong></span>
                    </>
                  )}
                </div>
              </div>

              {/* 3. Adjuntar Comprobante (Se envía directo a la Base de Datos) */}
              <div className="p-3.5 rounded-2xl bg-[#101114] border-2 border-[#B7F36B]/50 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-black text-white flex items-center gap-1.5">
                    <Database className="w-4 h-4 text-[#B7F36B]" />
                    <span>Adjuntar Comprobante (Base de Datos) *</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-[#FFF19A]/15 border border-[#FFF19A]/40 text-[#FFF19A] text-[10px] font-mono font-bold">
                    {proofSizeBytes
                      ? `${(proofSizeBytes / 1024).toFixed(1)} KB · En BD ✓`
                      : 'Obligatorio · máx. 80 KB'}
                  </span>
                </div>

                <label
                  title="Seleccionar imagen del comprobante de transferencia para guardar en la base de datos"
                  className={`w-full min-h-[60px] px-3 py-2.5 rounded-xl bg-[#202329] hover:bg-white/10 border-2 border-dashed ${
                    proofPreviewUrl ? 'border-[#B7F36B]' : 'border-[#FFF19A]/60 hover:border-[#FFF19A]'
                  } text-xs flex items-center justify-between gap-2 cursor-pointer transition-all`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {proofPreviewUrl ? (
                      <img
                        src={proofPreviewUrl}
                        alt="Vista previa comprobante"
                        className="w-12 h-12 rounded-lg object-cover border border-[#B7F36B] shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-[#101114] border border-white/15 flex items-center justify-center text-[#FFF19A] shrink-0">
                        <Upload className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <span className="block font-bold text-white truncate">
                        {isProcessingProof
                          ? 'Optimizando imagen para base de datos...'
                          : proofFileName || 'Tocar para subir imagen del comprobante'}
                      </span>
                      <span className="block text-[10px] text-[#9299A5]">
                        {proofStatusNote ||
                          'Se guarda directo en la base de datos para el Administrador (sin enviarlo por WhatsApp)'}
                      </span>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-[#FFF19A] text-[#101114] font-black text-[10.5px] shrink-0">
                    {proofFileName ? 'Cambiar' : 'Subir'}
                  </span>
                  <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
                </label>

                <div className="px-2.5 py-2 rounded-xl bg-[#202329]/80 border border-[#B7F36B]/25 text-[10.5px] text-[#9299A5] flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#B7F36B] shrink-0" />
                  <span>
                    Al confirmar, la imagen y todos tus datos se envían a <strong className="text-white">Administración UPPA</strong> para que puedan ver tu comprobante y habilitarte.
                  </span>
                </div>

                {/* 4. Acciones Finales */}
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      playMicroSound('ui_tap');
                      setFormStep('form');
                    }}
                    className="sm:w-1/3 min-h-[46px] px-3 py-2.5 rounded-xl bg-[#202329] hover:bg-white/10 border border-white/20 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Volver</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSubmitting || isProcessingProof || !proofDataUrl}
                    onClick={handleConfirmFinalSubmission}
                    title={
                      !proofDataUrl
                        ? 'Subí primero la imagen del comprobante para habilitar el envío'
                        : 'Enviar todos los datos y la imagen del comprobante a la base de datos de Administración UPPA'
                    }
                    className={`sm:w-2/3 min-h-[46px] px-4 py-2.5 font-black text-xs uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 transition-all ${
                      isSubmitting || isProcessingProof || !proofDataUrl
                        ? 'bg-[#202329] border border-white/15 text-[#9299A5] cursor-not-allowed opacity-60'
                        : 'uppa-cta-green cursor-pointer'
                    }`}
                  >
                    <Send className="w-4 h-4 shrink-0" />
                    <span>
                      {isSubmitting
                        ? 'Enviando Datos + Comprobante...'
                        : isProcessingProof
                        ? 'Cargando Comprobante...'
                        : 'Enviar Todos los Datos + Comprobante'}
                    </span>
                  </button>
                </div>
                {!proofDataUrl && !isProcessingProof && (
                  <p className="text-[10.5px] text-amber-300/90 text-center sm:text-right font-semibold">
                    Cargá la imagen del comprobante para habilitar el botón de envío.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <form onSubmit={handleProceedToPaymentAndReview} noValidate className="space-y-3.5">
              {/* Vehicle / Service Type Choice (4 servicios explícitos) */}
              <div>
                <label className="block text-[11px] font-bold text-[#9299A5] mb-1.5 uppercase tracking-wider">
                  Tipo de Servicio a Prestar
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectServiceMode('auto')}
                    title="Seleccionar servicio Auto Taxi (con proceso de viaje)"
                    className={`min-h-[44px] px-2.5 py-2 rounded-xl border-2 text-center font-black text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      serviceMode === 'auto'
                        ? 'bg-[#FFF19A] border-[#FFF19A] text-[#101114] shadow-[3px_3px_0px_rgba(0,0,0,0.5)]'
                        : 'bg-[#101114] border-white/10 text-[#9299A5] hover:text-white hover:border-white/25'
                    }`}
                  >
                    <Car className="w-4 h-4 shrink-0" />
                    <span>Auto Taxi</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectServiceMode('moto')}
                    title="Seleccionar servicio Moto Taxi (con proceso de viaje)"
                    className={`min-h-[44px] px-2.5 py-2 rounded-xl border-2 text-center font-black text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      serviceMode === 'moto'
                        ? 'bg-[#FFF19A] border-[#FFF19A] text-[#101114] shadow-[3px_3px_0px_rgba(0,0,0,0.5)]'
                        : 'bg-[#101114] border-white/10 text-[#9299A5] hover:text-white hover:border-white/25'
                    }`}
                  >
                    <Bike className="w-4 h-4 shrink-0" />
                    <span>Moto Taxi</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectServiceMode('delivery')}
                    title="Seleccionar servicio Delivery (contacto directo por WhatsApp)"
                    className={`min-h-[44px] px-2.5 py-2 rounded-xl border-2 text-center font-black text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      serviceMode === 'delivery'
                        ? 'bg-[#B7F36B] border-[#B7F36B] text-[#101114] shadow-[3px_3px_0px_rgba(0,0,0,0.5)]'
                        : 'bg-[#101114] border-white/10 text-[#9299A5] hover:text-white hover:border-white/25'
                    }`}
                  >
                    <Package className="w-4 h-4 shrink-0" />
                    <span>Delivery</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectServiceMode('flete')}
                    title="Seleccionar servicio Flete (contacto directo por WhatsApp)"
                    className={`min-h-[44px] px-2.5 py-2 rounded-xl border-2 text-center font-black text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      serviceMode === 'flete'
                        ? 'bg-[#B7F36B] border-[#B7F36B] text-[#101114] shadow-[3px_3px_0px_rgba(0,0,0,0.5)]'
                        : 'bg-[#101114] border-white/10 text-[#9299A5] hover:text-white hover:border-white/25'
                    }`}
                  >
                    <Truck className="w-4 h-4 shrink-0" />
                    <span>Flete</span>
                  </button>
                </div>

                {isDirectWhatsappOnly && (
                  <div className="mt-2 p-2.5 rounded-xl bg-[#B7F36B]/10 border border-[#B7F36B]/45 flex items-center gap-2 text-[11px] text-[#B7F36B]">
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    <span>
                      <strong className="text-white">{isFleteMode ? 'Servicio de Flete:' : 'Servicio de Delivery:'}</strong>{' '}
                      no utiliza proceso de viaje; los usuarios se comunican directamente con vos por WhatsApp.
                    </span>
                  </div>
                )}
              </div>

              {/* Hours Duration and Price */}
              <div>
                <label className="block text-[11px] font-bold text-[#9299A5] mb-1.5 uppercase tracking-wider">
                  Tiempo a Abonar (Duración del Temporizador)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {PRESET_TIERS.map((tier) => (
                    <button
                      key={tier.hours}
                      type="button"
                      onClick={() => setSelectedHours(tier.hours)}
                      title={`Seleccionar plan ${tier.label} ($${tier.price.toLocaleString('es-AR')} ARS)`}
                      className={`min-h-[60px] p-2.5 rounded-xl border-2 text-center transition-all cursor-pointer ${
                        selectedHours === tier.hours
                          ? 'bg-[#101114] border-[#B7F36B] text-white shadow-[3px_3px_0px_rgba(183,243,107,0.3)]'
                          : 'bg-[#101114] border-white/10 text-[#9299A5] hover:text-white hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-black">{tier.label}</div>
                      <div className={`text-xs font-mono font-black mt-0.5 ${selectedHours === tier.hours ? 'text-[#B7F36B]' : 'text-white'}`}>
                        ${tier.price.toLocaleString('es-AR')}
                      </div>
                      <div className="text-[9.5px] text-[#9299A5] mt-0.5">{tier.badge}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Driver & Vehicle Inputs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div>
                  <label className="block text-[11px] font-bold text-white mb-1">Nombre / Apodo *</label>
                  <input
                    type="text"
                    required
                    value={driverName}
                    onChange={(e) => setDriverName(e.target.value)}
                    placeholder="Ej: Marcelo Conductor"
                    className="w-full min-h-[42px] bg-[#101114] border-2 border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-white mb-1">
                    DNI del Chofer * <span className="text-[10px] font-normal text-[#9299A5]">(Privado)</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    maxLength={10}
                    value={driverDni}
                    onChange={(e) => setDriverDni(normalizeDni(e.target.value))}
                    placeholder="Ej: 35123456"
                    className="w-full min-h-[42px] bg-[#101114] border-2 border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A] font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-white mb-1">WhatsApp de Contacto *</label>
                  <input
                    type="tel"
                    required
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="Ej: 3487 55-2190"
                    className="w-full min-h-[42px] bg-[#101114] border-2 border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A] font-mono"
                  />
                </div>

                {isFleteMode ? (
                  <div>
                    <label
                      htmlFor="flete-tipo-vehiculo-select"
                      className="block text-[11px] font-bold text-white mb-1"
                    >
                      Tipo de vehículo *
                    </label>
                    <select
                      id="flete-tipo-vehiculo-select"
                      required
                      value={tipoVehiculoFlete}
                      onChange={(e) => {
                        playMicroSound('ui_tap');
                        setTipoVehiculoFlete(e.target.value);
                      }}
                      className="w-full min-h-[42px] bg-[#101114] border-2 border-[#B7F36B]/40 focus:border-[#FFF19A] rounded-xl px-3 py-2 text-xs text-white font-bold focus:outline-none cursor-pointer"
                    >
                      <option value="">Seleccionar tipo de vehículo...</option>
                      {FLETE_VEHICLE_TYPES.map((typeOption) => (
                        <option key={typeOption} value={typeOption}>
                          {typeOption}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-bold text-white mb-1">Modelo de Vehículo *</label>
                    <input
                      type="text"
                      required
                      value={vehicleModel}
                      onChange={(e) => setVehicleModel(e.target.value)}
                      placeholder={
                        isDeliveryMode
                          ? 'Ej: Honda Wave 110 / Bicicleta / Moto Delivery'
                          : vehicleType === 'moto'
                          ? 'Ej: Honda Titan 150 Roja'
                          : 'Ej: Chevrolet Corsa Gris 2012'
                      }
                      className="w-full min-h-[42px] bg-[#101114] border-2 border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold text-white mb-1">
                    Patente / Matrícula * <span className="text-[#B7F36B]">(Índice seguridad)</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={patente}
                    onChange={(e) => setPatente(e.target.value.toUpperCase())}
                    placeholder="Ej: AB 123 CD o 123 ABC"
                    className="w-full min-h-[42px] bg-[#101114] border-2 border-[#B7F36B]/40 rounded-xl px-3 py-2 text-xs text-white placeholder-[#9299A5] uppercase font-mono font-black tracking-wider focus:outline-none focus:border-[#B7F36B]"
                  />
                </div>

                <div className="sm:col-span-2 p-2.5 rounded-xl bg-[#101114] border border-[#FFF19A]/35 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label
                      htmlFor="prestador-ciudad-select"
                      className="text-[11px] font-bold text-white flex items-center gap-1.5"
                    >
                      <MapPin className="w-3.5 h-3.5 text-[#FFF19A] shrink-0" />
                      <span>Ciudad donde prestás servicio (Provincia de Buenos Aires) *</span>
                    </label>
                    <span className="text-[10px] font-bold text-[#B7F36B]">
                      Visible al pasajero en Disponibilidad
                    </span>
                  </div>
                  <select
                    id="prestador-ciudad-select"
                    required
                    value={ciudad}
                    onChange={(e) => {
                      playMicroSound('ui_tap');
                      setCiudad(e.target.value);
                    }}
                    className="w-full min-h-[42px] bg-[#202329] border border-white/15 focus:border-[#FFF19A] rounded-xl px-3 py-2 text-xs text-white focus:outline-none font-bold cursor-pointer"
                  >
                    <option value="">Seleccionar ciudad de Provincia de Buenos Aires...</option>
                    {ciudad &&
                      !UPPA_SUGGESTED_CITIES.some((c) => c.toLowerCase() === ciudad.toLowerCase()) &&
                      !BUENOS_AIRES_PROVINCE_CITIES.some(
                        (c) => c.toLowerCase() === ciudad.toLowerCase()
                      ) && <option value={ciudad}>{ciudad}</option>}
                    <optgroup label="Corredor Principal UPPA">
                      {UPPA_SUGGESTED_CITIES.map((c) => (
                        <option key={`uppa-${c}`} value={c}>
                          {c}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Todas las ciudades · Provincia de Buenos Aires">
                      {BUENOS_AIRES_PROVINCE_CITIES.map((c) => (
                        <option key={`pba-${c}`} value={c}>
                          {c}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {UPPA_SUGGESTED_CITIES.slice(0, 6).map((c) => {
                      const isPicked = normalizeCityName(ciudad).toLowerCase() === c.toLowerCase();
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => {
                            playMicroSound('ui_tap');
                            setCiudad(c);
                          }}
                          className={`px-2 py-1 rounded-lg text-[10px] font-black border transition-all cursor-pointer ${
                            isPicked
                              ? 'bg-[#FFF19A] border-[#FFF19A] text-[#101114]'
                              : 'bg-[#202329] border-white/10 text-[#9299A5] hover:text-white hover:border-white/25'
                          }`}
                        >
                          {c}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-white mb-1">
                    Zona / Barrio Habitual <span className="text-[10px] font-normal text-[#9299A5]">(Opcional)</span>
                  </label>
                  <input
                    type="text"
                    value={zone}
                    onChange={(e) => setZone(e.target.value)}
                    placeholder="Ej: Centro / B° Malvinas"
                    className="w-full min-h-[42px] bg-[#101114] border-2 border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A]"
                  />
                </div>

                <div className="sm:col-span-2 p-2.5 rounded-xl bg-[#101114] border border-red-500/35 space-y-1.5">
                  <label className="text-[11px] font-bold text-white flex items-center gap-1.5 flex-wrap">
                    <PhoneCall className="w-3.5 h-3.5 text-red-400 shrink-0" />
                    <span>WhatsApp SOS de Emergencia</span>
                    <span className="text-[10px] font-bold text-[#9299A5]">
                      (Opcional · Familiar, amigo, etc.)
                    </span>
                  </label>
                  <input
                    type="tel"
                    value={sosWhatsapp}
                    onChange={(e) => setSosWhatsapp(e.target.value)}
                    placeholder="Ej: 3489 654321 (dejar vacío si no querés activar SOS)"
                    className="w-full min-h-[40px] bg-[#202329] border border-red-500/40 focus:border-red-400 rounded-xl px-3 py-2 text-xs text-white placeholder-[#9299A5] focus:outline-none font-mono"
                  />
                  <p className="text-[10px] text-[#9299A5] leading-snug">
                    Para tu seguridad como prestador: si cargás un número, el botón rojo <strong className="text-red-300">SOS</strong> del panel enviará tu ubicación GPS por WhatsApp a ese contacto.
                  </p>
                </div>
              </div>

              <div className="px-3 py-2 rounded-xl bg-[#101114] border border-white/10 text-[10.5px] text-[#9299A5] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#B7F36B] shrink-0" />
                <span>
                  Tu <strong className="text-white">DNI</strong> permanece oculto para el público y solo lo verán el pasajero y el viajante cuando aceptes su viaje.
                </span>
              </div>

              {/* Confort y Capacidad del Servicio */}
              <div className="p-3 rounded-2xl bg-[#101114] border-2 border-white/10 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-black text-white uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#FFF19A]" />
                    <span>Confort y Capacidad del Servicio</span>
                  </label>
                  <span className="text-[10px] text-[#B7F36B] font-bold">
                    {isFleteMode ? 'Detalle de Flete' : 'Visible para pasajeros'}
                  </span>
                </div>

                {/* Banner de Índice de Seguridad del Vehículo calculado en vivo */}
                <div className="p-2.5 rounded-xl bg-[#202329] border border-[#B7F36B]/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-white">
                    <ShieldCheck className="w-4 h-4 text-[#B7F36B] shrink-0" />
                    <span>
                      {isDeliveryMode
                        ? 'Confort y Capacidad (Delivery):'
                        : isFleteMode
                        ? 'Respaldo y Capacidad (Flete):'
                        : 'Índice de Seguridad:'}{' '}
                      <span className="font-mono text-[#B7F36B] text-sm font-black">{currentSafetyIndex}%</span>
                    </span>
                  </div>
                  <span
                    className={`text-[10px] font-bold ${
                      isDeliveryMode || isFleteMode
                        ? currentSafetyIndex === 100
                          ? 'px-2 py-0.5 rounded-md bg-[#B7F36B]/15 border border-[#B7F36B]/50 text-[#B7F36B]'
                          : 'px-2 py-0.5 rounded-md bg-[#FFF19A]/15 border border-[#FFF19A]/45 text-[#FFF19A]'
                        : 'text-[#9299A5] font-medium'
                    }`}
                  >
                    {isFleteMode
                      ? currentSafetyIndex === 100
                        ? '🚚 Flete verificado · 100% · Directo WhatsApp'
                        : '🚚 Completá seguro, póliza, carga y servicios adicionales'
                      : isDeliveryMode
                      ? currentSafetyIndex === 100
                        ? '🛵 Delivery completo · 100%'
                        : '🛵 Bolso +40% · Completá patente y seguro para 100%'
                      : '(Incluye patente, seguro y confort)'}
                  </span>
                </div>

                {/* Seguro Vehicular Verificado (Empresa Aseguradora + Número de Póliza) — suma al porcentaje */}
                <div className="p-2.5 rounded-xl bg-[#202329] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-black text-[#FFF19A] uppercase tracking-wide flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#B7F36B]" />
                      <span>Seguro del Vehículo</span>
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-black ${
                        empresaAseguradora.trim() && numeroPoliza.trim()
                          ? 'bg-[#B7F36B]/20 text-[#B7F36B] border border-[#B7F36B]/40'
                          : 'bg-[#101114] text-[#9299A5] border border-white/10'
                      }`}
                    >
                      {empresaAseguradora.trim() && numeroPoliza.trim() ? 'Verificado ✓' : 'Requerido'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div>
                      <label className="block text-[10.5px] font-bold text-white mb-1">
                        Empresa Aseguradora *
                      </label>
                      <input
                        type="text"
                        required
                        value={empresaAseguradora}
                        onChange={(e) => setEmpresaAseguradora(e.target.value)}
                        placeholder="Ej: La Caja / Federación Patronal"
                        className="w-full min-h-[40px] bg-[#101114] border-2 border-[#B7F36B]/30 rounded-xl px-3 py-1.5 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#B7F36B]"
                      />
                    </div>

                    <div>
                      <label className="block text-[10.5px] font-bold text-white mb-1">
                        Número de Póliza *
                      </label>
                      <input
                        type="text"
                        required
                        value={numeroPoliza}
                        onChange={(e) => setNumeroPoliza(e.target.value.toUpperCase())}
                        placeholder="Ej: POL-4589210"
                        className="w-full min-h-[40px] bg-[#101114] border-2 border-[#B7F36B]/30 rounded-xl px-3 py-1.5 text-xs text-white placeholder-[#9299A5] uppercase font-mono font-bold tracking-wider focus:outline-none focus:border-[#B7F36B]"
                      />
                    </div>
                  </div>
                </div>

                {isFleteMode ? (
                  <div className="space-y-2.5">
                    <div className="text-xs">
                      <label
                        htmlFor="flete-tipos-carga-select"
                        className="block text-[10.5px] font-bold text-white mb-1"
                      >
                        Tipos de carga *
                      </label>
                      <select
                        id="flete-tipos-carga-select"
                        required
                        value={tiposCargaFlete}
                        onChange={(e) => {
                          playMicroSound('ui_tap');
                          setTiposCargaFlete(e.target.value);
                        }}
                        className="w-full min-h-[42px] bg-[#202329] border-2 border-[#FFF19A]/35 focus:border-[#FFF19A] rounded-xl px-3 py-2 text-xs text-white font-bold focus:outline-none cursor-pointer"
                      >
                        <option value="">Seleccionar tipo de carga...</option>
                        {FLETE_CARGA_TYPES.map((cargaOption) => (
                          <option key={cargaOption} value={cargaOption}>
                            {cargaOption}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="p-2.5 rounded-xl bg-[#202329] border border-[#B7F36B]/30 space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[10.5px] font-bold text-white">
                          Servicios adicionales * <span className="text-[#9299A5] font-normal">(Podés tildar varios)</span>
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[9.5px] font-black tabular-nums ${
                            selectedServiciosAdicionales.length > 0
                              ? 'bg-[#B7F36B]/20 text-[#B7F36B] border border-[#B7F36B]/45'
                              : 'bg-[#101114] text-[#9299A5] border border-white/10'
                          }`}
                        >
                          {selectedServiciosAdicionales.length > 0
                            ? `${selectedServiciosAdicionales.length} seleccionado${selectedServiciosAdicionales.length > 1 ? 's' : ''}`
                            : 'Tildá al menos 1'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {FLETE_ADDITIONAL_SERVICES.map((servOption) => {
                          const isChecked = selectedServiciosAdicionales.includes(servOption);
                          return (
                            <button
                              key={servOption}
                              type="button"
                              role="checkbox"
                              aria-checked={isChecked}
                              onClick={() => toggleServicioAdicionalFlete(servOption)}
                              className={`min-h-[44px] px-2.5 py-2 rounded-xl border-2 text-left text-xs font-bold flex items-center justify-between gap-2 transition-all cursor-pointer active:scale-[0.99] ${
                                isChecked
                                  ? 'bg-[#B7F36B]/15 border-[#B7F36B] text-white'
                                  : 'bg-[#101114] border-white/10 text-[#9299A5] hover:border-white/30 hover:text-white'
                              }`}
                            >
                              <span className="leading-tight">{servOption}</span>
                              <span
                                className={`w-5 h-5 rounded-md flex items-center justify-center text-[11px] font-black shrink-0 border transition-colors ${
                                  isChecked
                                    ? 'bg-[#B7F36B] border-[#B7F36B] text-[#101114]'
                                    : 'bg-[#202329] border-white/25 text-transparent'
                                }`}
                              >
                                ✓
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-[#202329] border border-[#B7F36B]/40 flex items-center gap-2 text-[11px] text-[#B7F36B]">
                      <MessageCircle className="w-4 h-4 shrink-0" />
                      <span>
                        Comunicación directa por <strong className="text-white">WhatsApp</strong>: el servicio de Flete no pasa por solicitud de viaje en la app.
                      </span>
                    </div>
                  </div>
                ) : isDeliveryMode ? (
                  <div className="space-y-2">
                    <div className="w-full min-h-[50px] p-2.5 rounded-xl border-2 bg-[#B7F36B]/15 border-[#B7F36B] text-white text-left text-xs font-bold flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="text-base shrink-0">🎒</span>
                        <div className="min-w-0">
                          <span className="block font-black">Bolso/Mochila para delivery</span>
                          <span className="text-[10px] text-[#9299A5] block font-normal">
                            Activo para Delivery (+40% · Contacto directo por WhatsApp, sin proceso de viaje)
                          </span>
                        </div>
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-[#B7F36B] text-[#101114] text-[10px] font-black shrink-0">
                        +40% DELIVERY
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setBaul(!baul)}
                      title="Indicar si cuenta con baúl o portaequipaje adicional"
                      className={`w-full min-h-[46px] p-2.5 rounded-xl border-2 text-left text-xs font-bold flex items-center justify-between gap-2 transition-all cursor-pointer ${
                        baul
                          ? 'bg-[#B7F36B]/15 border-[#B7F36B] text-white'
                          : 'bg-[#202329] border-white/10 text-[#9299A5]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span className="text-base">📦</span>
                        <div>
                          <span className="block font-black">Baúl / Portaequipaje</span>
                          <span className="text-[10px] text-[#9299A5] block font-normal">Capacidad adicional para paquetes</span>
                        </div>
                      </span>
                      <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 ${
                        baul ? 'bg-[#B7F36B] text-[#101114]' : 'bg-[#101114] text-[#9299A5]'
                      }`}>
                        {baul ? '✓' : '×'}
                      </span>
                    </button>
                  </div>
                ) : serviceMode === 'auto' ? (
                  <div className="space-y-2.5">
                    <div>
                      <span className="text-[10px] text-[#9299A5] block mb-1.5 font-bold uppercase">Cantidad de Asientos para Pasajeros:</span>
                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                        {[1, 2, 3, 4, 5, 6].map((num) => (
                          <button
                            key={num}
                            type="button"
                            onClick={() => setAsientos(num)}
                            title={`Indicar ${num} ${num === 1 ? 'asiento' : 'asientos'} disponibles`}
                            className={`min-h-[38px] py-1.5 px-2 rounded-xl text-[11px] font-black border-2 transition-all cursor-pointer ${
                              asientos === num
                                ? 'bg-[#FFF19A] border-[#FFF19A] text-[#101114]'
                                : 'bg-[#202329] border-white/10 text-[#9299A5] hover:text-white'
                            }`}
                          >
                            {num} {num === 1 ? 'lugar' : 'lug.'}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setAireAcondicionado(!aireAcondicionado)}
                        title="Indicar si el vehículo cuenta con Aire Acondicionado"
                        className={`min-h-[42px] p-2 rounded-xl border-2 text-left text-xs font-bold flex items-center justify-between gap-1 transition-all cursor-pointer ${
                          aireAcondicionado
                            ? 'bg-[#B7F36B]/15 border-[#B7F36B] text-white'
                            : 'bg-[#202329] border-white/10 text-[#9299A5]'
                        }`}
                      >
                        <span className="truncate">❄️ Aire Acond.</span>
                        <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 ${
                          aireAcondicionado ? 'bg-[#B7F36B] text-[#101114]' : 'bg-[#101114] text-[#9299A5]'
                        }`}>
                          {aireAcondicionado ? '✓' : '×'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setBaul(!baul)}
                        title="Indicar si cuenta con Baúl disponible"
                        className={`min-h-[42px] p-2 rounded-xl border-2 text-left text-xs font-bold flex items-center justify-between gap-1 transition-all cursor-pointer ${
                          baul
                            ? 'bg-[#B7F36B]/15 border-[#B7F36B] text-white'
                            : 'bg-[#202329] border-white/10 text-[#9299A5]'
                        }`}
                      >
                        <span className="truncate">🧳 Baúl OK</span>
                        <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 ${
                          baul ? 'bg-[#B7F36B] text-[#101114]' : 'bg-[#101114] text-[#9299A5]'
                        }`}>
                          {baul ? '✓' : '×'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setAceptaMascotas(!aceptaMascotas)}
                        title="Indicar si permite llevar mascotas"
                        className={`min-h-[42px] p-2 rounded-xl border-2 text-left text-xs font-bold flex items-center justify-between gap-1 transition-all cursor-pointer ${
                          aceptaMascotas
                            ? 'bg-[#B7F36B]/15 border-[#B7F36B] text-white'
                            : 'bg-[#202329] border-white/10 text-[#9299A5]'
                        }`}
                      >
                        <span className="truncate">🐾 Mascotas</span>
                        <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 ${
                          aceptaMascotas ? 'bg-[#B7F36B] text-[#101114]' : 'bg-[#101114] text-[#9299A5]'
                        }`}>
                          {aceptaMascotas ? '✓' : '×'}
                        </span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setCascoExtra(!cascoExtra)}
                        title="Indicar si cuenta con casco extra obligatorio para el pasajero"
                        className={`min-h-[48px] p-2.5 rounded-xl border-2 text-left text-xs font-bold flex items-center justify-between gap-2 transition-all cursor-pointer ${
                          cascoExtra
                            ? 'bg-[#B7F36B]/15 border-[#B7F36B] text-white'
                            : 'bg-[#202329] border-white/10 text-[#9299A5]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span className="text-base">🪖</span>
                          <div>
                            <span className="block font-black">Casco extra para pasajero</span>
                            <span className="text-[10px] text-[#9299A5] block font-normal">Cuenta con casco extra para el pasajero</span>
                          </div>
                        </span>
                        <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 ${
                          cascoExtra ? 'bg-[#B7F36B] text-[#101114]' : 'bg-[#101114] text-[#9299A5]'
                        }`}>
                          {cascoExtra ? '✓' : '×'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setBaul(!baul)}
                        title="Indicar si cuenta con baúl o portaequipaje en la moto"
                        className={`min-h-[48px] p-2.5 rounded-xl border-2 text-left text-xs font-bold flex items-center justify-between gap-2 transition-all cursor-pointer ${
                          baul
                            ? 'bg-[#B7F36B]/15 border-[#B7F36B] text-white'
                            : 'bg-[#202329] border-white/10 text-[#9299A5]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span className="text-base">📦</span>
                          <div>
                            <span className="block font-black">Baúl / Portaequipaje</span>
                            <span className="text-[10px] text-[#9299A5] block font-normal">Espacio para bolso o mochila</span>
                          </div>
                        </span>
                        <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 ${
                          baul ? 'bg-[#B7F36B] text-[#101114]' : 'bg-[#101114] text-[#9299A5]'
                        }`}>
                          {baul ? '✓' : '×'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Botón Paso 1: Enviar Solicitud y Adjuntar Comprobante -> habilita Alias/CVU/Titular + Resumen + Comprobante */}
              <div className="p-3.5 rounded-2xl bg-[#101114] border-2 border-[#FFF19A]/35 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#9299A5] font-bold">Total del turno seleccionado ({selectedHours}h):</span>
                  <span className="text-sm font-black text-[#FFF19A] font-mono">
                    ${totalAmount.toLocaleString('es-AR')} ARS
                  </span>
                </div>

                <div
                  className={`p-3 rounded-xl border transition-all ${
                    aceptaPoliticas
                      ? 'bg-[#202329] border-[#FFF19A]'
                      : 'bg-[#202329] border-white/15 hover:border-[#FFF19A]/40'
                  }`}
                >
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={aceptaPoliticas}
                      onChange={(e) => {
                        setAceptaPoliticas(e.target.checked);
                        if (e.target.checked && errorMsg.includes('Política')) {
                          setErrorMsg('');
                        }
                      }}
                      className="mt-0.5 w-4 h-4 accent-[#FFF19A] cursor-pointer"
                    />
                    <div className="text-[11.5px] text-[#9299A5] leading-snug">
                      <span className="text-white">He leído y acepto obligatoriamente la </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setIsPoliticasOpen(true);
                        }}
                        className="font-bold text-[#FFF19A] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ShieldAlert className="w-3.5 h-3.5 text-[#FFF19A]" />
                        <span>Política &amp; Descargo</span>
                      </button>
                      <span className="block text-[10px] text-[#9299A5] mt-0.5">
                        Obligatorio cada vez que solicitás habilitar servicio como prestador.
                      </span>
                    </div>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={!aceptaPoliticas}
                  title="Continuar para ver Alias, CVU, resumen de tus datos y adjuntar comprobante"
                  className={`w-full min-h-[48px] flex items-center justify-center gap-2 px-4 py-3 font-black text-xs uppercase tracking-wider rounded-xl text-center leading-snug transition-all ${
                    aceptaPoliticas
                      ? 'uppa-cta-green cursor-pointer'
                      : 'bg-[#202329] text-[#9299A5] border border-white/10 cursor-not-allowed opacity-60'
                  }`}
                >
                  <span>Enviar Solicitud y Adjuntar Comprobante</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>

                <p className="text-[10.5px] text-[#9299A5] text-center leading-relaxed">
                  Al presionar este botón se habilitarán el Alias, CVU, titular y la vista previa de tus datos para adjuntar y enviar el comprobante.
                </p>
              </div>
            </form>
          )}
        </div>
      </div>

      <PoliticasTransporteModal
        isOpen={isPoliticasOpen}
        onClose={() => setIsPoliticasOpen(false)}
        onAccept={() => {
          setAceptaPoliticas(true);
          if (errorMsg.includes('Política')) setErrorMsg('');
        }}
      />
    </div>,
    document.body
  );
};
