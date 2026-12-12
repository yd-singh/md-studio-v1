import { useContext, useEffect, useRef, useState, type CSSProperties } from 'react';
import { MotionContext } from './MotionControl';

const markdownMarks = ['#', '##', '###', '- [ ]', '[ ]()', '>', '```', '**', '---', '| : |', '1.', '![ ]()'];

function createMarkdownPattern() {
  return Array.from({ length: 36 }, (_, index) => ({
    mark: markdownMarks[Math.floor(Math.random() * markdownMarks.length)],
    style: {
      left: `${((index % 6) + 0.28 + Math.random() * 0.45) / 6 * 100}%`,
      top: `${(Math.floor(index / 6) + 0.28 + Math.random() * 0.45) / 6 * 100}%`,
      '--mark-size': `${17 + Math.random() * 12}px`,
      '--mark-angle': `${Math.random() * 26 - 13}deg`,
    } as CSSProperties,
  }));
}

export function AnimatedBackground() {
  const surface = useRef<HTMLDivElement>(null);
  const playing = useContext(MotionContext)?.playing ?? false;
  const [pattern] = useState(createMarkdownPattern);

  useEffect(() => {
    const backdrop = surface.current;
    if (!backdrop || !playing) return;

    const preference = window.matchMedia('(any-hover: hover) and (any-pointer: fine)');
    let frame = 0;
    let x = 0;
    let y = 0;

    const clearSpotlight = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      backdrop.removeAttribute('data-pointer-active');
    };

    const moveSpotlight = (event: PointerEvent) => {
      if (!preference.matches || event.pointerType === 'touch') return;
      ({ clientX: x, clientY: y } = event);
      if (frame) return;
      frame = requestAnimationFrame(() => {
        backdrop.style.setProperty('--home-pointer-x', `${x}px`);
        backdrop.style.setProperty('--home-pointer-y', `${y}px`);
        backdrop.setAttribute('data-pointer-active', '');
        frame = 0;
      });
    };

    function handlePointerOut(event: PointerEvent) {
      if (!event.relatedTarget) clearSpotlight();
    }

    window.addEventListener('pointermove', moveSpotlight, { passive: true });
    window.addEventListener('pointerout', handlePointerOut);
    window.addEventListener('blur', clearSpotlight);
    preference.addEventListener('change', clearSpotlight);
    return () => {
      clearSpotlight();
      window.removeEventListener('pointermove', moveSpotlight);
      window.removeEventListener('pointerout', handlePointerOut);
      window.removeEventListener('blur', clearSpotlight);
      preference.removeEventListener('change', clearSpotlight);
    };
  }, [playing]);

  return (
    <div ref={surface} className="home-background fixed inset-0 -z-10 pointer-events-none select-none"
      data-home-motion={playing ? 'on' : 'off'} aria-hidden="true">
      <div className="home-background-gradient" />
      <div className="home-markdown-pattern">
        {pattern.map(({ mark, style }, index) => <span key={index} style={style}>{mark}</span>)}
      </div>
      <div className="home-background-spotlight" />
      <div className="home-markdown-pattern home-background-emboss">
        {pattern.map(({ mark, style }, index) => <span key={index} style={style}>{mark}</span>)}
      </div>
    </div>
  );
}
