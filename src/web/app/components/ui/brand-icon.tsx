import { brandInitial, brandLogo } from '../../lib/brands';
import { categoryInk, categorySoft } from '../../lib/categories';

interface BrandIconProps {
  name: string;
  /** Tints the initial shown when there is no logo */
  category: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const BOX = {
  sm: 'w-7 h-7 rounded-[9px] text-[13px]',
  md: 'w-9 h-9 rounded-[12px] text-base',
  lg: 'w-14 h-14 rounded-[18px] text-2xl',
};

/** A payment's logo, or its initial. Decorative: the name is always beside it. */
export default function BrandIcon({ name, category, size = 'md', className = '' }: BrandIconProps) {
  const logo = brandLogo(name);
  const box = `${BOX[size]} shrink-0 inline-flex items-center justify-center ${className}`;
  if (logo) {
    return (
      <span aria-hidden className={`${box} bg-surface border border-line overflow-hidden`}>
        {/* PNGs are app icons and fill the tile; SVGs are bare marks and need a margin. */}
        <img src={logo} alt="" className={logo.endsWith('.png') ? 'w-full h-full object-cover' : 'w-[62%] h-[62%] object-contain'} />
      </span>
    );
  }
  // The letter is drawn by CSS so it never becomes part of the row's text.
  return (
    <span
      aria-hidden
      data-initial={brandInitial(name)}
      className={`${box} font-display font-extrabold leading-none before:content-[attr(data-initial)]`}
      style={{ background: categorySoft(category), color: categoryInk(category) }}
    />
  );
}
