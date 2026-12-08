import type { TransformFnParams } from 'class-transformer';

/** Trims strings before validation, so "   " fails @IsNotEmpty. */
export const trim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** An empty value ("") means none (null). */
export const emptyToNull = ({ value }: TransformFnParams): unknown => (value === '' ? null : value);
