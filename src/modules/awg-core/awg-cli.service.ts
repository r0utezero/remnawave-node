import { execFile } from 'node:child_process';
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { Injectable, Logger } from '@nestjs/common';

import { TAwgPeer } from '@libs/contracts/models';

import { renderPeersConf } from './utils/awg-conf.util';

const execFileAsync = promisify(execFile);

const AWG_BIN = 'awg' as const;
const AWG_QUICK_BIN = 'awg-quick' as const;
const NFT_BIN = 'nft' as const;
const IPTABLES_BIN = 'iptables' as const;

const EXEC_TIMEOUT_MS = 30_000;
const REMOVE_PEERS_CHUNK = 500;

export const AWG_NFT_TABLE = 'remnawave_awg' as const;
export const AWG_INTERFACE_PREFIX = 'rwawg' as const;

@Injectable()
export class AwgCliService {
    private readonly logger = new Logger(AwgCliService.name);
    private readonly confDir: string;
    private readonly env: NodeJS.ProcessEnv;

    constructor() {
        this.confDir = process.env.AWG_CONF_DIR ?? '/etc/amnezia/amneziawg';
        this.env = {
            ...process.env,
            WG_QUICK_USERSPACE_IMPLEMENTATION:
                process.env.WG_QUICK_USERSPACE_IMPLEMENTATION ?? 'amneziawg-go',
        };
    }

    public async getVersion(): Promise<null | string> {
        try {
            const { stdout } = await this.exec(AWG_BIN, ['--version']);
            const match = stdout.match(/v(\d+[\w.-]*)/);

            return match ? match[1] : stdout.trim() || null;
        } catch (error) {
            this.logger.warn(`Failed to read awg version: ${error}`);
            return null;
        }
    }

    public async listInterfaces(): Promise<string[]> {
        try {
            const { stdout } = await this.exec(AWG_BIN, ['show', 'interfaces']);

            return stdout
                .trim()
                .split(/\s+/)
                .filter((name) => name.startsWith(AWG_INTERFACE_PREFIX));
        } catch {
            return [];
        }
    }

    public async quickUp(interfaceName: string, conf: string): Promise<void> {
        await mkdir(this.confDir, { recursive: true });

        const path = join(this.confDir, `${interfaceName}.conf`);

        await writeFile(path, conf, { mode: 0o600 });
        await chmod(path, 0o600);

        await this.exec(AWG_QUICK_BIN, ['up', interfaceName]);
    }

    public async quickDown(interfaceName: string): Promise<void> {
        try {
            await this.exec(AWG_QUICK_BIN, ['down', interfaceName]);
        } catch (error) {
            this.logger.warn(`awg-quick down ${interfaceName} failed: ${error}`);
        }

        await rm(join(this.confDir, `${interfaceName}.conf`), { force: true });
    }

    public async addPeers(
        interfaceName: string,
        peers: Array<Pick<TAwgPeer, 'allowedIp' | 'presharedKey' | 'publicKey'>>,
    ): Promise<void> {
        if (peers.length === 0) return;

        const path = join(tmpdir(), `rwawg-${interfaceName}-${process.hrtime.bigint()}.conf`);

        try {
            await writeFile(path, renderPeersConf(peers), { mode: 0o600 });
            await this.exec(AWG_BIN, ['addconf', interfaceName, path]);
        } finally {
            await rm(path, { force: true });
        }
    }

    public async removePeers(interfaceName: string, publicKeys: string[]): Promise<void> {
        for (let i = 0; i < publicKeys.length; i += REMOVE_PEERS_CHUNK) {
            const chunk = publicKeys.slice(i, i + REMOVE_PEERS_CHUNK);
            const args = ['set', interfaceName];

            for (const publicKey of chunk) {
                args.push('peer', publicKey, 'remove');
            }

            await this.exec(AWG_BIN, args);
        }
    }

    public async dump(): Promise<string> {
        const { stdout } = await this.exec(AWG_BIN, ['show', 'all', 'dump']);

        return stdout;
    }

    public async getInterfaceCounters(
        interfaceName: string,
    ): Promise<{ rx: number; tx: number } | null> {
        try {
            const base = `/sys/class/net/${interfaceName}/statistics`;
            const [rx, tx] = await Promise.all([
                readFile(`${base}/rx_bytes`, 'utf8'),
                readFile(`${base}/tx_bytes`, 'utf8'),
            ]);

            return { rx: Number(rx.trim()) || 0, tx: Number(tx.trim()) || 0 };
        } catch {
            return null;
        }
    }

    /**
     * Masquerade for AWG subnets + forward accept. Docker hosts usually have
     * FORWARD policy DROP, so DOCKER-USER gets explicit accept rules too.
     */
    public async applyNat(subnets: string[]): Promise<void> {
        await this.clearNat();

        if (subnets.length === 0) return;

        const script = [
            `table ip ${AWG_NFT_TABLE} {`,
            '    chain postrouting {',
            '        type nat hook postrouting priority srcnat; policy accept;',
            `        ip saddr { ${subnets.join(', ')} } oifname != "${AWG_INTERFACE_PREFIX}*" masquerade`,
            '    }',
            '    chain forward {',
            '        type filter hook forward priority filter; policy accept;',
            `        iifname "${AWG_INTERFACE_PREFIX}*" accept`,
            `        oifname "${AWG_INTERFACE_PREFIX}*" ct state established,related accept`,
            '    }',
            '}',
        ].join('\n');

        const path = join(tmpdir(), `rwawg-nft-${process.hrtime.bigint()}.nft`);

        try {
            await writeFile(path, script);
            await this.exec(NFT_BIN, ['-f', path]);
        } finally {
            await rm(path, { force: true });
        }

        await this.ensureDockerUserRules();
    }

    public async ensureIpForward(): Promise<void> {
        const path = '/proc/sys/net/ipv4/ip_forward';

        try {
            if ((await readFile(path, 'utf8')).trim() === '1') return;

            await writeFile(path, '1');
        } catch (error) {
            this.logger.warn(
                `net.ipv4.ip_forward is disabled and could not be enabled (${error}). ` +
                    'Enable it on the host, otherwise AmneziaWG clients will have no internet access.',
            );
        }
    }

    public async clearNat(): Promise<void> {
        try {
            await this.exec(NFT_BIN, ['delete', 'table', 'ip', AWG_NFT_TABLE]);
        } catch {
            // table does not exist
        }
    }

    private async ensureDockerUserRules(): Promise<void> {
        const rules = [
            ['-i', `${AWG_INTERFACE_PREFIX}+`, '-j', 'ACCEPT'],
            [
                '-o',
                `${AWG_INTERFACE_PREFIX}+`,
                '-m',
                'conntrack',
                '--ctstate',
                'RELATED,ESTABLISHED',
                '-j',
                'ACCEPT',
            ],
        ];

        try {
            await this.exec(IPTABLES_BIN, ['-L', 'DOCKER-USER', '-n']);
        } catch {
            return;
        }

        for (const rule of rules) {
            try {
                await this.exec(IPTABLES_BIN, ['-C', 'DOCKER-USER', ...rule]);
            } catch {
                try {
                    await this.exec(IPTABLES_BIN, ['-I', 'DOCKER-USER', ...rule]);
                } catch (error) {
                    this.logger.warn(`Failed to add DOCKER-USER rule: ${error}`);
                }
            }
        }
    }

    private exec(bin: string, args: string[]) {
        return execFileAsync(bin, args, {
            env: this.env,
            timeout: EXEC_TIMEOUT_MS,
            maxBuffer: 256 * 1024 * 1024,
        });
    }
}
