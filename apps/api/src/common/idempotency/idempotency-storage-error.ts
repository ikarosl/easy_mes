export class IdempotencyStorageError extends Error {
  constructor(readonly kind: 'retryable' | 'corrupt') {
    super(
      kind === 'retryable'
        ? '暂时无法确认提交结果，请用同一请求标识重试。'
        : '无法读取首次保存的结果，请核对业务记录或联系管理员。',
    );
  }
}
