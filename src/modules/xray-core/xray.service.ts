import ems from 'enhanced-ms';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import pRetry, { AbortError } from 'p-retry';

import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';

import { XtlsApi } from '@remnawave/xtls-sdk';
import { InjectXtls } from '@remnawave/xtls-sdk-nestjs';

import { TypedConfigService } from '@common/config/app-config';
import { generateApiConfig } from '@common/utils/generate-api-config';
import { KNOWN_ERRORS } from '@libs/contracts/constants';
import { TCoreStartInternals } from '@libs/contracts/models';

import { RunPostStartCommand } from '../_plugin/commands/run-post-start/run-post-start.command';
import { RunPreStartCommand } from '../_plugin/commands/run-pre-start/run-pre-start.command';
import { GetTorrentBlockerStateQuery } from '../_plugin/queries/get-torrent-blocker-state';
import { ICoreStartResult } from '../core/interfaces/core-driver.interface';
import { InternalService } from '../internal/internal.service';
import { CoreLoaderService } from './core-loader.service';
import { GeodataService } from './geodata.service';
import { XrayProcessService } from './xray-process.service';

const XRAY_LOG_FILE = '/var/log/xray/current' as const;
const execFileAsync = promisify(execFile);

class XrayProcessDownError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'XrayProcessDownError';
    }
}

@Injectable()
export class XrayService implements OnApplicationBootstrap {
    private readonly logger = new Logger(XrayService.name);
    private readonly disableHashedSetCheck: boolean;
    private readonly internal: {
        socketPath: string;
        token: string;
        xtlsApiSocketPath: string;
    };

    private readonly xrayPath: string;

    private xrayVersion: null | string = null;
    private isXrayOnline: boolean = false;
    constructor(
        @InjectXtls() private readonly xtlsSdk: XtlsApi,
        private readonly xrayProcess: XrayProcessService,
        private readonly geodataService: GeodataService,
        private readonly coreLoaderService: CoreLoaderService,
        private readonly internalService: InternalService,
        private readonly configService: TypedConfigService,
        private readonly queryBus: QueryBus,
        private readonly commandBus: CommandBus,
    ) {
        this.internal = {
            socketPath: this.configService.getOrThrow('INTERNAL_SOCKET_PATH'),
            token: this.configService.getOrThrow('INTERNAL_REST_TOKEN'),
            xtlsApiSocketPath: this.configService.getOrThrow('XTLS_API_SOCKET_PATH'),
        };

        this.xrayPath = '/usr/local/bin/rw-core';
        this.xrayVersion = null;

        this.disableHashedSetCheck = this.configService.getOrThrow('DISABLE_HASHED_SET_CHECK');
    }

    async onApplicationBootstrap() {
        try {
            await this.refreshXrayVersion();

            if (!this.xrayProcess.isControlAvailable()) {
                this.logger.error('s6 xray control socket not found, exiting...');
                process.exit(1);
            }
        } catch (error: unknown) {
            this.logger.error(`Error in Application Bootstrap: ${error}`);
        }

        this.isXrayOnline = false;
    }

    public isOnline(): boolean {
        return this.isXrayOnline;
    }

    public getVersion(): null | string {
        return this.xrayVersion;
    }

    /**
     * (Re)starts Xray with the given config. Skips the restart when Xray is
     * healthy and the user hashes did not change.
     */
    public async start(
        xrayConfig: Record<string, unknown>,
        internals: TCoreStartInternals,
    ): Promise<ICoreStartResult> {
        if (this.isXrayOnline && !this.disableHashedSetCheck && !internals.forceRestart) {
            const { isOk } = await this.xtlsSdk.stats.getSysStats();

            let shouldRestart = false;

            if (isOk) {
                shouldRestart = this.internalService.isNeedRestartCore(internals.hashes);
            } else {
                this.isXrayOnline = false;
                shouldRestart = true;

                this.logger.warn(`Xray Core health check failed, restarting...`);
            }

            if (!shouldRestart) {
                return { isStarted: true, error: null };
            }
        }

        const tblockerState = await this.queryBus.execute(new GetTorrentBlockerStateQuery());

        const fullConfig = generateApiConfig({
            config: xrayConfig,
            torrentBlockerState: tblockerState,
            internal: this.internal,
        });

        await this.internalService.extractUsersFromConfig(internals.hashes, fullConfig);

        await this.coreLoaderService.prepare(fullConfig.geodata);
        await this.geodataService.prepare(fullConfig.geodata);

        const xrayProcess = await this.restartXrayProcess();

        if (xrayProcess.error) {
            this.logger.error(`Failed to (re)start Xray process via s6: ${xrayProcess.error}`);

            return { isStarted: false, error: xrayProcess.error };
        }

        const { isStarted, error: startError } = await this.getXrayInternalStatus();

        if (!isStarted) {
            this.isXrayOnline = false;

            this.logger.error(`Xray Core v${this.xrayVersion} failed to start.`, {
                timestamp: new Date().toISOString(),
                ...KNOWN_ERRORS.XRAY_FAILED_TO_START,
            });

            const tail = await this.dumpTailBlock(XRAY_LOG_FILE, 5);
            const logReason = tail.at(-1)?.trim().slice(0, 500);

            return {
                isStarted: false,
                error: logReason ? `${startError} · ${logReason}` : startError,
            };
        }

        this.isXrayOnline = true;

        await this.refreshXrayVersion();

        this.logger.log(`✔ XRay Core v${this.xrayVersion} is up and running.`);

        await this.commandBus.execute(new RunPostStartCommand(internals.metadata));

        return { isStarted: true, error: null };
    }

    public async stop(): Promise<void> {
        await this.killAllXrayProcesses();

        this.isXrayOnline = false;
    }

    public async killAllXrayProcesses(): Promise<void> {
        try {
            await this.xrayProcess.stop();

            this.logger.log('s6: Xray process stopped.');
        } catch (error) {
            this.logger.log(`s6: Failed to stop Xray process. Error: ${error}`);
        }
    }

    private async refreshXrayVersion(): Promise<void> {
        const version = await this.xrayProcess.getCoreVersion();

        if (version) {
            this.xrayVersion = version;
        }
    }

    public getXrayInfo(): {
        version: string | null;
        path: string;
    } {
        return {
            version: this.xrayVersion,
            path: this.xrayPath,
        };
    }

    private async getXrayInternalStatus(): Promise<{
        isStarted: boolean;
        error: string | null;
    }> {
        const tm = performance.now();

        const startedPid = (await this.xrayProcess.getStatus()).pid;

        try {
            await pRetry(
                async () => {
                    const { isOk, message } = await this.xtlsSdk.stats.getSysStats();
                    if (isOk) {
                        return;
                    }

                    const status = await this.xrayProcess.getStatus();

                    if (!status.up || (startedPid !== null && status.pid !== startedPid)) {
                        throw new AbortError(
                            new XrayProcessDownError(
                                `Xray Core process is not running anymore (s6: ${await this.xrayProcess.getStatusLine()})`,
                            ),
                        );
                    }

                    throw new Error(message);
                },
                {
                    retries: 30,
                    minTimeout: 100,
                    maxTimeout: 2000,
                    factor: 1.5,
                    onFailedAttempt: (context) => {
                        this.logger.warn(
                            `▸ XRay Core status check, ${context.attemptNumber}/${context.attemptNumber + context.retriesLeft} · elapsed ${ems(
                                performance.now() - tm,
                                {
                                    extends: 'short',
                                    includeMs: true,
                                },
                            )} · retrying in ${context.retryDelay}ms`,
                        );
                    },
                },
            );

            return { isStarted: true, error: null };
        } catch (error) {
            this.logger.error(`Failed to get Xray internal status: ${error}`);

            return {
                isStarted: false,
                error:
                    error instanceof XrayProcessDownError
                        ? error.message
                        : 'Xray Core did not become ready in time',
            };
        }
    }

    private async restartXrayProcess(): Promise<{
        error: string | null;
    }> {
        try {
            await this.xrayProcess.stop();

            await this.commandBus.execute(new RunPreStartCommand());

            await this.xrayProcess.start();

            return { error: null };
        } catch (error) {
            return {
                error: error instanceof Error ? error.message : 'Unknown error',
            };
        }
    }

    public async tailLogLines(path: string, n = 10): Promise<string[]> {
        try {
            const { stdout } = await execFileAsync('tail', ['-n', String(n), path]);
            return stdout.split('\n').filter(Boolean);
        } catch {
            return [];
        }
    }

    private async dumpTailBlock(path: string, lines: number): Promise<string[]> {
        const tail = await this.tailLogLines(path, lines);
        if (tail.length === 0) return tail;

        this.logger.error(
            [
                'Xray Core Log Tail',
                `${'─'.repeat(8)} ${path} (${tail.length} lines) ${'─'.repeat(8)}`,
                ...tail.map((l) => `│ ${l}`),
            ].join('\n'),
        );

        return tail;
    }
}
