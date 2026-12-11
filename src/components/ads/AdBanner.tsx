import React, { useState, useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { EyeOff, Megaphone } from 'lucide-react';
import { AdListing } from '../../types';
import { playMicroSound } from '../../utils/soundEffects';

interface AdBannerProps {
  ads: AdListing[];
  onHideAds: () => void;
  onOpenAuspicio: () => void;
}

const SLIDE_DURATION_MS = 5200;

const isSafeExternalUrl = (raw?: string): string => {
  if (!raw || typeof raw !== 'string') return '#';
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '#';
};

const resolvePrimaryActionUrl = (ad: AdListing): string => {
  const safeWeb = isSafeExternalUrl(ad.linkUrl);
  if (safeWeb !== '#') return safeWeb;
  return isSafeExternalUrl(ad.whatsappUrl);
};

export const AdBanner: React.FC<AdBannerProps> = ({
  ads,
  onHideAds,
  onOpenAuspicio,
}) => {
  const activeAds = useMemo(() => ads.filter((a) => a.isActive), [ads]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [failedSrcs, setFailedSrcs] = useState<Record<string, boolean>>({});
  const [orientations, setOrientations] = useState<Record<string, 'portrait' | 'landscape'>>({});

  useEffect(() => {
    if (activeAds.length === 0) return;
    if (activeIndex >= activeAds.length) {
      setActiveIndex(0);
    }
  }, [activeAds.length, activeIndex]);

  useEffect(() => {
    if (activeAds.length <= 1 || isPaused) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % activeAds.length);
    }, SLIDE_DURATION_MS);
    return () => window.clearInterval(timer);
  }, [activeAds.length, isPaused]);

  if (activeAds.length === 0) return null;

  const currentAd = activeAds[activeIndex % activeAds.length] || activeAds[0];
  const primaryActionUrl = resolvePrimaryActionUrl(currentAd);
  const hasActionLink = primaryActionUrl !== '#';
  const preferredSrc =
    !failedSrcs[currentAd.id + ':flyer'] && currentAd.flyerUrl
      ? currentAd.flyerUrl
      : !failedSrcs[currentAd.id + ':image'] && currentAd.imageUrl
      ? currentAd.imageUrl
      : '';

  const orientation = orientations[currentAd.id] || 'portrait';

  const handleImageError = () => {
    if (!failedSrcs[currentAd.id + ':flyer'] && currentAd.flyerUrl) {
      setFailedSrcs((prev) => ({ ...prev, [currentAd.id + ':flyer']: true }));
    } else if (!failedSrcs[currentAd.id + ':image'] && currentAd.imageUrl) {
      setFailedSrcs((prev) => ({ ...prev, [currentAd.id + ':image']: true }));
    }
  };

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth, naturalHeight } = e.currentTarget;
    if (!naturalWidth || !naturalHeight) return;
    const detected: 'portrait' | 'landscape' =
      naturalHeight > naturalWidth * 1.05 ? 'portrait' : 'landscape';
    setOrientations((prev) =>
      prev[currentAd.id] === detected ? prev : { ...prev, [currentAd.id]: detected }
    );
  };

  const slideVisual = (
    <div className="relative w-full h-full overflow-hidden bg-[#101114]">
      {preferredSrc ? (
        <>
          {/* Capa 1: Fondo ambiental animado edge-to-edge con la misma paleta de la imagen */}
          <img
            src={preferredSrc}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover blur-xl brightness-[0.52] saturate-125 uppa-ad-backdrop-drift pointer-events-none select-none"
          />

          {/* Capa 2: Imagen publicitaria protagonista a todo esplendor con movimiento continuo */}
          <div className="relative z-10 w-full h-full flex items-start justify-center overflow-hidden">
            {orientation === 'portrait' ? (
              <div className="w-full sm:w-[480px] md:w-[540px] lg:w-[580px] h-full overflow-hidden sm:[mask-image:linear-gradient(90deg,transparent,black_6%,black_94%,transparent)]">
                <img
                  src={preferredSrc}
                  alt={`Publicidad ${currentAd.businessName}`}
                  referrerPolicy="no-referrer"
                  onLoad={handleImageLoad}
                  onError={handleImageError}
                  className="w-full h-auto min-h-full block select-none uppa-ad-kenburns-portrait"
                />
              </div>
            ) : (
              <img
                src={preferredSrc}
                alt={`Publicidad ${currentAd.businessName}`}
                referrerPolicy="no-referrer"
                onLoad={handleImageLoad}
                onError={handleImageError}
                className="w-full h-full object-cover object-center block select-none uppa-ad-kenburns-landscape"
              />
            )}
          </div>

          {/* Capa 3: Destello lumínico sutil de atracción visual */}
          <span
            aria-hidden="true"
            className="uppa-ad-sheen-sweep pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/15 to-transparent skew-x-[-18deg] z-20"
          />
        </>
      ) : (
        <div className="w-full h-full bg-gradient-to-br from-[#202329] via-[#17191e] to-[#101114] flex flex-col items-center justify-center gap-2 text-[#FFF19A]">
          <Megaphone className="w-8 h-8" />
          <span className="text-sm font-black tracking-tight text-white">
            {currentAd.businessName}
          </span>
        </div>
      )}
    </div>
  );

  return (
    <section
      aria-label="Publicidad destacada"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      className="w-full h-[236px] sm:h-[264px] lg:h-[280px] relative overflow-hidden bg-[#101114] border-t-2 border-[#FFF19A]/45 z-20 select-none shadow-[0_-10px_28px_rgba(0,0,0,0.65)]"
    >
      {/* Barra superior ultra fina de progreso automático del carrusel (sin flechas ni textos) */}
      {activeAds.length > 1 && (
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[2px] bg-white/10 z-30 pointer-events-none overflow-hidden"
        >
          <div
            key={`progress-${currentAd.id}-${activeIndex}`}
            className="h-full bg-gradient-to-r from-[#FFF19A] to-[#B7F36B] uppa-ad-progress-fill"
            style={{
              animationDuration: `${SLIDE_DURATION_MS}ms`,
              animationPlayState: isPaused ? 'paused' : 'running',
            }}
          />
        </div>
      )}

      <AnimatePresence mode="sync" initial={false}>
        <motion.div
          key={`${currentAd.id}-${activeIndex}`}
          initial={{ opacity: 0, x: '6%', scale: 1.015 }}
          animate={{ opacity: 1, x: '0%', scale: 1 }}
          exit={{ opacity: 0, x: '-6%', scale: 0.985 }}
          transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
          className="absolute inset-0 w-full h-full z-10"
        >
          {hasActionLink ? (
            <a
              href={primaryActionUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => playMicroSound('ad_spark')}
              aria-label={`Abrir ${currentAd.businessName}`}
              title={`Ir a ${currentAd.businessName}`}
              className="block w-full h-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FFF19A]"
            >
              {slideVisual}
            </a>
          ) : (
            <div className="w-full h-full">{slideVisual}</div>
          )}
        </motion.div>
      </AnimatePresence>

      {/* Íconos flotantes compactos (solo icono, sin contenedor gris ni texto) sobre la esquina inferior derecha */}
      <div className="absolute bottom-2.5 right-2.5 sm:bottom-3 sm:right-3 z-30 flex items-center gap-1.5">
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            playMicroSound('ad_spark');
            onOpenAuspicio();
          }}
          title="Agregar auspicio comercial"
          aria-label="Agregar auspicio comercial"
          data-tooltip="Agregar auspicio comercial"
          className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#FFF19A] to-[#B7F36B] text-[#101114] border border-white/75 shadow-[0_4px_14px_rgba(0,0,0,0.55)] hover:brightness-105 active:scale-95 transition-all flex items-center justify-center cursor-pointer"
        >
          <Megaphone className="w-4 h-4 shrink-0" />
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            playMicroSound('ui_tap');
            onHideAds();
          }}
          title="Ocultar publicidad y volver al menú"
          aria-label="Ocultar publicidad y volver al menú"
          data-tooltip="Ocultar publicidad y volver al menú"
          className="w-10 h-10 rounded-xl bg-[#101114]/75 hover:bg-[#101114]/95 text-[#FFF19A] border border-[#FFF19A]/60 hover:border-[#FFF19A] backdrop-blur-md shadow-[0_4px_14px_rgba(0,0,0,0.55)] active:scale-95 transition-all flex items-center justify-center cursor-pointer"
        >
          <EyeOff className="w-4 h-4 shrink-0" />
        </button>
      </div>
    </section>
  );
};
