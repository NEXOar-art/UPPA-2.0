import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';

interface SplashScreenProps {
  onFinish: () => void;
}

const SPLASH_IMAGE_SRC = '/assets/aistudio/UPPA_APP_PWA_31a9c78c.jpeg';

export const SplashScreen: React.FC<SplashScreenProps> = ({ onFinish }) => {
  const [isFadingOut, setIsFadingOut] = useState(false);
  const finishedRef = useRef(false);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const triggerExit = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setIsFadingOut(true);
    window.setTimeout(() => {
      onFinishRef.current();
    }, 380);
  };

  useEffect(() => {
    const autoCloseTimer = window.setTimeout(() => {
      triggerExit();
    }, 1750);

    return () => {
      window.clearTimeout(autoCloseTimer);
    };
  }, []);

  return (
    <div
      role="img"
      aria-label="UPPA"
      onClick={triggerExit}
      className={`fixed inset-0 z-[200] flex items-center justify-center bg-[#0C121E] select-none overflow-hidden transition-all duration-[380ms] ease-out ${
        isFadingOut ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Resplandor ambiental sutil detrás de la imagen */}
      <motion.div
        aria-hidden="true"
        initial={{ opacity: 0, scale: 0.85 }}
        animate={{ opacity: [0.22, 0.42, 0.28], scale: [0.92, 1.06, 0.98] }}
        transition={{ duration: 1.9, ease: 'easeInOut' }}
        className="pointer-events-none absolute w-[min(78vw,360px)] h-[min(78vw,360px)] rounded-full blur-3xl bg-sky-400/20"
      />

      {/* Solo la imagen oficial con entrada suave, respiración leve y destello sutil */}
      <motion.div
        initial={{ opacity: 0, scale: 0.93 }}
        animate={{ opacity: 1, scale: [0.93, 1.015, 1] }}
        transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1] }}
        className="relative w-[min(86vw,380px)] aspect-square overflow-hidden flex items-center justify-center"
      >
        <img
          src={SPLASH_IMAGE_SRC}
          alt="UPPA"
          decoding="sync"
          loading="eager"
          className="w-full h-full object-contain object-center pointer-events-none"
        />

        {/* Destello diagonal muy leve para darle vida sin tapar el diseño */}
        <motion.div
          aria-hidden="true"
          initial={{ x: '-120%', opacity: 0 }}
          animate={{ x: '130%', opacity: [0, 0.28, 0] }}
          transition={{ duration: 1.15, delay: 0.42, ease: 'easeInOut' }}
          className="pointer-events-none absolute inset-y-0 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white/30 to-transparent"
        />
      </motion.div>
    </div>
  );
};
