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