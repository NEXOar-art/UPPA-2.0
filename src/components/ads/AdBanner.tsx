import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion } from 'motion/react';
import { EyeOff, Megaphone } from 'lucide-react';
import { AdListing } from '../../types';
import { playMicroSound } from '../../utils/soundEffects';

interface AdBannerProps {
  ads: AdListing[];
  onHideAds: () => void;
  onOpenAuspicio: () => void;
  spotlightAd?: AdListing | null;
  spotlightDurationMs?: number;
}

const SLIDE_DURATION_MS = 5400;
const BG_VIDEO_SRC = '/assets/aistudio/VIDEO_FONDO_2510a5f3.mp4';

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
  spotlightAd = null,
  spotlightDurationMs = 8500,
}) => {
  const isSpotlightMode = Boolean(spotlightAd);
  const activeAds = useMemo(
    () => (spotlightAd ? [spotlightAd] : ads.filter((a) => a.isActive)),
    [ads, spotlightAd]
  );
  const slideDurationMs = isSpotlightMode ? spotlightDurationMs : SLIDE_DURATION_MS;
  const [step, setStep] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [failedSrcs, setFailedSrcs] = useState<Record<string, boolean>>({});
  const [orientations, setOrientations] = useState<Record<string, 'portrait' | 'landscape'>>({});
  const bgVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    setStep(0);
  }, [spotlightAd?.id]);

  useEffect(() => {
    const video = bgVideoRef.current;
    if (!video) return;
    video.muted = true;
    video.defaultMuted = true;
    video.play().catch(() => {});
  }, []);

  useEffect(() => {
    if (isSpotlightMode || activeAds.length <= 1 || isPaused) return;
    const timer = window.setInterval(() => {
      setStep((prev) => prev + 1);
    }, SLIDE_DURATION_MS);
    return () => window.clearInterval(timer);
  }, [isSpotlightMode, activeAds.length, isPaused]);

  if (activeAds.length === 0) return null;

  const total = activeAds.length;
  const modIndex = (idx: number) => ((idx % total) + total) % total;
  const centerAd = activeAds[modIndex(step)] || activeAds[0];

  const resolvePreferredSrc = (ad: AdListing): string => {
    if (!failedSrcs[ad.id + ':flyer'] && ad.flyerUrl) return ad.flyerUrl;
    if (!failedSrcs[ad.id + ':image'] && ad.imageUrl) return ad.imageUrl;
    return '';
  };

  const handleImageError = (ad: AdListing) => {
    if (!failedSrcs[ad.id + ':flyer'] && ad.flyerUrl) {
      setFailedSrcs((prev) => ({ ...prev, [ad.id + ':flyer']: true }));
    } else if (!failedSrcs[ad.id + ':image'] && ad.imageUrl) {
      setFailedSrcs((prev) => ({ ...prev, [ad.id + ':image']: true }));
    }
  };

  const handleImageLoad = (
    ad: AdListing,
    e: React.SyntheticEvent<HTMLImageElement>
  ) => {
    const { naturalWidth, naturalHeight } = e.currentTarget;
    if (!naturalWidth || !naturalHeight) return;
    const detected: 'portrait' | 'landscape' =
      naturalHeight > naturalWidth * 1.05 ? 'portrait' : 'landscape';
    setOrientations((prev) =>
      prev[ad.id] === detected ? prev : { ...prev, [ad.id]: detected }
    );
  };

  const carouselOffsets = total === 1 ? [0] : [-1, 0, 1, 2];

  return (
    <section
      data-uppa-ad-banner="true"
      aria-label="Publicidad destacada"
      onMouseEnter={() => {
        if (!isSpotlightMode) setIsPaused(true);
      }}
      onMouseLeave={() => {
        if (!isSpotlightMode) setIsPaused(false);
      }}
      className="w-full h-[256px] sm:h-[296px] lg:h-[320px] relative overflow-hidden bg-[#101114] border-t-2 border-[#FFF19A]/45 z-20 select-none shadow-[0_-10px_28px_rgba(0,0,0,0.65)]"
    >
      {/* Video decorativo de fondo en loop infinito continuo detrás de todo el carrusel */}
      <div
        aria-hidden="true"
        className="absolute inset-0 z-0 overflow-hidden pointer-events-none select-none"
      >
        <video
          ref={bgVideoRef}
          src={BG_VIDEO_SRC}
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          onEnded={(e) => {
            e.currentTarget.currentTime = 0;
            e.currentTarget.play().catch(() => {});
          }}
          className="w-full h-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#101114]/45 via-[#101114]/15 to-[#101114]/30" />
      </div>

      {/* Barra superior ultra fina de progreso automático (carrusel o destello de reposo 2.5s) */}
      {(total > 1 || isSpotlightMode) && (
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[2px] bg-white/10 z-30 pointer-events-none overflow-hidden"
        >
          <div
            key={`progress-${centerAd.id}-${step}-${isSpotlightMode ? 'spot' : 'full'}`}
            className="h-full bg-gradient-to-r from-[#FFF19A] to-[#B7F36B] uppa-ad-progress-fill"
            style={{
              animationDuration: `${slideDurationMs}ms`,
              animationPlayState: !isSpotlightMode && isPaused ? 'paused' : 'running',
            }}
          />
        </div>
      )}

      {/* Carrusel animado con imágenes anchas edge-to-edge en mobile y formato panorámico en pantallas grandes */}
      <div className="relative z-10 w-full h-full overflow-hidden">
        {carouselOffsets.map((offset) => {
          const virtualIndex = step + offset;
          const ad = activeAds[modIndex(virtualIndex)];
          const imgSrc = resolvePreferredSrc(ad);
          const actionUrl = resolvePrimaryActionUrl(ad);
          const hasLink = actionUrl !== '#';
          const isCenter = offset === 0;
          const orientation = orientations[ad.id] || 'portrait';

          const targetX =
            offset === 0
              ? '0%'
              : offset === 1
              ? '100%'
              : offset === -1
              ? '-100%'
              : '200%';
          const zIndex = isCenter ? 20 : Math.abs(offset) === 1 ? 15 : 5;

          const cardInner = (
            <div className="relative w-full h-full flex items-center justify-center px-2 py-1.5 sm:px-4 sm:py-0 overflow-hidden bg-transparent">
              {imgSrc ? (
                <div className="relative z-10 w-full sm:w-[92%] md:w-[82%] lg:w-[70%] max-w-2xl h-full sm:h-[94%] flex items-start justify-center overflow-hidden rounded-xl sm:rounded-2xl border border-white/15 sm:border-white/20 shadow-[0_14px_38px_rgba(0,0,0,0.88)] bg-[#101114]/40">
                  <img
                    src={imgSrc}
                    alt={`Publicidad ${ad.businessName}`}
                    referrerPolicy="no-referrer"
                    onLoad={(e) => handleImageLoad(ad, e)}
                    onError={() => handleImageError(ad)}
                    style={
                      isCenter
                        ? {
                            animationDuration: `${slideDurationMs}ms`,
                            animationPlayState:
                              !isSpotlightMode && isPaused ? 'paused' : 'running',
                          }
                        : undefined
                    }
                    className={
                      orientation === 'portrait'
                        ? `w-full h-auto min-h-full block select-none ${
                            isCenter ? 'uppa-ad-portrait-pan' : ''
                          }`
                        : `w-full h-full object-cover object-center block select-none ${
                            isCenter ? 'uppa-ad-kenburns-landscape' : ''
                          }`
                    }
                  />

                  {/* Destello lumínico sutil de lado a lado */}
                  {isCenter && (
                    <span
                      aria-hidden="true"
                      className="uppa-ad-sheen-sweep pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/15 to-transparent skew-x-[-18deg] z-20"
                    />
                  )}
                </div>
              ) : (
                <div className="w-full sm:w-[92%] md:w-[82%] lg:w-[70%] max-w-2xl h-full sm:h-[94%] rounded-xl sm:rounded-2xl border border-white/15 sm:border-white/20 bg-[#101114]/65 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-[#FFF19A] p-4 text-center">
                  <Megaphone className="w-8 h-8" />
                  <span className="text-sm font-black tracking-tight text-white">
                    {ad.businessName}
                  </span>
                </div>
              )}
            </div>
          );

          return (
            <motion.div
              key={`slide-${virtualIndex}-${ad.id}`}
              initial={false}
              animate={{ x: targetX }}
              transition={{
                duration: 0.78,
                ease: [0.22, 1, 0.36, 1],
              }}
              style={{ zIndex }}
              className={`absolute inset-0 w-full h-full ${
                offset > 1 ? 'pointer-events-none' : ''
              }`}
            >
              {hasLink ? (
                <a
                  href={actionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => playMicroSound('ad_spark')}
                  aria-label={`Abrir ${ad.businessName}`}
                  title={`Ir a ${ad.businessName}`}
                  className="block w-full h-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FFF19A]"
                >
                  {cardInner}
                </a>
              ) : (
                cardInner
              )}
            </motion.div>
          );
        })}
      </div>

      {/* Íconos flotantes mini (solo icono, sin contenedor gris ni texto) sobre la esquina inferior derecha */}
      <div className="absolute bottom-2 right-2 sm:bottom-2.5 sm:right-2.5 z-30 flex items-center gap-1">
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
          className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-gradient-to-br from-[#FFF19A]/95 to-[#B7F36B]/95 text-[#101114] border border-white/70 shadow-[0_2px_10px_rgba(0,0,0,0.5)] hover:brightness-105 active:scale-95 transition-all flex items-center justify-center cursor-pointer"
        >
          <Megaphone className="w-3.5 h-3.5 shrink-0" />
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
          className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[#101114]/70 hover:bg-[#101114]/90 text-[#FFF19A] border border-[#FFF19A]/55 hover:border-[#FFF19A] backdrop-blur-md shadow-[0_2px_10px_rgba(0,0,0,0.5)] active:scale-95 transition-all flex items-center justify-center cursor-pointer"
        >
          <EyeOff className="w-3.5 h-3.5 shrink-0" />
        </button>
      </div>
    </section>
  );
};
