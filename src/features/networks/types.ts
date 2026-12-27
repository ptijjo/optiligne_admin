import { z } from 'zod';

const countSchema = z.number().int().nonnegative();

export const networkSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  timezone: z.string(),
  enabled: z.boolean(),
  version_count: countSchema,
  active_version_id: z.string().nullable(),
});

export const networksSchema = z.array(networkSchema);

export const networkVersionSchema = z.object({
  id: z.string(),
  network_id: z.string(),
  feed_version: z.string(),
  publisher: z.string(),
  start_date: z.string(),
  end_date: z.string(),
  active: z.boolean(),
  created_at: z.iso.datetime({ offset: true }),

  route_count: countSchema,
  trip_count: countSchema,
  stop_count: countSchema,
  stop_time_count: countSchema,
  shape_count: countSchema,
});

export const networkVersionsSchema = z.array(networkVersionSchema);

export type Network = z.infer<typeof networkSchema>;

export type NetworkVersion = z.infer<typeof networkVersionSchema>;

export const importJobStatusSchema = z.enum([
  'pending',
  'running',
  'succeeded',
  'failed',
]);

export const importJobSchema = z.object({
  id: z.string(),
  network_id: z.string(),
  requested_by: z.string(),

  archive_name: z.string(),
  archive_bytes: countSchema,

  status: importJobStatusSchema,

  version_id: z.string().nullable(),
  created_new: z.boolean().nullable(),
  error_code: z.string(),

  attempts: countSchema,

  created_at: z.iso.datetime({ offset: true }),
  started_at: z.iso.datetime({ offset: true }).nullable(),
  finished_at: z.iso.datetime({ offset: true }).nullable(),
});

export const importJobsSchema = z.array(importJobSchema);

export type ImportJobStatus = z.infer<
  typeof importJobStatusSchema
>;

export type ImportJob = z.infer<
  typeof importJobSchema
>;