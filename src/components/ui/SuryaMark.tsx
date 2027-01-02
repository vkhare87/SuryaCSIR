import clsx from 'clsx';
import suryaSun from '../../assets/surya-sun.svg';

interface SuryaMarkProps {
  className?: string;
  /** Pass '' where the word SURYA is already next to the mark. */
  alt?: string;
}

/** SURYA sun. The glow, the turning rays and the reduced-motion rule are in the SVG file. */
export function SuryaMark({ className, alt = 'SURYA' }: SuryaMarkProps) {
  return <img src={suryaSun} alt={alt} className={clsx('object-contain shrink-0', className)} />;
}
