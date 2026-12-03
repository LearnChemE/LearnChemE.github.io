import { CompactGraph } from 'compact-graph/solid';
import { createMemo, type Component } from "solid-js";
import { chartMinTimeWindow, type RunInProgress } from "../../globals";
import "./Chart.css";

type ChartProps = {
    run: RunInProgress;
};

export const Chart: Component<ChartProps> = (props) => {
    // Re-derive the series whenever the run advances (elapsed is the run's reactive progress signal)
    const series = createMemo(() => {
        props.run.elapsed();
        const r = props.run.getResults();
        return [
            { name: "FID", data: r.timeArr.map((time, i) => [time, r.fidArr[i] ?? null] as const) },
            { name: "TCD", data: r.timeArr.map((time, i) => [time, r.tcdArr[i] ?? null] as const) },
        ];
    });

    // x-axis max: show at least a 60 s window while running, then grow with run time.
    // Once a run ends early, fit the axis to the data that was collected.
    const xMax = createMemo(() => {
        const t = props.run.elapsed();
        if (props.run.endReason() !== null && t > 0) return t;
        return Math.max(chartMinTimeWindow, t);
    });

    return (<>
        <CompactGraph
            height={220}
            series={series()}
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
    </>);
};
