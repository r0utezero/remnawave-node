import { z } from 'zod';

import { REST_API } from '../../api';

/**
 * Stops the active core, whichever it is.
 */
export namespace StopCoreCommand {
    export const url = REST_API.CORE.STOP;

    export const ResponseSchema = z.object({
        response: z.object({
            isStopped: z.boolean(),
        }),
    });

    export type Response = z.infer<typeof ResponseSchema>;
}
