import ems from 'enhanced-ms';

import { Injectable, Logger } from '@nestjs/common';
import { EventBus } from '@nestjs/cqrs';

import { fail, ok, TResult } from '@common/types';
import { ERRORS } from '@libs/contracts/constants/errors';

import { DropConnectionsEvent } from '../_plugin/events/drop-connections';
import { CoreManagerService } from '../core/core-manager.service';
import { ICoreUserRef } from '../core/interfaces/core-driver.interface';
import {
    AddUserRequestDto,
    AddUsersRequestDto,
    DropIpsRequestDto,
    DropUsersConnectionsRequestDto,
    RemoveUserRequestDto,
    RemoveUsersRequestDto,
} from './dtos';
import { AddUserResponseModel, GenericResponseModel, RemoveUserResponseModel } from './models';

/**
 * User management for the active core. Core specific work lives in the
 * core drivers.
 */
@Injectable()
export class HandlerService {
    private readonly logger = new Logger(HandlerService.name);

    constructor(
        private readonly coreManager: CoreManagerService,
        private readonly eventBus: EventBus,
    ) {}

    public async addUser(data: AddUserRequestDto): Promise<TResult<AddUserResponseModel>> {
        try {
            const { success, error } = await this.coreManager.getActive().addUser(data);

            return ok(new AddUserResponseModel(success, error));
        } catch (error) {
            return this.internalError(error);
        }
    }

    public async removeUser(data: RemoveUserRequestDto): Promise<TResult<RemoveUserResponseModel>> {
        try {
            return ok(
                await this.removeFromActiveCore([
                    { userId: data.username, hashUuid: data.hashData.vlessUuid },
                ]),
            );
        } catch (error) {
            return this.internalError(error);
        }
    }

    public async addUsers(data: AddUsersRequestDto): Promise<TResult<AddUserResponseModel>> {
        const tm = performance.now();

        try {
            const { success, error } = await this.coreManager.getActive().addUsers(data);

            return ok(new AddUserResponseModel(success, error));
        } catch (error) {
            return this.internalError(error);
        } finally {
            this.logger.log(`Users addition took: ${this.elapsed(tm)}`);
        }
    }

    public async removeUsers(
        data: RemoveUsersRequestDto,
    ): Promise<TResult<RemoveUserResponseModel>> {
        const tm = performance.now();

        try {
            return ok(await this.removeFromActiveCore(data.users));
        } catch (error) {
            return this.internalError(error);
        } finally {
            this.logger.log(`Users removal took: ${this.elapsed(tm)}`);
        }
    }

    public async dropUsersConnections(
        data: DropUsersConnectionsRequestDto,
    ): Promise<TResult<GenericResponseModel>> {
        try {
            const core = this.coreManager.getActive();

            for (const userId of data.userIds) {
                const userIps = await core.getUserConnectionIps(userId);
                this.eventBus.publish(new DropConnectionsEvent(userIps));
            }

            return ok(new GenericResponseModel(true));
        } catch (error) {
            this.logger.error(error);
            return ok(new GenericResponseModel(false));
        }
    }

    public async dropIps(data: DropIpsRequestDto): Promise<TResult<GenericResponseModel>> {
        try {
            this.eventBus.publish(new DropConnectionsEvent(data.ips));

            return ok(new GenericResponseModel(true));
        } catch (error) {
            this.logger.error(error);
            return ok(new GenericResponseModel(false));
        }
    }

    private async removeFromActiveCore(users: ICoreUserRef[]): Promise<RemoveUserResponseModel> {
        const { success, error } = await this.coreManager.getActive().removeUsers(users);

        return new RemoveUserResponseModel(success, error);
    }

    private internalError(error: unknown): TResult<never> {
        this.logger.error(error);

        return fail({
            code: ERRORS.INTERNAL_SERVER_ERROR.code,
            message: error instanceof Error ? error.message : '',
        });
    }

    private elapsed(tm: number): string {
        return ems(performance.now() - tm, { extends: 'short', includeMs: true }) ?? '';
    }
}
