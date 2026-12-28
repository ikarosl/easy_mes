import type {
  CatalogPage,
  CatalogStatusResult,
  CatalogPageFilter,
  ProductEditor,
} from '../../application/ports/product.repository.js';
import type { ProductStatus, ProductStatusChange } from '../../domain/product.js';
import type {
  ProcessStep,
  ProcessStepFields,
  ProcessStepOption,
  ProcessStepRouteDefinition,
  ProcessStepWithSop,
} from '../domain/process-step.js';

export interface ProcessStepFilter extends CatalogPageFilter {
  stepType?: ProcessStepFields['stepType'];
  keyword?: string;
  status?: ProductStatus;
}

export type SavedProcessStep = Pick<ProcessStep, 'id' | 'version' | 'stepCode' | 'stepName'>;

export type UpdateProcessStep = Partial<ProcessStepFields> & { version: number };

export interface ProcessStepSopChange {
  version: number;
  fileId: string | null;
}

export abstract class ProcessStepRepository {
  abstract list(filter: ProcessStepFilter): Promise<CatalogPage<ProcessStepWithSop>>;
  abstract listOptions(): Promise<ProcessStepOption[]>;
  abstract get(id: string): Promise<ProcessStepWithSop>;
  abstract create(input: ProcessStepFields, actorId: string): Promise<SavedProcessStep>;
  abstract update(
    id: string,
    input: UpdateProcessStep,
    actor: ProductEditor,
  ): Promise<SavedProcessStep>;
  abstract setStatus(
    id: string,
    input: ProductStatusChange,
    actorId: string,
  ): Promise<CatalogStatusResult>;
  abstract requireCurrentVersion(id: string, version: number): Promise<void>;
  abstract setDefaultSop(
    id: string,
    input: ProcessStepSopChange,
    actorId: string,
    action: 'process-step.upload-sop' | 'process-step.default-sop',
  ): Promise<ProcessStepWithSop>;
  abstract requireEnabled(
    id: string,
    type?: ProcessStepFields['stepType'],
  ): Promise<ProcessStepRouteDefinition>;
  abstract listAuxiliarySteps(): Promise<
    Pick<ProcessStepRouteDefinition, 'id' | 'stepCode' | 'stepName'>[]
  >;
}
