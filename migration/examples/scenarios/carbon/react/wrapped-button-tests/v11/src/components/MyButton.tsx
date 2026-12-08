import { Button } from '@carbon/react';
import type { ComponentType, ReactNode } from 'react';

type Tone = 'default' | 'danger' | 'quiet';

const KIND = {
  default: 'primary',
  danger: 'danger',
  quiet: 'ghost',
} as const;

export interface MyButtonProps {
  children: ReactNode;
  icon?: ComponentType<{ className?: string }>;
  tone?: Tone;
  onClick: () => void;
}

/** The app's own button: a thin wrapper that maps tones to Carbon kinds. */
export function MyButton({
  children,
  icon,
  tone = 'default',
  onClick,
}: MyButtonProps) {
  return (
    <Button
      className="my-button"
      kind={KIND[tone]}
      size="md"
      renderIcon={icon}
      iconDescription={typeof children === 'string' ? children : undefined}
      onClick={onClick}>
      {children}
    </Button>
  );
}
