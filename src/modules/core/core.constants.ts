import { CORE_TYPE } from '@libs/contracts/constants';

/** Injection token: array of all `ICoreDriver` implementations available on this node. */
export const CORE_DRIVERS = Symbol('CORE_DRIVERS');

/** Core that serves requests before the panel started any core (legacy behaviour). */
export const DEFAULT_CORE_TYPE = CORE_TYPE.XRAY;
