import { z } from 'zod';

import { REST_API } from '../../api';
import {
    AwgInterfaceSchema,
    AwgPeerSchema,
    NodeMetadataSchema,
    NodeSystemSchema,
} from '../../models';

export namespace StartAwgCommand {
    export const url = REST_API.AWG.START;
    export const RequestSchema = z.object({
        internals: z.object({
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
        }),
        awgConfig: z.object({
            interfaces: z.array(AwgInterfaceSchema),
            peers: z.array(AwgPeerSchema),
        }),
    });

    export type Request = z.infer<typeof RequestSchema>;

    export const ResponseSchema = z.object({
        response: z.object({
            isStarted: z.boolean(),
            version: z.string().nullable(),
            error: z.string().nullable(),
            nodeInformation: z.object({
                version: z.string().nullable(),
            }),
            system: NodeSystemSchema,
        }),
    });

    export type Response = z.infer<typeof ResponseSchema>;
}
