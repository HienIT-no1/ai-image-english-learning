'use client';

import {useCallback, useEffect, useRef} from 'react';

/** Visual feedback only. Game rules resolve immediately when a letter is entered. */
export function useLetterShots() {
  const layer = useRef<HTMLDivElement>(null);

  const shoot = useCallback((letter: string, origin: Element|null, target: Element|null,
    correct: boolean, complete = false, combo = 0) => {
    const container = layer.current;
    if (!container || !origin || !target) return;
    const bounds = container.getBoundingClientRect();
    const from = origin.getBoundingClientRect(), to = target.getBoundingClientRect();
    const startX = from.left + from.width / 2 - bounds.left;
    const startY = from.top + from.height / 2 - bounds.top;
    const endX = to.left + to.width / 2 - bounds.left;
    const endY = to.top + to.height / 2 - bounds.top;
    const angle = Math.atan2(endY-startY, endX-startX)*180/Math.PI;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tone = correct ? complete || combo >= 5 ? 'combo' : 'hit' : 'miss';
    const bullet = document.createElement('span');
    bullet.className = `letter-bullet ${tone}`;
    bullet.textContent = letter.toUpperCase();
    bullet.style.setProperty('--shot-angle', `${angle}deg`);
    container.appendChild(bullet);
    const impact = () => {
      bullet.remove();
      if (!container.isConnected) return;
      const burst = document.createElement('span');
      burst.className = `letter-impact ${tone} ${complete ? 'finisher' : ''}`;
      burst.style.left = `${endX}px`;
      burst.style.top = `${endY}px`;
      burst.textContent = correct ? '\u2726' : '\u00d7';
      container.appendChild(burst);
      const animation = burst.animate([
        {transform:'translate(-50%, -50%) scale(.6)',opacity:1},
        {transform:`translate(-50%, -50%) scale(${reduced ? 1 : complete ? 2.2 : 1.5})`,opacity:0},
      ], {duration:reduced ? 300 : 500,easing:'ease-out'});
      animation.onfinish = () => burst.remove();
      if (target.isConnected) target.animate([
        {filter:correct ? 'brightness(1.5)' : 'brightness(1.2) saturate(2)'},
        {filter:'brightness(1)'},
      ], {duration:180});
    };
    const animation = bullet.animate([
      {transform:`translate(${reduced ? endX : startX}px, ${reduced ? endY : startY}px) translate(-50%, -50%) scale(.75)`,opacity:1},
      {transform:`translate(${endX}px, ${endY}px) translate(-50%, -50%) scale(1)`,opacity:1},
    ], {duration:reduced ? 120 : 450,easing:'cubic-bezier(.2,.55,.55,1)',fill:'forwards'});
    animation.onfinish = impact;
    animation.oncancel = () => bullet.remove();
  }, []);
  return {layer, shoot};
}

export function LetterShotLayer({layer}: {layer: React.RefObject<HTMLDivElement|null>}) {
  useEffect(() => {
    const container = layer.current;
    return () => {
      container?.getAnimations({subtree: true}).forEach(animation => animation.cancel());
      container?.replaceChildren();
    };
  }, [layer]);
  return <div ref={layer} className="letter-shot-layer" aria-hidden="true"/>;
}
