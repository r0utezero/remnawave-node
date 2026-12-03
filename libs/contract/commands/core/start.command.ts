import { z } from 'zod';

import { REST_API } from '../../api';
import { CORE_TYPE_VALUES } from '../../constants';
import { CoreStartInternalsSchema, NodeSystemSchema } from '../../models';

/**
 * Starts (or switches to) a core on the node.
 *
 * `config` is core specific and validated by the core driver on the node:
 * - XRAY: full Xray JSON config
 * - AMNEZIAWG: `AwgCoreConfigSchema`
 */
export namespace StartCoreCommand {
    export const url = REST_API.CORE.START;
    export const RequestSchema = z.object({
        coreType: z.enum(CORE_TYPE_VALUES),
        internals: CoreStartInternalsSchema,
        config: z.record(z.string(), z.unknown()),
    });

    export type Request = z.infer<typeof RequestSchema>;

    export const ResponseSchema = z.object({
        response: z.object({
            isStarted: z.boolean(),
            coreType: z.enum(CORE_TYPE_VALUES),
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
