import {
  DeleteObjectCommand,
  GetBucketVersioningCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { toBeijingDateString } from '@mes/utils';
import { createHash, randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { Readable } from 'node:stream';
import type { OnModuleDestroy } from '@nestjs/common';
import {
  loadTechnicalFileStorageConfig,
  type TechnicalFileStorageConfig,
} from '../../../config/env.js';
import {
  AttachmentStorage,
  type AttachmentBucketProbe,
  type AttachmentLocator,
  type AttachmentUpload,
  type StoredAttachment,
} from '../application/ports/attachment.storage.js';
import { AttachmentError } from '../domain/attachment.errors.js';
import type { TechnicalFileType } from '../domain/attachment.js';
import { createS3Client } from './s3-bucket.js';

export class S3AttachmentStorage
  implements AttachmentStorage, AttachmentBucketProbe, OnModuleDestroy
{
  private storage?: { config: TechnicalFileStorageConfig; client: S3Client };

  async checkBucket(signal: AbortSignal): Promise<void> {
    const { config, client } = this.connect();
    await client.send(new HeadBucketCommand({ Bucket: config.bucket }), { abortSignal: signal });
  }

  async store(
    file: AttachmentUpload,
    fileType: TechnicalFileType,
    versionNo: string | null,
  ): Promise<StoredAttachment> {
    const [year, month] = toBeijingDateString(Date.now()).split('-');
    const extension = extname(file.originalName)
      .toLowerCase()
      .replace(/[^.a-z0-9]/g, '')
      .slice(0, 12);
    const objectKey = [fileType, year, month, `${randomUUID()}${extension}`].join('/');
    let bucket: string;
    try {
      const { config, client } = this.connect();
      bucket = config.bucket;
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: objectKey,
          Body: file.buffer,
          ContentType: file.mimeType,
          ContentLength: file.buffer.length,
        }),
      );
    } catch {
      throw new AttachmentError('STORAGE_UNAVAILABLE', '附件存储失败');
    }
    return {
      fileName: file.originalName,
      originalName: file.originalName,
      storageProvider: 's3',
      bucket,
      objectKey,
      mimeType: file.mimeType,
      sizeBytes: file.buffer.length,
      checksumSha256: createHash('sha256').update(file.buffer).digest('hex'),
      fileType,
      versionNo,
    };
  }

  async read(locator: AttachmentLocator): Promise<Readable> {
    try {
      const response = await this.connect().client.send(
        new GetObjectCommand({ Bucket: this.bucket(locator), Key: locator.objectKey }),
      );
      if (response.Body instanceof Readable) return response.Body;
    } catch {
      throw new AttachmentError('STORAGE_UNAVAILABLE', '附件读取失败');
    }
    throw new AttachmentError('STORAGE_UNAVAILABLE', '附件读取失败');
  }

  async remove(locator: AttachmentLocator): Promise<void> {
    const bucket = this.bucket(locator);
    try {
      // 版本桶的普通 DeleteObject 仅生成删除标记，不能据此声称已物理清理。
      await this.requireUnversioned(bucket);
      await this.connect().client.send(
        new DeleteObjectCommand({ Bucket: bucket, Key: locator.objectKey }),
      );
      await this.requireUnversioned(bucket);
      await this.requireObjectAbsent(bucket, locator.objectKey);
    } catch (error) {
      if (error instanceof AttachmentError) throw error;
      throw new AttachmentError('STORAGE_UNAVAILABLE', '附件清理失败，可稍后重试');
    }
  }

  onModuleDestroy(): void {
    this.storage?.client.destroy();
  }

  private connect(): { config: TechnicalFileStorageConfig; client: S3Client } {
    if (!this.storage) {
      const config = loadTechnicalFileStorageConfig();
      this.storage = { config, client: createS3Client(config) };
    }
    return this.storage;
  }

  private bucket(locator: AttachmentLocator): string {
    if (locator.storageProvider !== 's3' || !locator.bucket)
      throw new AttachmentError('STORAGE_UNAVAILABLE', '附件对象定位不可用');
    return locator.bucket;
  }

  private async requireUnversioned(bucket: string): Promise<void> {
    const response = await this.connect().client.send(
      new GetBucketVersioningCommand({ Bucket: bucket }),
    );
    if (response.Status)
      throw new AttachmentError(
        'VERSIONED_BUCKET_UNSUPPORTED',
        '存储桶已启用过版本控制，当前不支持物理清理',
      );
  }

  private async requireObjectAbsent(bucket: string, objectKey: string): Promise<void> {
    try {
      await this.connect().client.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }));
    } catch (error) {
      if (httpStatus(error) === 404) return;
      throw error;
    }
    throw new AttachmentError('STORAGE_UNAVAILABLE', '附件对象仍然存在，可稍后重试清理');
  }
}

const httpStatus = (error: unknown): number | undefined => {
  if (!error || typeof error !== 'object') return undefined;
  const metadata: unknown = Reflect.get(error, '$metadata');
  if (!metadata || typeof metadata !== 'object') return undefined;
  const status: unknown = Reflect.get(metadata, 'httpStatusCode');
  return typeof status === 'number' ? status : undefined;
};
