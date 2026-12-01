import { loadWorkspaceEnv, readPort } from '@mes/config';

export interface TechnicalFileStorageConfig {
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  forcePathStyle: boolean;
}

export const loadTechnicalFileStorageConfig = (): TechnicalFileStorageConfig => {
  loadWorkspaceEnv();
  const endpoint = optionalUrl('S3_ENDPOINT') ?? `http://127.0.0.1:${readPort('MINIO_API_PORT', 39000)}`;
  return {
    endpoint,
    region: process.env.S3_REGION?.trim() || 'us-east-1',
    bucket: process.env.S3_BUCKET?.trim() || 'mes-technical-files',
    accessKeyId: required('S3_ACCESS_KEY_ID'),
    secretAccessKey: required('S3_SECRET_ACCESS_KEY'),
    ...(process.env.S3_SESSION_TOKEN?.trim()
      ? { sessionToken: process.env.S3_SESSION_TOKEN.trim() }
      : {}),
    forcePathStyle: boolean('S3_FORCE_PATH_STYLE', true),
  };
};

/** 读取非空环境变量，避免带着不完整配置启动服务。 */
const required = (name: string) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`缺少必填环境变量：${name}`);
  return value;
};

const boolean = (name: string, fallback: boolean) => {
  const value = process.env[name]?.trim().toLowerCase();
  if (!value) return fallback;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new Error(`${name} 必须是 true 或 false`);
};

const optionalUrl = (name: string) => {
  const value = process.env[name]?.trim();
  if (!value) return undefined;
  try {
    return new URL(value).toString().replace(/\/$/, '');
  } catch {
    throw new Error(`${name} 必须是有效的 URL`);
  }
};
