import { CompactGraph } from 'compact-graph/solid';
import { createMemo, type Component } from "solid-js";
import type { RunInProgress } from "../../globals";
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

    return (<>
        <CompactGraph
            height={220}
            series={series()}
            xMin={0}
            xMax={props.run.duration}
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
