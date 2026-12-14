import { easeInOutQuad, easeOutQuad, type AnimationSegmentDescriptor } from "./animate";

export const aniSeqDescriptors: Array<AnimationSegmentDescriptor> = [
    {
        name: "prep",
        duration: 1,
        easing: easeOutQuad
    },
    {
        name: "inject",
        duration: 2,
        easing: easeInOutQuad
    },
];

export const prepDesc: Partial<AnimationSegmentDescriptor> = {
    name: "prep",
    easing: easeOutQuad
};

export const prepDuration = 1; // s
export const injectDuration = 2; // s

// Run speed modifier (multiple of real time)
export const minSpeed = 1;
export const maxSpeed = 60;
export const speedStep = 1;
/** Largest time between run data points (s). Keeps the sampling resolution independent of run speed. */
export const maxSampleInterval = 1 / 12;

/** Initial chart x-axis window (s); the axis grows past this as a run continues. */
export const chartMinTimeWindow = 60; // seconds

export const minInjection = 0.5; // uL
export const maxInjection = 2.0; // uL
export const injectionErr = 0.15; // uL
export const deadTime = 60; // s
export const N_GC = 10000;

export const minInjConc = 0.0; // M
export const maxInjConc = 1.0; // M
export const injConcStep = 0.05; // M

export const minStdConc = 0.0; // M
export const maxStdConc = 0.1; // M
export const stdConcStep = 0.01; // M

export const minTemp = 50;
export const maxTemp = 120;

export const ReactionTimeScale = 5;