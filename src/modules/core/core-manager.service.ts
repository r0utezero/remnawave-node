import ems from 'enhanced-ms';

import { Inject, Injectable, Logger } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';

import { ok, TResult } from '@common/types';
import { getSystemInfo, getSystemStats } from '@common/utils/get-system-stats';
import { CORE_TYPE, TCoreType } from '@libs/contracts/constants';
import { TCoreStartInternals } from '@libs/contracts/models';

import { IntegrationsService } from '@integration-modules/integrations.service';

import { ResetPluginsCommand } from '../_plugin/commands/reset-plugins/reset-plugins.command';
import { InternalService } from '../internal/internal.service';
import { GetInterfaceStatsQuery } from '../network-stats/queries/get-interface-stats/get-interface-stats.query';
import { CORE_DRIVERS, DEFAULT_CORE_TYPE } from './core.constants';
import { ICoreDriver } from './interfaces/core-driver.interface';
import {
    GetNodeHealthCheckResponseModel,
    StartCoreResponseModel,
    StopCoreResponseModel,
} from './models';

export interface IStopCoreOptions {
    withPluginCleanup?: boolean;
    withOnlineCheck?: boolean;
}

/**
 * Owns the active core of the node. Every request that touches a core goes
 * through here; drivers never stop or start each other.
 */
@Injectable()
export class CoreManagerService {
    private readonly logger = new Logger(CoreManagerService.name);
    private readonly drivers: Map<TCoreType, ICoreDriver>;
    private readonly nodeVersion: string;

    private activeType: null | TCoreType = null;
    private isStartProcessing = false;

    constructor(
        @Inject(CORE_DRIVERS) drivers: ICoreDriver[],
        private readonly integrations: IntegrationsService,
        private readonly internalService: InternalService,
        private readonly queryBus: QueryBus,
        private readonly commandBus: CommandBus,
    ) {
        this.drivers = new Map(drivers.map((driver) => [driver.type, driver]));
        this.nodeVersion = __RWNODE_VERSION__ ?? '0.0.0';

        if (!this.drivers.has(DEFAULT_CORE_TYPE)) {
            throw new Error(`Default core ${DEFAULT_CORE_TYPE} has no registered driver`);
        }
    }

    public getSupportedCores(): TCoreType[] {
        return Array.from(this.drivers.keys());
    }

    public getActiveType(): null | TCoreType {
        return this.activeType;
    }

    /**
     * Driver that serves user and stats requests: the active core, or the
     * default core while nothing has been started yet.
     */
    public getActive(): ICoreDriver {
        return this.drivers.get(this.activeType ?? DEFAULT_CORE_TYPE)!;
    }

    public getDriver(type: TCoreType): ICoreDriver | undefined {
        return this.drivers.get(type);
    }

    public async start(
        coreType: TCoreType,
        config: Record<string, unknown>,
        internals: TCoreStartInternals,
        ip: string,
    ): Promise<TResult<StartCoreResponseModel>> {
        const tm = performance.now();
        const driver = this.drivers.get(coreType);
        const system = {
            info: getSystemInfo(),
            stats: getSystemStats(),
            interface: await this.queryBus.execute(new GetInterfaceStatsQuery()),
        };

        const response = (isStarted: boolean, error: null | string) =>
            ok(
                new StartCoreResponseModel(
                    isStarted,
                    coreType,
                    driver?.getVersion() ?? null,
                    error,
                    { version: this.nodeVersion },
                    system,
                ),
            );

        if (!driver) {
            this.logger.error(`Core ${coreType} is not supported by this node`);
            return response(false, `Core ${coreType} is not supported by this node`);
        }

        if (this.isStartProcessing) {
            this.logger.warn('Request already in progress');
            return response(false, 'Request already in progress');
        }

        this.isStartProcessing = true;

        try {
            const previous = this.activeType ? this.drivers.get(this.activeType) : undefined;

            if (previous && previous.type !== coreType) {
                this.logger.warn(
                    `Switching core: ${previous.displayName} -> ${driver.displayName}`,
                );

                await previous.stop();
                this.internalService.cleanup();
                this.activeType = null;
            }

            const integrations = await this.integrations.sync(
                internals.integrations,
                internals.metadata,
            );

            if (integrations.error) {
                this.logger.error(`Failed to sync integrations: ${integrations.error}`);
                return response(false, integrations.error);
            }

            if (internals.forceRestart) {
                this.logger.warn('Force restart requested');
            }

            this.activeType = coreType;

            const { isStarted, error } = await driver.start(config, internals);

            return response(isStarted, error);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);

            this.logger.error(`Failed to start ${driver.displayName}: ${message}`);

            return response(false, message);
        } finally {
            this.logger.log(
                `Attempt to start ${driver.displayName} took: ${ems(performance.now() - tm, {
                    extends: 'short',
                    includeMs: true,
                })} (IP: ${ip})`,
            );

            this.isStartProcessing = false;
        }
    }

    public async stop(options: IStopCoreOptions = {}): Promise<TResult<StopCoreResponseModel>> {
        const { withPluginCleanup = false, withOnlineCheck = false } = options;
        const driver = this.getActive();

        try {
            if (withPluginCleanup) {
                await this.commandBus.execute(new ResetPluginsCommand());
            }

            if (withOnlineCheck && !driver.isOnline()) {
                return ok(new StopCoreResponseModel(true));
            }

            await driver.stop();
            await this.integrations.stop();

            this.internalService.cleanup();
            this.activeType = null;

            return ok(new StopCoreResponseModel(true));
        } catch (error) {
            this.logger.error(`Failed to stop ${driver.displayName}: ${error}`);
            return ok(new StopCoreResponseModel(false));
        }
    }

    public getNodeHealthCheck(): TResult<GetNodeHealthCheckResponseModel> {
        const active = this.activeType ? this.drivers.get(this.activeType) : undefined;

        return ok(
            new GetNodeHealthCheckResponseModel({
                isAlive: true,
                xrayInternalStatusCached: active?.isOnline() ?? false,
                xrayVersion: this.drivers.get(CORE_TYPE.XRAY)?.getVersion() ?? null,
                nodeVersion: this.nodeVersion,
                coreType: this.activeType,
                coreVersion: active?.getVersion() ?? null,
                supportedCores: this.getSupportedCores(),
            }),
        );
    }
}
