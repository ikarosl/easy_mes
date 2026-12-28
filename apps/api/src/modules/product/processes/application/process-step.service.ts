import { Injectable } from '@nestjs/common';
import { AttachmentService, type AttachmentUpload } from '../../../attachment/public.js';
import { catalogPageFilter, normalizeOptionalRemark } from '../../application/catalog-input.js';
import type {
  CatalogPage,
  CatalogStatusResult,
  ProductEditor,
} from '../../application/ports/product.repository.js';
import { uploadProductTechnicalFile } from '../../application/upload-product-technical-file.js';
import type { ProductStatusChange } from '../../domain/product.js';
import type {
  ProcessStepFields,
  ProcessStepOption,
  ProcessStepRouteDefinition,
  ProcessStepWithSop,
} from '../domain/process-step.js';
import {
  ProcessStepRepository,
  type ProcessStepFilter,
  type SavedProcessStep,
  type ProcessStepSopChange,
  type UpdateProcessStep,
} from './process-step.repository.js';

type CreateProcessStep = Pick<ProcessStepFields, 'stepCode' | 'stepName' | 'status'> &
  Partial<Pick<ProcessStepFields, 'description' | 'remark' | 'stepType'>>;

@Injectable()
export class ProcessStepService {
  constructor(
    private readonly steps: ProcessStepRepository,
    private readonly attachments: AttachmentService,
  ) {}

  list(query: Partial<ProcessStepFilter>): Promise<CatalogPage<ProcessStepWithSop>> {
    return this.steps.list({
      ...catalogPageFilter(query),
      stepType: query.stepType,
      keyword: query.keyword?.trim() || undefined,
      status: query.status,
    });
  }

  listOptions(): Promise<ProcessStepOption[]> {
    return this.steps.listOptions();
  }

  get(id: string): Promise<ProcessStepWithSop> {
    return this.steps.get(id);
  }

  create(input: CreateProcessStep, actorId: string): Promise<SavedProcessStep> {
    return this.steps.create(
      {
        stepCode: input.stepCode.trim(),
        stepName: input.stepName.trim(),
        stepType: input.stepType ?? 'regular',
        description: input.description?.trim() || null,
        status: input.status,
        remark: input.remark?.trim() || null,
      },
      actorId,
    );
  }

  update(id: string, input: UpdateProcessStep, actor: ProductEditor): Promise<SavedProcessStep> {
    return this.steps.update(
      id,
      {
        ...input,
        stepCode: input.stepCode?.trim(),
        stepName: input.stepName?.trim(),
        description: normalizeOptionalRemark(input.description),
        remark: normalizeOptionalRemark(input.remark),
      },
      actor,
    );
  }

  setStatus(id: string, input: ProductStatusChange, actorId: string): Promise<CatalogStatusResult> {
    return this.steps.setStatus(id, input, actorId);
  }

  async uploadSop(
    id: string,
    version: number,
    file: AttachmentUpload,
    actorId: string,
  ): Promise<ProcessStepWithSop> {
    await this.steps.requireCurrentVersion(id, version);
    const { id: fileId } = await uploadProductTechnicalFile(this.attachments, file, 'sop', actorId);
    return this.steps.setDefaultSop(id, { version, fileId }, actorId, 'process-step.upload-sop');
  }

  setDefaultSop(
    id: string,
    input: ProcessStepSopChange,
    actorId: string,
  ): Promise<ProcessStepWithSop> {
    return this.steps.setDefaultSop(id, input, actorId, 'process-step.default-sop');
  }

  requireEnabledForRoute(id: string): Promise<ProcessStepRouteDefinition> {
    return this.steps.requireEnabled(id);
  }

  requireAuxiliaryStep(id: string): Promise<ProcessStepRouteDefinition> {
    return this.steps.requireEnabled(id, 'auxiliary');
  }

  listAuxiliarySteps() {
    return this.steps.listAuxiliarySteps();
  }
}
