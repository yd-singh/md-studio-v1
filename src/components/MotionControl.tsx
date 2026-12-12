import { createContext, useContext, useEffect, useState, type PropsWithChildren } from 'react';
import { Pause, Play } from 'lucide-react';
import { readSetting, writeSetting } from '../lib/readingSettings';

function useMotionPreference() {
  const [enabled, setEnabled] = useState(() => readSetting<boolean>('motion-enabled') !== false);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(preference.matches);
    preference.addEventListener('change', update);
    update();
    return () => preference.removeEventListener('change', update);
  }, []);

  return {
    playing: enabled && !reducedMotion,
    reducedMotion,
    toggle: () => {
      const next = !enabled;
      setEnabled(next);
      writeSetting('motion-enabled', next);
    },
  };
}

export const MotionContext = createContext<ReturnType<typeof useMotionPreference> | null>(null);

export function MotionProvider({ children }: PropsWithChildren) {
  const motion = useMotionPreference();
  return <MotionContext.Provider value={motion}>{children}</MotionContext.Provider>;
}

export function MotionControl() {
  const motion = useContext(MotionContext);
  if (!motion) return null;
  const label = motion.playing ? 'Stop animations' : 'Start animations';
  const Icon = motion.playing ? Pause : Play;
  return (
    <button type="button" className="diagram-button motion-control"
      onClick={motion.toggle} disabled={motion.reducedMotion}
      aria-label={motion.reducedMotion ? 'Animations off due to Reduce Motion' : label}
      title={motion.reducedMotion ? 'Reduce Motion is enabled' : label}>
      <Icon size={15} aria-hidden="true" />
      <span>{motion.reducedMotion ? 'Animations off' : label}</span>
    </button>
  );
}
