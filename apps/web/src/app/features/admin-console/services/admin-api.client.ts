import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  type AdminDatabaseQuery,
  type AdminDatabaseSummaryResponse,
  AdminDatabaseSummaryResponseSchema,
  type AdminKafkaSummaryResponse,
  AdminKafkaSummaryResponseSchema,
  type AdminOutboxRetryResponse,
  AdminOutboxRetryResponseSchema,
  type AdminOverviewResponse,
  AdminOverviewResponseSchema,
  type AdminRedisPurgeInput,
  type AdminRedisPurgeResponse,
  AdminRedisPurgeResponseSchema,
  type AdminRedisQuery,
  type AdminRedisSummaryResponse,
  AdminRedisSummaryResponseSchema,
  type AdminTelemetryResponse,
  AdminTelemetryResponseSchema,
  type AdminUsersQuery,
  type AdminUsersResponse,
  AdminUsersResponseSchema,
} from '@covenant/shared';
import { type Observable, map } from 'rxjs';

const ADMIN_BASE = '/api/v1/admin';

@Injectable({ providedIn: 'root' })
export class AdminApiClient {
  private readonly http = inject(HttpClient);

  getOverview(): Observable<AdminOverviewResponse> {
    return this.http
      .get<unknown>(`${ADMIN_BASE}/overview`, { withCredentials: true })
      .pipe(map((raw) => AdminOverviewResponseSchema.parse(raw)));
  }

  listUsers(query: Partial<AdminUsersQuery>): Observable<AdminUsersResponse> {
    let params = new HttpParams();
    if (query.limit !== undefined) params = params.set('limit', String(query.limit));
    if (query.offset !== undefined) params = params.set('offset', String(query.offset));
    if (query.q) params = params.set('q', query.q);
    if (query.role) params = params.set('role', query.role);
    if (query.verified) params = params.set('verified', query.verified);

    return this.http
      .get<unknown>(`${ADMIN_BASE}/users`, { params, withCredentials: true })
      .pipe(map((raw) => AdminUsersResponseSchema.parse(raw)));
  }

  getDatabaseSummary(query: Partial<AdminDatabaseQuery>): Observable<AdminDatabaseSummaryResponse> {
    let params = new HttpParams();
    if (query.outboxStatus) params = params.set('outboxStatus', query.outboxStatus);
    if (query.limit !== undefined) params = params.set('limit', String(query.limit));
    if (query.offset !== undefined) params = params.set('offset', String(query.offset));
    if (query.auditOffset !== undefined) {
      params = params.set('auditOffset', String(query.auditOffset));
    }

    return this.http
      .get<unknown>(`${ADMIN_BASE}/database/summary`, { params, withCredentials: true })
      .pipe(map((raw) => AdminDatabaseSummaryResponseSchema.parse(raw)));
  }

  retryOutboxEvent(eventId: string): Observable<AdminOutboxRetryResponse> {
    return this.http
      .post<unknown>(
        `${ADMIN_BASE}/database/outbox/${encodeURIComponent(eventId)}/retry`,
        {},
        { withCredentials: true },
      )
      .pipe(map((raw) => AdminOutboxRetryResponseSchema.parse(raw)));
  }

  getRedisSummary(query: Partial<AdminRedisQuery>): Observable<AdminRedisSummaryResponse> {
    let params = new HttpParams();
    if (query.prefix) params = params.set('prefix', query.prefix);
    if (query.limit !== undefined) params = params.set('limit', String(query.limit));

    return this.http
      .get<unknown>(`${ADMIN_BASE}/redis/summary`, { params, withCredentials: true })
      .pipe(map((raw) => AdminRedisSummaryResponseSchema.parse(raw)));
  }

  purgeRedisCache(input: AdminRedisPurgeInput): Observable<AdminRedisPurgeResponse> {
    return this.http
      .delete<unknown>(`${ADMIN_BASE}/redis/cache`, {
        body: input,
        withCredentials: true,
      })
      .pipe(map((raw) => AdminRedisPurgeResponseSchema.parse(raw)));
  }

  getKafkaSummary(): Observable<AdminKafkaSummaryResponse> {
    return this.http
      .get<unknown>(`${ADMIN_BASE}/kafka/summary`, { withCredentials: true })
      .pipe(map((raw) => AdminKafkaSummaryResponseSchema.parse(raw)));
  }

  getTelemetry(): Observable<AdminTelemetryResponse> {
    return this.http
      .get<unknown>(`${ADMIN_BASE}/telemetry`, { withCredentials: true })
      .pipe(map((raw) => AdminTelemetryResponseSchema.parse(raw)));
  }
}
