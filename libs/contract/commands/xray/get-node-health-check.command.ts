import { z } from 'zod';

import { REST_API } from '../../api';
import { CORE_TYPE_VALUES } from '../../constants';

export namespace GetNodeHealthCheckCommand {
    export const url = REST_API.XRAY.NODE_HEALTH_CHECK;

    export const ResponseSchema = z.object({
        response: z.object({
            isAlive: z.boolean(),
            xrayInternalStatusCached: z.boolean(),
            xrayVersion: z.string().nullable(),
            nodeVersion: z.string(),
            coreType: z.enum(CORE_TYPE_VALUES).nullable().optional(),
            coreVersion: z.string().nullable().optional(),
            /** Cores this node can run. Absent on nodes without multi-core support (Xray only). */
            supportedCores: z.array(z.enum(CORE_TYPE_VALUES)).optional(),
        }),
    });

    export type Response = z.infer<typeof ResponseSchema>;
}
