import { CompactGraph, type Graph, type InteractionMode, type Region, type ZoomRange } from 'compact-graph/solid';
import { createMemo, createSignal, type Component } from "solid-js";
import { chartMinTimeWindow, type RunInProgress, type RunResults } from "../../globals";
import { Integration } from "../Integration/Integration";
import "./Chart.css";

type ChartProps = {
    run: RunInProgress;
};

type Point = readonly [number, number | null];

export const Chart: Component<ChartProps> = (props) => {
    // Points built so far. The results only grow, so each tick converts just the new samples.
    let source: RunResults | null = null;
    let fid: Point[] = [];
    let tcd: Point[] = [];

    // Re-derive the series whenever the run advances (elapsed is the run's reactive progress signal)
    const series = createMemo(() => {
        props.run.elapsed();
        const r = props.run.getResults();
        if (r !== source) {
            source = r;
            fid = [];
            tcd = [];
        }
        if (r !== null) {
            for (let i = fid.length; i < r.timeArr.length; i++) {
                const time = r.timeArr[i]!;
                fid.push([time, r.fidArr[i] ?? null]);
                tcd.push([time, r.tcdArr[i] ?? null]);
            }
        }

        // CompactGraph redraws only for a new array, and a shallow copy is far cheaper than new points
        return [
            { name: "FID", data: fid.slice() },
            { name: "TCD", data: tcd.slice() },
        ];
    });

    // CompactGraph draws nothing without points, so before any data is collected (a prepared sample
    // waiting to be injected) plot value-less points at the window's edges: empty axes over 0-60 s.
    const blank = [[0, null], [chartMinTimeWindow, null]] as const;
    const plotted = createMemo(() => {
        const s = series();
        return s.every((x) => x.data.length === 0) ? s.map((x) => ({ ...x, data: blank })) : s;
    });

    // x-axis max: show at least a 60 s window while running, then grow with run time.
    // Once a run ends early, fit the axis to the data that was collected.
    const xMax = createMemo(() => {
        const t = props.run.elapsed();
        if (props.run.endReason() !== null && t > 0) return t;
        return Math.max(chartMinTimeWindow, t);
    });

    let graph: Graph | undefined;
    const [mode, setMode] = createSignal<InteractionMode>("hover");
    const [regions, setRegions] = createSignal<Region[]>([]);
    const [zoom, setZoom] = createSignal<ZoomRange | null>(null);
    // Peak names, parallel to regions. Kept apart so renaming doesn't re-apply the selection.
    const [peakNames, setPeakNames] = createSignal<string[]>([]);

    // Regions come back sorted and merged, so carry each name over to the new region overlapping its old one.
    const updateRegions = (next: Region[]) => {
        const prev = regions();
        const names = peakNames();
        const used = new Set<number>();
        setPeakNames(next.map((r) => {
            const j = prev.findIndex((p, k) => !used.has(k) && p.x0 <= r.x1 && r.x0 <= p.x1);
            if (j === -1) return "";
            used.add(j);
            return names[j] ?? "";
        }));
        setRegions(next);
    };
    const renamePeak = (index: number, name: string) =>
        setPeakNames((names) => names.map((n, i) => (i === index ? name : n)));

    return (<>
        <CompactGraph
            ref={(g) => (graph = g)}
            mode={mode()}
            onModeChange={setMode}
            selections={regions()}
            onSelect={updateRegions}
            multiSelect
            onZoom={setZoom}
            height={220}
            series={plotted()}
            xMin={0}
            xMax={xMax()}
            formatX={(time) => `${time.toFixed(1)}`}
            twinx
            xTitle={"Time (s)"}
            yTitle={"FID Response"}
            y2Title={"TCD Response"}
            smooth
            grid={false}
        />
        <Integration
            fid={series()[0]!.data}
            tcd={series()[1]!.data}
            mode={mode()}
            onModeChange={setMode}
            regions={regions()}
            onRegionsChange={updateRegions}
            peakNames={peakNames()}
            onRenamePeak={renamePeak}
            zoomed={zoom() !== null}
            onResetZoom={() => graph?.resetZoom()}
        />
    </>);
};
