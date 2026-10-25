import { getSemaphore } from '@henrygd/semaphore';
import ems from 'enhanced-ms';

import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';

import { TypedConfigService } from '@common/config/app-config';
import { ok, TResult } from '@common/types';
import { getSystemInfo, getSystemStats } from '@common/utils/get-system-stats';
import { AddUserCommand, AddUsersCommand, StartAwgCommand } from '@libs/contracts/commands';
import { CORE_TYPE } from '@libs/contracts/constants';
import { TAwgInterface, TAwgPeer } from '@libs/contracts/models';

import { IntegrationsService } from '@integration-modules/integrations.service';

import { InternalService } from '../internal/internal.service';
import { GetInterfaceStatsQuery } from '../network-stats/queries/get-interface-stats/get-interface-stats.query';
import { StopXrayCommand } from '../xray-core/commands/stop-xray/stop-xray.command';
import { StartXrayResponseModel, StopXrayResponseModel } from '../xray-core/models';
import { AWG_INTERFACE_PREFIX, AwgCliService } from './awg-cli.service';
import {
    endpointToIp,
    ipv4NetworkCidr,
    parseAwgDump,
    renderAwgQuickConf,
} from './utils/awg-conf.util';

const ONLINE_HANDSHAKE_WINDOW_SEC = 180;

interface IActiveInterface {
    name: string;
    config: TAwgInterface;
}

interface IUserPeer {
    tag: string;
    publicKey: string;
    hashUuid: string;
}

interface ICounters {
    rx: number;
    tx: number;
}

@Injectable()
export class AwgService implements OnApplicationBootstrap, OnModuleDestroy {
    private readonly logger = new Logger(AwgService.name);
    private readonly mutex = getSemaphore();
    private readonly disableHashedSetCheck: boolean;

    private isOnline = false;
    private startedAt: null | number = null;
    private isStartProcessing = false;
    private version: null | string = null;
    private readonly nodeVersion: string;

    private interfaces: Map<string, IActiveInterface> = new Map();
    private userPeers: Map<string, IUserPeer[]> = new Map();
    private peerOwners: Map<string, string> = new Map();
    private userCounters: Map<string, ICounters> = new Map();
    private inboundCounters: Map<string, ICounters> = new Map();

    constructor(
        private readonly cli: AwgCliService,
        private readonly internalService: InternalService,
        private readonly integrations: IntegrationsService,
        private readonly configService: TypedConfigService,
        private readonly queryBus: QueryBus,
        private readonly commandBus: CommandBus,
    ) {
        this.nodeVersion = __RWNODE_VERSION__ ?? '0.0.0';
        this.disableHashedSetCheck = this.configService.getOrThrow('DISABLE_HASHED_SET_CHECK');
    }

    async onApplicationBootstrap(): Promise<void> {
        await this.refreshVersion();

        try {
            await this.teardown();
        } catch (error) {
            this.logger.warn(`Failed to clean up stale AmneziaWG interfaces: ${error}`);
        }
    }

    async onModuleDestroy(): Promise<void> {
        await this.teardown();
    }

    public isActive(): boolean {
        return this.isOnline && this.internalService.getActiveCore() === CORE_TYPE.AMNEZIAWG;
    }

    public getUptimeSeconds(): number {
        return this.startedAt ? Math.floor((Date.now() - this.startedAt) / 1000) : 0;
    }

    public getVersion(): null | string {
        return this.version;
    }

    public async refreshVersion(): Promise<null | string> {
        this.version = (await this.cli.getVersion()) ?? this.version;

        return this.version;
    }

    public async start(
        body: StartAwgCommand.Request,
        ip: string,
    ): Promise<TResult<StartXrayResponseModel>> {
        const tm = performance.now();
        const system = {
            info: getSystemInfo(),
            stats: getSystemStats(),
            interface: await this.queryBus.execute(new GetInterfaceStatsQuery()),
        };
        const response = (isStarted: boolean, error: null | string) =>
            ok(
                new StartXrayResponseModel(
                    isStarted,
                    this.version,
                    error,
                    { version: this.nodeVersion },
                    system,
                ),
            );

        if (this.isStartProcessing) {
            this.logger.warn('Request already in progress');
            return response(false, 'Request already in progress');
        }

        this.isStartProcessing = true;

        try {
            const integrations = await this.integrations.sync(
                body.internals.integrations,
                body.internals.metadata,
            );

            if (integrations.error) {
                this.logger.error(`Failed to sync integrations: ${integrations.error}`);
                return response(false, integrations.error);
            }

            if (
                this.isActive() &&
                !this.disableHashedSetCheck &&
                !body.internals.forceRestart &&
                !this.internalService.isNeedRestartCore(body.internals.hashes)
            ) {
                return response(true, null);
            }

            if (this.internalService.getActiveCore() !== CORE_TYPE.AMNEZIAWG) {
                await this.commandBus.execute(
                    new StopXrayCommand({ withOnlineCheck: false, withPluginCleanup: false }),
                );
            }

            await this.teardown();

            const { interfaces, peers } = body.awgConfig;

            if (interfaces.length === 0) {
                return response(false, 'AmneziaWG config has no interfaces');
            }

            const peersByTag = new Map<string, TAwgPeer[]>();
            for (const peer of peers) {
                const list = peersByTag.get(peer.tag) ?? [];
                list.push(peer);
                peersByTag.set(peer.tag, list);
            }

            const subnets: string[] = [];

            for (const [index, config] of interfaces.entries()) {
                const name = `${AWG_INTERFACE_PREFIX}${index}`;
                const ifacePeers = peersByTag.get(config.tag) ?? [];

                await this.cli.quickUp(name, renderAwgQuickConf(config, ifacePeers));

                this.interfaces.set(config.tag, { name, config });

                const subnet = ipv4NetworkCidr(config.address);
                if (subnet) subnets.push(subnet);

                this.logger.log(
                    `▸ ${config.tag} → ${name} · :${config.listenPort} · ${ifacePeers.length} peers`,
                );
            }

            for (const peer of peers) {
                if (this.interfaces.has(peer.tag)) {
                    this.trackPeer(peer.username, peer);
                }
            }

            await this.cli.ensureIpForward();
            await this.cli.applyNat(subnets);

            this.internalService.extractUsersFromAwgPeers(
                body.internals.hashes,
                interfaces.map((i) => i.tag),
                peers,
            );
            this.internalService.setActiveCore(CORE_TYPE.AMNEZIAWG);

            await this.snapshotCounters();
            await this.refreshVersion();

            this.isOnline = true;
            this.startedAt = Date.now();

            this.logger.log(`✔ AmneziaWG v${this.version} is up and running.`);

            return response(true, null);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);

            this.logger.error(`Failed to start AmneziaWG: ${message}`);

            await this.teardown();

            return response(false, message);
        } finally {
            this.logger.log(
                `Attempt to start AmneziaWG took: ${ems(performance.now() - tm, {
                    extends: 'short',
                    includeMs: true,
                })} (IP: ${ip})`,
            );

            this.isStartProcessing = false;
        }
    }

    public async stop(): Promise<TResult<StopXrayResponseModel>> {
        try {
            const wasActive = this.internalService.getActiveCore() === CORE_TYPE.AMNEZIAWG;

            await this.teardown();

            if (wasActive) {
                await this.integrations.stop();
                this.internalService.cleanup();
            }

            return ok(new StopXrayResponseModel(true));
        } catch (error) {
            this.logger.error(`Failed to stop AmneziaWG: ${error}`);
            return ok(new StopXrayResponseModel(false));
        }
    }

    public async addUser(request: AddUserCommand.Request): Promise<boolean> {
        const { data, hashData } = request;
        const userId = data[0]?.username;

        if (!userId) return true;

        await this.removeUserPeers(userId, hashData.prevVlessUuid ?? hashData.vlessUuid);

        let success = true;

        for (const item of data) {
            if (item.type !== 'amneziawg') continue;

            success =
                (await this.addPeer({
                    tag: item.tag,
                    username: item.username,
                    hashUuid: hashData.vlessUuid,
                    publicKey: item.publicKey,
                    presharedKey: item.presharedKey,
                    allowedIp: item.allowedIp,
                })) && success;
        }

        return success;
    }

    public async addUsers(request: AddUsersCommand.Request): Promise<boolean> {
        const batches = new Map<string, TAwgPeer[]>();

        for (const user of request.users) {
            const { userId, hashUuid, awgPublicKey, awgPresharedKey } = user.userData;

            await this.removeUserPeers(userId, hashUuid);

            if (!awgPublicKey) continue;

            for (const item of user.inboundData) {
                if (item.type !== 'amneziawg') continue;

                const list = batches.get(item.tag) ?? [];
                list.push({
                    tag: item.tag,
                    username: userId,
                    hashUuid,
                    publicKey: awgPublicKey,
                    presharedKey: awgPresharedKey ?? null,
                    allowedIp: item.allowedIp,
                });
                batches.set(item.tag, list);
            }
        }

        let success = true;

        for (const [tag, peers] of batches) {
            const iface = this.interfaces.get(tag);

            if (!iface) {
                this.logger.warn(`AmneziaWG interface for tag ${tag} is not active`);
                success = false;
                continue;
            }

            try {
                await this.cli.addPeers(iface.name, peers);

                for (const peer of peers) {
                    this.trackPeer(peer.username, peer);
                    await this.internalService.addUserToInbound(tag, peer.hashUuid);
                }
            } catch (error) {
                this.logger.error(`Failed to add peers to ${tag}: ${error}`);
                success = false;
            }
        }

        return success;
    }

    public async removeUsers(users: Array<{ userId: string; hashUuid: string }>): Promise<void> {
        for (const { userId, hashUuid } of users) {
            await this.removeUserPeers(userId, hashUuid);
        }
    }

    public async getUsersStats(
        reset: boolean,
    ): Promise<Array<{ username: string; uplink: number; downlink: number }>> {
        const totals = new Map<string, ICounters>();

        for (const peer of parseAwgDump(await this.cli.dump())) {
            const userId = this.peerOwners.get(this.peerKey(peer.interfaceName, peer.publicKey));

            if (!userId) continue;

            const key = this.peerKey(peer.interfaceName, peer.publicKey);
            const prev = this.userCounters.get(key) ?? { rx: 0, tx: 0 };
            const deltaRx = peer.rx >= prev.rx ? peer.rx - prev.rx : peer.rx;
            const deltaTx = peer.tx >= prev.tx ? peer.tx - prev.tx : peer.tx;

            if (reset) {
                this.userCounters.set(key, { rx: peer.rx, tx: peer.tx });
            }

            const total = totals.get(userId) ?? { rx: 0, tx: 0 };
            total.rx += deltaRx;
            total.tx += deltaTx;
            totals.set(userId, total);
        }

        return Array.from(totals.entries())
            .filter(([, t]) => t.rx !== 0 || t.tx !== 0)
            .map(([username, t]) => ({ username, uplink: t.rx, downlink: t.tx }));
    }

    public async getInboundsStats(
        reset: boolean,
    ): Promise<Array<{ inbound: string; uplink: number; downlink: number }>> {
        const result: Array<{ inbound: string; uplink: number; downlink: number }> = [];

        for (const [tag, iface] of this.interfaces) {
            const counters = await this.cli.getInterfaceCounters(iface.name);

            if (!counters) continue;

            const prev = this.inboundCounters.get(tag) ?? { rx: 0, tx: 0 };

            if (reset) {
                this.inboundCounters.set(tag, counters);
            }

            result.push({
                inbound: tag,
                uplink: counters.rx >= prev.rx ? counters.rx - prev.rx : counters.rx,
                downlink: counters.tx >= prev.tx ? counters.tx - prev.tx : counters.tx,
            });
        }

        return result;
    }

    public async getUsersEndpoints(): Promise<
        Array<{ userId: string; ips: Array<{ ip: string; lastSeen: Date }> }>
    > {
        const byUser = new Map<string, Map<string, Date>>();
        const nowSec = Math.floor(Date.now() / 1000);

        for (const peer of parseAwgDump(await this.cli.dump())) {
            const userId = this.peerOwners.get(this.peerKey(peer.interfaceName, peer.publicKey));

            if (!userId || !peer.endpoint || !peer.latestHandshake) continue;
            if (nowSec - peer.latestHandshake > ONLINE_HANDSHAKE_WINDOW_SEC) continue;

            const ips = byUser.get(userId) ?? new Map<string, Date>();
            ips.set(endpointToIp(peer.endpoint), new Date(peer.latestHandshake * 1000));
            byUser.set(userId, ips);
        }

        return Array.from(byUser.entries()).map(([userId, ips]) => ({
            userId,
            ips: Array.from(ips.entries()).map(([ip, lastSeen]) => ({ ip, lastSeen })),
        }));
    }

    public async getUserEndpoints(userId: string): Promise<Array<{ ip: string; lastSeen: Date }>> {
        const users = await this.getUsersEndpoints();

        return users.find((u) => u.userId === userId)?.ips ?? [];
    }

    private async addPeer(peer: TAwgPeer): Promise<boolean> {
        const iface = this.interfaces.get(peer.tag);

        if (!iface) {
            this.logger.warn(`AmneziaWG interface for tag ${peer.tag} is not active`);
            return false;
        }

        try {
            await this.cli.addPeers(iface.name, [peer]);

            this.trackPeer(peer.username, peer);
            await this.internalService.addUserToInbound(peer.tag, peer.hashUuid);

            return true;
        } catch (error) {
            this.logger.error(`Failed to add peer for user ${peer.username}: ${error}`);
            return false;
        }
    }

    private async removeUserPeers(userId: string, hashUuid: string): Promise<void> {
        await this.mutex.acquire();

        let peers: IUserPeer[];

        try {
            peers = this.userPeers.get(userId) ?? [];
            this.userPeers.delete(userId);

            for (const peer of peers) {
                const iface = this.interfaces.get(peer.tag);

                if (iface) {
                    this.peerOwners.delete(this.peerKey(iface.name, peer.publicKey));
                    this.userCounters.delete(this.peerKey(iface.name, peer.publicKey));
                }
            }
        } finally {
            this.mutex.release();
        }

        for (const peer of peers) {
            const iface = this.interfaces.get(peer.tag);

            if (iface) {
                try {
                    await this.cli.removePeers(iface.name, [peer.publicKey]);
                } catch (error) {
                    this.logger.error(`Failed to remove peer of user ${userId}: ${error}`);
                }
            }

            await this.internalService.removeUserFromInbound(peer.tag, peer.hashUuid);
        }

        // Peer may have been registered under a hash we do not track (e.g. after revoke)
        for (const tag of this.interfaces.keys()) {
            await this.internalService.removeUserFromInbound(tag, hashUuid);
        }
    }

    private trackPeer(userId: string, peer: TAwgPeer): void {
        const iface = this.interfaces.get(peer.tag);

        if (!iface) return;

        const list = this.userPeers.get(userId) ?? [];
        list.push({ tag: peer.tag, publicKey: peer.publicKey, hashUuid: peer.hashUuid });
        this.userPeers.set(userId, list);

        this.peerOwners.set(this.peerKey(iface.name, peer.publicKey), userId);
    }

    private async snapshotCounters(): Promise<void> {
        this.userCounters.clear();
        this.inboundCounters.clear();

        try {
            for (const peer of parseAwgDump(await this.cli.dump())) {
                this.userCounters.set(this.peerKey(peer.interfaceName, peer.publicKey), {
                    rx: peer.rx,
                    tx: peer.tx,
                });
            }

            for (const [tag, iface] of this.interfaces) {
                const counters = await this.cli.getInterfaceCounters(iface.name);
                if (counters) this.inboundCounters.set(tag, counters);
            }
        } catch (error) {
            this.logger.warn(`Failed to snapshot AmneziaWG counters: ${error}`);
        }
    }

    private async teardown(): Promise<void> {
        const names = new Set([
            ...Array.from(this.interfaces.values()).map((i) => i.name),
            ...(await this.cli.listInterfaces()),
        ]);

        for (const name of names) {
            await this.cli.quickDown(name);
        }

        if (names.size > 0) {
            await this.cli.clearNat();
        }

        this.interfaces.clear();
        this.userPeers.clear();
        this.peerOwners.clear();
        this.userCounters.clear();
        this.inboundCounters.clear();
        this.isOnline = false;
        this.startedAt = null;
    }

    private peerKey(interfaceName: string, publicKey: string): string {
        return `${interfaceName}:${publicKey}`;
    }
}
