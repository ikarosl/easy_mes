import type { PersonnelStatus } from '@mes/contracts/personnel';
import type { PoolConnection } from 'mysql2/promise';

export interface PersonnelOption {
  id: string;
  code: string;
  name: string;
}
export interface PersonnelItem extends PersonnelOption {
  status: PersonnelStatus;
  version: number;
}
export interface PersonnelQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
  status?: PersonnelStatus;
}
export interface PersonnelInput {
  code: string;
  name: string;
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
  abstract options(query: Omit<PersonnelQuery, 'status'>): Promise<PersonnelPage<PersonnelOption>>;
  abstract requireActive(id: string, connection: PoolConnection): Promise<PersonnelOption>;
  abstract create(input: PersonnelInput, actorId: string): Promise<PersonnelItem>;
  abstract update(
    id: string,
    input: Pick<PersonnelInput, 'name' | 'status'> & { version: number },
    actorId: string,
  ): Promise<PersonnelItem>;
}
