import React, { useState, useEffect, useMemo } from 'react';
import { motion } from 'motion/react';
import { EyeOff, Megaphone } from 'lucide-react';
import { AdListing } from '../../types';
import { playMicroSound } from '../../utils/soundEffects';

interface AdBannerProps {
  ads: AdListing[];
  onHideAds: () => void;
  onOpenAuspicio: () => void;
}

const SLIDE_DURATION_MS = 5400;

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
  const [step, setStep] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [failedSrcs, setFailedSrcs] = useState<Record<string, boolean>>({});
  const [orientations, setOrientations] = useState<Record<string, 'portrait' | 'landscape'>>({});

  useEffect(() => {
    if (activeAds.length <= 1 || isPaused) return;
    const timer = window.setInterval(() => {
      setStep((prev) => prev + 1);
    }, SLIDE_DURATION_MS);
    return () => window.clearInterval(timer);
  }, [activeAds.length, isPaused]);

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

  const centerBgSrc = resolvePreferredSrc(centerAd);
  const carouselOffsets = total === 1 ? [0] : [-2, -1, 0, 1, 2];

  return (
    <section
      aria-label="Publicidad destacada"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      className="w-full h-[236px] sm:h-[264px] lg:h-[280px] relative overflow-hidden bg-[#101114] border-t-2 border-[#FFF19A]/45 z-20 select-none shadow-[0_-10px_28px_rgba(0,0,0,0.65)]"
    >
      {/* Capa ambiental de fondo con efecto de alejamiento suave sincronizado con la publicidad central */}
      {centerBgSrc && (
        <div
          key={`bg-${centerAd.id}-${step}`}
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none overflow-hidden"
        >
          <img
            src={centerBgSrc}
            alt=""
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover blur-2xl brightness-[0.45] saturate-125 uppa-ad-backdrop-drift"
          />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_25%,rgba(16,17,20,0.68)_100%)]" />
        </div>
      )}

      {/* Barra superior ultra fina de progreso automático del carrusel (sin flechas ni textos) */}
      {total > 1 && (
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[2px] bg-white/10 z-30 pointer-events-none overflow-hidden"
        >
          <div
            key={`progress-${centerAd.id}-${step}`}
            className="h-full bg-gradient-to-r from-[#FFF19A] to-[#B7F36B] uppa-ad-progress-fill"
            style={{
              animationDuration: `${SLIDE_DURATION_MS}ms`,
              animationPlayState: isPaused ? 'paused' : 'running',
            }}
          />
        </div>
      )}

      {/* Carrusel animado 3D sin flechas con vista completa de contexto por alejamiento */}
      <div className="relative z-10 w-full h-full flex items-center justify-center overflow-hidden [perspective:1200px]">
        {carouselOffsets.map((offset) => {
          const virtualIndex = step + offset;
          const ad = activeAds[modIndex(virtualIndex)];
          const imgSrc = resolvePreferredSrc(ad);
          const actionUrl = resolvePrimaryActionUrl(ad);
          const hasLink = actionUrl !== '#';
          const isCenter = offset === 0;
          const isNeighbor = Math.abs(offset) === 1;
          const orientation = orientations[ad.id] || 'portrait';

          const targetX =
            offset === 0
              ? '0%'
              : offset === 1
              ? '108%'
              : offset === -1
              ? '-108%'
              : offset > 1
              ? '215%'
              : '-215%';
          const targetScale = isCenter ? 1 : isNeighbor ? 0.82 : 0.68;
          const targetOpacity = isCenter ? 1 : isNeighbor ? 0.62 : 0;
          const targetRotateY =
            offset === 0 ? 0 : offset > 0 ? -12 : 12;
          const zIndex = isCenter ? 25 : isNeighbor ? 15 : 5;

          const cardInner = (
            <div
              className={`relative w-full h-full rounded-xl sm:rounded-2xl overflow-hidden bg-[#101114]/90 border transition-shadow duration-500 ${
                isCenter
                  ? 'border-[#FFF19A]/70 shadow-[0_14px_38px_rgba(0,0,0,0.8),0_0_24px_rgba(255,241,154,0.18)]'
                  : 'border-white/20 shadow-[0_8px_22px_rgba(0,0,0,0.65)]'
              }`}
            >
              {imgSrc ? (
                <>
                  <img
                    src={imgSrc}
                    alt={`Publicidad ${ad.businessName}`}
                    referrerPolicy="no-referrer"
                    onLoad={(e) => handleImageLoad(ad, e)}
                    onError={() => handleImageError(ad)}
                    className={`w-full h-full object-contain block select-none ${
                      isCenter
                        ? orientation === 'portrait'
                          ? 'uppa-ad-kenburns-portrait'
                          : 'uppa-ad-kenburns-landscape'
                        : ''
                    }`}
                  />
                  {isCenter && (
                    <span
                      aria-hidden="true"
                      className="uppa-ad-sheen-sweep pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/15 to-transparent skew-x-[-18deg] z-10"
                    />
                  )}
                </>
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-[#202329] via-[#17191e] to-[#101114] flex flex-col items-center justify-center gap-2 text-[#FFF19A] p-3 text-center">
                  <Megaphone className="w-7 h-7" />
                  <span className="text-xs font-black tracking-tight text-white">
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
              animate={{
                x: targetX,
                scale: targetScale,
                opacity: targetOpacity,
                rotateY: targetRotateY,
              }}
              transition={{
                duration: 0.82,
                ease: [0.22, 1, 0.36, 1],
              }}
              style={{ zIndex }}
              className={`absolute h-[214px] sm:h-[240px] lg:h-[256px] w-[156px] sm:w-[176px] lg:w-[190px] ${
                Math.abs(offset) > 1 ? 'pointer-events-none' : ''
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
                  className="block w-full h-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFF19A] rounded-xl sm:rounded-2xl"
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
