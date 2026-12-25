import type { InventoryPage, StockSearch } from '../../application/stock-queries.js';

export interface StorageLocationSearch extends Pick<StockSearch, 'keyword' | 'page' | 'pageSize'> {
  enabled?: boolean;
}

export interface StorageLocationInput {
  name: string;
  enabled: boolean;
}

export interface StorageLocation extends StorageLocationInput {
  id: string;
  version: number;
}

export abstract class StorageLocationRepository {
  abstract list(query: StorageLocationSearch): Promise<InventoryPage<StorageLocation>>;
  abstract create(input: StorageLocationInput, actorId: string): Promise<{ id: string }>;
  abstract update(
    id: string,
    input: StorageLocationInput & { version: number },
    actorId: string,
  ): Promise<void>;
}
