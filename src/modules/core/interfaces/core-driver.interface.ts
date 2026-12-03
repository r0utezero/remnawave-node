import { AddUserCommand, AddUsersCommand } from '@libs/contracts/commands';
import { TCoreType } from '@libs/contracts/constants';
import { TCoreStartInternals } from '@libs/contracts/models';

import { IInboundStat, IOutboundStat, IUserStat } from '../../stats/models/interfaces';

export interface ICoreOperationResult {
    success: boolean;
    error: null | string;
}

export interface ICoreStartResult {
    isStarted: boolean;
    error: null | string;
}

export interface ICoreUserRef {
    userId: string;
    hashUuid: string;
}

export interface ICoreDetailedIp {
    ip: string;
    lastSeen: Date;
}

export interface ICoreUserIps {
    userId: string;
    ips: ICoreDetailedIp[];
}

/**
 * Runtime counters reported in `GetSystemStats.xrayInfo`. Cores without a Go
 * runtime report zeros and their own uptime (the panel treats `null` as an
 * outdated node).
 */
export interface ICoreRuntimeStats {
    numGoroutine: number;
    numGC: number;
    alloc: number;
    totalAlloc: number;
    sys: number;
    mallocs: number;
    frees: number;
    liveObjects: number;
    pauseTotalNs: number;
    uptime: number;
}

/**
 * A proxy core the node can run. Exactly one core is active at a time;
 * `CoreManagerService` owns switching, integrations and the start lock,
 * drivers own everything core specific.
 *
 * To add a core: implement this interface in its own module, export the
 * driver and add it to `CORE_DRIVERS` in `CoreModule`.
 */
export interface ICoreDriver {
    readonly type: TCoreType;
    readonly displayName: string;

    getVersion(): null | string;
    isOnline(): boolean;

    /**
     * Starts the core, or keeps it running when `internals.hashes` match the
     * running state. `config` is the core specific payload of `StartCoreCommand`;
     * the driver validates it.
     */
    start(
        config: Record<string, unknown>,
        internals: TCoreStartInternals,
    ): Promise<ICoreStartResult>;

    /** Stops the core and releases its resources. Must be safe to call when not running. */
    stop(): Promise<void>;

    addUser(data: AddUserCommand.Request): Promise<ICoreOperationResult>;
    addUsers(data: AddUsersCommand.Request): Promise<ICoreOperationResult>;
    removeUsers(users: ICoreUserRef[]): Promise<ICoreOperationResult>;

    /** IPs whose TCP connections should be dropped for the user, `null` if unsupported. */
    getUserConnectionIps(userId: string): Promise<null | string[]>;

    /** `null` when the core is not reachable. */
    getRuntimeStats(): Promise<ICoreRuntimeStats | null>;
    getUserOnlineStatus(userId: string): Promise<boolean>;
    /** `null` when stats could not be collected. */
    getUsersStats(reset: boolean): Promise<IUserStat[] | null>;
    getInboundsStats(reset: boolean): Promise<IInboundStat[] | null>;
    getOutboundsStats(reset: boolean): Promise<IOutboundStat[] | null>;
    getInboundStats(tag: string, reset: boolean): Promise<IInboundStat | null>;
    getOutboundStats(tag: string, reset: boolean): Promise<IOutboundStat | null>;
    getUserIpList(userId: string): Promise<ICoreDetailedIp[]>;
    getUsersIpList(): Promise<ICoreUserIps[]>;
}
