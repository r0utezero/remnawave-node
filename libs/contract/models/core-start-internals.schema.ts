import { z } from 'zod';

import { NodeMetadataSchema } from './node-metadata.schema';

/**
 * Core-agnostic part of a core start request: node metadata, integrations
 * and per-inbound user hashes used to skip unnecessary restarts.
 */
export const CoreStartInternalsSchema = z.object({
    metadata: NodeMetadataSchema.optional(),
    integrations: z.record(z.string(), z.unknown()).optional(),
    forceRestart: z.boolean().default(false),
    hashes: z.object({
        emptyConfig: z.string(),
        inbounds: z.array(
            z.object({
                usersCount: z.number(),
                hash: z.string(),
                tag: z.string(),
            }),
        ),
    }),
});

export type TCoreStartInternals = z.infer<typeof CoreStartInternalsSchema>;
