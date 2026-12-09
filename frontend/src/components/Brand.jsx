// KantinFlow brand mark, reconstructed from the approved owner reference.
// Geometry is expressed on a 869 × 813 canvas and keeps the original
// two parallel flow bands, diagonal angle, thickness and negative space.
const MARK_VIEWBOX = '0 0 869 813';
const MARK_ASPECT = 869 / 813;
const MARK_PATHS = [
  'M535.2 0H869V215H509.7L277.8 469H0V254H303.1Z',
  'M590.8 344H869V559H565.4L333.6 813H0V598H358.9Z',
];

export function BrandMark({ size = 22, className = '', title }) {
  const width = Math.round(size * MARK_ASPECT * 100) / 100;
  const accessibility = title ? { role: 'img' } : { 'aria-hidden': true };

  return (
    <svg
      width={width}
      height={size}
      viewBox={MARK_VIEWBOX}
      fill="currentColor"
      focusable="false"
      className={className}
      {...accessibility}
    >
      {title ? <title>{title}</title> : null}
      {MARK_PATHS.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

export function BrandLockup({
  size = 22,
  name = 'KantinFlow',
  className = '',
  nameClassName = '',
  markClassName = '',
}) {
  const lockupClasses = ['brand-lockup', className].filter(Boolean).join(' ');
  const markClasses = ['brand-mark', markClassName].filter(Boolean).join(' ');
  const nameClasses = ['brand-name', nameClassName].filter(Boolean).join(' ');

  return (
    <span className={lockupClasses}>
      <span className={markClasses} aria-hidden="true">
        <BrandMark size={size} />
      </span>
      <span className={nameClasses}>{name}</span>
    </span>
  );
}
