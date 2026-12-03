import { z } from 'zod';

export const AwgObfuscationSchema = z.object({
    jc: z.number().int().min(0),
    jmin: z.number().int().min(0),
    jmax: z.number().int().min(0),
    s1: z.number().int().min(0),
    s2: z.number().int().min(0),
    s3: z.number().int().min(0).optional(),
    s4: z.number().int().min(0).optional(),
    h1: z.string(),
    h2: z.string(),
    h3: z.string(),
    h4: z.string(),
    i1: z.string().optional(),
    i2: z.string().optional(),
    i3: z.string().optional(),
    i4: z.string().optional(),
    i5: z.string().optional(),
});

export const AwgInterfaceSchema = z.object({
    tag: z.string(),
    listenPort: z.number().int().min(1).max(65535),
    privateKey: z.string(),
    address: z.string(),
    mtu: z.number().int().min(576).max(65535).optional(),
    obfuscation: AwgObfuscationSchema,
});

export const AwgPeerSchema = z.object({
    tag: z.string(),
    username: z.string(),
    hashUuid: z.string(),
    publicKey: z.string(),
    presharedKey: z.string().nullable(),
    allowedIp: z.string(),
});

/**
 * `config` payload of `StartCoreCommand` for `coreType: AMNEZIAWG`.
 */
export const AwgCoreConfigSchema = z.object({
    interfaces: z.array(AwgInterfaceSchema),
    peers: z.array(AwgPeerSchema),
});

export type TAwgObfuscation = z.infer<typeof AwgObfuscationSchema>;
export type TAwgInterface = z.infer<typeof AwgInterfaceSchema>;
export type TAwgPeer = z.infer<typeof AwgPeerSchema>;
export type TAwgCoreConfig = z.infer<typeof AwgCoreConfigSchema>;
