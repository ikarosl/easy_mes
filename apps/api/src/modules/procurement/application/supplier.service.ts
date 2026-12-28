import { Injectable } from '@nestjs/common';
import { normalizeSupplierName } from '../domain/supplier.js';
import {
  type SavedSupplier,
  type SupplierListFilter,
  type SupplierPage,
  SupplierRepository,
  type UpdateSupplierCommand,
} from './ports/supplier.repository.js';

export const supplierPageDefaults = { page: 1, pageSize: 10 };
export const supplierPageSizeMax = 100;

@Injectable()
export class SupplierService {
  constructor(private readonly repository: SupplierRepository) {}

  list(query: Partial<SupplierListFilter>): Promise<SupplierPage> {
    return this.repository.list({
      page: query.page ?? supplierPageDefaults.page,
      pageSize: query.pageSize ?? supplierPageDefaults.pageSize,
      keyword: query.keyword?.trim() || undefined,
    });
  }

  create(supplierName: string, actorId: string): Promise<SavedSupplier> {
    return this.repository.create(normalizeSupplierName(supplierName), actorId);
  }

  update(id: string, command: UpdateSupplierCommand, actorId: string): Promise<SavedSupplier> {
    return this.repository.update(
      id,
      { supplierName: normalizeSupplierName(command.supplierName), version: command.version },
      actorId,
    );
  }
}
