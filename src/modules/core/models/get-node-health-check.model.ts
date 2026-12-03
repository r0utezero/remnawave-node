import { TCoreType } from '@libs/contracts/constants';

export class GetNodeHealthCheckResponseModel {
    public isAlive: boolean;
    /** Whether the active core is up. Kept under the legacy name for older panels. */
    public xrayInternalStatusCached: boolean;
    public xrayVersion: null | string;
    public nodeVersion: string;
    public coreType: null | TCoreType;
    public coreVersion: null | string;
    public supportedCores: TCoreType[];

    constructor(data: GetNodeHealthCheckResponseModel) {
        this.isAlive = data.isAlive;
        this.xrayInternalStatusCached = data.xrayInternalStatusCached;
        this.xrayVersion = data.xrayVersion;
        this.nodeVersion = data.nodeVersion;
        this.coreType = data.coreType;
        this.coreVersion = data.coreVersion;
        this.supportedCores = data.supportedCores;
    }
}
