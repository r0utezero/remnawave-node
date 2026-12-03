import { hasCapNetAdmin } from 'sockdestroy';

import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { EventBus } from '@nestjs/cqrs';

import { XtlsApi } from '@remnawave/xtls-sdk';
import { InjectXtls } from '@remnawave/xtls-sdk-nestjs';
import { ISdkResponse } from '@remnawave/xtls-sdk/build/src/common/types';
import {
    AddUserResponseModel as AddUserResponseModelFromSdk,
    RemoveUserResponseModel as RemoveUserResponseModelFromSdk,
} from '@remnawave/xtls-sdk/build/src/handler/models';

import { AddUserCommand, AddUsersCommand } from '@libs/contracts/commands';
import { CORE_TYPE } from '@libs/contracts/constants';
import { TCoreStartInternals } from '@libs/contracts/models';

import { DropConnectionsEvent } from '../_plugin/events/drop-connections';
import {
    ICoreDetailedIp,
    ICoreDriver,
    ICoreOperationResult,
    ICoreRuntimeStats,
    ICoreStartResult,
    ICoreUserIps,
    ICoreUserRef,
} from '../core/interfaces/core-driver.interface';
import { InternalService } from '../internal/internal.service';
import { IInboundStat, IOutboundStat, IUserStat } from '../stats/models/interfaces';
import { XrayService } from './xray.service';

const SUCCESS: ICoreOperationResult = { success: true, error: null };

@Injectable()
export class XrayCoreDriver implements ICoreDriver, OnModuleInit {
    public readonly type = CORE_TYPE.XRAY;
    public readonly displayName = 'Xray';

    private readonly logger = new Logger(XrayCoreDriver.name);
    private capNetAdminAvailable = false;

    constructor(
        @InjectXtls() private readonly xtlsApi: XtlsApi,
        private readonly xrayService: XrayService,
        private readonly internalService: InternalService,
        private readonly eventBus: EventBus,
    ) {}

    public onModuleInit(): void {
        try {
            this.capNetAdminAvailable = hasCapNetAdmin();

            if (this.capNetAdminAvailable) {
                this.logger.log('[OK] CAP_NET_ADMIN is available');
            } else {
                this.logger.warn('CAP_NET_ADMIN is not available.');
            }
        } catch (error: unknown) {
            this.logger.error(error);
        }
    }

    public getVersion(): null | string {
        return this.xrayService.getVersion();
    }

    public isOnline(): boolean {
        return this.xrayService.isOnline();
    }

    public async start(
        config: Record<string, unknown>,
        internals: TCoreStartInternals,
    ): Promise<ICoreStartResult> {
        return this.xrayService.start(config, internals);
    }

    public async stop(): Promise<void> {
        await this.xrayService.stop();
    }

    public async addUser(data: AddUserCommand.Request): Promise<ICoreOperationResult> {
        const { data: requestData, hashData } = data;
        const response: Array<ISdkResponse<AddUserResponseModelFromSdk>> = [];
        const userId = requestData[0].username;
        let userIps: string[] | null = null;

        for (const item of requestData) {
            this.internalService.addXtlsConfigInbound(item.tag);
        }

        if (hashData.prevVlessUuid) {
            userIps = await this.getUserConnectionIps(userId);
        }

        for (const tag of this.internalService.getXtlsConfigInbounds()) {
            this.logger.debug(`Removing user: ${userId} from tag: ${tag}`);

            await this.xtlsApi.handler.removeUser(tag, userId);

            await this.internalService.removeUserFromInbound(
                tag,
                hashData.prevVlessUuid ?? hashData.vlessUuid,
            );
        }

        if (userIps && hashData.prevVlessUuid) {
            this.eventBus.publish(new DropConnectionsEvent(userIps));
        }

        for (const item of requestData) {
            let tempRes: ISdkResponse<AddUserResponseModelFromSdk> | null = null;

            this.logger.debug(`Adding user: ${item.username} with type: ${item.type}`);

            switch (item.type) {
                case 'trojan':
                    tempRes = await this.xtlsApi.handler.addTrojanUser({
                        tag: item.tag,
                        username: item.username,
                        password: item.password,
                        level: 0,
                    });
                    break;
                case 'vless':
                    tempRes = await this.xtlsApi.handler.addVlessUser({
                        tag: item.tag,
                        username: item.username,
                        uuid: item.uuid,
                        flow: item.flow,
                        level: 0,
                    });
                    break;
                case 'shadowsocks':
                    tempRes = await this.xtlsApi.handler.addShadowsocksUser({
                        tag: item.tag,
                        username: item.username,
                        password: item.password,
                        cipherType: item.cipherType,
                        ivCheck: false,
                        level: 0,
                    });
                    break;
                case 'shadowsocks22':
                    tempRes = await this.xtlsApi.handler.addShadowsocks2022User({
                        tag: item.tag,
                        username: item.username,
                        key: item.password,
                        level: 0,
                    });
                    break;
                case 'hysteria':
                    tempRes = await this.xtlsApi.handler.addHysteriaUser({
                        tag: item.tag,
                        username: item.username,
                        uuid: item.password,
                        level: 0,
                    });
                    break;
                default:
                    break;
            }

            if (!tempRes) continue;

            if (tempRes.isOk) {
                await this.internalService.addUserToInbound(item.tag, hashData.vlessUuid);
            }

            response.push(tempRes);
        }

        if (response.every((res) => !res.isOk)) {
            this.logger.error('Error adding users: ' + JSON.stringify(response, null, 2));

            return {
                success: false,
                error: response.find((res) => !res.isOk)?.message ?? null,
            };
        }

        return SUCCESS;
    }

    public async addUsers(data: AddUsersCommand.Request): Promise<ICoreOperationResult> {
        const { affectedInboundTags, users } = data;

        for (const tag of affectedInboundTags) {
            this.internalService.addXtlsConfigInbound(tag);
        }

        this.logger.log(
            `Adding ${users.length} users to inbounds: ${affectedInboundTags.join(', ')}`,
        );

        for (const user of users) {
            const { userData } = user;

            for (const tag of this.internalService.getXtlsConfigInbounds()) {
                await this.xtlsApi.handler.removeUser(tag, userData.userId);

                await this.internalService.removeUserFromInbound(tag, userData.hashUuid);
            }

            for (const item of user.inboundData) {
                let tempRes: ISdkResponse<AddUserResponseModelFromSdk> | null = null;

                switch (item.type) {
                    case 'trojan':
                        tempRes = await this.xtlsApi.handler.addTrojanUser({
                            tag: item.tag,
                            username: userData.userId,
                            password: userData.trojanPassword,
                            level: 0,
                        });
                        break;
                    case 'vless':
                        tempRes = await this.xtlsApi.handler.addVlessUser({
                            tag: item.tag,
                            username: userData.userId,
                            uuid: userData.vlessUuid,
                            flow: item.flow,
                            level: 0,
                        });
                        break;
                    case 'shadowsocks':
                        tempRes = await this.xtlsApi.handler.addShadowsocksUser({
                            tag: item.tag,
                            username: userData.userId,
                            password: userData.ssPassword,
                            cipherType: 0,
                            ivCheck: false,
                            level: 0,
                        });
                        break;
                    case 'shadowsocks22':
                        tempRes = await this.xtlsApi.handler.addShadowsocks2022User({
                            tag: item.tag,
                            username: userData.userId,
                            key: Buffer.from(userData.ssPassword).toString('base64'),
                            level: 0,
                        });
                        break;
                    case 'hysteria':
                        tempRes = await this.xtlsApi.handler.addHysteriaUser({
                            tag: item.tag,
                            username: userData.userId,
                            uuid: userData.vlessUuid,
                            level: 0,
                        });
                        break;
                    default:
                        break;
                }

                if (tempRes?.isOk) {
                    await this.internalService.addUserToInbound(item.tag, userData.vlessUuid);
                }
            }
        }

        return SUCCESS;
    }

    public async removeUsers(users: ICoreUserRef[]): Promise<ICoreOperationResult> {
        const inboundTags = this.internalService.getXtlsConfigInbounds();

        if (inboundTags.size === 0) {
            return SUCCESS;
        }

        if (users.length > 1) {
            this.logger.log(
                `Removing ${users.length} users from inbounds: ${Array.from(inboundTags).join(', ')}`,
            );
        }

        const response: Array<ISdkResponse<RemoveUserResponseModelFromSdk>> = [];

        for (const { userId, hashUuid } of users) {
            const userIps = await this.getUserConnectionIps(userId);

            for (const tag of inboundTags) {
                this.logger.debug(`Removing user: ${userId} from tag: ${tag}`);

                response.push(await this.xtlsApi.handler.removeUser(tag, userId));

                await this.internalService.removeUserFromInbound(tag, hashUuid);
            }

            this.eventBus.publish(new DropConnectionsEvent(userIps));
        }

        if (response.every((res) => !res.isOk)) {
            this.logger.error(JSON.stringify(response, null, 2));

            return {
                success: false,
                error: response.find((res) => !res.isOk)?.message ?? null,
            };
        }

        return SUCCESS;
    }

    public async getUserConnectionIps(userId: string): Promise<null | string[]> {
        if (!this.capNetAdminAvailable) {
            return null;
        }

        try {
            const userIps = await this.xtlsApi.stats.rawClient.getStatsOnlineIpList({
                name: `user>>>${userId}>>>online`,
                reset: true,
            });

            return Object.keys(userIps.ips);
        } catch (error) {
            if (!this.isNotFoundError(error)) {
                this.logger.error(`Failed to get user IPs for user ${userId}: ${error}`);
            }

            return null;
        }
    }

    public async getRuntimeStats(): Promise<ICoreRuntimeStats | null> {
        const response = await this.xtlsApi.stats.getSysStats();

        if (!response.isOk || !response.data) {
            this.logger.warn(response);
            return null;
        }

        return response.data;
    }

    public async getUserOnlineStatus(userId: string): Promise<boolean> {
        const response = await this.xtlsApi.stats.getUserOnlineStatus(userId);

        return !!(response.isOk && response.data?.online);
    }

    public async getUsersStats(reset: boolean): Promise<IUserStat[] | null> {
        const response = await this.xtlsApi.stats.getAllUsersStats(reset);

        if (!response.isOk || !response.data) {
            this.logger.warn(response);
            return null;
        }

        return response.data.users.filter((user) => user.uplink !== 0 || user.downlink !== 0);
    }

    public async getInboundsStats(reset: boolean): Promise<IInboundStat[] | null> {
        const response = await this.xtlsApi.stats.getAllInboundsStats(reset);

        return response.isOk && response.data ? response.data.inbounds : null;
    }

    public async getOutboundsStats(reset: boolean): Promise<IOutboundStat[] | null> {
        const response = await this.xtlsApi.stats.getAllOutboundsStats(reset);

        if (!response.isOk || !response.data) {
            this.logger.error(response);
            return null;
        }

        return response.data.outbounds;
    }

    public async getInboundStats(tag: string, reset: boolean): Promise<IInboundStat | null> {
        const response = await this.xtlsApi.stats.getInboundStats(tag, reset);

        if (!response.isOk || !response.data || !response.data.inbound) {
            return null;
        }

        const { inbound, downlink, uplink } = response.data.inbound;

        return { inbound, downlink, uplink };
    }

    public async getOutboundStats(tag: string, reset: boolean): Promise<IOutboundStat | null> {
        const response = await this.xtlsApi.stats.getOutboundStats(tag, reset);

        if (!response.isOk || !response.data || !response.data.outbound) {
            return null;
        }

        const { outbound, downlink, uplink } = response.data.outbound;

        return { outbound, downlink, uplink };
    }

    public async getUserIpList(userId: string): Promise<ICoreDetailedIp[]> {
        try {
            const userIps = await this.xtlsApi.stats.rawClient.getStatsOnlineIpList({
                name: `user>>>${userId}>>>online`,
                reset: true,
            });

            return Object.entries(userIps.ips).map(([ip, timestamp]) => ({
                ip,
                lastSeen: new Date(timestamp * 1000),
            }));
        } catch (error) {
            if (!this.isNotFoundError(error)) {
                this.logger.error(error);
            }

            return [];
        }
    }

    public async getUsersIpList(): Promise<ICoreUserIps[]> {
        const response = await this.xtlsApi.stats.getUsersStats(false, false);

        if (!response.isOk || !response.data || !response.data.users) {
            this.logger.error(response);
            return [];
        }

        return response.data.users;
    }

    /** Xray specific: drops an outbound at runtime. */
    public async removeOutbound(tag: string): Promise<void> {
        try {
            if (!this.xrayService.isOnline()) return;

            await this.xtlsApi.handler.rawClient.removeOutbound({ tag });
        } catch (error) {
            this.logger.error(error);
        }
    }

    /** gRPC NOT_FOUND: the user has no online stats yet. */
    private isNotFoundError(error: unknown): boolean {
        return !!error && typeof error === 'object' && 'code' in error && error.code === 5;
    }
}
