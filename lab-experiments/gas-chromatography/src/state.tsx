import { createContext, createSignal, createStore, useContext, type Accessor } from "solid-js";
import {
    EasedAnimation,
    easeInOutQuad,
    injectDuration,
    linear,
    minSpeed,
    prepDuration,
    RunInProgress,
    type InjectionData,
    type RunEndReason,
} from "./globals";

/* ---------------------------------- Sample prep ---------------------------------- */

export type NumberField = { get: Accessor<number>, set: (v: number) => void };

function createField(initial: number): NumberField {
    const [get, set] = createSignal(initial);
    return { get, set: (v) => { set(v); } };
}

/** Inputs of the sample prep form. */
export class SamplePrepState {
    // Reactant concentrations (M)
    public readonly achoo = createField(1);
    public readonly etOH = createField(0.5);
    public readonly ethAc = createField(0);
    public readonly inert = createField(0);

    // Preparation settings
    public readonly rxnTime = createField(0); // s
    public readonly injVol = createField(1); // uL
    public readonly ovenTemp = createField(60); // °C

    /** Copy the current inputs. Later changes to the form don't affect the copy. */
    public snapshot = (): InjectionData => ({
        vol: this.injVol.get(),
        etOH: this.etOH.get(),
        achoo: this.achoo.get(),
        ethAc: this.ethAc.get(),
        inert: this.inert.get(),
        rxnTime: this.rxnTime.get(),
        ovenTemp: this.ovenTemp.get(),
    });
}

/* ------------------------------------ Results ------------------------------------ */

/** ready: prepared but not injected; running: collecting data; complete/stopped: finished. */
export type ResultStatus = "ready" | "running" | RunEndReason;

export type ResultEntry = {
    id: number;
    /** User-given name; empty to use the default "Result N". */
    name: string;
    sample: InjectionData;
    run: RunInProgress;
    expanded: boolean;
    status: ResultStatus;
};

/** Owns every prepared sample and the run created from it. */
export class ResultsState {
    private readonly store = createStore<{ entries: ResultEntry[] }>({ entries: [] });
    private nextId = 0;

    /** Speed at which runs collect data, as a multiple of real time. */
    public readonly speed = createField(minSpeed);

    public get entries() {
        return this.store[0].entries;
    }

    /** Convert a prepared sample to a result. Returns the id of the new entry. */
    public create = (sample: InjectionData, onEnd?: (reason: RunEndReason) => void): number => {
        const id = this.nextId++;
        const run = new RunInProgress(sample, this.speed.get);
        run.onEnd(reason => {
            this.update(id, entry => { entry.status = reason; });
            onEnd?.(reason);
        });

        this.store[1](s => {
            s.entries.forEach(e => { e.expanded = false; });
            s.entries.push({ id, name: "", sample, run, expanded: true, status: "ready" });
        });
        return id;
    };

    /** Begin collecting data. */
    public start = (id: number) => {
        this.update(id, entry => { entry.status = "running"; });
        this.find(id)?.run.timer.play();
    };

    /** End a run early, keeping the data collected so far. */
    public stop = (id: number) => this.find(id)?.run.stop();

    /** Name an entry. An empty name restores the default. */
    public rename = (id: number, name: string) => this.update(id, entry => { entry.name = name.trim(); });

    public toggle = (id: number) => this.update(id, entry => { entry.expanded = !entry.expanded; });

    /** Remove an entry that was never injected. */
    public discard = (id: number) => {
        this.store[1](s => {
            const index = s.entries.findIndex(e => e.id === id);
            if (index !== -1 && s.entries[index].status === "ready") s.entries.splice(index, 1);
        });
    };

    public hasEnded = (id: number) => (this.find(id)?.run.endReason() ?? null) !== null;

    private find(id: number) {
        return this.entries.find(e => e.id === id);
    }

    private update(id: number, fn: (entry: ResultEntry) => void) {
        this.store[1](s => {
            const entry = s.entries.find(e => e.id === id);
            if (entry) fn(entry);
        });
    }
}

/* ----------------------------------- Simulation ---------------------------------- */

/**
 * idle -> prepping -> ready -> injecting -> running -> idle.
 * Data collection begins with "injecting"; "running" begins once the syringe is empty.
 */
export type SimMode = "idle" | "prepping" | "ready" | "injecting" | "running";

/** Determines the simulation mode, and drives the prep and injection animations. */
export class SimState {
    private readonly prep: SamplePrepState;
    private readonly results: ResultsState;

    private readonly modeSignal = createSignal<SimMode>("idle");
    private readonly progressSignal = createSignal(0);
    private readonly fillSignal = createSignal(0);

    public readonly mode: Accessor<SimMode> = this.modeSignal[0];
    /** Sample prep progress, from 0 to 1. Stays at 1 until the simulation is idle again. */
    public readonly prepProgress: Accessor<number> = this.progressSignal[0];
    /** Fraction of the syringe that is filled. */
    public readonly syringeFill: Accessor<number> = this.fillSignal[0];

    // Not signals: writes are batched, so these need to be readable immediately
    private prepTimer: EasedAnimation | null = null;
    private activeId: number | null = null;
    private readonly injectionTimer = new EasedAnimation(easeInOutQuad, injectDuration);

    constructor(prep: SamplePrepState, results: ResultsState) {
        this.prep = prep;
        this.results = results;

        this.injectionTimer.subscribe((_, t) => { this.fillSignal[1](1 - t); });
        this.injectionTimer.onFinish(this.finishInjecting);
    }

    public canPrepare = () => this.mode() === "idle";
    public canInject = () => this.mode() === "ready";
    public canReset = () => this.mode() === "prepping" || this.mode() === "ready";
    public showReaction = () => this.mode() === "prepping";
    public showSyringe = () => this.mode() !== "idle" && this.mode() !== "prepping";

    /** Start preparing a sample from the current form inputs. */
    public prepare = () => {
        if (!this.canPrepare()) return;
        const sample = this.prep.snapshot();

        this.prepTimer = new EasedAnimation(linear, prepDuration);
        this.prepTimer.subscribe((_, t) => { this.progressSignal[1](t); });
        this.prepTimer.onFinish(() => this.finishPrepping(sample));
        this.setMode("prepping");
        this.prepTimer.play();
    };

    /** Inject the prepared sample and start its run. */
    public inject = () => {
        if (!this.canInject() || this.activeId === null) return;
        this.setMode("injecting");
        this.results.start(this.activeId);
        this.injectionTimer.play();
    };

    /** Discard the sample. Only possible until it is injected. */
    public reset = () => {
        if (!this.canReset()) return;
        this.prepTimer?.pause();
        if (this.activeId !== null) this.results.discard(this.activeId);
        this.fillSignal[1](0);
        this.returnToIdle();
    };

    private finishPrepping(sample: InjectionData) {
        this.prepTimer = null;
        this.activeId = this.results.create(sample, this.onRunEnd);
        this.injectionTimer.reset(); // Also fills the syringe
        this.setMode("ready");
    }

    private finishInjecting = () => {
        // The run can be stopped before the syringe is empty
        if (this.activeId === null || this.results.hasEnded(this.activeId)) this.returnToIdle();
        else this.setMode("running");
    };

    private onRunEnd = () => {
        // While injecting, finishInjecting handles the transition instead
        if (this.mode() === "running") this.returnToIdle();
    };

    private returnToIdle() {
        this.prepTimer = null;
        this.activeId = null;
        this.progressSignal[1](0);
        this.setMode("idle");
    }

    private setMode(mode: SimMode) {
        this.modeSignal[1](mode);
    }
}

/* ------------------------------------ Contexts ----------------------------------- */

export const SamplePrepContext = createContext<SamplePrepState>();
export const ResultsContext = createContext<ResultsState>();
export const SimContext = createContext<SimState>();

export const useSamplePrep = () => useContext(SamplePrepContext);
export const useResults = () => useContext(ResultsContext);
export const useSim = () => useContext(SimContext);

export const SimStateProvider = (props: { children: any }) => {
    const prep = new SamplePrepState();
    const results = new ResultsState();
    const sim = new SimState(prep, results);

    return (
    <SamplePrepContext value={prep}>
        <ResultsContext value={results}>
            <SimContext value={sim}>
                {props.children}
            </SimContext>
        </ResultsContext>
    </SamplePrepContext>
    );
};
