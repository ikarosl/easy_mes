import { textLength } from '@mes/contracts/text';
import { ValidateBy, type ValidationOptions } from 'class-validator';

export function MaxTextLength(limit: number, options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'maxTextLength',
      constraints: [limit],
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' && value.length <= limit * 2 && textLength(value) <= limit,
      },
    },
    options,
  );
}
