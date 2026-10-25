import { TCoreType } from '@libs/contracts/constants';

export class GetNodeHealthCheckResponseModel {
    public isAlive: boolean;
    public xrayInternalStatusCached: boolean;
    public xrayVersion: null | string;
    public nodeVersion: string;
    public coreType: null | TCoreType;
    public coreVersion: null | string;
    constructor(
        isAlive: boolean,
        xrayInternalStatusCached: boolean,
        xrayVersion: null | string,
        nodeVersion: string,
        coreType: null | TCoreType = null,
        coreVersion: null | string = null,
    ) {
        this.isAlive = isAlive;
        this.xrayInternalStatusCached = xrayInternalStatusCached;
        this.xrayVersion = xrayVersion;
        this.nodeVersion = nodeVersion;
        this.coreType = coreType;
        this.coreVersion = coreVersion;
    }
}
