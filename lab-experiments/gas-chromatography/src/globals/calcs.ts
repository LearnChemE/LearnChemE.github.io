import { createSignal, markRaw, type Accessor } from "solid-js";

import { AnimationTimer } from "./animate";
import { deadTime, injectionErr, maxSampleInterval, N_GC } from "./config";
import { gaussNoise, transpose } from "./helpers";

/** A prepared sample: the form inputs at the time of preparation. */
export type InjectionData = {
    vol: number; // uL
    etOH: number; // M
    achoo: number; // M
    ethAc: number; // M
    inert: number; // M
    rxnTime: number; // s
    ovenTemp: number; // °C
};

// export type GCResult = {
//     t: Array<number>,
//     fid: Array<number>,
//     tcd: Array<number>,
//     progress: Accessor<number>,
// };

export type GCRunSettings = {
    temp: number;
    runTime: number;
};

export type GCComponentData = {
    alpha: number;
    beta: number;
    fidRF: number;
    tcdRF: number;
}

export type GCInputComponent = {
    data: GCComponentData;
    amount: number;
}

export type GCRuntimeComponent = {
    amountFID: number;
    amountTCD: number;
    timeDependant: (t: number) => number;
}

export type ComponentName = "Ethanol" | "AceticAcid" | "EthylAcetate" | "Water" | "InStd";

function createRuntimeComponent(component: GCInputComponent, temperature: number): GCRuntimeComponent {
    const { data, amount } = component;
    const amountFID = amount * data.fidRF;
    const amountTCD = amount * data.tcdRF;
    const k = data.alpha * Math.exp(data.beta / temperature);
    const tr = deadTime * (1 + k);
    const sigma = tr / Math.sqrt(N_GC);

    console.log(`creating time-dep: k=${k} tr=${tr} sig=${sigma}`)
    const timeDependant = (t: number) => 
        Math.exp(- ((t - tr) ** 2) / 2 * sigma ** 2) / (sigma * Math.sqrt(2 * Math.PI));
    

    return {
        amountFID,
        amountTCD,
        timeDependant,
    };
}

export const ComponentData: Record<ComponentName, GCComponentData> = {
    EthylAcetate : { alpha: 1.331e-5 * 60, beta: 4104, fidRF: 1000, tcdRF: 4 },
    Ethanol      : { alpha: 9.724e-6 * 60, beta: 4304, fidRF: 2000, tcdRF: 3 },
    Water        : { alpha: 7.791e-6 * 60, beta: 4553, fidRF: 3000, tcdRF: 2 },
    AceticAcid   : { alpha: 3.338e-6 * 60, beta: 4998, fidRF: 4000, tcdRF: 3 },
    InStd        : { alpha: 2.300e-5 * 60, beta: 3700, fidRF: 1, tcdRF: 1 },
};

function createResponseFunction(components: Array<GCInputComponent>, ovenTemp: number) {
    const runtimeComponents = components.map(component => createRuntimeComponent(component, ovenTemp)); 

    return (time: number) => {
        return runtimeComponents.reduce((acc, component) => {
            const fid = acc.fid + component.amountFID * component.timeDependant(time);
            const tcd = acc.tcd + component.amountTCD * component.timeDependant(time);
            
            return {
                fid,
                tcd
            }
        }, { fid: 0, tcd: 0 });
    };
}

export function calculateResponseArray(responseFunction: (time: number) => { fid: number, tcd: number }, timeArray: Array<number>): { fid: number[], tcd: number[] } {
    const arr = timeArray.map(time => { 
        const res = responseFunction(time);
        return [res.fid, res.tcd];
    });
    const trans = transpose(arr);
    return { fid: trans[0], tcd: trans[1] };
}

function actualInjectionVolume(setVol: number) {
    const randf = Math.random() * 2 - 1;
    return setVol + injectionErr * randf;
}

export type RunResults = {
    timeArr: number[];
    fidArr: number[];
    tcdArr: number[];
    response: (time: number) => { fid: number, tcd: number }
}

export type RunEndReason = "complete" | "stopped";

type NoiseProfile = {
    value: number;
    sigma: number;
    tau: number;
};

export class RunInProgress {
    private results: RunResults;
    private time: number;
    private setEndReason: (reason: RunEndReason | null) => void;
    /** Reactive end state: null while the run is pending or in progress. */
    public readonly endReason: Accessor<RunEndReason | null>;
    private setElapsed: (t: number) => void;
    /** Reactive run time (s); updates every iteration so UI can derive from the results. */
    public readonly elapsed: Accessor<number>;
    private endCallbacks: Array<(reason: RunEndReason) => void> = [];
    private readonly fidNoise: NoiseProfile = { value: 0, sigma: 0.002, tau: 0.5 };
    private readonly tcdNoise: NoiseProfile = { value: 0, sigma: 0.005, tau: 0.5 };

    private response: (time: number) => { fid: number, tcd: number }
    public readonly duration = 60 * 20;
    public readonly timer: AnimationTimer;

    /**
     * @param inj prepared sample
     * @param speed run speed as a multiple of real time. Read every frame, so it can change during the run.
     */
    constructor(inj: InjectionData, speed: () => number = () => 1) {
        const ovenTemp = inj.ovenTemp + 273;
        const injVol = actualInjectionVolume(inj.vol);

        const components = [
            {
                data: ComponentData["Ethanol"],
                amount: injVol * inj.etOH
            },
            {
                data: ComponentData["AceticAcid"],
                amount: injVol * inj.achoo
            },
            {
                data: ComponentData["EthylAcetate"],
                amount: injVol * inj.ethAc
            },
            {
                data: ComponentData["InStd"],
                amount: injVol * inj.inert
            },
        ];
        this.response = createResponseFunction(components, ovenTemp);

        this.time = 0;
        const [elapsed, setElapsed] = createSignal(0);
        this.elapsed = elapsed;
        this.setElapsed = setElapsed;
        const [endReason, setEndReason] = createSignal<RunEndReason | null>(null);
        this.endReason = endReason;
        this.setEndReason = setEndReason;
        this.results = {
            timeArr: [],
            fidArr: [],
            tcdArr: [],
            response: this.response,
        }

        this.timer = new AnimationTimer();
        this.timer.subscribe(dt => {
            const remainingTime = this.duration - this.time;
            if (remainingTime <= 0) {
                this.end("complete");
                return;
            }

            this.iterate(Math.min(dt * speed(), remainingTime));
            if (this.time >= this.duration) this.end("complete");
        });
    }

    public iterate(dt: number) {
        if (dt <= 0) return;
        // Split long steps so narrow peaks aren't skipped at high speeds
        const start = this.time;
        const steps = Math.ceil(dt / maxSampleInterval);
        const stepDt = dt / steps;
        for (let i = 1; i <= steps; i++) {
            this.iterateRun(start + i * stepDt, stepDt);
        }
        this.time = start + dt;
        this.setElapsed(this.time);
    }

    private iterateRun(time: number, dt: number) {
        const { fid, tcd } = this.results.response(time);
        this.results.timeArr.push(time);
        this.results.fidArr.push(fid + this.advanceNoise(this.fidNoise, dt));
        this.results.tcdArr.push(tcd + this.advanceNoise(this.tcdNoise, dt));
    }

    private advanceNoise(profile: NoiseProfile, dt: number) {
        const decay = Math.exp(-dt / profile.tau);
        profile.value =
            profile.value * decay +
            profile.sigma * Math.sqrt(1 - decay ** 2) * gaussNoise(0, 1);
        return profile.value;
    }

    public getTime() {
        return this.time;
    }

    public getResults() {
        return this.results;
    }

    /** Halt the run early. Data collected so far is kept. */
    public stop() {
        this.end("stopped");
    }

    /** Register a callback fired once when the run completes or is stopped. */
    public onEnd(callback: (reason: RunEndReason) => void) {
        this.endCallbacks.push(callback);
    }

    private end(reason: RunEndReason) {
        if (this.endReason() !== null) return;
        this.setEndReason(reason);
        this.timer.pause();
        this.endCallbacks.forEach(callback => callback(reason));
    }
}
// Store RunInProgress instances by reference (unproxied) when placed in a Solid store
markRaw(RunInProgress);

/**
 * Calculate a full GC run given specific concentrations and oven temperature. Useful for testing.
 * @param concentrations 
 * @param ovenTemp 
 * @param injectionVolume 
 * @returns RunResults object
 */
export function calculateRun(concentrations: Record<ComponentName, number>, ovenTemp: number, injectionVolume: number) {
    const injVol = actualInjectionVolume(injectionVolume);
    
    const components = Object.entries(concentrations).map(([name, concentration]) => ({
        data: ComponentData[name as ComponentName],
        amount: concentration * injVol
    }));
    const responseFunction = createResponseFunction(components, ovenTemp);
    return {
        timeArr: [],
        fidArr: [],
        tcdArr: [],
        response: responseFunction
    }
}
