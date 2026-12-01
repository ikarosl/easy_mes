export type BusinessErrorKind = 'invalid-input' | 'unauthorized' | 'forbidden' | 'not-found' | 'conflict';

export class BusinessRuleError extends Error {
  constructor(
    readonly kind: BusinessErrorKind,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
