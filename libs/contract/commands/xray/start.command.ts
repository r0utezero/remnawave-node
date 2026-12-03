import { z } from 'zod';

import { REST_API } from '../../api';
import { CoreStartInternalsSchema, NodeSystemSchema } from '../../models';

export namespace StartXrayCommand {
    export const url = REST_API.XRAY.START;
    export const RequestSchema = z.object({
        internals: CoreStartInternalsSchema,
        xrayConfig: z.record(z.string(), z.unknown()),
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
