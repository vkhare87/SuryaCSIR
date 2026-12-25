import clsx from 'clsx';
import suryaMark from '../../assets/surya-mark.png';

interface SuryaMarkProps {
  className?: string;
  /** Pass '' where the word SURYA is already next to the mark. */
  alt?: string;
}

/** SURYA symbol on an ivory tile: its navy ink disappears on dark surfaces. */
export function SuryaMark({ className, alt = 'SURYA' }: SuryaMarkProps) {
  return <img src={suryaMark} alt={alt} className={clsx('bg-ivory object-contain shrink-0', className)} />;
}
