'use client';

import { useState, type InputHTMLAttributes } from 'react';
import { formatPhoneTyping } from '@/lib/phoneTyping';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'defaultValue' | 'onChange'> & {
  defaultValue?: string | null;
  /** Told the box's text on every change, already formatted. */
  onValue?: (value: string) => void;
};

/**
 * A phone box that writes the dashes itself (Jim 12/1: "format the phone number
 * boxes"). It holds its own text, so a form's reset() does not empty it: give
 * it a new `key` to start over.
 */
export function PhoneInput({ defaultValue, onValue, ...rest }: Props) {
  const [value, setValue] = useState(() => formatPhoneTyping(defaultValue));
  return (
    <input
      {...rest}
      type="tel"
      inputMode="tel"
      autoComplete="off"
      value={value}
      onChange={(e) => {
        const next = formatPhoneTyping(e.target.value);
        setValue(next);
        onValue?.(next);
      }}
    />
  );
}
