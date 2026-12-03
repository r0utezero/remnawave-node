import { Injectable, Logger } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';

import { fail, ok, TResult } from '@common/types';
import { getSystemStats } from '@common/utils/get-system-stats';
import { ERRORS } from '@libs/contracts/constants';

import { GetTorrentBlockerReportsCountQuery } from '../_plugin/queries/get-torrent-blocker-reports-count';
import { CoreManagerService } from '../core/core-manager.service';
import { GetInterfaceStatsQuery } from '../network-stats/queries/get-interface-stats/get-interface-stats.query';
import { IGetUserOnlineStatusRequest } from './interfaces';
import {
    GetAllInboundsStatsResponseModel,
    GetAllOutboundsStatsResponseModel,
    GetCombinedStatsResponseModel,
    GetInboundStatsResponseModel,
    GetOutboundStatsResponseModel,
    GetSystemStatsResponseModel,
    GetUserIpListResponseModel,
    GetUserOnlineStatusResponseModel,
    GetUsersIpListResponseModel,
    GetUsersStatsResponseModel,
} from './models';

/**
 * Stats of the active core. Core specific collection lives in the core drivers.
 */
@Injectable()
export class StatsService {
    private readonly logger = new Logger(StatsService.name);

    constructor(
        private readonly coreManager: CoreManagerService,
        private readonly queryBus: QueryBus,
    ) {}

    public async getUserOnlineStatus(
        body: IGetUserOnlineStatusRequest,
    ): Promise<TResult<GetUserOnlineStatusResponseModel>> {
        try {
            const isOnline = await this.coreManager.getActive().getUserOnlineStatus(body.username);

            return ok(new GetUserOnlineStatusResponseModel(isOnline));
        } catch (error) {
            this.logger.error(error);
            return ok(new GetUserOnlineStatusResponseModel(false));
        }
    }

    public async getSystemStats(): Promise<TResult<GetSystemStatsResponseModel>> {
        try {
            const runtimeStats = await this.coreManager.getActive().getRuntimeStats();

            if (!runtimeStats) {
                return fail(ERRORS.FAILED_TO_GET_SYSTEM_STATS);
            }

            const interfaceStats = await this.queryBus.execute(new GetInterfaceStatsQuery());
            const reportsCount = await this.queryBus.execute(
                new GetTorrentBlockerReportsCountQuery(),
            );

            return ok(
                new GetSystemStatsResponseModel(
                    runtimeStats,
                    { torrentBlocker: { reportsCount } },
                    { ...getSystemStats(), interface: interfaceStats },
                ),
            );
        } catch (error) {
            this.logger.error(error);
            return fail(ERRORS.FAILED_TO_GET_SYSTEM_STATS);
        }
    }

    public async getUsersStats(reset: boolean): Promise<TResult<GetUsersStatsResponseModel>> {
        try {
            const users = await this.coreManager.getActive().getUsersStats(reset);

            if (!users) {
                return fail(ERRORS.FAILED_TO_GET_USERS_STATS);
            }

            return ok(new GetUsersStatsResponseModel(users));
        } catch (error) {
            this.logger.error(error);
            return fail(ERRORS.FAILED_TO_GET_USERS_STATS);
        }
    }

    public async getInboundStats(
        tag: string,
        reset: boolean,
    ): Promise<TResult<GetInboundStatsResponseModel>> {
        try {
            const inbound = await this.coreManager.getActive().getInboundStats(tag, reset);

            if (!inbound) {
                return fail(ERRORS.FAILED_TO_GET_INBOUND_STATS);
            }

            return ok(new GetInboundStatsResponseModel(inbound));
        } catch (error) {
            this.logger.error(error);
            return fail(ERRORS.FAILED_TO_GET_INBOUND_STATS);
        }
    }

    public async getOutboundStats(
        tag: string,
        reset: boolean,
    ): Promise<TResult<GetOutboundStatsResponseModel>> {
        try {
            const outbound = await this.coreManager.getActive().getOutboundStats(tag, reset);

            if (!outbound) {
                return fail(ERRORS.FAILED_TO_GET_OUTBOUND_STATS);
            }

            return ok(new GetOutboundStatsResponseModel(outbound));
        } catch (error) {
            this.logger.error(error);
            return fail(ERRORS.FAILED_TO_GET_OUTBOUND_STATS);
        }
    }

    public async getAllInboundsStats(
        reset: boolean,
    ): Promise<TResult<GetAllInboundsStatsResponseModel>> {
        try {
            const inbounds = await this.coreManager.getActive().getInboundsStats(reset);

            if (!inbounds) {
                return fail(ERRORS.FAILED_TO_GET_INBOUNDS_STATS);
            }

            return ok(new GetAllInboundsStatsResponseModel(inbounds));
        } catch (error) {
            this.logger.error(error);
            return fail(ERRORS.FAILED_TO_GET_INBOUNDS_STATS);
        }
    }

    public async getAllOutboundsStats(
        reset: boolean,
    ): Promise<TResult<GetAllOutboundsStatsResponseModel>> {
        try {
            const outbounds = await this.coreManager.getActive().getOutboundsStats(reset);

            if (!outbounds) {
                return fail(ERRORS.FAILED_TO_GET_OUTBOUNDS_STATS);
            }

            return ok(new GetAllOutboundsStatsResponseModel(outbounds));
        } catch (error) {
            this.logger.error(error);
            return fail(ERRORS.FAILED_TO_GET_INBOUNDS_STATS);
        }
    }

    public async getCombinedStats(reset: boolean): Promise<TResult<GetCombinedStatsResponseModel>> {
        try {
            const core = this.coreManager.getActive();
            const inbounds = await core.getInboundsStats(reset);
            const outbounds = await core.getOutboundsStats(reset);

            if (!inbounds || !outbounds) {
                return fail(ERRORS.FAILED_TO_GET_COMBINED_STATS);
            }

            return ok(new GetCombinedStatsResponseModel(inbounds, outbounds));
        } catch (error) {
            this.logger.error(error);
            return fail(ERRORS.FAILED_TO_GET_COMBINED_STATS);
        }
    }

    public async getUserIpList(userId: string): Promise<TResult<GetUserIpListResponseModel>> {
        try {
            return ok(
                new GetUserIpListResponseModel(
                    await this.coreManager.getActive().getUserIpList(userId),
                ),
            );
        } catch (error) {
            this.logger.error(error);
            return ok(new GetUserIpListResponseModel([]));
        }
    }

    public async getUsersIpList(): Promise<TResult<GetUsersIpListResponseModel>> {
        try {
            return ok(
                new GetUsersIpListResponseModel(
                    await this.coreManager.getActive().getUsersIpList(),
                ),
            );
        } catch (error) {
            this.logger.error(error);
            return ok(new GetUsersIpListResponseModel([]));
        }
    }
}
