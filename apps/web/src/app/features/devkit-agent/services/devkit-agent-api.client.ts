import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  type DevkitAgentCatalogResponse,
  DevkitAgentCatalogResponseSchema,
  type DevkitAgentThreadDetail,
  DevkitAgentThreadDetailSchema,
  type DevkitAgentThreadListResponse,
  DevkitAgentThreadListResponseSchema,
  type ResumeDevkitAgentApprovalInput,
  type RunDevkitAgentInput,
} from '@covenant/shared';
import { map, type Observable } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class DevkitAgentApiClient {
  private readonly http = inject(HttpClient);

  getCatalog(): Observable<DevkitAgentCatalogResponse> {
    return this.http
      .get<unknown>('/api/v1/devkit-agent/catalog')
      .pipe(map((raw) => DevkitAgentCatalogResponseSchema.parse(raw)));
  }

  listThreads(limit = 20, offset = 0): Observable<DevkitAgentThreadListResponse> {
    return this.http
      .get<unknown>('/api/v1/devkit-agent/threads', {
        params: { limit: String(limit), offset: String(offset) },
      })
      .pipe(map((raw) => DevkitAgentThreadListResponseSchema.parse(raw)));
  }

  getThread(threadId: string): Observable<DevkitAgentThreadDetail> {
    return this.http
      .get<unknown>(`/api/v1/devkit-agent/threads/${encodeURIComponent(threadId)}`)
      .pipe(map((raw) => DevkitAgentThreadDetailSchema.parse(raw)));
  }

  runPrompt(input: RunDevkitAgentInput): Observable<DevkitAgentThreadDetail> {
    return this.http
      .post<unknown>('/api/v1/devkit-agent/runs', input)
      .pipe(map((raw) => DevkitAgentThreadDetailSchema.parse(raw)));
  }

  resumeApproval(
    threadId: string,
    input: ResumeDevkitAgentApprovalInput,
  ): Observable<DevkitAgentThreadDetail> {
    return this.http
      .post<unknown>(`/api/v1/devkit-agent/threads/${encodeURIComponent(threadId)}/resume`, input)
      .pipe(map((raw) => DevkitAgentThreadDetailSchema.parse(raw)));
  }

  deleteThread(
    threadId: string,
  ): Observable<{ readonly deleted: true; readonly threadId: string }> {
    return this.http.delete<{ readonly deleted: true; readonly threadId: string }>(
      `/api/v1/devkit-agent/threads/${encodeURIComponent(threadId)}`,
    );
  }
}
