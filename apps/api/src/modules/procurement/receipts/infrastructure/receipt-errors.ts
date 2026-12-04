import { BusinessRuleError } from '../../../../common/business-rule-error.js';

export function receiptNotFound(message = '到货单不存在。'): never {
  throw new BusinessRuleError('not-found', 'RECEIPT_NOT_FOUND', message);
}

export function receiptStateError(message: string): never {
  throw new BusinessRuleError('conflict', 'RECEIPT_STATE', message);
}
