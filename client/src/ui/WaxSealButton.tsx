import type { ButtonHTMLAttributes } from 'react';
import { useImageUrl } from './assets-context';

/**
 * The primary action of a screen or panel (at most one per screen): a wax-red seal with a
 * blood-red shadow and a bone-white highlight; disabled, it turns to palette greys.
 */
export function WaxSealButton({
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  const seal = useImageUrl(disabled ? 'ui/wax-seal-disabled.png' : 'ui/wax-seal.png');
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled}
      aria-disabled={disabled === true ? true : rest['aria-disabled']}
      className="wax-seal-button"
    >
      <span
        aria-hidden="true"
        className="wax-seal-button__seal"
        style={seal === undefined ? undefined : { backgroundImage: seal }}
      />
      <span>{children}</span>
    </button>
  );
}
