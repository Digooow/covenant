import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BOOK_CONTENT_TYPE } from '@covenant/shared';
import type { ApiEnvConfig } from '../../config/env.schema';
import {
  OBJECT_STORAGE_PORT,
  type ObjectStorageReadWritePort,
} from '../../infra/object-storage.port';

export const BOOK_CONTENT_STORAGE_PORT = Symbol('BOOK_CONTENT_STORAGE_PORT');

export interface StoredBookContent {
  readonly sha256: string;
  readonly contentLength: number;
}

export interface LoadedBookContent {
  readonly content: string;
  readonly sha256: string;
}

/** Contrato enxuto (ISP) usado pelo domínio de livros: texto entra e sai, bytes ficam na borda. */
export interface BookContentStoragePort {
  writeContent(key: string, content: string): Promise<StoredBookContent>;
  readContent(key: string): Promise<LoadedBookContent | null>;
  removeContent(key: string): Promise<void>;
}

@Injectable()
export class S3BookContentStorage implements BookContentStoragePort {
  private readonly bucket: string;

  constructor(
    @Inject(OBJECT_STORAGE_PORT)
    private readonly storage: ObjectStorageReadWritePort,
    config: ConfigService<ApiEnvConfig, true>,
  ) {
    this.bucket = config.get('S3_BUCKET_SAVES', { infer: true });
  }

  async writeContent(key: string, content: string): Promise<StoredBookContent> {
    const stored = await this.storage.putObject({
      bucket: this.bucket,
      key,
      body: Buffer.from(content, 'utf8'),
      contentType: BOOK_CONTENT_TYPE,
    });
    return { sha256: stored.sha256, contentLength: stored.contentLength };
  }

  async readContent(key: string): Promise<LoadedBookContent | null> {
    const bytes = await this.storage.getObject(this.bucket, key);
    if (!bytes) {
      return null;
    }
    return {
      content: Buffer.from(bytes).toString('utf8'),
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
  }

  removeContent(key: string): Promise<void> {
    return this.storage.deleteObject(this.bucket, key);
  }
}
