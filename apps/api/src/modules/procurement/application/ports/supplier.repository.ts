import type { Supplier } from '../../domain/supplier.js';

export interface SupplierListFilter {
  page: number;
  pageSize: number;
  keyword?: string;
}

export interface SupplierPage {
  items: Supplier[];
  total: number;
  page: number;
  pageSize: number;
}

export interface UpdateSupplierCommand {
  supplierName: string;
  version: number;
}

export abstract class SupplierRepository {
  abstract list(filter: SupplierListFilter): Promise<SupplierPage>;
  abstract create(supplierName: string, actorId: string): Promise<Supplier>;
  abstract update(id: string, command: UpdateSupplierCommand, actorId: string): Promise<Supplier>;
}
