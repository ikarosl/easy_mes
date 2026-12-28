import type { PersonnelCategory, PersonnelStatus } from '@mes/contracts/personnel';
import type { PoolConnection } from 'mysql2/promise';

export interface PersonnelOption {
  id: string;
  code: string;
  name: string;
  category: PersonnelCategory;
}
export interface PersonnelItem extends PersonnelOption {
  status: PersonnelStatus;
  version: number;
}
export type PersonnelCreated = Pick<PersonnelItem, 'id'>;
export interface PersonnelQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
  category?: PersonnelCategory;
  status?: PersonnelStatus;
}
export interface PersonnelOptionQuery extends Omit<PersonnelQuery, 'status'> {
  ids?: readonly string[];
}
export interface PersonnelInput {
  code: string;
  name: string;
  category: PersonnelCategory;
  status: PersonnelStatus;
}
export interface PersonnelPage<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
export abstract class TrackingPersonnelDirectory {
  abstract list(query: PersonnelQuery): Promise<PersonnelPage<PersonnelItem>>;
  abstract options(query: PersonnelOptionQuery): Promise<PersonnelPage<PersonnelOption>>;
  abstract requireActive(
    id: string,
    db: PoolConnection,
    category?: PersonnelCategory,
  ): Promise<PersonnelOption>;
  abstract create(input: PersonnelInput, actorId: string): Promise<PersonnelCreated>;
  abstract update(
    id: string,
    input: Pick<PersonnelInput, 'name' | 'category' | 'status'> & { version: number },
    actorId: string,
  ): Promise<void>;
}
