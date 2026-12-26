import { Input } from '@skylab-kulubu/skylcn-ui';
import type { InputHTMLAttributes, Ref } from 'react';

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  ref?: Ref<HTMLInputElement>;
};

/** A text, number, date or search input; skylcn-ui's Input under the name the pages use. */
export function Field({ className = '', ...props }: FieldProps) {
  return <Input {...props} className={className} />;
}
