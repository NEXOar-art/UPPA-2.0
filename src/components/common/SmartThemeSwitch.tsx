import React from 'react';
import { motion } from 'motion/react';
import { Moon, Sun } from 'lucide-react';
import { playMicroSound } from '../../utils/soundEffects';

interface SmartThemeSwitchProps {
  isLight: boolean;
  onToggle: () => void;
  compact?: boolean;
  showLabel?: boolean;
  title?: string;
  className?: string;
}

/**
 * Llave inteligente de modo Claro / Oscuro con estética automotriz UPPA.
 */
export const SmartThemeSwitch: React.FC<SmartThemeSwitchProps> = ({
  isLight,
  onToggle,
  compact = false,
  showLabel = false,
  title,
  className = '',
}) => {
  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    playMicroSound('ui_tap');
    onToggle();
  };

  const trackWidth = compact ? 'w-[54px] h-[30px]' : 'w-[62px] h-[34px]';
  const knobSize = compact ? 'w-[22px] h-[22px]' : 'w-[26px] h-[26px]';
  const knobTravel = compact ? 24 : 28;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isLight}
      aria-label={isLight ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro'}
      title={
        title ||
        (isLight
          ? 'Llave inteligente: modo claro activo (tocá para pasar a oscuro)'
          : 'Llave inteligente: modo oscuro activo (tocá para pasar a claro)')
      }
      onClick={handleClick}
      className={`uppa-smart-switch inline-flex items-center gap-1.5 rounded-full focus:outline-none cursor-pointer shrink-0 select-none ${className}`}
    >
      <span
        className={`relative ${trackWidth} rounded-full p-[3px] flex items-center border transition-all duration-300 ${
          isLight
            ? 'bg-gradient-to-r from-[#E2E8F0] via-[#F8FAFC] to-[#FEF3C7] border-[#CBD5E1] shadow-[inset_0_2px_5px_rgba(15,23,42,0.14),0_2px_10px_rgba(245,158,11,0.22)]'
            : 'bg-gradient-to-r from-[#0B0D12] via-[#171B23] to-[#232833] border-white/25 shadow-[inset_0_2px_6px_rgba(0,0,0,0.65),0_2px_10px_rgba(0,0,0,0.35)]'
        }`}
      >
        {/* Iconos guía grabados en la carcasa de la llave */}
        <span
          aria-hidden="true"
          className={`absolute left-[7px] flex items-center justify-center transition-opacity duration-200 ${
            isLight ? 'opacity-45 text-slate-500' : 'opacity-20 text-slate-400'
          }`}
        >
          <Moon className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
        </span>
        <span
          aria-hidden="true"
          className={`absolute right-[7px] flex items-center justify-center transition-opacity duration-200 ${
            isLight ? 'opacity-25 text-amber-500' : 'opacity-50 text-[#FFF19A]'
          }`}
        >
          <Sun className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
        </span>

        {/* Perilla deslizante con resorte */}
        <motion.span
          animate={{ x: isLight ? knobTravel : 0 }}
          transition={{ type: 'spring', stiffness: 520, damping: 30 }}
          className={`relative z-10 ${knobSize} rounded-full flex items-center justify-center border transition-colors duration-250 ${
            isLight
              ? 'bg-gradient-to-br from-[#FFFBEB] via-[#FDE68A] to-[#F59E0B] border-white text-[#92400E] shadow-[0_2px_8px_rgba(245,158,11,0.5),inset_0_1px_1px_rgba(255,255,255,0.9)]'
              : 'bg-gradient-to-br from-[#343B4A] via-[#20242E] to-[#101218] border-[#FFF19A]/55 text-[#FFF19A] shadow-[0_2px_8px_rgba(0,0,0,0.65),inset_0_1px_1px_rgba(255,255,255,0.22)]'
          }`}
        >
          <motion.span
            key={isLight ? 'sun' : 'moon'}
            initial={{ rotate: isLight ? -60 : 60, scale: 0.7, opacity: 0.6 }}
            animate={{ rotate: 0, scale: 1, opacity: 1 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="flex items-center justify-center"
          >
            {isLight ? (
              <Sun className={compact ? 'w-3 h-3 stroke-[2.5]' : 'w-3.5 h-3.5 stroke-[2.5]'} />
            ) : (
              <Moon className={compact ? 'w-3 h-3 stroke-[2.5]' : 'w-3.5 h-3.5 stroke-[2.5]'} />
            )}
          </motion.span>
        </motion.span>
      </span>

      {showLabel && (
        <span
          className={`hidden sm:inline text-[10px] font-black uppercase tracking-wider px-1 transition-colors ${
            isLight ? 'text-slate-700' : 'text-[#FFF19A]'
          }`}
        >
          {isLight ? 'Claro' : 'Oscuro'}
        </span>
      )}
    </button>
  );
};
