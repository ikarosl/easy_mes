import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { ReceiptInspectionSource } from '../application/purchase-receipt.js';
import { locateReceiptLine, readInspectionSource } from './queries/mysql-purchase-receipts.js';
import { receiptNotFound, receiptStateError } from './receipt-errors.js';

interface LockedReceipt extends RowDataPacket {
  id: string;
  receiptNo: string;
  isVoided: number;
  version: number;
}

interface LockedReceiptLine extends RowDataPacket {
  id: string;
  version: number;
}

export async function lockReceipt(db: PoolConnection, id: string): Promise<LockedReceipt> {
  const [[row]] = await db.execute<LockedReceipt[]>(
    `SELECT CAST(id AS CHAR) AS id, receipt_no AS receiptNo, is_voided AS isVoided, version
     FROM procurement_receipt WHERE id = CAST(? AS UNSIGNED) FOR UPDATE`,
    [id],
  );
  if (!row) receiptNotFound();
  return row;
}

export async function lockReceiptLines(
  db: PoolConnection,
  id: string,
): Promise<LockedReceiptLine[]> {
  const [rows] = await db.execute<LockedReceiptLine[]>(
    `SELECT CAST(id AS CHAR) AS id, version FROM procurement_receipt_line
     WHERE receipt_id = CAST(? AS UNSIGNED) ORDER BY line_no FOR UPDATE`,
    [id],
  );
  return rows;
}

export async function lockActiveReceiptLine(
  db: PoolConnection,
  id: string,
): Promise<LockedReceipt> {
  const { receiptId } = await locateReceiptLine(db, id);
  // 作废、事项和质量报告先锁同一主单，再锁需要写入的到货行。
  const receipt = await lockReceipt(db, receiptId);
  if (receipt.isVoided) receiptStateError('到货单已作废，可查阅历史记录。');
  const [[line]] = await db.execute<LockedReceiptLine[]>(
    `SELECT CAST(id AS CHAR) AS id, version FROM procurement_receipt_line
     WHERE id = CAST(? AS UNSIGNED) AND receipt_id = CAST(? AS UNSIGNED) FOR UPDATE`,
    [id, receiptId],
  );
  if (!line) receiptNotFound('到货明细不存在。');
  return receipt;
}

/** 在质量保存事务内调用。后续质量查询须读取当前版并加锁。 */
export async function lockValidReceiptLine(
  db: PoolConnection,
  id: string,
): Promise<ReceiptInspectionSource> {
  await lockActiveReceiptLine(db, id);
  return readInspectionSource(db, id);
}
