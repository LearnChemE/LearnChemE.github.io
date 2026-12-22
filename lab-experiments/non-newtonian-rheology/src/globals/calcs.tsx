import { createMemo, type Accessor } from "solid-js";
import { expMemo } from "./signals";
import { type FluidProps, type MenuFluidType } from "./config";
import { bisection, trapezoidalIntegrator } from "./solvers";

const L = 10  * .01; // cm to m
const r = 2.0 * .01; // cm to m
const R = 6.0 * .01; // cm to m
const arm_rad = .14; // cm to m

export { r as DIE_RADIUS, R as BEAKER_RADIUS };

/**
 * Critical radius, beyond which the shear stress is too low for the fluid to yield.
 * @param M torque on the die (N m)
 * @param props fluid properties
 * @returns critical radius (m), capped at the beaker wall. Fluids without a yield stress always reach the wall.
 */
export function criticalRadius(M: number, props: FluidProps) {
    const t0 = props.shearThreshold ?? 0;
    if (t0 <= 0) return R;
    return Math.min(R, Math.sqrt(M / 2 / Math.PI / L / t0));
}

/**
 * Angular velocity of a Herschel-Bulkley fluid between the rotating die and the stationary beaker wall.
 * @param radius radial position (m)
 * @param M torque on the die (N m)
 * @param props fluid properties
 * @returns angular velocity (rad/s). Zero where the fluid has not yielded.
 */
export function angularVelocity(radius: number, M: number, props: FluidProps) {
    const t0 = props.shearThreshold ?? 0;
    const k = props.flowConsistencyIdx;
    const n = props.flowBehaviorIdx ?? 1;

    // Fluid only moves inside the critical radius
    const Rtarg = criticalRadius(M, props);
    if (radius >= Rtarg) return 0;

    const shearRateOverRadius = (x: number) => {
        const torqueTerm = M / 2 / Math.PI / k / L / x ** 2;
        const yieldTerm = t0 / k;
        if (torqueTerm <= yieldTerm) return 0;
        return 1 / x * (torqueTerm - yieldTerm) ** (1/n);
    }

    return trapezoidalIntegrator(shearRateOverRadius, radius, Rtarg);
}

export function createForceMemo(rpm: Accessor<number>, fluid: Accessor<MenuFluidType>) {
    const force = createMemo(() => {
        const w0 = rpm() * 2 * Math.PI / 60;
        const props = fluid().props;

        // Difference between the die speed and the speed that a given torque would produce
        const calcOmega = (M: number) => w0 - angularVelocity(r, M, props);

        const torque = bisection(calcOmega, 0, 1); // N m
        const force = torque / arm_rad * 1000; // mN

        return force; // mN
    });

    const forceObserved = expMemo(force, 0.6, 0.002);
    const torqueObserved = () => forceObserved() / 1000 * arm_rad; // N m

    // Angular velocity of the fluid at a given radius (m), as a fraction of the die's
    const velocityRatio = (radius: number) => {
        const torque = torqueObserved();
        const props = fluid().props;

        const dieOmega = angularVelocity(r, torque, props);
        if (dieOmega <= 0) return 0;
        return angularVelocity(radius, torque, props) / dieOmega;
    };

    const critRadius = () => criticalRadius(torqueObserved(), fluid().props);

    return { force: forceObserved, velocityRatio, critRadius };
}
