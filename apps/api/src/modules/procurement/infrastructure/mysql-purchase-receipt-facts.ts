import type { PoolConnection } from 'mysql2/promise';

// 采购单可独立部署。到货阶段在这里接入有效到货累计和历史登记查询。
export async function listReceivedQuantities(
  _db: PoolConnection,
  _orderId: string,
): Promise<ReadonlyMap<string, string>> {
  return new Map();
}

// 写入场景必须持有采购主单锁。接入到货后，作废记录仍算历史登记。
export async function hasPurchaseReceiptHistory(_db: PoolConnection, _orderId: string): Promise<boolean> {
  return false;
}
