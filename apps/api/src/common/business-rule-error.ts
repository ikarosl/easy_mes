export type BusinessErrorKind =
  | 'invalid-input'
  | 'unauthorized'
  | 'forbidden'
  | 'not-found'
  | 'conflict'
  | 'payload-too-large'
  | 'unsupported-media-type'
  | 'bad-gateway';

export class BusinessRuleError extends Error {
  constructor(
    readonly kind: BusinessErrorKind,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
