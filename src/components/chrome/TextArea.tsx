import { Textarea } from '@skylab-kulubu/skylcn-ui';
import type { Ref, TextareaHTMLAttributes } from 'react';

type TextAreaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  ref?: Ref<HTMLTextAreaElement>;
};

export function TextArea(props: TextAreaProps) {
  return <Textarea {...props} />;
}
