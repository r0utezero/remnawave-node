import { TAwgInterface, TAwgObfuscation, TAwgPeer } from '@libs/contracts/models';

export interface IAwgDumpPeer {
    interfaceName: string;
    publicKey: string;
    endpoint: string | null;
    latestHandshake: number;
    rx: number;
    tx: number;
}

const OBFUSCATION_KEYS: Array<[keyof TAwgObfuscation, string]> = [
    ['jc', 'Jc'],
    ['jmin', 'Jmin'],
    ['jmax', 'Jmax'],
    ['s1', 'S1'],
    ['s2', 'S2'],
    ['s3', 'S3'],
    ['s4', 'S4'],
    ['h1', 'H1'],
    ['h2', 'H2'],
    ['h3', 'H3'],
    ['h4', 'H4'],
    ['i1', 'I1'],
    ['i2', 'I2'],
    ['i3', 'I3'],
    ['i4', 'I4'],
    ['i5', 'I5'],
];

export function renderObfuscationLines(obfuscation: TAwgObfuscation): string[] {
    const lines: string[] = [];

    for (const [key, confKey] of OBFUSCATION_KEYS) {
        const value = obfuscation[key];

        if (value === undefined || value === null || value === '') {
            continue;
        }

        lines.push(`${confKey} = ${value}`);
    }

    return lines;
}

export function renderPeerLines(peer: Pick<TAwgPeer, 'allowedIp' | 'presharedKey' | 'publicKey'>) {
    const lines = ['[Peer]', `PublicKey = ${peer.publicKey}`];

    if (peer.presharedKey) {
        lines.push(`PresharedKey = ${peer.presharedKey}`);
    }

    lines.push(`AllowedIPs = ${toHostCidr(peer.allowedIp)}`);

    return lines;
}

/**
 * Renders a config for awg-quick: [Interface] with Address/MTU (awg-quick keys) plus all peers.
 */
export function renderAwgQuickConf(iface: TAwgInterface, peers: TAwgPeer[]): string {
    const lines = [
        '[Interface]',
        `PrivateKey = ${iface.privateKey}`,
        `ListenPort = ${iface.listenPort}`,
        `Address = ${iface.address}`,
    ];

    if (iface.mtu) {
        lines.push(`MTU = ${iface.mtu}`);
    }

    lines.push(...renderObfuscationLines(iface.obfuscation));

    for (const peer of peers) {
        lines.push('', ...renderPeerLines(peer));
    }

    return lines.join('\n') + '\n';
}

/**
 * Renders a peers-only config for `awg addconf`.
 */
export function renderPeersConf(
    peers: Array<Pick<TAwgPeer, 'allowedIp' | 'presharedKey' | 'publicKey'>>,
): string {
    return peers.map((peer) => renderPeerLines(peer).join('\n')).join('\n\n') + '\n';
}

/**
 * Parses `awg show all dump`. Interface lines have 5 fields, peer lines have 9.
 */
export function parseAwgDump(stdout: string): IAwgDumpPeer[] {
    const peers: IAwgDumpPeer[] = [];

    for (const line of stdout.split('\n')) {
        const fields = line.trim().split('\t');

        if (fields.length !== 9) {
            continue;
        }

        const [interfaceName, publicKey, , endpoint, , latestHandshake, rx, tx] = fields;

        peers.push({
            interfaceName,
            publicKey,
            endpoint: endpoint === '(none)' ? null : endpoint,
            latestHandshake: Number(latestHandshake) || 0,
            rx: Number(rx) || 0,
            tx: Number(tx) || 0,
        });
    }

    return peers;
}

export function endpointToIp(endpoint: string): string {
    const bracketed = endpoint.match(/^\[(.+)\]:\d+$/);

    if (bracketed) {
        return bracketed[1];
    }

    const idx = endpoint.lastIndexOf(':');

    return idx === -1 ? endpoint : endpoint.slice(0, idx);
}

export function toHostCidr(ip: string): string {
    if (ip.includes('/')) {
        return ip;
    }

    return ip.includes(':') ? `${ip}/128` : `${ip}/32`;
}

/**
 * 10.8.0.1/16 -> 10.8.0.0/16. IPv4 only.
 */
export function ipv4NetworkCidr(address: string): string | null {
    const [ip, prefixRaw] = address.split('/');
    const prefix = Number(prefixRaw ?? 32);
    const octets = ip.split('.').map(Number);

    if (
        octets.length !== 4 ||
        octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255) ||
        !Number.isInteger(prefix) ||
        prefix < 0 ||
        prefix > 32
    ) {
        return null;
    }

    const ipNum = octets.reduce((acc, o) => (acc << 8) + o, 0) >>> 0;
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    const network = (ipNum & mask) >>> 0;

    return `${[24, 16, 8, 0].map((shift) => (network >>> shift) & 255).join('.')}/${prefix}`;
}
